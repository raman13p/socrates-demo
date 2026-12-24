import assert from "node:assert/strict";
import test from "node:test";
import type { CaseSummary } from "../cases/catalog";
import type { LearnArticle } from "./load";
import {
  articleForReportDimension,
  articleForWeakSkill,
  filterLearnArticles,
  matchCasesForArticle,
  matchRelatedArticles,
} from "./match";

const articles: LearnArticle[] = [
  {
    slug: "profitability-tree",
    title: "Profitability trees",
    track: "consulting",
    category: "framework",
    tags: ["profit-tree", "structuring", "quant"],
    source: "ICON p. 24",
    related_case_types: ["profitability", "cost-reduction"],
    summary: "Break profit into revenue and cost to isolate margin decline.",
    body: "## What it is\n\nBreak profit into revenue and cost.",
  },
  {
    slug: "case-math-technique",
    title: "Communicating and checking case maths",
    track: "consulting",
    category: "how-to",
    tags: ["quant", "estimation", "synthesis"],
    source: "Wharton p. 24",
    related_case_types: ["profitability", "guesstimate"],
    summary: "State the equation and units before multiplying.",
    body: "## What it is\n\nState the equation and units.",
  },
  {
    slug: "mece-issue-trees",
    title: "MECE issue trees",
    track: "consulting",
    category: "framework",
    tags: ["structuring", "hypothesis", "prioritisation"],
    source: "Booth p. 10",
    related_case_types: ["profitability", "operations"],
    summary: "Split a question into mutually exclusive and exhaustive branches.",
    body: "## What it is\n\nSplit a question into branches.",
  },
  {
    slug: "north-star-metrics",
    title: "Choosing a North Star metric",
    track: "pm",
    category: "concept",
    tags: ["metrics-definition", "product-sense"],
    source: "Sigma p. 9",
    related_case_types: ["product-metrics", "growth"],
    summary: "Align product teams around recurring user value.",
    body: "## What it is\n\nAlign product teams around recurring user value.",
  },
];

function makeCase(overrides: Partial<CaseSummary> & { id: string; title: string }): CaseSummary {
  return {
    track: "consulting",
    case_type: "profitability",
    industry: "Retail",
    difficulty: "medium",
    secondary_types: [],
    industry_group: "retail-ecommerce",
    skills: ["structuring", "quant"],
    frameworks: ["profit-tree"],
    difficulty_est: "medium",
    math_intensity: "light",
    format: "interviewer-led",
    geography: "india",
    est_minutes: 25,
    company_style: "generic",
    ...overrides,
  };
}

test("filterLearnArticles filters by track, category and search and counts cross-track matches", () => {
  const defaultView = filterLearnArticles(articles, {});
  assert.equal(defaultView.track, "consulting");
  assert.equal(defaultView.items.length, 3);
  assert.deepEqual(defaultView.trackCounts, { consulting: 3, pm: 1 });
  assert.equal(defaultView.categoryCounts.framework, 2);
  assert.equal(defaultView.categoryCounts["how-to"], 1);

  const filtered = filterLearnArticles(articles, { track: "consulting", category: "framework", q: "mece" });
  assert.deepEqual(filtered.items.map(item => item.slug), ["mece-issue-trees"]);

  const crossTrack = filterLearnArticles(articles, { track: "consulting", q: "north star" });
  assert.equal(crossTrack.items.length, 0);
  assert.equal(crossTrack.otherTrack, "pm");
  assert.equal(crossTrack.otherTrackMatches, 1);

  const invalidParams = filterLearnArticles(articles, { track: "bogus", category: "invalid" });
  assert.equal(invalidParams.track, "consulting");
  assert.equal(invalidParams.category, "");
});

test("matchCasesForArticle ranks matching cases and excludes unrelated cases", () => {
  const catalog: CaseSummary[] = [
    makeCase({ id: "c-live", title: "Live profit case", case_type: "profitability", frameworks: ["profit-tree"], skills: ["structuring", "quant"] }),
    makeCase({ id: "c-prompt", title: "Prompt profit case", case_type: "profitability", frameworks: ["profit-tree"], skills: ["structuring", "quant"] }),
    makeCase({ id: "c-skill", title: "Growth case with quant", case_type: "growth", frameworks: [], skills: ["quant"] }),
    makeCase({ id: "c-unrelated", title: "Unrelated PM design", track: "pm", case_type: "product-design", frameworks: [], skills: ["product-sense", "creativity"] }),
  ];

  const matched = matchCasesForArticle(articles[0], catalog, {
    isInteractive: id => id === "c-live",
    limit: 5,
  });

  assert.deepEqual(matched.map(entry => entry.item.id), ["c-live", "c-prompt", "c-skill"]);
  assert.ok(matched[0].matchedOn.includes("profitability"));
  assert.ok(matched[0].matchedOn.includes("profit-tree"));
});

test("matchRelatedArticles excludes self and zero-overlap articles", () => {
  const related = matchRelatedArticles(articles[0], articles, 3);
  assert.deepEqual(related.map(item => item.slug), ["mece-issue-trees", "case-math-technique"]);
});

test("articleForWeakSkill and articleForReportDimension pick the best matching guide", () => {
  assert.equal(
    articleForWeakSkill("quant", articles, { track: "consulting" })?.slug,
    "case-math-technique",
  );
  assert.equal(
    articleForWeakSkill("structuring", articles, { track: "consulting" })?.slug,
    "mece-issue-trees",
  );
  assert.equal(
    articleForWeakSkill("metrics-definition", articles, { track: "pm" })?.slug,
    "north-star-metrics",
  );
  assert.equal(articleForWeakSkill("creativity", articles), null);

  assert.equal(
    articleForReportDimension("Maths", articles, { track: "consulting", caseType: "profitability" })?.slug,
    "case-math-technique",
  );
  assert.equal(
    articleForReportDimension("Structure", articles, { track: "consulting" })?.slug,
    "mece-issue-trees",
  );
});
