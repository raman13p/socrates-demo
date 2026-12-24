import { Suspense } from "react";
import { connection } from "next/server";
import { z } from "zod";
import { requirePageUser } from "@/lib/auth/session";
import { loadCatalog } from "@/lib/cases/catalog";
import { searchCases } from "@/lib/cases/filter";
import { publicCaseId } from "@/lib/cases/public-id";
import { loadLearnArticles } from "@/lib/learn/load";
import { articleForWeakSkill, learnHref } from "@/lib/learn/match";
import { userRecommendations } from "@/recommend/engine";
import Link from "next/link";
import { CASES_NOTE } from "@/lib/demo";
import { cases } from "@/app/interviews/cases";
import styles from "@/app/interviews/interview.module.css";

export const metadata = { title: "Interviews · Socrates" };

export default function Interviews({ searchParams }: PageProps<"/interviews">) {
  return <>
    <h1>Interviews</h1>
    <p className="status">{CASES_NOTE}</p>
    <p>Work through a case with an AI interviewer. Speak or type your answers.</p>
    <Suspense fallback={null}><NextCase /></Suspense>
    <h2>All interviews</h2>
    <Suspense fallback={<p>Loading cases…</p>}><AllCases searchParams={searchParams} /></Suspense>
  </>;
}

async function AllCases({ searchParams }: Pick<PageProps<"/interviews">, "searchParams">) {
  const q = z.string().trim().catch("").parse((await searchParams).q);
  const found = searchCases(loadCatalog().filter(row => Object.hasOwn(cases, row.id)), q);
  return <>
    <form action="/interviews" className={styles.search} key={q}>
      <input type="search" name="q" defaultValue={q} aria-label="Search by title, industry or skill"
        placeholder="Search by title, industry or skill" />
      <button className="primary">Search</button>
    </form>
    <p role="status">
      {found.length} {found.length === 1 ? "case" : "cases"}
      {q && <> for “{q}” · <Link href="/interviews">Show all</Link></>}
    </p>
    {found.map(row => {
      const id = publicCaseId(row.id);
      return <Link key={id} className={styles.choice} href={`/interviews/${id}`}>
        <div>
          <small>{[row.case_type.replaceAll("-", " "), row.industry, "About 25 minutes"].filter(Boolean).join(" · ")}</small>
          <h2>{row.title}</h2>
        </div>
        <span aria-hidden>→</span>
      </Link>;
    })}
  </>;
}

async function NextCase() {
  await connection();
  const user = await requirePageUser("/interviews");
  const result = await userRecommendations(user.id);
  if (!result) return null;
  const focusGuide = result.focusSkills[0]
    ? articleForWeakSkill(result.focusSkills[0], loadLearnArticles(), {
        track: result.next.track,
        caseType: result.next.case_type,
      })
    : null;
  return <section className="progress">
    <h2>Recommended</h2>
    <p>{result.reason}</p>
    {focusGuide && (
      <p>
        Brush up first · <Link href={learnHref(focusGuide)}>{focusGuide.title} →</Link>
      </p>
    )}
    <ol>
      {[result.next, ...result.alternatives].map(row =>
        <li key={publicCaseId(row.id)}><Link href={`/interviews/${publicCaseId(row.id)}`}>{row.title} →</Link></li>)}
    </ol>
  </section>;
}
