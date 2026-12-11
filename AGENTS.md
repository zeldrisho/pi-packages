# Repository Guidelines

## Project Structure

This Vite+ and pnpm workspace publishes independent Pi packages from `packages/pi-*/`. Runtime TypeScript lives in `src/`, with package tests in `tests/` and fixtures in `tests/fixtures/` where needed. Themes ship from `packages/pi-catppuccin/themes/`, and generated fetch workers from `packages/pi-web-fetch/workers/`. Root `tests/` covers repository contracts and packaging; `scripts/` holds maintenance tasks.

## Development Commands

Use `fd` to find files and directories by name, and `rg` to search file contents.

Use the current Node.js LTS and run these from the repository root:

- `vp install` installs workspace dependencies using the pnpm lockfile.
- `vp check` checks formatting, lint, and types; `vp check --fix` applies available fixes.
- `vp test <path>` runs focused tests, e.g. `vp test packages/pi-gate/tests/rules.test.ts`.
- `vp run ready` runs the full CI gate, including tests, tarball inspection, and package installation checks. These checks may require registry access.

Pi loads TypeScript directly; there is no general build step. For local Pi testing, load only the affected packages and follow `docs/testing.md` for isolation and model selection.

## Coding Style & Maintenance

Use two spaces, no tabs, and kebab-case filenames. Follow formatting and lint rules in `vite.config.ts`. Edit shared `cache.ts`, `inflight.ts`, and `render.ts` in `packages/pi-web-fetch/src/`, then run `vp run sync:web-modules`. Read `docs/development.md` before runtime or dependency changes and `docs/architecture.md` before changing network or cache behavior.

## Testing

Use Vitest and name new tests `*.test.ts`. Prefer deterministic fixtures and mocked external responses; add regression tests for boundary and failure paths. Never commit live credentials.

## Documentation

- In `README.md` and `CHANGELOG.md`, describe site-specific behavior in general terms. Name a site or provider only when users need the name to understand the scope of a change or to install, configure, or use the feature.
- `README.md` is a user guide: explain what the package does, how to install, configure, and use it, and what limitations users need to know. Link to detailed references instead of duplicating them. Keep architecture and maintainer workflows in `docs/`.
- `CHANGELOG.md` records user-facing changes only. Under `Unreleased`, describe what users will notice or need to do; omit implementation details and test results. Run `vp run format:changelog`. Follow `docs/releasing.md` before preparing a release, bumping versions, tagging, or publishing.

## Commits & Pull Requests

Recent commits use short, action-oriented subjects, often with a type and optional scope (e.g. `fix(pi-web-fetch): preserve response headers`). Update your branch from its target before review.

When creating or updating a pull request, review the full diff against the PR base, title the PR `<type>(<scope>): <subject>` or `<type>: <subject>` based on the dominant change, and write a concise reviewer-facing note about changed behavior and impact. Skip boilerplate headings and routine validation logs; mention verification only when it helps reviewers assess risk. Open new PRs as drafts.
