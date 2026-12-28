import type {
  AuthContext,
  Model,
  ModelsPublication,
  ModelsStoreEntry,
  Provider,
  RefreshModelsContext,
} from "@earendil-works/pi-ai";
import type { ExtensionAPI } from "@earendil-works/pi-coding-agent";
import { describe, expect, it } from "vite-plus/test";

import piFptAi, { createFptProvider, registerFptAi } from "../src/index";
import {
  DEFAULT_BASE_URL,
  FPT_COMPAT,
  PROVIDER_ID,
  PROVIDER_NAME,
  initialModels,
} from "../src/models";

const TTL = 4 * 60 * 60 * 1000;

const storedModel: Model<"openai-completions"> = {
  id: "cached-model",
  name: "Cached Model",
  provider: PROVIDER_ID,
  api: "openai-completions",
  baseUrl: DEFAULT_BASE_URL,
  input: ["text"],
  cost: { input: 0.5, output: 1.5, cacheRead: 0, cacheWrite: 0 },
  contextWindow: 128_000,
  maxTokens: 8192,
  reasoning: false,
  compat: FPT_COMPAT,
};

function remoteEntry(id: string) {
  return {
    id,
    name: `Remote ${id}`,
    architecture: { input_modalities: ["text", "image"], output_modalities: ["text"] },
    context_length: 200_000,
    top_provider: { max_completion_tokens: 16_000 },
    pricing: { prompt: "0.0000005", completion: "0.000002" },
    supported_parameters: ["temperature", "max_tokens", "tools", "stream"],
  };
}

function jsonResponse(body: string, status = 200, headers: Record<string, string> = {}): Response {
  return new Response(body, {
    status,
    headers: { "content-type": "application/json", ...headers },
  });
}

interface FetchCall {
  url: string;
  headers: Headers;
}

function requestUrl(input: Parameters<typeof fetch>[0]): string {
  if (typeof input === "string") return input;
  if (input instanceof URL) return input.href;

  return input.url;
}

function catalogFetcher(
  calls: FetchCall[],
  options: { models?: string[]; lastModified?: string; status?: number } = {},
): typeof fetch {
  const models = options.models ?? ["remote-chat"];

  return async (input, init) => {
    const url = requestUrl(input);

    calls.push({ url, headers: new Headers(init?.headers) });

    if (options.status && options.status !== 200) {
      return new Response("upstream failure", { status: options.status });
    }

    return jsonResponse(
      JSON.stringify({ data: models.map(remoteEntry) }),
      200,
      options.lastModified ? { "last-modified": options.lastModified } : {},
    );
  };
}

interface FakePiState {
  provider?: Provider<"openai-completions">;
}

function createFakePi(): { pi: ExtensionAPI; state: FakePiState } {
  const state: FakePiState = {};

  const proxy = new Proxy(
    {},
    {
      get(_target, property) {
        if (property === "registerProvider") {
          return (provider: Provider): void => {
            state.provider = provider as Provider<"openai-completions">;
          };
        }

        return undefined;
      },
    },
  );

  // SAFETY: the proxy supplies the ExtensionAPI member used by this extension.
  return { pi: proxy as ExtensionAPI, state };
}

interface RefreshHarness {
  context: RefreshModelsContext;
  publications: ModelsPublication[];
}

function refreshContext(options: {
  allowNetwork: boolean;
  stored?: ModelsStoreEntry;
  baseUrl?: string;
  force?: boolean;
  signal?: AbortSignal;
  credential?: RefreshModelsContext["credential"];
}): RefreshHarness {
  const publications: ModelsPublication[] = [];

  const context: RefreshModelsContext = {
    allowNetwork: options.allowNetwork,
    signal: options.signal ?? new AbortController().signal,
    publish: async (publication) => {
      publications.push(publication);
      publication.update?.();

      return true;
    },
  };

  if (options.stored) context.stored = options.stored;
  if (options.baseUrl) context.baseUrl = options.baseUrl;
  if (options.force !== undefined) context.force = options.force;
  if (options.credential) context.credential = options.credential;

  return { context, publications };
}

