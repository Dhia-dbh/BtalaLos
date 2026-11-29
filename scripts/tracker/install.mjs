// yarn tracker:install [--chrome /usr/bin/google-chrome-stable] [--app-url http://localhost:3000] [--skip-browsers]
// Sets up the application tracker on this computer, idempotently:
// token in .env, extension copy with its config, ~/.local/bin commands,
// Playwright Firefox, MCP servers for claude-personal and Codex, and a note
// for agents. Rerun it after changing extension/tracker.
import { spawnSync } from "node:child_process";
import { randomBytes } from "node:crypto";
import { existsSync } from "node:fs";
import { access, appendFile, chmod, cp, mkdir, readFile, rm, symlink, writeFile } from "node:fs/promises";
import { constants } from "node:fs";
import path from "node:path";
import { pathToFileURL } from "node:url";

import { MCP_PACKAGE, REPO, trackerPaths } from "./paths.mjs";

const MARKER = "<!-- btalalos-tracker -->";
const NOTE = `${MARKER}
## Browsers

Open web pages in the shared Chrome: run \`btalalos-browser [url]\` to start it, then use the Playwright MCP server \`playwright\` or attach to \`http://127.0.0.1:9333\` over CDP. Its profile keeps the user's logins, and it has the Btalalos tracker extension, which records submitted job applications. Use \`playwright-firefox\` or \`btalalos-browser --firefox\` for Firefox. The MCP server takes over the first open tab: before navigating, open a new tab with \`browser_tabs\` (action \`new\`) and work only in tabs you opened, because the user may be filling in a form in theirs. \`browser_close\` only disconnects. Do not launch Playwright browsers directly: they start without the extension and the logins.
`;
const OLD_NOTE = new RegExp(`${MARKER}\\n## Browsers\\n\\n[^\\n]*\\n`);

export function run(command, args, options = {}) {
  const result = spawnSync(command, args, { encoding: "utf8", ...options });
  if (result.error) throw result.error;
  return { code: result.status ?? 1, stdout: result.stdout ?? "", stderr: result.stderr ?? "" };
}

async function trackerToken(envFile) {
  if (!existsSync(envFile)) throw new Error(`${envFile} does not exist. Create it from .env.example first.`);
  const current = /^DOSSIER_TRACKER_TOKEN=(\S+)\s*$/m.exec(await readFile(envFile, "utf8"))?.[1];
  if (current) return { token: current, added: false };
  const token = randomBytes(32).toString("hex");
  const text = await readFile(envFile, "utf8");
  await appendFile(envFile, `${text.endsWith("\n") || !text ? "" : "\n"}DOSSIER_TRACKER_TOKEN=${token}\n`);
  return { token, added: true };
}

async function command(file, script) {
  await rm(file, { force: true });
  await writeFile(file, script, { mode: 0o755 });
  await chmod(file, 0o755);
}

