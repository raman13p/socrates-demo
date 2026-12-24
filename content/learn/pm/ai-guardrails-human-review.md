---
title: "AI guardrails and human review"
track: "pm"
category: "framework"
tags: ["product-sense", "business-judgement", "metrics-definition", "prioritisation"]
source: "IIMA Product Mindset 2026–27, PDF pp. 59–60"
related_case_types: ["product-design", "product-strategy", "product-metrics"]
---

## What it is

AI guardrails define permitted system behaviour and routes for uncertain or sensitive work. Human review can be placed before an action, after a reversible action, or throughout a workflow. Grounding, output validation and abstention reduce unsupported responses.

## When to use it

When AI outputs influence user decisions or trigger actions with meaningful consequences, particularly where errors are difficult to undo.

## Steps

1. Map the AI's potential outputs and actions, then identify their consequences and reversibility.
2. Specify trusted information sources, allowed actions, and circumstances that require abstention or escalation.
3. Decide which tasks can proceed automatically and which need meaningful human approval.
4. Let reviewers inspect the original evidence and override the proposed result.
5. Track unsupported claims, harmful errors, escalation rates and completed tasks across representative scenarios.

## Worked mini example

A procurement assistant proposes supplier records. It may suggest a category for 100 incoming requests, but new payment details require approval and missing supplier evidence triggers escalation. In a pilot, reviewers find 3 unsupported claims in 80 automatically generated proposals (3.75%). If the team's pre-agreed limit is 1%, it tightens validation before expanding automation.

## Common mistakes

- Treating the model's confidence score as sufficient permission to act.
- Designing approval so reviewers simply accept suggestions without seeing evidence.
- Tracking only complaints to estimate the rate of unsupported claims.
