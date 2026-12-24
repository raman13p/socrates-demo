import { readFileSync } from "node:fs";
import { z } from "zod";
import { PROMPT_VERSION } from "../../evaluator/prompt";
import { live, mock } from "../../evaluator/providers";
import { validate } from "../../evaluator/validate";

export const caseId = z.literal("denominator-a");

export function loadPrompt(id: string) {
  const file = `content/drills/${caseId.parse(id)}/prompt.md`;
  return z.string().trim().min(1).parse(readFileSync(file, "utf8"));
}

export async function evaluateAnswer(answer: string) {
  const question = loadPrompt(caseId.value);
  const rubric = readFileSync(`content/drills/${caseId.value}/rubric.md`, "utf8");
  const rubricVersion = z.string().parse(rubric.match(/^version: (\d+)$/m)?.[1]);
  const provider = z.enum(["mock", "live"]).default("mock").parse(process.env.EVAL_PROVIDER);
  const { output, ...meta } = provider === "live"
    ? await live(question, rubric, answer)
    : mock({
        verdict: "insufficient_evidence",
        why_it_matters: "Flat total revenue can hide a change in what each meal earns.",
        one_action: "What would you compare per meal before deciding to cut delivery costs?",
      });
  const result = validate(output, answer, question);
  return {
    feedback: result.value ?? null,
    run: { ...meta, promptVersion: PROMPT_VERSION, rubricVersion },
  };
}
