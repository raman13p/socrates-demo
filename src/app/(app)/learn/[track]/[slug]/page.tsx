import Link from "next/link";
import { Fragment, Suspense } from "react";
import type { Metadata } from "next";
import { notFound } from "next/navigation";
import { loadCatalog } from "@/lib/cases/catalog";
import { startAction } from "@/lib/cases/filter";
import { publicCaseId } from "@/lib/cases/public-id";
import {
  CATEGORY_SINGULAR,
  TRACK_LABELS,
  loadLearnArticle,
  loadLearnArticles,
} from "@/lib/learn/load";
import { parseMarkdown, type InlineToken, type MarkdownBlock } from "@/lib/learn/markdown";
import { learnHref, matchCasesForArticle, matchRelatedArticles } from "@/lib/learn/match";
import styles from "../../learn.module.css";

export const metadata: Metadata = {
  title: "Learn",
};

function renderInline(tokens: InlineToken[]) {
  return tokens.map((token, index) => {
    switch (token.type) {
      case "strong":
        return <strong key={index}>{token.value}</strong>;
      case "em":
        return <em key={index}>{token.value}</em>;
      case "code":
        return <code key={index}>{token.value}</code>;
      default:
        return <Fragment key={index}>{token.value}</Fragment>;
    }
  });
}

function renderBlock(block: MarkdownBlock, index: number) {
  switch (block.type) {
    case "heading":
      if (block.level === 2) return <h2 key={index}>{renderInline(block.content)}</h2>;
      if (block.level === 3) return <h3 key={index}>{renderInline(block.content)}</h3>;
      return <h4 key={index}>{renderInline(block.content)}</h4>;
    case "paragraph":
      return <p key={index}>{renderInline(block.content)}</p>;
    case "unordered-list":
      return (
        <ul key={index}>
          {block.items.map((item, i) => (
            <li key={i}>{renderInline(item)}</li>
          ))}
        </ul>
      );
    case "ordered-list":
      return (
        <ol key={index}>
          {block.items.map((item, i) => (
            <li key={i}>{renderInline(item)}</li>
          ))}
        </ol>
      );
    case "blockquote":
      return <blockquote key={index}>{renderInline(block.content)}</blockquote>;
  }
}

