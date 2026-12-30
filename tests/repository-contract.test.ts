import { existsSync } from "node:fs";
import { readFile, readdir } from "node:fs/promises";
import { join, resolve } from "node:path";
import { describe, expect, it } from "vite-plus/test";

const root = resolve(import.meta.dirname, "./..");

const packagesDirectory = join(root, "packages");

const packageDirectories = (await readdir(packagesDirectory, { withFileTypes: true }))
  .filter(
    (entry) =>
      entry.isDirectory() && existsSync(join(packagesDirectory, entry.name, "package.json")),
  )
  .map((entry) => entry.name)
  .sort();

const readme = await readFile(join(root, "README.md"), "utf8");

const workspace = await readFile(join(root, "pnpm-workspace.yaml"), "utf8");

const lockfile = await readFile(join(root, "pnpm-lock.yaml"), "utf8");

const rootManifest: RepositoryManifest = JSON.parse(
  await readFile(join(root, "package.json"), "utf8"),
);

const releaseWorkflow = await readFile(join(root, ".github/workflows/release.yml"), "utf8");

const expectedFiles = ["src", "CHANGELOG.md"];

interface RepositoryManifest {
  packageManager?: string;
  devEngines?: { packageManager?: { name?: string; version?: string } };
  dependencies?: Record<string, string>;
  devDependencies?: Record<string, string>;
  peerDependencies?: Record<string, string>;
  optionalDependencies?: Record<string, string>;
}

const packageSpecificFiles = new Map([
  ["pi-gate", ["config.schema.json"]],
  ["pi-web-fetch", ["workers"]],
]);

const contentOnlyPackages = new Map([
  ["pi-catppuccin", { files: ["themes"], pi: { themes: ["./themes"] } }],
  ["pi-init", { files: ["prompts/init.md"], pi: { prompts: ["./prompts/init.md"] } }],
]);

const expectedTypeScriptConfiguration = {
  extends: "../../tsconfig.json",
  include: ["src", "tests"],
};

const synchronizedInfrastructurePairs = [
  ["packages/pi-web-fetch/src/cache.ts", "packages/pi-web-search/src/cache.ts"],
  ["packages/pi-web-fetch/src/inflight.ts", "packages/pi-web-search/src/inflight.ts"],
  ["packages/pi-web-fetch/src/render.ts", "packages/pi-web-search/src/render.ts"],
];

function parseCatalog(yaml: string): Map<string, string> {
  const catalog = new Map<string, string>();
  let inCatalog = false;

  for (const line of yaml.split(/\r?\n/)) {
    if (!inCatalog) {
      if (/^catalog:\s*$/.test(line)) inCatalog = true;
      continue;
    }

    if (/^\S/.test(line)) break;
    const match = line.match(/^ {2}"?([A-Za-z0-9@._/-]+)"?:\s*(?:"([^"]*)"|(\S+))?/);

    if (match) catalog.set(match[1], match[2] ?? match[3] ?? "");
  }

  return catalog;
}

