import { z } from "zod";
import { verdictSchema } from "../evaluator/schema";
import type { CaseSummary } from "../lib/cases/catalog";
import { REPORT_DIMENSIONS, type ReportDimension } from "../lib/learn/match";
import { recommend } from "../recommend/engine";

const gradeSchema = z.object({ level: z.int().min(1).max(4), turn: z.int(), quote: z.string() });
export type Grade = z.infer<typeof gradeSchema>;

const run = z.object({
  modelId: z.string(), promptVersion: z.string(), rubricVersion: z.string(),
  latencyMs: z.number(), usage: z.unknown(), costUsd: z.number().nullable(),
  failure: z.string().optional(),
});
export type ExerciseRun = z.infer<typeof run>;

const outcomes =["improved", "same", "not-yet", "insufficient"] as const;
export type Outcome = (typeof outcomes)[number];

export const loopSchema = z.object({
  id: z.uuid(),
  caseId: z.string().min(1),
  sessionId: z.uuid(),
  skill: z.enum(REPORT_DIMENSIONS),
  before: gradeSchema,
  createdAt: z.number(),
  exercise: z.object({
    requestId: z.uuid(),
    answer: z.string().max(5000).regex(/\S/),
    createdAt: z.number(),
    runs: z.array(run),
    feedback: verdictSchema.nullable(),
  }).nullable(),
  retest: z.object({ caseId: z.string().min(1), startedAt: z.number(), sessionId: z.uuid().nullable() }).nullable(),
  result: z.object({ after: gradeSchema.nullable(), outcome: z.enum(outcomes), finishedAt: z.number() }).nullable(),
});
export type Loop = z.infer<typeof loopSchema>;

type Skill = NonNullable<CaseSummary["skills"]>[number];

// Case tags that show a report dimension is needed, so the retest exercises the same skill.
const RETEST_SKILLS: Record<ReportDimension, Skill[]> = {
  Structure: ["structuring"],
  Hypothesis: ["hypothesis"],
  Analysis: ["exhibit-reading", "prioritisation", "business-judgement"],
  Maths: ["quant", "estimation"],
  Synthesis: ["synthesis"],
  Communication: ["synthesis", "clarifying-questions"],
};

export const EXERCISES: Record<ReportDimension, string> = {
  Structure: "Lay out how you would break this problem down: three or four distinct branches, and how each affects the objective.",
  Hypothesis: "State your leading hypothesis and the first test that could rule it out.",
  Analysis: "Pick the one driver you would look at first, using what the case tells you, and explain why it matters most.",
  Maths: "Redo the key calculation step by step with units, then check the result against a rough estimate.",
  Synthesis: "Give your recommendation as you would at the end: the answer first, two reasons, then one next step.",
  Communication: "Restate your main point in two sentences, then give each supporting reason on its own line.",
};

type Plan = {
  prompt: string;
  facts: { id: string; text: string }[];
  exhibits: { id: string; cells: string[][] }[];
};

// Only case text goes in the grader's instructions: the prompt plus the facts and exhibits the interviewer
// released. The earlier answer is student text, and its figures would count as verified case facts when
// the feedback is checked; unreleased facts and solution notes stay out so feedback can't leak them.
export function exerciseQuestion(plan: Plan, revealed: Set<string>, skill: Loop["skill"]) {
  const facts = plan.facts.filter(fact => revealed.has(fact.id)).map(fact => `- ${fact.text}`);
  const rows = plan.exhibits.filter(exhibit => revealed.has(exhibit.id))
    .flatMap(exhibit => exhibit.cells.map(row => `- ${row.join(" | ")}`));
  const shared = [...facts, ...rows];
  const known = shared.length ? `Facts shared in the interview:\n${shared.join("\n")}\n\n` : "";
  return `Case prompt:\n${plan.prompt}\n\n${known}Exercise (${skill}): ${EXERCISES[skill]}`;
}

export function pickRetestCase(
  profile: Parameters<typeof recommend>[0],
  catalog: CaseSummary[],
  seen: Set<string>,
  loop: Pick<Loop, "caseId" | "skill">,
  now: number,
) {
  const skills = RETEST_SKILLS[loop.skill];
  const options = catalog.filter(row => row.id !== loop.caseId && !seen.has(row.id) &&
    row.skills?.some(skill => skills.includes(skill)));
  return recommend(profile, options, now, seen)?.next ?? null;
}

export function compareSkill(before: Grade, after: Grade | null): Outcome {
  if (!after) return "insufficient";
  if (after.level > before.level) return "improved";
  return after.level === before.level ? "same" : "not-yet";
}
