import {
  isModelType,
  type AnyModel,
  type Model,
  type ModelCost,
  type OpenAICompletionsCompat,
} from "@earendil-works/pi-ai";

import { resolveThinking } from "./thinking.ts";

/** Provider id used by `/model` and the provider-scoped request adapter. */
export const PROVIDER_ID = "fpt";

/** Display name shown in Pi's provider and login UI. */
export const PROVIDER_NAME = "FPT AI Factory";

/** Default FPT AI Factory Serverless Inference endpoint. */
export const DEFAULT_BASE_URL = "https://token-api.fpt.ai/v1";

/** Chat model with the OpenAI-completions wire protocol. */
export type FptChatModel = Model<"openai-completions">;

/**
 * Compatibility flags for the Serverless Inference gateway. The gateway
 * documents `max_tokens` for output limits and does not expose OpenAI's
 * stored-responses or developer-role features.
 */
export const FPT_COMPAT: Readonly<OpenAICompletionsCompat> = Object.freeze({
  maxTokensField: "max_tokens",
  supportsStore: false,
  supportsDeveloperRole: false,
});

interface SeedModel {
  id: string;
  name: string;
  input: readonly ("text" | "image")[];
  contextWindow: number;
  maxTokens: number;
  cost: { input: number; output: number };
}

