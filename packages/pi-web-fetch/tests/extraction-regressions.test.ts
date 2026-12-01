import { readFile } from "node:fs/promises";
import type { IncomingMessage } from "node:http";
import { describe, expect, it } from "vite-plus/test";
import { executeWebFetch } from "../src/index";
import { diagnoseExtraction } from "../src/document/evidence.ts";
import {
  extractHtmlToMarkdown,
  filterAndroidBomHtml,
  htmlToMarkdownFallback,
} from "../src/document/extract.ts";

const substantial =
  "Readable issue context with reproduction details and expected behavior. ".repeat(12);

/** Builds a minimal HTML response for offline service-level fetch testing. */
function htmlResponse(body: string): IncomingMessage {
  const buffer = Buffer.from(body);

  // SAFETY: the literal satisfies IncomingMessage's stream contract; the fetch path
  // reads only statusCode, headers, and the async body iterator.
  return {
    statusCode: 200,
    headers: { "content-type": "text/html; charset=utf-8" },
    destroy() {},
    async *[Symbol.asyncIterator]() {
      yield buffer;
    },
  } as IncomingMessage;
}

describe("extraction regressions", () => {
  it("filters Android BOM rows by the origin's filter-value metadata", () => {
    const html =
      "<table><thead><tr><th>Library</th></tr></thead><tbody>" +
      '<tr filter-value="2026.08.00"><td>1.12.0</td></tr>' +
      '<tr filter-value="2026.06.01"><td>1.11.0</td></tr>' +
      "</tbody></table>";

    const filtered = filterAndroidBomHtml(html, "2026.08.00");

    expect(filtered).toContain("1.12.0");
    expect(filtered).not.toContain("1.11.0");
    expect(filterAndroidBomHtml(html, "2026.99.99")).toBeUndefined();
  });

  it("reports an unavailable Android BOM version instead of returning all rows", async () => {
    const html = '<table><tr filter-value="2026.08.00"><td>1.12.0</td></tr></table>';

    await expect(
      executeWebFetch(
        {
          url: "https://developer.android.com/develop/ui/compose/bom/bom-mapping",
          query: "2026.99.99",
        },
        undefined,
        undefined,
        {
          validateUrl: async (value) => ({
            url: value instanceof URL ? value : new URL(value),
            address: "203.0.113.10",
            family: 4,
          }),
          request: async () => htmlResponse(html),
        },
      ),
    ).rejects.toThrow("Android BOM version 2026.99.99 was not found");
  });

  it("keeps fragment siblings and deduplicates equivalent tab mappings", async () => {
    const html = `<p>Shared preface.</p><main><div data-surface-filter-pills><div role="tablist"><button role="tab" data-surface-id="hub" aria-controls="hub">App</button><button role="tab" data-surface-id="cli" aria-controls="cli">CLI</button></div></div><div role="tabpanel" id="hub" data-surface-pane="hub">APPONLY</div><div role="tabpanel" id="cli" data-surface-pane="cli">CLIONLY</div></main>`;

    const result = await extractHtmlToMarkdown(
      html,
      new URL("https://example.com/install?tab=cli"),
    );

    expect(result.surfaceView?.markdown).toContain("CLIONLY");
    expect(result.surfaceView?.markdown).not.toContain("APPONLY");
  });

  it("derives an explicitly requested documentation surface without changing the complete page", async () => {
    const html = `<html><body><main><article><h1>Authenticate</h1><p>Shared introduction.</p><div data-surface-filter-pills><div role="tablist"><button role="tab" data-surface-id="hub">App</button><button role="tab" data-surface-id="cli">CLI</button></div></div><div data-surface-pane="hub"><h2>App setup</h2><p>APPONLY</p></div><div data-surface-pane="cli"><h2>CLI setup</h2><p>CLIONLY</p><div role="tabpanel"><p>Nested instructions</p></div></div></article></main></body></html>`;

    const result = await extractHtmlToMarkdown(
      html,
      new URL("https://example.com/install?tab=cli"),
    );

    expect(result.markdown).toContain("APPONLY");
    expect(result.markdown).toContain("CLIONLY");
    expect(result.surfaceView).toMatchObject({ selected: "cli", omitted: 1 });
    expect(result.surfaceView?.markdown).toContain("Shared introduction");
    expect(result.surfaceView?.markdown).toContain("CLIONLY");
    expect(result.surfaceView?.markdown).toContain("Nested instructions");
    expect(result.surfaceView?.markdown).not.toContain("APPONLY");

    for (const query of ["", "?tab=unknown", "?tab=cli&tab=hub"]) {
      expect(
        (await extractHtmlToMarkdown(html, new URL(`https://example.com/install${query}`)))
          .surfaceView,
      ).toBeUndefined();
    }

    const ambiguous = html.replace('data-surface-id="hub"', 'data-surface-id="cli"');
    expect(
      (await extractHtmlToMarkdown(ambiguous, new URL("https://example.com/install?tab=cli")))
        .surfaceView,
    ).toBeUndefined();
  });

  it("selects standard ARIA tabs only when their panel mapping is unambiguous", async () => {
    const html = `<html><body><main><h1>Guide</h1><p>Shared content</p><div role="tablist"><button role="tab" id="linux" aria-controls="linux-panel">Linux</button><button role="tab" id="windows" aria-controls="windows-panel">Windows</button></div><div><section role="tabpanel" id="linux-panel"><h2>Linux setup</h2><p>LINUXCONTENT</p></section><section role="tabpanel" id="windows-panel" hidden><h2>Windows setup</h2><p>WINDOWSCONTENT</p></section></div></main></body></html>`;
    const url = new URL("https://example.com/guide?tab=windows");
    const result = await extractHtmlToMarkdown(html, url);
    expect(result.surfaceView?.markdown).toContain("WINDOWSCONTENT");
    expect(result.surfaceView?.markdown).not.toContain("LINUXCONTENT");
    expect(result.surfaceView?.markdown).toContain("Shared content");
    const ambiguous = html.replace('id="linux"', 'id="windows"');
    expect((await extractHtmlToMarkdown(ambiguous, url)).surfaceView).toBeUndefined();
    const incomplete = html.replace('aria-controls="linux-panel"', 'data-other="linux-panel"');
    expect((await extractHtmlToMarkdown(incomplete, url)).surfaceView).toBeUndefined();
  });

  it("recognizes linked ARIA tabs without treating ambiguous or external targets as panels", async () => {
    const url = new URL("https://example.com/charts");
    const controls = `<div role="tablist"><a role="tab" href="#daily">Today</a><a role="tab" href="#weekly">This week</a></div>`;
    const daily = `<section role="tabpanel" id="daily"><p>Daily chart content.</p></section>`;
    const weekly = `<section role="tabpanel" id="weekly" hidden><p>Weekly chart content.</p></section>`;
    const html = `<html><head></head><body><main>${controls}${daily}${weekly}</main></body></html>`;
    const result = await extractHtmlToMarkdown(html, url, "weekly");

    expect(result.surfaceView).toMatchObject({
      selected: "weekly",
      omitted: 1,
      fragmentSelected: true,
      markdown: "Weekly chart content.",
    });

    const ambiguous = [
      html.replace(weekly, `${weekly}${weekly}`),
      html.replace(controls, `${controls}${controls}`),
      html.replace(weekly, `<div>${weekly}</div>`),
      html.replace('href="#daily"', 'href="/other#daily"'),
      html.replace("<head>", '<head><base href="https://other.example/">'),
    ];

    for (const markup of ambiguous) {
      const fallback = await extractHtmlToMarkdown(markup, url, "weekly");
      expect(fallback.surfaceView).toBeUndefined();
      expect(fallback.markdown).toContain("Daily chart content");
    }
  });

  it("preserves HTML tables as GFM tables", async () => {
    const html = `<html><body><main><article><h1>Compatibility</h1><table><thead><tr><th>Runtime</th><th>Supported</th></tr></thead><tbody><tr><td>Node 24</td><td>Yes</td></tr><tr><td>Node 22</td><td>No</td></tr></tbody></table><p>${substantial}</p></article></main></body></html>`;
    const result = await extractHtmlToMarkdown(html, new URL("https://example.com/table"));
    expect(result.extractor).toBe("defuddle");
    expect(result.markdown).toMatch(/\|\s*Runtime\s*\|\s*Supported\s*\|/);
    expect(result.markdown).toContain("Node 24");
  });

  it("does not retain event handlers in complex table HTML", async () => {
    const html = `<html><body><main><article><h1>Compatibility</h1><p>${substantial}</p><table><tr><th colspan="2">Runtime</th></tr><tr><td onclick="alert(1)">Node</td><td>Supported</td></tr></table></article></main></body></html>`;
    const result = await extractHtmlToMarkdown(html, new URL("https://example.com/table"));
    expect(result.extractor).toBe("defuddle");
    expect(result.markdown).toContain("Supported");
    expect(result.markdown).not.toMatch(/onclick|alert\(1\)/i);
  });

  it("recovers readable issue content from malformed markup", async () => {
    const html = `<html><head><title>Issue 42</title></head><body><main><article><h1>Parser fails on redirects<h2>Reproduction</h2><p>${substantial}<div><code>web_fetch(url)</code><p>Observed HTTP 503</article></main>`;
    const result = await extractHtmlToMarkdown(html, new URL("https://github.com/o/r/issues/42"));
    expect(result.markdown).toContain("Parser fails on redirects");
    expect(result.markdown).toContain("Observed HTTP 503");
    expect(result.markdown).toContain("web_fetch(url)");
  });

  it("extracts the saved real-world GitHub issue fixture", async () => {
    // Reduced from https://github.com/zeldrisho/pi-packages/issues/37.
    const html = await readFile(
      new URL("./fixtures/github-issue-37.html", import.meta.url),
      "utf8",
    );

    const result = await extractHtmlToMarkdown(
      html,
      new URL("https://github.com/zeldrisho/pi-packages/issues/37"),
    );

    expect(result.markdown).toContain("Repo-level overrides fork upstream dependency decisions");
    expect(result.markdown).toContain("Removal condition");
    expect(result.markdown).toContain("Lifecycle rules");
  });

  it("extracts sparse server-rendered content without inventing text", async () => {
    const html = "<html><body><main><h1>Status</h1><p>Operational</p></main></body></html>";
    const result = await extractHtmlToMarkdown(html, new URL("https://example.com/status"));
    expect(result.markdown).toContain("Operational");
    expect(result.markdown.length).toBeLessThan(200);
  });

  it("preserves repeated documentation entries in source order", async () => {
    const html = `<html><body><main><article><h1>Commands</h1><p>${substantial}</p><section><h2>First command</h2><p>Run alpha for the initial result.</p></section><section><h2>Second command</h2><p>Run beta for the next result.</p></section></article></main></body></html>`;
    const result = await extractHtmlToMarkdown(html, new URL("https://example.com/commands"));
    expect(result.extractor).toBe("defuddle");
    expect(result.markdown).toContain("Run alpha");
    expect(result.markdown).toContain("Run beta");
    expect(result.markdown.indexOf("Run alpha")).toBeLessThan(result.markdown.indexOf("Run beta"));
  });

  it("strips non-content elements while retaining readable text", async () => {
    const html = `<html><body><nav>NAV_SENTINEL</nav><main><article><h1>Guide</h1><p>${substantial}</p><!-- COMMENT_SENTINEL --><script>SCRIPT_SENTINEL</script><template>TEMPLATE_SENTINEL</template><p>Hello   world</p></article></main></body></html>`;
    const result = await extractHtmlToMarkdown(html, new URL("https://example.com/guide"));
    const fallback = htmlToMarkdownFallback(html);

    expect(fallback).toContain("Hello world");
    expect(fallback).not.toContain("NAV_SENTINEL");

    for (const output of [result.markdown, fallback]) {
      expect(output).toContain("Readable issue context");
      expect(output).not.toContain("COMMENT_SENTINEL");
      expect(output).not.toContain("SCRIPT_SENTINEL");
      expect(output).not.toContain("TEMPLATE_SENTINEL");
    }
  });

  it.each(["hidden", 'aria-hidden=" TRUE "', 'style="display: none"'])(
    "omits a body marked %s, including its noscript fallback",
    async (attribute) => {
      const body = `<body ${attribute}><main><p>${substantial}</p></main><script>${"x".repeat(5000)}</script><noscript><p>${substantial}</p></noscript></body>`;
      const url = new URL("https://example.com/hidden-body");

      for (const html of [body, `<html>${body}</html>`]) {
        expect(htmlToMarkdownFallback(html)).toBe("");
        expect(await extractHtmlToMarkdown(html, url)).toMatchObject({ markdown: "" });
      }
    },
  );

  it("omits hidden elements but retains visible content in both extraction paths", async () => {
    const html = `<html><body><main><article><h1>Guide</h1><p>${substantial}</p>
      <p hidden>HiddenByAttribute</p><p aria-hidden="true">HiddenByAria</p>
      <p style="display:none">HiddenByDisplay</p><p style="visibility: hidden !important">HiddenByVisibility</p>
      <p aria-hidden="false">VisibleByAria</p><p style="display: block; visibility: visible">VisibleByStyle</p>
      </article></main></body></html>`;

    const result = await extractHtmlToMarkdown(html, new URL("https://example.com/hidden"));

    const fallback = htmlToMarkdownFallback(html);

    for (const output of [result.markdown, fallback]) {
      expect(output).toContain("VisibleByAria");
      expect(output).toContain("VisibleByStyle");
      expect(output).not.toMatch(
        /HiddenByAttribute|HiddenByAria|HiddenByDisplay|HiddenByVisibility/,
      );
    }
  });

  it("omits sparse interface text when a scripted main region is empty", async () => {
    const html = `<html><head><title>Discussion</title></head><body>
      <a href="#content">Skip to content</a><div>Menu</div>
      <div style="display:none">false</div><div style="display:none">17761903736463837882</div>
      <div role="main" id="content"><article></article><script>${"unused;".repeat(8000)}</script></div>
      </body></html>`;

    const url = new URL("https://example.com/discussion");
    const result = await extractHtmlToMarkdown(html, url);

    expect(result.markdown).toBe("");
    expect(diagnoseExtraction(html, result.markdown).sparseExtraction).toBe(true);

    const readable = await extractHtmlToMarkdown(
      html.replace("<article></article>", "<article><p>Server status: online.</p></article>"),
      url,
    );

    expect(readable.markdown).toContain("Server status: online.");
    expect(readable.markdown).not.toMatch(/17761903736463837882|\bfalse\b/);
  });

  it("does not flag a content-rich app shell as sparse", async () => {
    const prose = "Application documentation remains available in server-rendered HTML. ".repeat(
      180,
    );

    const html = `<html><body><div id="app"><main><article><h1>Documentation</h1><p>${prose}</p></article></main></div><script>${"x".repeat(80_000)}</script></body></html>`;
    const result = await extractHtmlToMarkdown(html, new URL("https://example.com/app"));
    const diagnostics = diagnoseExtraction(html, result.markdown);
    expect(result.markdown).toContain("Application documentation");
    expect(diagnostics.sparseExtraction).toBe(false);
    expect(diagnostics.javascriptRequired).toBe(false);
  });

  it("keeps substantive article content when scripts make the extraction sparse", async () => {
    const article = "Readable article content survives script-heavy pages. ".repeat(8);
    const html = `<html><body><main><article><h1>Article</h1><p>${article}</p></article></main><noscript><nav>${'<a href="/section">Section</a>'.repeat(20)}</nav></noscript><script>${"x".repeat(100_000)}</script></body></html>`;

    const result = await extractHtmlToMarkdown(html, new URL("https://example.com/article"));

    expect(result.noscriptFallback).toBeUndefined();
    expect(result.markdown).toContain("Readable article content survives");
    expect(result.markdown).not.toContain("Section");
  });

  it("keeps readable content instead of replacing it with no-JavaScript navigation", async () => {
    const html = `<html><body><main><article><h1>Release notes</h1><p>${substantial}</p></article></main><noscript><nav><a href="/one">One</a><a href="/two">Two</a><a href="/three">Three</a></nav><p>${"Fallback navigation link text. ".repeat(20)}</p></noscript></body></html>`;

    const result = await extractHtmlToMarkdown(html, new URL("https://example.com/releases"));

    expect(result.noscriptFallback).toBeUndefined();
    expect(result.markdown).toContain("Readable issue context");
    expect(result.markdown).not.toContain("Fallback navigation link text");
  });

  it("ignores a short no-JavaScript notice on an empty page", async () => {
    const html = `<html><body><main></main><script>${"x".repeat(5000)}</script><noscript><p>Please enable JavaScript to view this site.</p></noscript></body></html>`;

    const result = await extractHtmlToMarkdown(html, new URL("https://example.com/empty"));

    expect(result.noscriptFallback).toBeUndefined();
    expect(result.markdown).not.toContain("enable JavaScript");
  });

  it("reports a no-JavaScript fallback without flagging the page as sparse", async () => {
    const html = await readFile(
      new URL("./fixtures/frontierharness-issue-127.html", import.meta.url),
      "utf8",
    );

    const result = await executeWebFetch(
      { url: `https://example.test/issue-127-${process.pid}` },
      undefined,
      undefined,
      {
        validateUrl: async (value) => ({
          url: value instanceof URL ? value : new URL(value),
          address: "203.0.113.10",
          family: 4,
        }),
        request: async () => htmlResponse(html),
      },
    );

    const text = result.content.find((item) => item.type === "text")?.text ?? "";

    expect(text).toContain("[Showing the page's no-JavaScript fallback");
    expect(text).toContain("open benchmark of AI coding agent harnesses");
    expect(text).toContain("How the benchmark is scored");
    expect(text).not.toContain("reconnecting");
    expect(result.details.noscriptFallback).toBe(true);
    expect(result.details.extractionDiagnostics?.sparseExtraction).toBe(false);
    expect(result.details.contentKind).not.toBe("markup-shell");
  });
});
