import { afterAll, beforeAll, describe, expect, it } from "vite-plus/test";
import { readFile } from "node:fs/promises";
import { createServer, type IncomingMessage } from "node:http";
import {
  createSecureServer as createSecureHttp2Server,
  createServer as createHttp2Server,
  type IncomingHttpHeaders,
  type ServerHttp2Stream,
} from "node:http2";
import { createServer as createHttpsServer } from "node:https";
import type { AddressInfo } from "node:net";
import { getCACertificates, setDefaultCACertificates } from "node:tls";
import {
  fetchRemoteContent,
  npmRegistryFallbackUrl,
  requestPinned,
  type FetchRemoteDependencies,
} from "../src/index";
import { createFetchHarness } from "./harness";
import { readResponseBytes, responseHeaderValues } from "../src/network/network-transport.ts";

function fixtureResponse(
  statusCode: number,
  headers: Record<string, string>,
  body: string,
): IncomingMessage {
  const bytes = Buffer.from(body);

  // SAFETY: This fixture supplies the status, headers, stream, and cleanup methods used by fetch.
  return {
    statusCode,
    headers,
    resume() {},
    destroy() {},
    async *[Symbol.asyncIterator]() {
      yield bytes;
    },
  } as IncomingMessage;
}

describe("web_fetch transport", () => {
  it("maps npm package pages to the public registry latest endpoint", () => {
    expect(npmRegistryFallbackUrl("https://www.npmjs.com/package/cf")).toBe(
      "https://registry.npmjs.org/cf/latest",
    );
    expect(npmRegistryFallbackUrl("https://www.npmjs.com/package/@scope/name")).toBe(
      "https://registry.npmjs.org/@scope/name/latest",
    );
    expect(npmRegistryFallbackUrl("https://www.npmjs.com/package/cf/v/1.0.0")).toBeUndefined();
    expect(npmRegistryFallbackUrl("https://npmjs.com/package/cf")).toBeUndefined();
  });
  const fixture = createFetchHarness();
  let origin = "";
  let dependencies: FetchRemoteDependencies;

  beforeAll(async () => {
    await fixture.start();
    origin = fixture.origin();
    dependencies = fixture.dependencies();
  });

  afterAll(async () => {
    await fixture.stop();
  });

  it("reports empty document content clearly for tagged and untagged pages", async () => {
    for (const path of ["/empty", "/empty-html"]) {
      await expect
        .soft(fetchRemoteContent(`${origin}${path}`, 0, 6000, undefined, dependencies), path)
        .rejects.toThrow("web_fetch: Page has no extractable content.");
    }
  });

  it("prefers Markdown while advertising the supported text representations", async () => {
    let accept = "";

    const server = createServer((request, response) => {
      accept = request.headers.accept ?? "";
      response.end("ok");
    });

    await new Promise<void>((resolve, reject) => {
      server.once("error", reject);
      server.listen(0, "127.0.0.1", resolve);
    });

    try {
      // SAFETY: The server has successfully listened on a TCP port above.
      const address = server.address() as AddressInfo;

      const response = await requestPinned(
        {
          url: new URL(`http://accept-header-test.invalid:${address.port}/`),
          address: "127.0.0.1",
          family: 4,
          addresses: ["127.0.0.1"],
        },
        new AbortController().signal,
      );

      response.resume();

      expect(accept).toBe(
        "text/markdown;q=1.0, text/x-markdown;q=0.9, text/plain;q=0.8, text/html;q=0.7, application/xhtml+xml;q=0.7, application/json;q=0.7, application/xml;q=0.7, */*;q=0.1",
      );
    } finally {
      server.closeAllConnections();
      await new Promise<void>((resolve) => {
        server.close(() => resolve());
      });
    }
  });

  it("pins transport requests to the validated address", async () => {
    const response = await requestPinned(
      {
        url: new URL(`${origin}/html`),
        address: "127.0.0.1",
        family: 4,
      },
      new AbortController().signal,
    );

    expect(response.statusCode).toBe(200);
    response.resume();
  });

  it("falls back to the next validated address when the first is unreachable", async () => {
    const response = await requestPinned(
      {
        url: new URL(`http://refused-test.invalid:${new URL(origin).port}/html`),
        address: "127.0.0.2",
        family: 4,
        addresses: ["127.0.0.2", "127.0.0.1"],
      },
      new AbortController().signal,
      { attemptTimeoutMs: 100 },
    );

    expect(response.statusCode).toBe(200);
    response.resume();
  });

  it("sends a pinned HTTP/2 request with filtered connection headers", async () => {
    let received: IncomingHttpHeaders = {};

    const server = createHttp2Server();

    server.on("stream", (stream: ServerHttp2Stream, headers) => {
      received = headers;
      stream.respond({
        ":status": 201,
        "content-type": "text/plain",
        "set-cookie": ["first=1", "second=2"],
        "x-repeat": ["one, two", "three"],
      });
      stream.end("hello over HTTP/2");
    });

    await new Promise<void>((resolve, reject) => {
      server.once("error", reject);
      server.listen(0, "127.0.0.1", resolve);
    });

    try {
      // SAFETY: The server has successfully listened on a TCP port above.
      const address = server.address() as AddressInfo;
      const signal = new AbortController().signal;
      const response = await requestPinned(
        {
          url: new URL(`http://h2-pinned.invalid:${address.port}/page?q=1`),
          address: "127.0.0.1",
          family: 4,
          addresses: ["127.0.0.1"],
        },
        signal,
        {
          transport: "http2",
          headers: { Accept: "text/plain", Connection: "keep-alive", Cookie: "session=1" },
        },
      );

      expect(response.statusCode).toBe(201);
      expect(response.httpVersion).toBe("2.0");
      expect(response.headers["set-cookie"]).toEqual(["first=1", "second=2"]);
      expect(response.rawHeaders).toContain("set-cookie");
      expect(response.rawHeaders).not.toContain(":status");
      expect(response.headers["x-repeat"]).toBe("one, two, three");
      expect(responseHeaderValues(response, "x-repeat")).toEqual(["one, two", "three"]);
      expect(received[":path"]).toBe("/page?q=1");
      expect(received[":scheme"]).toBe("http");
      expect(received[":authority"]).toBe(`h2-pinned.invalid:${address.port}`);
      expect(received.accept).toBe("text/plain");
      expect(received.cookie).toBe("session=1");
      expect(received.connection).toBeUndefined();
      expect(new TextDecoder().decode(await readResponseBytes(response, 1024, signal))).toBe(
        "hello over HTTP/2",
      );
    } finally {
      await new Promise<void>((resolve) => {
        server.close(() => resolve());
      });
    }
  });

  it("cancels a pending HTTP/2 response", async () => {
    const server = createHttp2Server();

    server.on("stream", () => {
      // Leave the stream open so only the caller's abort can settle the request.
    });

    await new Promise<void>((resolve, reject) => {
      server.once("error", reject);
      server.listen(0, "127.0.0.1", resolve);
    });

    try {
      // SAFETY: The server has successfully listened on a TCP port above.
      const address = server.address() as AddressInfo;
      const controller = new AbortController();
      const pending = requestPinned(
        {
          url: new URL(`http://h2-cancel.invalid:${address.port}/stall`),
          address: "127.0.0.1",
          family: 4,
          addresses: ["127.0.0.1"],
        },
        controller.signal,
        { transport: "http2" },
      );

      setTimeout(() => controller.abort(), 25);
      await expect(pending).rejects.toThrow("Operation aborted.");
    } finally {
      await new Promise<void>((resolve) => {
        server.close(() => resolve());
      });
    }
  });

  it("prefers pinned HTTP/2 over TLS and falls back to HTTP/1.1", async () => {
    const certificate = await readFile(
      new URL("./fixtures/http2-test-cert.pem", import.meta.url),
      "utf8",
    );
    const key = await readFile(new URL("./fixtures/http2-test-key.pem", import.meta.url), "utf8");
    const tlsOptions = { cert: certificate, key };
    let negotiated = "";
    let pushEnabled: boolean | undefined;
    let connections = 0;
    const h1Requests: string[] = [];
    const dispatched: string[] = [];
    const h2Server = createSecureHttp2Server({ ...tlsOptions, allowHTTP1: true });

    h2Server.on("connection", () => {
      connections += 1;
    });
    h2Server.on("session", (session) => {
      session.on("remoteSettings", (settings) => {
        pushEnabled = settings.enablePush;
      });
    });
    h2Server.on("stream", (stream: ServerHttp2Stream, headers) => {
      const socket = stream.session?.socket;
      negotiated = String(socket && "alpnProtocol" in socket ? socket.alpnProtocol : "");
      if (headers[":path"] === "/reset") {
        const chunks: Buffer[] = [];
        stream.on("data", (chunk: Buffer) => {
          chunks.push(chunk);
        });
        stream.on("end", () => {
          dispatched.push(`${headers[":method"]} ${Buffer.concat(chunks).toString()}`);
          stream.session?.destroy();
        });
        return;
      }
      stream.respond({ ":status": 200, "content-type": "text/plain" });
      stream.end("HTTP/2 over TLS");
    });
    h2Server.on("request", (request, response) => {
      if (request.httpVersionMajor === 2) return;
      h1Requests.push(request.method ?? "");
      response.end("Unexpected protocol fallback");
    });

    const h1Server = createHttpsServer(tlsOptions, (request, response) => {
      request.setEncoding("utf8");
      let body = "";
      request.on("data", (chunk: string) => {
        body += chunk;
      });
      request.on("end", () => {
        response.setHeader("content-type", "text/plain");
        response.end(`${request.method} ${body}`);
      });
    });

    for (const server of [h2Server, h1Server]) {
      await new Promise<void>((resolve, reject) => {
        server.once("error", reject);
        server.listen(0, "127.0.0.1", resolve);
      });
    }

    const defaultCertificates = getCACertificates("default");
    setDefaultCACertificates([...defaultCertificates, certificate]);

    try {
      const signal = new AbortController().signal;
      // SAFETY: Both servers have successfully listened on TCP ports above.
      const h2Address = h2Server.address() as AddressInfo;
      // SAFETY: Both servers have successfully listened on TCP ports above.
      const h1Address = h1Server.address() as AddressInfo;

      await expect(
        requestPinned(
          {
            url: new URL(`https://h2-test.invalid:${h2Address.port}/cancelled`),
            address: "127.0.0.1",
            family: 4,
          },
          AbortSignal.abort(),
        ),
      ).rejects.toMatchObject({ name: "AbortError" });

      const h2Response = await requestPinned(
        {
          url: new URL(`https://h2-test.invalid:${h2Address.port}/tls`),
          address: "127.0.0.1",
          family: 4,
          addresses: ["127.0.0.1"],
        },
        signal,
      );

      expect(h2Response.statusCode).toBe(200);
      expect(h2Response.httpVersion).toBe("2.0");
      expect(negotiated).toBe("h2");
      expect(pushEnabled).toBe(false);
      expect(new TextDecoder().decode(await readResponseBytes(h2Response, 1024, signal))).toBe(
        "HTTP/2 over TLS",
      );

      const h1Response = await requestPinned(
        {
          url: new URL(`https://h2-test.invalid:${h1Address.port}/fallback`),
          address: "127.0.0.1",
          family: 4,
          addresses: ["127.0.0.1"],
        },
        signal,
        { method: "POST", body: "HTTP/1.1 fallback" },
      );

      expect(h1Response.statusCode).toBe(200);
      expect(h1Response.httpVersion).toBe("1.1");
      expect(new TextDecoder().decode(await readResponseBytes(h1Response, 1024, signal))).toBe(
        "POST HTTP/1.1 fallback",
      );

      const resetTarget = {
        url: new URL(`https://h2-test.invalid:${h2Address.port}/reset`),
        address: "127.0.0.1",
        family: 4 as const,
      };
      await expect(
        requestPinned(resetTarget, signal, { method: "POST", body: "only once" }),
      ).rejects.toThrow();
      await expect(requestPinned(resetTarget, signal)).rejects.toThrow();
      expect(dispatched).toEqual(["POST only once", "GET "]);
      expect(h1Requests).toEqual([]);
      expect(connections).toBe(3);
    } finally {
      setDefaultCACertificates(defaultCertificates);

      for (const server of [h2Server, h1Server]) {
        await new Promise<void>((resolve) => {
          server.close(() => resolve());
        });
      }
    }
  });

  it("abandons a hanging attempt and falls back inside the connect deadline", async () => {
    // Repeat the pinned address so both attempts use the standard loopback
    // interface: extra 127/8 aliases are not configured on every platform.
    // The first request stalls; only the fallback receives response headers.
    let attempts = 0;

    const server = createServer((_request, response) => {
      attempts += 1;

      if (attempts > 1) response.end("fallback");
    });

    await new Promise<void>((resolve, reject) => {
      server.once("error", reject);
      server.listen(0, "127.0.0.1", resolve);
    });

    try {
      // SAFETY: The server has successfully listened on a TCP port above.
      const address = server.address() as AddressInfo;
      const started = Date.now();

      const response = await requestPinned(
        {
          url: new URL(`http://hanging-test.invalid:${address.port}/html`),
          address: "127.0.0.1",
          family: 4,
          addresses: ["127.0.0.1", "127.0.0.1"],
        },
        new AbortController().signal,
        { attemptTimeoutMs: 300 },
      );

      expect(response.statusCode).toBe(200);
      expect(attempts).toBe(2);
      expect(Date.now() - started).toBeGreaterThanOrEqual(300);
      response.resume();
    } finally {
      server.closeAllConnections();
      await new Promise<void>((resolve) => {
        server.close(() => resolve());
      });
    }
  });

  it("reports the connect deadline as an unreachable address", async () => {
    // A single hanging address must fail with the friendly deadline message
    // instead of leaking the HTTP client's raw AbortError to the caller.
    let attempts = 0;

    const hanging = createServer(() => {
      attempts += 1;
    });

    await new Promise<void>((resolve, reject) => {
      hanging.once("error", reject);
      hanging.listen(0, "127.0.0.1", resolve);
    });

    try {
      // SAFETY: The server has successfully listened on a TCP port above.
      const address = hanging.address() as AddressInfo;
      const started = Date.now();

      await expect(
        requestPinned(
          {
            url: new URL(`http://hanging-only-test.invalid:${address.port}/html`),
            address: "127.0.0.1",
            family: 4,
            addresses: ["127.0.0.1"],
          },
          new AbortController().signal,
          { attemptTimeoutMs: 300 },
        ),
      ).rejects.toThrow("web_fetch could not reach 127.0.0.1 within 300 ms.");
      expect(attempts).toBe(1);
      expect(Date.now() - started).toBeGreaterThanOrEqual(300);
    } finally {
      hanging.closeAllConnections();
      await new Promise<void>((resolve) => {
        hanging.close(() => resolve());
      });
    }
  });

  it("cancels the attempt when the caller signal is already aborted", async () => {
    const controller = new AbortController();
    controller.abort();
    await expect(
      requestPinned(
        {
          url: new URL(`${origin}/html`),
          address: "127.0.0.1",
          family: 4,
          addresses: ["127.0.0.1"],
        },
        controller.signal,
      ),
    ).rejects.toThrow();
  });

  it("falls back from an immediately unreachable IPv6 address to IPv4", async () => {
    const response = await requestPinned(
      {
        url: new URL(`${origin}/html`),
        address: "2001:db8::1",
        family: 6,
        addresses: ["2001:db8::1", "127.0.0.1"],
      },
      new AbortController().signal,
      { attemptTimeoutMs: 300 },
    );

    expect(response.statusCode).toBe(200);
    response.resume();
  });

  it("contains immediate connection failures under concurrent load", async () => {
    const attempts = Array.from({ length: 100 }, () =>
      requestPinned(
        {
          url: new URL("https://unreachable-test.invalid/"),
          address: "2001:db8::1",
          family: 6,
          addresses: ["2001:db8::1"],
        },
        new AbortController().signal,
        { attemptTimeoutMs: 50 },
      ),
    );

    const outcomes = await Promise.allSettled(attempts);
    expect(outcomes).toHaveLength(100);
    expect(outcomes.every((outcome) => outcome.status === "rejected")).toBe(true);
  });

  it("decompresses gzip-encoded text before decoding its charset", async () => {
    const result = await fetchRemoteContent(`${origin}/gzip`, 0, 6000, undefined, dependencies);

    expect(result.markdown).toContain("Readable compressed build log");
    expect(result.markdown).toContain("second line");
  });

  it("returns shell scripts as raw text with their declared media type", async () => {
    const result = await fetchRemoteContent(
      `${origin}/install.sh`,
      0,
      6000,
      undefined,
      dependencies,
    );

    expect(result.contentType).toBe("application/x-sh");
    expect(result.extractor).toBe("raw");
    expect(result.markdown.trimEnd()).toBe("#!/bin/sh\nprintf '%s\\n' 'Café'");
  });

  it("extracts HTML when the server repeats an equivalent media type", async () => {
    const result = await fetchRemoteContent(
      `${origin}/duplicated-html-type`,
      0,
      6000,
      undefined,
      dependencies,
    );

    expect(result.markdown).toContain("Recovered");
    expect(result.markdown).not.toContain("<html>");
  });

  it("rejects conflicting media types instead of guessing the representation", async () => {
    await expect(
      fetchRemoteContent(`${origin}/conflicting-types`, 0, 6000, undefined, dependencies),
    ).rejects.toThrow("does not support text/html, text/plain");
  });

  it("accepts documentation-sized responses while keeping returned content bounded", async () => {
    const result = await fetchRemoteContent(
      `${origin}/documentation-sized`,
      0,
      6000,
      undefined,
      dependencies,
    );

    expect(result.nextOffset).toBe(6000);
    expect(result.markdown).toContain("[Content truncated.");
    expect(result.totalCharacters).toBe(1_500_000);
  });

  it("structures minified source responses instead of returning one long line", async () => {
    const result = await fetchRemoteContent(
      `${origin}/minified-js`,
      0,
      6000,
      undefined,
      dependencies,
    );

    expect(result.extractor).toBe("raw");
    expect(result.markdown.startsWith("```js\n")).toBe(true);
    expect(result.markdown).toContain('\n  openapi:"3.1.1",');
    expect(result.markdown).toContain('"/sapi/v1/capital/deposit/hisrec":{');
    expect(result.markdown.split("\n").length).toBeGreaterThan(10);
  });

  it("structures JSON-like minified bodies that strict parsing rejects", async () => {
    const result = await fetchRemoteContent(
      `${origin}/minified-json-like`,
      0,
      6000,
      undefined,
      dependencies,
    );

    expect(result.markdown.startsWith("```json\n")).toBe(true);
    expect(result.markdown).toContain('\n  openapi:"3.1.1",');
  });

  it("leaves long single-line prose untouched", async () => {
    const result = await fetchRemoteContent(
      `${origin}/single-line-plain-text`,
      0,
      6000,
      undefined,
      dependencies,
    );

    expect(result.markdown.startsWith("plain prose without structure")).toBe(true);
    expect(result.markdown).not.toContain("```");
  });

  it.each([
    ["/binary", "does not support application/octet-stream"],
    ["/status", "HTTP 418"],
  ])("rejects invalid response from %s", async (path, message) => {
    await expect(
      fetchRemoteContent(`${origin}${path}`, 0, 6000, undefined, dependencies),
    ).rejects.toThrow(message);
  });

  it("falls back to the npm registry when a package page is Cloudflare-challenged", async () => {
    const packageName = `fetch-fallback-${process.pid}`;
    const packagePage = `https://www.npmjs.com/package/${packageName}`;
    const registryUrl = `https://registry.npmjs.org/${packageName}/latest`;
    const requests: string[] = [];

    const fallbackDependencies: FetchRemoteDependencies = {
      validateUrl: async (value) => {
        const url = value instanceof URL ? value : new URL(value);

        return { url, address: "127.0.0.1", family: 4, addresses: ["127.0.0.1"] };
      },
      request: async (target) => {
        requests.push(target.url.href);

        if (target.url.href === packagePage) {
          return fixtureResponse(
            403,
            { "content-type": "text/html", "cf-mitigated": "challenge" },
            "Cloudflare challenge",
          );
        }

        if (target.url.href === registryUrl) {
          return fixtureResponse(
            200,
            { "content-type": "application/json" },
            JSON.stringify({ name: packageName, version: "1.2.3" }),
          );
        }

        throw new Error(`Unexpected fixture request: ${target.url.href}`);
      },
    };

    const result = await fetchRemoteContent(packagePage, 0, 6000, undefined, fallbackDependencies);

    expect(requests).toEqual([packagePage, registryUrl]);
    expect(result.markdown).toContain(`"name": "${packageName}"`);
    expect(result.markdown).toContain('"version": "1.2.3"');
  });

  it("returns the Cloudflare-specific error for non-npm challenge responses", async () => {
    await expect(
      fetchRemoteContent(`${origin}/cloudflare-challenge`, 0, 6000, undefined, dependencies),
    ).rejects.toThrow(/blocked by Cloudflare's anti-bot challenge \(HTTP 403\)/);
  });

  it("reports AWS WAF challenges for 202 and 403 responses", async () => {
    for (const status of [202, 403]) {
      const challengeDependencies: FetchRemoteDependencies = {
        ...dependencies,
        solveAwsWafChallenges: false,
        request: async () =>
          fixtureResponse(
            status,
            { "content-type": "text/html", "x-amzn-waf-action": "challenge" },
            "",
          ),
      };

      await expect
        .soft(
          fetchRemoteContent(`${origin}/aws-waf`, 0, 6000, undefined, challengeDependencies),
          String(status),
        )
        .rejects.toThrow(`blocked by an AWS WAF anti-bot challenge (HTTP ${status})`);
    }
  });

  it("retries a slash-sensitive missing page without the trailing slash and preserves its query", async () => {
    const requests: string[] = [];
    const validated: string[] = [];

    const fallbackDependencies: FetchRemoteDependencies = {
      validateUrl: async (value) => {
        const url = new URL(value.toString());
        validated.push(url.href);

        return { url, address: "127.0.0.1", family: 4, addresses: ["127.0.0.1"] };
      },
      request: async (target) => {
        requests.push(target.url.href);

        return target.url.pathname.endsWith("/")
          ? fixtureResponse(404, { "content-type": "text/plain" }, "missing")
          : fixtureResponse(200, { "content-type": "text/plain" }, "package configuration");
      },
    };

    const result = await fetchRemoteContent(
      "https://slash-test.invalid/docs/?key=value",
      0,
      6000,
      undefined,
      fallbackDependencies,
    );

    expect(result.markdown).toContain("package configuration");
    expect(requests).toEqual([
      "https://slash-test.invalid/docs/?key=value",
      "https://slash-test.invalid/docs/?key=value",
      "https://slash-test.invalid/docs?key=value",
    ]);
    expect(validated).toEqual(requests);
  });

  it("bounds missing-page retries for root and missing routes", async () => {
    for (const path of ["/", "/missing", "/missing/"]) {
      const requests: string[] = [];

      const fallbackDependencies: FetchRemoteDependencies = {
        validateUrl: async (value) => {
          const url = new URL(value.toString());

          return { url, address: "127.0.0.1", family: 4, addresses: ["127.0.0.1"] };
        },
        request: async (target) => {
          requests.push(target.url.pathname);

          return fixtureResponse(404, { "content-type": "text/plain" }, "missing");
        },
      };

      await expect
        .soft(
          fetchRemoteContent(
            `https://missing-test.invalid${path}`,
            0,
            6000,
            undefined,
            fallbackDependencies,
          ),
          path,
        )
        .rejects.toThrow("HTTP 404. Page not found or inaccessible.");
      expect
        .soft(requests, path)
        .toEqual(path === "/missing/" ? [path, path, "/missing"] : [path, path]);
    }
  });

  it("reports the raw response limit for declared and streamed bodies", async () => {
    for (const path of ["/declared-large", "/streamed-large"]) {
      await expect
        .soft(fetchRemoteContent(`${origin}${path}`, 0, 6000, undefined, dependencies), path)
        .rejects.toThrow(/raw download limit.*maxCharacters only controls returned output/);
    }
  });

  it("preserves page text without adding wrapper-specific escaping", async () => {
    const result = await fetchRemoteContent(
      `${origin}/untrusted`,
      0,
      6000,
      undefined,
      dependencies,
    );

    expect(result.markdown).toContain("</untrusted_web_content>");
  });
});
