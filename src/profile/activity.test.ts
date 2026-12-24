import assert from "node:assert/strict";
import { mkdtempSync, symlinkSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import test from "node:test";
import { candidateTurn, endInterview, startSession } from "../interview/engine";
import { signals } from "../interview/judgements";
import { report } from "../interview/report";
import { userActivity } from "./store";
import {
  filterHistory,
  formatDuration,
  greetingForHour,
  istDayKey,
  radarPoints,
  scorePercent,
  summarizeActivity,
  type HistoryItem,
} from "./activity";

const DAY_MS = 86_400_000;

function makeItem(overrides: Partial<HistoryItem> = {}): HistoryItem {
  return {
    href: "/interviews/case-1/report/11111111-1111-4111-8111-111111111111",
    caseId: "case-1",
    title: "Coffee Chain Profitability",
    track: "consulting",
    caseType: "profitability",
    industryGroup: "food-beverage",
    timestamp: Date.parse("2026-12-20T06:00:00Z"),
    completed: true,
    endedEarly: false,
    outcome: 3.5,
    durationMs: 18 * 60_000,
    ...overrides,
  };
}

test("summarizeActivity computes streak across consecutive IST days and handles gaps", () => {
  const now = Date.parse("2026-12-20T12:00:00Z"); // 17:30 IST on Dec 20
  const items: HistoryItem[] = [
    makeItem({ timestamp: now - 2 * 3600_000, outcome: null, durationMs: 10 * 60_000, completed: false }),
    makeItem({ timestamp: now - DAY_MS, outcome: 3.2, durationMs: 22 * 60_000 }),
    makeItem({ timestamp: now - 2 * DAY_MS, outcome: 2.8, durationMs: 15 * 60_000 }),
    // Gap on day -3; day -4 should not extend streak
    makeItem({ timestamp: now - 4 * DAY_MS, outcome: 3.0, durationMs: 12 * 60_000 }),
    // Older than 7 days should not count in weekly practice
    makeItem({ timestamp: now - 10 * DAY_MS, outcome: 4.0, durationMs: 45 * 60_000 }),
  ];

  const summary = summarizeActivity(items, now);
  // Today's session is unfinished, so the streak runs from yesterday.
  assert.equal(summary.streakDays, 2);
  assert.equal(summary.longestStreakDays, 2);
  assert.deepEqual(summary.calendarDays, [now - 10 * DAY_MS, now - 4 * DAY_MS, now - 2 * DAY_MS, now - DAY_MS].map(istDayKey));
  assert.equal(summary.weeklySessions, 4);
  assert.equal(summary.weeklyPracticeMs, (10 + 22 + 15 + 12) * 60_000);
  assert.equal(summary.weeklyDays.length, 7);
  assert.equal(summary.weeklyDays[6].isoDate, istDayKey(now));
  assert.equal(summary.weeklyDays[6].active, true);
  assert.equal(summary.lastSession?.outcome, null);
  assert.equal(summary.lastGraded?.outcome, 3.2);
});

test("summarizeActivity keeps yesterday streak alive and returns zero on empty or broken history", () => {
  const now = Date.parse("2026-12-20T12:00:00Z");
  const empty = summarizeActivity([], now);
  assert.equal(empty.streakDays, 0);
  assert.equal(empty.weeklyPracticeMs, 0);
  assert.equal(empty.lastGraded, null);

  const yesterdayOnly = summarizeActivity([makeItem({ timestamp: now - DAY_MS })], now);
  assert.equal(yesterdayOnly.streakDays, 1);

  const stale = summarizeActivity([makeItem({ timestamp: now - 3 * DAY_MS })], now);
  assert.equal(stale.streakDays, 0);
  assert.equal(stale.longestStreakDays, 1);

  const unfinished = summarizeActivity([makeItem({ timestamp: now, completed: false })], now);
  assert.equal(unfinished.streakDays, 0);
  assert.deepEqual(unfinished.calendarDays, []);

  const old = summarizeActivity([makeItem({ timestamp: now - 90 * DAY_MS })], now);
  assert.deepEqual(old.calendarDays, []);
});

test("filterHistory narrows by search, type, industry and completion status", () => {
  const rows = [
    makeItem({ title: "Airline Turnaround", caseType: "turnaround", industryGroup: "travel-hospitality", completed: true }),
    makeItem({ title: "FMCG Pricing", caseType: "pricing", industryGroup: "consumer-fmcg", completed: false }),
    makeItem({ title: "Retail Pricing", caseType: "pricing", industryGroup: "retail-ecommerce", completed: true }),
  ];

  assert.equal(filterHistory(rows, { q: "pricing" }).length, 2);
  assert.equal(filterHistory(rows, { caseType: "pricing", status: "completed" }).length, 1);
  assert.equal(filterHistory(rows, { industryGroup: "travel-hospitality" }).length, 1);
  assert.equal(filterHistory(rows, { status: "in-progress" }).length, 1);
  assert.equal(filterHistory(rows, { status: "ended-early" }).length, 0);
  const early = [...rows, makeItem({ completed: false, endedEarly: true })];
  assert.equal(filterHistory(early, { status: "ended-early" }).length, 1);
  assert.equal(filterHistory(early, { status: "in-progress" }).length, 1);
  assert.equal(filterHistory(rows, { q: "nonexistent" }).length, 0);
});

test("formatting, greeting, scorePercent and radarPoints handle normal and edge inputs", () => {
  assert.equal(scorePercent(3.4), 85);
  assert.equal(scorePercent(null), null);
  assert.equal(scorePercent(Number.NaN), null);
  assert.equal(formatDuration(0), "0 min");
  assert.equal(formatDuration(20_000), "< 1 min");
  assert.equal(formatDuration(25 * 60_000), "25 min");
  assert.equal(formatDuration(90 * 60_000), "1h 30m");

  assert.equal(greetingForHour(9, "Asha Rao"), "Good morning, Asha");
  assert.equal(greetingForHour(14, "Asha"), "Good afternoon, Asha");
  assert.equal(greetingForHour(22, "   "), "Good evening, Student");

  assert.deepEqual(radarPoints([], 4, 80, 100, 100), []);
  assert.deepEqual(radarPoints([{ label: "A", value: 4 }], 0, 80, 100, 100), []);
  const pts = radarPoints(
    [
      { label: "Structure", value: 4 },
      { label: "Maths", value: 2 },
      { label: "Synthesis", value: 4 },
      { label: "Hypothesis", value: 0 },
    ],
    4,
    80,
    100,
    100,
  );
  assert.equal(pts.length, 4);
  assert.equal(pts[0].x, 100);
  assert.equal(pts[0].y, 20);
  assert.equal(pts[1].x, 140);
  assert.equal(pts[1].y, 100);
  assert.equal(pts[3].x, 100);
  assert.equal(pts[3].y, 100);
});

test("userActivity loads persisted user sessions and grades without exposing raw transcript text", async t => {
  const cwd = process.cwd();
  const dir = mkdtempSync(join(tmpdir(), "activity-"));
  symlinkSync(join(cwd, "content"), join(dir, "content"));
  process.chdir(dir);
  t.after(() => process.chdir(cwd));

  const empty = await userActivity("fresh-student");
  assert.equal(empty.history.length, 0);
  assert.equal(empty.streakDays, 0);

  const userId = "student-activity";
  const caseId = "iima-2025-consulting-003";
  const { sessionId } = await startSession(userId, caseId);
  await candidateTurn(userId, sessionId, "My secret answer splits by revenue and cost", undefined, options => options[0]);
  const grade = () => report(userId, caseId, sessionId, () => ({
    signals: Object.fromEntries(Object.keys(signals.shape).map(key => [key, null])),
    grades: {
      Structure: { level: 4, turn: 1, quote: "splits by revenue" },
      Maths: { level: 3, turn: 1, quote: "revenue" },
      Analysis: null,
      Hypothesis: null,
      Communication: null,
      Synthesis: null,
    },
    fix: null,
  }));

  // An interview ended early keeps its grades but has no overall score.
  await grade();
  const early = await userActivity(userId);
  assert.equal(early.history.length, 1);
  assert.equal(early.history[0].completed, false);
  assert.equal(early.history[0].endedEarly, false);
  assert.equal(early.streakDays, 0);
  assert.equal(early.lastGraded, null);

  for (const text of ["What changed?", "Analyse costs", "Calculate margins", "Summarise", "I recommend expansion"]) {
    await candidateTurn(userId, sessionId, text, undefined, options => options[0]);
  }
  await grade();
  const summary = await userActivity(userId);
  assert.equal(summary.history[0].completed, true);
  assert.equal(summary.history[0].endedEarly, false);

  const { sessionId: quit } = await startSession(userId, caseId);
  await candidateTurn(userId, quit, "Revenue first", undefined, options => options[0]);
  await endInterview(userId, quit);
  assert.equal((await userActivity(userId)).history.find(item => item.href.endsWith(quit))?.endedEarly, true);
  assert.equal(summary.lastGraded?.outcome, 3.5);
  assert.equal(summary.history[0].track, "consulting");
  assert.doesNotMatch(JSON.stringify(summary), /My secret answer/);
});
