---
title: "Security, resilience and product governance"
track: "pm"
category: "framework"
tags: ["business-judgement", "product-sense", "prioritisation", "metrics-definition"]
source: "IIMA Product Mindset 2026–27, PDF pp. 137–138"
related_case_types: ["product-strategy", "product-design", "operations"]
---

## What it is

Product trust depends on the user's confidence that a service protects their information, reliably delivers its core function and operates responsibly. Security concerns protection and access. Resilience concerns continuity and recovery during disruption. Governance concerns responsibility for decisions, transparency and their effects on people.

## When to use it

When planning a product that handles sensitive information, important transactions or automated decisions, and when prioritising reliability work against new features.

## Steps

1. List the promises the product makes to users and the harms that could result from failures.
2. Identify appropriate access controls, data-handling safeguards and clear user communication.
3. Define the core functions that must survive disruptions and how recovery will work.
4. Establish ownership, decision review and ways for users to report or challenge errors.
5. Monitor outcome measures, such as unauthorised access incidents, failed transactions and time to recover.

## Worked mini example

A digital student ID app must grant building access during network outages. A proposed time-limited offline credential helps preserve access, while lost-device revocation and expiry limit misuse. The team tests the design during a simulated outage and measures successful legitimate entry, rejected stale credentials and recovery time when connectivity returns.

## Common mistakes

- Tracking engagement while overlooking the harm caused by failures.
- Collecting more personal data than the feature requires.
- Treating ownership of user-impacting decisions as someone else's responsibility.
