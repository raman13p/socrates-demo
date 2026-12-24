import "server-only";
import { createDeepgram } from "@ai-sdk/deepgram";
import { createGoogle } from "@ai-sdk/google";
import type { generateSpeech, generateText, transcribe } from "ai";
import { configuredModelId } from "./config";

/**
 * Model IDs normally go to the Vercel AI Gateway. The Google models below and every
 * "deepgram/..." speech model go straight to the vendor when its own key is set.
 */

type TextCall = Pick<Parameters<typeof generateText>[0], "model" | "providerOptions" | "reasoning">;
type TranscriptionCall = Pick<Parameters<typeof transcribe>[0], "model" | "providerOptions">;
type SpeechCall = Pick<Parameters<typeof generateSpeech>[0], "model" | "voice" | "providerOptions">;

/** USD per million tokens. */
export interface Rates { input: number; output: number }

// Above every model we route to, so an unknown cost is never undercounted.
const ceilingRates: Rates = { input: 20, output: 100 };

// Google reports no cost, so these are its paid prices: https://ai.google.dev/gemini-api/docs/pricing
const googleRates = new Map<string, Rates>([
  ["google/gemini-4-hydrogen", { input: 1.5, output: 7.5 }],
  ["google/gemini-helium", { input: 1.5, output: 7.5 }],
  ["google/gemini-3.5-flash-lite", { input: 0.3, output: 2.5 }],
]);

// The gateway reports each call's real cost. These list prices only size the reservation before a call.
// https://vercel.com/ai-gateway/models
const gatewayRates = new Map<string, Rates>([
  ["deepseek/deepseek-v4.1-flash", { input: 0.3, output: 1.2 }],
  ["openai/gpt-6-luna", { input: 0.1, output: 0.5 }],
  ["anthropic/claude-haiku-5.5", { input: 0.1, output: 0.5 }],
]);

function keyFor(modelId: string) {
  const { AI_GATEWAY_API_KEY, DEEPGRAM_API_KEY, GOOGLE_GENERATIVE_AI_API_KEY } = process.env;
  if (modelId.startsWith("deepgram/")) return DEEPGRAM_API_KEY;
  return (googleRates.has(modelId) && GOOGLE_GENERATIVE_AI_API_KEY) || AI_GATEWAY_API_KEY;
}

export function isLive(modelId: string) {
  return process.env.EVAL_PROVIDER !== "mock" && Boolean(keyFor(modelId));
}

/** False when interviews run in practice mode, without a model. */
export function interviewIsLive() {
  return (["interviewer", "guard", "evaluator"] as const).every(task => isLive(configuredModelId(task)));
}

export function textModel(modelId: string): TextCall & { rates: Rates; maxOutputTokens: number } {
  const apiKey = process.env.GOOGLE_GENERATIVE_AI_API_KEY;
  const rates = googleRates.get(modelId);
  if (!apiKey || !rates) {
    const known = gatewayRates.get(modelId);
    return {
      model: modelId,
      rates: known ?? ceilingRates,
      // Thinking counts as output. At an unknown price, the smaller limit keeps the reservation affordable.
      maxOutputTokens: known ? 8192 : 2048,
      reasoning: "low",
      // Student answers and casebook text go only to companies that don't train on them.
      providerOptions: { gateway: { disallowPromptTraining: true } },
    };
  }
  return {
    model: createGoogle({ apiKey })(modelId.slice("google/".length)),
    rates,
    // Thinking counts as output, so it needs room beside the answer. "low" keeps replies quick.
    maxOutputTokens: 8192,
    providerOptions: { google: { thinkingConfig: { thinkingLevel: "low" } } },
  };
}

function deepgram(modelId: string) {
  if (!modelId.startsWith("deepgram/")) return null;
  return { provider: createDeepgram({ apiKey: process.env.DEEPGRAM_API_KEY }), id: modelId.slice("deepgram/".length) };
}

export function transcriptionModel(modelId: string): TranscriptionCall {
  const direct = deepgram(modelId);
  if (!direct) return { model: modelId };
  return {
    model: direct.provider.transcription(direct.id),
    // The report counts filler words. Opting out keeps students' voices out of Deepgram's training.
    providerOptions: { deepgram: { language: "en-IN", smartFormat: true, fillerWords: true, mipOptOut: true } },
  };
}

export function voiceModel(modelId: string): SpeechCall {
  const direct = deepgram(modelId);
  if (!direct) return { model: modelId, voice: "alloy" };
  return { model: direct.provider.speech(direct.id), voice: "thalia", providerOptions: { deepgram: { mipOptOut: true } } };
}

export function withoutKeys(message: string) {
  const { AI_GATEWAY_API_KEY, DEEPGRAM_API_KEY, GOOGLE_GENERATIVE_AI_API_KEY } = process.env;
  return [AI_GATEWAY_API_KEY, DEEPGRAM_API_KEY, GOOGLE_GENERATIVE_AI_API_KEY]
    .reduce<string>((text, key) => key ? text.replaceAll(key, "[redacted]") : text, message);
}
