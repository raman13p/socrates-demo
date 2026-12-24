"use server";

import { readFileSync } from "node:fs";
import { z } from "zod";
import { candidateTurn, endInterview, InterviewerBusyError, interruptedAnswer, startSession } from "../../interview/engine";
import { parsePlan, pilot } from "../../interview/plan";
import { exhibitInputs } from "../../interview/rules";
import { blockedSession, history, isBlocked } from "../../interview/store";
import { requireUser } from "../../lib/auth/session";
import { caseIdFrom } from "../../lib/cases/public-id";
import { forStudent, SpendLimitError } from "../../lib/llm/budget";
import { interviewIsLive } from "../../lib/llm/provider";
import { standInTranscript, voiceIsLive } from "../../lib/llm/speech";

async function snapshot(userId: string, sessionId: string, caseId: string) {
  const events = await history(userId, sessionId);
  const start = events[0];
  if (start?.role !== "start" || start.caseId !== caseId) throw new Error("Invalid session");
  const plan = parsePlan(readFileSync(`content/cases/${start.caseId}/case.md`, "utf8"));
  const lines = [{ candidate: false, text: plan.prompt }];
  let exhibit: string[][] = [];
  for (const event of events) {
    if (event.role === "candidate") lines.push({ candidate: true, text: event.text });
    if (event.role !== "interviewer") continue;
    const { say, exhibitIds } = event.reply;
    if (exhibitIds.length) exhibit = exhibitInputs(plan, exhibitIds[0]);
    lines.push({ candidate: false, text: say });
  }
  const last = events.at(-1);
  const savedAnswer = last?.role === "candidate"
    && (await isBlocked(userId, sessionId, events.length - 1) || interruptedAnswer(events))
    ? { id: last.requestId, text: last.text } : null;
  const reply = events.findLast(e => e.role === "interviewer")?.reply;
  return {
    sessionId, started: start.timestamp, lines, exhibit, mock: !interviewIsLive(), browserVoice: !voiceIsLive(),
    standInTranscript: standInTranscript(),
    stage: reply?.stage ?? plan.stages[0], done: reply?.done ?? false,
    pending: last?.role === "candidate" && !savedAnswer,
    savedAnswer,
  };
}

export async function openInterview(caseId: string, existing: string | null) {
  const user = await requireUser();
  const id = pilot.parse(caseIdFrom(caseId));
  const session = z.uuid().nullable().parse(existing) ?? await blockedSession(user.id, id) ?? (await startSession(user.id, id)).sessionId;
  return snapshot(user.id, session, id);
}

export async function sendAnswer(sessionId: string, text: string, requestId: string) {
  const user = await requireUser();
  const id = z.uuid().parse(sessionId);
  const start = (await history(user.id, id))[0];
  if (start?.role !== "start") throw new Error("Invalid session");
  const answer = z.string().trim().min(1).max(5000).parse(text);
  const request = z.uuid().parse(requestId);
  try {
    await forStudent(user.id, () => candidateTurn(user.id, id, answer, request, interviewIsLive() ? undefined : options => options[0]));
  } catch (error) {
    if (error instanceof SpendLimitError || error instanceof InterviewerBusyError) return { ...await snapshot(user.id, id, start.caseId), limit: error.message };
    throw error;
  }
  return snapshot(user.id, id, start.caseId);
}

export async function finishInterview(sessionId: string) {
  const user = await requireUser();
  const id = z.uuid().parse(sessionId);
  const start = (await history(user.id, id))[0];
  if (start?.role !== "start") throw new Error("Invalid session");
  await endInterview(user.id, id);
  return snapshot(user.id, id, start.caseId);
}
