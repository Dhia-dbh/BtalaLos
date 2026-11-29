import { homedir } from "node:os";
import path from "node:path";
import { fileURLToPath } from "node:url";

export const REPO = path.resolve(path.dirname(fileURLToPath(import.meta.url)), "../..");
export const MCP_PACKAGE = "@playwright/mcp@0.0.86";

/** Where the installed tracker and its browser profiles live for `home`. */
export function trackerPaths(home = homedir()) {
  const data = path.join(home, ".local/share/btalalos");
  return {
    bin: path.join(home, ".local/bin"),
    extension: path.join(data, "tracker-extension"),
    // The shared Chrome profile (scripts/browser/chrome.mjs): manual browsing, agents and portal runs.
    chromeProfile: path.join(data, "chrome-apply"),
    firefoxProfile: path.join(data, "firefox-browser"),
    mcpProfile: (browser) => path.join(data, `mcp-${browser}`),
  };
}
