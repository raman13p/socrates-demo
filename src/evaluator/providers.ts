import { resolveModelId } from "../lib/llm/config";
import { gradingPrompt } from "./prompt";
import { verdictSchema } from "./schema";

export function mock(recorded: unknown) {
  return {
    output: recorded, modelId: "mock", latencyMs: 0,
    usage: { inputTokens: 0, outputTokens: 0 }, costUsd: 0,
  };
}

export async function live(question: string, rubric: string, answer: string) {
  const { llmObject, SpendLimitError } = await import("../lib/llm");
  const { textModel } = await import("../lib/llm/provider");
  const { tokenEstimate } = await import("../lib/llm/budget");
  const modelId = resolveModelId("evaluator");
  // Stop if usage is unavailable: the cost is then unknown.
  const cost = (usage: unknown) => tokenEstimate(usage, textModel(modelId).rates);
  const start = Date.now();
  try {
    const { object, meta } = await llmObject("evaluator", {
      ...gradingPrompt(question, rubric, answer), schema: verdictSchema,
    });
    return { output: object, ...meta, costUsd: meta.costUsd ?? cost(meta.usage) };
  } catch (error) {
    if (error instanceof SpendLimitError) throw error;
    // Structured generation can fail after billable tokens have been consumed.
    const usage = error instanceof Error && "usage" in error ? error.usage : null;
    const failure = error instanceof Error && error.name === "AI_NoObjectGeneratedError"
      ? "malformed" : "provider failure";
    return { output: null, failure, modelId, latencyMs: Date.now() - start, usage, costUsd: cost(usage) };
  }
}
