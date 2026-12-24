---
title: "Ride-hailing matching and driver utilisation"
track: "pm"
category: "concept"
tags: ["metrics-definition", "quant", "hypothesis", "product-sense"]
source: "IIMA Product Mindset 2026–27, PDF pp. 173–175"
related_case_types: ["product-metrics", "operations", "root-cause"]
---

## What it is

A ride-hailing platform matches local rider demand with available drivers. Matching time, acceptance, cancellations and trip completion reflect the reliability of the marketplace. Driver utilisation and earnings measure how effectively available driving time is converted into paid work.

## When to use it

When diagnosing long pickup times, low completion rates or uneven driver supply across locations.

## Steps

1. Define the rider request, successful match, pickup and completed trip events.
2. Measure demand and available driver time by location and hour.
3. Examine acceptance, cancellation and completion rates at each stage.
4. Check driver paid-trip time and earnings per active hour alongside rider wait time.
5. Test local supply or dispatch changes while monitoring fare affordability and safety.

## Worked mini example

A district receives 500 ride requests during the evening peak. Drivers accept 450 and complete 400. Request-to-completion is 80%. Drivers collectively log 200 active hours, of which 120 are spent on paid trips, giving 60% paid-trip utilisation. The team investigates whether the lost requests are concentrated in specific pickup zones or whether drivers accept then cancel due to long approach times.

## Common mistakes

- Measuring driver supply citywide when shortages are local.
- Reporting match rates without checking whether matched rides are completed.
- Raising utilisation targets without checking wait times and driver earnings.
