import assert from "node:assert/strict";
import { randomUUID } from "node:crypto";
import { existsSync, rmSync, writeFileSync } from "node:fs";
import test from "node:test";
import { append } from "../interview/store";
import { loadCatalog, type CaseSummary } from "../lib/cases/catalog";
import type { LearnArticle } from "../lib/learn/load";
import { interviewsDir, journeyPath } from "../lib/storage/user";
import { computeNextStep, evaluateJourney, moduleForWeakSkill } from "./engine";
import type { Journey, JourneyUserState } from "./schema";
import {
  loadUserJourneyState,
  markLearnRead,
  nextStep,
  readJourneyProgress,
  recordCheckpoint,
  recordPracticeResult,
  userJourneyProgress,
} from "./store";

const fixtureJourney: Journey = {
  id: "fixture-consulting",
  title: "Fixture Consulting Journey",
  track: "consulting",
  source: "Test fixture",
  modules: [
    {
      id: "m1-basics",
      title: "Structuring basics",
      order: 1,
      summary: "Learn issue trees.",
      learn: ["issue-trees", "clarifying-questions"],
      prerequisites: [],
      practice: [],
      checkpoint: [
        { question: "What is MECE?", answer: "Mutually exclusive, collectively exhaustive." },
        { question: "Why clarify objectives first?" },
      ],
    },
    {
      id: "m2-profit",
      title: "Profitability trees",
      order: 2,
      summary: "Diagnose margin declines.",
      learn: ["profit-tree"],
      prerequisites: ["m1-basics"],
      practice: ["iima-2025-consulting-003", "iima-2025-consulting-064"],
      checkpoint: [{ question: "How do you split profit?" }],
    },
    {
      id: "m3-quant",
      title: "Case maths",
      order: 3,
      summary: "Run structured calculations.",
      learn: ["case-maths"],
      prerequisites: ["m1-basics"],
      practice: ["case-quant-1"],
      checkpoint: [{ question: "Why sanity-check units?" }],
    },
    {
      id: "m4-capstone",
      title: "Synthesis capstone",
      order: 4,
      summary: "Combine profitability and maths.",
      learn: ["synthesis-guide"],
      prerequisites: ["m2-profit", "m3-quant"],
      practice: ["case-cap-1"],
      checkpoint: [{ question: "What comes first in a synthesis?" }],
    },
  ],
};

function state(overrides: Partial<JourneyUserState> = {}): JourneyUserState {
  return {
    learnRead: {},
    checkpoints: {},
    caseScores: {},
    ...overrides,
  };
}

test("gating unlocks only modules whose prerequisites are completed, including transitively", () => {
  const initial = evaluateJourney(state(), fixtureJourney);
  assert.equal(initial.completed, false);
  assert.equal(initial.completedCount, 0);
  assert.deepEqual(
    initial.modules.map(m => [m.module.id, m.status, m.missingPrerequisites]),
    [
      ["m1-basics", "unlocked", []],
      ["m2-profit", "locked", ["m1-basics"]],
      ["m3-quant", "locked", ["m1-basics"]],
      ["m4-capstone", "locked", ["m2-profit", "m3-quant"]],
    ],
  );
  // Checkpoint answer keys are never exposed in evaluated progress.
  assert.deepEqual(initial.modules[0].module.checkpoint, [
    { question: "What is MECE?" },
    { question: "Why clarify objectives first?" },
  ]);
  assert.equal("answer" in initial.modules[0].module.checkpoint[0], false);

  // Even if m2's requirements are satisfied before m1 is finished, m2 and m4 stay locked.
  const outOfOrder = evaluateJourney(
    state({
      learnRead: { "profit-tree": 100 },
      checkpoints: { "fixture-consulting": { "m2-profit": { answers: ["Rev - Cost"], answeredAt: 100 } } },
      caseScores: { "iima-2025-consulting-003": 4 },
    }),
    fixtureJourney,
  );
  assert.equal(outOfOrder.modules[1].status, "locked");
  assert.equal(outOfOrder.modules[1].completed, false);
  assert.deepEqual(outOfOrder.modules[3].missingPrerequisites, ["m2-profit", "m3-quant"]);

  // Finishing m1 immediately unlocks m2 (which becomes completed!) and m3, while m4 still waits on m3.
  const afterM1 = evaluateJourney(
    state({
      learnRead: { "issue-trees": 1, "clarifying-questions": 2, "profit-tree": 100 },
      checkpoints: {
        "fixture-consulting": {
          "m1-basics": { answers: ["Mutually exclusive, collectively exhaustive", "Align scope"], answeredAt: 3 },
          "m2-profit": { answers: ["Rev - Cost"], answeredAt: 100 },
        },
      },
      caseScores: { "iima-2025-consulting-003": 4 },
    }),
    fixtureJourney,
  );
  assert.equal(afterM1.modules[0].status, "completed");
  assert.equal(afterM1.modules[1].status, "completed");
  assert.equal(afterM1.modules[2].status, "unlocked");
  assert.equal(afterM1.modules[3].status, "locked");
  assert.deepEqual(afterM1.modules[3].missingPrerequisites, ["m3-quant"]);
});

