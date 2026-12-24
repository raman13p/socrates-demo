/**
 * Model routing for Socrates.
 *
 * Every LLM call names a *task*, never a vendor. Each task maps to a model ID
 * in "provider/model" form (Vercel AI Gateway format), e.g.
 *   anthropic/claude-sonnet-5.5, openai/gpt-6-luna, google/gemini-4-hydrogen
 *
 * Swap a model by setting an env var. No code change needed:
 *   LLM_MODEL_DEFAULT=google/gemini-4-hydrogen       # every task
 *   LLM_MODEL_EVALUATOR=anthropic/claude-sonnet-5.5  # just one task
 */

export const LLM_TASKS = [
  "evaluator", // grades an answer, finds the one material error
  "coach", // writes the correction + rewrite prompt shown to the student
  "interviewer", // interactive case interviewer
  "guard", // cheap check that an interviewer reply does not leak private case answers
  "parser", // turns casebook text into structured case files
] as const;

export type LlmTask = (typeof LLM_TASKS)[number];

/** Fallback when no env var is set. Check current IDs in the AI Gateway model list. */
export const FALLBACK_MODEL = "anthropic/claude-sonnet-5.5";

function envKey(task: LlmTask): string {
  return `LLM_MODEL_${task.toUpperCase()}`;
}

/** The configured ID, not validated: an invalid one must fail in the call, where it is logged. */
export function configuredModelId(
  task: LlmTask,
  env: Record<string, string | undefined> = process.env,
): string {
  return env[envKey(task)] ?? env.LLM_MODEL_DEFAULT ?? FALLBACK_MODEL;
}

export function resolveModelId(
  task: LlmTask,
  env: Record<string, string | undefined> = process.env,
): string {
  const id = configuredModelId(task, env);
  if (!/^[a-z0-9-]+\/[A-Za-z0-9._:-]+$/.test(id)) {
    throw new Error(
      `Invalid model ID "${id}" for task "${task}". Use "provider/model", e.g. "openai/gpt-6-luna".`,
    );
  }
  return id;
}

/** Used when a task's own model is slow, busy or failing. Without one, the same model is tried again. */
export function backupModelId(task: LlmTask, env: Record<string, string | undefined> = process.env): string {
  return env.LLM_MODEL_BACKUP ? resolveModelId(task, { LLM_MODEL_DEFAULT: env.LLM_MODEL_BACKUP }) : resolveModelId(task, env);
}

export function describeRouting(
  env: Record<string, string | undefined> = process.env,
): Record<LlmTask, string> {
  return Object.fromEntries(
    LLM_TASKS.map((t) => [t, resolveModelId(t, env)]),
  ) as Record<LlmTask, string>;
}
