import "server-only";
import { createHash, randomUUID } from "node:crypto";
import { z } from "zod";
import type { verdictSchema } from "../evaluator/schema";
import { DamagedInterviewError, history, MissingInterviewError } from "../interview/store";
import { storage } from "../lib/storage";
import { ClaimLostError, withClaim } from "../lib/storage/claim";
import type { Storage } from "../lib/storage/types";
import { interviewsDir, retestsDir } from "../lib/storage/user";
import { compareSkill, loopSchema, type ExerciseRun, type Grade, type Loop } from "./loop";

function path(userId: string, id: string) {
  return `${retestsDir(userId)}/${z.uuid().parse(id)}.json`;
}

export async function readLoop(userId: string, id: string): Promise<Loop | null> {
  const saved = await storage().read(path(userId, id));
  return saved === null ? null : loopSchema.parse(JSON.parse(saved));
}

type Save = (loop: Loop, check?: (inside: Storage) => Promise<void>) => Promise<void>;

// Every change to a student's loops reads, checks and writes under this claim.
function locked<T>(userId: string, run: (save: Save) => Promise<T>) {
  return withClaim(`${retestsDir(userId)}/changes.claim`, commit => run((loop, check) => {
    const body = JSON.stringify(loopSchema.parse(loop));
    return commit(async inside => {
      await check?.(inside);
      await inside.write(path(userId, loop.id), body);
    });
  }));
}

async function required(userId: string, id: string) {
  const loop = await readLoop(userId, id);
  if (!loop) throw new Error("Unknown loop");
  return loop;
}

async function loops(userId: string) {
  const saved = await storage().find(retestsDir(userId));
  return saved.filter(({ path }) => path.endsWith(".json")).map(({ body }) => loopSchema.parse(JSON.parse(body)));
}

export async function loopForSession(userId: string, sessionId: string): Promise<Loop | null> {
  return (await loops(userId)).find(loop => loop.sessionId === sessionId) ?? null;
}

// The retest's own report links back to the comparison, since the interview screen only leads to reports.
export async function loopForRetest(userId: string, sessionId: string): Promise<Loop | null> {
  const loop = (await loops(userId)).find(item => item.retest?.sessionId === sessionId);
  return loop && (await retestSession(userId, loop))?.done ? loop : null;
}

// One loop per report, so pressing "Fix this" again resumes it.
export function startLoop(userId: string, input: Pick<Loop, "caseId" | "sessionId" | "skill" | "before">) {
  return locked(userId, async save => {
    const existing = await loopForSession(userId, input.sessionId);
    if (existing) return existing;
    const loop = loopSchema.parse({
      ...input, id: randomUUID(), createdAt: Date.now(), exercise: null, retest: null, result: null,
    });
    await save(loop);
    return loop;
  });
}

export async function submitExercise(userId: string, id: string, requestId: string, answer: string) {
  const text = z.string().trim().min(1).max(5000).parse(answer);
  return locked(userId, async save => {
    const loop = await required(userId, id);
    if (loop.exercise) {
      if (loop.exercise.requestId === requestId && loop.exercise.answer === text) return loop;
      throw new Error("Exercise already submitted");
    }
    loop.exercise = { requestId: z.uuid().parse(requestId), answer: text, createdAt: Date.now(), runs: [], feedback: null };
    await save(loop);
    return loop;
  });
}

type Evaluate = (loop: Loop) => Promise<{ feedback: z.infer<typeof verdictSchema> | null; run: ExerciseRun }>;

export async function gradeExercise(userId: string, id: string, evaluate: Evaluate, intent: "submit" | "retry"): Promise<void> {
  const saved = async () => {
    const { exercise } = await required(userId, id);
    if (!exercise) throw new Error("Expected a saved exercise");
    return exercise;
  };
  const tries = (await saved()).runs.length;
  if (intent === "submit" && tries) return;
  await withClaim(`${path(userId, id)}.grading`, async (_, stillMine) => {
    // Another request graded it, or tried to, while this one waited.
    const { feedback: graded, runs } = await saved();
    if (graded || runs.length !== tries) return;
    const { feedback, run } = await evaluate(await required(userId, id));
    await locked(userId, async save => {
      const latest = await required(userId, id);
      if (!latest.exercise) throw new Error("Expected a saved exercise");
      latest.exercise.runs.push(run);
      latest.exercise.feedback ??= feedback;
      await save(latest, stillMine);
    });
  }).catch(async (error: unknown) => {
    if (!(error instanceof ClaimLostError)) throw error;
    // Another server took over while this one was frozen, so wait for its result.
    if ((await saved()).runs.length === tries) return gradeExercise(userId, id, evaluate, intent);
  });
}

