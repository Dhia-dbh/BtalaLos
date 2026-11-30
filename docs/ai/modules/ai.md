# Module: AI layer (`src/lib/ai`)

Last analyzed: 2026-11-21, commit bc783f4 (plus portal-tracking changes)

## Providers

- `index.ts` — `createProvider(config)`, `getAiProvider()`; switch on Prisma enum `AiProvider`: `LOCAL` (`providers/local.ts`, Ollama/llama.cpp), `OPENAI` (`providers/openai-compatible.ts`, also used for the Codex and Claude bridges; thinking levels are read from `/v1/models` only when `owned_by` is `codex` or `claude-code`), `ANTHROPIC`, `MISTRAL`, `LMSTUDIO`. `providers/mock.ts` for tests; `providers/guarded-fetch.ts` wraps HTTP.
- `provider.ts` — `AIProvider` interface, `CompletionRequest`, `JsonCompletionRequest`, `TEMPERATURES` by `Creativity`, `extractJson()`, `withJsonSchema()`, `validateJson()`.
- `config.ts` — `resolveAiConfig(saved, env, secret)`, `loadAiConfig()`: saved settings win over `DOSSIER_AI_*`; `PROVIDER_DEFAULTS` (timeout 300 s local / 120 s hosted).
- `api-key.ts` — API key encryption (`src/lib/secrets.ts`, `AI_API_KEY`). An unreadable key stops hosted providers.
- `provider-options.ts`, `model-options.ts` (`THINKING_EFFORTS`), `task-options.ts` (`loadTaskOptions(applicationType)`).
- `task-models.ts` — `AI_TASKS`, `taskModelsSchema`: setting `taskModels` gives a task its own model and thinking effort on the provider in effect (Settings → AI provider → Model per task, `task-models-section.tsx`, `saveTaskModel`). Call sites pass the task: `getAiProvider("scorePosting")` → `loadAiConfig(task)` → `withTaskModel`. Untasked calls (preparation `explain-error`, answer rewrite, browser outreach) use the provider's model. Changing provider clears `taskModels`.
- `errors.ts` — `AiError` (kinds incl. `provider`, `config`), `toAiError()`.

## Tasks — `src/lib/ai/tasks`

Each exports a function and a `*_VERSION` constant (`tasks/index.ts`): `extractPosting`, `extractProfile`, `matchRequirements`, `refineChat`, `regenerateUnit`, `tailorResume`, `writeCoverLetter`, `writeEmail`, `classifyReply`, `draftReply`, `scorePosting`, `draftAnswers` (`draft-answers.ts`: application form answers from profile, posting, facts and the `answerLibrary` setting; empty answer when the material can't answer; strict mode lists `unverified` per answer), `writeLinkedInNote` and `writeFollowupEmail` (`write-followup.ts`, company contacts: from the company brief and the contact's name, title and role, never an address; the note follows the `linkedinFollowupPrompt` setting, is joined into one line and refused over `LINKEDIN_NOTE_MAX` 200 characters; the email is subject + greeting, paragraphs, sign-off and the profile name; strict mode lists `unverified`). `writeCoverLetter` takes an optional `companyBrief` for a native follow-up letter. Shared prompt pieces in `prompt-parts.ts`.

## Fact guard — `fact-guard.ts`

`factSources()`, `sourcesFor(profile, extracted, posting, …)`, `unverifiedFacts()`, `guardUnits()`, `guardSources()`. In strict mode ("Never invent experience", default on) it flags names and numbers absent from profile/posting.

## Prompts (fork)

`src/lib/generation-prompts.ts`: `DEFAULT_GENERATION_PROMPTS`, `JOB_PROMPT_KEYS`, `AUTOMATION_PROMPT_KEYS`, `promptsForApplication(prompts, type)`, `LATEX_DOCUMENT_RULES`, `LATEX_EMAIL_RULES`, `MAX_PROMPT_LENGTH` 20,000. Job and PhD prompts are separate settings. Edited in Settings → Prompts (`src/app/(app)/settings/prompts-section.tsx`).

## Browser AI

`src/lib/browser/ai.ts` (`browserModels`, `browserGenerate`) uses its own config (`BrowserAi` in `src/lib/browser/types.ts`).

## Tests

Mock provider by default. Live tests (`providers.live.test.ts`, `tasks/tasks.live.test.ts`, `codex-bridge.live.test.ts`) run only with `AI_LIVE=ollama|mistral|lmstudio`. Coverage threshold for `src/lib/ai/**` is stricter (functions 92%).
