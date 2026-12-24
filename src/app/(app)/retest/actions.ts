"use server";

import "server-only";
import { revalidatePath } from "next/cache";
import { redirect } from "next/navigation";
import { z } from "zod";
import { startSession } from "@/interview/engine";
import { reportOnce } from "@/interview/report-once";
import { requireUser } from "@/lib/auth/session";
import { caseIdFrom, publicCaseId } from "@/lib/cases/public-id";
import { forStudent } from "@/lib/llm/budget";
import type { Loop } from "@/retest/loop";
import { chooseRetestCase, gradeFix } from "@/retest/service";
import { openRetest, startLoop, startRetest, submitExercise } from "@/retest/store";

function loopId(id: string) {
  return z.uuid().parse(id);
}

const chooseCase = (userId: string) => async (loop: Loop) => (await chooseRetestCase(userId, loop))?.id;

export async function startFix(publicId: string, sessionId: string) {
  const user = await requireUser();
  const caseId = caseIdFrom(publicId);
  if (!caseId) throw new Error("Unknown case");
  const data = await forStudent(user.id, () => reportOnce(user.id, caseId, sessionId));
  // Until the interview ends, its weakest skill can still change.
  if (!data?.stats.completed) throw new Error("Finish the interview first");
  const skill = data.fix;
  const before = skill ? data.grades[skill] : null;
  if (!skill || !before) throw new Error("This report has no skill to fix");
  const loop = await startLoop(user.id, { caseId, sessionId, skill, before });
  redirect(`/retest/${loop.id}`);
}

export async function submitFix(id: string, requestId: string, answer: string) {
  const user = await requireUser();
  await submitExercise(user.id, loopId(id), requestId, answer);
  await gradeFix(user.id, loopId(id), "submit");
}

export async function retryFeedback(id: string) {
  const user = await requireUser();
  const validId = loopId(id);
  await gradeFix(user.id, validId, "retry");
  revalidatePath(`/retest/${validId}`);
}

export async function beginRetest(id: string) {
  const user = await requireUser();
  const loop = await startRetest(user.id, loopId(id), chooseCase(user.id));
  // Back to this page, which opens the interview in a new tab so the comparison stays one tab away.
  redirect(`/retest/${loop.id}`);
}

export async function openRetestInterview(id: string) {
  const user = await requireUser();
  const retest = await openRetest(user.id, loopId(id), chooseCase(user.id), (caseId, sessionId) => startSession(user.id, caseId, sessionId));
  return retest && { ...retest, caseId: publicCaseId(retest.caseId) };
}
