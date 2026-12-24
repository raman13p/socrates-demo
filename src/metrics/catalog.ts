import { z } from "zod";
import {
  savedQualitativeSchema,
  type BusinessSkillKey,
  type QualitativeDimensionKey,
} from "../interview/judgements";
import { STAGE_BUDGET_MS } from "../interview/metrics";

const count = z.number();
const rate = z.number().nullable();

// Only the fields the catalogue reads. Older reports lack some of them.
export const savedReportSchema = z.object({
  metrics: z.object({
    completed: z.boolean(),
    // Missing in reports saved when any ended interview counted as completed.
    ended: z.boolean().optional(),
    stageMs: z.record(z.string(), z.number()),
    firstStructureMs: z.number().nullable(),
    candidateShare: count,
    hints: z.array(z.string()),
    facts: count,
    available: count,
    wpm: rate.optional(),
    fillersPerMin: rate.optional(),
    factUnlockRate: rate.optional(),
    clarifying: z.object({ count, relevantCount: count, relevanceRate: rate }).optional(),
    hintsByLevel: z.object({ total: count }).optional(),
    structure: z.object({ buckets: count, meceOverlapFlags: z.array(z.string()) }).optional(),
    maths: z.object({ verifiable: count, correct: count, accuracy: rate }).optional(),
    hypotheses: z.object({ firstTurn: rate }).optional(),
    synthesis: z.object({ wordCount: count, completeness: count }).optional(),
  }),
  qualitative: savedQualitativeSchema.optional(),
  overall: z.object({ score: rate }).optional(),
});

export type SavedReport = z.infer<typeof savedReportSchema>;

export type Evidence = { turn: number; quote: string } | { figures: Record<string, number> };
export type Reading = { value: number; evidence: Evidence };

export type MetricDefinition = {
  id: string;
  label: string;
  meaning: string;
  group: "Overall" | "Thinking" | "Business sense" | "Maths" | "Process" | "Delivery" | "Time";
  kind: "quantitative" | "qualitative";
  direction: "higher" | "lower" | "neither";
  comparable: boolean;
  // Typical range, used to rank a student's own measures against each other.
  scale: [number, number];
  nextStep: string;
  read: (report: SavedReport) => Reading | null;
};

type Judged = NonNullable<SavedReport["qualitative"]>["dimensions"][QualitativeDimensionKey];

function judged(item: Judged | undefined): Reading | null {
  if (!item) return null;
  const [first] = item.evidence;
  return { value: item.score, evidence: { turn: first.turn, quote: first.quote } };
}

function figures(value: number | null | undefined, used: Record<string, number>): Reading | null {
  return value === null || value === undefined ? null : { value, evidence: { figures: used } };
}

type Fields = Pick<MetricDefinition, "id" | "label" | "meaning" | "nextStep">;

function dimension(key: QualitativeDimensionKey, fields: Fields): MetricDefinition {
  return {
    ...fields, group: "Thinking", kind: "qualitative", direction: "higher", comparable: true, scale: [1, 5],
    read: report => judged(report.qualitative?.dimensions[key]),
  };
}

function skill(key: BusinessSkillKey, fields: Fields): MetricDefinition {
  return {
    ...fields, group: "Business sense", kind: "qualitative", direction: "higher", comparable: true, scale: [1, 5],
    read: report => judged(report.qualitative?.skills?.[key]),
  };
}

const stageTimes = Object.entries(STAGE_BUDGET_MS).map(([stage, budgetMs]): MetricDefinition => ({
  id: `time-${stage}`,
  label: `Time in ${stage}`,
  meaning: `How long the ${stage} stage took, against a budget of ${budgetMs / 60_000} minutes.`,
  group: "Time", kind: "quantitative", direction: "lower", comparable: false, scale: [0, budgetMs * 2],
  nextStep: `Practise the ${stage} stage against a timer set to ${budgetMs / 60_000} minutes.`,
  read: report => {
    const ms = report.metrics.stageMs[stage] ?? 0;
    return ms > 0 ? figures(ms, { ms, budgetMs }) : null;
  },
}));

