import assert from "node:assert/strict";
import { mkdir, mkdtemp, readFile, readlink, rm, stat, writeFile, cp } from "node:fs/promises";
import net from "node:net";
import { tmpdir } from "node:os";
import path from "node:path";
import { after, test } from "node:test";

import { installTemporaryAddon } from "./firefox-addon.mjs";
import { install } from "./install.mjs";
import { REPO } from "./paths.mjs";

const root = await mkdtemp(path.join(tmpdir(), "btalalos-tracker-test-"));
after(() => rm(root, { recursive: true, force: true }));

async function fixture() {
  const home = await mkdtemp(path.join(root, "home-"));
  const repo = await mkdtemp(path.join(root, "repo-"));
  await cp(path.join(REPO, "extension/tracker"), path.join(repo, "extension/tracker"), { recursive: true });
  await writeFile(path.join(repo, ".env"), "DOSSIER_SECRET=x");
  const bin = path.join(home, "node-bin");
  await mkdir(bin);
  await writeFile(path.join(bin, "codex"), "");
  await mkdir(path.join(home, ".codex"));
  await writeFile(path.join(home, ".codex/AGENTS.md"), "# Mine");
  await mkdir(path.join(home, ".config"));
  await writeFile(path.join(home, ".config/dossier-application-worker.env"), 'PATH="/usr/bin:/bin"\n');
  const registered = new Set(), calls = [];
  const exec = (command, args) => {
    calls.push([path.basename(command), ...args]);
    const name = args[args.indexOf("--scope") >= 0 ? 4 : 2];
    if (args[1] === "get") return { code: registered.has(`${path.basename(command)}:${args[2]}`) ? 0 : 1 };
    if (args[1] === "add") registered.add(`${path.basename(command)}:${name}`);
    return { code: 0 };
  };
  return { home, repo, options: { home, repo, node: path.join(bin, "node"), skipBrowsers: true, exec }, calls };
}

