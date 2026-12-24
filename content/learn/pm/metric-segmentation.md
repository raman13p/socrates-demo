---
title: "Segmenting metrics and detecting mix shifts"
track: "pm"
category: "how-to"
tags: ["metrics-definition", "quant", "hypothesis", "root-cause-tree"]
source: "IIMA Product Mindset 2026–27, PDF pp. 50–51"
related_case_types: ["root-cause", "product-metrics", "growth"]
---

## What it is

Segmentation breaks a metric down by meaningful groups such as tenure, platform, location, channel or product version. It can expose concentrated problems and changes in the composition of the total population.

## When to use it

When aggregate behaviour changes unexpectedly or hides important differences among users.

## Steps

1. Verify that the metric's definition and instrumentation stayed consistent.
2. Choose dimensions that could explain the observed movement.
3. Calculate the metric and sample sizes for each segment in comparable periods.
4. Examine changes in segment performance and in each segment's share of the population.
5. Investigate affected groups using logs, research or controlled experiments.

## Worked mini example

Returning users initially account for 80 of 100 visits and convert at 50%, while 20 new-user visits convert at 10%. Overall conversion is 42%. Later, each segment contributes 50 visits. Returning conversion improves to 52% and new-user conversion to 12%, but overall conversion drops to 32%. The changed traffic mix explains the aggregate decline despite higher conversion within both groups.

## Common mistakes

- Comparing groups with inconsistent observation windows.
- Averaging percentages without weighting for denominator size.
- Treating a concentrated decline as proof of a specific cause without investigation.
