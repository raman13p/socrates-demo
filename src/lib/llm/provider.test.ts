import assert from "node:assert/strict";
import { existsSync, mkdtempSync, readFileSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import { afterEach, beforeEach, test } from "node:test";
import { z } from "zod";
import { transcribe } from "@/app/drill/actions";
import { live } from "../../evaluator/providers";
import { userIdFromEmail } from "@/lib/auth/policy";
import { runWithTestUser } from "@/lib/auth/session";
import { forStudent } from "./budget";
import { storage } from "../storage";
import type { Storage } from "../storage/types";
import { spendPath } from "../storage/user";
import { llmObject, type FailedCall } from "./index";
import { interviewIsLive } from "./provider";
import { speakText, standInTranscript, streamVoice, transcribeAudio, voiceIsLive } from "./speech";

const names = [
  "AI_GATEWAY_API_KEY", "GOOGLE_GENERATIVE_AI_API_KEY", "DEEPGRAM_API_KEY", "EVAL_PROVIDER", "LLM_MODEL_DEFAULT",
  "LLM_MODEL_GUARD", "LLM_MODEL_BACKUP", "LLM_MODEL_INTERVIEWER", "LLM_MODEL_EVALUATOR", "LLM_MODEL_STT", "LLM_MODEL_TTS",
];
const saved = names.map(name => [name, process.env[name]] as const);
const { fetch } = globalThis;
const cwd = process.cwd();
let dir = "";
let requests: Request[] = [];

function answerWith(respond: () => Response) {
  globalThis.fetch = async (input, init) => {
    requests.push(new Request(input, init));
    return respond();
  };
}

beforeEach(() => {
  for (const name of names) delete process.env[name];
  Object.assign(process.env, {
    EVAL_PROVIDER: "live", GOOGLE_GENERATIVE_AI_API_KEY: "google-test", DEEPGRAM_API_KEY: "deepgram-test",
    LLM_MODEL_DEFAULT: "google/gemini-4-hydrogen", LLM_MODEL_STT: "deepgram/nova-3", LLM_MODEL_TTS: "deepgram/aura-2",
  });
  requests = [];
  dir = mkdtempSync(tmpdir() + "/provider-");
  process.chdir(dir);
});

afterEach(() => {
  globalThis.fetch = fetch;
  process.chdir(cwd);
  rmSync(dir, { recursive: true });
  for (const [name, value] of saved) {
    if (value === undefined) delete process.env[name];
    else process.env[name] = value;
  }
});

const recording = () => new File([new Uint8Array(32000)], "answer.pcm", { type: "application/octet-stream" });

test("an interview is live only when every model it uses has a key", () => {
  assert.ok(interviewIsLive());
  assert.ok(voiceIsLive());
  process.env.LLM_MODEL_GUARD = "anthropic/claude-sonnet-5.5";
  assert.equal(interviewIsLive(), false);
  process.env.AI_GATEWAY_API_KEY = "gateway-test";
  assert.ok(interviewIsLive());
  process.env.EVAL_PROVIDER = "mock";
  assert.equal(interviewIsLive(), false);
  process.env.EVAL_PROVIDER = "live";
  // The gateway has no Deepgram models.
  delete process.env.DEEPGRAM_API_KEY;
  assert.equal(voiceIsLive(), false);
});

test("a live interview never gets a made-up transcript when there is no speech key", async () => {
  const email = "alice@iimb.ac.in";
  const alice = { id: userIdFromEmail(email), email, name: "Alice" };
  const send = () => runWithTestUser(alice, () => transcribe(crypto.randomUUID(), recording()));
  delete process.env.DEEPGRAM_API_KEY;
  assert.deepEqual(await send(), { error: "Voice input isn't set up yet. Type your answer instead." });
  process.env.EVAL_PROVIDER = "mock";
  const practice = await send();
  assert.ok("mock" in practice && practice.mock);
});

test("silence is only sent when the transcript is a stand-in, never to a paid model", () => {
  delete process.env.GOOGLE_GENERATIVE_AI_API_KEY;
  assert.equal(interviewIsLive(), false);
  assert.equal(standInTranscript(), false);
  delete process.env.DEEPGRAM_API_KEY;
  assert.equal(standInTranscript(), true);
});

test("every Google model goes to its own address with the Google key", async () => {
  answerWith(() => Response.json({
    candidates: [{ content: { role: "model", parts: [{ text: '{"ok":true}' }] }, finishReason: "STOP" }],
    usageMetadata: { promptTokenCount: 10, candidatesTokenCount: 1, totalTokenCount: 11 },
  }));
  for (const model of ["gemini-4-hydrogen", "gemini-helium", "gemini-3.5-flash-lite"]) {
    process.env.LLM_MODEL_DEFAULT = `google/${model}`;
    await forStudent("alice", () => llmObject("coach", { prompt: "Hello", schema: z.object({ ok: z.boolean() }) }));
    const [request] = requests.splice(0);
    assert.ok(request.url.startsWith("https://generativelanguage.googleapis.com/"));
    assert.ok(request.url.endsWith(`/models/${model}:generateContent`), request.url);
    assert.equal(request.headers.get("x-goog-api-key"), "google-test");
    const { generationConfig } = z.object({ generationConfig: z.record(z.string(), z.unknown()) }).parse(await request.json());
    assert.deepEqual(generationConfig.thinkingConfig, { thinkingLevel: "low" });
    assert.equal(generationConfig.responseMimeType, "application/json");
    assert.equal(generationConfig.maxOutputTokens, 8192);
  }
});

test("a Google model is charged at its own price", async () => {
  answerWith(() => Response.json({
    candidates: [{ content: { role: "model", parts: [{ text: '{"ok":true}' }] }, finishReason: "STOP" }],
    usageMetadata: { promptTokenCount: 1000, candidatesTokenCount: 100, thoughtsTokenCount: 100, totalTokenCount: 1200 },
  }));
  // At the ceiling prices, these calls would use up the student's $2.
  for (let i = 0; i < 20; i++) {
    const prompt = "x".repeat(20_000);
    const { object, meta } = await forStudent("alice", () => llmObject("interviewer", { prompt, schema: z.object({ ok: z.boolean() }) }));
    assert.deepEqual(object, { ok: true });
    // 1000 tokens in at $1.50 per million, 200 out (answer and thinking) at $7.50.
    assert.equal(meta.costUsd, 0.003);
  }
  const verdict = { verdict: "sound", why_it_matters: "It fits.", one_action: "Say the next step." };
  answerWith(() => Response.json({
    candidates: [{
      content: { role: "model", parts: [{ text: JSON.stringify(verdict) }] }, finishReason: "STOP",
    }],
    usageMetadata: { promptTokenCount: 1000, candidatesTokenCount: 200, totalTokenCount: 1200 },
  }));
  const graded = await forStudent("alice", () => live("Question", "Rubric", "Answer"));
  assert.equal(graded.costUsd, 0.003);
  // A reply that doesn't fit the schema was still paid for, at the same price.
  answerWith(() => Response.json({
    candidates: [{ content: { role: "model", parts: [{ text: "Not JSON" }] }, finishReason: "STOP" }],
    usageMetadata: { promptTokenCount: 1000, candidatesTokenCount: 200, totalTokenCount: 1200 },
  }));
  const failed = await forStudent("alice", () => live("Question", "Rubric", "Answer"));
  assert.equal(failed.output, null);
  assert.equal(failed.costUsd, 0.003);
});

test("Deepgram turns a recording into text, and a line into speech", async () => {
  answerWith(() => Response.json({
    metadata: { duration: 1 },
    results: { channels: [{ alternatives: [{ transcript: "Um, profit fell 20%.", words: [] }] }] },
  }));
  const heard = await forStudent("alice", () => transcribeAudio(recording()));
  assert.equal(heard.value, "Um, profit fell 20%.");
  assert.match(requests[0].headers.get("authorization") ?? "", /^token deepgram-test$/i);
  const listen = new URL(requests[0].url);
  assert.equal(listen.origin + listen.pathname, "https://api.deepgram.com/v1/listen");
  assert.equal(listen.searchParams.get("model"), "nova-3");
  assert.equal(listen.searchParams.get("language"), "en-IN");
  assert.equal(listen.searchParams.get("smart_format"), "true");
  assert.equal(listen.searchParams.get("filler_words"), "true");
  assert.equal(listen.searchParams.get("mip_opt_out"), "true");

  answerWith(() => new Response(new Uint8Array([0xff, 0xfb, 0x90, 0]), { headers: { "content-type": "audio/mpeg" } }));
  const spoken = await forStudent("alice", () => speakText("What would you look at first?"));
  assert.match(spoken.value?.type ?? "", /^audio\//);
  assert.match(requests[1].headers.get("authorization") ?? "", /^token deepgram-test$/i);
  const speak = new URL(requests[1].url);
  assert.equal(speak.origin + speak.pathname, "https://api.deepgram.com/v1/speak");
  assert.equal(speak.searchParams.get("model"), "aura-2-thalia-en");
  assert.equal(speak.searchParams.get("mip_opt_out"), "true");
});

/** Deepgram's speech connection, sending `chunks` once it has the whole line. */
function fakeSpeechSocket(chunks: Uint8Array[], opened: { url: URL; sent: string[] }[]) {
  return class extends EventTarget {
    static OPEN = 1;
    readyState = 1;
    bufferedAmount = 0;
    binaryType = "arraybuffer";
    onopen?: (event: Event) => void;
    onmessage?: (event: Event) => void;
    onclose?: (event: Event) => void;
    onerror?: (event: Event) => void;
    sent: string[] = [];
    constructor(url: string | URL) {
      super();
      opened.push({ url: new URL(url), sent: this.sent });
      setTimeout(() => this.emit(new Event("open")));
    }
    emit(event: Event) {
      this[`on${event.type}` as "onopen"]?.(event);
      this.dispatchEvent(event);
    }
    send(text: string) {
      this.sent.push(text);
      const { type } = z.object({ type: z.string() }).parse(JSON.parse(text));
      if (type === "Flush") {
        for (const chunk of chunks) this.emit(new MessageEvent("message", { data: chunk.slice().buffer }));
        this.emit(new MessageEvent("message", { data: '{"type":"Flushed","sequence_id":0}' }));
      }
      if (type === "Close") this.close();
    }
    close() {
      if (this.readyState === 3) return;
      this.readyState = 3;
      this.emit(Object.assign(new Event("close"), { code: 1000, reason: "", wasClean: true }));
    }
  };
}

test("the interviewer's voice is passed on as it is made, and a failed one is reported and logged once", async t => {
  const { WebSocket } = globalThis;
  t.after(() => { globalThis.WebSocket = WebSocket; });
  const opened: { url: URL; sent: string[] }[] = [];
  const runs: unknown[] = [];
  const log = async (run: unknown) => { runs.push(run); };
  const play = () => forStudent("alice", () => streamVoice("What would you look at first?", 1.1, log));

  globalThis.WebSocket = fakeSpeechSocket([new Uint8Array([1, 2, 3]), new Uint8Array([4])], opened) as unknown as typeof WebSocket;
  const audio = await play();
  assert.ok(audio);
  assert.deepEqual([...new Uint8Array(await new Response(audio).arrayBuffer())], [1, 2, 3, 4]);
  const [{ url, sent }] = opened;
  assert.equal(url.host + url.pathname, "api.deepgram.com/v1/speak");
  assert.equal(url.searchParams.get("model"), "aura-2-thalia-en");
  assert.equal(url.searchParams.get("speed"), "1.1");
  assert.equal(url.searchParams.get("mip_opt_out"), "true");
  assert.ok(sent[0].includes("What would you look at first?"));
  assert.equal(runs.length, 1);
  assert.equal("failure" in (runs[0] as object), false);

  globalThis.WebSocket = fakeSpeechSocket([], opened) as unknown as typeof WebSocket;
  assert.equal(await play(), null);
  assert.equal(runs.length, 2);
  assert.ok("failure" in (runs[1] as object));

  // A student who mutes or leaves stops the voice, and it is still logged and charged.
  globalThis.WebSocket = fakeSpeechSocket([new Uint8Array([1, 2]), new Uint8Array([3, 4])], opened) as unknown as typeof WebSocket;
  await (await play())?.cancel();
  assert.equal(runs.length, 3);
});

test("a voice through the Gateway is charged and logged at the price the Gateway reports", async () => {
  process.env.AI_GATEWAY_API_KEY = "gateway-test";
  process.env.LLM_MODEL_TTS = "openai/tts-1";
  answerWith(() => Response.json({ audio: Buffer.from([1, 2, 3, 4]).toString("base64"), providerMetadata: { gateway: { cost: "0.0004" } } }));
  const runs: unknown[] = [];
  const audio = await forStudent("alice", () => streamVoice("What would you look at first?", 1, async run => { runs.push(run); }));
  assert.ok(audio);
  assert.deepEqual([...new Uint8Array(await new Response(audio).arrayBuffer())], [1, 2, 3, 4]);
  assert.equal((runs[0] as { costUsd: unknown }).costUsd, 0.0004);
  assert.equal(JSON.parse(readFileSync(".data/" + spendPath("alice"), "utf8")).usd, 0.0004);
});

test("a failed call never puts a key in the log", async () => {
  process.env.AI_GATEWAY_API_KEY = "gateway-test";
  answerWith(() => { throw new Error("Bad key deepgram-test google-test gateway-test"); });
  const { value, run } = await forStudent("alice", () => transcribeAudio(recording()));
  assert.equal(value, null);
  assert.ok("failure" in run && run.failure && run.failure.includes("[redacted]"), JSON.stringify(run));
  assert.doesNotMatch(run.failure, /-test/);
});

test("when the interviewer's model is busy the backup answers, and the refused call costs nothing", async () => {
  process.env.LLM_MODEL_BACKUP = "google/gemini-3.5-flash-lite";
  const ask = (backup: boolean) => forStudent("alice", () =>
    llmObject("interviewer", { prompt: "Hi", schema: z.object({ say: z.string() }), backup }));
  answerWith(() => requests.at(-1)?.url.includes("hydrogen")
    ? Response.json({ error: { code: 503, message: "Busy", status: "UNAVAILABLE" } }, { status: 503 })
    : Response.json({
      candidates: [{ content: { role: "model", parts: [{ text: JSON.stringify({ say: "Hello" }) }] }, finishReason: "STOP" }],
      usageMetadata: { promptTokenCount: 1000, candidatesTokenCount: 200, totalTokenCount: 1200 },
    }));
  const { object, meta } = await ask(true);
  assert.equal(object.say, "Hello");
  assert.equal(meta.modelId, "google/gemini-3.5-flash-lite");
  assert.equal(requests.length, 2);
  const { usd } = JSON.parse(readFileSync(".data/" + spendPath("alice"), "utf8"));
  assert.ok(Math.abs(usd - 0.0008) < 1e-9, `charged ${usd}`);

  await assert.rejects(ask(false), /Busy/);
  assert.equal(requests.length, 3);
});

test("a spending record that can't be saved never leads to a second paid call", async () => {
  process.env.LLM_MODEL_BACKUP = "google/gemini-3.5-flash-lite";
  answerWith(() => Response.json({
    candidates: [{ content: { role: "model", parts: [{ text: JSON.stringify({ say: "Hello" }) }] }, finishReason: "STOP" }],
    usageMetadata: { promptTokenCount: 1000, candidatesTokenCount: 200, totalTokenCount: 1200 },
  }));
  const files = storage();
  const shared = globalThis as typeof globalThis & { socratesStorage?: Storage };
  let left = 0;
  shared.socratesStorage = {
    ...files, exclusive: (key, run) => left-- > 0 ? files.exclusive(key, run) : Promise.reject(new Error("connection lost")),
  };
  const ask = () => forStudent("alice", () =>
    llmObject("interviewer", { prompt: "Hi", schema: z.object({ say: z.string() }), backup: true }));
  try {
    await assert.rejects(ask(), { name: "SpendRecordError" });
    assert.equal(requests.length, 0);
    left = 1;
    assert.equal((await ask()).object.say, "Hello");
    assert.equal(requests.length, 1);
  } finally {
    shared.socratesStorage = files;
  }
});

test("a reply that doesn't fit its schema is charged for the tokens it used, and the backup answers", async () => {
  process.env.LLM_MODEL_BACKUP = "google/gemini-3.5-flash-lite";
  answerWith(() => Response.json({
    candidates: [{
      content: { role: "model", parts: [{ text: requests.length === 1 ? "Not JSON" : JSON.stringify({ say: "Hello" }) }] },
      finishReason: "STOP",
    }],
    usageMetadata: { promptTokenCount: 1000, candidatesTokenCount: 200, totalTokenCount: 1200 },
  }));
  const failed: FailedCall[] = [];
  const { object } = await forStudent("alice", () => llmObject("interviewer", {
    prompt: "Hi", schema: z.object({ say: z.string() }), backup: true, onFailure: call => failed.push(call),
  }));
  assert.equal(object.say, "Hello");
  assert.deepEqual(failed.map(call => [call.modelId, call.costUsd]), [["google/gemini-4-hydrogen", 0.003]]);
  assert.equal(z.object({ outputTokens: z.number() }).parse(failed[0].usage).outputTokens, 200);
  const { usd } = JSON.parse(readFileSync(".data/" + spendPath("alice"), "utf8"));
  assert.ok(Math.abs(usd - 0.0038) < 1e-9, `charged ${usd}`);
});

test("a model that never answers gives way to the backup", async t => {
  // The time limit's own timer doesn't keep Node running, and here nothing else would.
  const alive = setInterval(() => {}, 1000);
  t.after(() => clearInterval(alive));
  process.env.LLM_MODEL_BACKUP = "google/gemini-3.5-flash-lite";
  globalThis.fetch = async (input, init) => {
    const request = new Request(input, init);
    if (request.url.includes("hydrogen")) {
      return new Promise((_, reject) => init?.signal?.addEventListener("abort", () => reject(init.signal?.reason)));
    }
    return Response.json({
      candidates: [{ content: { role: "model", parts: [{ text: JSON.stringify({ say: "Hello" }) }] }, finishReason: "STOP" }],
      usageMetadata: { promptTokenCount: 10, candidatesTokenCount: 2, totalTokenCount: 12 },
    });
  };
  const { meta } = await forStudent("alice", () =>
    llmObject("interviewer", { prompt: "Hi", schema: z.object({ say: z.string() }), timeoutMs: 50, backup: true }));
  assert.equal(meta.modelId, "google/gemini-3.5-flash-lite");
});

test("a call the Gateway refuses costs nothing either", async () => {
  process.env.AI_GATEWAY_API_KEY = "gateway-test";
  process.env.LLM_MODEL_INTERVIEWER = "anthropic/claude-sonnet-5.5";
  for (const [status, type] of [[429, "rate_limit_exceeded"], [503, "internal_server_error"]] as const) {
    answerWith(() => Response.json({ error: { message: "Busy", type } }, { status }));
    const failed: FailedCall[] = [];
    await assert.rejects(forStudent("alice", () => llmObject("interviewer", {
      prompt: "Hi", schema: z.object({ say: z.string() }), backup: true, onFailure: call => failed.push(call),
    })));
    assert.deepEqual(failed.map(call => [call.modelId, call.costUsd, call.reason]),
      Array(2).fill(["anthropic/claude-sonnet-5.5", 0, `HTTP ${status}`]));
  }
  assert.equal(JSON.parse(readFileSync(".data/" + spendPath("alice"), "utf8")).usd, 0);
});

test("the cheaper gateway models think briefly and only reach companies that don't train on the answers", async () => {
  process.env.AI_GATEWAY_API_KEY = "gateway-test";
  const spent = () => existsSync(".data/" + spendPath("alice"))
    ? z.object({ usd: z.number() }).parse(JSON.parse(readFileSync(".data/" + spendPath("alice"), "utf8"))).usd : 0;
  const prices = [
    ["deepseek/deepseek-v4.1-flash", 0.3, 1.2], ["openai/gpt-6-luna", 0.1, 0.5], ["anthropic/claude-haiku-5.5", 0.1, 0.5],
  ] as const;
  for (const [model, input, output] of prices) {
    process.env.LLM_MODEL_INTERVIEWER = model;
    const before = spent();
    let reserved = 0;
    answerWith(() => {
      reserved = spent() - before;
      return Response.json({
      content: [{ type: "text", text: '{"ok":true}' }],
      finishReason: { unified: "stop", raw: "stop" },
      usage: { inputTokens: { total: 1000 }, outputTokens: { total: 100 } },
      providerMetadata: { gateway: { cost: "0.0002" } },
      warnings: [],
      });
    });
    const { object, meta } = await forStudent("alice", () =>
      llmObject("interviewer", { prompt: "Hi", schema: z.object({ ok: z.boolean() }) }));
    // The whole answer limit, plus a short prompt and its framing, at this model's own prices.
    const answer = 8192 * output / 1_000_000;
    assert.ok(reserved > answer + 1000 * input / 1_000_000 && reserved < answer + 2000 * input / 1_000_000, `${model} reserved $${reserved}`);
    assert.deepEqual(object, { ok: true });
    assert.equal(meta.modelId, model);
    assert.equal(meta.costUsd, 0.0002);
    const [request] = requests.splice(0);
    const sent = z.looseObject({ maxOutputTokens: z.number(), reasoning: z.string(), providerOptions: z.unknown() }).parse(await request.json());
    assert.equal(sent.maxOutputTokens, 8192);
    assert.equal(sent.reasoning, "low");
    assert.deepEqual(sent.providerOptions, { gateway: { disallowPromptTraining: true } });
  }
});