test("installs the extension, commands and MCP servers, then reruns without duplicating anything", async () => {
  const { home, repo, options, calls } = await fixture();
  const first = await install(options);
  const token = /^DOSSIER_TRACKER_TOKEN=([0-9a-f]{64})$/m.exec(await readFile(path.join(repo, ".env"), "utf8"))?.[1];
  assert.ok(token);
  assert.match(await readFile(path.join(repo, ".env"), "utf8"), /^DOSSIER_SECRET=x\nDOSSIER_TRACKER_TOKEN=/);
  const extension = path.join(home, ".local/share/btalalos/tracker-extension");
  assert.deepEqual(JSON.parse(await readFile(path.join(extension, "config.json"), "utf8")), { appUrl: "http://localhost:3000", token });
  assert.equal((await stat(path.join(extension, "config.json"))).mode & 0o777, 0o600);
  assert.ok((await readFile(path.join(extension, "manifest.json"), "utf8")).includes("tracker@btalalos.local"));
  assert.match(await readFile(path.join(home, ".local/bin/btalalos-mcp"), "utf8"), /scripts\/tracker\/mcp\.mjs" "\$@"/);
  assert.equal((await stat(path.join(home, ".local/bin/btalalos-browser"))).mode & 0o111, 0o111);
  assert.equal(await readlink(path.join(home, ".local/bin/claude-personal")), path.join(repo, "scripts/claude-personal"));
  const adds = calls.filter((call) => call[2] === "add");
  assert.deepEqual(adds.map((call) => `${call[0]} ${call.at(-1)}`), ["claude-personal chromium", "codex chromium", "claude-personal firefox", "codex firefox"]);
  assert.ok(adds[0].includes("--scope") && adds[0].includes(path.join(home, ".local/bin/btalalos-mcp")));
  assert.match(await readFile(path.join(home, ".codex/AGENTS.md"), "utf8"), /^# Mine\n\n<!-- btalalos-tracker -->/);
  assert.match(await readFile(path.join(home, ".claude-personal/CLAUDE.md"), "utf8"), /btalalos-browser/);
  assert.ok(first.some((line) => line.includes("DOSSIER_CLAUDE_BIN=")));
  assert.ok(first.some((line) => line.includes("docker compose up -d --no-deps app")));

  const second = await install({ ...options, appUrl: "http://127.0.0.1:3000/" });
  assert.equal(/^DOSSIER_TRACKER_TOKEN=(\S+)$/m.exec(await readFile(path.join(repo, ".env"), "utf8"))?.[1], token);
  assert.equal((await readFile(path.join(repo, ".env"), "utf8")).match(/DOSSIER_TRACKER_TOKEN/g).length, 1);
  assert.equal(JSON.parse(await readFile(path.join(extension, "config.json"), "utf8")).appUrl, "http://127.0.0.1:3000");
  assert.equal(calls.filter((call) => call[2] === "add").length, 4);
  assert.equal((await readFile(path.join(home, ".codex/AGENTS.md"), "utf8")).match(/btalalos-tracker/g).length, 1);
  assert.ok(!second.some((line) => line.includes("docker compose")));
});

test("bakes the Chrome executable into btalalos-browser and replaces the old agent note", async () => {
  const { home, options } = await fixture();
  const chrome = path.join(home, "google-chrome-stable");
  await writeFile(chrome, "#!/bin/sh\n", { mode: 0o755 });
  await mkdir(path.join(home, ".claude-personal"));
  const old = "<!-- btalalos-tracker -->\n## Browsers\n\nOpen web pages with the Playwright MCP servers and attach to Chromium.\n";
  await writeFile(path.join(home, ".claude-personal/CLAUDE.md"), `# Mine\n\n${old}\n## Later\n`);
  const report = await install({ ...options, chrome });
  assert.match(await readFile(path.join(home, ".local/bin/btalalos-browser"), "utf8"), new RegExp(`^#!/bin/sh\nDOSSIER_BROWSER_BIN="${chrome}" exec `));
  const note = await readFile(path.join(home, ".claude-personal/CLAUDE.md"), "utf8");
  assert.match(note, /^# Mine\n\n<!-- btalalos-tracker -->\n## Browsers\n\nOpen web pages in the shared Chrome/);
  assert.match(note, /\n## Later\n$/);
  assert.equal(note.match(/btalalos-tracker/g).length, 1);
  assert.ok(report.some((line) => line.includes("Load unpacked") && line.includes("Consent-O-Matic")));
  await assert.rejects(install({ ...options, chrome: path.join(home, "missing-chrome") }), /ENOENT/);
});

test("refuses to run without a .env file", async () => {
  const { repo, options } = await fixture();
  await rm(path.join(repo, ".env"));
  await assert.rejects(install(options), /\.env does not exist/);
});

test("installs a temporary add-on through Firefox's debugger protocol", async (t) => {
  const received = [];
  const server = net.createServer((socket) => {
    const packet = (value) => { const text = JSON.stringify(value); socket.write(`${Buffer.byteLength(text)}:${text}`); };
    packet({ from: "root", applicationType: "browser" });
    let buffer = "";
    socket.on("data", (chunk) => {
      buffer += chunk;
      for (let colon; (colon = buffer.indexOf(":")) >= 0;) {
        const length = Number(buffer.slice(0, colon));
        if (buffer.length < colon + 1 + length) break;
        const message = JSON.parse(buffer.slice(colon + 1, colon + 1 + length));
        buffer = buffer.slice(colon + 1 + length);
        received.push(message);
        if (message.type === "getRoot") packet({ from: "root", addonsActor: "addons1" });
        if (message.type === "installTemporaryAddon") packet({ from: "addons1", addon: { id: "tracker@btalalos.local" } });
      }
    });
  });
  await new Promise((resolve) => server.listen(0, "127.0.0.1", resolve));
  t.after(() => server.close());
  assert.equal(await installTemporaryAddon(server.address().port, "/ext/dir"), "tracker@btalalos.local");
  assert.deepEqual(received.at(-1), { to: "addons1", type: "installTemporaryAddon", addonPath: "/ext/dir" });
});
