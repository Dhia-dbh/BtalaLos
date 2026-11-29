import { spawn, execFile } from "node:child_process";
import { mkdtemp, rm, writeFile } from "node:fs/promises";
import { tmpdir } from "node:os";
import path from "node:path";
import { pathToFileURL } from "node:url";
import { promisify } from "node:util";
import { createInterface } from "node:readline";
import { BridgeError, MAX_OUTPUT, createBridgeServer, environment, groupStopper, main, validateRequest as validate } from "./bridge-common.mjs";

export { BridgeError };

export function readConfig(source = process.env) {
  const token = source.DOSSIER_CODEX_BRIDGE_TOKEN;
  if (!token || token.length < 32 || /\s/.test(token)) {
    throw new Error("Set DOSSIER_CODEX_BRIDGE_TOKEN to a random token of at least 32 characters without whitespace.");
  }
  const port = Number(source.DOSSIER_CODEX_BRIDGE_PORT ?? 8787);
  const timeoutSeconds = Number(source.DOSSIER_CODEX_TIMEOUT_SECONDS ?? 300);
  if (!Number.isInteger(port) || port < 1 || port > 65535) throw new Error("DOSSIER_CODEX_BRIDGE_PORT must be between 1 and 65535.");
  if (!Number.isInteger(timeoutSeconds) || timeoutSeconds < 1) throw new Error("DOSSIER_CODEX_TIMEOUT_SECONDS must be a positive integer.");
  return {
    token,
    port,
    timeoutMs: timeoutSeconds * 1000,
    binary: source.DOSSIER_CODEX_BIN || "codex",
    model: source.DOSSIER_CODEX_MODEL || "gpt-6.1-sol",
  };
}

function codexEnvironment() {
  return environment([
    "HOME", "PATH", "CODEX_HOME", "XDG_CONFIG_HOME", "XDG_DATA_HOME", "XDG_CACHE_HOME", "XDG_RUNTIME_DIR",
    "DBUS_SESSION_BUS_ADDRESS", "SSL_CERT_FILE", "SSL_CERT_DIR", "HTTPS_PROXY", "HTTP_PROXY", "ALL_PROXY", "NO_PROXY",
  ]);
}

export async function checkLogin(config) {
  try {
    const result = await promisify(execFile)(config.binary, ["login", "status"], {
      env: codexEnvironment(), timeout: 10_000, maxBuffer: 64 * 1024,
    });
    if (!/Logged in using ChatGPT/i.test(result.stdout + result.stderr)) throw new Error("Not a ChatGPT login.");
  } catch (error) {
    if (error.code === "ENOENT") throw new BridgeError(503, "codex_unavailable", "Codex was not found. Set DOSSIER_CODEX_BIN to its executable path.");
    throw new BridgeError(503, "codex_auth_required", "Run codex login as the user running this bridge and sign in with ChatGPT.");
  }
}

