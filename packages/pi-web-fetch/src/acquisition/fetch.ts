import { parseHTML } from "linkedom";
import { acquisitionAdmission } from "./admission.ts";
import {
  isMarkdownContent,
  lineFragmentOffsets,
  markdownFragmentOffsets,
  normalizeGitHubRawUrl,
  parseLinkHeaderForAgentHints,
} from "./fetch-metadata.ts";

export { normalizeGitHubRawUrl, parseLinkHeaderForAgentHints } from "./fetch-metadata.ts";

import { awaitWithAbort } from "../abort.ts";
import {
  hasAnubisMarkers,
  parseAnubisChallenge,
  solveAnubisChallenge,
} from "../challenges/anubis.ts";
import {
  AWS_WAF_TOKEN_COOKIE,
  isAwsWafChallengeResponse,
  type AwsWafResolver,
  type AwsWafSolution,
} from "../challenges/aws-waf.ts";
import { nativeAwsWafResolver } from "../challenges/aws-waf-resolver.ts";
import { redditChallengeUrl } from "../challenges/reddit.ts";
import {
  sliceCompleteDocument,
  type CompleteDocument,
  type FetchResult,
} from "../document/content.ts";
import { CookieJar } from "../network/cookies.ts";
import {
  diagnoseExtraction,
  extractDocumentLinks,
  hasExtractionWarning,
} from "../document/evidence.ts";
import { extractHtmlToMarkdown } from "../document/extract.ts";
import { redditFeedUrl, extractRedditFeed } from "./reddit.ts";
import { isPypiClientChallenge, pypiProject, renderPypiProject } from "./pypi.ts";
import { assertConversionDepth } from "../document/complexity.ts";
import { formatMinifiedSource } from "../document/source-format.ts";
import { isOpenapiSource } from "../document/openapi.ts";
import {
  requestFollowingRedirects,
  type RedirectDependencies,
} from "../network/network-redirects.ts";
import { validateRemoteUrl, type ValidatedTarget } from "../network/network-policy.ts";
import { redactUrlForDisplay } from "../redact.ts";
import {
  decodeResponse,
  decompressResponse,
  FETCH_MAX_BYTES,
  readResponseBytes,
  responseHeader,
  responseHeaderValues,
  type FetchResponse,
} from "../network/network-transport.ts";

/** Maps challenged npm package pages to the public registry endpoint. */
export function npmRegistryFallbackUrl(rawUrl: string): string | undefined {
  try {
    const url = new URL(rawUrl);

    if (url.protocol !== "https:" || url.hostname !== "www.npmjs.com") return undefined;

    const segments = url.pathname.split("/").filter(Boolean);

    if (segments[0] !== "package" || (segments.length !== 2 && segments.length !== 3)) {
      return undefined;
    }

    const name = segments.length === 3 ? `${segments[1]}/${segments[2]}` : segments[1];

    if (!name || name.includes("\\")) return undefined;

    const registryName = name
      .split("/")
      .map((segment) => encodeURIComponent(segment).replace(/^%40/i, "@"))
      .join("/");

    return `https://registry.npmjs.org/${registryName}/latest`;
  } catch {
    return undefined;
  }
}

/** @deprecated Prefer diagnoseExtraction for explicit extraction-quality signals. */
export function detectAppShell(raw: string, markdown: string): boolean {
  return hasExtractionWarning(diagnoseExtraction(raw, markdown));
}

const REQUEST_TIMEOUT_MS = 20_000;

/** Agent-discovery hints advertised in an HTTP `Link:` header. */
export interface LinkHeaderAgentHints {
  describedBy?: string;
  markdownAlternate?: string;
}

export interface FetchRemoteDependencies extends RedirectDependencies {
  extractHtml?: typeof extractHtmlToMarkdown;
  timeoutMs?: number;
  /** When false, an Anubis interstitial is reported as blocked instead of solved. Defaults to true. */
  solveAnubisChallenges?: boolean;
  /** When false, an AWS WAF challenge is reported as blocked instead of solved. Defaults to true. */
  solveAwsWafChallenges?: boolean;
  /** Resolver used for AWS WAF challenges; defaults to the in-process resolver. */
  awsWafResolver?: AwsWafResolver;
}

