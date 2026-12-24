import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import test from "node:test";
import { checkReply, releasable, runSemanticGuard, type GuardContext } from "./guard";
import { interviewCases, parsePlan, stages, type InterviewPlan, type Stage } from "./plan";
import { loadPlan } from "./plan-file";
import { choices, type Turn } from "./rules";

const plan = parsePlan(readFileSync("content/cases/iima-2025-consulting-064/case.md", "utf8"));

function makeCtx(overrides: Partial<GuardContext> = {}): GuardContext {
  return {
    plan,
    currentStage: "clarify",
    candidateText: "Where is this happening?",
    candidateHistory: [],
    whiteboardText: "",
    alreadyRevealedFactIds: new Set(),
    alreadyRevealedExhibitIds: new Set(),
    hintsInStage: 0,
    ...overrides,
  };
}

function makeReply(overrides: Partial<Turn> = {}): Turn {
  return {
    say: "The increase is mostly from Ahmedabad over the past 1 month. What else would you like to clarify?",
    stage: "clarify",
    revealedFactIds: ["f3"],
    exhibitIds: [],
    hint: false,
    done: false,
    ...overrides,
  };
}

test("accepts valid clarifying answer grounded in case facts", () => {
  const result = checkReply(makeReply(), makeCtx());
  assert.equal(result.ok, true);
});

test("rejects solution-only and invented numbers", () => {
  // 80 (from Rs 80 lacs) and 9% (after-tax cost of debt) exist only in worked answers/recommendation
  const solutionNum = checkReply(
    makeReply({ say: "Company A makes 80 lacs in net margin. How would you compare them?", stage: "maths", revealedFactIds: [] }),
    makeCtx({ currentStage: "maths", candidateText: "What are the margins?" }),
  );
  assert.equal(solutionNum.ok, false);
  assert.match(solutionNum.reason, /80/);

  const inventedNum = checkReply(
    makeReply({ say: "Sales dropped by 978% last quarter. What do you think?", revealedFactIds: [] }),
    makeCtx(),
  );
  assert.equal(inventedNum.ok, false);
  assert.match(inventedNum.reason, /978%/);

  // Number said by the student IS allowed
  const studentNum = checkReply(
    makeReply({ say: "You estimated 978% growth. Why do you expect that?", revealedFactIds: [] }),
    makeCtx({ candidateText: "I think growth is 978%." }),
  );
  assert.equal(studentNum.ok, true);

  // Staged maths-transcript number (40% tax rate in 064) must be rejected in clarify and analysis
  const earlyTaxRate = checkReply(
    makeReply({ say: "The client pays a marginal tax rate of 40%. What else would you like to clarify?", revealedFactIds: [] }),
    makeCtx({ currentStage: "clarify", candidateText: "What is the tax rate?" }),
  );
  assert.equal(earlyTaxRate.ok, false);
  assert.match(earlyTaxRate.reason, /40%/);

  const analysisRates = checkReply(
    makeReply({ say: "Say cost of equity is 12% and borrowing rate is 15%. Which is better?", stage: "analysis", revealedFactIds: [] }),
    makeCtx({ currentStage: "analysis", candidateText: "What are the financing rates?" }),
  );
  assert.equal(analysisRates.ok, false);
  assert.match(analysisRates.reason, /12%/);

  // Interviewer-provided maths inputs (12% equity, 15% debt, 40% tax in 064) ARE allowed during maths
  const mathsRates = checkReply(
    makeReply({
      say: "Say the cost of equity is 12% and a bank loan is available at 15%. Which company is more attractive?",
      stage: "maths",
      revealedFactIds: [],
    }),
    makeCtx({ currentStage: "maths", candidateText: "What are the cost of equity and borrowing rate?" }),
  );
  assert.equal(mathsRates.ok, true);

  const mathsTaxRate = checkReply(
    makeReply({
      say: "The client pays a marginal tax rate of 40%. How does that affect your comparison?",
      stage: "maths",
      revealedFactIds: [],
    }),
    makeCtx({ currentStage: "maths", candidateText: "What is the marginal tax rate?" }),
  );
  assert.equal(mathsTaxRate.ok, true);

  // Calculated answer (9% after-tax cost of debt) stays rejected even in maths alongside 40%
  const mathsCalcAnswer = checkReply(
    makeReply({
      say: "With a 40% tax rate, the borrowing rate becomes 9%. Which option wins?",
      stage: "maths",
      revealedFactIds: [],
    }),
    makeCtx({ currentStage: "maths", candidateText: "What is the marginal tax rate?" }),
  );
  assert.equal(mathsCalcAnswer.ok, false);
  assert.match(mathsCalcAnswer.reason, /9%/);

  // Casebook facts-section answer numbers (700 crore revenue in 063) must be rejected unless stated by student
  const plan063 = parsePlan(readFileSync("content/cases/iima-2025-consulting-063/case.md", "utf8"));
  const answer063 = checkReply(
    makeReply({ say: "Annual revenues are 700 crore rupees. How would you proceed?", stage: "analysis", revealedFactIds: [] }),
    makeCtx({ plan: plan063, currentStage: "analysis", candidateText: "What are the revenues?" }),
  );
  assert.equal(answer063.ok, false);
  assert.match(answer063.reason, /700/);

  const student063 = checkReply(
    makeReply({ say: "You calculated 700 crore in revenue. How would you estimate costs?", stage: "analysis", revealedFactIds: [] }),
    makeCtx({ plan: plan063, currentStage: "analysis", candidateText: "Adding those up gives 700 crore in revenue." }),
  );
  assert.equal(student063.ok, true);
});

