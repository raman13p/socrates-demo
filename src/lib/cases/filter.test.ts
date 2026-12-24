import assert from "node:assert/strict";
import { test } from "node:test";
import { loadCatalog } from "./catalog";
import { caseDetail, filterCases, startAction } from "./filter";
import { publicCaseId } from "./public-id";

const catalog = loadCatalog(`id,title,track,case_type,industry,difficulty,industry_group,secondary_types,skills,frameworks,difficulty_est,math_intensity,format,geography,est_minutes,company_style
bus,City Bus,consulting,growth,,,logistics-transport,,quant|synthesis,,easy,heavy,,,25,
app,City Maps,pm,pricing,,,technology-software,,,,,,,,,
`);
const [bus, app] = catalog;

test("each facet matches independently and missing tags remain browsable", () => {
  for (const [key, value] of Object.entries({
    case_type: "growth", industry_group: "logistics-transport", skills: "synthesis",
    difficulty_est: "easy", math_intensity: "heavy", track: "consulting",
  })) {
    assert.deepEqual(filterCases(catalog, { [key]: value }).items, [bus], key);
  }
  assert.deepEqual(filterCases(catalog, {}).items, catalog);
  assert.deepEqual(filterCases(catalog, { track: "pm" }).items, [app]);
});

test("search ignores case, choices use OR and facets use AND", () => {
  assert.deepEqual(filterCases(catalog, { q: " TY b " }).items, [bus]);
  const choices = { case_type: ["growth", "pricing"] };
  assert.deepEqual(filterCases(catalog, choices).items, catalog);
  assert.deepEqual(filterCases(catalog, { ...choices, skills: ["creativity", "quant"] }).items, [bus]);
  assert.equal(filterCases(catalog, { skills: "quant", track: "pm" }).total, 0);
  assert.equal(filterCases(catalog, { q: "missing" }).total, 0);
});

test("search finds a case by its industry, type and skills, and needs every word", () => {
  assert.deepEqual(filterCases(catalog, { q: "logistics" }).items, [bus]);
  assert.deepEqual(filterCases(catalog, { q: "quant growth" }).items, [bus]);
  assert.deepEqual(filterCases(catalog, { q: "technology-software city" }).items, [app]);
  assert.equal(filterCases(catalog, { q: "quant pricing" }).total, 0);
});

test("pages preserve repeated query values and clamp invalid page numbers", () => {
  const items = [...Array.from({ length: 30 }, () => bus), app];
  const result = filterCases(items, { page: "bad", q: "City", track: ["pm", "consulting"] });
  assert.equal(result.items.length, 30);
  assert.equal(result.pageUrl(2), "/library?q=City&track=pm&track=consulting&page=2");
  assert.deepEqual(filterCases(items, { page: "99" }).items, [app]);
});

test("detail exposes only title, tags and the bounded prompt", () => {
  const privateCase = { ...bus, solution: "secret", facts: "secret", rubric: "secret", grading: "secret" };
  const markdown = "## Prompt\nHelp the client.\n## Clarifying info / facts\nsecret\n## Solution\nsecret";
  const detail = caseDetail(privateCase, markdown);
  assert.deepEqual(Object.keys(detail).sort(), ["prompt", "tags", "title"]);
  assert.equal(detail.prompt, "Help the client.");
  assert.ok(!JSON.stringify(detail).includes("secret"));
  assert.ok(caseDetail(app, markdown).tags.includes("Not tagged yet"));
  assert.throws(() => caseDetail(bus, "## Prompt\nNo boundary"));
});

test("start actions match available interviews and drills only", () => {
  assert.equal(startAction("iima-2025-consulting-003")?.href, `/interviews/${publicCaseId("iima-2025-consulting-003")}`);
  assert.equal(startAction("denominator-a")?.href, "/drill/denominator-a");
  assert.equal(startAction("bus"), null);
});
