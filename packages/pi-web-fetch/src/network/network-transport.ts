import { request as httpRequest, STATUS_CODES, type IncomingHttpHeaders } from "node:http";
import { request as httpsRequest } from "node:https";
import {
  connect as http2Connect,
  type ClientHttp2Session,
  type ClientHttp2Stream,
  type IncomingHttpHeaders as Http2IncomingHeaders,
} from "node:http2";
import { connect as netConnect, isIP, type LookupFunction } from "node:net";
import { connect as tlsConnect, type ConnectionOptions } from "node:tls";
import { brotliDecompressSync, gunzipSync, inflateSync } from "node:zlib";
import { formatSize } from "@earendil-works/pi-coding-agent";
import type { ValidatedTarget } from "./network-policy.ts";

/** Maximum size in bytes for raw HTTP response bodies. */
export const FETCH_MAX_BYTES = 5 * 1024 * 1024;

/** Fixed User-Agent used for page requests and challenge solvers. */
export const WEB_FETCH_USER_AGENT = "Mozilla/5.0 (compatible; PiWebFetch/1.0; +https://pi.dev)";

/**
 * Per-address connect deadline. A hanging address is abandoned after this
 * budget so the next validated address can be tried inside the overall
 * request timeout.
 */
export const CONNECT_ATTEMPT_TIMEOUT_MS = 4000;

/**
 * The response surface consumed by the fetcher. HTTP/1.1 and HTTP/2 responses
 * both provide these members; callers must not depend on transport-specific
 * properties such as the underlying socket.
 */
export interface FetchResponse extends AsyncIterable<Buffer> {
  statusCode?: number;
  statusMessage?: string;
  httpVersion?: string;
  httpVersionMajor?: number;
  httpVersionMinor?: number;
  headers: IncomingHttpHeaders;
  rawHeaders: string[];
  destroy(error?: Error): void;
  resume(): void;
}

const encoder = new TextEncoder();

/** Builds an AbortError matching the DOMException name used by the abort signal. */
function abortedError(): Error {
  const error = new Error("Operation aborted.");
  error.name = "AbortError";

  return error;
}

/**
 * Marks a failure that happened before an HTTP/2 request was sent, which is
 * safe to retry over HTTP/1.1. Failures after the request was sent surface as-is
 * so a non-idempotent request is never replayed.
 */
class Http2UnavailableError extends Error {
  constructor(message: string, options?: { cause?: unknown }) {
    super(message, options);
    this.name = "Http2UnavailableError";
  }
}

/** Connection-specific headers that HTTP/2 forbids. */
const FORBIDDEN_HTTP2_HEADERS = new Set([
  "connection",
  "host",
  "http2-settings",
  "keep-alive",
  "proxy-connection",
  "te",
  "trailer",
  "transfer-encoding",
  "upgrade",
]);

/** Lower-case HTTP/2 request headers, including pseudo-headers. */
interface Http2RequestHeaders {
  [name: string]: string;
}

/** Builds the lower-case pseudo and regular headers for an HTTP/2 request. */
function http2RequestHeaders(
  target: ValidatedTarget,
  method: string,
  headers: Readonly<Record<string, string>>,
  body: string | Uint8Array | undefined,
): Http2RequestHeaders {
  const path = `${target.url.pathname}${target.url.search}` || "/";
  const requestHeaders: Http2RequestHeaders = {
    ":method": method,
    ":path": path,
    ":scheme": target.url.protocol.slice(0, -1),
    ":authority": target.url.host,
    accept:
      "text/markdown;q=1.0, text/x-markdown;q=0.9, text/plain;q=0.8, text/html;q=0.7, application/xhtml+xml;q=0.7, application/json;q=0.7, application/xml;q=0.7, */*;q=0.1",
    "user-agent": WEB_FETCH_USER_AGENT,
  };

  for (const [name, value] of Object.entries(headers)) {
    const key = name.toLowerCase();

    if (key.startsWith(":") || FORBIDDEN_HTTP2_HEADERS.has(key)) continue;
    requestHeaders[key] = value;
  }

  if (body !== undefined && requestHeaders["content-length"] === undefined) {
    requestHeaders["content-length"] = String(
      typeof body === "string" ? Buffer.byteLength(body) : body.byteLength,
    );
  }

  return requestHeaders;
}

