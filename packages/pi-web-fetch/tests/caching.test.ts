import { Check } from "typebox/value";
import { afterAll, beforeAll, describe, expect, it, vi } from "vite-plus/test";
import { executeWebFetch, webFetchOutputSchema, type FetchRemoteDependencies } from "../src/index";
import { createFetchHarness } from "./harness";

describe("web_fetch caching", () => {
  const fixture = createFetchHarness();
  let origin = "";
  let dependencies: FetchRemoteDependencies;

  beforeAll(async () => {
    await fixture.start();
    origin = fixture.origin();
    dependencies = fixture.dependencies();
  });

  afterAll(async () => {
    await fixture.stop();
  });

  it("returns a cached selected surface with stable continuation and full-page isolation", async () => {
    const url = `${origin}/surface-guide?tab=cli`;

    const first = await executeWebFetch(
      { url, maxCharacters: 1000 },
      undefined,
      undefined,
      dependencies,
    );

    expect(first.content[0].text).toContain("CLIONLY");
    expect(first.content[0].text).not.toContain("APPONLY");
    expect(first.details.surface).toEqual({ selected: "cli", omitted: 1 });
    expect(first.structuredContent).toMatchObject({ surface: { selected: "cli", omitted: 1 } });
    expect(first.details.nextOffset).toBeDefined();

    const next = await executeWebFetch(
      { url, offset: first.details.nextOffset, maxCharacters: 1000 },
      undefined,
      undefined,
      dependencies,
    );

    expect(next.details.cacheStatus).toBe("hit");
    expect(next.details.offset).toBe(first.details.nextOffset);

    const full = await executeWebFetch(
      { url: `${origin}/surface-guide` },
      undefined,
      undefined,
      dependencies,
    );

    expect(full.content[0].text).toContain("APPONLY");
    expect(full.content[0].text).toContain("CLIONLY");
    expect(full.details.surface).toBeUndefined();
  });

  it("isolates fragment-selected charts from rank one through cached continuation", async () => {
    const page = `${origin}/watchlist-charts`;
    const fetch = async (params: Parameters<typeof executeWebFetch>[0]) => {
      const result = await executeWebFetch(params, undefined, undefined, dependencies);

      if (!Check(webFetchOutputSchema, result.structuredContent)) {
        throw new Error("Unexpected structured web_fetch output");
      }

      return { ...result, structuredContent: result.structuredContent };
    };
    const charts = [
      ["charts-24h", "Daily"],
      ["charts-week", "Weekly"],
      ["charts-alltime", "All-time"],
    ];

    // The full-page entry must not mask a tab that hasn't been fetched yet.
    expect((await fetch({ url: page })).details.cacheStatus).toBe("miss");

    for (const [id, label] of charts) {
      const url = `${page}#${id}`;
      const first = await fetch({ url, maxCharacters: 1000 });
      const otherCharts = charts.filter(([otherId]) => otherId !== id);

      expect(first.details.surface).toEqual({ selected: id, omitted: 2 });
      expect(first.details.fragment).toEqual({ requested: id, matched: true, offset: 0 });
      expect(first.content[0].text).toContain(`Showing tab "${id}"`);
      expect(first.structuredContent?.markdown).toMatch(/^1\\?\. Shared Puzzle Game/);
      expect(first.structuredContent?.markdown).toContain(`${label} chart developer 1`);
      expect(first.structuredContent?.nextOffset).toBeDefined();

      const next = await fetch({ url, offset: first.structuredContent?.nextOffset });

      expect(next.details.cacheStatus).toBe("hit");
      expect(next.details.offset).toBe(first.structuredContent?.nextOffset);
      expect(next.structuredContent?.markdown).toContain(`${label} pick 25`);
      expect(next.structuredContent?.markdown).not.toContain("Shared Puzzle Game");

      for (const [, other] of otherCharts) {
        expect(first.structuredContent?.markdown).not.toContain(`${other} chart developer`);
        expect(next.structuredContent?.markdown).not.toContain(`${other} chart developer`);
      }
    }

    const focused = await fetch({ url: `${page}#charts-week`, query: "Weekly pick 25" });
    expect(focused.details.cacheStatus).toBe("hit");
    expect(focused.structuredContent?.markdown).toContain("Weekly pick 25");
    expect(focused.structuredContent?.markdown).not.toMatch(/Daily pick|All-time pick/);

    for (const url of [page, `${page}#reading-the-charts`]) {
      const full = await fetch({ url, maxCharacters: 12_000 });
      expect(full.details.surface).toBeUndefined();
      expect(full.details.cacheStatus).toBe("hit");
      if (url.includes("#")) expect(full.details.fragment?.matched).toBe(true);
      for (const [, label] of charts) {
        expect(full.structuredContent?.markdown).toContain(`${label} chart developer 1`);
      }
    }
  });

  it("suggests a linked page with the requested fragment when the local fragment is missing", async () => {
    const result = await executeWebFetch(
      { url: `${origin}/fragment-index#trustpolicyexclude` },
      undefined,
      undefined,
      dependencies,
    );

    expect(result.content[0].text).toContain("Fragment not found");
    expect(result.content[0].text).toContain(
      `${origin}/settings/dependency-resolution#trustpolicyexclude`,
    );
    expect(result.details.fragment).toMatchObject({
      requested: "trustpolicyexclude",
      matched: false,
    });

    const full = await executeWebFetch(
      { url: `${origin}/fragment-index` },
      undefined,
      undefined,
      dependencies,
    );
    expect(full.details.cacheStatus).toBe("hit");
  });

  it("starts GitHub-style source fetches at line fragments", async () => {
    const result = await executeWebFetch(
      { url: `${origin}/line-fragments.rs#L3` },
      undefined,
      undefined,
      dependencies,
    );

    expect(result.content[0].text).toContain("[Starting at the requested URL fragment.]");
    expect(result.content[0].text).toContain("let second = 2;");
    expect(result.content[0].text).not.toContain("let first = 1;");
    expect(result.details.fragment).toMatchObject({ requested: "L3", matched: true });
  });

  it("limits GitHub source line ranges and column selections", async () => {
    const range = await executeWebFetch(
      { url: `${origin}/line-fragments.rs#L2-L3` },
      undefined,
      undefined,
      dependencies,
    );

    expect(range.content[0].text).toContain("let first = 1;");
    expect(range.content[0].text).toContain("let second = 2;");
    expect(range.content[0].text).not.toContain("fn main()");
    expect(range.content[0].text).not.toContain("[Content truncated.");

    const columns = await executeWebFetch(
      { url: `${origin}/line-fragments.rs#L2C3-L2C12` },
      undefined,
      undefined,
      dependencies,
    );

    expect(columns.content[0].text).toContain("let first");
    expect(columns.content[0].text).not.toContain("let second");
  });

  it("starts Markdown output at a linked ATX heading or a Setext heading", async () => {
    const linked = await executeWebFetch(
      { url: `${origin}/markdown-fragments.md#linked-style-guide` },
      undefined,
      undefined,
      dependencies,
    );

    const setext = await executeWebFetch(
      { url: `${origin}/markdown-fragments.md#setext-section` },
      undefined,
      undefined,
      dependencies,
    );

    expect(linked.details.cacheStatus).toBe("miss");
    expect(setext.details.cacheStatus).toBe("hit");
    const full = await executeWebFetch(
      { url: `${origin}/markdown-fragments.md` },
      undefined,
      undefined,
      dependencies,
    );
    expect(full.details.cacheStatus).toBe("hit");

    expect(linked.details.fragment).toMatchObject({
      requested: "linked-style-guide",
      matched: true,
    });
    expect(linked.content[0].text).toContain("[Starting at the requested URL fragment.]");
    expect(linked.content[0].text).toContain("Linked [Style](https://example.test) Guide");
    expect(linked.content[0].text).not.toContain("# Guide");
    expect(setext.content[0].text).toContain("Setext Section\n===");
    expect(setext.content[0].text).not.toContain("Linked [Style]");
  });

  it("strips complete and malformed HTML tags from Markdown fragment slugs", async () => {
    for (const slug of ["safe", "nestedipt", "script"]) {
      const result = await executeWebFetch(
        { url: `${origin}/markdown-fragments.md#${slug}` },
        undefined,
        undefined,
        dependencies,
      );

      expect(result.details.fragment).toMatchObject({ requested: slug, matched: true });
    }
  });

  it("reuses one extracted page across continuation chunks", async () => {
    fixture.resetContinuationRequests();
    const url = `${origin}/versioned-continuation?cache=continuation`;
    const updates: string[] = [];

    const first = await executeWebFetch(
      { url, maxCharacters: 1000 },
      undefined,
      (update) => updates.push(update.content[0].text),
      dependencies,
    );

    expect(first.details).toMatchObject({
      cached: false,
      contentKind: "raw-text",
      extractor: "raw",
      confidence: "high",
      nextOffset: 1000,
    });
    expect(first.details.truncation).toEqual({
      truncated: true,
      strategy: "continuation",
      nextOffset: 1000,
    });
    expect(fixture.continuationRequests()).toBe(1);

    const continuation = { url, offset: first.details.nextOffset, maxCharacters: 2000 };

    const second = await executeWebFetch(
      continuation,
      undefined,
      (update) => updates.push(update.content[0].text),
      dependencies,
    );

    const repeated = await executeWebFetch(continuation, undefined, undefined, dependencies);

    expect(second.details.cached).toBe(true);
    expect(repeated.details.cached).toBe(true);
    expect(fixture.continuationRequests()).toBe(1);
    expect(second.details.offset).toBe(1000);
    expect(second.content[0].text).toContain("end-version-1");
    expect(second.content[0].text).toContain("[End of results.]");
    expect(second.content[0].text).not.toContain("version-2");
    expect(updates).toEqual([`Fetching ${url}…`, `Using cached content for ${url}…`]);
  });

  it("derives focused views from the complete cached document", async () => {
    const url = `${origin}/focused?request=${Date.now()}`;

    const focused = await executeWebFetch(
      { url, query: "caching" },
      undefined,
      undefined,
      dependencies,
    );

    const complete = await executeWebFetch({ url }, undefined, undefined, dependencies);

    expect(focused.content[0].text).toContain(
      "[Query selected 1/3 sections; relevant content may be omitted. Offsets apply to this view; omit query for the full page.]",
    );
    expect(focused.content[0].text).toContain("Caching stores complete pages.");
    expect(focused.content[0].text).not.toContain("Installation uses Vite+.");
    expect(focused.details.focus).toMatchObject({
      query: "caching",
      matchedSections: 1,
      totalSections: 3,
      omittedSections: 2,
    });
    expect(focused.details.totalCharacters).toBe("Caching stores complete pages.".length);
    expect(complete.details.cached).toBe(true);
    expect(complete.details.focus).toBeUndefined();
    expect(complete.content[0].text).toContain("Installation uses Vite+.");
    expect(focused.structuredContent).toMatchObject({
      focus: { query: "caching", matchedSections: 1 },
      markdown: expect.stringContaining("Caching stores complete pages."),
    });
    expect(complete.structuredContent).toMatchObject({
      cacheStatus: "hit",
      markdown: expect.stringContaining("Installation"),
    });
    expect(complete.structuredContent).not.toHaveProperty("focus");

    const unmatched = await executeWebFetch(
      { url, query: "quasar" },
      undefined,
      undefined,
      dependencies,
    );

    expect(unmatched.content[0].text).toContain(
      "No sections selected. The query may miss relevant content; omit query for the full page.",
    );
    expect(unmatched.content[0].text).not.toContain("page contained no readable text");
    expect(unmatched.details.focus?.matchedSections).toBe(0);
  });

  it("coalesces concurrent fetches without letting one caller cancel another", async () => {
    fixture.resetCoalescedRequests();
    const url = `${origin}/coalesced?request=${Date.now()}`;
    const controller = new AbortController();
    const cancelled = executeWebFetch({ url }, controller.signal, undefined, dependencies);
    const completed = executeWebFetch({ url }, undefined, undefined, dependencies);
    await vi.waitFor(() => expect(fixture.coalescedRequests()).toBe(1));
    const cancelledExpectation = expect(cancelled).rejects.toThrow("cancelled");
    controller.abort();

    await cancelledExpectation;
    await expect(completed).resolves.toMatchObject({ details: { cached: false } });
    expect(fixture.coalescedRequests()).toBe(1);
  });
});
