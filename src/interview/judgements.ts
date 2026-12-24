import { z } from "zod";
import type { WhiteboardData } from "../whiteboard/schema";
import type { DecisionTree } from "./tree";
import type { metrics } from "./metrics";

export type Metrics = ReturnType<typeof metrics>;

export const RUBRIC_VERSION = "interview-v4";
export const PROMPT_VERSION = "report-v5";

const evidence = { turn: z.number().int(), quote: z.string() };
const signal = z.strictObject({ ...evidence, yes: z.boolean() }).nullable();
export const signals = z.strictObject({
  "Hypothesis in first two answers": signal,
  "Distinct and exhaustive branches": signal,
  "Structure fits the case": signal,
  "Uses revealed facts": signal,
  "Prioritises key drivers": signal,
  "Shows business judgement": signal,
  "Gives the answer first": signal,
  "Supports the recommendation": signal,
  "Proposes next steps": signal,
  "Composed wording": signal,
});

export const QUALITATIVE_DIMENSIONS = [
  "structureQuality",
  "hypothesisDriven",
  "businessJudgement",
  "communicationClarity",
  "poise",
  "creativity",
  "synthesis",
] as const;

export type QualitativeDimensionKey = (typeof QUALITATIVE_DIMENSIONS)[number];

// Answer number 0 cites the whiteboard: the quote must come from one box or arrow label.
const BOARD_TURN = 0;

export const evidenceQuote = z.strictObject({
  turn: z.number().int().min(BOARD_TURN),
  quote: z.string().trim().min(1),
});

export const qualitativeDimension = z.strictObject({
  score: z.number().int().min(1).max(5),
  rationale: z.string().trim().min(1).max(400),
  evidence: z.array(evidenceQuote).min(1).max(2),
}).nullable();

const businessSkillsSchema = z.strictObject({
  marketingSense: qualitativeDimension,
  productSense: qualitativeDimension,
  spottingBottleneck: qualitativeDimension,
  financialSense: qualitativeDimension,
  operationsSense: qualitativeDimension,
  customerInsight: qualitativeDimension,
  creativeIdeas: qualitativeDimension,
  handlingAmbiguity: qualitativeDimension,
});

export type BusinessSkillKey = keyof z.infer<typeof businessSkillsSchema>;

export const nextDrillSchema = z.strictObject({
  skill: z.string().trim().min(1),
  title: z.string().trim().min(1),
  rationale: z.string().trim().min(1).max(300),
}).nullable();

export const qualitativeSchema = z.strictObject({
  dimensions: z.strictObject({
    structureQuality: qualitativeDimension,
    hypothesisDriven: qualitativeDimension,
    businessJudgement: qualitativeDimension,
    communicationClarity: qualitativeDimension,
    poise: qualitativeDimension,
    creativity: qualitativeDimension,
    synthesis: qualitativeDimension,
  }),
  skills: businessSkillsSchema,
  strengths: z.array(z.string().trim().min(1).max(200)).max(3),
  fixes: z.array(z.string().trim().min(1).max(200)).max(3),
  nextDrill: nextDrillSchema,
});

const branchFinding = evidenceQuote.extend({ label: z.string().trim().min(1) });
export const treeEvaluationSchema = qualitativeSchema.extend({
  comparison: z.strictObject({
    covered: z.array(branchFinding),
    missed: z.array(branchFinding),
    validExtras: z.array(branchFinding),
  }).nullable(),
});

// Reports saved before interview-v4 have no skills; they read as unproven.
export const savedQualitativeSchema = treeEvaluationSchema.partial({ comparison: true, skills: true });
export type QualitativeJudgement = z.infer<typeof savedQualitativeSchema>;

export const OVERALL_WEIGHTS = {
  structureQuality: 0.2,
  hypothesisDriven: 0.15,
  businessJudgement: 0.15,
  synthesis: 0.15,
  communicationClarity: 0.1,
  poise: 0.05,
  creativity: 0.05,
  quantitativeExecution: 0.15,
} as const;

export type OverallComponentKey = keyof typeof OVERALL_WEIGHTS;

