# Changelog

All notable changes to this project will be documented in this file.

The format is based on [Keep a Changelog](https://keepachangelog.com/en/2.0.0/),
and this project adheres to [Semantic Versioning](https://semver.org/spec/v2.0.0.html).

## [Unreleased]

## [0.15.4] - 2026-12-27

### Fixed

- Show truncation and full-output notices in the warning color in both collapsed and expanded search results.

## [0.15.3] - 2026-12-01

### Security

- Create private cache temporary files exclusively so a write cannot overwrite or remove an existing temporary file.

## [0.15.2] - 2026-11-20

### Changed

- Use Pi's configured expand-key hint when displaying collapsed search output.

## [0.15.1] - 2026-11-18

### Changed

- Restore codemode access to structured search results with Pi 0.99.0 or newer.

## [0.15.0] - 2026-11-12

### Changed

- **Breaking:** `web_search` requires Pi 0.99.0 or newer and can no longer be called by other tools, including codemode; use direct model calls instead.

## [0.14.6] - 2026-11-09

### Security

- Refuse provider redirects to prevent subscription tokens from being forwarded to another origin.
- Omit untrusted provider error bodies, which could echo credentials or search queries.

## [0.14.5] - 2026-11-01

### Changed

- Shorten search guidance, error, and output-limit notices.

### Fixed

- Avoid duplicate overflow notices in expanded search results.

## [0.14.4] - 2026-10-30

### Changed

- Remove the package's Node.js engine restriction; Node.js 24 remains the tested runtime.
- Simplify the model-facing tool description by removing the instruction to use web fetch for sources.

## [0.14.3] - 2026-10-28

### Changed

- Display expansion and full-output notices with clearer spacing, including when search results are collapsed.

## [0.14.2] - 2026-10-28

### Changed

- Label generated answers without repeating the search query or fallback notice.

## [0.14.1] - 2026-10-25

### Changed

- Render search results as themed Markdown and remove cache/count summaries and caution notices from rendered output.
- Remove the redundant web-results heading from search output.
- Show the empty-web-results notice only when a web search falls back to a generated answer, not in direct Answers mode.

## [0.14.0] - 2026-10-25

### Changed

- Show cache progress and a compact search summary in Pi's tool preview without adding model-facing output.
- Declare read-only network access hints for permission integrations.

## [0.13.0] - 2026-10-24

### Added

- Add structured search results for codemode callers, distinguishing retrieved sources from generated answers.

### Fixed

- Clarify that shell environment changes require restarting Pi, while `.env` changes apply on the next search only when the key is not supplied by the process environment.

## [0.12.1] - 2026-10-23

### Security

- Use static regular expressions when parsing supported API key names from `.env` files.

## [0.12.0] - 2026-10-20

### Changed

- Simplify the model-facing web search tool description.
- Remove the model-facing mode selector and automatically try a Brave-generated answer when web search returns no usable results.
- Remove provider branding from progress notices.

## [0.11.0] - 2026-10-19

### Added

- Add explicit `answers` mode for Brave-generated answers with parsed source citations and usage metadata, using a separate `BRAVE_ANSWERS_API_KEY` credential

### Changed

- Simplify the user guide and clarify the query limit, persistent caching, and Answers mode behavior.
- Show recovery guidance only for empty or partial web results and remove the provider/mode line from response text
- Group duplicate Answers source URLs in rendered output while preserving inline citation numbers and original metadata

### Removed

- Remove context mode, its tuning options, and the spellcheck and freshness request parameters; modes remain separate with no automatic switching

## [0.10.0] - 2026-10-12

### Added

- Add response guidance for empty or insufficient results and expose per-call `mode` selection so agents can retry with context mode without environment configuration

## [0.9.0] - 2026-10-01

### Changed

- Reduce the model-facing schema to query, freshness, and spellcheck; use `PI_WEB_SEARCH_MODE=context` to select context mode
- Default web search to five results without extra snippets; apply context result-count presets by depth
- Add an untrusted-results notice, remove unused prompt metadata, and compact structured context snippets

## [0.8.3] - 2026-09-28

### Changed

- Simplify search guidance to favor broad discovery and avoid overly restrictive `site:` paths
- Expose only core search controls (`mode`, `count`, `freshness`, and `spellcheck`) in the model-facing tool schema

### Fixed

- Document mode-specific result limits and correctly escape square brackets in rendered result links

## [0.8.2] - 2026-09-24

### Fixed

- Handle already-aborted search requests and preserve provider errors when response-body cancellation or reading fails.

## [0.8.1] - 2026-09-12

### Fixed

- Bound persistent cache reads and clean up expired, corrupt, oversized, and temporary cache files
- Validate persisted search entries and report provider results dropped by local filtering or count limits

## [0.8.0] - 2026-09-07

### Added

- Add code-search options: web-mode `operators`, `resultFilter` (`web,discussions,faq,…`), `offset` pagination, `uiLang`, and `dateRange` (`YYYY-MM-DDtoYYYY-MM-DD`, exclusive with `freshness`); shared `spellcheck` (set `false` for exact identifiers) and `goggles` custom ranking in both modes; context-mode `threshold` (`strict`/`balanced`/`lenient`/`disabled`) and `depth` budget presets (`quick`/`standard`/`deep`)
- Surface Brave query metadata in `details.evidence`: `alteredQuery`, `spellcheckOff`, `showStrictWarning`, `moreResultsAvailable`, `operatorsApplied`, and `operatorSites`, plus the effective `threshold`/`depth`/`offset`

### Changed

- `country` now accepts `ALL` in both modes and context results scale to 50

## [0.7.0] - 2026-09-01

### Added

- Add neutral domain-diversity evidence with unique-domain counts and the dominant domain's share of returned results

## [0.6.0] - 2026-08-24

### Added

- Resolve `BRAVE_SEARCH_API_KEY` from the process environment, the workspace `.env`, or the agent-global `.env`, and report only the credential source in `details.apiKeySource`
- Add web-mode search options: `country` code filter, `safesearch` level (`off`/`moderate`/`strict`, default `moderate`), and `extraSnippets` to append Brave's additional excerpts per result; using them in context mode now fails with a clear error

## [0.5.0] - 2026-08-20

### Added

- Persist search results to a private cross-session disk cache (24h TTL) behind the existing in-memory cache
- Report honest-evidence metadata (`evidence` summary and per-result `quality`) in `details`

## [0.4.2] - 2026-08-05

### Changed

- Document runtime enforcement of the context query limit ([347b386](https://github.com/zeldrisho/pi-packages/commit/347b386c62f33d489b6be207aff2a96f491eced0))

### Fixed

- Emit provider-compatible object schema for tool parameters ([fe81916](https://github.com/zeldrisho/pi-packages/commit/fe819161e9cf61be09a0d68be713b63cb318155e))

## [0.4.1] - 2026-08-03

### Changed

- Clarify local package management ([f5b420e](https://github.com/zeldrisho/pi-packages/commit/f5b420eba246eb6a372a4b6a9036a060b9db623b))
- Strengthen repository maintenance boundaries ([a44da67](https://github.com/zeldrisho/pi-packages/commit/a44da679b93ae6ea7ebdd77389bf84716b195e33))
- Strengthen maintenance safety ([8a26436](https://github.com/zeldrisho/pi-packages/commit/8a26436780373f21535580224b59bc6dd2a4ad72))

### Fixed

- Address pull request review feedback ([3b05033](https://github.com/zeldrisho/pi-packages/commit/3b05033003d173809134d9e2d2a53e82e45050b6))

## [0.4.0] - 2026-07-25

### Added

- **web-tools:** strengthen independent tool boundaries ([71aba47](https://github.com/zeldrisho/pi-packages/commit/71aba47db47483b6a75935796a1747603850aa96))

## [0.3.1] - 2026-07-22

### Fixed

- address consolidated review feedback ([cea33a1](https://github.com/zeldrisho/pi-packages/commit/cea33a1f30783bd19231fe9dc69686c58f313785))

## [0.3.0] - 2026-07-20

### Added

- **web:** Add collapsible web tool results ([e8664d6](https://github.com/zeldrisho/pi-packages/commit/e8664d6c07b719d92f18d9a0048b47cc1970b97c))

## [0.2.0] - 2026-07-19

### Added

- Add bounded Brave web search ([cbc9491](https://github.com/zeldrisho/pi-packages/commit/cbc9491dce36555ab91b6bef203ec8b380596a89))

[Unreleased]: https://github.com/zeldrisho/pi-packages/compare/pi-web-search-v0.15.4...HEAD
[0.15.4]: https://github.com/zeldrisho/pi-packages/compare/pi-web-search-v0.15.3...pi-web-search-v0.15.4
[0.15.3]: https://github.com/zeldrisho/pi-packages/compare/pi-web-search-v0.15.2...pi-web-search-v0.15.3
[0.15.2]: https://github.com/zeldrisho/pi-packages/compare/pi-web-search-v0.15.1...pi-web-search-v0.15.2
[0.15.1]: https://github.com/zeldrisho/pi-packages/compare/pi-web-search-v0.15.0...pi-web-search-v0.15.1
[0.15.0]: https://github.com/zeldrisho/pi-packages/compare/pi-web-search-v0.14.6...pi-web-search-v0.15.0
[0.14.6]: https://github.com/zeldrisho/pi-packages/compare/pi-web-search-v0.14.5...pi-web-search-v0.14.6
[0.14.5]: https://github.com/zeldrisho/pi-packages/compare/pi-web-search-v0.14.4...pi-web-search-v0.14.5
[0.14.4]: https://github.com/zeldrisho/pi-packages/compare/pi-web-search-v0.14.3...pi-web-search-v0.14.4
[0.14.3]: https://github.com/zeldrisho/pi-packages/compare/pi-web-search-v0.14.2...pi-web-search-v0.14.3
[0.14.2]: https://github.com/zeldrisho/pi-packages/compare/pi-web-search-v0.14.1...pi-web-search-v0.14.2
[0.14.1]: https://github.com/zeldrisho/pi-packages/compare/pi-web-search-v0.14.0...pi-web-search-v0.14.1
[0.14.0]: https://github.com/zeldrisho/pi-packages/compare/pi-web-search-v0.13.0...pi-web-search-v0.14.0
[0.13.0]: https://github.com/zeldrisho/pi-packages/compare/pi-web-search-v0.12.1...pi-web-search-v0.13.0
[0.12.1]: https://github.com/zeldrisho/pi-packages/compare/pi-web-search-v0.12.0...pi-web-search-v0.12.1
[0.12.0]: https://github.com/zeldrisho/pi-packages/compare/pi-web-search-v0.11.0...pi-web-search-v0.12.0
[0.11.0]: https://github.com/zeldrisho/pi-packages/compare/pi-web-search-v0.10.0...pi-web-search-v0.11.0
[0.10.0]: https://github.com/zeldrisho/pi-packages/compare/pi-web-search-v0.9.0...pi-web-search-v0.10.0
[0.9.0]: https://github.com/zeldrisho/pi-packages/compare/pi-web-search-v0.8.3...pi-web-search-v0.9.0
[0.8.3]: https://github.com/zeldrisho/pi-packages/compare/pi-web-search-v0.8.2...pi-web-search-v0.8.3
[0.8.2]: https://github.com/zeldrisho/pi-packages/compare/pi-web-search-v0.8.1...pi-web-search-v0.8.2
[0.8.1]: https://github.com/zeldrisho/pi-packages/compare/pi-web-search-v0.8.0...pi-web-search-v0.8.1
[0.8.0]: https://github.com/zeldrisho/pi-packages/compare/pi-web-search-v0.7.0...pi-web-search-v0.8.0
[0.7.0]: https://github.com/zeldrisho/pi-packages/compare/pi-web-search-v0.6.0...pi-web-search-v0.7.0
[0.6.0]: https://github.com/zeldrisho/pi-packages/compare/pi-web-search-v0.5.0...pi-web-search-v0.6.0
[0.5.0]: https://github.com/zeldrisho/pi-packages/compare/pi-web-search-v0.4.2...pi-web-search-v0.5.0
[0.4.2]: https://github.com/zeldrisho/pi-packages/compare/pi-web-search-v0.4.1...pi-web-search-v0.4.2
[0.4.1]: https://github.com/zeldrisho/pi-packages/compare/pi-web-search-v0.4.0...pi-web-search-v0.4.1
[0.4.0]: https://github.com/zeldrisho/pi-packages/compare/pi-web-search-v0.3.1...pi-web-search-v0.4.0
[0.3.1]: https://github.com/zeldrisho/pi-packages/compare/pi-web-search-v0.3.0...pi-web-search-v0.3.1
[0.3.0]: https://github.com/zeldrisho/pi-packages/compare/pi-web-search-v0.2.0...pi-web-search-v0.3.0
[0.2.0]: https://github.com/zeldrisho/pi-packages/releases/tag/pi-web-search-v0.2.0
