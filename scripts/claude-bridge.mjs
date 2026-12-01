import { spawn, execFile } from "node:child_process";
import { mkdtemp, rm } from "node:fs/promises";
import { tmpdir } from "node:os";
import path from "node:path";
import { pathToFileURL } from "node:url";
import { promisify } from "node:util";
import { BridgeError, MAX_OUTPUT, createBridgeServer, environment, groupStopper, main, validateRequest as validate } from "./bridge-common.mjs";
import { CLAUDE_PROFILE, withClaudeProfile } from "./claude-profile.mjs";

export { BridgeError };

// The CLI has no model-list command; these aliases always resolve to the latest model of each family.
export const CATALOG = [
  { id: "fable", display_name: "Claude Fable (latest)" },
  { id: "opus", display_name: "Claude Opus (latest)" },
  { id: "sonnet", display_name: "Claude Sonnet (latest)" },
  { id: "haiku", display_name: "Claude Haiku (latest)" },
].map((model) => ({ ...model, reasoning_efforts: ["low", "medium", "high"], default_reasoning_effort: "medium" }));

export function readConfig(source = process.env) {
  const token = source.DOSSIER_CLAUDE_BRIDGE_TOKEN;
  if (!token || token.length < 32 || /\s/.test(token)) {
    throw new Error("Set DOSSIER_CLAUDE_BRIDGE_TOKEN to a random token of at least 32 characters without whitespace.");
  }
  const port = Number(source.DOSSIER_CLAUDE_BRIDGE_PORT ?? 8790);
  const timeoutSeconds = Number(source.DOSSIER_CLAUDE_TIMEOUT_SECONDS ?? 300);
  if (!Number.isInteger(port) || port < 1 || port > 65535) throw new Error("DOSSIER_CLAUDE_BRIDGE_PORT must be between 1 and 65535.");
  if (!Number.isInteger(timeoutSeconds) || timeoutSeconds < 1) throw new Error("DOSSIER_CLAUDE_TIMEOUT_SECONDS must be a positive integer.");
  return { token, port, timeoutMs: timeoutSeconds * 1000, binary: source.DOSSIER_CLAUDE_BIN || "claude-personal" };
}

// ANTHROPIC_* and CLAUDE_CODE_USE_* are never passed, so the CLI always uses the signed-in subscription.
function claudeEnvironment() {
  return environment([
    "HOME", "PATH", "CLAUDE_CONFIG_DIR", "XDG_CONFIG_HOME", "XDG_DATA_HOME", "XDG_CACHE_HOME", "XDG_RUNTIME_DIR",
    "DBUS_SESSION_BUS_ADDRESS", "SSL_CERT_FILE", "SSL_CERT_DIR", "HTTPS_PROXY", "HTTP_PROXY", "ALL_PROXY", "NO_PROXY",
  ]);
}

export async function checkLogin(config) {
  let status;
  try {
    const result = await promisify(execFile)(config.binary, ["auth", "status", "--json"], {
      env: claudeEnvironment(), timeout: 10_000, maxBuffer: 64 * 1024,
    });
    status = JSON.parse(result.stdout);
  } catch (error) {
    if (error.code === "ENOENT") {
      throw new BridgeError(503, "claude_unavailable", "Claude Code was not found. Install the claude-personal wrapper or set DOSSIER_CLAUDE_BIN to its executable path.");
    }
    throw new BridgeError(503, "claude_auth_required", "Run claude-personal auth login as the user running this bridge and sign in with your Claude subscription.");
  }
  if (status.loggedIn !== true || !["claude.ai", "oauth", "subscription"].includes(status.authMethod)) {
    throw new BridgeError(503, "claude_auth_required", "Run claude-personal auth login as the user running this bridge and sign in with your Claude subscription.");
  }
}

export function validateRequest(body, catalog) {
  return validate(body, catalog, "claude");
}

function cliFailure(message, status) {
  if (status === 401 || status === 403 || /not logged in|please run \/login|invalid api key|oauth token|authentication/i.test(message)) {
    return new BridgeError(503, "claude_auth_required", "Sign in again with claude auth login (CLAUDE_CONFIG_DIR set to the chosen profile) on the host.");
  }
  if (status === 429 || /usage limit|rate.?limit|limit reached|quota/i.test(message)) {
    return new BridgeError(429, "claude_quota", "Your Claude subscription has reached its usage limit.");
  }
  if (status === 404 || /issue with the selected model|model.*(not found|not available|does not exist)/i.test(message)) {
    return new BridgeError(404, "claude_model", "This model is not available to your Claude subscription.");
  }
  if (status === 413 || /prompt is too long|context.*(exceed|length|limit)|too many tokens/i.test(message)) {
    return new BridgeError(413, "claude_context", "The request exceeds the model's context limit.");
  }
  if (/json.?schema|structured output/i.test(message)) {
    return new BridgeError(400, "claude_schema", "Claude Code rejected the generated response schema. This is an application integration error, not a login failure.");
  }
  return new BridgeError(502, "claude_failed", "Claude Code could not complete the request. Check its login and connectivity on the host.");
}

/**
 * The Claude profile Btalalos asks for in `x-claude-profile` (Settings → AI
 * provider), or undefined for the bridge's own CLAUDE_CONFIG_DIR.
 */
