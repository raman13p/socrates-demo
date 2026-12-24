import test from "node:test";
import assert from "node:assert/strict";
import { randomUUID } from "node:crypto";
import { readFileSync } from "node:fs";
import { LONG_SILENCE_MS, metrics, STAGE_BUDGET_MS, type Events } from "./metrics";
import { parsePlan, type Stage } from "./plan";
import { fallback } from "./rules";

const plan = {
  ...parsePlan(readFileSync("content/cases/iima-2025-consulting-003/case.md", "utf8")),
  prompt: "Start here",
  keyNumbers: ["100", "5%", "1,000"],
  keyUnits: ["", "%", ""],
};

test("empty, abandoned, and blank-answer interviews have no invented metrics", () => {
  const empty = metrics([], plan);
  assert.equal(empty.totalMs, 0);
  assert.deepEqual(empty.stageMs, { clarify: 0, structure: 0, analysis: 0, maths: 0, brainstorm: 0, synthesis: 0 });
  assert.equal(empty.firstStructureMs, null);
  assert.equal(empty.wpm, null);
  assert.equal(empty.fillersPerMin, null);
  assert.equal(empty.talkRatio, 0);
  assert.deepEqual(empty.clarifying, { count: 0, relevantCount: 0, relevanceRate: null });
  assert.equal(empty.facts, 0);
  assert.equal(empty.available, 8);
  assert.equal(empty.factUnlockRate, 0);
  assert.deepEqual(empty.hintsByLevel, {
    level1: 0, level2: 0, level3: 0, total: 0,
    byStage: { clarify: 0, structure: 0, analysis: 0, maths: 0, brainstorm: 0, synthesis: 0 },
  });
  assert.deepEqual(empty.structure, { buckets: 0, depth: 0, meceOverlapFlags: [] });
  assert.deepEqual(empty.maths, { attempted: 0, verifiable: 0, correct: 0, accuracy: null, avgMsPerOperation: null });
  assert.deepEqual(empty.hypotheses, { statements: 0, revisions: 0, firstTurn: null });
  assert.deepEqual(empty.synthesis, { wordCount: 0, hasAnswer: false, hasReasons: false, hasNextSteps: false, completeness: 0 });
  assert.deepEqual(empty.pacing, { longSilences: 0, interruptions: 0, longSilenceThresholdMs: LONG_SILENCE_MS });

  const partial = metrics([{ role: "start", caseId: plan.id, timestamp: 500 }], plan);
  assert.equal(partial.stages, 1);
  assert.equal(partial.completed, false);
  assert.equal(partial.wpm, null);

  const blankAnswer = metrics([
    { role: "start", caseId: plan.id, timestamp: 0 },
    { role: "candidate", requestId: randomUUID(), text: "   ", timestamp: 2000 },
  ], plan);
  assert.equal(blankAnswer.candidateWords, 0);
  assert.equal(blankAnswer.wpm, 0);
  assert.equal(blankAnswer.fillersPerMin, 0);
  assert.equal(blankAnswer.synthesis.wordCount, 0);
});

