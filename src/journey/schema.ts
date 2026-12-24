import { z } from "zod";
import { learnSlugSchema, learnTrackSchema } from "../lib/learn/load";

export const DEFAULT_PRACTICE_THRESHOLD = 3;
export const WEAK_SKILL_THRESHOLD = 3;

export const journeyIdSchema = z.string().regex(/^[a-z0-9]+(?:-[a-z0-9]+)*$/);
export const moduleIdSchema = z.string().regex(/^[a-z0-9][a-z0-9_-]*$/);
export const caseIdSchema = z.string().regex(/^[a-z0-9][a-z0-9_-]*$/);

const nonEmptyText = z.string().trim().min(1);

const checkpointQuestionSchema = z.union([
  nonEmptyText.transform(question => ({ question })),
  z.strictObject({
    question: nonEmptyText,
    answer: nonEmptyText.optional(),
  }),
]);

const journeyModuleSchema = z.strictObject({
  id: moduleIdSchema,
  title: nonEmptyText,
  order: z.number().int().nonnegative(),
  summary: nonEmptyText,
  learn: z.array(learnSlugSchema).min(1),
  prerequisites: z.array(moduleIdSchema),
  practice: z.array(caseIdSchema),
  checkpoint: z.array(checkpointQuestionSchema).min(1),
});

export const journeyFileSchema = z.strictObject({
  id: journeyIdSchema.optional(),
  title: nonEmptyText,
  track: learnTrackSchema,
  source: nonEmptyText,
  modules: z.array(journeyModuleSchema).min(1),
});

export type JourneyModule = z.infer<typeof journeyModuleSchema>;
export interface Journey extends Omit<z.infer<typeof journeyFileSchema>, "id"> {
  id: string;
}

export const checkpointRecordSchema = z.strictObject({
  answers: z.array(nonEmptyText).min(1),
  answeredAt: z.number(),
});

export const practiceScoreRecordSchema = z.strictObject({
  score: z.number().min(1).max(4),
  completedAt: z.number(),
  sessionId: z.string().min(1).optional(),
});

export const userJourneyProgressSchema = z.strictObject({
  version: z.literal(1),
  learnRead: z.record(learnSlugSchema, z.number()),
  checkpoints: z.record(journeyIdSchema, z.record(moduleIdSchema, checkpointRecordSchema)),
  practiceScores: z.record(caseIdSchema, practiceScoreRecordSchema),
});

type CheckpointRecord = z.infer<typeof checkpointRecordSchema>;
export type UserJourneyProgress = z.infer<typeof userJourneyProgressSchema>;

export interface JourneyUserState {
  learnRead: Readonly<Record<string, number>>;
  checkpoints: Readonly<Record<string, Readonly<Record<string, CheckpointRecord>>>>;
  caseScores: Readonly<Record<string, number>>;
}

export function emptyJourneyProgress(): UserJourneyProgress {
  return {
    version: 1,
    learnRead: {},
    checkpoints: {},
    practiceScores: {},
  };
}
