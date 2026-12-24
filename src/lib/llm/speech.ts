import "server-only";
import { experimental_streamSpeech as streamSpeech, generateSpeech, NoTranscriptGeneratedError, transcribe } from "ai";
import { z } from "zod";
import { extractGatewayCostUsd } from "./index";
import { storage } from "../storage";
import { reserve } from "./budget";
import { configuredModelId } from "./config";
import { isLive, transcriptionModel, voiceModel, withoutKeys } from "./provider";

const defaults = { stt: "openai/gpt-4o-transcribe", tts: "openai/tts-1" };
type Task = keyof typeof defaults;
// Per character, several times the list price.
const SPEECH_USD = 0.00003;

function chosenModel(task: Task) {
  return process.env[`LLM_MODEL_${task.toUpperCase()}`] ?? defaults[task];
}

export function speechModel(task: Task) {
  return z.string().regex(/^[a-z0-9-]+\/[A-Za-z0-9._:-]+$/, "Expected provider/model").parse(chosenModel(task));
}

/** A stand-in transcript is only for practice mode: a real model must never grade words the student didn't say. */
export function cannotTranscribe() {
  return isLive(configuredModelId("evaluator")) && !isLive(chosenModel("stt"));
}

/** True when recordings get a stand-in transcript, so even a silent one may be sent. */
export function standInTranscript() {
  return !isLive(chosenModel("stt")) && !cannotTranscribe();
}

export function voiceIsLive() {
  return isLive(chosenModel("tts"));
}

// The local drill has no accounts. A new draft UUID must not reset the budget.
let windowEnd = 0;
let requests = 0;

export function allowSpeech(now = Date.now()) {
  if (now >= windowEnd) {
    windowEnd = now + 60_000;
    requests = 0;
  }
  return ++requests <= 60;
}

export async function logSpeech(id: string, run: unknown) {
  // Speech has no prompt or rubric, and every model run says so.
  await storage().log("speech.jsonl", JSON.stringify({ id, promptVersion: null, rubricVersion: null, run }));
}

// The browser sends mono 16-bit PCM at 16 kHz. Byte count determines duration.
function wav(pcm: Uint8Array) {
  const header = Buffer.from("524946460000000057415645666d74201000000001000100803e0000007d0000020010006461746100000000", "hex");
  header.writeUInt32LE(36 + pcm.length, 4);
  header.writeUInt32LE(pcm.length, 40);
  return Buffer.concat([header, pcm]);
}

async function call<T>(task: Task, units: number, sample: T,
  live: (model: string) => Promise<{ value: T; providerMetadata: Record<string, unknown> }>) {
  const mock = !isLive(chosenModel(task));
  let modelId = mock ? "mock" : "invalid";
  const start = Date.now();
  const base = { task, usage: task === "stt" ? { seconds: units } : { characters: units } };
  // Several times list price per second or character, so a missing cost is never undercounted.
  const settle = mock ? null : await reserve(units * (task === "stt" ? 0.0005 : SPEECH_USD));
  try {
    if (!mock) modelId = speechModel(task);
    const result = mock ? { value: sample, providerMetadata: {} } : await live(modelId);
    const costUsd = mock ? 0 : extractGatewayCostUsd(result.providerMetadata);
    await settle?.(costUsd);
    return { value: result.value, run: { ...base, modelId, latencyMs: Date.now() - start, costUsd } };
  } catch (error) {
    await settle?.(null);
    const message = error instanceof Error ? error.message : String(error);
    const failure = withoutKeys(message).slice(0, 512);
    return { value: null, run: { ...base, modelId, latencyMs: Date.now() - start, costUsd: null, failure } };
  }
}

