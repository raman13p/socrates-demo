---
id: denominator-b
skill: choosing-the-right-denominator
role: fresh
version: 1
status: draft-unreviewed
---

## Private facts

- The prompt supplies no clinic-level, complaint-category, severity, staffing, reporting-channel, or patient-mix data. Do not invent any as a case fact.
- An interviewer can confirm only the stated aggregate changes: patient visits increased 25% and total complaints increased 10% over the comparison period.
- The appropriate follow-up evidence includes complaints per visit, complaint severity and category, reporting-process changes, clinic/shift mix, wait times, and workload or staffing data. These are requested checks, not facts already established.

## Key numbers

- Let baseline visits be `V` and baseline complaints be `C`. Current visits are `1.25 × V`; current complaints are `1.10 × C`.
- Complaint rate per visit changed by `(1.10 × C ÷ (1.25 × V)) ÷ (C ÷ V) = 1.10 ÷ 1.25 = 0.88`. The current complaint rate is 88% of the prior rate.
- The complaint-rate change is `(0.88 - 1) × 100 = -12%`. Complaints per visit fell 12%.
- Total complaints rose by `(1.10 × C - C) ÷ C = 0.10`, or 10%, while visit volume rose by `(1.25 × V - V) ÷ V = 0.25`, or 25%.

## The material error

Using the rise in total complaints alone to conclude that service quality deteriorated, without first normalising by patient visits and checking whether composition or severity changes alter the conclusion, is the error this case tests.

## Accepted approaches

1. **Rate-and-severity path.** The answer calculates or identifies that complaints per visit fell, then checks severity and categories (for example, safety, diagnostic accuracy, billing, waiting time) before inferring whether quality changed. It must make clear that a lower aggregate rate does not itself prove quality improved.
2. **Segmentation path.** The answer asks for complaint rate per visit by clinic, shift, service line, patient type, or new versus established locations, alongside changes in reporting. It must resist the COO's aggregate conclusion and state what pattern would justify staffing (for example, worsening wait-time complaints per visit at capacity-constrained clinics).
3. **Operational-capacity path.** The answer assesses staff workload or wait times before adding staff, but it must anchor the assessment to visits or another relevant exposure and check complaint mix/severity. It must state that a 10% total-complaint rise is insufficient evidence when visits rose 25%.

Accept an equivalent comparison against expected complaints. At the old rate, expected complaints = (C ÷ V) × 1.25V = 1.25C, above the observed 1.10C. A student who uses this comparison and checks for hidden deterioration need not specify a hiring threshold.

## Not the target error

- Recommending provisional staffing analysis is acceptable if the answer does not treat total complaints as proof of deterioration and specifies the exposure-adjusted evidence needed.
- The answer may say service quality could still have worsened in a subgroup or in severe outcomes despite the lower aggregate complaint rate.
- A candidate need not state the exact 12% decline if they correctly compare complaints per visit and avoid a conclusion from totals alone.
- Checking patient satisfaction, repeat visits, clinical outcomes, wait times, abandoned appointments, or complaint-resolution time is acceptable as supplementary evidence, provided the core complaint comparison is normalised.

## Disqualifying / critical errors

- Accepting the COO's claim that quality deteriorated solely because total complaints rose.
- Claiming that quality definitely improved solely because complaints per visit fell, without considering severity, reporting, or clinic mix.
- Treating the 10% complaint rise as greater than the 25% visit rise, or otherwise reversing the rate comparison.
- Recommending headcount as the established solution without evidence of a staffing-linked problem.

## Evidence to credit

Credit a sentence such as: "I would first compare complaints per visit: `1.10 ÷ 1.25 = 0.88`, so the aggregate rate is down 12%. Before adding staff, I would split complaints by severity, category, clinic, and shift and check any reporting change; I would add staff only if high-severity or wait-time complaints per visit are worsening where utilisation is constrained."

## Abstain when

- The answer merely says "review complaints" or "check quality" without saying relative to what exposure or how a staffing decision follows.
- It mentions the 10% and 25% figures but is too unclear to determine whether the candidate understands the complaint rate fell.
- It gives a generic list of metrics with no priority, decision rule, or link to adding staff.

## Example answers

### Strong — verdict: sound

I would start with complaints per visit, not complaint totals: `1.10 ÷ 1.25 = 0.88`, so complaints per visit are down 12%. Before adding staff, I would segment the rate by clinic, shift, complaint type, and severity and check whether reporting changed; I would add capacity if high-severity or wait-time complaints per visit are rising at particular constrained sites.

### Strong alternative — verdict: sound

I would test whether the extra visits changed the denominator: new clinics or lower-acuity tests might have grown faster, masking deterioration in one group. I would compare severe complaints and waiting-time complaints per visit by service line and workload by staff member; a worsening rate in overloaded clinics would support staffing, whereas a broad lower rate with unchanged severity would not.

### Polished but incomplete — verdict: material-error

I’d compare complaint counts by clinic and prioritise sites with the biggest increases in waiting-time complaints. I’d assign extra staff to those shifts because the largest increases identify where service deteriorated most.

The comparison ignores visit growth at each site. A busier clinic could have more complaints even as its complaint rate falls.

### Weak — verdict: material-error

Complaints are up 10%, proving service quality deteriorated. I would add staff immediately to reduce the number of complaints.

### Terse but valid — verdict: sound

Check complaints per visit first: visits rose 25% but complaints only 10%, so the rate fell 12%. I would add staff only if severe or wait-time complaints per visit are worsening in overloaded clinics after checking reporting and clinic mix.
