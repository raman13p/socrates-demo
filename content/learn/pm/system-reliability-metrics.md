---
title: "System reliability and performance metrics"
track: "pm"
category: "concept"
tags: ["metrics-definition", "quant", "business-judgement", "prioritisation"]
source: "IIMA Product Mindset 2026–27, PDF pp. 142, 144"
related_case_types: ["product-metrics", "operations", "root-cause"]
---

## What it is

Availability measures whether a service can be used when needed. Reliability measures whether it performs its intended function correctly over time. Latency measures the time required for an operation, and throughput measures completed work per unit of time. Fault tolerance and redundant components help systems continue operating during failures.

## When to use it

When defining infrastructure-related product goals, assessing an incident or evaluating trade-offs between service quality and operating cost.

## Steps

1. Identify a critical user operation and define what constitutes a successful response.
2. Choose indicators for availability, correctness and response time, including slow-tail latency.
3. Set measurable service-level objectives and a measurement window.
4. Monitor performance at peak load and investigate where failures or delays occur.
5. Prioritise improvements according to the impact on user outcomes and remaining error budget.

## Worked mini example

An appointment service targets 99.9% successful responses over 100,000 valid reservation requests in a month. That permits 100 unsuccessful responses. It records 140 failures, achieving 99.86% and exceeding the error budget by 40 requests. Even if typical response time looks healthy, the team looks at the slowest responses and prioritises the source of failure.

## Common mistakes

- Reporting uptime alone while requests return incorrect results.
- Using only average response time, which may hide consistently slow experiences for some users.
- Counting invalid and valid requests together without defining the denominator.
