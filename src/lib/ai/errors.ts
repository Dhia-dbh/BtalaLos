// What can go wrong when talking to an AI provider, in words people can act
// on (E6-1). Provider messages never reach the UI or the logs as they are:
// some of them echo parts of the request, such as a masked API key.

export type AiErrorKind =
  | "unreachable"
  | "auth"
  | "model"
  | "rate-limited"
  | "busy"
  | "timeout"
  | "too-long"
  | "cancelled"
  | "config"
  | "invalid-output"
  | "cut-off"
  | "provider";

const MESSAGES: Record<Exclude<AiErrorKind, "model" | "config">, string> = {
  unreachable: "Couldn't reach the server. Check the address and that it's running.",
  auth: "The server didn't accept the API key. Check it in Settings → AI provider.",
  "rate-limited": "The AI provider is limiting requests right now. Wait a minute and try again.",
  busy: "The AI provider is overloaded right now. Try again in a moment.",
  timeout: "The model took too long to answer. Try again, or pick a faster model.",
  "too-long": "That's more text than the model can take in at once. Try a shorter posting, or a model with a larger context.",
  cancelled: "Cancelled.",
  "invalid-output": "The model's answer didn't come back in the expected shape. Try again.",
  "cut-off": "The model's answer was cut off before it was finished. Try again, or pick another model in Settings → AI provider.",
  provider: "The AI provider ran into a problem. Try again in a moment.",
};

/** An AI failure with a message for people; `retryable` says whether Retry can help. */
export class AiError extends Error {
  override name = "AiError";

  constructor(
    readonly kind: AiErrorKind,
    message: string,
    /** For the server log: status and error type, never the provider's message. */
    readonly detail?: string,
  ) {
    super(message);
  }

  get retryable(): boolean {
    return this.kind !== "config" && this.kind !== "cancelled";
  }

  static of(kind: Exclude<AiErrorKind, "model" | "config">, detail?: string): AiError {
    return new AiError(kind, MESSAGES[kind], detail);
  }

  static unknownModel(model: string, detail?: string): AiError {
    return new AiError("model", `The server doesn't have the model “${model}”. Pick another one in Settings → AI provider.`, detail);
  }

  static config(message: string): AiError {
    return new AiError("config", message);
  }
}

const CONNECTION_CODES = new Set(["ECONNREFUSED", "ENOTFOUND", "EAI_AGAIN", "ECONNRESET", "EHOSTUNREACH", "ENETUNREACH", "ETIMEDOUT", "UND_ERR_CONNECT_TIMEOUT", "UND_ERR_SOCKET"]);

/** Whether a message from a provider says the input didn't fit the model's context. */
const TOO_LONG = /context|too long|too many tokens|maximum.*tokens|token limit|exceeds/i;

/** The Node.js network error behind a failed fetch, if any. */
function networkCode(error: unknown): string | undefined {
  let current: unknown = error;
  for (let depth = 0; depth < 4 && current instanceof Error; depth++) {
    const code = (current as { code?: unknown }).code;
    if (typeof code === "string" && CONNECTION_CODES.has(code)) return code;
    current = current.cause;
  }
  return undefined;
}

type HttpLike = { status?: unknown; status_code?: unknown; name?: unknown; message?: unknown; code?: unknown };

/**
 * Turns whatever a provider SDK or fetch threw into an AiError. `cancelled`
 * and `timedOut` tell a cancellation by the caller apart from our timeout.
 */
