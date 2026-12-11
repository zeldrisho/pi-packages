import { describe, expect, it } from "vite-plus/test";
import { normalizeMarkdownTables } from "../src/document/markdown-tables.ts";

const table = String.raw`<table>
  <thead>
    <tr><th>Platform</th><th>Locations checked</th></tr>
  </thead>
  <tbody>
    <tr>
      <td>macOS</td>
      <td>
        <code>/Applications/Google Chrome.app</code>,
        Playwright cache (<code>~/Library/Caches/ms-playwright</code>)
      </td>
    </tr>
    <tr>
      <td>Windows</td>
      <td><code>C:\Program Files\Google\Chrome\Application\chrome.exe</code></td>
    </tr>
  </tbody>
</table>`;

const compact = "<table><tr><th>Header</th></tr><tr><td>Value</td></tr></table>";

describe("HTML tables in Markdown", () => {
  it("converts discovery tables with multiline cells and inline code", () => {
    const content = `## Binary Discovery\n\nBefore.\n\n${table}\n\nAfter.\n\n${compact}`;
    const normalized = normalizeMarkdownTables(content);

    expect(normalized).not.toContain("<table>");
    expect(normalized).toContain("| Platform | Locations checked |\n| --- | --- |");
    expect(normalized).toContain(
      "| macOS | `/Applications/Google Chrome.app`, Playwright cache (`~/Library/Caches/ms-playwright`) |",
    );
    expect(normalized).toContain(
      "| Windows | `C:\\Program Files\\Google\\Chrome\\Application\\chrome.exe` |",
    );
    expect(normalized).toContain("| Header |\n| --- |\n| Value |");
    expect(normalized).toContain("## Binary Discovery\n\nBefore.");
    expect(normalized).toContain("After.");
  });

  it("escapes cell pipes in text and code and keeps literal markup", () => {
    const raw =
      "<table><tr><th>A | B</th></tr><tr><td>&lt;tag&gt; <code>--foo | `bar`</code></td></tr></table>";

    expect(normalizeMarkdownTables(raw)).toContain(
      "| A \\| B |\n| --- |\n| \\<tag\\> `` --foo \\| `bar` `` |",
    );
  });

  it.each([0, 1, 2, 3])("converts tables with %i leading spaces after prose", (spaces) => {
    expect(normalizeMarkdownTables(`## Heading\n${" ".repeat(spaces)}${compact}\nAfter.`)).toBe(
      "## Heading\n\n| Header |\n| --- |\n| Value |\n\nAfter.",
    );
  });

  it("rejects opening backtick fences with backticks in the info string", () => {
    const invalid = "`".repeat(64 * 1024) + "html`";
    expect(normalizeMarkdownTables(`${invalid}\n${compact}`)).toContain("| Value |");
  });

  it("converts tables after inline HTML and ignores empty code elements", () => {
    const input = `<kbd>Enter</kbd>\n${compact.replace("Value", "<code></code><code>Value</code><code></code>")}`;
    expect(normalizeMarkdownTables(input)).toBe(
      "<kbd>Enter</kbd>\n\n| Header |\n| --- |\n| `Value` |",
    );
  });

  it("resumes conversion after a list ends", () => {
    const input = `- item\n  \`\`\`html\n  ${compact}\n  \`\`\`\n\n${compact}`;
    expect(normalizeMarkdownTables(input)).toBe(
      input.replace(/<table>[^\n]+$/, "| Header |\n| --- |\n| Value |"),
    );
  });

  it.each(["- - -", "*\t* *", "_ _ _"])("converts a top-level table after %s", (rule) => {
    expect(normalizeMarkdownTables(`## Heading\n\n${rule}\n  ${compact}`)).toBe(
      `## Heading\n\n${rule}\n\n| Header |\n| --- |\n| Value |`,
    );
  });

  it.each([
    `<div>\n${compact}\n</div>`,
    `<custom-tag data-label="x > y">\n${compact}\n</custom-tag>`,
    `<custom-tag enabled data-label='x < y'>\n${compact}\n</custom-tag>`,
    `- \`\`\`html\n  ${compact}\n  \`\`\``,
    `1. item\n\n   ${compact}`,
    compact.replace("Value", "<code>one</code><code>two</code>"),
    `\`\`\`html\n${compact}\n\`\`\``,
    `~~~~html\n~~~\n${compact}\n~~~~`,
    `\`\`\`\`html\n\`\`\` comment\n${compact}\n\`\`\`\``,
    `    ${compact}`,
    `<pre>\n${compact}\n</pre>`,
    `<!--\n${compact}\n-->`,
    `---\nexample: |\n  ${compact}\n---`,
    '<table><tr><th colspan="2">Header</th></tr><tr><td>A</td><td>B</td></tr></table>',
    "<table><tr><th>A</th><th>B</th></tr><tr><td>Uneven</td></tr></table>",
    "<table><tr><th>Header</th></tr><tr><td><a href='/'>Link</a></td></tr></table>",
    "<table><tr><th>Header</th></tr><tr><td>Missing closing table tag</td></tr>",
    `<table><tr><th>Header</th></tr><tr><td>${"x".repeat(64 * 1024)}</td></tr></table>`,
  ])("preserves examples and unsupported tables", (input) => {
    expect(normalizeMarkdownTables(input)).toBe(input);
  });
});
