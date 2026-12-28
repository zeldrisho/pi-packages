import {
  envApiKeyAuth,
  type ModelsStoreEntry,
  type Provider,
  type RefreshModelsContext,
} from "@earendil-works/pi-ai";
import { openAICompletionsApi } from "@earendil-works/pi-ai/compat";
import type { ExtensionAPI } from "@earendil-works/pi-coding-agent";

import {
  DEFAULT_BASE_URL,
  PROVIDER_ID,
  PROVIDER_NAME,
  discoverModels,
  initialModels,
  modelsFromStored,
  stripTrailingSlashes,
  type FptChatModel,
} from "./models.ts";

const DISCOVERY_TIMEOUT_MS = 8_000;

const CATALOG_TTL_MS = 4 * 60 * 60 * 1000;

interface CatalogSnapshot {
  baseUrl: string;
  models: readonly FptChatModel[];
  lastModified?: number;
  checkedAt?: number;
}

interface CatalogState {
  baseUrl?: string;
  models: FptChatModel[];
  memory?: CatalogSnapshot;
}

/** Injectable runtime dependencies used by tests and the default extension export. */
export interface FptAiDependencies {
  fetcher?: typeof fetch;
  now?: () => number;
  timeoutMs?: number;
}

/**
 * Creates the FPT AI Factory provider.
 *
 * The provider authenticates with a stored API key or `FPT_API_KEY`, seeds
 * models from the bundled catalog, delegates streaming to Pi's OpenAI
 * completions implementation, and refreshes its model catalog on Pi's refresh
 * schedule.
 *
 * @param dependencies - Optional fetcher, clock, and discovery deadline overrides
 * @returns A complete Pi AI provider for the FPT gateway
 */
export function createFptProvider(
  dependencies: FptAiDependencies = {},
): Provider<"openai-completions"> {
  const fetcher = dependencies.fetcher ?? globalThis.fetch;
  const now = dependencies.now ?? Date.now;
  const timeoutMs = dependencies.timeoutMs ?? DISCOVERY_TIMEOUT_MS;
  const api = openAICompletionsApi();
  const state: CatalogState = {
    baseUrl: DEFAULT_BASE_URL,
    models: initialModels(),
  };

  return {
    id: PROVIDER_ID,
    name: PROVIDER_NAME,
    baseUrl: DEFAULT_BASE_URL,
    auth: {
      apiKey: envApiKeyAuth(`${PROVIDER_NAME} API key`, ["FPT_API_KEY"]),
    },
    getModels: () => state.models,
    refreshModels: (context) => refreshCatalog(context, state, { fetcher, now, timeoutMs }),
    stream: (model, context, options) => api.stream(model, context, options),
    streamSimple: (model, context, options) => api.streamSimple(model, context, options),
  };
}

/**
 * Refreshes the catalog, restoring cached models offline and falling back to
 * the bundled catalog when discovery cannot provide usable models.
 *
 * Like Pi's native providers, a catalog with `lastModified` (including zero)
 * and a valid `checkedAt` stays fresh for four hours. HTTP failures preserve
 * the previous catalog and advance `checkedAt` when that snapshot exists;
 * first failures without `lastModified` remain immediately retryable.
 * Transport, parsing, timeout, and cancellation failures do not advance
 * freshness. Snapshots are endpoint-scoped and retained in memory when
 * persistence is unavailable.
 *
 * @throws {Error} If discovery reports an HTTP failure, after attempting to persist
 *   the updated check time with any previous catalog
 */
