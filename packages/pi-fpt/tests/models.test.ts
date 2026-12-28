import { getSupportedThinkingLevels, type AnyModel, type Model } from "@earendil-works/pi-ai";
import { getBuiltinModel } from "@earendil-works/pi-ai/providers/all";
import { describe, expect, it } from "vite-plus/test";

import {
  DEFAULT_BASE_URL,
  FPT_COMPAT,
  PROVIDER_ID,
  discoverModels,
  initialModels,
  modelsFromStored,
  stripTrailingSlashes,
} from "../src/models";

interface FetchCall {
  url: string;
  headers: Headers;
  signal: AbortSignal | null | undefined;
}

function jsonResponse(body: string, status = 200, headers: Record<string, string> = {}): Response {
  return new Response(body, {
    status,
    headers: { "content-type": "application/json", ...headers },
  });
}

function createFetcher(handler: (call: FetchCall) => Response | Promise<Response>) {
  const calls: FetchCall[] = [];

  const fetcher: typeof fetch = async (input, init) => {
    const call: FetchCall = {
      url: input instanceof Request ? input.url : input.toString(),
      headers: new Headers(init?.headers),
      signal: init?.signal,
    };

    calls.push(call);

    return handler(call);
  };

  return { fetcher, calls };
}

function discoveryOptions(
  fetcher: typeof fetch,
  overrides: Partial<Parameters<typeof discoverModels>[0]> = {},
): Parameters<typeof discoverModels>[0] {
  return {
    baseUrl: DEFAULT_BASE_URL,
    apiKey: "test-key",
    signal: new AbortController().signal,
    fetcher,
    timeoutMs: 5_000,
    ...overrides,
  };
}

const chatEntry = {
  id: "vendor:chat-model",
  name: "Vendor Chat",
  canonical_slug: "vendor/chat-model",
  architecture: {
    input_modalities: ["image", "text"],
    output_modalities: ["text"],
  },
  context_length: 200_000,
  top_provider: { max_completion_tokens: 16_384 },
  pricing: { prompt: "0.00000028", completion: "0.00000120" },
  supported_parameters: ["temperature", "max_tokens", "tools", "stream"],
};

describe("initial models", () => {
  it("provides a bundled chat catalog with FPT compatibility flags", () => {
    const models = initialModels();
    const ids = models.map((model) => model.id);

    expect(models).not.toBe(initialModels());
    expect(ids).toContain("DeepSeek-V4.1-Flash");
    expect(ids).toContain("Alibaba:Qwen3.8-Max");
    expect(ids).toContain("gpt-oss-120b");
    expect(ids).not.toContain("Vietnamese_Embedding");
    expect(ids).not.toContain("FPT.TTS-pro");
    expect(ids).not.toContain("Quyet-1.0-Large");
    expect(new Set(ids).size).toBe(ids.length);

    for (const model of models) {
      expect(model.provider).toBe(PROVIDER_ID);
      expect(model.api).toBe("openai-completions");
      expect(model.baseUrl).toBe(DEFAULT_BASE_URL);
      expect(model.cost.input).toBeGreaterThanOrEqual(0);
      expect(model.cost.output).toBeGreaterThanOrEqual(0);
      expect(model.contextWindow).toBeGreaterThan(0);
      expect(model.maxTokens).toBeGreaterThan(0);
      expect(model.compat).toMatchObject(FPT_COMPAT);
    }
  });

  it("uses the supplied endpoint and strips trailing slashes", () => {
    const models = initialModels("https://gateway.example/v1/");

    expect(models[0]?.baseUrl).toBe("https://gateway.example/v1/");
    expect(stripTrailingSlashes("https://gateway.example/v1///")).toBe(
      "https://gateway.example/v1",
    );
    expect(stripTrailingSlashes("")).toBe("");
  });
});

