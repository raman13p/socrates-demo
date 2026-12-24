import test from "node:test";
import assert from "node:assert/strict";
import { randomUUID } from "node:crypto";
import { readFileSync } from "node:fs";
import {
  computeOverallScore,
  emptyQualitative,
  judgements,
  mockQualitative,
  OVERALL_WEIGHTS,
  RUBRIC_VERSION,
  signals,
  verifyQualitative,
} from "./judgements";
import { metrics, type Events } from "./metrics";
import { parsePlan } from "./plan";
import { fallback } from "./rules";

const plan = parsePlan(readFileSync("content/cases/iima-2025-consulting-003/case.md", "utf8"));

test("mock signals require evidence from the cited answer and an early hypothesis", () => {
  const mock = () => Object.fromEntries(Object.keys(signals.shape).map(label =>
    [label, { turn: 3, yes: true, quote: "Costs rose" }]));
  const result = judgements(["Why?", "Demand", "Costs rose sharply"], {
    ...mock(),
    "Uses revealed facts": { turn: 1, yes: true, quote: "Costs rose" },
    "Composed wording": { turn: 3, yes: false, quote: "invented" },
  });
  assert.equal(result["Hypothesis in first two answers"], null);
  assert.equal(result["Uses revealed facts"], null);
  assert.equal(result["Composed wording"], null);
  assert.equal(result["Prioritises key drivers"]?.quote, "Costs rose");
  assert.throws(() => judgements([], {}));
});

test("verifyQualitative validates 1-5 scores, 1-2 quotes, strips ungrounded evidence and rejects invalid output", () => {
  const answers = [
    "I will split into revenue and costs.",
    "My hypothesis is eligibility rules caused the drop.",
  ];
  const valid = {
    dimensions: {
      structureQuality: {
        score: 4,
        rationale: "Clear two-branch split.",
        evidence: [{ turn: 1, quote: "split into revenue and costs" }],
      },
      hypothesisDriven: {
        score: 5,
        rationale: "Explicit testable hypothesis.",
        evidence: [
          { turn: 2, quote: "eligibility rules caused the drop" },
          { turn: 2, quote: "invented quote not in transcript" },
        ],
      },
      businessJudgement: {
        score: 3,
        rationale: "Fabricated quote only.",
        evidence: [{ turn: 1, quote: "totally fabricated" }],
      },
      communicationClarity: null,
      poise: null,
      creativity: null,
      synthesis: null,
    },
    strengths: ["Clear split", "Testable hypothesis"],
    fixes: ["Add sub-drivers"],
    nextDrill: {
      skill: "structuring",
      title: "Issue-Tree Drill",
      rationale: "Deepen structure to two levels.",
    },
  };

  const grounded = verifyQualitative(answers, valid);
  assert.equal(grounded.dimensions.structureQuality?.score, 4);
  assert.equal(grounded.dimensions.hypothesisDriven?.evidence.length, 1);
  assert.equal(grounded.dimensions.hypothesisDriven?.evidence[0].quote, "eligibility rules caused the drop");
  // All-fabricated evidence drops the dimension to null
  assert.equal(grounded.dimensions.businessJudgement, null);

  // Invalid score (> 5) fails loudly
  assert.throws(() => verifyQualitative(answers, {
    ...valid,
    dimensions: {
      ...valid.dimensions,
      structureQuality: {
        score: 6,
        rationale: "Out of range",
        evidence: [{ turn: 1, quote: "revenue" }],
      },
    },
  }));

  // > 2 evidence quotes fails loudly
  assert.throws(() => verifyQualitative(answers, {
    ...valid,
    dimensions: {
      ...valid.dimensions,
      structureQuality: {
        score: 3,
        rationale: "Too many quotes",
        evidence: [
          { turn: 1, quote: "revenue" },
          { turn: 1, quote: "costs" },
          { turn: 2, quote: "drop" },
        ],
      },
    },
  }));

  // > 3 strengths fails loudly
  assert.throws(() => verifyQualitative(answers, {
    ...valid,
    strengths: ["a", "b", "c", "d"],
  }));

  // Missing required fields fails loudly
  assert.throws(() => verifyQualitative(answers, {}));
});

test("mockQualitative is deterministic, grounded, and abstains on empty transcripts", () => {
  const emptyStats = metrics([], plan);
  assert.deepEqual(mockQualitative([], emptyStats), emptyQualitative());
  assert.equal(computeOverallScore(emptyStats, emptyQualitative()).score, null);

  const answers = [
    "What education level and target customer segment do we serve?",
    "- Revenue\n  - Price\n  - Volume\n- Fixed costs\n- Variable costs",
    "My hypothesis is eligibility rules drove the drop in UG admissions.",
    "I recommend adding a bridge pass because eligibility rules explain 80% of the gap. Next steps: pilot in Durban.",
  ];
  const events: Events = [
    { role: "start", caseId: plan.id, timestamp: 0 },
    { role: "candidate", requestId: randomUUID(), text: answers[0], timestamp: 4_000 },
    { role: "interviewer", reply: { ...fallback("clarify"), say: "UG/PG adults.", revealedFactIds: ["f1", "f2"] }, runs: [], timestamp: 5_000 },
    { role: "candidate", requestId: randomUUID(), text: answers[1], timestamp: 12_000 },
    { role: "interviewer", reply: { ...fallback("structure"), say: "Go on." }, runs: [], timestamp: 13_000 },
    { role: "candidate", requestId: randomUUID(), text: answers[2], timestamp: 20_000 },
    { role: "interviewer", reply: { ...fallback("analysis"), say: "Correct." }, runs: [], timestamp: 21_000 },
    { role: "candidate", requestId: randomUUID(), text: answers[3], timestamp: 30_000 },
    { role: "interviewer", reply: { ...fallback("synthesis"), say: "Done.", done: true }, runs: [], timestamp: 31_000 },
  ];
  const stats = metrics(events, plan);
  const first = mockQualitative(answers, stats);
  const second = mockQualitative(answers, stats);

  assert.deepEqual(first, second);
  assert.equal(first.strengths.length, 3);
  assert.equal(first.fixes.length, 3);
  assert.ok(first.nextDrill);
  assert.ok(first.dimensions.structureQuality && first.dimensions.structureQuality.score >= 4);
  assert.ok(first.dimensions.synthesis && first.dimensions.synthesis.score >= 4);

  const overall = computeOverallScore(stats, first);
  const weightSum = Object.values(OVERALL_WEIGHTS).reduce((a, b) => a + b, 0);
  assert.ok(Math.abs(weightSum - 1) < 1e-9);
  assert.equal(overall.rubricVersion, RUBRIC_VERSION);
  assert.ok(overall.score !== null && overall.score >= 0 && overall.score <= 100);
  assert.ok(overall.scale5 !== null && overall.scale5 >= 1 && overall.scale5 <= 5);
});

test("a board quote supports a signal, but not an early hypothesis", () => {
  const cited = { turn: 0, quote: "Pricing", yes: true };
  const input = Object.fromEntries(Object.keys(signals.shape).map(key => [key, cited]));
  const result = judgements(["I would look at costs"], input, ["Pricing"]);
  assert.equal(result["Hypothesis in first two answers"], null);
  assert.deepEqual(result["Structure fits the case"], cited);
  assert.equal(judgements(["Pricing"], input, ["Costs"])["Structure fits the case"], null);
});
