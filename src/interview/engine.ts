import "server-only";
import { randomUUID } from "node:crypto";
import { failureKind, llmObject, resolveModelId, SpendLimitError, type FailedCall } from "../lib/llm";
import { interviewIsLive } from "../lib/llm/provider";
import { refreshUserProfile } from "../profile/store";
import { boardToText } from "../whiteboard/toText";
import { checkReply, failedRun, releasable, runSemanticGuard, type GuardContext, type SemanticGuardMock } from "./guard";
import { pilot } from "./plan";
import type { Events } from "./metrics";
import { loadPlan } from "./plan-file";
import { GUARD_PROMPT_VERSION, buildTurnPrompt, PROMPT_VERSION, system } from "./prompt";
import { allowed, choices, closing, fallback, turn, type Turn } from "./rules";
import { append, claimBlocked, history, logUnusedRuns, markBlocked, MissingInterviewError, readBoard, TurnTakenError, withResend, type Run } from "./store";

export async function startSession(userId: string, caseId: string, sessionId: string = randomUUID()) {
  const plan = loadPlan(pilot.parse(caseId));
  await append(userId, sessionId, 0, { role: "start", caseId: plan.id });
  return { sessionId, prompt: plan.prompt, stage: plan.stages[0] };
}

/** What the interviewer said last, or null while an answer waits for its reply or the interview isn't this student's. */
export async function interviewerLine(userId: string, sessionId: string) {
  const events = await history(userId, sessionId).catch((error: unknown) => {
    if (error instanceof MissingInterviewError) return [];
    throw error;
  });
  const last = events.at(-1);
  if (last?.role === "start") return loadPlan(pilot.parse(last.caseId)).prompt;
  return last?.role === "interviewer" ? last.reply.say : null;
}

// A student waits for each reply, so a slow model gives way to the backup.
const INTERVIEWER_TIMEOUT_MS = 12_000;
const MAX_ATTEMPTS = 3;
// After this long, a rejected reply gives way to the prepared one instead of another try.
const LAST_RETRY_MS = 20_000;

type LegacyMock = (options: ReturnType<typeof choices>) => unknown;
type AdaptiveMock = {
  interviewer: (input: {
    system: string;
    prompt: string;
    attempt: number;
    rejectionReason?: string;
  }) => unknown | Promise<unknown>;
  guard?: SemanticGuardMock;
  guardTimeoutMs?: number;
};
type TurnMock = LegacyMock | AdaptiveMock;

// The last try starts within LAST_RETRY_MS and takes up to 40 seconds with its backups and checks.
// After this long, a turn with no reply was interrupted.
const REPLY_TIMEOUT_MS = 90_000;

// The student's last answer, when its reply was interrupted and it can be sent again.
export function interruptedAnswer(events: Events, now = Date.now()) {
  const last = events.at(-1);
  return last?.role === "candidate" && now - last.timestamp >= REPLY_TIMEOUT_MS ? last : null;
}

/** No model answered. The student's answer is saved and can be sent again, which beats a stock line that ignores it. */
export class InterviewerBusyError extends Error {
  message = "The AI interviewer is busy right now. Your answer is saved. Wait a few seconds, then press Retry send.";
}

async function savedReply(userId: string, sessionId: string, sequence: number) {
  const saved = (await history(userId, sessionId))[sequence];
  if (saved?.role !== "interviewer") throw new Error("Turn pending");
  return saved.reply;
}

async function refreshProfile(userId: string) {
  try {
    await refreshUserProfile(userId);
  } catch {
    // The reply is already saved. Report generation retries the snapshot refresh.
    console.warn("Could not refresh Progress after interview completion");
  }
}

// Ends the interview without a model, so a limit or an outage can't keep it open. Safe to repeat.
export async function endInterview(userId: string, sessionId: string): Promise<Turn> {
  const events = await history(userId, sessionId);
  const last = events.at(-1);
  if (!last || events[0].role !== "start") throw new Error("Missing session");
  if (last.role === "interviewer" && last.reply.done) return last.reply;
  const reply = closing(events.findLast(e => e.role === "interviewer")?.reply.stage ?? "clarify");
  let sequence = events.length;
  try {
    // An answer still waiting for its reply gets this one.
    if (last.role !== "candidate") {
      await append(userId, sessionId, sequence++, { role: "candidate", requestId: randomUUID(), text: "End interview" });
    }
    await append(userId, sessionId, sequence, { role: "interviewer", reply, runs: [] });
  } catch (error) {
    // Another tab or a late reply was saved first, so end after it.
    if (!(error instanceof TurnTakenError)) throw error;
    return await endInterview(userId, sessionId);
  }
  await refreshProfile(userId);
  return reply;
}

