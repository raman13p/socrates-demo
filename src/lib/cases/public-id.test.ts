import assert from "node:assert/strict";
import test from "node:test";
import { loadCatalog } from "./catalog";
import { caseIdFrom, publicCaseId } from "./public-id";

test("every case has its own public ID, which leads back to it and doesn't name its casebook", () => {
  const catalog = loadCatalog();
  const publicIds = catalog.map(item => publicCaseId(item.id));
  assert.equal(new Set(publicIds).size, catalog.length);
  catalog.forEach(({ id, title }, i) => {
    assert.equal(caseIdFrom(publicIds[i]), id);
    assert.match(publicIds[i], /^[a-z0-9]+(-[a-z0-9]+)*$/);
    const book = id.split("-")[0];
    // A few cases are about a campus, so their title names it.
    if (!title.toLowerCase().includes(book)) assert.ok(!publicIds[i].includes(book), publicIds[i]);
  });
  assert.match(publicCaseId("iima-2025-consulting-064"), /^pepper-spray-manufacturer-[0-9a-f]{6}$/);
});

test("a casebook ID or an unknown ID opens nothing", () => {
  assert.equal(caseIdFrom("iima-2025-consulting-064"), null);
  assert.equal(caseIdFrom("pepper-spray-manufacturer"), null);
  assert.throws(() => publicCaseId("missing"), /Unknown case/);
});
