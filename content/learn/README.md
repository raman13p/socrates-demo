# Learn articles

Short, paraphrased lessons for case-interview preparation. Each article covers a single concept or method and includes an original worked mini example.

## Format

Store articles at `content/learn/<track>/<slug>.md`. Use a lowercase, hyphenated slug. The track directory must match the front matter.

Each Markdown file starts with YAML front matter:

```yaml
---
title: "Profitability trees"
track: "consulting"
category: "framework"
tags: ["profit-tree", "structuring", "quant"]
source: "IIMB ICON Casebook and Industry Reports 2026–27, Vol. 16(a), PDF p. 24"
related_case_types: ["profitability", "cost-reduction"]
---
```

- `track` is `consulting` or `pm`.
- `category` is `framework`, `concept`, `how-to` or `glossary`.
- `tags` is a list of skills and frameworks from [the taxonomy](../taxonomy.md).
- `source` identifies the book and the one-based PDF page numbers, including the cover in the count.
- `related_case_types` is a list of case types from the taxonomy.

Use the following Markdown sections in the body:

- What it is
- When to use it
- Steps
- Worked mini example
- Common mistakes

Summarise source material in your own words. Keep examples hypothetical and calculate them explicitly. Mark uncertain source information `[UNCLEAR]` where needed. Cite the source without reproducing long passages or case solutions.

## Index

`index.json` is a JSON array, with one entry per article (sorted by track and slug). Each entry contains `slug`, `title`, `track`, `category` and `tags`. The pair `(track, slug)` identifies the Markdown file. Keep the index in sync whenever an article is added, renamed or updated.

## Batches

The first eight batches contain 120 articles covering the IIMB ICON consulting and Sigma PM primers, selected industry concepts, digital estimation assumptions and IIMA Product Mindset product fundamentals, AI evaluation, generative AI, system design, go-to-market planning, monetisation and sector-specific product metrics, plus consulting case-solving techniques, competitive strategy and financial analysis from IIMA, IIMC, Chicago Booth and Wharton. See [T-022](../../tasks/T-022-learn-content.md) for the next source sections.
