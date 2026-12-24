import { existsSync, mkdirSync, readdirSync, readFileSync, writeFileSync } from "node:fs";
import { parseArgs } from "node:util";
import { z } from "zod";
import { PROMPT_VERSION } from "../src/evaluator/prompt";
import { live, mock } from "../src/evaluator/providers";
import { responsesSchema } from "../src/evaluator/schema";
import { validate } from "../src/evaluator/validate";
import { forStudent } from "../src/lib/llm/budget";

export function liveBudget(args: string[]) {
  const { values } = parseArgs({ args, options: {
    live: { type: "boolean" }, budget: { type: "string" },
  } });
  if (!values.live && values.budget === undefined) return null;
  const amount = Number(values.budget);
  if (!values.live || !Number.isFinite(amount) || amount <= 0) {
    throw new Error("Live evaluation requires --live --budget <positive USD>");
  }
  return amount;
}

export function judgement(votes: string[]) {
  const flip = votes.includes("sound") && votes.includes("material_error");
  const majority = votes.find(v => votes.filter(other => other === v).length >= 2);
  return { flip, majority: flip ? null : majority ?? null };
}

function loadCase(caseId: string) {
  const read = (name: string) => readFileSync(`fixtures/evaluator/${caseId}/${name}`, "utf8").trim();
  const question = z.string().min(1).parse(read("prompt.md"));
  const rubric = z.string().min(1).parse(read("rubric.md"));
  const rubricVersion = z.string().parse(rubric.match(/\bv\d+\b/)?.[0]);
  const responses = responsesSchema.parse(JSON.parse(read("responses.json")));
  return { caseId, question, rubric, rubricVersion, responses };
}

export async function evaluate(budget: number | null, provider: (question: string, rubric: string, answer: string) => Promise<{
  output: unknown; modelId: string; latencyMs: number; usage: unknown; costUsd: number | null; failure?: string;
}> = live) {
  const cases = readdirSync("fixtures/evaluator", { withFileTypes: true })
    .filter(entry => entry.isDirectory()).map(entry => loadCase(entry.name));
  if (!cases.length) throw new Error("No evaluator fixtures");
  let spend = 0;
  let stopped: string | null = null;
  const runs = [];
  const rejectedQuotes = [];
  const answers: Array<{
    caseId: string;
    id: string;
    label: string;
    outcomes: string[];
    flip: boolean;
    majority: string | null;
    alternativeWrong: boolean;
  }> = [];
  for (const { caseId, question, rubric, rubricVersion, responses } of cases) {
    for (const { id, answer, label, mock: recorded, fabricatedMock } of responses) {
      if (budget === null && fabricatedMock) {
        const result = validate(mock(fabricatedMock).output, answer, question);
        if (result.error !== "fabricated quote") {
          throw new Error(`Expected fabricated quote rejection for ${caseId}/${id}`);
        }
        rejectedQuotes.push({ caseId, id, error: result.error });
      }
      const votes: string[] = [];
      const outcomes: string[] = [];
      for (let repeat = 1; repeat <= 3; repeat++) {
        if (stopped) break;
        if (budget !== null && spend >= budget) {
          stopped = "budget exhausted";
          break;
        }
        const { output, ...meta } = budget === null ? mock(recorded) : await provider(question, rubric, answer);
        const result = "failure" in meta && typeof meta.failure === "string"
          ? { error: meta.failure, value: undefined } : validate(output, answer, question);
        runs.push({ caseId, id, repeat, promptVersion: PROMPT_VERSION, rubricVersion, ...meta, ...result });
        if (result.value) {
          votes.push(result.value.verdict);
          outcomes.push(result.value.verdict);
        } else {
          outcomes.push(result.error);
        }
        if (meta.costUsd === null) stopped = "unknown cost";
        else spend += meta.costUsd;
      }
      const { flip, majority } = judgement(votes);
      answers.push({ caseId, id, label, outcomes, flip, majority,
        alternativeWrong: id === "alternative" && votes.includes("material_error") });
    }
  }
  const table = cases.map(({ caseId }) => {
    const rows = answers.filter(row => row.caseId === caseId);
    return { caseId, matches: rows.filter(row => row.majority === row.label).length,
      answers: rows.length, calls: rows.reduce((sum, row) => sum + row.outcomes.length, 0) };
  });
  const disagreements = answers.filter(row => row.outcomes.length !== 3 ||
    row.outcomes.some(outcome => outcome !== row.label));
  const checks = {
    fabricatedQuotesOrFacts: runs.filter(run => run.error === "fabricated quote" || run.error === "invented fact").length,
    alternativesMarkedWrong: answers.filter(row => row.alternativeWrong).length,
    matches: table.reduce((sum, row) => sum + row.matches, 0),
    unresolvedFlips: answers.filter(row => row.flip).length,
  };
  return { budget, estimatedUsd: spend, stopped, table, checks, rejectedQuotes, disagreements, answers, runs };
}

async function main() {
  const budget = liveBudget(process.argv.slice(2));
  if (budget !== null && existsSync(".env.local")) process.loadEnvFile(".env.local");
  // Live grading counts against the site's daily limit like a student would.
  const report = await forStudent("eval", () => evaluate(budget));
  mkdirSync("eval-results", { recursive: true });
  const path = `eval-results/${Date.now()}.json`;
  writeFileSync(path, JSON.stringify(report, null, 2));
  console.info(`SYNTHETIC • ${budget === null ? "mock" : "live"} • ${report.runs.length} calls • estimated USD ${report.estimatedUsd} • ${path}`);
  console.table(report.table);
  if (budget === null) console.info("Fabricated mock quotes rejected (unscored):", report.rejectedQuotes.length);
  const checks = report.checks;
  console.info(`Release checks (zero targets count observed failures)
Fabricated quotes or case facts: ${checks.fabricatedQuotesOrFacts} (target 0)
Valid alternatives marked wrong: ${checks.alternativesMarkedWrong} (target 0)
Majority matches: ${checks.matches}/${report.answers.length} (≥13/15 reviewed required, pending)
Unresolved verdict flips: ${checks.unresolvedFlips} (target 0)`);
  console.info("Disagreements by case:", report.disagreements);
  if (report.stopped) throw new Error(`Incomplete evaluation: ${report.stopped}`);
}

if (require.main === module) {
  main().catch(error => {
    console.error(error.message);
    process.exitCode = 1;
  });
}
