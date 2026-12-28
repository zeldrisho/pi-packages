import { hasApi, type Api, type Model, type OpenAICompletionsCompat } from "@earendil-works/pi-ai";
import { getBuiltinModels, getBuiltinProviders } from "@earendil-works/pi-ai/providers/all";

type NativeModel = Model<Api>;

const nativeModels = new Map<string, NativeModel[]>();

for (const provider of getBuiltinProviders()) {
  for (const model of getBuiltinModels(provider)) {
    const key = modelName(model.id);
    const matches = nativeModels.get(key);
    if (matches) matches.push(model);
    else nativeModels.set(key, [model]);
  }
}

function modelName(id: string): string {
  return id.slice(id.lastIndexOf("/") + 1).toLowerCase();
}

function providerName(name: string): string {
  return name
    .toLowerCase()
    .replaceAll(/[^a-z0-9]/g, "")
    .replace(/ai$/, "");
}

/** Look up an exact upstream model name, preferring its own built-in provider when known. */
function findNativeModel(
  id: string,
  slug?: string,
): { model: NativeModel; direct: boolean } | undefined {
  const separator = id.indexOf(":");
  const name = modelName(id.slice(separator + 1));
  const host = separator === -1 ? "" : providerName(id.slice(0, separator));
  const vendor = slug?.includes("/") ? providerName(slug.split("/")[0] ?? "") : "";
  const matches = nativeModels.get(name) ?? (slug ? nativeModels.get(modelName(slug)) : undefined);
  if (!matches) return undefined;

  // The bundled seed has only gateway IDs. A namespaced Pi entry can identify
  // its publisher when that publisher also has an exact model in Pi.
  const vendors = new Set(
    vendor
      ? [vendor]
      : matches.flatMap(({ id }) => {
          const slash = id.indexOf("/");
          return slash > 0 ? [providerName(id.slice(0, slash))] : [];
        }),
  );
  let best: { model: NativeModel; direct: boolean } | undefined;
  let bestScore = -1;

  for (const model of matches) {
    const provider = providerName(model.provider);
    const fromVendor = vendors.has(provider);
    const fromHost = provider === host;
    const score =
      (fromVendor ? 8 : 0) +
      (fromHost ? 4 : 0) +
      (model.api === "openai-completions" ? 2 : 0) +
      (model.id.toLowerCase() === name ? 1 : 0);
    if (score > bestScore) {
      best = { model, direct: fromVendor || fromHost };
      bestScore = score;
    }
  }

  return best;
}

export function resolveThinking(
  id: string,
  options: { slug?: string; reasoning?: boolean; parameters?: readonly string[] } = {},
): Pick<Model<"openai-completions">, "reasoning" | "thinkingLevelMap" | "compat"> {
  const native = findNativeModel(id, options.slug);
  const advertisedEffort = options.parameters?.includes("reasoning_effort");
  const advertisedToggle = options.parameters?.includes("enable_thinking");
  const advertised =
    advertisedEffort || advertisedToggle || options.parameters?.includes("reasoning");
  const reasoning = options.reasoning ?? (advertised || native?.model.reasoning || !native);
  if (!reasoning) return { reasoning: false };

  const thinkingLevelMap = native?.model.thinkingLevelMap;
  const compat: OpenAICompletionsCompat = {
    thinkingFormat: advertisedToggle ? "qwen" : "openai",
    supportsReasoningEffort: advertisedToggle ? !!advertisedEffort : true,
  };

  // A direct upstream Chat Completions match can supply its thinking format.
  // Never inherit aggregator routing, headers, token limits, or unrelated flags.
  const upstream =
    native?.direct && hasApi(native.model, "openai-completions") ? native.model.compat : undefined;
  if (upstream && !advertisedEffort && !advertisedToggle) {
    if (upstream.thinkingFormat) compat.thinkingFormat = upstream.thinkingFormat;
    if (upstream.supportsReasoningEffort !== undefined) {
      compat.supportsReasoningEffort = upstream.supportsReasoningEffort;
    }
    if (upstream.chatTemplateKwargs)
      compat.chatTemplateKwargs = structuredClone(upstream.chatTemplateKwargs);
    if (upstream.chatTemplateArgs)
      compat.chatTemplateArgs = structuredClone(upstream.chatTemplateArgs);
    if (upstream.requiresReasoningContentOnAssistantMessages) {
      compat.requiresReasoningContentOnAssistantMessages = true;
    }
    // Z.ai's adapter sends thinking.type=disabled when no effort is supplied.
    // The DeepSeek format uses the same enabled object but can omit disabled.
    if (compat.thinkingFormat === "zai" && thinkingLevelMap?.off === null) {
      compat.thinkingFormat = "deepseek";
    }
  }

  // With no upstream match, leave levels to Pi. Its startup default is medium,
  // and caller preferences (including off) still take precedence.
  return {
    reasoning,
    ...(thinkingLevelMap ? { thinkingLevelMap: { ...thinkingLevelMap } } : {}),
    compat,
  };
}
