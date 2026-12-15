# Use Varlock for Brave keys

[pi-web-search](../packages/pi-web-search/README.md#configure) reads Brave keys from Pi's environment. Install the [standalone Varlock CLI](https://varlock.dev/getting-started/installation/#as-a-standalone-binary) on your `PATH`. No repository dependency is needed.

## Create a personal config

Create `~/.env.pi` with the following contents. Don't replace any encrypted entries you've already set up.

```dotenv
# @sensitive @required
BRAVE_SEARCH_API_KEY=varlock(prompt)
```

Only if you want the paid fallback, add the following and use a **separate Brave Answers key**:

```dotenv
# @sensitive @optional
BRAVE_ANSWERS_API_KEY=varlock(prompt)
```

Remove any old Brave exports from your shell startup files and open a fresh terminal before loading the file. Exported values can override the entries in `~/.env.pi`.

Run this in your own terminal:

```sh
chmod 600 "$HOME/.env.pi"
varlock load -p "$HOME/.env.pi"
```

Varlock [prompts for each new key and replaces `varlock(prompt)` with the encrypted value](https://varlock.dev/guides/local-encryption/#using-varlockprompt-resolver). Don't paste plaintext keys into the file, a shell command, or chat.

## Launch Pi from any directory

```sh
varlock run -p "$HOME/.env.pi" --inject vars -- pi
```

[`--inject vars`](https://varlock.dev/reference/cli/load-and-run/#run) skips Varlock's serialized config blob. Pi, its extensions, and child processes can still read the injected keys, and interactive terminal output is not redacted.

To disable the paid fallback, remove `BRAVE_ANSWERS_API_KEY` from `~/.env.pi` and anywhere else you've set it, including the shell environment, workspace `.env`, or Pi agent directory's `.env`.

### Optional: wrap `pi` in Bash

To make plain `pi` load the keys in interactive Bash, add this function to `~/.bashrc`. Replace any existing `pi` alias or wrapper there rather than defining both.

```bash
pi() {
  local config="$HOME/.env.pi"
  if [[ -f "$config" ]]; then
    command varlock run -p "$config" --inject vars -- pi "$@"
  else
    command pi "$@"
  fi
}
```

Open a new Bash shell. The wrapper forwards all arguments and runs Pi directly if `~/.env.pi` doesn't exist. Keep the keys in `~/.env.pi`, not in `~/.bashrc`.

## Migrate an existing setup

If you used the old setup under `~/.config/varlock/pi/`, copy the encrypted assignments from its `.env.local` into `~/.env.pi` in place of the corresponding `varlock(prompt)` lines. Keep the `# @sensitive` annotations shown above. Verify that the new config loads before retiring the old one, and update any shell alias or wrapper that still points to the old directory.
