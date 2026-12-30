import { defineConfig } from "vite-plus";
import { configDefaults } from "vite-plus/test/config";

const webFetch = "packages/pi-web-fetch";
// Both tools honor .gitignore, which already covers build output.
const checkIgnorePatterns = [`${webFetch}/workers/anubis-{solver,worker}.js`, ".vite-hooks/**"];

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
    // Resolve the shared setup from the repo even when invoked from a package.
    root: import.meta.dirname,
    setupFiles: ["./tests/cache-env.setup.ts"],
    forceRerunTriggers: [
      ...configDefaults.forceRerunTriggers,
      // Vitest matches rerun triggers against absolute paths.
      "**/.github/**",
      "**/*.md",
      "**/tsconfig*.json",
      "**/*.schema.json",
      "**/pnpm-*.yaml",
      "**/tests/fixtures/**",
      "**/workers/**",
      "**/tests/cache-env.setup.ts",
      // The repository contract reads these copied modules directly from disk.
      "**/packages/pi-web-{fetch,search}/src/{cache,inflight,render}.ts",
    ],
  },
  run: {
    // Preserve the previous uncached behavior of the maintenance scripts.
    cache: { tasks: false },
    tasks: {
      ready: {
        command: "vp test",
        dependsOn: ["ready:check", "test:packages"],
      },
      "ready:check": "vp check --continue-on-error",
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
    ignorePatterns: [...checkIgnorePatterns, "pnpm-lock.yaml", ".github/workflows/*.lock.yml"],
    printWidth: 100,
    tabWidth: 2,
    useTabs: false,
  },
  lint: {
    ignorePatterns: checkIgnorePatterns,
    jsPlugins: [{ name: "vite-plus", specifier: "vite-plus/oxlint-plugin" }],
    rules: {
      "vite-plus/prefer-vite-plus-imports": "error",
      "typescript/ban-ts-comment": "error",
      "typescript/no-floating-promises": "error",
      "typescript/no-misused-promises": "error",
    },
    options: {
      typeAware: true,
      typeCheck: true,
    },
  },
  staged: {
    "*": "vp check --fix",
  },
});