export const overallScoreSchema = z.strictObject({
  score: z.number().min(0).max(100).nullable(),
  scale5: z.number().min(1).max(5).nullable(),
  rubricVersion: z.string(),
  weights: z.strictObject({
    structureQuality: z.number(),
    hypothesisDriven: z.number(),
    businessJudgement: z.number(),
    synthesis: z.number(),
    communicationClarity: z.number(),
    poise: z.number(),
    creativity: z.number(),
    quantitativeExecution: z.number(),
  }),
  breakdown: z.strictObject({
    structureQuality: z.number().nullable(),
    hypothesisDriven: z.number().nullable(),
    businessJudgement: z.number().nullable(),
    synthesis: z.number().nullable(),
    communicationClarity: z.number().nullable(),
    poise: z.number().nullable(),
    creativity: z.number().nullable(),
    quantitativeExecution: z.number().nullable(),
  }),
});

export type OverallScore = z.infer<typeof overallScoreSchema>;

function collapse(text: string) {
  return text.replace(/\s+/g, " ").trim();
}

/** The texts a whiteboard quote may come from, whitespace collapsed as the grader sees them. */
export function boardQuotes(board: WhiteboardData | null): string[] {
  if (!board) return [];
  return [...board.nodes.map(node => node.text), ...board.edges.map(edge => edge.label ?? "")]
    .map(collapse).filter(Boolean);
}

export function verified<T extends { turn: number; quote: string }>(
  answers: string[], item: T | null, board: string[] = [],
) {
  if (!item || !item.quote.trim()) return null;
  if (item.turn === BOARD_TURN) {
    const quote = collapse(item.quote);
    return board.some(text => text.includes(quote)) ? item : null;
  }
  return answers[item.turn - 1]?.includes(item.quote) ? item : null;
}

export function judgements(answers: string[], input: unknown, board: string[] = []) {
  const parsed = signals.parse(input);
  return Object.fromEntries(Object.entries(parsed).map(([label, item]) => [
    // The board has no timing, so it cannot show an early hypothesis.
    label, label === "Hypothesis in first two answers" && item && (item.turn < 1 || item.turn > 2)
      ? null : verified(answers, item, board),
  ]));
}

export function verifyQualitative(
  answers: string[], input: unknown, tree?: DecisionTree | null, board: string[] = [],
): QualitativeJudgement {
  const parsed = savedQualitativeSchema.parse(input);
  const ground = (dim: z.infer<typeof qualitativeDimension>) => {
    if (!dim) return null;
    const grounded = dim.evidence.flatMap(item => {
      const valid = verified(answers, item, board);
      return valid ? [valid] : [];
    });
    if (!grounded.length) return null;
    return { ...dim, evidence: grounded };
  };
  const structureQuality = ground(parsed.dimensions.structureQuality);
  const skills = parsed.skills;
  const result: QualitativeJudgement = {
    dimensions: {
      structureQuality,
      hypothesisDriven: ground(parsed.dimensions.hypothesisDriven),
      businessJudgement: ground(parsed.dimensions.businessJudgement),
      communicationClarity: ground(parsed.dimensions.communicationClarity),
      poise: ground(parsed.dimensions.poise),
      creativity: ground(parsed.dimensions.creativity),
      synthesis: ground(parsed.dimensions.synthesis),
    },
    skills: {
      marketingSense: ground(skills?.marketingSense ?? null),
      productSense: ground(skills?.productSense ?? null),
      spottingBottleneck: ground(skills?.spottingBottleneck ?? null),
      financialSense: ground(skills?.financialSense ?? null),
      operationsSense: ground(skills?.operationsSense ?? null),
      customerInsight: ground(skills?.customerInsight ?? null),
      creativeIdeas: ground(skills?.creativeIdeas ?? null),
      handlingAmbiguity: ground(skills?.handlingAmbiguity ?? null),
    },
    strengths: parsed.strengths,
    fixes: parsed.fixes,
    nextDrill: parsed.nextDrill,
  };
  if (tree && structureQuality && parsed.comparison) {
    const labels = new Set(tree.nodes.map(node => node.label));
    const seen = new Set<string>();
    const findings = (items: z.infer<typeof branchFinding>[], reference: boolean) =>
      items.filter(item => {
        if (labels.has(item.label) !== reference || seen.has(item.label) || !verified(answers, item, board)) return false;
        seen.add(item.label);
        return true;
      });
    result.comparison = {
      covered: findings(parsed.comparison.covered, true),
      missed: findings(parsed.comparison.missed, true),
      validExtras: findings(parsed.comparison.validExtras, false),
    };
  }
  return result;
}

