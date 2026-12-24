---
title: "Agentic AI and workflow design"
track: "pm"
category: "framework"
tags: ["structuring", "hypothesis", "business-judgement", "prioritisation"]
source: "IIMA Product Mindset 2026–27, PDF pp. 130–133"
related_case_types: ["product-strategy", "product-design", "operations"]
---

## What it is

An AI agent pursues a defined objective by choosing actions, invoking available tools and examining results to decide what to do next. A conventional workflow follows predefined steps and rules. The design choice depends on how variable the required actions are, the reliability needed and the consequences of errors.

## When to use it

When a repeated task requires context-dependent decisions across multiple steps or applications, with measurable completion criteria and manageable consequences of mistakes.

## Steps

1. Describe the user goal, available actions and a verifiable completion condition.
2. Identify which parts have predictable rules and which need adaptive decisions.
3. Bound the agent's permissions, time, cost and number of attempts.
4. Specify review points, failure recovery and escalation paths.
5. Compare successful task completion, error severity and response time with the existing workflow.

## Worked mini example

A facilities team processes 200 maintenance requests weekly. A rule routes 150 straightforward requests to the right team. An agent handles the other 50 by checking location information and previous tickets, correctly proposing assignments for 42. The eight unresolved requests go to an operator. The product team also checks that no tickets are changed without the required permission.

## Common mistakes

- Giving an agent a broad goal with no measurable stopping condition.
- Using autonomous decisions for simple routing that can be handled with rules.
- Assuming feedback automatically improves the underlying model.
