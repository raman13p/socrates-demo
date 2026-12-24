import assert from "node:assert/strict";
import { mkdtempSync, rmSync, symlinkSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import test from "node:test";
import { candidateTurn, startSession } from "@/interview/engine";
import { interviewsDir } from "@/lib/storage/user";
import { userActivity } from "./store";

test("a damaged report is skipped and logged without its contents; the other interviews still load", async t => {
  const cwd = process.cwd();
  const dir = mkdtempSync(join(tmpdir(), "profile-store-"));
  symlinkSync(join(cwd, "content"), join(dir, "content"));
  process.chdir(dir);
  t.after(() => {
    process.chdir(cwd);
    rmSync(dir, { recursive: true, force: true });
  });

  const userId = "damaged-report-student";
  for (const answer of ["I split by costs", "I split by revenue"]) {
    const { sessionId } = await startSession(userId, "iima-2025-consulting-003");
    await candidateTurn(userId, sessionId, answer, undefined, options => options[0]);
    if (answer.includes("revenue")) {
      writeFileSync(`.data/${interviewsDir(userId)}/${sessionId}/report-v1.json`, '{ "SECRET-ANSWER": ');
    }
  }
  const logged = t.mock.method(console, "error", () => {});

  assert.equal((await userActivity(userId)).weeklySessions, 2);
  assert.equal(logged.mock.callCount(), 1);
  const message = String(logged.mock.calls[0].arguments[0]);
  assert.match(message, /report-v1\.json/);
  assert.doesNotMatch(message, /SECRET-ANSWER/);
});