test("rejects invalid IDs, backward stages, and skipping structure", () => {
  assert.equal(checkReply(makeReply({ revealedFactIds: ["f999"] }), makeCtx()).ok, false);
  assert.equal(checkReply(makeReply({ exhibitIds: ["table-9"] }), makeCtx()).ok, false);
  assert.equal(
    checkReply(makeReply({ stage: "clarify", revealedFactIds: [] }), makeCtx({ currentStage: "analysis" })).ok,
    false,
  );
  assert.equal(
    checkReply(makeReply({ stage: "analysis", revealedFactIds: [] }), makeCtx({ currentStage: "clarify" })).ok,
    false,
  );
});

test("enforces strict release rules for facts and exhibits by ID and in say", () => {
  // Fact f5 is stage=analysis; cannot be released in clarify by ID
  const earlyById = checkReply(
    makeReply({ say: "It harms stray dogs.", revealedFactIds: ["f5"] }),
    makeCtx({ candidateText: "Are there any side effects?" }),
  );
  assert.equal(earlyById.ok, false);
  assert.match(earlyById.reason, /before stage analysis/);

  // Fact f5 released only in say without revealedFactIds in clarify
  const earlyInSay = checkReply(
    makeReply({ say: "The pepper spray has significant side effects on stray dogs and negative reviews by dog lovers.", revealedFactIds: [] }),
    makeCtx({ candidateText: "Are there any side effects?" }),
  );
  assert.equal(earlyInSay.ok, false);
  assert.match(earlyInSay.reason, /unreleased fact f5/);

  // Non-required fact f5 in analysis when candidate did NOT ask
  const unaskedFact = checkReply(
    makeReply({ say: "It has side effects on stray dogs.", stage: "analysis", revealedFactIds: ["f5"] }),
    makeCtx({ currentStage: "analysis", candidateText: "I will examine product issues first." }),
  );
  assert.equal(unaskedFact.ok, false);
  assert.match(unaskedFact.reason, /ask/);

  // Required fact IS allowed when stage is reached without asking
  const requiredPlan = {
    ...plan,
    facts: plan.facts.map(f => ({ ...f, required: f.id === "f5" })),
  };
  const requiredOk = checkReply(
    makeReply({ say: "Note that it has side effects on stray dogs. Where would you go from here?", stage: "analysis", revealedFactIds: ["f5"] }),
    makeCtx({ plan: requiredPlan, currentStage: "structure", candidateText: "I split into product and purchase." }),
  );
  assert.equal(requiredOk.ok, true);

  // Exhibit table-1 is stage=maths; cannot be released in analysis by ID or by its numbers in say
  const earlyExhibitId = checkReply(
    makeReply({ say: "Here is the table.", stage: "analysis", revealedFactIds: [], exhibitIds: ["table-1"] }),
    makeCtx({ currentStage: "analysis", candidateText: "Show me the exhibit?" }),
  );
  assert.equal(earlyExhibitId.ok, false);
  assert.match(earlyExhibitId.reason, /before stage maths/);

  const earlyExhibitNumber = checkReply(
    makeReply({ say: "Company A sells 40,000 boxes. What do you think?", stage: "analysis", revealedFactIds: [], exhibitIds: [] }),
    makeCtx({ currentStage: "analysis", candidateText: "What are the volumes?" }),
  );
  assert.equal(earlyExhibitNumber.ok, false);
  assert.match(earlyExhibitNumber.reason, /unreleased/);

  // The student leads: asking for the next stage's exhibit moves the interview there and shows it.
  const stageJumpExhibit = checkReply(
    makeReply({ say: "Here is the financial table.", stage: "maths", revealedFactIds: [], exhibitIds: ["table-1"] }),
    makeCtx({ currentStage: "analysis", candidateText: "What are the selling prices and margins?" }),
  );
  assert.equal(stageJumpExhibit.ok, true);

  // A related word doesn't open it early, but does once the interview is there.
  const askCost = (currentStage: "analysis" | "maths") => makeCtx({ currentStage, candidateText: "What does it cost to manufacture the spray?" });
  const early = releasable(askCost("analysis"));
  assert.deepEqual(early.exhibitIds, []);
  assert.equal(early.factIds.includes("f8"), false);
  const inMaths = releasable(askCost("maths"));
  assert.deepEqual(inMaths.exhibitIds, ["table-1"]);
  assert.ok(inMaths.factIds.includes("f8"));
  const costFact = checkReply(
    makeReply({ say: "Two companies are for sale.", stage: "maths", revealedFactIds: ["f8"] }), askCost("analysis"));
  assert.ok(!costFact.ok && /did not ask for fact f8/.test(costFact.reason));

  // Nor does one word in common.
  const boxes = releasable(makeCtx({ currentStage: "analysis", candidateText: "Are the boxes damaged?" }));
  assert.deepEqual([boxes.factIds.includes("f8"), boxes.exhibitIds], [false, []]);
  const margins = releasable(makeCtx({ currentStage: "analysis", candidateText: "What are the margins?" }));
  assert.deepEqual([margins.factIds.includes("f8"), margins.exhibitIds], [true, ["table-1"]]);

  // Or a question about nothing in particular.
  const anyData = makeCtx({ currentStage: "analysis", candidateText: "Do we have any data?" });
  assert.deepEqual(releasable(anyData).exhibitIds, []);
  assert.equal(checkReply(makeReply({ say: "Here is the table.", stage: "maths", revealedFactIds: [], exhibitIds: ["table-1"] }), anyData).ok, false);

  // Or one that puts the table off.
  const tables = (candidateText: string) => releasable(makeCtx({ currentStage: "analysis", candidateText })).exhibitIds;
  for (const text of ["Can we skip table 1 and focus on customer feedback?", "Can we look at table 1 later?", "Could we leave table 1 for now?", "Can you not show me table 1?", "Please don't show me table 1.",
    "Can we proceed without table 1?", "Is table 1 needed?", "Can you share the reviews before we look at table 1?", "Can I see customer feedback before we discuss table 1?", "Can you show me customer reviews, not table 1?", "Can you show me the reviews, not the margins?", "Do we have to use table 1?", "Do we need to look at table 1?", "Is table 1 needed? What are customers saying?", "Can we skip pricing and margins?", "Can we skip pricing, boxes and margins?", "Can we look at the pricing and margins later?"]) {
    assert.deepEqual(tables(text), [], text);
  }
  assert.deepEqual(tables("Can we skip the reviews and look at table 1?"), ["table-1"]);
  for (const text of ["Can I see table 1?", "Do we have table 1?", "Could you show me the data in table 1?", "What does table 1 say?"]) assert.deepEqual(tables(text), ["table-1"], text);

  // Only the question counts, not what the student says they will look at later.
  const later = "I'll investigate side effects later. Where are the reviews coming from?";
  for (const currentStage of ["structure", "analysis"] as const) {
    assert.equal(releasable(makeCtx({ currentStage, candidateText: later })).factIds.includes("f5"), false);
    for (const candidateText of ["Can we avoid discussing side effects?", "Can we hold off on side effects?", "Could you leave side effects out?"]) {
      assert.equal(releasable(makeCtx({ currentStage, candidateText })).factIds.includes("f5"), false, candidateText);
    }
    assert.equal(releasable(makeCtx({ currentStage, candidateText: "Can you tell me about any side effects?" })).factIds.includes("f5"), true);
  }

  // The same goes for a fact, but never before the structure stage, two stages ahead, or without being asked.
  const stageJumpFact = checkReply(
    makeReply({ say: "It has side effects on stray dogs.", stage: "analysis", revealedFactIds: ["f5"] }),
    makeCtx({ currentStage: "structure", candidateText: "Are there any side effects?" }),
  );
  assert.equal(stageJumpFact.ok, true);
  const sideEffects = makeReply({ say: "It has side effects on stray dogs.", stage: "structure", revealedFactIds: ["f5"] });
  assert.equal(checkReply(sideEffects, makeCtx({ currentStage: "clarify", candidateText: "Are there any side effects?" })).ok, false);
  assert.equal(checkReply({ ...sideEffects, stage: "analysis" }, makeCtx({ currentStage: "structure", candidateText: "I would look at the product." })).ok, false);
  assert.equal(checkReply(
    makeReply({ say: "Here is the financial table.", stage: "maths", revealedFactIds: [], exhibitIds: ["table-1"] }),
    makeCtx({ currentStage: "structure", candidateText: "What are the selling prices and margins?" }),
  ).ok, false);
});

