# Changelog

All notable changes to this project will be documented in this file.

The format is based on [Keep a Changelog](https://keepachangelog.com/en/2.0.0/),
and this project adheres to [Semantic Versioning](https://semver.org/spec/v2.0.0.html).

## [Unreleased]

## [0.18.4] - 2026-12-27

### Fixed

- Report empty client-rendered app shells as requiring JavaScript instead of failing with a generic extraction error.
- Show continuation notices in the warning color in both collapsed and expanded fetch results, even when a chunk ends inside a code block.
- Accept shell scripts served as `application/x-sh` and display scripts served as `application/x-sh`, `text/x-sh`, or `text/x-shellscript` literally instead of interpreting their syntax as Markdown.

## [0.18.3] - 2026-12-11

### Fixed

- Improve compatibility with HTTPS sites by preferring HTTP/2 and falling back to HTTP/1.1 when needed.
- Show simple HTML tables embedded in Markdown as readable tables instead of raw tags, including `.md` and `.markdown` files served as plain text or generic binary data.
- Show package descriptions from a supported registry's public API when a project or release page returns a client challenge.

## [0.18.2] - 2026-12-01

### Fixed

- Fetch only the selected panel for fragment-linked tabs, such as AppSales charts, without skipping the first entry or spilling into other panels. Ordinary anchors still reuse the cached full page.
- Ignore explicitly hidden HTML, including hidden page bodies, and avoid returning sparse interface text as page content when a scripted main region is empty. Refetch older cached HTML so it does not retain the discarded text.
- Update Defuddle to 0.19.13 to better preserve table captions, figure links, and Markdown list formatting.

### Security

- Create private cache temporary files exclusively so a write cannot overwrite or remove an existing temporary file.
- Pick up Defuddle's fix for unsafe serialization of MathML title elements.

## [0.18.1] - 2026-11-23

### Fixed

- Read a page's authored no-JavaScript fallback when script-only markup leaves the extraction empty or sparse, instead of returning stray interface text.
- Preserve conditional revalidation for stale pages cached under the current Markdown-preference policy while migrating older entries once.
- Discover documentation indexes from deeper URL ancestors and filter Android BOM pages to the requested version.
- Preserve HTML representation preferences across redirects, keep Android BOM selections isolated in the cache, and avoid treating readable fallback content as a markup shell.

## [0.18.0] - 2026-11-20

### Added

- Fetch GitLab.com file links as raw source, and prefer available Markdown versions of documentation pages.

### Changed

- Use Pi's configured expand-key hint when displaying collapsed fetch output.
- Preserve selected tab views when a Markdown representation is unavailable for tab-scoped pages, and use accurate notices for derived Markdown substitutions.

### Fixed

- Preserve section headings when a query selects a later passage from a long section.
- Match dotted API identifiers literally within longer queries, and clarify that focused results can omit relevant content.
- Preserve nested `/-/blob/` path segments when normalizing GitLab file URLs.
- Match hyphenated dotted filenames such as `package-lock.json` in focused queries.

## [0.17.1] - 2026-11-18

### Changed

- Restore codemode access to structured fetch results with Pi 0.99.0 or newer.
- Return Packit Copr API data without a verbose substitution notice, while preserving the source URL and structured provenance.

### Fixed

- Preserve selected documentation surfaces in HTML fragments and when tab controls use multiple supported attribute mappings.
- Recognize standard Swagger UI initializers and retain index notices when a visible link points to a different index.
- Honor explicitly selected documentation surfaces when supported by the page, rather than mixing unrelated surface instructions.
- Extract plain-text GitHub repository READMEs without the file-listing table.
- Avoid redundant discovered index notices when the visible page already links to a same-site documentation index.
- Retrieve Packit Copr job data without an API key and advertised Swagger specifications from otherwise empty app pages.
- Explain when an empty page requires JavaScript instead of reporting a generic extraction error.
- Solve supported Anubis challenges that declare no extensions as `null`.
- Fetch slash-sensitive pages when a trailing slash returns 404 but the page exists without it.
- Report page errors after a solved Anubis challenge instead of incorrectly reporting a bot block.

## [0.17.0] - 2026-11-12

### Changed

- **Breaking:** `web_fetch` requires Pi 0.99.0 or newer and can no longer be called by other tools, including codemode; use direct model calls instead.

### Fixed

- Solve supported Reddit JavaScript challenges and try the public post feed when a challenge remains blocked.
- Return the rendered README instead of repository file listings on GitHub repository pages when a README is available, without misclassifying short READMEs as sparse pages.

## [0.16.5] - 2026-11-10

### Fixed

- Exclude explicitly hidden elements from the basic HTML extraction fallback.
- Sanitize unsafe links and event handlers in HTML retained in extracted Markdown.
- Accept pages whose optional end tags are omitted, such as documentation with unclosed `p`, `li`, and `td` elements, instead of rejecting them as excessively nested.
- Reject markup whose intervening elements keep an optional end tag open, matching the depth the parser actually builds, so deeply nested pages are refused instead of freezing extraction.
- Reject deeply nested SVG and MathML markup that uses HTML integration points or slashes in unquoted attribute values to bypass the depth preflight.

## [0.16.4] - 2026-11-09

### Fixed

- Close unused redirect and error responses promptly, including stalled responses.
- Avoid retrying before a server's longer requested delay.
- Bound concurrent page acquisitions, including slow downloads, and reject requests when the waiting queue is full.

## [0.16.3] - 2026-11-01

### Fixed

- Improve focus queries for identifiers, common words, word variants, HTML headings, and oversized content.
- Keep fragment-focused continuation offsets on the same view.
- Shorten focus, error, fallback, and end-of-results notices.

## [0.16.2] - 2026-10-30

### Changed

- Remove the package's Node.js engine restriction; Node.js 24 remains the tested runtime.
- Clarify the model-facing tool description to reflect support for public URLs beyond webpages.

## [0.16.1] - 2026-10-28

### Changed

- Show focus queries in tool calls, and display expansion and continuation notices with clearer spacing.

## [0.16.0] - 2026-10-28

### Added

- Automatically resolve supported AWS WAF challenges when fetching pages.

## [0.15.0] - 2026-10-28

### Added

- Return minified JavaScript, JSON, and YAML responses as indented, fenced code blocks.
- Identify OpenAPI and Swagger JSON and YAML documents and JavaScript bundles containing literal specs as `openapi-spec`.

### Changed

- Focus large fenced source documents using line-aligned excerpts.
- Shorten documentation index notices.
- Probe one more ancestor directory for `/llms.txt`, so locale-prefixed documentation sites resolve to their section index.

### Fixed

- Report AWS WAF challenge responses as blocks instead of empty pages.
- Fetch Markdown documentation that static hosts serve as `application/octet-stream`.
- Fall back to a discovered documentation index when a bot challenge withholds the requested page.

## [0.14.1] - 2026-10-25

### Changed

- Render fetched results as themed Markdown, omit focus queries and offsets from the call preview, and show discovered documentation-index links in result text.
- Remove cache/count summaries and the separate caution notice from rendered output.

## [0.14.0] - 2026-10-25

### Changed

- Show cache progress, focus queries, offsets, and a compact fetch summary in Pi's tool preview without adding model-facing output.
- Declare read-only network access hints for permission integrations and validate existing input limits in the tool schema.

## [0.13.0] - 2026-10-24

### Added

- Add structured page content and continuation offsets for codemode callers.

### Security

- Reject HTML nested beyond 512 elements to prevent freezes caused by deeply nested pages.

## [0.12.0] - 2026-10-23

### Changed

- Show discovered `llms.txt` indexes on every fetch result so the index remains visible when fetching multiple pages from the same origin.
- Prefer native Markdown representations during content negotiation while retaining supported text formats.

### Fixed

- Suggest links to pages containing a requested fragment when it is absent from the current page.
- Handle empty and text-only HTML fragments without a null-document parser crash.
- Resolve section wrapper fragments when extracted headings are omitted.

## [0.11.1] - 2026-10-20

### Changed

- Simplify the model-facing fetch tool and parameter descriptions.

### Fixed

- Retry 404 and 406 responses to Markdown-negotiated requests with HTML preferred, allowing pages whose HTML representation is available to fetch successfully.

## [0.11.0] - 2026-10-19

### Added

- Solve Anubis proof-of-work interstitials and return the real page instead of a block

### Changed

- Publish JavaScript Anubis worker artifacts so proof-of-work runs in installed packages on Node 24.
- Group acquisition, networking, challenge, and document-processing modules into dedicated source directories; clarify end-user documentation.

### Fixed

- Decompress bounded gzip, deflate, and Brotli HTTP responses before decoding text
- Report JavaScript CAPTCHA pages (Cap, reCAPTCHA, hCaptcha, Turnstile) as the standard blocked result instead of an empty page
- Extract content from HTML pages that omit the `<html>`, `<head>`, and `<body>` tags, which previously extracted as empty

## [0.10.2] - 2026-10-18

### Changed

- Upgrade Defuddle to `^0.19.5` for hardened Markdown escaping and extraction fixes

### Fixed

- Detect Anubis administrator-protection notices, including pages whose visible text does not contain “challenge”
- Return only a short notice for detected anti-bot pages, omitting challenge text, links, and continuation; do not cache blocked pages

## [0.10.1] - 2026-10-17

### Fixed

- Detect Anubis proof-of-work interstitials, label blocked content, and avoid caching challenge pages

## [0.10.0] - 2026-10-01

### Changed

- Reduce the model-facing schema to URL, focus query, and offset; enforce bounds at runtime
- Remove prompt metadata, shorten the untrusted-content notice, and show the `llms.txt` index notice once per origin per session
- Remove images from Defuddle's Markdown extraction

### Fixed

- Return a clear error when a page has no extractable content
- Use advertised Markdown and `/llms.txt` fallbacks for pages with no extractable content, while preserving the empty-content error when no fallback is available.
- Retry Cloudflare-blocked npm package pages through the public npm registry endpoint, and identify other Cloudflare challenge responses clearly

## [0.9.3] - 2026-09-28

### Changed

- Remove the rarely needed `maxCharacters` override from the model-facing tool schema; output remains bounded by the default

### Fixed

- Preserve short and sparsely extracted pages instead of replacing them with a site's `/llms.txt` index; index fallback is reserved for explicit JavaScript, bot-wall, or consent-interstitial signals
- Preserve malformed URL fragments as raw text so fragment lookup can report them instead of silently discarding them

## [0.9.2] - 2026-09-23

### Fixed

- Resolve GitHub Markdown heading fragments and source line, line-range, and column anchors in raw files

## [0.9.1] - 2026-09-22

### Changed

- Upgrade Defuddle to `^0.19.4` for improved metadata and Markdown extraction, HTML sanitization, SVG safety, and support for declarative shadow DOM and MathML content

### Fixed

- Extract HTML correctly when servers send duplicated equivalent `Content-Type` media types, and reject conflicting media-type declarations instead of returning raw HTML

## [0.9.0] - 2026-09-17

### Added

- Support URL fragments for starting fetched content at matching headings or anchors; explicit offsets take precedence and fragment variants share cached page acquisitions

## [0.8.2] - 2026-09-12

### Fixed

- Bound persistent cache reads and clean up expired, corrupt, oversized, and temporary cache files
- Validate persisted documents before serving them and coalesce concurrent `/llms.txt` probes while retaining bounded LRU eviction

## [0.8.1] - 2026-09-07

### Security

- redact URL user information and common credential-bearing query parameters from progress messages, rendered calls, content source labels, and result URL metadata

## [0.8.0] - 2026-09-01

### Added

- Add optional deterministic query-focused extraction that selects matching source sections from the complete cached document, preserves source order, supports continuation over the focused view, and reports honest selection evidence in `details.focus`
- Add bounded, fence-aware document outlines to result details, including total words, section word counts, omitted-heading counts, and conservative fallback headings for structure lost during extraction
- Add an opt-in live extraction-quality corpus that checks expected markers and content size while reporting extractor choice and latency
- Revalidate stale cache entries with `ETag` and `Last-Modified`, reporting cache hits, HTTP 304 revalidations, and misses separately
- Add explicit bounded diagnostics for JavaScript requirements, bot walls, consent interstitials, and sparse extraction
- Expose bounded normalized internal and external links with anchor text and omitted counts without fetching linked pages
- Coordinate requests per origin and retry `429`/`503` responses with bounded `Retry-After` handling or jittered backoff
- Add focused-ranking baselines for heading, phrase, and stemming experiments

### Fixed

- Resolve relative Open Graph, Twitter, and canonical page URLs before Defuddle metadata extraction so successful GitHub release fetches no longer leak `ERR_INVALID_URL` warnings into Pi's TUI
- Remove leaked style elements, standalone CSS rules, and block at-rules from extracted Markdown while preserving fenced stylesheet examples
- Expand extraction regressions for GFM tables, malformed issue markup, and content-rich app shells

## [0.7.1] - 2026-08-28

### Fixed

- Prevent immediately unreachable pinned addresses from emitting uncaught socket errors and terminating Pi under concurrent fetch load
- Fix `https://github.com/voidzero-dev/vite-plus/releases` rendering in pi: harden `runDefuddle` to swallow bare-pathname `ERR_INVALID_URL` detached rejections, guarantee absolute `http(s)` URLs at every extraction/fetch boundary, strip `nav`/`header`/`footer`/`aside` chrome before Defuddle, deduplicate adjacent identical markdown links, and bump `defuddle` to `^0.19.3`
- Fix GitHub file fetches returning `https://github.com/llms.txt` instead of raw content: bypass `llms.txt` probing and `describedby`/`alternate` fallbacks for `github.com`, `raw.githubusercontent.com`, `gist.github.com` and `gist.githubusercontent.com`, and rewrite `github.com/*/tree/<ref>/*.*` file URLs to `raw.githubusercontent.com` like existing `blob` handling so `tree` file links (e.g. `.../permission-gate.ts`) return clean code

## [0.7.0] - 2026-08-24

### Added

- Rewrite bare GitHub Gist pages (`gist.github.com/<user>/<id>`) by appending `/raw`, so gist contents are fetched as clean plain text instead of Defuddle's rendered page
- Fall back to a site's `/llms.txt` index when a fetched page looks like an app shell or has little readable text, surfacing the substitution via `details.llmsTxtFallback`, an `llms-index` content kind, and an output note
- Probe each path's ancestor `/llms.txt` indexes (root plus the first-level section directory) once per cache TTL alongside the first page request, prefer the deepest usable one, and advertise it via `details.llmsTxtUrl` plus an output note
- Read llmstxt.org v2 discovery hints (`Link:` header and `<link>` elements): serve a page's advertised Markdown version (`rel="alternate" type="text/markdown"`) when the page itself is low-quality, reported via `details.markdownAlternateFallback`; prefer `rel="describedby"` indexes over blind probes

## [0.6.1] - 2026-08-23

### Fixed

- Preserve the absolute URL when extracting HTML so Defuddle never constructs `new URL(pathname)` for GitHub-style host + path pages, and guard Defuddle failures (including detached rejections) so extraction always falls back to the basic converter instead of surfacing an `ERR_INVALID_URL` to the caller

## [0.6.0] - 2026-08-20

### Added

- Persist fetched pages to a private cross-session disk cache (24h TTL) behind the existing in-memory cache
- Report honest-evidence metadata (`requestedUrl`, `finalUrl`, `contentKind`, `shellSuspected`, `confidence`) in `details`
- Rewrite GitHub `blob` URLs to their raw `raw.githubusercontent.com` counterpart for clean file fetching

## [0.5.4] - 2026-08-12

### Fixed

- Abort stalled response bodies instead of hanging ([0b0a080](https://github.com/zeldrisho/pi-packages/commit/0b0a080b6231944c3d7788af1a4710c3ca0cee78))
- Apply CodeRabbit auto-fixes ([ddaa177](https://github.com/zeldrisho/pi-packages/commit/ddaa17764aedf0127c4057d3abb6900acfab2b78))

## [0.5.3] - 2026-08-12

### Changed

- **deps:** Upgrade Vite+ toolchain to 0.2.9 ([9921cf3](https://github.com/zeldrisho/pi-packages/commit/9921cf3ffbed29f9c08ca3ab595a5096fadf2be0))

### Fixed

- Fall back across validated addresses before timing out ([32a000b](https://github.com/zeldrisho/pi-packages/commit/32a000bf367268d4ff38e7b45cb73d45ea894f5d))
- Cancel attempts when the caller signal is already aborted ([2f62c95](https://github.com/zeldrisho/pi-packages/commit/2f62c95906e171cc974c9f5cdbd66cf3ecd65b56))

## [0.5.2] - 2026-08-10

### Fixed

- Discard malformed schema metadata ([2ac7b02](https://github.com/zeldrisho/pi-packages/commit/2ac7b02f8952950aa60d4d22f080ab0774cdf50a))

## [0.5.1] - 2026-08-03

### Changed

- Clarify local package management ([f5b420e](https://github.com/zeldrisho/pi-packages/commit/f5b420eba246eb6a372a4b6a9036a060b9db623b))
- Strengthen repository maintenance boundaries ([a44da67](https://github.com/zeldrisho/pi-packages/commit/a44da679b93ae6ea7ebdd77389bf84716b195e33))
- Strengthen maintenance safety ([8a26436](https://github.com/zeldrisho/pi-packages/commit/8a26436780373f21535580224b59bc6dd2a4ad72))

### Fixed

- Handle selector-unsafe document ids ([fb5f224](https://github.com/zeldrisho/pi-packages/commit/fb5f22430b49f41c2b5d68f4e931e804cfb97532))
- Address pull request review feedback ([3b05033](https://github.com/zeldrisho/pi-packages/commit/3b05033003d173809134d9e2d2a53e82e45050b6))
- Allow global IPv6 allocations ([5c88fd8](https://github.com/zeldrisho/pi-packages/commit/5c88fd8cb57c5c4e502939a1504f1f439b8c3836))

## [0.5.0] - 2026-07-28

### Added

- Support larger documentation pages ([39cdb32](https://github.com/zeldrisho/pi-packages/commit/39cdb3213a9eee9e0c905319631ef3228e31c8d8))

### Fixed

- Apply CodeRabbit auto-fixes ([b9149ac](https://github.com/zeldrisho/pi-packages/commit/b9149ac91016bb25b49806af5c99b8486420dd74))

## [0.4.0] - 2026-07-25

### Added

- **web-tools:** strengthen independent tool boundaries ([71aba47](https://github.com/zeldrisho/pi-packages/commit/71aba47db47483b6a75935796a1747603850aa96))

## [0.3.1] - 2026-07-21

### Fixed

- enforce extraction timeout ([aab3828](https://github.com/zeldrisho/pi-packages/commit/aab3828c43459eba761672f7cc104e410cc540cc))

## [0.3.0] - 2026-07-20

### Added

- **web:** Add collapsible web tool results ([e8664d6](https://github.com/zeldrisho/pi-packages/commit/e8664d6c07b719d92f18d9a0048b47cc1970b97c))

## [0.2.0] - 2026-07-19

### Added

- Add bounded public page fetching ([b979496](https://github.com/zeldrisho/pi-packages/commit/b979496b32de1cead172ba570307e4a4a7b3421d))

[Unreleased]: https://github.com/zeldrisho/pi-packages/compare/pi-web-fetch-v0.18.4...HEAD
[0.18.4]: https://github.com/zeldrisho/pi-packages/compare/pi-web-fetch-v0.18.3...pi-web-fetch-v0.18.4
[0.18.3]: https://github.com/zeldrisho/pi-packages/compare/pi-web-fetch-v0.18.2...pi-web-fetch-v0.18.3
[0.18.2]: https://github.com/zeldrisho/pi-packages/compare/pi-web-fetch-v0.18.1...pi-web-fetch-v0.18.2
[0.18.1]: https://github.com/zeldrisho/pi-packages/compare/pi-web-fetch-v0.18.0...pi-web-fetch-v0.18.1
[0.18.0]: https://github.com/zeldrisho/pi-packages/compare/pi-web-fetch-v0.17.1...pi-web-fetch-v0.18.0
[0.17.1]: https://github.com/zeldrisho/pi-packages/compare/pi-web-fetch-v0.17.0...pi-web-fetch-v0.17.1
[0.17.0]: https://github.com/zeldrisho/pi-packages/compare/pi-web-fetch-v0.16.5...pi-web-fetch-v0.17.0
[0.16.5]: https://github.com/zeldrisho/pi-packages/compare/pi-web-fetch-v0.16.4...pi-web-fetch-v0.16.5
[0.16.4]: https://github.com/zeldrisho/pi-packages/compare/pi-web-fetch-v0.16.3...pi-web-fetch-v0.16.4
[0.16.3]: https://github.com/zeldrisho/pi-packages/compare/pi-web-fetch-v0.16.2...pi-web-fetch-v0.16.3
[0.16.2]: https://github.com/zeldrisho/pi-packages/compare/pi-web-fetch-v0.16.1...pi-web-fetch-v0.16.2
[0.16.1]: https://github.com/zeldrisho/pi-packages/compare/pi-web-fetch-v0.16.0...pi-web-fetch-v0.16.1
[0.16.0]: https://github.com/zeldrisho/pi-packages/compare/pi-web-fetch-v0.15.0...pi-web-fetch-v0.16.0
[0.15.0]: https://github.com/zeldrisho/pi-packages/compare/pi-web-fetch-v0.14.1...pi-web-fetch-v0.15.0
[0.14.1]: https://github.com/zeldrisho/pi-packages/compare/pi-web-fetch-v0.14.0...pi-web-fetch-v0.14.1
[0.14.0]: https://github.com/zeldrisho/pi-packages/compare/pi-web-fetch-v0.13.0...pi-web-fetch-v0.14.0
[0.13.0]: https://github.com/zeldrisho/pi-packages/compare/pi-web-fetch-v0.12.0...pi-web-fetch-v0.13.0
[0.12.0]: https://github.com/zeldrisho/pi-packages/compare/pi-web-fetch-v0.11.1...pi-web-fetch-v0.12.0
[0.11.1]: https://github.com/zeldrisho/pi-packages/compare/pi-web-fetch-v0.11.0...pi-web-fetch-v0.11.1
[0.11.0]: https://github.com/zeldrisho/pi-packages/compare/pi-web-fetch-v0.10.2...pi-web-fetch-v0.11.0
[0.10.2]: https://github.com/zeldrisho/pi-packages/compare/pi-web-fetch-v0.10.1...pi-web-fetch-v0.10.2
[0.10.1]: https://github.com/zeldrisho/pi-packages/compare/pi-web-fetch-v0.10.0...pi-web-fetch-v0.10.1
[0.10.0]: https://github.com/zeldrisho/pi-packages/compare/pi-web-fetch-v0.9.3...pi-web-fetch-v0.10.0
[0.9.3]: https://github.com/zeldrisho/pi-packages/compare/pi-web-fetch-v0.9.2...pi-web-fetch-v0.9.3
[0.9.2]: https://github.com/zeldrisho/pi-packages/compare/pi-web-fetch-v0.9.1...pi-web-fetch-v0.9.2
[0.9.1]: https://github.com/zeldrisho/pi-packages/compare/pi-web-fetch-v0.9.0...pi-web-fetch-v0.9.1
[0.9.0]: https://github.com/zeldrisho/pi-packages/compare/pi-web-fetch-v0.8.2...pi-web-fetch-v0.9.0
[0.8.2]: https://github.com/zeldrisho/pi-packages/compare/pi-web-fetch-v0.8.1...pi-web-fetch-v0.8.2
[0.8.1]: https://github.com/zeldrisho/pi-packages/compare/pi-web-fetch-v0.8.0...pi-web-fetch-v0.8.1
[0.8.0]: https://github.com/zeldrisho/pi-packages/compare/pi-web-fetch-v0.7.1...pi-web-fetch-v0.8.0
[0.7.1]: https://github.com/zeldrisho/pi-packages/compare/pi-web-fetch-v0.7.0...pi-web-fetch-v0.7.1
[0.7.0]: https://github.com/zeldrisho/pi-packages/compare/pi-web-fetch-v0.6.1...pi-web-fetch-v0.7.0
[0.6.1]: https://github.com/zeldrisho/pi-packages/compare/pi-web-fetch-v0.6.0...pi-web-fetch-v0.6.1
[0.6.0]: https://github.com/zeldrisho/pi-packages/compare/pi-web-fetch-v0.5.4...pi-web-fetch-v0.6.0
[0.5.4]: https://github.com/zeldrisho/pi-packages/compare/pi-web-fetch-v0.5.3...pi-web-fetch-v0.5.4
[0.5.3]: https://github.com/zeldrisho/pi-packages/compare/pi-web-fetch-v0.5.2...pi-web-fetch-v0.5.3
[0.5.2]: https://github.com/zeldrisho/pi-packages/compare/pi-web-fetch-v0.5.1...pi-web-fetch-v0.5.2
[0.5.1]: https://github.com/zeldrisho/pi-packages/compare/pi-web-fetch-v0.5.0...pi-web-fetch-v0.5.1
[0.5.0]: https://github.com/zeldrisho/pi-packages/compare/pi-web-fetch-v0.4.0...pi-web-fetch-v0.5.0
[0.4.0]: https://github.com/zeldrisho/pi-packages/compare/pi-web-fetch-v0.3.1...pi-web-fetch-v0.4.0
[0.3.1]: https://github.com/zeldrisho/pi-packages/compare/pi-web-fetch-v0.3.0...pi-web-fetch-v0.3.1
[0.3.0]: https://github.com/zeldrisho/pi-packages/compare/pi-web-fetch-v0.2.0...pi-web-fetch-v0.3.0
[0.2.0]: https://github.com/zeldrisho/pi-packages/releases/tag/pi-web-fetch-v0.2.0
