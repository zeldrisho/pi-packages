# Development

Use this guide when changing package implementations or tests. User-facing setup and behavior belongs in each package README; architecture invariants are in [architecture.md](architecture.md).

## Setup and commands

Install [Vite+](https://vite-plus.dev/) and workspace dependencies:

```bash
vp install
```

GitHub workflows use the Node.js runtime preinstalled on `ubuntu-latest`. Common commands:

| Task                         | Command          |
| ---------------------------- | ---------------- |
| Format, lint, type-check     | `vp check`       |
| Run one test file            | `vp test <path>` |
| Run complete checks          | `vp run ready`   |
| Show environment diagnostics | `vp env doctor`  |

Use `vp <command>` for built-ins and `vp run <task>` for repository maintenance tasks defined in `vite.config.ts`. The root `package.json` keeps only the `prepare` lifecycle hook; package manifests have no scripts. Run `vp test` for the whole suite, including repository contracts, or `vp test packages/pi-gate` from the root to test just one package.

Set `BRAVE_SEARCH_API_KEY` only for manually exercising `pi-web-search`; never commit credentials.

Package READMEs are user guides. Keep implementation and maintenance notes in the shared guides under `docs/`; package-specific architecture and protocol details belong in [architecture.md](architecture.md). For provider artifact comparisons, see [compatibility.md](compatibility.md).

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

The live corpus is not a release gate: pages and network conditions change. A run after the Defuddle 0.19.6 update passed every entry, including the Node.js URL documentation page that an earlier run refused at the 512-element depth preflight because that page omits most `p` end tags. When a live page is refused, compare the preflight's estimate with the depth linkedom actually builds before changing either.

## Verification

Use `vp check` and focused `vp test <path>` runs during development. `vp run ready` is the complete pre-review gate: it runs formatting, linting, type checking, tests, repository contracts, tarball inspection, and package installation checks. Pull request CI still runs all checks and package verification, but uses Vitest's import graph to select tests when the diff only modifies existing TypeScript source or test files. CI runs the full suite for other diffs (including fixture or configuration edits), a missing base, or an empty selection. Pushes to `main` and the weekly CI run always use the full suite. The package check installs the tarballs in a temporary project and may require package registry access. Tarballs should contain only the package README, changelog, license, manifest, runtime `src/` files, and explicitly contracted resources such as `pi-gate`'s schema, `pi-init`'s prompt template, and `pi-catppuccin`'s themes. `pi-web-fetch` also packages generated JavaScript challenge workers and solvers under `workers/` because Node cannot strip TypeScript from worker files installed under `node_modules`; regenerate them with `vp run build:anubis-worker` and `vp run build:aws-waf-worker`.

The deterministic suites use local fixtures and mocked Brave responses. Manually verify affected behavior, including missing keys and both search modes; fetch formats, redirects, blocked targets, limits, caching, coalescing, cancellation, and continuation; and temporary-file cleanup. For manual end-to-end verification, follow [testing.md](testing.md): disable ambient discovery, load `pi-opencode-free` plus only the packages under test, and ask the user which model to use before running the check. Run the changed extension through Pi with a real tool invocation—not only a direct call to its implementation or a load-only check.

For `pi-opencode-free`, `packages/pi-opencode-free/tests/pi-prompts.test.ts` checks copied compaction prompts against the installed Pi version; investigate failures after Pi upgrades instead of silently accepting drift. Transport and session changes need the package's cancellation, cleanup, and persistence tests. For `pi-web-fetch`, preserve the network trust boundary and run the relevant acquisition and failure-path tests.

Before review, inspect the final diff for unrelated behavior, new network paths, cache changes, implicit mutation, forceful fallbacks, and output growth. Run focused tests, `vp check --fix`, required normalization tasks, and finally `vp run ready`.

## Dependencies

Vite+ selects a pnpm version that satisfies the range in the root `package.json`. The workspace prefers the default catalog for new dependencies; review manifest and lockfile changes after adding one.

Open dependency updates manually. Review upstream notes, lockfile changes, GitHub Action major tags, and run validation. Keep Typebox, TypeScript, and major toolchain updates separate. Keep `@types/node` aligned with the tested runtime. After catalog or lockfile changes, check the override conditions in `pnpm-workspace.yaml` and remove satisfied overrides.

After updating the Pi catalog versions, install the updated dependencies and run `vp run ready` before submitting the change.
