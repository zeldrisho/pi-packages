import { initTheme, type ExtensionAPI } from "@earendil-works/pi-coding-agent";
import { describe, expect, it, vi } from "vite-plus/test";
import registerWebFetch from "../src/index";

vi.mock("@earendil-works/pi-coding-agent", async (importOriginal) => {
  const actual = await importOriginal<typeof import("@earendil-works/pi-coding-agent")>();

  return { ...actual, keyHint: () => "Ctrl+O to expand" };
});

interface RenderedComponent {
  render(width: number): string[];
}

interface RenderTheme {
  fg(color: string, text: string): string;
  bold(text: string): string;
}

const renderTheme: RenderTheme = {
  fg: (_color, text) => text,
  bold: (text) => text,
};

describe("web_fetch rendering", () => {
  initTheme();

  it("registers for direct and codemode calls", () => {
    let registered: unknown;
    // SAFETY: registration only needs registerTool; capture its definition for this test.
    registerWebFetch({ registerTool: (tool: any) => (registered = tool) } as ExtensionAPI);
    expect(registered).not.toHaveProperty("exposure");
    expect(registered).toMatchObject({
      name: "web_fetch",
      outputSchema: expect.any(Object),
    });
  });

  it("omits the tool name from errors exposed to callers", async () => {
    let registered: unknown;
    // SAFETY: capture the tool registered by the extension for a boundary-level check.
    registerWebFetch({
      registerTool(tool: any) {
        registered = tool;
      },
    } as ExtensionAPI);

    // SAFETY: the extension registers the execute signature exercised below.
    const tool = registered as {
      execute(id: string, params: { url: string; offset: number }): Promise<void>;
    };

    await expect(
      tool.execute("call", { url: "https://example.com", offset: -1 }),
    ).rejects.toMatchObject({
      message: "Offset must be an integer between 0 and 20000000.",
      cause: { message: "web_fetch offset must be an integer between 0 and 20000000." },
    });
  });

  it("shows a Pi-style preview until tool output is expanded", () => {
    let registered: unknown;
    // SAFETY: registerWebFetch registers a single web_fetch tool via `registerTool`;
    // we capture it and replay it through the typed renderer below.
    registerWebFetch({
      registerTool(tool: any) {
        registered = tool;
      },
    } as ExtensionAPI);

    // SAFETY: the captured value is the web_fetch SearchTool registered above; we assert
    // the render-call/result shape the extension exposes.
    const tool = registered as {
      annotations: object;
      renderCall(
        args: { url: string; query?: string; offset?: number },
        theme: RenderTheme,
      ): RenderedComponent;
      renderResult(
        result: {
          content: { type: "text"; text: string }[];
          details: {
            extractor: "defuddle" | "raw";
            contentType?: string;
            cached: boolean;
            truncated: boolean;
            characterCount: number;
            cacheStatus?: string;
            nextOffset?: number;
            focus?: { matchedSections: number; totalSections: number };
            extractionDiagnostics?: { botWall: boolean };
          };
        },
        options: { expanded: boolean; isPartial: boolean },
        theme: RenderTheme,
      ): RenderedComponent;
    };

    const output = Array.from({ length: 12 }, (_, index) => `Fetched line ${index + 1}`).join("\n");

    const result = {
      content: [{ type: "text" as const, text: output }],
      details: {
        extractor: "defuddle" as const,
        cached: false,
        truncated: false,
        characterCount: output.length,
      },
    };

    const collapsed = tool
      .renderResult(result, { expanded: false, isPartial: false }, renderTheme)
      .render(200)
      .join("\n");

    const expanded = tool
      .renderResult(result, { expanded: true, isPartial: false }, renderTheme)
      .render(200)
      .join("\n");

    expect(tool.annotations).toEqual({
      readOnlyHint: true,
      destructiveHint: false,
      openWorldHint: true,
    });
    expect(collapsed).not.toContain("characters ·");
    expect(collapsed).toContain("Fetched line 1");
    expect(collapsed).toContain("2 more lines, 12 total, Ctrl+O to expand");
    expect(collapsed).not.toContain("Fetched line 11");
    expect(expanded).toContain("Fetched line 12");
    expect(expanded).not.toContain("more lines");
    expect(
      tool.renderCall({ url: "https://example.com" }, renderTheme).render(200).join("\n"),
    ).toContain("web_fetch https://example.com");

    const focusedCall = tool
      .renderCall({ url: "https://example.com", query: "cache\npolicy", offset: 3000 }, renderTheme)
      .render(200)
      .join("\n");

    expect(focusedCall).toContain("web_fetch https://example.com");
    expect(focusedCall).toContain('query="cache\\npolicy"');
    expect(focusedCall).not.toContain("offset=3000");

    const focusedResult = tool
      .renderResult(
        {
          ...result,
          details: {
            ...result.details,
            cacheStatus: "hit",
            nextOffset: 6000,
            focus: { matchedSections: 2, totalSections: 5 },
          },
        },
        { expanded: false, isPartial: false },
        renderTheme,
      )
      .render(200)
      .join("\n");

    expect(focusedResult).not.toContain("hit ·");
    expect(focusedResult).not.toContain("next offset=");

    const truncatedResult = tool
      .renderResult(
        { ...result, details: { ...result.details, truncated: true, nextOffset: 6000 } },
        { expanded: false, isPartial: false },
        renderTheme,
      )
      .render(200)
      .join("\n");

    expect(truncatedResult).toContain("Continue with offset=6000");

    const notice = "[Content truncated. Continue with offset=6000 to read the next chunk.]";

    for (const text of [`${output}\n\n${notice}`, `Short content\n\n${notice}`]) {
      for (const expanded of [false, true]) {
        const rendered = tool
          .renderResult(
            {
              ...result,
              content: [{ type: "text", text }],
              details: { ...result.details, truncated: true, nextOffset: 6000 },
            },
            { expanded, isPartial: false },
            renderTheme,
          )
          .render(200)
          .join("\n");

        expect(rendered.split("Continue with offset=6000")).toHaveLength(2);
      }
    }

    const shellBody = [
      "#!/bin/sh",
      "# Keep this comment",
      "  printf '%s' '*literal*'",
      "# \u001B[31mUnstyled\u001B[0m",
      ...Array.from({ length: 7 }, () => "echo 'line'"),
    ].join("\n");

    for (const contentType of ["application/x-sh", "text/x-sh", "text/x-shellscript"]) {
      for (const expanded of [false, true]) {
        const shellPreview = tool
          .renderResult(
            {
              content: [{ type: "text", text: `${shellBody}\n\n${notice}` }],
              details: {
                ...result.details,
                contentType,
                extractor: "raw",
                truncated: true,
                nextOffset: 6000,
              },
            },
            { expanded, isPartial: false },
            renderTheme,
          )
          .render(200)
          .map((line) => line.trimEnd());

        expect(shellPreview).toContain("# Keep this comment");
        expect(shellPreview).toContain("  printf '%s' '*literal*'");
        expect(shellPreview).toContain("# Unstyled");
        expect(shellPreview.filter((line) => line === notice)).toHaveLength(1);
        expect(shellPreview.some((line) => line.includes("1 more lines"))).toBe(!expanded);
      }
    }

    expect(
      tool
        .renderResult(
          {
            ...result,
            content: [{ type: "text", text: "Blocked by an anti-bot challenge." }],
            details: { ...result.details, extractionDiagnostics: { botWall: true } },
          },
          { expanded: false, isPartial: false },
          renderTheme,
        )
        .render(200)
        .join("\n"),
    ).toContain("Blocked by an anti-bot challenge.");
    expect(
      tool
        .renderResult(
          { ...result, content: [{ type: "text", text: "Revalidating cached content…" }] },
          { expanded: false, isPartial: true },
          renderTheme,
        )
        .render(200)
        .join("\n"),
    ).toContain("Revalidating cached content…");

    const credentialedCall = tool
      .renderCall(
        { url: "https://user:password@example.com/page?token=secret&page=2" },
        renderTheme,
      )
      .render(200)
      .join("\n");

    expect(credentialedCall).toContain("web_fetch https://example.com/page?token=REDACTED&page=2");
    expect(credentialedCall).not.toContain("user");
    expect(credentialedCall).not.toContain("password");
    expect(credentialedCall).not.toContain("secret");
    expect(
      tool
        .renderResult(result, { expanded: false, isPartial: true }, renderTheme)
        .render(200)
        .join("\n"),
    ).toContain("Fetched line 1");
    expect(
      tool
        .renderResult(
          { ...result, content: [] },
          { expanded: false, isPartial: false },
          renderTheme,
        )
        .render(200)
        .join("\n"),
    ).toContain("No content");
  });
});
