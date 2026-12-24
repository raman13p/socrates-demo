---
title: "Machine learning training and evaluation"
track: "pm"
category: "concept"
tags: ["hypothesis", "quant", "metrics-definition", "business-judgement"]
source: "IIMA Product Mindset 2026–27, PDF pp. 82–89"
related_case_types: ["product-design", "product-metrics", "product-strategy"]
---

## What it is

Machine learning learns patterns from data to produce predictions or decisions. Supervised learning uses labelled examples; unsupervised learning discovers patterns in unlabelled data; reinforcement learning uses feedback from actions and rewards. Self-supervised methods derive training signals from the data itself.

## When to use it

When considering a prediction or automation feature whose inputs, outputs or quality requirements are difficult to capture with simple rules.

## Steps

1. Identify the product task, baseline solution and observable measure of success.
2. Determine whether useful training data and labels exist, with appropriate consent and coverage.
3. Separate training, validation and test data in a way that reflects future use and avoids leakage.
4. Train candidate models, compare them using validation data and evaluate the selected model on held-out data.
5. Monitor quality, latency, costs and changes in input data after launch; plan a fallback.

## Worked mini example

A parcel app predicts delivery delays. From 10,000 historical deliveries it allocates 7,000 earlier deliveries to training, 1,500 to validation and 1,500 of the most recent to testing. The rule-based baseline misses 80 of 200 delayed parcels in the test period, while the chosen model misses 50. Recall improves from 60% to 75%; the team still checks false alerts and notification costs before launch.

## Common mistakes

- Including information in training that becomes available only after the decision.
- Reusing test data for model selection.
- Ignoring data drift and subgroup performance after deployment.
