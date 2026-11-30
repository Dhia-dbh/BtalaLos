import assert from "node:assert/strict";
import { mkdir, mkdtemp, readFile, readdir, rm, writeFile } from "node:fs/promises";
import { tmpdir } from "node:os";
import path from "node:path";
import { after, test } from "node:test";
import { setTimeout as delay } from "node:timers/promises";

import { CATALOG, checkLogin, createBridge, readConfig, runClaude } from "./claude-bridge.mjs";
import { claudeConfigDir, listClaudeProfiles, withClaudeProfile } from "./claude-profile.mjs";

const token = "bridge-test-token-with-at-least-32-characters";
const directory = await mkdtemp(path.join(tmpdir(), "btalalos-claude-bridge-test-"));
const binary = path.join(directory, "claude-stub.mjs");
const auditPath = path.join(directory, "audit.jsonl");
await writeFile(binary, `#!/usr/bin/env node
import fs from 'node:fs';
import { spawn } from 'node:child_process';
const args = process.argv.slice(2);
if (args[0] === 'auth') { console.log(JSON.stringify({loggedIn: true, authMethod: 'claude.ai'})); process.exit(0); }
let prompt = '';
for await (const chunk of process.stdin) prompt += chunk;
const messages = JSON.parse(prompt.split('The conversation is serialized below as JSON:\\n\\n')[1]);
const mode = messages.at(-1).content;
const value = (flag) => args.includes(flag) ? args[args.indexOf(flag) + 1] : undefined;
let descendant;
if (mode === 'hang') {
  descendant = spawn(process.execPath, ['-e', 'process.on("SIGTERM", () => {}); setInterval(() => {}, 1000)'], {stdio: 'inherit'});
  process.on('SIGTERM', () => {});
}
fs.appendFileSync(${JSON.stringify(auditPath)}, JSON.stringify({pid: process.pid, descendant: descendant?.pid, cwd: process.cwd(), configDir: process.env.CLAUDE_CONFIG_DIR ?? null, args, messages, prompt,
  system: value('--system-prompt'), schema: value('--json-schema') && JSON.parse(value('--json-schema')),
  secrets: ['ANTHROPIC_API_KEY', 'ANTHROPIC_AUTH_TOKEN', 'CLAUDE_CODE_USE_BEDROCK', 'DOSSIER_CLAUDE_BRIDGE_TOKEN', 'DATABASE_URL', 'CLAUDECODE'].filter(key => process.env[key])}) + '\\n');
const fail = (result, status) => { console.log(JSON.stringify({type: 'result', is_error: true, result, api_error_status: status ?? null})); process.exit(1); };
const usage = {input_tokens: 2, cache_read_input_tokens: 4, cache_creation_input_tokens: 5, output_tokens: 3};
if (mode === 'hang') { setInterval(() => {}, 1000); }
else if (mode === 'auth') fail('Invalid API key · Please run /login PRIVATE', 401);
else if (mode === 'quota') fail('Claude AI usage limit reached PRIVATE', 429);
else if (mode === 'model') fail('There is an issue with the selected model PRIVATE', 404);
else if (mode === 'context') fail('Prompt is too long PRIVATE', 400);
else if (mode === 'failure') fail('PRIVATE credential and profile');
else if (mode === 'crash') { console.error('PRIVATE crash'); process.exit(1); }
else if (mode === 'malformed') { console.log('not JSON PRIVATE'); }
else if (mode === 'empty') { console.log(JSON.stringify({type: 'result', is_error: false, result: '  ', usage})); }
else if (mode === 'oversized') { process.stdout.write('x'.repeat(9 * 1024 * 1024)); }
else if (mode === 'json') { console.log(JSON.stringify({type: 'result', is_error: false, result: 'ignored', structured_output: {name: 'Ada', note: null}, usage})); }
else { console.log(JSON.stringify({type: 'result', is_error: false, result: 'Résumé ✓', usage})); }
`, { mode: 0o700 });
after(() => rm(directory, { recursive: true, force: true }));