/** Converts HTTP/2 response headers into the IncomingMessage shape used by the fetcher. */
function http2Response(
  stream: ClientHttp2Stream,
  headers: Http2IncomingHeaders,
  session: ClientHttp2Session,
): FetchResponse {
  const normalized: Record<string, string | string[]> = {};
  const rawHeaders: string[] = [];

  for (const [name, value] of Object.entries(headers)) {
    if (name.startsWith(":") || value === undefined) continue;

    if (Array.isArray(value)) {
      const values = value.map(String);
      normalized[name] = values;

      for (const entry of values) rawHeaders.push(name, entry);
    } else {
      normalized[name] = String(value);
      rawHeaders.push(name, String(value));
    }
  }

  const statusCode = Number(headers[":status"] ?? 0);
  const response = Object.assign(stream, {
    statusCode,
    statusMessage: STATUS_CODES[statusCode] ?? "",
    httpVersion: "2.0",
    httpVersionMajor: 2,
    httpVersionMinor: 0,
    headers: normalized,
    rawHeaders,
  });
  stream.once("close", () => session.close());

  return response;
}

/**
 * Formats an error message for a response that exceeds the raw download limit.
 *
 * @param receivedBytes - The number of bytes received or reported by the response.
 * @param maxBytes - The maximum allowed number of bytes.
 * @param sizeIsExact - Whether `receivedBytes` is the exact response size.
 * @returns A message describing the response size and configured limit.
 */
function responseTooLargeMessage(
  receivedBytes: number,
  maxBytes: number,
  sizeIsExact: boolean,
): string {
  const size = sizeIsExact
    ? `is ${formatSize(receivedBytes)}`
    : `has reached at least ${formatSize(receivedBytes)}`;

  return [
    `web_fetch response ${size}, exceeding the ${formatSize(maxBytes)} raw download limit.`,
    "maxCharacters only controls returned output.",
  ].join(" ");
}

/**
 * Sends one HTTP/2 request to a validated address. TLS validation still uses the
 * original hostname while the connection is pinned to the resolved address.
 */
async function requestHttp2Once(
  target: ValidatedTarget,
  address: string,
  signal: AbortSignal,
  attemptTimeoutMs: number,
  headers: Readonly<Record<string, string>>,
  method: string,
  body?: string | Uint8Array,
): Promise<FetchResponse> {
  const family = isIP(address);

  if (family !== 4 && family !== 6) throw new Error(`web_fetch could not resolve ${address}.`);

  const port = Number(target.url.port || (target.url.protocol === "https:" ? 443 : 80));
  // TLS verifies the original hostname, but an IP-literal URL has no SNI name
  // and must be validated against the pinned address instead.
  const hostname = target.url.hostname.replaceAll(/^\[|\]$/g, "");
  const servername = isIP(hostname) ? undefined : hostname;
  const session = http2Connect(target.url.origin, {
    createConnection: () => {
      if (target.url.protocol !== "https:") return netConnect({ host: address, family, port });

      const tlsOptions: ConnectionOptions = {
        host: address,
        port,
        ALPNProtocols: ["h2"],
      };

      if (servername) tlsOptions.servername = servername;

      return tlsConnect(tlsOptions);
    },
  });

  // A request without a body can be retried over HTTP/1.1 when HTTP/2 is not
  // available. Non-idempotent requests surface their failure instead.
  const replayable = body === undefined && (method === "GET" || method === "HEAD");

  return await new Promise((resolve, reject) => {
    const controller = new AbortController();
    let attemptExpired = false;
    let settled = false;
    let stream: ClientHttp2Stream | undefined;

    const timer = setTimeout(() => {
      attemptExpired = true;
      controller.abort();
    }, attemptTimeoutMs);

    const forwardAbort = () => controller.abort();

    if (signal.aborted) controller.abort();
    else signal.addEventListener("abort", forwardAbort, { once: true });

    const finish = (callback: () => void) => {
      if (settled) return;
      settled = true;
      clearTimeout(timer);
      signal.removeEventListener("abort", forwardAbort);
      callback();
    };

    const unreachableError = () =>
      new Error(`web_fetch could not reach ${address} within ${attemptTimeoutMs} ms.`);

    const fail = (error: Error, fallbackable: boolean) => {
      finish(() =>
        reject(fallbackable ? new Http2UnavailableError(error.message, { cause: error }) : error),
      );
      session.destroy();
    };

    controller.signal.addEventListener(
      "abort",
      () => fail(attemptExpired ? unreachableError() : abortedError(), false),
      { once: true },
    );

    session.on("error", (error) => {
      fail(
        new Http2UnavailableError(
          `web_fetch could not negotiate HTTP/2 with ${target.url.hostname}.`,
          {
            cause: error,
          },
        ),
        replayable,
      );
    });

    try {
      stream = session.request(http2RequestHeaders(target, method, headers, body));
    } catch (error) {
      fail(
        new Http2UnavailableError("web_fetch could not start an HTTP/2 request.", { cause: error }),
        true,
      );
      return;
    }

    stream.once("response", (responseHeaders) => {
      const status = Number(responseHeaders[":status"] ?? 0);

      if (!Number.isInteger(status) || status < 100) {
        fail(new Error("web_fetch received an invalid HTTP/2 response status."), false);
        return;
      }

      if (settled) {
        stream.destroy();
        return;
      }

      finish(() => resolve(http2Response(stream, responseHeaders, session)));
      stream.once("error", () => session.destroy());
    });

    stream.once("error", (error) => {
      const fallbackable = replayable && !settled;
      fail(
        fallbackable
          ? new Http2UnavailableError("web_fetch could not complete the HTTP/2 handshake.", {
              cause: error,
            })
          : error instanceof Error
            ? error
            : new Error("HTTP/2 request failed."),
        fallbackable,
      );
    });

    stream.end(body);
  });
}

