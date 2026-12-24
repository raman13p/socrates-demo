import assert from "node:assert/strict";
import { execFile } from "node:child_process";
import { randomUUID } from "node:crypto";
import { mkdtempSync, readdirSync, readFileSync, rmSync, symlinkSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { afterEach, beforeEach, test } from "node:test";
import { promisify } from "node:util";
import { z } from "zod";
import { openInterview } from "../../app/interviews/actions";
import { grade, readAttempt, saveAttempt } from "../attempts/store";
import { runWithTestUser } from "../auth/session";
import { fallback } from "../../interview/rules";
import { candidateTurn, startSession } from "../../interview/engine";
import { append, history } from "../../interview/store";
import { siteSpendPath, spendPath } from "../storage/user";
import { blockedMessage, forStudent, reserve, reserveText, SpendLimitError, tokenEstimate } from "./budget";
import { limits } from "./limits";
import { extractGatewayCostUsd, llmObject, llmText } from "./index";
import { transcribeAudio } from "./speech";
import { publicCaseId } from "../cases/public-id";

const ceilingRates = { input: 20, output: 100 };
const noonIst = Date.parse("2026-12-23T06:30:00Z");
const env = ["LLM_DAILY_USD_PER_STUDENT", "LLM_DAILY_USD_SITE", "LLM_CALLS_PER_MINUTE_PER_STUDENT",
  "AI_GATEWAY_API_KEY", "EVAL_PROVIDER"];
let cwd = "";
let dir = "";

beforeEach(() => {
  cwd = process.cwd();
  dir = mkdtempSync(join(tmpdir(), "socrates-budget-"));
  symlinkSync(join(cwd, "content"), join(dir, "content"));
  process.chdir(dir);
  process.env.LLM_DAILY_USD_PER_STUDENT = "1";
  process.env.LLM_DAILY_USD_SITE = "3";
  process.env.LLM_CALLS_PER_MINUTE_PER_STUDENT = "100";
});

afterEach(() => {
  process.chdir(cwd);
  rmSync(dir, { recursive: true, force: true });
  for (const name of env) delete process.env[name];
});

const charge = (userId: string, usd: number, now = noonIst) => forStudent(userId, async () => reserve(usd, now));
const spent = (path: string) =>
  Math.round(z.object({ usd: z.number() }).parse(JSON.parse(readFileSync(`.data/${path}`, "utf8"))).usd * 1e6) / 1e6;
const isLimit = (pattern: RegExp) => (error: unknown) => error instanceof SpendLimitError && pattern.test(error.message);

test("limits default safely and reject invalid values", () => {
  for (const name of env) delete process.env[name];
  assert.deepEqual(limits(), {
    LLM_DAILY_USD_PER_STUDENT: 1, LLM_DAILY_USD_SITE: 2, LLM_CALLS_PER_MINUTE_PER_STUDENT: 30,
  });
  process.env.LLM_DAILY_USD_SITE = "";
  assert.equal(limits().LLM_DAILY_USD_SITE, 2);
  process.env.LLM_DAILY_USD_SITE = "-1";
  assert.throws(() => limits());
});

test("a student's daily limit stops only that student and says when to continue", async () => {
  await charge("alice", 0.98);
  await assert.rejects(charge("alice", 0.05), isLimit(/today's AI allowance\. .*midnight India time/));
  assert.match(await blockedMessage("alice", 0.05, noonIst) ?? "", /today's AI allowance/);
  assert.equal(await blockedMessage("bob", 0.05, noonIst), null);
  await charge("bob", 0.5);
  assert.equal(spent(spendPath("alice")), 0.98);
  assert.equal(spent(siteSpendPath), 1.48);
});

test("the site's daily limit stops every student", async () => {
  await charge("alice", 0.9);
  await charge("bob", 0.9);
  await charge("carol", 0.9);
  await assert.rejects(charge("dave", 0.5), isLimit(/for everyone/));
  await charge("erin", 0.28);
  assert.match(await blockedMessage("dave", 0.05, noonIst) ?? "", /for everyone/);
});

test("calls per minute are limited per student", async () => {
  process.env.LLM_CALLS_PER_MINUTE_PER_STUDENT = "2";
  await charge("alice", 0.01);
  await charge("alice", 0.01, noonIst + 1000);
  await assert.rejects(charge("alice", 0.01, noonIst + 2000), isLimit(/try again in 58 seconds/));
  await charge("bob", 0.01, noonIst + 2000);
  await charge("alice", 0.01, noonIst + 60_001);
});

test("two calls at the same time cannot both pass the limit", async () => {
  const results = await Promise.allSettled([charge("alice", 0.6), charge("alice", 0.6)]);
  assert.deepEqual(results.map(result => result.status).sort(), ["fulfilled", "rejected"]);
  assert.equal(spent(spendPath("alice")), 0.6);
});

test("separate worker processes cannot together pass the limit", async () => {
  const run = promisify(execFile);
  const budget = join(cwd, "src/lib/llm/budget.ts");
  // Each worker loads, signals ready, then all charge at once when "go" appears.
  const worker = (index: number) => `
    const { existsSync, writeFileSync } = require("node:fs");
    const { forStudent, reserve } = require(${JSON.stringify(budget)});
    writeFileSync("ready-${index}", "");
    const pause = new Int32Array(new SharedArrayBuffer(4));
    while (!existsSync("go")) Atomics.wait(pause, 0, 0, 1);
    forStudent("alice", async () => reserve(0.3)).then(() => console.log("charged"), error => console.log(error.name));
  `;
  const workers = [0, 1, 2, 3, 4, 5].map(index =>
    run(join(cwd, "node_modules/.bin/tsx"), ["--conditions=react-server", "-e", worker(index)], { env: process.env }));
  while (readdirSync(".").filter(name => name.startsWith("ready-")).length < 6) {
    await new Promise(resolve => setTimeout(resolve, 20));
  }
  writeFileSync("go", "");
  const outputs = (await Promise.all(workers)).map(({ stdout }) => stdout.trim()).sort();
  assert.deepEqual(outputs, ["SpendLimitError", "SpendLimitError", "SpendLimitError", "charged", "charged", "charged"]);
  assert.equal(spent(spendPath("alice")), 0.9);
  assert.equal(spent(siteSpendPath), 0.9);
});

test("the reserve is corrected to the real cost and kept when the cost is missing", async () => {
  await forStudent("alice", async () => (await reserve(0.05, noonIst))(0.01));
  assert.equal(spent(spendPath("alice")), 0.01);
  await forStudent("alice", async () => (await reserve(0.05, noonIst))(null));
  assert.equal(spent(spendPath("alice")), 0.06);
  assert.equal(tokenEstimate({ inputTokens: 1000, outputTokens: 100 }, ceilingRates), 0.03);
  assert.equal(tokenEstimate({ inputTokens: undefined, outputTokens: 5 }, ceilingRates), null);
});

test("a new day starts at midnight India time", async () => {
  await charge("alice", 0.98, Date.parse("2026-12-23T18:29:00Z"));
  await assert.rejects(charge("alice", 0.05, Date.parse("2026-12-23T18:29:30Z")), SpendLimitError);
  await charge("alice", 0.05, Date.parse("2026-12-23T18:31:00Z"));
  assert.equal(spent(spendPath("alice")), 0.05);
});

test("a model call outside a student fails loudly", async () => {
  await assert.rejects(() => reserve(0.01), /forStudent/);
});

test("text and speech calls stop at the limit before reaching a provider", async () => {
  process.env.AI_GATEWAY_API_KEY = randomUUID();
  process.env.EVAL_PROVIDER = "live";
  await charge("alice", 1, Date.now());
  await assert.rejects(
    forStudent("alice", () => llmObject("interviewer", { prompt: "Hi", schema: z.object({ ok: z.boolean() }) })),
    SpendLimitError,
  );
  const audio = new File([new Uint8Array(32000)], "answer.pcm", { type: "application/octet-stream" });
  await assert.rejects(forStudent("alice", () => transcribeAudio(audio)), SpendLimitError);
});

test("a saved drill uses the full grading reserve to explain a daily limit", async () => {
  process.env.EVAL_PROVIDER = "live";
  await charge("alice", 0.7, Date.now());
  const id = randomUUID();
  await saveAttempt("alice", id, "Compare revenue per meal.");
  await assert.rejects(forStudent("alice", () => grade("alice", id)), SpendLimitError);
  const reserveUsd = (await readAttempt("alice", id))?.blockedReserveUsd;
  assert.ok(reserveUsd && reserveUsd > 0.3);
  assert.match(await blockedMessage("alice", reserveUsd) ?? "", /midnight India time/);
  assert.equal(await blockedMessage("alice", reserveUsd, Date.now() + 86400000), null);
  process.env.EVAL_PROVIDER = "mock";
  await grade("alice", id);
  assert.equal((await readAttempt("alice", id))?.blockedReserveUsd, undefined);
});

test("at the limit the answer is saved and the interview resumes later", async () => {
  process.env.AI_GATEWAY_API_KEY = randomUUID();
  process.env.EVAL_PROVIDER = "live";
  await charge("alice", 1, Date.now());
  const { sessionId } = await startSession("alice", "iima-2025-consulting-003");
  const request = randomUUID();
  const answer = "I would split profit into revenue and cost.";
  await assert.rejects(forStudent("alice", () => candidateTurn("alice", sessionId, answer, request)), SpendLimitError);
  const saved = await history("alice", sessionId);
  assert.equal(saved.length, 2);
  assert.deepEqual(saved[1].role === "candidate" && saved[1].text, answer);
  await assert.rejects(candidateTurn("alice", sessionId, "Another answer", randomUUID()), /Turn pending/);

  const reply = await candidateTurn("alice", sessionId, answer, request, options => options[0]);
  const resumed = await history("alice", sessionId);
  assert.equal(resumed.length, 3);
  assert.deepEqual(resumed[2].role === "interviewer" && resumed[2].reply, reply);
});

test("a resend while the turn is still running does not run it again", async () => {
  const { sessionId } = await startSession("alice", "iima-2025-consulting-003");
  const request = randomUUID();
  await append("alice", sessionId, 1, { role: "candidate", requestId: request, text: "Revenue or cost?" });
  const user = { id: "alice", name: "Alice", email: "alice@iimb.ac.in" };
  const current = await runWithTestUser(user, () => openInterview(publicCaseId("iima-2025-consulting-003"), sessionId));
  assert.equal(current.pending, true);
  assert.equal(current.savedAnswer, null);
  await assert.rejects(candidateTurn("alice", sessionId, "Revenue or cost?", request, options => options[0]), /Turn pending/);
});

test("runs paid for before a limit are logged, and two resends resume the turn once", async () => {
  const { sessionId } = await startSession("alice", "iima-2025-consulting-003");
  const request = randomUUID();
  const answer = "Revenue or cost?";
  await assert.rejects(candidateTurn("alice", sessionId, answer, request, {
    interviewer: ({ attempt }) => {
      if (attempt) throw new SpendLimitError("limit", 0.1);
      return { unusable: true };
    },
  }), SpendLimitError);
  let calls = 0;
  const [first, second] = await Promise.all([0, 1].map(() =>
    candidateTurn("alice", sessionId, answer, request, options => {
      calls++;
      return options[0];
    })));
  assert.deepEqual(first, second);
  assert.equal(calls, 1);
  const saved = await history("alice", sessionId);
  assert.equal(saved.length, 3);
  const paid = saved[2].role === "interviewer" ? saved[2].runs[0] : null;
  assert.equal(paid?.modelId, "mock");
  assert.equal(paid?.outcome, "rejected");
});

test("text reserves input, schema and capped output before competing generations", async () => {
  const args = { system: "é".repeat(1000), prompt: "a".repeat(2000) };
  const schema = { description: "b".repeat(1000) };
  const settle = await forStudent("alice", async () => reserveText(args, { rates: ceilingRates, maxOutputTokens: 2048 }, schema));
  assert.ok(spent(siteSpendPath) >= (5000 * 20 + 2048 * 100) / 1e6);
  await settle(0.9);
  await Promise.all([
    assert.rejects(forStudent("alice", () => llmText("coach", args)), SpendLimitError),
    assert.rejects(forStudent("alice", () => llmObject("guard", { ...args, schema: z.object({}) })), SpendLimitError),
  ]);
  assert.equal(spent(siteSpendPath), 0.9);
});

test("invalid gateway speech costs retain the reservation", async () => {
  for (const cost of [null, "", "  ", false, -1, "invalid"]) {
    const settle = await charge("alice", 0.01);
    await settle(extractGatewayCostUsd({ gateway: { cost } }));
  }
  assert.equal(spent(siteSpendPath), 0.06);
});

test("a request from before midnight that saves late doesn't clear the new day's spending", async () => {
  const midnight = noonIst + 12 * 3_600_000;
  await charge("alice", 0.5, midnight + 1000);
  await charge("alice", 0.1, midnight - 1000);
  await charge("bob", 0.1, midnight - 1000);
  assert.ok(Math.abs(spent(spendPath("alice")) - 0.6) < 1e-9);
  assert.ok(Math.abs(spent(siteSpendPath) - 0.7) < 1e-9);
});

test("reopening a blocked case resumes only the guard at one call per minute", async () => {
  process.env.LLM_CALLS_PER_MINUTE_PER_STUDENT = "1";
  const user = { id: "alice", name: "Alice", email: "alice@iimb.ac.in" };
  const caseId = "iima-2025-consulting-003";
  const { sessionId } = await startSession(user.id, caseId);
  const request = randomUUID();
  const answer = "Revenue or cost?";
  const reply = { ...fallback("clarify"), say: "What would you explore first?" };
  let now = noonIst;
  let generations = 0;
  const mock = {
    interviewer: async () => {
      generations++;
      await reserve(0.1, now);
      return reply;
    },
    guard: async () => {
      await reserve(0.1, now);
      return { leaks: false, reason: "ok" };
    },
  };
  const send = () => forStudent(user.id, () => candidateTurn(user.id, sessionId, answer, request, mock));
  await assert.rejects(send(), SpendLimitError);
  const reopen = () => runWithTestUser(user, () => openInterview(publicCaseId(caseId), null));
  const recovered = await reopen();
  assert.equal(recovered.sessionId, sessionId);
  assert.equal(recovered.pending, false);
  assert.deepEqual(recovered.savedAnswer, { id: request, text: answer });
  assert.ok(!JSON.stringify(recovered).includes(reply.say));
  // An update to the prompt while the turn is paused doesn't pay for the reply again.
  const marker = `.data/users/${user.id}/interviews/${sessionId}/1.blocked`;
  const paused = readFileSync(marker, "utf8");
  assert.match(paused, /"interviewer-v\d+"/);
  writeFileSync(marker, paused.replace(/"interviewer-v\d+"/, '"interviewer-v1"'));
  await assert.rejects(send(), SpendLimitError);
  now += 60001;
  assert.deepEqual(await send(), reply);
  assert.equal(generations, 1);
  const last = (await history(user.id, sessionId)).at(-1);
  assert.equal(last?.role === "interviewer" && last.runs.length, 2);
  assert.notEqual((await reopen()).sessionId, sessionId);
});
