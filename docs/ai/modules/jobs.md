# Module: background jobs (`src/lib/jobs`)

Last analyzed: 2026-11-21, commit 5b5658e (plus uncommitted working-tree changes)

"Job" means a background task (`Job` table). A job advert is a "posting".

## Runner — `src/lib/jobs/runner.ts`

- `defineJob({ type, input, result, run })`; `run(input, { id, step, signal })` must be idempotent (Retry reruns it with the same input).
- `startJob(definition, input, { key?, applicationId? })`, `retryJob`, `cancelJob`, `cancelApplicationJobs`, `getJob`, `findLatestJob(key)`, `findUnfinishedJobs(key)`, `subscribeJob(id, listener)`, `recoverInterruptedJobs()`.
- In-process queue. Concurrency: 1 for a local model, 3 for hosted providers.
- `JobStatus`: `QUEUED`, `RUNNING`, `DONE`, `FAILED`. User messages in `JOB_MESSAGES`.
- Progress: `/api/jobs/[id]` and SSE `/api/jobs/[id]/events`; client hook `src/hooks/use-job.ts`.

## Registry — `src/lib/jobs/definitions.ts`

Imports every module that calls `defineJob()` so jobs resume after restart. Registered: `read-posting`, `write-documents`, `regenerate-unit`, `refine`, `write-email`, `zip-pdfs`, `import-profile`, `draft-reply`, `score-posting`, agent (`src/lib/agent/jobs.ts`, `src/lib/agent/draft.ts`), startups refresh, connector draft, `prepare-application` (`src/lib/preparation/service.ts`), `browser` (`src/lib/browser/service.ts`).

## Job files

`read-posting.ts`, `write-documents.ts` (step names in `application-steps.ts`), `regenerate-unit.ts`, `refine.ts`, `write-email.ts` (`emailJobKey()`), `draft-reply.ts`, `score-posting.ts`, `import-profile.ts`, `zip-pdfs.ts`, `actions.ts` (Server Actions for retry/cancel), `retention.ts` (`startJobSweep()` deletes finished jobs older than setting "Keep task data for"; default `DEFAULT_JOB_RETENTION_HOURS` = 24 in `src/lib/settings.ts`).

## Rules

- A job tied to an application passes `applicationId` so it is deleted with the application.
- Don't store anything in a job that must outlive retention (agent runs are kept in the `agentRuns` setting for this reason).
- Forgetting the import in `definitions.ts` breaks recovery for that job type.