// A paused turn may be resumed after an update gave its prompt a new version, such as "interviewer-v6".
const samePrompt = (a: string, b: string) => a.replace(/-v\d+$/, "") === b.replace(/-v\d+$/, "");

export async function candidateTurn(
  userId: string,
  sessionId: string,
  text: string,
  requestId: string = randomUUID(),
  mock?: TurnMock,
) {
  const events = await history(userId, sessionId);
  const last = events.at(-1);
  const run = () => takeTurn(userId, sessionId, text, requestId, mock);
  // The second of two resends waits here, then finds the reply saved.
  return last?.role === "candidate" && last.requestId === requestId
    ? withResend(userId, sessionId, events.length - 1, run)
    : run();
}

async function takeTurn(userId: string, sessionId: string, text: string, requestId: string, mock?: TurnMock) {
  let events = await history(userId, sessionId);
  const start = events[0];
  if (start?.role !== "start") throw new Error("Missing session");
  const prior = events.findIndex(e => e.role === "candidate" && e.requestId === requestId);
  // Runs paid for before an AI limit stopped this turn; they join the reply's log when it is resent.
  let carried: Awaited<ReturnType<typeof claimBlocked>> = null;
  let answeredAt = Date.now();
  if (prior >= 0) {
    const candidate = events[prior];
    if (candidate.role !== "candidate" || candidate.text !== text) throw new Error("Request ID reused");
    const saved = events[prior + 1];
    if (saved?.role === "interviewer") return saved.reply;
    // Only a turn stopped by a limit or interrupted resumes; a resend while the first request runs stays pending.
    carried = prior === events.length - 1
      ? await claimBlocked(userId, sessionId, prior) ?? (interruptedAnswer(events) ? { runs: [], attempt: 0 } : null)
      : null;
    if (!carried) throw new Error("Turn pending");
    events = events.slice(0, -1);
    if (!carried.busy) answeredAt = candidate.timestamp;
  }
  const resume = carried !== null;
  const last = events.at(-1);
  if (last?.role === "candidate") throw new Error("Turn pending");
  if (last?.role === "interviewer" && last.reply.done) throw new Error("Interview complete");

  const plan = loadPlan(start.caseId);
  const stage = last?.role === "interviewer" ? last.reply.stage : "clarify";
  if (!resume) {
    await append(userId, sessionId, events.length, { role: "candidate", requestId, text }).catch((error: unknown) => {
      // The same answer sent twice at once: the other request is making the reply.
      if (error instanceof TurnTakenError) throw new Error("Turn pending");
      throw error;
    });
  }

  const now = Date.now();
  const entry = events.find(e => e.role === "interviewer" && e.reply.stage === stage);
  const elapsedStageMs = now - (entry ?? start).timestamp;
  const elapsedTotalMs = now - start.timestamp;
  const hints = events.filter(e => e.role === "interviewer" && e.reply.stage === stage && e.reply.hint);
  const options = choices(plan, stage, text, hints.length, elapsedStageMs);
  const runs: Run[] = carried?.runs ?? [];
  let reply: Turn = fallback(stage);

  const alreadyRevealedFactIds = new Set<string>(
    plan.facts.filter(f => f.required && f.stage === "clarify").map(f => f.id),
  );
  const alreadyRevealedExhibitIds = new Set<string>();
  const candidateHistory: string[] = [];
  const transcript: Array<{ role: "interviewer" | "candidate"; text: string; stage?: typeof stage }> = [
    { role: "interviewer", text: plan.prompt, stage: plan.stages[0] },
  ];
  for (const event of events) {
    if (event.role === "candidate") {
      candidateHistory.push(event.text);
      transcript.push({ role: "candidate", text: event.text });
    } else if (event.role === "interviewer") {
      transcript.push({ role: "interviewer", text: event.reply.say, stage: event.reply.stage });
      for (const id of event.reply.revealedFactIds) alreadyRevealedFactIds.add(id);
      for (const id of event.reply.exhibitIds) alreadyRevealedExhibitIds.add(id);
    }
  }

  const board = await readBoard(userId, sessionId);
  const whiteboardText = board ? boardToText(board) : "";
  const guardCtx: GuardContext = {
    plan,
    currentStage: stage,
    candidateText: text,
    candidateHistory,
    whiteboardText,
    alreadyRevealedFactIds,
    alreadyRevealedExhibitIds,
    hintsInStage: hints.length,
  };
  const unlocked = releasable(guardCtx);
  const safeOptions = options.filter(option => checkReply(option, guardCtx).ok);
  const advancingOption = options.find(option => option.stage !== stage);
  if (advancingOption && !safeOptions.some(option => option.stage !== stage)) {
    const requiredTexts = plan.facts
      .filter(f => f.required && f.stage === advancingOption.stage)
      .map(f => f.text);
    const neutralAdvance: Turn = {
      ...fallback(advancingOption.stage),
      say: [...requiredTexts, "How would you proceed?"].join(" "),
      revealedFactIds: advancingOption.revealedFactIds,
    };
    if (checkReply(neutralAdvance, guardCtx).ok) {
      safeOptions.unshift(neutralAdvance);
    }
  }

  if (typeof mock === "function") {
    const mockOptions = safeOptions.length ? safeOptions : [fallback(stage)];
    for (let attempt = 0; attempt < 2; attempt++) {
      const started = Date.now();
      const run: Run = {
        modelId: "mock",
        promptVersion: PROMPT_VERSION,
        rubricVersion: null,
        latencyMs: 0,
        usage: null,
        costUsd: 0,
        outcome: "failed",
      };
      runs.push(run);
      let value: unknown;
      try {
        value = await mock(mockOptions);
      } catch {
        run.latencyMs = Date.now() - started;
        continue;
      }
      run.latencyMs = Date.now() - started;
      if (allowed(value, mockOptions)) {
        const checked = checkReply(value, guardCtx);
        if (checked.ok) {
          run.outcome = "accepted";
          reply = checked.reply;
          break;
        }
      }
      run.outcome = "rejected";
    }
  } else {
    reply = safeOptions[0] ?? fallback(stage);
    const nextHintLevel = (["nudge", "pointer", "partial"] as const)[Math.min(hints.length, 2)];

    const noLiveModel = !mock && !interviewIsLive();
    if (options.length === 1 && options[0].done) {
      // Ending needs no model.
      reply = options[0];
    } else if (noLiveModel) {
      runs.push({
        modelId: "fallback",
        promptVersion: PROMPT_VERSION,
        rubricVersion: null,
        latencyMs: 0,
        usage: null,
        costUsd: 0,
        outcome: "failed",
      });
    } else {
      let rejectionReason = carried?.rejectionReason;
      for (let attempt = carried?.attempt ?? 0; attempt < MAX_ATTEMPTS; attempt++) {
        const blocked = async (error: unknown, pending?: Turn) => {
          if (error instanceof SpendLimitError) {
            await markBlocked(userId, sessionId, events.length, { runs, attempt, rejectionReason, pending });
          }
          return error;
        };
        const pending = attempt === carried?.attempt ? carried.pending : undefined;
        // The limit stopped this turn between a failed model and its backup, so carry on with the backup.
        const paused = attempt === carried?.attempt && !carried.busy ? runs.at(-1) : undefined;
        const failedBefore = (promptVersion: string) => paused?.outcome === "failed" && samePrompt(paused.promptVersion, promptVersion);
        const busy = async (pending?: Turn) => {
          await markBlocked(userId, sessionId, events.length, { runs, attempt, rejectionReason, pending, busy: true });
          return new InterviewerBusyError();
        };
        // Counted from the student's answer, so a late resend only finishes a try that had already started.
        const midTry = pending !== undefined || failedBefore(PROMPT_VERSION) || (carried?.busy && attempt === carried.attempt);
        if (attempt > 0 && !midTry && Date.now() - answeredAt > LAST_RETRY_MS) break;
        let value: unknown = pending;
        // A leak check that failed before the pause may have logged runs after it.
        let run = runs.findLast(item => samePrompt(item.promptVersion, PROMPT_VERSION));
        if (!pending || !run) {
          const started = Date.now();
          run = {
            modelId: mock ? "mock" : "unconfigured",
            promptVersion: PROMPT_VERSION,
            rubricVersion: null,
            latencyMs: 0,
            usage: null,
            costUsd: mock ? 0 : null,
            outcome: "failed",
          };
          const failures: FailedCall[] = [];

          const prompt = buildTurnPrompt(plan, {
            stage,
            elapsedStageMs,
            elapsedTotalMs,
            hintsInStage: hints.length,
            nextHintLevel,
            revealedFactIds: [...alreadyRevealedFactIds],
            revealedExhibitIds: [...alreadyRevealedExhibitIds],
            releasableFactIds: unlocked.factIds,
            releasableExhibitIds: unlocked.exhibitIds,
            lockedFactIds: plan.facts.filter(fact => !fact.required && !alreadyRevealedFactIds.has(fact.id) && !unlocked.factIds.includes(fact.id))
              .map(fact => fact.id),
            transcript,
            whiteboardText,
            candidateText: text,
            attempt,
            rejectionReason,
          });

          try {
            if (mock) {
              value = await mock.interviewer({ system, prompt, attempt, rejectionReason });
              run.latencyMs = Date.now() - started;
            } else {
              run.modelId = resolveModelId("interviewer");
              const result = await llmObject("interviewer", { system, prompt, schema: turn, timeoutMs: INTERVIEWER_TIMEOUT_MS,
                backup: failedBefore(PROMPT_VERSION) ? "only" : true, onFailure: call => failures.push(call) });
              run.modelId = result.meta.modelId;
              run.latencyMs = result.meta.latencyMs;
              run.usage = result.meta.usage;
              run.costUsd = result.meta.costUsd;
              value = result.object;
            }
            runs.push(...failures.map(call => failedRun(call, PROMPT_VERSION)), run);
          } catch (error) {
            if (error instanceof SpendLimitError) {
              // Stopped before reaching a provider, so this call has no run to log.
              runs.push(...failures.map(call => failedRun(call, PROMPT_VERSION)));
              throw await blocked(error);
            }
            // Keep provider errors (which can echo private input) out of the log.
            run.latencyMs = Date.now() - started;
            run.reason = failureKind(error);
            Object.assign(run, failures.pop());
            runs.push(...failures.map(call => failedRun(call, PROMPT_VERSION)), run);
            // The backup failed too. More tries are only for replies that were rejected.
            throw await busy();
          }
        }

        const checked = checkReply(value, guardCtx);
        if (!checked.ok) {
          run.outcome = "rejected";
          run.reason = checked.reason;
          rejectionReason = checked.reason;
          continue;
        }

        const effectiveFacts = new Set([...alreadyRevealedFactIds, ...checked.reply.revealedFactIds]);
        const effectiveExhibits = new Set([...alreadyRevealedExhibitIds, ...checked.reply.exhibitIds]);
        const guardResult = await runSemanticGuard({
          plan,
          reply: checked.reply,
          candidateHistory: [...candidateHistory, text],
          whiteboardText,
          revealedFactIds: effectiveFacts,
          revealedExhibitIds: effectiveExhibits,
          timeoutMs: mock?.guardTimeoutMs,
          backupOnly: failedBefore(GUARD_PROMPT_VERSION),
          log: failed => runs.push(failed),
          mock: mock ? (mock.guard ?? (() => ({ leaks: false, reason: "ok" }))) : undefined,
        }).catch(async (error: unknown) => {
          throw await blocked(error, checked.reply);
        });
        runs.push(guardResult.run);
        if (!guardResult.ok) {
          if (guardResult.run.outcome === "failed") throw await busy(checked.reply);
          run.outcome = "rejected";
          run.reason = guardResult.reason;
          rejectionReason = guardResult.reason;
          continue;
        }

        run.outcome = "accepted";
        reply = checked.reply;
        break;
      }
    }
  }

  try {
    await append(userId, sessionId, events.length + 1, { role: "interviewer", reply, runs });
  } catch (error) {
    // Two retries, or a retry and a late first attempt: the first reply saved is the reply.
    if (!(error instanceof TurnTakenError)) throw error;
    await logUnusedRuns(userId, sessionId, events.length + 1, runs);
    return await savedReply(userId, sessionId, events.length + 1);
  }
  if (reply.done) await refreshProfile(userId);
  return reply;
}
