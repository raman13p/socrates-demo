import "server-only";
import { asSchema, generateText, Output } from "ai";
import { z } from "zod";
import { reserveText, SpendLimitError, SpendRecordError, tokenEstimate } from "./budget";
import { backupModelId, resolveModelId, type LlmTask } from "./config";
import { isLive, textModel, type Rates } from "./provider";

/**
 * The only place the app talks to an LLM. Feature code calls these helpers
 * with a task name; config.ts decides which vendor/model answers.
 *
 * Auth: set AI_GATEWAY_API_KEY, or GOOGLE_GENERATIVE_AI_API_KEY for the Google models in provider.ts.
 * Keys never go in the repo; see .env.example.
 */

export interface LlmCallMeta {
  task: LlmTask;
  modelId: string;
  latencyMs: number;
  usage: unknown;
  costUsd: number | null;
}

const gatewayCost = z.union([
  z.number(),
  z.string().trim().min(1).transform(Number),
]).pipe(z.number().finite().nonnegative());

const gatewayMetadata = z.object({
  gateway: z.object({ cost: gatewayCost.optional() }).optional(),
});

export function extractGatewayCostUsd(providerMetadata: unknown): number | null {
  const parsed = gatewayMetadata.safeParse(providerMetadata);
  return parsed.success ? (parsed.data.gateway?.cost ?? null) : null;
}

/** One call that got no answer, for the caller's run log. */
export interface FailedCall {
  modelId: string;
  latencyMs: number;
  usage: unknown;
  costUsd: number | null;
  reason: string;
}

// Google's errors and the Gateway's are different classes, but both carry the status.
function httpStatus(error: unknown) {
  return error instanceof Error && "statusCode" in error && typeof error.statusCode === "number" ? error.statusCode : null;
}

// Busy or over quota: the provider did no work, so the call cost nothing.
function refused(error: unknown) {
  const status = httpStatus(error);
  return status === 429 || status === 503;
}

// A reply that doesn't fit its schema was still paid for, and its error carries the tokens used.
const failedUsage = (error: unknown) => error instanceof Error && "usage" in error ? error.usage ?? null : null;
const failedCost = (error: unknown, rates: Rates) => refused(error) ? 0 : tokenEstimate(failedUsage(error), rates);

/** What went wrong, without the provider's message, which can echo private input. */
export function failureKind(error: unknown) {
  const status = httpStatus(error);
  if (status !== null) return `HTTP ${status}`;
  return error instanceof Error ? error.name : "unknown";
}

function validateTimeout(timeoutMs?: number) {
  if (timeoutMs === undefined) return undefined;
  if (!Number.isFinite(timeoutMs) || timeoutMs <= 0) {
    throw new Error(`Invalid timeoutMs "${timeoutMs}". Expected a positive finite number.`);
  }
  return timeoutMs;
}

export async function llmText(task: LlmTask, args: { system?: string; prompt: string; timeoutMs?: number }) {
  const modelId = resolveModelId(task);
  const timeout = validateTimeout(args.timeoutMs);
  const { rates, ...call } = textModel(modelId);
  const settle = await reserveText(args, { rates, maxOutputTokens: call.maxOutputTokens });
  const started = Date.now();
  const result = await generateText({
    ...call,
    maxRetries: 0,
    system: args.system,
    prompt: args.prompt,
    ...(timeout !== undefined ? { timeout } : {}),
  }).catch(async error => {
    await settle(failedCost(error, rates));
    throw error;
  });
  const estimate = tokenEstimate(result.usage, rates);
  const meta: LlmCallMeta = {
    task,
    modelId,
    latencyMs: Date.now() - started,
    usage: result.usage,
    // A direct model's rates are its real price; a gateway model's are only a ceiling.
    costUsd: typeof call.model === "string" ? extractGatewayCostUsd(result.providerMetadata) : estimate,
  };
  await settle(meta.costUsd ?? estimate);
  return { text: result.text, meta };
}

// These stop a call before it reaches a provider, so a backup model would be stopped too.
function neverCalled(error: unknown) {
  return error instanceof SpendLimitError || error instanceof SpendRecordError;
}

export async function llmObject<S extends z.ZodType>(
  task: LlmTask,
  // "only" goes straight to the backup, for a turn that stopped after its first model had failed.
  args: { system?: string; prompt: string; schema: S; timeoutMs?: number; backup?: boolean | "only"; onFailure?: (call: FailedCall) => void },
) {
  const attempt = (modelId: string) => {
    const started = Date.now();
    return callObject(task, modelId, args).catch((error: unknown) => {
      if (!neverCalled(error)) {
        const { model, rates } = textModel(modelId);
        args.onFailure?.({
          modelId, latencyMs: Date.now() - started, usage: failedUsage(error),
          // As in LlmCallMeta: a gateway model's rates are only a ceiling, not what it cost.
          costUsd: typeof model === "string" && !refused(error) ? null : failedCost(error, rates),
          reason: failureKind(error),
        });
      }
      throw error;
    });
  };
  const modelId = resolveModelId(task);
  if (!args.backup) return attempt(modelId);
  const tryBackup = () => {
    const backup = backupModelId(task);
    return attempt(isLive(backup) ? backup : modelId);
  };
  if (args.backup === "only") return tryBackup();
  return attempt(modelId).catch((error: unknown) => {
    if (neverCalled(error)) throw error;
    return tryBackup();
  });
}

async function callObject<S extends z.ZodType>(
  task: LlmTask,
  modelId: string,
  args: { system?: string; prompt: string; schema: S; timeoutMs?: number },
) {
  const timeout = validateTimeout(args.timeoutMs);
  const { rates, ...call } = textModel(modelId);
  const settle = await reserveText(
    args, { rates, maxOutputTokens: call.maxOutputTokens }, await asSchema(args.schema).jsonSchema,
  );
  const started = Date.now();
  const result = await generateText({
    ...call,
    maxRetries: 0,
    system: args.system,
    prompt: args.prompt,
    output: Output.object({ schema: args.schema }),
    ...(timeout !== undefined ? { timeout } : {}),
  }).catch(async error => {
    await settle(failedCost(error, rates));
    throw error;
  });
  const estimate = tokenEstimate(result.usage, rates);
  const meta: LlmCallMeta = {
    task,
    modelId,
    latencyMs: Date.now() - started,
    usage: result.usage,
    // A direct model's rates are its real price; a gateway model's are only a ceiling.
    costUsd: typeof call.model === "string" ? extractGatewayCostUsd(result.providerMetadata) : estimate,
  };
  await settle(meta.costUsd ?? estimate);
  return { object: result.output as z.infer<S>, meta };
}

export { resolveModelId, describeRouting, LLM_TASKS, type LlmTask } from "./config";
export { SpendLimitError } from "./budget";
