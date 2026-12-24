import { z } from "zod";
import type { CaseSummary } from "../lib/cases/catalog";
import type { LearnArticle, LearnTrack } from "../lib/learn/load";
import {
  DEFAULT_PRACTICE_THRESHOLD,
  type Journey,
  type JourneyModule,
  type JourneyUserState,
} from "./schema";

type Skill = NonNullable<CaseSummary["skills"]>[number];

const thresholdSchema = z.number().min(1).max(4);

interface CheckpointPrompt {
  question: string;
}

interface PublicJourneyModule extends Omit<JourneyModule, "checkpoint"> {
  checkpoint: CheckpointPrompt[];
}

export interface JourneyOptions {
  threshold?: number;
}

interface ModuleProgress {
  module: PublicJourneyModule;
  status: "locked" | "unlocked" | "in-progress" | "completed";
  unlocked: boolean;
  completed: boolean;
  missingPrerequisites: string[];
  learn: {
    total: number;
    completedSlugs: string[];
    remainingSlugs: string[];
    done: boolean;
  };
  checkpoint: {
    total: number;
    answeredCount: number;
    done: boolean;
  };
  practice: {
    total: number;
    threshold: number;
    bestScore: number | null;
    passedCaseIds: string[];
    done: boolean;
  };
}

export interface JourneyProgress {
  journeyId: string;
  completedCount: number;
  totalCount: number;
  completed: boolean;
  modules: ModuleProgress[];
}

export type NextStep =
  | {
      kind: "learn";
      journeyId: string;
      moduleId: string;
      moduleTitle: string;
      slug: string;
      remainingSlugs: string[];
      reason: string;
    }
  | {
      kind: "checkpoint";
      journeyId: string;
      moduleId: string;
      moduleTitle: string;
      questions: CheckpointPrompt[];
      reason: string;
    }
  | {
      kind: "practice";
      journeyId: string;
      moduleId: string;
      moduleTitle: string;
      caseId: string;
      caseIds: string[];
      threshold: number;
      bestScore: number | null;
      reason: string;
    }
  | {
      kind: "complete";
      journeyId: string;
      reason: string;
    };

export interface RecommendedModule {
  journeyId: string;
  journeyTitle: string;
  track: LearnTrack;
  moduleId: string;
  moduleTitle: string;
  moduleOrder: number;
  skill: Skill;
  learnSlugs: string[];
  practiceCaseIds: string[];
  reason: string;
}

interface MatchModuleOptions {
  articles: readonly LearnArticle[];
  catalog: readonly CaseSummary[];
  track?: LearnTrack;
  preferredTrack?: LearnTrack;
  level?: number | null;
}

function resolveThreshold(options?: JourneyOptions): number {
  return options?.threshold === undefined
    ? DEFAULT_PRACTICE_THRESHOLD
    : thresholdSchema.parse(options.threshold);
}

function evaluateRequirements(
  state: JourneyUserState,
  journeyId: string,
  mod: JourneyModule,
  threshold: number,
) {
  const completedSlugs = mod.learn.filter(slug => Object.hasOwn(state.learnRead, slug));
  const remainingSlugs = mod.learn.filter(slug => !Object.hasOwn(state.learnRead, slug));
  const learn = {
    total: mod.learn.length,
    completedSlugs,
    remainingSlugs,
    done: remainingSlugs.length === 0,
  };

  const answeredCount = state.checkpoints[journeyId]?.[mod.id]?.answers.length ?? 0;
  const checkpoint = {
    total: mod.checkpoint.length,
    answeredCount,
    done: answeredCount >= mod.checkpoint.length,
  };

  const scores = mod.practice
    .map(caseId => ({ caseId, score: state.caseScores[caseId] }))
    .filter((entry): entry is { caseId: string; score: number } => typeof entry.score === "number");
  const bestScore = scores.length ? Math.max(...scores.map(entry => entry.score)) : null;
  const passedCaseIds = scores.filter(entry => entry.score >= threshold).map(entry => entry.caseId);
  const practice = {
    total: mod.practice.length,
    threshold,
    bestScore,
    passedCaseIds,
    done: mod.practice.length === 0 || passedCaseIds.length > 0,
  };

  return { learn, checkpoint, practice };
}

export function evaluateJourney(
  state: JourneyUserState,
  journey: Journey,
  options?: JourneyOptions,
): JourneyProgress {
  const threshold = resolveThreshold(options);
  const byId = new Map(journey.modules.map(mod => [mod.id, mod]));
  const evaluated = new Map<string, ModuleProgress>();
  const visiting = new Set<string>();

  const resolve = (id: string): ModuleProgress => {
    const cached = evaluated.get(id);
    if (cached) return cached;
    if (visiting.has(id)) {
      throw new Error(`Cycle in prerequisites involving "${id}"`);
    }
    const mod = byId.get(id);
    if (!mod) {
      throw new Error(`Unknown prerequisite "${id}" in journey "${journey.id}"`);
    }
    visiting.add(id);

    const missingPrerequisites: string[] = [];
    for (const prereqId of mod.prerequisites) {
      if (!resolve(prereqId).completed) missingPrerequisites.push(prereqId);
    }

    visiting.delete(id);

    const { learn, checkpoint, practice } = evaluateRequirements(state, journey.id, mod, threshold);
    const unlocked = missingPrerequisites.length === 0;
    const requirementsDone = learn.done && checkpoint.done && practice.done;
    const completed = unlocked && requirementsDone;
    const hasProgress =
      learn.completedSlugs.length > 0 || checkpoint.answeredCount > 0 || practice.bestScore !== null;

    const status: ModuleProgress["status"] = completed
      ? "completed"
      : !unlocked
        ? "locked"
        : hasProgress
          ? "in-progress"
          : "unlocked";

    // Never expose checkpoint answer keys in UI-facing progress objects.
    const publicModule: PublicJourneyModule = {
      ...mod,
      checkpoint: mod.checkpoint.map(({ question }) => ({ question })),
    };

    const progress: ModuleProgress = {
      module: publicModule,
      status,
      unlocked,
      completed,
      missingPrerequisites,
      learn,
      checkpoint,
      practice,
    };
    evaluated.set(id, progress);
    return progress;
  };

  const ordered = [...journey.modules].sort((a, b) => a.order - b.order);
  const modules = ordered.map(mod => resolve(mod.id));
  const completedCount = modules.filter(item => item.completed).length;

  return {
    journeyId: journey.id,
    completedCount,
    totalCount: modules.length,
    completed: completedCount === modules.length,
    modules,
  };
}

