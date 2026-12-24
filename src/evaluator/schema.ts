import { z } from "zod";

const text = z.string().regex(/\S/);
export const verdictSchema = z.strictObject({
  verdict: z.enum(["sound", "material_error", "insufficient_evidence"]),
  quote: text.optional(),
  missing_test: text.optional(),
  why_it_matters: text,
  one_action: text,
});

export const responsesSchema = z.array(z.object({
  id: z.enum(["strong", "alternative", "polished-incomplete", "weak", "terse-valid"]),
  answer: text,
  label: verdictSchema.shape.verdict,
  mock: verdictSchema,
  fabricatedMock: verdictSchema.optional(),
})).length(5).refine(rows => new Set(rows.map(row => row.id)).size === 5);
