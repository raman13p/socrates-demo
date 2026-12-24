import assert from "node:assert/strict";
import { mkdtempSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import test from "node:test";
import { checkJourneys, loadJourney, loadJourneys, parseJourney } from "./load";

const refs = {
  learnSlugs: new Set(["profit-tree", "issue-trees", "market-sizing", "case-maths"]),
  caseIds: new Set(["case-1", "case-2", "case-3"]),
};

const validYaml = `
title: "Consulting Foundations"
track: consulting
source: "IIMA Consulting Casebook 2025-26, pre-case chapters"
modules:
  - id: profitability
    title: "Profitability analysis"
    order: 2
    summary: "Break profit drops into revenue and cost trees."
    learn:
      - profit-tree
      - case-maths
    prerequisites:
      - foundations
    practice:
      - case-1
      - case-2
    checkpoint:
      - question: "What are the two top-level branches of profit?"
        answer: "Revenue and cost."
      - "Why check whether a problem is industry-wide or company-specific?"
  - id: foundations
    title: "Structuring foundations"
    order: 1
    summary: "Build MECE issue trees before diving into data."
    learn:
      - issue-trees
    prerequisites: []
    practice: []
    checkpoint:
      - "What makes an issue tree MECE?"
      - "When should you state an initial hypothesis?"
`;

test("parseJourney validates valid YAML, sorts modules by order, and normalizes checkpoints", () => {
  const journey = parseJourney(validYaml, "iima-consulting", refs);
  assert.equal(journey.id, "iima-consulting");
  assert.equal(journey.track, "consulting");
  assert.deepEqual(
    journey.modules.map(mod => mod.id),
    ["foundations", "profitability"],
  );
  assert.deepEqual(journey.modules[0].checkpoint, [
    { question: "What makes an issue tree MECE?" },
    { question: "When should you state an initial hypothesis?" },
  ]);
  assert.deepEqual(journey.modules[1].checkpoint, [
    { question: "What are the two top-level branches of profit?", answer: "Revenue and cost." },
    { question: "Why check whether a problem is industry-wide or company-specific?" },
  ]);
});

test("parseJourney accepts a matching optional id and rejects a mismatched id", () => {
  const withId = `id: iima-consulting\n${validYaml}`;
  assert.equal(parseJourney(withId, "iima-consulting", refs).id, "iima-consulting");
  assert.throws(
    () => parseJourney(withId, "iimb-consulting", refs),
    /Journey ID mismatch/,
  );
});

test("parseJourney fails loudly on unknown learn slug", () => {
  const badSlugYaml = validYaml.replace("issue-trees", "nonexistent-article");
  assert.throws(
    () => parseJourney(badSlugYaml, "iima-consulting", refs),
    /Unknown learn slug "nonexistent-article"/,
  );
});

test("parseJourney fails loudly on unknown practice case id", () => {
  const badCaseYaml = validYaml.replace("case-2", "unknown-case-999");
  assert.throws(
    () => parseJourney(badCaseYaml, "iima-consulting", refs),
    /Unknown case ID "unknown-case-999"/,
  );
});

test("parseJourney fails loudly on unknown prerequisite, duplicate IDs, and duplicate orders", () => {
  const badPrereq = validYaml.replace("      - foundations", "      - missing-mod");
  assert.throws(() => parseJourney(badPrereq, "iima-consulting", refs), /Unknown prerequisite/);

  const dupId = validYaml.replace("id: foundations", "id: profitability");
  assert.throws(() => parseJourney(dupId, "iima-consulting", refs), /Duplicate module ID/);

  const dupOrder = validYaml.replace("order: 1", "order: 2");
  assert.throws(() => parseJourney(dupOrder, "iima-consulting", refs), /Duplicate module order/);
});

test("parseJourney rejects self-cycles, 2-cycles, and 3-cycles, while allowing diamond DAGs", () => {
  const selfCycle = `
title: "Self cycle"
track: consulting
source: "Fixture"
modules:
  - id: a
    title: "A"
    order: 1
    summary: "Self loop"
    learn: [issue-trees]
    prerequisites: [a]
    practice: []
    checkpoint: ["Q1?"]
`;
  assert.throws(() => parseJourney(selfCycle, "self-cycle", refs), /Cycle in prerequisites/);

  const twoCycle = `
title: "Two cycle"
track: consulting
source: "Fixture"
modules:
  - id: a
    title: "A"
    order: 1
    summary: "A"
    learn: [issue-trees]
    prerequisites: [b]
    practice: []
    checkpoint: ["Q1?"]
  - id: b
    title: "B"
    order: 2
    summary: "B"
    learn: [profit-tree]
    prerequisites: [a]
    practice: []
    checkpoint: ["Q2?"]
`;
  assert.throws(() => parseJourney(twoCycle, "two-cycle", refs), /Cycle in prerequisites/);

  const threeCycle = `
title: "Three cycle"
track: consulting
source: "Fixture"
modules:
  - id: a
    title: "A"
    order: 1
    summary: "A"
    learn: [issue-trees]
    prerequisites: [c]
    practice: []
    checkpoint: ["Q1?"]
  - id: b
    title: "B"
    order: 2
    summary: "B"
    learn: [profit-tree]
    prerequisites: [a]
    practice: []
    checkpoint: ["Q2?"]
  - id: c
    title: "C"
    order: 3
    summary: "C"
    learn: [market-sizing]
    prerequisites: [b]
    practice: []
    checkpoint: ["Q3?"]
`;
  assert.throws(() => parseJourney(threeCycle, "three-cycle", refs), /Cycle in prerequisites/);

  const diamond = `
title: "Diamond DAG"
track: consulting
source: "Fixture"
modules:
  - id: a
    title: "A"
    order: 1
    summary: "Root"
    learn: [issue-trees]
    prerequisites: []
    practice: []
    checkpoint: ["Q1?"]
  - id: b
    title: "B"
    order: 2
    summary: "Left"
    learn: [profit-tree]
    prerequisites: [a]
    practice: [case-1]
    checkpoint: ["Q2?"]
  - id: c
    title: "C"
    order: 3
    summary: "Right"
    learn: [market-sizing]
    prerequisites: [a]
    practice: [case-2]
    checkpoint: ["Q3?"]
  - id: d
    title: "D"
    order: 4
    summary: "Merge"
    learn: [case-maths]
    prerequisites: [b, c]
    practice: [case-3]
    checkpoint: ["Q4?"]
`;
  const parsed = parseJourney(diamond, "diamond-dag", refs);
  assert.equal(parsed.modules.length, 4);
});

test("loader handles missing or empty journey directories cleanly and reports errors in checkJourneys", t => {
  const tempRoot = mkdtempSync(join(tmpdir(), "socrates-journeys-"));
  t.after(() => rmSync(tempRoot, { recursive: true, force: true }));

  const missingDir = join(tempRoot, "does-not-exist");
  assert.deepEqual(loadJourneys({ dir: missingDir, ...refs }), []);
  assert.equal(loadJourney("iima-consulting", { dir: missingDir, ...refs }), null);
  assert.deepEqual(checkJourneys({ dir: missingDir, ...refs }), { journeys: [], errors: [] });

  // Empty directory (with a non-YAML README) also succeeds with zero journeys.
  writeFileSync(join(tempRoot, "README.md"), "# Journeys\n");
  assert.deepEqual(loadJourneys({ dir: tempRoot, ...refs }), []);
  assert.deepEqual(checkJourneys({ dir: tempRoot, ...refs }), { journeys: [], errors: [] });

  // One valid journey file validates against real repo learn slugs and case IDs when using defaults.
  const realYaml = `
title: "Real Repo Fixture"
track: consulting
source: "Test fixture"
modules:
  - id: intro
    title: "Due diligence"
    order: 1
    summary: "Evaluate acquisition synergies."
    learn: [acquisition-due-diligence]
    prerequisites: []
    practice: [iima-2025-consulting-003]
    checkpoint:
      - "What are revenue vs cost synergies?"
      - "Why validate integration risks?"
`;
  writeFileSync(join(tempRoot, "real-fixture.yaml"), realYaml);
  const loadedReal = loadJourneys({ dir: tempRoot });
  assert.equal(loadedReal.length, 1);
  assert.equal(loadedReal[0].id, "real-fixture");
  assert.equal(loadJourney("real-fixture", { dir: tempRoot })?.title, "Real Repo Fixture");
  assert.equal(loadJourney("../escape", { dir: tempRoot }), null);

  // Add an invalid file: checkJourneys reports it while keeping valid ones; loadJourneys throws.
  writeFileSync(join(tempRoot, "broken.yaml"), realYaml.replace("acquisition-due-diligence", "no-such-slug"));
  const checked = checkJourneys({ dir: tempRoot });
  assert.equal(checked.journeys.length, 1);
  assert.equal(checked.errors.length, 1);
  assert.match(checked.errors[0], /broken\.yaml.*Unknown learn slug/);
  assert.throws(() => loadJourneys({ dir: tempRoot }), /Unknown learn slug/);
});
