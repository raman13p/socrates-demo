---
title: "Database types and transactions"
track: "pm"
category: "concept"
tags: ["structuring", "product-sense", "business-judgement"]
source: "IIMA Product Mindset 2026–27, PDF pp. 139–140"
related_case_types: ["product-design", "product-strategy", "operations"]
---

## What it is

Relational databases organise connected records into tables and commonly support transactions with atomicity, consistency, isolation and durability (ACID). Non-relational databases offer models such as documents, key-value pairs and graphs. In-memory stores can speed up selected reads and short-lived state. Transaction and consistency capabilities vary by database.

## When to use it

When discussing how a product stores accounts, reservations, content or relationships, especially where concurrent updates can conflict.

## Steps

1. Identify the records, access patterns and relationships needed for user tasks.
2. Define the invariants that must hold, including during simultaneous requests and failures.
3. Compare candidates based on transaction guarantees, query flexibility and operational costs.
4. Distinguish authoritative records from caches or derived data.
5. Test data changes and recovery under expected load.

## Worked mini example

A theatre sells its last seat to two users who click at the same time. The booking service uses an atomic reservation transaction and a uniqueness constraint on the show and seat. One request obtains the reservation, and the other receives an unavailable response. A fast availability cache can help browsing, but final seat allocation checks the authoritative record.

## Common mistakes

- Assuming every non-relational database lacks transaction support.
- Treating cached availability as an authoritative reservation.
- Choosing a database before understanding actual read and write requirements.
