---
title: "Retrieval-augmented generation (RAG)"
track: "pm"
category: "concept"
tags: ["product-sense", "hypothesis", "metrics-definition", "business-judgement"]
source: "IIMA Product Mindset 2026–27, PDF pp. 125–126, 129"
related_case_types: ["product-design", "product-strategy"]
---

## What it is

Retrieval-augmented generation supplies a model with relevant external information at the time it answers. A retrieval component searches a knowledge source, selects useful passages and adds them to the model's context. Sources may include internal documents, databases or search results.

## When to use it

When answers must reflect information that changes, belongs to a specific organisation or needs to be traceable to evidence.

## Steps

1. Identify trusted sources, document freshness and the user's access permissions.
2. Prepare searchable content and retrieve passages relevant to a question.
3. Pass the retrieved evidence to the model with instructions for handling insufficient information.
4. Evaluate both retrieval quality and whether the final answer is supported by the retrieved content.
5. Monitor changes in source material, response time and serving cost.

## Worked mini example

A campus services assistant answers questions about venue rules. For 100 test questions, the retriever finds the correct current policy in 90 cases. The system answers 81 of those 90 correctly with evidence, giving 81% end-to-end success if the other 10 fail. The team can separately investigate the missing policies and the nine misinterpreted answers.

## Common mistakes

- Allowing users to retrieve documents they lack permission to read.
- Treating retrieved content as infallible or assuming RAG eliminates hallucinations.
- Measuring answer quality without testing whether retrieval found the right evidence.