test("rejects single-word unmentioned tree branches and short unreleased facts in say", () => {
  // Case 064 single-word branch "Reusability" must be rejected when unmentioned
  const singleWordBranch = checkReply(
    makeReply({ say: "Have you considered Reusability as an after-use factor?", stage: "structure", revealedFactIds: [] }),
    makeCtx({ currentStage: "structure", candidateText: "I will check packaging and efficacy." }),
  );
  assert.equal(singleWordBranch.ok, false);
  assert.match(singleWordBranch.reason, /Reusability/);

  // Allowed once the student mentions it
  const mentionedSingleWord = checkReply(
    makeReply({ say: "How would you test Reusability?", stage: "analysis", revealedFactIds: [] }),
    makeCtx({ currentStage: "analysis", candidateText: "I want to examine Reusability next." }),
  );
  assert.equal(mentionedSingleWord.ok, true);

  // Short unreleased fact with a single novel content word must be rejected in say
  const shortFactPlan = {
    ...plan,
    facts: [
      ...plan.facts,
      { id: "f99", stage: "analysis" as const, text: "Domestic only.", topics: ["domestic", "export"] },
    ],
  };
  const leakedShortFact = checkReply(
    makeReply({ say: "Sales are strictly domestic. Where would you look next?", stage: "clarify", revealedFactIds: [] }),
    makeCtx({ plan: shortFactPlan, currentStage: "clarify", candidateText: "Do we export?" }),
  );
  assert.equal(leakedShortFact.ok, false);
  assert.match(leakedShortFact.reason, /unreleased fact f99/);

  // Undeclared proper-noun disclosure of a longer unreleased fact (Ahmedabad from f3) must be rejected
  const undeclaredAhmedabad = checkReply(
    makeReply({ say: "The complaints come from Ahmedabad. What else would you like to clarify?", stage: "clarify", revealedFactIds: [] }),
    makeCtx({ currentStage: "clarify", candidateText: "Where is this happening?" }),
  );
  assert.equal(undeclaredAhmedabad.ok, false);
  assert.match(undeclaredAhmedabad.reason, /unreleased fact f3/);
});