const INITIAL_MODELS: readonly SeedModel[] = [
  {
    id: "DeepSeek-V4.1-Flash",
    name: "DeepSeek-V4.1-Flash",
    input: ["text", "image"],
    contextWindow: 1048576,
    maxTokens: 393216,
    cost: { input: 0.28, output: 1.2 },
  },
  {
    id: "DeepSeek-V4.1-Flash-1214",
    name: "DeepSeek-V4.1-Flash-1214",
    input: ["text", "image"],
    contextWindow: 1048576,
    maxTokens: 393216,
    cost: { input: 0.28, output: 1.2 },
  },
  {
    id: "Alibaba:DeepSeek-V4.1-Flash",
    name: "Alibaba:DeepSeek-V4.1-Flash",
    input: ["text", "image"],
    contextWindow: 1048576,
    maxTokens: 393216,
    cost: { input: 0.3, output: 1.2 },
  },
  {
    id: "Alibaba:Deepseek-V4-Pro-0813",
    name: "Alibaba:Deepseek-V4-Pro-0813",
    input: ["text"],
    contextWindow: 1000000,
    maxTokens: 393216,
    cost: { input: 1.32, output: 3.96 },
  },
  {
    id: "Alibaba:Kimi-K3",
    name: "Alibaba:Kimi-K3",
    input: ["text", "image"],
    contextWindow: 1048576,
    maxTokens: 131072,
    cost: { input: 3.0, output: 15.0 },
  },
  {
    id: "Alibaba:Kimi-K3.1-Pro",
    name: "Alibaba:Kimi-K3.1-Pro",
    input: ["text", "image"],
    contextWindow: 1048576,
    maxTokens: 1048576,
    cost: { input: 2.0, output: 10.0 },
  },
  {
    id: "Alibaba:Qwen3.8-Max",
    name: "Alibaba:Qwen3.8-Max",
    input: ["text", "image"],
    contextWindow: 1000000,
    maxTokens: 131072,
    cost: { input: 2.0, output: 6.0 },
  },
  {
    id: "Alibaba:Qwen3.8-Omni-Flash",
    name: "Alibaba:Qwen3.8-Omni-Flash",
    input: ["text", "image"],
    contextWindow: 1000000,
    maxTokens: 131072,
    cost: { input: 0.15, output: 0.47 },
  },
  {
    id: "Azure:gpt-4.1-nano",
    name: "Azure:gpt-4.1-nano",
    input: ["text", "image"],
    contextWindow: 1047576,
    maxTokens: 32768,
    cost: { input: 0.1, output: 0.4 },
  },
  {
    id: "Azure:gpt-5.6-luna",
    name: "Azure:gpt-5.6-luna",
    input: ["text", "image"],
    contextWindow: 1050000,
    maxTokens: 128000,
    cost: { input: 0.2, output: 1.2 },
  },
  {
    id: "Azure:gpt-5.6-sol",
    name: "Azure:gpt-5.6-sol",
    input: ["text", "image"],
    contextWindow: 1050000,
    maxTokens: 128000,
    cost: { input: 5.0, output: 30.0 },
  },
  {
    id: "Azure:gpt-5.6-terra",
    name: "Azure:gpt-5.6-terra",
    input: ["text", "image"],
    contextWindow: 1050000,
    maxTokens: 128000,
    cost: { input: 2.0, output: 12.0 },
  },
  {
    id: "Azure:grok-4.7",
    name: "Azure:grok-4.7",
    input: ["text", "image"],
    contextWindow: 500000,
    maxTokens: 500000,
    cost: { input: 4.0, output: 12.0 },
  },
  {
    id: "GLM-5.3",
    name: "GLM-5.3",
    input: ["text"],
    contextWindow: 1048576,
    maxTokens: 128000,
    cost: { input: 1.35, output: 4.2 },
  },
  {
    id: "GLM-5.3-Flash",
    name: "GLM-5.3-Flash",
    input: ["text", "image"],
    contextWindow: 1000000,
    maxTokens: 131072,
    cost: { input: 0.06, output: 0.2 },
  },
  {
    id: "GLM-5.4",
    name: "GLM-5.4",
    input: ["text", "image"],
    contextWindow: 1048576,
    maxTokens: 128000,
    cost: { input: 1.35, output: 4.2 },
  },
  {
    id: "MiniMax:MiniMax-M3.1-Flash",
    name: "MiniMax:MiniMax-M3.1-Flash",
    input: ["text", "image"],
    contextWindow: 1048576,
    maxTokens: 131072,
    cost: { input: 0.15, output: 0.6 },
  },
  {
    id: "MiniMax:MiniMax-M4",
    name: "MiniMax:MiniMax-M4",
    input: ["text", "image"],
    contextWindow: 1048576,
    maxTokens: 131072,
    cost: { input: 0.8, output: 3.1 },
  },
  {
    id: "Minimax:Minimax-M3",
    name: "Minimax:Minimax-M3",
    input: ["text", "image"],
    contextWindow: 1048576,
    maxTokens: 512048,
    cost: { input: 0.3, output: 1.2 },
  },
  {
    id: "Qwen2.5-VL-7B-Instruct",
    name: "Qwen2.5-VL-7B-Instruct",
    input: ["text", "image"],
    contextWindow: 33000,
    maxTokens: 33000,
    cost: { input: 0.77, output: 0.77 },
  },
  {
    id: "Qwen3.8-27B",
    name: "Qwen3.8-27B",
    input: ["text", "image"],
    contextWindow: 262144,
    maxTokens: 131072,
    cost: { input: 0.45, output: 3.2 },
  },
  {
    id: "Qwen4-35B-A3B",
    name: "Qwen4-35B-A3B",
    input: ["text", "image"],
    contextWindow: 1048576,
    maxTokens: 131072,
    cost: { input: 0.06, output: 0.36 },
  },
  {
    id: "VN:DeepSeek-V4.1-Flash",
    name: "VN:DeepSeek-V4.1-Flash",
    input: ["text", "image"],
    contextWindow: 1048576,
    maxTokens: 393216,
    cost: { input: 0.28, output: 1.2 },
  },
  {
    id: "Z.ai:GLM-5.2",
    name: "Z.ai:GLM-5.2",
    input: ["text"],
    contextWindow: 1000000,
    maxTokens: 131072,
    cost: { input: 1.4, output: 4.4 },
  },
  {
    id: "Z.ai:GLM-5.3",
    name: "Z.ai:GLM-5.3",
    input: ["text"],
    contextWindow: 1000000,
    maxTokens: 128000,
    cost: { input: 1.4, output: 4.4 },
  },
  {
    id: "Z.ai:GLM-5.3-Flash",
    name: "Z.ai:GLM-5.3-Flash",
    input: ["text", "image"],
    contextWindow: 1000000,
    maxTokens: 131072,
    cost: { input: 0.15, output: 0.5 },
  },
  {
    id: "Z.ai:GLM-5.4",
    name: "Z.ai:GLM-5.4",
    input: ["text", "image"],
    contextWindow: 1000000,
    maxTokens: 128000,
    cost: { input: 1.4, output: 4.4 },
  },
  {
    id: "gemma-4-26B-A4B-it",
    name: "gemma-4-26B-A4B-it",
    input: ["text", "image"],
    contextWindow: 256000,
    maxTokens: 256000,
    cost: { input: 0.14, output: 0.4 },
  },
  {
    id: "gemma-4-31B-it",
    name: "gemma-4-31B-it",
    input: ["text", "image"],
    contextWindow: 65536,
    maxTokens: 65536,
    cost: { input: 0.15, output: 0.45 },
  },
  {
    id: "gpt-oss-120b",
    name: "gpt-oss-120b",
    input: ["text"],
    contextWindow: 65000,
    maxTokens: 65000,
    cost: { input: 0.14, output: 0.61 },
  },
];