/**
 * Sends a request to a specific validated network address.
 *
 * The default Accept header prefers Markdown over other supported text formats.
 *
 * @param target - The validated request target.
 * @param address - The IPv4 or IPv6 address to use for the connection.
 * @param signal - Signal used to cancel the request.
 * @param attemptTimeoutMs - Deadline in milliseconds until response headers arrive.
 * @param headers - Request headers that can override the default Accept and User-Agent headers.
 * @returns The response once headers arrive, regardless of HTTP status; its body is not read.
 * @throws If the address is invalid, the deadline expires, the signal aborts, or the HTTP request fails.
 */
async function requestOnce(
  target: ValidatedTarget,
  address: string,
  signal: AbortSignal,
  attemptTimeoutMs: number,
  headers: Readonly<Record<string, string>>,
  method = "GET",
  body?: string | Uint8Array,
  transport: RequestTransport = "auto",
): Promise<FetchResponse> {
  const preferHttp2 =
    transport === "http2" || (transport === "auto" && target.url.protocol === "https:");

  if (preferHttp2) {
    try {
      return await requestHttp2Once(
        target,
        address,
        signal,
        attemptTimeoutMs,
        headers,
        method,
        body,
      );
    } catch (error) {
      if (transport === "http2" || signal.aborted || !(error instanceof Http2UnavailableError)) {
        throw error;
      }
      // The server or path does not support HTTP/2. Retry once over HTTP/1.1.
    }
  }

  const family = isIP(address);

  if (family !== 4 && family !== 6) throw new Error(`web_fetch could not resolve ${address}.`);

  const lookup: LookupFunction = (_hostname, options, callback) => {
    // Match dns.lookup's asynchronous callback contract. Calling back inline
    // lets an immediately unreachable address emit a socket error before
    // node:http has finished installing its forwarding listeners.
    queueMicrotask(() => {
      if (options.all) callback(null, [{ address, family }]);
      else callback(null, address, family);
    });
  };

  const request = target.url.protocol === "https:" ? httpsRequest : httpRequest;

  return await new Promise((resolve, reject) => {
    const controller = new AbortController();
    let attemptExpired = false;

    const timer = setTimeout(() => {
      attemptExpired = true;
      controller.abort();
    }, attemptTimeoutMs);

    const forwardAbort = () => controller.abort();

    if (signal.aborted) controller.abort();
    else signal.addEventListener("abort", forwardAbort, { once: true });
    let settled = false;

    const finish = (callback: () => void) => {
      if (settled) return;
      settled = true;
      clearTimeout(timer);
      signal.removeEventListener("abort", forwardAbort);
      callback();
    };

    const unreachableError = () =>
      new Error(`web_fetch could not reach ${address} within ${attemptTimeoutMs} ms.`);

    const outgoing = request(
      target.url,
      {
        lookup,
        method,
        signal: controller.signal,
        headers: {
          Accept:
            "text/markdown;q=1.0, text/x-markdown;q=0.9, text/plain;q=0.8, text/html;q=0.7, application/xhtml+xml;q=0.7, application/json;q=0.7, application/xml;q=0.7, */*;q=0.1",
          "User-Agent": WEB_FETCH_USER_AGENT,
          ...headers,
        },
      },
      (response) => {
        if (controller.signal.aborted) {
          // The attempt deadline or caller cancellation fired before response
          // headers: drop the socket and report the reason.
          response.destroy();
          finish(() => reject(attemptExpired ? unreachableError() : abortedError()));
        } else finish(() => resolve(response));
      },
    );

    outgoing.once("error", (error) => {
      // The per-attempt deadline surfaces as a raw AbortError from the HTTP
      // client; report it as an unreachable address instead so the next
      // validated address is tried and the final error explains itself.
      if (attemptExpired) finish(() => reject(unreachableError()));
      else finish(() => reject(error));
    });
    outgoing.end(body);
  });
}