test("counts responses separately from model latency and deduplicates releases", () => {
  const events: Events = [{ role: "start", caseId: plan.id, timestamp: 0 }];
  function pair(text: string, stage: Stage, extra = {}) {
    events.push({ role: "candidate", requestId: randomUUID(), text, timestamp: events.length * 1000 });
    events.push({
      role: "interviewer",
      reply: { ...fallback(stage), say: "Next?", ...extra },
      runs: [],
      timestamp: events.length * 1000,
    });
  }
  pair("Um where? When?", "clarify", { revealedFactIds: ["f1"] });
  pair("Which?", "clarify", { revealedFactIds: ["f1"] });
  pair("Basically split", "structure");
  pair("Demand", "structure");
  pair("Like supply", "analysis");
  pair("Test", "maths");
  pair("Help", "maths", { hint: true });
  pair("100 + 105 + 106", "maths", { exhibitIds: ["table-1"] });
  pair("1000 5% 5", "synthesis");
  pair("Go", "synthesis", { done: true });

  const result = metrics(events, plan);
  assert.equal(result.totalMs, 20000);
  assert.deepEqual(result.stageMs, { clarify: 6000, structure: 4000, analysis: 2000, maths: 6000, brainstorm: 0, synthesis: 2000 });
  assert.equal(result.firstStructureMs, 5000);
  assert.equal(result.longestGapMs, 1000);
  assert.equal(result.candidateWords, 20);
  assert.equal(result.interviewerWords, 12);
  assert.equal(result.candidateShare, 20 / 32);
  assert.equal(result.talkRatio, 20 / 32);
  assert.equal(result.wpm, 120);
  assert.equal(result.fillers, 3);
  assert.equal(result.fillersPerMin, 18);
  assert.equal(result.averageWords, 2);
  assert.equal(result.redirects, 1);
  assert.equal(result.questions, 3);
  assert.equal(result.facts, 1);
  assert.equal(result.available, 8);
  assert.equal(result.factUnlockRate, 0.125);
  assert.equal(result.exhibits, 1);
  assert.deepEqual(result.hints, ["maths"]);
  assert.equal(result.hintsByLevel.level1, 1);
  assert.equal(result.hintsByLevel.total, 1);
  assert.equal(result.stages, 5);
  assert.equal(result.totalStages, 6);
  assert.equal(result.ended, true);
  assert.equal(result.completed, false, "no final answer was given");
  assert.equal(result.steps, 2);
  // "100 + 105 + 106" is one calculation with no stated result.
  assert.equal(result.maths.attempted, 1);
  assert.equal(result.maths.verifiable, 0);
  assert.equal(result.maths.accuracy, null);
  assert.deepEqual(result.checks.map(c => c.result), ["exact", "within 5%", "wrong", "exact", "exact", "wrong"]);
});

