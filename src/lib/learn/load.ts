import "server-only";
import { existsSync, readdirSync, readFileSync } from "node:fs";
import { join } from "node:path";
import { parse } from "yaml";
import { z } from "zod";
import { caseTypeSchema, tagSchemas } from "../cases/taxonomy";

export const LEARN_TRACKS = ["consulting", "pm"] as const;
export const LEARN_CATEGORIES = ["framework", "concept", "how-to", "glossary"] as const;

export const TRACK_LABELS: Record<LearnTrack, string> = {
  consulting: "Consulting",
  pm: "Product Management",
};

export const CATEGORY_LABELS: Record<LearnCategory, string> = {
  framework: "Frameworks",
  concept: "Concepts",
  "how-to": "How-to",
  glossary: "Glossary",
};

export const CATEGORY_SINGULAR: Record<LearnCategory, string> = {
  framework: "Framework",
  concept: "Concept",
  "how-to": "How-to",
  glossary: "Glossary",
};

export const learnTrackSchema = z.enum(LEARN_TRACKS);
export const learnCategorySchema = z.enum(LEARN_CATEGORIES);
export const learnSlugSchema = z.string().regex(/^[a-z0-9]+(?:-[a-z0-9]+)*$/);
export const learnTagSchema = z.union([
  tagSchemas.skills.element,
  tagSchemas.frameworks.element,
]);

export const learnFrontMatterSchema = z.strictObject({
  title: z.string().trim().min(1),
  track: learnTrackSchema,
  category: learnCategorySchema,
  tags: z.array(learnTagSchema).min(1),
  source: z.string().trim().min(1),
  related_case_types: z.array(caseTypeSchema).min(1),
});

export type LearnTrack = z.infer<typeof learnTrackSchema>;
export type LearnCategory = z.infer<typeof learnCategorySchema>;
export type LearnTag = z.infer<typeof learnTagSchema>;
export type LearnFrontMatter = z.infer<typeof learnFrontMatterSchema>;

export interface LearnArticle extends LearnFrontMatter {
  slug: string;
  summary: string;
  body: string;
}

const FRONT_MATTER_PATTERN = /^---\r?\n([\s\S]*?)\r?\n---\r?\n([\s\S]*)$/;

function extractSummary(body: string): string {
  const whatItIs = /^## What it is\r?\n+([\s\S]*?)(?:\r?\n## |\r?\n\r?\n|$)/m.exec(body)?.[1];
  const candidate = whatItIs ?? body.split(/\r?\n\r?\n/).find(block => !block.trim().startsWith("#")) ?? "";
  return candidate.replace(/\s+/g, " ").trim();
}

export function parseLearnArticle(
  markdown: string,
  expected: { slug: string; track?: LearnTrack },
): LearnArticle {
  const slug = learnSlugSchema.parse(expected.slug);
  const match = FRONT_MATTER_PATTERN.exec(markdown);
  if (!match) {
    throw new Error(`Learn article "${slug}" is missing valid YAML front matter`);
  }

  const parsedYaml: unknown = parse(match[1]);
  const frontMatter = learnFrontMatterSchema.parse(parsedYaml);

  if (expected.track && frontMatter.track !== expected.track) {
    throw new Error(
      `Learn article "${slug}" track mismatch: expected "${expected.track}", got "${frontMatter.track}"`,
    );
  }

  const body = match[2].trim();
  if (!body) {
    throw new Error(`Learn article "${slug}" has an empty body`);
  }

  return {
    ...frontMatter,
    slug,
    summary: extractSummary(body),
    body,
  };
}

function defaultLearnDir() {
  return join(process.cwd(), "content/learn");
}

export function loadLearnArticles(baseDir = defaultLearnDir()): LearnArticle[] {
  const articles: LearnArticle[] = [];
  for (const track of LEARN_TRACKS) {
    const dir = join(baseDir, track);
    if (!existsSync(dir)) continue;
    const files = readdirSync(dir)
      .filter(file => file.endsWith(".md"))
      .sort();
    for (const file of files) {
      const slug = file.slice(0, -3);
      const raw = readFileSync(join(dir, file), "utf8");
      articles.push(parseLearnArticle(raw, { slug, track }));
    }
  }
  return articles;
}

export function loadLearnArticle(
  track: string,
  slug: string,
  baseDir = defaultLearnDir(),
): LearnArticle | null {
  const parsedTrack = learnTrackSchema.safeParse(track);
  const parsedSlug = learnSlugSchema.safeParse(slug);
  if (!parsedTrack.success || !parsedSlug.success) return null;

  const filePath = join(baseDir, parsedTrack.data, `${parsedSlug.data}.md`);
  if (!existsSync(filePath)) return null;

  const raw = readFileSync(filePath, "utf8");
  return parseLearnArticle(raw, { slug: parsedSlug.data, track: parsedTrack.data });
}