const start = z.object({ role: z.literal("start"), caseId: z.string() });

async function openedCases(userId: string) {
  return (await storage().find(interviewsDir(userId), ["0.json"]))
    .map(({ body }) => start.parse(JSON.parse(body)).caseId);
}

// Opening a case, or being given it as a retest, counts as having seen it.
export async function seenCases(userId: string) {
  return new Set([...await openedCases(userId), ...(await loops(userId)).flatMap(loop => loop.retest?.caseId ?? [])]);
}

type ChooseCase = (loop: Loop) => Promise<string | undefined>;

// The case is chosen under the claim, so two fixes started together can't get the same one.
export function startRetest(userId: string, id: string, chooseCase: ChooseCase) {
  return locked(userId, async save => {
    const loop = await required(userId, id);
    if (loop.retest) return loop;
    if (!loop.exercise) throw new Error("Do the exercise first");
    const caseId = await chooseCase(loop);
    if (!caseId) throw new Error("No unseen case needs this skill");
    loop.retest = { caseId, startedAt: Date.now(), sessionId: null };
    await save(loop);
    return loop;
  });
}

// The same for every try, so if saving the loop fails after the interview started, the next try finds that interview.
function retestSessionId(loop: Loop, caseId: string) {
  const hash = createHash("sha256").update(`${loop.id} ${caseId}`).digest("hex");
  return `${hash.slice(0, 8)}-${hash.slice(8, 12)}-4${hash.slice(13, 16)}-8${hash.slice(17, 20)}-${hash.slice(20, 32)}`;
}

// The interview starts when the student opens it, so its timer doesn't count time on this page.
// The retest keeps that one interview, whatever else the student opens on the same case.
// If the student opened the chosen case elsewhere first, it no longer tests anything, so another
// is chosen. Null means no unseen case is left, and the loop goes back to waiting for one.
export function openRetest(
  userId: string, id: string, chooseCase: ChooseCase, startInterview: (caseId: string, sessionId: string) => Promise<unknown>,
) {
  return locked(userId, async save => {
    const loop = await required(userId, id);
    if (!loop.retest) return null;
    if (!loop.retest.sessionId) {
      const started = (caseId: string) => storage().read(`${interviewsDir(userId)}/${retestSessionId(loop, caseId)}/0.json`);
      let resuming = await started(loop.retest.caseId) !== null;
      if (!resuming && (await openedCases(userId)).includes(loop.retest.caseId)) {
        const caseId = await chooseCase(loop);
        if (!caseId) {
          loop.retest = null;
          await save(loop);
          return null;
        }
        loop.retest.caseId = caseId;
        // Saved first, so a later try continues with this case.
        await save(loop);
        resuming = await started(caseId) !== null;
      }
      const sessionId = retestSessionId(loop, loop.retest.caseId);
      if (!resuming) await startInterview(loop.retest.caseId, sessionId);
      loop.retest.sessionId = sessionId;
      await save(loop);
    }
    return { caseId: loop.retest.caseId, sessionId: loop.retest.sessionId };
  });
}

export async function retestSession(userId: string, loop: Loop) {
  const sessionId = loop.retest?.sessionId;
  if (!sessionId) return null;
  const events = await history(userId, sessionId).catch((error: unknown) => {
    throw error instanceof MissingInterviewError ? new DamagedInterviewError(undefined, { cause: error }) : error;
  });
  const last = events.findLast(event => event.role === "interviewer");
  return { sessionId, done: last?.reply.done ?? false };
}

export function finishLoop(userId: string, id: string, after: Grade | null) {
  return locked(userId, async save => {
    const loop = await required(userId, id);
    if (loop.result) return loop;
    const session = await retestSession(userId, loop);
    if (!session) throw new Error("Retest not started");
    if (!session.done) throw new Error("Retest not finished");
    loop.result = { after, outcome: compareSkill(loop.before, after), finishedAt: Date.now() };
    await save(loop);
    return loop;
  });
}
