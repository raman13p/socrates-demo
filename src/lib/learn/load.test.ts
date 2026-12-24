import assert from "node:assert/strict";
import { mkdirSync, mkdtempSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import test from "node:test";
import { loadLearnArticle, loadLearnArticles, parseLearnArticle } from "./load";

const VALID_ARTICLE = `---
title: "MECE issue trees"
track: "consulting"
category: "framework"
tags: ["structuring", "hypothesis"]
source: "Sample Casebook 2026, PDF p. 10"
related_case_types: ["profitability", "operations"]
---

## What it is

An issue tree splits a question into distinct branches without gaps.

## Steps

1. State the client objective.
2. Break the objective into mutually exclusive branches.
`;

test("loadLearnArticles validates every article in content/learn", () => {
  const articles = loadLearnArticles();
  assert.ok(articles.length >= 100, `Expected at least 100 articles, got ${articles.length}`);
  assert.ok(articles.some(article => article.track === "consulting"));
  assert.ok(articles.some(article => article.track === "pm"));
  for (const article of articles) {
    assert.ok(article.title.length > 0);
    assert.ok(article.summary.length > 0, `Missing summary for ${article.track}/${article.slug}`);
    assert.ok(article.body.length > 0);
  }
});

test("loadLearnArticle loads an existing article and rejects unknown or unsafe slugs", () => {
  const article = loadLearnArticle("consulting", "mece-issue-trees");
  assert.ok(article);
  assert.equal(article.title, "MECE issue trees");
  assert.equal(article.track, "consulting");
  assert.match(article.summary, /issue tree/i);

  assert.equal(loadLearnArticle("consulting", "does-not-exist"), null);
  assert.equal(loadLearnArticle("unknown", "mece-issue-trees"), null);
  assert.equal(loadLearnArticle("consulting", "../index"), null);
  assert.equal(loadLearnArticle("consulting", "Bad_Slug"), null);
});

test("parseLearnArticle extracts summary and metadata cleanly", () => {
  const parsed = parseLearnArticle(VALID_ARTICLE, { slug: "mece-issue-trees", track: "consulting" });
  assert.equal(parsed.slug, "mece-issue-trees");
  assert.equal(parsed.track, "consulting");
  assert.equal(parsed.category, "framework");
  assert.deepEqual(parsed.tags, ["structuring", "hypothesis"]);
  assert.equal(parsed.summary, "An issue tree splits a question into distinct branches without gaps.");
});

test("parseLearnArticle fails loudly on bad front matter", () => {
  assert.throws(
    () => parseLearnArticle("## No front matter\n\nBody text.", { slug: "missing-fm" }),
    /missing valid YAML front matter/i,
  );

  assert.throws(
    () => parseLearnArticle(VALID_ARTICLE.replace('category: "framework"', 'category: "essay"'), { slug: "bad-cat" }),
  );

  assert.throws(
    () => parseLearnArticle(VALID_ARTICLE.replace('"structuring"', '"not-a-real-skill"'), { slug: "bad-tag" }),
  );

  assert.throws(
    () => parseLearnArticle(VALID_ARTICLE.replace('"profitability"', '"unknown-type"'), { slug: "bad-case-type" }),
  );

  assert.throws(
    () => parseLearnArticle(VALID_ARTICLE.replace('source: "Sample Casebook 2026, PDF p. 10"\n', ""), { slug: "no-source" }),
  );

  assert.throws(
    () => parseLearnArticle(
      VALID_ARTICLE.replace('category: "framework"', 'category: "framework"\nextra_key: "boom"'),
      { slug: "extra-field" },
    ),
  );

  assert.throws(
    () => parseLearnArticle(VALID_ARTICLE, { slug: "wrong-track", track: "pm" }),
    /track mismatch/i,
  );

  assert.throws(
    () => parseLearnArticle(VALID_ARTICLE.split("## What it is")[0], { slug: "empty-body" }),
    /empty body/i,
  );
});

test("loadLearnArticles fails loudly when a file on disk has invalid front matter", () => {
  const dir = mkdtempSync(join(tmpdir(), "socrates-learn-test-"));
  try {
    mkdirSync(join(dir, "consulting"), { recursive: true });
    writeFileSync(
      join(dir, "consulting", "broken.md"),
      `---\ntitle: "Broken"\ntrack: "consulting"\ncategory: "framework"\ntags: ["made-up"]\nsource: "Book"\nrelated_case_types: ["profitability"]\n---\n\nBody.`,
    );
    assert.throws(() => loadLearnArticles(dir));
    assert.throws(() => loadLearnArticle("consulting", "broken", dir));
  } finally {
    rmSync(dir, { recursive: true, force: true });
  }
});
