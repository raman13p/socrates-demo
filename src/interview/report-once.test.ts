import assert from "node:assert/strict";
import { randomUUID } from "node:crypto";
import { mkdtempSync, rmSync, symlinkSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import test from "node:test";
import { candidateTurn, startSession } from "./engine";
import { emptyQualitative } from "./judgements";
import { interviewCases } from "./plan";
import { reportOnce } from "./report-once";

test("two pages opened together grade the interview once and show the same report", async t => {
  const cwd = process.cwd();
  const dir = mkdtempSync(join(tmpdir(), "report-once-"));
  symlinkSync(join(cwd, "content"), join(dir, "content"));
  process.chdir(dir);
  t.after(() => {
    process.chdir(cwd);
    rmSync(dir, { recursive: true });
  });
  const caseId = [...interviewCases.keys()][0];
  const { sessionId } = await startSession("student", caseId);
  await candidateTurn("student", sessionId, "I would split profit into revenue and cost.", undefined, options => options[0]);

  let calls = 0;
  const open = () => reportOnce("student", caseId, sessionId, async () => {
    calls++;
    await new Promise(resolve => setTimeout(resolve, 60));
    return emptyQualitative();
  });
  const [first, second] = await Promise.all([open(), open()]);
  assert.ok(first);
  assert.deepEqual(first.grades, second?.grades);
  assert.equal(calls, 1);
  assert.equal(await reportOnce("student", caseId, "../escape"), null);
  assert.equal(await reportOnce("student", caseId, randomUUID()), null);
});
