# Architecture

This guide records invariants for independently published Pi packages. See each package README for user-facing behavior and [development.md](development.md) and [releasing.md](releasing.md) for contributor procedures.

## Package boundaries

Extensions load directly from `src/index.ts`; content-only packages declare prompt templates or themes in their manifest. Each package owns its runtime dependencies and can be installed without the rest of the workspace. Pi APIs are peers supplied by the host. The workspace provides a locked development resolution and verifies that packed packages load after installation.

`pi-web-fetch` and `pi-web-search` contain byte-identical copies of `cache.ts`, `inflight.ts`, and `render.ts`. `tests/repository-contract.test.ts` detects drift. Both caches publish disk entries by atomically renaming a private, exclusively created temporary file. A failed write leaves the in-memory entry usable and does not touch a colliding temporary file. Extract a shared runtime package only if another consumer appears or synchronized maintenance becomes materially burdensome. Do not extract only part of web-fetch's validate–resolve–pin–redirect security boundary.

## Web fetch trust boundary

```mermaid
flowchart LR
  A[Arguments] --> B[Schema and bounds] --> C[Cache / coalescing]
  C --> D[Validate URL] --> E[Resolve DNS] --> F[Reject non-global addresses]
  F --> G[Request pinned address] --> H{Redirect?}
  H -- yes --> D
  H -- no --> I[Bound bytes and media type] --> J[Extract]
  J --> K[Cache complete document] --> L[Select and slice output]
```

The validated address is passed to the transport while the original hostname remains available for TLS and HTTP host validation. Every redirect repeats validation and receives a new pinned target. Resolution, transport, extraction, queueing, retries, and backoff are timeout- and caller-cancellation-aware. Raw responses, retry bodies, extracted content, and output are bounded.

Public GitLab.com file links are normalized to raw file routes. For HTML pages, same-origin advertised Markdown and documented Next.js and Vercel Markdown endpoints can provide a preferred representation; these probes use the validated transport, restrict every redirect to the original origin, and fall back to the primary page on failure. Markdown representations retain the discovered index and are marked as alternatives.

The cache stores the complete extracted document; focused selection derives a separate view without mutating it. Entries record the representation-policy version that produced them. Fresh entries from an older Markdown representation policy may still be served; stale entries take the migration path instead of conditional revalidation. Persisted HTML extractions with an outdated extraction-cache version are discarded even if fresh; raw documents are unaffected. When an explicit URL tab matches an unambiguous surface control and sibling panes, extraction also stores a separately derived surface view; output identifies omitted surfaces and continuation offsets apply to that view. Only confirmed fragment-selected views have their own cache keys. The canonical document records a bounded inventory of HTML tab IDs so ordinary anchors and raw responses can reuse the fragmentless entry without masking a tab selection. Fragments are never sent over the network. Fresh entries are hits. Stale entries may be conditionally revalidated for a bounded window using `ETag` or `Last-Modified`; `304` refreshes the canonical entry. Evidence distinguishes hits, revalidations, and misses.

HTTPS requests prefer HTTP/2 over a connection pinned to the validated address; TLS still verifies the original hostname. If TLS succeeds without selecting HTTP/2, the transport falls back to HTTP/1.1 before sending the request. Failures after dispatch do not trigger a protocol fallback; a connection attempt can still fail over to another validated address. Both transports share the same validation, redirect, cookie, retry, limit, and cancellation boundary.

Retryable `429` and `503` responses honor `Retry-After` up to the retry budget or use capped jittered backoff with a fixed attempt limit; longer advertised delays return the response without retrying early. Origin coordination bounds concurrent request starts, while a process-wide admission queue bounds complete document acquisitions to 16 active and 128 waiting. The acquisition deadline and caller cancellation include queueing; an acquisition holds its slot through response reading and extraction. Unused redirect and error bodies are destroyed rather than drained.

A linear preflight bounds HTML nesting before challenge parsing or extraction. The basic fallback must not reparse rejected markup. Keep depth accounting aligned with linkedom for omitted end tags and foreign content; the regression tests cover parser edge cases. The preflight bounds nesting, not every source of synchronous extraction cost.

HTML evidence distinguishes JavaScript-required pages, bot walls, consent interstitials, and sparse extraction. When script-only markup yields an empty, sparse, or notice-only extraction, the page's authored no-JavaScript fallback is extracted instead, but only when it is materially longer than the primary result; readable pages are never replaced by fallback navigation or notices, and the result is marked as a no-JavaScript fallback. Links are bounded metadata only; unsafe schemes and credentials are rejected, and links are never traversed implicitly. Challenge handling stays within the same transport boundary.

### Web fetch challenges

In-process Anubis proof-of-work interstitials are solved inside the same boundary: challenge and pass requests reuse the pinned transport, a server-provided WebAssembly module runs in a worker thread terminated on cancellation with allowlisted imports and a byte/time budget, and cookies live in memory for one acquisition. Methods or extensions outside the in-process set report the standard block.

