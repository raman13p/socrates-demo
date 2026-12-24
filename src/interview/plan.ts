import { readdirSync, readFileSync } from "node:fs";
import { z } from "zod";
import { loadCatalog } from "../lib/cases/catalog";
import { loadPlan, stages } from "./plan-file";

export { parsePlan, stages } from "./plan-file";
export type Stage = typeof stages[number];
export type InterviewPlan = ReturnType<typeof loadPlan>;

const index = readFileSync("content/index.csv", "utf8");
const catalog = new Map(loadCatalog(index).map(row => [row.id, row]));
export const interviewCases = new Map<string, string[]>();
export const planErrors: string[] = [];

for (const name of readdirSync("content/interviews").filter(name => name.endsWith(".yaml"))) {
  const id = name.slice(0, -5);
  try {
    const row = catalog.get(id);
    if (!row || !index.includes(`,content/cases/${id},visually_verified,clean,`)) {
      throw new Error("Unapproved case");
    }
    loadPlan(id);
    interviewCases.set(id, [row.title, row.case_type, row.industry ?? ""]);
  } catch (error) {
    // Keep other interviews available. The content check reports every failure.
    planErrors.push(`${name}: ${error}`);
  }
}

// Existing routes and session records use this schema and its static params.
export const pilot = z.enum([...interviewCases.keys()]);
