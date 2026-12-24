import assert from "node:assert/strict";
import test from "node:test";
import { parseTrack, readTrack, trackFromPath, trackHref, trackLabel, trackStorageKey, writeTrack } from "./track";

function memoryStorage() {
  const map = new Map<string, string>();
  return {
    getItem: (key: string) => map.get(key) ?? null,
    setItem: (key: string, value: string) => {
      map.set(key, value);
    },
  };
}

test("track persistence remembers last track per user and falls back safely", () => {
  const storage = memoryStorage();
  assert.equal(readTrack(storage, "u1"), "consulting");
  writeTrack(storage, "pm", "u1");
  assert.equal(readTrack(storage, "u1"), "pm");
  assert.equal(readTrack(storage, "u2"), "consulting");

  storage.setItem(trackStorageKey("u1"), "invalid-track");
  assert.equal(readTrack(storage, "u1"), "consulting");
  assert.equal(parseTrack("invalid-track"), null);
});

test("track path and label helpers map routes cleanly", () => {
  assert.equal(trackFromPath("/consulting"), "consulting");
  assert.equal(trackFromPath("/consulting/profitability"), "consulting");
  assert.equal(trackFromPath("/pm"), "pm");
  assert.equal(trackFromPath("/pm/metrics"), "pm");
  assert.equal(trackFromPath("/dashboard"), null);
  assert.equal(trackHref("consulting"), "/consulting");
  assert.equal(trackHref("pm"), "/pm");
  assert.equal(trackLabel("consulting"), "Consulting");
  assert.equal(trackLabel("pm"), "Product Management");
});
