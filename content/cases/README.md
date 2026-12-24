# Case file format

> The 20 demo cases here come from casebook text that was transcribed and then checked by eye against the page.

One folder per case. Everything a model needs must be in **text**; images are kept only to check transcriptions.

```
content/
  cases/
    iimb-2024-consulting-017/
      case.md        ← everything in text
      images/        ← tree.png, exhibit-1.png …
  index.csv          ← one row per case
  source-pdfs/       ← the original PDFs
```

## Case ID

`<source>-<year>-<track>-<number>`, lowercase, e.g. `iimb-2024-consulting-017`, `iima-2023-pm-004`. Original Socrates cases use `orig-<skill>-<letter>`, e.g. `orig-denominator-a`.

## `case.md`

### 1. Metadata (YAML front matter)

```yaml
---
id: iimb-2024-consulting-017
title: Declining profits at a regional bus operator
source_book: IIM Bangalore Consulting Casebook 2024
source_page: 42          # page in the PDF where the case starts
year: 2024
track: consulting        # consulting | pm
case_type: profitability
secondary_types: [cost-reduction]
industry: transportation
industry_group: logistics-transport
skills: [structuring, quant, synthesis]
frameworks: [profit-tree, break-even]
difficulty_est: medium
math_intensity: heavy
format: candidate-led
geography: india
est_minutes: 25
company_style: generic
difficulty: medium       # only if the book gives one; else null
has_tree: true
has_exhibits: true
has_math: true
---
```

Use the [taxonomy](../taxonomy.md) for allowed values and list lengths. Keep the book’s original `industry` and `difficulty`. Omit `industry_group` to derive it from `industry` (fallback `other`). An explicit group overrides the mapping.

Missing new tags become `null` and trigger `W_UNTAGGED`. Use `[]` for a reviewed case with no secondary types or frameworks. Invalid values trigger `E_INVALID_TAG`. In the index, list values use `|` and empty cells represent missing or empty values.

### 2. Sections (fixed headings, in this order; keep a heading even if empty and write `None`)

```markdown
## Prompt
## Clarifying info / facts
## Interviewer–candidate transcript
## Solution / approach
## Recommendation
## Exhibits
```

- **Transcript:** one line per turn, each starting `Interviewer:` or `Candidate:`.
- **Solution tree:** write it as a nested bullet list **and** link the image: `![Solution tree](images/tree.png)`.
- **Exhibits:** tables as Markdown tables plus the image. Charts can be image-only with a one-line description of what they show.

### 3. Accuracy rules

- **Copy numbers exactly**: units, decimals, currency (₹ lakh vs crore). One wrong decimal breaks a case.
- If anything is unreadable or ambiguous, write `[UNCLEAR]` (optionally `[UNCLEAR: 4.5 or 45?]`). Never guess.
- Don't add, fix or "improve" the book's content.

## `index.csv`

One row per case, columns:

`id,title,track,case_type,industry,source_book,source_page,year,difficulty,has_tree,has_exhibits,has_math,path`

`path` is the folder, e.g. `content/cases/iimb-2024-consulting-017`.

### Fields added by the build

| Field | Meaning |
|---|---|
| `source_page_end` | last page of the case in the PDF |
| `edition` | the book's own year label, e.g. `2026-27` (`year` is the first year, from the id) |
| `case_type_source`, `difficulty_source` | the book's label before mapping to the enums above |
| `has_tree`, `has_exhibits`, `has_math` | `true` if present (from the extractor or detected in the text); `null` means not detected, **not** absent |
| `review_status` | `needs_visual_review` until someone checks the case against its page images, then `visually_verified` |
| `review_flags` | the extractor's own notes on what it couldn't verify |
| `qa_status` | `clean` (passes content checks, may have `W_UNTAGGED`), `needs_review` (content warnings) or `error` (breaks this format) |
| `qa_score`, `qa_issues` | review priority and issue codes; details in `content/qa-report.csv` |
| `raw_path` | the raw file this case was built from |

The build also: maps track/case type/difficulty to the enums, fixes ligatures (`ﬁ` → `fi`) and `- •` bullets, writes `None` in empty sections, and drops the extractor's raw page-text dump from Exhibits (it stays in the raw file, where the build uses it to check that every number in the case appears on the page). It never changes words or numbers. Page images are copied into `images/` only where they exist locally (they're gitignored).

`index.csv` has the columns above plus `review_status,qa_status,qa_score`.

**Only `visually_verified` cases may be used as an answer key or shown to students.**

See [`_template/case.md`](_template/case.md) for a filled-in skeleton.
