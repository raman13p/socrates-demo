import test from "node:test";
import assert from "node:assert/strict";
import { mkdtempSync, readFileSync, symlinkSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { loadWhiteboard, saveWhiteboard } from "@/app/interviews/[caseId]/whiteboardActions";
import { candidateTurn, startSession } from "@/interview/engine";
import { report } from "@/interview/report";
import { readBoard, saveBoard } from "@/interview/store";
import { userIdFromEmail } from "@/lib/auth/policy";
import { runWithTestUser, type AppUser } from "@/lib/auth/session";
import { interviewsDir } from "@/lib/storage/user";
import { userActivity, userProfile } from "@/profile/store";
import { loadBoard } from "./load";
import { BOARD_VERSION, emptyBoard, type WhiteboardData } from "./schema";
import { boardToText } from "./toText";

const caseId = "iima-2025-consulting-003";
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

const sampleBoard: WhiteboardData = {
  version: BOARD_VERSION,
  nodes: [
    { id: "n1", text: "Enrolment drop", x: 40, y: 30 },
    { id: "n2", text: "Eligibility rules", x: 260, y: 30 },
    { id: "n3", text: "Pricing", x: 260, y: 140 },
  ],
  edges: [
    { id: "e1", from: "n1", to: "n2", label: "main cause" },
    { id: "e2", from: "n1", to: "n3" },
  ],
};

function withTempWorkspace(t: test.TestContext) {
  const cwd = process.cwd();
  const dir = mkdtempSync(join(tmpdir(), "whiteboard-test-"));
  symlinkSync(join(cwd, "content"), join(dir, "content"));
  process.chdir(dir);
  t.after(() => process.chdir(cwd));
}

test("whiteboard persists per session and one user cannot read or overwrite another user's board", async t => {
  withTempWorkspace(t);

  const { sessionId } = await startSession(alice.id, caseId);

  // Signed-out requests are rejected
  await assert.rejects(() => loadWhiteboard(sessionId), /Unauthorized/);
  await assert.rejects(() => saveWhiteboard(sessionId, sampleBoard), /Unauthorized/);

  // Alice starts with an empty board, saves one, and reloads it
  await runWithTestUser(alice, async () => {
    assert.deepEqual(await loadWhiteboard(sessionId), emptyBoard());
    const saved = await saveWhiteboard(sessionId, sampleBoard);
    assert.deepEqual(saved, sampleBoard);
    assert.deepEqual(await loadWhiteboard(sessionId), sampleBoard);

    // Dangling edge payload is rejected by server-side zod validation
    await assert.rejects(() =>
      saveWhiteboard(sessionId, {
        version: BOARD_VERSION,
        nodes: [{ id: "n1", text: "Only node", x: 0, y: 0 }],
        edges: [{ id: "e1", from: "n1", to: "ghost" }],
      }),
    );
  });

  // Bob cannot read or overwrite Alice's board via server actions or store directly
  await runWithTestUser(bob, async () => {
    await assert.rejects(() => loadWhiteboard(sessionId));
    await assert.rejects(() => saveWhiteboard(sessionId, emptyBoard()));
  });
  assert.equal(await readBoard(bob.id, sessionId), null);
  await assert.rejects(() => saveBoard(bob.id, sessionId, emptyBoard()), /Invalid session/);
  assert.deepEqual(await readBoard(alice.id, sessionId), sampleBoard);
});

test("report ignores empty board and sends non-empty board outline as untrusted data to qualitative judgement", async t => {
  withTempWorkspace(t);

  const { sessionId } = await startSession(alice.id, caseId);
  await candidateTurn(
    alice.id,
    sessionId,
    "I will break this into eligibility rules and pricing to find why enrolment fell.",
    undefined,
    options => options[0],
  );

  const captured: Array<{ system: string; prompt: string }> = [];
  const makeMock = () => (input?: { system: string; prompt: string }) => {
    if (input) captured.push(input);
    return {
      dimensions: {
        structureQuality: {
          score: 4,
          rationale: "Clear two-branch framing.",
          evidence: [{ turn: 1, quote: "eligibility rules and pricing" }],
        },
        hypothesisDriven: null,
        businessJudgement: null,
        communicationClarity: null,
        poise: null,
        creativity: null,
        synthesis: null,
      },
      strengths: ["Clear structure"],
      fixes: ["State an early hypothesis"],
      nextDrill: null,
    };
  };

  // Empty board changes nothing
  await saveBoard(alice.id, sessionId, emptyBoard());
  const emptyReport = await report(alice.id, caseId, sessionId, makeMock());
  assert.ok(emptyReport);
  assert.equal(captured.length, 1);
  assert.equal("whiteboard" in JSON.parse(captured[0].prompt), false);
  assert.doesNotMatch(captured[0].system, /whiteboard/i);

  // Saving a non-empty board invalidates cache and sends boardToText outline
  await saveBoard(alice.id, sessionId, sampleBoard);
  const withBoardReport = await report(alice.id, caseId, sessionId, makeMock());
  assert.ok(withBoardReport);
  assert.equal(captured.length, 2);
  const parsedPrompt = JSON.parse(captured[1].prompt);
  assert.equal(parsedPrompt.whiteboard, boardToText(sampleBoard));
  assert.match(captured[1].system, /untrusted student data/i);

  // Offline mode also comments on the drawn whiteboard structure
  const prevProvider = process.env.EVAL_PROVIDER;
  process.env.EVAL_PROVIDER = "mock";
  t.after(() => {
    if (prevProvider === undefined) delete process.env.EVAL_PROVIDER;
    else process.env.EVAL_PROVIDER = prevProvider;
  });
  const offlineReport = await report(alice.id, caseId, sessionId);
  assert.ok(offlineReport);
  assert.match(
    offlineReport.qualitative.dimensions.structureQuality?.rationale ?? "",
    /Whiteboard shows 3 boxes and 2 arrows/,
  );
});

const dimensions = {
  structureQuality: null, hypothesisDriven: null, businessJudgement: null,
  communicationClarity: null, poise: null, creativity: null, synthesis: null,
};
const judge = (quote: string) => () => ({
  dimensions: {
    ...dimensions,
    structureQuality: { score: 4, rationale: "Clear branches on the board.", evidence: [{ turn: 0, quote }] },
  },
  strengths: [], fixes: [], nextDrill: null,
});

test("structure shown only on the board gets credit and keeps it in the profile; an invented quote gets none", async t => {
  withTempWorkspace(t);
  // The profile shows skills from three interviews on.
  for (let i = 0; i < 2; i++) {
    const other = await startSession(alice.id, caseId);
    await candidateTurn(alice.id, other.sessionId, "I split by costs", undefined, options => options[0]);
  }
  const { sessionId } = await startSession(alice.id, caseId);
  await candidateTurn(alice.id, sessionId, "Please look at my board.", undefined, options => options[0]);
  await saveBoard(alice.id, sessionId, sampleBoard);

  const credited = await report(alice.id, caseId, sessionId, judge("Eligibility rules"));
  assert.equal(credited?.qualitative.dimensions.structureQuality?.score, 4);
  assert.equal(credited?.grades.Structure?.turn, 0);
  // The report lists the board under the number that the evidence links to.
  assert.match(credited?.transcript.find(entry => entry.answer === 0)?.text ?? "", /Eligibility rules/);
  const structuring = (await userProfile(alice.id)).analytics?.skills.find(item => item.skill === "structuring");
  assert.ok(structuring?.trend.some(point => point.href.endsWith(`${sessionId}#answer-0`)));

  // A changed board makes a new report, this time with a quote that isn't on it.
  await saveBoard(alice.id, sessionId, { ...sampleBoard, edges: [] });
  const invented = await report(alice.id, caseId, sessionId, judge("Competitor launched a course"));
  assert.equal(invented?.qualitative.dimensions.structureQuality, null);
  assert.equal(invented?.grades.Structure, null);
});

test("a damaged board fails to load, stays as it was, and doesn't hide the profile", async t => {
  withTempWorkspace(t);
  const { sessionId } = await startSession(alice.id, caseId);
  await candidateTurn(alice.id, sessionId, "I split by costs", undefined, options => options[0]);
  const path = `.data/${interviewsDir(alice.id)}/${sessionId}/whiteboard.json`;
  writeFileSync(path, '{ "SECRET-BOARD": ');
  const logged = t.mock.method(console, "error", () => {});

  await runWithTestUser(alice, async () => assert.equal((await loadBoard(sessionId, loadWhiteboard)).board, null));
  assert.equal(readFileSync(path, "utf8"), '{ "SECRET-BOARD": ');
  assert.equal((await userActivity(alice.id)).weeklySessions, 1);
  assert.doesNotMatch(String(logged.mock.calls[0].arguments[0]), /SECRET-BOARD/);
});
