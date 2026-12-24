import assert from "node:assert/strict";
import { randomUUID } from "node:crypto";
import { mkdtempSync, rmSync, symlinkSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import test from "node:test";
import { removeEntry, saveEntry } from "@/app/(app)/finals/actions";
import { saveSettings } from "@/app/(app)/settings/actions";
import { disputeResult, retryEvaluation, speak, submitAttempt, submitRewrite, transcribe } from "@/app/drill/actions";
import { listEntries } from "@/finals/store";
import { openInterview, sendAnswer } from "@/app/interviews/actions";
import { GET } from "@/app/api/interviews/[sessionId]/voice/route";
import { loadWhiteboard, saveWhiteboard } from "@/app/interviews/[caseId]/whiteboardActions";
import { startSession } from "@/interview/engine";
import { loadPlan } from "@/interview/plan-file";
import { append } from "@/interview/store";
import { report } from "@/interview/report";
import { grade, readAttempt, saveAttempt } from "@/lib/attempts/store";
import { authSecret, guardRequest, userIdFromEmail } from "@/lib/auth/policy";
import { getCurrentUser, runWithTestUser, type AppUser } from "@/lib/auth/session";
import { readSettings } from "@/lib/settings/store";
import { emptyBoard } from "@/whiteboard/schema";
import { publicCaseId } from "@/lib/cases/public-id";

// The full entry-point list and which test covers each one is in entry-points.test.ts.
// Pages, sign-in, sign-out and the auth route are checked in entry-points.test.ts.

const alice: AppUser = { id: userIdFromEmail("alice@iimb.ac.in"), email: "alice@iimb.ac.in", name: "Alice" };
const bob: AppUser = { id: userIdFromEmail("bob@iimb.ac.in"), email: "bob@iimb.ac.in", name: "Bob" };
const hear = (sessionId: string) =>
  GET(new Request(`http://localhost/api/interviews/${sessionId}/voice`), { params: Promise.resolve({ sessionId }) });
const caseId = "iima-2025-consulting-064";

function inTempWorkspace(t: test.TestContext) {
  const cwd = process.cwd();
  const dir = mkdtempSync(join(tmpdir(), "socrates-access-"));
  symlinkSync(join(cwd, "content"), join(dir, "content"));
  process.chdir(dir);
  t.after(() => {
    process.chdir(cwd);
    rmSync(dir, { recursive: true, force: true });
  });
}

function answerForm(id: string, answer: string) {
  const form = new FormData();
  form.set("id", id);
  form.set("answer", answer);
  return form;
}

// A refusal must not reveal where data is stored.
const invalidSession = (error: unknown) =>
  error instanceof Error && error.message === "Invalid session" && !error.message.includes(".data");

test("every signed-in page sends a signed-out visitor to sign-in, and public pages stay open", () => {
  const signedIn = [
    "/home", "/dashboard", "/analytics", "/consulting", "/pm", "/finals", "/practice", "/progress", "/settings",
    "/learn", "/learn/consulting/frameworks", "/library", `/library/${publicCaseId(caseId)}`, "/interviews", `/interviews/${publicCaseId(caseId)}`,
    `/interviews/${publicCaseId(caseId)}/report/${randomUUID()}`, "/drill/denominator-a",
  ];
  for (const path of signedIn) {
    assert.equal(guardRequest({ pathname: path, email: null }), `/sign-in?callbackUrl=${encodeURIComponent(path)}`, path);
  }
  for (const path of ["/", "/about", "/privacy", "/terms", "/sign-in", "/api/auth/session"]) {
    assert.equal(guardRequest({ pathname: path, email: null }), null, path);
  }
});

test("signed-out visitors cannot hear an interview", async () => {
  assert.equal((await hear(randomUUID())).status, 401);
});

test("signed-out visitors cannot call any drill server action", async () => {
  const id = randomUUID();
  const form = answerForm(randomUUID(), "Answer");
  await assert.rejects(retryEvaluation(id), /Unauthorized/);
  await assert.rejects(submitRewrite(id, form), /Unauthorized/);
  await assert.rejects(disputeResult(id, form), /Unauthorized/);
  await assert.rejects(transcribe(id, new File([new Uint8Array(4)], "a.pcm")), /Unauthorized/);
  await assert.rejects(speak(id, "prompt"), /Unauthorized/);
});

test("a student cannot grade, dispute, rewrite or hear another student's drill attempt", async t => {
  inTempWorkspace(t);
  const provider = process.env.EVAL_PROVIDER;
  process.env.EVAL_PROVIDER = "mock";
  t.after(() => {
    if (provider === undefined) delete process.env.EVAL_PROVIDER;
    else process.env.EVAL_PROVIDER = provider;
  });
  const attemptId = randomUUID();
  await runWithTestUser(alice, () => assert.rejects(submitAttempt(answerForm(randomUUID(), "x".repeat(5001))), /too_big/));
  await saveAttempt(alice.id, attemptId, "Check unit economics first.");
  await grade(alice.id, attemptId);
  await runWithTestUser(bob, async () => {
    await assert.rejects(retryEvaluation(attemptId), /Expected an original answer/);
    const sentence = new FormData();
    sentence.set("sentence", "Check unit economics first.");
    await assert.rejects(disputeResult(attemptId, sentence), /No result to dispute/);
    await assert.rejects(submitRewrite(attemptId, answerForm(randomUUID(), "Rewrite")), /Expected a graded original/);
    assert.equal(await speak(attemptId, "correction"), null);
  });
  assert.equal(await readAttempt(bob.id, attemptId), null);
  const saved = await readAttempt(alice.id, attemptId);
  assert.ok(saved?.feedback);
  assert.equal(saved.dispute, undefined);
});

test("a student cannot open, answer, hear, see the report of or use the whiteboard of another student's interview", async t => {
  inTempWorkspace(t);
  const { sessionId } = await startSession(alice.id, caseId);
  await runWithTestUser(bob, async () => {
    await assert.rejects(openInterview(publicCaseId(caseId), sessionId), invalidSession);
    await assert.rejects(sendAnswer(sessionId, "Ready", randomUUID()), invalidSession);
    assert.equal((await hear(sessionId)).status, 404);
    await assert.rejects(loadWhiteboard(sessionId), invalidSession);
    await assert.rejects(saveWhiteboard(sessionId, emptyBoard()), invalidSession);
  });
  assert.equal(await report(bob.id, caseId, sessionId), null);
  await runWithTestUser(alice, async () => {
    await assert.rejects(sendAnswer(sessionId, "x".repeat(5001), randomUUID()));
    await assert.rejects(openInterview("../../etc", null));
    assert.equal((await openInterview(publicCaseId(caseId), sessionId)).sessionId, sessionId);
  });
});

test("the student hears the opening, then the latest reply, and nothing while a reply is on its way", async t => {
  inTempWorkspace(t);
  const settings = { EVAL_PROVIDER: "live", AI_GATEWAY_API_KEY: "gateway-test", LLM_MODEL_TTS: "openai/tts-1" };
  const before = Object.keys(settings).map(name => [name, process.env[name]] as const);
  const { fetch } = globalThis;
  t.after(() => {
    globalThis.fetch = fetch;
    for (const [name, value] of before) {
      if (value === undefined) delete process.env[name];
      else process.env[name] = value;
    }
  });
  Object.assign(process.env, settings);
  let spoken = "";
  globalThis.fetch = async (input, init) => {
    spoken = (await new Request(input, init).json() as { text: string }).text;
    return Response.json({ audio: Buffer.from([1, 2]).toString("base64") });
  };
  const { sessionId } = await startSession(alice.id, caseId);
  await runWithTestUser(alice, async () => {
    const opening = await hear(sessionId);
    assert.equal(opening.status, 200);
    assert.equal(opening.headers.get("Content-Type"), "audio/pcm");
    assert.deepEqual([...new Uint8Array(await opening.arrayBuffer())], [1, 2]);
    assert.equal(spoken, loadPlan(caseId).prompt);

    await append(alice.id, sessionId, 1, { role: "candidate", requestId: randomUUID(), text: "What is the goal?" });
    assert.equal((await hear(sessionId)).status, 404);

    await append(alice.id, sessionId, 2, { role: "interviewer", runs: [], reply: {
      say: "Find out why.", stage: "clarify", revealedFactIds: [], exhibitIds: [], hint: false, done: false,
    } });
    await (await hear(sessionId)).arrayBuffer();
    assert.equal(spoken, "Find out why.");
  });
});

test("signed-out visitors cannot change finals notes or settings", async () => {
  await runWithTestUser(null, async () => {
    await assert.rejects(saveEntry(new FormData()), /Unauthorized/);
    await assert.rejects(removeEntry(randomUUID()), /Unauthorized/);
    await assert.rejects(saveSettings({ theme: "dark", voice: false, speed: 1 }), /Unauthorized/);
  });
});

test("a student cannot edit or delete another student's finals note, or change their settings", async t => {
  inTempWorkspace(t);
  const form = new FormData();
  for (const [key, value] of Object.entries({ company: "Acme", role: "Associate", track: "consulting", stage: "applied" })) {
    form.set(key, value);
  }
  const { entries } = await runWithTestUser(alice, () => saveEntry(form));
  const before = await readSettings(alice.id);
  await runWithTestUser(bob, async () => {
    form.set("id", entries[0].id);
    await assert.rejects(saveEntry(form), /not found/);
    await assert.rejects(removeEntry(entries[0].id), /not found/);
    await assert.rejects(saveSettings({ theme: "dark", voice: false, speed: 1, silenceSeconds: 99 }));
    await saveSettings({ theme: "dark", voice: false, speed: 1 });
  });
  assert.deepEqual(await listEntries(alice.id), entries);
  assert.deepEqual(await readSettings(alice.id), before);
});

test("the local test sign-in and the dev secret cannot be used in production", async t => {
  const before = process.env.NODE_ENV;
  t.after(() => Object.assign(process.env, { NODE_ENV: before }));
  assert.equal(authSecret({ NODE_ENV: "production" }), undefined);
  await runWithTestUser(alice, async () => {
    assert.equal((await getCurrentUser())?.id, alice.id);
    Object.assign(process.env, { NODE_ENV: "production" });
    assert.equal(await getCurrentUser(), null, "production ignores a test user already in place");
    assert.throws(() => runWithTestUser(bob, () => null), /disabled in production/);
  });
});
