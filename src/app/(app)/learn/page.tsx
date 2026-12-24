import Link from "next/link";
import { Suspense } from "react";
import type { Metadata } from "next";
import {
  CATEGORY_LABELS,
  CATEGORY_SINGULAR,
  LEARN_CATEGORIES,
  LEARN_TRACKS,
  TRACK_LABELS,
  loadLearnArticles,
  type LearnCategory,
  type LearnTrack,
} from "@/lib/learn/load";
import { filterLearnArticles, learnHref } from "@/lib/learn/match";
import styles from "./learn.module.css";

export const metadata: Metadata = {
  title: "Learn",
};

function buildLearnUrl(params: { track: LearnTrack; category?: LearnCategory | ""; q?: string }) {
  const sp = new URLSearchParams();
  sp.set("track", params.track);
  if (params.category) sp.set("category", params.category);
  if (params.q) sp.set("q", params.q);
  return `/learn?${sp.toString()}`;
}

async function LearnCatalog({
  searchParams,
}: Pick<PageProps<"/learn">, "searchParams">) {
  const rawParams = await searchParams;
  const allArticles = loadLearnArticles();
  const {
    track,
    category,
    q,
    items,
    totalInTrack,
    trackCounts,
    categoryCounts,
    otherTrack,
    otherTrackMatches,
  } = filterLearnArticles(allArticles, rawParams);

  const visibleCategories = LEARN_CATEGORIES.filter(
    cat => categoryCounts[cat] > 0 || category === cat,
  );

  return (
    <div className={styles.page}>
      <section className={styles.hero}>
        <div className={styles.heroCopy}>
          <span className={styles.eyebrow}>Learn · Concepts & Frameworks</span>
          <h1>Case interview guides &amp; frameworks</h1>
          <p className={styles.subtitle}>
            {allArticles.length} bite-sized lessons across Consulting and Product Management —
            each with steps, worked mini examples, and matching practice cases.
          </p>
        </div>
        <div className={styles.actions}>
          <Link href="/interviews" className="primary">
            Start an interview <span aria-hidden="true">→</span>
          </Link>
        </div>
      </section>

      <section className={styles.panel} aria-label="Browse learning guides">
        <div className={styles.controls}>
          <nav className={styles.tabs} aria-label="Learn tracks">
            {LEARN_TRACKS.map(option => {
              const active = option === track;
              return (
                <Link
                  key={option}
                  href={buildLearnUrl({ track: option, q })}
                  aria-current={active ? "page" : undefined}
                  className={`${styles.tab} ${active ? styles.tabActive : ""}`}
                >
                  <span>{TRACK_LABELS[option]}</span>
                  <span className={styles.tabCount}>{trackCounts[option]}</span>
                </Link>
              );
            })}
          </nav>

          <form action="/learn" className={styles.searchBar} key={`${track}:${category}:${q}`}>
            <input type="hidden" name="track" value={track} />
            {category && <input type="hidden" name="category" value={category} />}
            <input
              type="search"
              name="q"
              defaultValue={q}
              className={styles.searchInput}
              aria-label={`Search ${TRACK_LABELS[track]} guides`}
              placeholder={`Search ${TRACK_LABELS[track]} frameworks, concepts or tags…`}
            />
            <button type="submit" className="primary">Search</button>
            {(q || category) && (
              <Link href={buildLearnUrl({ track })} className={styles.secondaryBtn}>
                Clear
              </Link>
            )}
          </form>

          <nav className={styles.chips} aria-label="Filter by category">
            <Link
              href={buildLearnUrl({ track, q })}
              aria-current={!category ? "page" : undefined}
              className={`${styles.chip} ${!category ? styles.chipActive : ""}`}
            >
              <span>All</span>
              <span>({totalInTrack})</span>
            </Link>
            {visibleCategories.map(cat => {
              const active = category === cat;
              return (
                <Link
                  key={cat}
                  href={buildLearnUrl({ track, category: cat, q })}
                  aria-current={active ? "page" : undefined}
                  className={`${styles.chip} ${active ? styles.chipActive : ""}`}
                >
                  <span>{CATEGORY_LABELS[cat]}</span>
                  <span>({categoryCounts[cat]})</span>
                </Link>
              );
            })}
          </nav>
        </div>

        <div className={styles.panelHeader}>
          <span className={styles.label}>
            Showing {items.length} {items.length === 1 ? "guide" : "guides"} in {TRACK_LABELS[track]}
            {category ? ` · ${CATEGORY_LABELS[category]}` : ""}
            {q ? ` · “${q}”` : ""}
          </span>
        </div>

        {items.length === 0 ? (
          <div className={styles.empty}>
            <p className={styles.subtitle}>
              No {TRACK_LABELS[track]} guides matched your current filters.
            </p>
            <div className={styles.actions}>
              <Link href={buildLearnUrl({ track })} className={styles.secondaryBtn}>
                Show all {TRACK_LABELS[track]} guides
              </Link>
              {otherTrackMatches > 0 && (
                <Link href={buildLearnUrl({ track: otherTrack, q })} className="primary">
                  View {otherTrackMatches} {otherTrackMatches === 1 ? "match" : "matches"} in {TRACK_LABELS[otherTrack]} →
                </Link>
              )}
            </div>
          </div>
        ) : (
          <div className={styles.grid}>
            {items.map(article => (
              <article key={`${article.track}/${article.slug}`} className={styles.card}>
                <div className={styles.cardTop}>
                  <span className={styles.categoryBadge}>
                    {CATEGORY_SINGULAR[article.category]}
                  </span>
                </div>
                <h2 className={styles.cardTitle}>
                  <Link href={learnHref(article)}>{article.title}</Link>
                </h2>
                <p className={styles.summary}>{article.summary}</p>
                <div className={styles.tags}>
                  {article.tags.slice(0, 3).map(tag => (
                    <span key={tag} className={styles.tag}>
                      {tag.replaceAll("-", " ")}
                    </span>
                  ))}
                </div>
                <footer className={styles.cardFooter}>
                  <Link href={learnHref(article)}>
                    Read guide <span aria-hidden="true">→</span>
                  </Link>
                </footer>
              </article>
            ))}
          </div>
        )}
      </section>
    </div>
  );
}

export default function LearnPage({ searchParams }: PageProps<"/learn">) {
  return (
    <Suspense fallback={<section className="progress"><p>Loading Learn guides…</p></section>}>
      <LearnCatalog searchParams={searchParams} />
    </Suspense>
  );
}
