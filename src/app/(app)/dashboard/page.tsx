import Link from "next/link";
import { Suspense } from "react";
import { connection } from "next/server";
import type { Metadata } from "next";
import { requirePageUser } from "@/lib/auth/session";
import { loadCatalog, type CaseSummary } from "@/lib/cases/catalog";
import { publicCaseId } from "@/lib/cases/public-id";
import { tagSchemas } from "@/lib/cases/taxonomy";
import { loadLearnArticles } from "@/lib/learn/load";
import { articleForWeakSkill, learnHref } from "@/lib/learn/match";
import { greetingForHour, istHour } from "@/profile/activity";
import { LIMITS, standing } from "@/profile/standing";
import { userActivity } from "@/profile/store";
import { userRecommendations } from "@/recommend/engine";
import {
  batchShortfall,
  buildCalendarWeeks,
  buildCaseTypeRows,
  buildSkillRows,
  buildStrengthCards,
  buildTrendCard,
  combinedStreakSummary,
  humanizeSlug,
  selectLastInterview,
  selectNextStepSkill,
  type BreakdownRow,
  type TrendCardData,
} from "./model";
import styles from "./dashboard.module.css";

export const metadata: Metadata = {
  title: "Dashboard",
};

type SkillTag = NonNullable<CaseSummary["skills"]>[number];

function skillTagFromMeasure(measureId: string): SkillTag | null {
  if (!measureId.startsWith("skill:")) return null;
  const parsed = tagSchemas.skills.element.safeParse(measureId.slice("skill:".length));
  return parsed.success ? parsed.data : null;
}

const WEEKDAY_LABELS = ["M", "T", "W", "T", "F", "S", "S"] as const;

const formatDate = (timestamp: number) =>
  new Date(timestamp).toLocaleDateString("en-IN", { dateStyle: "medium", timeZone: "Asia/Kolkata" });

function Sparkline({ card }: { card: TrendCardData }) {
  if (card.points.length === 0) {
    return <p className={styles.mutedNote}>No readings yet.</p>;
  }
  return (
    <svg
      className={styles.sparkline}
      viewBox="0 0 220 56"
      role="img"
      aria-label={`${card.label} trend across ${card.points.length} ${card.points.length === 1 ? "interview" : "interviews"}`}
    >
      {card.points.length > 1 && (
        <polyline className={styles.sparkLine} points={card.polyline} />
      )}
      {card.points.map((point, index) => (
        <circle
          key={`${point.href}-${index}`}
          className={index === card.points.length - 1 ? styles.sparkDotLatest : styles.sparkDot}
          cx={point.x}
          cy={point.y}
          r={index === card.points.length - 1 ? 3.5 : 2.5}
        />
      ))}
    </svg>
  );
}

function BreakdownList({
  rows,
  emptyText,
  firstColumnLabel,
}: {
  rows: BreakdownRow[];
  emptyText: string;
  firstColumnLabel: string;
}) {
  if (rows.length === 0) {
    return <p className={styles.mutedNote}>{emptyText}</p>;
  }
  return (
    <div className={styles.tableWrap}>
      <table className={styles.table}>
        <thead>
          <tr>
            <th scope="col">{firstColumnLabel}</th>
            <th scope="col" className={styles.numCol}>Solved</th>
            <th scope="col" className={styles.numCol}>Level</th>
            <th scope="col" className={styles.numCol}>Trend</th>
            <th scope="col" className={styles.numCol}>Standing</th>
          </tr>
        </thead>
        <tbody>
          {rows.map(row => (
            <tr key={row.id}>
              <th scope="row" className={styles.rowLabel}>{row.label}</th>
              <td className={styles.numCol}>{row.solved}</td>
              <td className={styles.numCol}>{row.levelText}</td>
              <td className={styles.numCol}>
                <span className={styles[`trend_${row.trendDirection}`]}>{row.trendText}</span>
              </td>
              <td className={styles.numCol}>
                {row.band !== null ? (
                  <span className={styles.bandBadge}>Top {row.band}%</span>
                ) : (
                  <span className={styles.mutedDash} aria-label="No batch band">—</span>
                )}
              </td>
            </tr>
          ))}
        </tbody>
      </table>
    </div>
  );
}