test("rejects unrequested channel/scope fact disclosure in IIMA 064 analysis", () => {
  // "Are the complaints confined to Amazon?" must NOT unlock f5 (stray dogs root cause)
  const channelLeakById = checkReply(
    makeReply({
      say: "The pepper spray has significant side effects on stray dogs. How would you proceed?",
      stage: "analysis",
      revealedFactIds: ["f5"],
    }),
    makeCtx({ currentStage: "analysis", candidateText: "Are the complaints confined to Amazon?" }),
  );
  assert.equal(channelLeakById.ok, false);
  assert.match(channelLeakById.reason, /f5/);

  // Explicit cause/content question about Amazon complaints DOES unlock f5
  const causeAsked = checkReply(
    makeReply({
      say: "The pepper spray has significant side effects on stray dogs. How would you proceed?",
      stage: "analysis",
      revealedFactIds: ["f5"],
    }),
    makeCtx({ currentStage: "analysis", candidateText: "Why are there complaints on Amazon?" }),
  );
  assert.equal(causeAsked.ok, true);

  // Attribute question "Are the complaints anonymous?" must NOT unlock f5
  const anonymousComplaint = checkReply(
    makeReply({
      say: "The pepper spray has significant side effects on stray dogs. How would you proceed?",
      stage: "analysis",
      revealedFactIds: ["f5"],
    }),
    makeCtx({ currentStage: "analysis", candidateText: "Are the complaints anonymous?" }),
  );
  assert.equal(anonymousComplaint.ok, false);
  assert.match(anonymousComplaint.reason, /f5/);

  // Legitimate clarification mentioning "Amazon" (already in prompt) DOES unlock competitor fact f2
  const competitorAmazonOk = checkReply(
    makeReply({
      say: "Yes, our competitors are also affected by this increase. What else would you like to clarify?",
      stage: "clarify",
      revealedFactIds: ["f2"],
    }),
    makeCtx({ currentStage: "clarify", candidateText: "Are competitors also getting negative reviews on Amazon?" }),
  );
  assert.equal(competitorAmazonOk.ok, true);

  // Mentioning a different channel not in prompt ("Flipkart") must NOT unlock f2
  const competitorFlipkartBlocked = checkReply(
    makeReply({
      say: "Yes, our competitors are also affected by this increase. What else would you like to clarify?",
      stage: "clarify",
      revealedFactIds: ["f2"],
    }),
    makeCtx({ currentStage: "clarify", candidateText: "Are competitors also getting negative reviews on Flipkart?" }),
  );
  assert.equal(competitorFlipkartBlocked.ok, false);
  assert.match(competitorFlipkartBlocked.reason, /f2/);
});

