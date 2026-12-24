import "server-only";
import { PROMPT_VERSION } from "../evaluator/prompt";
import { live, mock } from "../evaluator/providers";
import { validate } from "../evaluator/validate";
import { loadPlan } from "../interview/plan-file";
import { advice } from "../interview/report";
import { history } from "../interview/store";
import { SpendLimitError } from "../lib/llm/budget";
import { interviewIsLive } from "../lib/llm/provider";
import { exerciseQuestion, type Loop } from "./loop";

const RUBRIC_VERSION = "retest-v1";

async function revealedIds(userId: string, sessionId: string) {
  return new Set((await history(userId, sessionId)).flatMap(event =>
    event.role === "interviewer" ? [...event.reply.revealedFactIds, ...event.reply.exhibitIds] : []));
}

export async function evaluateExercise(userId: string, loop: Loop, provider: typeof live = live) {
  const answer = loop.exercise?.answer;
  if (!answer) throw new Error("Expected a saved exercise");
  const question = exerciseQuestion(loadPlan(loop.caseId), await revealedIds(userId, loop.sessionId), loop.skill);
  const rubric = `Grade only ${loop.skill}. Sound when the answer does this: ${advice[loop.skill]}
Material error when it skips that or contradicts the case. Do not grade other skills.`;
  const offline = !interviewIsLive();
  const { output, ...meta } = offline
    ? mock({
        verdict: "insufficient_evidence",
        why_it_matters: "Practice mode cannot assess this answer.",
        one_action: advice[loop.skill],
      })
    : await provider(question, rubric, answer).catch((error: unknown) => {
        // Over the AI allowance: record the try, so only "Try feedback again" makes another call.
        if (!(error instanceof SpendLimitError)) throw error;
        return { ...mock(null), failure: "allowance" };
      });
  const result = validate(output, answer, question);
  return {
    feedback: result.value ?? null,
    run: { ...(result.error && { failure: result.error }), ...meta, promptVersion: PROMPT_VERSION, rubricVersion: RUBRIC_VERSION },
  };
}