export function computeNextStep(
  state: JourneyUserState,
  journey: Journey,
  options?: JourneyOptions,
): NextStep {
  const evaluation = evaluateJourney(state, journey, options);
  const target = evaluation.modules.find(item => item.unlocked && !item.completed);

  if (!target) {
    if (evaluation.completed) {
      return {
        kind: "complete",
        journeyId: journey.id,
        reason: `You have completed every module in ${journey.title}.`,
      };
    }
    throw new Error(`No unlocked incomplete module found in journey "${journey.id}"`);
  }

  const { module: mod, learn, checkpoint, practice } = target;

  if (!learn.done) {
    const slug = learn.remainingSlugs[0];
    return {
      kind: "learn",
      journeyId: journey.id,
      moduleId: mod.id,
      moduleTitle: mod.title,
      slug,
      remainingSlugs: learn.remainingSlugs,
      reason: `Read "${slug}" in ${mod.title}.`,
    };
  }

  if (!checkpoint.done) {
    return {
      kind: "checkpoint",
      journeyId: journey.id,
      moduleId: mod.id,
      moduleTitle: mod.title,
      questions: mod.checkpoint,
      reason: `Answer the ${mod.checkpoint.length} checkpoint ${mod.checkpoint.length === 1 ? "question" : "questions"} for ${mod.title}.`,
    };
  }

  const unattempted = mod.practice.find(caseId => typeof state.caseScores[caseId] !== "number");
  const caseId = unattempted ?? mod.practice[0];
  return {
    kind: "practice",
    journeyId: journey.id,
    moduleId: mod.id,
    moduleTitle: mod.title,
    caseId,
    caseIds: mod.practice,
    threshold: practice.threshold,
    bestScore: practice.bestScore,
    reason:
      practice.bestScore === null
        ? `Complete a practice case in ${mod.title} with a score of at least ${practice.threshold}/4.`
        : `Score at least ${practice.threshold}/4 on a practice case in ${mod.title} (current best: ${practice.bestScore.toFixed(1)}/4).`,
  };
}

export function moduleForWeakSkill(
  skill: Skill,
  journeys: readonly Journey[],
  options: MatchModuleOptions,
): RecommendedModule | null {
  if (!journeys.length) return null;

  const articleBySlug = new Map(options.articles.map(article => [article.slug, article]));
  const caseById = new Map(options.catalog.map(row => [row.id, row]));

  const candidates: Array<{ journey: Journey; module: JourneyModule; score: number }> = [];

  for (const journey of journeys) {
    if (options.track && journey.track !== options.track) continue;

    for (const mod of journey.modules) {
      let skillScore = 0;
      for (const slug of mod.learn) {
        const article = articleBySlug.get(slug);
        if (!article) continue;
        if (article.tags[0] === skill) skillScore += 8;
        else if (article.tags.includes(skill)) skillScore += 4;
      }
      for (const caseId of mod.practice) {
        const row = caseById.get(caseId);
        if (row?.skills?.includes(skill)) skillScore += 2;
      }

      if (skillScore === 0) continue;

      const trackBonus = options.preferredTrack && journey.track === options.preferredTrack ? 5 : 0;
      candidates.push({ journey, module: mod, score: skillScore + trackBonus });
    }
  }

  if (!candidates.length) return null;

  candidates.sort(
    (a, b) =>
      b.score - a.score ||
      Number(b.journey.id.startsWith("integrated-")) - Number(a.journey.id.startsWith("integrated-")) ||
      a.module.order - b.module.order ||
      a.journey.id.localeCompare(b.journey.id) ||
      a.module.id.localeCompare(b.module.id),
  );

  const best = candidates[0];
  const skillLabel = skill.replaceAll("-", " ");
  const reason =
    typeof options.level === "number"
      ? `Your recent ${skillLabel} average is ${options.level.toFixed(1)}/4 — revisit "${best.module.title}" in ${best.journey.title}.`
      : `Revisit "${best.module.title}" in ${best.journey.title} to strengthen ${skillLabel}.`;

  return {
    journeyId: best.journey.id,
    journeyTitle: best.journey.title,
    track: best.journey.track,
    moduleId: best.module.id,
    moduleTitle: best.module.title,
    moduleOrder: best.module.order,
    skill,
    learnSlugs: best.module.learn,
    practiceCaseIds: best.module.practice,
    reason,
  };
}