test("computes stage vs budget, clarifying relevance, hypotheses, synthesis, maths, hints and pacing", () => {
  const events: Events = [{ role: "start", caseId: plan.id, timestamp: 0 }];
  let t = 0;
  function turn(
    candidateText: string,
    candidateGapMs: number,
    stage: Stage,
    replyExtra: Partial<ReturnType<typeof fallback>> = {},
    interviewerGapMs = 1000,
  ) {
    t += candidateGapMs;
    events.push({ role: "candidate", requestId: randomUUID(), text: candidateText, timestamp: t });
    t += interviewerGapMs;
    events.push({
      role: "interviewer",
      reply: { ...fallback(stage), say: "Understood, please go ahead with the next part of your analysis.", ...replyExtra },
      runs: [],
      timestamp: t,
    });
  }

  // Over-budget clarify (130s > 120s budget), 2 relevant questions (education/target) + 1 irrelevant
  turn("What education level do we serve? Who is the target customer? What color is the logo?", 130_000, "clarify", {
    revealedFactIds: ["f1", "f2"],
  });
  // Clean 3-level nested structure (no MECE overlap), rapid cut-in (<1s after 10-word interviewer reply -> interruption)
  turn(
    "- Revenue\n  - Price\n  - Volume\n    - New customers\n    - Repeat customers\n- Fixed costs\n- Variable costs",
    500,
    "structure",
  );
  // Early hypothesis in analysis
  turn("My hypothesis is that declining admissions are driven by tighter eligibility rules.", 20_000, "analysis", {
    revealedFactIds: ["f6", "f7"],
  });
  // Hypothesis revision + escalated hints in maths
  turn("That disproves pricing; I am revising my hypothesis to focus on curriculum eligibility instead.", 5_000, "maths");
  turn("I need a hint on the sizing.", 4_000, "maths", { hint: true });
  turn("Still stuck, another hint please.", 4_000, "maths", { hint: true });
  turn("One more hint.", 4_000, "maths", { hint: true });
  // Maths operations: 20% of 500 = 100 (exact), 100 * 4 = 410 (within 5%), 50 / 2 = 40 (wrong), 10 / 0 = 0 (invalid)
  turn("20% of 500 = 100. Then 100 * 4 = 410, and 50 / 2 = 40, plus 10 / 0 = 0.", 8_000, "synthesis");
  // Complete synthesis with answer, reasons, and next steps
  turn(
    "I recommend adding a bridge certification because eligibility rejections and Durban UG drops drive 80% of the gap. Next steps are a near-term pilot and monitoring conversion risks.",
    10_000,
    "synthesis",
    { done: true },
  );

  const m = metrics(events, plan);

  // Stage vs budget (clarify includes time up to the interviewer moving to structure)
  assert.equal(m.stageVsBudget.clarify.budgetMs, STAGE_BUDGET_MS.clarify);
  assert.equal(m.stageVsBudget.clarify.actualMs, 132_500);
  assert.equal(m.stageVsBudget.clarify.overBudgetMs, 12_500);
  assert.ok(m.stageVsBudget.clarify.ratio > 1);
  assert.equal(m.stageVsBudget.synthesis.overBudgetMs, 0);

  // Clarifying relevance
  assert.equal(m.clarifying.count, 3);
  assert.equal(m.clarifying.relevantCount, 2);
  assert.equal(m.clarifying.relevanceRate, Number((2 / 3).toFixed(4)));
  assert.equal(m.facts, 4);
  assert.equal(m.factUnlockRate, 0.5);

  // Structure breadth, depth, clean MECE
  assert.equal(m.structure.buckets, 3);
  assert.equal(m.structure.depth, 3);
  assert.deepEqual(m.structure.meceOverlapFlags, []);

  // Hypotheses & revisions
  assert.equal(m.hypotheses.statements, 1);
  assert.equal(m.hypotheses.revisions, 1);
  assert.equal(m.hypotheses.firstTurn, 3);

  // Hints by level (1st -> L1, 2nd -> L2, 3rd -> L3)
  assert.equal(m.hintsByLevel.level1, 1);
  assert.equal(m.hintsByLevel.level2, 1);
  assert.equal(m.hintsByLevel.level3, 1);
  assert.equal(m.hintsByLevel.total, 3);
  assert.equal(m.hintsByLevel.byStage.maths, 3);

  // Maths operations
  assert.equal(m.maths.attempted, 4);
  assert.equal(m.maths.verifiable, 4);
  assert.equal(m.maths.correct, 2);
  assert.equal(m.maths.accuracy, 0.5);
  assert.equal(m.maths.avgMsPerOperation, Math.round((4_000 + 4_000 + 4_000 + 8_000) / 4));

  // Synthesis
  assert.ok(m.synthesis.wordCount >= 25);
  assert.equal(m.synthesis.hasAnswer, true);
  assert.equal(m.synthesis.hasReasons, true);
  assert.equal(m.synthesis.hasNextSteps, true);
  assert.equal(m.synthesis.completeness, 1);

  // Pacing: two long silences (130s, 20s) and one rapid interruption (500ms after >=8-word interviewer turn)
  assert.equal(m.pacing.longSilences, 2);
  assert.equal(m.pacing.interruptions, 1);
});

