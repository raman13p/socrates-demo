import assert from "node:assert/strict";
import { randomUUID } from "node:crypto";
import { mkdtempSync, readdirSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import test from "node:test";
import { dispute, grade, readAttempt, saveAttempt } from "./store";

test("immutable submission survives timeout, concurrent retry, dispute and linked rewrite", async t => {
  const cwd = process.cwd();
  const dir = mkdtempSync(join(tmpdir(), "drill-"));
  process.chdir(dir);
  t.after(() => {
    process.chdir(cwd);
    rmSync(dir, { recursive: true });
  });
  const userId = "student-1";
  const id = randomUUID();
  const answer = "Check costs. Look at volume.";
  const first = await saveAttempt(userId, id, answer);
  assert.deepEqual(await saveAttempt(userId, id, answer), first);
  await assert.rejects(() => saveAttempt(userId, id, "Changed"));
  await assert.rejects(() => saveAttempt(userId, randomUUID(), " "));
  await assert.rejects(() => readAttempt(userId, "../file"));
  await assert.rejects(() => saveAttempt(userId, randomUUID(), answer, id));
  const run = { modelId: "mock", promptVersion: "1", rubricVersion: "1", usage: null, costUsd: null, latencyMs: 10 };
  await grade(userId, id, async () => {
    assert.deepEqual(await readAttempt(userId, id), first);
    return { feedback: null, run: { ...run, failure: "timeout" } };
  });
  assert.equal((await readAttempt(userId, id))?.feedback, null);
  assert.equal(readdirSync(`.data/users/${userId}/attempts`).length, 1);
  const retry = () => grade(userId, id, async () => ({
    run: { ...run, usage: { inputTokens: 0, outputTokens: 0 }, costUsd: 0 }, feedback: { verdict: "sound", why_it_matters: "Reason", one_action: "Action" },
  }));
  await Promise.all([retry(), retry()]);
  await retry();
  assert.equal((await readAttempt(userId, id))?.runs.length, 2);
  await assert.rejects(() => dispute(userId, id, "Invented"));
  await dispute(userId, id, "Check costs.");
  assert.equal((await readAttempt(userId, id))?.dispute, "Check costs.");
  const rewrite = randomUUID();
  await saveAttempt(userId, rewrite, "Check costs per meal.", id);
  assert.equal((await readAttempt(userId, rewrite))?.attempt.parentAttemptId, id);
  assert.deepEqual((await readAttempt(userId, id))?.attempt, first.attempt);
});
