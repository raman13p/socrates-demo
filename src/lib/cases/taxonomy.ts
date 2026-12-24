import { z } from "zod";

export const CASE_TYPES = [
  "profitability", "market-entry", "growth", "pricing", "m&a", "investment", "cost-reduction",
  "operations", "supply-chain", "turnaround", "competitive-response", "new-product", "go-to-market",
  "guesstimate", "product-design", "product-metrics", "product-strategy", "root-cause",
  "social-impact", "unconventional",
] as const;

export const caseTypeSchema = z.enum(CASE_TYPES);
export const tagSchemas = {
  secondary_types: z.array(caseTypeSchema).max(2),
  industry_group: z.enum([
    "consumer-fmcg", "retail-ecommerce", "technology-software", "telecom-media", "financial-services",
    "healthcare-pharma", "automotive-mobility", "energy-utilities", "manufacturing-industrials",
    "travel-hospitality", "food-beverage", "education", "logistics-transport",
    "real-estate-infrastructure", "agriculture", "public-sector-social", "sports-entertainment",
    "professional-services", "other",
  ]),
  skills: z.array(z.enum([
    "structuring", "hypothesis", "clarifying-questions", "quant", "estimation", "exhibit-reading",
    "business-judgement", "prioritisation", "creativity", "synthesis", "product-sense",
    "metrics-definition",
  ])).min(2).max(5),
  frameworks: z.array(z.enum([
    "profit-tree", "market-sizing", "unit-economics", "break-even", "customer-journey", "value-chain",
    "porter-five-forces", "4ps", "swot", "bcg-matrix", "root-cause-tree", "funnel", "aarrr",
    "cost-benefit", "due-diligence",
  ])).max(4),
  difficulty_est: z.enum(["easy", "medium", "hard"]),
  math_intensity: z.enum(["none", "light", "heavy"]),
  format: z.enum(["interviewer-led", "candidate-led"]),
  geography: z.enum(["india", "global", "other-country"]),
  est_minutes: z.number().min(10).max(40),
  company_style: z.enum(["mckinsey", "bcg", "bain", "generic"]),
};
