import { parseHTML } from "linkedom";
import { Type } from "typebox";
import { Check } from "typebox/value";

const PROJECT_ORIGIN = "https://pypi.org";
const NAME = /^[a-z0-9](?:[a-z0-9._-]*[a-z0-9])?$/i;
const VERSION = /^[a-z0-9][a-z0-9.!+_-]*$/i;

interface Project {
  name: string;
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
    !VERSION.test(version)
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