async function runRefresh(
  provider: Provider<"openai-completions">,
  harness: RefreshHarness,
): Promise<void> {
  if (!provider.refreshModels) throw new Error("missing refreshModels");

  await provider.refreshModels({ ...harness.context, allowNetwork: false, force: undefined });

  if (harness.context.allowNetwork) await provider.refreshModels(harness.context);
}

describe("provider registration and authentication", () => {
  it("registers the native FPT provider with API-key auth and bundled models", async () => {
    const { pi, state } = createFakePi();

    piFptAi(pi);

    const provider = state.provider;

    if (!provider) throw new Error("missing provider");

    expect(provider.id).toBe(PROVIDER_ID);
    expect(provider.name).toBe(PROVIDER_NAME);
    expect(provider.baseUrl).toBe(DEFAULT_BASE_URL);
    expect(provider.getModels().map((model) => model.id)).toEqual(
      initialModels().map((model) => model.id),
    );
    expect(Object.keys(provider)).toEqual(
      expect.arrayContaining(["stream", "streamSimple", "refreshModels"]),
    );

    const apiKeyAuth = provider.auth.apiKey;

    if (!apiKeyAuth) throw new Error("missing API-key auth");

    const envContext: AuthContext = {
      env: async (name) => (name === "FPT_API_KEY" ? "env-key" : undefined),
      fileExists: async () => false,
    };
    const signal = new AbortController().signal;
    const fromEnv = await apiKeyAuth.resolve({ ctx: envContext, signal });

    expect(fromEnv?.auth.apiKey).toBe("env-key");
    expect(fromEnv?.source).toBe("FPT_API_KEY");

    const fromStored = await apiKeyAuth.resolve({
      ctx: envContext,
      credential: { type: "api_key", key: "stored-key" },
      signal,
    });

    expect(fromStored?.auth.apiKey).toBe("stored-key");
    expect(fromStored?.source).toBe("stored credential");

    const missing = await apiKeyAuth.resolve({
      ctx: { ...envContext, env: async () => undefined },
      signal,
    });

    expect(missing).toBeUndefined();
  });

  it("exposes the injectable registration helper", () => {
    const { pi, state } = createFakePi();
    const provider = createFptProvider({
      fetcher: catalogFetcher([]),
      now: () => 123,
      timeoutMs: 100,
    });

    registerFptAi(pi, {
      fetcher: catalogFetcher([]),
      now: () => 123,
      timeoutMs: 100,
    });

    expect(state.provider?.id).toBe(provider.id);
    expect(state.provider?.getModels()).toEqual(provider.getModels());
  });
});

