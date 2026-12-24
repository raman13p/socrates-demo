---
title: "APIs and real-time interaction patterns"
track: "pm"
category: "concept"
tags: ["structuring", "product-sense", "business-judgement"]
source: "IIMA Product Mindset 2026–27, PDF pp. 139, 142–144"
related_case_types: ["product-design", "product-strategy"]
---

## What it is

An application programming interface (API) defines a way for software components to communicate. HTTP request-response APIs, including REST-style interfaces, support many everyday client operations. gRPC is often used between services with defined message schemas. WebSockets provide a persistent two-way connection suited to some live interactions. Queues allow work to be processed asynchronously.

## When to use it

When designing a product journey involving data retrieval, updates, cross-service communication or live events.

## Steps

1. List the information and operations the interface requires and who needs access.
2. Determine which operations need immediate responses and which can finish in the background.
3. Choose an interaction pattern that satisfies latency, reliability and interoperability requirements.
4. Define success and error responses, retries and what users see during delays.
5. Test failures, interrupted connections and repeated requests.

## Worked mini example

A collaborative study planner reads a user's schedule via an HTTP API. A WebSocket connection delivers edits from other participants as they happen. Generating a weekly export takes longer, so the server accepts the request, queues the work and signals when the file is ready. The team tests reconnection to ensure edits made while offline show up correctly.

## Common mistakes

- Choosing a persistent connection for every interaction regardless of need.
- Retrying a creation request without protecting against duplicate effects.
- Showing a successful completion message when background work is merely queued.
