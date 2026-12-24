import assert from "node:assert/strict";
import { mkdirSync, mkdtempSync, readFileSync, rmSync, statSync, truncateSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { test } from "node:test";
import { forStudent } from "./budget";
import { allowSpeech, logSpeech, speakText, speechModel, transcribeAudio } from "./speech";

function recording(bytes: number) {
  return new File([new Uint8Array(bytes)], "answer.pcm", { type: "application/octet-stream" });
}

test("speech routing ignores the language model default and validates overrides", () => {
  delete process.env.LLM_MODEL_STT;
  delete process.env.LLM_MODEL_TTS;
  assert.equal(speechModel("stt"), "openai/gpt-4o-transcribe");
  assert.equal(speechModel("tts"), "openai/tts-1");
  process.env.LLM_MODEL_STT = "example/model";
  assert.equal(speechModel("stt"), "example/model");
  process.env.LLM_MODEL_TTS = "invalid";
  assert.throws(() => speechModel("tts"), /provider\/model/);
  delete process.env.LLM_MODEL_STT;
  delete process.env.LLM_MODEL_TTS;
});

test("no key returns a fixed transcript and mock mode returns playable silence", async () => {
  delete process.env.AI_GATEWAY_API_KEY;
  process.env.EVAL_PROVIDER = "live";
  const result = await transcribeAudio(recording(960000));
  assert.equal(result.value, "I would compare revenue per meal.");
  assert.deepEqual(result.run.usage, { seconds: 30 });
  assert.equal(result.run.costUsd, 0);
  process.env.EVAL_PROVIDER = "mock";
  const speech = await speakText("Question");
  assert.equal(speech.run.modelId, "mock");
  assert.equal(speech.value?.type, "audio/wav");
  assert.equal(await speech.value?.slice(0, 4).text(), "RIFF");
  assert.equal(speech.value?.size, 8044);
});

test("rejects oversized, long, incomplete or empty input before calling a model", async () => {
  await assert.rejects(transcribeAudio(recording(1000000)), /too large/);
  await assert.rejects(transcribeAudio(recording(960002)), /30 seconds/);
  await assert.rejects(transcribeAudio(recording(3)), /Invalid recording/);
  await assert.rejects(transcribeAudio(recording(0)));
  await assert.rejects(speakText(" "));
});

test("speech budget resets after a minute", () => {
  for (let i = 0; i < 60; i++) assert.ok(allowSpeech(100));
  assert.equal(allowSpeech(60099), false);
  assert.ok(allowSpeech(60100));
});

test("invalid routing is logged without exposing the cause to the client", async () => {
  process.env.EVAL_PROVIDER = "live";
  process.env.AI_GATEWAY_API_KEY = crypto.randomUUID();
  process.env.LLM_MODEL_STT = "invalid";
  const cwd = process.cwd();
  const dir = mkdtempSync(tmpdir() + "/speech-");
  process.chdir(dir);
  try {
    const result = await forStudent("alice", () => transcribeAudio(recording(1000)));
    assert.equal(result.value, null);
    assert.equal(result.run.modelId, "invalid");
    assert.match(result.run.failure ?? "", /Expected provider\/model/);
  } finally {
    process.chdir(cwd);
    rmSync(dir, { recursive: true });
    delete process.env.AI_GATEWAY_API_KEY;
    delete process.env.LLM_MODEL_STT;
  }
});

test("drafts share a rotating log and keep their attempt IDs", async () => {
  const cwd = process.cwd();
  const dir = mkdtempSync(tmpdir() + "/speech-");
  process.chdir(dir);
  try {
    mkdirSync(".data");
    const path = ".data/speech.jsonl";
    writeFileSync(path, "");
    truncateSync(path, 5 * 1024 * 1024);
    const id = crypto.randomUUID();
    await logSpeech(id, { task: "tts" });
    assert.equal(statSync(path + ".1").size, 5 * 1024 * 1024);
    assert.deepEqual(JSON.parse(readFileSync(path, "utf8")), { id, promptVersion: null, rubricVersion: null, run: { task: "tts" } });
  } finally {
    process.chdir(cwd);
    rmSync(dir, { recursive: true });
  }
});
