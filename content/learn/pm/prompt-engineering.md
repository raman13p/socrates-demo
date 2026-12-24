---
title: "Prompt engineering for AI features"
track: "pm"
category: "how-to"
tags: ["structuring", "hypothesis", "product-sense", "metrics-definition"]
source: "IIMA Product Mindset 2026–27, PDF pp. 119–120"
related_case_types: ["product-design", "product-metrics"]
---

## What it is

Prompt engineering improves the instructions and context supplied to a generative model. Zero-shot prompting uses instructions alone, while one-shot and few-shot methods include one or several demonstrations. Explicit goals, relevant context and an output format help make responses easier to use and assess.

## When to use it

When an AI feature returns ambiguous, inconsistent or poorly formatted results, or when introducing a new model-assisted workflow.

## Steps

1. Specify the task, intended audience and expected output.
2. Provide relevant input data and clarify how the model should handle missing information.
3. Add a small number of accurate examples if the expected behaviour is difficult to describe.
4. Request a usable format and independently check factual claims or calculations.
5. Test on a held-out set, record the prompt version and compare changes.

## Worked mini example

A feedback analyser initially asks for a summary of every comment. The product team changes the instruction to return a category, urgency and a supporting excerpt, with examples for billing and delivery issues. On 50 held-out comments, correct categories rise from 36 to 43 (72% to 86%). The team separately checks urgency labels before routing tickets automatically.

## Common mistakes

- Adding lengthy instructions without identifying the observed failure.
- Including contradictory or unrepresentative examples.
- Assuming instructions alone can enforce access controls or prevent incorrect answers.
