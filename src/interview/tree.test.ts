import assert from "node:assert/strict";
import test from "node:test";
import { interviewCases } from "./plan";
import { loadPlan } from "./plan-file";
import { parseTree } from "./tree";

test("framework preserves nesting, sibling order and repeated labels across roots", () => {
  assert.deepEqual(parseTree(`### Notes
- Ignore
  - Advice
### Diagram / framework
- **Profit**
  - Revenue
    - Volume
  - Costs
    - Volume
- Risks
  - Returns
![Framework](images/tree.png)`), { nodes: [
    { id: "1", label: "Profit", parentId: null },
    { id: "2", label: "Revenue", parentId: "1" },
    { id: "3", label: "Volume", parentId: "2" },
    { id: "4", label: "Costs", parentId: "1" },
    { id: "5", label: "Volume", parentId: "4" },
    { id: "6", label: "Risks", parentId: null },
    { id: "7", label: "Returns", parentId: "6" },
  ] });
});

test("image-only, absent and flat solutions have no readable tree", () => {
  for (const solution of ["### Framework\n![Framework](images/tree.png)", "None", "- A\n- B", "- A\n  - ![tree](tree.png)"]) {
    assert.equal(parseTree(solution), null);
  }
});

test("every consulting case has a tree, and no case has one with tips or notes to the interviewer in it", () => {
  for (const id of interviewCases.keys()) {
    const plan = loadPlan(id);
    // Many product casebooks give only a flat list, which is no tree.
    if (plan.track === "consulting") assert.ok(plan.tree, id);
    if (!plan.tree) continue;
    const tips = (plan.caseContext.solution.split(/^Source tips:/m)[1] ?? "").replaceAll("**", "");
    for (const { label } of plan.tree.nodes) {
      assert.doesNotMatch(label, /source tips?|interviewer guidance|brownie points|the interviewer|candidate (?:should|must|will)/i, id);
      assert.ok(!tips.includes(`- ${label}\n`), `${id}: ${label}`);
    }
  }
});

test("guidance subtrees and standalone assumptions never reach grading", () => {
  const tree = parseTree(`### Framework
- Profit
  - Assumptions: 10 units
  - Interviewer guidance:
    - Private hint
  - Revenue = 10 × 5
- Assumptions:
  - Standalone estimate
Source tips:
- Check the units`);
  assert.deepEqual(tree?.nodes.map(node => node.label), ["Profit", "Assumptions: 10 units", "Revenue = 10 × 5"]);
  assert.equal(parseTree("### Notes\n- Hint\n  - Detail\n![Framework](images/tree.png)"), null);
  assert.equal(parseTree("### Framework\n| Segment | Decision |\n| Oil | Enter |"), null);
});
