import { parseHTML } from "linkedom";
import { assertConversionDepth } from "./complexity.ts";

const MAX_TABLE_CHARACTERS = 64 * 1024;
const TABLE_START = /^ {0,3}<table[ \t]*>/im;
const TABLE_END = /<\/table\s*>[ \t\r]*$/i;
const RAW_BLOCK_START = /^ {0,3}(<!--|<(?:pre|script|style|textarea)(?=[\s>]))/i;
// CommonMark block tags can interrupt prose. Inline tags only start an HTML
// block if the line consists of a single tag outside a paragraph.
const HTML_BLOCK_START =
  /^ {0,3}<\/?(?:address|article|aside|base|basefont|blockquote|body|caption|center|col|colgroup|dd|details|dialog|dir|div|dl|dt|fieldset|figcaption|figure|footer|form|frame|frameset|h[1-6]|head|header|hr|html|iframe|legend|li|link|main|menu|menuitem|nav|noframes|ol|optgroup|option|p|param|search|section|summary|table|tbody|td|tfoot|th|thead|title|tr|track|ul)(?=[\s/>]|$)/i;
const STANDALONE_TAG =
  /^ {0,3}<(?:\/[a-z][a-z0-9-]*[ \t]*|[a-z][a-z0-9-]*(?:[ \t]+[a-z_:][\w.:-]*(?:[ \t]*=[ \t]*(?:"[^"\r\n]*"|'[^'\r\n]*'|[^\s"'=<>`]+))?)*[ \t]*\/?)>[ \t\r]*$/i;
const LIST_ITEM = /^ {0,3}(?:[-+*]|\d{1,9}[.)])([ \t]+|$)/;
const THEMATIC_BREAK = /^ {0,3}([-*_])(?:[ \t]*\1){2,}[ \t\r]*$/;

function plainElements(parent: ParentNode & Node): Element[] | undefined {
  const elements: Element[] = [];

  for (const node of parent.childNodes) {
    if (node.nodeType === 3 && !node.textContent?.trim()) continue;
    if (node.nodeType !== 1) return;
    // SAFETY: DOM nodeType 1 is an Element.
    const element = node as Element;
    if (element.attributes.length) return;
    elements.push(element);
  }

  return elements;
}

function inlineCode(text: string): string {
  const value = text.replaceAll(/[\r\n]+/g, " ").replaceAll("|", "\\|");
  let fence = 1;

  for (const match of value.matchAll(/`+/g)) fence = Math.max(fence, match[0].length + 1);
  const ticks = "`".repeat(fence);
  const padded = value.startsWith("`") || value.endsWith("`") || /^ .* $/s.test(value);

  return padded ? `${ticks} ${value} ${ticks}` : `${ticks}${value}${ticks}`;
}

function renderCell(cell: Element): string | undefined {
  let value = "";
  let previousCode = false;

  for (const node of cell.childNodes) {
    const text = node.textContent ?? "";

    if (node.nodeType === 3) {
      value += text.replaceAll(/\s+/g, " ").replaceAll(/[\\`*_~[\]<>|&]/g, "\\$&");
      if (text) previousCode = false;
    } else if (
      node instanceof cell.ownerDocument.defaultView!.Element &&
      node.localName === "code" &&
      !node.attributes.length &&
      !node.childElementCount
    ) {
      if (!text) continue;
      // Adjacent delimiters can merge into a different Markdown fence.
      if (previousCode || text.includes("\\|")) return;
      previousCode = true;
      value += inlineCode(text);
    } else return;
  }

  return value.trim();
}

/** Convert only attribute-free rectangular tables with a single header and text/code cells. */
function convertTable(html: string): string | undefined {
  try {
    assertConversionDepth(html);
  } catch {
    return;
  }

  const { document } = parseHTML(`<main>${html}</main>`);
  const roots = plainElements(document);
  if (roots?.length !== 1 || roots[0].localName !== "main") return;
  const tables = plainElements(roots[0]);
  if (tables?.length !== 1 || tables[0].localName !== "table") return;
  const sections = plainElements(tables[0]);
  if (!sections) return;

  const rows: string[][] = [];

  for (const section of sections) {
    const elements = section.localName === "tr" ? [section] : plainElements(section);
    if (!elements || !["tr", "thead", "tbody"].includes(section.localName)) return;

    for (const row of elements) {
      const cells = plainElements(row);
      if (
        row.localName !== "tr" ||
        !cells?.length ||
        (rows.length && cells.length !== rows[0].length)
      ) {
        return;
      }
      const rendered: string[] = [];

      for (const cell of cells) {
        if (cell.localName !== (rows.length ? "td" : "th")) return;
        const value = renderCell(cell);
        if (value === undefined) return;
        rendered.push(value);
      }

      rows.push(rendered);
    }
  }

  if (rows.length < 2) return;
  rows.splice(
    1,
    0,
    rows[0].map(() => "---"),
  );

  return rows.map((row) => `| ${row.join(" | ")} |`).join("\n");
}

/** Normalize standalone HTML table blocks in Markdown without rewriting code examples. */
export function normalizeMarkdownTables(markdown: string): string {
  if (!TABLE_START.test(markdown)) return markdown;

  const lines = markdown.split("\n");
  let fence: string | undefined;
  let rawEnd: string | undefined;
  let htmlBlock = false;
  let listIndent = 0;
  let tableStart = -1;
  let tableLength = 0;
  const output: string[] = [];
  let copiedUntil = 0;
  const frontmatter =
    lines[0].trim() === "---"
      ? lines.findIndex((line, index) => index > 0 && /^(?:---|\.\.\.)\s*$/.test(line))
      : -1;

  for (let index = frontmatter + 1; index < lines.length; index += 1) {
    const line = lines[index];
    if (rawEnd) {
      if (line.toLowerCase().includes(rawEnd)) rawEnd = undefined;
      continue;
    }

    if (htmlBlock) {
      if (!line.trim()) htmlBlock = false;
      continue;
    }

    if (listIndent) {
      if (!line.trim() || /^ */.exec(line)![0].length >= listIndent || /^ *\t/.test(line)) continue;
      listIndent = 0;
    }

    const ticks = /^ {0,3}(`{3,}|~{3,})([^\r\n]*)/.exec(line);
    const opensFence = ticks && (ticks[1][0] === "~" || !ticks[2].includes("`"));
    if (fence || opensFence) {
      if (!fence) fence = ticks?.[1];
      else if (
        ticks &&
        ticks[1][0] === fence[0] &&
        ticks[1].length >= fence.length &&
        !ticks[2].trim()
      ) {
        fence = undefined;
      }
      tableStart = -1;
      continue;
    }

    const raw = RAW_BLOCK_START.exec(line)?.[1].toLowerCase();
    if (raw) {
      const end = raw === "<!--" ? "-->" : `</${raw.slice(1)}>`;
      if (!line.toLowerCase().includes(end)) rawEnd = end;
      tableStart = -1;
      continue;
    }

    if (tableStart < 0) {
      const list = LIST_ITEM.exec(line);
      if (list && !THEMATIC_BREAK.test(line)) {
        // Don't rewrite list contents, including fences opened on the marker line.
        const padding = list[1].length;
        listIndent = list[0].length - padding + (padding > 0 && padding <= 4 ? padding : 1);
        continue;
      }
      if (!TABLE_START.test(line)) {
        // Do not treat a table inside another Markdown HTML block as standalone.
        htmlBlock =
          HTML_BLOCK_START.test(line) || (!lines[index - 1]?.trim() && STANDALONE_TAG.test(line));
        continue;
      }
      tableStart = index;
      tableLength = 0;
    }

    tableLength += line.length + 1;
    if (tableLength <= MAX_TABLE_CHARACTERS && !TABLE_END.test(line)) continue;

    if (tableLength <= MAX_TABLE_CHARACTERS) {
      const table = convertTable(lines.slice(tableStart, index + 1).join("\n"));
      if (table) {
        if (copiedUntil < tableStart) {
          const preceding = lines.slice(copiedUntil, tableStart).join("\n");
          output.push(lines[tableStart - 1].trim() ? `${preceding}\n` : preceding);
        }
        // Separate GFM tables from adjoining prose without adding redundant blank lines.
        output.push(lines[index + 1]?.trim() ? `${table}\n` : table);
        copiedUntil = index + 1;
      }
    }

    tableStart = -1;
  }

  if (!output.length) return markdown;
  if (copiedUntil < lines.length) output.push(lines.slice(copiedUntil).join("\n"));

  return output.join("\n");
}
