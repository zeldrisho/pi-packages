import { parseHTML } from "linkedom";
import { Type } from "typebox";
import { Check } from "typebox/value";

const PROJECT_ORIGIN = "https://pypi.org";
const NAME = /^[a-z0-9](?:[a-z0-9._-]*[a-z0-9])?$/i;
const VERSION = /^[a-z0-9][a-z0-9.!+_-]*$/i;

interface Project {
  name: string;
  version?: string;
  apiUrl: URL;
}

/** Map only public project and release routes; never use a URL supplied in the page. */
export function pypiProject(url: URL): Project | undefined {
  if (url.origin !== PROJECT_ORIGIN || url.username || url.password) return;

  const match = /^\/project\/([^/]+)(?:\/([^/]+))?\/?$/.exec(url.pathname);

  if (!match || !NAME.test(match[1]) || (match[2] && !VERSION.test(match[2]))) return;

  const [, name, version] = match;

  return {
    name,
    version,
    apiUrl: new URL(`/pypi/${name}${version ? `/${version}` : ""}/json`, PROJECT_ORIGIN),
  };
}

export function isPypiClientChallenge(raw: string): boolean {
  const { document } = parseHTML(raw);

  return (
    /^client\s+challenge$/i.test(document.title.trim()) &&
    [...document.querySelectorAll("noscript")].some((node) =>
      /please\s+enable\s+javascript\s+to\s+proceed/i.test(node.textContent ?? ""),
    )
  );
}

const projectMetadata = Type.Object({
  info: Type.Object({
    name: Type.String({ maxLength: 200 }),
    version: Type.String({ maxLength: 128 }),
    summary: Type.Optional(Type.Union([Type.String(), Type.Null()])),
    description: Type.String(),
    description_content_type: Type.Optional(Type.Union([Type.String(), Type.Null()])),
  }),
});

function normalizeName(name: string): string {
  return name.toLowerCase().replaceAll(/[-_.]+/g, "-");
}

// PEP 440 equality for release routes: normalize aliases and compare numeric
// components as decimal strings, without losing precision on large versions.
const PEP_440 =
  /^v?(?:(?<epoch>\d+)!)?(?<release>\d+(?:\.\d+)*)(?:[-_.]?(?<pre>a|b|c|rc|alpha|beta|pre|preview)[-_.]?(?<preNumber>\d+)?)?(?:-(?<dashPost>\d+)|[-_.]?(?<post>post|rev|r)[-_.]?(?<postNumber>\d+)?)?(?:[-_.]?(?<dev>dev)[-_.]?(?<devNumber>\d+)?)?(?:\+(?<local>[a-z0-9]+(?:[-_.][a-z0-9]+)*))?$/i;

function normalizeVersion(version: string): string | undefined {
  const parts = PEP_440.exec(version.toLowerCase())?.groups;
  if (!parts) return;

  const decimal = (value = "0") => value.replace(/^0+(?=\d)/, "");
  const release = parts.release.split(".").map(decimal);
  while (release.length > 1 && release.at(-1) === "0") release.pop();
  const pre = parts.pre
    ? `${parts.pre.startsWith("a") ? "a" : parts.pre.startsWith("b") ? "b" : "rc"}${decimal(parts.preNumber)}`
    : "";
  const post =
    parts.post || parts.dashPost ? `.post${decimal(parts.dashPost ?? parts.postNumber)}` : "";
  const dev = parts.dev ? `.dev${decimal(parts.devNumber)}` : "";
  const local = parts.local
    ? `+${parts.local
        .split(/[-_.]/)
        .map((part) => (/^\d+$/.test(part) ? decimal(part) : part))
        .join(".")}`
    : "";

  return `${decimal(parts.epoch)}!${release.join(".")}${pre}${post}${dev}${local}`;
}

function matchesVersion(actual: string, requested: string): boolean {
  if (actual === requested) return true;
  const expected = normalizeVersion(requested);

  return expected !== undefined && normalizeVersion(actual) === expected;
}

export function renderPypiProject(
  raw: string,
  project: Project,
): { title: string; markdown: string } | undefined {
  const parsed: unknown = JSON.parse(raw);

  if (!Check(projectMetadata, parsed)) return;

  const { name, version, summary, description, description_content_type } = parsed.info;

  if (
    !NAME.test(name) ||
    normalizeName(name) !== normalizeName(project.name) ||
    !VERSION.test(version) ||
    (project.version !== undefined && !matchesVersion(version, project.version))
  ) {
    return;
  }
  if (!description.trim()) return;

  const title = `${name} ${version}`;
  const synopsis = summary?.replaceAll(/\s+/g, " ").trim();
  const mediaType = description_content_type?.split(";", 1)[0].trim().toLowerCase();
  // Indent non-Markdown source so its directives and markup are not interpreted.
  const body =
    mediaType === "text/markdown" ? description : description.replaceAll(/^(?=[^\r\n])/gm, "    ");

  return { title, markdown: [`# ${title}`, synopsis, body].filter(Boolean).join("\n\n") };
}
