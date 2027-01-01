# Development

Use this guide when changing package implementations or tests. User-facing setup and behavior belongs in each package README; architecture invariants are in [architecture.md](architecture.md).

## Setup and commands

Install [Vite+](https://vite-plus.dev/) and workspace dependencies:

```bash
vp install
```

CI and release use the default Node.js management from `setup-vp`. Common commands:

| Task                         | Command          |
| ---------------------------- | ---------------- |
| Format, lint, type-check     | `vp check`       |
| Run one test file            | `vp test <path>` |
| Run complete checks          | `vp run ready`   |
| Show environment diagnostics | `vp env doctor`  |

Use `vp <command>` for built-ins and `vp run <task>` (or `vpr <task>`) for repository tasks defined in `vite.config.ts`. Run `vp test` for the whole suite, `vp test run packages/pi-gate` for a package, or `vp test run <path>` for a specific file. `vp test run --since-last-run` is another quick check after an edit; run the full suite if selection is empty or uncertain. Use `--last-failed` only to retry known failures.

For provider artifact comparisons, see [compatibility.md](compatibility.md).

## Linting

`vite.config.ts` enables Oxlint's default rules, type-aware linting, and TypeScript compiler diagnostics. Additional rules reject `@ts-ignore`, unhandled promises, and promises used where a synchronous value or callback is expected. `vite-plus/oxlint-plugin` enforces Vite+ import paths. Run `vp lint` for lint diagnostics or `vp check` for formatting, linting, and type checks.

## Package conventions

- Keep each independently publishable Pi package under `packages/<name>/`. Content-only packages expose prompt templates or themes through `pi` in `package.json` and need no runtime TypeScript.
- Put runtime TypeScript in `src/` and tests in `tests/`; Pi loads TypeScript directly.
- Use `Type.Object()` from `typebox` for tool schemas and `StringEnum` from `@earendil-works/pi-ai` for string enums.
- Keep Pi imports in `peerDependencies` with `"*"` ranges unless a package requires a specific host API; put other runtime libraries in `dependencies`.
- Keep npm contents restricted by each package's `files` allowlist and tool output within Pi's limits.
- Treat pages, search results, redirects, snippets, errors, and repository data as untrusted input.

## Security and regression discipline

For changes involving schemas, network or filesystem access, credentials, caching, output, or Git: validate at the boundary; never construct shell commands from untrusted strings; preserve cancellation and failure state; keep temporary files private, bounded, and removed on every exit path; and add boundary and failure-path tests. Git operations additionally require trust, a non-bare worktree, canonical-root pinning, refreshed and reverified refs, fixed argument vectors, least-destructive mutations, and no forceful fallback. Use temporary repositories and local bare remotes in tests—never the developer's repository or a network remote.

Turn production failures into deterministic regression fixtures. For stateful operations, test state changes, disappearance, timeout, termination, and refusal. Preserve malformed, noisy, and false-positive extraction cases. Before changing focused-section ranking, run:

```bash
vp run benchmark:web-fetch-focus
```

Keep source order and continuation semantics, and retain known misses as baseline evidence. The live extraction corpus is diagnostic and opt-in:

```bash
vp run benchmark:web-fetch-extraction
```

The live corpus is not a release gate: pages and network conditions change. If the depth preflight refuses a live page, compare its estimate with the tree linkedom actually builds before changing either.

## Verification

`vp run ready` is the complete pre-review gate: it runs `vp check`, the test suite (including repository contracts), and `vp run test:packages`. The package check inspects tarballs and installs them in a temporary project; it may need registry access but calls no live models. Tarball contents are governed by the package manifests and repository contracts. PR CI can select affected tests for edits to existing TypeScript sources or tests. See [the workflow](../.github/workflows/ci.yml) for selection rules; pushes to `main` and scheduled runs use the full suite.

`pi-web-fetch` ships generated JavaScript challenge workers and solvers under `workers/` because Node cannot strip TypeScript from worker files installed under `node_modules`. Regenerate the affected files with `vp run build:anubis-worker` or `vp run build:aws-waf-worker`.

Use deterministic local fixtures and mocked provider responses by default. For opt-in end-to-end verification, follow [testing.md](testing.md).

For `pi-opencode-free`, `packages/pi-opencode-free/tests/pi-prompts.test.ts` checks copied compaction prompts against the installed Pi version; investigate failures after Pi upgrades instead of silently accepting drift. Transport and session changes need the package's cancellation, cleanup, and persistence tests. For `pi-web-fetch`, preserve the network trust boundary and run the relevant acquisition and failure-path tests.

Before review, inspect the final diff for unrelated behavior, new network paths, cache changes, implicit mutation, forceful fallbacks, and output growth. Run focused tests, `vp check --fix`, required normalization tasks, and finally `vp run ready`.

## Dependencies

Vite+ selects a pnpm version that satisfies the range in the root `package.json`. The workspace prefers the default catalog for new dependencies; review manifest and lockfile changes after adding one.

Open dependency updates manually. Review upstream notes, lockfile changes, GitHub Action major tags, and run validation. Keep Typebox, TypeScript, and major toolchain updates separate. Keep `@types/node` aligned with the tested runtime. After catalog or lockfile changes, check the override conditions in `pnpm-workspace.yaml` and remove satisfied overrides.

After updating the Pi catalog versions, install the updated dependencies and run `vp run ready` before submitting the change.
