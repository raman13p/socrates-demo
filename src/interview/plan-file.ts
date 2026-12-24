import "server-only";
import { readFileSync } from "node:fs";
import { parse } from "yaml";
import { z } from "zod";
import { parseTree } from "./tree";

export const stages = ["clarify", "structure", "analysis", "maths", "brainstorm", "synthesis"] as const;
const stage = z.enum(stages);
const id = z.string().regex(/^[a-z0-9][a-z0-9_-]*$/);
const text = z.string().trim().min(1);
const metadata = z.object({
  id, has_tree: z.boolean().nullish(), track: z.enum(["consulting", "pm"]).default("consulting"), case_type: text.optional(), review_status: z.literal("visually_verified"), qa_status: z.literal("clean"),
});
const questions = z.array(text.regex(/^[^?]+\?$/)).min(2).max(4);
const schema = z.strictObject({
  case_id: id,
  style: z.enum(["candidate-led", "interviewer-led"]).optional(),
  facts: z.array(z.strictObject({
    id, stage, required: z.boolean().optional(), text: text.regex(/^[^?]+$/), topics: z.array(text).min(1),
  })).min(1),
  exhibits: z.array(z.strictObject({
    id, stage, cells: z.array(z.array(text).min(1)).min(1),
  })),
  key_numbers: z.array(z.strictObject({
    label: text, value: z.union([z.number(), text]).transform(String), unit: text,
    tolerance: z.literal(0.05),
  })),
  probes: z.strictObject({
    clarify: questions, structure: questions, analysis: questions, maths: questions,
    brainstorm: questions.default(["What alternatives would you consider?", "What trade-offs would you weigh?"]),
    synthesis: questions,
  }),
  synthesis_points: z.array(text).min(1),
});

export function parsePlan(markdown: string, yaml?: string) {
  const [, header, body] = markdown.split(/^---\s*$/m);
  const { id, track, case_type, has_tree } = metadata.parse(parse(header));
  const data = schema.parse(parse(yaml ?? readFileSync(`content/interviews/${id}.yaml`, "utf8")));
  if (data.case_id !== id) throw new Error("Case ID mismatch");
  const [, , prompt, , info, , transcript, , solution, , recommendation, , tables] = z.tuple([
    z.literal(""), z.literal("Prompt"), text,
    z.literal("Clarifying info / facts"), text,
    z.literal("Interviewer–candidate transcript"), text,
    z.literal("Solution / approach"), text,
    z.literal("Recommendation"), text,
    z.literal("Exhibits"), text,
  ]).parse(body?.split(/^## (.+)$/m).map(s => s.trim()));
  if (prompt === "None") throw new Error("Missing prompt");
  const ids = [...data.facts, ...data.exhibits].map(item => item.id);
  if (new Set(ids).size !== ids.length) throw new Error("Duplicate ID");

  // Only source facts and interviewer replies can be released, never solution notes.
  const replies = [...transcript.matchAll(/^Interviewer: (.+)$/gm)].map(match => match[1]);
  for (const fact of data.facts) {
    if (!info.includes(fact.text) && !replies.some(line => line.includes(fact.text))) {
      throw new Error("Unknown fact " + fact.id);
    }
  }
  for (const exhibit of data.exhibits) {
    const table = tables.split(/^### Table /m).find(part => part.split(" ")[0] === exhibit.id.slice(6));
    const rows = table?.split("\n").filter(line => line.startsWith("|"))
      .map(line => line.split("|").slice(1, -1).map(cell => cell.trim()));
    if (!/^table-\d+$/.test(exhibit.id) || !rows ||
        !exhibit.cells.every(cells => rows.some(row => cells.every((cell, i) => cell === row[i])))) {
      throw new Error("Unknown exhibit cells " + exhibit.id);
    }
  }
  const numbers = new Set([prompt, info, transcript, solution, recommendation, tables]
    .join("\n").replace(/^(?:!|###).*$/gm, "").match(/\d+(?:,\d{3})*(?:\.\d+)?%?/g));
  const keyNumbers = data.key_numbers.map(key => key.value);
  for (const value of keyNumbers) {
    if (!numbers.has(value)) throw new Error("Unknown number " + value);
  }
  for (const line of [...Object.values(data.probes).flat(), ...data.synthesis_points]) {
    for (const token of line.match(/\d+(?:,\d{3})*(?:\.\d+)?%?/g) ?? []) {
      if (!numbers.has(token)) throw new Error("Unknown number " + token);
    }
  }
  const branches = Array.from(solution.matchAll(/^  - (.+)$/gm), match => match[1]);
  const style = data.style ?? (case_type === "profitability" || case_type === "market-entry"
    ? "candidate-led" : "interviewer-led");
  const opening = data.facts.filter(f => f.required && f.stage === "clarify");
  return {
    id, track, style, prompt: [...(track === "pm" ? ["This is a product management interview."] : []), prompt, ...opening.map(f => f.text)].join(" "), stages,
    facts: data.facts, tree: has_tree === false ? null : parseTree(solution), branches, exhibits: data.exhibits,
    keyNumbers, keyUnits: data.key_numbers.map(key => key.unit), probes: data.probes, synthesisPoints: data.synthesis_points,
    caseContext: {
      prompt,
      factsText: info,
      transcript,
      solution,
      recommendation,
      exhibitsText: tables,
    },
  };
}

export function loadPlan(caseId: string) {
  const safeId = id.parse(caseId);
  const plan = parsePlan(readFileSync(`content/cases/${safeId}/case.md`, "utf8"));
  if (plan.id !== safeId) throw new Error("Case ID mismatch");
  return plan;
}
