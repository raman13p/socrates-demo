import "server-only";
import { learnSlugSchema } from "../lib/learn/load";
import { storage } from "../lib/storage";
import type { Storage } from "../lib/storage/types";
import { journeyPath } from "../lib/storage/user";
import { userActivity } from "../profile/store";
import {
  computeNextStep,
  evaluateJourney,
  type JourneyOptions,
  type JourneyProgress,
  type NextStep,
} from "./engine";
import {
  caseIdSchema,
  checkpointRecordSchema,
  emptyJourneyProgress,
  journeyIdSchema,
  moduleIdSchema,
  practiceScoreRecordSchema,
  userJourneyProgressSchema,
  type Journey,
  type JourneyUserState,
  type UserJourneyProgress,
} from "./schema";

export async function readJourneyProgress(userId: string, from: Storage = storage()): Promise<UserJourneyProgress> {
  const saved = await from.read(journeyPath(userId));
  return saved === null ? emptyJourneyProgress() : userJourneyProgressSchema.parse(JSON.parse(saved));
}

function changeProgress(
  userId: string,
  next: (current: UserJourneyProgress) => UserJourneyProgress,
): Promise<UserJourneyProgress> {
  const path = journeyPath(userId);
  return storage().exclusive(path, async inside => {
    const current = await readJourneyProgress(userId, inside);
    const valid = userJourneyProgressSchema.parse(next(current));
    await inside.write(path, JSON.stringify(valid));
    return valid;
  });
}

export async function markLearnRead(
  userId: string,
  slug: string,
  now = Date.now(),
): Promise<UserJourneyProgress> {
  const validSlug = learnSlugSchema.parse(slug);
  return changeProgress(userId, current => ({
    ...current,
    learnRead: {
      ...current.learnRead,
      [validSlug]: now,
    },
  }));
}

export async function recordCheckpoint(
  userId: string,
  journeyId: string,
  moduleId: string,
  answers: string[],
  now = Date.now(),
): Promise<UserJourneyProgress> {
  const validJourneyId = journeyIdSchema.parse(journeyId);
  const validModuleId = moduleIdSchema.parse(moduleId);
  const record = checkpointRecordSchema.parse({ answers, answeredAt: now });
  return changeProgress(userId, current => ({
    ...current,
    checkpoints: {
      ...current.checkpoints,
      [validJourneyId]: {
        ...current.checkpoints[validJourneyId],
        [validModuleId]: record,
      },
    },
  }));
}

export async function recordPracticeResult(
  userId: string,
  caseId: string,
  score: number,
  options: { completedAt?: number; sessionId?: string } = {},
): Promise<UserJourneyProgress> {
  const validCaseId = caseIdSchema.parse(caseId);
  const record = practiceScoreRecordSchema.parse({
    score,
    completedAt: options.completedAt ?? Date.now(),
    ...(options.sessionId ? { sessionId: options.sessionId } : {}),
  });
  return changeProgress(userId, current => {
    const existing = current.practiceScores[validCaseId];
    // Preserve the best score so an earlier passing attempt stays passed.
    if (existing && existing.score > record.score) return current;
    return { ...current, practiceScores: { ...current.practiceScores, [validCaseId]: record } };
  });
}

export async function loadUserJourneyState(userId: string): Promise<JourneyUserState> {
  const stored = await readJourneyProgress(userId);
  const caseScores: Record<string, number> = {};

  for (const [caseId, record] of Object.entries(stored.practiceScores)) {
    caseScores[caseId] = record.score;
  }

  // Merge completed, graded interview sessions into practice case scores.
  for (const item of (await userActivity(userId)).history) {
    if (!item.completed || item.outcome === null) continue;
    const prev = caseScores[item.caseId];
    if (prev === undefined || item.outcome > prev) {
      caseScores[item.caseId] = item.outcome;
    }
  }

  return {
    learnRead: stored.learnRead,
    checkpoints: stored.checkpoints,
    caseScores,
  };
}

async function resolveUserState(user: string | JourneyUserState): Promise<JourneyUserState> {
  return typeof user === "string" ? loadUserJourneyState(user) : user;
}

export async function userJourneyProgress(
  user: string | JourneyUserState,
  journey: Journey,
  options?: JourneyOptions,
): Promise<JourneyProgress> {
  return evaluateJourney(await resolveUserState(user), journey, options);
}

export async function nextStep(
  user: string | JourneyUserState,
  journey: Journey,
  options?: JourneyOptions,
): Promise<NextStep> {
  return computeNextStep(await resolveUserState(user), journey, options);
}
