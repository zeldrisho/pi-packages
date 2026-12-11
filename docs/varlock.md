# Use Varlock for Brave keys

[pi-web-search](../packages/pi-web-search/README.md#configure) reads Brave keys from Pi's environment. Use [Varlock's personal setup](https://varlock.dev/guides/ai-tools/#ai-cli-tool-guides) to store keys encrypted outside the checkout and load them when starting Pi. Keep keys out of chat and Git.

Run the commands below from this repository's root. They work from Fish as well as POSIX shells.

## Set up Varlock

Install the [Varlock CLI](https://varlock.dev/getting-started/installation/#as-a-standalone-binary) if it isn't already on your `PATH`, then run:

```sh
sh scripts/varlock/brave.sh prepare
```

This creates `~/.config/varlock/pi/` (mode `700`), an `.env.schema` with both Brave keys marked `@optional @sensitive`, and an empty `.env.local` (mode `600`). It preserves existing file contents and stops if the schema differs.

## Enter your keys

In your own terminal, run:

```sh
sh scripts/varlock/brave.sh enter
```

If you also want the paid fallback, use this instead and enter a **separate Brave Answers key** when prompted:

```sh
sh scripts/varlock/brave.sh enter --answers
```

The script puts [`varlock(prompt)`](https://varlock.dev/guides/local-encryption/#using-varlockprompt-resolver) in missing or blank assignments and runs `varlock load`. **Varlock** prompts for each new key and writes the device-locally encrypted value back to `.env.local`. No editor or separate encryption step is needed. On macOS the prompt may open in a system dialog. Existing nonempty values are kept; omitting `--answers` does not remove an Answers key already configured.

If you already stored plaintext keys, migrate them in place with `sh scripts/varlock/brave.sh encrypt`. This encrypts the keys and verifies that Varlock can load them, without displaying the full values.

After verifying the keys, remove old Brave exports from your shell startup files and open a fresh terminal. To disable the paid fallback, remove any existing Answers key wherever you've configured it: in Varlock, the workspace `.env`, or Pi's global `.env`.

## Launch Pi

From the directory where you want to use Pi:

```sh
varlock run -p "$HOME/.config/varlock/pi/" --inject vars -- pi
```

If your Fish config already wraps `pi` this way, just run `pi` from a fresh Fish shell. To add a wrapper yourself, put this in `~/.config/fish/config.fish` only if you don't already have a `pi` function:

```fish
function pi
    set -l varlock_dir "$HOME/.config/varlock/pi"
    if test -f "$varlock_dir/.env.schema"
        command varlock run -p "$varlock_dir/" --inject vars -- pi $argv
    else
        command pi $argv
    end
end
```

[`--inject vars`](https://varlock.dev/reference/cli/load-and-run/#run) omits Varlock's serialized config blob, but Pi, its extensions, and child processes can still read the injected keys. Interactive terminal output is not redacted by `varlock run`.