/**
 * Returns a usable media type from a response header.
 *
 * Some servers incorrectly emit an equivalent media type more than once (for example,
 * `text/html,text/html; charset=utf-8`). Treat that as the declared type, but reject
 * conflicting media types rather than guessing which representation to parse.
 */
function normalizeContentType(header: string): string | undefined {
  const mediaTypes: string[] = [];
  let current = "";
  let quoted = false;

  for (const character of header) {
    if (character === '"') quoted = !quoted;

    if (character === "," && !quoted) {
      mediaTypes.push(current);
      current = "";
    } else current += character;
  }

  mediaTypes.push(current);
  const normalized: string[] = [];

  for (const value of mediaTypes) {
    const mediaType = value.split(";", 1)[0].trim().toLowerCase();

    if (mediaType) normalized.push(mediaType);
  }

  if (normalized.length === 0 || normalized.some((value) => value !== normalized[0])) {
    return undefined;
  }

  return normalized[0];
}

/** Content types other than `text/*` that web_fetch extracts. */
const ALLOWED_CONTENT_TYPES = new Set([
  "application/json",
  "application/markdown",
  "application/x-markdown",
  "application/x-sh",
  "application/xml",
  "application/xhtml+xml",
]);

/** A response body decoded once so challenge detection and extraction share it. */
interface DecodedBody {
  raw: string;
  contentTypeHeader: string;
  contentType: string;
}

/** Returns the combined Content-Type header value, defaulting to plain text. */
function responseContentTypeHeader(response: FetchResponse): string {
  return responseHeaderValues(response, "content-type").join(", ") || "text/plain";
}

/** Narrows a media type to the HTML variants web_fetch extracts. */
function isHtmlContentType(
  value: string | undefined,
): value is "text/html" | "application/xhtml+xml" {
  return value === "text/html" || value === "application/xhtml+xml";
}

/**
 * Path suffixes whose content is read as plain text when a server labels it
 * `application/octet-stream`. Static hosts commonly serve Markdown documentation
 * with that generic binary type; restricting the exception to these suffixes keeps
 * real binary downloads out of extraction.
 */
const TEXT_DOCUMENT_PATH_PATTERN = /\.(?:md|markdown|mdx|txt)$/i;

/** Narrows a media type to those web_fetch is willing to read. */
function isAllowedContentType(value: string | undefined, pathname: string): value is string {
  if (value === undefined) return false;

  if (value.startsWith("text/") || ALLOWED_CONTENT_TYPES.has(value)) return true;

  return value === "application/octet-stream" && TEXT_DOCUMENT_PATH_PATTERN.test(pathname);
}

/**
 * Identifies a page a bot-protection layer refused to serve.
 *
 * The response carries no page content, so callers may substitute a site index the
 * same page would otherwise have been extracted from.
 */
export class ChallengeBlockedError extends Error {
  constructor(message: string) {
    super(message);
    this.name = "ChallengeBlockedError";
  }
}

/** Throws the established error for a response whose status is not successful. */
function assertSuccessfulResponse(response: FetchResponse): void {
  const status = response.statusCode ?? 0;

  if (isAwsWafChallengeResponse(response)) {
    response.destroy();
    throw new ChallengeBlockedError(
      `web_fetch was blocked by an AWS WAF anti-bot challenge (HTTP ${status}).`,
    );
  }

  if (status >= 200 && status < 300) return;

  const cloudflareChallenge =
    responseHeader(response, "cf-mitigated")?.trim().toLowerCase() === "challenge";

  response.destroy();

  if (cloudflareChallenge) {
    throw new ChallengeBlockedError(
      `web_fetch was blocked by Cloudflare's anti-bot challenge (HTTP ${status}).`,
    );
  }

  const hint =
    status === 404
      ? " Page not found or inaccessible."
      : status === 401 || status === 403
        ? " Access denied or authentication required."
        : "";

  throw new Error(`HTTP ${status}.${hint}`);
}

/**
 * Reads, decompresses, and decodes a response body once.
 * Unsupported charsets fall back to UTF-8.
 *
 * @throws For HTML nesting beyond MAX_CONVERSION_DEPTH; read, cancellation,
 *   and decompression errors propagate
 */
