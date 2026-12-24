import { test } from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { parsePlan } from "./plan";
import { allowed, choices, exhibitInputs, fallback } from "./rules";

const plan = parsePlan(readFileSync("content/cases/iima-2025-consulting-064/case.md", "utf8"));

test("only requested facts available at the current stage can be spoken", () => {
  const question = "What are the side effects?";
  const options = choices(plan, "analysis", question);
  const answer = options[0];
  assert.match(answer.say, /stray dogs/);
  assert.ok(allowed(answer, options));
  assert.ok(!allowed({ ...answer, stage: "clarify" }, choices(plan, "clarify", question)));
  assert.ok(!allowed(answer, choices(plan, "analysis", "What are sales doing?")));
  assert.ok(!allowed(answer, choices(plan, "analysis", "I am thinking about side effects.")));
});

test("reject solution, recommendation, invented number, extra question and forged metadata", () => {
  const options = choices(plan, "analysis", "I would investigate reviews.");
  assert.ok(allowed(options[0], options));
  for (const say of ["New pepper spray safe for dogs", "Acquire company B", "Sales are 978%", "Why? How?"]) {
    assert.ok(!allowed({ ...options[0], say }, options));
  }
  assert.ok(!allowed({ ...options[0], done: true }, options));
  assert.ok(!allowed({ ...fallback("analysis"), hint: true }, options));
  assert.equal(choices(plan, "analysis", "I'm stuck")[0].hint, true);
  const exhibit = choices(plan, "maths", "Show me the exhibit")[0];
  assert.deepEqual(exhibit.exhibitIds, ["table-1"]);
  assert.match(exhibit.say, /40,000/);
  assert.doesNotMatch(exhibit.say, /80 lacs/);
  const shoes = parsePlan(readFileSync("content/cases/iima-2025-consulting-112/case.md", "utf8"));
  const inputs = choices(shoes, "maths", "Show me the table")[0].say;
  assert.match(inputs, /Upper Class/);
  assert.doesNotMatch(inputs, /12.78|2.33/);
});

test("a structure followed by a question advances without releasing later facts", () => {
  const reply = choices(plan, "clarify",
    "I'd split the problem into product, delivery and listing issues. Can we look at what the reviews complain about?")[0];
  assert.equal(reply.stage, "structure");
  assert.equal(reply.say, "Which hypothesis would you test first and why?");
  assert.equal(choices(plan, "clarify", "I would segment customers by age.")[0].stage, "structure");
  assert.equal(choices(plan, "clarify", "Can we split reviews by product?")[0].stage, "clarify");
});

test("exhibit cells exclude worked rows and columns and reject unknown IDs", () => {
  const rows = exhibitInputs(plan, "table-1");
  assert.deepEqual(rows.at(-1), ["Net margin", "25%", "20%"]);
  assert.throws(() => exhibitInputs(plan, "table-2"), /Unknown exhibit/);
  const shoes = parsePlan(readFileSync("content/cases/iima-2025-consulting-112/case.md", "utf8"));
  const cells = exhibitInputs(shoes, "table-1");
  assert.equal(cells.length, 13);
  assert.ok(cells.every(row => row.length === 5));
});

test("hold for weak reasoning, timing and maths without leaking the answer", () => {
  assert.match(choices(plan, "structure", "Only costs")[0].say, /overlap/);
  assert.match(choices(plan, "analysis", "I suspect competition")[0].say, /Why/);
  assert.match(choices(plan, "analysis", "Let's discuss the weather")[0].say, /objective/);
  assert.doesNotMatch(choices(plan, "analysis", "I need a hint", 0, 479999)[0].say, /short on time/);
  assert.match(choices(plan, "analysis", "I need a hint", 0, 480000)[0].say, /short on time/);
  for (const text of ["10 * 10 = 80", "I get 999 lacs", "10 / 0 = 5"]) {
    const [reply] = choices(plan, "maths", text);
    assert.equal(reply.stage, "maths");
    assert.match(reply.say, /check/);
    assert.doesNotMatch(reply.say, /\d/);
  }
  assert.equal(choices(plan, "maths", "Revenue is 320 lacs")[0].stage, "brainstorm");
  assert.equal(choices(plan, "maths", "My final answer is 80 lacs on revenue of 320 lacs")[0].stage, "brainstorm");
  assert.equal(choices(plan, "maths", "320 × 25% = 80")[0].stage, "brainstorm");
  for (const right of ["I get 25 percent", "I get 25 % margin", "The answer is 0.25"]) {
    assert.equal(choices(plan, "maths", right)[0].stage, "brainstorm", right);
  }
  const separate = { ...plan, keyNumbers: ["80"], keyUnits: ["%"] };
  for (const right of ["I get 80%", "I get 80 percent", "I get 80", "I get 0.8"]) {
    assert.equal(choices(separate, "maths", right)[0].stage, "brainstorm", right);
  }
  // The same amount in another unit, against a figure the case gives in crores.
  const crores = { ...plan, keyNumbers: ["1.5"], keyUnits: ["INR Cr"] };
  for (const right of ["I get 1.5 crore", "I get 150 lakh", "I get ₹15 million", "I get 1,50,00,000", "I get 1.5"]) {
    assert.equal(choices(crores, "maths", right)[0].stage, "brainstorm", right);
  }
  const lakhs = { ...plan, keyNumbers: ["4.20"], keyUnits: ["INR L"] };
  for (const right of ["I get ₹420,000", "I get 4.2 lakh", "I get 4.2"]) {
    assert.equal(choices(lakhs, "maths", right)[0].stage, "brainstorm", right);
  }
  for (const wrong of ["I get 1.5 lakh", "I get 25 percent", "I get -1.5 crore"]) {
    assert.match(choices(crores, "maths", wrong)[0].say, /check/, wrong);
  }
  for (const right of ["100 + 200 + 300 = 600", "₹5 lakh × 2 = ₹10 lakh", "20% of 500 = 100", "1,200 / 4 = 300", "2 + 3 × 4 = 14"]) {
    assert.equal(choices(plan, "maths", right)[0].stage, "brainstorm", right);
  }
  assert.match(choices(plan, "maths", "100 + 200 + 300 = 900")[0].say, /check/);
  assert.equal(choices(plan, "maths", "I calculated margins")[0].stage, "maths");
  assert.equal(choices(plan, "synthesis", "Ready")[0].done, false);
});

