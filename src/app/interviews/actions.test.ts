import test from "node:test";
import assert from "node:assert/strict";
import { randomUUID } from "node:crypto";
import { saveSettings } from "@/app/(app)/settings/actions";
import { submitAttempt } from "@/app/drill/actions";
import { userIdFromEmail } from "@/lib/auth/policy";
import { runWithTestUser, type AppUser } from "@/lib/auth/session";
import { finishInterview, openInterview, sendAnswer } from "./actions";
import { elapsed, recordingFile } from "./audio";
import { publicCaseId } from "@/lib/cases/public-id";

const alice: AppUser = {
  id: userIdFromEmail("alice@iimb.ac.in"),
  email: "alice@iimb.ac.in",
  name: "Alice",
};
const bob: AppUser = {
  id: userIdFromEmail("bob@iimb.ac.in"),
  email: "bob@iimb.ac.in",
  name: "Bob",
};

test("signed-out users cannot invoke interview, drill or settings server actions", async () => {
  await assert.rejects(openInterview(publicCaseId("iima-2025-consulting-064"), null), /Unauthorized/);
  await assert.rejects(sendAnswer(randomUUID(), "Ready", randomUUID()), /Unauthorized/);
  await assert.rejects(finishInterview(randomUUID()), /Unauthorized/);
  const form = new FormData();
  form.set("id", randomUUID());
  form.set("answer", "Test answer");
  await assert.rejects(submitAttempt(form), /Unauthorized/);
  await assert.rejects(saveSettings({ theme: "dark", voice: false, speed: 1 }), /Unauthorized/);
});

test("only released input cells reach the client across retries and resume, and users stay isolated", async t => {
  const provider = process.env.EVAL_PROVIDER;
  process.env.EVAL_PROVIDER = "mock";
  t.after(() => {
    if (provider === undefined) delete process.env.EVAL_PROVIDER;
    else process.env.EVAL_PROVIDER = provider;
  });
  await runWithTestUser(alice, async () => {
    const id = "iima-2025-consulting-064";
    const start = await openInterview(publicCaseId(id), null);
    const session = start.sessionId;
    await assert.rejects(openInterview(publicCaseId("iima-2025-consulting-003"), session));
    await assert.rejects(sendAnswer(session, " ", randomUUID()));
    // Another signed-in user cannot open or answer Alice's session
    await assert.rejects(runWithTestUser(bob, () => openInterview(publicCaseId(id), session)));
    await assert.rejects(runWithTestUser(bob, () => sendAnswer(session, "Ready", randomUUID())));
    for (const answer of ["Ready", "Test quality", "Compare costs"]) {
      await sendAnswer(session, answer, randomUUID());
    }
    const request = randomUUID();
    const view = await sendAnswer(session, "Show me data", request);
    assert.deepEqual(await sendAnswer(session, "Show me data", request), view);
    assert.deepEqual(await openInterview(publicCaseId(id), session), view);
    assert.deepEqual(view.exhibit[1], ["Boxes", "40,000", "20,000"]);
    assert.equal(view.exhibit.length, 5);
    assert.match(view.lines.at(-1)?.text ?? "", /40,000/);
    for (const payload of [start, view]) {
      assert.doesNotMatch(JSON.stringify(payload), /80 lacs|1 crore|Total net margin|The company manufactures|branches|keyNumbers|revealedFactIds|runs|hint/);
    }
    const shoes = await openInterview(publicCaseId("iima-2025-consulting-112"), null);
    const ask = (text: string) => sendAnswer(shoes.sessionId, text, randomUUID());
    assert.deepEqual((await ask("Show me the table")).exhibit, []);
    for (const answer of ["Ready", "Segment by age", "Estimate demand"]) await ask(answer);
    const data = await ask("Show me the table");
    assert.equal(data.exhibit.length, 13);
    assert.ok(data.exhibit.every(row => row.length === 5));
    assert.doesNotMatch(JSON.stringify(data), /12\.78|2\.33|Pairs of Shoes bought/);
    await sendAnswer(session, "Compare profit", randomUUID());
    assert.equal((await sendAnswer(session, "Conclude", randomUUID())).done, true);
  });
});

test("ending from the room is saved, can be repeated and belongs to the student", async () => {
  await runWithTestUser(alice, async () => {
    const id = publicCaseId("iima-2025-consulting-064");
    const { sessionId } = await openInterview(id, null);
    await assert.rejects(runWithTestUser(bob, () => finishInterview(sessionId)), /Invalid session/);
    const ended = await finishInterview(sessionId);
    assert.equal(ended.done, true);
    assert.deepEqual(await finishInterview(sessionId), ended);
    assert.deepEqual(await openInterview(id, sessionId), ended);
    await assert.rejects(sendAnswer(sessionId, "One more thing", randomUUID()), /Interview complete/);
  });
});

test("timer and microphone PCM boundaries", async () => {
  assert.equal(elapsed(65), "01:05");
  assert.deepEqual([...new Int16Array(await recordingFile(new Float32Array([-2, 0, 2])).arrayBuffer())],
    [-32767, 0, 32767]);
});
