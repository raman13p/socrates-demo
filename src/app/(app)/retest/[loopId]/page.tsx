import { Suspense } from "react";
import Link from "next/link";
import { notFound } from "next/navigation";
import { z } from "zod";
import { cases } from "@/app/interviews/cases";
import { advice, ReportUnavailableError } from "@/interview/report";
import { reportOnce } from "@/interview/report-once";
import { DamagedInterviewError, history } from "@/interview/store";
import { requirePageUser } from "@/lib/auth/session";
import { forStudent, SpendLimitError } from "@/lib/llm/budget";
import { publicCaseId } from "@/lib/cases/public-id";
import { loadCatalog } from "@/lib/cases/catalog";
import { loadLearnArticles } from "@/lib/learn/load";
import { articleForReportDimension, learnHref } from "@/lib/learn/match";
import { EXERCISES, type Grade } from "@/retest/loop";
import { chooseRetestCase } from "@/retest/service";
import { finishLoop, readLoop, retestSession } from "@/retest/store";
import { beginRetest, retryFeedback } from "../actions";
import { outcomeLabel } from "../labels";
import OpenRetest from "./OpenRetest";
import ExerciseForm from "./ExerciseForm";

export const metadata = { title: "Fix and retest · Socrates" };

const title = (caseId: string) => cases[caseId]?.[0] ?? "Case";

function Quote({ label, grade, href }: { label: string; grade: Grade | null; href: string }) {
  return <div style={{ borderTop: "1px solid var(--line)", paddingBlock: "var(--sm)" }}>
    <strong>{label} · {grade ? `${grade.level}/4` : "Not shown"}</strong>
    {grade && <p><Link href={`${href}#answer-${grade.turn}`}>Answer {grade.turn}</Link> “{grade.quote}”</p>}
  </div>;
}

async function RetestContent({ params, searchParams }: PageProps<"/retest/[loopId]">) {
  const { loopId } = await params;
  const user = await requirePageUser(`/retest/${loopId}`);
  if (!z.uuid().safeParse(loopId).success) notFound();
  let loop = await readLoop(user.id, loopId);
  if (!loop) notFound();
  const { skill, exercise } = loop;
  const sourceHref = `/interviews/${publicCaseId(loop.caseId)}/report/${loop.sessionId}`;
  const caseEntry = loadCatalog().find(row => row.id === loop?.caseId);
  const guide = articleForReportDimension(skill, loadLearnArticles(),
    { track: caseEntry?.track, caseType: caseEntry?.case_type });

  let session: Awaited<ReturnType<typeof retestSession>> | DamagedInterviewError;
  try {
    session = await retestSession(user.id, loop);
  } catch (error) {
    if (!(error instanceof DamagedInterviewError)) throw error;
    session = error;
  }
  if (session instanceof Error) return <p>{session.message}</p>;
  if (session?.done && loop.retest && !loop.result) {
    const { caseId } = loop.retest;
    const after = await forStudent(user.id, () => reportOnce(user.id, caseId, session.sessionId))
      .catch((error: unknown) => {
        if (error instanceof SpendLimitError || error instanceof DamagedInterviewError || error instanceof ReportUnavailableError) {
          return error;
        }
        throw error;
      });
    if (after instanceof Error) return <p>{after.message}</p>;
    // Practice mode's grades are placeholders and an interview ended early isn't scored,
    // so neither can show an improvement.
    loop = await finishLoop(user.id, loop.id, after && after.stats.completed && !after.offline ? after.grades[skill] : null);
  }
  const nextCase = exercise && !loop.retest ? await chooseRetestCase(user.id, loop) : null;
  const failed = Boolean(exercise && !exercise.feedback);

  const resumed = session !== null && (await history(user.id, session.sessionId)).length > 1;

  // Until the retest ends, show nothing that says which skill it is checking.
  if (loop.retest && !loop.result) {
    if ((await searchParams).open === "1") {
      return <OpenRetest userId={user.id} loopId={loop.id} />;
    }
    return <div style={{ display: "grid", gap: "var(--lg)", overflowWrap: "anywhere", minWidth: 0 }}>
      <header>
        <small>Fix and retest</small>
        <h1>Your retest: {title(loop.retest.caseId)}</h1>
        <p>Treat it like any other interview. It opens in a new tab: when it ends, come back to this tab and
          reload to see how you did. The retest’s report also links here.</p>
      </header>
      <p><Link className="primary" href={`/retest/${loopId}?open=1`} target="_blank">
        {resumed ? "Resume retest" : "Start retest"}</Link></p>
    </div>;
  }

  return <div style={{ display: "grid", gap: "var(--lg)", overflowWrap: "anywhere", minWidth: 0 }}>
    <header>
      <small>Fix and retest · <Link href={sourceHref}>{title(loop.caseId)}</Link></small>
      <h1>Fix this: {skill}</h1>
      <p>{advice[skill]}</p>
    </header>

    <section className="progress" style={{ background: "var(--panel)" }}>
      <h2>1 · Practise</h2>
      <Quote label="Your earlier answer" grade={loop.before} href={sourceHref} />
      {guide && <p>Study guide · <Link href={learnHref(guide)}>{guide.title} →</Link></p>}
      <p><strong>Exercise</strong> · {EXERCISES[skill]} Write it, or answer by voice.</p>
      {!exercise && <ExerciseForm loopId={loop.id} />}
      {exercise && <>
        <p style={{ whiteSpace: "pre-wrap" }}>{exercise.answer}</p>
        {exercise.feedback && <div>
          <strong>Feedback · {exercise.feedback.verdict.replaceAll("_", " ")}</strong>
          {exercise.feedback.quote && <p>“{exercise.feedback.quote}”</p>}
          <p>{exercise.feedback.why_it_matters}</p>
          <p>Next · {exercise.feedback.one_action}</p>
        </div>}
        {failed && <form action={retryFeedback.bind(null, loop.id)}>
          <p>Feedback is unavailable right now. Your answer is saved.</p>
          <button type="submit">Try feedback again</button>
        </form>}
      </>}
    </section>

    <section className="progress">
      <h2>2 · Retest</h2>
      {!exercise && <p>Do the exercise first. Then you will try a different case that needs the same skill.</p>}
      {exercise && !loop.retest && (nextCase
        ? <form action={beginRetest.bind(null, loop.id)}>
          <p>Next you will do a full interview on a case you haven’t tried. Treat it like any other interview.</p>
          <button type="submit">Retest</button>
        </form>
        : <p>No case you haven’t tried needs this skill yet. Check back when new cases are added.</p>)}
      {loop.result && loop.retest?.sessionId && <>
        <p><strong>{skill} · {outcomeLabel[loop.result.outcome]}</strong></p>
        {loop.result.outcome === "insufficient" &&
          <p>The retest didn’t give enough evidence of this skill to compare. Try another case to check it.</p>}
        <Quote label="Before" grade={loop.before} href={sourceHref} />
        <Quote label="After" grade={loop.result.after}
          href={`/interviews/${publicCaseId(loop.retest.caseId)}/report/${loop.retest.sessionId}`} />
        <p><Link href={`/interviews/${publicCaseId(loop.retest.caseId)}/report/${loop.retest.sessionId}`}>Full retest report →</Link></p>
      </>}
    </section>
  </div>;
}

export default function RetestPage(props: PageProps<"/retest/[loopId]">) {
  return (
    <Suspense fallback={<p>Loading…</p>}>
      <RetestContent {...props} />
    </Suspense>
  );
}
