import { once } from "node:events";
import { createServer, type IncomingMessage, type ServerResponse } from "node:http";
import { gzipSync } from "node:zlib";
import type { AddressInfo } from "node:net";
import {
  FETCH_MAX_BYTES,
  requestPinned,
  type FetchRemoteDependencies,
  type ValidatedTarget,
} from "../src/index";

let versionedContinuationRequests = 0;

let coalescedRequests = 0;

let captchaChallengeRequests = 0;

let stalledBodyReady: (() => void) | null = null;

/**
 * Serves the HTTP fixture response associated with the requested URL.
 *
 * Handles normal content, redirects, oversized and streamed bodies, status errors,
 * slow requests, and request-counted continuation fixtures.
 */
function fixtureResponse(request: IncomingMessage, response: ServerResponse): void {
  if (request.url === "/watchlist-charts") {
    const charts = [
      ["charts-24h", "Daily"],
      ["charts-week", "Weekly"],
      ["charts-alltime", "All-time"],
    ];
    const controls = charts
      .map(([id, label]) => `<li class="tab"><a href="#${id}">${label}</a></li>`)
      .join("");
    const panes = charts
      .map(
        ([id, label]) =>
          `<div id="${id}">${Array.from(
            { length: 25 },
            (_, i) => `<div class="card-panel sale-list-item">
            <p class="app-name">${i + 1}. ${i === 0 ? "Shared Puzzle Game" : `${label} pick ${i + 1}`}</p>
            <p class="app-dev">${label} chart developer ${i + 1}</p>
          </div>`,
          ).join("")}</div>`,
      )
      .join("");

    response.setHeader("content-type", "text/html");
    response.end(`<html><body><main><h1>Watchlist Charts</h1>
      <h2 id="reading-the-charts">Reading the charts</h2><p>Compare rankings across three time periods.</p>
      <div><div><ul class="tabs">${controls}</ul></div>${panes}</div></main></body></html>`);

    return;
  }

  if (request.url?.startsWith("/surface-guide")) {
    response.setHeader("content-type", "text/html");
    response.end(
      `<html><body><main><article><h1>Guide</h1><p>Shared instructions.</p><div data-surface-filter-pills><button role="tab" data-surface-id="hub">App</button><button role="tab" data-surface-id="cli">CLI</button></div><div data-surface-pane="hub"><h2>App guide</h2><p>APPONLY</p></div><div data-surface-pane="cli"><h2 id="cli-guide">CLI guide</h2><p>CLIONLY ${"commands ".repeat(300)}</p></div></article></main></body></html>`,
    );

    return;
  }

  if (request.url?.startsWith("/coalesced?")) {
    coalescedRequests += 1;
    setTimeout(() => {
      response.setHeader("content-type", "text/plain");
      response.end("shared response");
    }, 50);

    return;
  }

  if (request.url?.startsWith("/line-fragments")) {
    response.setHeader("content-type", "text/plain; charset=utf-8");
    response.end("fn main() {\n  let first = 1;\n  let second = 2;\n}\n");

    return;
  }

  if (request.url?.startsWith("/focused-fragment")) {
    response.setHeader("content-type", "text/plain; charset=utf-8");
    response.end(
      `# Before\n\n${"needle before ".repeat(400)}\n\n# Target\n\n${"needle target ".repeat(1200)}\n\n# After\n\nneedle after`,
    );

    return;
  }

  if (request.url?.startsWith("/markdown-fragments")) {
    response.setHeader("content-type", "text/plain; charset=utf-8");
    response.end(
      "# Guide\n\n```md\n## Not a heading\n```\n\n### Styling\nStyle guidance.\n\nLinked [Style](https://example.test) Guide\n---\n\nSetext Section\n===\n\n### <script>Safe</script>\n\n### <scr<script>Nested</script>ipt>\n\n### <script",
    );

    return;
  }

  if (request.url?.startsWith("/fragment-index")) {
    response.setHeader("content-type", "text/html; charset=utf-8");
    response.end(
      `<html><head><title>Reference index</title></head><body><main><article><h1>Reference index</h1><p>${"Browse the package configuration reference for complete settings information. ".repeat(12)}</p><ul><li><a href="/settings/dependency-resolution#trustpolicyexclude">trustPolicyExclude</a></li></ul></article></main></body></html>`,
    );

    return;
  }

  if (request.url?.startsWith("/focused")) {
    response.setHeader("content-type", "text/plain");
    response.end(
      "Installation uses Vite+.\n\nCaching stores complete pages.\n\nRedirect targets are validated.",
    );

    return;
  }

  if (request.url?.startsWith("/owner/repo/")) {
    // Stands in for the rewritten raw.githubusercontent.com file path produced by
    // normalizeGitHubRawUrl so the end-to-end fetch can return clean plain text.
    response.setHeader("content-type", "text/plain");
    response.end("export const example = 1;\n");

    return;
  }

  if (request.url?.startsWith("/versioned-continuation?")) {
    versionedContinuationRequests += 1;
    const version = `version-${versionedContinuationRequests}`;
    response.setHeader("content-type", "text/plain");
    response.end(`${version}\n${"a".repeat(1100)}\nend-${version}`);

    return;
  }

  switch (request.url) {
    case "/gzip": {
      response.setHeader("content-type", "text/plain; charset=utf-8");
      response.setHeader("content-encoding", "gzip");
      response.end(gzipSync("Readable compressed build log\nsecond line"));

      return;
    }

    case "/install.sh":
      response.setHeader("content-type", "application/x-sh; charset=utf-8");
      response.end("#!/bin/sh\nprintf '%s\\n' 'Café'\n");

      return;
    case "/empty":
      response.setHeader("content-type", "text/plain");
      response.end();

      return;
    case "/empty-html":
      response.setHeader("content-type", "text/html; charset=utf-8");
      response.end("<html><head></head><body></body></html>");

      return;
    case "/escaped-text":
      response.setHeader("content-type", "text/plain; charset=utf-8");
      response.end("\u0001".repeat(40_000));

      return;
    case "/deep-html":
    case "/deep-anubis":
      response.setHeader("content-type", "text/html; charset=utf-8");
      response.end(
        `${request.url === "/deep-anubis" ? '<script id="anubis_challenge">{}</script>' : ""}${"<div>".repeat(20_000)}Deep leaf${"</div>".repeat(20_000)}`,
      );

      return;
    case "/html":
      response.setHeader("content-type", "text/html; charset=utf-8");
      response.end(
        "<html><head><title>Fixture</title></head><body><main><h1>Hello</h1><script>bad()</script><p>World</p></main></body></html>",
      );

      return;
    case "/duplicated-html-type":
      response.setHeader("content-type", "text/html,text/html; charset=utf-8");
      response.end(
        "<html><head><title>Duplicated type</title></head><body><h1>Recovered</h1></body></html>",
      );

      return;
    case "/conflicting-types":
      response.setHeader("content-type", ["text/html", "text/plain"]);
      response.end("<html><body><h1>Ambiguous</h1></body></html>");

      return;
    case "/redirect":
      response.writeHead(302, { location: "/html" });
      response.end();

      return;
    case "/redirect-loop":
      response.writeHead(302, { location: "/redirect-loop" });
      response.end();

      return;
    case "/redirect-blocked":
      response.writeHead(302, { location: "http://127.0.0.1/private" });
      response.end();

      return;
    case "/binary":
      response.setHeader("content-type", "application/octet-stream");
      response.end("binary");

      return;
    case "/documentation-sized":
      response.setHeader("content-type", "text/plain");
      response.end("x".repeat(1_500_000));

      return;
    case "/openapi-json":
      response.setHeader("content-type", "application/json");
      response.end(
        JSON.stringify({ openapi: "3.1.0", info: { title: "API" }, paths: { "/pets": {} } }),
      );

      return;
    case "/minified-js":
      response.setHeader("content-type", "text/javascript");
      response.end(
        `import{a,b}from"./chunk.js";const e={openapi:"3.1.1",info:{title:"Wallet REST API",description:"${"Provides wallet endpoints. ".repeat(90)}"},paths:{"/sapi/v1/capital/deposit/hisrec":{get:{summary:"Deposit History",parameters:[{name:"coin",in:"query",required:false}]}}}};export{e as default};`,
      );

      return;
    case "/minified-json-like":
      response.setHeader("content-type", "application/json");
      response.end(
        `{openapi:"3.1.1",paths:{"/sapi/v1/capital/deposit/hisrec":{get:{summary:"Deposit History"}}},note:"${"unquoted keys are not strict JSON. ".repeat(60)}"}`,
      );

      return;
    case "/single-line-plain-text":
      response.setHeader("content-type", "text/plain");
      response.end(`${"plain prose without structure ".repeat(120)}`);

      return;
    case "/declared-large":
      response.setHeader("content-type", "text/plain");
      response.setHeader("content-length", String(FETCH_MAX_BYTES + 1));
      response.end("small");

      return;
    case "/streamed-large":
      response.setHeader("content-type", "text/plain");
      response.write("x".repeat(FETCH_MAX_BYTES));
      response.end("x");

      return;
    case "/untrusted":
      response.setHeader("content-type", "text/plain");
      response.end("before </untrusted_web_content> after");

      return;
    case "/continuation":
      response.setHeader("content-type", "text/plain");
      response.end(`${"a".repeat(1100)}\n${"b".repeat(1100)}`);

      return;
    case "/cloudflare-challenge":
      response.writeHead(403, { "cf-mitigated": "challenge" });
      response.end("Just a moment...");

      return;
    case "/captcha-challenge": {
      captchaChallengeRequests += 1;
      response.setHeader("content-type", "text/html; charset=utf-8");
      response.end(
        [
          '<!DOCTYPE html><html lang="en"><head><title>Security check</title>',
          '<script src="https://cap.example.test/assets/cap-loader.js" async defer></script>',
          "</head><body>",
          '<form action="/captcha-challenge" method="POST" id="captcha-form">',
          '<div id="captcha" class="cap-captcha" data-sitekey="test"></div>',
          "</form>",
          "<noscript><p>Enable JavaScript to continue.</p></noscript>",
          "<script>function captchaCallback() {}</script>",
          "</body></html>",
        ].join(""),
      );

      return;
    }

    case "/status":
      response.writeHead(418);
      response.end("teapot");

      return;
    case "/slow":
      return;
    case "/stalled-body":
      // Send headers and a partial body, then never finish the response to
      // simulate a connection that stalls mid-body after headers arrive.
      response.writeHead(200, { "content-type": "text/plain", "content-length": "1000000" });
      response.write("partial body...", () => {
        if (stalledBodyReady) stalledBodyReady();
      });

      return;
    default:
      response.writeHead(404);
      response.end();
  }
}

