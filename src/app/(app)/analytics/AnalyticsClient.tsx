"use client";

import Link from "next/link";
import { useMemo, useState } from "react";
import {
  filterHistory,
  formatDuration,
  radarPoints,
  type HistoryFilter,
  type HistoryItem,
} from "@/profile/activity";
import type { buildProfile } from "@/profile/model";
import styles from "./analytics.module.css";

type ProfileData = ReturnType<typeof buildProfile>;
export type AnalyticsTab = "overview" | "matrix" | "habits" | "history";

const tabs: { id: AnalyticsTab; label: string }[] = [
  { id: "overview", label: "Overview" },
  { id: "matrix", label: "By case & industry" },
  { id: "habits", label: "Habits" },
  { id: "history", label: "Interview history" },
];

const formatDate = (timestamp: number) =>
  new Date(timestamp).toLocaleDateString("en-IN", { dateStyle: "medium", timeZone: "Asia/Kolkata" });
const formatSeconds = (ms: number | null) => (ms === null ? "—" : `${(ms / 1000).toFixed(1)}s`);
const formatPercent = (value: number | null) => (value === null ? "—" : `${Math.round(value * 100)}%`);

function SkillsRadar({ skills }: { skills: NonNullable<ProfileData["analytics"]>["skills"] }) {
  const scored = skills.filter(item => item.level !== null);
  if (scored.length < 3) {
    return (
      <div className={styles.emptyState}>
        <p className={styles.subtitle}>
          Radar appears once at least three skills have 3+ assessments. Track each skill’s progress in the bars below.
        </p>
      </div>
    );
  }
  const cx = 160;
  const cy = 150;
  const radius = 92;
  const items = scored.slice(0, 8).map(item => ({
    label: item.skill.replaceAll("-", " "),
    value: item.level ?? 0,
  }));
  const points = radarPoints(items, 4, radius, cx, cy);
  const polygon = points.map(point => `${point.x},${point.y}`).join(" ");

  return (
    <div className={styles.radarWrap}>
      <svg
        className={styles.radarSvg}
        viewBox="0 0 320 300"
        role="img"
        aria-label="Skills radar across assessed consulting and PM competencies"
      >
        {[1, 2, 3, 4].map(ring => {
          const ringPts = radarPoints(
            items.map(item => ({ label: item.label, value: ring })),
            4,
            radius,
            cx,
            cy,
          );
          return (
            <polygon
              key={ring}
              className={styles.radarGrid}
              points={ringPts.map(pt => `${pt.x},${pt.y}`).join(" ")}
            />
          );
        })}
        {radarPoints(items.map(item => ({ label: item.label, value: 4 })), 4, radius, cx, cy).map(axis => (
          <line
            key={axis.label}
            className={styles.radarAxis}
            x1={cx}
            y1={cy}
            x2={axis.x}
            y2={axis.y}
          />
        ))}
        <polygon className={styles.radarArea} points={polygon} />
        {points.map(point => (
          <g key={point.label}>
            <circle className={styles.radarDot} cx={point.x} cy={point.y} r="4" />
            <text
              className={styles.radarLabel}
              x={point.labelX}
              y={point.labelY}
              textAnchor={point.labelX < cx - 8 ? "end" : point.labelX > cx + 8 ? "start" : "middle"}
              dominantBaseline="middle"
            >
              {point.label}
            </text>
          </g>
        ))}
      </svg>
    </div>
  );
}

function InsufficientNotice({ count, onViewHistory }: { count: number; onViewHistory: () => void }) {
  return (
    <section className={styles.panel}>
      <div className={styles.emptyState}>
        <h2>Not enough data yet ({count}/3 interviews)</h2>
        <p className={styles.subtitle}>
          Complete three mock interviews with answers to unlock skill trends, case-type heatmaps and habit analytics.
          Open your reports after each interview so grades are included.
        </p>
        <div style={{ display: "flex", flexWrap: "wrap", gap: "0.65rem" }}>
          <Link href="/interviews" className="primary">
            {count === 0 ? "Start your first interview →" : "Start next interview →"}
          </Link>
          {count > 0 && (
            <button type="button" onClick={onViewHistory}>
              View interview history ({count})
            </button>
          )}
        </div>
      </div>
    </section>
  );
}

