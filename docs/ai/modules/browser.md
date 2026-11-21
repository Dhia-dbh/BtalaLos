# Module: browser automation (app side, `src/lib/browser`)

Last analyzed: 2026-11-21, commit 5b5658e (plus uncommitted working-tree changes)

Fork-specific. Drives a real browser on the host for portal applications, Gmail sending and recruiter outreach. User doc: `docs/browser-automation.md`. Host side: `docs/ai/modules/application-worker.md`.

## Files

- `service.ts` — `hostBrowser(command, input, signal)` (= `workerOperation` with `kind: "browser"`), `browserConnection(profile)`, `startPortal(applicationId)`, `startMailRun({kind: application-email|reply|outreach})`, `queueBrowser(runId)`, `draftOutreach`, `prepareOutreach`, `browserJob` (job type `browser`), `approveBrowserRun(runId, revision)`, `updateBrowserAnswers`, `cancelBrowserRun`, `recoverBrowserRuns()`, `stageBrowserArtifact()`, `browserEvent()`.
- `types.ts` — `submissionModeSchema` (`review` | `automatic`), `observationSchema`, `browserActionSchema`, `RunSnapshot`, `RUN_TERMINAL` (`SUBMITTED`, `CANCELLED`, `FAILED`, `UNCERTAIN`), `incompleteFields()`.
- `ai.ts` — `browserModels()`, `browserGenerate()` (next-action decisions).
- `audit.ts` — `pageHash()`, `reviewHash()`, `markdownReport()`.
- `mail-filters.ts` — `matchingMailFilters()`.
- Route: `src/app/api/browser/[action]/route.ts` (runs, report, connection, settings, models, open/connect, start, outreach-draft, outreach-send, approve, resume, cancel, answers, reconcile).
- UI: `src/components/browser/*`, `src/app/(app)/automation/page.tsx`.

## Data

`BrowserRun` (`status` string default `QUEUED`, `activeKey` unique, `revision`, `approvedHash`, `snapshot`), `BrowserEvent` (audit log).

## Portal loop rules (enforced in `browserJob`)

- Claims run QUEUED → RUNNING.
- Each iteration: `observe` → AI decides one action (`complete`, `submit`, `navigate`, `advance`, field fill, upload).
- Submit only on an observed final control, with no incomplete required fields, and in `review` mode only after approval of the current hash.
- Navigation only to links present on the observed page.
- Password/OTP fields stop the run ("Complete authentication manually").
- Field answers must cite `APPLICANT`, `FACTS`, `DOCUMENTS` or `USER ANSWERS`; unverified facts stop the run.
- Uploads only from the prepared package.
- On a changed page, approval resets (`approvedHash: null`, `revision + 1`).