/**
 * Removes trailing slash characters without a backtracking regular expression.
 *
 * @param value - URL text to normalize
 * @returns The value without trailing slashes
 */
export function stripTrailingSlashes(value: string): string {
  let end = value.length;

  while (end > 0 && value.charCodeAt(end - 1) === 0x2f) end -= 1;

  return value.slice(0, end);
}

/**
 * Returns the bundled fallback chat catalog for an endpoint.
 *
 * Discovery replaces these entries after a successful refresh; they keep
 * `/model` and offline startup useful before the first refresh.
 *
 * @param baseUrl - Effective provider endpoint
 * @returns Fresh chat model definitions owned by this provider
 */
export function initialModels(baseUrl = DEFAULT_BASE_URL): FptChatModel[] {
  return INITIAL_MODELS.map((seed) => ({
    id: seed.id,
    name: seed.name,
    provider: PROVIDER_ID,
    api: "openai-completions",
    baseUrl,
    input: [...seed.input],
    cost: {
      input: seed.cost.input,
      output: seed.cost.output,
      cacheRead: 0,
      cacheWrite: 0,
    },
    contextWindow: seed.contextWindow,
    maxTokens: seed.maxTokens,
    ...thinkingFields(seed.id),
  }));
}

/** Machine-readable outcome of one catalog discovery attempt. */
export type DiscoveryStatus =
  | "ok"
  | "empty"
  | "no-chat-models"
  | "invalid-response"
  | "http-error"
  | "network-error"
  | "aborted"
  | "timeout";

/** Discovery result with bounded diagnostics and no credentials or response bodies. */
export interface DiscoveryOutcome {
  status: DiscoveryStatus;
  models?: FptChatModel[];
  httpStatus?: number;
  lastModified: number;
}

/** Inputs for live catalog discovery. */
export interface DiscoverModelsOptions {
  baseUrl: string;
  apiKey?: string;
  signal: AbortSignal;
  fetcher: typeof fetch;
  timeoutMs: number;
}

/**
 * Discovers chat models from the FPT AI Factory `/models` endpoint.
 *
 * Non-chat catalog entries (embeddings, rerankers, speech, and decision
 * models) are omitted. Prices are converted from per-token USD to per-million
 * USD. HTTP, transport, timeout, cancellation, parsing, and empty-catalog
 * outcomes are classified without exposing payloads or credentials.
 *
 * @param options - Endpoint, optional API key, abort signal, fetcher, and deadline
 * @returns Discovered chat models or a bounded failure status
 */
export async function discoverModels(options: DiscoverModelsOptions): Promise<DiscoveryOutcome> {
  if (options.signal.aborted) {
    return {
      status: options.signal.reason?.name === "TimeoutError" ? "timeout" : "aborted",
      lastModified: 0,
    };
  }

  const timeoutSignal = AbortSignal.timeout(options.timeoutMs);
  const signal = AbortSignal.any([options.signal, timeoutSignal]);
  const headers: Record<string, string> = { Accept: "application/json" };

  if (options.apiKey) headers.Authorization = `Bearer ${options.apiKey}`;

  let response: Response;

  try {
    response = await options.fetcher(`${options.baseUrl}/models`, { headers, signal });
  } catch {
    return classifyFailure(options.signal, timeoutSignal);
  }

  const aborted = classifyAborted(options.signal, timeoutSignal);

  if (aborted) return aborted;

  if (!response.ok) {
    return {
      status: "http-error",
      httpStatus: response.status,
      lastModified: 0,
    };
  }

  let body: unknown;

  try {
    body = await response.json();
  } catch {
    const abortedWhileReading = classifyAborted(options.signal, timeoutSignal);

    return abortedWhileReading ?? { status: "invalid-response", lastModified: 0 };
  }

  const abortedAfterBody = classifyAborted(options.signal, timeoutSignal);

  if (abortedAfterBody) return abortedAfterBody;

  if (!isRecord(body) || !Array.isArray(body.data)) {
    return { status: "invalid-response", lastModified: 0 };
  }

  const lastModified = parseLastModified(response.headers.get("last-modified"));

  if (body.data.length === 0) {
    return { status: "empty", lastModified };
  }

  const models: FptChatModel[] = [];
  const seen = new Set<string>();
  let recognized = 0;

  for (const entry of body.data) {
    const parsed = parseRemoteEntry(entry, options.baseUrl);

    if (!parsed.recognized) continue;

    recognized += 1;

    if (parsed.model && !seen.has(parsed.model.id)) {
      seen.add(parsed.model.id);
      models.push(parsed.model);
    }
  }

  if (recognized === 0) {
    return { status: "invalid-response", lastModified };
  }

  if (models.length === 0) {
    return { status: "no-chat-models", lastModified };
  }

  return { status: "ok", models, lastModified };
}