AWS WAF solving runs in-process by default: the resolver fetches the challenged page and challenge metadata through the same validated, pinned, bounded transport and per-acquisition cookie jar, builds browser fingerprint signals, solves the advertised proof of work in a bounded worker terminated on cancellation, and posts the solution. The returned token is validated, stored in the per-acquisition cookie jar, and used for one retry through the same redirect and pinned transport with the browser identity that earned it. The resolver does not execute the downloaded challenge script, launch a browser, or use an alternate TLS transport. A failing or invalid solve degrades to the standard block or documentation-index fallback.

Reddit's supported challenge uses a bounded string operation and a validated same-page GET, without executing the supplied script. The pass uses the same transport, deadline, and cookie jar; its parameters are excluded from the document URL. Unknown variants remain blocked and may fall back to the public Atom feed.

A blocked Reddit post may fall back to its public Atom feed through the same transport and deadline. Failures retain the block; successful feeds disclose incomplete, flat comments and do not reuse HTML validators. Exact Packit Copr job routes may use the corresponding public API, and an empty Swagger UI may use a literal same-origin advertised specification. The result records these substitutes in structured provenance; Swagger also displays a notice. Exact PyPI project and release routes that return a recognized client challenge may use their public JSON API; the API request shares the page's admission slot and deadline but sends no challenge cookies. Redirects for these API and specification substitutes remain origin-restricted and use the validated transport, and substitute validators do not revalidate the original page.

