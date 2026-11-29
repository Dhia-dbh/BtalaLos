import type { GenerationStage } from "@/lib/generation-telemetry";
import "server-only";

import { z } from "zod";

import { Prisma, type PrismaClient } from "@/generated/prisma/client";
import { encryptApiKey } from "@/lib/ai/api-key";
import { EXPORT_FORMAT, EXPORT_SCHEMA_VERSION, EXPORT_SCHEMA_VERSIONS, exportSchema, INSTALL_SETTINGS, SECRET_SETTINGS, type BtalalosExport } from "@/lib/data-export";
import { linkedInProfile } from "@/lib/company-research/types";
import { upgradeFoundPosting } from "@/lib/job-search/search";
import { encryptSecret, JOB_SOURCE_KEY } from "@/lib/secrets";

// Restoring from an export file (E10-6, SET-10): everything is replaced in
// one transaction, so a failure changes nothing. The caller backs up the
// current data first.

export type ImportSummary = { applications: number; roles: number; skills: number; themes: number; notes: number };

/** Reads an export file, or says in plain words why it can't be used. */
export function parseExport(text: string): { ok: true; data: BtalalosExport } | { ok: false; error: string } {
  let json: unknown;
  try {
    json = JSON.parse(text);
  } catch {
    return { ok: false, error: "That file isn't a Btalalos export: it isn't JSON." };
  }
  const header = json as { format?: unknown; schemaVersion?: unknown };
  if (typeof json !== "object" || json === null || header.format !== EXPORT_FORMAT) {
    return { ok: false, error: "That file isn't a Btalalos export." };
  }
  if (typeof header.schemaVersion !== "number") return { ok: false, error: "That export has no schema version, so it can't be read." };
  if (header.schemaVersion > EXPORT_SCHEMA_VERSION) {
    return { ok: false, error: `That export comes from a newer version of Btalalos (schema ${header.schemaVersion}). Update this server first.` };
  }
  if (!EXPORT_SCHEMA_VERSIONS.includes(header.schemaVersion)) {
    return { ok: false, error: `That export's schema version (${header.schemaVersion}) isn't one this version of Btalalos can read.` };
  }
  const parsed = exportSchema.safeParse(json);
  if (!parsed.success) {
    const issue = parsed.error.issues[0];
    return { ok: false, error: `That export is damaged or incomplete (${issue.path.join(".") || "the file"}: ${issue.message}).` };
  }
  return { ok: true, data: parsed.data };
}

/** What a file holds, for "replace this with that". */
export function summarizeExport(data: BtalalosExport): ImportSummary {
  return {
    applications: data.applications.length,
    roles: data.profile.experience.length,
    skills: data.profile.skills.length,
    themes: data.themes.length,
    notes: data.applications.reduce((count, application) => count + application.notes.length, 0),
  };
}

/** What the database holds now, the same way. */
export async function currentSummary(db: PrismaClient): Promise<ImportSummary> {
  const [applications, roles, skills, themes, notes] = await Promise.all([
    db.application.count(),
    db.experience.count(),
    db.skill.count(),
    db.theme.count({ where: { builtIn: false } }),
    db.note.count(),
  ]);
  return { applications, roles, skills, themes, notes };
}

/** A copy of `value` without `keys`. */
function omit<T extends object, K extends keyof T>(value: T, ...keys: K[]): Omit<T, K> {
  return Object.fromEntries(Object.entries(value).filter(([key]) => !keys.includes(key as K))) as Omit<T, K>;
}

const json = (value: unknown) => (value === null || value === undefined ? Prisma.DbNull : (value as Prisma.InputJsonValue));
/** A JSON list for a column that can't be null (#222): anything else reads as empty. */
const jsonList = (value: unknown) => (Array.isArray(value) ? value : []) as Prisma.InputJsonValue;

/**
 * Replaces all user data with the export's, in one transaction. Each saved
 * key (the AI provider's, the job sources') stays as it is unless the file
 * carries one, which is then encrypted with this server's secret. The
 * install's own settings (the usage ping's) stay as they are.
 */
