import "server-only";
import { readFileSync } from "node:fs";
import { z } from "zod";
import { loadCatalog } from "../lib/cases/catalog";
import { caseIdFrom, publicCaseId } from "../lib/cases/public-id";
import { storage } from "../lib/storage";
import { withClaim } from "../lib/storage/claim";
import { interviewsDir, profilePath } from "../lib/storage/user";
import { allInterviews, boardFrom, turns } from "../interview/store";
import { studentAnswers } from "../interview/answer";
import { metrics } from "../interview/metrics";
import { tagSchemas, CASE_TYPES } from "../lib/cases/taxonomy";
import { parsePlan, pilot, stages } from "../interview/plan";
import { boardQuotes, signals, verified } from "../interview/judgements";
import { buildProfile, mean, type Session } from "./model";
import { summarizeActivity, type ActivitySummary, type HistoryItem } from "./activity";

const grade = z.object({ level: z.int().min(1).max(4), turn: z.int(), quote: z.string() }).nullable();
const cached = z.object({
  version: z.literal(1), length: z.int(),
  evaluation: z.object({
    signals,
    grades: z.object({
      Structure: grade, Hypothesis: grade, Analysis: grade,
      Maths: grade, Synthesis: grade, Communication: grade,
    }),
  }),
});

function assessment(
  path: string, text: string | undefined, length: number, answers: string[], board: string[], caseType: Session["case_type"],
) {
  const scores: Session["scores"] = {};
  const empty = { scores, outcome: null };
  if (text === undefined) return empty;
  let saved: z.infer<typeof cached>;
  try {
    saved = cached.parse(JSON.parse(text));
  } catch (error) {
    // One damaged report must not hide the whole profile. Log only the path and error type:
    // parse messages can quote the student's answers.
    console.error(`Skipping damaged report ${path}: ${error instanceof Error ? error.name : "unknown error"}`);
    return empty;
  }
  if (saved.length !== length) return empty;
  const { grades, signals } = saved.evaluation;
  for (const [skill, item] of [
    ["structuring", grades.Structure], ["hypothesis", grades.Hypothesis],
    ["quant", grades.Maths], ["synthesis", grades.Synthesis],
    ["estimation", caseType === "guesstimate" ? grades.Maths : null],
  ] as const) {
    if (item && verified(answers, item, board)) scores[skill] = item;
  }
  for (const [skill, item] of [
    ["business-judgement", signals["Shows business judgement"]],
    ["prioritisation", signals["Prioritises key drivers"]],
  ] as const) {
    if (item && verified(answers, item, board)) scores[skill] = { level: item.yes ? 3 : 2, turn: item.turn };
  }
  return { scores, outcome: mean(Object.values(grades).flatMap(item => verified(answers, item, board)?.level ?? [])) };
}