describe("live model discovery", () => {
  it("converts chat entries, pricing, inputs, and limits from the gateway response", async () => {
    const { fetcher, calls } = createFetcher(() =>
      jsonResponse(
        JSON.stringify({
          data: [
            chatEntry,
            {
              ...chatEntry,
              id: "reasoning-model",
              name: "Reasoning Model",
              architecture: { input_modalities: ["text"], output_modalities: ["text"] },
              context_length: 128_000,
              top_provider: { max_completion_tokens: 32_000 },
              pricing: { prompt: 0.000001, completion: "0.000002" },
              supported_parameters: ["reasoning_effort", "tools"],
            },
          ],
        }),
        200,
        { "last-modified": "Wed, 21 Oct 2026 07:28:00 GMT" },
      ),
    );

    const outcome = await discoverModels(discoveryOptions(fetcher));

    expect(calls).toHaveLength(1);
    expect(calls[0]?.url).toBe(`${DEFAULT_BASE_URL}/models`);
    expect(calls[0]?.headers.get("accept")).toBe("application/json");
    expect(calls[0]?.headers.get("authorization")).toBe("Bearer test-key");
    expect(outcome.status).toBe("ok");
    expect(outcome.lastModified).toBe(Date.parse("Wed, 21 Oct 2026 07:28:00 GMT"));
    expect(outcome.models).toEqual([
      {
        id: "vendor:chat-model",
        name: "Vendor Chat",
        provider: PROVIDER_ID,
        api: "openai-completions",
        baseUrl: DEFAULT_BASE_URL,
        input: ["text", "image"],
        cost: { input: 0.28, output: 1.2, cacheRead: 0, cacheWrite: 0 },
        contextWindow: 200_000,
        maxTokens: 16_384,
        reasoning: true,
        compat: { ...FPT_COMPAT, thinkingFormat: "openai", supportsReasoningEffort: true },
      },
      {
        id: "reasoning-model",
        name: "Reasoning Model",
        provider: PROVIDER_ID,
        api: "openai-completions",
        baseUrl: DEFAULT_BASE_URL,
        input: ["text"],
        cost: { input: 1, output: 2, cacheRead: 0, cacheWrite: 0 },
        contextWindow: 128_000,
        maxTokens: 32_000,
        reasoning: true,
        compat: { ...FPT_COMPAT, thinkingFormat: "openai", supportsReasoningEffort: true },
      },
    ]);
  });

  it("prefers the upstream Pi model without replacing FPT catalog data", async () => {
    const native = getBuiltinModel("zai", "glm-5.3");
    const { fetcher } = createFetcher(() =>
      Response.json({
        data: [
          { ...chatEntry, id: "GLM-5.3", canonical_slug: "z-ai/glm-5.3" },
          { ...chatEntry, id: "Azure:gpt-4.1-nano", canonical_slug: "open-ai/gpt-4.1-nano-resell" },
        ],
      }),
    );
    const outcome = await discoverModels(discoveryOptions(fetcher));
    const [glm, nano] = outcome.models ?? [];

    expect(glm).toMatchObject({
      provider: PROVIDER_ID,
      baseUrl: DEFAULT_BASE_URL,
      contextWindow: chatEntry.context_length,
      reasoning: true,
      thinkingLevelMap: native.thinkingLevelMap,
      compat: FPT_COMPAT,
    });
    expect(glm?.thinkingLevelMap).not.toBe(native.thinkingLevelMap);
    expect(nano?.reasoning).toBe(false);
  });

  it("leaves unmatched thinking levels to Pi and honors explicit non-reasoning metadata", async () => {
    const { fetcher } = createFetcher(() =>
      Response.json({
        data: [chatEntry, { ...chatEntry, id: "vendor:no-reasoning", reasoning: false }],
      }),
    );
    const outcome = await discoverModels(discoveryOptions(fetcher));
    const [unknown, nonReasoning] = outcome.models ?? [];
    if (!unknown || !nonReasoning) throw new Error("missing test models");

    expect(unknown.thinkingLevelMap).toBeUndefined();
    expect(getSupportedThinkingLevels(unknown)).toContain("medium");
    expect(getSupportedThinkingLevels(nonReasoning)).toEqual(["off"]);
  });

  it("omits embeddings, rerankers, speech, and decision models", async () => {
    const nonChatEntries = [
      {
        ...chatEntry,
        id: "vendor:embedding",
        top_provider: { max_completion_tokens: 1024 },
        pricing: { prompt: "0", completion: "0" },
        supported_parameters: ["temperature", "stream"],
      },
      {
        ...chatEntry,
        id: "bge-reranker-v2-m3",
        pricing: { prompt: "0", completion: "0" },
      },
      {
        ...chatEntry,
        id: "FPT.TTS-pro",
        top_provider: { max_completion_tokens: 0 },
        pricing: { prompt: "0", completion: "0" },
      },
      {
        ...chatEntry,
        id: "Nemotron-Decision-8B",
        top_provider: { max_completion_tokens: 1 },
        pricing: { prompt: "0", completion: "0" },
      },
      {
        ...chatEntry,
        id: "image-only-output",
        architecture: { input_modalities: ["text"], output_modalities: ["image"] },
      },
    ];
    const { fetcher } = createFetcher(() => jsonResponse(JSON.stringify({ data: nonChatEntries })));

    const outcome = await discoverModels(discoveryOptions(fetcher));

    expect(outcome.status).toBe("no-chat-models");
    expect(outcome.models).toBeUndefined();
  });

  it("keeps free chat models only when they expose tool calling", async () => {
    const { fetcher } = createFetcher(() =>
      jsonResponse(
        JSON.stringify({
          data: [
            {
              ...chatEntry,
              id: "free-with-tools",
              pricing: { prompt: "0", completion: "0" },
              supported_parameters: ["tools", "stream"],
            },
            {
              ...chatEntry,
              id: "free-without-tools",
              pricing: { prompt: "0", completion: "0" },
              supported_parameters: ["temperature", "stream"],
            },
          ],
        }),
      ),
    );

    const outcome = await discoverModels(discoveryOptions(fetcher));

    expect(outcome.status).toBe("ok");
    expect(outcome.models?.map((model) => model.id)).toEqual(["free-with-tools"]);
  });

  it("deduplicates ids and skips malformed entries when valid entries exist", async () => {
    const { fetcher } = createFetcher(() =>
      jsonResponse(
        JSON.stringify({
          data: [
            null,
            { id: 42 },
            { id: "missing-fields" },
            chatEntry,
            { ...chatEntry, name: "Duplicate" },
          ],
        }),
      ),
    );

    const outcome = await discoverModels(discoveryOptions(fetcher));

    expect(outcome.status).toBe("ok");
    expect(outcome.models).toHaveLength(1);
    expect(outcome.models?.[0]?.name).toBe("Vendor Chat");
  });

  it("omits authorization when no key is available", async () => {
    const { fetcher, calls } = createFetcher(() => jsonResponse(JSON.stringify({ data: [] })));

    await discoverModels(discoveryOptions(fetcher, { apiKey: undefined }));

    expect(calls[0]?.headers.has("authorization")).toBe(false);
  });

  it.each([
    ["empty data", { data: [] }, "empty"],
    ["missing data", {}, "invalid-response"],
    ["non-array data", { data: "models" }, "invalid-response"],
    ["unrecognized entries", { data: [{ foo: "bar" }] }, "invalid-response"],
  ] as const)("classifies %s without accepting a catalog", async (_, body, status) => {
    const { fetcher } = createFetcher(() => jsonResponse(JSON.stringify(body)));

    const outcome = await discoverModels(discoveryOptions(fetcher));

    expect(outcome.status).toBe(status);
    expect(outcome.models).toBeUndefined();
  });

  it("reports HTTP failures with their status and no response body", async () => {
    const { fetcher } = createFetcher(
      () => new Response(JSON.stringify({ message: "secret upstream detail" }), { status: 429 }),
    );

    const outcome = await discoverModels(discoveryOptions(fetcher));

    expect(outcome.status).toBe("http-error");
    expect(outcome.httpStatus).toBe(429);
    expect(JSON.stringify(outcome)).not.toContain("secret upstream detail");
  });

  it("classifies invalid JSON and network failures", async () => {
    const invalidJson = createFetcher(() => jsonResponse("{not-json"));
    const network = createFetcher(() => {
      throw new Error("unavailable");
    });

    expect((await discoverModels(discoveryOptions(invalidJson.fetcher))).status).toBe(
      "invalid-response",
    );
    expect((await discoverModels(discoveryOptions(network.fetcher))).status).toBe("network-error");
  });

  it("classifies pre-aborted callers and discovery deadlines", async () => {
    const controller = new AbortController();
    controller.abort();
    const aborted = createFetcher(() => jsonResponse(JSON.stringify({ data: [] })));
    const waitingFetcher: typeof fetch = (_input, init) =>
      new Promise((_resolve, reject) => {
        init?.signal?.addEventListener(
          "abort",
          () => reject(init.signal?.reason ?? new Error("aborted")),
          { once: true },
        );
      });

    expect(
      (await discoverModels(discoveryOptions(aborted.fetcher, { signal: controller.signal })))
        .status,
    ).toBe("aborted");
    expect(aborted.calls).toHaveLength(0);

    const timedOut = await discoverModels(discoveryOptions(waitingFetcher, { timeoutMs: 5 }));

    expect(timedOut.status).toBe("timeout");
  });

  it("uses zero when Last-Modified is missing or invalid", async () => {
    const missing = createFetcher(() => jsonResponse(JSON.stringify({ data: [chatEntry] })));
    const invalid = createFetcher(() =>
      jsonResponse(JSON.stringify({ data: [chatEntry] }), 200, {
        "last-modified": "not a timestamp",
      }),
    );

    expect((await discoverModels(discoveryOptions(missing.fetcher))).lastModified).toBe(0);
    expect((await discoverModels(discoveryOptions(invalid.fetcher))).lastModified).toBe(0);
  });
});

