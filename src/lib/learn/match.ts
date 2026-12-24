import { z } from "zod";
import type { CaseSummary } from "../cases/catalog";
import {
  learnCategorySchema,
  learnTrackSchema,
  type LearnArticle,
  type LearnCategory,
  type LearnTrack,
} from "./load";

export const REPORT_DIMENSIONS = [
  "Structure",
  "Hypothesis",
  "Analysis",
  "Maths",
  "Synthesis",
  "Communication",
] as const;

export type ReportDimension = (typeof REPORT_DIMENSIONS)[number];

type Skill = NonNullable<CaseSummary["skills"]>[number];

const queryTrack = learnTrackSchema.catch("consulting");
const queryCategory = z.union([learnCategorySchema, z.literal("")]).catch("");
const querySearch = z.string().trim().catch("");

function normalizeQuery(value: unknown): string {
  if (typeof value === "string") return value;
  if (Array.isArray(value) && typeof value[0] === "string") return value[0];
  return "";
}

function matchesSearch(article: LearnArticle, search: string): boolean {
  if (!search) return true;
  const haystacks = [
    article.title,
    article.summary,
    article.category,
    article.source,
    ...article.tags,
    ...article.tags.map(tag => tag.replaceAll("-", " ")),
    ...article.related_case_types,
    ...article.related_case_types.map(type => type.replaceAll("-", " ")),
  ];
  return haystacks.some(value => value.toLowerCase().includes(search));
}

export function filterLearnArticles(
  articles: LearnArticle[],
  query: Record<string, unknown>,
) {
  const track: LearnTrack = queryTrack.parse(normalizeQuery(query.track));
  const category: LearnCategory | "" = queryCategory.parse(normalizeQuery(query.category));
  const q = querySearch.parse(normalizeQuery(query.q));
  const search = q.toLowerCase();

  const trackCounts: Record<LearnTrack, number> = {
    consulting: articles.filter(item => item.track === "consulting").length,
    pm: articles.filter(item => item.track === "pm").length,
  };

  const trackArticles = articles.filter(item => item.track === track);
  const categoryCounts: Record<LearnCategory, number> = {
    framework: 0,
    concept: 0,
    "how-to": 0,
    glossary: 0,
  };
  for (const item of trackArticles) categoryCounts[item.category]++;

  const items = trackArticles.filter(
    item => (!category || item.category === category) && matchesSearch(item, search),
  );

  const otherTrack: LearnTrack = track === "consulting" ? "pm" : "consulting";
  const otherTrackMatches = search
    ? articles.filter(item => item.track === otherTrack && matchesSearch(item, search)).length
    : 0;

  return {
    track,
    category,
    q,
    items,
    totalInTrack: trackArticles.length,
    trackCounts,
    categoryCounts,
    otherTrack,
    otherTrackMatches,
  };
}

export interface MatchedCase {
  item: CaseSummary;
  matchedOn: string[];
  score: number;
}

export function matchCasesForArticle(
  article: LearnArticle,
  catalog: CaseSummary[],
  options: { isInteractive?: (caseId: string) => boolean; limit?: number } = {},
): MatchedCase[] {
  const limit = options.limit ?? 6;
  const isInteractive = options.isInteractive ?? (() => false);
  const tagSet = new Set<string>(article.tags);
  const caseTypeSet = new Set<string>(article.related_case_types);

  const scored: MatchedCase[] = [];
  for (const item of catalog) {
    let contentScore = 0;
    const matchedOn: string[] = [];

    if (caseTypeSet.has(item.case_type)) {
      contentScore += 6;
      matchedOn.push(item.case_type);
    }
    for (const sec of item.secondary_types ?? []) {
      if (caseTypeSet.has(sec)) {
        contentScore += 3;
        if (!matchedOn.includes(sec)) matchedOn.push(sec);
      }
    }
    for (const fw of item.frameworks ?? []) {
      if (tagSet.has(fw)) {
        contentScore += 4;
        if (!matchedOn.includes(fw)) matchedOn.push(fw);
      }
    }
    for (const skill of item.skills ?? []) {
      if (tagSet.has(skill)) {
        contentScore += 3;
        if (!matchedOn.includes(skill)) matchedOn.push(skill);
      }
    }

    if (contentScore === 0) continue;

    const trackBonus = item.track === article.track ? 5 : 0;
    const interactiveBonus = isInteractive(item.id) ? 4 : 0;
    scored.push({
      item,
      matchedOn,
      score: contentScore + trackBonus + interactiveBonus,
    });
  }

  return scored
    .sort((a, b) =>
      b.score - a.score ||
      Number(b.item.track === article.track) - Number(a.item.track === article.track) ||
      Number(isInteractive(b.item.id)) - Number(isInteractive(a.item.id)) ||
      a.item.id.localeCompare(b.item.id),
    )
    .slice(0, limit);
}

