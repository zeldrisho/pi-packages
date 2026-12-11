import { spawnSync, type SpawnSyncOptionsWithStringEncoding } from "node:child_process";
import {
  chmodSync,
  mkdirSync,
  mkdtempSync,
  readFileSync,
  readdirSync,
  rmSync,
  statSync,
  writeFileSync,
} from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { fileURLToPath } from "node:url";
import { afterEach, beforeEach, describe, expect, it } from "vite-plus/test";

const scriptPath = fileURLToPath(new URL("../scripts/varlock/brave.sh", import.meta.url));

// BSD and util-linux script provide a PTY without calling the real Varlock CLI.
describe.skipIf(process.platform !== "darwin" && process.platform !== "linux")(
  "Varlock Brave setup",
  () => {
    let home: string;
    let config: string;
    let local: string;
    let schema: string;
    let bin: string;

    beforeEach(() => {
      home = mkdtempSync(join(tmpdir(), "brave-varlock-"));
      config = join(home, ".config", "varlock", "pi");
      local = join(config, ".env.local");
      schema = join(config, ".env.schema");
      bin = join(home, "bin");
      mkdirSync(bin);
      writeFileSync(
        join(bin, "varlock"),
        `#!/bin/sh
[ "$1" = load ] || exit 99
if [ "$VARLOCK_FAIL" = 1 ]; then
  printf 'partial update\\n' > .env.local
  exit 23
fi
`,
        { mode: 0o700 },
      );
    });

    afterEach(() => {
      rmSync(home, { recursive: true, force: true });
    });

    function run(mode: "prepare" | "enter" | "enter --answers", fail = false) {
      const env = {
        HOME: home,
        PATH: `${bin}:/usr/bin:/bin`,
        BRAVE_SCRIPT: scriptPath,
        VARLOCK_FAIL: fail ? "1" : "0",
      };
      const options: SpawnSyncOptionsWithStringEncoding = {
        env,
        encoding: "utf8",
        timeout: 3000,
        stdio: ["ignore", "pipe", "pipe"],
      };
      const result =
        mode === "prepare"
          ? spawnSync("sh", [scriptPath, mode], options)
          : process.platform === "darwin"
            ? spawnSync(
                "script",
                ["-q", "/dev/null", "sh", scriptPath, ...mode.split(" ")],
                options,
              )
            : spawnSync("script", ["-qec", `sh "$BRAVE_SCRIPT" ${mode}`, "/dev/null"], options);
      expect(result.error).toBeUndefined();
      return result;
    }

    function expectLocal(contents: string) {
      expect(readFileSync(local, "utf8")).toBe(contents);
      expect(readdirSync(config).sort()).toEqual([".env.local", ".env.schema"]);
    }

    it("preserves existing local assignments during prepare", () => {
      mkdirSync(config, { recursive: true });
      const original = "BRAVE_SEARCH_API_KEY=example\n";
      writeFileSync(local, original);

      expect(run("prepare").status).toBe(0);
      expectLocal(original);
    });

    it("stops on a schema mismatch before modifying local state", () => {
      mkdirSync(config, { recursive: true });
      chmodSync(config, 0o755);
      const customSchema = "OTHER_KEY=\n";
      writeFileSync(schema, customSchema);

      const result = run("prepare");
      expect(result.status).toBe(1);
      expect(result.stderr).toContain("Existing schema differs");
      expect(readFileSync(schema, "utf8")).toBe(customSchema);
      expect(readdirSync(config)).toEqual([".env.schema"]);
      expect(statSync(config).mode & 0o777).toBe(0o755);
    });

    it.each([undefined, " \t", ' "" ', " '' "])(
      "prompts for missing or blank keys (%s)",
      (value) => {
        expect(run("prepare").status).toBe(0);
        if (value !== undefined) {
          writeFileSync(local, `BRAVE_SEARCH_API_KEY=${value}\nBRAVE_ANSWERS_API_KEY=${value}\n`);
        }

        const result = run("enter --answers");
        expect(result.status, `${result.stdout}${result.stderr}`).toBe(0);
        expectLocal(
          "BRAVE_SEARCH_API_KEY=varlock(prompt)\nBRAVE_ANSWERS_API_KEY=varlock(prompt)\n",
        );
      },
    );

    it("keeps existing nonempty values and does not opt into Answers", () => {
      expect(run("prepare").status).toBe(0);
      const original = 'BRAVE_SEARCH_API_KEY="example"\nBRAVE_ANSWERS_API_KEY=""\n';
      writeFileSync(local, original);

      expect(run("enter").status).toBe(0);
      expectLocal(original);
    });

    it("restores the original file and removes temporary files on Varlock failure", () => {
      expect(run("prepare").status).toBe(0);
      const original = "# Preserve this comment\nBRAVE_SEARCH_API_KEY=''\n";
      writeFileSync(local, original);

      expect(run("enter", true).status).toBe(23);
      expectLocal(original);
    });
  },
);