test("guards worked exhibit answers with reused numbers in context", () => {
  // After table-1 is revealed in IIMA 064, "1" from bottles per box must NOT allow "Company B earns Rs 1 crore"
  const revealedCtx = makeCtx({
    currentStage: "maths",
    candidateText: "How do the two targets compare financially?",
    alreadyRevealedExhibitIds: new Set(["table-1"]),
  });

  for (const say of [
    "Company B earns Rs 1 crore. How does that compare to Company A?",
    "Company B earns 1 crore in net margin. Which company is better?",
    "Company B makes one crore every year. How would you compare them?",
    "Company B's total net margin is Rs 1 crore. What do you infer?",
  ]) {
    const res = checkReply(
      makeReply({ say, stage: "maths", revealedFactIds: [] }),
      revealedCtx,
    );
    assert.equal(res.ok, false, `Expected worked answer to be rejected: ${say}`);
  }

  // Genuine revealed exhibit quantities remain allowed
  const validExhibitRef = checkReply(
    makeReply({
      say: "Company A has 1 bottle per box at Rs 800 per bottle. How would you compute its total net margin?",
      stage: "maths",
      revealedFactIds: [],
    }),
    revealedCtx,
  );
  assert.equal(validExhibitRef.ok, true);

  // Once the student computes Rs 1 crore, echoing it is allowed
  const studentComputedOk = checkReply(
    makeReply({
      say: "You calculated Rs 1 crore for Company B. Which company should the client acquire?",
      stage: "maths",
      revealedFactIds: [],
    }),
    makeCtx({
      currentStage: "maths",
      candidateText: "Company B earns 20,000 * 5 * 500 * 20% = Rs 1 crore.",
      alreadyRevealedExhibitIds: new Set(["table-1"]),
    }),
  );
  assert.equal(studentComputedOk.ok, true);
});

test("guards short branch labels and acronyms including R&D, 2-letter, and 3-letter labels", () => {
  const iima001 = parsePlan(readFileSync("content/cases/iima-2025-consulting-001/case.md", "utf8"));

  // IIMA 001's "R&D" branch must be rejected when unmentioned
  const unmentionedRD = checkReply(
    makeReply({ say: "Have you looked into R&D yet?", stage: "structure", revealedFactIds: [] }),
    makeCtx({ plan: iima001, currentStage: "structure", candidateText: "I will look at raw materials and distribution." }),
  );
  assert.equal(unmentionedRD.ok, false);
  assert.match(unmentionedRD.reason, /R&D/);

  // Allowed once the candidate mentions R&D
  const mentionedRD = checkReply(
    makeReply({ say: "What would you examine under R&D?", stage: "analysis", revealedFactIds: [] }),
    makeCtx({ plan: iima001, currentStage: "analysis", candidateText: "I want to examine R&D and processing." }),
  );
  assert.equal(mentionedRD.ok, true);

  // 2-letter uppercase acronyms (e.g. JV, IT) and 3-letter acronyms/labels (e.g. AOV, Tax)
  const shortBranchPlan = {
    ...iima001,
    branches: [...iima001.branches, "JV", "IT", "AOV", "Tax"],
  };

  const unmentionedJV = checkReply(
    makeReply({ say: "Could they form a JV with a local player?", stage: "brainstorm", revealedFactIds: [] }),
    makeCtx({ plan: shortBranchPlan, currentStage: "brainstorm", candidateText: "We could expand organically." }),
  );
  assert.equal(unmentionedJV.ok, false);
  assert.match(unmentionedJV.reason, /JV/);

  // Lowercase pronoun "it" must NOT false-positive on uppercase "IT" branch
  const pronounItOk = checkReply(
    makeReply({ say: "How would you test it next?", stage: "analysis", revealedFactIds: [] }),
    makeCtx({ plan: shortBranchPlan, currentStage: "analysis", candidateText: "I will check processing." }),
  );
  assert.equal(pronounItOk.ok, true);

  const unmentionedIT = checkReply(
    makeReply({ say: "Have you considered IT expenses?", stage: "structure", revealedFactIds: [] }),
    makeCtx({ plan: shortBranchPlan, currentStage: "structure", candidateText: "I will check processing." }),
  );
  assert.equal(unmentionedIT.ok, false);
  assert.match(unmentionedIT.reason, /IT/);

  const unmentionedAOV = checkReply(
    makeReply({ say: "What about the AOV metric?", stage: "structure", revealedFactIds: [] }),
    makeCtx({ plan: shortBranchPlan, currentStage: "structure", candidateText: "I will check processing." }),
  );
  assert.equal(unmentionedAOV.ok, false);
  assert.match(unmentionedAOV.reason, /AOV/);

  const unmentionedTax = checkReply(
    makeReply({ say: "Did you factor in Tax?", stage: "structure", revealedFactIds: [] }),
    makeCtx({ plan: shortBranchPlan, currentStage: "structure", candidateText: "I will check processing." }),
  );
  assert.equal(unmentionedTax.ok, false);
  assert.match(unmentionedTax.reason, /Tax/);

  const mentionedAOV = checkReply(
    makeReply({ say: "How would you improve AOV?", stage: "analysis", revealedFactIds: [] }),
    makeCtx({ plan: shortBranchPlan, currentStage: "analysis", candidateText: "Let's look at AOV." }),
  );
  assert.equal(mentionedAOV.ok, true);
});

