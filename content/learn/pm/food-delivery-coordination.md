---
title: "Food delivery preparation and dispatch coordination"
track: "pm"
category: "concept"
tags: ["customer-journey", "metrics-definition", "quant", "hypothesis"]
source: "IIMA Product Mindset 2026–27, PDF pp. 161–163"
related_case_types: ["operations", "product-metrics", "root-cause"]
---

## What it is

Food delivery involves coordinating diners, kitchens and delivery partners. Kitchen preparation time, dispatch timing, pickup waits, travel time and handoff determine whether the promised arrival time is achievable. Dispatch choices also affect courier utilisation and delivery cost.

## When to use it

When investigating late deliveries, improving estimated arrival times or deciding how to assign and batch orders.

## Steps

1. Map order acceptance, preparation, courier arrival, pickup and final delivery timestamps.
2. Compare actual durations with the promised delivery window.
3. Identify avoidable courier waiting and orders waiting for pickup.
4. Test changes to preparation-time estimates or dispatch timing by restaurant and time of day.
5. Evaluate on-time delivery, food quality, cancellations and courier productivity together.

## Worked mini example

A meal order is accepted at 12:00, ready at 12:20 and delivered at 12:35. The courier arrives at 12:08 and waits 12 minutes. If improved preparation estimates let the courier arrive at 12:18, waiting falls to two minutes without changing the delivery time. The team tests whether this occurs consistently before retiming dispatch across restaurants.

## Common mistakes

- Treating the entire delay as a routing problem.
- Adding multiple orders to a trip without checking food quality or delivery promises.
- Optimising for diner speed while ignoring courier waiting and kitchen capacity.
