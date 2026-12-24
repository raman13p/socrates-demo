import "server-only";
import { z } from "zod";
import { loadCatalog } from "../lib/cases/catalog";
import { publicCaseId } from "../lib/cases/public-id";
import type { tagSchemas } from "../lib/cases/taxonomy";
import { storage } from "../lib/storage";
import { interviewsDir, userIdSchema } from "../lib/storage/user";
import { pilot } from "../interview/plan";
import { METRICS, normalise, savedReportSchema, type MetricDefinition, type SavedReport } from "../metrics/catalog";
import { hasFinalAnswer } from "../interview/answer";
import { loadPlan } from "../interview/plan-file";
import { DamagedInterviewError, history, MissingInterviewError } from "../interview/store";
import { streaks } from "./activity";

export const LIMITS = {
  interviews: 3,
  interviewsForCasesSolved: 1,
  students: 20,
  studentsForTop1: 100,
  cacheMs: 10 * 60_000,
} as const;

const BANDS = [1, 5, 10, 20] as const;
export type Band = (typeof BANDS)[number];

export type Interview = {
  caseId: string;
  caseType: string;
  timestamp: number;
  href: string;
  report: SavedReport;
};

type Skill = z.infer<typeof tagSchemas.skills.element>;

const SKILL_METRICS = {
  structuring: "structure-quality",
  hypothesis: "hypothesis-driven",
  "clarifying-questions": "clarifying-relevance",
  quant: "maths-accuracy",
  "business-judgement": "business-judgement",
  creativity: "creativity",
  synthesis: "synthesis",
  "product-sense": "product-sense",
} satisfies Partial<Record<Skill, string>>;

function metric(id: string): MetricDefinition {
  const definition = METRICS.find(item => item.id === id);
  if (!definition) throw new Error(`Unknown metric ${id}`);
  return definition;
}

type Measure = {
  id: string;
  label: string;
  kind: "overall" | "cases" | "type" | "skill" | "metric";
  compared: boolean;
  minimum: number;
  definition: MetricDefinition | null;
  own: (interviews: Interview[]) => { n: number; value: number | null };
};

function averaged(definition: MetricDefinition, keep: (item: Interview) => boolean = () => true) {
  return (interviews: Interview[]) => {
    const values = interviews.filter(keep).flatMap(item => definition.read(item.report)?.value ?? []);
    return { n: values.length, value: values.length ? values.reduce((a, b) => a + b) / values.length : null };
  };
}

function measures(own: Interview[]): Measure[] {
  const overall = metric("overall-score");
  const skillIds = new Set<string>(Object.values(SKILL_METRICS));
  const base = { minimum: LIMITS.interviews, compared: true };
  return [
    { ...base, id: "overall", label: overall.label, kind: "overall", definition: overall, own: averaged(overall) },
    {
      ...base, id: "cases-solved", label: "Cases solved", kind: "cases", minimum: LIMITS.interviewsForCasesSolved,
      definition: null, own: items => ({ n: items.length, value: new Set(items.map(item => item.caseId)).size }),
    },
    ...[...new Set(own.map(item => item.caseType))].map((caseType): Measure => ({
      ...base, id: `type:${caseType}`, label: `${caseType} cases`, kind: "type", definition: overall,
      own: averaged(overall, item => item.caseType === caseType),
    })),
    ...Object.entries(SKILL_METRICS).map(([skill, id]): Measure => ({
      ...base, id: `skill:${skill}`, label: metric(id).label, kind: "skill", definition: metric(id),
      own: averaged(metric(id)),
    })),
    ...METRICS.filter(item => item !== overall && !skillIds.has(item.id) && item.direction !== "neither")
      .map((definition): Measure => ({
        ...base, id: `metric:${definition.id}`, label: definition.label, kind: "metric",
        compared: definition.comparable, definition, own: averaged(definition),
      })),
  ];
}

// A tied group gets a band only if the whole group fits in it, so a tie never inflates anyone's band.
function bandFor(value: number, pool: number[], lowerIsBetter: boolean): Band | null {
  if (pool.length < LIMITS.students) return null;
  const lastOfGroup = Math.max(1, pool.filter(other => lowerIsBetter ? other <= value : other >= value).length);
  return BANDS.find(band =>
    (band !== 1 || pool.length >= LIMITS.studentsForTop1) && lastOfGroup <= Math.floor(pool.length * band / 100)) ?? null;
}

