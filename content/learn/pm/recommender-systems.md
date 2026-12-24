---
title: "Recommender systems and cold starts"
track: "pm"
category: "concept"
tags: ["product-sense", "metrics-definition", "hypothesis", "business-judgement"]
source: "IIMA Product Mindset 2026–27, PDF p. 85"
related_case_types: ["product-design", "product-metrics", "growth"]
---

## What it is

Recommendations help users find relevant items. Content-based methods match item attributes to a user's observed preferences. Collaborative filtering learns from interaction patterns across users and items. Hybrid systems combine signals from several approaches.

## When to use it

When a product has a large catalogue and users struggle to make useful discoveries, or when evaluating improvements to personalised ranking.

## Steps

1. Define what a relevant recommendation means for users and the business.
2. Identify available item attributes and meaningful interaction signals.
3. Choose an approach and plan how to recommend items to new users or surface new inventory with little interaction history.
4. Evaluate ranking quality and diversity with representative data.
5. Test user outcomes online, tracking guardrails for repetitive recommendations and concentrated exposure.

## Worked mini example

A learning app has 200 courses. A new user selects accounting and beginner level, so the app initially ranks courses using these attributes. Over time, it incorporates course completions from learners with similar histories. In a pilot, weekly course starts rise from 400 to 460 (15%), but course completions remain at 200. The team investigates whether the new ranking encourages low-value clicks.

## Common mistakes

- Relying entirely on historical interactions for new users or new items.
- Optimising clicks while ignoring satisfaction and meaningful completion.
- Recommending only items from the user's most common category.
