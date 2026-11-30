import "server-only";

import type { Prisma } from "@/generated/prisma/client";
import { ActionError } from "@/lib/action";
import { getAiProvider } from "@/lib/ai";
import { isAiConfigured } from "@/lib/ai/config";
import { loadTaskOptions } from "@/lib/ai/task-options";
import { writeCoverLetter, writeFollowupEmail, writeLinkedInNote } from "@/lib/ai/tasks";
import type { FollowupInput } from "@/lib/ai/tasks/write-followup";
import { extractedOf, matchSchema, unitsSchema } from "@/lib/application-data";
import { calendarDay } from "@/lib/application-documents";
import { formatCalendarDate } from "@/lib/dates";
import { newFrame, withFrame } from "@/lib/letter-frame";
import { FOLLOWUP_LETTER_ROLE, followupLetterView, type FollowupLetterView } from "@/lib/preparation/followup";
import { latestPackage } from "@/lib/preparation/service";
import { verifiedBytes } from "@/lib/preparation/storage";
import { prisma } from "@/lib/prisma";
import { loadFactTexts, loadProfile } from "@/lib/profile-data";
import { loadSettings } from "@/lib/settings-data";

import { briefText, researchView, type ResearchView } from "./data";
import { roleLabel } from "./types";

// Following up with a contact the research found: a LinkedIn note to copy,
// a short email with the CV and a letter written for this employer. The
// email goes through the mail backend chosen in Settings and always waits
// for review; LinkedIn is never written to.

const json = (value: unknown) => value as Prisma.InputJsonValue;

export type ContactsView = ResearchView & {
  followup: {
    documentMode: "NATIVE" | "LATEX";
    /** Whether there's a CV to attach: the package's, or the tailored resume. */
    hasCv: boolean;
    /** A native application's follow-up letter was written. */
    nativeLetter: boolean;
    /** A LaTeX application's letter versions, last run and base branch. */
    latex: FollowupLetterView | null;
  };
};

/** The Contacts panel: the research, and where the follow-up stands. */
export async function contactsView(applicationId: string): Promise<ContactsView> {
  const research = await researchView(applicationId);
  const application = await prisma.application.findUniqueOrThrow({
    where: { id: applicationId },
    select: { documentMode: true, packageProfileId: true, companyResearch: { select: { followupLetter: true } }, _count: { select: { documents: { where: { kind: "RESUME" } } } } },
  });
  const pack = application.packageProfileId ? await latestPackage(applicationId) : null;
  return {
    ...research,
    followup: {
      documentMode: application.documentMode,
      hasCv: Boolean((pack?.manifest as { cv?: string } | undefined)?.cv) || application._count.documents > 0,
      nativeLetter: Boolean(application.companyResearch?.followupLetter),
      latex: application.documentMode === "LATEX" ? await followupLetterView(applicationId) : null,
    },
  };
}

async function followupInput(applicationId: string, contactId: string): Promise<{ input: FollowupInput; type: "JOB" | "PHD" }> {
  if (!(await isAiConfigured())) throw new ActionError("Choose an AI provider in Settings → AI provider first.");
  const application = await prisma.application.findUnique({
    where: { id: applicationId },
    select: { company: true, role: true, title: true, postingText: true, sentAt: true, applicationType: true, companyResearch: { include: { contacts: { where: { id: contactId } } } } },
  });
  if (!application) throw new ActionError("That application no longer exists.");
  const contact = application.companyResearch?.contacts[0];
  if (!contact) throw new ActionError("That contact is no longer there. Reload the page.");
  const type = application.applicationType === "PHD" ? "PHD" : "JOB";
  const view = await researchView(applicationId);
  return {
    type,
    input: {
      profile: await loadProfile(),
      company: application.company,
      role: application.role || application.title,
      sentOn: application.sentAt ? formatCalendarDate(application.sentAt) : "recently",
      brief: briefText(view.brief),
      contact: { name: contact.name, title: contact.title, role: roleLabel(contact.role, type) },
      posting: application.postingText,
      facts: [...(await loadFactTexts(null)), ...(await loadFactTexts(applicationId))],
    },
  };
}

/** "Write LinkedIn note": at most 200 characters, kept with the research. */
export async function draftLinkedInNote(applicationId: string, contactId: string): Promise<{ note: string; unverified: string[] }> {
  const { input, type } = await followupInput(applicationId, contactId);
  const { data } = await writeLinkedInNote(await getAiProvider("writeLinkedInNote"), input, await loadTaskOptions(type));
  await prisma.companyResearch.update({ where: { applicationId }, data: { linkedinNote: data.note } });
  return data;
}

/** "Write follow-up email": subject and message, kept with the research. */
export async function draftFollowupEmail(applicationId: string, contactId: string): Promise<{ subject: string; body: string; unverified: string[] }> {
  const { input, type } = await followupInput(applicationId, contactId);
  const { data } = await writeFollowupEmail(await getAiProvider("writeFollowupEmail"), input, await loadTaskOptions(type));
  await prisma.companyResearch.update({ where: { applicationId }, data: { followupEmail: json({ subject: data.subject, body: data.body }) } });
  return data;
}

