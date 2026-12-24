import assert from "node:assert/strict";
import { randomUUID } from "node:crypto";
import { mkdirSync, mkdtempSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import test from "node:test";
import { saveAttempt } from "@/lib/attempts/store";
import { drillStatus } from "./status";

test("drill status reflects the furthest saved step and rejects invalid records", async t => {
  const cwd = process.cwd();
  const dir = mkdtempSync(join(tmpdir(), "drill-status-"));
  t.after(() => {
    process.chdir(cwd);
    rmSync(dir, { recursive: true });
  });
  process.chdir(dir);
  const userId = "student-1";
  const attempts = `.data/users/${userId}/attempts`;
  assert.equal(await drillStatus(userId), "Not started");
  mkdirSync(attempts, { recursive: true });
  writeFileSync(`${attempts}/other.json`, "{}");
  const file = `${attempts}/${randomUUID()}.json`;
  writeFileSync(file, "{}");
  await assert.rejects(() => drillStatus(userId), { name: "ZodError" });
  rmSync(file);
  const id = randomUUID();
  const original = await saveAttempt(userId, id, "First answer");
  assert.equal(await drillStatus(userId), "Attempted");
  writeFileSync(`${attempts}/${id}.json`, JSON.stringify({
    ...original,
    feedback: { verdict: "insufficient_evidence", why_it_matters: "Explain.", one_action: "How?" },
  }));
  await saveAttempt(userId, randomUUID(), "Second answer", id);
  assert.equal(await drillStatus(userId), "Rewritten");
});
