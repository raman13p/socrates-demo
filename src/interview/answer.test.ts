import test from "node:test";
import assert from "node:assert/strict";
import { randomUUID } from "node:crypto";
import { hasFinalAnswer } from "./answer";
import type { Events } from "./metrics";
import { loadPlan } from "./plan-file";
import { fallback } from "./rules";

const plan = loadPlan("iima-2025-consulting-112");
const counts = (text: string, of = plan) => hasFinalAnswer([
  { role: "start", caseId: of.id, timestamp: 0 },
  { role: "candidate", requestId: randomUUID(), text: "Let's wrap up", timestamp: 1 },
  { role: "interviewer", reply: { ...fallback("synthesis"), say: "What is your answer?" }, runs: [], timestamp: 2 },
  { role: "candidate", requestId: randomUUID(), text, timestamp: 3 },
] as Events, of);

test("asking to leave isn't a final answer, and recommending an exit is", () => {
  const business = loadPlan("iima-2025-consulting-064");
  for (const text of ["I want to exit the interview", "I want to exit.", "Please close this session", "Let's stop here", "Quit"]) {
    assert.equal(counts(text, business), false, text);
  }
  for (const text of ["They should exit the market", "Exit the loss-making plant", "Close two stores", "Invest in short-haul routes",
    "Enter India now and expand to China later"]) {
    assert.equal(counts(text, business), true, text);
  }
});

test("giving up isn't a final answer, even when it names the case", () => {
  for (const text of [
    "I give up on the Mumbai estimate", "Giving up on Mumbai.", "I'm stuck on the Mumbai estimate", "I am lost with Mumbai",
    "I don't understand Mumbai", "I have no more to add on Mumbai", "I've had enough of Mumbai", "Forget about Mumbai",
    "Mumbai", "What about Mumbai", "Mumbai is too hard for me", "We don't know Mumbai well enough", "Let's cut the interview short",
    "I want to open another case", "It is 5 pm now, I have to leave",
    "I recommend ending this interview", "I suggest we wrap up here", "My recommendation is to stop the interview",
    "I recommend moving to the next case", "I propose we take a break",
    "We should stop for today", "We should stop the timer", "I suggest we close the laptop", "I suggest we end this attempt", "I propose we abandon the exercise", "We should move on",
    "We should stop because I am tired", "I recommend stopping early", "I give up on Mumbai, we should stop",
  ]) assert.equal(counts(text), false, text);
  for (const text of ["I think Mumbai is the larger market", "I'd estimate 40,000 for Mumbai", "Mumbai drives most of it",
    "I arrive at 45,000 pairs per day", "I have 45,000 pairs a day", "I end up with 25", "End the partnership now",
    "I have done the analysis and recommend cutting costs", "I'm done with the analysis and recommend cutting costs", "Exit the market",
    "I suggest we cut prices in the short term",
    "Move production to India", "Drop the premium line"]) {
    assert.equal(counts(text), true, text);
  }
});

test("a number counts as a final answer only when it is a result", () => {
  for (const result of ["About 45,000 a day", "12%", "Roughly 3 lakh", "The answer is 20.", "= 45", "20 minutes", "₹40"]) assert.equal(counts(result), true, result);
  for (const remark of ["I have 2 questions.", "I have 2 more quick questions.", "Just 1 doubt.", "Exhibit 1", "Just 2 minutes please", "2 more minutes",
    "Wait, 30 seconds.", "I am on part 3 of 4"]) {
    assert.equal(counts(remark), false, remark);
  }
});
