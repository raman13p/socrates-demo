import assert from "node:assert/strict";
import { randomUUID } from "node:crypto";
import { existsSync, mkdirSync, mkdtempSync, rmSync, symlinkSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import test from "node:test";
import { drillStatus } from "@/app/(app)/practice/status";
import { candidateTurn, startSession } from "@/interview/engine";
import { history } from "@/interview/store";
import { saveAttempt, readAttempt } from "@/lib/attempts/store";
import { userIdFromEmail } from "@/lib/auth/policy";
import { defaultSettings, readSettings, writeSettings } from "@/lib/settings/store";
import { userProfile } from "@/profile/store";
import { migrateLegacyData } from "./user";

test("per-user stores keep interviews, profiles, drill attempts and settings isolated", async t => {
  const cwd = process.cwd();
  const dir = mkdtempSync(join(tmpdir(), "socrates-users-"));
  symlinkSync(join(cwd, "content"), join(dir, "content"));
  process.chdir(dir);
  t.after(() => {
    process.chdir(cwd);
    rmSync(dir, { recursive: true, force: true });
  });

  const alice = userIdFromEmail("alice@iimb.ac.in");
  const bob = userIdFromEmail("bob@iimb.ac.in");

  // Interviews & profile isolation
  const aliceSession = await startSession(alice, "iima-2025-consulting-003");
  await candidateTurn(alice, aliceSession.sessionId, "I split by costs", undefined, options => options[0]);
  assert.equal((await history(alice, aliceSession.sessionId)).length, 3);
  await assert.rejects(() => history(bob, aliceSession.sessionId));
  assert.equal((await userProfile(alice)).count, 1);
  assert.equal((await userProfile(bob)).count, 0);

  // Drill attempts isolation
  const attemptId = randomUUID();
  await saveAttempt(alice, attemptId, "Check unit economics.");
  assert.ok(await readAttempt(alice, attemptId));
  assert.equal(await readAttempt(bob, attemptId), null);
  assert.equal(await drillStatus(alice), "Attempted");
  assert.equal(await drillStatus(bob), "Not started");

  // Settings isolation
  assert.deepEqual(await readSettings(alice), defaultSettings);
  await writeSettings(alice, { theme: "dark", voice: false, speed: 1.1 });
  assert.deepEqual(await readSettings(alice), { theme: "dark", voice: false, speed: 1.1 });
  assert.deepEqual(await readSettings(bob), defaultSettings);
  await assert.rejects(() => readSettings("../escape"));
});

test("legacy local data migrates once to the first signed-in user only", async t => {
  const cwd = process.cwd();
  const dir = mkdtempSync(join(tmpdir(), "socrates-migrate-"));
  symlinkSync(join(cwd, "content"), join(dir, "content"));
  process.chdir(dir);
  t.after(() => {
    process.chdir(cwd);
    rmSync(dir, { recursive: true, force: true });
  });

  const sessionId = randomUUID();
  const attemptId = randomUUID();
  mkdirSync(`.data/interviews/${sessionId}`, { recursive: true });
  writeFileSync(
    `.data/interviews/${sessionId}/0.json`,
    JSON.stringify({ role: "start", caseId: "iima-2025-consulting-003", timestamp: 1000 }),
  );
  mkdirSync(".data/profiles", { recursive: true });
  writeFileSync(
    ".data/profiles/local.json",
    JSON.stringify({ count: 1, recent: [], analytics: null }),
  );
  writeFileSync(
    `.data/${attemptId}.json`,
    JSON.stringify({
      attempt: { id: attemptId, caseId: "denominator-a", answer: "Legacy answer", parentAttemptId: null, createdAt: 1000 },
      runs: [],
      feedback: null,
    }),
  );

  const first = userIdFromEmail("first@iimb.ac.in");
  const second = userIdFromEmail("second@iimb.ac.in");

  assert.equal(migrateLegacyData(first), true);
  assert.equal((await history(first, sessionId)).length, 1);
  assert.equal(existsSync(`.data/users/${first}/profile.json`), true);
  assert.equal((await readAttempt(first, attemptId))?.attempt.answer, "Legacy answer");
  assert.equal(existsSync(`.data/interviews/${sessionId}`), false);
  assert.equal(existsSync(".data/profiles/local.json"), false);
  assert.equal(existsSync(`.data/${attemptId}.json`), false);

  // Second user does not inherit legacy data or first user's data
  assert.equal(migrateLegacyData(second), false);
  assert.equal((await userProfile(second)).count, 0);
  assert.equal(await readAttempt(second, attemptId), null);
});
