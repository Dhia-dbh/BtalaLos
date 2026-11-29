# Module: browser automation (app side, `src/lib/browser`)

Last analyzed: 2026-11-21, commit bc783f4 (plus portal-tracking changes)

Fork-specific. Drives a real browser on the host for portal applications, Gmail sending and recruiter outreach. User doc: `docs/browser-automation.md`. Host side: `docs/ai/modules/application-worker.md`.

## Files

- `service.ts` — `hostBrowser(command, input, signal)` (= `workerOperation` with `kind: "browser"`), `browserConnection(profile)`, `startPortal(applicationId)`, `startMailRun({kind: application-email|reply|outreach})`, `queueBrowser(runId)`, `draftOutreach`, `prepareOutreach`, `browserJob` (job type `browser`), `approveBrowserRun(runId, revision)`, `updateBrowserAnswers`, `cancelBrowserRun`, `recoverBrowserRuns()`, `stageBrowserArtifact()`, `browserEvent()`.
- `types.ts` — `submissionModeSchema` (`review` | `automatic`), `observationSchema`, `browserActionSchema`, `RunSnapshot`, `RUN_TERMINAL` (`SUBMITTED`, `CANCELLED`, `FAILED`, `UNCERTAIN`), `incompleteFields()`.
- `ai.ts` — `browserModels()`, `browserGenerate()` (next-action decisions).
- `audit.ts` — `pageHash()`, `reviewHash()`, `markdownReport()`.
- `confirmation.ts` — `SUBMISSION_CONFIRMED`, the confirmation-text regex used by portal runs and copied in `extension/tracker/lib.js` (parity test `src/lib/tracker-extension.test.ts`).

## Tracker extension (submissions outside Btalalos)

- `extension/tracker/` — MV3 extension for Chromium and Firefox (one manifest with `service_worker` and `scripts`). `detector.js` (all frames) reports pages, submit clicks and confirmation text; `service-worker.js` keeps each tab's flow in `storage.session`, queues reports in `storage.local` and posts them with the token from `config.json`.
- `src/app/api/tracker/submissions/route.ts` — bearer `DOSSIER_TRACKER_TOKEN` (404 when unset), exempt from the session check in `src/proxy.ts`. `src/lib/tracker-submissions.ts` `recordDetectedSubmission()`: match by `linkKey()` of posting/submission/extracted application links, then a DRAFT with the same company and role; DRAFT → SENT; otherwise `createTrackedApplication(..., applied: true)`.
- `scripts/tracker/` — `install.mjs` (token, extension copy, `~/.local/bin` commands, browsers, MCP registration, agent notes), `browser.mjs` (`btalalos-browser`), `mcp.mjs` (`btalalos-mcp`, wraps `@playwright/mcp`), `firefox-addon.mjs` (temporary add-on over Firefox's remote debugging protocol). User doc: `docs/application-tracker.md`.
- `mail-filters.ts` — `matchingMailFilters()`.
- Opening tabs: host command `open-tabs {profile:"portals", urls}` (shared Chrome only) from `openPostingsInChrome` (Find jobs) and `openApplicationInChrome` (`src/lib/application-actions.ts`, application "⋯" menu: portal link, else posting link, else submitted link).
- Route: `src/app/api/browser/[action]/route.ts` (runs, report, connection, settings, models, open/connect, start, outreach-draft, outreach-send, approve, resume, cancel, answers, reconcile).
- UI: `src/components/browser/*`, `src/app/(app)/automation/page.tsx`.

## Data

`BrowserRun` (`status` string default `QUEUED`, `activeKey` unique, `revision`, `approvedHash`, `snapshot`), `BrowserEvent` (audit log).

## Portal loop rules (enforced in `browserJob`)

- Claims run QUEUED → RUNNING.
- Each iteration: `observe` → AI decides one action (`complete`, `submit`, `navigate`, `advance`, field fill, upload).
- Submit only on an observed final control, with no incomplete required fields, and in `review` mode only after approval of the current hash.
- Navigation only to links present on the observed page.
- Login forms: `observe()` reports `login {autofilled, controlIds}` for a visible password field and leaves out every field of its `<form>` (usernames never reach the AI). Before the AI step, `browserJob` runs host `login` (click the password field, then the form's one submit control) only when Chrome autofilled a single-password form, at most twice in a row (`RunSnapshot.loginAttempts`); otherwise `WAITING_FOR_INPUT` "Sign in in the Chrome window, then resume." Btalalos stores no passwords; the user imports them into Chrome's password manager. Unverified against real Chrome autofill (spike S4).
- Password/OTP fields stop the run ("Complete authentication manually").
- Field answers must cite `APPLICANT`, `FACTS`, `DOCUMENTS` or `USER ANSWERS`; unverified facts stop the run.
- Uploads only from the prepared package.
- On a changed page, approval resets (`approvedHash: null`, `revision + 1`).
