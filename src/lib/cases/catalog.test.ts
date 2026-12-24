import { test } from "node:test";
import assert from "node:assert/strict";
import { loadCatalog } from "./catalog";

const csv = `id,title,track,case_type,industry,difficulty,industry_group,secondary_types,skills,frameworks,difficulty_est,math_intensity,format,geography,est_minutes,company_style,answer_key
demo,"Bus, ""Express""",consulting,growth,Transport,,logistics-transport,,quant|synthesis,,,,,,25,,private
`;

test("catalogue decodes CSV and returns only public fields", () => {
  const [item] = loadCatalog(csv);
  assert.equal(item.title, 'Bus, "Express"');
  assert.deepEqual(item.skills, ["quant", "synthesis"]);
  assert.equal(item.frameworks, null);
  assert.equal(item.est_minutes, 25);
  assert.ok(!("answer_key" in item));
});

test("catalogue rejects malformed CSV and invalid tags", () => {
  assert.throws(() => loadCatalog(csv.replace('"Bus', 'Bus')), /Malformed/);
  assert.throws(() => loadCatalog(csv.replace("quant", "unknown")), /skills/);
});

test("catalogue rejects an index without taxonomy columns", () => {
  assert.throws(() => loadCatalog("id,title,track,case_type,industry,difficulty\ndemo,Bus,consulting,growth,Transport,\n"), /industry_group/);
});