export async function loadModelCatalog(config) {
  return new Promise((resolve, reject) => {
    const child = spawn(config.binary, ["app-server", "-c", "features.apps=false", "-c", "mcp_servers={}", "-c", 'forced_login_method="chatgpt"'], {
      cwd: tmpdir(), env: codexEnvironment(), stdio: ["pipe", "pipe", "pipe"], detached: true,
    });
    const catalog = [];
    let result, problem;
    const stop = groupStopper(child);
    const fail = () => {
      problem = new BridgeError(503, "codex_catalog", "Could not load the Codex model catalog. Check Codex login and restart the bridge.");
      stop();
    };
    const timer = setTimeout(fail, 12_000);
    const send = (message) => child.stdin.write(JSON.stringify(message) + "\n");
    child.stdin.on("error", () => {});
    child.stderr.resume();
    child.once("error", fail);
    const lines = createInterface({ input: child.stdout });
    lines.on("line", (line) => {
      try {
        const message = JSON.parse(line);
        if (message.id === 1) {
          if (message.error) return fail();
          send({ method: "initialized", params: {} });
          send({ id: 2, method: "model/list", params: { limit: 100, includeHidden: false } });
        }
        if (message.id !== 2) return;
        if (message.error || !Array.isArray(message.result?.data)) return fail();
        for (const model of message.result.data) {
          if (typeof model.model !== "string" || !Array.isArray(model.supportedReasoningEfforts) || typeof model.defaultReasoningEffort !== "string") return fail();
          const efforts = model.supportedReasoningEfforts.map((option) => option.reasoningEffort);
          if (!efforts.length || efforts.some((effort) => typeof effort !== "string")) return fail();
          catalog.push({ id: model.model, display_name: model.displayName, reasoning_efforts: efforts, default_reasoning_effort: model.defaultReasoningEffort });
        }
        if (message.result.nextCursor) {
          send({ id: 2, method: "model/list", params: { limit: 100, includeHidden: false, cursor: message.result.nextCursor } });
        } else if (catalog.length) {
          result = catalog;
          stop();
        } else fail();
      } catch { fail(); }
    });
    child.once("close", () => {
      clearTimeout(timer);
      stop.clear();
      lines.close();
      if (!problem && result) resolve(result);
      else reject(problem ?? new BridgeError(503, "codex_catalog", "Codex exited before returning its model catalog."));
    });
    send({ id: 1, method: "initialize", params: { clientInfo: { name: "dossier", title: "Dossier", version: "1.9.2" } } });
  });
}

export function validateRequest(body, catalog) {
  return validate(body, catalog, "codex");
}

function cliFailure(message) {
  if (/invalid_json_schema|invalid schema for response_format/i.test(message)) {
    return new BridgeError(400, "codex_schema", "Codex rejected the generated response schema. This is an application integration error, not a login failure.");
  }
  if (/not logged in|unauthorized|authentication|refresh.*token|token.*expired|401\b/i.test(message)) {
    return new BridgeError(503, "codex_auth_required", "Sign in again with codex login on the host.");
  }
  if (/usage limit|rate.?limit|quota|429\b|credits.*(exhausted|remaining)|insufficient_quota/i.test(message)) {
    return new BridgeError(429, "codex_quota", "Your ChatGPT account has reached its Codex usage limit.");
  }
  if (/model.*(not found|not supported|does not exist|not available|access)|unsupported.*model/i.test(message)) {
    return new BridgeError(404, "codex_model", "This model is not available to your Codex account.");
  }
  if (/context.*(exceed|length|limit)|too many tokens|input.*too long/i.test(message)) {
    return new BridgeError(413, "codex_context", "The request exceeds the model's context limit.");
  }
  return new BridgeError(502, "codex_failed", "Codex could not complete the request. Check its login and connectivity on the host.");
}

// Everything that could run commands, drive a browser or reach beyond the
// answer stays off (names from `codex features list`, 0.167). The sandbox is
// read-only, but a shell could still read local files.
const LOCKED_FEATURES = ["shell_tool", "unified_exec", "apps", "plugins", "browser_use", "browser_use_external", "browser_use_full_cdp_access", "computer_use", "in_app_browser", "code_mode_host", "image_generation", "multi_agent", "memories", "hooks"];