/** Reads the flat workspace override entries, preserving selectors and catalog aliases. */
function parseOverrides(yaml: string): Map<string, string> {
  const overrides = new Map<string, string>();
  let inOverrides = false;

  for (const line of yaml.split(/\r?\n/)) {
    if (!inOverrides) {
      if (/^overrides:\s*$/.test(line)) inOverrides = true;
      continue;
    }

    if (/^\S/.test(line)) break;
    if (/^\s*(?:#|$)/.test(line)) continue;
    const match = line.match(
      /^ {2}(["']?)([A-Za-z0-9@._/*>-]+)\1:\s*(?:"([^"]*)"|'([^']*)'|(\S+))/,
    );
    if (!match) fail(`unsupported workspace override: ${line.trim()}`);
    overrides.set(match[2], match[3] ?? match[4] ?? match[5]);
  }

  return overrides;
}

/** Reads package versions without swallowing pnpm peer suffixes or YAML quotes. */
function resolvedVersions(lockfile: string, name: string): string[] {
  const escapedName = name.replaceAll(/[.*+?^${}()|[\]\\]/g, "\\$&");
  const occurrences =
    lockfile.match(new RegExp(`${escapedName}@\\d+\\.\\d+\\.\\d+[^\\s:()'"]*`, "g")) ?? [];

  return occurrences.map((occurrence) => occurrence.slice(name.length + 1));
}

/** Reads the direct child resolution from each matching parent snapshot. */
function resolvedChildVersions(lockfile: string, parent: string, child: string): string[] {
  // pnpm can embed earlier snapshots for its package-manager dependencies.
  const snapshots =
    lockfile
      .replaceAll("\r\n", "\n")
      .split(/^snapshots:[ \t]*$/m)
      .slice(1)
      .at(-1) ?? "";
  const versions: string[] = [];

  for (const block of snapshots.split(/\n {2}(?=\S)/)) {
    const [key, ...lines] = block.split("\n");
    if (!key.replace(/^["']/, "").startsWith(`${parent}@`)) continue;

    for (const line of lines) {
      const match = line.match(/^ {6}(["']?)([^\s:"']+)\1: (\S+)$/);
      if (match?.[2] === child) versions.push(match[3]);
    }
  }

  return versions;
}

function checkOverrides(workspace: string, lockfile: string): void {
  for (const [selector, version] of parseOverrides(workspace)) {
    if (version === "catalog:") continue;
    const scoped = selector.match(/^([^>]+)>(.+)@\d+\.(?:x|\d+\.(?:x|\d+))$/);
    const patchLine = selector.match(/^(.*)@(\d+\.\d+\.)x$/);
    const resolved = scoped
      ? resolvedChildVersions(lockfile, scoped[1], scoped[2])
      : resolvedVersions(lockfile, patchLine?.[1] ?? selector);

    if (!resolved.includes(version)) {
      fail(
        `${selector} is overridden to ${version} but that version is absent from its lockfile resolutions; update the lockfile or remove the override`,
      );
    }

    for (const actual of resolved) {
      if (patchLine && !actual.startsWith(patchLine[2])) continue;
      if (actual !== version) {
        fail(
          `${selector} is overridden to ${version} but the lockfile resolves ${actual}; update the lockfile or remove the override`,
        );
      }
    }
  }
}

/**
 * Checks if two string arrays contain the same values regardless of order.
 *
 * @param actual - The actual array of strings
 * @param expected - The expected array of strings
 * @returns `true` if both arrays contain the same values when sorted
 */
function sameValues(actual: string[], expected: string[]) {
  const compare = (left: string, right: string) => left.localeCompare(right);

  return JSON.stringify([...actual].sort(compare)) === JSON.stringify([...expected].sort(compare));
}

/**
 * Throws an error indicating a repository contract violation.
 *
 * @param message - The violation message to include in the error
 * @throws Always throws an Error with the prefixed message
 */
function fail(message: string): never {
  throw new Error(`Repository contract violation: ${message}`);
}

/** Allows a new package to keep its first release notes under Unreleased. */
function changelogMatchesVersion(changelog: string, version: string): boolean {
  const latest = changelog.match(
    /^## \[(\d+\.\d+\.\d+(?:-[0-9A-Za-z.-]+)?(?:\+[0-9A-Za-z.-]+)?)\]/m,
  )?.[1];

  if (latest !== undefined) return latest === version;

  return version === "0.1.0" && /^## \[Unreleased\]\s*$/m.test(changelog);
}

describe("repository contracts", () => {
  it("allows an unreleased first version but still enforces released versions", () => {
    expect(changelogMatchesVersion("## [Unreleased]\n\n### Added\n- Feature", "0.1.0")).toBe(true);
    expect(changelogMatchesVersion("## [Unreleased]\n", "0.2.0")).toBe(false);
    expect(
      changelogMatchesVersion("## [Unreleased]\n\n## [0.1.0-rc.1] - 2026-01-01", "0.1.0"),
    ).toBe(false);
    expect(changelogMatchesVersion("## [0.1.0+build.1] - 2026-01-01", "0.1.0")).toBe(false);
    expect(changelogMatchesVersion("# Changelog\n", "0.1.0")).toBe(false);
    expect(changelogMatchesVersion("## [Unreleased]\n\n## [0.1.0] - 2026-01-01", "0.1.0")).toBe(
      true,
    );
    expect(changelogMatchesVersion("## [Unreleased]\n\n## [0.1.0] - 2026-01-01", "0.2.0")).toBe(
      false,
    );
  });

  it("publishes and verifies the exact npm version before announcing a GitHub release", () => {
    const steps = [
      "Write release notes",
      "Check published package version",
      "Publish package",
      "Verify published package version",
      "Create or verify GitHub release",
    ];

    const positions = steps.map((step) => releaseWorkflow.indexOf(`- name: ${step}\n`));
    expect(positions.every((position, i) => position > (positions[i - 1] ?? -1))).toBe(true);

    const publish = releaseWorkflow.slice(positions[2], positions[3]);
    expect(publish).toMatch(/^\s*if:\s*steps\.registry\.outputs\.exists == 'false'\s*$/m);

    const verification = releaseWorkflow.slice(positions[3], positions[4]);
    expect(verification).toContain("vp pm pack -- --json");
    expect(verification).toContain("pkg.dist.integrity !== process.env.EXPECTED_INTEGRITY");
    expect(releaseWorkflow.slice(positions[4])).not.toMatch(/^\s*if:/m);
  });

  it("creates GitHub releases with gh release create on component tag push", () => {
    // Scope these checks to the relevant blocks without depending on key order or spacing.
    function entry(lines: string[], key: string): string[] {
      const indent = lines[0]?.search(/\S/) ?? 0;
      const keyPattern = new RegExp(`^["']?${key}["']?:`);
      const start = lines.findIndex(
        (line) => line.search(/\S/) === indent && keyPattern.test(line.trimStart()),
      );
      if (start === -1) return [];

      const end = lines.findIndex((line, i) => i > start && line.search(/\S/) <= indent);
      return lines.slice(start, end === -1 ? undefined : end);
    }

    const lines = releaseWorkflow.split(/\r?\n/).filter((line) => !/^\s*(?:#|$)/.test(line));
    const [, ...triggers] = entry(lines, "on");
    const [, ...push] = entry(triggers, "push");
    const [, ...jobs] = entry(lines, "jobs");
    const [, ...publishJob] = entry(jobs, "release");
    const [, ...permissions] = entry(publishJob, "permissions");

    expect(lines.join("\n")).not.toMatch(/\buses:\s*["']?softprops\/action-gh-release\b/);
    expect(entry(push, "tags").join("\n")).toMatch(/^\s*-\s+["']\*-v\*\.\*\.\*["']\s*(?:#.*)?$/m);
    expect(entry(publishJob, "environment")[0]).toMatch(/:\s+["']?publish["']?\s*(?:#.*)?$/);
    expect(entry(permissions, "id-token")[0]).toMatch(/:\s+["']?write["']?\s*(?:#.*)?$/);
    const commands = publishJob.join("\n").replaceAll(/\\\n[ \t]*/g, " ");
    expect(commands).toMatch(
      /^[ \t]*gh[ \t]+release[ \t]+create\b[^\n]*[ \t]--verify-tag(?:\s|$)/m,
    );
  });

  it("README catalog matches active packages", () => {
    const documentedDirectories = [...readme.matchAll(/\]\(packages\/([A-Za-z0-9._-]+)\)/g)].map(
      (match) => match[1],
    );

    const activeDirectories = packageDirectories;

    if (!sameValues(documentedDirectories, activeDirectories)) {
      fail(
        `README package catalog does not match active packages: documented=${documentedDirectories
          .sort((left, right) => left.localeCompare(right))
          .join(",")} actual=${activeDirectories.join(",")}`,
      );
    }
  });

  it("synchronized infrastructure files are byte-for-byte identical", async () => {
    for (const [left, right] of synchronizedInfrastructurePairs) {
      const [leftContents, rightContents] = await Promise.all([
        readFile(join(root, left)),
        readFile(join(root, right)),
      ]);

      if (!leftContents.equals(rightContents)) {
        fail(`${left} and ${right} must remain byte-for-byte identical; update both intentionally`);
      }
    }
  });

  it("parses wildcard and patch-line override selectors", () => {
    const parsed = parseOverrides(
      'overrides:\n  vite@*: "catalog:"\n  cross-spawn@7.0.x: "7.1.2"\n',
    );

    expect(parsed.get("vite@*")).toBe("catalog:");
    expect(parsed.get("cross-spawn@7.0.x")).toBe("7.1.2");
  });

  it("reads exact versions from package keys and peer references", () => {
    const fixture = `undici@8.0.x: 8.12.2
  undici@8.12.2:
  'openai@7.19.0(undici@8.12.2)(ws@8.21.3)':
  'openai@7.19.0(undici@8.10.2)(ws@8.21.3)':
  '@scope/client@1.2.3(undici@8.12.2)':`;

    expect(resolvedVersions(fixture, "undici")).toEqual(["8.12.2", "8.12.2", "8.10.2", "8.12.2"]);
    expect(resolvedVersions(fixture, "@scope/client")).toEqual(["1.2.3"]);
    expect(resolvedVersions(fixture, "absent")).toEqual([]);
  });

  it.each(["11.0.3", "11.x"])("checks the parent-qualified override for %s", (range) => {
    const selector = `@earendil-works/pi-coding-agent>minimatch@${range}`;
    const workspace = `overrides:\n  "${selector}": "11.0.9"\n`;
    const lock = (version: string) => `snapshots:
  '@pnpm/exe@12.23.0': {}
lockfileVersion: '9.0'
snapshots:
  '@earendil-works/pi-coding-agent@1.6.0(ws@8.22.0)':
    dependencies:
      minimatch: ${version}
  other-parent@1.0.0:
    dependencies:
      minimatch: 11.0.9
`;

    expect(parseOverrides(workspace).get(selector)).toBe("11.0.9");
    expect(() => checkOverrides(workspace, lock("11.0.9"))).not.toThrow();
    expect(() => checkOverrides(workspace, lock("11.0.3"))).toThrow(selector);
    expect(() =>
      checkOverrides(workspace, lock("11.0.9").replace("      minimatch: 11.0.9\n", "")),
    ).toThrow(selector);
  });

  it("workspace overrides match the lockfile", () => {
    checkOverrides(workspace, lockfile);
  });

  it("workspace catalog covers every catalog reference", async () => {
    const catalog = parseCatalog(workspace);
    const referenced = new Map<string, string[]>();

    const manifests = [
      { directory: ".", manifest: rootManifest },
      ...(await Promise.all(
        packageDirectories.map(async (directory) => ({
          directory,
          manifest: JSON.parse(
            await readFile(join(packagesDirectory, directory, "package.json"), "utf8"),
          ),
        })),
      )),
    ];

    for (const { directory, manifest } of manifests) {
      const sections = [
        "dependencies",
        "devDependencies",
        "peerDependencies",
        "optionalDependencies",
      ] as const;

      for (const section of sections) {
        for (const [name, value] of Object.entries(manifest[section] ?? {})) {
          if (value !== "catalog:") continue;
          referenced.set(name, [...(referenced.get(name) ?? []), `${directory}:${section}`]);
        }
      }
    }

    for (const [selector, version] of parseOverrides(workspace)) {
      if (version !== "catalog:") continue;
      const name = selector.split("@")[0];
      referenced.set(name, [...(referenced.get(name) ?? []), "workspace override"]);
    }

    for (const [name, sources] of referenced) {
      if (!catalog.has(name)) {
        fail(
          `${name} is referenced as catalog: by ${sources.join(", ")} but missing from the catalog`,
        );
      }
    }

    for (const name of catalog.keys()) {
      if (!referenced.has(name)) {
        fail(`${name} is defined in the workspace catalog but nothing references catalog:`);
      }
    }
  });

  it("pnpm is the only allowed lockfile — no npm/yarn/bun locks", async () => {
    // Mirrors `pi` guardrails `no-npm` + `lock-files`: this repo uses `vp`/`pnpm`
    // via `catalog:` — any `package-lock.json`/`yarn.lock`/`bun.lock` would
    // indicate a wrong package manager was used and would break workspace
    // catalog resolution.
    const rootEntries = await readdir(root);

    const forbidden = new Set([
      "package-lock.json",
      "npm-shrinkwrap.json",
      "yarn.lock",
      "bun.lock",
      "bun.lockb",
    ]);

    const found = rootEntries.filter((entry) => forbidden.has(entry));

    if (found.length > 0) {
      fail(`repository root must not contain ${found.join(", ")} — use pnpm via vp install`);
    }

    const packageLocks = await Promise.all(
      packageDirectories.map(async (directory) => {
        const entries = await readdir(join(packagesDirectory, directory));

        return entries
          .filter((entry) => forbidden.has(entry))
          .map((entry) => `${directory}/${entry}`);
      }),
    );

    const foundInPackages = packageLocks.flat();

    if (foundInPackages.length > 0) {
      fail(`packages must not contain ${foundInPackages.join(", ")} — use pnpm via vp install`);
    }
  });

  it("package src contains only TypeScript — no JS build output", async () => {
    // Mirrors `pi` guardrails `typescript-only` (blocks `*.js`): published
    // packages use `files: ["src", ...]` and Pi loads TypeScript directly —
    // a stray `src/*.js` would be published without a build step.
    for (const directory of packageDirectories) {
      if (contentOnlyPackages.has(directory)) continue;
      const stack = [join(packagesDirectory, directory, "src")];

      while (stack.length > 0) {
        // SAFETY: stack is non-empty by while condition — pop always returns a string.
        const current = stack.pop() as string;
        const entries = await readdir(current, { withFileTypes: true });

        for (const entry of entries) {
          const full = join(current, entry.name);

          if (entry.isDirectory()) {
            stack.push(full);
          } else if (
            entry.name.endsWith(".js") ||
            entry.name.endsWith(".cjs") ||
            entry.name.endsWith(".mjs")
          ) {
            const relative = full.slice(root.length + 1);
            fail(`${relative} must not exist — packages publish TypeScript directly; use *.ts`);
          }
        }
      }
    }
  });

  it("packages match the uniform package contracts", async () => {
    for (const directory of packageDirectories) {
      const packageDirectory = join(packagesDirectory, directory);
      const manifest = JSON.parse(await readFile(join(packageDirectory, "package.json"), "utf8"));

      const contentOnly = contentOnlyPackages.get(directory);

      const expectedName = `@zeldrisho/${directory}`;
      const packageReadme = `https://github.com/zeldrisho/pi-packages/tree/main/packages/${directory}#readme`;
      const packagePath = join("packages", directory);
      const changelog = await readFile(join(packageDirectory, "CHANGELOG.md"), "utf8");

      if (manifest.name !== expectedName) {
        fail(`${directory}/package.json name must be ${expectedName}, received ${manifest.name}`);
      }

      if (
        !manifest.description ||
        manifest.description.length > 200 ||
        !Array.isArray(manifest.keywords) ||
        !manifest.keywords.includes("pi-package")
      ) {
        fail(`${manifest.name} must have a concise description and pi-package keyword`);
      }

      if (
        manifest.homepage !== packageReadme ||
        manifest.bugs?.url !== "https://github.com/zeldrisho/pi-packages/issues" ||
        manifest.repository?.type !== "git" ||
        manifest.repository?.url !== "https://github.com/zeldrisho/pi-packages.git" ||
        manifest.repository?.directory !== packagePath ||
        manifest.author !== "zeldrisho" ||
        manifest.publishConfig?.access !== "public"
      ) {
        fail(`${manifest.name} has inconsistent publication metadata`);
      }

      if (!changelogMatchesVersion(changelog, manifest.version)) {
        fail(
          `${manifest.name} version must match its latest changelog heading, or be an unreleased 0.1.0`,
        );
      }

      if (["README.md", "LICENSE"].some((file) => (manifest.files ?? []).includes(file))) {
        fail(`${manifest.name} must rely on npm's automatic README and LICENSE inclusion`);
      }

      if (manifest.scripts !== undefined) {
        fail(`${manifest.name} must use Vite+ commands directly instead of declaring scripts`);
      }

      if (contentOnly && (manifest.devDependencies || manifest.dependencies)) {
        fail(`${manifest.name} content-only packages must not declare dependencies`);
      }

      const tsconfigPath = join(packageDirectory, "tsconfig.json");

      if (contentOnly) {
        await expect(readFile(tsconfigPath, "utf8")).rejects.toMatchObject({ code: "ENOENT" });
      } else {
        const typeScriptConfiguration: unknown = JSON.parse(await readFile(tsconfigPath, "utf8"));
        expect(typeScriptConfiguration, tsconfigPath).toEqual(expectedTypeScriptConfiguration);
      }

      const packageFiles = contentOnly
        ? [...contentOnly.files, "CHANGELOG.md"]
        : [...expectedFiles, ...(packageSpecificFiles.get(directory) ?? [])];

      if (!sameValues(manifest.files ?? [], packageFiles)) {
        fail(
          `${manifest.name} files must contain only ${packageFiles.join(", ")}; received ${(manifest.files ?? []).join(", ")}`,
        );
      }

      const piPaths = Object.values(manifest.pi ?? {}).flatMap((paths) =>
        Array.isArray(paths)
          ? paths.filter((path): path is string => typeof path === "string")
          : [],
      );

      for (const path of [...packageFiles, ...piPaths]) {
        if (!existsSync(join(packageDirectory, path))) {
          fail(`${manifest.name} references missing package path ${path}`);
        }
      }

      if (contentOnly) {
        expect(manifest.pi, `${manifest.name} must expose only its declared Pi resources`).toEqual(
          contentOnly.pi,
        );
      } else if (JSON.stringify(manifest.pi?.extensions) !== JSON.stringify(["./src/index.ts"])) {
        fail(`${manifest.name} must expose only ./src/index.ts as its Pi extension`);
      }

      const catalogRow = readme
        .split("\n")
        .find((line) => line.includes(`](packages/${directory})`));
      const pendingFirstRelease =
        manifest.version === "0.1.0" && catalogRow?.includes("Pending first npm release");

      if (!pendingFirstRelease && !catalogRow?.includes(`pi install npm:${manifest.name}`)) {
        fail(`README package catalog is missing the install command for ${manifest.name}`);
      }
    }
  });
});
