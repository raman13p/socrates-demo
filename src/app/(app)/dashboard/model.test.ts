import assert from "node:assert/strict";
import test from "node:test";
import { emptyQualitative } from "@/interview/judgements";
import type { SavedReport } from "@/metrics/catalog";
import { computeStanding, LIMITS, type Interview } from "@/profile/standing";
import {
  batchShortfall,
  buildCalendarWeeks,
  buildCaseTypeRows,
  buildSkillRows,
  buildStrengthCards,
  buildTrendCard,
  classifyTrend,
  combinedStreakSummary,
  formatMeasureValue,
  isBlindRetestReason,
  selectLastInterview,
  selectNextStepSkill,
} from "./model";

const DAY_MS = 86_400_000;
const NOW = Date.parse("2026-12-22T12:00:00Z");

function makeReport(
  score: number,
  mathsAccuracy: number | null,
  hintsCount: number,
  structureScore = 4,
): SavedReport {
  const qualitative = emptyQualitative();
  qualitative.dimensions.structureQuality = {
    score: structureScore,
    rationale: "Clear branches.",
    evidence: [{ turn: 1, quote: "Let us break this into revenue and cost." }],
  };
  return {
    metrics: {
      completed: true,
      stageMs: {},
      firstStructureMs: 90_000,
      candidateShare: 0.62,
      hints: Array.from({ length: hintsCount }, () => "maths"),
      facts: 4,
      available: 5,
      maths: mathsAccuracy === null
        ? undefined
        : { verifiable: 4, correct: Math.round(mathsAccuracy * 4), accuracy: mathsAccuracy },
    },
    qualitative,
    overall: { score },
  };
}

function makeInterviews(scores: number[], caseType = "profitability"): Interview[] {
  return scores.map((score, index) => ({
    caseId: `${caseType}-${index}`,
    caseType,
    timestamp: NOW - (scores.length - 1 - index) * DAY_MS,
    href: `/interviews/${caseType}-${index}/report/00000000-0000-4000-8000-00000000000${index}`,
    report: makeReport(score, 0.75, Math.max(0, 3 - index), Math.min(5, 3 + index)),
  }));
}

test("formatMeasureValue formats scores, rates, counts, and handles non-finite inputs", () => {
  assert.equal(formatMeasureValue("overall", 84.6), "85/100");
  assert.equal(formatMeasureValue("cases-solved", 1), "1 case");
  assert.equal(formatMeasureValue("cases-solved", 7), "7 cases");
  assert.equal(formatMeasureValue("skill:quant", 0.875), "88%");
  assert.equal(formatMeasureValue("skill:structuring", 4.25), "4.3/5");
  assert.equal(formatMeasureValue("metric:hints-used", 1.5), "1.5 avg");
  assert.equal(formatMeasureValue("overall", Number.NaN), "—");
});

test("buildStrengthCards labels batch bands and personal strengths without batch claims", () => {
  const batch = Array.from({ length: LIMITS.students }, (_, i) => makeInterviews([95 - i, 96 - i, 97 - i]));
  const leader = computeStanding(batch[0], batch, ["profitability-0"], NOW);
  const leaderCards = buildStrengthCards(leader);
  assert.ok(leaderCards.length > 0);
  assert.equal(leaderCards[0].personal, false);
  assert.match(leaderCards[0].headline, /^Top \d+% in /);
  assert.match(leaderCards[0].evidence, /average across 3 interviews/);

  const weakOwn: Interview[] = [0, 1, 2].map(index => ({
    caseId: "profitability-0",
    caseType: "profitability",
    timestamp: NOW - (2 - index) * DAY_MS,
    href: `/interviews/profitability-0/report/00000000-0000-4000-8000-00000000009${index}`,
    report: makeReport(50, 0.25, 5, 2),
  }));
  const personalOnly = computeStanding(weakOwn, [...batch.slice(0, 19), weakOwn], ["profitability-0"], NOW);
  const personalCards = buildStrengthCards(personalOnly);
  assert.equal(personalCards.length, 1);
  assert.equal(personalCards[0].personal, true);
  assert.equal(personalCards[0].headline, "Your strongest skill");
  assert.equal(personalCards[0].band, null);
  assert.doesNotMatch(personalCards[0].headline, /top|%|rank|percentile/i);
});

test("batchShortfall reports how many more students are needed and 0 once met", () => {
  const smallBatch = Array.from({ length: 12 }, (_, i) => makeInterviews([80 - i, 82 - i, 84 - i]));
  const smallStanding = computeStanding(smallBatch[0], smallBatch, [], NOW);
  assert.equal(batchShortfall(smallStanding), LIMITS.students - 12);

  const fullBatch = Array.from({ length: LIMITS.students }, (_, i) => makeInterviews([90 - i, 91 - i, 92 - i]));
  const fullStanding = computeStanding(fullBatch[0], fullBatch, [], NOW);
  assert.equal(batchShortfall(fullStanding), 0);
});

