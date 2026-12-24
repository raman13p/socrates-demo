import assert from "node:assert/strict";
import { randomUUID } from "node:crypto";
import { mkdirSync, mkdtempSync, symlinkSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import test from "node:test";
import { emptyQualitative } from "../interview/judgements";
import { storage } from "../lib/storage";
import type { Storage } from "../lib/storage/types";
import type { SavedReport } from "../metrics/catalog";
import { computeStanding, LIMITS, standing, type Interview } from "./standing";

const DAY_MS = 86_400_000;
const NOW = Date.parse("2026-12-20T12:00:00Z");

function report(score: number, extra: Partial<SavedReport["metrics"]> = {}): SavedReport {
  return {
    metrics: {
      completed: true, ended: true, stageMs: {}, firstStructureMs: null, candidateShare: 0.5, hints: [], facts: 0, available: 0,
      ...extra,
    },
    overall: { score },
  };
}

function interviews(score: number, count: number = LIMITS.interviews, extra: Partial<SavedReport["metrics"]> = {}): Interview[] {
  return Array.from({ length: count }, (_, i) => ({
    caseId: `case-${i}`, caseType: "profitability", timestamp: NOW - i * DAY_MS,
    href: `/interviews/case-${i}/report/${i}`, report: report(score, extra),
  }));
}

// Batch of `size` students whose overall scores are 100, 99, 98, ...
function batch(size: number) {
  return Array.from({ length: size }, (_, i) => interviews(100 - i));
}

function overall(result: ReturnType<typeof computeStanding>) {
  const item = result.measures.find(measure => measure.id === "overall");
  assert.ok(item);
  return item;
}

test("bands follow the exact edges of a 20-student batch", () => {
  const students = batch(20);
  const at = (rank: number) => overall(computeStanding(students[rank - 1], students, [], NOW)).band;
  assert.equal(at(1), 5, "top 1% needs 100 students");
  assert.equal(at(2), 10);
  assert.equal(at(4), 20);
  assert.equal(at(5), null);
});

test("top 1% opens at 100 students", () => {
  const students = batch(100);
  assert.equal(overall(computeStanding(students[0], students, [], NOW)).band, 1);
  assert.equal(overall(computeStanding(students[1], students, [], NOW)).band, 5);
});

test("a tie at the best value larger than a band gets no band", () => {
  const students = Array.from({ length: 100 }, () => interviews(80));
  assert.equal(overall(computeStanding(students[0], students, [], NOW)).band, null);
});

test("a partial tie gets the smallest band that holds the whole group", () => {
  const students = batch(20);
  students[1] = interviews(100);
  const top = overall(computeStanding(students[0], students, [], NOW));
  assert.equal(top.band, 10, "two students tied at the top do not both fit in the top 5%");
  assert.equal(overall(computeStanding(students[1], students, [], NOW)).band, 10);

  students[4] = interviews(97);
  assert.equal(overall(computeStanding(students[3], students, [], NOW)).band, null, "positions 4-5 overflow the top 20%");
  assert.equal(overall(computeStanding(students[4], students, [], NOW)).band, null);
});

test("a student who left at once gets no personal strength from doing very little", () => {
  const own = interviews(5, 3, { stageMs: { clarify: 4_000 }, hints: [], candidateShare: 0 });
  const result = computeStanding(own, [own], [], NOW);
  assert.deepEqual(result.strengths, []);
});

test("too few students gives no band, only how many more are needed", () => {
  const students = batch(19);
  const result = overall(computeStanding(students[0], students, [], NOW));
  assert.equal(result.band, null);
  assert.equal(result.moreStudents, 1);
  assert.equal(result.value, 100);
});

test("too few interviews gives no value, but one interview counts as a case solved", () => {
  const own = interviews(90, 2);
  const result = computeStanding(own, [own, ...batch(25)], [], NOW);
  assert.equal(overall(result).value, null);
  assert.equal(overall(result).moreInterviews, 1);
  const solved = result.measures.find(measure => measure.id === "cases-solved");
  assert.equal(solved?.value, 2);
  assert.equal(solved?.moreInterviews, 0);
});

test("a weak student gets no rank, a personal strength and things to work on", () => {
  const students = batch(20);
  const own = interviews(81, 3, { hints: ["maths", "maths", "analysis", "maths"], maths: { verifiable: 4, correct: 1, accuracy: 0.25 } })
    .map(item => ({ ...item, caseId: "case-0" }));
  students[19] = own;
  const result = computeStanding(own, students, [], NOW);
  assert.equal(overall(result).band, null);
  assert.ok(result.measures.every(measure => measure.band === null));
  assert.doesNotMatch(JSON.stringify(result), /percentile|rank/i);
  assert.equal(result.strengths.length, 1);
  assert.equal(result.strengths[0].personal, true);
  assert.equal(result.strengths[0].band, null);
  assert.ok(result.workOn.length > 0 && result.workOn.length <= 3);
  assert.ok(result.workOn.some(item => item.id === "skill:quant"));
  assert.ok(result.workOn.every(item => item.nextStep.length > 0 && !("band" in item)));
});

test("strengths lead with the best bands", () => {
  const students = batch(20);
  const result = computeStanding(students[0], students, [], NOW);
  assert.equal(result.strengths[0].id, "overall");
  assert.equal(result.strengths[0].personal, false);
  assert.ok(result.strengths.length <= 5);
});

test("streaks, solved counts and trends come from completed interviews only, oldest first", () => {
  const own = interviews(70);
  const result = computeStanding(own, [own], ["case-0", "case-1", "case-9", "case-8"], NOW);
  assert.deepEqual(result.streak, { current: 3, longest: 3 });
  assert.deepEqual(result.solvedByType, [{ caseType: "profitability", solved: 3 }]);
  assert.deepEqual(result.interviewable, { solved: 2, total: 4, share: 0.5 });
  assert.equal(result.trends.interviews.length, 3);
  assert.ok(result.trends.interviews[0].timestamp < result.trends.interviews[2].timestamp);
  assert.equal(result.trends.byType[0].points.length, 3);
});

function save(userId: string, caseId: string, files: Record<string, string>) {
  const dir = `.data/users/${userId}/interviews/${randomUUID()}`;
  mkdirSync(dir, { recursive: true });
  writeFileSync(`${dir}/0.json`, JSON.stringify({ role: "start", caseId, timestamp: NOW }));
  for (const [name, text] of Object.entries(files)) writeFileSync(`${dir}/${name}`, text);
}

test("standing reads saved reports, skips broken files and offline grades, and returns no other student's data", async t => {
  const cwd = process.cwd();
  const dir = mkdtempSync(join(tmpdir(), "standing-"));
  symlinkSync(join(cwd, "content"), join(dir, "content"));
  process.chdir(dir);
  t.after(() => process.chdir(cwd));

  const caseId = "iima-2025-consulting-003";
  const graded = (score: number, quote: string) => {
    const qualitative = emptyQualitative();
    qualitative.dimensions.poise = { score: 4, rationale: "Calm.", evidence: [{ turn: 1, quote }] };
    return JSON.stringify({ ...report(score), qualitative });
  };
  save("own-student", caseId, { "report-v1.json": graded(60, "my own words") });
  save("own-student", caseId, { "report-v1.json": "{ broken" });
  save("own-student", caseId, { "report-v1-offline.json": graded(99, "offline words") });
  save("other-student", caseId, { "report-v1.json": graded(95, "OTHER-SECRET quote") });

  // Saved before early endings stopped counting: only the one with a final answer still counts.
  const old = (score: number) => JSON.stringify({ ...report(score), metrics: { ...report(score).metrics, ended: undefined } });
  const line = (reply: object) => JSON.stringify({
    role: "interviewer", runs: [], timestamp: NOW,
    reply: { say: "Go on", stage: "synthesis", revealedFactIds: [], exhibitIds: [], hint: false, done: false, ...reply },
  });
  const said = (text: string) => JSON.stringify({ role: "candidate", requestId: randomUUID(), text, timestamp: NOW });
  save("old-student", caseId, { "1.json": said("End interview"), "2.json": line({ stage: "clarify", done: true }), "report-v1.json": old(90) });
  save("old-student", caseId, {
    "1.json": line({}), "2.json": said("I recommend cutting packaging costs."), "3.json": line({ done: true }), "report-v1.json": old(70),
  });
  assert.deepEqual((await standing("old-student", NOW)).trends.interviews.map(item => item.overall), [70]);

  // A lost database connection must not quietly leave a good result out.
  const files = storage();
  const shared = globalThis as typeof globalThis & { socratesStorage?: Storage };
  shared.socratesStorage = {
    ...files, find: (folder, names) => names ? files.find(folder, names) : Promise.reject(new Error("connection lost")),
  };
  await assert.rejects(standing("old-student", NOW + LIMITS.cacheMs), /connection lost/);
  shared.socratesStorage = files;

  const result = await standing("own-student", NOW);
  const solved = result.measures.find(measure => measure.id === "cases-solved");
  assert.equal(solved?.value, 1);
  assert.equal(solved?.moreStudents, LIMITS.students - 3);
  assert.equal(result.trends.interviews.length, 1);
  assert.equal(result.trends.interviews[0].overall, 60);
  assert.doesNotMatch(JSON.stringify(result), /other-student|OTHER-SECRET|offline words/);
});
