---
title: "Choosing AI models for product tasks"
track: "pm"
category: "how-to"
tags: ["business-judgement", "prioritisation", "hypothesis", "unit-economics"]
source: "IIMA Product Mindset 2026–27, PDF p. 118"
related_case_types: ["product-strategy", "product-design", "profitability"]
---

## What it is

Different AI models serve different product tasks. Small language models may be suitable for narrow, frequent text tasks. Larger general-purpose or reasoning models may handle a broader range of requests. Multimodal systems process inputs such as text and images, and specialised models can support speech or visual generation.

## When to use it

When deciding which model to use for a feature or whether different tasks should be routed to different models.

## Steps

1. Define the task, input modality, quality threshold and response time requirement.
2. Shortlist models whose capabilities and data-handling arrangements fit those requirements.
3. Compare them on representative tasks using a consistent evaluation.
4. Estimate serving costs at expected usage volumes, including unsuccessful attempts.
5. Consider task-based routing and escalation to a more capable model where justified.

## Worked mini example

An inbox product has 10,000 classification requests and 1,000 complex drafting requests a month. A smaller model meets the classification target at ₹0.20 per request. A more capable model is needed for drafting and costs ₹2 per request. Routing by task costs ₹4,000 monthly, compared with ₹22,000 if every request uses the more expensive model, assuming equal retry rates.

## Common mistakes

- Selecting a model solely on a public benchmark or its size.
- Assuming a model that handles text can also interpret images or audio.
- Ignoring response time, privacy requirements and the cost of failed requests.