/** Mono 16-bit samples at 24 kHz, as they are made, so the interviewer starts talking without waiting for the whole line. */
export async function streamVoice(text: string, speed: number, onDone: (run: unknown) => Promise<void>) {
  const input = z.string().trim().min(1).max(4096).parse(text);
  const start = Date.now();
  const settle = await reserve(input.length * SPEECH_USD);
  let modelId = "invalid";
  let finished = false;
  let costUsd: number | null = null;
  async function finish(failure?: unknown) {
    if (finished) return;
    finished = true;
    await settle(costUsd);
    const message = failure === undefined ? undefined : withoutKeys(failure instanceof Error ? failure.message : String(failure)).slice(0, 512);
    await onDone({
      task: "tts", usage: { characters: input.length }, modelId, latencyMs: Date.now() - start, costUsd,
      ...message !== undefined && { failure: message },
    });
  }
  const stop = new AbortController();
  async function* sound() {
    const call = { ...voiceModel(modelId), text: input, abortSignal: AbortSignal.any([stop.signal, AbortSignal.timeout(60_000)]) };
    if (!modelId.startsWith("deepgram/")) {
      // Whole, because not every model behind the Gateway streams, and only this call reports what it cost.
      const made = await generateSpeech({ ...call, speed, outputFormat: "pcm", maxRetries: 0 });
      costUsd = extractGatewayCostUsd(made.providerMetadata);
      yield made.audio.uint8Array;
      return;
    }
    let problem: unknown;
    const result = streamSpeech({ ...call, speed, outputFormat: { type: "audio/pcm", rate: 24_000 }, onError: ({ error }) => { problem = error; } });
    yield* result.audioStream;
    if (problem !== undefined) throw problem;
  }
  try {
    modelId = speechModel("tts");
    const chunks = sound();
    // Wait for the first sound, so a voice that fails is reported instead of playing nothing.
    const first = await chunks.next();
    if (first.done) throw new Error("Empty speech");
    let next: Uint8Array | null = first.value;
    return new ReadableStream<Uint8Array>({
      async pull(controller) {
        try {
          if (next) {
            controller.enqueue(new Uint8Array(next));
            next = null;
            return;
          }
          const chunk = await chunks.next();
          if (!chunk.done) return controller.enqueue(new Uint8Array(chunk.value));
          await finish();
          controller.close();
        } catch (error) {
          await finish(error);
          controller.error(new Error("The voice stopped early"));
        }
      },
      async cancel() {
        stop.abort();
        await finish();
      },
    });
  } catch (error) {
    stop.abort();
    await finish(error);
    return null;
  }
}

export async function transcribeAudio(audio: File) {
  z.file().mime("application/octet-stream").min(2).max(980000, "Recording is too large.")
    .refine(file => file.size % 2 === 0, "Invalid recording.")
    .refine(file => file.size <= 960000, "Record up to 30 seconds at a time.").parse(audio);
  return call("stt", audio.size / 32000, "I would compare revenue per meal.", async model => {
    const result = await transcribe({ ...transcriptionModel(model), audio: wav(new Uint8Array(await audio.arrayBuffer())), maxRetries: 0 })
      // A cough or a door closing has no words in it, which is not a failure.
      .catch((error: unknown) => {
        if (NoTranscriptGeneratedError.isInstance(error)) return { text: "", providerMetadata: {} };
        throw error;
      });
    return { value: z.string().trim().parse(result.text), providerMetadata: result.providerMetadata };
  });
}

export async function speakText(text: string) {
  const input = z.string().trim().min(1).max(4096).parse(text);
  const silence = new Blob([wav(new Uint8Array(8000))], { type: "audio/wav" });
  return call("tts", input.length, silence, async model => {
    const result = await generateSpeech({ ...voiceModel(model), text: input, maxRetries: 0 });
    const type = z.string().regex(/^audio\//).parse(result.audio.mediaType);
    const value = new Blob([new Uint8Array(result.audio.uint8Array)], { type });
    if (!value.size) throw new Error("Empty speech");
    return { value, providerMetadata: result.providerMetadata };
  });
}