export const METRICS: MetricDefinition[] = [
  {
    id: "overall-score", label: "Overall score", meaning: "Your weighted score for the whole interview, out of 100.",
    group: "Overall", kind: "quantitative", direction: "higher", comparable: true, scale: [0, 100],
    nextStep: "Work on your weakest area below, then take a full case.",
    read: report => {
      const score = report.overall?.score;
      return figures(score, { score: score ?? 0 });
    },
  },
  dimension("structureQuality", {
    id: "structure-quality", label: "Structure", meaning: "How clear, complete and well-fitted your problem breakdown is.",
    nextStep: "Before diving in, draw a 3-branch tree with two levels and check the branches don't overlap.",
  }),
  dimension("hypothesisDriven", {
    id: "hypothesis-driven", label: "Hypothesis-driven thinking", meaning: "Whether you state a testable view early and update it with facts.",
    nextStep: "State a likely answer in your first two turns and name the fact that would disprove it.",
  }),
  dimension("businessJudgement", {
    id: "business-judgement", label: "Business judgement", meaning: "How well you focus on the drivers that move the result.",
    nextStep: "After each new fact, say which driver it changes and how much it matters.",
  }),
  dimension("communicationClarity", {
    id: "communication-clarity", label: "Communication", meaning: "How concise and easy to follow your answers are.",
    nextStep: "Open each answer with a one-line headline, then give the support.",
  }),
  dimension("poise", {
    id: "poise", label: "Poise", meaning: "How calmly you handle probing and recover from redirects.",
    nextStep: "When pushed back on, pause, restate the question and answer it in order.",
  }),
  dimension("creativity", {
    id: "creativity", label: "Brainstorming", meaning: "The range and fit of the ideas you generate.",
    nextStep: "In brainstorms, group ideas into buckets and aim for five distinct ones.",
  }),
  dimension("synthesis", {
    id: "synthesis", label: "Synthesis", meaning: "Whether you close with an answer, reasons and next steps.",
    nextStep: "End with the recommendation first, two reasons with numbers, then a next step.",
  }),
  skill("marketingSense", {
    id: "marketing-sense", label: "Marketing sense", meaning: "Feel for segments, positioning, channels and brand.",
    nextStep: "Take a market-entry or growth case and name the target segment and channel explicitly.",
  }),
  skill("productSense", {
    id: "product-sense", label: "Product sense", meaning: "Understanding of user needs, features and trade-offs.",
    nextStep: "For each product idea, say which user it serves and what you would give up for it.",
  }),
  skill("spottingBottleneck", {
    id: "spotting-bottleneck", label: "Spotting the bottleneck", meaning: "Finding the one step or constraint that limits the whole system.",
    nextStep: "In operations cases, walk the process step by step and ask which step caps the output.",
  }),
  skill("financialSense", {
    id: "financial-sense", label: "Financial sense", meaning: "Grasp of margins, unit economics, payback and cash.",
    nextStep: "Translate each idea into its effect on margin or payback before recommending it.",
  }),
  skill("operationsSense", {
    id: "operations-sense", label: "Operations sense", meaning: "Grasp of processes, capacity, supply chain and execution.",
    nextStep: "Take an operations or supply-chain case and map the process before analysing it.",
  }),
  skill("customerInsight", {
    id: "customer-insight", label: "Customer insight", meaning: "Explaining why customers behave as they do.",
    nextStep: "For each segment, name one specific reason they buy or leave.",
  }),
  skill("creativeIdeas", {
    id: "creative-ideas", label: "Creative ideas", meaning: "Original, practical ideas beyond the standard frameworks.",
    nextStep: "After the standard buckets, add one idea specific to this company and say why it fits.",
  }),
  skill("handlingAmbiguity", {
    id: "handling-ambiguity", label: "Handling ambiguity", meaning: "Making sensible assumptions and moving on when facts are missing.",
    nextStep: "When data is missing, state an assumption with a number and carry on.",
  }),
  {
    id: "maths-accuracy", label: "Maths accuracy", meaning: "Share of your checkable calculations that were right.",
    group: "Maths", kind: "quantitative", direction: "higher", comparable: true, scale: [0, 1],
    nextStep: "Write each calculation with units and sanity-check it against a rough estimate.",
    read: ({ metrics }) => metrics.maths
      ? figures(metrics.maths.accuracy, { correct: metrics.maths.correct, checked: metrics.maths.verifiable })
      : null,
  },
  {
    id: "clarifying-relevance", label: "Clarifying questions", meaning: "Share of your clarifying questions that targeted useful facts.",
    group: "Process", kind: "quantitative", direction: "higher", comparable: true, scale: [0, 1],
    nextStep: "Ask about the objective, the business model and the timeline before structuring.",
    read: ({ metrics }) => metrics.clarifying
      ? figures(metrics.clarifying.relevanceRate, { relevant: metrics.clarifying.relevantCount, asked: metrics.clarifying.count })
      : null,
  },
  {
    id: "facts-unlocked", label: "Facts uncovered", meaning: "Share of the case's facts your questions brought out.",
    group: "Process", kind: "quantitative", direction: "higher", comparable: true, scale: [0, 1],
    nextStep: "Ask for the data behind each branch of your structure.",
    read: ({ metrics }) => figures(metrics.factUnlockRate, { facts: metrics.facts, available: metrics.available }),
  },
  {
    id: "tree-coverage", label: "Key branches covered", meaning: "Share of the case's key branches your structure covered.",
    group: "Thinking", kind: "quantitative", direction: "higher", comparable: true, scale: [0, 1],
    nextStep: "Check your structure covers both revenue and cost sides, or both demand and supply.",
    read: ({ qualitative }) => {
      const covered = qualitative?.comparison?.covered.length ?? 0;
      const missed = qualitative?.comparison?.missed.length ?? 0;
      return covered + missed ? figures(covered / (covered + missed), { covered, missed }) : null;
    },
  },
  {
    id: "mece-overlaps", label: "Overlapping branches", meaning: "How many branches of your structure overlapped.",
    group: "Thinking", kind: "quantitative", direction: "lower", comparable: true, scale: [0, 3],
    nextStep: "Check each pair of branches: could one item fall into both?",
    read: ({ metrics }) => metrics.structure && metrics.structure.buckets > 0
      ? figures(metrics.structure.meceOverlapFlags.length, { overlaps: metrics.structure.meceOverlapFlags.length, branches: metrics.structure.buckets })
      : null,
  },
  {
    id: "hypothesis-timing", label: "First hypothesis", meaning: "The answer number where you first stated a hypothesis.",
    group: "Process", kind: "quantitative", direction: "lower", comparable: true, scale: [1, 6],
    nextStep: "State a likely answer in your first or second turn.",
    read: ({ metrics }) => figures(metrics.hypotheses?.firstTurn, { answer: metrics.hypotheses?.firstTurn ?? 0 }),
  },
  {
    id: "synthesis-completeness", label: "Complete close", meaning: "Whether your close had an answer, reasons and next steps.",
    group: "Process", kind: "quantitative", direction: "higher", comparable: true, scale: [0, 1],
    nextStep: "Close with three parts: the answer, two reasons, and a next step.",
    read: ({ metrics }) => metrics.synthesis && metrics.synthesis.wordCount > 0
      ? figures(metrics.synthesis.completeness, { words: metrics.synthesis.wordCount })
      : null,
  },
  {
    id: "hints-used", label: "Hints used", meaning: "How many hints the interviewer gave you.",
    group: "Process", kind: "quantitative", direction: "lower", comparable: true, scale: [0, 5],
    nextStep: "When stuck, restate the objective and your structure before asking for help.",
    read: ({ metrics }) => {
      const hints = metrics.hintsByLevel?.total ?? metrics.hints.length;
      return figures(hints, { hints });
    },
  },
  {
    id: "talk-ratio", label: "Your share of the talking", meaning: "Share of the words in the interview that were yours.",
    group: "Delivery", kind: "quantitative", direction: "higher", comparable: false, scale: [0, 1],
    nextStep: "Drive the case: propose the next step instead of waiting to be asked.",
    read: ({ metrics }) => figures(metrics.candidateShare, { share: metrics.candidateShare }),
  },
  {
    id: "pace", label: "Pace", meaning: "Your words per minute while answering.",
    group: "Delivery", kind: "quantitative", direction: "neither", comparable: false, scale: [100, 180],
    nextStep: "Aim for a steady pace with a short pause after each point.",
    read: ({ metrics }) => figures(metrics.wpm, { wordsPerMinute: metrics.wpm ?? 0 }),
  },
  {
    id: "fillers", label: "Filler words", meaning: "Filler words such as 'um' or 'basically' per minute.",
    group: "Delivery", kind: "quantitative", direction: "lower", comparable: false, scale: [0, 6],
    nextStep: "Replace filler words with a short silent pause.",
    read: ({ metrics }) => figures(metrics.fillersPerMin, { perMinute: metrics.fillersPerMin ?? 0 }),
  },
  {
    id: "time-to-structure", label: "Time to structure", meaning: "How long you took to reach the structure stage.",
    group: "Time", kind: "quantitative", direction: "lower", comparable: false, scale: [0, 600_000],
    nextStep: "Keep clarifying to the essentials and move to your structure within two minutes.",
    read: ({ metrics }) => figures(metrics.firstStructureMs, { ms: metrics.firstStructureMs ?? 0 }),
  },
  ...stageTimes,
];

// 0 is the weak end of a metric's scale and 1 the strong end.
export function normalise(definition: MetricDefinition, value: number): number {
  const [min, max] = definition.scale;
  const position = Math.max(0, Math.min(1, (value - min) / (max - min)));
  return definition.direction === "lower" ? 1 - position : position;
}
