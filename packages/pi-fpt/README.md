# pi-fpt

Use FPT AI Factory Serverless Inference models from Pi.

## Install

```bash
pi install npm:@zeldrisho/pi-fpt

# Project:
pi install -l npm:@zeldrisho/pi-fpt
```

Restart Pi after installing. Use `pi config` to enable or disable the extension, and `pi list` to see installed packages.

## Requirements

You need an FPT AI Factory account with Serverless Inference enabled, an API key created in **Serverless Inference → API Keys**, and credit in your Organization Wallet. Inference is billed per input and output token by FPT. Do not use a Dedicated Inference key; the two services use separate keys.

The provider is registered as `fpt` and uses the default gateway `https://token-api.fpt.ai/v1`.

## Authentication

Set the API key before starting Pi:

```bash
export FPT_API_KEY=your-serverless-api-key
pi
```

Alternatively, run `/login` in Pi and choose **FPT AI Factory** to store the key in Pi's credential file. `/logout` removes the stored key without unsetting `FPT_API_KEY`.

## Usage

1. Run `/model`.
2. Type `fpt` to filter the list.
3. Select a model.

The bundled model list is refreshed from `GET https://token-api.fpt.ai/v1/models` when Pi refreshes providers and is cached for four hours. The last successful catalog is kept for offline use, and a bundled catalog remains available before the first refresh. Embeddings, rerankers, speech, and decision models are omitted from the chat model picker. Pi displays prices per million tokens from the catalog.

Use `/thinking` to change effort. FPT models are matched to Pi's built-in catalog for thinking levels when possible. If neither FPT nor Pi identifies a model's thinking support, Pi uses its normal startup default (`medium`) unless you've configured another level. For an unmatched model that rejects `reasoning_effort`, select `off`. Older cached entries pick up thinking metadata on the next successful FPT catalog refresh.

Requests use Pi's OpenAI Chat Completions implementation with FPT-compatible parameters (`max_tokens`, no `store`, and `system` messages instead of `developer`). Streaming and tool calling work for models whose catalog entry supports them; image inputs are offered for models with image input capability. Responses that exhaust your wallet or hit rate limits are surfaced as Pi request errors (`402` and `429`).

To point at a different gateway URL from your FPT portal, override the provider endpoint in `models.json`:

```json
{
  "providers": {
    "fpt": {
      "baseUrl": "https://token-api.fpt.ai/v1"
    }
  }
}
```

## Uninstall

```bash
pi remove npm:@zeldrisho/pi-fpt

# Project:
pi remove -l npm:@zeldrisho/pi-fpt
```

## License

[MIT](LICENSE)
