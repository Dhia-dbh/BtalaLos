# Application tracker extension

The tracker is a browser extension for Chrome and Firefox. It records applications submitted on employer portals outside Btalalos, whether you or a coding agent (Claude Code, Codex) fill in the form. It lives in the shared Chrome profile (installed there once, by hand) and is loaded automatically into the Playwright Firefox started on this computer.

## What it records

The extension notes the pages of each tab: job postings (a schema.org `JobPosting`, or a Greenhouse, Lever, Ashby, Workday, SmartRecruiters, Personio or Workable link) and the application form. After a submit button is used, it looks for confirmation text such as "Your application has been submitted" or "Thank you for applying", in English, German or French, for 10 minutes. The same text confirms submissions in Btalalos's own portal runs (`src/lib/browser/confirmation.ts`).

When the confirmation appears, Btalalos:

1. Looks for an application with the same posting link, portal link or application link. Tracking parameters such as `utm_*` and `gh_src` are ignored. If no link matches, it looks for a draft with the same company and role.
2. Moves a matching draft to **Sent** and saves the portal link. An application at a later stage is left as it is.
3. Otherwise, creates a new tracked application, marked Sent, with the role and company read from the page. Correct them on its page if needed.

Reporting the same submission again changes nothing. The toolbar popup lists the last 10 reports with links, and **Record this page as submitted** records a submission the extension missed. If Btalalos is not running, reports wait in the extension and are sent once a minute.

## Install

Run once on the host, from the repository root. Run it again after changing `extension/tracker/`.

```bash
node scripts/tracker/install.mjs --chrome /usr/bin/google-chrome-stable   # also: --app-url http://localhost:3000, --skip-browsers
docker compose up -d --no-deps app      # only when it added the token
```

Install Google Chrome first (the `google-chrome-stable` package from Google). Then, once, in the Chrome that `btalalos-browser` opens:

1. `chrome://extensions` → turn on **Developer mode** → **Load unpacked** → `~/.local/share/btalalos/tracker-extension`. Chrome keeps it in the profile and rereads the folder when the installer updates it.
2. Install **Consent-O-Matic** from the Chrome Web Store. Leave every consent category off, so it rejects all optional cookies on the sites you visit.
3. `chrome://password-manager/settings` → **Import passwords** → your passwords CSV. Chrome fills your logins when you or a portal run open a site; Btalalos never stores passwords.

The installer:

- adds `DOSSIER_TRACKER_TOKEN` to `.env` if it is missing. The app accepts reports on `/api/tracker/submissions` only with this token. Without it, the endpoint answers 404.
- copies the extension to `~/.local/share/btalalos/tracker-extension/`, with `config.json` (the app address and token). Files are overwritten in place, so a running Chrome keeps the extension.
- installs `btalalos-browser` (with the `--chrome` executable built in), `btalalos-mcp` and `claude-personal` in `~/.local/bin`.
- installs Playwright Firefox for the launcher and for Playwright MCP.
- registers the MCP servers `playwright` (the shared Chrome) and `playwright-firefox` for `claude-personal` and Codex. An existing server with the same name is left unchanged.
- adds a short note to `~/.claude-personal/CLAUDE.md` and `~/.codex/AGENTS.md` that tells agents to use those browsers, and replaces the note of earlier versions.

## Browsers with the extension

| Command | Browser | Profile |
| --- | --- | --- |
| `btalalos-browser [url]` | The shared Google Chrome, CDP on `http://127.0.0.1:9333` | `~/.local/share/btalalos/chrome-apply` |
| `btalalos-browser --firefox [url]` | Playwright Firefox | `~/.local/share/btalalos/firefox-browser` |
| MCP `playwright` | Attaches to the shared Chrome | `~/.local/share/btalalos/chrome-apply` |
| MCP `playwright-firefox` | Firefox started by Playwright MCP | `~/.local/share/btalalos/mcp-firefox` |

The shared Chrome is one profile for your own browsing, agents and Btalalos's portal runs, so a login you make by hand is there when automation opens the site. Cookies, local storage and IndexedDB persist in the profile. `btalalos-browser` starts it (or reuses it) as the systemd user unit `btalalos-chrome` and returns; Chrome runs until you close its window, and a restart of the worker or host companion leaves it open. Scripts attach with `connect_over_cdp("http://127.0.0.1:9333")`. Playwright MCP never starts Chrome itself: run `btalalos-browser` first. It takes over the first open tab, so agents open a new tab (`browser_tabs`, action `new`) before navigating; `browser_close` only disconnects and leaves Chrome and its tabs open. Do not close the user's windows from a script.

Chrome starts without automation flags, with `--password-store=gnome-libsecret` so cookies and saved passwords use the GNOME keyring whoever starts it, and with Btalalos's checking proxy, which refuses private network destinations. The proxy lets exactly one loopback request through: the extension's `POST` to `/api/tracker/submissions` at the `appUrl` in `config.json`. Links to Btalalos itself (the popup's application links) open in your everyday browser instead. Only one browser can use port 9333: close a Chromium started earlier by an older `btalalos-browser` first. `--headless` works with `--firefox` only.

How the extension is loaded:

- **Chrome:** branded Google Chrome ignores `--load-extension`, so the extension is installed once with **Load unpacked** (above) and stays in the profile.
- **Firefox:** Playwright's Firefox does not load unsigned add-ons from a profile. The browser starts its remote debugging server on a free local port, and the launcher or `btalalos-mcp` installs the extension there as a temporary add-on (`scripts/tracker/firefox-addon.mjs`). `btalalos-mcp` installs it again whenever Playwright MCP starts a new Firefox. Firefox opens that port before it can answer, so the installation is retried for up to a minute. A page loaded in those first seconds may not be tracked.

A browser launched directly with Playwright, without these commands, has no tracker and none of your logins. Portal runs record their submissions themselves; they run in the same shared Chrome.

## Privacy

The extension sends a report only after a confirmed or manual submission. The report contains the links of that tab's application flow, the confirmation page link, the job title, company and role, and up to 500 characters of the confirmation text. It is sent only to the Btalalos address in `config.json`.

## Tests

```bash
node --test scripts/tracker/install.test.mjs
docker/bin/yarn vitest run src/lib/tracker-extension.test.ts src/lib/tracker-submissions.db.test.ts src/app/api/tracker
```
