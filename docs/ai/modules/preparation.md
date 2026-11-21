# Module: application preparation (app side)

Last analyzed: 2026-11-21, commit 5b5658e (plus uncommitted working-tree changes)

Fork-specific. Builds tailored documents (native or LaTeX), merged PDF packages, exports and email drafts by driving the worker. User docs: `docs/application-preparation.md`, `docs/container-worker.md`, `docs/preparation-document-exports.md`.

## Key files

- `src/lib/preparation/service.ts` — `queuePreparation(applicationId, kind, instructions, cli)` with kinds `prepare` | `bundle` | `email`; `prepareApplicationJob` (job type `prepare-application`); `runPreparation()`; `latestPackage()`; `recoverPreparations()`.
- `src/lib/preparation/worker.ts` — `workerOperation(key, input, signal)`: operation id = sha256(`key:JSON(input)`), POST then poll GET `/operations/:id` every 500 ms, DELETE on abort, 920 s timeout. Errors become `AiError("provider", …)`. `checksum()` = sha256 hex.
- `src/lib/preparation/types.ts` — zod: `projectSchema` (LaTeX project config), `bundleSchema`/`bundleItemSchema` (roles `cv`, `letter`, `supporting`), `analysisSchema`, `replacementsSchema`, `draftSchema`, `cliOptionsSchema`, `documentModeSchema` (`NATIVE` | `LATEX`).
- `src/lib/preparation/data.ts` — `loadProject()`, `loadDocumentMode()`, `preparationLibrary()`.
- `src/lib/preparation/storage.ts` — files under `DOSSIER_DATA_DIR/preparation`; `storedPath()` only accepts `^[a-f0-9-]+\.(pdf|json|txt)$`; `verifiedBytes()` checks checksum.
- `src/lib/preparation/exports.ts` — `exportOptions`, `previewExports`, `writeExports`, `revealExports` (worker `export-files` / `reveal`).
- `src/lib/preparation/archive.ts` — `buildArchive`, `readArchive`, `restoreArchiveFiles`: artifact files inside exports/backups.
- `src/lib/preparation/requirements.ts` — `assessRequirements()`.
- `src/lib/preparation/application-route.ts` — `applicationLinks()`, `verifyApplicationRoute()` (submission destination checks).
- `src/lib/preparation/cv-headings.ts` — `changedCvHeading()`: CV section headings must stay unchanged.
- `src/app/api/preparation/[action]/route.ts` — single route handler dispatching ~30 actions (library, upload, config, directories, repository, capabilities, profile, create, prepare/bundle/compose, retry, cancel, reveal, email, form-answers, rewrite-answer, match, overview, metadata, export-*).
- UI: `src/components/preparation/*` (`overview.tsx`, `project-settings.tsx`, `new-latex.tsx`, `latex-application.tsx`, `generation-progress.tsx`, `recruiter-followup.tsx`, …), `src/app/(app)/new/latex/page.tsx`, `src/app/(app)/preparation/page.tsx`.
- Generation telemetry: `src/lib/generation-telemetry.ts` (`GenerationTrace` rows), `src/lib/generation-progress.ts`.

## Data

`ApplicationProfile` (bundle definition, versioned), `SupportingDocument` + `SupportingDocumentVersion`, `PreparationRun` (`status` string, `activeKey` unique, `snapshot` JSON, `steps` JSON), `ApplicationArtifact` (unique `applicationId, role, version`).

## Run flow (`runPreparation`)

Steps are named and recorded in `PreparationRun.steps` with attempts. LaTeX path: read selected context PDFs (≤500,000 chars) → analyze posting → match requirements → create Git worktree → per document `generate` → `apply` → `compile` (up to two shortening rounds) → validate page limits → compare letter with template → commit → PDF artifacts → merge → export folder → draft email. Ends `READY`, or `FAILED`/`CANCELLED`.

## Edge cases and gotchas

- Only one active run per application (`activeKey` unique; P2002 → "already has an active preparation").
- Any app restart marks all active runs `FAILED` (`recoverPreparations`). Retry is explicit.
- `queuePreparation` hardcodes `baseRef: "master"` for worker `inspect`.
- `worker.ts` reads `process.env.DOSSIER_WORKER_URL/TOKEN` directly, not the validated `env`.
- `bundle`/`email` kinds require a previous complete package (`manifest.cv` and `manifest.letter`).
- Page limits: JOB → `{cv: 0, letter: 1}`; PHD → settings `phdCvPageLimit`, `phdLetterPageLimit`. Meaning of `cv: 0` is unverified (likely "no limit").
- Worker PDF and merged PDF checksums are verified; mismatch throws.
- Tests: `src/lib/preparation/service.db.test.ts`, `src/app/api/preparation/[action]/route*.test.ts`.
