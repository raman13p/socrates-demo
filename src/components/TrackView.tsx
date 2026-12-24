import Link from "next/link";
import { connection } from "next/server";
import { drillStatus } from "@/app/(app)/practice/status";
import { requirePageUser } from "@/lib/auth/session";
import { loadCatalog } from "@/lib/cases/catalog";
import { filterCases, startAction } from "@/lib/cases/filter";
import { publicCaseId } from "@/lib/cases/public-id";
import { loadLearnArticles } from "@/lib/learn/load";
import { articleForWeakSkill, learnHref } from "@/lib/learn/match";
import { userRecommendations } from "@/recommend/engine";
import type { Track } from "./track";
import styles from "./track-view.module.css";

interface TrackViewProps {
  track: Track;
  searchParams: Promise<Record<string, string | string[] | undefined>>;
}

function buildTrackUrl(base: string, params: { q?: string; caseType?: string; page?: number }) {
  const sp = new URLSearchParams();
  if (params.q) sp.set("q", params.q);
  if (params.caseType) sp.set("case_type", params.caseType);
  if (params.page && params.page > 1) sp.set("page", String(params.page));
  const qs = sp.toString();
  return qs ? `${base}?${qs}` : base;
}

export default async function TrackView({ track, searchParams }: TrackViewProps) {
  await connection();
  const base = track === "pm" ? "/pm" : "/consulting";
  const user = await requirePageUser(base);
  const rawParams = await searchParams;
  const catalog = loadCatalog();
  const trackCatalog = catalog.filter(item => item.track === track);

  const selectedCaseType = typeof rawParams.case_type === "string"
    ? rawParams.case_type
    : Array.isArray(rawParams.case_type)
      ? rawParams.case_type[0] ?? ""
      : "";

  // Sort interviewable cases ahead of prompt-only cases so actionable mocks appear first.
  const orderedCatalog = [...trackCatalog].sort((a, b) => {
    const aLive = startAction(a.id) ? 0 : 1;
    const bLive = startAction(b.id) ? 0 : 1;
    return aLive - bLive || a.id.localeCompare(b.id);
  });

  const filtered = filterCases(orderedCatalog, {
    q: rawParams.q,
    case_type: selectedCaseType || undefined,
    page: rawParams.page,
  });

  const interviewableCount = trackCatalog.filter(item => startAction(item.id) !== null).length;
  const caseTypeOptions = Array.from(new Set(trackCatalog.map(item => item.case_type))).sort();
  const rec = await userRecommendations(user.id, track);
  const focusGuide = rec?.focusSkills[0]
    ? articleForWeakSkill(rec.focusSkills[0], loadLearnArticles(), {
        track: rec.next.track,
        caseType: rec.next.case_type,
      })
    : null;
  const consultingDrillStatus = track === "consulting" ? await drillStatus(user.id) : null;

  const isPm = track === "pm";

  return (
    <div className={styles.page}>
      <section className={styles.hero}>
        <div className={styles.heroCopy}>
          <span className={styles.eyebrow}>
            {isPm ? "Track · Product Management" : "Track · Consulting"}
          </span>
          <h1>{isPm ? "Prepare for Product Management" : "Prepare for Consulting"}</h1>
          <p className={styles.subtitle}>
            {isPm
              ? `Browse ${trackCatalog.length} verified PM cases covering product design, metrics, strategy and guesstimates. Interactive AI PM mocks and drills are coming soon.`
              : `Practise profitability, market entry, pricing and strategy across ${trackCatalog.length} library cases, with ${interviewableCount} interactive AI interviews ready now.`}
          </p>
        </div>
        <div className={styles.actions}>
          {rec ? (
            <Link href={`/interviews/${publicCaseId(rec.next.id)}`} className="primary">
              Start next interview <span aria-hidden="true">→</span>
            </Link>
          ) : (
            <Link href="/interviews" className={styles.secondaryBtn}>
              Try Consulting mocks →
            </Link>
          )}
          <Link href={`/library?track=${track}`} className={styles.secondaryBtn}>
            Full library filters
          </Link>
        </div>
      </section>

      <div className={styles.split}>
        <section className={styles.panel} aria-labelledby="recommended-heading">
          <div className={styles.panelHeader}>
            <span className={styles.label}>Recommended next case</span>
            {!rec && <span className={styles.comingBadge}>Coming soon</span>}
          </div>
          {rec ? (
            <>
              <h2 id="recommended-heading">{rec.next.title}</h2>
              <p className={styles.subtitle}>{rec.reason}</p>
              <div className={styles.tags}>
                <span className={styles.tag}>{rec.next.case_type.replaceAll("-", " ")}</span>
                <span className={styles.tag}>{rec.next.industry_group.replaceAll("-", " ")}</span>
                {(rec.next.difficulty_est ?? rec.next.difficulty) && (
                  <span className={styles.tag}>{rec.next.difficulty_est ?? rec.next.difficulty}</span>
                )}
              </div>
              <div className={styles.actions}>
                <Link href={`/interviews/${publicCaseId(rec.next.id)}`} className="primary">
                  Start interview <span aria-hidden="true">→</span>
                </Link>
                {focusGuide && (
                  <Link href={learnHref(focusGuide)} className={styles.secondaryBtn}>
                    Brush up: {focusGuide.title} →
                  </Link>
                )}
              </div>
              {rec.alternatives.length > 0 && (
                <div className={styles.altLinks}>
                  <span className={styles.label}>Also consider</span>
                  {rec.alternatives.map(alt => (
                    <Link key={publicCaseId(alt.id)} href={`/interviews/${publicCaseId(alt.id)}`}>
                      {alt.title} →
                    </Link>
                  ))}
                </div>
              )}
            </>
          ) : (
            <>
              <h2 id="recommended-heading">PM AI mock interviews</h2>
              <p className={styles.subtitle}>
                Interactive voice and text PM interviews with structured product-sense and metrics rubrics are coming soon.
                In the meantime, review prompts from the {trackCatalog.length} PM cases below or practise estimation in Consulting.
              </p>
              <div className={styles.actions}>
                <Link href="/library?track=pm" className={styles.secondaryBtn}>
                  Explore PM prompts →
                </Link>
              </div>
            </>
          )}
        </section>

        <section className={styles.panel} aria-labelledby="drills-heading">
          <div className={styles.panelHeader}>
            <span className={styles.label}>Focused skill drills</span>
            {consultingDrillStatus ? (
              <span className="status">{consultingDrillStatus}</span>
            ) : (
              <span className={styles.comingBadge}>Coming soon</span>
            )}
          </div>
          {!isPm ? (
            <>
              <h2 id="drills-heading">Meal delivery · Profitability denominator</h2>
              <p className={styles.subtitle}>
                Two-minute drill focused on unit economics and avoiding denominator traps. Answer, receive one targeted correction, and rewrite.
              </p>
              <div className={styles.tags}>
                <span className={styles.tag}>profitability</span>
                <span className={styles.tag}>about 2 min</span>
                <span className={styles.tag}>rewrite loop</span>
              </div>
              <div className={styles.actions}>
                <Link href="/drill/denominator-a" className="primary">
                  Start drill <span aria-hidden="true">→</span>
                </Link>
                <Link href="/practice" className={styles.secondaryBtn}>All drills</Link>
              </div>
            </>
          ) : (
            <>
              <h2 id="drills-heading">PM skill drills</h2>
              <p className={styles.subtitle}>
                Short 2-minute drills for North Star metrics, root-cause funnels, and feature prioritisation are being prepared for the PM track.
              </p>
              <div className={styles.tags}>
                <span className={styles.tag}>product-metrics</span>
                <span className={styles.tag}>product-sense</span>
                <span className={styles.tag}>root-cause</span>
              </div>
            </>
          )}
        </section>
      </div>

      <section className={styles.panel} aria-labelledby="track-cases-heading">
        <div className={styles.panelHeader}>
          <div>
            <span className={styles.label}>{isPm ? "PM case library" : "Consulting case library"}</span>
            <h2 id="track-cases-heading" style={{ marginTop: "0.2rem" }}>
              {filtered.total} {filtered.total === 1 ? "case" : "cases"}
              {selectedCaseType ? ` · ${selectedCaseType.replaceAll("-", " ")}` : ""}
            </h2>
          </div>
          {(filtered.q || selectedCaseType) && (
            <Link href={base} className={styles.secondaryBtn}>Clear filters</Link>
          )}
        </div>

        <form action={base} className={styles.searchBar}>
          {selectedCaseType && <input type="hidden" name="case_type" value={selectedCaseType} />}
          <input
            type="search"
            name="q"
            defaultValue={filtered.q}
            className={styles.searchInput}
            aria-label={`Search ${isPm ? "PM" : "Consulting"} cases`}
            placeholder={`Search ${isPm ? "PM" : "Consulting"} cases by title, industry or skill…`}
          />
          <button type="submit" className="primary">Search</button>
        </form>

        <div className={styles.chips} role="navigation" aria-label="Filter by case type">
          <Link
            href={buildTrackUrl(base, { q: filtered.q })}
            className={`${styles.chip} ${!selectedCaseType ? styles.chipActive : ""}`}
          >
            All ({trackCatalog.length})
          </Link>
          {caseTypeOptions.slice(0, 10).map(type => (
            <Link
              key={type}
              href={buildTrackUrl(base, { q: filtered.q, caseType: type })}
              className={`${styles.chip} ${selectedCaseType === type ? styles.chipActive : ""}`}
            >
              {type.replaceAll("-", " ")}
            </Link>
          ))}
        </div>

        {filtered.total === 0 ? (
          <p className={styles.subtitle}>No cases matched your search. Try clearing a filter.</p>
        ) : (
          <div className={styles.caseGrid}>
            {filtered.items.map(item => {
              const action = startAction(item.id);
              return (
                <article key={publicCaseId(item.id)} className={styles.caseCard}>
                  <span className={styles.caseMeta}>
                    {item.case_type.replaceAll("-", " ")} · {item.industry_group.replaceAll("-", " ")}
                  </span>
                  <h3>
                    <Link href={`/library/${publicCaseId(item.id)}`}>{item.title}</Link>
                  </h3>
                  <span className={styles.caseMeta}>
                    {[item.difficulty_est ?? item.difficulty, item.est_minutes && `${item.est_minutes} min`]
                      .filter(Boolean)
                      .join(" · ") || "Prompt available"}
                  </span>
                  {item.skills && item.skills.length > 0 && (
                    <div className={styles.tags}>
                      {item.skills.slice(0, 3).map(skill => (
                        <span key={skill} className={styles.tag}>{skill.replaceAll("-", " ")}</span>
                      ))}
                    </div>
                  )}
                  <footer className={styles.caseFooter}>
                    {action ? (
                      <Link href={action.href} className="primary">{action.label}</Link>
                    ) : (
                      <Link href={`/library/${publicCaseId(item.id)}`} className={styles.secondaryBtn}>Read prompt</Link>
                    )}
                    {!action && <small>AI mock coming soon</small>}
                  </footer>
                </article>
              );
            })}
          </div>
        )}

        {filtered.pages > 1 && (
          <div className={styles.pagination}>
            <span>Page {filtered.page} of {filtered.pages}</span>
            <div className={styles.actions}>
              {filtered.page > 1 && (
                <Link
                  href={buildTrackUrl(base, { q: filtered.q, caseType: selectedCaseType, page: filtered.page - 1 })}
                  className={styles.secondaryBtn}
                >
                  ← Previous
                </Link>
              )}
              {filtered.page < filtered.pages && (
                <Link
                  href={buildTrackUrl(base, { q: filtered.q, caseType: selectedCaseType, page: filtered.page + 1 })}
                  className={styles.secondaryBtn}
                >
                  Next →
                </Link>
              )}
            </div>
          </div>
        )}
      </section>
    </div>
  );
}