export async function install({ home, repo = REPO, appUrl = "http://localhost:3000", chrome, node = process.execPath, skipBrowsers = false, exec = run } = {}) {
  const paths = trackerPaths(home);
  const report = [];
  const bin = path.dirname(node);
  const env = { ...process.env, HOME: home, PATH: `${bin}${path.delimiter}${process.env.PATH ?? ""}` };

  const { token, added } = await trackerToken(path.join(repo, ".env"));
  report.push(added ? "Added DOSSIER_TRACKER_TOKEN to .env." : "Kept the DOSSIER_TRACKER_TOKEN in .env.");

  if (chrome) await access(chrome, constants.X_OK);
  // Overwritten in place: Chrome rereads an unpacked extension from this folder.
  await mkdir(path.dirname(paths.extension), { recursive: true });
  await cp(path.join(repo, "extension/tracker"), paths.extension, { recursive: true, force: true });
  await writeFile(path.join(paths.extension, "config.json"), JSON.stringify({ appUrl: appUrl.replace(/\/+$/, ""), token }), { mode: 0o600 });
  report.push(`Installed the extension in ${paths.extension} (reports to ${appUrl}).`);

  await mkdir(paths.bin, { recursive: true });
  const mcp = path.join(paths.bin, "btalalos-mcp");
  const chromeLine = chrome ? `DOSSIER_BROWSER_BIN="${chrome}" ` : "";
  await command(path.join(paths.bin, "btalalos-browser"), `#!/bin/sh\n${chromeLine}exec "${node}" "${path.join(repo, "scripts/tracker/browser.mjs")}" "$@"\n`);
  await command(mcp, `#!/bin/sh\nexec "${node}" "${path.join(repo, "scripts/tracker/mcp.mjs")}" "$@"\n`);
  await rm(path.join(paths.bin, "claude-personal"), { force: true });
  await symlink(path.join(repo, "scripts/claude-personal"), path.join(paths.bin, "claude-personal"));
  report.push(`Installed btalalos-browser, btalalos-mcp and claude-personal in ${paths.bin}.`);

  if (!skipBrowsers) {
    for (const [what, args] of [
      ["the launcher's Firefox", [path.join(repo, "node_modules/playwright-core/cli.js"), "install", "firefox"]],
      ["Playwright MCP's Firefox", [path.join(bin, "npx"), "-y", MCP_PACKAGE, "install-browser", "firefox"]],
    ]) {
      const result = exec(node, args, { env, stdio: "inherit" });
      if (result.code !== 0) throw new Error(`Installing ${what} failed.`);
    }
    report.push("Installed Playwright Firefox.");
  }

  const claude = { file: path.join(repo, "scripts/claude-personal"), env };
  const codex = { file: path.join(bin, "codex"), env };
  for (const [name, browser] of [["playwright", "chromium"], ["playwright-firefox", "firefox"]]) {
    if (exec(claude.file, ["mcp", "get", name], { env: claude.env }).code === 0) report.push(`claude-personal already has an MCP server named ${name}; left unchanged.`);
    else if (exec(claude.file, ["mcp", "add", "--scope", "user", name, "--", mcp, "--browser", browser], { env: claude.env }).code === 0) report.push(`Added the ${name} MCP server to claude-personal.`);
    else throw new Error(`claude-personal mcp add ${name} failed.`);
    if (!existsSync(codex.file)) report.push(`Codex was not found next to Node (${codex.file}); add ${name} to Codex by hand.`);
    else if (exec(codex.file, ["mcp", "get", name], { env: codex.env }).code === 0) report.push(`Codex already has an MCP server named ${name}; left unchanged.`);
    else if (exec(codex.file, ["mcp", "add", name, "--", mcp, "--browser", browser], { env: codex.env }).code === 0) report.push(`Added the ${name} MCP server to Codex.`);
    else throw new Error(`codex mcp add ${name} failed.`);
  }

  for (const file of [path.join(home, ".claude-personal/CLAUDE.md"), path.join(home, ".codex/AGENTS.md")]) {
    const text = existsSync(file) ? await readFile(file, "utf8") : "";
    if (text.includes(NOTE)) continue;
    if (OLD_NOTE.test(text)) {
      await writeFile(file, text.replace(OLD_NOTE, NOTE));
      report.push(`Updated the browser note in ${file}.`);
      continue;
    }
    await mkdir(path.dirname(file), { recursive: true });
    await appendFile(file, `${text && !text.endsWith("\n") ? "\n" : ""}${text ? "\n" : ""}${NOTE}`);
    report.push(`Added the browser note to ${file}.`);
  }

  const workerEnv = path.join(home, ".config/dossier-application-worker.env");
  if (existsSync(workerEnv)) {
    const text = await readFile(workerEnv, "utf8");
    const pathLine = /^PATH="?([^"\n]*)"?$/m.exec(text)?.[1] ?? "";
    if (!/^DOSSIER_CLAUDE_BIN=/m.test(text) && !pathLine.split(":").includes(paths.bin)) {
      report.push(`The preparation worker now runs claude-personal, which its PATH in ${workerEnv} cannot find. Add DOSSIER_CLAUDE_BIN=${path.join(paths.bin, "claude-personal")} there and restart dossier-application-worker.service if you use Claude Code for preparation.`);
    }
  }
  if (added) report.push("Recreate the app container so it reads the token: docker compose up -d --no-deps app");
  report.push(chrome
    ? `btalalos-browser starts ${chrome} with the profile ${paths.chromeProfile}. Once, in that Chrome: chrome://extensions → Developer mode → Load unpacked → ${paths.extension}; install Consent-O-Matic from the Chrome Web Store and check that every consent category is off (reject); import your passwords CSV in chrome://password-manager/settings.`
    : "Rerun with --chrome /usr/bin/google-chrome-stable (your Chrome executable) so btalalos-browser can start the shared Chrome.");
  return report;
}

if (process.argv[1] && import.meta.url === pathToFileURL(path.resolve(process.argv[1])).href) {
  const args = process.argv.slice(2);
  const urlFlag = args.indexOf("--app-url");
  try {
    const chromeFlag = args.indexOf("--chrome");
    const report = await install({
      home: process.env.HOME,
      appUrl: urlFlag >= 0 ? args[urlFlag + 1] : undefined,
      chrome: chromeFlag >= 0 ? args[chromeFlag + 1] : undefined,
      skipBrowsers: args.includes("--skip-browsers"),
    });
    for (const line of report) console.log(`- ${line}`);
  } catch (error) {
    console.error(`[tracker-install] ${error.message}`);
    process.exitCode = 1;
  }
}
