import "server-only";
import { existsSync, readdirSync, readFileSync } from "node:fs";
import { join } from "node:path";
import { parse } from "yaml";
import { loadCatalog } from "../lib/cases/catalog";
import { loadLearnArticles } from "../lib/learn/load";
import { journeyFileSchema, journeyIdSchema, type Journey, type JourneyModule } from "./schema";

interface JourneyValidationRefs {
  learnSlugs: ReadonlySet<string>;
  caseIds: ReadonlySet<string>;
}

interface LoadJourneysOptions {
  dir?: string;
  learnSlugs?: ReadonlySet<string>;
  caseIds?: ReadonlySet<string>;
}

interface JourneyCheckResult {
  journeys: Journey[];
  errors: string[];
}

function defaultJourneysDir() {
  return join(process.cwd(), "content/journeys");
}

function resolveRefs(options: LoadJourneysOptions = {}): JourneyValidationRefs {
  const learnSlugs = options.learnSlugs ?? new Set(loadLearnArticles().map(article => article.slug));
  const caseIds = options.caseIds ?? new Set(loadCatalog().map(row => row.id));
  return { learnSlugs, caseIds };
}

function assertAcyclic(modules: readonly JourneyModule[]) {
  const byId = new Map(modules.map(mod => [mod.id, mod]));
  // 0 = unvisited, 1 = visiting (on active stack), 2 = visited
  const state = new Map<string, 0 | 1 | 2>();

  const visit = (id: string, stack: string[]) => {
    const current = state.get(id) ?? 0;
    if (current === 2) return;
    if (current === 1) {
      const cycleStart = stack.indexOf(id);
      const cycle = [...stack.slice(cycleStart), id].join(" -> ");
      throw new Error(`Cycle in prerequisites: ${cycle}`);
    }
    state.set(id, 1);
    const mod = byId.get(id);
    if (mod) {
      for (const prereq of mod.prerequisites) {
        visit(prereq, [...stack, id]);
      }
    }
    state.set(id, 2);
  };

  for (const mod of modules) {
    if ((state.get(mod.id) ?? 0) === 0) visit(mod.id, []);
  }
}

export function parseJourney(
  yamlContent: string,
  expectedId: string,
  refs: JourneyValidationRefs,
): Journey {
  const id = journeyIdSchema.parse(expectedId);
  const parsedYaml: unknown = parse(yamlContent);
  const data = journeyFileSchema.parse(parsedYaml);

  if (data.id && data.id !== id) {
    throw new Error(`Journey ID mismatch: expected "${id}", got "${data.id}"`);
  }

  const moduleIds = new Set<string>();
  const orders = new Set<number>();
  for (const mod of data.modules) {
    if (moduleIds.has(mod.id)) {
      throw new Error(`Duplicate module ID "${mod.id}" in journey "${id}"`);
    }
    moduleIds.add(mod.id);

    if (orders.has(mod.order)) {
      throw new Error(`Duplicate module order ${mod.order} in journey "${id}"`);
    }
    orders.add(mod.order);
  }

  for (const mod of data.modules) {
    for (const slug of mod.learn) {
      if (!refs.learnSlugs.has(slug)) {
        throw new Error(`Unknown learn slug "${slug}" in module "${mod.id}"`);
      }
    }
    for (const caseId of mod.practice) {
      if (!refs.caseIds.has(caseId)) {
        throw new Error(`Unknown case ID "${caseId}" in module "${mod.id}"`);
      }
    }
    for (const prereq of mod.prerequisites) {
      if (!moduleIds.has(prereq)) {
        throw new Error(`Unknown prerequisite "${prereq}" in module "${mod.id}"`);
      }
    }
  }

  assertAcyclic(data.modules);

  const sortedModules = [...data.modules].sort((a, b) => a.order - b.order);
  return {
    id,
    title: data.title,
    track: data.track,
    source: data.source,
    modules: sortedModules,
  };
}

function listJourneyFiles(dir: string): string[] {
  if (!existsSync(dir)) return [];
  return readdirSync(dir)
    .filter(name => name.endsWith(".yaml"))
    .sort();
}

export function checkJourneys(options: LoadJourneysOptions = {}): JourneyCheckResult {
  const dir = options.dir ?? defaultJourneysDir();
  const files = listJourneyFiles(dir);
  if (!files.length) return { journeys: [], errors: [] };

  const refs = resolveRefs(options);
  const journeys: Journey[] = [];
  const errors: string[] = [];

  for (const file of files) {
    const id = file.slice(0, -5);
    try {
      const raw = readFileSync(join(dir, file), "utf8");
      journeys.push(parseJourney(raw, id, refs));
    } catch (error) {
      errors.push(`${file}: ${error instanceof Error ? error.message : String(error)}`);
    }
  }

  return { journeys, errors };
}

export function loadJourneys(options: LoadJourneysOptions = {}): Journey[] {
  const dir = options.dir ?? defaultJourneysDir();
  const files = listJourneyFiles(dir);
  if (!files.length) return [];

  const refs = resolveRefs(options);
  return files.map(file => {
    const id = file.slice(0, -5);
    const raw = readFileSync(join(dir, file), "utf8");
    return parseJourney(raw, id, refs);
  });
}

export function loadJourney(
  journeyId: string,
  options: LoadJourneysOptions = {},
): Journey | null {
  const parsed = journeyIdSchema.safeParse(journeyId);
  if (!parsed.success) return null;

  const dir = options.dir ?? defaultJourneysDir();
  const filePath = join(dir, `${parsed.data}.yaml`);
  if (!existsSync(filePath)) return null;

  const refs = resolveRefs(options);
  const raw = readFileSync(filePath, "utf8");
  return parseJourney(raw, parsed.data, refs);
}
