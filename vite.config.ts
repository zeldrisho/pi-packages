import { join } from "node:path";
import { defineConfig } from "vite-plus";

// Anchor paths on this file's location so the same config works when vp
// invokes tests from the repository root and from inside packages/<name>/.
const repoRoot = import.meta.dirname;
const webFetch = "packages/pi-web-fetch";

function buildWorker(challenge: "anubis" | "aws-waf"): string {
  return [
    "vp exec tsc --ignoreConfig",
    `${webFetch}/src/challenges/${challenge}-worker.ts`,
    `${webFetch}/src/challenges/${challenge}-solver.ts`,
    "--target ES2022 --module NodeNext --moduleResolution NodeNext",
    `--outDir ${webFetch}/workers`,
    "--skipLibCheck --rewriteRelativeImportExtensions --types node",
  ].join(" ");
}

export default defineConfig({
  test: {
    setupFiles: [join(repoRoot, "tests", "cache-env.setup.ts")],
  },
  run: {
    // Preserve the previous uncached behavior of the maintenance scripts.
    cache: { tasks: false },
    tasks: {
      ready: {
        command: "vp test",
        dependsOn: ["ready:check", "test:packages"],
      },
      "ready:check": "vp check",
      "test:packages": "node tests/package-install-test.ts",
      "format:changelog": "node scripts/format-changelog.ts",
      "compatibility:capture": "node scripts/compatibility.ts capture",
      "compatibility:compare": "node scripts/compatibility.ts compare",
      "compatibility:evidence": "node scripts/request-capture.ts evidence",
      "sync:web-modules": "node scripts/sync-web-modules.ts sync --from pi-web-fetch",
      "build:anubis-worker": buildWorker("anubis"),
      "build:aws-waf-worker": buildWorker("aws-waf"),
      "benchmark:web-fetch-extraction": `node ${webFetch}/scripts/benchmark-extraction.ts`,
      "benchmark:web-fetch-focus": `node ${webFetch}/scripts/benchmark-focus.ts`,
    },
  },
  fmt: {
    ignorePatterns: [
      "dist/**",
      "packages/pi-web-fetch/workers/anubis-solver.js",
      "packages/pi-web-fetch/workers/anubis-worker.js",
      "pnpm-lock.yaml",
      ".github/workflows/*.lock.yml",
      ".agent/**",
      ".agents/**",
      ".claude/**",
      ".codex/**",
      ".continue/**",
      ".cursor/**",
      ".gemini/**",
      ".opencode/**",
      ".pi/**",
      ".roo/**",
      ".vite-hooks/**",
      ".windsurf/**",
    ],
    printWidth: 100,
    tabWidth: 2,
    useTabs: false,
  },
  lint: {
    ignorePatterns: [
      "**/node_modules/**",
      "dist/**",
      "packages/pi-web-fetch/workers/anubis-solver.js",
      "packages/pi-web-fetch/workers/anubis-worker.js",
      ".agent/**",
      ".agents/**",
      ".claude/**",
      ".codex/**",
      ".continue/**",
      ".cursor/**",
      ".gemini/**",
      ".opencode/**",
      ".pi/**",
      ".roo/**",
      ".vite-hooks/**",
      ".windsurf/**",
    ],
    options: {
      typeAware: true,
      typeCheck: true,
    },
  },
  staged: {
    "*": "vp check --fix",
  },
});
