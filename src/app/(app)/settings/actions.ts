"use server";
import { emailDraftModeSchema } from "@/lib/email-drafting";
import { answerLibrarySchema } from "@/lib/application-tracking";

import { revalidatePath } from "next/cache";
import { redirect } from "next/navigation";
import { z } from "zod";

import { GENERATION_PROMPT_KEYS, MAX_PROMPT_LENGTH } from "@/lib/generation-prompts";

import { AiProvider, Creativity, DateFormat, JobStatus, PaperSize, Tone } from "@/generated/prisma/enums";
import { action, ActionError } from "@/lib/action";
import { AiError, createProvider } from "@/lib/ai";
import { applyApiKeyChange } from "@/lib/ai/api-key";
import { keyStateOf, loadAiConfig, resolveAiConfig } from "@/lib/ai/config";
import type { KeyState } from "@/lib/ai/provider-options";
import { THINKING_EFFORTS } from "@/lib/ai/model-options";
import { claudeProfileSchema, type ClaudeProfileOption } from "@/lib/ai/claude-profile";
import { aiTaskSchema, taskModelSchema } from "@/lib/ai/task-models";
import { workerOperation } from "@/lib/preparation/worker";
import { OpenAICompatibleProvider } from "@/lib/ai/providers/openai-compatible";
import { DOCUMENT_LANGUAGES } from "@/lib/document-language";
import { deletePreparationFiles } from "@/lib/preparation/storage";
import { deleteAllBackups } from "@/lib/backups";
import { env } from "@/lib/env";
import { JobSearchError, testSource } from "@/lib/job-search";
import { credentialsFor, jobSearchView, loadJobSearchConfig, requestContext } from "@/lib/job-search/config";
import { BOARD_SYSTEMS, companyBoardSchema, JOB_SOURCES, JSEARCH_HOSTS, MAX_BOARDS, type CompanyBoard } from "@/lib/job-search/search";
import { discoveryBoardSchema, researchAiSchema, titleRulesSchema, type DiscoveryBoard } from "@/lib/research/types";
import { followupTemplatesSchema } from "@/lib/preparation/followup-template";
import { cancelJob, startJob } from "@/lib/jobs/runner";
import { checkForUpdate } from "@/lib/update-check";
import { countTailoredDocuments, deleteAllDownloads, zipPdfsJob } from "@/lib/jobs/zip-pdfs";
import { disconnectGoogle } from "@/lib/google/account";
import { prisma } from "@/lib/prisma";
import { applySecretChange, JOB_SOURCE_KEY } from "@/lib/secrets";

import { seedBuiltIns } from "../../../../prisma/seed/built-ins";
import { isJobRetention, isRetentionDays } from "@/lib/settings";
import { loadSettings, saveSettings } from "@/lib/settings-data";

export const saveGenerationPrompt = action(
  z.object({
    key: z.enum(GENERATION_PROMPT_KEYS),
    text: z.string().trim().min(1, "Enter a prompt or restore the default.").max(MAX_PROMPT_LENGTH),
  }),
  async ({ key, text }) => {
    await saveSettings({ [key]: text });
    return null;
  },
);

export const savePhdPageLimits = action(z.object({ phdCvPageLimit: z.number().int().min(1).max(10), phdLetterPageLimit: z.number().int().min(1).max(10) }), async (limits) => {
  await saveSettings(limits);
  return null;
});

// Settings → AI provider (E6-3). Every field saves on its own, so a test
// or a model list always reflects what's saved.

/** The key state after a change, for the settings screen. */
async function currentKeyState(): Promise<KeyState> {
  const saved = await loadSettings();
  return keyStateOf(saved, resolveAiConfig(saved, env));
}

/**
 * Saves the provider, server address and model (SET-1). A key belongs to
 * its provider: switching provider removes it, so it's never sent to
 * another company's server.
 */
export const saveAiProvider = action(
  z.object({
    provider: z.enum(AiProvider),
    // Saved as typed: a half-typed address is harmless, and the connection test explains a wrong one.
    baseUrl: z.string().trim().max(500),
    model: z.string().trim().max(200),
    thinkingEffort: z.enum(THINKING_EFFORTS).nullable().optional(),
  }),
  async ({ provider, baseUrl, model, thinkingEffort }) => {
    const current = await loadSettings();
    await saveSettings({
      provider,
      baseUrl: baseUrl || null,
      model: model || null,
      thinkingEffort,
      // Task models name the old provider's models too.
      ...(current.provider !== provider ? { apiKeyEnc: null, taskModels: {} } : {}),
    });
    return { keyState: await currentKeyState() };
  },
);

