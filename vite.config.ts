import { join } from "node:path";
import cloudflare from "@cloudflare/oxlint-config/vite-plus";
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
    extends: [cloudflare],
    env: cloudflare.env,
    ignorePatterns: [
      ...cloudflare.ignorePatterns,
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
    jsPlugins: [{ name: "vite-plus", specifier: "vite-plus/oxlint-plugin" }],
    rules: {
      "vite-plus/prefer-vite-plus-imports": "error",
      "oxc/no-accumulating-spread": "error",
      // Keep standard bracket notation for the workspace's existing array types.
      "typescript/array-type": ["error", { default: "array", readonly: "array" }],
      // Permit single-line guards; require braces for multiline bodies.
      curly: ["error", "multi-line"],
      // Migration baseline: review and re-enable these rules individually.
      "@nkzw/no-instanceof": "off",
      "import/consistent-type-specifier-style": "off",
      "preserve-caught-error": "off",
      "typescript/consistent-type-imports": "off",
      "typescript/no-non-null-assertion": "off",
      "typescript/no-unsafe-argument": "off",
      "typescript/no-unsafe-assignment": "off",
      "typescript/no-unsafe-call": "off",
      "typescript/no-unsafe-member-access": "off",
      "typescript/no-unsafe-return": "off",
      "typescript/no-unsafe-type-assertion": "off",
      "unicorn/consistent-function-scoping": "off",
      "unicorn/prefer-dom-node-append": "off",
      "unicorn/prefer-string-raw": "off",
    },
    overrides: [
      {
        // CLI entry points print progress, results, and errors for operators.
        files: [
          "scripts/compatibility.ts",
          "scripts/request-capture.ts",
          "scripts/sync-web-modules.ts",
          "tests/package-install-test.ts",
        ],
        rules: { "no-console": "off" },
      },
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
