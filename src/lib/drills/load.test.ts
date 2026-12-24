import assert from "node:assert/strict";
import test from "node:test";
import { evaluateAnswer, loadPrompt } from "./load";

test("only public meal delivery content loads", () => {
  const prompt = loadPrompt("denominator-a");
  assert.match(prompt, /Bengaluru meal subscription/);
  assert.doesNotMatch(prompt, /Private facts|Key numbers|draft-unreviewed|choosing-the-right-denominator|Strong alternative|83\.33%/);
  assert.throws(() => loadPrompt("../denominator-a"));
});

test("default recorded feedback passes evaluator validation without a key", async () => {
  delete process.env.EVAL_PROVIDER;
  const result = await evaluateAnswer("Check delivery costs.");
  assert.equal(result.run.modelId, "mock");
  assert.equal(result.feedback?.verdict, "insufficient_evidence");
  assert.doesNotMatch(JSON.stringify(result.feedback), /Private facts|choosing-the-right-denominator|rubric/i);
  process.env.EVAL_PROVIDER = "invalid";
  await assert.rejects(evaluateAnswer("Check costs."));
});
