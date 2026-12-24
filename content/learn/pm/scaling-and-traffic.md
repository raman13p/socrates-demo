---
title: "Scaling, load balancing and content delivery"
track: "pm"
category: "concept"
tags: ["quant", "estimation", "structuring", "business-judgement"]
source: "IIMA Product Mindset 2026–27, PDF pp. 141–142"
related_case_types: ["product-strategy", "operations", "growth"]
---

## What it is

Vertical scaling increases the capacity of individual machines. Horizontal scaling adds machines and distributes work among them, often using a load balancer. A content delivery network (CDN) can serve cacheable content closer to users. These techniques address different sources of capacity and latency constraints.

## When to use it

When preparing for traffic growth, a launch spike or a slow experience that may reflect insufficient infrastructure capacity.

## Steps

1. Estimate peak request rates, request types and acceptable response times.
2. Identify the limiting component through performance measurements.
3. Consider larger machines, additional replicas or caching based on the bottleneck.
4. Include capacity for failures and coordination costs such as shared database traffic.
5. Test the proposed setup under realistic load and monitor errors and latency.

## Worked mini example

A quiz platform expects 600 requests per second at launch. A tested application replica handles 200 per second while meeting its latency target. Four replicas would supply 800 requests per second in ideal conditions and retain 600 if one fails. The estimate assumes balanced traffic and sufficient database capacity, which the team verifies in a load test.

## Common mistakes

- Estimating capacity from average traffic when peak demand drives failures.
- Assuming additional application servers solve a shared database bottleneck.
- Caching frequently changing or user-specific information without appropriate expiry and access handling.
