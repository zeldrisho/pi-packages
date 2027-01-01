# Repository Guidelines

## Project Structure

Independently published Pi packages live in `packages/<name>/`, with runtime TypeScript in `src/` and package tests in `tests/`. Root `tests/` covers repository contracts, release tooling, and package installation. Keep user-facing setup and usage in package READMEs. Record user-visible changes in the affected package's `CHANGELOG.md` under `[Unreleased]`, per [docs/releasing.md](docs/releasing.md).

## Development Commands

Run Vite+ from the repository root. Use `vp test run <path>` for focused tests and finish with `vp run ready`. See [docs/development.md](docs/development.md) for setup, commands, and verification, including how to regenerate shipped `pi-web-fetch` workers after changing worker or solver sources.

## Style and Package Conventions

Use ESM TypeScript, two spaces, a 100-column formatter target, kebab-case filenames, and camelCase identifiers. Keep Pi host dependencies in `peerDependencies` and review the `files` allowlist when adding shipped assets.

Edit shared `cache.ts`, `inflight.ts`, and `render.ts` in `packages/pi-web-fetch/src/`, then run `vp run sync:web-modules`.

## Testing

Add `*.test.ts` regressions to the relevant suite, including failure paths. Live checks are opt-in; follow [docs/testing.md](docs/testing.md) and never commit credentials.

## Commits and Pull Requests

Follow [CONTRIBUTING.md](CONTRIBUTING.md) for commits and pull requests.