test("release only explicitly required facts on entry, including in candidate-led plans", () => {
  const required: typeof plan = { ...plan, style: "candidate-led", facts: plan.facts.map(f =>
    ({ ...f, required: f.id === "f5" })) };
  const reply = choices(required, "structure", "Product and distribution")[0];
  assert.deepEqual(reply.revealedFactIds, ["f5"]);
  assert.match(reply.say, /stray dogs.*Where would you start/);
  assert.deepEqual(choices(required, "clarify", "Ready")[0].revealedFactIds, []);
  assert.deepEqual(choices(plan, "structure", "Product and distribution")[0].revealedFactIds, []);
});

test("fallback distinguishes complaint counts from causes and defers early requests", () => {
  // Count question in analysis must NOT disclose f5 (stray dogs root cause)
  const countReply = choices(plan, "analysis", "How many complaints did we receive?")[0];
  assert.deepEqual(countReply.revealedFactIds, []);
  assert.doesNotMatch(countReply.say, /stray dogs/i);

  // Cause/content question in analysis DOES disclose f5
  const causeReply = choices(plan, "analysis", "What are the complaints about?")[0];
  assert.deepEqual(causeReply.revealedFactIds, ["f5"]);
  assert.match(causeReply.say, /stray dogs/i);

  // Fact requested before its stage tells the student it will come up later
  const earlyFact = choices(plan, "clarify", "Are there any side effects?")[0];
  assert.deepEqual(earlyFact.revealedFactIds, []);
  assert.match(earlyFact.say, /come up later/i);

  // Exhibit requested before its stage tells the student it will come up later
  const earlyExhibit = choices(plan, "analysis", "Show me the exhibit")[0];
  assert.deepEqual(earlyExhibit.exhibitIds, []);
  assert.match(earlyExhibit.say, /come up later/i);

  // Unstaged unknown question still invites an assumption
  const unknownQuestion = choices(plan, "clarify", "What is the CEO's favorite color?")[0];
  assert.match(unknownQuestion.say, /What assumption would you make\?$/);

  // Channel/scope question about complaints in analysis must NOT disclose f5 (stray dogs root cause)
  const channelScopeReply = choices(plan, "analysis", "Are the complaints confined to Amazon?")[0];
  assert.deepEqual(channelScopeReply.revealedFactIds, []);
  assert.doesNotMatch(channelScopeReply.say, /stray dogs/i);

  // Time/location questions about complaints in analysis must NOT disclose f5
  const timeReply = choices(plan, "analysis", "When did the complaints start?")[0];
  assert.ok(!timeReply.revealedFactIds.includes("f5"));
  assert.doesNotMatch(timeReply.say, /stray dogs/i);

  const locationReply = choices(plan, "analysis", "Where are the complaints coming from?")[0];
  assert.ok(!locationReply.revealedFactIds.includes("f5"));
  assert.doesNotMatch(locationReply.say, /stray dogs/i);

  // Attribute question about complaints in analysis must NOT disclose f5
  const anonymousReply = choices(plan, "analysis", "Are the complaints anonymous?")[0];
  assert.deepEqual(anonymousReply.revealedFactIds, []);
  assert.doesNotMatch(anonymousReply.say, /stray dogs/i);

  // Legitimate clarification mentioning a channel already in the prompt ("Amazon") DOES unlock f2
  const competitorAmazon = choices(plan, "clarify", "Are competitors also getting negative reviews on Amazon?")[0];
  assert.deepEqual(competitorAmazon.revealedFactIds, ["f2"]);
  assert.match(competitorAmazon.say, /competitors are also affected/i);

  // Asking about a different channel not in the prompt ("Flipkart") must NOT unlock f2
  const competitorFlipkart = choices(plan, "clarify", "Are competitors also getting negative reviews on Flipkart?")[0];
  assert.deepEqual(competitorFlipkart.revealedFactIds, []);
});