/**
 * Restores cached provider chat models from Pi's persisted model store.
 * Entries from other providers, APIs, endpoints, or with unusable fields are omitted.
 *
 * @param models - Models from `RefreshModelsContext.stored`
 * @param providerId - Provider id that owns the cached catalog
 * @param baseUrl - Effective normalized endpoint
 * @returns Validated chat models owned by this provider
 */
export function modelsFromStored(
  models: readonly AnyModel[] | undefined,
  providerId: string,
  baseUrl: string,
): FptChatModel[] {
  const restored: FptChatModel[] = [];

  for (const model of models ?? []) {
    const normalized = normalizeStoredModel(model, providerId, baseUrl);

    if (normalized) restored.push(normalized);
  }

  return restored;
}

function normalizeStoredModel(
  value: unknown,
  providerId: string,
  baseUrl: string,
): FptChatModel | undefined {
  if (!isRecord(value) || !isModelType(value as unknown as AnyModel, "chat")) {
    return undefined;
  }

  if (value.provider !== providerId || value.api !== "openai-completions") return undefined;

  if (typeof value.baseUrl !== "string") return undefined;

  if (stripTrailingSlashes(value.baseUrl) !== baseUrl) return undefined;

  if (typeof value.id !== "string" || !value.id.trim()) return undefined;

  if (typeof value.name !== "string" || !value.name.trim()) return undefined;

  if (!isPositiveNumber(value.contextWindow) || !isPositiveNumber(value.maxTokens)) {
    return undefined;
  }

  if (typeof value.reasoning !== "boolean") return undefined;

  if (!Array.isArray(value.input)) return undefined;

  const input = normalizeInput(value.input);

  if (!input) return undefined;

  const cost = normalizeCost(value.cost);

  if (!cost) return undefined;

  const model: FptChatModel = {
    id: value.id,
    name: value.name,
    provider: PROVIDER_ID,
    api: "openai-completions",
    baseUrl,
    input,
    cost,
    contextWindow: Math.floor(value.contextWindow),
    maxTokens: Math.floor(value.maxTokens),
    reasoning: value.reasoning,
    compat: isRecord(value.compat) ? { ...FPT_COMPAT, ...value.compat } : { ...FPT_COMPAT },
  };

  if (isRecord(value.thinkingLevelMap)) {
    model.thinkingLevelMap = value.thinkingLevelMap as FptChatModel["thinkingLevelMap"];
  }

  if (isRecord(value.inputLimits)) {
    model.inputLimits = value.inputLimits as FptChatModel["inputLimits"];
  }

  if (isRecord(value.promptCache)) {
    model.promptCache = value.promptCache as FptChatModel["promptCache"];
  }

  if (isRecord(value.samplingParams)) {
    model.samplingParams = value.samplingParams as FptChatModel["samplingParams"];
  }

  if (isRecord(value.samplingParamsByThinkingLevel)) {
    model.samplingParamsByThinkingLevel =
      value.samplingParamsByThinkingLevel as FptChatModel["samplingParamsByThinkingLevel"];
  }

  return model;
}

function parseRemoteEntry(
  value: unknown,
  baseUrl: string,
): { recognized: boolean; model?: FptChatModel } {
  if (!isRecord(value)) return { recognized: false };

  const id = typeof value.id === "string" ? value.id.trim() : "";

  if (!id) return { recognized: false };

  const name = typeof value.name === "string" && value.name.trim() ? value.name.trim() : id;
  const architecture = isRecord(value.architecture) ? value.architecture : undefined;
  const outputModalities = readStringArray(architecture?.output_modalities);

  if (outputModalities && !outputModalities.includes("text")) {
    return { recognized: true };
  }

  const topProvider = isRecord(value.top_provider) ? value.top_provider : undefined;
  const maxCompletionTokens = topProvider?.max_completion_tokens;

  if (!isPositiveNumber(maxCompletionTokens)) return { recognized: true };

  if (maxCompletionTokens <= 1) return { recognized: true };

  if (NON_CHAT_PATTERN.test(id) || NON_CHAT_PATTERN.test(name)) {
    return { recognized: true };
  }

  if (!isPositiveNumber(value.context_length)) return { recognized: true };

  const pricing = isRecord(value.pricing) ? value.pricing : undefined;
  const inputPrice = parsePrice(pricing?.prompt);
  const outputPrice = parsePrice(pricing?.completion);

  if (inputPrice === undefined || outputPrice === undefined) return { recognized: true };

  const supportedParameters = readStringArray(value.supported_parameters) ?? [];
  const supportsTools = supportedParameters.includes("tools");

  if (outputPrice === 0 && !supportsTools) return { recognized: true };

  const inputModalities = readStringArray(architecture?.input_modalities) ?? [];
  const input: ("text" | "image")[] = inputModalities.includes("image")
    ? ["text", "image"]
    : ["text"];
  const thinking = thinkingFields(id, {
    slug: typeof value.canonical_slug === "string" ? value.canonical_slug : undefined,
    reasoning: typeof value.reasoning === "boolean" ? value.reasoning : undefined,
    parameters: supportedParameters,
  });

  return {
    recognized: true,
    model: {
      id,
      name,
      provider: PROVIDER_ID,
      api: "openai-completions",
      baseUrl,
      input,
      cost: {
        input: toPerMillion(inputPrice),
        output: toPerMillion(outputPrice),
        cacheRead: 0,
        cacheWrite: 0,
      },
      contextWindow: Math.floor(value.context_length),
      maxTokens: Math.floor(maxCompletionTokens),
      ...thinking,
    },
  };
}

