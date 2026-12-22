import { getMarkdownTheme } from "@earendil-works/pi-coding-agent";
import { Container, Markdown, Spacer, Text, stripTerminalSequences } from "@earendil-works/pi-tui";

const COLLAPSED_LINES = 10;

/** Render document content separately from Pi-style interface notices. */
export function renderCollapsibleOutput(
  output: string,
  expanded: boolean,
  theme: { fg(color: "toolOutput" | "muted" | "warning", text: string): string },
  literal = false,
  warning?: string,
  expandHint = "Ctrl+O to expand",
): Container {
  const lines = output.replaceAll("\r\n", "\n").split("\n");

  while (lines.at(-1) === "") lines.pop();
  // The tool payload may already end with this notice. Keep it out of Markdown.
  if (warning && lines.at(-1) === warning) {
    lines.pop();
    while (lines.at(-1) === "") lines.pop();
  }

  const visible = expanded ? lines : lines.slice(0, COLLAPSED_LINES);
  const remaining = lines.length - visible.length;
  const component = new Container();
  const body = `\n${visible.join("\n")}`;

  component.addChild(
    literal
      ? new Text(
          theme.fg(
            "toolOutput",
            stripTerminalSequences(body).replace(/\p{Cc}/gu, (character) =>
              character === "\n" || character === "\t" ? character : " ",
            ),
          ),
          0,
          0,
        )
      : new Markdown(body, 0, 0, getMarkdownTheme(), {
          color: (text) => theme.fg("toolOutput", text),
        }),
  );

  if (remaining > 0) {
    component.addChild(
      new Text(
        `${theme.fg("muted", `... (${remaining} more lines, ${lines.length} total,`)} ${expandHint}${theme.fg("muted", ")")}`,
        0,
        0,
      ),
    );
  }

  if (warning) {
    component.addChild(new Spacer(1));
    component.addChild(new Text(theme.fg("warning", warning), 0, 0));
  }

  return component;
}