describe("stored model restoration", () => {
  const baseUrl = "https://proxy.example/v1";
  const valid = initialModels(baseUrl)[0] as Model<"openai-completions">;

  it("restores valid provider chat models for the normalized endpoint", () => {
    const restored = modelsFromStored(
      [
        valid,
        { ...valid, provider: "other" } as AnyModel,
        { ...valid, api: "openai-responses" } as unknown as AnyModel,
        { ...valid, baseUrl: "https://other.example/v1" },
      ],
      PROVIDER_ID,
      baseUrl,
    );

    expect(restored).toEqual([valid]);
    expect(modelsFromStored([{ ...valid, baseUrl: `${baseUrl}/` }], PROVIDER_ID, baseUrl)).toEqual([
      valid,
    ]);
  });

  it("drops stored entries with invalid limits, costs, inputs, or missing fields", () => {
    const malformed = [
      { ...valid, contextWindow: 0 },
      { ...valid, maxTokens: Number.NaN },
      { ...valid, input: [] },
      { ...valid, input: ["audio"] },
      { ...valid, cost: { ...valid.cost, input: -1 } },
      { ...valid, cost: undefined },
      { ...valid, reasoning: "yes" },
      { ...valid, id: "" },
      { ...valid, name: undefined },
    ] as unknown as AnyModel[];

    expect(modelsFromStored(malformed, PROVIDER_ID, baseUrl)).toEqual([]);
    expect(modelsFromStored(undefined, PROVIDER_ID, baseUrl)).toEqual([]);
  });
});
