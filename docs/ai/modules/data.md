# Module: data model, settings, export/import, backups

Last analyzed: 2026-11-21, commit 5b5658e (plus uncommitted working-tree changes)

## Prisma

- Schema: `prisma/schema.prisma` (~1070 lines). Client generated to `src/generated/prisma` (git-ignored); import enums from `@/generated/prisma/enums`.
- Config: `prisma7.config.ts` (seed `tsx prisma/seed.ts`, `DATABASE_URL` via dotenv).
- Client: `src/lib/prisma.ts` — lazy `prisma` proxy with `PrismaPg` adapter, so `next build` needs no secrets.
- Migrations: `prisma/migrations/` (39 dirs). Newest two are untracked in the working tree: `20261113130000_search_coverage`, `20261113131500_recruiter_followup`.
- Seed: `prisma/seed.ts`, `prisma/seed/{built-ins,demo}.ts`, `prototype-sample.json`; flags `--demo`, `--reset`. Runs on every container start.

## Core models

Profile: `ProfileField` (key-value), `Skill`, `Language`, `Experience`, `Project`, `Education`, `Publication`, `Reference`, `Fact`. Documents: `Theme`, `Document` (`RESUME`, `COVER_LETTER`, `EMAIL`; JSON `units`), `DocumentVersion`, `ChatMessage`, `Note`. Applications: `Application` (status `DRAFT…DECLINED`, `origin` `MANUAL|AGENT`, `documentMode` `NATIVE|LATEX`, `applicationType`, `awaitingReview`), `StatusEvent`. Fork: `ApplicationProfile`, `SupportingDocument(Version)`, `PreparationRun`, `ApplicationArtifact`, `RecruiterFollowup`, `BrowserRun`, `BrowserEvent`, `GenerationTrace`. Search: `Posting`, `PostingSearch`, `PostingScore`, `AgentCandidate`, `Startup`, `StartupBlock`. Other: `Setting`, `Job`, `GoogleAccount`, `EmailMessage`, `LoginThrottle`, `ClaudePaste`.

## Conventions (from schema header and DEVELOPMENT.md)

- `ProfileField` and `Setting` are key-value text tables; typed mapping in `src/lib/profile.ts` and `src/lib/settings.ts` (`settingsSchema`, `settingsFromRows`). New settings need no migration.
- User-entered text fields are non-null, default `""`.
- `sort` orders list entries.
- JSON columns are validated by zod in `src/lib/application-data.ts`.
- Change status only via `setStatus`/`undoStatus` (`src/lib/status-actions.ts`) or client `changeStatus()` (`src/components/change-status.ts`).

## Settings

`src/lib/settings.ts` (schema, defaults, options), `src/lib/settings-data.ts` (`loadSettings()`, `saveSettings(changes, tx?)`). UI: `src/app/(app)/settings/*`.

## Export / import / backups

- `src/lib/data-export.ts` — `buildExport()`, `exportSchema`, `EXPORT_FORMAT` `"dossier-export"`, `EXPORT_SCHEMA_VERSION` 11 (accepts 1–11), `SECRET_SETTINGS` and `INSTALL_SETTINGS` excluded from exports.
- `src/lib/data-import.ts` — `parseExport()`, `importExport()`: replaces all data in one transaction after a `before-import` backup.
- `src/lib/preparation/archive.ts` — preparation artifact files inside the archive.
- `src/lib/backups.ts`, `src/lib/backup-schedule.ts` — `DOSSIER_DATA_DIR/backups`, nightly 03:00, retention `DOSSIER_BACKUP_RETENTION_DAYS` (14).
- Routes: `src/app/api/export/route.ts`, `src/app/api/import/route.ts`, `src/app/api/downloads/[id]`, `src/app/api/artifacts/[id]`.
- `IMPORT_MAX_BYTES` = 200 MB (`src/lib/import-limits.ts`); `experimental.proxyClientMaxBodySize` = `"280mb"` (`next.config.ts`). `DEVELOPMENT.md` still says 10 MB (outdated).

## Gotchas

- Adding a model or JSON field that should survive export requires updating `data-export.ts`, `data-import.ts` and usually bumping `EXPORT_SCHEMA_VERSION`.
- `DOSSIER_DATA_DIR` is `/app/data` in dev (`./data`, git-ignored).