export function matchRelatedArticles(
  article: LearnArticle,
  articles: LearnArticle[],
  limit = 4,
): LearnArticle[] {
  const tagSet = new Set<string>(article.tags);
  const caseTypeSet = new Set<string>(article.related_case_types);

  return articles
    .filter(other => other.track !== article.track || other.slug !== article.slug)
    .map(other => {
      const sharedTags = other.tags.filter(tag => tagSet.has(tag)).length;
      const sharedTypes = other.related_case_types.filter(type => caseTypeSet.has(type)).length;
      const overlap = sharedTags * 3 + sharedTypes * 2;
      if (overlap === 0) return null;
      const bonus = (other.track === article.track ? 2 : 0) + (other.category === article.category ? 1 : 0);
      return { other, score: overlap + bonus };
    })
    .filter((entry): entry is { other: LearnArticle; score: number } => entry !== null)
    .sort((a, b) =>
      b.score - a.score ||
      Number(b.other.track === article.track) - Number(a.other.track === article.track) ||
      a.other.title.localeCompare(b.other.title),
    )
    .slice(0, limit)
    .map(entry => entry.other);
}

export function articleForWeakSkill(
  skill: Skill,
  articles: LearnArticle[],
  options: { track?: LearnTrack; caseType?: CaseSummary["case_type"] } = {},
): LearnArticle | null {
  const candidates = articles.filter(article => article.tags.includes(skill));
  if (!candidates.length) return null;

  const score = (article: LearnArticle) => {
    let total = 0;
    const tagIndex = article.tags.indexOf(skill);
    if (tagIndex === 0) total += 8;
    else if (tagIndex === 1) total += 3;
    if (article.category === "how-to") total += 6;
    else if (article.category === "framework") total += 2;
    if (options.track && article.track === options.track) total += 4;
    if (
      options.caseType &&
      options.caseType !== "other" &&
      article.related_case_types.includes(options.caseType)
    ) {
      total += 3;
    }
    return total;
  };

  return [...candidates].sort((a, b) => score(b) - score(a) || a.slug.localeCompare(b.slug))[0];
}

const DIMENSION_SKILLS: Record<ReportDimension, Skill[]> = {
  Structure: ["structuring"],
  Hypothesis: ["hypothesis"],
  Analysis: ["exhibit-reading", "prioritisation", "business-judgement"],
  Maths: ["quant", "estimation"],
  Synthesis: ["synthesis"],
  Communication: ["synthesis", "clarifying-questions"],
};

export function articleForReportDimension(
  dimension: ReportDimension,
  articles: LearnArticle[],
  options: { track?: LearnTrack; caseType?: CaseSummary["case_type"] } = {},
): LearnArticle | null {
  const skills: readonly Skill[] = options.caseType === "guesstimate" && dimension === "Maths"
    ? ["estimation", "quant"]
    : DIMENSION_SKILLS[dimension];
  for (const skill of skills) {
    const match = articleForWeakSkill(skill, articles, options);
    if (match) return match;
  }
  return null;
}

export function learnHref(article: Pick<LearnArticle, "track" | "slug">): string {
  return `/learn/${article.track}/${article.slug}`;
}