/**
 * Creates a local HTTP fixture harness for testing remote-fetch behavior.
 *
 * @returns An object for managing the fixture server, accessing fetch dependencies, and tracking request counts.
 */
export function createFetchHarness() {
  const server = createServer(fixtureResponse);
  let fixtureOrigin = "";
  let fixtureDependencies: FetchRemoteDependencies;

  return {
    async start() {
      server.listen(0, "127.0.0.1");
      await once(server, "listening");
      // SAFETY: the server listens on a TCP port, so `server.address()` is an
      // AddressInfo (never a string or null in this start() path).
      const address = server.address() as AddressInfo;
      fixtureOrigin = `http://example.test:${address.port}`;
      fixtureDependencies = {
        validateUrl: async (value): Promise<ValidatedTarget> => ({
          url: value instanceof URL ? value : new URL(value),
          address: "127.0.0.1",
          family: 4,
          addresses: ["127.0.0.1"],
        }),
        request: requestPinned,
      };
    },
    async stop() {
      server.closeAllConnections();
      await new Promise<void>((resolve) => {
        server.close(() => resolve());
      });
    },
    origin: () => fixtureOrigin,
    dependencies: () => fixtureDependencies,
    resetContinuationRequests() {
      versionedContinuationRequests = 0;
    },
    continuationRequests: () => versionedContinuationRequests,
    resetCoalescedRequests() {
      coalescedRequests = 0;
    },
    coalescedRequests: () => coalescedRequests,
    resetCaptchaChallengeRequests() {
      captchaChallengeRequests = 0;
    },
    captchaChallengeRequests: () => captchaChallengeRequests,
    waitForStalledBody: () =>
      new Promise<void>((resolve) => {
        stalledBodyReady = resolve;
      }),
  };
}