/**
 * A recruiter follow-up from a file before version 13 as company research, as
 * the database migration turned them: its message as the LinkedIn note, its
 * profiles as recruiters from search results.
 */
function researchFromFollowup(entry: NonNullable<BtalalosExport["recruiterFollowups"]>[number]): BtalalosExport["companyResearch"][number] {
  const candidates = z.array(z.object({ title: z.string().catch(""), url: z.string() })).catch([]).parse(entry.candidates);
  return {
    id: entry.id, applicationId: entry.applicationId, status: "READY", error: null, jobId: null, website: "", domain: "", brief: {}, sources: [],
    researchedWith: "", researchedAt: null, linkedinNote: entry.message.slice(0, 2000), followupEmail: null, followupLetter: null, revision: entry.revision,
    createdAt: entry.createdAt, updatedAt: entry.updatedAt,
    contacts: candidates.flatMap((candidate, index) => {
      const value = linkedInProfile(candidate.url);
      return value ? [{ id: `${entry.id}-${index}`, name: "", title: candidate.title.slice(0, 300), role: "RECRUITER" as const, channel: "LINKEDIN" as const, value, check: "CITED" as const, sources: [], patternFrom: "", selected: candidate.url === entry.selectedUrl, createdAt: entry.createdAt }] : [];
    }),
  };
}

