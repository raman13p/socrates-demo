---
title: "Language model sampling parameters"
track: "pm"
category: "concept"
tags: ["hypothesis", "product-sense", "metrics-definition", "business-judgement"]
source: "IIMA Product Mindset 2026–27, PDF p. 117"
related_case_types: ["product-design", "product-metrics"]
---

## What it is

Sampling controls how a generative language model selects its next token. Temperature changes the sharpness of the probability distribution. Top-k restricts the candidates to a chosen number of high-probability tokens, while top-p limits candidates to a set whose cumulative probability reaches a threshold. Available controls vary by model.

## When to use it

When repeated model responses are too variable or too uniform for the task, such as classifying requests or suggesting creative alternatives.

## Steps

1. Decide whether the use case benefits primarily from consistent output or diversity.
2. Choose a supported sampling control and start from a reasonable baseline.
3. Compare candidate settings on representative prompts, repeating each prompt.
4. Measure accuracy, adherence to format and diversity as relevant.
5. Save the selected configuration and monitor production responses.

## Worked mini example

A helpdesk classifier labels 40 fixed messages five times under each of two settings. A lower-temperature setting produces the expected category on 188 of 200 attempts (94%), while a higher setting succeeds on 176 (88%). Assuming other factors are equal, the lower setting is preferable for this classification task. A separate brainstorming feature might value diversity more strongly.

## Common mistakes

- Expecting a low temperature to guarantee truth or identical responses.
- Changing every sampling parameter simultaneously, making results difficult to interpret.
- Using the same configuration for every task without evaluation.
