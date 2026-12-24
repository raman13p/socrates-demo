"use server";

import "server-only";
import { requireUser } from "@/lib/auth/session";
import { caseId, loadPrompt } from "@/lib/drills/load";
import { forStudent, SpendLimitError } from "@/lib/llm/budget";
import { allowSpeech, cannotTranscribe, logSpeech, speakText, transcribeAudio } from "@/lib/llm/speech";
import { z } from "zod";
import { dispute, grade, readAttempt, saveAttempt } from "@/lib/attempts/store";

async function showAttempt(id: string): Promise<never> {
  const { redirect } = await import("next/navigation");
  return redirect(`/drill/denominator-a?attempt=${id}`);
}

export async function submitAttempt(form: FormData) {
  const user = await requireUser();
  const id = z.uuid().parse(form.get("id"));
  await saveAttempt(user.id, id, z.string().parse(form.get("answer")));
  await gradeWithinLimits(user.id, id);
  await showAttempt(id);
}

// At a limit the answer stays saved and the page shows when grading can resume.
async function gradeWithinLimits(userId: string, id: string) {
  await forStudent(userId, () => grade(userId, id)).catch((error: unknown) => {
    if (!(error instanceof SpendLimitError)) throw error;
  });
}

export async function retryEvaluation(id: string) {
  const user = await requireUser();
  await gradeWithinLimits(user.id, z.uuid().parse(id));
  await showAttempt(id);
}

export async function submitRewrite(parentId: string, form: FormData) {
  const user = await requireUser();
  const id = z.uuid().parse(form.get("id"));
  await saveAttempt(user.id, id, z.string().parse(form.get("answer")), z.uuid().parse(parentId));
  await showAttempt(id);
}

export async function disputeResult(id: string, form: FormData) {
  const user = await requireUser();
  await dispute(user.id, z.uuid().parse(id), z.string().parse(form.get("sentence")));
  await showAttempt(id);
}

export async function transcribe(id: string, audio: File): Promise<{ error: string } | { text: string; mock: boolean }> {
  const user = await requireUser();
  z.uuid().parse(id);
  if (cannotTranscribe()) return { error: "Voice input isn't set up yet. Type your answer instead." };
  if (!allowSpeech()) return { error: "Too many recordings or playbacks. Try again in a minute." };
  const result = await forStudent(user.id, () => transcribeAudio(audio)).catch(error => {
    if (error instanceof z.ZodError) return { error: error.issues[0].message };
    if (error instanceof SpendLimitError) return { error: error.message };
    throw error;
  });
  if ("error" in result) return result;
  await logSpeech(id, result.run);
  if (result.value === null) return { error: "Could not transcribe. Try again or type your answer." };
  return { text: result.value, mock: result.run.modelId === "mock" };
}

export async function speak(id: string, source: "prompt" | "correction") {
  const user = await requireUser();
  z.uuid().parse(id);
  let text: string;
  if (z.enum(["prompt", "correction"]).parse(source) === "prompt") {
    text = loadPrompt(caseId.value).replaceAll("**", "");
  } else {
    const saved = await readAttempt(user.id, id);
    if (!saved?.feedback || saved.dispute !== undefined) return null;
    text = [saved.feedback.why_it_matters, saved.feedback.one_action].join(" ");
  }
  if (!allowSpeech()) return null;
  const result = await forStudent(user.id, () => speakText(text)).catch((error: unknown) => {
    if (error instanceof SpendLimitError) return { limit: error.message };
    throw error;
  });
  if ("limit" in result) return result;
  await logSpeech(id, result.run);
  return result.value && { audio: result.value, mock: result.run.modelId === "mock" };
}