async function DashboardContent() {
  await connection();
  const user = await requirePageUser("/dashboard");
  const activity = await userActivity(user.id);
  const now = activity.now;
  const batchStanding = await standing(user.id, now);
  const rec = await userRecommendations(user.id);
  const articles = loadLearnArticles();

  const standingInterviews = batchStanding.trends.interviews;
  const completedCount = standingInterviews.length;
  const hasAnySessions = activity.history.length > 0 || completedCount > 0;
  const isNewStudent = !hasAnySessions;

  if (isNewStudent) {
    return (
      <div className={styles.page}>
        <header className={styles.header}>
          <div className={styles.greeting}>
            <span className={styles.eyebrow}>Case Prep</span>
            <h1>{greetingForHour(istHour(now), user.name)}</h1>
            <p className={styles.subtitle}>
              Start your first mock interview to build a real baseline across structure, maths, and synthesis.
            </p>
          </div>
          <div className={styles.actions}>
            <Link href={rec ? `/interviews/${publicCaseId(rec.next.id)}` : "/interviews"} className={styles.primaryBtn}>
              Start first interview →
            </Link>
            <Link href="/consulting" className={styles.secondaryBtn}>Consulting</Link>
            <Link href="/pm" className={styles.secondaryBtn}>PM</Link>
          </div>
        </header>

        {rec && (
          <section className={styles.heroCard} aria-labelledby="first-case-heading">
            <span className={styles.sectionLabel}>Recommended first case</span>
            <h2 id="first-case-heading">{rec.next.title}</h2>
            <p className={styles.bodyText}>{rec.reason}</p>
            <div className={styles.metaRow}>
              <span className={styles.tag}>{humanizeSlug(rec.next.case_type)}</span>
              <span className={styles.tag}>{humanizeSlug(rec.next.industry_group)}</span>
              {(rec.next.difficulty_est ?? rec.next.difficulty) && (
                <span className={styles.tag}>{humanizeSlug(rec.next.difficulty_est ?? rec.next.difficulty ?? "")}</span>
              )}
              {rec.next.est_minutes && <span className={styles.tag}>{rec.next.est_minutes} min</span>}
            </div>
            <div className={styles.actions}>
              <Link href={`/interviews/${publicCaseId(rec.next.id)}`} className={styles.primaryBtn}>
                Start this case →
              </Link>
              <Link href="/interviews" className={styles.secondaryBtn}>Browse all cases</Link>
              <Link href="/drill/denominator-a" className={styles.secondaryBtn}>Try 2-min drill</Link>
            </div>
          </section>
        )}

        <section className={styles.card} aria-labelledby="unlock-heading">
          <div className={styles.sectionHeader}>
            <div>
              <span className={styles.sectionLabel}>How your dashboard grows</span>
              <h2 id="unlock-heading">Every metric comes from your completed interviews</h2>
            </div>
          </div>
          <div className={styles.unlockGrid}>
            <div className={styles.unlockItem}>
              <span className={styles.unlockStep}>After 1 case</span>
              <h3>Report, good approach & streak</h3>
              <p>Review your interview score, compare your tree with a good approach, and start your 12-week practice streak.</p>
            </div>
            <div className={styles.unlockItem}>
              <span className={styles.unlockStep}>After {LIMITS.interviews} cases</span>
              <h3>Strengths, next steps & trends</h3>
              <p>See your strongest skill, up to three focused areas to work on, and trends for score, maths accuracy, and hints.</p>
            </div>
            <div className={styles.unlockItem}>
              <span className={styles.unlockStep}>With {LIMITS.students} classmates</span>
              <h3>Batch standing bands</h3>
              <p>Leading skills show Top 20%, 10%, 5% or 1% bands. Weak areas always stay private advice, never a rank.</p>
            </div>
          </div>
        </section>
      </div>
    );
  }

  const catalogById = new Map(loadCatalog().map(item => [item.id, item]));

  const strengthCards = buildStrengthCards(batchStanding);
  const caseTypeRows = buildCaseTypeRows(batchStanding);
  const skillRows = buildSkillRows(batchStanding);
  const shortfall = batchShortfall(batchStanding);
  const streakSummary = combinedStreakSummary(activity, batchStanding, now);
  const calendarWeeks = buildCalendarWeeks(streakSummary.activeDays, now);

  const solvedMeasure = batchStanding.measures.find(item => item.id === "cases-solved");
  const totalCasesSolved = solvedMeasure?.value !== null && solvedMeasure?.value !== undefined
    ? Math.round(solvedMeasure.value)
    : batchStanding.solvedByType.reduce((sum, item) => sum + item.solved, 0);
  const availablePct = Math.round(batchStanding.interviewable.share * 100);

  const lastInterview = selectLastInterview(batchStanding, activity, catalogById);
  const lastHref = lastInterview?.href ?? null;
  const lastTitle = lastInterview?.title ?? "Recent interview";
  const lastTimestamp = lastInterview?.timestamp ?? null;
  const lastCaseType = lastInterview?.caseType ?? null;
  const lastScoreText = lastInterview?.scoreText ?? null;

  const workOnSkill = batchStanding.workOn
    .map(item => skillTagFromMeasure(item.id))
    .find((skill): skill is SkillTag => skill !== null) ?? null;
  const weakestSkill = selectNextStepSkill(rec, workOnSkill);
  const studyGuide = weakestSkill
    ? articleForWeakSkill(weakestSkill, articles, {
        track: rec?.next.track,
        caseType: rec?.next.case_type,
      })
    : null;

  const trendCards: TrendCardData[] = [
    buildTrendCard(
      "overall",
      "Overall score",
      standingInterviews.map(item => ({ timestamp: item.timestamp, href: item.href, value: item.overall })),
      { direction: "higher", unit: "pts", scale: [0, 100], format: value => `${Math.round(value)}/100` },
    ),
    buildTrendCard(
      "maths",
      "Maths accuracy",
      standingInterviews.map(item => ({ timestamp: item.timestamp, href: item.href, value: item.mathsAccuracy })),
      { direction: "higher", unit: "pct", scale: [0, 1], format: value => `${Math.round(value * 100)}%` },
    ),
    buildTrendCard(
      "hints",
      "Hints used",
      standingInterviews.map(item => ({ timestamp: item.timestamp, href: item.href, value: item.hintsUsed })),
      { direction: "lower", unit: "count", scale: [0, 5], format: value => `${Number.isInteger(value) ? value : value.toFixed(1)}` },
    ),
  ];

  const remainingForStrengths = Math.max(0, LIMITS.interviews - completedCount);

  return (
    <div className={styles.page}>
      <header className={styles.header}>
        <div className={styles.greeting}>
          <span className={styles.eyebrow}>Case Prep</span>
          <h1>{greetingForHour(istHour(now), user.name)}</h1>
          <p className={styles.subtitle}>
            {completedCount > 0
              ? `${totalCasesSolved} unique ${totalCasesSolved === 1 ? "case" : "cases"} solved across ${completedCount} completed ${completedCount === 1 ? "interview" : "interviews"}.`
              : "Finish and open the report for your in-progress interview to unlock your metrics."}
          </p>
        </div>
        <div className={styles.actions}>
          <Link href={rec ? `/interviews/${publicCaseId(rec.next.id)}` : "/interviews"} className={styles.primaryBtn}>
            Start interview →
          </Link>
          <Link href="/analytics" className={styles.secondaryBtn}>Analytics</Link>
        </div>
      </header>

      {/* 1. What you're good at — large and first */}
      <section className={styles.heroCard} aria-labelledby="strengths-heading">
        <div className={styles.sectionHeader}>
          <div>
            <span className={styles.sectionLabel}>What you’re good at</span>
            <h2 id="strengths-heading">
              {strengthCards.length > 0
                ? strengthCards[0].personal
                  ? "Your leading strength"
                  : "Where you stand out"
                : "Building your strength profile"}
            </h2>
          </div>
          <Link href="/analytics" className={styles.inlineLink}>All metrics →</Link>
        </div>

        {strengthCards.length > 0 ? (
          <div className={styles.strengthGrid}>
            {strengthCards.map(item => (
              <article key={item.id} className={styles.strengthTile}>
                <div className={styles.strengthTop}>
                  {item.band !== null ? (
                    <span className={styles.bandBadge}>Top {item.band}%</span>
                  ) : (
                    <span className={styles.personalBadge}>Personal best</span>
                  )}
                </div>
                <h3 className={styles.strengthHeadline}>
                  {item.personal ? `${item.headline}: ${item.label}` : item.headline}
                </h3>
                {item.evidence && <p className={styles.strengthEvidence}>{item.evidence}</p>}
              </article>
            ))}
          </div>
        ) : (
          <p className={styles.bodyText}>
            Complete {remainingForStrengths} more {remainingForStrengths === 1 ? "graded interview" : "graded interviews"} ({LIMITS.interviews} total) to unlock your strengths and skill averages.
          </p>
        )}
      </section>

      {/* 2. Work on this — advice only, never a rank or comparison */}
      <section className={styles.card} aria-labelledby="work-on-heading">
        <div className={styles.sectionHeader}>
          <div>
            <span className={styles.sectionLabel}>Work on this</span>
            <h2 id="work-on-heading">Focused next steps</h2>
          </div>
        </div>

        {batchStanding.workOn.length > 0 ? (
          <ul className={styles.adviceList}>
            {batchStanding.workOn.map(item => {
              const skillKey = skillTagFromMeasure(item.id);
              const guide = skillKey ? articleForWeakSkill(skillKey, articles) : null;
              return (
                <li key={item.id} className={styles.adviceItem}>
                  <div className={styles.adviceBody}>
                    <h3>{item.label}</h3>
                    <p>{item.nextStep}</p>
                  </div>
                  {guide && (
                    <Link href={learnHref(guide)} className={styles.inlineLink}>
                      Guide →
                    </Link>
                  )}
                </li>
              );
            })}
          </ul>
        ) : (
          <p className={styles.mutedNote}>
            Complete {remainingForStrengths > 0 ? `${remainingForStrengths} more ${remainingForStrengths === 1 ? "interview" : "interviews"}` : "more scored skills"} to get tailored next steps here.
          </p>
        )}
      </section>

      {/* 3. Last interview + Cases solved */}
      <div className={styles.twoCol}>
        <section className={styles.card} aria-labelledby="last-interview-heading">
          <div className={styles.sectionHeader}>
            <div>
              <span className={styles.sectionLabel}>Last interview</span>
              <h2 id="last-interview-heading">{lastTitle}</h2>
            </div>
            {lastScoreText && <span className={styles.bigNumber}>{lastScoreText}</span>}
          </div>
          <p className={styles.mutedNote}>
            {[
              lastCaseType ? humanizeSlug(lastCaseType) : null,
              lastTimestamp ? formatDate(lastTimestamp) : null,
              !lastScoreText ? "Open the report to generate your score" : null,
            ].filter(Boolean).join(" · ")}
          </p>
          {lastHref && (
            <div className={styles.actions}>
              <Link href={lastHref} className={styles.secondaryBtn}>View report →</Link>
              <Link href={`${lastHref}#good-approach`} className={styles.secondaryBtn}>
                Good approach →
              </Link>
            </div>
          )}
        </section>

        <section className={styles.card} aria-labelledby="cases-solved-heading">
          <div className={styles.sectionHeader}>
            <div>
              <span className={styles.sectionLabel}>Cases solved</span>
              <h2 id="cases-solved-heading">
                {totalCasesSolved} {totalCasesSolved === 1 ? "case" : "cases"}
              </h2>
            </div>
            <span className={styles.shareStat}>{availablePct}% of library</span>
          </div>
          <div className={styles.progressTrack} role="progressbar" aria-valuenow={availablePct} aria-valuemin={0} aria-valuemax={100} aria-label="Share of available interviewable cases solved">
            <div className={styles.progressFill} style={{ width: `${Math.min(100, availablePct)}%` }} />
          </div>
          <p className={styles.mutedNote}>
            {batchStanding.interviewable.solved} of {batchStanding.interviewable.total} available interviewable cases solved.
          </p>
          {batchStanding.solvedByType.length > 0 && (
            <div className={styles.metaRow}>
              {batchStanding.solvedByType.map(item => (
                <span key={item.caseType} className={styles.tag}>
                  {humanizeSlug(item.caseType)} · {item.solved}
                </span>
              ))}
            </div>
          )}
        </section>
      </div>

      {/* 4. Streak & 12-week calendar */}
      <section className={styles.card} aria-labelledby="streak-heading">
        <div className={styles.sectionHeader}>
          <div>
            <span className={styles.sectionLabel}>Streak</span>
            <h2 id="streak-heading">Last 12 weeks</h2>
          </div>
          <div className={styles.streakNumbers}>
            <div className={styles.streakStat}>
              <span className={styles.streakVal}>{streakSummary.current}</span>
              <span className={styles.streakLbl}>Current {streakSummary.current === 1 ? "day" : "days"}</span>
            </div>
            <div className={styles.streakStat}>
              <span className={styles.streakVal}>{streakSummary.longest}</span>
              <span className={styles.streakLbl}>Longest {streakSummary.longest === 1 ? "day" : "days"}</span>
            </div>
          </div>
        </div>
        <div className={styles.calendarWrap}>
          <div className={styles.weekdayAxis} aria-hidden="true">
            {WEEKDAY_LABELS.map((label, idx) => (
              <span key={idx}>{label}</span>
            ))}
          </div>
          <div className={styles.calendarGrid} role="grid" aria-label="Completed case activity over the last 12 weeks">
            {calendarWeeks.map(week => (
              <div key={week.weekStart} className={styles.calendarCol} role="row">
                {week.days.map(day => (
                  <span
                    key={day.isoDate}
                    role="gridcell"
                    className={`${styles.calendarCell} ${day.active ? styles.calendarCellActive : ""} ${day.future ? styles.calendarCellFuture : ""}`}
                    title={day.future ? undefined : `${day.isoDate}: ${day.active ? "Completed a case" : "No completed case"}`}
                    aria-label={day.future ? undefined : `${day.isoDate}: ${day.active ? "Completed a case" : "No completed case"}`}
                  />
                ))}
              </div>
            ))}
          </div>
        </div>
        <p className={styles.mutedNote}>A day counts once you complete at least one case.</p>
      </section>

      {/* 5. What to do next — recommended case + weakest skill study guide */}
      {rec && (
        <section className={styles.card} aria-labelledby="next-heading">
          <div className={styles.sectionHeader}>
            <div>
              <span className={styles.sectionLabel}>What to do next</span>
              <h2 id="next-heading">{rec.next.title}</h2>
            </div>
            <Link href="/interviews" className={styles.inlineLink}>All cases →</Link>
          </div>
          <div className={styles.nextGrid}>
            <div className={styles.nextMain}>
              <p className={styles.bodyText}>{rec.reason}</p>
              <div className={styles.metaRow}>
                <span className={styles.tag}>{humanizeSlug(rec.next.case_type)}</span>
                <span className={styles.tag}>{humanizeSlug(rec.next.industry_group)}</span>
                {(rec.next.difficulty_est ?? rec.next.difficulty) && (
                  <span className={styles.tag}>{humanizeSlug(rec.next.difficulty_est ?? rec.next.difficulty ?? "")}</span>
                )}
                {rec.next.est_minutes && <span className={styles.tag}>{rec.next.est_minutes} min</span>}
              </div>
              <div className={styles.actions}>
                <Link href={`/interviews/${publicCaseId(rec.next.id)}`} className={styles.primaryBtn}>
                  Start recommended case →
                </Link>
              </div>
            </div>

            {weakestSkill && studyGuide && (
              <aside className={styles.guideBox} aria-label="Study guide for weakest skill">
                <span className={styles.sectionLabel}>Study guide · {humanizeSlug(weakestSkill)}</span>
                <h3>{studyGuide.title}</h3>
                <p className={styles.mutedNote}>{studyGuide.summary}</p>
                <div className={styles.actions}>
                  <Link href={learnHref(studyGuide)} className={styles.secondaryBtn}>
                    Read guide →
                  </Link>
                </div>
              </aside>
            )}
          </div>
        </section>
      )}

      {/* 6. Trends over time */}
      <section className={styles.card} aria-labelledby="trends-heading">
        <div className={styles.sectionHeader}>
          <div>
            <span className={styles.sectionLabel}>Trends over time</span>
            <h2 id="trends-heading">Across your completed interviews</h2>
          </div>
          <Link href="/analytics" className={styles.inlineLink}>Detailed charts in Analytics →</Link>
        </div>
        <div className={styles.trendsGrid}>
          {trendCards.map(card => (
            <article key={card.id} className={styles.trendTile}>
              <div className={styles.trendTop}>
                <span className={styles.trendLabel}>{card.label}</span>
                <span className={styles[`trend_${card.direction}`]}>{card.deltaText}</span>
              </div>
              <div className={styles.trendValue}>{card.latestText}</div>
              <Sparkline card={card} />
            </article>
          ))}
        </div>
      </section>

      {/* 7. By case type and by skill */}
      <section className={styles.card} aria-labelledby="breakdown-heading">
        <div className={styles.sectionHeader}>
          <div>
            <span className={styles.sectionLabel}>Breakdown</span>
            <h2 id="breakdown-heading">By case type and by skill</h2>
          </div>
          <Link href="/analytics" className={styles.inlineLink}>Full analytics →</Link>
        </div>

        {shortfall > 0 && (
          <p className={styles.batchNotice} role="status">
            Batch standing bands appear once {shortfall} more {shortfall === 1 ? "student has" : "students have"} enough completed cases ({LIMITS.students} needed).
          </p>
        )}

        <div className={styles.breakdownStack}>
          <div>
            <h3 className={styles.subHeading}>By case type</h3>
            <BreakdownList
              rows={caseTypeRows}
              firstColumnLabel="Case type"
              emptyText="Complete your first graded interview to see scores by case type."
            />
          </div>
          <div>
            <h3 className={styles.subHeading}>By skill</h3>
            <BreakdownList
              rows={skillRows}
              firstColumnLabel="Skill"
              emptyText="Complete more interviews to measure individual skills."
            />
          </div>
        </div>
      </section>
    </div>
  );
}

export default function DashboardPage() {
  return (
    <Suspense fallback={<section className={styles.card}><p className={styles.mutedNote}>Loading dashboard…</p></section>}>
      <DashboardContent />
    </Suspense>
  );
}