test("module completion requires all learn articles, all checkpoint questions, and practice score >= threshold", () => {
  const m1Done = {
    learnRead: { "issue-trees": 1, "clarifying-questions": 2 },
    checkpoints: {
      "fixture-consulting": {
        "m1-basics": { answers: ["A1", "A2"], answeredAt: 3 },
      },
    },
  };

  // Partial checkpoint on m1 keeps m1 in-progress (1 answer for 2 questions).
  const partialCheckpoint = evaluateJourney(
    state({
      learnRead: { "issue-trees": 1, "clarifying-questions": 2 },
      checkpoints: {
        "fixture-consulting": { "m1-basics": { answers: ["Only one"], answeredAt: 3 } },
      },
    }),
    fixtureJourney,
  );
  assert.equal(partialCheckpoint.modules[0].checkpoint.done, false);
  assert.equal(partialCheckpoint.modules[0].status, "in-progress");

  // Score below threshold (2.9 < 3) does not complete m2.
  const belowThreshold = evaluateJourney(
    state({
      learnRead: { ...m1Done.learnRead, "profit-tree": 4 },
      checkpoints: {
        "fixture-consulting": {
          ...m1Done.checkpoints["fixture-consulting"],
          "m2-profit": { answers: ["Revenue minus cost"], answeredAt: 5 },
        },
      },
      caseScores: { "iima-2025-consulting-003": 2.9 },
    }),
    fixtureJourney,
  );
  assert.equal(belowThreshold.modules[1].practice.done, false);
  assert.equal(belowThreshold.modules[1].practice.bestScore, 2.9);
  assert.equal(belowThreshold.modules[1].status, "in-progress");

  // Score exactly at threshold (3 >= 3) completes m2; higher custom threshold (3.5) rejects 3.
  const atThresholdState = state({
    learnRead: { ...m1Done.learnRead, "profit-tree": 4 },
    checkpoints: {
      "fixture-consulting": {
        ...m1Done.checkpoints["fixture-consulting"],
        "m2-profit": { answers: ["Revenue minus cost"], answeredAt: 5 },
      },
    },
    caseScores: { "iima-2025-consulting-003": 3 },
  });
  assert.equal(evaluateJourney(atThresholdState, fixtureJourney).modules[1].completed, true);
  assert.equal(evaluateJourney(atThresholdState, fixtureJourney, { threshold: 3.5 }).modules[1].completed, false);
  assert.throws(() => evaluateJourney(atThresholdState, fixtureJourney, { threshold: 5 }));
});

test("computeNextStep walks learn -> checkpoint -> practice (fresh then retry) -> next module -> complete", () => {
  // 1. First learn article of m1
  const s1 = computeNextStep(state(), fixtureJourney);
  assert.equal(s1.kind, "learn");
  assert.equal(s1.moduleId, "m1-basics");
  assert.equal(s1.slug, "issue-trees");

  // 2. Second learn article of m1
  const s2 = computeNextStep(state({ learnRead: { "issue-trees": 1 } }), fixtureJourney);
  assert.equal(s2.kind, "learn");
  assert.equal(s2.slug, "clarifying-questions");

  // 3. Checkpoint of m1 (answer key must be stripped from NextStep)
  const s3 = computeNextStep(
    state({ learnRead: { "issue-trees": 1, "clarifying-questions": 2 } }),
    fixtureJourney,
  );
  assert.equal(s3.kind, "checkpoint");
  assert.equal(s3.moduleId, "m1-basics");
  assert.deepEqual(s3.questions, [
    { question: "What is MECE?" },
    { question: "Why clarify objectives first?" },
  ]);
  assert.equal("answer" in s3.questions[0], false);

  // 4. m1 has no practice cases, so answering checkpoint completes m1 and moves to m2 learn
  const m1Complete = state({
    learnRead: { "issue-trees": 1, "clarifying-questions": 2 },
    checkpoints: {
      "fixture-consulting": { "m1-basics": { answers: ["A1", "A2"], answeredAt: 3 } },
    },
  });
  const s4 = computeNextStep(m1Complete, fixtureJourney);
  assert.equal(s4.kind, "learn");
  assert.equal(s4.moduleId, "m2-profit");
  assert.equal(s4.slug, "profit-tree");

  // 5. After m2 learn + checkpoint, practice suggests first unattempted case
  const m2Ready = state({
    learnRead: { ...m1Complete.learnRead, "profit-tree": 4 },
    checkpoints: {
      "fixture-consulting": {
        ...m1Complete.checkpoints["fixture-consulting"],
        "m2-profit": { answers: ["Rev - Cost"], answeredAt: 5 },
      },
    },
  });
  const s5 = computeNextStep(m2Ready, fixtureJourney);
  assert.equal(s5.kind, "practice");
  assert.equal(s5.caseId, "iima-2025-consulting-003");
  assert.equal(s5.bestScore, null);

  // 6. Scoring below threshold on first case recommends the second unattempted case
  const s6 = computeNextStep(
    { ...m2Ready, caseScores: { "iima-2025-consulting-003": 2 } },
    fixtureJourney,
  );
  assert.equal(s6.kind, "practice");
  assert.equal(s6.caseId, "iima-2025-consulting-064");
  assert.equal(s6.bestScore, 2);

  // 7. All modules done returns complete
  const allDone = computeNextStep(
    state({
      learnRead: {
        "issue-trees": 1,
        "clarifying-questions": 2,
        "profit-tree": 3,
        "case-maths": 4,
        "synthesis-guide": 5,
      },
      checkpoints: {
        "fixture-consulting": {
          "m1-basics": { answers: ["A1", "A2"], answeredAt: 10 },
          "m2-profit": { answers: ["A1"], answeredAt: 11 },
          "m3-quant": { answers: ["A1"], answeredAt: 12 },
          "m4-capstone": { answers: ["A1"], answeredAt: 13 },
        },
      },
      caseScores: {
        "iima-2025-consulting-003": 3.5,
        "case-quant-1": 3,
        "case-cap-1": 4,
      },
    }),
    fixtureJourney,
  );
  assert.equal(allDone.kind, "complete");
  assert.equal(allDone.journeyId, "fixture-consulting");
});

