# Manual Live Testing

Use this guide for opt-in end-to-end checks against real models, networks, and external services. For deterministic tests and package verification, see [development.md](development.md#verification).

## Choose a model

From the repository root, ask the user which model to use before running a live check. If needed, list the models exposed by the local provider setup:

```bash
pi --no-session --no-extensions --no-skills --no-prompt-templates \
  --no-themes --no-mcp --no-context-files \
  -e ./packages/pi-opencode-free --list-models
```

Use the selected model identifier below. If it is unavailable, report that limitation instead of falling back to a different model or marking the check as passed.

## Limit discovery and isolate the cache

Load the local provider and only the extensions under test. This example tests fetch; replace `provider/model` with the selected model identifier:

```bash
(
  model='provider/model'
  cache_dir=$(mktemp -d) || exit 1
  trap 'rm -rf -- "$cache_dir"' EXIT

  XDG_CACHE_HOME="$cache_dir" pi --no-session --no-extensions --no-skills \
    --no-prompt-templates --no-themes --no-mcp --no-context-files \
    -e ./packages/pi-opencode-free -e ./packages/pi-web-fetch --model "$model"
)
```

This starts an interactive session. Use Pi's expand shortcut to verify rendering. To check the local Catppuccin theme, add `--theme ./packages/pi-catppuccin/themes --use-theme catppuccin-mocha`. For JSON event inspection, append `--mode json` and a quoted prompt.

The flags disable ambient discovery, and the temporary `XDG_CACHE_HOME` gives the web tools a fresh cache. Built-in tools remain available. `--no-session` prevents saving the conversation; it does not isolate the Pi agent directory. Model listing and live runs can still use persisted provider state, and Gate still reads its existing configuration. If the check requires fresh agent state, set `PI_CODING_AGENT_DIR` to a temporary directory for both commands and remove it afterward. Workspace files and inherited environment variables are separate inputs.

Web search requires `BRAVE_SEARCH_API_KEY` (see [key sources](../packages/pi-web-search/README.md#configure)). Never put credentials in the prompt, committed files, or captured output.

## Exercise real behavior

Use a prompt that forces the extension's tool to run and asks for evidence from the result. A useful fetch check requests a known page and asks for its first heading or a distinctive sentence. A block check asks for the exact block message. For search, ask for cited results and a short summary.

For AWS WAF regression checks, candidate pages include Binance's [Pay REST API](https://developers.binance.com/docs/pay/rest-api), [deposit history](https://developers.binance.com/docs/wallet/capital/deposite-history), and [deposit FAQ](https://www.binance.com/en/support/faq/why-hasn-t-my-deposit-been-credited-115003736451). Ask for the page heading and any block, fallback, or truncation notice. These pages can change their protection at any time: receiving content alone does not prove that a challenge was presented or solved.

Do not accept a load-only invocation, a direct call to the implementation, or a mocked response as a manual live test. Confirm from the tool output that the intended path ran, the result is plausible, and failures are surfaced rather than silently replaced.

Record the command shape, selected model, target, observed result, and any limitation. Remove temporary directories and do not leave live-test fixtures or credentials in the worktree.

## Failure handling

Live tests may fail because of unavailable model credentials, network policy, third-party rate limits, or upstream changes. Distinguish those environmental failures from extension defects. If a check needs a system package, local solver, browser, or other external process, ask the user before installing or starting it.
