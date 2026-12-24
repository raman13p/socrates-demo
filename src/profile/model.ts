import type { CaseSummary } from "../lib/cases/catalog";
import { tagSchemas } from "../lib/cases/taxonomy";
import { stages } from "../interview/plan";
import type { metrics } from "../interview/metrics";
import type { QualitativeJudgement } from "../interview/judgements";

type Skill = NonNullable<CaseSummary["skills"]>[number];
type Stats = ReturnType<typeof metrics>;
type V2Stats = Partial<Pick<
  Stats,
  | "ended"
  | "wpm"
  | "fillersPerMin"
  | "structure"
  | "maths"
  | "clarifying"
  | "factUnlockRate"
  | "hintsByLevel"
  | "hypotheses"
  | "synthesis"
  | "pacing"
  | "stageVsBudget"
>>;

export type Session = Pick<CaseSummary, "case_type" | "industry_group" | "title"> & {
  href: string;
  timestamp: number;
  outcome: number | null;
  scores: Partial<Record<Skill, { level: number; turn: number }>>;
  qualitative?: QualitativeJudgement;
  stats: Pick<Stats, "stageMs" | "firstStructureMs" | "completed" | "checks" |
    "candidateShare" | "fillers" | "questions" | "hints"> & V2Stats;
};

export type MetricsV2Summary = {
  wpm: number | null;
  fillersPerMin: number | null;
  clarifyingRelevance: number | null;
  factUnlockRate: number | null;
  structureBuckets: number | null;
  structureDepth: number | null;
  meceOverlaps: number | null;
  mathsOpAccuracy: number | null;
  avgMsPerMathsOp: number | null;
  synthesisCompleteness: number | null;
  longSilences: number | null;
  interruptions: number | null;
};

export function mean(values: number[]) {
  return values.length ? values.reduce((a, b) => a + b) / values.length : null;
}

function median(values: number[]) {
  values.sort((a, b) => a - b);
  const middle = Math.floor(values.length / 2);
  return values.length % 2 ? values[middle] : mean(values.slice(middle - 1, middle + 1));
}

function clamp(value: number, min: number, max: number): number {
  return Math.max(min, Math.min(max, value));
}

function qualitativeScore4(session: Session, skill: Skill): { level: number; turn: number } | null {
  const direct = session.scores[skill];
  if (direct) return direct;
  const dims = session.qualitative?.dimensions;
  if (!dims) return null;
  const map: Partial<Record<Skill, typeof dims[keyof typeof dims]>> = {
    structuring: dims.structureQuality,
    hypothesis: dims.hypothesisDriven,
    "business-judgement": dims.businessJudgement,
    creativity: dims.creativity,
    synthesis: dims.synthesis,
  };
  const dim = map[skill];
  if (!dim || !dim.evidence.length) return null;
  return {
    level: Number(clamp(1 + (dim.score - 1) * 0.75, 1, 4).toFixed(2)),
    turn: dim.evidence[0].turn,
  };
}

function quantitativeScore4(session: Session, skill: Skill): { level: number; turn: number } | null {
  const { stats } = session;
  if (skill === "structuring" && stats.structure && stats.structure.buckets > 0) {
    const { buckets, depth, meceOverlapFlags } = stats.structure;
    const base = buckets >= 3 && depth >= 2
      ? 4
      : buckets >= 3 || (buckets >= 2 && depth >= 2)
        ? 3
        : buckets >= 2
          ? 2.5
          : 1.5;
    const level = clamp(base - 0.5 * Math.min(2, meceOverlapFlags.length), 1, 4);
    return { level: Number(level.toFixed(2)), turn: 1 };
  }
  if (skill === "clarifying-questions" && stats.clarifying && stats.clarifying.count > 0 &&
      stats.clarifying.relevanceRate !== null) {
    const level = clamp(1 + 2 * stats.clarifying.relevanceRate + (stats.factUnlockRate ?? 0), 1, 4);
    return { level: Number(level.toFixed(2)), turn: 1 };
  }
  if (skill === "hypothesis" && stats.hypotheses && stats.hypotheses.statements > 0) {
    const earlyBonus = stats.hypotheses.firstTurn !== null && stats.hypotheses.firstTurn <= 2 ? 1 : 0;
    const revisionBonus = stats.hypotheses.revisions > 0 ? 1 : 0;
    const level = clamp(2 + earlyBonus + revisionBonus, 1, 4);
    return { level, turn: stats.hypotheses.firstTurn ?? 1 };
  }
  if (skill === "quant" && stats.maths && stats.maths.attempted > 0 && stats.maths.accuracy !== null) {
    const mathsHints = stats.hintsByLevel?.byStage.maths ?? 0;
    const level = clamp(1 + 3 * stats.maths.accuracy - 0.5 * Math.min(2, mathsHints), 1, 4);
    return { level: Number(level.toFixed(2)), turn: 1 };
  }
  if (skill === "synthesis" && stats.synthesis && stats.synthesis.wordCount > 0) {
    const tersePenalty = stats.synthesis.wordCount < 15 ? 0.5 : 0;
    const level = clamp(1 + 3 * stats.synthesis.completeness - tersePenalty, 1, 4);
    return { level: Number(level.toFixed(2)), turn: 1 };
  }
  return null;
}

