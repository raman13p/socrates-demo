import assert from "node:assert/strict";
import { randomUUID } from "node:crypto";
import { execFile } from "node:child_process";
import { mkdirSync, mkdtempSync, readdirSync, readFileSync, rmSync, symlinkSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { setTimeout as sleep } from "node:timers/promises";
import { createRequire } from "node:module";
import { pathToFileURL } from "node:url";
import test, { type TestContext } from "node:test";
import { promisify } from "node:util";
import { openInterview } from "../app/interviews/actions";
import { runWithTestUser } from "../lib/auth/session";
import { prepareRetest } from "./resume";
import { interviewCases } from "../interview/plan";
import { append, DamagedInterviewError } from "../interview/store";
import { publicCaseId } from "../lib/cases/public-id";
import { interviewsDir, retestsDir } from "../lib/storage/user";
import type { Loop } from "./loop";
import {
  finishLoop, gradeExercise, loopForRetest, loopForSession, readLoop, openRetest, retestSession, seenCases,
  startLoop, startRetest, submitExercise,
} from "./store";

const [source, other] = [...interviewCases.keys()];
const userId = "student-1";
const before = { level: 1, turn: 2, quote: "Profit is up." };
const run = { modelId: "mock", promptVersion: "1", rubricVersion: "retest-v1", usage: null, costUsd: 0, latencyMs: 5 };
const feedback = { verdict: "sound" as const, why_it_matters: "Clear.", one_action: "Keep going." };

function sandbox(t: TestContext) {
  const cwd = process.cwd();
  const dir = mkdtempSync(join(tmpdir(), "retest-"));
  process.chdir(dir);
  t.after(() => {
    process.chdir(cwd);
    rmSync(dir, { recursive: true });
  });
}

async function interview(caseId: string, done: boolean, id: string = randomUUID()) {
  await append(userId, id, 0, { role: "start", caseId });
  await append(userId, id, 1, {
    role: "interviewer", runs: [],
    reply: { say: "Thanks.", stage: "synthesis", revealedFactIds: [], exhibitIds: [], hint: false, done },
  });
  return id;
}

test("an unfinished loop is found again for its report and resumes instead of restarting", async t => {
  sandbox(t);
  const sessionId = randomUUID();
  const loop = await startLoop(userId, { caseId: source, sessionId, skill: "Maths", before });
  assert.deepEqual(await startLoop(userId, { caseId: source, sessionId, skill: "Structure", before }), loop);
  assert.deepEqual(await loopForSession(userId, sessionId), loop);
  assert.equal(await loopForSession(userId, randomUUID()), null);
  assert.equal(await loopForSession("student-2", sessionId), null);
  await assert.rejects(() => readLoop(userId, "../escape"));
});

test("the exercise is saved before grading, and submitting twice is safe", async t => {
  sandbox(t);
  const { id } = await startLoop(userId, { caseId: source, sessionId: randomUUID(), skill: "Maths", before });
  const requestId = randomUUID();
  const saved = await submitExercise(userId, id, requestId, " 40 x 3 = 120 ");
  assert.deepEqual(await submitExercise(userId, id, requestId, "40 x 3 = 120"), saved);
  await assert.rejects(() => submitExercise(userId, id, randomUUID(), "Different"), /already submitted/);
  await assert.rejects(() => submitExercise(userId, randomUUID(), randomUUID(), "x"), /Unknown loop/);

  let calls = 0;
  const evaluate = async () => {
    calls++;
    assert.equal((await readLoop(userId, id))?.exercise?.answer, "40 x 3 = 120");
    return { feedback, run };
  };
  await Promise.all([gradeExercise(userId, id, evaluate, "submit"), gradeExercise(userId, id, evaluate, "submit")]);
  await gradeExercise(userId, id, evaluate, "submit");
  assert.equal(calls, 1);
  assert.deepEqual((await readLoop(userId, id))?.exercise?.feedback, feedback);
  assert.equal((await readLoop(userId, id))?.exercise?.runs.length, 1);
});

test("concurrent submissions across isolated workers only invoke the evaluator once", async t => {
  sandbox(t);
  const { id } = await startLoop(userId, { caseId: source, sessionId: randomUUID(), skill: "Maths", before });
  await submitExercise(userId, id, randomUUID(), "40 x 3 = 120");
  const loadWorker = (tag: string): Promise<typeof import("./store")> =>
    import(new URL(`./store.ts?worker=${tag}`, import.meta.url).href);
  const [workerA, workerB] = await Promise.all([loadWorker("a"), loadWorker("b")]);
  assert.notEqual(workerA, workerB);

  let calls = 0;
  const evaluate = async () => {
    calls++;
    await new Promise(resolve => setTimeout(resolve, 40));
    return { feedback, run };
  };
  await Promise.all([
    workerA.gradeExercise(userId, id, evaluate, "submit"),
    workerB.gradeExercise(userId, id, evaluate, "submit"),
  ]);
  assert.equal(calls, 1);
  assert.equal((await readLoop(userId, id))?.exercise?.runs.length, 1);
  assert.deepEqual((await readLoop(userId, id))?.exercise?.feedback, feedback);
});

test("a slow evaluator keeps its claim, so another worker doesn't pay for a second call", async t => {
  sandbox(t);
  const { id } = await startLoop(userId, { caseId: source, sessionId: randomUUID(), skill: "Maths", before });
  await submitExercise(userId, id, randomUUID(), "40 x 3 = 120");
  t.mock.timers.enable({ apis: ["setInterval", "Date"], now: Date.now() });
  let calls = 0;
  let finish = () => {};
  const evaluate = async () => {
    calls++;
    await new Promise<void>(resolve => { finish = resolve; });
    return { feedback, run };
  };
  const first = gradeExercise(userId, id, evaluate, "submit");
  // The claim is taken, then renewed, while the evaluator is still busy.
  while (!calls) await sleep(5);
  t.mock.timers.tick(200_000);
  const claim = `.data/${retestsDir(userId)}/${id}.json.grading`;
  while (Date.now() - JSON.parse(readFileSync(claim, "utf8")).at > 10_000) await sleep(5);
  const second = gradeExercise(userId, id, evaluate, "submit");
  await sleep(100);
  assert.equal(calls, 1);
  finish();
  await Promise.all([first, second]);
  assert.equal((await readLoop(userId, id))?.exercise?.runs.length, 1);
  assert.deepEqual(readdirSync(`.data/${retestsDir(userId)}`), [`${id}.json`]);
});

test("a claim left by a crashed worker expires", async t => {
  sandbox(t);
  const { id } = await startLoop(userId, { caseId: source, sessionId: randomUUID(), skill: "Maths", before });
  await submitExercise(userId, id, randomUUID(), "40 x 3 = 120");
  const claim = `.data/${retestsDir(userId)}/${id}.json.grading`;
  writeFileSync(claim, JSON.stringify({ token: randomUUID(), at: 0 }));
  await gradeExercise(userId, id, async () => ({ feedback, run }), "submit");
  assert.deepEqual((await readLoop(userId, id))?.exercise?.feedback, feedback);
});

test("separate processes starting the same fix share one loop and keep one answer", async t => {
  const cwd = process.cwd();
  const store = join(cwd, "src/retest/store.ts");
  const tsx = pathToFileURL(createRequire(join(process.cwd(), "package.json")).resolve("tsx")).href;
  sandbox(t);
  const sessionId = randomUUID();
  const outputs = await Promise.all(["first", "second", "third", "fourth"].map(answer => promisify(execFile)(
    process.execPath, ["--conditions=react-server", "--import", tsx, "--input-type=module", "-e", `
      const { startLoop, submitExercise } = await import(${JSON.stringify(store)});
      process.chdir(${JSON.stringify(process.cwd())});
      const loop = await startLoop("${userId}", ${JSON.stringify({ caseId: source, sessionId, skill: "Maths", before })});
      try {
        await submitExercise("${userId}", loop.id, crypto.randomUUID(), "${answer}");
        console.log("${answer}");
      } catch (error) {
        if (!/already submitted/.test(error.message)) throw error;
      }`], { cwd })));
  const saved = outputs.map(output => output.stdout.trim()).filter(Boolean);
  assert.equal(saved.length, 1);
  assert.equal(readdirSync(`.data/${retestsDir(userId)}`).length, 1);
  assert.equal((await loopForSession(userId, sessionId))?.exercise?.answer, saved[0]);
});

test("a failed grading keeps the answer and can be retried", async t => {
  sandbox(t);
  const { id } = await startLoop(userId, { caseId: source, sessionId: randomUUID(), skill: "Synthesis", before });
  const requestId = randomUUID();
  let calls = 0;
  const evaluate = async () => {
    calls++;
    return calls === 1 ? { feedback: null, run: { ...run, failure: "malformed" } } : { feedback, run };
  };
  for (let i = 0; i < 2; i++) {
    await submitExercise(userId, id, requestId, "Recommend raising prices.");
    await gradeExercise(userId, id, evaluate, "submit");
  }
  assert.equal(calls, 1);
  assert.equal((await readLoop(userId, id))?.exercise?.feedback, null);
  await gradeExercise(userId, id, evaluate, "retry");
  assert.equal(calls, 2);
  assert.equal((await readLoop(userId, id))?.exercise?.runs.length, 2);
  assert.deepEqual((await readLoop(userId, id))?.exercise?.feedback, feedback);
});

test("the retest keeps the interview it opened and gives before and after once done", async t => {
  sandbox(t);
  const sessionId = await interview(source, true);
  const loop = await startLoop(userId, { caseId: source, sessionId, skill: "Maths", before });
  await assert.rejects(() => startRetest(userId, loop.id, async () => other), /exercise first/);
  await submitExercise(userId, loop.id, randomUUID(), "40 x 3 = 120");
  const started = await startRetest(userId, loop.id, async () => other);
  assert.deepEqual(await startRetest(userId, loop.id, async () => source), started);
  assert.equal(await retestSession(userId, started), null);
  await assert.rejects(() => finishLoop(userId, loop.id, null), /not started/);

  assert.deepEqual(await seenCases(userId), new Set([source, other]));
  const opened = await openRetest(userId, loop.id, () => assert.fail("case is unseen"), (caseId, id) => interview(caseId, false, id));
  assert.ok(opened);
  const retestId = opened.sessionId;
  assert.deepEqual(await openRetest(userId, loop.id, () => assert.fail("case is unseen"), () => assert.fail("already open")), { caseId: other, sessionId: retestId });
  const linked = await readLoop(userId, loop.id);
  assert.ok(linked);
  assert.deepEqual(await retestSession(userId, linked), { sessionId: retestId, done: false });
  await assert.rejects(() => finishLoop(userId, loop.id, null), /not finished/);
  assert.deepEqual(await seenCases(userId), new Set([source, other]));
  await append(userId, retestId, 2, {
    role: "interviewer", runs: [],
    reply: { say: "That's all.", stage: "synthesis", revealedFactIds: [], exhibitIds: [], hint: false, done: true },
  });
  const separate = await interview(other, true);
  assert.deepEqual(await retestSession(userId, linked), { sessionId: retestId, done: true });

  assert.equal((await loopForRetest(userId, retestId))?.id, loop.id);
  assert.equal(await loopForRetest(userId, sessionId), null);
  assert.equal(await loopForRetest(userId, separate), null);
  assert.equal(await loopForRetest(userId, randomUUID()), null);

  const after = { level: 3, turn: 4, quote: "Revenue is 120." };
  const finished = await finishLoop(userId, loop.id, after);
  assert.equal(finished.result?.outcome, "improved");
  assert.deepEqual(finished.result?.after, after);
  assert.deepEqual(await finishLoop(userId, loop.id, null), finished);
});

test("a new tab restores the unfinished interview and its transcript", async t => {
  const content = join(process.cwd(), "content");
  sandbox(t);
  symlinkSync(content, "content", "dir");
  const loop = await startLoop(userId, { caseId: source, sessionId: randomUUID(), skill: "Maths", before });
  await submitExercise(userId, loop.id, randomUUID(), "40 x 3 = 120");
  await startRetest(userId, loop.id, async () => other);
  const opened = await openRetest(userId, loop.id, () => assert.fail("case is unseen"), (caseId, id) => interview(caseId, false, id));
  assert.ok(opened);
  const existing = opened.sessionId;
  await append(userId, existing, 2, { role: "candidate", text: "What changed?", requestId: randomUUID() });

  const tab = new Map<string, string>();
  prepareRetest({ setItem: tab.set.bind(tab) }, userId, publicCaseId(other), existing);
  const room = await runWithTestUser({ id: userId, name: "Student", email: "student@example.com" },
    () => openInterview(publicCaseId(other), tab.get(`interview-${userId}-${publicCaseId(other)}`) ?? null));
  assert.equal(room.sessionId, existing);
  assert.deepEqual(room.lines.at(-1), { candidate: true, text: "What changed?" });
});

test("two fixes never get the same retest case, and a case can run out", async t => {
  sandbox(t);
  const [first, second] = await Promise.all(["Maths", "Structure"].map(async skill => {
    const loop = await startLoop(userId, { caseId: source, sessionId: randomUUID(), skill: skill as Loop["skill"], before });
    await submitExercise(userId, loop.id, randomUUID(), "40 x 3 = 120");
    return loop;
  }));
  const unseen = async () => {
    const seen = await seenCases(userId);
    return [other].find(caseId => !seen.has(caseId));
  };
  assert.equal((await startRetest(userId, first.id, unseen)).retest?.caseId, other);
  await assert.rejects(() => startRetest(userId, second.id, unseen), /No unseen case/);
});

test("a chosen case the student opens elsewhere first is replaced, or given up when none is left", async t => {
  sandbox(t);
  const third = "third-case";
  const open = async (next: string | undefined) => {
    const loop = await startLoop(userId, { caseId: source, sessionId: randomUUID(), skill: "Maths", before });
    await submitExercise(userId, loop.id, randomUUID(), "40 x 3 = 120");
    await startRetest(userId, loop.id, async () => other);
    await interview(other, true);
    let session = "";
    const opened = await openRetest(userId, loop.id, async () => next, async (_, id) => { session = id; });
    return { id: loop.id, session, opened };
  };
  const replaced = await open(third);
  assert.deepEqual(replaced.opened, { caseId: third, sessionId: replaced.session });
  const none = await open(undefined);
  assert.equal(none.opened, null);
  assert.equal((await readLoop(userId, none.id))?.retest, null);
});

test("another retest on a case that was withdrawn doesn't break a report", async t => {
  sandbox(t);
  const loop = await startLoop(userId, { caseId: source, sessionId: randomUUID(), skill: "Maths", before });
  await submitExercise(userId, loop.id, randomUUID(), "40 x 3 = 120");
  await startRetest(userId, loop.id, async () => "withdrawn-case");
  await openRetest(userId, loop.id, () => assert.fail("case is unseen"), async (_, id) => {
    mkdirSync(`.data/${interviewsDir(userId)}/${id}`, { recursive: true });
    writeFileSync(`.data/${interviewsDir(userId)}/${id}/0.json`, '{"role":"start","caseId":"withdrawn-case","timestamp":1}');
  });
  assert.equal(await loopForRetest(userId, randomUUID()), null);
});

test("a retest without a grade for the skill reports too little evidence", async t => {
  sandbox(t);
  const loop = await startLoop(userId, { caseId: source, sessionId: randomUUID(), skill: "Hypothesis", before });
  await submitExercise(userId, loop.id, randomUUID(), "Prices fell.");
  await startRetest(userId, loop.id, async () => other);
  await openRetest(userId, loop.id, () => assert.fail("case is unseen"), (caseId, id) => interview(caseId, true, id));
  assert.equal((await finishLoop(userId, loop.id, null)).result?.outcome, "insufficient");
});

test("a retest whose saved interview is damaged says so instead of crashing", async t => {
  sandbox(t);
  const loop = await startLoop(userId, { caseId: source, sessionId: randomUUID(), skill: "Maths", before });
  await submitExercise(userId, loop.id, randomUUID(), "40 x 3 = 120");
  await startRetest(userId, loop.id, async () => other);
  const opened = await openRetest(userId, loop.id, () => assert.fail("case is unseen"), (caseId, id) => interview(caseId, true, id));
  assert.ok(opened);
  const linked = await readLoop(userId, loop.id);
  assert.ok(linked);
  for (const damage of ["{", '{"role":"nobody"}']) {
    writeFileSync(`.data/${interviewsDir(userId)}/${opened.sessionId}/1.json`, damage);
    await assert.rejects(() => retestSession(userId, linked), DamagedInterviewError);
  }
});
