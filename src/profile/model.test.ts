import { existsSync, mkdirSync, mkdtempSync, readFileSync, symlinkSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { startSession, candidateTurn } from "../interview/engine";
import { report } from "../interview/report";
import { signals } from "../interview/judgements";
import { userProfile } from "./store";
import test from "node:test";
import assert from "node:assert/strict";
import { buildProfile, estimateSkill, type Session } from "./model";
import { publicCaseId } from "../lib/cases/public-id";

function fixture(n: number): Session {
  return {
    timestamp: n, title: "Practice", href: "/report/" + n,
    case_type: n === 1 ? "growth" : "pricing",
    industry_group: n === 1 ? "education" : "other",
    outcome: n === 1 ? null : n,
    scores: { quant: { level: n, turn: 2 }, synthesis: { level: 5 - n, turn: 1 } },
    stats: {
      stageMs: { clarify: n * 100, structure: 0, analysis: 0, maths: 0, synthesis: 0 },
      completed: n > 1, firstStructureMs: n === 1 ? null : n * 100,
      hints: n === 1 ? ["analysis"] : [], questions: n, fillers: 1, candidateShare: 0.5,
      checks: [{ number: "10", turn: 1, result: n === 1 ? "wrong" : "within 5%" }],
    },
  };
}

test("insufficient history retains links without estimates", () => {
  assert.equal(buildProfile([]).analytics, null);
  const profile = buildProfile([fixture(1), fixture(2)]);
  assert.equal(profile.analytics, null);
  assert.equal(profile.recent[0].href, "/report/2");
});

test("orders rising and falling evidence and omits unsupported levels", () => {
  const data = buildProfile([3, 1, 2].map(fixture)).analytics;
  assert.ok(data);
  const quant = data.skills.find(row => row.skill === "quant");
  assert.equal(quant?.level, 2);
  assert.equal(quant?.confidence, "low");
  assert.deepEqual(quant?.trend.map(point => point.level), [1, 2, 3]);
  assert.equal(quant?.trend[2].href, "/report/3#answer-2");
  assert.deepEqual(data.skills.find(row => row.skill === "synthesis")?.trend.map(point => point.level), [4, 3, 2]);
  assert.equal(data.skills.find(row => row.skill === "creativity")?.level, null);
});

test("mixed groups compare with personal medians and exclude missing measurements", () => {
  const data = buildProfile([1, 2, 3, 4].map(fixture)).analytics;
  assert.ok(data);
  assert.equal(data.types[0].outcome, null);
  assert.equal(data.types[1].count, 3);
  assert.equal(data.industries[1].outcome, 3);
  assert.deepEqual(data.types[1].timing[0], { stage: "clarify", averageMs: 300, medianMs: 250 });
  assert.equal(data.types[1].timing[1].medianMs, null);
  assert.deepEqual(data.habits, {
    hintDependency: 0.25, questions: 2.5, talkRatio: 0.5, fillers: 1,
    mathsAccuracy: 0.75, firstStructureMs: 300, completion: 0.75,
  });
});

test("final turn saves a completed snapshot and returns the reply even if writing fails", async t => {
  const cwd = process.cwd();
  t.after(() => process.chdir(cwd));
  const userId = "student-1";
  const snapshot = `.data/users/${userId}/profile.json`;
  for (const failWrite of [false, true]) {
    const dir = mkdtempSync(join(tmpdir(), "profile-"));
    symlinkSync(join(cwd, "content"), join(dir, "content"));
    process.chdir(dir);
    const { sessionId } = await startSession(userId, "iima-2025-consulting-003");
    for (const text of ["I split by costs", "What changed?", "Analyse costs", "Calculate margins", "Summarise"]) {
      await candidateTurn(userId, sessionId, text, undefined, options => options[0]);
    }
    assert.equal(existsSync(snapshot), false);
    if (failWrite) mkdirSync(snapshot);
    const requestId = crypto.randomUUID();
    const reply = await candidateTurn(userId, sessionId, "I recommend expansion", requestId, options => options[0]);
    assert.equal(reply.done, true);
    assert.deepEqual(await candidateTurn(userId, sessionId, "I recommend expansion", requestId), reply);
    if (!failWrite) {
      assert.equal(existsSync(snapshot), true);
      assert.equal((await userProfile(userId)).recent[0].completed, true);
    }
  }
});

test("report remains available and cached when the profile write fails", async t => {
  const cwd = process.cwd();
  const dir = mkdtempSync(join(tmpdir(), "profile-"));
  symlinkSync(join(cwd, "content"), join(dir, "content"));
  process.chdir(dir);
  t.after(() => process.chdir(cwd));
  const userId = "student-1";
  const caseId = "iima-2025-consulting-003";
  const { sessionId } = await startSession(userId, caseId);
  await candidateTurn(userId, sessionId, "I split by costs", undefined, options => options[0]);
  mkdirSync(`.data/users/${userId}/profile.json`);
  const saved = await report(userId, caseId, sessionId, () => ({
    signals: Object.fromEntries(Object.keys(signals.shape).map(key => [key, null])),
    grades: {
      Structure: { level: 3, turn: 1, quote: "split by costs" },
      Maths: null, Analysis: null, Hypothesis: null, Communication: null, Synthesis: null,
    },
    fix: null,
  }));
  assert.equal(saved?.grades.Structure?.level, 3);
  assert.deepEqual(await report(userId, caseId, sessionId, () => assert.fail("expected cached report")), saved);
});

test("user profile skips retired cases, maps report evidence and drops stale grades", async t => {
  const cwd = process.cwd();
  const dir = mkdtempSync(join(tmpdir(), "profile-"));
  symlinkSync(join(cwd, "content"), join(dir, "content"));
  process.chdir(dir);
  t.after(() => process.chdir(cwd));
  const userId = "student-1";
  const snapshot = `.data/users/${userId}/profile.json`;
  const id = "iima-2025-consulting-003";
  const retired = (await startSession(userId, id)).sessionId;
  writeFileSync(`.data/users/${userId}/interviews/${retired}/0.json`, JSON.stringify({
    role: "start", caseId: "retired", timestamp: 1,
  }));
  let sessionId = "";
  for (let i = 0; i < 3; i++) {
    const caseId = i === 0 ? "iima-2025-consulting-112" : id;
    sessionId = (await startSession(userId, caseId)).sessionId;
    await candidateTurn(userId, sessionId, "I split by costs", undefined, options => options[0]);
    if (i === 0) {
      assert.equal((await userProfile(userId)).count, 1);
      assert.equal(existsSync(snapshot), false);
    }
    await report(userId, caseId, sessionId, () => ({
      signals: {
        ...Object.fromEntries(Object.keys(signals.shape).map(key => [key, null])),
        "Shows business judgement": { yes: true, turn: 1, quote: "costs" },
        "Prioritises key drivers": { yes: false, turn: 1, quote: "costs" },
      },
      grades: {
        Structure: { level: 3, turn: 1, quote: "split by costs" },
        Maths: { level: 4, turn: 1, quote: "costs" }, Analysis: null, Hypothesis: null, Communication: null, Synthesis: null,
      },
      fix: null,
    }));
  }
  const profile = await userProfile(userId);
  assert.equal(existsSync(snapshot), true);
  assert.equal(profile.count, 3);
  const skill = (name: string) => profile.analytics?.skills.find(row => row.skill === name);
  assert.equal(skill("structuring")?.level, 3);
  assert.equal(skill("business-judgement")?.level, 3);
  assert.equal(skill("prioritisation")?.level, 2);
  assert.equal(skill("quant")?.level, 4);
  assert.equal(skill("estimation")?.count, 1);
  assert.match(skill("estimation")?.trend[0].href ?? "", new RegExp(`/${publicCaseId("iima-2025-consulting-112")}/report/.*#answer-1$`));
  assert.doesNotMatch(readFileSync(snapshot, "utf8"), /split by costs|quote|transcript/);
  await candidateTurn(userId, sessionId, "What changed?", undefined, options => options[0]);
  assert.deepEqual(await userProfile(userId), profile);
  for (const text of ["Analyse costs", "Calculate margins", "Summarise", "I recommend expansion"]) {
    await candidateTurn(userId, sessionId, text, undefined, options => options[0]);
  }
  assert.equal((await userProfile(userId)).recent.find(row => row.href.endsWith(sessionId))?.completed, true);
  assert.equal((await userProfile(userId)).analytics?.skills.find(row => row.skill === "structuring")?.level, null);
  // A snapshot from before interviews ended early stopped counting as completed is made again.
  writeFileSync(snapshot, '{"count":99}');
  assert.equal((await userProfile(userId)).count, 3);
  writeFileSync(snapshot, '{"version":2,"count":3}');
  await assert.rejects(() => userProfile(userId), /recent/);
});

test("v2 quantitative metrics and qualitative dimensions feed skill estimates and metricsV2 summary", () => {
  const makeV2 = (n: number, overlap = false): Session => ({
    timestamp: n * 1000,
    title: `Case ${n}`,
    href: `/interviews/case-${n}/report/11111111-1111-4111-8111-11111111111${n}`,
    case_type: "profitability",
    industry_group: "education",
    outcome: 3,
    scores: {},
    qualitative: {
      dimensions: {
        structureQuality: null,
        hypothesisDriven: null,
        businessJudgement: null,
        communicationClarity: null,
        poise: null,
        creativity: {
          score: 5,
          rationale: "Novel channel ideas.",
          evidence: [{ turn: 2, quote: "partner with alumni" }],
        },
        synthesis: null,
      },
      strengths: ["Creative channel ideas"],
      fixes: ["Watch pacing"],
      nextDrill: null,
    },
    stats: {
      stageMs: { clarify: 60_000, structure: 90_000, analysis: 120_000, maths: 90_000, synthesis: 60_000 },
      completed: true,
      firstStructureMs: 60_000,
      hints: [],
      questions: 2,
      fillers: 2,
      candidateShare: 0.6,
      checks: [],
      wpm: 130,
      fillersPerMin: 1.5,
      clarifying: { count: 2, relevantCount: 2, relevanceRate: 1 },
      factUnlockRate: 0.5,
      structure: {
        buckets: 3,
        depth: 2,
        meceOverlapFlags: overlap ? ['Overlap between "Revenue" and "Sales" (synonymous buckets)'] : [],
      },
      maths: { attempted: 2, verifiable: 2, correct: 2, accuracy: 1, avgMsPerOperation: 5000 },
      hintsByLevel: {
        level1: 0, level2: 0, level3: 0, total: 0,
        byStage: { clarify: 0, structure: 0, analysis: 0, maths: 0, synthesis: 0 },
      },
      hypotheses: { statements: 1, revisions: 1, firstTurn: 2 },
      synthesis: { wordCount: 30, hasAnswer: true, hasReasons: true, hasNextSteps: true, completeness: 1 },
      pacing: { longSilences: 1, interruptions: 0, longSilenceThresholdMs: 15_000 },
    },
  });

  const clean = makeV2(1, false);
  const overlapping = makeV2(2, true);
  assert.equal(estimateSkill(clean, "structuring")?.level, 4);
  assert.equal(estimateSkill(overlapping, "structuring")?.level, 3.5);
  assert.equal(estimateSkill(clean, "clarifying-questions")?.level, 3.5);
  assert.equal(estimateSkill(clean, "hypothesis")?.level, 4);
  assert.equal(estimateSkill(clean, "quant")?.level, 4);
  assert.equal(estimateSkill(clean, "synthesis")?.level, 4);
  assert.equal(estimateSkill(clean, "creativity")?.level, 4);
  assert.equal(estimateSkill(clean, "product-sense"), null);

  // Blending qualitative + quantitative: 0.7 * 2 + 0.3 * 4 = 2.6
  const blended = estimateSkill({ ...clean, scores: { structuring: { level: 2, turn: 3 } } }, "structuring");
  assert.deepEqual(blended, { level: 2.6, turn: 3 });

  const profile = buildProfile([clean, overlapping, makeV2(3, false)]).analytics;
  assert.ok(profile);
  assert.equal(profile.skills.find(s => s.skill === "clarifying-questions")?.level, 3.5);
  assert.equal(profile.skills.find(s => s.skill === "creativity")?.level, 4);
  assert.equal(profile.skills.find(s => s.skill === "hypothesis")?.level, 4);
  assert.equal(profile.metricsV2?.wpm, 130);
  assert.equal(profile.metricsV2?.fillersPerMin, 1.5);
  assert.equal(profile.metricsV2?.clarifyingRelevance, 1);
  assert.equal(profile.metricsV2?.mathsOpAccuracy, 1);
  assert.equal(profile.metricsV2?.avgMsPerMathsOp, 5000);
  assert.equal(profile.metricsV2?.synthesisCompleteness, 1);
  assert.equal(profile.metricsV2?.longSilences, 1);
  assert.equal(profile.metricsV2?.interruptions, 0);
});
