import assert from "node:assert/strict";
import { describe, it } from "node:test";
import { describeRouting, FALLBACK_MODEL, LLM_TASKS, resolveModelId } from "./config";

describe("resolveModelId", () => {
  it("prefers the per-task variable, then the default, then the fallback", () => {
    const env = {
      LLM_MODEL_EVALUATOR: "openai/gpt-6-luna",
      LLM_MODEL_GUARD: "google/gemini-4-hydrogen",
      LLM_MODEL_DEFAULT: "anthropic/claude-sonnet-5.5",
    };
    assert.equal(resolveModelId("evaluator", env), "openai/gpt-6-luna");
    assert.equal(resolveModelId("guard", env), "google/gemini-4-hydrogen");
    assert.equal(resolveModelId("coach", env), "anthropic/claude-sonnet-5.5");
    assert.equal(resolveModelId("coach", {}), FALLBACK_MODEL);
    assert.ok(LLM_TASKS.includes("guard"));
    assert.equal(describeRouting(env).guard, "google/gemini-4-hydrogen");
  });

  it("rejects IDs that are not provider/model", () => {
    assert.throws(() => resolveModelId("coach", { LLM_MODEL_DEFAULT: "claude" }), /Invalid model ID/);
    assert.throws(() => resolveModelId("guard", { LLM_MODEL_GUARD: "bad" }), /Invalid model ID/);
  });
});