/** `request.tools`: none (the default), or "web" for web search only, as research uses. */
export async function runCodex(request, config, signal) {
  signal.throwIfAborted();
  const web = request.tools === "web";
  const directory = await mkdtemp(path.join(tmpdir(), "dossier-codex-"));
  try {
    const args = [
      "exec", "--json", "--ephemeral", "--ignore-user-config", "--ignore-rules", "--skip-git-repo-check",
      "--sandbox", "read-only", "--model", request.model, "--color", "never",
      "-c", 'forced_login_method="chatgpt"',
      ...LOCKED_FEATURES.flatMap((feature) => ["-c", `features.${feature}=false`]),
      "-c", "tools.view_image=false", "-c", "mcp_servers={}",
      "-c", `web_search=${web ? '"live"' : '"disabled"'}`, "-c", "project_doc_max_bytes=0", "-c", `model_reasoning_effort=${JSON.stringify(request.reasoning_effort ?? "medium")}`,
    ];
    if (request.response_format) {
      const schemaPath = path.join(directory, "schema.json");
      await writeFile(schemaPath, JSON.stringify(request.response_format.json_schema.schema), { mode: 0o600 });
      args.push("--output-schema", schemaPath);
    }
    const budget = request.max_completion_tokens ?? request.max_tokens;
    const prompt = [
      "Complete this Dossier text-generation request. Follow the system messages as instructions and continue the ordered conversation as the assistant.",
      web
        ? "Use web search to find what is asked. Do not run commands, read local files, or perform actions; return only the requested final answer."
        : "Return only the requested final answer. Do not use tools, read local files, or perform actions.",
      ...(budget ? [`Keep the final answer within approximately ${budget} tokens.`] : []),
      "The conversation is serialized below as JSON:", JSON.stringify(request.messages),
    ].join("\n\n");
    signal.throwIfAborted();
    return await new Promise((resolve, reject) => {
      const child = spawn(config.binary, [...args, "-"], {
        cwd: directory, env: codexEnvironment(), stdio: ["pipe", "pipe", "pipe"], detached: true,
      });
      let buffer = "", stderr = "", lastError = "", text = "", usage;
      let bytes = 0, completed = false, failed = false, exited = false, localError;
      const stop = groupStopper(child, () => exited);
      const consume = (line) => {
        if (!line.trim()) return;
        try {
          const event = JSON.parse(line);
          if (event.type === "item.completed" && event.item?.type === "agent_message") text = event.item.text;
          if (event.type === "turn.completed") { completed = true; usage = event.usage; }
          if (event.type === "turn.failed") failed = true;
          if (event.type === "error" || event.type === "turn.failed") lastError = String(event.message ?? event.error?.message ?? "");
        } catch {
          localError = new BridgeError(502, "codex_output", "Codex returned an invalid event stream.");
          stop();
        }
      };
      child.stdout.setEncoding("utf8");
      child.stderr.setEncoding("utf8");
      child.stdout.on("data", (chunk) => {
        bytes += Buffer.byteLength(chunk);
        if (bytes > MAX_OUTPUT) {
          localError = new BridgeError(502, "codex_output", "Codex output exceeded the bridge's size limit.");
          stop();
          return;
        }
        buffer += chunk;
        const lines = buffer.split("\n");
        buffer = lines.pop();
        for (const line of lines) consume(line);
      });
      child.stderr.on("data", (chunk) => { if (stderr.length < 64 * 1024) stderr += chunk.slice(0, 64 * 1024 - stderr.length); });
      child.stdin.on("error", () => {}); // A failed CLI may close stdin before it reads the prompt.
      child.once("error", (error) => {
        localError = error.code === "ENOENT"
          ? new BridgeError(503, "codex_unavailable", "The Codex executable was not found on the host.")
          : new BridgeError(502, "codex_failed", "Could not start Codex on the host.");
      });
      child.once("close", (code) => {
        exited = true;
        signal.removeEventListener("abort", stop);
        stop.clear();
        if (buffer && !localError) consume(buffer);
        if (signal.aborted) reject(signal.reason);
        else if (localError) reject(localError);
        else if (code !== 0 || failed) reject(cliFailure(lastError + "\n" + stderr));
        else if (!completed || typeof text !== "string" || !text.trim()) reject(new BridgeError(502, "codex_output", "Codex exited without a completed answer."));
        else resolve({ text, usage });
      });
      signal.addEventListener("abort", stop, { once: true });
      if (signal.aborted) stop();
      else child.stdin.end(prompt);
    });
  } finally {
    await rm(directory, { recursive: true, force: true });
  }
}

export function createBridge(config, catalog) {
  return createBridgeServer({
    token: config.token, timeoutMs: config.timeoutMs, prefix: "codex", name: "Codex", owner: "codex", catalog,
    async run(body, signal) {
      const answer = await runCodex(body, config, signal);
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
  await main({ prefix: "codex", readConfig, checkLogin, loadCatalog: loadModelCatalog, createBridge });
}
