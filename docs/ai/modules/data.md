# Module: data model, settings, export/import, backups

Last analyzed: 2026-11-21, commit bc783f4 (plus portal-tracking changes)

## Prisma

- Schema: `prisma/schema.prisma` (~1070 lines). Client generated to `src/generated/prisma` (git-ignored); import enums from `@/generated/prisma/enums`.
- Config: `prisma7.config.ts` (seed `tsx prisma/seed.ts`, `DATABASE_URL` via dotenv).
- Client: `src/lib/prisma.ts` — lazy `prisma` proxy with `PrismaPg` adapter, so `next build` needs no secrets.
- Migrations: `prisma/migrations/` (44 dirs). Newest: `20261129180600_company_research` (company research and contacts; moves and drops `RecruiterFollowup`), `20261129180000_posting_sources` (new `PostingSource` values), then `20261129172000_posting_work_mode` (enums `WorkMode`, `EmploymentType`; `workMode`, `employmentType`, `deadline` on `Posting` and `AgentCandidate` replace `remote`, which became REMOTE when true; kept searches' JSON rewritten the same way), before it `20261129151029_posting_opened` (`Posting.openedAt`).
- Seed: `prisma/seed.ts`, `prisma/seed/{built-ins,demo}.ts`, `prototype-sample.json`; flags `--demo`, `--reset`. Runs on every container start.

## Core models

Profile: `ProfileField` (key-value), `Skill`, `Language`, `Experience`, `Project`, `Education`, `Publication`, `Reference`, `Fact`. Documents: `Theme`, `Document` (`RESUME`, `COVER_LETTER`, `EMAIL`; JSON `units`), `DocumentVersion`, `ChatMessage`, `Note`. Applications: `Application` (status `DRAFT…DECLINED`, `origin` `MANUAL|AGENT`, `documentMode` `NATIVE|LATEX`, `applicationType`, `awaitingReview`, `formAnswers` JSON, `submission` JSON validated by `submissionSchema` in `src/lib/application-tracking.ts`), `StatusEvent`. Fork: `ApplicationProfile`, `SupportingDocument(Version)`, `PreparationRun`, `ApplicationArtifact`, `CompanyResearch`, `CompanyContact`, `BrowserRun`, `BrowserEvent`, `GenerationTrace`. Search: `Posting`, `PostingSearch`, `PostingScore`, `AgentCandidate`, `Startup`, `StartupBlock`. Other: `Setting`, `Job`, `GoogleAccount`, `EmailMessage`, `LoginThrottle`, `ClaudePaste`.

## Conventions (from schema header and DEVELOPMENT.md)

- `ProfileField` and `Setting` are key-value text tables; typed mapping in `src/lib/profile.ts` and `src/lib/settings.ts` (`settingsSchema`, `settingsFromRows`). New settings need no migration.
- User-entered text fields are non-null, default `""`.
- `sort` orders list entries.
- JSON columns are validated by zod in `src/lib/application-data.ts`.
- Change status only via `setStatus`/`undoStatus` (`src/lib/status-actions.ts`) or client `changeStatus()` (`src/components/change-status.ts`).

## Settings

`src/lib/settings.ts` (schema, defaults, options), `src/lib/settings-data.ts` (`loadSettings()`, `saveSettings(changes, tx?)`). UI: `src/app/(app)/settings/*`. `answerLibrary` (standard form answers, `answerLibrarySchema`, max 200) is edited in Settings → Application answers (`answer-library-section.tsx`, action `saveAnswerLibrary`). `followupTemplates` (`followupTemplatesSchema`, one `{rule, baseRef, letterPath}` per rule) is edited in Settings → LaTeX project → Follow-up letters (`followup-templates-settings.tsx`, action `saveFollowupTemplates`). `CompanyResearch.followupLetter` holds a native follow-up letter's units; a LaTeX one is an `ApplicationArtifact` with role `followup-letter`.

## Export / import / backups

- `src/lib/data-export.ts` — `buildExport()`, `exportSchema`, `EXPORT_FORMAT` `"dossier-export"`, `EXPORT_SCHEMA_VERSION` 13 (accepts 1–13; 12 added `submission`, 13 posting `workMode`/`employmentType`/`deadline`/`openedAt`: older postings and candidates map `remote` through `withWorkMode`, older searches through `upgradeFoundPosting` in `data-import.ts`). Bumping also needs the `schemaVersion` literal list in `exportSchema`, `SECRET_SETTINGS` and `INSTALL_SETTINGS` excluded from exports.
- `src/lib/data-import.ts` — `parseExport()`, `importExport()`: replaces all data in one transaction after a `before-import` backup.
- `src/lib/preparation/archive.ts` — preparation artifact files inside the archive.
- `src/lib/backups.ts`, `src/lib/backup-schedule.ts` — `DOSSIER_DATA_DIR/backups`, nightly 03:00, retention `DOSSIER_BACKUP_RETENTION_DAYS` (14).
- Routes: `src/app/api/export/route.ts`, `src/app/api/import/route.ts`, `src/app/api/downloads/[id]`, `src/app/api/artifacts/[id]`.
- `IMPORT_MAX_BYTES` = 200 MB (`src/lib/import-limits.ts`); `experimental.proxyClientMaxBodySize` = `"280mb"` (`next.config.ts`). `DEVELOPMENT.md` still says 10 MB (outdated).

## Gotchas

- Adding a model or JSON field that should survive export requires updating `data-export.ts`, `data-import.ts` and usually bumping `EXPORT_SCHEMA_VERSION`.
- `DOSSIER_DATA_DIR` is `/app/data` in dev (`./data`, git-ignored).
