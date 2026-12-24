import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import test from "node:test";
import { pilot } from "./plan";
import { loadPlan, parsePlan } from "./plan-file";

const id = "iima-2025-consulting-064";
const markdown = readFileSync(`content/cases/${id}/case.md`, "utf8");
const yaml = readFileSync(`content/interviews/${id}.yaml`, "utf8");

test("approved plans provide the staged questions, safe cells and full private case context", () => {
  const plan = loadPlan(id);
  assert.equal(pilot.parse(id), id);
  assert.equal(plan.id, id);
  assert.ok(plan.probes.clarify.length >= 2);
  assert.deepEqual(plan.exhibits[0].cells[0], ["Company", "A", "B"]);
  assert.match(plan.caseContext.prompt, /pepper spray manufacturer/i);
  assert.match(plan.caseContext.factsText, /stray dogs/i);
  assert.match(plan.caseContext.transcript, /Interviewer:/);
  assert.match(plan.caseContext.solution, /Increasing number of negative reviews/i);
  assert.match(plan.caseContext.recommendation, /Acquire company B/i);
  assert.match(plan.caseContext.exhibitsText, /Table 1/);
});

test("rejects invented facts, stages, numbers and exhibit cells", () => {
  assert.throws(() => parsePlan(markdown, yaml.replace("The company manufactures", "The company imports")), /Unknown fact/);
  assert.throws(() => parsePlan(markdown, yaml.replace("stage: clarify", "stage: later")), /stage/);
  assert.throws(() => parsePlan(markdown, yaml.replace("key_numbers:", "key_numbers:\n  - {label: extra, value: 99999, unit: boxes, tolerance: 0.05}")), /Unknown number/);
  assert.throws(() => parsePlan(markdown, yaml.replace("Bottles per box", "Invented")), /Unknown exhibit/);
});

test("a missing plan cannot be interviewed even with approved case metadata", () => {
  const missing = "missing-interview-plan";
  assert.throws(() => parsePlan(markdown.replace(id, missing)), /ENOENT/);
  assert.equal(pilot.safeParse(missing).success, false);
  assert.throws(() => loadPlan("../other"));
});

test("legacy plans inherit case style and brainstorming probes, explicit overrides are validated", () => {
  assert.equal(parsePlan(markdown, yaml).style, "interviewer-led");
  for (const type of ["profitability", "market-entry"]) {
    const source = markdown.replace("case_type: root-cause", "case_type: " + type);
    assert.equal(parsePlan(source, yaml).style, "candidate-led");
    assert.equal(parsePlan(source, "style: interviewer-led\n" + yaml).style, "interviewer-led");
  }
  assert.throws(() => parsePlan(markdown, "style: unknown\n" + yaml));
  assert.equal(parsePlan(markdown, yaml).probes.brainstorm.length, 2);
});

test("the opening includes only facts marked required for clarification", () => {
  const plan = parsePlan(markdown, yaml.replace(
    "stage: clarify", "stage: clarify\n    required: true").replace(
    "stage: analysis", "stage: analysis\n    required: true"));
  assert.equal(plan.prompt, parsePlan(markdown, yaml).prompt + " " + plan.facts[0].text);
});

test("accepts a case whose has_tree is null, as in the PM casebooks", () => {
  const unknownTree = markdown.replace(/^has_tree:.*$/m, "has_tree: null");
  assert.match(unknownTree, /^has_tree: null$/m);
  assert.equal(parsePlan(unknownTree, yaml).id, parsePlan(markdown, yaml).id);
});