/** HTTP protocol preference for a pinned request. */
export type RequestTransport = "auto" | "http1" | "http2";

export interface RequestPinnedOptions {
  /** Per-address connect deadline used to fall back to the next address. */
  attemptTimeoutMs?: number;
  /**
   * Protocol preference. `auto` uses HTTP/2 for HTTPS and falls back to HTTP/1.1
   * when the connection or negotiation fails before a request is sent.
   */
  transport?: RequestTransport;
  /** Additional fixed request headers, used for conditional cache revalidation. */
  headers?: Readonly<Record<string, string>>;
  /** HTTP method; defaults to GET. */
  method?: string;
  /** Request body for non-GET requests. */
  body?: string | Uint8Array;
}

/**
 * Sends a request to the target using its validated addresses in sequence.
 *
 * @param options - Optional settings for individual connection attempts.
 * @param options.attemptTimeoutMs - Maximum time allowed for each connection attempt in milliseconds.
 * @returns The first successful HTTP response.
 * @throws The final connection error if all addresses fail, or the abort error if the signal is aborted.
 */
export async function requestPinned(
  target: ValidatedTarget,
  signal: AbortSignal,
  options: RequestPinnedOptions = {},
): Promise<FetchResponse> {
  const attemptTimeoutMs = options.attemptTimeoutMs ?? CONNECT_ATTEMPT_TIMEOUT_MS;
  const addresses = target.addresses?.length ? target.addresses : [target.address];
  let lastError: unknown;

  for (const address of addresses) {
    try {
      return await requestOnce(
        target,
        address,
        signal,
        attemptTimeoutMs,
        options.headers ?? {},
        options.method,
        options.body,
        options.transport,
      );
    } catch (error) {
      lastError = error;

      if (signal.aborted) throw error;
    }
  }

  // oxlint-disable-next-line typescript/only-throw-error -- propagate the last connection rejection unchanged
  throw lastError ?? new Error("web_fetch could not connect.");
}

/**
 * Retrieves a response header value by name.
 *
 * @param response - The response containing the header
 * @param name - The header name to retrieve
 * @returns The first header value, or `undefined` when the header is absent
 */
export function responseHeader(response: FetchResponse, name: string): string | undefined {
  const value = response.headers[name];

  return Array.isArray(value) ? value[0] : value;
}

export function responseHeaderValues(response: FetchResponse, name: string): string[] {
  const values: string[] = [];
  const lowerName = name.toLowerCase();

  const rawHeaders = response.rawHeaders ?? [];

  for (let index = 0; index + 1 < rawHeaders.length; index += 2) {
    if (rawHeaders[index].toLowerCase() === lowerName) {
      values.push(rawHeaders[index + 1]);
    }
  }

  if (values.length > 0) return values;

  const value = response.headers[name];

  return value === undefined ? [] : Array.isArray(value) ? value : [value];
}

