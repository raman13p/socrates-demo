---
title: "Model Context Protocol (MCP)"
track: "pm"
category: "concept"
tags: ["product-sense", "structuring", "business-judgement"]
source: "IIMA Product Mindset 2026–27, PDF pp. 127–129"
related_case_types: ["product-design", "product-strategy"]
---

## What it is

MCP is a client-server protocol that standardises how AI applications connect to external capabilities. Servers can advertise tools and provide data resources. A client can discover supported capabilities, exchange structured messages and invoke permitted tools. Retrieval-augmented generation can use such connections to access its knowledge sources.

## When to use it

When an AI product needs to work with information or actions across external applications and a compatible integration exists.

## Steps

1. Map the user journey and list the external data and actions required.
2. Determine which capabilities the available server exposes and how the client will connect.
3. Configure access according to the user's permissions and intended tasks.
4. Define behaviour for validation failures, timeouts and actions requiring explicit approval.
5. Test the full journey with real integration responses and monitor successful completion.

## Worked mini example

A project assistant can read available task details from a tracker through one MCP server and look up meeting availability through another. It uses both to prepare a proposed schedule. It shows the proposed task changes to the user before invoking the write operation. The pilot measures how often it produces a correct schedule and correctly handles unavailable or unauthorised records.

## Common mistakes

- Assuming every server offers the same tools or supports every desired operation.
- Treating a common communication protocol as an automatic grant of permission.
- Ignoring partial failures across connected applications.
