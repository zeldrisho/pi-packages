/** Bounds parsing of provider-generated error text. */
const MAX_QUOTA_ERROR_MESSAGE_CHARS = 16_384;

/** Recognizes a quota error by its top-level type tag. */
function isQuotaError(value: unknown): value is { type: "FreeUsageLimitError" } {
  return (
    typeof value === "object" &&
    value !== null &&
    "type" in value &&
    value.type === "FreeUsageLimitError"
  );
}

/** Recognizes a quota error wrapped in the provider's error field. */
function isQuotaEnvelope(value: unknown): value is { error: { type: "FreeUsageLimitError" } } {
  return (
    typeof value === "object" && value !== null && "error" in value && isQuotaError(value.error)
  );
}

/** Recognizes Pi's native JSON error body, not incidental text or nested diagnostic tags. */
export function isFreeUsageLimitMessage(message: string | undefined): boolean {
  if (!message || message.length > MAX_QUOTA_ERROR_MESSAGE_CHARS) return false;
  const start = message.indexOf("{");

  if (start < 0) return false;

  try {
    const body: unknown = JSON.parse(message.slice(start));

    return isQuotaError(body) || isQuotaEnvelope(body);
  } catch {
    return false;
  }
}

/**
 * Formats a quota error with an unavailable-time notice.
 * Retains the upstream error tag so Pi recognizes the response as non-retryable.
 *
 * OpenCode jitters the free-tier Retry-After (3600 + 0–900 s) so it reveals neither
 * which check refused nor the real reset, so the delay is never presented as a
 * reset time.
 */
export function usageLimitMessage(): string {
  return [
    "OpenCode Free usage limit or request refusal (FreeUsageLimitError).",
    "Reset time unavailable.",
  ].join("\n");
}
