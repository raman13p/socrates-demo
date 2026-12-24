import "server-only";
import { z } from "zod";
import { interviewCases } from "../interview/plan";
import {
  WEAK_SKILL_THRESHOLD,
  loadJourneys,
  moduleForWeakSkill,
  type Journey,
  type RecommendedModule,
} from "../journey";
import { loadCatalog, type CaseSummary } from "../lib/cases/catalog";
import { caseIdFrom } from "../lib/cases/public-id";
import { loadLearnArticles, type LearnArticle } from "../lib/learn/load";
import { allInterviews } from "../interview/store";
import { userProfile } from "../profile/store";

export interface JourneyRecommendContext {
  journeys: readonly Journey[];
  articles: readonly LearnArticle[];
  track?: CaseSummary["track"];
}

type Profile = Awaited<ReturnType<typeof userProfile>>;
type Skill = NonNullable<Profile["analytics"]>["skills"][number];
const difficulties = ["easy", "medium", "hard"];

function priority({ level, trend }: Skill) {
  const last = trend.at(-1);
  const previous = trend.at(-2);
  return (level ?? Infinity) - (last && previous && last.level < previous.level ? 0.5 : 0);
}

function distance(row: CaseSummary, focus: Skill[]) {
  const difficulty = row.difficulty_est ?? row.difficulty;
  const matches = focus.filter(item => row.skills?.includes(item.skill));
  if (!matches.length) return 4;
  if (!difficulty) return 3;
  // A level 1 student moves to medium. Cap the four-point scale at hard.
  return Math.min(...matches.map(item =>
    Math.abs(difficulties.indexOf(difficulty) - Math.min(2, Math.round(item.level ?? 1)))));
}

export function recommend(
  profile: Profile,
  catalog: CaseSummary[],
  now: number,
  seen = new Set<string>(),
  journeyContext?: JourneyRecommendContext,
) {
  if (!catalog.length) return null;
  const byReport = (href: string) => {
    const linked = href.split("/")[2];
    return catalog.find(row => row.id === (caseIdFrom(linked) ?? linked));
  };
  const recent = profile.recent.flatMap(item => byReport(item.href) ?? []);
  const unseen = catalog.filter(row => !seen.has(row.id) && !recent.includes(row));
  const pool = unseen.length ? unseen : catalog;
  const skills = profile.analytics?.skills ?? [];
  const ranked = skills.filter(item => item.level !== null && item.confidence !== "insufficient")
    .sort((a, b) => priority(a) - priority(b));
  let focus = ranked.filter(item => priority(item) === priority(ranked[0])).slice(0, 2);
  let reason = profile.count === 0
    ? "Start with a diagnostic set of varied cases to establish your baseline."
    : `You’ve tried ${profile.count} ${profile.count === 1 ? "interview" : "interviews"}, so try a different case next.`;

  // Only the latest observation can be outstanding. A later score supersedes it.
  let retests: CaseSummary[] = [];
  for (const item of skills) {
    const last = item.trend.at(-1);
    if (!last || last.level > 2 || now - last.timestamp < 48 * 3600_000) continue;
    const source = byReport(last.href);
    if (!source) continue;
    retests = unseen.filter(row => row.skills?.includes(item.skill) && row.id !== source.id &&
      (row.industry_group !== source.industry_group || row.case_type !== source.case_type));
    if (retests.length) {
      focus = [item];
      reason = `It’s been at least two days since a score of ${last.level}/4, so try a fresh case in a different context.`;
      break;
    }
  }

  const contexts = recent.slice(0, 3);
  const picked: CaseSummary[] = [];
  const repeats = (row: CaseSummary) =>
    Number(contexts.some(other => other.industry_group === row.industry_group)) +
    Number(contexts.some(other => other.case_type === row.case_type));
  while (picked.length < Math.min(3, pool.length)) {
    const options = !picked.length && retests.length ? retests : pool.filter(row => !picked.includes(row));
    const choice = options.sort((a, b) => distance(a, focus) - distance(b, focus) ||
      repeats(a) - repeats(b) || (a.est_minutes ?? Infinity) - (b.est_minutes ?? Infinity) ||
      a.id.localeCompare(b.id))[0];
    picked.push(choice);
    contexts.push(choice);
  }
  const [next, ...alternatives] = picked;
  const match = focus.find(item => next.skills?.includes(item.skill));
  if (!unseen.length) reason = "You’ve seen every available case, so revisit one for practice.";
  else if (!retests.length && match && match.level !== null) {
    reason = `Your last ${match.trend.length} scores in ${match.skill.replaceAll("-", " ")} averaged ${match.level.toFixed(1)}/4, so practise it here.`;
  }
  let journeyModule: RecommendedModule | null = null;
  // Never reveal the skill targeted by a blind retest.
  if (!retests.length && journeyContext?.journeys.length) {
    for (const item of focus) {
      if (item.level === null || item.level >= WEAK_SKILL_THRESHOLD) continue;
      journeyModule = moduleForWeakSkill(item.skill, journeyContext.journeys, {
        articles: journeyContext.articles,
        catalog,
        track: journeyContext.track,
        preferredTrack: journeyContext.track ?? next.track,
        level: item.level,
      });
      if (journeyModule) break;
    }
  }
  return { next, alternatives, focusSkills: focus.map(item => item.skill), reason, journeyModule };
}

const start = z.object({ role: z.literal("start"), caseId: z.string() });

export async function userRecommendations(userId: string, track?: CaseSummary["track"]) {
  // The profile only lists five sessions, and opening a prompt counts as exposure.
  const seen = new Set<string>();
  for (const files of (await allInterviews(userId)).values()) {
    const first = files.get("0.json");
    if (first !== undefined) seen.add(start.parse(JSON.parse(first)).caseId);
  }
  const available = loadCatalog().filter(row =>
    interviewCases.has(row.id) && (!track || row.track === track));
  const journeys = loadJourneys();
  const articles = journeys.length ? loadLearnArticles() : [];
  return recommend(await userProfile(userId), available, Date.now(), seen, { journeys, articles, track });
}
