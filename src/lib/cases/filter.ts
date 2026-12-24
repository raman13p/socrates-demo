import { z } from "zod";
import { cases } from "@/app/interviews/cases";
import { caseId as drillId } from "../drills/load";
import type { CaseSummary } from "./catalog";
import { publicCaseId } from "./public-id";

export const facets = {
  case_type: "Case type",
  industry_group: "Industry group",
  skills: "Skills",
  difficulty_est: "Difficulty",
  math_intensity: "Maths intensity",
  track: "Track",
} as const;

type Facet = keyof typeof facets;
const keys = Object.keys(facets) as Facet[];
const values = z.union([z.string(), z.array(z.string())])
  .transform(value => [value].flat().filter(Boolean)).catch([]);

/** Cases where every word of the search is in the title, case type, industry, skills or frameworks. */
export function searchCases(catalog: CaseSummary[], q: string) {
  const words = q.toLowerCase().split(/[\s-]+/).filter(Boolean);
  return catalog.filter(item => {
    const text = [
      item.title, item.case_type, item.industry, item.industry_group,
      item.secondary_types, item.skills, item.frameworks,
    ].flat().join(" ").replaceAll("-", " ").toLowerCase();
    return words.every(word => text.includes(word));
  });
}

export function filterCases(catalog: CaseSummary[], query: Record<string, unknown>) {
  const q = z.string().trim().catch("").parse(query.q);
  const params = new URLSearchParams();
  if (q) params.set("q", q);
  const filters = keys.map(key => {
    const selected = values.parse(query[key]);
    for (const value of selected) params.append(key, value);
    const options = new Set(catalog.flatMap(item => item[key] ?? []));
    return { key, selected, options: [...options].sort() };
  });
  const matches = searchCases(catalog, q).filter(item =>
    filters.every(({ key, selected }) => !selected.length ||
      [item[key]].flat().some(value => value !== null && selected.includes(value))));
  const pages = Math.max(1, Math.ceil(matches.length / 30));
  const page = Math.min(pages, z.coerce.number().int().positive().catch(1).parse(query.page));
  return {
    filters, q, page, pages, total: matches.length,
    items: matches.slice((page - 1) * 30, page * 30),
    pageUrl: (number: number) => {
      const url = new URLSearchParams(params);
      url.set("page", String(number));
      return `/library?${url}`;
    },
  };
}

export function startAction(id: string) {
  if (Object.hasOwn(cases, id)) return { href: `/interviews/${publicCaseId(id)}`, label: "Start interview" };
  if (drillId.safeParse(id).success) return { href: `/drill/${id}`, label: "Practise" };
  return null;
}

export function caseDetail(item: CaseSummary, markdown: string) {
  // Require the section boundary so a malformed case cannot expose the rest of the file.
  const prompt = z.string().trim().min(1).parse(
    /^## Prompt\r?\n([\s\S]*?)^## /m.exec(markdown)?.[1],
  );
  const tags = [
    item.track, item.case_type, ...(item.secondary_types ?? []), item.industry_group,
    item.difficulty_est ?? item.difficulty, item.math_intensity && `Maths · ${item.math_intensity}`,
    ...(item.skills ?? ["Not tagged yet"]), ...(item.frameworks ?? []),
    item.format, item.geography, item.company_style, item.est_minutes && `${item.est_minutes} min`,
  ].filter(Boolean);
  return { title: item.title, tags, prompt };
}
