// The shared "apply" Chrome: one persistent profile for manual browsing,
// agents (CDP on 127.0.0.1:9333) and portal runs, so a login made by hand is
// there when automation opens the site. `node chrome.mjs` owns Chrome and its
// egress proxy and exits with Chrome, so the two always live and die together.
// It runs as a transient systemd user unit: a worker or host restart
// (KillMode=control-group) must not take the user's browser with it.
import { execFile, spawn } from "node:child_process";
import { readFile, readlink, mkdir, access } from "node:fs/promises";
import { constants } from "node:fs";
import path from "node:path";
import { fileURLToPath, pathToFileURL } from "node:url";
import { setTimeout as delay } from "node:timers/promises";
import { promisify } from "node:util";

import { createEgressProxy } from "./network.mjs";
import { trackerPaths } from "../tracker/paths.mjs";

export const APPLY_PORT = 9333;
export const APPLY_ENDPOINT = `http://127.0.0.1:${APPLY_PORT}`;
const UNIT = "btalalos-chrome";
const ENVIRONMENT = ["PATH", "HOME", "LANG", "DISPLAY", "WAYLAND_DISPLAY", "XAUTHORITY", "DBUS_SESSION_BUS_ADDRESS", "XDG_RUNTIME_DIR", "XDG_CONFIG_HOME", "XDG_CACHE_HOME"];
const SCRIPT = fileURLToPath(import.meta.url);

export function applyChromeArgs({ profile, proxyUrl, port = APPLY_PORT }) {
  return [
    `--user-data-dir=${profile}`, `--remote-debugging-port=${port}`, "--remote-debugging-address=127.0.0.1",
    `--proxy-server=${proxyUrl}`, "--proxy-bypass-list=<-loopback>", "--force-webrtc-ip-handling-policy=disable_non_proxied_udp",
    // Without it Chrome picks its password store from XDG_CURRENT_DESKTOP, which
    // services lack: cookies and saved passwords then differ between launchers.
    "--password-store=gnome-libsecret",
    // Playwright adds these when it launches a browser; runs in background tabs stall without them.
    "--disable-background-timer-throttling", "--disable-renderer-backgrounding", "--disable-backgrounding-occluded-windows",
    "--no-first-run", "--no-default-browser-check",
  ];
}

/** Chrome's DevTools version info on `port`, or null when nothing answers. */
export async function devtools(port = APPLY_PORT) {
  try {
    const response = await fetch(`http://127.0.0.1:${port}/json/version`, { signal: AbortSignal.timeout(1000) });
    return response.ok ? await response.json() : null;
  } catch {
    return null;
  }
}

async function systemdLaunch({ binary, display }) {
  const args = ["--user", `--unit=${UNIT}`, "--collect", "--quiet", "-E", `DOSSIER_BROWSER_BIN=${binary}`];
  if (display) args.push("-E", `DISPLAY=${display}`);
  try {
    await promisify(execFile)("systemd-run", [...args, process.execPath, SCRIPT], { timeout: 10_000 });
  } catch (error) {
    // Another caller started the unit a moment ago; wait for its Chrome below.
    if (!/already (exists|loaded)/i.test(String(error.stderr))) throw new Error(`Could not start Chrome: ${String(error.stderr || error.message).trim()}`);
  }
}

// Chrome writes no DevToolsActivePort for a fixed port. Its SingletonLock
// ("host-pid") names the process holding the profile; that one must be the
// browser listening on the port.
async function profileOwnsPort(profile, port) {
  const lock = await readlink(path.join(profile, "SingletonLock")).catch(() => "");
  const pid = Number(lock.split("-").at(-1));
  if (!pid) return false;
  const command = await readFile(`/proc/${pid}/cmdline`, "utf8").catch(() => "");
  // Chrome rewrites its process title, so the arguments can be joined by spaces instead of NULs.
  return command.split(/[\0 ]/).includes(`--remote-debugging-port=${port}`);
}

/** Starts the shared Chrome unless it already answers on 9333, then waits for DevTools. */
export async function ensureApplyChrome({ binary, display, profile = trackerPaths().chromeProfile, port = APPLY_PORT, launch = systemdLaunch, signal } = {}) {
  if (await devtools(port)) {
    if (!(await profileOwnsPort(profile, port))) throw new Error(`Port ${port} is used by another browser. Close it, then try again.`);
    return { started: false };
  }
  if (!binary) throw new Error("Set DOSSIER_BROWSER_BIN to the installed Google Chrome executable.");
  await access(binary, constants.X_OK);
  await launch({ binary, display });
  for (let attempt = 0; attempt < 75; attempt++) {
    signal?.throwIfAborted();
    if (await devtools(port)) return { started: true };
    await delay(200);
  }
  throw new Error("Chrome did not start. Check the installation and the desktop session.");
}

