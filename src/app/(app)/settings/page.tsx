import { EmailDraftingSection } from "./email-drafting-section";
import { BrowserSettings } from "@/components/browser/settings";
import type { Metadata } from "next";
import { CREATIVITY, languageRule, NO_EM_DASHES, truthfulness, UNTRUSTED_POSTING } from "@/lib/ai/tasks/prompt-parts";
import { generationPrompts, LATEX_DOCUMENT_RULES, LATEX_EMAIL_RULES } from "@/lib/generation-prompts";
import { PromptsSection } from "./prompts-section";
import { headers } from "next/headers";

import { isAiConfigured, loadAiConfig, loadAiSettingsView } from "@/lib/ai/config";
import { jobSearchView, loadJobSearchConfig } from "@/lib/job-search/config";
import { COUNTRIES } from "@/lib/job-search/countries";
import { loadSearch } from "@/lib/posting-searches";
import { providerOption } from "@/lib/ai/provider-options";
import { lastNightlyBackup } from "@/lib/backup-schedule";
import { backupsDir } from "@/lib/backups";
import { mcpUrl } from "@/lib/connector/oauth";
import { exportFileName } from "@/lib/data-export";
import { formatShortDate } from "@/lib/dates";
import { env } from "@/lib/env";
import { googleConnection } from "@/lib/google/account";
import { loadGoogleClientConfig, redirectUri } from "@/lib/google/oauth";
import { lastKnownTimeZone, userTimeZone } from "@/lib/time-zone";
import { appVersion } from "@/lib/version";
import { prisma } from "@/lib/prisma";
import { loadProfileName } from "@/lib/profile-data";
import { loadSettings } from "@/lib/settings-data";
import { availableUpdate } from "@/lib/update-check";
import { USAGE_PING_HOST, usagePingChoice } from "@/lib/usage-ping";

import { AgentSection } from "./agent-section";
import { AiBehaviour } from "./ai-behaviour";
import { AiProviderSection } from "./ai-provider-section";
import { ClaudeProfileSection } from "./claude-profile-section";
import { DataSection } from "./data-section";
import { DocumentsSection } from "./documents-section";
import { GoogleSection } from "./google-section";
import { GoogleNotice } from "./google-notice";
import { WebSearchSettings } from "./web-search-settings";
import { AnswerLibrarySection } from "./answer-library-section";
import { CompanyBoardsSettings } from "./company-boards-settings";
import { FollowupTemplatesSettings } from "./followup-templates-settings";
import { ResearchSettings } from "./research-settings";
import { JobSearchSection } from "./job-search-section";
import { AboutSection, type AboutFacts, type UsagePingView } from "./about-section";
import { ConnectorSection } from "./connector-section";
import { settingsSectionFromParam } from "./sections";
import { SettingsScreen } from "./settings-screen";
import { ScoreFilterSettings } from "./score-filter-settings";
import { TaskModelsSection } from "./task-models-section";
import { ProjectSettings } from "@/components/preparation/project-settings";
import { PreparationLibrary } from "@/components/preparation/library";
import { loadDocumentMode, preparationLibrary } from "@/lib/preparation/data";

export const metadata: Metadata = { title: "Settings" };

