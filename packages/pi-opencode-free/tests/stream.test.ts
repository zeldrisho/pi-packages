import {
  isRetryableAssistantError,
  normalizeContext,
  type Model,
  type SimpleStreamOptions,
} from "@earendil-works/pi-ai/compat";
import { describe, expect, it, vi } from "vite-plus/test";
import { isProviderRequestPayload } from "../src/request";
import { isFreeUsageLimitMessage, usageLimitMessage } from "../src/quota";
import { createFreeStream } from "../src/stream";

const model: Model<"openai-completions"> = {
  id: "test-free",
  name: "Test",
  provider: "opencode-free",
  api: "openai-completions",
  baseUrl: "https://provider.test/v1",
  input: ["text"],
  reasoning: false,
  contextWindow: 64_000,
  maxTokens: 8000,
  cost: { input: 0, output: 0, cacheRead: 0, cacheWrite: 0 },
  compat: { supportsStore: false, supportsDeveloperRole: false, maxTokensField: "max_tokens" },
};

const identity = () => ({ sessionId: "ses_ffffffffeffe0123456789ABCD", cliVersion: "2.1.4" });

const options = { apiKey: "public", maxRetries: 0 };

const summary = normalizeContext({
  systemPrompt: "Summarize without executing tools.",
  messages: [{ role: "user", content: "Summarize the conversation.", timestamp: 0 }],
});

const summaryWithTools = normalizeContext({
  systemPrompt: "Summarize.",
  messages: [{ role: "user", content: "Read the file.", timestamp: 0 }],
  tools: [
    { name: "read", description: "Read a file", parameters: { type: "object", properties: {} } },
  ],
});

function completion(): Response {
  return new Response(
    `data: ${JSON.stringify({
      id: "response-1",
      object: "chat.completion.chunk",
      created: 0,
      model: model.id,
      choices: [
        { index: 0, delta: { role: "assistant", content: "Summary." }, finish_reason: "stop" },
      ],
      usage: { prompt_tokens: 12, completion_tokens: 3, total_tokens: 15 },
    })}\n\ndata: [DONE]\n\n`,
    { headers: { "content-type": "text/event-stream" } },
  );
}

function refusal(status: number, type: string, retryAfter?: string): Response {
  const headers = new Headers({ "content-type": "application/json" });

  if (retryAfter !== undefined) headers.set("retry-after", retryAfter);

  return new Response(
    JSON.stringify({ type: "error", error: { type, message: "Provider refused this request" } }),
    { status, headers },
  );
}

async function requestPayload(input: string | URL | Request, init?: RequestInit) {
  // SAFETY: the native OpenAI implementation serializes this request as JSON.
  return (await new Request(input, init).json()) as {
    stream: boolean;
    messages: { role: string; content: string }[];
    tools: { function: { name: string } }[];
    tool_choice?: string;
    temperature?: number;
    metadata?: { preserved: boolean };
  };
}

