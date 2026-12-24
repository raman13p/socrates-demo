import "server-only";
import { randomUUID } from "node:crypto";
import { setTimeout as sleep } from "node:timers/promises";
import { z } from "zod";
import { storage } from ".";
import type { Storage } from "./types";

// The holder keeps renewing its claim, so a slow AI call never looks like a crashed
// server, and a crashed one frees the claim after CLAIM_STALE_MS.
const CLAIM_STALE_MS = 30_000;
const CLAIM_RENEW_MS = 5000;
const claim = z.object({ token: z.uuid(), at: z.number() });

type Commit = (change: (inside: Storage) => Promise<void>) => Promise<void>;
type StillMine = (inside: Storage) => Promise<void>;

/** Another server took over this job, so nothing was saved here. */
export class ClaimLostError extends Error {
  name = "ClaimLostError";
}

/**
 * Runs one job at a time for this path, across server processes. The others wait their turn.
 * Unlike `exclusive`, it holds no lock or database connection meanwhile, so the job may be slow
 * and may use storage freely. A server that was frozen past CLAIM_STALE_MS may have lost its claim to
 * another, so anything that replaces saved work goes through `commit`, which checks that and writes in one step.
 * A job that saves under a second claim calls `stillMine` in that claim's commit; it throws if this one was lost.
 */
export async function withClaim<T>(path: string, run: (commit: Commit, stillMine: StillMine) => Promise<T>): Promise<T> {
  const token = randomUUID();
  const holder = async (inside: Storage) => {
    const saved = await inside.read(path);
    if (saved === null) return null;
    try {
      return claim.parse(JSON.parse(saved));
    } catch {
      // Left by a crash of an older version, which wrote claims differently.
      return null;
    }
  };
  const save = (inside: Storage) => inside.write(path, JSON.stringify({ token, at: Date.now() }));
  const take = () => storage().exclusive(path, async inside => {
    const held = await holder(inside);
    if (held && Date.now() - held.at < CLAIM_STALE_MS) return false;
    await save(inside);
    return true;
  });
  const ifMine = (change: (inside: Storage) => Promise<unknown>) => storage().exclusive(path, async inside => {
    const mine = (await holder(inside))?.token === token;
    if (mine) await change(inside);
    return mine;
  });
  const commit: Commit = async change => {
    if (!await ifMine(change)) throw new ClaimLostError();
  };

  const stillMine: StillMine = async inside => {
    if ((await holder(inside))?.token !== token) throw new ClaimLostError();
  };

  while (!await take()) await sleep(50);
  const alive = setInterval(() => {
    // A missed renewal is harmless: the next one comes well before the claim goes stale.
    ifMine(save).catch((error: unknown) => console.error("Claim not renewed", error));
  }, CLAIM_RENEW_MS);
  try {
    return await run(commit, stillMine);
  } finally {
    clearInterval(alive);
    await ifMine(inside => inside.take(path));
  }
}