/** Settings (PRD §6.8); the section is in `?section=` (E10-1). */
export default async function SettingsPage({ searchParams }: PageProps<"/settings">) {
  const params = await searchParams;
  const section = settingsSectionFromParam(params.section);
  const settings = await loadSettings();

  return (
    <SettingsScreen section={section}>
      {section === "email" ? (
        <EmailDraftingSection initial={settings.emailDraftMode} />
      ) : section === "answers" ? (
        <AnswerLibrarySection initial={settings.answerLibrary} />
      ) : section === "prompts" ? (
        <PromptsSection
          initial={generationPrompts(settings)}
          phdCvPageLimit={settings.phdCvPageLimit}
          phdLetterPageLimit={settings.phdLetterPageLimit}
          initialMode={await loadDocumentMode()}
          nativeRules={[truthfulness(settings.strict), CREATIVITY[settings.creativity], languageRule(settings.docLanguage), UNTRUSTED_POSTING, NO_EM_DASHES, "Document tone and CV page limit follow your settings and application choices. Candidate facts are used selectively, in context."].join("\n\n")}
          latexRules={[LATEX_DOCUMENT_RULES, LATEX_EMAIL_RULES].join("\n\n")}
        />
      ) : section === "latex" ? (
        <>
          <ProjectSettings initial={await preparationLibrary()} initialMode={await loadDocumentMode()} />
          <FollowupTemplatesSettings initial={settings.followupTemplates} />
        </>
      ) : section === "profiles" ? (
        <PreparationLibrary initial={await preparationLibrary()} inSettings />
      ) : section === "ai" ? (
        <>
          <AiProviderSection initial={await loadAiSettingsView()} />
          <TaskModelsSection initial={settings.taskModels} providerModel={(await loadAiConfig()).model ?? ""} />
          <ClaudeProfileSection initial={settings.claudeProfile} />
          <AiBehaviour initial={{ creativity: settings.creativity, strict: settings.strict, showDiff: settings.showDiff }} />
        </>
      ) : section === "jobs" ? (
        <><JobSearchSection initial={jobSearchView(await loadJobSearchConfig())} /><ScoreFilterSettings initial={settings.scoreFilterMin} /><CompanyBoardsSettings initial={settings.companyBoards} /><ResearchSettings initial={{ ai: settings.researchAi, boards: settings.discoveryBoards, rules: settings.discoveryTitleRules, afterApplying: settings.researchAfterApplying }} /><WebSearchSettings configured={Boolean(settings.braveSearchKeyEnc)} /></>
      ) : section === "agent" ? (
        <AgentSection
          initial={{
            enabled: settings.agentEnabled,
            // With no search of its own yet, it starts from the last one in Find jobs.
            query: settings.agentQuery.keywords.trim() ? settings.agentQuery : ((await loadSearch())?.query ?? settings.agentQuery),
            hour: settings.agentHour,
            minScore: settings.agentMinScore,
            maxScores: settings.agentMaxScores,
            maxDrafts: settings.agentMaxDrafts,
            autoDraft: settings.agentAutoDraft,
          }}
          source={(await loadJobSearchConfig()).source}
          aiReady={await isAiConfigured()}
          countries={COUNTRIES}
          timeZone={await lastKnownTimeZone()}
        />
      ) : section === "browser" ? (
        <BrowserSettings initial={{ browserEnabled: settings.browserEnabled, browserAi: settings.browserAi, applicationSubmissionMode: settings.applicationSubmissionMode, replySubmissionMode: settings.replySubmissionMode, gmailBackend: settings.gmailBackend, gmailReadingMode: settings.gmailReadingMode, gmailAutoDraft: settings.gmailAutoDraft, gmailRead: settings.gmailRead, gmailScope: settings.gmailScope, gmailInterval: settings.gmailInterval, gmailFilters: settings.gmailFilters }} keySet={Boolean(settings.browserAiKeyEnc)} email={settings.gmailBrowserEmail} lastSkipped={settings.gmailLastSkipped} />
      ) : section === "google" ? (
        <>
          <GoogleNotice outcome={typeof params.google === "string" ? params.google : null} />
          <GoogleSection
            connection={await googleView()}
            client={await googleClientView()}
            browserTimeZone={(await userTimeZone()) ?? null}
            redirectUri={redirectUri(await requestOrigin())}
            initial={{
              gmailRead: settings.gmailRead,
              gmailScope: settings.gmailScope,
              gmailInterval: settings.gmailInterval,
              calendarAvailability: settings.calendarAvailability,
              calendarEvents: settings.calendarEvents,
              calendarId: settings.calendarId,
              workDays: settings.workDays,
              workStart: settings.workStart,
              workEnd: settings.workEnd,
              workTimeZone: settings.workTimeZone,
              slotMinutes: settings.slotMinutes,
              bufferMinutes: settings.bufferMinutes,
            }}
          />
        </>
      ) : section === "claude" ? (
        <ConnectorSection initial={{ on: settings.connectorEnabledAt !== null }} address={mcpUrl(env.DOSSIER_PUBLIC_URL ?? (await requestOrigin()))} />
      ) : section === "data" ? (
        <DataSection
          hasApiKey={[settings.apiKeyEnc, settings.jsearchKeyEnc, settings.adzunaKeyEnc, settings.freehireKeyEnc, settings.braveSearchKeyEnc].some((key) => key !== null)}
          exportName={exportFileName()}
          backups={{
            on: settings.nightlyBackup,
            retentionDays: env.DOSSIER_BACKUP_RETENTION_DAYS,
            dir: backupsDir(),
            lastRun: whenRan(await lastNightlyBackup()),
            problem: settings.backupProblem,
          }}
          jobRetentionHours={settings.jobRetentionHours}
          keepDays={{ contactRetentionDays: settings.contactRetentionDays, startupPeopleRetentionDays: settings.startupPeopleRetentionDays, draftRetentionDays: settings.draftRetentionDays }}
        />
      ) : section === "documents" ? (
        <DocumentsSection
          // Only these fields: the settings also hold the encrypted API key, which never leaves the server.
          initial={{
            paper: settings.paper,
            dateFormat: settings.dateFormat,
            defaultTone: settings.defaultTone,
            docLanguage: settings.docLanguage,
            resumeLanguage: settings.resumeLanguage,
            customLanguages: settings.customLanguages,
            fileNamePattern: settings.fileNamePattern,
            includeRefs: settings.includeRefs,
            pageLimit: settings.pageLimit,
          }}
          preview={await filePreview()}
        />
      ) : (
        <AboutSection
          facts={await aboutFacts()}
          usagePing={await usagePingView()}
          updates={{ daily: settings.updateCheck, available: availableUpdate(settings) }}
        />
      )}
    </SettingsScreen>
  );
}