test("per-user store persists progress, isolates users, keeps best scores, and reads interview reports", async t => {
  const uidA = `journey-test-a-${randomUUID().slice(0, 8)}`;
  const uidB = `journey-test-b-${randomUUID().slice(0, 8)}`;
  t.after(() => {
    rmSync(`.data/users/${uidA}`, { recursive: true, force: true });
    rmSync(`.data/users/${uidB}`, { recursive: true, force: true });
  });

  // Reading a fresh user is read-only and does not create files on disk.
  assert.deepEqual((await readJourneyProgress(uidA)).learnRead, {});
  assert.equal((await nextStep(uidA, fixtureJourney)).kind, "learn");
  assert.equal(existsSync(`.data/${journeyPath(uidA)}`), false);

  // Invalid user ID fails loudly.
  await assert.rejects(() => readJourneyProgress("../escape"));

  // Persist m1 completion and m2 learn + checkpoint for user A.
  await markLearnRead(uidA, "issue-trees", 100);
  await markLearnRead(uidA, "clarifying-questions", 101);
  await recordCheckpoint(uidA, "fixture-consulting", "m1-basics", ["MECE", "Scope"], 102);
  await markLearnRead(uidA, "profit-tree", 103);
  await recordCheckpoint(uidA, "fixture-consulting", "m2-profit", ["Rev - Cost"], 104);

  // User B remains unaffected.
  assert.equal((await userJourneyProgress(uidB, fixtureJourney)).completedCount, 0);
  assert.equal((await nextStep(uidA, fixtureJourney)).kind, "practice");

  // Lower retry score does not overwrite a higher recorded practice score.
  await recordPracticeResult(uidA, "case-quant-1", 3.5, { completedAt: 200 });
  await recordPracticeResult(uidA, "case-quant-1", 2.0, { completedAt: 201 });
  assert.equal((await loadUserJourneyState(uidA)).caseScores["case-quant-1"], 3.5);

  // A completed, graded real interview session unlocks the next module automatically.
  const sessionId = randomUUID();
  const caseId = "iima-2025-consulting-003";
  await append(uidA, sessionId, 0, { role: "start", caseId });
  await append(uidA, sessionId, 1, {
    role: "interviewer",
    reply: {
      say: "What would you tell the client?",
      stage: "synthesis",
      revealedFactIds: [],
      exhibitIds: [],
      hint: false,
      done: false,
    },
    runs: [],
  });
  await append(uidA, sessionId, 2, {
    role: "candidate",
    requestId: randomUUID(),
    text: "I recommend cutting fixed costs by focusing on top revenue segments.",
  });
  await append(uidA, sessionId, 3, {
    role: "interviewer",
    reply: {
      say: "Thank you, that wraps up the case.",
      stage: "synthesis",
      revealedFactIds: [],
      exhibitIds: [],
      hint: false,
      done: true,
    },
    runs: [],
  });
  writeFileSync(
    `.data/${interviewsDir(uidA)}/${sessionId}/report-v1.json`,
    JSON.stringify({
      version: 1,
      length: 4,
      evaluation: {
        signals: {
          "Hypothesis in first two answers": null,
          "Distinct and exhaustive branches": null,
          "Structure fits the case": null,
          "Uses revealed facts": null,
          "Prioritises key drivers": null,
          "Shows business judgement": null,
          "Gives the answer first": null,
          "Supports the recommendation": null,
          "Proposes next steps": null,
          "Composed wording": null,
        },
        grades: {
          Structure: { level: 3, turn: 1, quote: "focusing on top revenue segments" },
          Hypothesis: null,
          Analysis: null,
          Maths: null,
          Synthesis: { level: 4, turn: 1, quote: "I recommend cutting fixed costs" },
          Communication: null,
        },
      },
    }),
    { mode: 0o600 },
  );

  // Mean of 3 and 4 = 3.5 >= 3, so m2-profit is now complete and nextStep moves to m3-quant!
  const stepAfterInterview = await nextStep(uidA, fixtureJourney);
  assert.equal(stepAfterInterview.kind, "learn");
  assert.equal(stepAfterInterview.moduleId, "m3-quant");
});