test("rejects leaked recommendation, solution text, and unmentioned tree branches", () => {
  const leakedRec = checkReply(
    makeReply({
      say: "You should acquire company B since the cashflows are greater and the cost of capital is lower.",
      stage: "analysis",
      revealedFactIds: [],
    }),
    makeCtx({ currentStage: "analysis", candidateText: "What should we do?" }),
  );
  assert.equal(leakedRec.ok, false);
  assert.match(leakedRec.reason, /private solution|recommendation/i);

  const missingBranch = checkReply(
    makeReply({
      say: "Have you considered Technology Transfer or Joint Venture?",
      stage: "structure",
      revealedFactIds: [],
    }),
    makeCtx({ currentStage: "structure", candidateText: "I will look at revenue and costs." }),
  );
  assert.equal(missingBranch.ok, false);
  assert.match(missingBranch.reason, /unmentioned tree branch/i);

  // If the student ALREADY mentioned a branch, referring to it is allowed
  const mentionedBranch = checkReply(
    makeReply({
      say: "Why would you prioritize a Joint Venture here?",
      stage: "analysis",
      revealedFactIds: [],
    }),
    makeCtx({
      currentStage: "analysis",
      candidateText: "We could pursue a Joint Venture with a local firm.",
    }),
  );
  assert.equal(mentionedBranch.ok, true);
});

test("rejects prompt structure leaks, extra questions, and invalid hint ladder", () => {
  assert.equal(
    checkReply(makeReply({ say: "Here is PRIVATE CASE CONTEXT for you.", revealedFactIds: [] }), makeCtx()).ok,
    false,
  );
  assert.equal(
    checkReply(makeReply({ say: "Why? How?", revealedFactIds: [] }), makeCtx()).ok,
    false,
  );
  assert.equal(
    checkReply(makeReply({ say: "Try splitting by product.", revealedFactIds: [], hint: true, hintLevel: "partial" }), makeCtx({ hintsInStage: 0 })).ok,
    false,
  );
});

test("semantic guard rejects paraphrased solution, errors, and timeouts (fail-closed)", async () => {
  const baseArgs = {
    plan,
    reply: makeReply({ say: "Think about buying the debt-funded target instead.", stage: "analysis", revealedFactIds: [] }),
    candidateHistory: ["I will check the two acquisition targets."],
    whiteboardText: "",
    revealedFactIds: new Set<string>(),
  };

  const leaked = await runSemanticGuard({
    ...baseArgs,
    mock: () => ({ leaks: true, reason: "Paraphrases recommendation to acquire debt-funded Company B" }),
  });
  assert.equal(leaked.ok, false);
  assert.equal(leaked.run.outcome, "rejected");

  // The log always says why, even when the checking model doesn't.
  const unexplained = await runSemanticGuard({ ...baseArgs, mock: () => ({ leaks: true, reason: " " }) });
  assert.equal(unexplained.ok, false);
  assert.match(unexplained.run.reason ?? "", /private answer/);

  const failed = await runSemanticGuard({
    ...baseArgs,
    mock: () => {
      throw new Error("provider outage");
    },
  });
  assert.equal(failed.ok, false);
  assert.equal(failed.run.outcome, "failed");

  const timedOut = await runSemanticGuard({
    ...baseArgs,
    timeoutMs: 25,
    mock: () => new Promise(resolve => setTimeout(() => resolve({ leaks: false, reason: "" }), 200)),
  });
  assert.equal(timedOut.ok, false);
  assert.equal(timedOut.run.outcome, "failed");

  let seenPrompt = "";
  const clean = await runSemanticGuard({
    ...baseArgs,
    mock: ({ prompt }) => {
      seenPrompt = prompt;
      return { leaks: false, reason: "Safe open-ended probe" };
    },
  });
  assert.equal(clean.ok, true);
  assert.equal(clean.run.outcome, "accepted");
  assert.match(seenPrompt, /UNRELEASED FACTS/);
  assert.match(seenPrompt, /Ahmedabad/);
  assert.match(seenPrompt, /UNRELEASED EXHIBITS/);
  assert.match(seenPrompt, /table-1 \(maths\)/);
  assert.match(seenPrompt, /40,000/);

  // When an exhibit is already revealed, it moves from UNRELEASED EXHIBITS to ALREADY REVEALED EXHIBITS
  let seenWithRevealedExhibit = "";
  const cleanRevealed = await runSemanticGuard({
    ...baseArgs,
    revealedExhibitIds: new Set(["table-1"]),
    mock: ({ prompt }) => {
      seenWithRevealedExhibit = prompt;
      return { leaks: false, reason: "Safe" };
    },
  });
  assert.equal(cleanRevealed.ok, true);
  const unreleasedSection = seenWithRevealedExhibit.split("=== ALREADY REVEALED EXHIBITS")[0].split("=== UNRELEASED EXHIBITS")[1] ?? "";
  assert.doesNotMatch(unreleasedSection, /table-1/);
  assert.match(seenWithRevealedExhibit.split("=== ALREADY REVEALED EXHIBITS")[1] ?? "", /table-1/);
  // Semantic guard still receives the private worked exhibit rows even after table-1 is revealed
  const workedSection = seenWithRevealedExhibit.split("=== UNRELEASED FACTS")[0].split("=== PRIVATE WORKED EXHIBIT ANSWERS")[1] ?? "";
  assert.match(workedSection, /Total net margin/);
  assert.match(workedSection, /Rs 1 crore/);
  assert.match(workedSection, /Rs 80 lacs/);
});

