// btalalos-mcp [--browser chromium|firefox] [Playwright MCP options]: runs
// Playwright MCP on the shared Chrome (CDP 127.0.0.1:9333, which has the
// tracker extension), or on a Firefox it launches with the tracker add-on.
// Its stdout is the MCP protocol, so this wrapper only writes to stderr.
import { spawn } from "node:child_process";
import { existsSync } from "node:fs";
import { rm, writeFile } from "node:fs/promises";
import { tmpdir } from "node:os";
import path from "node:path";
import { setTimeout as delay } from "node:timers/promises";
import net from "node:net";

import { APPLY_ENDPOINT, devtools } from "../browser/chrome.mjs";
import { debuggerLaunch, freePort, installWhenReady } from "./firefox-addon.mjs";
import { MCP_PACKAGE, trackerPaths } from "./paths.mjs";

const paths = trackerPaths();
const argv = process.argv.slice(2);
const flag = argv.indexOf("--browser");
const browser = flag >= 0 ? argv[flag + 1] : "chromium";
const rest = flag >= 0 ? argv.toSpliced(flag, 2) : argv;
const log = (message) => process.stderr.write(`[btalalos-mcp] ${message}\n`);

if (!["chromium", "firefox"].includes(browser)) { log("--browser must be chromium or firefox."); process.exit(2); }
if (!existsSync(path.join(paths.extension, "config.json"))) { log("The tracker extension is not installed. Run yarn tracker:install."); process.exit(1); }

const port = browser === "firefox" ? await freePort() : 0;
const configPath = path.join(tmpdir(), `btalalos-mcp-${process.pid}.json`);
// Chrome is never started from here: agents start MCP servers with every session.
if (browser === "chromium" && !(await devtools())) log(`The shared Chrome is not running. Start it with btalalos-browser; MCP attaches to ${APPLY_ENDPOINT}.`);
if (browser === "firefox") await writeFile(configPath, JSON.stringify({ browser: { browserName: "firefox", userDataDir: paths.mcpProfile("firefox"), launchOptions: { headless: false, ...debuggerLaunch(port) } } }), { mode: 0o600 });

const bin = path.dirname(process.execPath);
const target = browser === "firefox" ? ["--config", configPath] : ["--cdp-endpoint", APPLY_ENDPOINT];
const child = spawn(path.join(bin, "npx"), ["-y", MCP_PACKAGE, ...target, ...rest], {
  stdio: "inherit", env: { ...process.env, PATH: `${bin}${path.delimiter}${process.env.PATH ?? ""}` },
});
for (const signal of ["SIGINT", "SIGTERM"]) process.once(signal, () => child.kill(signal));

const listening = () => new Promise((resolve) => {
  const socket = net.connect(port, "127.0.0.1");
  socket.once("connect", () => { socket.destroy(); resolve(true); });
  socket.once("error", () => resolve(false));
});

// MCP starts Firefox on the first browser tool call and again after
// browser_close, so each new Firefox on the port gets the add-on.
let running = true;
async function watchFirefox() {
  while (running) {
    while (running && !(await listening())) await delay(500);
    if (!running) return;
    try {
      await installWhenReady(port, paths.extension, { timeoutMs: 60_000 });
      log("Tracker add-on installed in Firefox.");
    } catch (error) {
      log(`Could not install the tracker add-on: ${error.message}`);
    }
    while (running && (await listening())) await delay(1000);
  }
}
if (browser === "firefox") void watchFirefox();

child.once("exit", async (code, signal) => {
  running = false;
  await rm(configPath, { force: true });
  process.exit(signal ? 1 : code ?? 0);
});