/** Saves a new API key, encrypted (E6-2), or removes it. The key never comes back to the browser. */
export const saveApiKey = action(
  z.object({
    provider: z.enum(AiProvider),
    change: z.discriminatedUnion("action", [
      z.object({ action: z.literal("set"), value: z.string().trim().min(1).max(1000) }),
      z.object({ action: z.literal("clear") }),
    ]),
  }),
  async ({ provider, change }) => {
    const current = await loadSettings();
    await saveSettings({
      apiKeyEnc: applyApiKeyChange(current.apiKeyEnc, change),
      // Until now the provider came from DOSSIER_AI_*; the key makes it a saved choice.
      ...(current.provider ? {} : { provider }),
    });
    return { keyState: await currentKeyState() };
  },
);

/** The models the saved server offers, for the model select. */
export const listAiModels = action(z.object({}), async () => {
  try {
    const provider = createProvider(await loadAiConfig());
    if (provider instanceof OpenAICompatibleProvider) {
      const modelOptions = await provider.listModelOptions(AbortSignal.timeout(15_000));
      return { models: modelOptions.map((model) => model.id), modelOptions, problem: null };
    }
    return { models: await provider.listModels(AbortSignal.timeout(15_000)), problem: null };
  } catch (error) {
    if (error instanceof AiError) return { models: [], problem: error.message };
    throw error;
  }
});

/** The Claude profiles on the host (~/.claude, ~/.claude-*), from the host companion, for the profile select. */
export const listClaudeProfiles = action(z.object({}), async () => {
  try {
    const { profiles } = await workerOperation<{ profiles: ClaudeProfileOption[] }>(`claude-profiles-${Date.now()}`, { kind: "claude-profiles" });
    return { profiles, problem: null };
  } catch (error) {
    if (error instanceof AiError) return { profiles: [], problem: error.message };
    throw error;
  }
});

/** The Claude profile for every host Claude call, or null for each service's own default. */
export const saveClaudeProfile = action(z.object({ profile: claudeProfileSchema.nullable() }), async ({ profile }) => {
  await saveSettings({ claudeProfile: profile });
  return null;
});

/** A task's own model, or null for the provider's (Settings → Model per task). */
export const saveTaskModel = action(z.object({ task: aiTaskSchema, model: taskModelSchema.nullable() }), async ({ task, model }) => {
  const { taskModels } = await loadSettings();
  const next = { ...taskModels };
  if (model) next[task] = model;
  else delete next[task];
  await saveSettings({ taskModels: next });
  return null;
});

/** Find jobs: the score below which postings go to the Filtered tab. */
export const saveScoreFilterMin = action(z.object({ scoreFilterMin: z.number().int().min(0).max(100) }), async ({ scoreFilterMin }) => {
  await saveSettings({ scoreFilterMin });
  return null;
});

/** A test connection on a stop-watch has no business waiting minutes. */
const TEST_TIMEOUT_MS = 60_000;

/** "Test connection" (SET-2): a short prompt to the saved provider, timed. */
export const testAiConnection = action(z.object({}), async () => {
  try {
    const config = await loadAiConfig();
    const provider = createProvider({ ...config, timeoutMs: Math.min(config.timeoutMs, TEST_TIMEOUT_MS) });
    const { model, latencyMs } = await provider.test();
    return { connected: true as const, model, seconds: Math.round(latencyMs / 100) / 10 };
  } catch (error) {
    if (error instanceof AiError) return { connected: false as const, message: error.message };
    throw error;
  }
});

// Settings → Job search (E14-4). Every field saves on its own; each returns
// what the section shows, never a key.

const loadView = async () => jobSearchView(await loadJobSearchConfig());

/**
 * Picks the source to search, or Off. The Bundesagentur für Arbeit only with
 * its note accepted, now (`accepted`) or before, and only while the server
 * offers it (#223).
 */
