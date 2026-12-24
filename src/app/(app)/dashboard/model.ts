import { METRICS, type MetricDefinition } from "@/metrics/catalog";
import { caseIdFrom } from "@/lib/cases/public-id";
import { formatDuration, istDayKey, streaks, type ActivitySummary } from "@/profile/activity";
import type { Band, computeStanding } from "@/profile/standing";

export type StandingData = ReturnType<typeof computeStanding>;
export type TrendDirection = "improving" | "declining" | "steady" | "insufficient";

const DAY_MS = 86_400_000;
const IST_OFFSET_MS = 330 * 60_000;

const SKILL_TO_METRIC: Record<string, string> = {
  structuring: "structure-quality",
  hypothesis: "hypothesis-driven",
  "clarifying-questions": "clarifying-relevance",
  quant: "maths-accuracy",
  "business-judgement": "business-judgement",
  creativity: "creativity",
  synthesis: "synthesis",
  "product-sense": "product-sense",
};

const METRIC_BY_ID = new Map<string, MetricDefinition>(METRICS.map(item => [item.id, item]));

export function humanizeSlug(slug: string): string {
  const cleaned = slug.replaceAll("-", " ").trim();
  if (!cleaned) return "";
  return cleaned.charAt(0).toUpperCase() + cleaned.slice(1);
}

function definitionForMeasure(measureId: string): MetricDefinition | null {
  if (measureId === "overall" || measureId.startsWith("type:")) {
    return METRIC_BY_ID.get("overall-score") ?? null;
  }
  if (measureId.startsWith("skill:")) {
    const metricId = SKILL_TO_METRIC[measureId.slice("skill:".length)];
    return metricId ? METRIC_BY_ID.get(metricId) ?? null : null;
  }
  if (measureId.startsWith("metric:")) {
    return METRIC_BY_ID.get(measureId.slice("metric:".length)) ?? null;
  }
  return METRIC_BY_ID.get(measureId) ?? null;
}

export function formatMeasureValue(measureId: string, value: number): string {
  if (!Number.isFinite(value)) return "—";
  if (measureId === "cases-solved") {
    const rounded = Math.round(value);
    return `${rounded} ${rounded === 1 ? "case" : "cases"}`;
  }
  const definition = definitionForMeasure(measureId);
  if (!definition) return value.toFixed(1);
  if (definition.id === "overall-score") return `${Math.round(value)}/100`;
  const [min, max] = definition.scale;
  if (min === 1 && max === 5) return `${value.toFixed(1)}/5`;
  if (min === 0 && max === 1) return `${Math.round(value * 100)}%`;
  if (definition.id === "hypothesis-timing") return `Turn ${value.toFixed(1)}`;
  if (definition.id === "fillers") return `${value.toFixed(1)}/min`;
  if (definition.id === "time-to-structure" || definition.id.startsWith("time-")) {
    return formatDuration(value);
  }
  if (definition.id === "hints-used") {
    return `${Number.isInteger(value) ? value : value.toFixed(1)} avg`;
  }
  if (definition.id === "mece-overlaps") {
    return `${Number.isInteger(value) ? value : value.toFixed(1)} avg`;
  }
  return value.toFixed(1);
}

function formatDelta(
  delta: number,
  unit: "pts" | "pct" | "rating" | "count",
): string {
  const sign = delta > 0 ? "+" : "";
  if (unit === "pts") return `${sign}${Math.round(delta)} pts`;
  if (unit === "pct") return `${sign}${Math.round(delta * 100)}%`;
  if (unit === "rating") return `${sign}${delta.toFixed(1)}`;
  const rounded = Math.round(delta * 10) / 10;
  return `${sign}${Number.isInteger(rounded) ? rounded : rounded.toFixed(1)}`;
}

export function classifyTrend(
  values: readonly number[],
  direction: "higher" | "lower",
  unit: "pts" | "pct" | "rating" | "count",
): { direction: TrendDirection; text: string } {
  if (values.length < 2) {
    return {
      direction: "insufficient",
      text: values.length === 1 ? "1 case" : "—",
    };
  }
  const first = values[0];
  const last = values[values.length - 1];
  const delta = last - first;
  const threshold = unit === "pts" ? 2 : unit === "pct" ? 0.03 : unit === "rating" ? 0.15 : 0.25;
  if (Math.abs(delta) < threshold) {
    return { direction: "steady", text: "Steady" };
  }
  const improved = direction === "higher" ? delta > 0 : delta < 0;
  return {
    direction: improved ? "improving" : "declining",
    text: formatDelta(delta, unit),
  };
}

