export interface HistoryItem {
  href: string;
  caseId: string;
  title: string;
  track: "consulting" | "pm";
  caseType: string;
  industryGroup: string;
  timestamp: number;
  completed: boolean;
  // Over without a final answer.
  endedEarly: boolean;
  outcome: number | null;
  durationMs: number;
}

export interface ActivitySummary {
  now: number;
  streakDays: number;
  longestStreakDays: number;
  // IST dates in the last 12 weeks with at least one completed case, oldest first.
  calendarDays: string[];
  weeklyPracticeMs: number;
  weeklySessions: number;
  weeklyDays: { label: string; active: boolean; isoDate: string }[];
  lastGraded: HistoryItem | null;
  lastSession: HistoryItem | null;
  history: HistoryItem[];
}

export interface HistoryFilter {
  q?: string;
  caseType?: string;
  industryGroup?: string;
  status?: "all" | "completed" | "ended-early" | "in-progress";
}

const IST_OFFSET_MS = 330 * 60_000;
const DAY_MS = 86_400_000;
const CALENDAR_DAYS = 12 * 7;
const WEEKDAYS = ["Sun", "Mon", "Tue", "Wed", "Thu", "Fri", "Sat"] as const;

export function istDayKey(timestamp: number): string {
  return new Date(timestamp + IST_OFFSET_MS).toISOString().slice(0, 10);
}

export function istHour(timestamp: number): number {
  return new Date(timestamp + IST_OFFSET_MS).getUTCHours();
}

export function greetingForHour(hour: number, name: string): string {
  const first = name.trim().split(/\s+/)[0] || "Student";
  const normalized = ((Math.floor(hour) % 24) + 24) % 24;
  if (normalized >= 5 && normalized < 12) return `Good morning, ${first}`;
  if (normalized >= 12 && normalized < 17) return `Good afternoon, ${first}`;
  return `Good evening, ${first}`;
}

export function scorePercent(outcome: number | null): number | null {
  if (outcome === null || !Number.isFinite(outcome)) return null;
  return Math.max(0, Math.min(100, Math.round((outcome / 4) * 100)));
}

export function formatDuration(ms: number): string {
  if (!Number.isFinite(ms) || ms <= 0) return "0 min";
  const totalMinutes = Math.round(ms / 60_000);
  if (totalMinutes < 1) return "< 1 min";
  if (totalMinutes < 60) return `${totalMinutes} min`;
  const hours = Math.floor(totalMinutes / 60);
  const minutes = totalMinutes % 60;
  return minutes ? `${hours}h ${minutes}m` : `${hours}h`;
}

// Only days with at least one completed case count towards a streak.
export function streaks(completedAt: number[], now: number): { current: number; longest: number } {
  const days = new Set(completedAt.map(istDayKey));
  let current = 0;
  let cursor = days.has(istDayKey(now)) ? now : days.has(istDayKey(now - DAY_MS)) ? now - DAY_MS : null;
  while (cursor !== null && days.has(istDayKey(cursor))) {
    current++;
    cursor -= DAY_MS;
  }
  let longest = 0;
  let run = 0;
  let previous = NaN;
  for (const day of [...days].sort()) {
    const time = Date.parse(day);
    run = time - previous === DAY_MS ? run + 1 : 1;
    longest = Math.max(longest, run);
    previous = time;
  }
  return { current, longest };
}

export function summarizeActivity(items: HistoryItem[], now = Date.now()): ActivitySummary {
  const history = [...items].sort((a, b) => b.timestamp - a.timestamp);
  const activeDays = new Set(history.map(item => istDayKey(item.timestamp)));
  const completedAt = history.flatMap(item => item.completed ? [item.timestamp] : []);
  const { current: streakDays, longest: longestStreakDays } = streaks(completedAt, now);
  const completedDays = new Set(completedAt.map(istDayKey));
  const calendarDays = Array.from({ length: CALENDAR_DAYS }, (_, index) =>
    istDayKey(now - (CALENDAR_DAYS - 1 - index) * DAY_MS)).filter(day => completedDays.has(day));

  const weeklyDays = Array.from({ length: 7 }, (_, index) => {
    const ts = now - (6 - index) * DAY_MS;
    const isoDate = istDayKey(ts);
    const weekday = WEEKDAYS[new Date(ts + IST_OFFSET_MS).getUTCDay()];
    return { label: weekday, active: activeDays.has(isoDate), isoDate };
  });

  const weekStart = now - 7 * DAY_MS;
  let weeklyPracticeMs = 0;
  let weeklySessions = 0;
  for (const item of history) {
    if (item.timestamp >= weekStart && item.timestamp <= now + 60_000) {
      weeklySessions++;
      weeklyPracticeMs += Math.max(0, item.durationMs);
    }
  }

  const lastSession = history[0] ?? null;
  const lastGraded = history.find(item => item.outcome !== null) ?? null;

  return {
    now,
    streakDays,
    longestStreakDays,
    calendarDays,
    weeklyPracticeMs,
    weeklySessions,
    weeklyDays,
    lastGraded,
    lastSession,
    history,
  };
}

export function filterHistory(items: HistoryItem[], filter: HistoryFilter): HistoryItem[] {
  const search = (filter.q ?? "").trim().toLowerCase();
  const caseType = filter.caseType && filter.caseType !== "all" ? filter.caseType : null;
  const industryGroup = filter.industryGroup && filter.industryGroup !== "all" ? filter.industryGroup : null;
  const status = filter.status ?? "all";

  return items.filter(item => {
    if (search && !item.title.toLowerCase().includes(search)) return false;
    if (caseType && item.caseType !== caseType) return false;
    if (industryGroup && item.industryGroup !== industryGroup) return false;
    if (status === "completed" && !item.completed) return false;
    if (status === "ended-early" && !item.endedEarly) return false;
    if (status === "in-progress" && (item.completed || item.endedEarly)) return false;
    return true;
  });
}

export interface RadarPoint {
  label: string;
  x: number;
  y: number;
  labelX: number;
  labelY: number;
  value: number;
}

export function radarPoints(
  values: { label: string; value: number }[],
  max: number,
  radius: number,
  cx: number,
  cy: number,
): RadarPoint[] {
  if (!values.length || max <= 0) return [];
  const count = values.length;
  return values.map((item, i) => {
    const angle = (Math.PI * 2 * i) / count - Math.PI / 2;
    const ratio = Math.max(0, Math.min(1, item.value / max));
    const r = radius * ratio;
    const labelR = radius + 24;
    return {
      label: item.label,
      value: item.value,
      x: Number((cx + Math.cos(angle) * r).toFixed(2)),
      y: Number((cy + Math.sin(angle) * r).toFixed(2)),
      labelX: Number((cx + Math.cos(angle) * labelR).toFixed(2)),
      labelY: Number((cy + Math.sin(angle) * labelR).toFixed(2)),
    };
  });
}
