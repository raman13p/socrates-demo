import assert from "node:assert/strict";
import { randomUUID } from "node:crypto";
import test from "node:test";
import { formatDate, groupEntries, parseEntryForm, practiceHref, type FinalsEntry } from "./entries";

function form(values: Record<string, string>) {
  const data = new FormData();
  for (const [key, value] of Object.entries(values)) data.set(key, value);
  return data;
}

const valid = { company: " McKinsey ", role: "Associate", track: "consulting", stage: "shortlisted", date: "", note: "  " };

test("parseEntryForm trims text and treats blank optional fields as unset", () => {
  const result = parseEntryForm(form(valid));
  assert.ok(result.success);
  assert.deepEqual(result.data, {
    company: "McKinsey",
    role: "Associate",
    track: "consulting",
    stage: "shortlisted",
    date: undefined,
    note: undefined,
  });
});

test("parseEntryForm rejects missing company, unknown stage and bad dates", () => {
  const missing = parseEntryForm(form({ ...valid, company: "  " }));
  assert.equal(missing.success, false);
  assert.equal(missing.error?.issues[0].message, "Add the company name.");
  assert.equal(parseEntryForm(form({ ...valid, stage: "hired" })).success, false);
  assert.equal(parseEntryForm(form({ ...valid, date: "2027-02-30" })).success, false);
  assert.equal(parseEntryForm(form({ ...valid, note: "x".repeat(501) })).success, false);
});

test("parseEntryForm counts each submitted line break once", () => {
  // 100 lines of four characters, joined the way browsers submit a textarea: 400 + 99 breaks = 499 characters.
  const note = Array.from({ length: 100 }, () => "note").join("\r\n");
  const result = parseEntryForm(form({ ...valid, note }));
  assert.ok(result.success);
  assert.equal(result.data.note?.length, 499);
});

function entry(company: string, stage: FinalsEntry["stage"], date?: string): FinalsEntry {
  return { id: randomUUID(), updatedAt: 0, company, role: "Associate", track: "consulting", stage, date };
}

test("groupEntries orders stages and puts upcoming dates first", () => {
  const groups = groupEntries(
    [
      entry("Past", "interviewing", "2026-12-01"),
      entry("Older", "interviewing", "2026-11-01"),
      entry("Undated", "interviewing"),
      entry("Later", "interviewing", "2027-01-20"),
      entry("Today", "interviewing", "2026-12-22"),
      entry("Offer", "offer"),
      entry("Applied", "applied"),
    ],
    "2026-12-22",
  );
  assert.deepEqual(groups.map(group => group.stage), ["applied", "interviewing", "offer"]);
  assert.deepEqual(groups[1].entries.map(item => item.company), ["Today", "Later", "Undated", "Past", "Older"]);
});

test("practiceHref links each track to suitable cases", () => {
  assert.equal(practiceHref("consulting"), "/library?track=consulting");
  assert.equal(practiceHref("pm"), "/library?track=pm");
  assert.equal(practiceHref("other"), "/library");
});

test("formatDate renders a fixed day-month-year format", () => {
  assert.equal(formatDate("2027-01-05"), "5 Jan 2027");
});
