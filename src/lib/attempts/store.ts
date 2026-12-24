import { z } from "zod";
import { verdictSchema } from "../../evaluator/schema";
import { caseId, evaluateAnswer } from "../drills/load";
import { SpendLimitError } from "../llm/budget";
import { storage } from "../storage";
import { ClaimLostError, withClaim } from "../storage/claim";
import type { Storage } from "../storage/types";
import { attemptsDir } from "../storage/user";

const attempt = z.object({
  id: z.uuid(),
  caseId,
  answer: z.string().max(5000).regex(/\S/),
  parentAttemptId: z.uuid().nullable(),
  createdAt: z.number(),
});
const record = z.object({
  attempt,
  runs: z.array(z.object({
    modelId: z.string(), promptVersion: z.string(), rubricVersion: z.string(),
    latencyMs: z.number(), usage: z.unknown(), costUsd: z.number().nullable(),
    failure: z.string().optional(),
  })),
  feedback: verdictSchema.nullable(),
  blockedReserveUsd: z.number().positive().optional(),
  dispute: z.string().optional(),
});
type RecordData = z.infer<typeof record>;

function attemptPath(userId: string, id: string) {
  return `${attemptsDir(userId)}/${z.uuid().parse(id)}.json`;
}

export async function readAttempt(userId: string, id: string, from: Storage = storage()) {
  const saved = await from.read(attemptPath(userId, id));
  return saved === null ? null : record.parse(JSON.parse(saved));
}

export async function listAttempts(userId: string): Promise<RecordData[]> {
  const saved = await storage().find(attemptsDir(userId));
  return saved.filter(({ path }) => /\/[a-f0-9-]{36}\.json$/.test(path)).map(({ body }) => record.parse(JSON.parse(body)));
}

async function change(userId: string, id: string, next: (saved: RecordData) => RecordData) {
  const path = attemptPath(userId, id);
  await storage().exclusive(path, async inside => {
    const saved = await readAttempt(userId, id, inside);
    if (!saved) throw new Error("Attempt not found");
    await inside.write(path, JSON.stringify(record.parse(next(saved))));
  });
}

export async function saveAttempt(userId: string, id: string, answer: string, parentAttemptId: string | null = null) {
  const input = attempt.parse({ id, answer, parentAttemptId, caseId: caseId.value, createdAt: Date.now() });
  if (parentAttemptId && !(await readAttempt(userId, parentAttemptId))?.feedback) {
    throw new Error("Expected a graded original");
  }
  const data: RecordData = { attempt: input, runs: [], feedback: null };
  if (await storage().create(attemptPath(userId, id), JSON.stringify(record.parse(data)))) return data;
  const existing = await readAttempt(userId, id);
  if (existing?.attempt.answer !== answer || existing.attempt.parentAttemptId !== parentAttemptId) {
    throw new Error("Request ID already used");
  }
  return existing;
}

export async function grade(userId: string, id: string, evaluate = evaluateAnswer): Promise<void> {
  const original = async () => {
    const saved = await readAttempt(userId, id);
    if (!saved || saved.attempt.parentAttemptId) throw new Error("Expected an original answer");
    return saved;
  };
  const before = await original();
  if (before.feedback) return;
  const path = attemptPath(userId, id);
  await withClaim(`${path}.grading`, async commit => {
    // Nothing else changes an answer that has no feedback yet, so the claim is lock enough.
    const save = (next: (saved: RecordData) => RecordData) => commit(async inside => {
      const latest = await readAttempt(userId, id, inside);
      if (!latest) throw new Error("Attempt not found");
      await inside.write(path, JSON.stringify(record.parse(next(latest))));
    });
    // Another request graded it, or tried to, while this one waited.
    const { attempt, feedback: graded, runs } = await original();
    if (graded || runs.length !== before.runs.length) return;
    try {
      const { feedback, run } = await evaluate(attempt.answer);
      await save(latest =>
        ({ ...latest, blockedReserveUsd: undefined, runs: [...latest.runs, run], feedback: latest.feedback ?? feedback }));
    } catch (error) {
      if (error instanceof SpendLimitError) {
        await save(latest => ({ ...latest, blockedReserveUsd: error.reserveUsd }));
      }
      throw error;
    }
  }).catch(async (error: unknown) => {
    if (!(error instanceof ClaimLostError)) throw error;
    // Another server took over while this one was frozen, so wait for its result.
    if ((await original()).runs.length === before.runs.length) return grade(userId, id, evaluate);
  });
}

export async function dispute(userId: string, id: string, sentence: string) {
  const excerpt = z.string().trim().max(5000).parse(sentence);
  if (!(await readAttempt(userId, id))?.feedback) throw new Error("No result to dispute");
  await change(userId, id, saved => {
    if (!saved.attempt.answer.includes(excerpt)) throw new Error("Unknown sentence");
    return { ...saved, dispute: excerpt };
  });
}