const measure = z.number().nullable();
const reportLink = z.string().regex(/^\/interviews\/[a-z0-9-]+\/report\/[a-f0-9-]+$/);
const group = z.object({
  name: z.enum([...CASE_TYPES, "other"]), count: z.int(), outcome: measure,
  timing: z.array(z.object({ stage: z.enum(stages), medianMs: measure, averageMs: measure })),
});
// Raised when the same interviews give a different profile, so older snapshots are made again.
const SNAPSHOT_VERSION = 2;
const snapshot = z.object({
  count: z.int().nonnegative(),
  recent: z.array(z.object({
    title: z.string(), href: reportLink, timestamp: z.number(), completed: z.boolean(),
  })),
  analytics: z.object({
    skills: z.array(z.object({
      skill: tagSchemas.skills.element, count: z.int(), level: measure,
      confidence: z.enum(["insufficient", "low", "medium", "high"]),
      trend: z.array(z.object({
        level: z.number(), timestamp: z.number(),
        href: z.string().regex(/^\/interviews\/[a-z0-9-]+\/report\/[a-f0-9-]+#answer-\d+$/),
      })),
    })),
    habits: z.object({
      hintDependency: z.number(), questions: measure, talkRatio: measure, fillers: measure,
      mathsAccuracy: measure, firstStructureMs: measure, completion: z.number(),
    }),
    types: z.array(group),
    industries: z.array(group.extend({ name: tagSchemas.industry_group })),
  }).nullable(),
});

export async function userProfile(userId: string): Promise<ReturnType<typeof buildProfile>> {
  const text = await storage().read(profilePath(userId));
  if (text === null) return computeProfile(userId);
  const saved: unknown = JSON.parse(text);
  // Version 1 counted interviews ended early as completed.
  if (!z.object({ version: z.literal(SNAPSHOT_VERSION) }).safeParse(saved).success) return computeProfile(userId);
  const profile = snapshot.parse(saved);
  // Links in older snapshots name the casebook, and no longer open.
  if (profile.recent.some(item => !caseIdFrom(item.href.split("/")[2]))) return computeProfile(userId);
  return profile;
}

type StoredSession = Session & {
  caseId: string;
  track: "consulting" | "pm";
  durationMs: number;
};

function savedBoardQuotes(id: string, files: Map<string, string>) {
  try {
    return boardQuotes(boardFrom(files));
  } catch (error) {
    // As with a damaged report: keep the rest of the profile, and never log what the student wrote.
    console.error(`Skipping damaged whiteboard of interview ${id}: ${error instanceof Error ? error.name : "unknown error"}`);
    return [];
  }
}

async function loadUserSessions(userId: string): Promise<StoredSession[]> {
  const root = interviewsDir(userId);
  const catalog = loadCatalog();
  const sessions: StoredSession[] = [];
  for (const [id, files] of await allInterviews(userId)) {
    const first = files.get("0.json");
    if (first === undefined) continue;
    // Retired cases may also have left the pilot enum enforced by (await history()).
    const start = z.object({ role: z.literal("start"), caseId: z.string() })
      .parse(JSON.parse(first));
    const info = catalog.find(row => row.id === start.caseId);
    if (!info || !pilot.safeParse(start.caseId).success) continue;
    const events = turns(files);
    const answers = studentAnswers(events);
    if (!answers.length) continue;
    const plan = parsePlan(readFileSync(`content/cases/${info.id}/case.md`, "utf8"));
    const stats = metrics(events, plan);
    const graded = assessment(
      `${root}/${id}/report-v1.json`, files.get("report-v1.json"), events.length, answers, savedBoardQuotes(id, files), info.case_type,
    );
    sessions.push({
      ...info,
      caseId: info.id,
      track: info.track,
      timestamp: events[0].timestamp,
      href: `/interviews/${publicCaseId(info.id)}/report/${id}`,
      durationMs: stats.totalMs,
      stats,
      ...graded,
      // As in its report, an interview ended early has no overall score.
      outcome: stats.completed ? graded.outcome : null,
    });
  }
  return sessions;
}

async function computeProfile(userId: string) {
  return buildProfile(await loadUserSessions(userId));
}

export async function userActivity(userId: string, now = Date.now()): Promise<ActivitySummary> {
  const items: HistoryItem[] = (await loadUserSessions(userId)).map(session => ({
    href: session.href,
    caseId: session.caseId,
    title: session.title,
    track: session.track,
    caseType: session.case_type,
    industryGroup: session.industry_group,
    timestamp: session.timestamp,
    completed: session.stats.completed,
    endedEarly: Boolean(session.stats.ended) && !session.stats.completed,
    outcome: session.outcome,
    durationMs: session.durationMs,
  }));
  return summarizeActivity(items, now);
}

// One at a time, so a slower refresh can't replace a newer profile with an older one.
export async function refreshUserProfile(userId: string) {
  const path = profilePath(userId);
  await withClaim(`${path}.claim`, async commit => {
    const profile = JSON.stringify({ version: SNAPSHOT_VERSION, ...await computeProfile(userId) });
    await commit(inside => inside.write(path, profile));
  });
}