export interface StrengthCard {
  id: string;
  headline: string;
  label: string;
  evidence: string;
  band: Band | null;
  personal: boolean;
}

function caseIdFromHref(href: string): string {
  const parts = href.split("/");
  return parts[1] === "interviews" && parts[2] ? caseIdFrom(parts[2]) ?? parts[2] : href;
}

export function buildStrengthCards(standing: StandingData): StrengthCard[] {
  const overallCount = standing.trends.interviews.filter(item => item.overall !== null).length;
  const hintsCount = standing.trends.interviews.filter(item => item.hintsUsed !== null).length;
  const typeCount = new Map(standing.trends.byType.map(item => [item.caseType, item.points.length]));
  const skillCount = new Map(standing.trends.bySkill.map(item => [item.skill, item.points.length]));

  return standing.strengths.map(item => {
    const label = item.id.startsWith("type:")
      ? `${humanizeSlug(item.id.slice("type:".length))} cases`
      : item.label;
    const headline = item.personal
      ? "Your strongest skill"
      : item.band !== null
        ? `Top ${item.band}% in ${label.toLowerCase()}`
        : label;

    let evidence = "";
    if (item.value !== null) {
      const formatted = formatMeasureValue(item.id, item.value);
      if (item.id === "cases-solved") {
        evidence = `${formatted} completed`;
      } else if (item.id === "overall") {
        evidence = overallCount > 0
          ? `${formatted} average across ${overallCount} ${overallCount === 1 ? "interview" : "interviews"}`
          : `${formatted} average`;
      } else if (item.id === "metric:hints-used") {
        evidence = hintsCount > 0
          ? `${formatted} average across ${hintsCount} ${hintsCount === 1 ? "interview" : "interviews"}`
          : `${formatted} average`;
      } else if (item.id.startsWith("type:")) {
        const n = typeCount.get(item.id.slice("type:".length)) ?? 0;
        evidence = n > 0
          ? `${formatted} average across ${n} ${n === 1 ? "interview" : "interviews"}`
          : `${formatted} average`;
      } else if (item.id.startsWith("skill:")) {
        const n = skillCount.get(item.id.slice("skill:".length)) ?? 0;
        evidence = n > 0
          ? `${formatted} average across ${n} ${n === 1 ? "interview" : "interviews"}`
          : `${formatted} average`;
      } else {
        // Optional metric reading counts are not exposed in StandingData, so omit a total-interview count.
        evidence = `${formatted} average`;
      }
    }

    return {
      id: item.id,
      headline,
      label,
      evidence,
      band: item.personal ? null : item.band,
      personal: item.personal,
    };
  });
}

export interface BreakdownRow {
  id: string;
  label: string;
  solved: number;
  levelText: string;
  trendText: string;
  trendDirection: TrendDirection;
  band: Band | null;
}

export function buildCaseTypeRows(standing: StandingData): BreakdownRow[] {
  const measureMap = new Map(standing.measures.map(item => [item.id, item]));
  const trendMap = new Map(standing.trends.byType.map(item => [item.caseType, item.points]));

  return [...standing.solvedByType]
    .sort((a, b) => b.solved - a.solved || a.caseType.localeCompare(b.caseType))
    .map(({ caseType, solved }) => {
      const measure = measureMap.get(`type:${caseType}`);
      const points = trendMap.get(caseType) ?? [];
      const trend = classifyTrend(
        points.map(point => point.value),
        "higher",
        "pts",
      );
      const levelText = measure?.value !== null && measure?.value !== undefined
        ? formatMeasureValue(measure.id, measure.value)
        : measure && measure.moreInterviews > 0
          ? `Need ${measure.moreInterviews} more`
          : "—";
      return {
        id: `type:${caseType}`,
        label: humanizeSlug(caseType),
        solved,
        levelText,
        trendText: trend.text,
        trendDirection: trend.direction,
        band: measure?.band ?? null,
      };
    });
}