async function connectCdp(port) {
  const version = await devtools(port);
  if (!version) throw new Error("Chrome is not running.");
  const socket = new WebSocket(version.webSocketDebuggerUrl);
  await new Promise((resolve, reject) => {
    socket.onopen = resolve;
    socket.onerror = () => reject(new Error("Cannot reach Chrome's debugging endpoint."));
  });
  const pending = new Map();
  let next = 0;
  socket.onmessage = ({ data }) => {
    const message = JSON.parse(data);
    const waiting = pending.get(message.id);
    if (!waiting) return;
    pending.delete(message.id);
    if (message.error) waiting.reject(new Error(message.error.message));
    else waiting.resolve(message.result);
  };
  return {
    send: (method, params = {}) => new Promise((resolve, reject) => {
      const id = ++next;
      pending.set(id, { resolve, reject });
      socket.send(JSON.stringify({ id, method, params }));
    }),
    close: () => socket.close(),
  };
}

const withoutHash = (url) => url.split("#")[0];
// Tabs this process opened, by requested URL, so a tab that redirected is still reused.
const opened = new Map();

/** Opens each URL in its own tab, reusing a tab already showing it. Focuses the first one. */
export async function openTabs(urls, { focus = true, port = APPLY_PORT } = {}) {
  const cdp = await connectCdp(port);
  try {
    const { targetInfos } = await cdp.send("Target.getTargets");
    const pages = targetInfos.filter((target) => target.type === "page");
    const ids = [];
    let reused = 0;
    for (const url of urls) {
      const known = opened.get(withoutHash(url));
      const existing = pages.find((target) => target.targetId === known) ?? pages.find((target) => withoutHash(target.url) === withoutHash(url));
      if (existing) {
        reused++;
        ids.push(existing.targetId);
        continue;
      }
      const { targetId } = await cdp.send("Target.createTarget", { url, background: ids.length > 0 || !focus });
      opened.set(withoutHash(url), targetId);
      ids.push(targetId);
    }
    if (focus && ids.length) await cdp.send("Target.activateTarget", { targetId: ids[0] });
    return { opened: urls.length - reused, reused };
  } finally {
    cdp.close();
  }
}

/** The tracker extension's report endpoint, the one loopback request the proxy lets through. */
export async function trackerAllowance(extension = trackerPaths().extension) {
  const config = await readFile(path.join(extension, "config.json"), "utf8").then(JSON.parse).catch(() => null);
  if (!config?.appUrl) return [];
  const url = new URL(config.appUrl);
  if (url.protocol !== "http:" || !["localhost", "127.0.0.1", "[::1]"].includes(url.hostname)) throw new Error("The tracker's appUrl must be a loopback http:// address.");
  return [{ origin: url.origin, method: "POST", path: "/api/tracker/submissions" }];
}

async function main() {
  const binary = process.env.DOSSIER_BROWSER_BIN;
  if (!binary) throw new Error("Set DOSSIER_BROWSER_BIN to the installed Google Chrome executable.");
  const profile = trackerPaths().chromeProfile;
  await mkdir(profile, { recursive: true, mode: 0o700 });
  // Local addresses pass for now, at the user's request (2026-11-30), e.g. to open Btalalos itself.
  const proxy = await createEgressProxy({ allow: await trackerAllowance(), allowLocal: true });
  const env = Object.fromEntries(ENVIRONMENT.filter((key) => process.env[key]).map((key) => [key, process.env[key]]));
  const child = spawn(binary, applyChromeArgs({ profile, proxyUrl: proxy.url }), { stdio: "ignore", env });
  child.once("error", (error) => { console.error(error.message); proxy.close(); process.exit(1); });
  child.once("exit", (code) => { proxy.close(); process.exit(code ?? 0); });
  for (const name of ["SIGINT", "SIGTERM"]) process.once(name, () => child.kill("SIGTERM"));
}

if (process.argv[1] && import.meta.url === pathToFileURL(path.resolve(process.argv[1])).href) {
  main().catch((error) => { console.error(error.message); process.exit(1); });
}
