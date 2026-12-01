# Module: application preparation (app side)

Last analyzed: 2026-11-21, commit bc783f4 (plus portal-tracking changes)

Fork-specific. Builds tailored documents (native or LaTeX), merged PDF packages, exports and email drafts by driving the worker. User docs: `docs/application-preparation.md`, `docs/container-worker.md`, `docs/preparation-document-exports.md`.

## Key files

- `src/lib/preparation/service.ts` — `queuePreparation(applicationId, kind, instructions, cli)` with kinds `prepare` | `bundle` | `email`; `prepareApplicationJob` (job type `prepare-application`); `runPreparation()`; `latestPackage()`; `recoverPreparations()`; `preparationTools()` (a run's `step`, `operation`, `generate`, `artifact`, `pdfArtifact`, shared with the follow-up letter).
- `src/lib/preparation/followup.ts` — the LaTeX follow-up letter (company contacts): `queueFollowupLetter(applicationId, {instructions, baseRef})` creates a `PreparationRun` of kind `followup-letter`; job `followup-letter` (`followupLetterJob`); `followupLetterView()` (versions, last run, base, branches). See "Follow-up letter" below.
- `src/lib/preparation/followup-template.ts` (shared) — rules `PHD`, `TUNISIA`, `REMOTE`, `EU_ONSITE` (checked in that order), `followupRule()`/`followupTemplate()`, `followupTemplatesSchema`, `DEFAULT_FOLLOWUP_TEMPLATES` (`base/phd`, `base/jobs-tn`, `base/jobs`, `base/jobs-eu`, each with `BenHamouda_Dhia-Motivation_letter.tex`). Country from the last comma part of `Application.location` or the linked `Posting.place` (`countryCodeFor`, `EU_EEA` in `job-search/countries.ts`); work mode from `Posting.workMode`, else `Application.mode` only when it is exactly "Remote", "Hybrid" or "On-site".
- `src/lib/preparation/worker.ts` — `workerOperation(key, input, signal)`: operation id = sha256(`key:JSON(input)`), POST then poll GET `/operations/:id` every 500 ms, DELETE on abort, 920 s timeout. Errors become `AiError("provider", …)`. `checksum()` = sha256 hex.
- `src/lib/preparation/types.ts` — zod: `projectSchema` (LaTeX project config), `bundleSchema`/`bundleItemSchema` (roles `cv`, `letter`, `supporting`), `analysisSchema`, `replacementsSchema`, `draftSchema`, `cliOptionsSchema`, `documentModeSchema` (`NATIVE` | `LATEX`).
- `src/lib/preparation/data.ts` — `loadProject()`, `loadDocumentMode()`, `preparationLibrary()`.
- `src/lib/preparation/storage.ts` — files under `DOSSIER_DATA_DIR/preparation`; `storedPath()` only accepts `^[a-f0-9-]+\.(pdf|json|txt)$`; `verifiedBytes()` checks checksum.
- `src/lib/preparation/exports.ts` — `exportOptions`, `previewExports`, `writeExports`, `revealExports` (worker `export-files` / `reveal`).
- `src/lib/preparation/archive.ts` — `buildArchive`, `readArchive`, `restoreArchiveFiles`: artifact files inside exports/backups.
- `src/lib/preparation/requirements.ts` — `assessRequirements()`.
- `src/lib/preparation/application-route.ts` — `applicationLinks()`, `verifyApplicationRoute()` (submission destination checks).
- `src/lib/preparation/cv-headings.ts` — `changedCvHeading()`: CV section headings must stay unchanged.
- `src/app/api/preparation/[action]/route.ts` — single route handler dispatching ~30 actions (library, upload, config, directories, repository, capabilities, profile, create, prepare/bundle/compose, retry, cancel, reveal, email, form-answers, rewrite-answer, match, overview, metadata, export-*). Tracking additions: `submission`, `draft-answers` (LaTeX applications use the project CLI through `cliProvider()`, native ones the configured provider), `save-to-library`, `write-documents` (starts `add-documents`). The `application` GET also returns `submission`, `answerLibrary`, `_count.documents` and `writingDocuments`. Form answers are allowed for every application type.
- UI: `src/components/preparation/*` (`overview.tsx`, `project-settings.tsx`, `new-latex.tsx`, `latex-application.tsx`, `generation-progress.tsx`, `company-contacts.tsx`, …), `src/app/(app)/new/latex/page.tsx`, `src/app/(app)/preparation/page.tsx`.
- Generation telemetry: `src/lib/generation-telemetry.ts` (`GenerationTrace` rows), `src/lib/generation-progress.ts`.

## Data

`ApplicationProfile` (bundle definition, versioned), `SupportingDocument` + `SupportingDocumentVersion`, `PreparationRun` (`status` string, `activeKey` unique, `snapshot` JSON, `steps` JSON), `ApplicationArtifact` (unique `applicationId, role, version`).

## Run flow (`runPreparation`)

Steps are named and recorded in `PreparationRun.steps` with attempts. LaTeX path: read selected context PDFs (≤500,000 chars) → analyze posting → match requirements → create Git worktree → per document `generate` → `apply` → `compile` (up to two shortening rounds) → validate page limits → compare letter with template → commit → PDF artifacts → merge → export folder → draft email. Ends `READY`, or `FAILED`/`CANCELLED`.

## Follow-up letter (`runFollowupLetter`)

Setting `followupTemplates` (Settings → LaTeX project → Base branches; also the base of preparation) maps each rule to `{baseRef, letterPath}`. The base is the first version's (artifact manifest), else the rule's, else the branch the user picked (must be a configured one); with none, `queueFollowupLetter` refuses with "Pick the branch this letter starts from.". Steps: worker `worktree` with `followup: true` (branch `dossier-<id>-followup` from `baseRef`, or the existing branch for a refinement; returns the letter) → generate (prompt `LATEX_DOCUMENT_RULES` + FOLLOW-UP LETTER block, brief, posting, facts, `latexLetterPrompt`, user instructions) → `apply` → `compile` (PDF kept in memory, up to two shortening rounds) → page limit (JOB 1, PhD `phdLetterPageLimit`) → `commit` "Follow-up letter vN" → one `followup-letter` artifact (manifest `commit`, `branch`, `baseRef`, `letterPath`, `instructions`, `text`). The worktree is removed (`remove-worktree`) before the outcome is recorded, also after failures; the package, the `dossier-<id>` branch and `master` are untouched. The panel's Retry refuses this kind.

## Edge cases and gotchas

- Only one active run per application (`activeKey` unique; P2002 → "already has an active preparation").
- Any app restart marks all active runs `FAILED` (`recoverPreparations`). Retry is explicit.
- `queuePreparation` resolves the base branch with `followupTemplate(application, followupTemplates)`: `Application.baseRule` (chosen in New LaTeX application, preselected from a Find jobs posting by `postingRule`), else PhD by type, else location/work mode. With none it refuses. The branch goes to worker `inspect` (editable and read-only context files via `git show` of that commit) and is kept as `snapshot.baseRef` for the `worktree` staleness check.
- `worker.ts` reads `process.env.DOSSIER_WORKER_URL/TOKEN` directly, not the validated `env`.
- `bundle`/`email` kinds require a previous complete package (`manifest.cv` and `manifest.letter`).
- Page limits: JOB → `{cv: 0, letter: 1}`; PHD → settings `phdCvPageLimit`, `phdLetterPageLimit`. Meaning of `cv: 0` is unverified (likely "no limit").
- Worker PDF and merged PDF checksums are verified; mismatch throws.
- Tests: `src/lib/preparation/service.db.test.ts`, `followup.db.test.ts` (both need `git`, `latexmk`, Poppler; the worker fixture agent appends " Written for this employer." to follow-up letters), `followup-template.test.ts`, `src/app/api/preparation/[action]/route*.test.ts`.
