import "server-only";

import { z } from "zod";

import { ActionError } from "@/lib/action";
import { prisma } from "@/lib/prisma";

import { ROLE_ORDER, type ContactView } from "./types";

// Reading and changing an application's company research for its page.

const strings = z.array(z.string()).catch([]);
const briefSchema = z.object({
  summary: z.string().catch(""), products: strings, teams: strings, stack: strings, values: strings, sources: strings,
}).catch({ summary: "", products: [], teams: [], stack: [], values: [], sources: [] });
export type CompanyBrief = z.infer<typeof briefSchema>;
export const parseBrief = (value: unknown) => briefSchema.parse(value ?? {});

/** The brief as text for a prompt. */
export function briefText(brief: CompanyBrief): string {
  return [
    brief.summary,
    brief.products.length && `Products or research: ${brief.products.join(", ")}`,
    brief.teams.length && `Teams: ${brief.teams.join(", ")}`,
    brief.stack.length && `Stack and methods: ${brief.stack.join(", ")}`,
    brief.values.length && `Values and mission: ${brief.values.join(", ")}`,
  ].filter(Boolean).join("\n");
}

export type ResearchView = {
  applicationType: "JOB" | "PHD";
  status: "NONE" | "QUEUED" | "RUNNING" | "READY" | "FAILED";
  error: string | null;
  website: string;
  brief: CompanyBrief;
  researchedAt: string | null;
  linkedinNote: string;
  followupEmail: { subject: string; body: string } | null;
  contacts: ContactView[];
};

export async function researchView(applicationId: string): Promise<ResearchView> {
  const application = await prisma.application.findUnique({
    where: { id: applicationId },
    select: { applicationType: true, companyResearch: { include: { contacts: true } } },
  });
  if (!application) throw new ActionError("That application no longer exists.");
  const research = application.companyResearch;
  const contacts = (research?.contacts ?? [])
    .map((contact) => ({ ...contact, sources: strings.parse(contact.sources).filter(Boolean) }))
    .sort((a, b) => ROLE_ORDER.indexOf(a.role) - ROLE_ORDER.indexOf(b.role) || a.name.localeCompare(b.name));
  return {
    applicationType: application.applicationType === "PHD" ? "PHD" : "JOB",
    status: (research?.status as ResearchView["status"]) ?? "NONE",
    error: research?.error ?? null,
    website: research?.website ?? "",
    brief: parseBrief(research?.brief),
    researchedAt: research?.researchedAt?.toISOString() ?? null,
    linkedinNote: research?.linkedinNote ?? "",
    followupEmail: z.object({ subject: z.string(), body: z.string() }).nullable().catch(null).parse(research?.followupEmail ?? null),
    contacts: contacts.map(({ id, name, title, role, channel, value, check, sources, patternFrom, selected }) => ({ id, name, title, role, channel, value, check, sources, patternFrom, selected })),
  };
}

async function contactOf(applicationId: string, contactId: string) {
  const contact = await prisma.companyContact.findFirst({ where: { id: contactId, research: { applicationId } } });
  if (!contact) throw new ActionError("That contact is no longer there. Reload the page.");
  return contact;
}

/** "Use for the icon": this contact stands for its channel on the application's card. */
export async function selectContact(applicationId: string, contactId: string): Promise<void> {
  const contact = await contactOf(applicationId, contactId);
  await prisma.$transaction([
    prisma.companyContact.updateMany({ where: { researchId: contact.researchId, channel: contact.channel }, data: { selected: false } }),
    prisma.companyContact.update({ where: { id: contact.id }, data: { selected: true } }),
  ]);
}

export async function deleteContact(applicationId: string, contactId: string): Promise<void> {
  const contact = await contactOf(applicationId, contactId);
  await prisma.companyContact.delete({ where: { id: contact.id } });
}
