import { loadEnvConfig } from "@next/env";
import { createInterface } from "node:readline";
import { parseArgs } from "node:util";
import { candidateTurn, startSession } from "../src/interview/engine";
import { forStudent } from "../src/lib/llm/budget";
import { interviewIsLive } from "../src/lib/llm/provider";

async function main() {
  const { values } = parseArgs({ options: { case: { type: "string" }, live: { type: "boolean" } } });
  if (!values.case) throw new Error("Pass --case <id>");
  if (values.live) {
    loadEnvConfig(process.cwd());
    if (!interviewIsLive()) throw new Error("No key for the models in use. See .env.example");
  }
  const session = await startSession("cli", values.case);
  process.stdout.write(session.prompt + "\n> ");
  const input = createInterface({ input: process.stdin });
  for await (const line of input) {
    if (!line.trim()) continue;
    const reply = await forStudent("cli", () =>
      candidateTurn("cli", session.sessionId, line, undefined, values.live ? undefined : options => options[0]));
    process.stdout.write(reply.say + "\n");
    if (reply.done) break;
    process.stdout.write("> ");
  }
}

main().catch(error => {
  process.stderr.write(error.message + "\n");
  process.exitCode = 1;
});