const config = { token, binary, timeoutMs: 10_000 };
const request = (content = "text") => ({ model: "sonnet", messages: [{ role: "system", content: "Be factual." }, { role: "user", content }] });
async function audit() {
  try { return (await readFile(auditPath, "utf8")).trim().split("\n").map((line) => JSON.parse(line)); }
  catch (error) { if (error.code === "ENOENT") return []; throw error; }
}
async function waitForAudit(count) {
  for (let attempt = 0; attempt < 100; attempt++) {
    const entries = await audit();
    if (entries.length >= count) return entries;
    await delay(20);
  }
  assert.fail("CLI did not start");
}
async function serve(t, overrides = {}) {
  const bridge = createBridge({ ...config, ...overrides });
  await new Promise((resolve) => bridge.server.listen(0, "127.0.0.1", resolve));
  t.after(() => bridge.close());
  const base = `http://127.0.0.1:${bridge.server.address().port}`;
  const post = (body, init = {}) => fetch(`${base}/v1/chat/completions`, {
    method: "POST", headers: { authorization: `Bearer ${token}`, "content-type": "application/json" }, body: JSON.stringify(body), ...init,
  });
  return { base, post, bridge };
}
function assertStopped(pid) {
  // A killed descendant can briefly remain as a zombie until its parent is reaped.
  return readFile(`/proc/${pid}/stat`, "utf8").then((stat) => assert.match(stat, /\) Z /)).catch((error) => {
    if (error.code !== "ENOENT") throw error;
  });
}

test("configuration requires a strong local token and defaults to claude-personal on port 8790", () => {
  assert.throws(() => readConfig({}), /TOKEN/);
  assert.throws(() => readConfig({ DOSSIER_CLAUDE_BRIDGE_TOKEN: "short" }), /TOKEN/);
  assert.throws(() => readConfig({ DOSSIER_CLAUDE_BRIDGE_TOKEN: token, DOSSIER_CLAUDE_BRIDGE_PORT: "0" }), /PORT/);
  assert.throws(() => readConfig({ DOSSIER_CLAUDE_BRIDGE_TOKEN: token, DOSSIER_CLAUDE_TIMEOUT_SECONDS: "NaN" }), /SECONDS/);
  const defaults = readConfig({ DOSSIER_CLAUDE_BRIDGE_TOKEN: token });
  assert.equal(defaults.binary, "claude-personal");
  assert.equal(defaults.port, 8790);
  assert.equal(readConfig({ DOSSIER_CLAUDE_BRIDGE_TOKEN: token, DOSSIER_CLAUDE_BIN: "/opt/claude" }).binary, "/opt/claude");
});

test("startup requires a subscription login and reports a missing binary", async () => {
  await checkLogin(config);
  await assert.rejects(checkLogin({ ...config, binary: path.join(directory, "missing") }), { code: "claude_unavailable" });
  const apiLogin = path.join(directory, "api-login.mjs");
  await writeFile(apiLogin, '#!/usr/bin/env node\nconsole.log(JSON.stringify({loggedIn: true, authMethod: "api_key"}));', { mode: 0o700 });
  await assert.rejects(checkLogin({ ...config, binary: apiLogin }), { code: "claude_auth_required" });
});

test("requires the local token and advertises Claude models with thinking levels", async (t) => {
  const { base } = await serve(t);
  for (const authorization of [undefined, "Bearer wrong"]) {
    const response = await fetch(`${base}/v1/models`, { headers: authorization ? { authorization } : {} });
    assert.equal(response.status, 401);
    assert.equal((await response.json()).error.code, "claude_bridge_auth");
  }
  const models = (await (await fetch(`${base}/v1/models`, { headers: { authorization: `Bearer ${token}` } })).json()).data;
  assert.deepEqual(models.map((model) => model.id), CATALOG.map((model) => model.id));
  assert.ok(models.every((model) => model.owned_by === "claude-code" && model.reasoning_efforts.includes("medium")));
});

