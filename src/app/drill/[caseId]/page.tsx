import { Theme } from "@/components/Sidebar";
import Link from "next/link";
import { Suspense } from "react";
import { notFound } from "next/navigation";
import { z } from "zod";
import { readAttempt } from "@/lib/attempts/store";
import { requirePageUser } from "@/lib/auth/session";
import { blockedMessage } from "@/lib/llm/budget";
import { caseId, loadPrompt } from "@/lib/drills/load";
import { readSettings } from "@/lib/settings/store";
import { disputeResult, retryEvaluation } from "../actions";
import AnswerForm, { Listen } from "./AnswerForm";

const verdicts = {
  sound: "Sound reasoning",
  material_error: "One point to correct",
  insufficient_evidence: "More detail needed",
};

export default function Page(props: PageProps<"/drill/[caseId]">) {
  return <Suspense fallback={<p>Loading drill…</p>}><Drill {...props} /></Suspense>;
}

async function Drill({ params, searchParams }: PageProps<"/drill/[caseId]">) {
  const drill = caseId.safeParse((await params).caseId);
  const request = z.uuid().optional().safeParse((await searchParams).attempt);
  if (!drill.success || !request.success) notFound();
  const user = await requirePageUser(`/drill/${drill.data}`);
  const settings = await readSettings(user.id);
  const [guide, question] = loadPrompt(drill.data).split("\n\n");
  const current = request.data ? await readAttempt(user.id, request.data) : null;
  const rewrite = current && current.attempt.parentAttemptId ? current.attempt : null;
  const original = rewrite?.parentAttemptId ? await readAttempt(user.id, rewrite.parentAttemptId) : current;
  const feedback = original?.feedback;
  return (
    <div className="drill">
      <Theme userId={user.id} initialTheme={settings.theme} />
      <header>
        <Link href="/practice">← Practice</Link>
        <h1>Meal delivery</h1>
      </header>
      <main>
      <small>{guide.replaceAll("**", "")}</small>
      <p>{question}</p>
      {original && <Listen id={original.attempt.id} source="prompt" />}
      {!original ? <AnswerForm /> : !feedback ? (
        <>
          <h2>Answer saved</h2>
          <p>{original.attempt.answer}</p>
          <p>{(original.blockedReserveUsd && await blockedMessage(user.id, original.blockedReserveUsd)) ?? "Feedback is unavailable. Retry with your saved answer."}</p>
          <form action={retryEvaluation.bind(null, original.attempt.id)}>
            <button className="primary">Retry</button>
          </form>
        </>
      ) : (
        <>
          {original.dispute !== undefined ? <p>Disagreement recorded.</p> : (
            <>
              {original.runs.at(-1)?.modelId === "mock" && <strong>Sample feedback · No live grading</strong>}
              <h2>{verdicts[feedback.verdict]}</h2>
              {feedback.quote && <blockquote>“{feedback.quote}”</blockquote>}
              <p>{feedback.why_it_matters}</p>
              <p><strong>{feedback.one_action}</strong></p>
              <Listen id={original.attempt.id} source="correction" />
              <form action={disputeResult.bind(null, original.attempt.id)}>
                <label>Sentence the feedback missed (optional){" "}
                  <select name="sentence">
                    <option value="">Select from your answer</option>
                    {original.attempt.answer.split(/(?<=[.!?])\s+/).map((line, i) =>
                      <option key={i} value={line}>{line}</option>)}
                  </select>
                </label>{" "}
                <button>I disagree</button>
              </form>
            </>
          )}
          <hr />
          <section className="comparison">
            <div><strong>Original</strong><p>{original.attempt.answer}</p></div>
            {rewrite ? (
              <div><strong>Rewrite</strong><p>{rewrite.answer}</p></div>
            ) : (
              <details>
                <summary className="primary">Try again</summary>
                <AnswerForm parentId={original.attempt.id} />
              </details>
            )}
          </section>
        </>
      )}
      </main>
    </div>
  );
}
