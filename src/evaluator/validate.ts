import { verdictSchema } from "./schema";

function normalize(value: string) {
  return value.replace(/\s+/g, " ").trim();
}

function numbers(value: string): string[] {
  return value.match(/[-+]?\d[\d,]*(?:\.\d+)?(?:%|\s*(?:lakhs?|crores?))?/gi) ?? [];
}

export function validate(output: unknown, answer: string, question: string) {
  const parsed = verdictSchema.safeParse(output);
  if (!parsed.success) return { error: "malformed" } as const;
  const { quote, missing_test, why_it_matters, one_action, verdict } = parsed.data;
  if (quote && !normalize(answer).includes(normalize(quote))) {
    return { error: "fabricated quote" } as const;
  }
  if (missing_test) {
    const [test, fact, ...extra] = missing_test.split("|");
    if (!test.trim() || !fact?.trim() || extra.length) return { error: "malformed" } as const;
    if (!normalize(question).includes(normalize(fact))) return { error: "invented fact" } as const;
  }
  if (verdict === "material_error" && !quote && !missing_test) {
    return { error: "unsupported criticism" } as const;
  }
  const known = numbers(normalize(question));
  const feedback = [missing_test, why_it_matters, one_action].join(" ");
  if (numbers(normalize(feedback)).some(n => !known.includes(n))) {
    return { error: "invented fact" } as const;
  }
  return { value: parsed.data };
}
