import "server-only";
import { readFileSync } from "node:fs";
import { join } from "node:path";
import { z } from "zod";
import { CASE_TYPES, tagSchemas } from "./taxonomy";

const summary = z.object({
  id: z.string().min(1),
  title: z.string().min(1),
  track: z.enum(["consulting", "pm"]),
  case_type: z.enum([...CASE_TYPES, "other"]),
  industry: z.string().nullable(),
  difficulty: z.enum(["easy", "medium", "hard"]).nullable(),
  ...tagSchemas,
  secondary_types: tagSchemas.secondary_types.nullable(),
  skills: tagSchemas.skills.nullable(),
  frameworks: tagSchemas.frameworks.nullable(),
  difficulty_est: tagSchemas.difficulty_est.nullable(),
  math_intensity: tagSchemas.math_intensity.nullable(),
  format: tagSchemas.format.nullable(),
  geography: tagSchemas.geography.nullable(),
  est_minutes: z.coerce.number().pipe(tagSchemas.est_minutes).nullable(),
  company_style: tagSchemas.company_style.nullable(),
});

export type CaseSummary = z.infer<typeof summary>;

export function loadCatalog(csv = readFileSync(join(process.cwd(), "content/index.csv"), "utf8")): CaseSummary[] {
  const rows: CaseSummary[] = [];
  const columns: string[] = [];
  let cells: string[] = [];
  // Quoted titles can contain commas, doubled quotes and line breaks.
  const cell = /(?:"((?:[^"]|"")*)"|([^",\r\n]*))(,|\r?\n|$)/y;
  while (cell.lastIndex < csv.length) {
    const match = cell.exec(csv);
    if (!match) throw new Error("Malformed case index CSV");
    cells.push(match[1]?.replaceAll('""', '"') ?? match[2]);
    if (match[3] === ",") continue;
    if (!columns.length) {
      columns.push(...cells);
    } else {
      if (cells.length !== columns.length) throw new Error("Wrong column count in case index");
      const row: Record<string, string | string[] | null> = Object.fromEntries(columns.map((name, i) => [name, cells[i] || null]));
      for (const key of ["secondary_types", "skills", "frameworks"]) {
        const value = row[key];
        if (typeof value === "string") row[key] = value.split("|");
      }
      rows.push(summary.parse(row));
    }
    cells = [];
  }
  if (!columns.length || cells.length) throw new Error("Incomplete case index");
  return rows;
}
