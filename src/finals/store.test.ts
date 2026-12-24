import assert from "node:assert/strict";
import { randomUUID } from "node:crypto";
import { mkdtempSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import test from "node:test";
import { saveEntry, removeEntry } from "@/app/(app)/finals/actions";
import { userIdFromEmail } from "@/lib/auth/policy";
import { runWithTestUser, type AppUser } from "@/lib/auth/session";
import { addEntry, deleteEntry, listEntries, updateEntry } from "./store";

const alice: AppUser = { id: userIdFromEmail("alice@iimb.ac.in"), email: "alice@iimb.ac.in", name: "Alice" };
const bob: AppUser = { id: userIdFromEmail("bob@iimb.ac.in"), email: "bob@iimb.ac.in", name: "Bob" };

const input = { company: "Bain", role: "Associate Consultant", track: "consulting", stage: "applied" } as const;

function inTempDir(t: test.TestContext) {
  const cwd = process.cwd();
  const dir = mkdtempSync(join(tmpdir(), "socrates-finals-"));
  process.chdir(dir);
  t.after(() => {
    process.chdir(cwd);
    rmSync(dir, { recursive: true, force: true });
  });
}

test("entries can be added, edited and deleted", async t => {
  inTempDir(t);
  assert.deepEqual(await listEntries(alice.id), []);
  const added = await addEntry(alice.id, input);
  const edited = await updateEntry(alice.id, added.id, { ...input, stage: "offer", date: "2027-01-10", note: "Verbal offer" });
  assert.deepEqual(await listEntries(alice.id), [edited]);
  assert.equal(edited.stage, "offer");
  await deleteEntry(alice.id, added.id);
  assert.deepEqual(await listEntries(alice.id), []);
  await assert.rejects(() => deleteEntry(alice.id, added.id), /not found/);
  await assert.rejects(() => addEntry(alice.id, { ...input, company: "" }));
});

test("one student cannot read, edit or delete another's entries", async t => {
  inTempDir(t);
  const added = await addEntry(alice.id, input);
  assert.deepEqual(await listEntries(bob.id), []);
  await assert.rejects(() => updateEntry(bob.id, added.id, { ...input, stage: "rejected" }), /not found/);
  await assert.rejects(() => deleteEntry(bob.id, added.id), /not found/);
  assert.deepEqual(await listEntries(alice.id), [added]);
});

test("server actions require sign-in, validate input and stay per student", async t => {
  inTempDir(t);
  const form = new FormData();
  for (const [key, value] of Object.entries(input)) form.set(key, value);
  await assert.rejects(saveEntry(form), /Unauthorized/);
  await assert.rejects(removeEntry(randomUUID()), /Unauthorized/);

  const saved = await runWithTestUser(alice, () => saveEntry(form));
  assert.equal(saved.error, undefined);
  assert.equal(saved.entries.length, 1);
  const id = saved.entries[0].id;

  const blank = new FormData();
  blank.set("company", "");
  const invalid = await runWithTestUser(alice, () => saveEntry(blank));
  assert.equal(invalid.error, "Add the company name.");
  assert.equal(invalid.entries.length, 1);

  form.set("id", id);
  form.set("stage", "rejected");
  await assert.rejects(runWithTestUser(bob, () => saveEntry(form)), /not found/);
  await assert.rejects(runWithTestUser(bob, () => removeEntry(id)), /not found/);
  assert.equal((await runWithTestUser(bob, () => saveEntry(new FormData()))).entries.length, 0);

  const edited = await runWithTestUser(alice, () => saveEntry(form));
  assert.equal(edited.entries[0].stage, "rejected");
  assert.deepEqual(await runWithTestUser(alice, () => removeEntry(id)), []);
});