export function emptyQualitative(): QualitativeJudgement {
  return {
    dimensions: {
      structureQuality: null,
      hypothesisDriven: null,
      businessJudgement: null,
      communicationClarity: null,
      poise: null,
      creativity: null,
      synthesis: null,
    },
    skills: {
      marketingSense: null,
      productSense: null,
      spottingBottleneck: null,
      financialSense: null,
      operationsSense: null,
      customerInsight: null,
      creativeIdeas: null,
      handlingAmbiguity: null,
    },
    strengths: [],
    fixes: [],
    nextDrill: null,
  };
}

function clamp(value: number, min: number, max: number): number {
  return Math.max(min, Math.min(max, value));
}

function computeQuantitativeScore5(stats: Metrics): number | null {
  if (stats.candidateWords === 0 && !stats.completed && stats.questions === 0 && stats.maths.attempted === 0) {
    return null;
  }
  const components: number[] = [];
  if (stats.maths.accuracy !== null) {
    components.push(stats.maths.accuracy);
  } else if (stats.checks.length > 0) {
    const matched = stats.checks.filter(check => check.result === "exact" || check.result === "within 5%").length;
    components.push(matched / stats.checks.length);
  }
  if (stats.clarifying.relevanceRate !== null) {
    components.push(stats.clarifying.relevanceRate);
  }
  if (stats.factUnlockRate !== null && stats.available > 0) {
    components.push(stats.factUnlockRate);
  }
  if (stats.synthesis.wordCount > 0) {
    components.push(stats.synthesis.completeness);
  }
  components.push(Math.max(0, 1 - stats.hintsByLevel.total * 0.25));
  components.push(stats.completed ? 1 : 0.4);

  const avg = components.reduce((sum, item) => sum + item, 0) / components.length;
  return Number(clamp(1 + avg * 4, 1, 5).toFixed(2));
}

export function computeOverallScore(stats: Metrics, qualitative: QualitativeJudgement): OverallScore {
  const quantitativeExecution = computeQuantitativeScore5(stats);
  const breakdown: OverallScore["breakdown"] = {
    structureQuality: qualitative.dimensions.structureQuality?.score ?? null,
    hypothesisDriven: qualitative.dimensions.hypothesisDriven?.score ?? null,
    businessJudgement: qualitative.dimensions.businessJudgement?.score ?? null,
    synthesis: qualitative.dimensions.synthesis?.score ?? null,
    communicationClarity: qualitative.dimensions.communicationClarity?.score ?? null,
    poise: qualitative.dimensions.poise?.score ?? null,
    creativity: qualitative.dimensions.creativity?.score ?? null,
    quantitativeExecution,
  };

  const keys: OverallComponentKey[] = [
    "structureQuality",
    "hypothesisDriven",
    "businessJudgement",
    "synthesis",
    "communicationClarity",
    "poise",
    "creativity",
    "quantitativeExecution",
  ];
  let weightedSum = 0;
  let activeWeight = 0;
  for (const key of keys) {
    const val = breakdown[key];
    if (val !== null) {
      weightedSum += val * OVERALL_WEIGHTS[key];
      activeWeight += OVERALL_WEIGHTS[key];
    }
  }

  const scale5 = activeWeight > 0 ? Number((weightedSum / activeWeight).toFixed(2)) : null;
  const score = scale5 === null ? null : Number((((scale5 - 1) / 4) * 100).toFixed(1));
  return {
    score,
    scale5,
    rubricVersion: RUBRIC_VERSION,
    weights: { ...OVERALL_WEIGHTS },
    breakdown,
  };
}

function excerpt(text: string): string {
  const trimmed = text.trim();
  if (trimmed.length <= 90) return trimmed;
  return trimmed.slice(0, 90).trimEnd();
}

function findQuote(answers: string[], predicate: (text: string, index: number) => boolean) {
  for (let i = 0; i < answers.length; i++) {
    const quote = excerpt(answers[i]);
    if (quote && predicate(answers[i], i)) {
      return { turn: i + 1, quote };
    }
  }
  for (let i = 0; i < answers.length; i++) {
    const quote = excerpt(answers[i]);
    if (quote) return { turn: i + 1, quote };
  }
  return null;
}

