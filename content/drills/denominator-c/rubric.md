---
id: denominator-c
skill: choosing-the-right-denominator
role: counterexample
version: 1
status: draft-unreviewed
---

## Private facts

- The lab's stated capacity is a fixed maximum of 100 tests per hour. The stated sustained demand is 108 tests per hour.
- The prompt gives no patient volume, turnaround-time target, queue length, staffing flexibility, outsourcing option, or time-of-day pattern. Do not invent any as a case fact.
- The fall in tests per patient is qualitative only; its size and cause are unknown. It cannot offset the stated absolute demand of 108 tests per hour.

## Key numbers

- Demand changed by `(108 - 90) ÷ 90 = 18 ÷ 90 = 0.20`, or a 20% increase in tests per hour.
- Demand as a share of capacity is `108 ÷ 100 = 1.08`, or 108%.
- Demand exceeds capacity by `108 - 100 = 8` tests per hour.
- At maximum throughput with all unmet requests queued, the unmet flow is `108 tests/hour - 100 tests/hour = 8 tests/hour`; the backlog grows by 8 tests each hour.
- The 90-tests-per-hour starting point used `90 ÷ 100 = 0.90`, or 90% of capacity. The current 108 tests per hour is above the 100-tests-per-hour constraint regardless of tests per patient.

## The material error

Using the lower tests-per-patient rate to conclude the lab can cope, while ignoring that absolute sustained load is 108 tests per hour against a fixed capacity of 100, is the error this case tests.

## Accepted approaches

1. **Direct comparison.** Show that 108 exceeds 100 tests per hour, or that demand is 108% of capacity, and conclude the lab cannot keep up. The exact gap and any remedies are optional.
2. **Spare capacity.** Compare the original headroom (`100 − 90 = 10` tests per hour) with the increase in demand (`108 − 90 = 18` tests per hour). The increase exceeds headroom by `18 − 10 = 8` tests per hour, so the lab cannot keep up.

## Not the target error

- Discussing triage, scheduling, additional equipment, outsourcing, process improvements, or demand management is acceptable after recognising the current capacity gap.
- Asking whether 108 is an average, a peak, or a temporary surge is acceptable, but it is not grounds to say the lab can handle *sustained* demand as presented.
- A correct capacity comparison and conclusion suffice even without discussing queues or tests per patient.

- Not quantifying tests per patient is acceptable: the prompt does not provide enough data to do so.

## Disqualifying / critical errors

- Concluding that the lab can cope because tests per patient fell.
- Treating the increase from 90 to 108 tests per hour alone as proof the lab can cope.

- Claiming that 108 tests per hour is within, equal to, or below the capacity limit.

## Evidence to credit

Credit a conclusion supported by either comparison. For example, “Even at full capacity, the lab can process only 100 of the 108 tests requested each hour. Fewer tests per patient cannot close that gap.”

## Abstain when

- The answer reports demand growth or falling tests per patient but leaves the capacity question open.
- It lists further checks or defers judgment without comparing demand with capacity, directly or through spare capacity.
- It gives a bare yes or no with no reasoning. An explicit claim that falling tests per patient means the lab can cope is a material error even if the answer omits the capacity figures.

## Example answers

### Strong — verdict: sound

No: sustained demand is 108 tests per hour against a fixed 100-test limit, so demand is 108% of capacity. Even at full throughput, 8 tests an hour go unserved. Tests per patient falling is not decisive because total hourly load still exceeds throughput; I would check peaks and turnaround targets, then reduce demand below 100 per hour or add effective capacity.

### Strong alternative — verdict: sound

The lab had room for 10 more tests each hour. Demand grew by 18 tests per hour, so the lab cannot keep up. Even at full capacity, 8 tests will join the backlog each hour if all requests stay in the queue.

### Polished but incomplete — verdict: abstain

Demand has increased 20% from 90 to 108 tests per hour. I would analyse patient volume, tests per patient, staffing, machine uptime, and peak-hour demand before deciding whether the lab can cope.

### Weak — verdict: material-error

Yes. Tests per patient are falling, so the lab is becoming more efficient and should be able to handle the extra patients.

### Terse but valid — verdict: sound

No. The lab gets 108 requests an hour and can process only 100.
