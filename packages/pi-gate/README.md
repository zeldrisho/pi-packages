# pi-gate

Pi extension that blocks or confirms `bash` tool calls and protects its configuration from `write` and `edit` calls.

## Install

```bash
pi install npm:@zeldrisho/pi-gate

# Project:
pi install -l npm:@zeldrisho/pi-gate
```

Use `pi config` to enable or disable this extension interactively. Run `pi list` to see configured packages and their install paths.

## Configure

Edit `~/.pi/agent/gate.json` to choose which commands need approval. The extension creates this file with starter rules when the first session starts. Changes apply before the next gated call, without restarting Pi. Add the optional `$schema` below for editor completion and validation:

```json
{
  "$schema": "https://raw.githubusercontent.com/zeldrisho/pi-packages/main/packages/pi-gate/config.schema.json",
  "promptTimeoutMs": 30000,
  "operations": {
    "rm -rf": "prompt",
    "sudo": "prompt",
    "sudo apt update": "allow",
    "chmod 777": "block"
  }
}
```

Rules match command text and have one of three actions:

- `prompt`: ask the user to allow or deny;
- `block`: deny without asking;
- `allow`: explicitly permit matches fully contained within its matching text.

With only simple rules, simple commands match case-insensitively on whole words, ignoring repeated whitespace. Flag and numeric suffixes can also match prefixes for `prompt` and `block` rules, but not for `allow` rules. Comments and literal text printed by `echo` or `printf` do not trigger unrelated rules in this mode, and an `allow` overrides only matches it covers in the same simple command.

All rules use substring matching if any rule contains shell syntax or the command is too complex to recognize. Examples include expansions, grouping, a single pipe, unterminated quotes, line continuations, quoted words with spaces outside `echo` or `printf`, and commands longer than 65,536 UTF-16 code units. In this mode even comments or printed text can match, and a broader `allow` substring can override a `block` if it fully covers the blocked match. When no `allow` covers a match, `block` wins over `prompt`. Unmatched commands are allowed.

pi-gate is a guard rail, not a sandbox. Complex shell syntax may prompt on literal text. Generated commands, changes of directory, and other tools may escape detection. Keep `allow` rules specific.

## Usage

The built-in `bash` tool is gated, and `write`/`edit` calls targeting the gate config require approval. Prompt dialogs offer `Allow` and `Deny`; approvals are never remembered. To stop repeated prompts, add a specific `allow` rule to `gate.json`.

The approval dialog highlights the matched command text. Long commands are truncated in the dialog but execute in full if approved. Denials, blocks, dismissals, and timeouts stop the turn; other allowed calls in a parallel batch may still run. In non-interactive modes (`-p`, JSON), commands requiring approval are denied.

In Herdr-managed panes, install Herdr's Pi integration with `herdr integration install pi` to report pending approvals as `blocked`. Herdr is optional.

## Configuration notes

- Patterns must contain 1–1,024 UTF-16 code units. Invalid rules are skipped, and only the first 1,000 valid rules in JavaScript enumeration order are loaded. Integer-like keys that are valid array indices come first in numeric order; other keys retain their file order.
- `promptTimeoutMs` defaults to 30 seconds and accepts up to one day. Increase it if you need more time to approve calls.
- Set `PI_CODING_AGENT_DIR` if your Pi configuration lives outside `~/.pi/agent`.
- Legacy `pi-gate.json` is used only when `gate.json` is absent. To migrate, rename it to `gate.json`; existing files are never overwritten automatically.
- An unreadable or invalid configuration causes every command to require approval until fixed. If no file exists and one cannot be created, pi-gate warns and allows commands until you create it.

## Uninstall

```bash
pi remove npm:@zeldrisho/pi-gate

# Project:
pi remove -l npm:@zeldrisho/pi-gate
```

## License

[MIT](LICENSE)