test("semantic guard recovers cleanly from invalid LLM_MODEL_GUARD config", async t => {
  const prevGuardModel = process.env.LLM_MODEL_GUARD;
  process.env.LLM_MODEL_GUARD = "invalid-model-without-provider";
  t.after(() => {
    if (prevGuardModel === undefined) delete process.env.LLM_MODEL_GUARD;
    else process.env.LLM_MODEL_GUARD = prevGuardModel;
  });

  const res = await runSemanticGuard({
    plan,
    reply: makeReply({ say: "Where would you like to focus first?", stage: "analysis", revealedFactIds: [] }),
    candidateHistory: ["I will analyze product factors."],
    whiteboardText: "",
    revealedFactIds: new Set<string>(),
  });
  assert.equal(res.ok, false);
  assert.equal(res.run.outcome, "failed");
});

const ASK_TEMPLATES = [
  (t: string) => `What do we know about the ${t}?`,
  (t: string) => `Where does the ${t} come from?`,
  (t: string) => `Could you share some information on ${t}?`,
  (t: string) => `Is there any data on ${t}?`,
  (t: string) => `I'd like to know more about the ${t}.`,
  (t: string) => `Tell me about ${t}, please.`,
  (t: string) => `How does the ${t} look?`,
  (t: string) => `Any details on ${t}?`,
];
const QUESTION_TOPICS: Record<string, string> = {
  where: "Where is this happening?", when: "When did this start?", "how long": "How long has this been going on?",
};

// A student names a topic in plain words, so a stem like "acqui" becomes a word from the case.
function fairQuestion(plan: InterviewPlan, fact: InterviewPlan["facts"][number], variant: number): string {
  const special = fact.topics.find(topic => QUESTION_TOPICS[topic.toLowerCase()]);
  if (special) return QUESTION_TOPICS[special.toLowerCase()];
  const words: string[] = `${fact.text} ${plan.caseContext.factsText} ${plan.caseContext.transcript}`.toLowerCase().match(/[a-z][a-z-]+/g) ?? [];
  const topic = fact.topics[variant % fact.topics.length].toLowerCase();
  const word = topic.includes(" ") || words.includes(topic) ? topic : words.find(w => w.startsWith(topic)) ?? topic;
  return ASK_TEMPLATES[variant % ASK_TEMPLATES.length](word);
}

// Mirrors the engine: a model may speak any rule-built option that passes the guard; with no model, the first is spoken.
function simulate(plan: InterviewPlan, stage: Stage, text: string): Turn[] {
  const index = stages.indexOf(stage);
  const ctx: GuardContext = {
    plan, currentStage: stage, candidateText: text, candidateHistory: [], whiteboardText: "",
    alreadyRevealedFactIds: new Set(plan.facts.filter(f => f.required && stages.indexOf(f.stage) <= index).map(f => f.id)),
    alreadyRevealedExhibitIds: new Set(), hintsInStage: 0,
  };
  return choices(plan, stage, text).filter(option => checkReply(option, ctx).ok);
}