export async function importExport(db: PrismaClient, data: BtalalosExport): Promise<void> {
  const { profile, themes, settings, applications, postings, searches, agentCandidates, startups, startupBlocks, apiKey, jobSourceKeys, packageProfiles, supportingDocuments, preparations, artifacts, browserRuns, generationTraces, recruiterFollowups, companyResearch } = data;
  const fromFile: Record<string, string | null> = {
    apiKeyEnc: apiKey ? encryptApiKey(apiKey) : null,
    jsearchKeyEnc: jobSourceKeys?.jsearch ? encryptSecret(JOB_SOURCE_KEY, jobSourceKeys.jsearch) : null,
    adzunaKeyEnc: jobSourceKeys?.adzuna ? encryptSecret(JOB_SOURCE_KEY, jobSourceKeys.adzuna) : null,
    freehireKeyEnc: jobSourceKeys?.freehire ? encryptSecret(JOB_SOURCE_KEY, jobSourceKeys.freehire) : null,
    braveSearchKeyEnc: jobSourceKeys?.brave ? encryptSecret(JOB_SOURCE_KEY, jobSourceKeys.brave) : null,
  };
  const keptKeys = [...SECRET_SETTINGS.filter((key) => !fromFile[key]), ...INSTALL_SETTINGS];
  await db.$transaction(
    async (tx) => {
      // Out with the old. Applications take their history, documents, chat,
      // notes and jobs along; the other jobs (a resume import, postings read
      // for applications never created) hold the old data too.
      await tx.generationTrace.deleteMany();
      await tx.job.deleteMany();
      await tx.posting.deleteMany();
      await tx.postingSearch.deleteMany();
      await tx.agentCandidate.deleteMany();
      await tx.startup.deleteMany();
      await tx.startupBlock.deleteMany();
      // Scores of postings (#208) belong to the profile being replaced; they're left out of exports, since they can be made again.
      await tx.postingScore.deleteMany();
      // Mail from Gmail belongs to the applications being replaced; the next check fetches what's still relevant.
      await tx.emailMessage.deleteMany();
      await tx.browserRun.deleteMany();
      await tx.application.deleteMany();
      await tx.applicationProfile.deleteMany();
      await tx.supportingDocument.deleteMany();
      await tx.experience.deleteMany();
      await tx.project.deleteMany();
      await tx.skill.deleteMany();
      await Promise.all([
        tx.profileField.deleteMany(),
        tx.language.deleteMany(),
        tx.education.deleteMany(),
        tx.publication.deleteMany(),
        tx.reference.deleteMany(),
        tx.fact.deleteMany(),
        tx.theme.deleteMany({ where: { builtIn: false } }),
        tx.setting.deleteMany({ where: { key: { notIn: keptKeys } } }),
      ]);

      // In with the new.
      await tx.profileField.createMany({ data: profile.fields });
      await tx.skill.createMany({ data: profile.skills });
      await tx.language.createMany({ data: profile.languages });
      await tx.experience.createMany({ data: profile.experience.map((entry) => omit(entry, "skillIds")) });
      await tx.experienceSkill.createMany({
        data: profile.experience.flatMap((entry) => entry.skillIds.map((skillId) => ({ experienceId: entry.id, skillId }))),
        skipDuplicates: true,
      });
      await tx.project.createMany({ data: profile.projects.map((entry) => omit(entry, "skillIds")) });
      await tx.projectSkill.createMany({
        data: profile.projects.flatMap((entry) => entry.skillIds.map((skillId) => ({ projectId: entry.id, skillId }))),
        skipDuplicates: true,
      });
      await tx.education.createMany({ data: profile.education });
      await tx.publication.createMany({ data: profile.publications });
      await tx.reference.createMany({ data: profile.references });
      await tx.fact.createMany({ data: profile.facts });
      await tx.theme.createMany({ data: themes.map((theme) => ({ ...theme, builtIn: false })) });
      await tx.setting.createMany({ data: settings.filter((setting) => !SECRET_SETTINGS.includes(setting.key) && !INSTALL_SETTINGS.includes(setting.key)) });
      for (const [key, value] of Object.entries(fromFile)) if (value) await tx.setting.create({ data: { key, value } });

      const themeIds = new Set((await tx.theme.findMany({ select: { id: true } })).map((theme) => theme.id));
      await tx.applicationProfile.createMany({ data: packageProfiles.map((entry) => ({ ...entry, items: entry.items as Prisma.InputJsonValue })) });
      await tx.supportingDocument.createMany({ data: supportingDocuments.map((entry) => omit(entry, "versions")) });
      await tx.supportingDocumentVersion.createMany({ data: supportingDocuments.flatMap((entry) => entry.versions) });
      await tx.application.createMany({
        data: applications.map((application) => ({
          ...omit(application, "events", "documents", "messages", "notes", "facts", "userNote"),
          extracted: json(application.extracted),
          match: json(application.match),
          submission: json(application.submission),
        })),
      });
      await tx.generationTrace.createMany({ data: generationTraces.filter((entry) => applications.some((application) => application.id === entry.applicationId)).map((entry) => ({ ...entry, stages: (entry.stages as GenerationStage[]).map((stage) => stage.status === "RUNNING" ? { ...stage, status: "FAILED", finishedAt: stage.calls.at(-1)?.finishedAt ?? stage.startedAt } : stage) as unknown as Prisma.InputJsonValue })) });
      await tx.preparationRun.createMany({ data: preparations.map((entry) => ({ ...entry, snapshot: { ...(entry.snapshot as object ?? {}), restored: true }, steps: (entry.steps ?? []) as Prisma.InputJsonValue, status: ["QUEUED", "RUNNING"].includes(entry.status) ? "FAILED" : entry.status, activeKey: null, jobId: null })) });
      await tx.applicationArtifact.createMany({ data: artifacts.map((entry) => ({ ...entry, manifest: { ...(entry.manifest as object), restored: true } })) });
      for (const entry of browserRuns) {
        const { events, ...record } = entry;
        await tx.browserRun.create({ data: { ...record, snapshot: record.snapshot as Prisma.InputJsonValue, status: ["SUBMITTED", "CANCELLED"].includes(record.status) ? record.status : "CANCELLED", activeKey: null, approvedHash: null, jobId: null, error: "Restored history cannot resume host browser operations.", events: { create: events.map((event) => ({ ...event, data: event.data as Prisma.InputJsonValue })) } } });
      }
      for (const { contacts, ...entry } of [...companyResearch, ...(recruiterFollowups ?? []).map(researchFromFollowup)]) {
        await tx.companyResearch.create({
          data: {
            ...entry,
            // Research under way didn't survive the export: it can be run again.
            status: ["QUEUED", "RUNNING"].includes(entry.status) ? "FAILED" : entry.status,
            jobId: null,
            brief: (entry.brief ?? {}) as Prisma.InputJsonValue,
            sources: (entry.sources ?? []) as Prisma.InputJsonValue,
            followupEmail: (entry.followupEmail ?? Prisma.DbNull) as Prisma.InputJsonValue,
            followupLetter: (entry.followupLetter ?? Prisma.DbNull) as Prisma.InputJsonValue,
            contacts: { create: contacts.map((contact) => ({ ...contact, sources: (contact.sources ?? []) as Prisma.InputJsonValue })) },
          },
        });
      }
      await tx.statusEvent.createMany({
        data: applications.flatMap((application) => application.events.map((event) => ({ ...event, applicationId: application.id }))),
      });
      await tx.document.createMany({
        data: applications.flatMap((application) =>
          application.documents.map((document) => ({
            ...omit(document, "versions"),
            applicationId: application.id,
            units: (document.units ?? []) as Prisma.InputJsonValue,
            trimmed: json(document.trimmed),
            // A theme that isn't here falls back to the base theme.
            themeId: document.themeId && themeIds.has(document.themeId) ? document.themeId : null,
          })),
        ),
      });
      await tx.documentVersion.createMany({
        data: applications.flatMap((application) =>
          application.documents.flatMap((document) =>
            (document.versions ?? []).map((version) => ({ ...version, documentId: document.id, units: version.units as Prisma.InputJsonValue })),
          ),
        ),
      });
      await tx.chatMessage.createMany({
        data: applications.flatMap((application) =>
          application.messages.map((message) => ({ ...message, applicationId: application.id, edits: json(message.edits) })),
        ),
      });
      await tx.note.createMany({
        data: applications.flatMap((application) => application.notes.map((note) => ({ ...note, applicationId: application.id }))),
      });
      // An older file's "Anything I should know?" becomes the application's first fact, as on upgrading (APP-15).
      await tx.fact.createMany({
        data: applications.flatMap((application) => [
          ...(application.facts.length === 0 && application.userNote?.trim()
            ? [{ text: application.userNote.trim(), createdAt: application.createdAt, updatedAt: application.createdAt }]
            : []),
          ...application.facts,
        ].map((fact) => ({ ...fact, applicationId: application.id }))),
      });
      // A posting's application that isn't in the file leaves it unlinked.
      const applicationIds = new Set(applications.map((application) => application.id));
      await tx.posting.createMany({
        data: postings.map((posting) => ({ ...posting, applicationId: posting.applicationId && applicationIds.has(posting.applicationId) ? posting.applicationId : null })),
      });
      await tx.postingSearch.createMany({
        // Postings from files before version 13 have a remote flag instead of work mode, contract and deadline.
        data: searches.map((search) => ({ ...search, query: (search.query ?? {}) as Prisma.InputJsonValue, coverage: json(search.coverage), postings: (Array.isArray(search.postings) ? search.postings.map(upgradeFoundPosting) : []) as Prisma.InputJsonValue })),
      });
      // The job agent's candidates (E16), so what it saw stays seen; a draft that isn't in the file leaves it unlinked.
      await tx.agentCandidate.createMany({
        data: agentCandidates.map((candidate) => ({
          ...candidate,
          reasons: json(candidate.reasons),
          redFlags: json(candidate.redFlags),
          applicationId: candidate.applicationId && applicationIds.has(candidate.applicationId) ? candidate.applicationId : null,
        })),
      });
      // Startups (#222) with what the user did with them; an application that isn't in the file leaves one unlinked.
      await tx.startup.createMany({
        data: startups.map((startup) => ({
          ...startup,
          roles: jsonList(startup.roles),
          emails: jsonList(startup.emails),
          links: jsonList(startup.links),
          reasons: jsonList(startup.reasons),
          applicationId: startup.applicationId && applicationIds.has(startup.applicationId) ? startup.applicationId : null,
        })),
      });
      await tx.startupBlock.createMany({ data: startupBlocks, skipDuplicates: true });
    },
    // A big export takes longer than the default five seconds.
    { timeout: 120_000, maxWait: 10_000 },
  );
}