export function requestedProfile(headers) {
  const profile = headers["x-claude-profile"];
  if (profile === undefined) return undefined;
  if (typeof profile !== "string" || !CLAUDE_PROFILE.test(profile)) throw new BridgeError(400, "claude_profile", "Invalid Claude profile.");
  return profile;
}

// Claude Code's validator has no draft 2020-12 meta-schema, so it rejects the `$schema` key zod 4 adds.
export function claudeJsonSchema(schema) {
  return JSON.stringify({ ...schema, $schema: undefined });
}

export async function runClaude(request, config, signal, profile) {
  signal.throwIfAborted();
  const directory = await mkdtemp(path.join(tmpdir(), "btalalos-claude-bridge-"));
  try {
    const system = request.messages.filter((message) => message.role === "system").map((message) => message.content).join("\n\n");
    const conversation = request.messages.filter((message) => message.role !== "system");
    const args = [
      "-p", "--output-format", "json", "--tools", "", "--permission-mode", "dontAsk",
      "--strict-mcp-config", "--mcp-config", '{"mcpServers":{}}', "--setting-sources", "",
      "--no-session-persistence", "--disable-slash-commands",
      "--model", request.model, "--effort", request.reasoning_effort ?? "medium",
      ...(system ? ["--system-prompt", system] : []),
      ...(request.response_format ? ["--json-schema", claudeJsonSchema(request.response_format.json_schema.schema)] : []),
    ];
    const budget = request.max_completion_tokens ?? request.max_tokens;
    const prompt = [
      "Complete this Btalalos text-generation request. Continue the ordered conversation as the assistant.",
      "Return only the requested final answer. Do not use tools, read local files, or perform actions.",
      ...(budget ? [`Keep the final answer within approximately ${budget} tokens.`] : []),
      "The conversation is serialized below as JSON:", JSON.stringify(conversation),
    ].join("\n\n");
    signal.throwIfAborted();
    return await new Promise((resolve, reject) => {
      const child = spawn(config.binary, args, {
        cwd: directory, env: withClaudeProfile(claudeEnvironment(), profile), stdio: ["pipe", "pipe", "pipe"], detached: true,
      });
      let stdout = "", stderr = "", bytes = 0, exited = false, localError;
      const stop = groupStopper(child, () => exited);
      child.stdout.setEncoding("utf8");
      child.stderr.setEncoding("utf8");
      child.stdout.on("data", (chunk) => {
        bytes += Buffer.byteLength(chunk);
        if (bytes > MAX_OUTPUT) {
          localError = new BridgeError(502, "claude_output", "Claude Code output exceeded the bridge's size limit.");
          stop();
          return;
        }
        stdout += chunk;
      });
      child.stderr.on("data", (chunk) => { if (stderr.length < 64 * 1024) stderr += chunk.slice(0, 64 * 1024 - stderr.length); });
      child.stdin.on("error", () => {}); // A failed CLI may close stdin before it reads the prompt.
      child.once("error", (error) => {
        localError = error.code === "ENOENT"
          ? new BridgeError(503, "claude_unavailable", "The Claude Code executable was not found on the host.")
          : new BridgeError(502, "claude_failed", "Could not start Claude Code on the host.");
      });
      child.once("close", (code) => {
        exited = true;
        signal.removeEventListener("abort", stop);
        stop.clear();
        if (signal.aborted) return reject(signal.reason);
        if (localError) return reject(localError);
        let result;
        try { result = JSON.parse(stdout); } catch {
          return reject(code !== 0 ? cliFailure(stderr) : new BridgeError(502, "claude_output", "Claude Code returned invalid output."));
        }
        if (result.is_error || code !== 0) return reject(cliFailure(`${result.result ?? ""}\n${stderr}`, result.api_error_status));
        const text = request.response_format ? (result.structured_output === undefined ? undefined : JSON.stringify(result.structured_output)) : result.result;
        if (typeof text !== "string" || !text.trim()) return reject(new BridgeError(502, "claude_output", "Claude Code exited without a completed answer."));
        const usage = result.usage;
        resolve({
          text,
          usage: usage ? {
            input_tokens: (usage.input_tokens ?? 0) + (usage.cache_read_input_tokens ?? 0) + (usage.cache_creation_input_tokens ?? 0),
            output_tokens: usage.output_tokens ?? 0,
          } : undefined,
        });
      });
      signal.addEventListener("abort", stop, { once: true });
      if (signal.aborted) stop();
      else child.stdin.end(prompt);
    });
  } finally {
    await rm(directory, { recursive: true, force: true });
  }
}

export function createBridge(config, catalog = CATALOG) {
  return createBridgeServer({
    token: config.token, timeoutMs: config.timeoutMs, prefix: "claude", name: "Claude Code", owner: "claude-code", catalog,
    async run(body, signal, headers) {
      const answer = await runClaude(body, config, signal, requestedProfile(headers));
      return {
        text: answer.text,
        usage: answer.usage ? {
          prompt_tokens: answer.usage.input_tokens,
          completion_tokens: answer.usage.output_tokens,
          total_tokens: answer.usage.input_tokens + answer.usage.output_tokens,
        } : undefined,
      };
    },
  });
}

if (process.argv[1] && import.meta.url === pathToFileURL(path.resolve(process.argv[1])).href) {
  await main({ prefix: "claude", readConfig, checkLogin, loadCatalog: async () => CATALOG, createBridge });
}
