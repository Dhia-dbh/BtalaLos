import { randomUUID, timingSafeEqual } from "node:crypto";
import http from "node:http";

export const MAX_BODY = 2 * 1024 * 1024;
export const MAX_OUTPUT = 8 * 1024 * 1024;
const CONCURRENCY = 3;

export class BridgeError extends Error {
  constructor(status, code, message) {
    super(message);
    this.status = status;
    this.code = code;
  }
}

export function environment(names) {
  return Object.fromEntries(names.filter((name) => process.env[name] !== undefined).map((name) => [name, process.env[name]]));
}

/** Returns a function that stops a detached child's whole process group: SIGTERM, then SIGKILL after one second. */
export function groupStopper(child, isExited = () => false) {
  let killTimer;
  const stop = () => {
    if (!child.pid || killTimer || isExited()) return;
    const kill = (signal) => {
      try { process.kill(-child.pid, signal); } catch (error) { if (error.code !== "ESRCH") throw error; }
    };
    kill("SIGTERM");
    killTimer = setTimeout(() => kill("SIGKILL"), 1000);
    killTimer.unref();
  };
  stop.clear = () => clearTimeout(killTimer);
  return stop;
}

export function validateRequest(body, catalog, prefix) {
  const invalid = (message) => { throw new BridgeError(400, `${prefix}_invalid_request`, message); };
  if (!body || typeof body !== "object" || Array.isArray(body)) invalid("Expected a JSON object.");
  const supported = new Set(["model", "messages", "stream", "response_format", "temperature", "max_tokens", "max_completion_tokens", "reasoning_effort"]);
  if (Object.keys(body).some((key) => !supported.has(key))) invalid("This bridge only supports text chat completions and JSON-schema output.");
  const model = catalog.find((model) => model.id === body.model);
  if (!model) throw new BridgeError(404, `${prefix}_model`, "Choose a model advertised by /v1/models.");
  const effort = body.reasoning_effort ?? "medium";
  if (!model.reasoning_efforts.includes(effort)) throw new BridgeError(400, `${prefix}_effort`, "Choose a thinking effort supported by the selected model.");
  if (body.stream !== undefined && body.stream !== false) invalid("Streaming is not supported.");
  if (!Array.isArray(body.messages) || body.messages.length === 0 || body.messages.some((message) =>
    !message || !["system", "user", "assistant"].includes(message.role) || typeof message.content !== "string" ||
    Object.keys(message).some((key) => key !== "role" && key !== "content"),
  )) invalid("messages must contain system, user or assistant messages with text content.");
  for (const key of ["max_tokens", "max_completion_tokens"]) {
    if (body[key] !== undefined && (!Number.isInteger(body[key]) || body[key] < 1)) invalid(`${key} must be a positive integer.`);
  }
  if (body.temperature !== undefined && (typeof body.temperature !== "number" || !Number.isFinite(body.temperature))) invalid("temperature must be a number.");
  if (body.response_format !== undefined) {
    const format = body.response_format;
    if (!format || format.type !== "json_schema" || !format.json_schema?.schema ||
      typeof format.json_schema.schema !== "object" || Array.isArray(format.json_schema.schema)) {
      invalid("response_format must contain a JSON schema.");
    }
  }
  return { ...body, reasoning_effort: effort };
}

function readBody(request, signal, prefix) {
  return new Promise((resolve, reject) => {
    let bytes = 0;
    const chunks = [];
    const finish = (callback, value) => {
      request.removeListener("data", data);
      request.removeListener("end", end);
      request.removeListener("error", error);
      signal.removeEventListener("abort", abort);
      request.resume();
      callback(value);
    };
    const data = (chunk) => {
      bytes += chunk.length;
      if (bytes > MAX_BODY) {
        finish(reject, new BridgeError(413, `${prefix}_invalid_request`, "Request body exceeds 2 MiB."));
      } else chunks.push(chunk);
    };
    const end = () => {
      try { finish(resolve, JSON.parse(Buffer.concat(chunks).toString("utf8"))); }
      catch { finish(reject, new BridgeError(400, `${prefix}_invalid_request`, "Request body must be valid JSON.")); }
    };
    const error = (reason) => finish(reject, reason);
    const abort = () => finish(reject, signal.reason);
    request.on("data", data);
    request.once("end", end);
    request.once("error", error);
    signal.addEventListener("abort", abort, { once: true });
    if (signal.aborted) abort();
  });
}

function send(response, status, body) {
  if (response.destroyed || response.writableEnded) return;
  response.writeHead(status, {
    "content-type": "application/json", "cache-control": "no-store", "x-content-type-options": "nosniff",
    ...(status >= 400 ? { "x-should-retry": "false" } : {}),
  });
  response.end(JSON.stringify(body));
}