async function decodeResponseBody(
  response: FetchResponse,
  signal: AbortSignal,
  contentTypeHeader: string,
  contentType: string,
): Promise<DecodedBody> {
  const rawBytes = await readResponseBytes(response, FETCH_MAX_BYTES, signal);

  const raw = decodeResponse(
    decompressResponse(rawBytes, responseHeader(response, "content-encoding")),
    contentTypeHeader,
  );

  if (isHtmlContentType(contentType)) assertConversionDepth(raw);

  return { raw, contentTypeHeader, contentType };
}

/**
 * Converts an already-decoded successful response into a complete document.
 *
 * @param target - The validated target associated with the response
 * @param response - The HTTP response whose headers describe the document
 * @param body - The decoded body shared with challenge detection
 * @param signal - Signal used to cancel HTML extraction
 * @param extractHtml - HTML extractor implementation
 * @param allowEmptyContent - Whether an empty document is acceptable
 * @returns The complete extracted document
 */
async function documentFromDecoded(
  target: ValidatedTarget,
  response: FetchResponse,
  body: DecodedBody,
  signal: AbortSignal,
  extractHtml: typeof extractHtmlToMarkdown,
  allowEmptyContent: boolean,
): Promise<CompleteDocument> {
  const { raw, contentType } = body;

  if (!raw.trim() && !allowEmptyContent) {
    throw new Error("web_fetch: Page has no extractable content.");
  }

  const linkHints = parseLinkHeaderForAgentHints(
    responseHeader(response, "link") ?? "",
    target.url,
  );

  let markdown: string;
  let title: string | undefined;
  let fragmentOffsets: Record<string, number> | undefined;
  let fragmentTabs: string[] | undefined;
  let surfaceView: CompleteDocument["surfaceView"];
  let extractor: CompleteDocument["extractor"] = "raw";
  let describedBy: string | undefined = linkHints.describedBy;
  let markdownAlternateUrl: string | undefined = linkHints.markdownAlternate;
  let sourceLanguage: string | undefined;
  let githubReadme = false;
  let noscriptFallback = false;
  const openapiSpec = isOpenapiSource(raw, contentType);

  if (isHtmlContentType(contentType)) {
    const extracted = await awaitWithAbort(extractHtml(raw, target.url), signal);
    markdown = extracted.markdown;
    title = extracted.title;
    fragmentOffsets = extracted.fragmentOffsets;
    fragmentTabs = extracted.fragmentTabs;
    surfaceView = extracted.surfaceView;
    extractor = extracted.extractor;
    githubReadme = extracted.githubReadme === true;
    noscriptFallback = extracted.noscriptFallback === true;
    describedBy = describedBy ?? extracted.describedByLink;
    markdownAlternateUrl = markdownAlternateUrl ?? extracted.markdownAlternateLink;
  } else if (contentType === "application/json") {
    try {
      const parsed: unknown = JSON.parse(raw);

      markdown = `\`\`\`json\n${JSON.stringify(parsed, null, 2)}\n\`\`\``;
      sourceLanguage = "json";
    } catch {
      // Minified or JSON-like bodies are still worth structuring even when they do
      // not parse as strict JSON.
      const formatted = formatMinifiedSource(raw, contentType);

      markdown = formatted?.markdown ?? raw;
      sourceLanguage = formatted?.language;
    }
  } else {
    const formatted = formatMinifiedSource(raw, contentType);

    markdown = formatted?.markdown ?? raw;
    sourceLanguage = formatted?.language;

    const markdownContent = isMarkdownContent(contentType, target.url.pathname);

    if (contentType.startsWith("text/") || markdownContent) {
      fragmentOffsets = lineFragmentOffsets(markdown);

      if (markdownContent) Object.assign(fragmentOffsets, markdownFragmentOffsets(markdown));
    }
  }

  const isHtml = isHtmlContentType(contentType);
  const links = isHtml ? extractDocumentLinks(raw, target.url) : undefined;

  const extractionDiagnostics = isHtml ? diagnoseExtraction(raw, markdown) : undefined;
  let swaggerSpecUrl: string | undefined;

  if (isHtml && !markdown.trim()) {
    const { document } = parseHTML(raw);

    for (const script of document.querySelectorAll("script:not([src])")) {
      const text = script.textContent ?? "";

      const options = /\bSwaggerUIBundle\s*\(\s*\{([^{}]{0,8192})\}/.exec(text)?.[1];

      const match =
        options === undefined
          ? undefined
          : /(?:^|,)\s*url\s*:\s*["']([^"'\\\r\n]+)["']/.exec(options);

      if (!match) continue;

      try {
        const candidate = new URL(match[1], target.url);

        if (
          candidate.origin === target.url.origin &&
          !candidate.username &&
          !candidate.password &&
          !candidate.hash
        ) {
          swaggerSpecUrl = candidate.href;
        }
      } catch {
        // Ignore malformed advertisements.
      }

      break;
    }
  }

  if (
    !markdown.trim() &&
    (!links || (links.internal.length === 0 && links.external.length === 0)) &&
    !allowEmptyContent &&
    !extractionDiagnostics?.botWall &&
    !extractionDiagnostics?.javascriptRequired &&
    !swaggerSpecUrl
  ) {
    throw new Error("web_fetch: Page has no extractable content.");
  }

  // Repository chrome can dwarf a complete, intentionally short README.
  if (extractionDiagnostics && githubReadme && markdown.trim()) {
    extractionDiagnostics.sparseExtraction = false;
  }

  // An authored no-JavaScript fallback is readable content, not a shell artifact.
  if (extractionDiagnostics && noscriptFallback && markdown.trim()) {
    extractionDiagnostics.sparseExtraction = false;
  }

  const shellSuspected = extractionDiagnostics
    ? hasExtractionWarning(
        noscriptFallback
          ? { ...extractionDiagnostics, javascriptRequired: false }
          : extractionDiagnostics,
      )
    : false;

  const etag = responseHeader(response, "etag");
  const lastModified = responseHeader(response, "last-modified");

  return {
    url: target.url.toString(),
    contentType,
    markdown,
    fragmentOffsets,
    fragmentTabs,
    surfaceView,
    title,
    extractor,
    shellSuspected,
    extractionDiagnostics,
    links,
    validators: etag || lastModified ? { etag, lastModified } : undefined,
    markdownPolicyVersion: 2,
    cachedAt: Date.now(),
    llmsTxtDescribedBy: describedBy,
    markdownAlternateUrl,
    noscriptFallback,
    sourceLanguage,
    openapiSpec,
    swaggerSpecUrl,
  };
}

/**
 * Converts a successful HTTP response into a complete document.
 *
 * HTML content is extracted to Markdown, JSON is pretty-printed when valid, and other supported content is returned as trimmed text.
 *
 * @param target - The validated target associated with the response
 * @param response - The HTTP response to process
 * @param signal - Signal used to cancel HTML extraction
 * @param extractHtml - HTML extractor implementation
 * @param allowEmptyContent - Whether an empty document is acceptable
 * @returns The document URL, content type, content, optional title, and extractor type
 * @throws If the response has an unsuccessful status or an unsupported content type
 */
async function documentFromResponse(
  target: ValidatedTarget,
  response: FetchResponse,
  signal: AbortSignal,
  extractHtml: typeof extractHtmlToMarkdown,
  allowEmptyContent = false,
): Promise<CompleteDocument> {
  assertSuccessfulResponse(response);

  const contentTypeHeader = responseContentTypeHeader(response);
  const contentType = normalizeContentType(contentTypeHeader);

  if (!isAllowedContentType(contentType, target.url.pathname)) {
    response.destroy();
    throw new Error(
      `web_fetch does not support ${contentType ?? (contentTypeHeader || "this content type")}.`,
    );
  }

  const body = await decodeResponseBody(response, signal, contentTypeHeader, contentType);

  return documentFromDecoded(target, response, body, signal, extractHtml, allowEmptyContent);
}

/** Reads the public JSON substitute in the same admission slot and deadline as the page. */
async function fetchPypiProject(
  project: NonNullable<ReturnType<typeof pypiProject>>,
  signal: AbortSignal,
  dependencies: FetchRemoteDependencies,
): Promise<CompleteDocument | undefined> {
  try {
    const validate = dependencies.validateUrl ?? validateRemoteUrl;
    const headers = { Accept: "application/json" };
    const { target, response } = await requestFollowingRedirects(
      project.apiUrl,
      signal,
      {
        ...dependencies,
        cookies: undefined,
        persistentHeaders: headers,
        validateUrl: async (value) => {
          const url = new URL(value);

          if (url.origin !== project.apiUrl.origin || url.username || url.password) {
            throw new Error("Cross-origin PyPI API redirect refused.");
          }

          return validate(url);
        },
      },
      headers,
    );

    assertSuccessfulResponse(response);
    const contentTypeHeader = responseContentTypeHeader(response);

    if (normalizeContentType(contentTypeHeader) !== "application/json") {
      response.destroy();

      return;
    }

    const { raw } = await decodeResponseBody(
      response,
      signal,
      contentTypeHeader,
      "application/json",
    );
    const rendered = renderPypiProject(raw, project);

    if (!rendered) return;

    return {
      ...rendered,
      url: target.url.href,
      contentType: "text/markdown",
      extractor: "raw",
      shellSuspected: false,
      representationFallback: "pypi-api",
      fragmentOffsets: markdownFragmentOffsets(rendered.markdown),
      fragmentTabs: [],
      cachedAt: Date.now(),
    };
  } catch (error) {
    if (signal.aborted) throw error;
    // An unavailable or unusable API response does not replace a blocked page.
  }
}

/**
 * Converts one acquisition response into a document, solving a same-origin
 * Anubis interstitial at most once before extraction.
 *
 * @param target - The validated target associated with the response
 * @param response - The HTTP response to process
 * @param signal - Signal used to cancel extraction and challenge solving
 * @param extractHtml - HTML extractor implementation
 * @param allowEmptyContent - Whether an empty document is acceptable
 * @param dependencies - Fetch dependencies, including the acquisition cookie jar
 * @param allowSolve - Whether an Anubis challenge may be solved on this pass
 * @returns The complete extracted document
 */
async function documentFromAcquisition(
  target: ValidatedTarget,
  response: FetchResponse,
  signal: AbortSignal,
  extractHtml: typeof extractHtmlToMarkdown,
  allowEmptyContent: boolean,
  dependencies: FetchRemoteDependencies,
  allowSolve: boolean,
): Promise<CompleteDocument> {
  const status = response.statusCode ?? 0;
  const contentTypeHeader = responseContentTypeHeader(response);
  const contentType = normalizeContentType(contentTypeHeader);

  const reddit403 =
    allowSolve &&
    status === 403 &&
    target.url.protocol === "https:" &&
    ["reddit.com", "www.reddit.com", "old.reddit.com"].includes(target.url.hostname) &&
    !target.url.username &&
    !target.url.password &&
    !target.url.port &&
    isHtmlContentType(contentType);

  const pypi = allowSolve && isHtmlContentType(contentType) ? pypiProject(target.url) : undefined;
  const pypi403 = status === 403 && pypi !== undefined;

  if (!reddit403 && !pypi403) assertSuccessfulResponse(response);

  if (
    allowSolve &&
    ((status >= 200 && status < 300) || reddit403 || pypi403) &&
    isHtmlContentType(contentType)
  ) {
    const body = await decodeResponseBody(response, signal, contentTypeHeader, contentType);

    if (pypi && isPypiClientChallenge(body.raw)) {
      const substitute = await fetchPypiProject(pypi, signal, dependencies);

      return (
        substitute ?? {
          url: target.url.href,
          contentType,
          markdown: "",
          extractor: "basic",
          shellSuspected: true,
          extractionDiagnostics: { ...diagnoseExtraction(body.raw, ""), botWall: true },
        }
      );
    }

    if (pypi403) assertSuccessfulResponse(response);

    if (reddit403 && !diagnoseExtraction(body.raw, "").botWall) assertSuccessfulResponse(response);

    const blocked = reddit403
      ? await documentFromDecoded(target, response, body, signal, extractHtml, allowEmptyContent)
      : undefined;

    if (reddit403 && !blocked?.extractionDiagnostics?.botWall) assertSuccessfulResponse(response);

    if (!reddit403 && dependencies.solveAnubisChallenges !== false && hasAnubisMarkers(body.raw)) {
      const challenge = parseAnubisChallenge(body.raw, target.url);

      if (challenge) {
        let passed: Awaited<ReturnType<typeof solveAnubisChallenge>>;

        try {
          passed = await solveAnubisChallenge({
            challenge,
            pageUrl: target.url,
            raw: body.raw,
            dependencies,
            signal,
          });
        } catch (error) {
          if (signal.aborted || (error instanceof Error && error.name === "AbortError")) {
            throw error;
          }

          return documentFromDecoded(
            target,
            response,
            body,
            signal,
            extractHtml,
            allowEmptyContent,
          );
        }

        return documentFromAcquisition(
          passed.target,
          passed.response,
          signal,
          extractHtml,
          allowEmptyContent,
          dependencies,
          false,
        );
      }

      // An unsolvable challenge, denial, or error page is returned as blocked.
      return documentFromDecoded(target, response, body, signal, extractHtml, allowEmptyContent);
    }

    const redditPass = redditChallengeUrl(body.raw, target.url);

    if (redditPass) {
      try {
        const passed = await requestFollowingRedirects(redditPass, signal, dependencies);

        if (
          passed.target.url.origin === target.url.origin &&
          passed.target.url.pathname === target.url.pathname
        ) {
          // The handshake query contains a token; never expose or cache it as the document URL.
          return await documentFromAcquisition(
            { ...passed.target, url: target.url },
            passed.response,
            signal,
            extractHtml,
            allowEmptyContent,
            dependencies,
            false,
          );
        }

        passed.response.destroy();
      } catch (error) {
        if (signal.aborted || (error instanceof Error && error.name === "AbortError")) throw error;
        // An unsupported or refused challenge falls back to the blocked document.
      }
    }

    return (
      blocked ?? documentFromDecoded(target, response, body, signal, extractHtml, allowEmptyContent)
    );
  }

  return documentFromResponse(target, response, signal, extractHtml, allowEmptyContent);
}

/**
 * Validates that a URL string is an absolute http or https URL.
 *
 * @param value - The URL string to validate
 * @returns The parsed URL object
 * @throws If the URL is invalid or not http(s)
 */
function assertAbsoluteHttpUrlForFetch(value: string): URL {
  let url: URL;

  try {
    url = new URL(value);
  } catch {
    throw new Error("web_fetch received an invalid URL.");
  }

  if (url.protocol !== "http:" && url.protocol !== "https:") {
    throw new Error(`web_fetch only supports http(s) URLs: ${redactUrlForDisplay(url)}`);
  }

  return url;
}

/**
 * Attempts one WAF token resolution while preserving caller cancellation.
 * Solver failures are intentionally converted into the normal blocked path.
 */
async function resolveAwsWafToken(
  resolver: AwsWafResolver,
  target: ValidatedTarget,
  signal: AbortSignal,
  network: RedirectDependencies,
  budgetMs: number,
): Promise<AwsWafSolution | undefined> {
  if (budgetMs <= 0) return undefined;

  const controller = new AbortController();
  const timeout = setTimeout(() => controller.abort(), budgetMs);
  const resolverSignal = AbortSignal.any([signal, controller.signal]);

  try {
    return await awaitWithAbort(
      resolver.resolve({ url: target.url, signal: resolverSignal, network }),
      resolverSignal,
    );
  } catch (error) {
    if (signal.aborted) throw error;

    return undefined;
  } finally {
    clearTimeout(timeout);
  }
}

/**
 * Fetches a URL and returns the complete document with extracted content.
 *
 * @param rawUrl - The URL to fetch
 * @param signal - Optional abort signal to cancel the request
 * @param dependencies - Dependencies for network policy validation, transport, and HTML extraction
 * @returns The complete document with extracted markdown content
 * @throws If the request times out, is cancelled, or encounters an error
 */
async function fetchDocument(
  rawUrl: string,
  signal: AbortSignal | undefined,
  dependencies: FetchRemoteDependencies,
  cached?: CompleteDocument,
  allowEmptyContent = false,
  retryRepresentationMiss = true,
  preferHtml = false,
): Promise<{ document: CompleteDocument; revalidated: boolean }> {
  assertAbsoluteHttpUrlForFetch(normalizeGitHubRawUrl(rawUrl));
  const controller = new AbortController();
  const timeoutMs = dependencies.timeoutMs ?? REQUEST_TIMEOUT_MS;
  const deadline = Date.now() + timeoutMs;
  const extractHtml = dependencies.extractHtml ?? extractHtmlToMarkdown;
  let timedOut = false;

  const timeout = setTimeout(() => {
    timedOut = true;
    controller.abort();
  }, timeoutMs);

  const cancel = () => controller.abort();
  signal?.addEventListener("abort", cancel, { once: true });

  if (signal?.aborted) cancel();
  let release: (() => void) | undefined;
  const conditionalHeaders: Record<string, string> = {};

  if (cached?.validators?.etag) conditionalHeaders["If-None-Match"] = cached.validators.etag;

  if (cached?.validators?.lastModified) {
    conditionalHeaders["If-Modified-Since"] = cached.validators.lastModified;
  }

  // Cookies live only for this acquisition; challenge handshakes never persist or
  // cross into another fetch.
  const requestDependencies: FetchRemoteDependencies = {
    ...dependencies,
    cookies: dependencies.cookies ?? new CookieJar(),
    persistentHeaders: preferHtml
      ? {
          ...dependencies.persistentHeaders,
          Accept: "text/html, text/plain;q=0.9, */*;q=0.1",
        }
      : dependencies.persistentHeaders,
  };

  try {
    release = await acquisitionAdmission.acquire(controller.signal);
    const requestUrl = normalizeGitHubRawUrl(rawUrl);

    let { target, response } = await requestFollowingRedirects(
      requestUrl,
      controller.signal,
      requestDependencies,
      preferHtml
        ? { ...conditionalHeaders, Accept: "text/html, text/plain;q=0.9, */*;q=0.1" }
        : conditionalHeaders,
    );

    // Some servers route Markdown negotiation to a missing representation even
    // though their HTML page exists (for example, Redis documentation URLs).
    // Retry only these representation-related statuses, through the same
    // validated redirect/network boundary, with HTML preferred. Callers that probe
    // for one exact representation opt out: HTML from that URL is never the
    // representation they are looking for.
    if (retryRepresentationMiss && [404, 406].includes(response.statusCode ?? 0)) {
      response.destroy();
      ({ target, response } = await requestFollowingRedirects(
        target.url,
        controller.signal,
        requestDependencies,
        { Accept: "text/html, text/plain;q=0.9, */*;q=0.1" },
      ));
    }

    // Some sites distinguish a documentation page from the same path with a
    // trailing slash. Retry only once, after representation negotiation fails.
    if (
      retryRepresentationMiss &&
      response.statusCode === 404 &&
      target.url.pathname !== "/" &&
      target.url.pathname.endsWith("/")
    ) {
      const alternate = new URL(target.url);
      alternate.pathname = alternate.pathname.slice(0, -1);
      response.destroy();
      ({ target, response } = await requestFollowingRedirects(
        alternate,
        controller.signal,
        requestDependencies,
        { Accept: "text/html, text/plain;q=0.9, */*;q=0.1" },
      ));
    }

    if (
      response.statusCode !== undefined &&
      responseHeader(response, "cf-mitigated")?.trim().toLowerCase() === "challenge"
    ) {
      const fallbackUrl = npmRegistryFallbackUrl(rawUrl);

      if (fallbackUrl) {
        response.destroy();
        ({ target, response } = await requestFollowingRedirects(
          fallbackUrl,
          controller.signal,
          requestDependencies,
        ));
      }
    }

    if (
      isAwsWafChallengeResponse(response) &&
      requestDependencies.solveAwsWafChallenges !== false
    ) {
      const resolver = requestDependencies.awsWafResolver ?? nativeAwsWafResolver;

      if (resolver) {
        response.destroy();

        const solution = await resolveAwsWafToken(
          resolver,
          target,
          controller.signal,
          requestDependencies,
          Math.floor(Math.max(0, deadline - Date.now()) / 2),
        );

        if (solution) {
          const stored = requestDependencies.cookies?.set(
            AWS_WAF_TOKEN_COOKIE,
            solution.token,
            target.url,
          );

          if (stored) {
            // Retry once inside the same validated redirect and cookie boundary.
            // Keep the browser identity that earned the token, and report a
            // second challenge as blocked instead of looping.
            const retryDependencies = solution.userAgent
              ? { ...requestDependencies, userAgent: solution.userAgent }
              : requestDependencies;

            ({ target, response } = await requestFollowingRedirects(
              target.url,
              controller.signal,
              retryDependencies,
              preferHtml ? { Accept: "text/html, text/plain;q=0.9, */*;q=0.1" } : {},
            ));
          }
        }
      }
    }

    if (response.statusCode === 304 && cached) {
      response.destroy();
      const etag = responseHeader(response, "etag") ?? cached.validators?.etag;

      const lastModified =
        responseHeader(response, "last-modified") ?? cached.validators?.lastModified;

      return {
        document: {
          ...cached,
          validators: etag || lastModified ? { etag, lastModified } : undefined,
          cachedAt: Date.now(),
        },
        revalidated: true,
      };
    }

    const requestedFeed = redditFeedUrl(rawUrl);
    const finalFeed = redditFeedUrl(target.url.href);

    const eligibleFeed =
      requestedFeed && finalFeed && requestedFeed.toLowerCase() === finalFeed.toLowerCase()
        ? requestedFeed
        : undefined;

    const document = await documentFromAcquisition(
      target,
      response,
      controller.signal,
      extractHtml,
      allowEmptyContent,
      requestDependencies,
      true,
    );

    const feedUrl = document.extractionDiagnostics?.botWall ? eligibleFeed : undefined;

    if (feedUrl) {
      try {
        const feed = await requestFollowingRedirects(
          feedUrl,
          controller.signal,
          requestDependencies,
        );

        const type = normalizeContentType(responseContentTypeHeader(feed.response));

        if (
          feed.target.url.hostname === "www.reddit.com" &&
          feed.target.url.protocol === "https:" &&
          feed.response.statusCode === 200 &&
          type === "application/atom+xml"
        ) {
          const body = await decodeResponseBody(
            feed.response,
            controller.signal,
            responseContentTypeHeader(feed.response),
            type,
          );

          const markdown = extractRedditFeed(body.raw, feedUrl);

          if (markdown) {
            return {
              document: {
                url: document.url,
                contentType: type,
                markdown,
                extractor: "raw",
                shellSuspected: false,
                cachedAt: Date.now(),
              },
              revalidated: false,
            };
          }
        } else feed.response.destroy();
      } catch (error) {
        if (controller.signal.aborted) throw error;
        // Reddit's anonymous feed may be unavailable or rate limited.
      }
    }

    return { document, revalidated: false };
  } catch (error) {
    if (timedOut) throw new Error(`web_fetch timed out after ${timeoutMs / 1000} seconds.`);

    if (signal?.aborted) throw new Error("web_fetch was cancelled.");
    throw error;
  } finally {
    release?.();
    clearTimeout(timeout);
    signal?.removeEventListener("abort", cancel);
  }
}

/**
 * Fetches a complete document for one URL.
 *
 * @param allowEmptyContent - Whether an empty body is acceptable
 * @param retryRepresentationMiss - Whether a 404/406 may be retried as HTML. Probe
 *   callers that want one exact representation pass false.
 */
export async function fetchCompleteDocument(
  rawUrl: string,
  signal: AbortSignal | undefined,
  dependencies: FetchRemoteDependencies,
  allowEmptyContent = false,
  retryRepresentationMiss = true,
  preferHtml = false,
): Promise<CompleteDocument> {
  return (
    await fetchDocument(
      rawUrl,
      signal,
      dependencies,
      undefined,
      allowEmptyContent,
      retryRepresentationMiss,
      preferHtml,
    )
  ).document;
}

/** Revalidates a stale representation with its ETag and Last-Modified validators. */
export async function revalidateCompleteDocument(
  rawUrl: string,
  cached: CompleteDocument,
  signal: AbortSignal | undefined,
  dependencies: FetchRemoteDependencies,
): Promise<{ document: CompleteDocument; revalidated: boolean }> {
  return fetchDocument(rawUrl, signal, dependencies, cached);
}

/**
 * Fetches a URL and returns a slice of the content starting at the given offset.
 *
 * @param rawUrl - The URL to fetch
 * @param offset - The character offset to start slicing from
 * @param maxCharacters - The maximum number of characters to return
 * @param signal - Optional abort signal to cancel the request
 * @param dependencies - Dependencies for network policy validation, transport, and HTML extraction
 * @returns The sliced fetch result with content and metadata
 */
export async function fetchRemoteContent(
  rawUrl: string,
  offset: number,
  maxCharacters: number,
  signal: AbortSignal | undefined,
  dependencies: FetchRemoteDependencies = {},
): Promise<FetchResult> {
  return sliceCompleteDocument(
    await fetchCompleteDocument(rawUrl, signal, dependencies),
    offset,
    maxCharacters,
  );
}
