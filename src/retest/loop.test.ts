import assert from "node:assert/strict";
import test from "node:test";
import { loadCatalog, type CaseSummary } from "../lib/cases/catalog";
import { buildProfile } from "../profile/model";
import { compareSkill, exerciseQuestion, pickRetestCase } from "./loop";

const base: CaseSummary = {
  ...loadCatalog()[0], id: "source", case_type: "pricing", industry_group: "education",
  skills: ["quant"], difficulty_est: "medium", est_minutes: 20,
};
const loop = { caseId: "source", skill: "Maths" as const };
const grade = (level: number) => ({ level, turn: 2, quote: "Revenue is 40 times 3." });

test("retest picks a different, unseen case that needs the same skill", () => {
  const catalog = [
    base,
    { ...base, id: "seen" },
    { ...base, id: "no-maths", skills: ["synthesis" as const] },
    { ...base, id: "untagged", skills: null },
    { ...base, id: "fresh", skills: ["estimation" as const] },
  ];
  const picked = pickRetestCase(buildProfile([]), catalog, new Set(["seen"]), loop, 0);
  assert.equal(picked?.id, "fresh");
});

test("retest finds nothing when every matching case was seen", () => {
  const catalog = [base, { ...base, id: "seen" }];
  assert.equal(pickRetestCase(buildProfile([]), catalog, new Set(["seen"]), loop, 0), null);
});

test("before and after say improved, same or not yet, and too little evidence without a grade", () => {
  assert.equal(compareSkill(grade(2), grade(3)), "improved");
  assert.equal(compareSkill(grade(2), grade(2)), "same");
  assert.equal(compareSkill(grade(3), grade(1)), "not-yet");
  assert.equal(compareSkill(grade(2), null), "insufficient");
});

test("the exercise asks to redo the weak part using only case text the student was shown", () => {
  const plan = {
    prompt: "A cafe's profits fell.",
    facts: [{ id: "f1", text: "Each cup sells for 40 rupees" }, { id: "f2", text: "Rent rose by 25%" }],
    exhibits: [{ id: "table-1", cells: [["Month", "Cups"], ["May", "900"]] }, { id: "table-2", cells: [["Hidden", "77"]] }],
  };
  const text = exerciseQuestion(plan, new Set(["f1", "table-1"]), "Maths");
  assert.match(text, /A cafe's profits fell\./);
  assert.match(text, /calculation step by step/);
  assert.match(text, /Each cup sells for 40 rupees/);
  assert.match(text, /May \| 900/);
  assert.doesNotMatch(text, /25%|Hidden|earlier answer/);
  assert.doesNotMatch(exerciseQuestion(plan, new Set(), "Maths"), /Facts shared|40 rupees/);
});
