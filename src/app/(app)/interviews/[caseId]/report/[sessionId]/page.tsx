import Link from "next/link";
import { notFound } from "next/navigation";
import { cases } from "@/app/interviews/cases";
import { pilot } from "@/interview/plan";
import { advice, ReportUnavailableError } from "@/interview/report";
import { reportOnce } from "@/interview/report-once";
import { DamagedInterviewError } from "@/interview/store";
import { requirePageUser } from "@/lib/auth/session";
import { loadCatalog } from "@/lib/cases/catalog";
import { caseIdFrom } from "@/lib/cases/public-id";
import { forStudent, SpendLimitError } from "@/lib/llm/budget";
import { loadLearnArticles } from "@/lib/learn/load";
import {
  REPORT_DIMENSIONS,
  articleForReportDimension,
  learnHref,
} from "@/lib/learn/match";
import GoodApproach from "./GoodApproach";
import FixThis from "@/app/(app)/retest/FixThis";
import Retry from "./Retry";

export const instant = false;
export const metadata = { title: "Interview report · Socrates" };

const seconds = (ms: number) => (ms / 1000).toFixed(1) + "s";

// Answer number 0 stands for the student's whiteboard.
function Source({ turn }: { turn: number }) {
  return <a href={`#answer-${turn}`}>{turn ? `Answer ${turn}` : "Whiteboard"}</a>;
}

export default async function Report({ params }: { params: Promise<{ caseId: string; sessionId: string }> }) {
  const { caseId: publicId, sessionId } = await params;
  const user = await requirePageUser(`/interviews/${publicId}/report/${sessionId}`);
  const caseId = caseIdFrom(publicId);
  if (!caseId) notFound();
  const data = await forStudent(user.id, () => reportOnce(user.id, caseId, sessionId)).catch((error: unknown) => {
    if (error instanceof SpendLimitError || error instanceof DamagedInterviewError || error instanceof ReportUnavailableError) {
      return error;
    }
    throw error;
  });
  if (data instanceof Error) return <p>{data.message}</p>;
  if (!data) notFound();
  const { stats: m, grades, signals, transcript, fix, offline, approach, boardDamaged } = data;
  const caseEntry = loadCatalog().find(row => row.id === caseId);
  const learnOptions = { track: caseEntry?.track, caseType: caseEntry?.case_type };
  const learnArticles = loadLearnArticles();
  const fixGuide = fix ? articleForReportDimension(fix, learnArticles, learnOptions) : null;
  const moments = [...Object.values(grades), ...Object.values(signals)].map(item => item?.turn);
  const strong = REPORT_DIMENSIONS.filter(name => {
    const grade = grades[name];
    return grade !== null && grade.level >= 3;
  });
  return <div style={{ display: "grid", gap: "var(--lg)", overflowWrap: "anywhere", minWidth: 0 }}>
    <header>
      <small>Interview report · {m.completed ? "Completed" : m.ended ? "Ended early" : "Incomplete"} · {seconds(m.totalMs)}</small>
      <h1>{cases[pilot.parse(caseId)][0]}</h1>
      <Retry caseId={publicId} sessionId={sessionId} />
    </header>
    <section className="progress" style={{ background: "var(--panel)" }}>
      {strong.length > 0 && <p>Strengths · {strong.join(", ")}</p>}
      <h2>Fix this next</h2>
      <p>{fix ? advice[fix] : "Give a complete answer with clear reasoning so it can be assessed."}</p>
      {fixGuide && (
        <p>
          Study guide · <Link href={learnHref(fixGuide)}>{fixGuide.title} →</Link>
        </p>
      )}
      <FixThis userId={user.id} caseId={caseId} sessionId={sessionId} hasFix={Boolean(fix && m.completed)} />
      {offline && <small>Practice mode · Model assessment unavailable.</small>}
    </section>
    {m.ended && !m.completed && <p>
      This interview ended before you gave a final answer, so it isn&apos;t scored or counted as a solved case.
      The reference approach stays hidden so you can try the case again.
    </p>}
    {boardDamaged && <p>Your saved whiteboard is damaged, so this report leaves it out.</p>}
    {approach && <GoodApproach approach={approach} />}
    <section className="progress">
      <h2>Performance</h2>
      <p>1 weak · 2 partial · 3 sound · 4 outstanding</p>
      {REPORT_DIMENSIONS.map(name => {
        const grade = grades[name];
        const weakGuide = grade && grade.level <= 2
          ? articleForReportDimension(name, learnArticles, learnOptions)
          : null;
        return <div key={name} style={{ borderTop: "1px solid var(--line)", paddingBlock: "var(--sm)" }}>
          <strong>{name} · {grade ? grade.level + "/4" : "Insufficient evidence"}</strong>
          {grade && <p><Source turn={grade.turn} /> “{grade.quote}”</p>}
          {weakGuide && (
            <p>
              Learn · <Link href={learnHref(weakGuide)}>{weakGuide.title} →</Link>
            </p>
          )}
        </div>;
      })}
      <details><summary>Reasoning and delivery</summary>
        {Object.entries(signals).map(([label, item]) => <p key={label}>
          <strong>{label}</strong> · {item ? <>{item.yes ? "Yes" : "No"} · <Source turn={item.turn} /> “{item.quote}”</> : "Insufficient evidence"}
        </p>)}
      </details>
    </section>
    <section className="progress">
      <h2>Time and delivery</h2>
      {Object.entries(m.stageMs).map(([stage, ms]) => <div key={stage}>
        <progress aria-label={stage} value={ms} max={m.totalMs || 1} /> {stage} · {seconds(ms)}
      </div>)}
      <p>First structure · {m.firstStructureMs === null ? "Not reached" : seconds(m.firstStructureMs)}<br />
        Longest response gap · {seconds(m.longestGapMs)}</p>
      <p>Your share · {Math.round(m.candidateShare * 100)}% ({m.candidateWords} words vs {m.interviewerWords} interviewer words)<br />
        {m.wpm ?? "—"} words/min · {m.averageWords.toFixed(1)} words/answer · {m.fillers} possible fillers</p>
      <small>Timing ends at the last turn. Pace and gaps include thinking and typing time.</small>
      <h2>Case progress</h2>
      <p>{m.stages}/{m.totalStages} stages · {m.questions} clarifying questions · {m.facts}/{m.available} facts · {m.exhibits} exhibits</p>
      <p>{m.redirects} redirects · {m.hints.length} hints {m.hints.join(", ")}</p>
      <h2>Maths</h2>
      <p>{m.steps} calculation steps detected. Matches compare figures with case numbers and cannot verify reasoning.</p>
      {m.checks.map((check, i) => <div key={i}>Answer {check.turn} · {check.number} · {check.result}</div>)}
    </section>
    <section className="progress">
      <h2>Transcript</h2>
      {transcript.map(({ answer, text }, i) => <div key={i} id={answer === null ? undefined : `answer-${answer}`}
        style={{ padding: "var(--sm)", background: answer !== null && moments.includes(answer) ? "var(--panel)" : undefined }}>
        <strong>{answer === null ? "Interviewer" : answer ? `You · Answer ${answer}` : "Your whiteboard"}</strong>
        <div style={{ whiteSpace: "pre-wrap" }}>{text}</div>
      </div>)}
    </section>
  </div>;
}
