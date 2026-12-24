---
title: "AI product evaluations"
track: "pm"
category: "how-to"
tags: ["hypothesis", "metrics-definition", "business-judgement", "quant"]
source: "IIMA Product Mindset 2026–27, PDF p. 56"
related_case_types: ["product-metrics", "product-design"]
---

## What it is

An AI evaluation (eval) measures the quality of a system on defined tasks using expected outcomes or a scoring rubric. Offline evaluations compare versions on a controlled dataset; online measures capture performance and user outcomes after deployment.

## When to use it

When introducing an AI feature, changing its model or prompt, or investigating a suspected regression. Outputs can vary even when the input is identical.

## Steps

1. Define what successful completion means and establish release thresholds before comparing versions.
2. Assemble representative, privacy-safe examples, including difficult inputs and known failures. Keep a held-out set for evaluation.
3. Score outputs against a consistent rubric using human reviewers, deterministic checks where possible, or a model judge calibrated against human ratings.
4. Compare aggregate and segment-level results with the existing version. Include uncertainty and serious individual failures.
5. Monitor production quality and add new failure patterns to future evaluations.

## Worked mini example

A document assistant must correctly extract invoice totals on at least 95% of 200 held-out invoices and at least 90% in each document format. It gets 192 correct overall (96%), but only 17 of 20 handwritten invoices correct (85%). The candidate version misses the second criterion, so the team keeps handwritten invoices on the previous workflow and investigates those failures.

## Common mistakes

- Repeatedly tuning on the held-out evaluation data.
- Equating high engagement with correct outputs.
- Accepting a model judge's ratings without checking agreement with reliable labels.
