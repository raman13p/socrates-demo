import "server-only";
import { z } from "zod";

const blank = (value: unknown) => (value === "" ? undefined : value);
const usd = (fallback: number) => z.preprocess(blank, z.coerce.number().positive().finite().default(fallback));

export function limits() {
  return z.object({
    LLM_DAILY_USD_PER_STUDENT: usd(1),
    LLM_DAILY_USD_SITE: usd(2),
    LLM_CALLS_PER_MINUTE_PER_STUDENT: z.preprocess(blank, z.coerce.number().int().positive().default(30)),
  }).parse(process.env);
}