test("buildCaseTypeRows and buildSkillRows compute solved counts, levels, trends and bands", () => {
  const own = makeInterviews([70, 78, 86], "market-entry");
  const batch = [own, ...Array.from({ length: LIMITS.students - 1 }, (_, i) => makeInterviews([50 + i, 51 + i, 52 + i], "market-entry"))];
  const standing = computeStanding(own, batch, [], NOW);

  const typeRows = buildCaseTypeRows(standing);
  assert.equal(typeRows.length, 1);
  assert.equal(typeRows[0].label, "Market entry");
  assert.equal(typeRows[0].solved, 3);
  assert.equal(typeRows[0].levelText, "78/100");
  assert.equal(typeRows[0].trendDirection, "improving");
  assert.equal(typeRows[0].trendText, "+16 pts");
  assert.equal(typeRows[0].band, 5);

  const skillRows = buildSkillRows(standing);
  const structuring = skillRows.find(row => row.id === "skill:structuring");
  assert.ok(structuring);
  assert.equal(structuring.solved, 3);
  assert.equal(structuring.levelText, "4.0/5");
  assert.equal(structuring.trendDirection, "improving");
});

test("buildCalendarWeeks produces 12 Monday-to-Sunday weeks with active and future flags", () => {
  const weeks = buildCalendarWeeks(["2026-12-21", "2026-12-22"], NOW);
  assert.equal(weeks.length, 12);
  assert.ok(weeks.every(week => week.days.length === 7));
  const lastWeek = weeks[11];
  // 2026-12-22 is a Tuesday (weekdayIndex 1 in Mon=0..Sun=6)
  assert.equal(lastWeek.days[0].isoDate, "2026-12-21");
  assert.equal(lastWeek.days[0].active, true);
  assert.equal(lastWeek.days[0].future, false);
  assert.equal(lastWeek.days[1].isoDate, "2026-12-22");
  assert.equal(lastWeek.days[1].active, true);
  assert.equal(lastWeek.days[1].future, false);
  assert.equal(lastWeek.days[2].future, true);
});

test("combinedStreakSummary merges completed sessions and graded standing reports", () => {
  const own = makeInterviews([75, 80], "profitability");
  const standing = computeStanding(own, [own], [], NOW);
  const summary = combinedStreakSummary({ history: [], calendarDays: [] }, standing, NOW);
  assert.equal(summary.current, 2);
  assert.equal(summary.longest, 2);
  assert.equal(summary.activeDays.length, 2);
});

test("buildTrendCard respects lower-is-better direction and handles empty series", () => {
  const hintsCard = buildTrendCard(
    "hints",
    "Hints used",
    [
      { timestamp: NOW - 2 * DAY_MS, href: "/r/1", value: 3 },
      { timestamp: NOW - DAY_MS, href: "/r/2", value: 2 },
      { timestamp: NOW, href: "/r/3", value: 1 },
    ],
    { direction: "lower", unit: "count", scale: [0, 5], format: v => `${v}` },
  );
  assert.equal(hintsCard.latestText, "1");
  assert.equal(hintsCard.direction, "improving");
  assert.equal(hintsCard.deltaText, "-2");
  assert.equal(hintsCard.points.length, 3);

  const emptyCard = buildTrendCard(
    "maths",
    "Maths accuracy",
    [{ timestamp: NOW, href: "/r/1", value: null }],
    { direction: "higher", unit: "pct", scale: [0, 1], format: v => `${Math.round(v * 100)}%` },
  );
  assert.equal(emptyCard.latestText, "—");
  assert.equal(emptyCard.direction, "insufficient");
  assert.equal(emptyCard.points.length, 0);
  assert.equal(classifyTrend([80], "higher", "pts").text, "1 case");
});

test("isBlindRetestReason detects blind retest explanations", () => {
  assert.equal(
    isBlindRetestReason("It’s been at least two days since a score of 2/4, so try a fresh case in a different context."),
    true,
  );
  assert.equal(
    isBlindRetestReason("Your last 3 scores in quant averaged 2.0/4, so practise it here."),
    false,
  );
});

test("selectNextStepSkill suppresses study guide skill during a blind retest even when workOnSkill exists", () => {
  assert.equal(
    selectNextStepSkill(
      {
        reason: "It’s been at least two days since a score of 2/4, so try a fresh case in a different context.",
        focusSkills: [],
      },
      "quant",
    ),
    null,
  );
  assert.equal(
    selectNextStepSkill(
      {
        reason: "Your last 3 scores in quant averaged 2.0/4, so practise it here.",
        focusSkills: ["quant"],
      },
      "structuring",
    ),
    "quant",
  );
  assert.equal(
    selectNextStepSkill(
      {
        reason: "A balanced next case to build your baseline.",
        focusSkills: [],
      },
      "structuring",
    ),
    "structuring",
  );
});

