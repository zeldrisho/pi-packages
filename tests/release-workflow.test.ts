import { spawnSync } from "node:child_process";
import { mkdtempSync, readFileSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { describe, expect, it } from "vite-plus/test";

const workflow = readFileSync(
  new URL("../.github/workflows/release.yml", import.meta.url),
  "utf8",
).replaceAll("\r\n", "\n");
const verification = workflow.match(
  /^( +)- name: Verify published package version\n[\s\S]*?^\1 {2}run: \|\n([\s\S]*?)(?=^\1- name: )/m,
)?.[2];
if (!verification) throw new Error("Missing npm verification step");

// Exercise the workflow's actual shell under errexit without a network or real sleeps.
const mocks = `
attempt=0
sleep() { echo "sleep $1"; attempt=$((attempt + 1)); }
node() { "$TEST_NODE" "$@"; }
vp() { printf '%s' '{"integrity":"test-integrity"}'; }
curl() {
  local offset=$attempt reply
  for reply in $REGISTRY_REPLIES; do
    if (( offset == 0 )); then break; fi
    offset=$((offset - 1))
  done
  echo "registry reply: $reply" >&2
  case "$reply" in
    timeout) printf 000; return 28 ;;
    200) printf '%s' '{"name":"@test/pkg","version":"1.0.0","dist":{"integrity":"test-integrity"}}' > "$RUNNER_TEMP/registry.json" ;;
  esac
  printf '%s' "$reply"
}
`;

function verify(replies: string) {
  const temp = mkdtempSync(join(tmpdir(), "pi-npm-visibility-"));
  try {
    // Keep local Bash startup files out of the mocked workflow's output.
    const args = [
      "--noprofile",
      "--norc",
      "-e",
      "-o",
      "pipefail",
      "-c",
      `${mocks}\n${verification}`,
    ];
    const result = spawnSync("bash", args, {
      encoding: "utf8",
      timeout: 5000,
      env: {
        PATH: process.env.PATH,
        TEST_NODE: process.execPath,
        RUNNER_TEMP: temp,
        PACKAGE_NAME: "@test/pkg",
        PACKAGE_VERSION: "1.0.0",
        VERSION_EXISTED: "false",
        REGISTRY_REPLIES: replies,
      },
    });
    if (result.error) throw result.error;
    return result;
  } finally {
    rmSync(temp, { recursive: true, force: true });
  }
}

// The GitHub release job runs under Bash on Linux.
describe.skipIf(process.platform === "win32")("npm visibility after publishing", () => {
  it("backs off on 404 and verifies the package when it becomes visible", () => {
    const result = verify("404 404 200");
    expect(result.status).toBe(0);
    expect(result.stderr.trim().split("\n")).toEqual([
      "registry reply: 404",
      "registry reply: 404",
      "registry reply: 200",
    ]);
    expect(result.stdout.match(/^sleep .+$/gm)).toEqual(["sleep 5", "sleep 10"]);
  });

  it("retries a curl timeout under bash errexit", () => {
    const result = verify("timeout 200");
    expect(result.status).toBe(0);
    expect(result.stdout).toContain("timed out; retrying");
    expect(result.stdout).toContain("sleep 5");
    expect(result.stderr).toContain("registry reply: 200");
  });

  it("fails after exhausting the 404 backoff without suggesting a republish", () => {
    const result = verify("404");
    expect(result.status).toBe(1);
    expect(result.stderr.match(/registry reply: 404/g)).toHaveLength(11);
    expect(result.stdout.match(/^sleep .+$/gm)).toEqual([
      "sleep 5",
      "sleep 10",
      "sleep 20",
      ...Array<string>(7).fill("sleep 30"),
    ]);
    expect(result.stderr).toContain("Rerun once it is visible; do not republish.");
  });

  it("stops immediately on an unexpected registry response", () => {
    const result = verify("503 200");
    expect(result.status).toBe(1);
    expect(result.stderr.trim().split("\n")).toEqual([
      "registry reply: 503",
      "Unexpected npm registry response: HTTP 503",
    ]);
    expect(result.stdout).toBe("");
  });
});
