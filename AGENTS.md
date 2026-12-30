# Repository Guidelines

## Project Structure

This is a monorepo of independently published Pi packages. Runtime extensions (`pi-gate`, `pi-opencode-free`, `pi-web-fetch`, and `pi-web-search`) keep TypeScript in `packages/<name>/src/` and tests in `packages/<name>/tests/`. Content-only packages ship `packages/pi-init/prompts/` or `packages/pi-catppuccin/themes/`. Root `tests/` covers cross-package contracts, release tooling, and package installation. Maintenance scripts live in `scripts/` and `.github/scripts/`; shared contributor documentation lives in `docs/`. Keep user-facing setup and usage in package READMEs. Record user-visible changes in the affected package's `CHANGELOG.md` under `[Unreleased]`, per [docs/releasing.md](docs/releasing.md).

## Development Commands

Run these Vite+ commands from the repository root:

- `vp install` installs workspace dependencies.
- `vp check` checks formatting, lint, and types; `vp check --fix` applies available fixes.
- `vp test packages/pi-gate` runs one package’s tests; `vp test <path>` runs a specific test file.
- `vp run ready` runs the full CI gate: checks, tests, tarball inspection, and installation in a temporary project. The installation check may need registry access.

`vpr <task>` is shorthand for `vp run <task>`. For fast feedback after an edit, run `vp test run --since-last-run` or select the relevant tests explicitly with `vp test run <path>`. Run the full suite if selection is empty or uncertain. Use `--last-failed` only to retry known failures, not to check a new edit. Always finish with `vp run ready`.

Pi loads runtime TypeScript directly; ordinary extension changes do not need a bundle build. After changing `pi-web-fetch` worker or solver sources, regenerate the shipped JavaScript with the corresponding worker build task in [docs/development.md](docs/development.md#verification).

## Style and Package Conventions

Use ESM TypeScript, two spaces (no tabs), and the formatter’s 100-column target. Follow existing kebab-case filenames and camelCase identifiers. Vite+ uses type-aware Oxlint with additional rules for TypeScript directives, promise handling, and Vite+ imports; see [Linting](docs/development.md#linting). Keep Pi host dependencies in `peerDependencies` and review each package’s `files` allowlist when adding shipped assets.

Edit shared `cache.ts`, `inflight.ts`, and `render.ts` in `packages/pi-web-fetch/src/`, then run `vp run sync:web-modules`.

## Testing

Write Vitest regression tests as `*.test.ts` alongside the relevant package suite. Prefer local fixtures and mocked provider responses, and cover failure paths as well as success. Live checks are opt-in; follow [docs/testing.md](docs/testing.md) for isolated Pi sessions and never commit credentials.

## Commits and Pull Requests

Use concise, imperative Conventional Commit subjects with an optional scope, such as `fix(pi-web-fetch): preserve source fragment coordinates`. Follow [CONTRIBUTING.md](CONTRIBUTING.md) for PR titles and bodies. Run `vp run ready` before requesting review.
