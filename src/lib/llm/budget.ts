import "server-only";
import { AsyncLocalStorage } from "node:async_hooks";
import { z } from "zod";
import { storage } from "../storage";
import type { Storage } from "../storage/types";
import { siteSpendPath, spendPath, userIdSchema } from "../storage/user";
import { limits } from "./limits";
import type { Rates } from "./provider";

export class SpendLimitError extends Error {
  name = "SpendLimitError";

  constructor(message: string, readonly reserveUsd: number) {
    super(message);
  }
}

/** The spending record couldn't be read or saved, so no model was called. */
export class SpendRecordError extends Error {
  name = "SpendRecordError";
}

const student = new AsyncLocalStorage<string>();

export function forStudent<T>(userId: string, run: () => Promise<T>) {
  return student.run(userIdSchema.parse(userId), run);
}

// Allow for message framing in addition to a token per UTF-8 byte of input.
const framingTokens = 1024;

export async function reserveText(
  args: { system?: string; prompt: string },
  { rates, maxOutputTokens }: { rates: Rates; maxOutputTokens: number },
  schema?: unknown,
) {
  const bytes = Buffer.byteLength(JSON.stringify([args.system, args.prompt, schema]));
  return reserve(((bytes + framingTokens) * rates.input + maxOutputTokens * rates.output) / 1_000_000);
}

export function tokenEstimate(usage: unknown, rates: Rates) {
  const parsed = z.object({
    inputTokens: z.number().nonnegative(),
    outputTokens: z.number().nonnegative(),
  }).safeParse(usage);
  if (!parsed.success) return null;
  return (parsed.data.inputTokens * rates.input + parsed.data.outputTokens * rates.output) / 1_000_000;
}

const ledger = z.object({
  day: z.string(),
  usd: z.number().nonnegative(),
  calls: z.array(z.number()),
});
type Ledger = z.infer<typeof ledger>;

// Students are in India, so a day runs from midnight to midnight IST.
function today(now: number) {
  return new Date(now + 330 * 60_000).toISOString().slice(0, 10);
}

async function load(from: Storage, path: string): Promise<Ledger | null> {
  const saved = await from.read(path);
  return saved === null ? null : ledger.parse(JSON.parse(saved));
}

// One lock for every ledger: servers are separate processes, so each check-and-charge
// and each correction must hold it to see the others' writes.
function locked<T>(run: (inside: Storage) => Promise<T>): Promise<T> {
  return storage().exclusive(siteSpendPath, run);
}

const later = "Your work is saved; you can continue after midnight India time.";

async function check(from: Storage, userId: string, reserveUsd: number, now: number) {
  const limit = limits();
  const mine = await load(from, spendPath(userId));
  const site = await load(from, siteSpendPath);
  // Servers' clocks can differ around midnight. A day that has begun never goes back, which would clear its spending.
  const day = [today(now), mine?.day ?? "", site?.day ?? ""].sort()[2];
  const recent = (mine?.calls ?? []).filter(time => time > now - 60_000);
  const spent = (data: Ledger | null) => (data?.day === day ? data.usd : 0);
  let message: string | null = null;
  if (recent.length >= limit.LLM_CALLS_PER_MINUTE_PER_STUDENT) {
    const oldest = recent[recent.length - limit.LLM_CALLS_PER_MINUTE_PER_STUDENT];
    message = `Too many AI requests in a minute. Your work is saved; try again in ${Math.ceil((oldest + 60_000 - now) / 1000)} seconds.`;
  } else if (spent(mine) + reserveUsd > limit.LLM_DAILY_USD_PER_STUDENT) {
    message = `You have used today's AI allowance. ${later}`;
  } else if (spent(site) + reserveUsd > limit.LLM_DAILY_USD_SITE) {
    message = `Socrates has used today's AI allowance for everyone. ${later}`;
  }
  return { day, message, recent, mine: spent(mine), site: spent(site) };
}

export async function blockedMessage(userId: string, reserveUsd: number, now = Date.now()) {
  return (await check(storage(), userIdSchema.parse(userId), reserveUsd, now)).message;
}

/**
 * Charges the reserve to the student and the site before a call, then corrects it
 * to the real cost. The check and the charge happen under one lock, so two calls at
 * the same time, even in different processes, cannot both pass the limit.
 */
export async function reserve(reserveUsd: number, at?: number) {
  const store = student.getStore();
  if (!store) throw new Error("AI calls must run inside forStudent()");
  const userId: string = store;
  const day = await locked(async inside => {
    // Read here, because the wait for the lock may have lasted past midnight.
    const now = at ?? Date.now();
    const { day, message, recent, mine, site } = await check(inside, userId, reserveUsd, now);
    if (message) throw new SpendLimitError(message, reserveUsd);
    await inside.write(spendPath(userId), JSON.stringify({ day, usd: mine + reserveUsd, calls: [...recent, now] }));
    await inside.write(siteSpendPath, JSON.stringify({ day, usd: site + reserveUsd, calls: [] }));
    return day;
  }).catch((cause: unknown) => {
    throw cause instanceof SpendLimitError ? cause : new SpendRecordError("The spending record is unavailable", { cause });
  });

  // The model has already answered, so its reply is kept even if this fails; the whole reserve then stays charged.
  return (costUsd: number | null) => settle(costUsd).catch((error: unknown) => {
    console.error("AI cost not corrected", error);
  });

  async function settle(costUsd: number | null) {
    const extra = (costUsd ?? reserveUsd) - reserveUsd;
    if (extra === 0) return;
    await locked(async inside => {
      for (const path of [spendPath(userId), siteSpendPath]) {
        const current = await load(inside, path);
        if (current?.day !== day) continue;
        await inside.write(path, JSON.stringify({ ...current, usd: Math.max(0, current.usd + extra) }));
      }
    });
  }
}
