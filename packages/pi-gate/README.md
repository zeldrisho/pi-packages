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

With only simple rules, simple commands match case-insensitively on whole words, ignoring repeated whitespace. Restrictive flag and numeric rules can also match prefixes (`rm -rf` gates `rm -rfv`). Comments and literal text printed by `echo` or `printf` do not trigger unrelated rules in this mode, and an `allow` overrides only matches it covers in the same simple command. If any rule contains shell syntax, all rules use substring matching, including `allow` rules, so even comments or text printed by an unrelated command can match. When no `allow` covers a match, `block` wins over `prompt`. Unmatched commands are allowed.

pi-gate is a guard rail, not a sandbox. Complex shell syntax may prompt on literal text. Generated commands, changes of directory, and other tools may escape detection. Keep `allow` rules specific.

## Usage

The built-in `bash` tool is gated, and `write`/`edit` calls targeting the gate config require approval. Prompt dialogs offer `Allow` and `Deny`; approvals are never remembered. To stop repeated prompts, add a specific `allow` rule to `gate.json`.

The approval dialog highlights the matched command text. Long commands are truncated in the dialog but execute in full if approved. Denials, blocks, dismissals, and timeouts stop the turn; other allowed calls in a parallel batch may still run. In non-interactive modes (`-p`, JSON), commands requiring approval are denied.

In Herdr-managed panes, install Herdr's Pi integration with `herdr integration install pi` to report pending approvals as `blocked`. Herdr is optional.

## Configuration notes

- Patterns must contain 1–1,024 UTF-16 code units. Invalid rules are skipped, and only the first 1,000 valid rules are loaded.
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
