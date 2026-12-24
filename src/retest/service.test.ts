import assert from "node:assert/strict";
import { randomUUID } from "node:crypto";
import { mkdtempSync, rmSync, symlinkSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import test, { type TestContext } from "node:test";
import { loadCatalog } from "../lib/cases/catalog";
import { interviewCases } from "../interview/plan";
import { loadPlan } from "../interview/plan-file";
import { startSession } from "../interview/engine";
import { append } from "../interview/store";
import type { Loop } from "./loop";
import { evaluateExercise } from "./evaluate";
import { chooseRetestCase, gradeFix } from "./service";
import { readLoop, startLoop, submitExercise } from "./store";

const caseId = "iima-2025-consulting-064";
const userId = "retest-service-user";
const exercise = { requestId: randomUUID(), answer: "Price times volume gives revenue.", createdAt: 0, runs: [], feedback: null };
const meta = { task: "evaluator" as const, modelId: "test/model", latencyMs: 3, usage: null, costUsd: 0 };

function sandbox(t: TestContext) {
  const cwd = process.cwd();
  const dir = mkdtempSync(join(tmpdir(), "retest-service-"));
  symlinkSync(join(cwd, "content"), join(dir, "content"));
  process.chdir(dir);
  t.after(() => {
    process.chdir(cwd);
    rmSync(dir, { recursive: true });
  });
}

// A finished source interview, with a later fact the interviewer released along the way.
async function sourceLoop(t: TestContext, revealed: string[] = []): Promise<Loop> {
  sandbox(t);
  const { sessionId } = await startSession(userId, caseId);
  await append(userId, sessionId, 1, {
    role: "interviewer", runs: [],
    reply: { say: "Here is more.", stage: "maths", revealedFactIds: revealed, exhibitIds: [], hint: false, done: false },
  });
  return {
    id: randomUUID(), caseId, sessionId, skill: "Maths",
    before: { level: 1, turn: 2, quote: "Revenue is 999 crore." }, createdAt: 0, retest: null, result: null, exercise,
  };
}

function env(t: TestContext, values: Record<string, string | undefined>) {
  const saved = Object.fromEntries(Object.keys(values).map(key => [key, process.env[key]]));
  const apply = (next: Record<string, string | undefined>) => {
    for (const [key, value] of Object.entries(next)) {
      if (value === undefined) delete process.env[key];
      else process.env[key] = value;
    }
  };
  apply(values);
  t.after(() => apply(saved));
}

// A fact outside the opening prompt that carries a number, so feedback citing it is checkable.
const plan = loadPlan(caseId);
const later = plan.facts.find(fact => !plan.prompt.includes(fact.text) && /\d/.test(fact.text));
const laterNumber = later?.text.match(/\d+/)?.[0];

test("practice mode abstains without calling a model", async t => {
  env(t, { EVAL_PROVIDER: "mock", AI_GATEWAY_API_KEY: "test" });
  const { feedback, run } = await evaluateExercise(userId, await sourceLoop(t), async () => assert.fail("model called"));
  assert.equal(feedback?.verdict, "insufficient_evidence");
  assert.equal(run.rubricVersion, "retest-v1");
  assert.equal(run.failure, undefined);
});

test("live grading sees revealed facts, keeps feedback citing them, and never sees the earlier answer", async t => {
  env(t, { EVAL_PROVIDER: undefined, AI_GATEWAY_API_KEY: "test" });
  assert.ok(later && laterNumber);
  const loop = await sourceLoop(t, [later.id]);
  let question = "";
  const feedback = {
    verdict: "sound" as const, quote: "Price times volume",
    why_it_matters: `You used the ${laterNumber} from the case.`, one_action: "Add units.",
  };
  const result = await evaluateExercise(userId, loop, async (q, rubric, answer) => {
    question = q;
    assert.equal(answer, exercise.answer);
    assert.match(rubric, /Grade only Maths/);
    return { output: feedback, ...meta };
  });
  assert.deepEqual(result.feedback, feedback);
  assert.equal(result.run.modelId, "test/model");
  assert.ok(question.includes(later.text));
  assert.doesNotMatch(question, /999/);
});

test("facts the interviewer never released stay out of the grader's question", async t => {
  env(t, { EVAL_PROVIDER: undefined, AI_GATEWAY_API_KEY: "test" });
  assert.ok(later);
  let question = "";
  await evaluateExercise(userId, await sourceLoop(t), async q => {
    question = q;
    return { output: { verdict: "sound", why_it_matters: "Clear.", one_action: "Add units." }, ...meta };
  });
  assert.ok(!question.includes(later.text));
});

test("live feedback that fails the checks is dropped and the failure is logged", async t => {
  env(t, { EVAL_PROVIDER: undefined, AI_GATEWAY_API_KEY: "test" });
  const loop = await sourceLoop(t);
  const invented = { verdict: "sound" as const, why_it_matters: "Revenue is 999 crore.", one_action: "Check it." };
  const result = await evaluateExercise(userId, loop, async () => ({ output: invented, ...meta }));
  assert.equal(result.feedback, null);
  assert.equal(result.run.failure, "invented fact");
  await assert.rejects(evaluateExercise(userId, { ...loop, exercise: null }), /saved exercise/);
});

test("the retest case is an unseen interview case in the same track", async t => {
  const loop = await sourceLoop(t);
  const track = loadCatalog().find(row => row.id === caseId)?.track;
  const picked = await chooseRetestCase(userId, loop);
  assert.ok(picked);
  assert.notEqual(picked.id, caseId);
  assert.ok(interviewCases.has(picked.id));
  assert.equal(picked.track, track);
  await startSession(userId, picked.id);
  assert.notEqual((await chooseRetestCase(userId, loop))?.id, picked.id);
});

test("live grading counts against the student's AI allowance and can be retried", async t => {
  env(t, { EVAL_PROVIDER: undefined, AI_GATEWAY_API_KEY: "test", LLM_DAILY_USD_PER_STUDENT: "0.000001" });
  const { caseId, sessionId, skill, before } = await sourceLoop(t);
  const { id } = await startLoop(userId, { caseId, sessionId, skill, before });
  await submitExercise(userId, id, randomUUID(), exercise.answer);
  // Outside the student's budget the call would fail and be saved as a failed run.
  await gradeFix(userId, id, "submit");
  assert.equal((await readLoop(userId, id))?.exercise?.answer, exercise.answer);
  assert.deepEqual((await readLoop(userId, id))?.exercise?.runs.map(run => run.failure), ["allowance"]);

  // The allowance is back. Only an explicit retry tries again.
  env(t, { EVAL_PROVIDER: "mock", LLM_DAILY_USD_PER_STUDENT: undefined });
  await gradeFix(userId, id, "submit");
  assert.equal((await readLoop(userId, id))?.exercise?.feedback, null);
  await gradeFix(userId, id, "retry");
  assert.ok((await readLoop(userId, id))?.exercise?.feedback);
});