/**
 * A native application's follow-up letter: written like its cover letter,
 * with what's known about the employer, framed with today's date. The
 * application's own letter is left as it was sent.
 */
export async function draftNativeFollowupLetter(applicationId: string, instructions = ""): Promise<void> {
  if (!(await isAiConfigured())) throw new ActionError("Choose an AI provider in Settings → AI provider first.");
  const application = await prisma.application.findUniqueOrThrow({ where: { id: applicationId } });
  const letter = await prisma.document.findFirst({ where: { applicationId, kind: "COVER_LETTER" } });
  if (!letter) throw new ActionError("Write the application's CV and letter first: the follow-up letter takes the letter's design.");
  const view = await researchView(applicationId);
  if (view.status === "NONE") throw new ActionError("Research the company first: the letter is written for what it does.");
  const [profile, settings] = await Promise.all([loadProfile(), loadSettings()]);
  const facts = [...(await loadFactTexts(null)), ...(await loadFactTexts(applicationId)), ...(instructions.trim() ? [`For this letter: ${instructions.trim()}`] : [])];
  const { data } = await writeCoverLetter(await getAiProvider("writeCoverLetter"), {
    profile, extracted: extractedOf(application), match: matchSchema.safeParse(application.match).data ?? null, tone: application.tone, facts, posting: application.postingText, companyBrief: briefText(view.brief),
  }, await loadTaskOptions(application.applicationType === "PHD" ? "PHD" : "JOB"));
  const units = withFrame(data, newFrame({ basics: profile.basics, company: application.company, location: application.location, date: calendarDay(), dateFormat: settings.dateFormat, lang: undefined }));
  await prisma.companyResearch.update({ where: { applicationId }, data: { followupLetter: json(units) } });
}

/** The follow-up letter's units, when one was written for a native application. */
export async function nativeFollowupLetter(applicationId: string) {
  const research = await prisma.companyResearch.findUnique({ where: { applicationId }, select: { followupLetter: true } });
  return research?.followupLetter ? unitsSchema.parse(research.followupLetter) : null;
}

/** The latest LaTeX follow-up letter's PDF, as the follow-up letter preparation compiled it. */
export async function latexFollowupLetter(applicationId: string) {
  return prisma.applicationArtifact.findFirst({ where: { applicationId, role: FOLLOWUP_LETTER_ROLE }, orderBy: { version: "desc" } });
}

/**
 * "Send for review": the email with the CV and the follow-up letter, through
 * the chosen mail backend. It waits in Automation for approval, like any
 * outreach.
 */
export async function sendFollowup(applicationId: string, { contactId, subject, body }: { contactId: string; subject: string; body: string }) {
  const contact = await prisma.companyContact.findFirst({ where: { id: contactId, channel: "EMAIL", research: { applicationId } } });
  if (!contact) throw new ActionError("Choose an email contact from the list.");
  const application = await prisma.application.findUniqueOrThrow({ where: { id: applicationId }, select: { documentMode: true, packageProfileId: true } });
  const { renderPdf } = await import("@/lib/pdf/render");
  const settings = await loadSettings();
  const profile = await loadProfile();
  const base = profile.basics.name.trim().replace(/[^\p{L}\p{N}]+/gu, "_") || "Application";
  const renderedAttachments: { fileName: string; data: Uint8Array }[] = [];
  const artifactIds: string[] = [];

  // The CV as it was sent: the package's CV, or the tailored resume.
  const pack = application.packageProfileId ? await latestPackage(applicationId) : null;
  const cvId = pack ? (pack.manifest as { cv?: string }).cv : undefined;
  if (cvId) artifactIds.push(cvId);
  else if (await prisma.document.findFirst({ where: { applicationId, kind: "RESUME" }, select: { id: true } })) renderedAttachments.push({ fileName: `${base}_CV.pdf`, data: await renderPdf(`/print/resume/${applicationId}`) });
  else throw new ActionError("This application has no CV to attach yet.");

  const latex = await latexFollowupLetter(applicationId);
  if (latex) renderedAttachments.push({ fileName: `${base}_Motivation_letter.pdf`, data: await verifiedBytes(latex) });
  else if (await nativeFollowupLetter(applicationId)) renderedAttachments.push({ fileName: `${base}_Motivation_letter.pdf`, data: await renderPdf(`/print/followup/${applicationId}`) });
  else throw new ActionError("Write the follow-up letter first.");

  await prisma.companyResearch.update({ where: { applicationId }, data: { followupEmail: json({ subject, body }) } });
  const { startMailRun } = await import("@/lib/browser/service");
  const recipient = contact.name ? `${contact.name.replace(/[<>\r\n"]/g, "")} <${contact.value}>` : contact.value;
  return startMailRun({ applicationId, kind: "outreach", to: recipient, subject, body, artifactIds, renderedAttachments, transport: settings.gmailBackend });
}