const DIMENSION_META: Record<QualitativeDimensionKey, {
  label: string;
  skill: string;
  strength: string;
  fix: string;
  drillTitle: string;
  drillRationale: string;
}> = {
  structureQuality: {
    label: "Structure quality",
    skill: "structuring",
    strength: "Laid out clear, distinct branches to frame the problem.",
    fix: "Build a 3-bucket MECE tree with at least two levels before diving into facts.",
    drillTitle: "MECE Issue-Tree Framing Drill",
    drillRationale: "Practise breaking ambiguous prompts into non-overlapping buckets and sub-drivers in under 90 seconds.",
  },
  hypothesisDriven: {
    label: "Hypothesis-driven thinking",
    skill: "hypothesis",
    strength: "Used a testable hypothesis to steer exploration.",
    fix: "State an explicit initial hypothesis in the first two turns and revise it aloud as facts arrive.",
    drillTitle: "Early Hypothesis & Pivot Drill",
    drillRationale: "Build the habit of stating a leading cause early and naming the first fact that would disprove it.",
  },
  businessJudgement: {
    label: "Business judgement",
    skill: "business-judgement",
    strength: "Focused questions and analysis on commercial drivers.",
    fix: "Prioritise high-impact clarifying questions and connect each unlocked fact to profit or growth.",
    drillTitle: "Commercial Prioritisation Drill",
    drillRationale: "Sharpen instinct for separating material business levers from low-impact details.",
  },
  communicationClarity: {
    label: "Communication clarity",
    skill: "synthesis",
    strength: "Delivered concise answers with steady pacing.",
    fix: "Trim filler words and lead each response with a crisp headline before supporting details.",
    drillTitle: "Headline-First Delivery Drill",
    drillRationale: "Reduce fillers and improve signposting when talking through multi-step reasoning.",
  },
  poise: {
    label: "Poise",
    skill: "prioritisation",
    strength: "Maintained steady composure without heavy hint dependence.",
    fix: "Pause briefly to organise thoughts instead of interrupting or requesting hints early.",
    drillTitle: "Structured Pause & Recovery Drill",
    drillRationale: "Practise recovering smoothly from redirects and tricky follow-ups without losing structure.",
  },
  creativity: {
    label: "Creativity in brainstorming",
    skill: "creativity",
    strength: "Explored multiple angles across the problem space.",
    fix: "Push beyond standard textbook buckets to generate tailored, case-specific ideas.",
    drillTitle: "Structured Brainstorming Drill",
    drillRationale: "Generate 5+ distinct, practical levers grouped into clear categories under time pressure.",
  },
  synthesis: {
    label: "Synthesis",
    skill: "synthesis",
    strength: "Closed with an answer-first recommendation backed by evidence.",
    fix: "End every case with a clear recommendation, two quantified reasons, and concrete next steps.",
    drillTitle: "30-Second Executive Synthesis Drill",
    drillRationale: "Practise Pyramid Principle closes combining recommendation, key evidence, and risk mitigation.",
  },
};