export function computeStanding(own: Interview[], batch: Interview[][], interviewable: readonly string[], now: number) {
  const results = measures(own).map(measure => {
    const mine = measure.own(own);
    const moreInterviews = Math.max(0, measure.minimum - mine.n);
    const value = moreInterviews ? null : mine.value;
    if (!measure.compared) return { measure, value, band: null, moreInterviews, moreStudents: 0 };
    const pool = batch.flatMap(interviews => {
      const theirs = measure.own(interviews);
      return theirs.n >= measure.minimum && theirs.value !== null ? [theirs.value] : [];
    });
    const lowerIsBetter = measure.definition?.direction === "lower";
    return {
      measure, value, moreInterviews,
      band: value === null ? null : bandFor(value, pool, lowerIsBetter),
      moreStudents: Math.max(0, LIMITS.students - pool.length),
    };
  });

  const scored = results.flatMap(result => result.value !== null && result.measure.definition
    ? [{ ...result, strength: normalise(result.measure.definition, result.value) }]
    : []);
  const leading = results.flatMap(result => result.band === null ? [] : [{ ...result, band: result.band }])
    .sort((a, b) => a.band - b.band)
    .slice(0, 5)
    .map(({ measure, value, band }) => ({ id: measure.id, label: measure.label, value, band, personal: false }));
  // Lower-is-better measures (hints, time, overlaps) look best when little happened, so they never become a
  // personal strength; nor does a measure in the bottom half of its range.
  const best = scored.filter(item => item.measure.definition?.direction === "higher" && item.strength >= 0.5)
    .sort((a, b) => b.strength - a.strength)[0];
  const strengths = leading.length || !best
    ? leading
    : [{ id: best.measure.id, label: best.measure.label, value: best.value, band: null, personal: true }];
  const strengthIds = new Set(strengths.map(item => item.id));
  const workOn = scored
    .filter(item => (item.measure.kind === "skill" || item.measure.kind === "metric") && !strengthIds.has(item.measure.id))
    .sort((a, b) => a.strength - b.strength)
    .slice(0, 3)
    .flatMap(({ measure }) => measure.definition ? [{ id: measure.id, label: measure.label, nextStep: measure.definition.nextStep }] : []);

  const sorted = [...own].sort((a, b) => a.timestamp - b.timestamp);
  const overall = metric("overall-score");
  const point = (item: Interview, definition: MetricDefinition) => {
    const reading = definition.read(item.report);
    return reading ? [{ timestamp: item.timestamp, href: item.href, value: reading.value }] : [];
  };
  const solved = (items: Interview[]) => new Set(items.map(item => item.caseId)).size;
  const types = [...new Set(sorted.map(item => item.caseType))];
  const solvedInterviewable = solved(own.filter(item => interviewable.includes(item.caseId)));

  return {
    measures: results.map(({ measure, value, band, moreInterviews, moreStudents }) => ({
      id: measure.id, label: measure.label, compared: measure.compared, value, band, moreInterviews, moreStudents,
    })),
    strengths,
    workOn,
    streak: streaks(own.map(item => item.timestamp), now),
    solvedByType: types.map(caseType => ({ caseType, solved: solved(own.filter(item => item.caseType === caseType)) })),
    interviewable: {
      solved: solvedInterviewable,
      total: interviewable.length,
      share: interviewable.length ? solvedInterviewable / interviewable.length : 0,
    },
    trends: {
      interviews: sorted.map(item => ({
        timestamp: item.timestamp,
        href: item.href,
        overall: overall.read(item.report)?.value ?? null,
        mathsAccuracy: metric("maths-accuracy").read(item.report)?.value ?? null,
        hintsUsed: metric("hints-used").read(item.report)?.value ?? null,
      })),
      byType: types.map(caseType => ({
        caseType,
        points: sorted.filter(item => item.caseType === caseType).flatMap(item => point(item, overall)),
      })),
      bySkill: Object.entries(SKILL_METRICS).map(([skill, id]) => ({
        skill,
        points: sorted.flatMap(item => point(item, metric(id))),
      })),
    },
  };
}

const startSchema = z.object({ role: z.literal("start"), caseId: z.string(), timestamp: z.number() });

function parseJson(text: string | undefined): unknown {
  try {
    return JSON.parse(text ?? "null");
  } catch {
    // A damaged record skips that interview instead of hiding the whole batch.
    return null;
  }
}

// Older saved reports counted any ended interview, so check those again.
async function answered(userId: string, sessionId: string, caseId: string): Promise<boolean> {
  let events: Awaited<ReturnType<typeof history>>;
  try {
    events = await history(userId, sessionId);
  } catch (error) {
    // Anything else, such as a lost database connection, must not leave a good result out.
    if (error instanceof DamagedInterviewError || error instanceof MissingInterviewError) return false;
    throw error;
  }
  try {
    return hasFinalAnswer(events, loadPlan(caseId));
  } catch {
    // The case is no longer offered.
    return false;
  }
}

// Graded interviews inside a storage folder, by student.
// Offline grades are saved as report-v1-offline.json and never count.
async function readGraded(folder: string, caseTypes: Map<string, string>): Promise<Map<string, Interview[]>> {
  const saved = new Map((await storage().find(folder, ["0.json", "report-v1.json"])).map(({ path, body }) => [path, body]));
  const students = new Map<string, Interview[]>();
  for (const [path, body] of saved) {
    const [, userId, id] = path.match(/^users\/([^/]+)\/interviews\/([^/]+)\/report-v1\.json$/) ?? [];
    if (!userIdSchema.safeParse(userId).success || !z.uuid().safeParse(id).success) continue;
    const start = startSchema.safeParse(parseJson(saved.get(path.replace(/report-v1\.json$/, "0.json"))));
    const report = savedReportSchema.safeParse(parseJson(body));
    if (!start.success || !report.success || !report.data.metrics.completed) continue;
    const { caseId, timestamp } = start.data;
    if (report.data.metrics.ended === undefined && !await answered(userId, id, caseId)) continue;
    const caseType = caseTypes.get(caseId);
    if (!caseType) continue;
    const interview = { caseId, caseType, timestamp, href: `/interviews/${publicCaseId(caseId)}/report/${id}`, report: report.data };
    students.set(userId, [...students.get(userId) ?? [], interview]);
  }
  return students;
}

let snapshot: { at: number; students: Map<string, Interview[]> } | null = null;

// Only the student's own values and group counts leave this function.
export async function standing(userId: string, now = Date.now()) {
  const caseTypes = new Map(loadCatalog().map(row => [row.id, row.case_type]));
  if (!snapshot || now - snapshot.at >= LIMITS.cacheMs) {
    snapshot = { at: now, students: await readGraded("users", caseTypes) };
  }
  const own = (await readGraded(interviewsDir(userId), caseTypes)).get(userId) ?? [];
  const others = [...snapshot.students].flatMap(([id, interviews]) => id === userId ? [] : [interviews]);
  return computeStanding(own, [own, ...others], pilot.options, now);
}
