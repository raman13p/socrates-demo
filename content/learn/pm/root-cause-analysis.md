---
title: "Root cause analysis for product metrics"
track: "pm"
category: "framework"
tags: ["root-cause-tree", "funnel", "hypothesis", "metrics-definition", "prioritisation"]
source: "IIMB Sigma PM Case Book 2026–27, PDF pp. 62–63"
related_case_types: ["root-cause", "product-metrics", "operations"]
---

## What it is

Product root cause analysis is a structured investigation into why a metric moved. It combines segmentation, journey analysis and evidence about internal changes and external events.

## When to use it

When a previously stable indicator drops, spikes or diverges from expectations.

## Steps

1. Confirm the metric definition, data quality, period and scale of the movement.
2. Determine whether the change is sudden, gradual or recurring. Segment by platform, user group, geography and other relevant dimensions.
3. Break the metric into a funnel or driver tree and locate the largest change.
4. Form hypotheses involving releases, availability, business changes, seasonality, competition or user-mix shifts.
5. Prioritise likely causes that can be tested quickly. Compare logs, cohort behaviour and timelines.
6. Recommend an evidence-based fix and monitor the affected metric and guardrails.

## Worked mini example

Weekly successful event bookings fall from 4,000 to 3,000. Visits remain at 10,000, so visit-to-booking conversion fell from 40% to 30%. Segmenting reveals that the decline is concentrated on Android after a release. Checkout error logs show a new payment validation error. Verify the timing and reproduce the error, then roll back or patch it. Track booking conversion and payment failures during recovery.

## Common mistakes

- Jumping to a solution based solely on the date of a release.
- Ignoring a change in tracking or metric definition.
- Investigating aggregate trends after a specific affected cohort is identified.