export function mockQualitative(answers: string[], stats: Metrics): QualitativeJudgement {
  const nonEmpty = answers.some(answer => answer.trim().length > 0);
  if (!nonEmpty) return emptyQualitative();

  const firstQuote = findQuote(answers, () => true);
  if (!firstQuote) return emptyQualitative();

  const lastNonEmpty = [...answers].reverse().findIndex(text => text.trim().length > 0);
  const lastTurn = lastNonEmpty === -1 ? 1 : answers.length - lastNonEmpty;
  const lastQuote = { turn: lastTurn, quote: excerpt(answers[lastTurn - 1]) };

  const structQuote = findQuote(answers, text => /\b(split|divide|break|revenue|cost|bucket|1[.)]|- )/i.test(text)) ?? firstQuote;
  const hypQuote = stats.hypotheses.firstTurn
    ? { turn: stats.hypotheses.firstTurn, quote: excerpt(answers[stats.hypotheses.firstTurn - 1]) }
    : firstQuote;

  const structureScore = clamp(
    (stats.structure.buckets >= 3 ? 4 : stats.structure.buckets >= 2 ? 3 : 2) +
    (stats.structure.depth >= 2 ? 1 : 0) -
    Math.min(2, stats.structure.meceOverlapFlags.length),
    1,
    5,
  );
  const hypothesisScore = clamp(
    (stats.hypotheses.statements > 0 ? 3 : 2) +
    (stats.hypotheses.firstTurn !== null && stats.hypotheses.firstTurn <= 2 ? 1 : 0) +
    (stats.hypotheses.revisions > 0 ? 1 : 0),
    1,
    5,
  );
  const judgementScore = clamp(
    Math.round(
      2 +
      (stats.clarifying.relevanceRate ?? 0.5) * 1.5 +
      (stats.factUnlockRate ?? 0) * 1.5,
    ),
    1,
    5,
  );
  const clarityScore = clamp(
    4 -
    ((stats.fillersPerMin ?? 0) > 6 ? 2 : (stats.fillersPerMin ?? 0) > 2 ? 1 : 0) +
    (stats.averageWords >= 12 && stats.averageWords <= 120 ? 1 : 0),
    1,
    5,
  );
  const poiseScore = clamp(
    5 -
    Math.min(2, stats.hintsByLevel.total) -
    Math.min(1, stats.pacing.interruptions) -
    (stats.pacing.longSilences > 2 ? 1 : 0),
    1,
    5,
  );
  const creativityScore = clamp(
    2 + (stats.structure.buckets >= 3 ? 2 : stats.structure.buckets >= 2 ? 1 : 0) +
    (answers.length >= 4 ? 1 : 0),
    1,
    5,
  );
  const synthesisDim = stats.synthesis.wordCount > 0
    ? {
      score: clamp(Math.round(1 + stats.synthesis.completeness * 4), 1, 5),
      rationale: stats.synthesis.completeness >= 0.99
        ? "Synthesis includes recommendation, supporting reasons, and next steps."
        : "Synthesis is missing one or more of: clear recommendation, supporting reasons, or next steps.",
      evidence: [lastQuote],
    }
    : null;

  const raw: QualitativeJudgement = {
    dimensions: {
      structureQuality: {
        score: structureScore,
        rationale: stats.structure.meceOverlapFlags.length > 0
          ? `Detected ${stats.structure.buckets} bucket(s) with ${stats.structure.meceOverlapFlags.length} MECE overlap flag(s).`
          : `Detected ${stats.structure.buckets} bucket(s) at depth ${stats.structure.depth} with no MECE overlap flags.`,
        evidence: [structQuote],
      },
      hypothesisDriven: {
        score: hypothesisScore,
        rationale: stats.hypotheses.statements > 0
          ? `Stated ${stats.hypotheses.statements} hypothesis statement(s) and ${stats.hypotheses.revisions} revision(s).`
          : "No explicit hypothesis statement was detected in the transcript.",
        evidence: [hypQuote],
      },
      businessJudgement: {
        score: judgementScore,
        rationale: `Unlocked ${stats.facts}/${stats.available} available facts with ${stats.clarifying.relevantCount}/${stats.clarifying.count} relevant clarifying questions.`,
        evidence: [firstQuote],
      },
      communicationClarity: {
        score: clarityScore,
        rationale: `Averaged ${stats.averageWords.toFixed(1)} words/answer with ${stats.fillers} filler word(s).`,
        evidence: [firstQuote],
      },
      poise: {
        score: poiseScore,
        rationale: `Used ${stats.hintsByLevel.total} hint(s) with ${stats.pacing.interruptions} interruption(s) and ${stats.pacing.longSilences} long silence(s).`,
        evidence: [lastQuote],
      },
      creativity: {
        score: creativityScore,
        rationale: `Generated ${stats.structure.buckets} distinct framing angle(s) across ${answers.length} candidate turn(s).`,
        evidence: [structQuote],
      },
      synthesis: synthesisDim,
    },
    strengths: [],
    fixes: [],
    nextDrill: null,
  };

  const ranked = QUALITATIVE_DIMENSIONS
    .map(key => ({ key, score: raw.dimensions[key]?.score ?? 1 }))
    .sort((a, b) => b.score - a.score || QUALITATIVE_DIMENSIONS.indexOf(a.key) - QUALITATIVE_DIMENSIONS.indexOf(b.key));

  raw.strengths = ranked.slice(0, 3).map(item => DIMENSION_META[item.key].strength);
  const weakest = [...ranked].reverse();
  raw.fixes = weakest.slice(0, 3).map(item => DIMENSION_META[item.key].fix);
  const focus = DIMENSION_META[weakest[0].key];
  raw.nextDrill = {
    skill: focus.skill,
    title: focus.drillTitle,
    rationale: focus.drillRationale,
  };

  return verifyQualitative(answers, raw);
}

export function scale5To4(score: number): number {
  return clamp(Math.round(1 + (score - 1) * 0.75), 1, 4);
}
