---
title: "Digital payment onboarding and transaction success"
track: "pm"
category: "framework"
tags: ["funnel", "metrics-definition", "product-sense", "quant"]
source: "IIMA Product Mindset 2026–27, PDF pp. 153–155"
related_case_types: ["product-metrics", "root-cause", "product-design"]
---

## What it is

A payment product must first help users become eligible to transact, then reliably complete transactions and resolve failures. Verification, account linking, payment initiation, authorisation and settlement may each have different failure modes. Approval and settlement measure distinct events.

## When to use it

When diagnosing a decline in first payments, investigating abandoned onboarding or improving transaction reliability.

## Steps

1. Map the relevant customer or merchant journey, including verification and account linking.
2. Define the denominator and success condition at each stage.
3. Segment failures by payment method, provider, platform and error reason.
4. Separate declines caused by user decisions from technical and authorisation errors.
5. Measure the effect of changes on successful payments, disputes, support requests and settlement quality.

## Worked mini example

Of 1,000 new users, 800 finish verification, 600 link an account and 500 attempt a first payment. Of those attempts, 450 are authorised and 440 settle successfully. Authorisation is 90% and settled first-payment activation is 44% of sign-ups. The product team investigates the large verification-to-linking drop and the 10 authorised transactions that did not settle.

## Common mistakes

- Counting initiated transactions as completed payments.
- Removing necessary verification controls to improve conversion.
- Grouping repeated attempts and unique users in the same conversion denominator.