export const saveJobSource = action(
  z.object({ source: z.enum([...JOB_SOURCES, "OFF"]), accepted: z.literal(true).optional() }),
  async ({ source, accepted }) => {
    const accepting = source === "ARBEITSAGENTUR" && accepted === true;
    if (source === "ARBEITSAGENTUR") {
      const { arbeitsagentur } = await loadJobSearchConfig();
      if (!arbeitsagentur.offered) throw new ActionError("The Bundesagentur für Arbeit isn't offered on this server.");
      if (!accepting && !arbeitsagentur.acceptedAt) throw new ActionError("Tick “I understand” under the note about the Bundesagentur für Arbeit first.");
    }
    await saveSettings({ jobSource: source, ...(accepting ? { arbeitsagenturAcceptedAt: new Date().toISOString() } : {}) });
    return loadView();
  },
);

/** Saves where the JSearch key is from, or the Adzuna app ID, which isn't a secret. */
export const saveJobSearchDetails = action(
  z.strictObject({ jsearchHost: z.enum(JSEARCH_HOSTS).optional(), adzunaAppId: z.string().trim().max(200).optional() }),
  async ({ jsearchHost, adzunaAppId }) => {
    await saveSettings({ jsearchHost, ...(adzunaAppId === undefined ? {} : { adzunaAppId: adzunaAppId || null }) });
    return loadView();
  },
);

/** Saves a source's key, encrypted for job sources only, or removes it. The key never comes back to the browser. */
export const saveJobSourceKey = action(
  z.object({
    source: z.enum(["JSEARCH", "ADZUNA", "FREEHIRE"]),
    change: z.discriminatedUnion("action", [
      z.object({ action: z.literal("set"), value: z.string().trim().min(1).max(1000) }),
      z.object({ action: z.literal("clear") }),
    ]),
  }),
  async ({ source, change }) => {
    const fields = { JSEARCH: "jsearchKeyEnc", ADZUNA: "adzunaKeyEnc", FREEHIRE: "freehireKeyEnc" } as const;
    const field = fields[source];
    const current = await loadSettings();
    await saveSettings({ [field]: applySecretChange(JOB_SOURCE_KEY, current[field], change) });
    return loadView();
  },
);

/** "Test connection": the smallest request the chosen source takes, timed. */
export const testJobSource = action(z.object({}), async () => {
  const config = await loadJobSearchConfig();
  if (!config.source) return { connected: false as const, message: "Choose a source first." };
  const started = performance.now();
  try {
    await testSource(config.source, credentialsFor(config, config.source), requestContext(config.source));
    return { connected: true as const, seconds: Math.round((performance.now() - started) / 100) / 10 };
  } catch (error) {
    if (error instanceof JobSearchError) return { connected: false as const, message: error.message };
    throw error;
  }
});

/**
 * Saves the settings that are a plain choice or switch, each as it changes
 * (E10-2, E10-3). Only the fields given are touched.
 */
export const updateSettings = action(
  z.strictObject({
    creativity: z.enum(Creativity).optional(),
    strict: z.boolean().optional(),
    showDiff: z.boolean().optional(),
    paper: z.enum(PaperSize).optional(),
    dateFormat: z.enum(DateFormat).optional(),
    defaultTone: z.enum(Tone).optional(),
    emailDraftMode: emailDraftModeSchema.optional(),
    /** A language name, or null for the posting's language. */
    docLanguage: z.string().trim().min(1).max(60).nullable().optional(),
    /** One of the built-in languages, or null for English. */
    resumeLanguage: z
      .string()
      .refine((name) => DOCUMENT_LANGUAGES.some((language) => language.name === name), "Pick a language from the list.")
      .nullable()
      .optional(),
    fileNamePattern: z.string().max(200).optional(),
    includeRefs: z.boolean().optional(),
    pageLimit: z.enum(["1", "2", "none"]).optional(),
    nightlyBackup: z.boolean().optional(),
    jobRetentionHours: z.number().refine(isJobRetention).optional(),
    contactRetentionDays: z.number().refine(isRetentionDays).optional(),
    startupPeopleRetentionDays: z.number().refine(isRetentionDays).optional(),
    draftRetentionDays: z.number().refine(isRetentionDays).optional(),
    updateCheck: z.boolean().optional(),
  }),
  async (changes) => {
    await saveSettings(changes);
    if (changes.emailDraftMode !== undefined) {
      revalidatePath("/settings");
      revalidatePath("/new");
      revalidatePath("/new/latex");
    }
    return null;
  },
);

