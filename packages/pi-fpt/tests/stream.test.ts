import { normalizeContext } from "@earendil-works/pi-ai/compat";
import { describe, expect, it } from "vite-plus/test";

import { createFptProvider } from "../src/index";
import { DEFAULT_BASE_URL, discoverModels, initialModels } from "../src/models";

interface CapturedRequest {
  url: string;
  headers: Headers;
  body: unknown;
}

function requestUrl(input: Parameters<typeof fetch>[0]): string {
  if (typeof input === "string") return input;
  if (input instanceof URL) return input.href;

  return input.url;
}

function sseStream(modelId: string): string {
  const chunks = [
    {
      id: "chatcmpl-test",
      object: "chat.completion.chunk",
      created: 1,
      model: modelId,
      choices: [
        {
          index: 0,
          delta: { role: "assistant", content: "Hello" },
          finish_reason: null,
        },
      ],
    },
    {
      id: "chatcmpl-test",
      object: "chat.completion.chunk",
      created: 1,
      model: modelId,
      choices: [{ index: 0, delta: {}, finish_reason: "stop" }],
      usage: { prompt_tokens: 1000, completion_tokens: 500, total_tokens: 1500 },
    },
  ];

  return `${chunks.map((chunk) => `data: ${JSON.stringify(chunk)}\n\n`).join("")}data: [DONE]\n\n`;
}

describe("streaming through Pi's OpenAI completions implementation", () => {
  it("sends FPT-compatible request fields and returns normalized text and usage", async () => {
    const requests: CapturedRequest[] = [];
    const model = initialModels().find((entry) => entry.id === "DeepSeek-V4.1-Flash");

    if (!model) throw new Error("missing test model");

    const fetcher: typeof fetch = async (input, init) => {
      const request = input instanceof Request ? input : undefined;
      let bodyText = "";

      if (typeof init?.body === "string") bodyText = init.body;
      else if (init?.body instanceof Uint8Array) bodyText = new TextDecoder().decode(init.body);
      else if (request) bodyText = await request.clone().text();

      requests.push({
        url: requestUrl(input),
        headers: new Headers(request?.headers ?? init?.headers),
        body: JSON.parse(bodyText) as unknown,
      });

      return new Response(sseStream(model.id), {
        status: 200,
        headers: { "content-type": "text/event-stream" },
      });
    };
    const provider = createFptProvider();
    const context = normalizeContext({
      systemPrompt: "You are helpful.",
      messages: [{ role: "user", content: "Hello", timestamp: 0 }],
    });
    const result = await provider
      .streamSimple(model, context, {
        apiKey: "test-key",
        maxTokens: 256,
        maxRetries: 0,
        fetch: fetcher,
      })
      .result();

    expect(requests).toHaveLength(1);
    expect(requests[0]?.url).toBe(`${DEFAULT_BASE_URL}/chat/completions`);
    expect(requests[0]?.headers.get("authorization")).toBe("Bearer test-key");
    expect(requests[0]?.body).toMatchObject({
      model: model.id,
      stream: true,
      max_tokens: 256,
    });
    expect(requests[0]?.body).not.toHaveProperty("max_completion_tokens");
    expect(requests[0]?.body).not.toHaveProperty("store");
    expect(requests[0]?.body).toMatchObject({
      messages: [
        { role: "system", content: "You are helpful." },
        { role: "user", content: "Hello" },
      ],
    });

    expect(result.role).toBe("assistant");
    expect(result.stopReason).toBe("stop");
    expect(result.errorMessage).toBeUndefined();
    expect(result.content).toEqual([{ type: "text", text: "Hello" }]);
    expect(result.usage.input).toBe(1000);
    expect(result.usage.output).toBe(500);
    expect(result.usage.totalTokens).toBe(1500);
    expect(result.usage.cost.total).toBeGreaterThan(0);
  });

  it.each([
    { id: "unlisted-chat", reasoning: "medium", expected: { reasoning_effort: "medium" } },
    { id: "unlisted-chat", reasoning: undefined, expected: {} },
    {
      id: "GLM-5.3",
      reasoning: "max",
      expected: { thinking: { type: "enabled" }, reasoning_effort: "max" },
    },
    { id: "GLM-5.3", reasoning: undefined, expected: {} },
  ] as const)(
    "uses native thinking controls for $id at $reasoning",
    async ({ id, reasoning, expected }) => {
      const outcome = await discoverModels({
        baseUrl: DEFAULT_BASE_URL,
        signal: new AbortController().signal,
        timeoutMs: 5000,
        fetcher: async () =>
          Response.json({
            data: [
              {
                id,
                canonical_slug: `z-ai/${id.toLowerCase()}`,
                context_length: 128_000,
                top_provider: { max_completion_tokens: 8192 },
                pricing: { prompt: "0.000001", completion: "0.000002" },
              },
            ],
          }),
      });
      const model = outcome.models?.[0];
      if (!model) throw new Error("missing test model");

      let body: unknown;
      const stream = createFptProvider().streamSimple(model, normalizeContext({ messages: [] }), {
        apiKey: "test-key",
        reasoning,
        onPayload: (payload) => {
          body = payload;
        },
        fetch: async () =>
          new Response(sseStream(id), {
            headers: { "content-type": "text/event-stream" },
          }),
      });

      expect((await stream.result()).stopReason).toBe("stop");
      expect(body).toMatchObject(expected);
      if (!reasoning) {
        expect(body).not.toHaveProperty("reasoning_effort");
        expect(body).not.toHaveProperty("thinking");
      }
    },
  );

  it("delegates stream() as well as streamSimple()", async () => {
    const provider = createFptProvider();
    const model = initialModels()[0];

    if (!model) throw new Error("missing test model");

    const context = normalizeContext({
      messages: [{ role: "user", content: "Hello", timestamp: 0 }],
    });
    const stream = provider.stream(model, context, {
      apiKey: "test-key",
      maxRetries: 0,
      fetch: async () =>
        new Response(sseStream(model.id), {
          status: 200,
          headers: { "content-type": "text/event-stream" },
        }),
    });
    const result = await stream.result();

    expect(result.stopReason).toBe("stop");
    expect(result.content).toEqual([{ type: "text", text: "Hello" }]);
  });
});