export function estimateSkill(session: Session, skill: Skill): { level: number; turn: number } | null {
  const qual = qualitativeScore4(session, skill);
  const quant = quantitativeScore4(session, skill);
  if (qual && quant) {
    return {
      level: Number((qual.level * 0.7 + quant.level * 0.3).toFixed(2)),
      turn: qual.turn,
    };
  }
  return qual ?? quant;
}

function summarizeMetricsV2(stats: Session["stats"][]): MetricsV2Summary | undefined {
  const hasV2 = stats.some(row =>
    row.structure !== undefined ||
    row.maths !== undefined ||
    row.clarifying !== undefined ||
    row.synthesis !== undefined ||
    row.pacing !== undefined ||
    row.fillersPerMin !== undefined,
  );
  if (!hasV2) return undefined;
  return {
    wpm: mean(stats.flatMap(row => row.wpm ?? [])),
    fillersPerMin: mean(stats.flatMap(row => row.fillersPerMin ?? [])),
    clarifyingRelevance: mean(stats.flatMap(row => row.clarifying?.relevanceRate ?? [])),
    factUnlockRate: mean(stats.flatMap(row => row.factUnlockRate ?? [])),
    structureBuckets: mean(stats.flatMap(row => row.structure ? [row.structure.buckets] : [])),
    structureDepth: mean(stats.flatMap(row => row.structure ? [row.structure.depth] : [])),
    meceOverlaps: mean(stats.flatMap(row => row.structure ? [row.structure.meceOverlapFlags.length] : [])),
    mathsOpAccuracy: mean(stats.flatMap(row => row.maths?.accuracy ?? [])),
    avgMsPerMathsOp: mean(stats.flatMap(row => row.maths?.avgMsPerOperation ?? [])),
    synthesisCompleteness: mean(stats.flatMap(row => row.synthesis && row.synthesis.wordCount > 0 ? [row.synthesis.completeness] : [])),
    longSilences: mean(stats.flatMap(row => row.pacing ? [row.pacing.longSilences] : [])),
    interruptions: mean(stats.flatMap(row => row.pacing ? [row.pacing.interruptions] : [])),
  };
}

function confidenceFor(n: number): "insufficient" | "low" | "medium" | "high" {
  if (n < 3) return "insufficient";
  if (n < 5) return "low";
  if (n < 10) return "medium";
  return "high";
}

export function buildProfile(input: Session[]) {
  const sessions = [...input].sort((a, b) => a.timestamp - b.timestamp);
  const recent = sessions.slice(-5).reverse().map(({ title, href, timestamp, stats }) =>
    ({ title, href, timestamp, completed: stats.completed }));
  const count = sessions.length;
  if (count < 3) return { count, recent, analytics: null };

  const skills = tagSchemas.skills.element.options.map(skill => {
    const evidence = sessions.flatMap(session => {
      const score = estimateSkill(session, skill);
      return score ? [{ level: score.level, href: session.href + "#answer-" + score.turn, timestamp: session.timestamp }] : [];
    });
    const n = evidence.length;
    const trend = evidence.slice(-5);
    return {
      skill, trend, count: n,
      level: n >= 3 ? mean(trend.map(point => point.level)) : null,
      confidence: confidenceFor(n),
    };
  });

  // Unreached stages have zero duration and should not lower the baseline.
  const times = (rows: Session[], stage: typeof stages[number]) =>
    rows.map(row => row.stats.stageMs[stage]).filter(ms => ms > 0);
  const baseline = stages.map(stage => ({ stage, medianMs: median(times(sessions, stage)) }));
  function groups(key: "case_type" | "industry_group") {
    return Array.from(new Set(sessions.map(row => row[key])), name => {
      const rows = sessions.filter(row => row[key] === name);
      return {
        name, count: rows.length,
        outcome: mean(rows.flatMap(row => row.outcome ?? [])),
        timing: baseline.map(item => ({ ...item, averageMs: mean(times(rows, item.stage)) })),
      };
    });
  }

  const stats = sessions.map(row => row.stats);
  const checks = stats.flatMap(row => row.checks);
  const habits = {
    hintDependency: stats.filter(row => row.hints.length).length / count,
    questions: mean(stats.map(row => row.questions)),
    talkRatio: mean(stats.map(row => row.candidateShare)),
    fillers: mean(stats.map(row => row.fillers)),
    mathsAccuracy: mean(checks.map(check => Number(check.result === "exact" || check.result === "within 5%"))),
    firstStructureMs: mean(stats.flatMap(row => row.firstStructureMs ?? [])),
    completion: stats.filter(row => row.completed).length / count,
  };
  const metricsV2 = summarizeMetricsV2(stats);
  const analytics: {
    skills: typeof skills;
    habits: typeof habits;
    types: ReturnType<typeof groups>;
    industries: ReturnType<typeof groups>;
    metricsV2?: MetricsV2Summary;
  } = {
    skills,
    habits,
    types: groups("case_type"),
    industries: groups("industry_group"),
    ...(metricsV2 ? { metricsV2 } : {}),
  };
  return { count, recent, analytics };
}
