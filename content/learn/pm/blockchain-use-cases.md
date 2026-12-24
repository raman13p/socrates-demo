---
title: "Assessing blockchain use cases"
track: "pm"
category: "framework"
tags: ["business-judgement", "structuring", "cost-benefit", "product-sense"]
source: "IIMA Product Mindset 2026–27, PDF pp. 101–105"
related_case_types: ["product-strategy", "new-product", "supply-chain"]
---

## What it is

A blockchain is a shared ledger maintained by multiple participants. Cryptographic links and agreed rules for accepting updates make prior recorded transactions difficult to alter unnoticed. Participation can be open or restricted. Smart contracts are programs that execute specified rules on the ledger.

## When to use it

When independent organisations need to maintain a common history of transactions and relying on one party's database creates meaningful coordination or trust problems.

## Steps

1. Determine who records, verifies and reads the data and whether their interests differ.
2. Assess whether an ordinary shared database, audit log or trusted intermediary solves the problem.
3. If shared validation adds value, specify permissions, governance and the process for correcting errors.
4. Evaluate throughput, cost, usability and confidentiality, including the reliability of inputs from external sources.
5. Pilot the workflow and compare reconciliation effort and adoption with the baseline.

## Worked mini example

Three independent exporters reconcile 500 shipment records a month. Ten percent require 30 minutes of manual reconciliation, or 25 hours monthly. A shared ledger pilot reduces exceptions to 4% (10 hours), saving 15 hours. The team compares those savings with integration and governance costs and tests whether a conventional shared audit log achieves the same effect.

## Common mistakes

- Assuming a tamper-evident record proves the original physical event was reported accurately.
- Underestimating participant onboarding and governance effort.
- Putting sensitive or frequently corrected information into an immutable record without a suitable design.