export function buildSkillRows(standing: StandingData): BreakdownRow[] {
  const trendMap = new Map(standing.trends.bySkill.map(item => [item.skill, item.points]));
  const workOnIds = new Set(standing.workOn.map(item => item.id));

  return standing.measures
    .filter(item => item.id.startsWith("skill:"))
    .map(measure => {
      const skill = measure.id.slice("skill:".length);
      const points = trendMap.get(skill) ?? [];
      const solved = new Set(points.map(point => caseIdFromHref(point.href))).size;
      const definition = definitionForMeasure(measure.id);
      const isRate = definition?.scale[0] === 0 && definition?.scale[1] === 1;
      const trend = classifyTrend(
        points.map(point => point.value),
        definition?.direction === "lower" ? "lower" : "higher",
        isRate ? "pct" : "rating",
      );
      const levelText = measure.value !== null
        ? formatMeasureValue(measure.id, measure.value)
        : points.length > 0 && measure.moreInterviews > 0
          ? `Need ${measure.moreInterviews} more`
          : "—";
      return {
        id: measure.id,
        label: measure.label,
        solved,
        levelText,
        trendText: trend.text,
        trendDirection: trend.direction,
        band: workOnIds.has(measure.id) ? null : measure.band,
      };
    })
    .sort((a, b) => b.solved - a.solved || a.label.localeCompare(b.label));
}

export function batchShortfall(standing: StandingData): number {
  const overall = standing.measures.find(item => item.id === "overall");
  if (overall && overall.moreStudents > 0) return overall.moreStudents;
  const positives = standing.measures
    .filter(item => item.compared && item.value !== null && item.moreStudents > 0)
    .map(item => item.moreStudents);
  return positives.length ? Math.min(...positives) : 0;
}

export interface CalendarCell {
  isoDate: string;
  active: boolean;
  future: boolean;
}

export interface CalendarWeek {
  weekStart: string;
  days: CalendarCell[];
}

// 12 Monday-to-Sunday columns ending in the current IST week.
export function buildCalendarWeeks(activeDays: readonly string[], now: number): CalendarWeek[] {
  const active = new Set(activeDays);
  const todayKey = istDayKey(now);
  const todayUtcMs = Date.parse(`${todayKey}T00:00:00Z`);
  // Monday = 0, ..., Sunday = 6
  const todayWeekday = (new Date(now + IST_OFFSET_MS).getUTCDay() + 6) % 7;
  const currentWeekMondayMs = todayUtcMs - todayWeekday * DAY_MS;
  const startMondayMs = currentWeekMondayMs - 11 * 7 * DAY_MS;

  const weeks: CalendarWeek[] = [];
  for (let week = 0; week < 12; week++) {
    const weekStartMs = startMondayMs + week * 7 * DAY_MS;
    const days: CalendarCell[] = [];
    for (let day = 0; day < 7; day++) {
      const cellMs = weekStartMs + day * DAY_MS;
      const isoDate = new Date(cellMs).toISOString().slice(0, 10);
      days.push({
        isoDate,
        active: active.has(isoDate),
        future: cellMs > todayUtcMs,
      });
    }
    weeks.push({
      weekStart: days[0].isoDate,
      days,
    });
  }
  return weeks;
}

export function combinedStreakSummary(
  activity: Pick<ActivitySummary, "history" | "calendarDays">,
  standing: StandingData,
  now: number,
): { current: number; longest: number; activeDays: string[] } {
  const byHref = new Map<string, number>();
  for (const item of activity.history) {
    if (item.completed) byHref.set(item.href, item.timestamp);
  }
  for (const item of standing.trends.interviews) {
    if (!byHref.has(item.href)) byHref.set(item.href, item.timestamp);
  }
  const timestamps = [...byHref.values()];
  const { current, longest } = streaks(timestamps, now);
  const activeSet = new Set<string>(activity.calendarDays);
  const windowStartKey = istDayKey(now - 83 * DAY_MS);
  for (const ts of timestamps) {
    const key = istDayKey(ts);
    if (key >= windowStartKey) activeSet.add(key);
  }
  return {
    current,
    longest,
    activeDays: [...activeSet].sort(),
  };
}

export interface SparkPoint {
  x: number;
  y: number;
  value: number;
  timestamp: number;
  href: string;
}

export interface TrendCardData {
  id: "overall" | "maths" | "hints";
  label: string;
  latestText: string;
  deltaText: string;
  direction: TrendDirection;
  points: SparkPoint[];
  polyline: string;
}

