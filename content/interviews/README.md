# Interview plans

Add one `content/interviews/<case-id>.yaml` beside these examples. Run
`npm run interviews:check` before submitting. The filename, catalog ID,
`case.md` ID and `case_id` must agree. Both the catalog and case must say
`visually_verified` and `clean`. Missing or invalid plans stay off both lists.
Restart the server or rebuild after adding files.

Use the existing plans as templates. All fields below are required. IDs use
lowercase letters, digits, hyphens and underscores. Fact and exhibit IDs must
be unique within a plan.

- `case_id` identifies the case. The prompt and solution branches come from
  the standard Markdown sections.
- `facts` contains one or more records with `id`, `stage`, `text` and `topics`.
  Copy a contiguous passage verbatim from clarifying information or an
  interviewer reply. Only include facts safe to reveal. A question must
  contain at least one topic (case-insensitive substring) and reach the
  specified stage or later.
- `exhibits` is a list of tables. Use `[]` when none are safe. Each has an
  `id` such as `table-1` for `### Table 1`, a release `stage` and `cells`.
  Supply only the rows a candidate may request, each as a list of strings
  starting at the first column. Quote numeric cells. Omit worked rows and
  stop before answer columns. The room displays exactly those cells.
- `key_numbers` lists `label`, `value`, `unit` and `tolerance` for each
  maths reference. Quote exact tokens including commas, decimal places
  and percent signs, e.g. `{label: Net margin, value: "25%", unit: "%", tolerance: 0.05}`.
  The report uses a fixed relative tolerance of 0.05 and distinguishes percentages
  from other values. Use `[]` for cases without numerical references.
- `probes` maps each stage (`clarify`, `structure`, `analysis`, `maths`,
  `synthesis`) to two to four questions. The first opens the stage. Each
  question must end in a single question mark and avoid giving away answers.
- `synthesis_points` lists private takeaways for the final recommendation.
  Keep them out of probes, facts and exhibit cells.

Review every release decision against the source. Validation checks text,
cells and numeric tokens but cannot judge whether a passage gives away
the solution.

## Optional interviewer settings

- Set top-level `style` to `candidate-led` or `interviewer-led`. Profitability
  and market-entry cases default to candidate-led. Other case types default
  to interviewer-led.
- Add `brainstorm` under `probes` to replace the default questions about
  alternatives and trade-offs. This stage follows maths and precedes synthesis.
- Set `required: true` on a fact only if every candidate needs it when
  entering its stage. Leave it unset for facts available only on request.
  Required clarification facts are appended to the opening prompt.