/**
 * OpenAI-compatible HTTP front for a CLI. `prefix` names error codes (`codex_busy`), `name` appears in messages,
 * `run(body, signal, headers)` returns `{ text, usage }` with OpenAI usage fields.
 */
export function createBridgeServer({ token, timeoutMs, prefix, name, owner, catalog, run }) {
  const expected = Buffer.from(`Bearer ${token}`);
  const controllers = new Set(), pending = new Set();
  let running = 0;
  async function handle(request, response) {
    const supplied = Buffer.from(request.headers.authorization ?? "");
    if (supplied.length !== expected.length || !timingSafeEqual(supplied, expected)) {
      send(response, 401, { error: { code: `${prefix}_bridge_auth`, message: "The local bridge token is missing or incorrect." } });
      return;
    }
    if (request.method === "GET" && request.url === "/v1/models") {
      send(response, 200, { object: "list", data: catalog.map((model) => ({ ...model, object: "model", created: 0, owned_by: owner })) });
      return;
    }
    if (request.method !== "POST" || request.url !== "/v1/chat/completions") {
      send(response, 404, { error: { code: `${prefix}_invalid_request`, message: "Unknown route." } });
      return;
    }
    if (running >= CONCURRENCY) {
      send(response, 429, { error: { code: `${prefix}_busy`, message: `Three ${name} requests are already running. Try again when one finishes.` } });
      return;
    }
    const controller = new AbortController();
    controllers.add(controller);
    running++;
    const cancelled = () => controller.abort(new BridgeError(499, `${prefix}_cancelled`, "Cancelled."));
    request.once("aborted", cancelled);
    response.once("close", () => { if (!response.writableEnded) cancelled(); });
    const timer = setTimeout(() => controller.abort(new BridgeError(504, `${prefix}_timeout`, `${name} took too long to answer.`)), timeoutMs);
    try {
      const body = validateRequest(await readBody(request, controller.signal, prefix), catalog, prefix);
      const answer = await run(body, controller.signal, request.headers);
      send(response, 200, {
        id: `chatcmpl-${randomUUID()}`, object: "chat.completion", created: Math.floor(Date.now() / 1000), model: body.model,
        choices: [{ index: 0, message: { role: "assistant", content: answer.text }, finish_reason: "stop" }],
        ...(answer.usage ? { usage: answer.usage } : {}),
      });
    } catch (error) {
      const problem = error instanceof BridgeError ? error : new BridgeError(502, `${prefix}_failed`, `The ${name} bridge could not complete the request.`);
      if (problem.status >= 500 || problem.code === `${prefix}_quota`) console.error(`[${prefix}-bridge] ${problem.code}: ${problem.message}`);
      send(response, problem.status, { error: { code: problem.code, message: problem.message } });
    } finally {
      clearTimeout(timer);
      request.removeListener("aborted", cancelled);
      controllers.delete(controller);
      running--;
    }
  }
  const server = http.createServer({ requestTimeout: 15_000, headersTimeout: 10_000 }, (request, response) => {
    const work = handle(request, response);
    pending.add(work);
    void work.finally(() => pending.delete(work));
  });
  return {
    server,
    async close() {
      const closed = new Promise((resolve) => server.close(resolve));
      for (const controller of controllers) controller.abort(new BridgeError(499, `${prefix}_cancelled`, "Bridge is stopping."));
      server.closeAllConnections();
      await Promise.allSettled([...pending]);
      await closed;
    },
  };
}

/** Starts a bridge from the command line: login check, catalog, listen on loopback, stop on SIGTERM/SIGINT. */
export async function main({ prefix, readConfig, checkLogin, loadCatalog, createBridge }) {
  try {
    const config = readConfig();
    await checkLogin(config);
    const catalog = await loadCatalog(config);
    const bridge = createBridge(config, catalog);
    bridge.server.once("error", (error) => { console.error(`[${prefix}-bridge] Cannot listen: ${error.code}`); process.exitCode = 1; });
    bridge.server.listen(config.port, "127.0.0.1", () => console.log(`[${prefix}-bridge] http://127.0.0.1:${config.port}/v1 · ${catalog.length} models`));
    const stop = () => { void bridge.close().then(() => { process.exitCode = 0; }); };
    process.once("SIGTERM", stop);
    process.once("SIGINT", stop);
  } catch (error) {
    console.error(`[${prefix}-bridge] ${error.message}`);
    process.exitCode = 1;
  }
}