export function buildTrendCard(
  id: TrendCardData["id"],
  label: string,
  rawPoints: readonly { timestamp: number; href: string; value: number | null }[],
  options: {
    direction: "higher" | "lower";
    unit: "pts" | "pct" | "count";
    scale: [number, number];
    format: (value: number) => string;
  },
): TrendCardData {
  const valid = rawPoints.flatMap(item =>
    item.value !== null && Number.isFinite(item.value)
      ? [{ timestamp: item.timestamp, href: item.href, value: item.value }]
      : [],
  );
  const windowed = valid.slice(-12);
  const latest = windowed.at(-1)?.value ?? null;
  const trend = classifyTrend(
    windowed.map(item => item.value),
    options.direction,
    options.unit,
  );

  const width = 220;
  const height = 56;
  const padX = 8;
  const padY = 8;
  const [minScale, maxScale] = options.scale;
  const observedMin = windowed.length ? Math.min(minScale, ...windowed.map(p => p.value)) : minScale;
  const observedMax = windowed.length ? Math.max(maxScale, ...windowed.map(p => p.value)) : maxScale;
  const span = observedMax - observedMin || 1;

  const points: SparkPoint[] = windowed.map((item, index) => {
    const x = windowed.length === 1
      ? width / 2
      : padX + (index / (windowed.length - 1)) * (width - padX * 2);
    const ratio = (item.value - observedMin) / span;
    const y = padY + (1 - ratio) * (height - padY * 2);
    return {
      x: Number(x.toFixed(1)),
      y: Number(y.toFixed(1)),
      value: item.value,
      timestamp: item.timestamp,
      href: item.href,
    };
  });

  return {
    id,
    label,
    latestText: latest === null ? "—" : options.format(latest),
    deltaText: trend.text,
    direction: trend.direction,
    points,
    polyline: points.map(p => `${p.x},${p.y}`).join(" "),
  };
}

export function isBlindRetestReason(reason: string): boolean {
  return reason.startsWith("It’s been at least two days") || reason.startsWith("It's been at least two days");
}

export function selectNextStepSkill<T extends string>(
  rec: { reason: string; focusSkills: readonly T[] } | null,
  workOnSkill: T | null,
): T | null {
  if (rec && isBlindRetestReason(rec.reason)) return null;
  return rec?.focusSkills[0] ?? workOnSkill;
}

export interface LastInterviewSummary {
  href: string;
  title: string;
  caseType: string | null;
  timestamp: number;
  scoreText: string | null;
}

export function selectLastInterview(
  standing: StandingData,
  activity: Pick<ActivitySummary, "history" | "lastSession">,
  catalogById: ReadonlyMap<string, { title: string; case_type: string }>,
): LastInterviewSummary | null {
  const latestStanding = standing.trends.interviews.at(-1) ?? null;
  const latestSession = activity.lastSession;

  if (latestSession && (!latestStanding || latestSession.timestamp > latestStanding.timestamp)) {
    const standingMatch = standing.trends.interviews.find(item => item.href === latestSession.href) ?? null;
    const scoreText = standingMatch?.overall !== null && standingMatch?.overall !== undefined
      ? `${Math.round(standingMatch.overall)}/100`
      : latestSession.outcome !== null
        ? `${latestSession.outcome.toFixed(1)}/4`
        : null;
    return {
      href: latestSession.href,
      title: latestSession.title,
      caseType: latestSession.caseType,
      timestamp: latestSession.timestamp,
      scoreText,
    };
  }

  if (!latestStanding) return null;

  const historyMatch = activity.history.find(item => item.href === latestStanding.href) ?? null;
  const caseId = historyMatch?.caseId ?? caseIdFromHref(latestStanding.href);
  const catalogItem = catalogById.get(caseId);
  const scoreText = latestStanding.overall !== null
    ? `${Math.round(latestStanding.overall)}/100`
    : historyMatch?.outcome !== null && historyMatch?.outcome !== undefined
      ? `${historyMatch.outcome.toFixed(1)}/4`
      : null;

  return {
    href: latestStanding.href,
    title: historyMatch?.title ?? catalogItem?.title ?? humanizeSlug(caseId),
    caseType: historyMatch?.caseType ?? catalogItem?.case_type ?? null,
    timestamp: latestStanding.timestamp,
    scoreText,
  };
}
