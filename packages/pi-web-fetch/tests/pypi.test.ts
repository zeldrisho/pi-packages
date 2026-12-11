import { Readable } from "node:stream";
import { describe, expect, it, vi } from "vite-plus/test";
import { executeWebFetch, type FetchRemoteDependencies } from "../src/index";

const CHALLENGE = `<!DOCTYPE html><html><head><title>Client Challenge</title></head><body>
<noscript><p>Please enable JavaScript to proceed.</p></noscript>
<div>A required part of this site couldn’t load.</div></body></html>`;

function response(
  body: string,
  contentType = "text/html",
  statusCode = 200,
  headers: Record<string, string> = {},
) {
  return Object.assign(Readable.from([Buffer.from(body)]), {
    statusCode,
    headers: { "content-type": contentType, ...headers },
    rawHeaders: [],
  });
}

function metadata(name: string, version: string, type: string, description: string) {
  return response(
    JSON.stringify({
      info: {
        name,
        version,
        summary: "Package summary",
        description,
        description_content_type: type,
      },
      urls: [{ url: "https://files.pythonhosted.org/ignored" }],
    }),
    "application/json",
    200,
    { etag: '"api-validator"' },
  );
}

function fixture(request: NonNullable<FetchRemoteDependencies["request"]>) {
  const requested: string[] = [];
  const dependencies: FetchRemoteDependencies = {
    validateUrl: async (value) => ({
      url: new URL(value),
      address: "192.0.2.10",
      family: 4,
      addresses: ["192.0.2.10"],
    }),
    request: async (target, signal, headers) => {
      requested.push(target.url.href);

      return request(target, signal, headers);
    },
  };

  return { requested, dependencies };
}

const origin = "https://pypi.org";