/**
 * "Other language…" (SET-7): adds a language to the list and writes
 * documents in it. A name already in the list, in any case, is just picked.
 */
export const addDocumentLanguage = action(
  z.object({ name: z.string().trim().min(1, "Type a language first.").max(60) }),
  async ({ name }) => {
    const { customLanguages } = await loadSettings();
    const known = [...DOCUMENT_LANGUAGES.map((language) => language.name), ...customLanguages];
    const existing = known.find((language) => language.toLocaleLowerCase() === name.toLocaleLowerCase());
    await saveSettings({ docLanguage: existing ?? name, ...(existing ? {} : { customLanguages: [...customLanguages, name] }) });
    return { language: existing ?? name, added: !existing };
  },
);

/** "Download all PDFs" (E10-5): zips every tailored document in the background. */
export const startZippingPdfs = action(z.object({}), async () => {
  const documents = await countTailoredDocuments();
  if (documents === 0) throw new ActionError("There are no tailored documents to download yet.");
  return { jobId: await startJob(zipPdfsJob, {}), documents };
});

/**
 * "Delete for good" (E10-8, SET-11): removes the profile, every application
 * with its documents, custom themes, settings, background jobs and the
 * backup and download files, then puts back what a new install has. The
 * session stays; the user lands on the empty dashboard.
 */
export const deleteEverything = action(z.object({ confirm: z.literal("DELETE") }), async () => {
  const unfinished = await prisma.job.findMany({ where: { status: { in: [JobStatus.QUEUED, JobStatus.RUNNING] } }, select: { id: true } });
  for (const job of unfinished) await cancelJob(job.id);
  // Revokes Btalalos's access at Google too (E15-1).
  await disconnectGoogle().catch(() => {});

  await prisma.$transaction(async (tx) => {
    await tx.job.deleteMany();
    // Find jobs' postings and past searches (E14-9, E14-10).
    await tx.posting.deleteMany();
    await tx.postingSearch.deleteMany();
    // Postings pasted for Claude chat (#221); the connector goes off with the settings.
    await tx.claudePaste.deleteMany();
    // What the job agent found (E16).
    await tx.agentCandidate.deleteMany();
    await tx.postingScore.deleteMany();
    // Startups, and the fingerprints of ones removed for good (#222).
    await tx.startup.deleteMany();
    await tx.startupBlock.deleteMany();
    // Mail fetched from Gmail (E15-3).
    await tx.emailMessage.deleteMany();
    await tx.browserRun.deleteMany();
    // Applications take their history, documents, chat and notes along.
    await tx.application.deleteMany();
    await tx.applicationProfile.deleteMany();
    await tx.supportingDocument.deleteMany();
    await tx.experience.deleteMany();
    await tx.project.deleteMany();
    await tx.skill.deleteMany();
    await tx.language.deleteMany();
    await tx.education.deleteMany();
    await tx.publication.deleteMany();
    await tx.reference.deleteMany();
    await tx.fact.deleteMany();
    await tx.profileField.deleteMany();
    await tx.theme.deleteMany({ where: { builtIn: false } });
    await tx.setting.deleteMany();
  });
  // An empty profile and default settings need no rows; the built-in themes do.
  await seedBuiltIns(prisma);
  await Promise.all([deleteAllBackups(), deleteAllDownloads(), deletePreparationFiles()]);

  revalidatePath("/", "layout");
  redirect("/");
});

/** "Check for updates" (E10-9): the latest release, asked for now, and kept for the sidebar's notice. */
export const checkUpdates = action(z.object({}), async () => {
  const result = await checkForUpdate();
  revalidatePath("/", "layout");
  return result.status === "newer" ? result : { status: result.status };
});

// Settings → Claude connector (#221). Every connector token carries
// connectorEnabledAt, so a new value signs Claude out.

/** Turns the Claude connector on, or off, which closes its addresses and signs Claude out. */
export const setConnector = action(z.object({ on: z.boolean() }), async ({ on }) => {
  await saveSettings({ connectorEnabledAt: on ? new Date().toISOString() : null });
  return { on };
});

/** "Disconnect Claude": the connector stays on, but Claude has to connect again. */
export const disconnectClaude = action(z.object({}), async (_input, { toast }) => {
  if (!(await loadSettings()).connectorEnabledAt) throw new ActionError("The Claude connector is off already.");
  await saveSettings({ connectorEnabledAt: new Date().toISOString() });
  toast("Claude is disconnected. Connect it again from Claude to use Btalalos there.");
  return null;
});

