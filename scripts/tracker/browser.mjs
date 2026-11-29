// btalalos-browser [--firefox [--headless]] [url]: opens the shared Chrome
// (scripts/browser/chrome.mjs) with CDP on 127.0.0.1:9333, so scripts and
// agents attach with connect_over_cdp, or a Playwright Firefox with the
// tracker add-on. Chrome keeps running after this command exits.
import { createRequire } from "node:module";
import { existsSync } from "node:fs";

import { APPLY_ENDPOINT, ensureApplyChrome, openTabs } from "../browser/chrome.mjs";
import { debuggerLaunch, freePort, installWhenReady } from "./firefox-addon.mjs";
import { REPO, trackerPaths } from "./paths.mjs";

const paths = trackerPaths();
const args = process.argv.slice(2);
const useFirefox = args.includes("--firefox");
const headless = args.includes("--headless");
const url = args.find((arg) => !arg.startsWith("--"));

if (!existsSync(`${paths.extension}/config.json`)) {
  console.error("The tracker extension is not installed. Run yarn tracker:install in the Btalalos repository.");
  process.exit(1);
}

if (useFirefox) {
  const { firefox } = createRequire(`${REPO}/package.json`)("playwright-core");
  const port = await freePort();
  const context = await firefox.launchPersistentContext(paths.firefoxProfile, { headless, viewport: null, ...debuggerLaunch(port) });
  await installWhenReady(port, paths.extension, { timeoutMs: 30_000 });
  const page = context.pages()[0] ?? await context.newPage();
  if (url) await page.goto(url);
  console.log("Tracker browser ready (Firefox). Close the window to stop.");
  context.once("close", () => process.exit(0));
  for (const signal of ["SIGINT", "SIGTERM"]) process.once(signal, () => { void context.close(); });
} else {
  if (headless) {
    console.error("The shared Chrome is always visible. Use --firefox --headless for a headless browser.");
    process.exit(2);
  }
  try {
    await ensureApplyChrome({ binary: process.env.DOSSIER_BROWSER_BIN });
    if (url) await openTabs([url]);
    console.log(`Chrome ready, CDP ${APPLY_ENDPOINT}. It keeps running until you close its window.`);
  } catch (error) {
    console.error(error.message);
    process.exit(1);
  }
}
