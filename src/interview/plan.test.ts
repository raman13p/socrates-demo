import { test } from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { parsePlan } from "./plan";

function source(number: string) {
  return readFileSync(`content/cases/iima-2025-consulting-${number}/case.md`, "utf8");
}

test("pilot plans extract branches, input numbers and only table exhibits", () => {
  for (const [number, branch, value, count] of [
    ["003", "Revenue", "45", 0], ["064", "Organic", "40,000", 1], ["112", "Upper Class", "20%", 1],
  ] as const) {
    const plan = parsePlan(source(number));
    assert.ok(plan.branches.some(b => b.startsWith(branch)));
    assert.ok(plan.keyNumbers.includes(value));
    assert.equal(plan.exhibits.length, count);
    assert.ok(plan.facts.length);
    assert.ok(!plan.prompt.includes("##"));
  }
});

test("missing sections and unverified cases fail closed", () => {
  assert.throws(() => parsePlan(source("003").replace("## Recommendation", "")));
  assert.throws(() => parsePlan(source("112").replace("qa_status: clean", "qa_status: flagged")));
});
