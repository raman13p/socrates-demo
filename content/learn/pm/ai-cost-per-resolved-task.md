---
title: "AI cost per resolved task"
track: "pm"
category: "concept"
tags: ["unit-economics", "quant", "metrics-definition", "business-judgement"]
source: "IIMA Product Mindset 2026–27, PDF pp. 61–62"
related_case_types: ["pricing", "profitability", "product-metrics"]
---

## What it is

Cost per resolved task is the total cost of attempting work divided by the number of tasks completed successfully. It includes failed attempts, retries, tool calls and relevant escalation costs. Quality, waiting time and serving cost jointly constrain the product experience.

## When to use it

When comparing AI architectures, deciding usage limits or pricing, or evaluating whether automation improves unit economics.

## Steps

1. Define a resolved task with an observable success condition.
2. Total the serving costs for all attempts over the same period.
3. Divide that total by confirmed resolutions. Break results down by task complexity and usage segment.
4. Compare quality and tail latency (such as the 95th percentile) alongside cost.
5. Test lower-cost routing, safe reuse of suitable results, narrower task scope or usage-linked pricing.

## Worked mini example

A summarisation service handles 1,000 requests with ₹1,800 of model spending, ₹400 of retry costs and ₹600 of review costs. It successfully completes 800 tasks. The cost per resolved task is ₹2,800/800 = ₹3.50. A revised design costs ₹2,250 and resolves 750 tasks (₹3 per resolution); the team must also assess the drop in completion rate from 80% to 75%.

## Common mistakes

- Dividing expenditure by total attempts while calling it cost per success.
- Judging model options using cost alone.
- Using average usage to price a plan without checking heavy-user economics.
