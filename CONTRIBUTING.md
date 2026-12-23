# Contributing

Use [docs/development.md](docs/development.md) for setup, conventions, and verification. Run `vp check` while developing and `vp run ready` before requesting review. Never commit credentials.

## Commits and pull requests

Use concise, imperative Conventional Commit subjects with an optional scope, such as `fix(pi-web-fetch): preserve source fragment coordinates`, and matching `<type>(<scope>): <subject>` or `<type>: <subject>` PR titles for the dominant full-branch change. Use `!` only for breaking changes and explain the affected surface.

Open new PRs as drafts. Write a short reviewer-facing cover note describing changed behavior and impact, with risk, migration, or review focus only when useful. Omit default `Summary`, `Changes`, and `Test Plan` sections, routine validation, file lists, commands, CI logs, and placeholders. Link verified issues with `Fixes` or `Refs`. Refresh the title and body when follow-up commits materially change scope, risk, or migration.