test("runs the CLI without tools, settings, MCP servers or sessions, and routes model and effort", async (t) => {
  const { post } = await serve(t);
  const messages = [...request().messages, { role: "assistant", content: "Earlier reply" }, { role: "user", content: "text" }];
  const response = await post({ ...request(), messages, model: "opus", reasoning_effort: "high", max_tokens: 100, temperature: 0.2 });
  assert.equal(response.status, 200);
  const body = await response.json();
  assert.equal(body.model, "opus");
  assert.equal(body.choices[0].message.content, "Résumé ✓");
  assert.deepEqual(body.usage, { prompt_tokens: 11, completion_tokens: 3, total_tokens: 14 });
  const call = (await audit()).at(-1);
  assert.equal(call.args[call.args.indexOf("--model") + 1], "opus");
  assert.equal(call.args[call.args.indexOf("--effort") + 1], "high");
  assert.equal(call.args[call.args.indexOf("--tools") + 1], "");
  assert.equal(call.args[call.args.indexOf("--setting-sources") + 1], "");
  for (const flag of ["-p", "--strict-mcp-config", "--no-session-persistence", "--disable-slash-commands"]) assert.ok(call.args.includes(flag), flag);
  assert.equal(call.system, "Be factual.");
  assert.deepEqual(call.messages, messages.slice(1));
  assert.match(call.prompt, /approximately 100 tokens/);
  assert.ok(!call.args.some((arg) => arg.includes("Earlier reply")));
  await assert.rejects(readdir(call.cwd), { code: "ENOENT" });
  const rejected = await post({ ...request(), reasoning_effort: "ultra" });
  assert.equal(rejected.status, 400);
  assert.equal((await rejected.json()).error.code, "claude_effort");
});

test("passes a JSON schema natively and excludes API keys and application secrets", async () => {
  const names = ["ANTHROPIC_API_KEY", "ANTHROPIC_AUTH_TOKEN", "CLAUDE_CODE_USE_BEDROCK", "DOSSIER_CLAUDE_BRIDGE_TOKEN", "DATABASE_URL", "CLAUDECODE"];
  const before = Object.fromEntries(names.map((name) => [name, process.env[name]]));
  for (const name of names) process.env[name] = "PRIVATE";
  const schema = { type: "object", properties: { name: { type: "string" }, note: { type: ["string", "null"] } }, required: ["name", "note"], additionalProperties: false };
  try {
    const answer = await runClaude({ ...request("json"), reasoning_effort: "medium", response_format: { type: "json_schema", json_schema: { name: "person", schema, strict: true } } }, config, new AbortController().signal);
    assert.deepEqual(JSON.parse(answer.text), { name: "Ada", note: null });
    const call = (await audit()).at(-1);
    assert.deepEqual(call.schema, schema);
    assert.deepEqual(call.secrets, []);
  } finally {
    for (const name of names) { if (before[name] === undefined) delete process.env[name]; else process.env[name] = before[name]; }
  }
});

test("profiles name config directories in the home directory", async () => {
  const home = await mkdtemp(path.join(tmpdir(), "btalalos-claude-home-"));
  try {
    for (const name of [".claude", ".claude-work", ".claude-personal", ".claude-Bad", ".clauder", "other"]) await mkdir(path.join(home, name));
    await writeFile(path.join(home, ".claude-file"), "");
    assert.deepEqual(await listClaudeProfiles(home), ["default", "personal", "work"]);
    assert.equal(claudeConfigDir("default", home), path.join(home, ".claude"));
    assert.equal(claudeConfigDir("work", home), path.join(home, ".claude-work"));
    for (const bad of ["", "../x", "a/b", "Work", ".hidden", 1]) assert.throws(() => claudeConfigDir(bad, home), /Invalid Claude profile/);
    assert.deepEqual(withClaudeProfile({ A: "1" }, undefined, home), { A: "1" });
    assert.deepEqual(withClaudeProfile({ A: "1" }, "work", home), { A: "1", CLAUDE_CONFIG_DIR: path.join(home, ".claude-work") });
  } finally {
    await rm(home, { recursive: true, force: true });
  }
});