export default function AnalyticsClient({
  profile,
  history,
  initialTab = "overview",
}: {
  profile: ProfileData;
  history: HistoryItem[];
  initialTab?: AnalyticsTab;
}) {
  const [activeTab, setActiveTab] = useState<AnalyticsTab>(initialTab);
  const [query, setQuery] = useState("");
  const [caseType, setCaseType] = useState("all");
  const [industryGroup, setIndustryGroup] = useState("all");
  const [status, setStatus] = useState<NonNullable<HistoryFilter["status"]>>("all");

  const caseTypes = useMemo(
    () => Array.from(new Set(history.map(item => item.caseType))).sort(),
    [history],
  );
  const industries = useMemo(
    () => Array.from(new Set(history.map(item => item.industryGroup))).sort(),
    [history],
  );
  const filteredHistory = useMemo(
    () => filterHistory(history, { q: query, caseType, industryGroup, status }),
    [history, query, caseType, industryGroup, status],
  );

  const analytics = profile.analytics;
  const scoredSkills = analytics
    ? [...analytics.skills].filter(item => item.level !== null).sort((a, b) => (b.level ?? 0) - (a.level ?? 0))
    : [];
  const strongest = scoredSkills[0] ?? null;
  const focusSkill = scoredSkills.at(-1) ?? null;

  return (
    <div className={styles.page}>
      <header className={styles.header}>
        <div>
          <span className={styles.eyebrow}>Performance intelligence</span>
          <h1>Analytics</h1>
          <p className={styles.subtitle}>
            {profile.count > 0
              ? `${profile.count} ${profile.count === 1 ? "interview" : "interviews"} tracked across skills, case types and delivery habits.`
              : "Track your skills, habits and case performance across mock interviews."}
          </p>
        </div>
        <Link href="/interviews" className="primary">Start an interview →</Link>
      </header>

      <div className={styles.tabBar} role="tablist" aria-label="Analytics sections">
        {tabs.map(tab => (
          <button
            key={tab.id}
            type="button"
            role="tab"
            id={`tab-${tab.id}`}
            aria-selected={activeTab === tab.id}
            aria-controls={`panel-${tab.id}`}
            className={`${styles.tab} ${activeTab === tab.id ? styles.tabActive : ""}`}
            onClick={() => setActiveTab(tab.id)}
          >
            {tab.label}
          </button>
        ))}
      </div>

      {activeTab === "overview" && (
        <div id="panel-overview" role="tabpanel" aria-labelledby="tab-overview" className={styles.page}>
          {!analytics ? (
            <InsufficientNotice count={profile.count} onViewHistory={() => setActiveTab("history")} />
          ) : (
            <>
              <section className={styles.panel}>
                <div>
                  <h2>Skill profile & trends</h2>
                  <p className={styles.subtitle}>
                    Average of your last five assessments per skill (1 weak · 2 partial · 3 sound · 4 outstanding).
                    Select any trend bar to jump directly to the graded answer.
                  </p>
                </div>
                <div className={styles.overviewTop}>
                  <SkillsRadar skills={analytics.skills} />
                  <div className={styles.summaryList}>
                    <div className={styles.summaryCard}>
                      <span className={styles.summaryLabel}>Interviews analysed</span>
                      <span className={styles.summaryValue}>{profile.count}</span>
                    </div>
                    <div className={styles.summaryCard}>
                      <span className={styles.summaryLabel}>Strongest skill</span>
                      <span className={styles.summaryValue}>
                        {strongest && strongest.level !== null
                          ? `${strongest.skill.replaceAll("-", " ")} (${strongest.level.toFixed(1)}/4)`
                          : "Building baseline"}
                      </span>
                    </div>
                    <div className={styles.summaryCard}>
                      <span className={styles.summaryLabel}>Priority to improve</span>
                      <span className={styles.summaryValue}>
                        {focusSkill && focusSkill.level !== null
                          ? `${focusSkill.skill.replaceAll("-", " ")} (${focusSkill.level.toFixed(1)}/4)`
                          : "Building baseline"}
                      </span>
                    </div>
                  </div>
                </div>
              </section>

              <section className={styles.panel}>
                <h2>All skills breakdown</h2>
                <small>
                  Confidence rises at 3, 5 and 10 assessments. Judgement and prioritisation use 3 for yes and 2 for no.
                </small>
                <div className={styles.skillGrid}>
                  {analytics.skills.map(({ skill, level, confidence, trend, count }) => (
                    <article key={skill} className={styles.skillCard}>
                      <div className={styles.skillHead}>
                        <span className={styles.skillName}>{skill.replaceAll("-", " ")}</span>
                        <span className={`${styles.badge} ${level === null ? styles.badgeMuted : ""}`}>
                          {confidence}
                        </span>
                      </div>
                      {level === null ? (
                        <p className={styles.subtitle}>Not enough data · {count}/3 assessments</p>
                      ) : (
                        <>
                          <div className={styles.skillHead}>
                            <strong>{level.toFixed(1)} / 4</strong>
                            <small>{count} {count === 1 ? "assessment" : "assessments"}</small>
                          </div>
                          <div className={styles.barTrack} role="progressbar" aria-label={skill} aria-valuenow={Number(level.toFixed(1))} aria-valuemin={0} aria-valuemax={4}>
                            <div className={styles.barFill} style={{ width: `${Math.min(100, (level / 4) * 100)}%` }} />
                          </div>
                          <div className={styles.trendRow}>
                            {trend.map(point => (
                              <a
                                key={point.href}
                                href={point.href}
                                className={styles.trendBar}
                                title={formatDate(point.timestamp)}
                                aria-label={`${skill}, ${formatDate(point.timestamp)}, ${point.level} of 4`}
                                style={{ height: `${Math.max(28, point.level * 18)}px` }}
                              >
                                {point.level}
                              </a>
                            ))}
                          </div>
                        </>
                      )}
                    </article>
                  ))}
                </div>
              </section>
            </>
          )}
        </div>
      )}

      {activeTab === "matrix" && (
        <div id="panel-matrix" role="tabpanel" aria-labelledby="tab-matrix" className={styles.page}>
          {!analytics ? (
            <InsufficientNotice count={profile.count} onViewHistory={() => setActiveTab("history")} />
          ) : (
            <section className={styles.panel}>
              <div>
                <h2>By case type & industry</h2>
                <p className={styles.subtitle}>
                  Deeper shading indicates a higher average report score. Expand any cell to compare stage timing against your personal median.
                </p>
              </div>
              <div className={styles.legend} aria-label="Heatmap intensity legend">
                <span><i className={styles.legendSwatch} style={{ background: "var(--surface)" }} />Ungraded</span>
                <span><i className={styles.legendSwatch} style={{ background: "color-mix(in srgb, var(--accent) 10%, var(--surface))" }} />1–2</span>
                <span><i className={styles.legendSwatch} style={{ background: "color-mix(in srgb, var(--accent) 22%, var(--surface))" }} />2–3</span>
                <span><i className={styles.legendSwatch} style={{ background: "color-mix(in srgb, var(--accent) 34%, var(--surface))" }} />3–4</span>
              </div>

              {([["Case type heatmap", analytics.types], ["Industry heatmap", analytics.industries]] as const).map(
                ([heading, groups]) => (
                  <div key={heading} className={styles.page} style={{ gap: "0.75rem" }}>
                    <h3>{heading}</h3>
                    <div className={styles.heatmapGrid}>
                      {groups.map(({ name, outcome, count, timing }) => (
                        <details
                          key={name}
                          className={styles.heatCell}
                          style={{
                            background: outcome === null
                              ? "color-mix(in srgb, var(--surface) 84%, transparent)"
                              : `color-mix(in srgb, var(--accent) ${Math.round(outcome * 8.5)}%, var(--surface))`,
                          }}
                        >
                          <summary>
                            <div className={styles.heatTop}>
                              <span className={styles.heatName}>{name.replaceAll("-", " ")}</span>
                              <span className={styles.heatScore}>
                                {outcome === null ? "—" : `${outcome.toFixed(1)}/4`}
                              </span>
                            </div>
                            <span className={styles.heatMeta}>
                              {count} {count === 1 ? "session" : "sessions"} · expand timing
                            </span>
                          </summary>
                          <div className={styles.timingList}>
                            {timing.map(({ stage, averageMs, medianMs }) => (
                              <div key={stage} className={styles.timingRow}>
                                <span>{stage}</span>
                                <span>{formatSeconds(averageMs)} vs {formatSeconds(medianMs)}</span>
                              </div>
                            ))}
                          </div>
                        </details>
                      ))}
                    </div>
                  </div>
                ),
              )}
            </section>
          )}
        </div>
      )}

      {activeTab === "habits" && (
        <div id="panel-habits" role="tabpanel" aria-labelledby="tab-habits" className={styles.page}>
          {!analytics ? (
            <InsufficientNotice count={profile.count} onViewHistory={() => setActiveTab("history")} />
          ) : (
            <section className={styles.panel}>
              <div>
                <h2>Interview delivery habits</h2>
                <p className={styles.subtitle}>
                  Computed directly from your transcripts and timestamps across {profile.count} interviews.
                </p>
              </div>
              <div className={styles.habitsGrid}>
                {[
                  {
                    title: "Talk ratio",
                    value: formatPercent(analytics.habits.talkRatio),
                    hint: "Your share of total words spoken vs the interviewer.",
                    pct: analytics.habits.talkRatio !== null ? analytics.habits.talkRatio * 100 : null,
                  },
                  {
                    title: "Filler words",
                    value: analytics.habits.fillers === null ? "—" : analytics.habits.fillers.toFixed(1),
                    hint: "Average possible fillers (um, uh, basically, like) per session.",
                    pct: null,
                  },
                  {
                    title: "Hints used",
                    value: formatPercent(analytics.habits.hintDependency),
                    hint: "Share of sessions where you asked for or needed a hint.",
                    pct: analytics.habits.hintDependency * 100,
                  },
                  {
                    title: "Time to structure",
                    value: formatSeconds(analytics.habits.firstStructureMs),
                    hint: "Average time from opening prompt to presenting your initial structure.",
                    pct: null,
                  },
                  {
                    title: "Maths accuracy",
                    value: formatPercent(analytics.habits.mathsAccuracy),
                    hint: "Figures within 5% of case numbers (cannot verify reasoning alone).",
                    pct: analytics.habits.mathsAccuracy !== null ? analytics.habits.mathsAccuracy * 100 : null,
                  },
                  {
                    title: "Clarifying questions",
                    value: analytics.habits.questions === null ? "—" : analytics.habits.questions.toFixed(1),
                    hint: "Average clarifying questions asked before structuring.",
                    pct: null,
                  },
                  {
                    title: "Completion rate",
                    value: formatPercent(analytics.habits.completion),
                    hint: "Share of started interviews carried through to synthesis.",
                    pct: analytics.habits.completion * 100,
                  },
                ].map(item => (
                  <article key={item.title} className={styles.habitCard}>
                    <span className={styles.habitTitle}>{item.title}</span>
                    <span className={styles.habitValue}>{item.value}</span>
                    {item.pct !== null && (
                      <div className={styles.barTrack}>
                        <div className={styles.barFill} style={{ width: `${Math.max(0, Math.min(100, item.pct))}%` }} />
                      </div>
                    )}
                    <p className={styles.habitHint}>{item.hint}</p>
                  </article>
                ))}
              </div>
            </section>
          )}
        </div>
      )}

      {activeTab === "history" && (
        <div id="panel-history" role="tabpanel" aria-labelledby="tab-history" className={styles.page}>
          <section className={styles.panel}>
            <div>
              <h2>Interview history</h2>
              <p className={styles.subtitle}>
                Filter every interview session by case title, type, industry or completion status.
              </p>
            </div>

            {history.length === 0 ? (
              <div className={styles.emptyState}>
                <p className={styles.subtitle}>No interviews recorded yet. Start a mock case to populate your history.</p>
                <Link href="/interviews" className="primary">Start your first interview →</Link>
              </div>
            ) : (
              <>
                <div className={styles.filters}>
                  <label className={styles.filterField}>
                    Search case
                    <input
                      type="search"
                      value={query}
                      onChange={e => setQuery(e.target.value)}
                      placeholder="Filter by title…"
                    />
                  </label>
                  <label className={styles.filterField}>
                    Case type
                    <select value={caseType} onChange={e => setCaseType(e.target.value)}>
                      <option value="all">All types</option>
                      {caseTypes.map(item => (
                        <option key={item} value={item}>{item.replaceAll("-", " ")}</option>
                      ))}
                    </select>
                  </label>
                  <label className={styles.filterField}>
                    Industry
                    <select value={industryGroup} onChange={e => setIndustryGroup(e.target.value)}>
                      <option value="all">All industries</option>
                      {industries.map(item => (
                        <option key={item} value={item}>{item.replaceAll("-", " ")}</option>
                      ))}
                    </select>
                  </label>
                  <label className={styles.filterField}>
                    Status
                    <select
                      value={status}
                      onChange={e => {
                        const val = e.target.value;
                        if (val === "all" || val === "completed" || val === "ended-early" || val === "in-progress") setStatus(val);
                      }}
                    >
                      <option value="all">All</option>
                      <option value="completed">Completed</option>
                      <option value="ended-early">Ended early</option>
                      <option value="in-progress">In progress</option>
                    </select>
                  </label>
                  {(query || caseType !== "all" || industryGroup !== "all" || status !== "all") && (
                    <button
                      type="button"
                      onClick={() => {
                        setQuery("");
                        setCaseType("all");
                        setIndustryGroup("all");
                        setStatus("all");
                      }}
                    >
                      Reset
                    </button>
                  )}
                </div>

                {filteredHistory.length === 0 ? (
                  <p className={styles.subtitle}>No interviews match those filters.</p>
                ) : (
                  <div className={styles.tableWrap}>
                    <table className={styles.table}>
                      <thead>
                        <tr>
                          <th>Date</th>
                          <th>Case</th>
                          <th>Type</th>
                          <th>Industry</th>
                          <th>Duration</th>
                          <th>Status</th>
                          <th>Score</th>
                          <th>Report</th>
                        </tr>
                      </thead>
                      <tbody>
                        {filteredHistory.map(row => (
                          <tr key={row.href}>
                            <td data-label="Date">{formatDate(row.timestamp)}</td>
                            <td data-label="Case"><strong>{row.title}</strong></td>
                            <td data-label="Type" className={styles.cap}>{row.caseType.replaceAll("-", " ")}</td>
                            <td data-label="Industry" className={styles.cap}>{row.industryGroup.replaceAll("-", " ")}</td>
                            <td data-label="Duration">{formatDuration(row.durationMs)}</td>
                            <td data-label="Status">{row.completed ? "Completed" : row.endedEarly ? "Ended early" : "In progress"}</td>
                            <td data-label="Score">
                              <span className={`${styles.badge} ${row.outcome === null ? styles.badgeMuted : ""}`}>
                                {row.outcome === null ? "Ungraded" : `${row.outcome.toFixed(1)}/4`}
                              </span>
                            </td>
                            <td data-label="Report">
                              <Link href={row.href}>Open →</Link>
                            </td>
                          </tr>
                        ))}
                      </tbody>
                    </table>
                  </div>
                )}
              </>
            )}
          </section>
        </div>
      )}
    </div>
  );
}
