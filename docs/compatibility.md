# Provider compatibility investigations

Use this workflow for upstream changes affecting `pi-opencode-free`. Inspect only artifacts you are authorized to examine. Do not run downloaded code or inspect account-token stores. Live testing is separate and follows [testing.md](testing.md).

## Capture and compare

The inventory command reads one explicitly selected, regular file without executing it or accessing the network. It reports its size, SHA-256, detected binary format and presence of a small, provider-specific set of literal strings. It does not extract credentials, model lists, values, paths or surrounding text. It accepts files up to 512 MiB.

```bash
node scripts/compatibility.ts capture opencode /path/to/cli-binary > /private/path/old.json
node scripts/compatibility.ts capture opencode /path/to/new-cli-binary > /private/path/new.json
vp run compatibility:compare /private/path/old.json /private/path/new.json
```

Capture comparable artifacts: a wrapper and the binary it starts are not equivalent. Store output privately, record the upstream version and origin separately, and remove temporary files when done. The tool does not establish artifact authenticity, extract versions or enumerate models. A hash identifies the bytes inspected; it does not prove provenance. File hashes may themselves be sensitive for private artifacts.

Markers are case-sensitive byte substrings. A hit establishes only that a string exists in the file; a miss does not establish absence of a feature (bundling, compression or alternate spelling can hide it). Comparing identical markers does not prove behavior is unchanged. For deeper inspection, work on a copy, inventory before disassembly, and limit output. Do not publish raw binary strings or credentials.

## Request evidence

Do not intercept system TLS or install a root certificate to inspect provider traffic. For our extension, use its injectable fetch boundary. The example below bypasses the default inference transport: it can show the request supplied to the injected fetcher, but cannot verify the shipped transport, observe the upstream CLI, or decrypt provider traffic.

```ts
import { createCaptureFetch } from "./scripts/request-capture.ts";
import { registerOpencodeFree } from "./packages/pi-opencode-free/src/index.ts";

const capture = createCaptureFetch(realFetch);
registerOpencodeFree(pi, { fetcher: capture.fetch, randomSeed, sessionStore });
// After the authorized live check:
await writeFile("/private/path/capture.json", JSON.stringify(capture.snapshot()));
```

It records method, sanitized target, explicitly supplied header names and values, a request-body sample, status and error occurrence. Large JSON bodies can retain message text, including prompts and other private data; the sample has no overall size cap. Streaming Request bodies are recorded without reading them. It omits response bodies and error text. Known authorization, cookie, API-key, secret fields, and credential-bearing query keys are redacted, but header redaction covers only recognized names: unrecognized header names may retain credentials, and recorded header values must not be assumed non-sensitive. Review and manually redact every snapshot before sharing it, and keep it outside the worktree. A captured `200` establishes a response status, not model entitlement or correctness.

Create an explicit evidence record from sanitized findings:

```bash
node scripts/request-capture.ts evidence 'Does the header exist?' \
  '{"observed":["- Header present in capture"],"inferred":[],"unknown":["- Server enforcement"]}'
```

## Historical gateway observations

Checks on 2026-10-28 against OpenCode CLI 2.2.0 returned different statuses when transport or request shape changed. A `429` did not distinguish quota, model availability, or request refusal. A 2026-11-09 `beam-free` compaction succeeded, but that result applies only to the model, request, and service state tested. These observations are not published requirements or evidence of current access. See [provider architecture](architecture.md#provider-requests) for the current adapter contract.

## Advertised CLI version

`CLIENT_VERSION` in `packages/pi-opencode-free/src/client-headers.ts` is a wire-compatibility value, not a minimum supported version. The extension does not look up a version at runtime.

When reviewing an upstream release, compare the advertised user agent with the pinned value. Keep the existing pin unless compatibility evidence supports an update. If changing it, record the version and evidence, run the provider's tests, and follow [testing.md](testing.md) for any authorized live verification.

## Evidence and fixes

Record upstream version, artifact identity, source location, date and limitations. Distinguish static observations from runtime observations and inferences; mark unverified claims unknown. For protocol differences, isolate one variable in an authorized controlled test. Sanitize any evidence and convert confirmed regressions into deterministic fixtures before changing runtime behavior. Preserve the security and regression requirements in [development.md](development.md) and the trust boundaries in [architecture.md](architecture.md).
