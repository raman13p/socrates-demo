import assert from "node:assert/strict";
import test from "node:test";
import { clearPractice, preferences } from "./audio";

test("saved choices and invalid preferences", () => {
  const values: Record<string, string> = {
    "socrates.theme": "dark", "socrates.speed": "0.9", "socrates.voice": "off",
  };
  const storage = { getItem: (key: string) => values[key] ?? null };
  assert.deepEqual(preferences(storage), { theme: "dark", speed: 0.9, voice: false });
  values["socrates.speed"] = "1.1";
  assert.equal(preferences(storage).speed, 1.1);
  assert.deepEqual(preferences({ getItem: () => "invalid" }), { theme: "system", speed: 1, voice: true });
});

test("clearing practice leaves settings and unrelated keys intact", () => {
  const removed: string[] = [];
  const storage = {
    length: 3, clear() {}, getItem: () => null, key: () => null, setItem() {},
    removeItem: (key: string) => removed.push(key),
    "interview-case": "id", "interview-case-draft": "draft", "socrates.voice": "off",
  };
  clearPractice(storage, storage);
  assert.deepEqual(removed, ["socrates.completed", "interview-case", "interview-case-draft"]);
});