/**
 * The Company boards watchlist, from one "system:name" per line. A line that
 * isn't one is refused with its number, so nothing is dropped quietly.
 */
export const saveCompanyBoards = action(z.object({ text: z.string().max(10_000) }), async ({ text }, { toast }) => {
  const lines = text.split("\n").map((line) => line.trim()).filter(Boolean);
  const boards: CompanyBoard[] = [];
  for (const [index, line] of lines.entries()) {
    const [ats, slug] = line.split(":").map((part) => part.trim().toLowerCase());
    const board = companyBoardSchema.safeParse({ ats, slug });
    if (!board.success) throw new ActionError(`Line ${index + 1} isn't “system:name” with one of ${BOARD_SYSTEMS.join(", ")}: ${line}`);
    if (!boards.some((known) => known.ats === board.data.ats && known.slug === board.data.slug)) boards.push(board.data);
  }
  if (boards.length > MAX_BOARDS) throw new ActionError(`Follow at most ${MAX_BOARDS} companies.`);
  await saveSettings({ companyBoards: boards });
  toast(boards.length === 1 ? "1 company saved." : `${boards.length} companies saved.`);
  return { boards };
});

/** The research agent's CLI, its job boards ("name | address" per line) and the title rules. */
export const saveResearchSettings = action(
  z.object({ ai: researchAiSchema, boards: z.string().max(20_000), include: z.string().max(4000), exclude: z.string().max(4000), afterApplying: z.boolean() }),
  async ({ ai, boards, include, exclude, afterApplying }, { toast }) => {
    const parsed: DiscoveryBoard[] = [];
    for (const [index, line] of boards.split("\n").map((entry) => entry.trim()).filter(Boolean).entries()) {
      const [name, url] = line.split("|").map((part) => part.trim());
      const board = discoveryBoardSchema.safeParse({ name, url });
      if (!board.success) throw new ActionError(`Board line ${index + 1} isn't “name | https address” (LinkedIn isn't allowed): ${line}`);
      parsed.push(board.data);
    }
    if (parsed.length > 30) throw new ActionError("Keep at most 30 boards.");
    const list = (text: string) => [...new Set(text.split(",").map((word) => word.trim()).filter(Boolean))];
    const rules = titleRulesSchema.safeParse({ include: list(include), exclude: list(exclude) });
    if (!rules.success) throw new ActionError("Keep each title word under 60 characters, and at most 60 of each.");
    await saveSettings({ researchAi: ai, discoveryBoards: parsed, discoveryTitleRules: rules.data, researchAfterApplying: afterApplying });
    toast("Research settings saved.");
    return { boards: parsed };
  },
);

export const saveBraveSearchKey = action(z.object({ change: z.discriminatedUnion("action", [z.object({ action: z.literal("set"), value: z.string().trim().min(1).max(4000) }), z.object({ action: z.literal("clear") })]) }), async ({ change }) => {
  const current = await loadSettings();
  const braveSearchKeyEnc = applySecretChange(JOB_SOURCE_KEY, current.braveSearchKeyEnc, change);
  await saveSettings({ braveSearchKeyEnc });
  return { configured: Boolean(braveSearchKeyEnc) };
});

export const testBraveSearch = action(z.object({}), async (_, { toast }) => {
  const { searchWeb } = await import("@/lib/web-search");
  await searchWeb("site:linkedin.com/in/ recruiter");
  toast("Brave Search connected.");
  return null;
});

/** Settings → Application answers: the standard answers reused across application forms. */
export const saveAnswerLibrary = action(z.object({ answers: answerLibrarySchema }), async ({ answers }, { toast }) => {
  await saveSettings({ answerLibrary: answers.filter((entry) => entry.question.trim() || entry.answer.trim()) });
  toast("Standard answers saved.");
  return null;
});

/** Settings → LaTeX project: the branch and letter file each kind of follow-up letter starts from. */
export const saveFollowupTemplates = action(z.object({ templates: followupTemplatesSchema }), async ({ templates }, { toast }) => {
  await saveSettings({ followupTemplates: templates });
  toast("Follow-up letters saved.");
  return null;
});