async function ArticleContent({
  params,
}: Pick<PageProps<"/learn/[track]/[slug]">, "params">) {
  const { track, slug } = await params;
  const article = loadLearnArticle(track, slug);
  if (!article) notFound();

  const blocks = parseMarkdown(article.body);
  const catalog = loadCatalog();
  const practiceCases = matchCasesForArticle(article, catalog, {
    isInteractive: id => startAction(id) !== null,
    limit: 6,
  });
  const relatedArticles = matchRelatedArticles(article, loadLearnArticles(), 4);
  const primaryCaseType = article.related_case_types[0];

  return (
    <article className={styles.page}>
      <Link href={`/learn?track=${article.track}`} className={styles.breadcrumb}>
        ← Back to Learn · {TRACK_LABELS[article.track]}
      </Link>

      <header className={styles.articleHeader}>
        <div className={styles.badges}>
          <span className={styles.eyebrow}>{TRACK_LABELS[article.track]}</span>
          <span className={styles.categoryBadge}>{CATEGORY_SINGULAR[article.category]}</span>
        </div>
        <h1>{article.title}</h1>
        <div className={styles.tags} aria-label="Skills and frameworks">
          {article.tags.map(tag => (
            <span key={tag} className={styles.matchPill}>
              {tag.replaceAll("-", " ")}
            </span>
          ))}
          {article.related_case_types.map(type => (
            <span key={type} className={styles.tag}>
              {type.replaceAll("-", " ")}
            </span>
          ))}
        </div>
        <p className={styles.sourceNote}>Source: {article.source}</p>
      </header>

      <section className={styles.panel} aria-label="Guide content">
        <div className={styles.prose}>
          {blocks.map((block, index) => renderBlock(block, index))}
        </div>
      </section>

      <section className={styles.panel} aria-labelledby="practise-this-heading">
        <div className={styles.panelHeader}>
          <div>
            <span className={styles.label}>Apply what you learned</span>
            <h2 id="practise-this-heading" style={{ marginTop: "0.2rem" }}>
              Practise this
            </h2>
          </div>
          <Link
            href={`/library?track=${article.track}&case_type=${primaryCaseType}`}
            className={styles.secondaryBtn}
          >
            More matching cases →
          </Link>
        </div>

        {practiceCases.length === 0 ? (
          <p className={styles.subtitle}>
            No tagged cases match these skills yet. Browse the{" "}
            <Link href={`/library?track=${article.track}`}>case library</Link> to pick a prompt.
          </p>
        ) : (
          <div className={styles.grid}>
            {practiceCases.map(({ item, matchedOn }) => {
              const action = startAction(item.id);
              return (
                <article key={publicCaseId(item.id)} className={styles.card}>
                  <span className={styles.caseMeta}>
                    {item.case_type.replaceAll("-", " ")} · {item.industry_group.replaceAll("-", " ")}
                  </span>
                  <h3 className={styles.cardTitle}>
                    <Link href={`/library/${publicCaseId(item.id)}`}>{item.title}</Link>
                  </h3>
                  <span className={styles.caseMeta}>
                    {[item.difficulty_est ?? item.difficulty, item.est_minutes && `${item.est_minutes} min`]
                      .filter(Boolean)
                      .join(" · ") || "Prompt available"}
                  </span>
                  <div className={styles.tags}>
                    {matchedOn.slice(0, 3).map(tag => (
                      <span key={tag} className={styles.matchPill}>
                        {tag.replaceAll("-", " ")}
                      </span>
                    ))}
                  </div>
                  <footer className={styles.cardFooter}>
                    {action ? (
                      <Link href={action.href} className="primary">
                        {action.label} <span aria-hidden="true">→</span>
                      </Link>
                    ) : (
                      <Link href={`/library/${publicCaseId(item.id)}`} className={styles.secondaryBtn}>
                        Read prompt →
                      </Link>
                    )}
                  </footer>
                </article>
              );
            })}
          </div>
        )}
      </section>

      {relatedArticles.length > 0 && (
        <section className={styles.panel} aria-labelledby="related-articles-heading">
          <div className={styles.panelHeader}>
            <div>
              <span className={styles.label}>Keep reading</span>
              <h2 id="related-articles-heading" style={{ marginTop: "0.2rem" }}>
                Related articles
              </h2>
            </div>
            <Link href={`/learn?track=${article.track}`} className={styles.secondaryBtn}>
              All {TRACK_LABELS[article.track]} guides →
            </Link>
          </div>
          <div className={styles.grid}>
            {relatedArticles.map(rel => (
              <article key={`${rel.track}/${rel.slug}`} className={styles.card}>
                <div className={styles.cardTop}>
                  <span className={styles.categoryBadge}>{CATEGORY_SINGULAR[rel.category]}</span>
                  <span className={styles.caseMeta}>{TRACK_LABELS[rel.track]}</span>
                </div>
                <h3 className={styles.cardTitle}>
                  <Link href={learnHref(rel)}>{rel.title}</Link>
                </h3>
                <p className={styles.summary}>{rel.summary}</p>
                <footer className={styles.cardFooter}>
                  <Link href={learnHref(rel)}>
                    Read guide <span aria-hidden="true">→</span>
                  </Link>
                </footer>
              </article>
            ))}
          </div>
        </section>
      )}
    </article>
  );
}

export default function LearnArticlePage({ params }: PageProps<"/learn/[track]/[slug]">) {
  return (
    <Suspense fallback={<section className="progress"><p>Loading guide…</p></section>}>
      <ArticleContent params={params} />
    </Suspense>
  );
}
