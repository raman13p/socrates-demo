import assert from "node:assert/strict";
import test from "node:test";
import { emptyQualitative, verifyQualitative } from "../interview/judgements";
import { METRICS, normalise, savedReportSchema, type SavedReport } from "./catalog";

const baseMetrics: SavedReport["metrics"] = {
  completed: true, stageMs: { structure: 90_000, maths: 0 }, firstStructureMs: 60_000, candidateShare: 0.6,
  hints: ["maths"], facts: 2, available: 4,
  maths: { verifiable: 4, correct: 3, accuracy: 0.75 },
};

function read(id: string, report: SavedReport) {
  const definition = METRICS.find(item => item.id === id);
  assert.ok(definition, id);
  return definition.read(report);
}

test("catalogue ids are unique and every metric has a meaning and a next step", () => {
  assert.equal(new Set(METRICS.map(item => item.id)).size, METRICS.length);
  for (const item of METRICS) {
    assert.ok(item.meaning && item.nextStep, item.id);
    assert.ok(item.scale[1] > item.scale[0], item.id);
  }
  for (const id of ["pace", "fillers"]) assert.equal(METRICS.find(item => item.id === id)?.comparable, false);
});

test("quantitative metrics return the figures used, and nothing when the data is missing", () => {
  const report: SavedReport = { metrics: baseMetrics, overall: { score: 62.5 } };
  assert.deepEqual(read("maths-accuracy", report), { value: 0.75, evidence: { figures: { correct: 3, checked: 4 } } });
  assert.deepEqual(read("facts-unlocked", report), null);
  assert.equal(read("overall-score", report)?.value, 62.5);
  assert.equal(read("hints-used", report)?.value, 1);
  assert.deepEqual(read("time-structure", report)?.evidence, { figures: { ms: 90_000, budgetMs: 180_000 } });
  assert.equal(read("time-maths", report), null);
  assert.equal(read("tree-coverage", report), null);
  assert.equal(read("overall-score", { metrics: baseMetrics }), null);
});

test("an old report without business skills still parses, with every skill unproven", () => {
  const old = emptyQualitative();
  delete old.skills;
  old.dimensions.synthesis = { score: 4, rationale: "Clear close.", evidence: [{ turn: 2, quote: "I recommend entry" }] };
  const report = savedReportSchema.parse({ metrics: baseMetrics, qualitative: old, overall: { score: 50 } });
  assert.equal(read("marketing-sense", report), null);
  assert.deepEqual(read("synthesis", report), { value: 4, evidence: { turn: 2, quote: "I recommend entry" } });
});

test("a skill whose quote is not in the answers is unproven", () => {
  const answers = ["Cut the queue at the till, that is the bottleneck"];
  const raw = {
    ...emptyQualitative(),
    skills: {
      ...emptyQualitative().skills,
      spottingBottleneck: { score: 5, rationale: "Found the till.", evidence: [{ turn: 1, quote: "the bottleneck" }] },
      marketingSense: { score: 2, rationale: "Weak.", evidence: [{ turn: 1, quote: "invented quote" }] },
    },
  };
  const qualitative = verifyQualitative(answers, raw);
  const report: SavedReport = { metrics: baseMetrics, qualitative };
  assert.equal(read("spotting-bottleneck", report)?.value, 5);
  assert.equal(read("marketing-sense", report), null);
  assert.equal(read("product-sense", report), null);
});

test("normalise puts the strong end of every scale at 1", () => {
  const hints = METRICS.find(item => item.id === "hints-used");
  const structure = METRICS.find(item => item.id === "structure-quality");
  assert.ok(hints && structure);
  assert.equal(normalise(hints, 0), 1);
  assert.equal(normalise(hints, 9), 0);
  assert.equal(normalise(structure, 3), 0.5);
});