describe("catalog refresh", () => {
  const start = Date.UTC(2026, 9, 24);

  function clockProvider(
    fetcher: typeof fetch,
    timeoutMs = 100,
  ): { provider: Provider<"openai-completions">; setNow: (value: number) => void } {
    let now = start;
    const provider = createFptProvider({
      fetcher,
      now: () => now,
      timeoutMs,
    });

    return {
      provider,
      setNow: (value: number) => {
        now = value;
      },
    };
  }

  it("discovers models, sends the credential, and persists the catalog", async () => {
    const calls: FetchCall[] = [];
    const { provider } = clockProvider(
      catalogFetcher(calls, { lastModified: "Wed, 21 Oct 2026 07:28:00 GMT" }),
    );
    const harness = refreshContext({
      allowNetwork: true,
      credential: { type: "api_key", key: "secret-key" },
    });

    await runRefresh(provider, harness);

    expect(calls).toHaveLength(1);
    expect(calls[0]?.url).toBe(`${DEFAULT_BASE_URL}/models`);
    expect(calls[0]?.headers.get("authorization")).toBe("Bearer secret-key");
    expect(provider.getModels()).toEqual([
      {
        id: "remote-chat",
        name: "Remote remote-chat",
        provider: PROVIDER_ID,
        api: "openai-completions",
        baseUrl: DEFAULT_BASE_URL,
        input: ["text", "image"],
        cost: { input: 0.5, output: 2, cacheRead: 0, cacheWrite: 0 },
        contextWindow: 200_000,
        maxTokens: 16_000,
        reasoning: true,
        compat: { ...FPT_COMPAT, thinkingFormat: "openai", supportsReasoningEffort: true },
      },
    ]);
    expect(harness.publications).toHaveLength(1);
    expect(harness.publications[0]?.persist).toEqual({
      models: provider.getModels(),
      checkedAt: start,
      lastModified: Date.parse("Wed, 21 Oct 2026 07:28:00 GMT"),
    });
  });

  it("uses the effective endpoint override for discovery and persisted models", async () => {
    const calls: FetchCall[] = [];
    const { provider } = clockProvider(catalogFetcher(calls));
    const harness = refreshContext({
      allowNetwork: true,
      baseUrl: "https://proxy.example/v1/",
    });

    await runRefresh(provider, harness);

    expect(calls.map((call) => call.url)).toEqual(["https://proxy.example/v1/models"]);
    expect(provider.getModels()[0]?.baseUrl).toBe("https://proxy.example/v1");
    expect(harness.publications.at(-1)?.persist?.models[0]?.baseUrl).toBe(
      "https://proxy.example/v1",
    );
  });

  it("restores stored models offline without touching the network", async () => {
    const fetcher: typeof fetch = () => {
      throw new Error("unexpected network access");
    };
    const provider = createFptProvider({ fetcher, now: () => start });
    const harness = refreshContext({
      allowNetwork: false,
      stored: { models: [storedModel], checkedAt: start - TTL, lastModified: 123 },
    });

    await runRefresh(provider, harness);

    expect(provider.getModels()).toEqual([storedModel]);
  });

  it("falls back to bundled models offline when no stored catalog matches", async () => {
    const calls: FetchCall[] = [];
    const provider = createFptProvider({
      fetcher: catalogFetcher(calls),
      now: () => start,
    });
    const harness = refreshContext({
      allowNetwork: false,
      stored: {
        models: [{ ...storedModel, baseUrl: "https://other.example/v1" }],
        checkedAt: start,
        lastModified: 0,
      },
    });

    await runRefresh(provider, harness);

    expect(calls).toHaveLength(0);
    expect(provider.getModels().map((model) => model.id)).toEqual(
      initialModels().map((model) => model.id),
    );
  });

  it("keeps the cached catalog on transport and parsing failures without advancing freshness", async () => {
    const calls: FetchCall[] = [];
    let mode: "throw" | "invalid" = "throw";
    const fetcher: typeof fetch = async (input, init) => {
      calls.push({
        url: requestUrl(input),
        headers: new Headers(init?.headers),
      });

      if (mode === "throw") throw new Error("unavailable");

      return jsonResponse("{not-json");
    };
    const { provider } = clockProvider(fetcher);
    const harness = refreshContext({
      allowNetwork: true,
      stored: { models: [storedModel], checkedAt: start - TTL, lastModified: 0 },
    });

    await runRefresh(provider, harness);
    expect(provider.getModels()).toEqual([storedModel]);
    expect(harness.publications.filter((entry) => entry.persist)).toHaveLength(0);

    mode = "invalid";
    await runRefresh(provider, harness);
    expect(provider.getModels()).toEqual([storedModel]);
    expect(calls).toHaveLength(2);
    expect(harness.publications.filter((entry) => entry.persist)).toHaveLength(0);
  });

  it("preserves an existing catalog on HTTP failure and advances the check time", async () => {
    const calls: FetchCall[] = [];
    let failing = false;
    const fetcher: typeof fetch = async (input, init) => {
      calls.push({
        url: requestUrl(input),
        headers: new Headers(init?.headers),
      });

      if (failing) return new Response("unavailable", { status: 503 });

      return jsonResponse(JSON.stringify({ data: [remoteEntry("remote-chat")] }), 200, {
        "last-modified": "Wed, 21 Oct 2026 07:28:00 GMT",
      });
    };
    let now = start;
    const provider = createFptProvider({ fetcher, now: () => now, timeoutMs: 100 });
    const first = refreshContext({ allowNetwork: true });

    await runRefresh(provider, first);
    const persisted = first.publications[0]?.persist;

    if (!persisted) throw new Error("missing persisted catalog");

    now = start + 1000;
    failing = true;
    const second = refreshContext({
      allowNetwork: true,
      stored: persisted,
      force: true,
    });

    await expect(runRefresh(provider, second)).rejects.toThrow("HTTP 503");
    expect(calls).toHaveLength(2);
    expect(second.publications.find((entry) => entry.persist)?.persist).toEqual({
      ...persisted,
      checkedAt: now,
    });
    expect(provider.getModels().map((model) => model.id)).toEqual(["remote-chat"]);

    now += 1000;
    const third = refreshContext({ allowNetwork: true, stored: persisted });
    await runRefresh(provider, third);
    expect(calls).toHaveLength(2);
    expect(provider.getModels().map((model) => model.id)).toEqual(["remote-chat"]);
  });

  it("keeps initial HTTP failures without Last-Modified immediately retryable", async () => {
    const calls: FetchCall[] = [];
    const fetcher = catalogFetcher(calls, { status: 503 });
    const provider = createFptProvider({ fetcher, now: () => start });
    const first = refreshContext({ allowNetwork: true });

    await expect(runRefresh(provider, first)).rejects.toThrow("HTTP 503");
    expect(first.publications.find((entry) => entry.persist)?.persist).toEqual({
      models: [],
      checkedAt: start,
    });

    const second = refreshContext({ allowNetwork: true });
    await expect(runRefresh(provider, second)).rejects.toThrow("HTTP 503");
    expect(calls).toHaveLength(2);
  });

  it("uses fresh persisted snapshots for four hours, then refreshes", async () => {
    const calls: FetchCall[] = [];
    const { provider, setNow } = clockProvider(catalogFetcher(calls));
    const first = refreshContext({ allowNetwork: true });

    await runRefresh(provider, first);
    const persisted = first.publications[0]?.persist;
    if (!persisted) throw new Error("missing persisted catalog");

    setNow(start + TTL - 1);
    const fresh = refreshContext({ allowNetwork: true, stored: persisted });
    await runRefresh(provider, fresh);
    expect(calls).toHaveLength(1);
    expect(fresh.publications.filter((entry) => entry.persist)).toHaveLength(0);
    expect(provider.getModels().map((model) => model.id)).toEqual(["remote-chat"]);

    setNow(start + TTL);
    const expired = refreshContext({ allowNetwork: true, stored: persisted });
    await runRefresh(provider, expired);
    expect(calls).toHaveLength(2);
    expect(expired.publications.find((entry) => entry.persist)?.persist?.checkedAt).toBe(
      start + TTL,
    );
  });

  it.each([
    ["missing checkedAt", { checkedAt: undefined }],
    ["NaN checkedAt", { checkedAt: Number.NaN }],
    ["future checkedAt", { checkedAt: start + 1 }],
    ["expired checkedAt", { checkedAt: start - TTL }],
    ["missing Last-Modified", { lastModified: undefined }],
    ["empty stored models", { models: [] }],
    ["other provider", { models: [{ ...storedModel, provider: "other" }] }],
  ] as const)("refreshes a stored snapshot with %s", async (_, overrides) => {
    const calls: FetchCall[] = [];
    const provider = createFptProvider({
      fetcher: catalogFetcher(calls),
      now: () => start,
    });
    const harness = refreshContext({
      allowNetwork: true,
      stored: { models: [storedModel], checkedAt: start, lastModified: 0, ...overrides },
    });

    await runRefresh(provider, harness);

    expect(calls.length).toBeGreaterThanOrEqual(1);
  });

  it("scopes cached and persisted snapshots to the normalized endpoint", async () => {
    const calls: FetchCall[] = [];
    const { provider, setNow } = clockProvider(catalogFetcher(calls));
    const first = refreshContext({
      allowNetwork: true,
      baseUrl: "https://proxy.example/v1",
    });

    await runRefresh(provider, first);
    expect(calls.map((call) => call.url)).toEqual(["https://proxy.example/v1/models"]);

    setNow(start + 1);
    const sameEndpoint = refreshContext({
      allowNetwork: true,
      baseUrl: "https://proxy.example/v1///",
      stored: first.publications[0]?.persist ?? undefined,
    });
    await runRefresh(provider, sameEndpoint);
    expect(calls).toHaveLength(1);

    const otherEndpoint = refreshContext({
      allowNetwork: true,
      baseUrl: "https://other.example/v1",
    });
    await runRefresh(provider, otherEndpoint);
    expect(calls.map((call) => call.url)).toContain("https://other.example/v1/models");
    expect(calls).toHaveLength(2);
  });

  it("retries after a timeout and never publishes on timeout", async () => {
    const calls: FetchCall[] = [];
    let timedOut = false;
    const fetcher: typeof fetch = (input, init) => {
      calls.push({
        url: requestUrl(input),
        headers: new Headers(init?.headers),
      });

      if (timedOut) return Promise.resolve(jsonResponse(JSON.stringify({ data: [] })));

      return new Promise((_resolve, reject) => {
        init?.signal?.addEventListener(
          "abort",
          () => reject(init.signal?.reason ?? new Error("aborted")),
          { once: true },
        );
      });
    };
    const provider = createFptProvider({ fetcher, now: () => start, timeoutMs: 5 });
    const harness = refreshContext({ allowNetwork: true });

    await runRefresh(provider, harness);
    expect(calls).toHaveLength(1);
    expect(harness.publications.filter((entry) => entry.persist)).toHaveLength(0);

    timedOut = true;
    await runRefresh(provider, harness);
    expect(calls).toHaveLength(2);
  });

  it("never lets force override offline or aborted mode", async () => {
    for (const mode of ["offline", "aborted"] as const) {
      const calls: FetchCall[] = [];
      const provider = createFptProvider({
        fetcher: catalogFetcher(calls),
        now: () => start,
      });
      const controller = new AbortController();
      if (mode === "aborted") controller.abort();
      const harness = refreshContext({
        allowNetwork: mode !== "offline",
        force: true,
        signal: controller.signal,
      });

      await runRefresh(provider, harness);
      expect(calls).toHaveLength(0);
    }
  });

  it("keeps discovery in memory when persistence throws and does not cache a refused publication", async () => {
    const calls: FetchCall[] = [];
    const { provider, setNow } = clockProvider(catalogFetcher(calls));
    const failing = refreshContext({ allowNetwork: true });
    let attempts = 0;

    failing.context.publish = async (publication) => {
      attempts += 1;
      failing.publications.push(publication);
      if (attempts === 1) throw new Error("storage unavailable");

      publication.update?.();

      return true;
    };

    await runRefresh(provider, failing);
    expect(attempts).toBe(2);
    expect(provider.getModels().map((model) => model.id)).toEqual(["remote-chat"]);

    setNow(start + TTL - 1);
    const cached = refreshContext({ allowNetwork: true });
    await runRefresh(provider, cached);
    expect(calls).toHaveLength(1);
    expect(provider.getModels().map((model) => model.id)).toEqual(["remote-chat"]);

    const refusedCalls: FetchCall[] = [];
    const refusedProvider = createFptProvider({
      fetcher: catalogFetcher(refusedCalls),
      now: () => start,
    });
    const refused = refreshContext({ allowNetwork: true });
    refused.context.publish = async (publication) => {
      refused.publications.push(publication);

      return false;
    };

    await runRefresh(refusedProvider, refused);
    expect(refusedProvider.getModels().map((model) => model.id)).toEqual(
      initialModels().map((model) => model.id),
    );

    await runRefresh(refusedProvider, refreshContext({ allowNetwork: true }));
    expect(refusedCalls).toHaveLength(2);
  });
});