describe("PyPI project fallback", () => {
  it.each([
    ["Telethon", "", "1.46.0", "text/x-rst", "Usage\n=====", "    Usage\n    =====", 200],
    [
      "Kurigram",
      "/v2.2.28.0",
      "2.2.28",
      "text/markdown; charset=UTF-8",
      "## Usage\n\nInstall it.",
      "## Usage\n\nInstall it.",
      403,
    ],
  ])(
    "shows public metadata for %s",
    async (name, suffix, version, type, source, rendered, status) => {
      const url = `${origin}/project/${name}${suffix}/`;
      const apiUrl = `${origin}/pypi/${name}${suffix}/json`;
      const { requested, dependencies } = fixture(async (target, _signal, headers) => {
        if (target.url.href === url) {
          return response(CHALLENGE, "text/html", status, {
            "set-cookie": "challenge=secret; Path=/",
          });
        }

        expect(headers).toEqual({ Accept: "application/json" });

        return metadata(name, version, type, source);
      });

      const result = await executeWebFetch({ url }, undefined, undefined, dependencies);

      expect(requested).toEqual([url, apiUrl]);
      expect(result.content[0].text).toContain(`public PyPI JSON API: ${apiUrl}`);
      expect(result.structuredContent).toMatchObject({
        blocked: false,
        finalUrl: apiUrl,
        representationFallback: "pypi-api",
        markdown: `# ${name} ${version}\n\nPackage summary\n\n${rendered}`,
      });

      const cached = await executeWebFetch({ url }, undefined, undefined, dependencies);
      expect(cached.structuredContent).toMatchObject({
        representationFallback: "pypi-api",
        cacheStatus: "hit",
      });
      if (type.startsWith("text/markdown")) {
        const fragment = await executeWebFetch(
          { url: `${url}#usage` },
          undefined,
          undefined,
          dependencies,
        );
        expect(fragment.structuredContent).toMatchObject({
          cacheStatus: "hit",
          markdown: "## Usage\n\nInstall it.",
        });
      }
      expect(requested).toEqual([url, apiUrl]);
    },
  );

  it.each([
    [
      "https://pypi.org/project/readable/",
      "<html><head><title>Client Challenge</title></head><body><main><p>Readable project description.</p></main></body></html>",
    ],
    ["https://pypi.org/project/extra/1.2/files/", CHALLENGE],
    ["https://pypi.example/project/other/", CHALLENGE],
  ])(
    "does not probe the API for %s without both a matching route and challenge",
    async (url, page) => {
      const { requested, dependencies } = fixture(async (target) =>
        target.url.href === url ? response(page) : response("", "text/plain", 404),
      );

      const result = await executeWebFetch({ url }, undefined, undefined, dependencies);

      expect(requested).toContain(url);
      expect(requested.some((value) => new URL(value).pathname.startsWith("/pypi/"))).toBe(false);
      expect(result.details.representationFallback).toBeUndefined();

      if (page !== CHALLENGE) {
        expect(result.structuredContent).toMatchObject({
          markdown: expect.stringContaining("Readable project description."),
        });
      }
    },
  );

  it.each([
    ["malformed", () => response("{not JSON", "application/json")],
    [
      "missing-description",
      () => response('{"info":{"name":"missing-description","version":"1.0"}}', "application/json"),
    ],
    ["different-project", () => metadata("unrelated", "1.0", "text/markdown", "Do not show")],
    ["wrong-media", () => response("Not JSON")],
    ["unavailable", () => response("", "text/plain", 404)],
    [
      "cross-origin",
      () => response("", "text/plain", 302, { location: "https://elsewhere.example/api" }),
    ],
  ] as const)("retains the block when the API is %s", async (name, apiResponse) => {
    const url = `${origin}/project/${name}/`;
    const apiUrl = `${origin}/pypi/${name}/json`;
    const { requested, dependencies } = fixture(async (target) =>
      target.url.href === url ? response(CHALLENGE) : apiResponse(),
    );

    const result = await executeWebFetch({ url }, undefined, undefined, dependencies);

    expect(requested).toEqual([url, apiUrl]);
    expect(result.structuredContent).toMatchObject({ blocked: true, finalUrl: url, markdown: "" });
    expect(result.details.representationFallback).toBeUndefined();
    expect(result.content[0].text).not.toContain("required part");
  });

  it.each([
    ["1.1", "1.2", false],
    ["1.1-2", "1.1.post2", true],
    ["01!2.0RC+ABC_01", "1!2rc0+abc.1", true],
    ["1.1.dev1", "1.1", false],
  ])(
    "checks metadata release %s against %s after a same-origin redirect",
    async (version, actual, equivalent) => {
      const name = "release-check";
      const url = `${origin}/project/${name}/${version}/`;
      const versioned = `${origin}/pypi/${name}/${version}/json`;
      const latest = `${origin}/pypi/${name}/json`;
      const { requested, dependencies } = fixture(async (target) => {
        if (target.url.href === url) return response(CHALLENGE);
        if (target.url.href === versioned) {
          return response("", "text/plain", 302, { location: latest });
        }
        return metadata(name, actual, "text/markdown", "Release description");
      });

      const result = await executeWebFetch({ url }, undefined, undefined, dependencies);
      expect(requested).toEqual([url, versioned, latest]);
      expect(result.structuredContent).toMatchObject({ blocked: !equivalent });
      expect(result.details.representationFallback).toBe(equivalent ? "pypi-api" : undefined);
    },
  );

  it("refreshes a stale substitute without sending its API validator to the project page", async () => {
    const url = `${origin}/project/stale-project/`;
    const apiUrl = `${origin}/pypi/stale-project/json`;
    const { requested, dependencies } = fixture(async (target, _signal, headers) => {
      if (target.url.href === url) {
        expect(headers).not.toHaveProperty("If-None-Match");

        return response(CHALLENGE);
      }

      return metadata("stale-project", "1.0", "text/markdown", "Project description");
    });

    const now = Date.now();
    await executeWebFetch({ url }, undefined, undefined, dependencies);
    const clock = vi.spyOn(Date, "now").mockReturnValue(now + 25 * 60 * 60 * 1000);

    try {
      const refreshed = await executeWebFetch({ url }, undefined, undefined, dependencies);

      expect(requested).toEqual([url, apiUrl, url, apiUrl]);
      expect(refreshed.structuredContent).toMatchObject({
        representationFallback: "pypi-api",
        cacheStatus: "miss",
      });
    } finally {
      clock.mockRestore();
    }
  });

  it("cancels a stalled API response body", async () => {
    const controller = new AbortController();
    const started = Promise.withResolvers<void>();
    const body = new Readable({ read: () => started.resolve() });
    const url = `${origin}/project/cancelled/`;
    const { dependencies } = fixture(async (target) =>
      target.url.href === url
        ? response(CHALLENGE)
        : Object.assign(body, {
            statusCode: 200,
            headers: { "content-type": "application/json" },
            rawHeaders: [],
          }),
    );

    const pending = executeWebFetch({ url }, controller.signal, undefined, dependencies);

    await started.promise;
    controller.abort();
    await expect(pending).rejects.toThrow("web_fetch was cancelled.");
    expect(body.destroyed).toBe(true);
  });
});