The blocked-address table in `packages/pi-web-fetch/src/network/network-policy.ts` follows the [IANA IPv4](https://www.iana.org/assignments/iana-ipv4-special-registry/iana-ipv4-special-registry.xhtml) and [IPv6](https://www.iana.org/assignments/iana-ipv6-special-registry/iana-ipv6-special-registry.xhtml) special-purpose registries. Review it at least quarterly, record the date beside the table, and update endpoint fixtures from reviewed registry data. Registry changes require a security review preserving DNS-answer validation, address pinning, and redirect revalidation.

## Web search boundary

```mermaid
flowchart LR
  A[Query schema] --> B[Runtime limits] --> C[Cache / coalescing]
  C --> D[Brave web request] --> E[Bound and normalize]
  E --> F{No usable results?}
  F -- yes --> G[Optional Brave Answers fallback]
  F -- no --> H[Format output]
  G --> H
  H --> I{Within Pi limits?}
  I -- yes --> K[Return output]
  I -- no --> J[Private temporary file]
```

The API key is read at request time and excluded from cache keys, output, and errors. Provider redirects are refused, and untrusted HTTP error bodies are discarded without exposing their contents. Web search runs first; when it returns no usable results, the extension optionally tries Brave Answers using its separate key. Answers uses Brave's chat-completions endpoint through the same bounded, timeout- and cancellation-aware transport, parsing SSE citation and usage tags into generated-answer metadata rather than search-result evidence. The two request types are separately cached; Answers failures do not conceal cancellation. Neither mode fetches result URLs. Generated answers remain untrusted and do not imply correctness. Answers fallback is controlled solely by availability of its separate API key. Large formatted results use a package-owned temporary directory and are removed after write failure or session shutdown.

Both web tools declare output schemas for structured results. Structured fetch output contains a bounded content chunk with its own continuation offset; JSON escaping may shorten that chunk relative to the text view. Structured search output distinguishes retrieved sources from generated answers and reports omitted payloads with a private full-text file path. Structured output must not exceed byte limits or leak content suppressed from blocked pages.

## Provider requests

`pi-opencode-free` delegates streaming to Pi's OpenAI completions implementation. It discovers zero-cost OpenAI chat and Responses catalog entries and uses the gateway's chat translation for both; Responses-specific compatibility flags are not forwarded to the chat adapter. The provider-scoped adapter applies the free-tier request contract after any caller payload hook, including tool-free compaction and branch-summary requests. It preserves caller instrumentation, cancellation, usage accounting, system prompt, and tools. Pi's native free-usage error passes through unchanged. OpenCode's `Retry-After` delay is not treated as a quota reset time.

The provider registers the OpenCode inference endpoint with the public token and reads no endpoint, API-key, or client-version environment overrides. It advertises a bundled client version (`CLIENT_VERSION`) in the user agent as client identification only, reviewed manually when the upstream client changes; registration, discovery, and inference make no version request and no installer or binary is downloaded or executed. The advertised string is a compatibility value, not evidence of third-party-client support or an exemption from service limits.

Discovery follows Pi's four-hour refresh interval, requiring both `checkedAt` and `lastModified` before skipping network access. The persisted entry keeps the visible live selection in `models` and the complete validated free-metadata projection in the provider-owned `catalog` field, with Pi's standard `etag` and `lastModified` fields. Conditional pi.dev requests send `If-None-Match` only when a nonempty metadata body backs the validator; a `304` reuses that body while still applying the refreshed live selection. This retains metadata for models that were not previously live. A `200` replaces metadata and validators; `404`/`501` record an empty overlay with `lastModified: 0` and clear the validator. Other HTTP failures preserve the cached body and validators, advance `checkedAt`, and surface a bounded refresh error, matching Pi; without prior `lastModified`, those failures remain immediately retryable. Transport, parsing, timeout, and cancellation failures do not advance freshness. Forced refresh ignores freshness, never offline mode or cancellation. Snapshots are endpoint-scoped, and memory retains only the latest snapshot, including when persistence is unavailable.

The experimental transport uses Node HTTPS with a gateway-compatible cipher list for `https://opencode.ai/inference/` only. The complete legacy suite list and its ordering are retained because removing either tested subset caused the gateway to reject requests; do not trim it without a live compatibility test. The cipher ordering follows the reported Node approach in `pi-bansos` 0.8.1; compatibility is not guaranteed. A keep-alive agent reuses inference connections and is destroyed on session shutdown. Requests do not follow redirects or replay, strip hop-by-hop request headers, propagate cancellation, and stream responses. Pi owns retry budgeting and backoff; upstream statuses, headers, and bodies are forwarded. Other origins and paths use the original fetch unchanged, and explicit caller fetch implementations retain precedence. No subprocess or external runtime is required.

Session identifiers use the clock for their timestamp and cryptographic seed material for their suffix. The provider persists an identity privately below the Pi agent directory and reuses it for a local thirty-day retention window with two days of future-clock tolerance. Persistence is best-effort, and temporary writes are atomic and cleaned up after failure. Neither persistence nor the retention window guarantees service access or resets limits.

The adapter keeps Pi's system prompt and tools while applying the provider's streaming request shape. For tool-free requests, any compatibility-only tool declaration must not become an executable tool call: the adapter reports an error if the model calls it. See [historical observations](compatibility.md#historical-gateway-observations) for the limits of past compatibility checks.

## Compaction on free-tier models

`pi-opencode-free` handles compaction and `/tree` summaries only for its own provider. It defers to Pi when the whole summary request would leave the session's resolved token reserve. Otherwise it summarizes bounded segments at message boundaries, then reduces them into one checkpoint. Segment and reduction budgets follow the selected model's context window and leave room for output; an oversized message is trimmed with a marker. The handler keeps the selected model, does not change the session thinking level, and does not set reasoning on its summary requests. Pi still clamps each request's output to the available context.

Preserve Pi's checkpoint semantics: summarize a split-turn prefix separately, carry forward the previous checkpoint and cumulative file tracking where applicable, and total usage across requests. Branch summaries reuse Pi's entry preparation and preserve the user's choice not to summarize or to replace the default instructions. Copied prompts and file-list helpers are checked against the installed Pi version by `packages/pi-opencode-free/tests/pi-prompts.test.ts`.

A still-truncated intermediate digest or ordinary failure falls back to Pi. A truncated final checkpoint gets one concise retry; if it is still truncated, cancel compaction or navigation rather than persisting it. Abort cancels either operation, and summary requests do not execute tools.

## Command recognition and approvals

`pi-gate` reads command-text rules from `gate.json` and never remembers dialog approvals. A bounded, non-executing recognizer applies word boundaries to simple literal commands and excludes inert `echo`/`printf` argument text and comments. Restrictive flag and numeric suffixes retain prefix coverage; allow exceptions require complete words and cannot suppress another simple command. Pipelines, redirects, expansions, opaque script arguments, malformed quoting, oversized inputs, and rules containing shell syntax retain conservative substring matching. This recognizer is not a Bash parser or sandbox. Persistent exceptions are explicit `allow` rules. Approval dialogs are serialized, cancellation-aware, and revalidate policy after the user responds; policy changes and session starts invalidate pending dialogs.

## Data flow invariants

Keep acquisition, canonical storage, selection, and presentation separate. Cache complete bounded source representations and derive focused or ranked views locally. For Markdown responses and `.md` or `.markdown` files served as plain text or generic binary data, simple embedded HTML tables with text and inline code are converted in a derived view before resolving named fragments, focusing, or applying offsets. Source line and column fragments and their continuations use the unconverted text. Complex tables and code examples are left intact. Derived views report selected or omitted content, preserve source order when practical, and retain deterministic continuation offsets. Relevance and extraction signals describe processing, not source authority or calibrated confidence.

All network optimizations—including revalidation, retries, metadata probes, and redirects—must use the complete transport security boundary. Do not add a client that skips validation, pinning, limits, cancellation, or redirect checks. Expensive rendering and autonomous multi-page traversal are not implicit fallbacks.
