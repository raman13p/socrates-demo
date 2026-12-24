import "server-only";
import { z } from "zod";
import { storage } from "../lib/storage";
import { withClaim } from "../lib/storage/claim";
import { interviewsDir } from "../lib/storage/user";
import { whiteboardSchema, type WhiteboardData } from "../whiteboard/schema";
import { pilot } from "./plan";
import { turn } from "./rules";

const runs = z.array(z.object({
  modelId: z.string(), promptVersion: z.string(), rubricVersion: z.null(),
  latencyMs: z.number(), usage: z.unknown(), costUsd: z.number().nullable(),
  outcome: z.enum(["accepted", "rejected", "failed"]),
  // Why a reply was not used. Stays on the server: it can quote private case text.
  reason: z.string().optional(),
}));
const event = z.discriminatedUnion("role", [
  z.object({ role: z.literal("start"), caseId: pilot }),
  z.object({ role: z.literal("candidate"), requestId: z.uuid(), text: z.string().max(5000).regex(/\S/) }),
  z.object({ role: z.literal("interviewer"), reply: turn, runs }),
]);
const stored = z.intersection(event, z.object({ timestamp: z.number() }));
const boardName = "whiteboard.json";
type Files = Map<string, string>;
export type Run = z.infer<typeof runs>[number];

function directory(userId: string, id: string) {
  return `${interviewsDir(userId)}/${z.uuid().parse(id)}`;
}

/** Keeps the cost of a reply that was paid for but not used, because the interview ended first. */
export async function logUnusedRuns(userId: string, id: string, sequence: number, runs: Run[]) {
  if (!runs.length) return;
  await storage().log(`${directory(userId, id)}/unused-runs.jsonl`, JSON.stringify({ timestamp: Date.now(), sequence, runs }));
}

/** Runs one resend of an answer at a time, so two together don't both pay for a reply. */
export function withResend<T>(userId: string, id: string, sequence: number, run: () => Promise<T>) {
  return withClaim(`${directory(userId, id)}/${sequence}.resend`, run);
}

/** Something else saved this turn first. */
export class TurnTakenError extends Error {
  name = "TurnTakenError";
}

export async function append(userId: string, id: string, sequence: number, data: z.infer<typeof event>) {
  const record = stored.parse({ ...data, timestamp: Date.now() });
  if (!await storage().create(`${directory(userId, id)}/${sequence}.json`, JSON.stringify(record))) {
    throw new TurnTakenError();
  }
}

export async function isBlocked(userId: string, id: string, sequence: number) {
  return await storage().read(`${directory(userId, id)}/${sequence}.blocked`) !== null;
}

/** Everything saved for each of the student's interviews: file name to text, by interview. */
export async function allInterviews(userId: string): Promise<Map<string, Files>> {
  const root = interviewsDir(userId);
  const interviews = new Map<string, Files>();
  for (const { path, body } of await storage().find(root)) {
    const [id, name] = path.slice(root.length + 1).split("/");
    if (!z.uuid().safeParse(id).success) continue;
    interviews.set(id, (interviews.get(id) ?? new Map()).set(name, body));
  }
  return interviews;
}

// Only the candidate event is exposed when reopening a blocked interview.
export async function blockedSession(userId: string, caseId: string) {
  let latest: { id: string; timestamp: number } | undefined;
  for (const [id, files] of await allInterviews(userId)) {
    if (![...files.keys()].some(name => /^\d+\.blocked$/.test(name))) continue;
    const events = turns(files);
    const start = events[0];
    const last = events.at(-1);
    if (start?.role === "start" && start.caseId === caseId && last?.role === "candidate"
      && (!latest || last.timestamp > latest.timestamp)) {
      latest = { id, timestamp: last.timestamp };
    }
  }
  return latest?.id ?? null;
}

const blocked = z.object({
  runs, attempt: z.number().int().min(0).max(2), rejectionReason: z.string().optional(),
  pending: turn.optional(),
  // The models were busy, not limited, so a resend starts with the first one again.
  busy: z.boolean().optional(),
});
const savedTurn = z.union([blocked, runs.transform((runs): z.infer<typeof blocked> => ({ runs, attempt: 0 }))]);

// Written only when an AI limit or busy models stop a turn, so a resend can tell a blocked turn from one still running.
export async function markBlocked(userId: string, id: string, sequence: number, state: z.infer<typeof blocked>) {
  await storage().create(`${directory(userId, id)}/${sequence}.blocked`, JSON.stringify(state));
}

// Deleting the marker is the claim: of two resends at once, only one gets the runs back.
// It is checked first, so a damaged one stays instead of losing the reply and the runs it holds.
export async function claimBlocked(userId: string, id: string, sequence: number) {
  const path = `${directory(userId, id)}/${sequence}.blocked`;
  return storage().exclusive(path, async inside => {
    const saved = await inside.read(path);
    if (saved === null) return null;
    const state = savedTurn.parse(JSON.parse(saved));
    await inside.take(path);
    return state;
  });
}

export class MissingInterviewError extends Error {
  message = "Invalid session";
}

export class DamagedInterviewError extends Error {
  constructor(message = "Part of this interview's saved record is damaged, so its report can't be shown. Your other interviews aren't affected.",
    options?: ErrorOptions) {
    super(message, options);
  }
}

export function turns(files: Files) {
  const count = [...files.keys()].filter(name => /^\d+\.json$/.test(name)).length;
  return Array.from({ length: count }, (_, i) => {
    const body = files.get(`${i}.json`);
    if (body === undefined) throw new Error("A turn is missing");
    return stored.parse(JSON.parse(body));
  });
}

export async function history(userId: string, id: string) {
  const dir = directory(userId, id);
  const files = new Map((await storage().find(dir)).map(({ path, body }) => [path.slice(dir.length + 1), body]));
  // Another student's session is simply missing here.
  if (!files.has("0.json")) throw new MissingInterviewError();
  try {
    return turns(files);
  } catch (cause) {
    throw new DamagedInterviewError(undefined, { cause });
  }
}

export function boardFrom(files: Files): WhiteboardData | null {
  const saved = files.get(boardName);
  return saved === undefined ? null : whiteboardSchema.parse(JSON.parse(saved));
}

export async function readBoard(userId: string, id: string): Promise<WhiteboardData | null> {
  const saved = await storage().read(`${directory(userId, id)}/${boardName}`);
  return boardFrom(new Map(saved === null ? [] : [[boardName, saved]]));
}

export async function saveBoard(userId: string, id: string, input: unknown): Promise<WhiteboardData> {
  const dir = directory(userId, id);
  if (await storage().read(`${dir}/0.json`) === null) throw new Error("Invalid session");
  const board = whiteboardSchema.parse(input);
  await storage().write(`${dir}/${boardName}`, JSON.stringify(board));
  return board;
}