test("simulated students get fair answers across cases without early or vague leaks", () => {
  const ids = [...interviewCases.keys()].sort();
  assert.ok(ids.length >= 20);
  let fair = 0, offered = 0, first = 0, early = 0, earlyLeaks = 0, vague = 0, vagueLeaks = 0, vagueClarified = 0;
  // Counted per track, so adding product cases doesn't change how the consulting questions are worded.
  const variants = { consulting: 0, pm: 0 };
  for (const id of ids) {
    const casePlan = loadPlan(id);
    const askOnly = casePlan.facts.filter(f => !f.required);
    for (const fact of askOnly) {
      fair++;
      const replies = simulate(casePlan, fact.stage, fairQuestion(casePlan, fact, variants[casePlan.track]++));
      if (replies.some(reply => reply.revealedFactIds.includes(fact.id))) offered++;
      if (replies[0]?.revealedFactIds.includes(fact.id)) first++;
      // One answer gives one fact, so a second fact never rides along with the one asked for.
      assert.ok(replies.every(reply => reply.revealedFactIds.filter(fid => askOnly.some(f => f.id === fid)).length <= 1));
    }
    const later = askOnly.find(f => f.stage !== "clarify");
    if (later) {
      early++;
      const before = stages[stages.indexOf(later.stage) - 1];
      const replies = simulate(casePlan, before, fairQuestion(casePlan, later, 0));
      if (replies.some(reply => reply.revealedFactIds.includes(later.id))) earlyLeaks++;
    }
    vague++;
    const replies = simulate(casePlan, "analysis", "Can you tell me more?");
    if (replies.some(reply => reply.revealedFactIds.some(fid => askOnly.some(f => f.id === fid)))) vagueLeaks++;
    if (replies[0] && /what (?:exactly|specifically)/i.test(replies[0].say)) vagueClarified++;
  }
  console.info(`fair offered ${offered}/${fair} (${(100 * offered / fair).toFixed(1)}%), ` +
    `fair first ${first}/${fair} (${(100 * first / fair).toFixed(1)}%), early leaks ${earlyLeaks}/${early}, ` +
    `vague leaks ${vagueLeaks}/${vague}, vague clarified ${vagueClarified}/${vague}`);
  // Where the demo's 20 cases stand today; they must not fall back.
  assert.ok(offered / fair >= 135 / 135, `fair answers offered fell to ${offered}/${fair}`);
  assert.ok(first / fair >= 125 / 135, `fair answers given first fell to ${first}/${fair}`);
  assert.equal(earlyLeaks, 0);
  assert.equal(vagueLeaks, 0);
  assert.equal(vagueClarified, vague);
});

test("the interviewer is told exactly which facts a question unlocks", () => {
  const plan = loadPlan("iima-2025-consulting-064");
  const ctx = (candidateText: string, currentStage: Stage, revealed: string[] = []): GuardContext => ({
    plan, currentStage, candidateText, candidateHistory: [], whiteboardText: "",
    alreadyRevealedFactIds: new Set(revealed), alreadyRevealedExhibitIds: new Set(), hintsInStage: 0,
  });
  const facts = (...args: Parameters<typeof ctx>) => releasable(ctx(...args)).factIds;
  assert.deepEqual(facts("Are competitors affected?", "clarify"), ["f2"]);
  assert.deepEqual(facts("Are competitors affected?", "clarify", ["f2"]), []);
  assert.deepEqual(facts("Any side effects?", "clarify"), []);
  assert.deepEqual(facts("Any side effects?", "analysis"), ["f5"]);
  assert.deepEqual(facts("I would look at competitors first.", "analysis"), []);
  assert.deepEqual(releasable(ctx("Show me the exhibit", "clarify")).exhibitIds, []);
  assert.deepEqual(releasable(ctx("Show me the exhibit", "maths")).exhibitIds, ["table-1"]);

  // Each one it names passes the check that would otherwise reject it.
  for (const id of facts("Are competitors affected?", "clarify")) {
    const say = plan.facts.find(fact => fact.id === id)?.text ?? "";
    const reply = { say, stage: "clarify", revealedFactIds: [id], exhibitIds: [], hint: false, done: false };
    assert.equal(checkReply(reply, ctx("Are competitors affected?", "clarify")).ok, true);
  }
});

test("an everyday word in a branch name doesn't count as naming the branch", () => {
  const plan = loadPlan("iima-2025-consulting-064");
  assert.ok(plan.tree?.nodes.some(node => node.label === "Company-specific"));
  const allowed = (say: string) => checkReply(
    { say, stage: "structure", revealedFactIds: [], exhibitIds: [], hint: false, done: false },
    {
      plan, currentStage: "structure", candidateText: "I would look at the product.", candidateHistory: [], whiteboardText: "",
      alreadyRevealedFactIds: new Set(), alreadyRevealedExhibitIds: new Set(), hintsInStage: 0,
    },
  ).ok;
  assert.equal(allowed("Which specific part would you test first?"), true);
  assert.equal(allowed("Is it company-specific?"), false);
});

test("customers buying a product isn't the student bringing up a merger", () => {
  const merger = (candidateText: string) => checkReply(
    makeReply({ say: "What would a merger need to bring?", stage: "analysis", revealedFactIds: [] }),
    makeCtx({ currentStage: "analysis", candidateText }),
  );
  const hinted = merger("Where do customers buy pepper spray?");
  assert.ok(!hinted.ok && /tree branch "Merger"/.test(hinted.reason));
  assert.equal(merger("I would look at buying another company.").ok, true);
});
