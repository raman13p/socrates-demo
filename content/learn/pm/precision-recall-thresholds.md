---
title: "Precision, recall and decision thresholds"
track: "pm"
category: "concept"
tags: ["quant", "metrics-definition", "business-judgement"]
source: "IIMA Product Mindset 2026–27, PDF pp. 57–58"
related_case_types: ["product-metrics", "product-strategy"]
---

## What it is

Precision and recall quantify different errors in classification. If TP is a correctly flagged positive, FP is an incorrectly flagged negative and FN is a missed positive, precision = TP / (TP + FP) and recall = TP / (TP + FN). A score threshold controls which predictions trigger an action.

## When to use it

When a product classifies content, identifies likely defects or decides whether to route an item for review. The cost of a false alarm and the cost of a missed event may be different.

## Steps

1. Specify the positive class and assemble labelled evaluation data.
2. Count TP, FP and FN for each proposed threshold.
3. Compute precision and recall at those thresholds. A denominator of zero makes the corresponding measure undefined.
4. Decide which error is more costly, given user consequences and review capacity.
5. Select a threshold on validation data and verify performance on a separate test set, including key user groups.

## Worked mini example

A manufacturer screens 1,000 packages containing 60 defective units. Its detector flags 50 packages, including 42 genuine defects. Precision is 42/50 = 84%; recall is 42/60 = 70%. A lower threshold flags 80, including 54 defects: precision falls to 67.5% and recall rises to 90%. If manual inspection is inexpensive and missed defects are costly, the second setting may be preferable.

## Common mistakes

- Using overall accuracy alone when events are rare.
- Assuming a score of 0.9 automatically represents a calibrated 90% probability.
- Choosing a threshold without considering downstream capacity or outcomes.
