import assert from "node:assert/strict";
import { mkdtempSync, rmSync, symlinkSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import test from "node:test";
import { openInterview } from "@/app/interviews/actions";
import { userIdFromEmail } from "@/lib/auth/policy";
import { runWithTestUser } from "@/lib/auth/session";
import { publicCaseId } from "@/lib/cases/public-id";
import { releasable } from "./guard";
import { metrics } from "./metrics";
import { loadPlan } from "./plan-file";
import { choices } from "./rules";
import { interviewCases, type Stage } from "./plan";

const plans = [...interviewCases.keys()].map(loadPlan).filter(plan => plan.track === "pm");

function released(caseId: string, currentStage: Stage, candidateText: string) {
  const plan = loadPlan(caseId);
  const ids = releasable({
    plan, currentStage, candidateText, candidateHistory: [], whiteboardText: "",
    alreadyRevealedFactIds: new Set(), alreadyRevealedExhibitIds: new Set(), hintsInStage: 0,
  }).factIds;
  return plan.facts.filter(fact => ids.includes(fact.id)).map(fact => fact.text).join(" ");
}

test("the prepared questions never suggest a casebook's own strategy", () => {
  assert.equal(plans.length, 10);
  for (const plan of plans) {
    for (const question of Object.values(plan.probes).flat()) {
      assert.doesNotMatch(question, /freemium|premium|pilot|below|cheaper|bundle|trust|remodel|smaller cities/i, `${plan.id}: ${question}`);
    }
  }
});

test("asking about one change doesn't give away the diagnosis", () => {
  const update = released("iima-2026-pm-036", "analysis", "Was there any recent update or feature change?");
  assert.match(update, /increased the proportion of speaking exercises/);
  assert.doesNotMatch(update, /drop off/);
  assert.match(released("iima-2026-pm-036", "maths", "Which exercise type do users drop off at?"), /drop off/);

  assert.match(released("iima-2026-pm-038", "analysis", "Did driver incentives change?"), /incentive/);
  for (const question of ["Has anything in the app changed recently?", "Did we ship any new feature?"]) {
    assert.match(released("iima-2026-pm-038", "analysis", question), /location/, question);
  }
});

test("a question that only shares a word or a few letters with a clue doesn't reveal it", () => {
  const cases: [caseId: string, question: string, clue: RegExp][] = [
    ["iima-2026-pm-036", "Is the app crashing?", /speaking/],
    ["iima-2026-pm-036", "Did the subscription price change?", /speaking/],
    ["iima-2026-pm-038", "Is the app free?", /location/],
    ["iima-2026-pm-038", "Did driver incentives change?", /location/],
    ["iima-2026-pm-038", "Have shipping costs gone up?", /location/],
    ["iimb-2026-pm-019", "What is the business goal?", /shortage/],
    ["iimb-2026-pm-032", "Do we have any feedback?", /rain fee/],
    ["iimb-2026-pm-032", "Do we have any customer feedback?", /rain fee/],
    ["iimb-2026-pm-032", "How was the weather?", /rain fee/],
    ["iimb-2026-pm-040", "Did we update our prices?", /home screen/],
    ["iimb-2026-pm-040", "Did shipping costs change?", /home screen/],
    ["iimb-2026-pm-040", "Did our search ads change?", /add-to-cart/],
    ["iimb-2026-pm-043", "Did we change the payment gateway?", /entry process/],
    ["iimb-2026-pm-043", "Are there errors at the gateway?", /entry process/],
    ["iimb-2026-pm-078", "Can you share more?", /90%/],
    ["iimb-2026-pm-078", "Can you tell me more?", /90%/],
    ["iimb-2026-pm-078", "What is the aim of this estimate?", /AI tools/],
  ];
  for (const [caseId, question, clue] of cases) {
    assert.doesNotMatch(released(caseId, "analysis", question), clue, question);
    for (const choice of choices(loadPlan(caseId), "analysis", question)) assert.doesNotMatch(choice.say, clue, question);
  }
});

test("the stock interviewer doesn't take \"driven by business\" for a question about bus drivers", () => {
  // The model may still mention the shortage: "driven" and "drivers" share a stem, and it is background, not the answer.
  for (const choice of choices(loadPlan("iimb-2026-pm-019"), "analysis", "Is growth driven by business users?")) assert.doesNotMatch(choice.say, /shortage/);
});

test("a product estimate is wrong only when its arithmetic is", () => {
  const reply = (caseId: string, text: string) => choices(loadPlan(caseId), "maths", text)[0].say;
  for (const text of ["I get ₹149 per month", "I get ₹159 per month"]) assert.doesNotMatch(reply("iima-2026-pm-033", text), /looks off/, text);
  for (const text of ["The answer is 200K queries per second", "I get 150,000"]) assert.doesNotMatch(reply("iimb-2026-pm-078", text), /looks off/, text);
  assert.match(reply("iima-2026-pm-033", "3 × 100 = 500"), /looks off/);
  const plan = loadPlan("iima-2026-pm-033");
  const { checks } = metrics([
    { role: "start", caseId: plan.id, timestamp: 0 },
    { role: "candidate", requestId: crypto.randomUUID(), text: "I would charge ₹159 a month.", timestamp: 1_000 },
  ], plan);
  assert.deepEqual(checks, []);
});

test("the student is told that it is a product management interview", async t => {
  const cwd = process.cwd();
  const dir = mkdtempSync(join(tmpdir(), "socrates-pm-"));
  symlinkSync(join(cwd, "content"), join(dir, "content"));
  process.chdir(dir);
  t.after(() => {
    process.chdir(cwd);
    rmSync(dir, { recursive: true, force: true });
  });
  const student = { id: userIdFromEmail("pm@iimb.ac.in"), email: "pm@iimb.ac.in", name: "PM" };
  const opening = async (caseId: string) =>
    (await runWithTestUser(student, () => openInterview(publicCaseId(caseId), null))).lines[0].text;
  assert.match(await opening("iima-2026-pm-005"), /^This is a product management interview\. /);
  assert.doesNotMatch(await opening("iima-2025-consulting-064"), /product management/);
});