export function toAiError(
  error: unknown,
  { model, cancelled, timedOut }: { model: string; cancelled?: boolean; timedOut?: boolean },
): AiError {
  if (error instanceof AiError) return error;
  // The SDKs wrap what their fetch throws, e.g. a refused redirect (keyGuardedFetch).
  if (error instanceof Error && error.cause instanceof AiError) return error.cause;
  if (cancelled) return AiError.of("cancelled");
  if (timedOut) return AiError.of("timeout");

  const e = (error ?? {}) as HttpLike;
  const name = typeof e.name === "string" ? e.name : "Error";
  const message = typeof e.message === "string" ? e.message : "";
  const status = typeof e.status === "number" ? e.status : typeof e.status_code === "number" ? e.status_code : undefined;
  const detail = [name, status].filter(Boolean).join(" ");

  switch (e.code) {
    case "codex_effort":
      return AiError.config("Choose a thinking effort supported by the selected Codex model in Settings → AI provider.");
    case "codex_bridge_auth":
      return new AiError("auth", "The Codex bridge rejected its local access token. Check it in Settings → AI provider.");
    case "codex_auth_required":
      return AiError.config("Sign in with ChatGPT using codex login on the host running the Codex bridge.");
    case "codex_unavailable":
      return AiError.config("Codex was not found on the host. Check DOSSIER_CODEX_BIN and restart the bridge.");
    case "codex_quota":
      return new AiError("rate-limited", "Your ChatGPT account has reached its Codex usage limit. Check Codex before trying again.");
    case "codex_busy":
      return new AiError("busy", "The Codex bridge is handling three requests. Wait for one to finish and try again.");
    case "codex_timeout":
      return AiError.of("timeout", "codex_timeout");
    case "codex_model":
      return AiError.unknownModel(model, "codex_model");
    case "codex_context":
      return AiError.of("too-long", "codex_context");
    case "codex_output":
      return AiError.of("invalid-output", "codex_output");
    case "codex_failed":
      return new AiError("provider", "The Codex bridge could not complete the request. Check its host service logs.");
    case "claude_effort":
      return AiError.config("Choose a thinking effort supported by the selected Claude model in Settings → AI provider.");
    case "claude_bridge_auth":
      return new AiError("auth", "The Claude bridge rejected its local access token. Check it in Settings → AI provider.");
    case "claude_auth_required":
      return AiError.config("Sign in to the Claude profile chosen in Settings → AI provider on the host running the Claude bridge: CLAUDE_CONFIG_DIR=~/.claude-<profile> claude auth login.");
    case "claude_unavailable":
      return AiError.config("Claude Code was not found on the host. Check DOSSIER_CLAUDE_BIN and restart the bridge.");
    case "claude_quota":
      return new AiError("rate-limited", "Your Claude subscription has reached its usage limit. Check Claude Code before trying again.");
    case "claude_busy":
      return new AiError("busy", "The Claude bridge is handling three requests. Wait for one to finish and try again.");
    case "claude_timeout":
      return AiError.of("timeout", "claude_timeout");
    case "claude_model":
      return AiError.unknownModel(model, "claude_model");
    case "claude_context":
      return AiError.of("too-long", "claude_context");
    case "claude_output":
      return AiError.of("invalid-output", "claude_output");
    case "claude_failed":
      return new AiError("provider", "The Claude bridge could not complete the request. Check its host service logs.");
  }

  if (name === "TimeoutError" || name === "APIConnectionTimeoutError") return AiError.of("timeout", detail);
  if (name === "AbortError" || name === "APIUserAbortError") return AiError.of("cancelled", detail);
  const code = networkCode(error);
  if (code || name === "APIConnectionError") return AiError.of("unreachable", code ?? detail);

  switch (status) {
    case 401:
    case 403:
      return AiError.of("auth", detail);
    case 404:
      return AiError.unknownModel(model, detail);
    case 413:
      return AiError.of("too-long", detail);
    case 429:
      return AiError.of("rate-limited", detail);
    case 503:
    case 529:
      return AiError.of("busy", detail);
    case 400:
    case 422:
      return TOO_LONG.test(message) ? AiError.of("too-long", detail) : AiError.of("provider", detail);
  }
  // Ollama answers an unknown model with a plain error, whatever its status.
  if (/model .*not found|pull the model/i.test(message)) return AiError.unknownModel(model, detail);
  return AiError.of("provider", detail);
}
