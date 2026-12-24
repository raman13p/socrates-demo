import assert from "node:assert/strict";
import test from "node:test";
import { prepareRetest } from "./resume";

test("a fresh tab passes the unfinished session to Room", () => {
  const tab = new Map<string, string>();
  const storage = { setItem: tab.set.bind(tab) };
  prepareRetest(storage, "student", "case", "unfinished");
  assert.equal(tab.get("interview-student-case"), "unfinished");
});