/** The connection as the Google section shows it: never a token. */
async function googleView() {
  const connection = await googleConnection();
  if (connection.status !== "connected") return connection;
  const { lastSyncAt, ...rest } = connection;
  return { ...rest, lastSync: whenRan(lastSyncAt) };
}

/** The OAuth client as the Google section shows it: the ID, never the secret. */
async function googleClientView() {
  const { id, idState, secretState } = await loadGoogleClientConfig();
  return { id, idState, secretState };
}

/** The address this page was reached at, for the redirect URI to register. */
async function requestOrigin(): Promise<string> {
  const requestHeaders = await headers();
  const host = requestHeaders.get("x-forwarded-host")?.split(",")[0]?.trim() || requestHeaders.get("host") || "localhost:3000";
  const protocol = requestHeaders.get("x-forwarded-proto")?.split(",")[0]?.trim() || (host.startsWith("localhost") ? "http" : "https");
  return `${protocol}://${host}`;
}

/** The file name preview uses your name and your latest application, or sample values (SET-8). */
async function filePreview() {
  const [name, latest] = await Promise.all([
    loadProfileName(),
    prisma.application.findFirst({ where: { awaitingReview: false }, orderBy: { createdAt: "desc" }, select: { company: true, role: true } }),
  ]);
  return {
    name: name.trim() || "Jane Doe",
    company: latest?.company.trim() || "Ledgerly",
    role: latest?.role.trim() || "Senior Product Designer",
  };
}

/** "today at 03:00", "yesterday at 03:00" or "on 25 Sep at 03:00", in the server's time zone. */
function whenRan(date: Date | null, now = new Date()): string | null {
  if (!date) return null;
  const time = date.toLocaleTimeString("en-GB", { hour: "2-digit", minute: "2-digit" });
  const day = (value: Date) => new Date(value.getFullYear(), value.getMonth(), value.getDate()).getTime();
  const days = Math.round((day(now) - day(date)) / 86_400_000);
  if (days === 0) return `today at ${time}`;
  if (days === 1) return `yesterday at ${time}`;
  return `on ${formatShortDate(date, now)} at ${time}`;
}

/** "12.4 MB" */
function formatBytes(bytes: number): string {
  const units = ["B", "KB", "MB", "GB", "TB"];
  let value = bytes;
  let unit = 0;
  while (value >= 1024 && unit < units.length - 1) {
    value /= 1024;
    unit += 1;
  }
  return `${unit === 0 ? value : value.toFixed(1)} ${units[unit]}`;
}

/** The About rows (SET-12). */
async function aboutFacts(): Promise<AboutFacts> {
  const requestHeaders = await headers();
  const host = requestHeaders.get("x-forwarded-host")?.split(",")[0]?.trim() || requestHeaders.get("host") || "Unknown";
  const [[database], ai, applications] = await Promise.all([
    prisma.$queryRaw<{ size: bigint }[]>`SELECT pg_database_size(current_database()) AS size`,
    loadAiConfig(),
    prisma.application.count({ where: { awaitingReview: false } }),
  ]);
  return [
    { label: "Version", value: appVersion },
    { label: "Server", value: host },
    { label: "Database", value: `PostgreSQL · ${formatBytes(Number(database.size))}` },
    { label: "Sign-in", value: "set via DOSSIER_PASSWORD" },
    { label: "AI", value: [providerOption(ai.provider).name, ai.model].filter(Boolean).join(" · ") },
    { label: "Applications", value: String(applications) },
  ];
}

/** The usage ping's switch in About (#172): the answer in effect, who gave it, and the install ID. */
async function usagePingView(): Promise<UsagePingView> {
  const settings = await loadSettings();
  return { host: USAGE_PING_HOST, ...usagePingChoice(settings), id: settings.usagePingId, production: process.env.NODE_ENV === "production" };
}
