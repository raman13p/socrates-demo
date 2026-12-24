---
title: "Counter metrics and experiment guardrails"
track: "pm"
category: "concept"
tags: ["metrics-definition", "business-judgement", "hypothesis", "quant"]
source: "IIMA Product Mindset 2026–27, PDF p. 49"
related_case_types: ["product-metrics", "product-strategy", "growth"]
---

## What it is

A counter metric detects harm that may accompany an improvement in the target measure. A guardrail defines an acceptable limit for an adverse outcome and specifies what happens if the limit is breached.

## When to use it

When designing an experiment, changing incentives or deciding whether to expand a release.

## Steps

1. Define the main outcome and how it will be measured.
2. Consider ways the metric could increase while customer or business value deteriorates.
3. Select counter metrics that detect those scenarios.
4. Set acceptable limits, measurement windows and stop or rollback actions before observing results.
5. Evaluate the target and counter metrics together.

## Worked mini example

A grocery app tests discounting to encourage repeat orders. It agrees that contribution per order must stay above ₹25. Orders per customer rise from 2 to 2.5 per month (25%), while contribution falls from ₹32 to ₹18. The experiment breaches the guardrail. Stop the promotion and test more targeted discounts.

## Common mistakes

- Tracking only the metric the team is rewarded for.
- Choosing guardrail limits after seeing an attractive result.
- Monitoring a harmful change without agreement on what action follows.