describe("OpenCode provider stream boundary", () => {
  it("adds a compatibility declaration to a tool-free compaction request", async () => {
    const fetcher = vi.fn(async (input: string | URL | Request, init?: RequestInit) => {
      const payload = await requestPayload(input, init);
      expect(payload.stream).toBe(true);
      expect(payload.tools.map((tool) => tool.function.name)).toEqual(["read"]);
      expect(JSON.stringify(payload.messages)).toContain("Summarize without executing tools.");
      expect(JSON.stringify(payload.messages)).toContain("<env>");
      expect(payload).not.toHaveProperty("tool_choice");
      expect(new Headers(init?.headers).get("x-opencode-session")).toBe(identity().sessionId);

      return completion();
    });

    const stream = createFreeStream(fetcher, identity)(model, summary, options);
    const events = [];

    for await (const event of stream) events.push(event);
    const result = await stream.result();
    expect(result.stopReason).toBe("stop");
    expect(result.content).toMatchObject([{ type: "text", text: "Summary." }]);
    expect(result.usage).toMatchObject({ input: 12, output: 3, totalTokens: 15 });
    expect(events[0]?.type).toBe("start");
    expect(events.at(-1)?.type).toBe("done");
    expect(events.filter((event) => event.type === "done" || event.type === "error")).toHaveLength(
      1,
    );
    expect(fetcher).toHaveBeenCalledTimes(1);
  });

  it("honors the caller's replacement payload, tools, instrumentation, and fetch implementation", async () => {
    const onPayload = vi.fn<NonNullable<SimpleStreamOptions["onPayload"]>>(async (payload) => {
      if (!isProviderRequestPayload(payload)) throw new Error("invalid native payload");

      return {
        ...payload,
        stream: false,
        tool_choice: "none",
        temperature: 0.2,
        metadata: { preserved: true },
      };
    });

    const onResponse = vi.fn();
    const onProviderStreamEvent = vi.fn();

    const overrideFetch = vi.fn(async (input: string | URL | Request, init?: RequestInit) => {
      const payload = await requestPayload(input, init);
      expect(payload).toMatchObject({
        stream: true,
        temperature: 0.2,
        metadata: { preserved: true },
      });
      expect(payload).not.toHaveProperty("tool_choice");
      expect(payload.tools.map((tool) => tool.function.name)).toEqual(["bash"]);
      const headers = new Headers(init?.headers);
      expect(headers.get("x-custom")).toBe("preserved");
      expect(headers.has("x-opencode-request")).toBe(false);

      return completion();
    });

    const context = normalizeContext({
      messages: [{ role: "user", content: "Hi", timestamp: 0 }],
      tools: [
        {
          name: "bash",
          description: "Run a command",
          parameters: {
            type: "object",
            properties: { command: { type: "string" } },
            required: ["command"],
          },
        },
      ],
    });

    const native = createFreeStream(async () => {
      throw new Error("must use caller fetch");
    }, identity);

    const result = await native(model, context, {
      ...options,
      fetch: overrideFetch,
      onPayload,
      onResponse,
      onProviderStreamEvent,
      headers: { "x-custom": "preserved", "x-opencode-request": "obsolete" },
    }).result();

    expect(result.stopReason).toBe("stop");
    expect(onPayload).toHaveBeenCalledTimes(1);
    expect(onResponse).toHaveBeenCalledWith(
      expect.objectContaining({ status: 200 }),
      expect.objectContaining({ id: model.id }),
    );
    expect(onProviderStreamEvent).toHaveBeenCalledTimes(1);
  });

  it("never presents the jittered free-tier Retry-After as a reset time", async () => {
    const expected = [
      "OpenCode Free usage limit or request refusal (FreeUsageLimitError).",
      "Reset time unavailable.",
    ].join("\n");
    const retryAfters = [
      "3600",
      "4260",
      "Fri, 23 Oct 2026 13:00:00 GMT",
      undefined,
      "invalid",
    ] as const;

    for (const retryAfter of retryAfters) {
      const fetcher = vi.fn(async () => refusal(429, "FreeUsageLimitError", retryAfter));
      const native = createFreeStream(fetcher, identity);
      const result = await native(model, summary, options).result();
      const label = String(retryAfter);

      expect.soft(result.stopReason, label).toBe("error");
      expect.soft(result.errorMessage, label).toBe(expected);
      expect.soft(isRetryableAssistantError(result), label).toBe(false);
      expect.soft(fetcher, label).toHaveBeenCalledTimes(1);
      expect.soft(result.errorMessage, label).not.toMatch(/Retry-After|https:\/\//u);
    }
  });

  it("preserves unrelated failures without claiming a quota reset", async () => {
    const samples = [
      [403, "FreeTierError"],
      [429, "RateLimitError"],
      [500, "FreeUsageLimitError"],
    ] as const;

    for (const [status, type] of samples) {
      const native = createFreeStream(async () => refusal(status, type, "3600"), identity);
      const result = await native(model, summary, options).result();
      const label = `${status} ${type}`;

      expect.soft(result.stopReason, label).toBe("error");
      expect.soft(result.errorMessage, label).toContain(type);
      expect.soft(result.errorMessage, label).not.toContain("Reset time:");

      if (status === 429) expect.soft(isRetryableAssistantError(result), label).toBe(true);
    }
  });

  it("normalizes concurrent free-usage 429 errors independently", async () => {
    let calls = 0;

    const native = createFreeStream(async () => {
      calls += 1;

      return calls === 1
        ? refusal(429, "FreeUsageLimitError", "3600")
        : refusal(429, "FreeUsageLimitError");
    }, identity);

    const [first, second] = await Promise.all([
      native(model, summary, options).result(),
      native(model, summary, options).result(),
    ]);

    expect(first.errorMessage).toBe(usageLimitMessage());
    expect(second.errorMessage).toBe(usageLimitMessage());
  });

  it("forwards native tool calls unchanged", async () => {
    const native = createFreeStream(
      async () =>
        new Response(
          `data: ${JSON.stringify({
            id: "tool-response",
            object: "chat.completion.chunk",
            created: 0,
            model: model.id,
            choices: [
              {
                index: 0,
                delta: {
                  role: "assistant",
                  tool_calls: [
                    {
                      index: 0,
                      id: "call-1",
                      type: "function",
                      function: { name: "read", arguments: '{"path":"README.md"}' },
                    },
                  ],
                },
                finish_reason: "tool_calls",
              },
            ],
          })}\n\ndata: [DONE]\n\n`,
          { headers: { "content-type": "text/event-stream" } },
        ),
      identity,
    );

    const guarded = native(model, summary, options);
    const events = [];

    for await (const event of guarded) events.push(event);
    expect((await guarded.result()).errorMessage).toContain("compatibility-only tool");
    expect(events.some((event) => event.type.startsWith("toolcall_"))).toBe(false);

    const result = await native(model, summaryWithTools, options).result();
    expect(result.stopReason).toBe("toolUse");
    expect(result.content).toMatchObject([
      { type: "toolCall", name: "read", arguments: { path: "README.md" } },
    ]);
  });

  it("assembles fragmented streamed tool calls without changing their arguments", async () => {
    const frames =
      [
        { index: 0, id: "call-1", type: "function", function: { name: "read", arguments: '{"pa' } },
        { index: 0, function: { arguments: 'th":"README.md"}' } },
      ]
        .map(
          (call, index) =>
            `data: ${JSON.stringify({
              id: "tool-response",
              object: "chat.completion.chunk",
              created: 0,
              model: model.id,
              choices: [
                {
                  index: 0,
                  delta: { tool_calls: [call] },
                  finish_reason: index === 1 ? "tool_calls" : null,
                },
              ],
            })}\n\n`,
        )
        .join("") + "data: [DONE]\n\n";

    const bytes = new TextEncoder().encode(frames);

    const native = createFreeStream(
      async () =>
        new Response(
          new ReadableStream({
            start(controller) {
              for (let index = 0; index < bytes.length; index += 7) {
                controller.enqueue(bytes.slice(index, index + 7));
              }

              controller.close();
            },
          }),
          { headers: { "content-type": "text/event-stream" } },
        ),
      identity,
    );

    const result = await native(model, summaryWithTools, options).result();
    expect(result.stopReason).toBe("toolUse");
    expect(result.content).toMatchObject([
      { type: "toolCall", name: "read", arguments: { path: "README.md" } },
    ]);
  });

  it("preserves caller cancellation", async () => {
    const controller = new AbortController();
    controller.abort();

    const native = createFreeStream(async () => {
      throw new DOMException("Aborted", "AbortError");
    }, identity);

    const result = await native(model, summary, { ...options, signal: controller.signal }).result();
    expect(result.stopReason).toBe("aborted");
  });

  it("closes the stream before inference if the identity callback fails", async () => {
    const fetcher = vi.fn(async () => completion());

    const native = createFreeStream(fetcher, async () => {
      throw new Error("identity resolution failed");
    });

    const stream = native(model, summary, options);
    expect(await stream.result()).toMatchObject({
      stopReason: "error",
      errorMessage: "identity resolution failed",
    });
    expect(fetcher).not.toHaveBeenCalled();
    const events = [];

    for await (const event of stream) events.push(event);
    expect(events).toHaveLength(1);
    expect(events[0]?.type).toBe("error");
  });

  it("preserves cancellation during asynchronous version resolution", async () => {
    const controller = new AbortController();
    const fetcher = vi.fn(async () => completion());

    const native = createFreeStream(fetcher, async (signal) => {
      expect(signal).toBe(controller.signal);
      controller.abort();

      return identity();
    });

    const result = await native(model, summary, { ...options, signal: controller.signal }).result();
    expect(result.stopReason).toBe("aborted");
    expect(fetcher).not.toHaveBeenCalled();
  });

  it("closes the forwarding stream if request setup fails", async () => {
    const fetcher = vi.fn(async () => completion());
    const native = createFreeStream(fetcher, identity);

    const settings: SimpleStreamOptions = {
      ...options,
      get maxRetries(): number {
        throw new Error("invalid retry settings");
      },
    };

    const stream = native(model, summary, settings);
    expect(await stream.result()).toMatchObject({
      stopReason: "error",
      errorMessage: "invalid retry settings",
    });
    expect(fetcher).not.toHaveBeenCalled();
    const events = [];

    for await (const event of stream) events.push(event);
    expect(events).toHaveLength(1);
    expect(events[0]?.type).toBe("error");
  });

  it("does not turn malformed replacement payloads into valid requests", async () => {
    const settings: SimpleStreamOptions = {
      ...options,
      onPayload: async () => ({ model: "test-free", tools: "invalid" }),
    };

    const native = createFreeStream(async (input, init) => {
      expect(await requestPayload(input, init)).toMatchObject({ tools: "invalid" });

      return refusal(400, "BadRequestError");
    }, identity);

    expect((await native(model, summary, settings).result()).stopReason).toBe("error");
  });
});

describe("native quota error recognition", () => {
  it("recognizes the actual FreeUsageLimitError tag shapes", () => {
    const messages = [
      '429 {"type":"FreeUsageLimitError","message":"Quota reached"}',
      '429: {"error":{"type":"FreeUsageLimitError"}}',
    ];

    for (const message of messages) {
      expect.soft(isFreeUsageLimitMessage(message), message).toBe(true);
    }
  });
  it("leaves unrelated, malformed, or oversized errors unchanged", () => {
    const messages = [
      undefined,
      "",
      "429 FreeUsageLimitError",
      '429 {"type":',
      '429 {"type":"OtherError","message":"FreeUsageLimitError"}',
      '429 {"type":"OtherError","details":{"type":"FreeUsageLimitError"}}',
      '429 {"error":null}',
      '429 {"error":"FreeUsageLimitError"}',
      `429 ${"x".repeat(16_385)}`,
    ];

    for (const message of messages) {
      expect.soft(isFreeUsageLimitMessage(message), String(message).slice(0, 40)).toBe(false);
    }
  });
});

describe("quota error message", () => {
  const expected = [
    "OpenCode Free usage limit or request refusal (FreeUsageLimitError).",
    "Reset time unavailable.",
  ].join("\n");

  it("reports the limit without presenting a reset time", () => {
    expect(usageLimitMessage()).toBe(expected);
  });
});