test("detects MECE overlaps, inline structures, no-maths interviews, and consecutive-turn interruptions", () => {
  const events: Events = [
    { role: "start", caseId: plan.id, timestamp: 0 },
    {
      role: "candidate",
      requestId: randomUUID(),
      text: "1) Profit, driven by revenue and cost; 2) Revenue; 3) Sales; 4) Marketing; 5) Marketing costs",
      timestamp: 4_000,
    },
    // Back-to-back candidate message counts as an interruption
    {
      role: "candidate",
      requestId: randomUUID(),
      text: "Sorry, let me add one more point.",
      timestamp: 5_000,
    },
    {
      role: "interviewer",
      reply: { ...fallback("structure"), say: "Go on." },
      runs: [],
      timestamp: 6_000,
    },
    {
      role: "candidate",
      requestId: randomUUID(),
      text: "In conclusion, we should expand.",
      timestamp: 10_000,
    },
    {
      role: "interviewer",
      reply: { ...fallback("synthesis"), say: "Thanks.", done: true },
      runs: [],
      timestamp: 11_000,
    },
  ];

  const m = metrics(events, plan);
  assert.equal(m.structure.buckets, 5);
  assert.equal(m.structure.depth, 2);
  assert.ok(m.structure.meceOverlapFlags.some(flag => flag.includes("parent and child")));
  assert.ok(m.structure.meceOverlapFlags.some(flag => flag.includes("synonymous")));
  assert.ok(m.structure.meceOverlapFlags.some(flag => flag.includes("nested bucket")));

  // No maths stage reached and no calculations; list markers aren't figures
  assert.deepEqual(m.checks, []);
  assert.equal(m.stageMs.maths, 0);
  assert.deepEqual(m.maths, { attempted: 0, verifiable: 0, correct: 0, accuracy: null, avgMsPerOperation: null });

  // Partial synthesis: answer only, no reasons or next steps
  assert.equal(m.synthesis.hasAnswer, true);
  assert.equal(m.synthesis.hasReasons, false);
  assert.equal(m.synthesis.hasNextSteps, false);
  assert.equal(m.synthesis.completeness, Number((1 / 3).toFixed(4)));

  // Consecutive candidate message counted as interruption
  assert.equal(m.pacing.interruptions, 1);
  assert.equal(m.pacing.longSilences, 0);
});

test("brainstorm timing and hints use the plan stage and logged hint level", () => {
  const result = metrics([
    { role: "start", caseId: plan.id, timestamp: 0 },
    {
      role: "interviewer",
      reply: { ...fallback("brainstorm"), hint: true, hintLevel: "pointer" },
      runs: [],
      timestamp: 1000,
    },
    { role: "candidate", requestId: randomUUID(), text: "Try a pilot.", timestamp: 181_500 },
  ], plan);
  assert.deepEqual(Object.keys(result.stageVsBudget), plan.stages);
  assert.equal(result.stageMs.brainstorm, 180_500);
  assert.equal(result.stageVsBudget.brainstorm.overBudgetMs, 500);
  assert.equal(result.hintsByLevel.byStage.brainstorm, 1);
  assert.equal(result.hintsByLevel.level2, 1);
});

test("correct working counts as correct and unreadable or uncomparable figures are not errors", () => {
  const events: Events = [{ role: "start", caseId: plan.id, timestamp: 0 }];
  for (const text of [
    "50 / 200 = 25% and 100 + 200 + 300 = 600",
    "2 x 3 x 4 = 24, 1200 - 700 - 200 = 300, 1000 x 500 = 5 lakh",
    "100 + 200 + 300 = 500",
    "100 + 5% = 105",
  ]) {
    events.push({ role: "candidate", requestId: randomUUID(), text, timestamp: events.length * 1000 });
  }
  const m = metrics(events, plan);
  assert.equal(m.maths.attempted, 7);
  assert.equal(m.maths.verifiable, 6);
  assert.equal(m.maths.correct, 5);
  assert.equal(m.maths.accuracy, Number((5 / 6).toFixed(4)));

  const noKeys = metrics([
    { role: "start", caseId: plan.id, timestamp: 0 },
    { role: "candidate", requestId: randomUUID(), text: "1) Market of 5 lakh; 2) share 20%", timestamp: 1000 },
  ], { ...plan, keyNumbers: [] });
  assert.deepEqual(noKeys.checks, []);

  const units = metrics([
    { role: "start", caseId: plan.id, timestamp: 0 },
    { role: "candidate", requestId: randomUUID(), text: "That's 1 thousand units, 3) a 5% margin", timestamp: 1000 },
  ], plan);
  assert.deepEqual(units.checks.map(c => [c.number, c.result]), [["1 thousand", "exact"], ["5%", "exact"]]);
});
