import assert from "node:assert/strict";
import test from "node:test";
import type { Journey } from "../journey";
import { loadCatalog, type CaseSummary } from "../lib/cases/catalog";
import type { LearnArticle } from "../lib/learn/load";
import { buildProfile, type Session } from "../profile/model";
import { recommend, userRecommendations } from "./engine";

const base: CaseSummary = {
  ...loadCatalog()[0], id: "old", case_type: "pricing", industry_group: "education",
  skills: ["quant", "estimation"], difficulty_est: "medium", est_minutes: 20,
};
const varied: CaseSummary = { ...base, id: "varied", industry_group: "agriculture", case_type: "growth" };
const third: CaseSummary = { ...base, id: "third", industry_group: "other", case_type: "operations" };
const day = 86_400_000;

function profile(quant: number[], synthesis = 4) {
  return buildProfile(quant.map((level, i): Session => ({
    ...base, href: "/interviews/old/report/" + i, timestamp: i * day, outcome: null,
    scores: { quant: { level, turn: 1 }, synthesis: { level: synthesis, turn: 2 } },
    stats: {
      stageMs: { clarify: 0, structure: 0, analysis: 0, maths: 0, synthesis: 0 },
      firstStructureMs: null, completed: true, checks: [], candidateShare: 0,
      fillers: 0, questions: 0, hints: [],
    },
  })));
}

test("cold diagnostic chooses three short, varied cases and handles an empty catalog", () => {
  const cold = profile([]);
  assert.equal(recommend(cold, [], 0), null);
  const result = recommend(cold, [third, varied, base, { ...base, id: "a", est_minutes: 10 }], 0);
  assert.equal(result?.next.id, "a");
  assert.deepEqual(result.alternatives, [third, varied]);
  assert.deepEqual(result.focusSkills, []);
});

test("a clear weakness selects a tagged case one step harder with evidence", () => {
  const result = recommend(profile([1, 1, 1]), [base, { ...third, skills: null },
    { ...varied, id: "easy", difficulty_est: "easy" }, varied], 2 * day);
  assert.deepEqual(result?.focusSkills, ["quant"]);
  assert.equal(result?.next, varied);
  assert.match(result.reason, /last 3 scores in quant averaged 1.0\/4/);
});

test("ties retain two skills and a recent decline increases priority", () => {
  assert.deepEqual(recommend(profile([2, 2, 2], 2), [varied], 2 * day)?.focusSkills, ["quant", "synthesis"]);
  assert.deepEqual(recommend(profile([3, 3, 1], 2), [varied], 2 * day)?.focusSkills, ["quant"]);
});

test("a due retest overrides weaker new practice without naming the skill", () => {
  const student = profile([3, 3, 2], 1);
  const practice: CaseSummary = { ...third, skills: ["synthesis", "creativity"] };
  const catalog = [base, practice, { ...base, id: "same" }, varied];
  assert.equal(recommend(student, catalog, 4 * day - 1)?.next, practice);
  const due = recommend(student, catalog, 4 * day);
  assert.equal(due?.next, varied);
  assert.match(due.reason, /2\/4/);
  assert.doesNotMatch(due.reason, /quant|synthesis/);
});

test("older exposures stay excluded until only repeat practice remains", () => {
  const student = profile([1]);
  const seen = new Set(["third"]);
  assert.deepEqual(recommend(student, [base, third, varied], day, seen)?.alternatives, []);
  assert.match(recommend(student, [base, third], day, seen)?.reason ?? "", /revisit.*practice/);
});

test("avoids the recent industry and case type among equally suitable cases", () => {
  const catalog = [base, { ...varied, id: "a", industry_group: base.industry_group },
    { ...varied, id: "b", case_type: base.case_type }, varied];
  assert.equal(recommend(profile([1, 1, 1]), catalog, 2 * day)?.next, varied);
});

test("userRecommendations filters available interview plans by track", async () => {
  const consulting = await userRecommendations("track-filter-test-user", "consulting");
  assert.ok(consulting);
  assert.equal(consulting.next.track, "consulting");
  assert.equal(consulting.journeyModule, null);
  const pm = await userRecommendations("track-filter-test-user", "pm");
  assert.equal(pm?.next.track, "pm");
});

const fixtureArticles: LearnArticle[] = [
  {
    slug: "case-maths-basics",
    title: "Case maths basics",
    track: "consulting",
    category: "how-to",
    tags: ["quant", "estimation"],
    source: "Fixture",
    related_case_types: ["pricing"],
    summary: "Maths summary",
    body: "Body",
  },
  {
    slug: "synthesis-structure",
    title: "Synthesis structure",
    track: "consulting",
    category: "framework",
    tags: ["synthesis"],
    source: "Fixture",
    related_case_types: ["growth"],
    summary: "Synthesis summary",
    body: "Body",
  },
];

const fixtureJourneys: Journey[] = [
  {
    id: "integrated-consulting",
    title: "Integrated Consulting Journey",
    track: "consulting",
    source: "Fixture",
    modules: [
      {
        id: "mod-quant",
        title: "Case maths & estimation",
        order: 1,
        summary: "Build quant fluency.",
        learn: ["case-maths-basics"],
        prerequisites: [],
        practice: ["varied"],
        checkpoint: [{ question: "Why check units?" }],
      },
      {
        id: "mod-synth",
        title: "Executive synthesis",
        order: 2,
        summary: "Lead with the recommendation.",
        learn: ["synthesis-structure"],
        prerequisites: ["mod-quant"],
        practice: ["third"],
        checkpoint: [{ question: "What goes first?" }],
      },
    ],
  },
];

test("weak skill recommends the journey module that teaches it, while sound skills and blind retests do not", () => {
  const weak = recommend(profile([1, 2, 1]), [base, varied], 2 * day, new Set(), {
    journeys: fixtureJourneys,
    articles: fixtureArticles,
    track: "consulting",
  });
  assert.equal(weak?.journeyModule?.journeyId, "integrated-consulting");
  assert.equal(weak?.journeyModule?.moduleId, "mod-quant");
  assert.equal(weak?.journeyModule?.skill, "quant");
  assert.match(weak?.journeyModule?.reason ?? "", /quant average is 1\.3\/4/);

  // Sound skills (>= 3/4) do not trigger a remedial journey module.
  const sound = recommend(profile([3, 4, 3], 4), [base, varied], 2 * day, new Set(), {
    journeys: fixtureJourneys,
    articles: fixtureArticles,
    track: "consulting",
  });
  assert.equal(sound?.journeyModule, null);

  // A due blind retest suppresses journeyModule so it cannot reveal the retest skill.
  const dueRetest = recommend(profile([3, 3, 2], 1), [base, third, varied], 4 * day, new Set(), {
    journeys: fixtureJourneys,
    articles: fixtureArticles,
    track: "consulting",
  });
  assert.equal(dueRetest?.journeyModule, null);
  assert.doesNotMatch(dueRetest?.reason ?? "", /quant|synthesis/);

  // Zero journeys present returns journeyModule: null.
  const emptyJourneys = recommend(profile([1, 1, 1]), [base, varied], 2 * day, new Set(), {
    journeys: [],
    articles: fixtureArticles,
  });
  assert.equal(emptyJourneys?.journeyModule, null);
});