test("moduleForWeakSkill finds the best teaching module, prefers integrated journeys on ties, and filters by track", () => {
  const articles: LearnArticle[] = [
    {
      slug: "profit-tree",
      title: "Profitability trees",
      track: "consulting",
      category: "framework",
      tags: ["structuring", "quant"],
      source: "Fixture",
      related_case_types: ["profitability"],
      summary: "Profitability summary",
      body: "Body",
    },
    {
      slug: "case-maths",
      title: "Case maths",
      track: "consulting",
      category: "how-to",
      tags: ["quant", "estimation"],
      source: "Fixture",
      related_case_types: ["pricing"],
      summary: "Maths summary",
      body: "Body",
    },
    {
      slug: "pm-metrics",
      title: "Product metrics",
      track: "pm",
      category: "concept",
      tags: ["metrics-definition", "quant"],
      source: "Fixture",
      related_case_types: ["product-metrics"],
      summary: "PM metrics summary",
      body: "Body",
    },
  ];
  const baseCase: CaseSummary = {
    ...loadCatalog()[0],
    id: "case-quant-1",
    track: "consulting",
    skills: ["quant", "estimation"],
  };

  const bookJourney: Journey = {
    id: "iima-consulting",
    title: "IIMA Consulting",
    track: "consulting",
    source: "IIMA",
    modules: [
      {
        id: "mod-profit",
        title: "Profitability",
        order: 1,
        summary: "Profitability",
        learn: ["profit-tree"],
        prerequisites: [],
        practice: [],
        checkpoint: [{ question: "Q?" }],
      },
      {
        id: "mod-maths",
        title: "Case maths",
        order: 2,
        summary: "Maths",
        learn: ["case-maths"],
        prerequisites: ["mod-profit"],
        practice: ["case-quant-1"],
        checkpoint: [{ question: "Q?" }],
      },
    ],
  };

  const integratedJourney: Journey = {
    ...bookJourney,
    id: "integrated-consulting",
    title: "Integrated Consulting",
  };

  const pmJourney: Journey = {
    id: "iima-pm",
    title: "IIMA PM",
    track: "pm",
    source: "IIMA PM",
    modules: [
      {
        id: "mod-metrics",
        title: "Product metrics",
        order: 1,
        summary: "Metrics",
        learn: ["pm-metrics"],
        prerequisites: [],
        practice: [],
        checkpoint: [{ question: "Q?" }],
      },
    ],
  };

  // Zero journeys returns null.
  assert.equal(moduleForWeakSkill("quant", [], { articles, catalog: [baseCase] }), null);

  // Primary learn tag (case-maths) beats secondary tag (profit-tree), and integrated wins tie over book journey.
  const match = moduleForWeakSkill("quant", [bookJourney, integratedJourney, pmJourney], {
    articles,
    catalog: [baseCase],
    preferredTrack: "consulting",
    level: 1.5,
  });
  assert.equal(match?.journeyId, "integrated-consulting");
  assert.equal(match?.moduleId, "mod-maths");
  assert.match(match?.reason ?? "", /quant average is 1\.5\/4/);

  // Explicit track filter restricts to PM journey.
  const pmMatch = moduleForWeakSkill("quant", [bookJourney, integratedJourney, pmJourney], {
    articles,
    catalog: [baseCase],
    track: "pm",
  });
  assert.equal(pmMatch?.journeyId, "iima-pm");
  assert.equal(pmMatch?.moduleId, "mod-metrics");

  // Skill not taught by any module returns null.
  assert.equal(
    moduleForWeakSkill("creativity", [bookJourney, pmJourney], { articles, catalog: [baseCase] }),
    null,
  );
});