test("buildStrengthCards uses actual contributing readings and omits total-interview counts for optional metrics", () => {
  const baseStanding = computeStanding(makeInterviews([80, 82, 84]), [makeInterviews([80, 82, 84])], [], NOW);
  const customStanding = {
    ...baseStanding,
    strengths: [
      { id: "overall", label: "Overall score", value: 82, band: 5 as const, personal: false },
      { id: "metric:hints-used", label: "Hints used", value: 1, band: 10 as const, personal: false },
      { id: "metric:marketing-sense", label: "Marketing sense", value: 4.5, band: 5 as const, personal: false },
    ],
    trends: {
      ...baseStanding.trends,
      interviews: [
        { timestamp: NOW - 4 * DAY_MS, href: "/interviews/a/report/1", overall: 80, mathsAccuracy: 0.8, hintsUsed: 1 },
        { timestamp: NOW - 3 * DAY_MS, href: "/interviews/b/report/2", overall: 82, mathsAccuracy: 0.8, hintsUsed: 1 },
        { timestamp: NOW - 2 * DAY_MS, href: "/interviews/c/report/3", overall: 84, mathsAccuracy: 0.8, hintsUsed: 1 },
        { timestamp: NOW - DAY_MS, href: "/interviews/d/report/4", overall: null, mathsAccuracy: null, hintsUsed: null },
        { timestamp: NOW, href: "/interviews/e/report/5", overall: null, mathsAccuracy: null, hintsUsed: null },
      ],
    },
  };

  const cards = buildStrengthCards(customStanding);
  assert.equal(cards[0].evidence, "82/100 average across 3 interviews");
  assert.equal(cards[1].evidence, "1 avg average across 3 interviews");
  assert.equal(cards[2].evidence, "4.5/5 average");
});

test("buildSkillRows counts distinct case IDs per skill and suppresses bands for workOn skills", () => {
  const repeatedOwn: Interview[] = [0, 1, 2].map(index => ({
    caseId: "profitability-0",
    caseType: "profitability",
    timestamp: NOW - (2 - index) * DAY_MS,
    href: `/interviews/profitability-0/report/00000000-0000-4000-8000-00000000001${index}`,
    report: makeReport(85, 0.9, 1, 4),
  }));
  const standing = computeStanding(repeatedOwn, [repeatedOwn], [], NOW);
  const withWorkOnBand = {
    ...standing,
    measures: standing.measures.map(item =>
      item.id === "skill:structuring" || item.id === "skill:quant"
        ? { ...item, band: 20 as const }
        : item,
    ),
    workOn: [{ id: "skill:structuring", label: "Structure quality", nextStep: "State branches upfront." }],
  };

  const rows = buildSkillRows(withWorkOnBand);
  const structuring = rows.find(row => row.id === "skill:structuring");
  const quant = rows.find(row => row.id === "skill:quant");
  assert.ok(structuring);
  assert.ok(quant);
  assert.equal(structuring.solved, 1);
  assert.equal(structuring.band, null);
  assert.equal(quant.solved, 1);
  assert.equal(quant.band, 20);
});

test("selectLastInterview picks the latest session and never borrows another session's score", () => {
  const own = makeInterviews([82], "profitability");
  const standing = computeStanding(own, [own], [], NOW);
  const olderGraded = {
    href: own[0].href,
    caseId: "profitability-0",
    title: "Older graded case",
    track: "consulting" as const,
    caseType: "profitability",
    industryGroup: "retail",
    timestamp: own[0].timestamp,
    completed: true,
    endedEarly: false,
    outcome: 3.3,
    durationMs: 600_000,
  };
  const newerUngraded = {
    href: "/interviews/market-entry-1/report/00000000-0000-4000-8000-000000000099",
    caseId: "market-entry-1",
    title: "Newer ungraded case",
    track: "consulting" as const,
    caseType: "market-entry",
    industryGroup: "technology",
    timestamp: own[0].timestamp + DAY_MS,
    completed: true,
    endedEarly: false,
    outcome: null,
    durationMs: 500_000,
  };

  const latest = selectLastInterview(
    standing,
    { history: [newerUngraded, olderGraded], lastSession: newerUngraded },
    new Map(),
  );
  assert.ok(latest);
  assert.equal(latest.href, newerUngraded.href);
  assert.equal(latest.title, "Newer ungraded case");
  assert.equal(latest.scoreText, null);

  // Latest standing entry with null overall must not borrow an older session's outcome.
  const nullOverallStanding = {
    ...standing,
    trends: {
      ...standing.trends,
      interviews: [
        { timestamp: own[0].timestamp + DAY_MS, href: newerUngraded.href, overall: null, mathsAccuracy: null, hintsUsed: null },
      ],
    },
  };
  const noBorrow = selectLastInterview(
    nullOverallStanding,
    { history: [olderGraded], lastSession: olderGraded },
    new Map([["market-entry-1", { title: "Catalog title", case_type: "market-entry" }]]),
  );
  assert.ok(noBorrow);
  assert.equal(noBorrow.href, newerUngraded.href);
  assert.equal(noBorrow.title, "Catalog title");
  assert.equal(noBorrow.scoreText, null);
});
