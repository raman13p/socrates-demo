---
title: "Large language models and tokens"
track: "pm"
category: "concept"
tags: ["product-sense", "business-judgement", "hypothesis"]
source: "IIMA Product Mindset 2026–27, PDF pp. 115–116"
related_case_types: ["product-design", "product-strategy"]
---

## What it is

A large language model learns relationships between tokens from training data. Tokens represent pieces of text and other input data as numerical identifiers. Transformer-based language models use attention to relate information across the supplied context. Many generate text by repeatedly predicting a distribution over possible next tokens and selecting one.

## When to use it

When assessing an AI text feature, especially one that needs to interpret instructions, produce explanations or use supplied context.

## Steps

1. Identify the desired input and output, such as a summary of a support conversation.
2. Specify which context the model needs and estimate input and output token counts.
3. Check whether the information fits within the model's supported context.
4. Evaluate whether generated answers reflect the supplied evidence and meet the user's requirements.
5. Budget for token usage, response time and validation.

## Worked mini example

A course platform generates revision notes. A hypothetical session uses 1,500 input tokens and produces 500 output tokens. At assumed rates of ₹200 per million input tokens and ₹800 per million output tokens, generation costs ₹0.30 + ₹0.40 = ₹0.70 per session. A longer prompt may improve accuracy, but the team measures that against the additional processing cost.

## Common mistakes

- Assuming a token always represents an entire word.
- Taking fluent output as evidence of factual accuracy.
- Ignoring the amount of context available to the model.