test("runs Claude Code with the profile Btalalos asks for", async (t) => {
  const { post } = await serve(t);
  const before = process.env.CLAUDE_CONFIG_DIR;
  delete process.env.CLAUDE_CONFIG_DIR;
  try {
    assert.equal((await post(request())).status, 200);
    assert.equal((await audit()).at(-1).configDir, null);
    const chosen = await post(request(), { headers: { authorization: `Bearer ${token}`, "content-type": "application/json", "x-claude-profile": "work" } });
    assert.equal(chosen.status, 200);
    assert.equal((await audit()).at(-1).configDir, claudeConfigDir("work"));
    const count = (await audit()).length;
    const invalid = await post(request(), { headers: { authorization: `Bearer ${token}`, "content-type": "application/json", "x-claude-profile": "../etc" } });
    assert.equal(invalid.status, 400);
    assert.equal((await invalid.json()).error.code, "claude_profile");
    assert.equal((await audit()).length, count);
  } finally {
    if (before !== undefined) process.env.CLAUDE_CONFIG_DIR = before;
  }
});

test("rejects unsupported input before launching Claude Code", async (t) => {
  const { post } = await serve(t);
  const count = (await audit()).length;
  for (const body of [null, [], { ...request(), stream: true }, { ...request(), tools: [] }, { ...request(), max_tokens: -1 },
    { ...request(), messages: [{ role: "tool", content: "text" }] }, { ...request(), response_format: { type: "json_object" } }]) {
    assert.equal((await post(body)).status, 400);
  }
  assert.equal((await post({ ...request(), model: "not-offered" })).status, 404);
  assert.equal((await post(request(), { body: "x".repeat(2 * 1024 * 1024 + 1) })).status, 413);
  assert.equal((await audit()).length, count);
});

test("classifies CLI failures without leaking their text", async (t) => {
  const { post } = await serve(t);
  for (const [mode, status, code] of [
    ["auth", 503, "claude_auth_required"], ["quota", 429, "claude_quota"], ["model", 404, "claude_model"],
    ["context", 413, "claude_context"], ["failure", 502, "claude_failed"], ["crash", 502, "claude_failed"],
    ["malformed", 502, "claude_output"], ["empty", 502, "claude_output"], ["oversized", 502, "claude_output"],
  ]) {
    const response = await post(request(mode));
    assert.equal(response.status, status, mode);
    const body = await response.text();
    assert.equal(JSON.parse(body).error.code, code, mode);
    assert.ok(!body.includes("PRIVATE"));
  }
});

test("timeout kills the CLI process group and removes temporary data", async (t) => {
  const { post } = await serve(t, { timeoutMs: 300 });
  const response = await post(request("hang"));
  assert.equal(response.status, 504);
  assert.equal((await response.json()).error.code, "claude_timeout");
  const call = (await audit()).at(-1);
  await assertStopped(call.pid);
  await assertStopped(call.descendant);
  await assert.rejects(readdir(call.cwd), { code: "ENOENT" });
});

test("the three-call limit applies and shutdown stops running CLIs", async (t) => {
  const { post, bridge } = await serve(t);
  const start = (await audit()).length;
  const calls = Array.from({ length: 3 }, () => post(request("hang")).catch((error) => error));
  const entries = (await waitForAudit(start + 3)).slice(start);
  const busy = await post(request());
  assert.equal(busy.status, 429);
  assert.equal((await busy.json()).error.code, "claude_busy");
  await bridge.close();
  await Promise.all(calls);
  for (const call of entries) {
    await assertStopped(call.pid);
    await assertStopped(call.descendant);
  }
});
