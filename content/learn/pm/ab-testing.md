---
title: "A/B testing product changes"
track: "pm"
category: "how-to"
tags: ["hypothesis", "quant", "metrics-definition", "business-judgement"]
source: "IIMA Product Mindset 2026–27, PDF pp. 52–54"
related_case_types: ["product-design", "product-metrics", "growth"]
---

## What it is

An A/B test randomly assigns eligible users to a control experience or a changed experience, then compares defined outcomes. Random assignment helps estimate the causal effect of the change.

## When to use it

When there is sufficient traffic and a product decision depends on whether a proposed change improves a measurable outcome.

## Steps

1. State the proposed change, expected impact and reason.
2. Define the primary metric, guardrails, target population and assignment unit.
3. Choose the minimum meaningful effect, sample size and planned test duration in advance.
4. Randomly assign participants, maintain consistent exposure and verify instrumentation.
5. Compare effect size and statistical uncertainty against the decision criteria and guardrails. Record the result and decide whether to release, revise or collect further evidence.

## Worked mini example

A ticketing app tests a shorter registration form with 2,000 eligible users per arm. The control has 800 completed bookings (40%), versus 900 (45%) in the variant. This is a 5-percentage-point gain, or 12.5% relative improvement. If the planned analysis supports the effect and payment errors remain within the agreed limit, the team can expand the rollout.

## Common mistakes

- Stopping the test as soon as the result looks favourable.
- Confusing relative lift with percentage-point change.
- Changing several unrelated features at once when the goal is to identify one change's effect.