async function refreshCatalog(
  context: RefreshModelsContext,
  state: CatalogState,
  dependencies: Required<FptAiDependencies>,
): Promise<void> {
  const baseUrl = stripTrailingSlashes(context.baseUrl ?? DEFAULT_BASE_URL);
  const storedModels = modelsFromStored(context.stored?.models, PROVIDER_ID, baseUrl);
  const memory = state.memory?.baseUrl === baseUrl ? state.memory : undefined;
  const cachedModels = memory ? memory.models : storedModels;
  const fallbackModels = cachedModels.length > 0 ? [...cachedModels] : initialModels(baseUrl);
  const snapshot: CatalogSnapshot | undefined =
    memory ??
    (context.stored && storedModels.length > 0
      ? {
          baseUrl,
          models: storedModels,
          lastModified: context.stored.lastModified,
          checkedAt: context.stored.checkedAt,
        }
      : undefined);

  if (context.signal.aborted) return;

  if (!context.allowNetwork) {
    await applyModels(context, state, baseUrl, fallbackModels);
    return;
  }

  const checkedAtBeforeRequest = dependencies.now();

  if (
    !context.force &&
    snapshot?.lastModified !== undefined &&
    isRecent(snapshot.checkedAt, checkedAtBeforeRequest, CATALOG_TTL_MS)
  ) {
    await applyModels(context, state, baseUrl, fallbackModels);
    return;
  }

  await applyModels(context, state, baseUrl, fallbackModels);

  const apiKey =
    context.credential?.type === "api_key" && typeof context.credential.key === "string"
      ? context.credential.key
      : undefined;
  const outcome = await discoverModels({
    baseUrl,
    apiKey,
    signal: context.signal,
    fetcher: dependencies.fetcher,
    timeoutMs: dependencies.timeoutMs,
  });

  if (context.signal.aborted) return;

  if (outcome.status === "http-error") {
    const checkedAt = dependencies.now();
    const entry: ModelsStoreEntry = snapshot
      ? {
          models: snapshot.models,
          ...(snapshot.lastModified !== undefined ? { lastModified: snapshot.lastModified } : {}),
          checkedAt,
        }
      : { models: [], checkedAt };

    let persisted = false;

    try {
      persisted = await context.publish({ persist: entry });
    } catch {
      // Keep the existing in-memory catalog when persistence is unavailable.
    }

    if (persisted && !context.signal.aborted) {
      state.memory = snapshot
        ? { ...snapshot, checkedAt }
        : { baseUrl, models: initialModels(baseUrl), checkedAt };
    }

    throw new Error(
      `FPT AI Factory model discovery failed (${outcome.status}): HTTP ${outcome.httpStatus}`,
    );
  }

  if (outcome.status !== "ok" || !outcome.models) return;

  const models = outcome.models;
  const checkedAt = dependencies.now();
  const entry: ModelsStoreEntry = {
    models,
    checkedAt,
    lastModified: outcome.lastModified,
  };
  const accepted = await publishCatalog(context, state, baseUrl, entry, models);

  if (accepted && !context.signal.aborted) {
    state.memory = {
      baseUrl,
      models,
      lastModified: outcome.lastModified,
      checkedAt,
    };
  }
}

async function applyModels(
  context: RefreshModelsContext,
  state: CatalogState,
  baseUrl: string,
  models: FptChatModel[],
): Promise<void> {
  if (state.baseUrl === baseUrl && catalogsEqual(state.models, models)) return;

  try {
    await context.publish({
      update: () => {
        state.baseUrl = baseUrl;
        state.models = models;
      },
    });
  } catch {
    // State changes are best-effort when publication is unavailable.
  }
}

async function publishCatalog(
  context: RefreshModelsContext,
  state: CatalogState,
  baseUrl: string,
  entry: ModelsStoreEntry,
  models: FptChatModel[],
): Promise<boolean> {
  let threw = false;

  try {
    const accepted = await context.publish({
      persist: entry,
      update: () => {
        state.baseUrl = baseUrl;
        state.models = models;
      },
    });

    if (accepted) return true;
  } catch {
    threw = true;
  }

  if (!threw || context.signal.aborted) return false;

  try {
    return await context.publish({
      update: () => {
        state.baseUrl = baseUrl;
        state.models = models;
      },
    });
  } catch {
    return false;
  }
}

function catalogsEqual(left: readonly FptChatModel[], right: readonly FptChatModel[]): boolean {
  if (left === right) return true;

  if (left.length !== right.length) return false;

  for (let index = 0; index < left.length; index += 1) {
    const a = left[index];
    const b = right[index];

    if (!a || !b) return false;

    if (
      a.id !== b.id ||
      a.name !== b.name ||
      a.baseUrl !== b.baseUrl ||
      a.contextWindow !== b.contextWindow ||
      a.maxTokens !== b.maxTokens ||
      a.reasoning !== b.reasoning ||
      a.cost.input !== b.cost.input ||
      a.cost.output !== b.cost.output ||
      a.cost.cacheRead !== b.cost.cacheRead ||
      a.cost.cacheWrite !== b.cost.cacheWrite ||
      JSON.stringify(a.input) !== JSON.stringify(b.input) ||
      JSON.stringify(a.compat) !== JSON.stringify(b.compat) ||
      JSON.stringify(a.thinkingLevelMap) !== JSON.stringify(b.thinkingLevelMap)
    ) {
      return false;
    }
  }

  return true;
}

/** Accepts nonnegative epoch-millisecond timestamps no later than now and less than ttl old. */
function isRecent(timestamp: number | undefined, now: number, ttl: number): boolean {
  return (
    timestamp !== undefined &&
    Number.isFinite(timestamp) &&
    timestamp >= 0 &&
    timestamp <= now &&
    now - timestamp < ttl
  );
}

/**
 * Registers the FPT AI Factory provider on an extension API.
 *
 * @param pi - Extension API supplied by Pi
 * @param dependencies - Optional runtime dependencies for discovery
 */
export function registerFptAi(pi: ExtensionAPI, dependencies: FptAiDependencies = {}): void {
  pi.registerProvider(createFptProvider(dependencies));
}

/**
 * Pi extension entry point. Registers the `fpt` provider.
 *
 * @param pi - Extension API supplied by Pi
 */
export default function piFptAi(pi: ExtensionAPI): void {
  registerFptAi(pi);
}