function thinkingFields(id: string, options?: Parameters<typeof resolveThinking>[1]) {
  const { compat, ...metadata } = resolveThinking(id, options);
  return { ...metadata, compat: { ...FPT_COMPAT, ...compat } };
}

const NON_CHAT_PATTERN =
  /(?:^|[/:._-])(embedding|embed|rerank|reranker|tts|speech|transcribe|whisper|decision)(?:$|[/:._-])/i;

function parsePrice(value: unknown): number | undefined {
  const numeric =
    typeof value === "number"
      ? value
      : typeof value === "string" && value.trim()
        ? Number(value)
        : Number.NaN;

  if (!Number.isFinite(numeric) || numeric < 0) return undefined;

  return numeric;
}

function toPerMillion(perToken: number): number {
  return Math.round(perToken * 1_000_000_000_000) / 1_000_000;
}

function normalizeInput(value: unknown[]): ("text" | "image")[] | undefined {
  const modalities: ("text" | "image")[] = [];

  for (const entry of value) {
    if ((entry === "text" || entry === "image") && !modalities.includes(entry)) {
      modalities.push(entry);
    }
  }

  return modalities.length > 0 ? modalities : undefined;
}

function normalizeCost(value: unknown): ModelCost | undefined {
  if (!isRecord(value)) return undefined;

  const { input, output, cacheRead, cacheWrite, imageOutput } = value;

  if (
    !isNonNegativeNumber(input) ||
    !isNonNegativeNumber(output) ||
    !isNonNegativeNumber(cacheRead) ||
    !isNonNegativeNumber(cacheWrite)
  ) {
    return undefined;
  }

  const cost: ModelCost = { input, output, cacheRead, cacheWrite };

  if (isNonNegativeNumber(imageOutput)) cost.imageOutput = imageOutput;

  return cost;
}

function readStringArray(value: unknown): string[] | undefined {
  if (!Array.isArray(value)) return undefined;

  const strings: string[] = [];

  for (const entry of value) {
    if (typeof entry === "string") strings.push(entry);
  }

  return strings;
}

function parseLastModified(value: string | null): number {
  if (!value) return 0;

  const timestamp = Date.parse(value);

  return Number.isFinite(timestamp) && timestamp >= 0 ? timestamp : 0;
}

function classifyFailure(signal: AbortSignal, timeoutSignal: AbortSignal): DiscoveryOutcome {
  if (signal.aborted) {
    return {
      status: signal.reason?.name === "TimeoutError" ? "timeout" : "aborted",
      lastModified: 0,
    };
  }

  if (timeoutSignal.aborted) return { status: "timeout", lastModified: 0 };

  return { status: "network-error", lastModified: 0 };
}

function classifyAborted(
  signal: AbortSignal,
  timeoutSignal: AbortSignal,
): DiscoveryOutcome | undefined {
  if (signal.aborted) {
    return {
      status: signal.reason?.name === "TimeoutError" ? "timeout" : "aborted",
      lastModified: 0,
    };
  }

  if (timeoutSignal.aborted) return { status: "timeout", lastModified: 0 };

  return undefined;
}

function isRecord(value: unknown): value is Record<string, unknown> {
  return typeof value === "object" && value !== null && !Array.isArray(value);
}

function isPositiveNumber(value: unknown): value is number {
  return typeof value === "number" && Number.isFinite(value) && value >= 1;
}

function isNonNegativeNumber(value: unknown): value is number {
  return typeof value === "number" && Number.isFinite(value) && value >= 0;
}