/**
 * Read and buffer the complete response body.
 *
 * Enforces the maximum byte limit and respects abort signals during the read.
 * Destroys the response stream if limits are exceeded or abort is signaled.
 *
 * @param response - HTTP response to read
 * @param maxBytes - Maximum allowed response size in bytes
 * @param signal - Optional abort signal to cancel the read
 * @returns Buffered response body as bytes
 * @throws When response exceeds maxBytes or abort signal fires
 */
export async function readResponseBytes(
  response: FetchResponse,
  maxBytes: number,
  signal?: AbortSignal,
): Promise<Uint8Array> {
  const declared = Number(responseHeader(response, "content-length"));

  if (Number.isFinite(declared) && declared > maxBytes) {
    response.destroy();
    throw new Error(responseTooLargeMessage(declared, maxBytes, true));
  }

  // Once response headers arrive the connect deadline and caller signal are no
  // longer wired to the socket, so a stalled body would otherwise hang the
  // fetch forever. Keep the caller signal attached for the whole body read and
  // drop the socket when it fires.
  const forwardAbort = () => response.destroy();

  if (signal?.aborted) response.destroy();
  else signal?.addEventListener("abort", forwardAbort, { once: true });
  const chunks: Uint8Array[] = [];
  let total = 0;

  try {
    for await (const value of response) {
      const chunk = value instanceof Uint8Array ? value : encoder.encode(value);
      total += chunk.byteLength;

      if (total > maxBytes) {
        response.destroy();
        throw new Error(responseTooLargeMessage(total, maxBytes, false));
      }

      chunks.push(chunk);
    }
  } catch (error) {
    if (signal?.aborted) throw abortedError();
    throw error;
  } finally {
    signal?.removeEventListener("abort", forwardAbort);
  }

  // Destroying the socket can end the stream without an error; detect a
  // mid-read abort here as well so truncated bodies never look complete.
  if (signal?.aborted) throw abortedError();
  const output = new Uint8Array(total);
  let offset = 0;

  for (const chunk of chunks) {
    output.set(chunk, offset);
    offset += chunk.byteLength;
  }

  return output;
}

/**
 * Decode HTTP response bytes to a string using the charset from Content-Type.
 *
 * Extracts the charset parameter from the Content-Type header and uses it
 * to decode the response. Falls back to UTF-8 if charset is missing or invalid.
 *
 * @param bytes - Raw response bytes to decode
 * @param contentTypeHeader - Value of the Content-Type response header
 * @returns Decoded response string
 */
/** Decompresses supported HTTP content codings while bounding expansion. */
export function decompressResponse(
  bytes: Uint8Array,
  contentEncoding: string | undefined,
): Uint8Array {
  const encodings = (contentEncoding ?? "identity")
    .split(",")
    .map((encoding) => encoding.trim().toLowerCase())
    .filter((encoding) => encoding && encoding !== "identity");

  for (const encoding of encodings.reverse()) {
    try {
      const options = { maxOutputLength: FETCH_MAX_BYTES };

      if (encoding === "gzip" || encoding === "x-gzip") bytes = gunzipSync(bytes, options);
      else if (encoding === "deflate") bytes = inflateSync(bytes, options);
      else if (encoding === "br") bytes = brotliDecompressSync(bytes, options);
      else throw new Error(`unsupported content encoding: ${encoding}`);
    } catch (error) {
      if (error instanceof Error && error.message.startsWith("unsupported content encoding:")) {
        throw error;
      }

      if (error instanceof Error && "code" in error && error.code === "ERR_BUFFER_TOO_LARGE") {
        throw new Error(
          `web_fetch decompressed response exceeds the ${formatSize(FETCH_MAX_BYTES)} limit.`,
        );
      }

      throw new Error(`web_fetch could not decode ${encoding}-encoded response.`);
    }
  }

  return bytes;
}

export function decodeResponse(bytes: Uint8Array, contentTypeHeader: string): string {
  const charset = contentTypeHeader.match(/(?:^|;)\s*charset\s*=\s*["']?([^;"'\s]+)/i)?.[1];

  try {
    return new TextDecoder(charset || "utf8").decode(bytes);
  } catch {
    return new TextDecoder("utf-8").decode(bytes);
  }
}
