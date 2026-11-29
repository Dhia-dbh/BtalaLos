import "server-only";

import { z } from "zod";

import type { Prisma } from "@/generated/prisma/client";
import { defineJob, getJob, isFinished, startJob } from "@/lib/jobs/runner";
import { logServerError } from "@/lib/log";
import { prisma } from "@/lib/prisma";
import { hostResearch } from "@/lib/research/host";
import { loadSettings } from "@/lib/settings-data";

import { ANSWER_SCHEMA, answerSchema, researchPrompt } from "./agent";
import { checkResearch } from "./verify";

// Company research after an application is sent (#company-contacts): the
// research agent looks up the employer and its people, Btalalos checks what
// it found, and the application's card shows the best way to reach them.
// One research runs at a time, started by a timer, so a burst of sent
// applications waits here instead of filling the job queue and the worker.

const json = (value: unknown) => value as Prisma.InputJsonValue;

export const researchCompanyJob = defineJob({
  type: "research-company",
  input: z.object({ applicationId: z.string() }),
  result: z.object({ contacts: z.number().int() }),
  async run({ applicationId }, { id, step, signal }) {
    const application = await prisma.application.findUnique({
      where: { id: applicationId },
      select: { company: true, role: true, title: true, postingText: true, postingUrl: true, applicationType: true, extracted: true },
    });
    if (!application) return { contacts: 0 };
    try {
      await step("Researching the company and its people");
      // A posting's named contact, as reading it found it.
      const named = z.object({ recruiterName: z.string().nullish(), contactName: z.string().nullish() }).safeParse(application.extracted ?? {}).data;
      const raw = await hostResearch(ANSWER_SCHEMA, researchPrompt({
        company: application.company,
        role: application.role || application.title,
        applicationType: application.applicationType === "PHD" ? "PHD" : "JOB",
        postingUrl: application.postingUrl,
        postingText: application.postingText,
        namedContact: named?.recruiterName ?? named?.contactName ?? "",
      }), `company-${id}`, signal);
      await step("Checking what the research agent found");
      const checked = await checkResearch(answerSchema.parse(raw));
      const { researchAi } = await loadSettings();
      await prisma.$transaction(async (tx) => {
        const research = await tx.companyResearch.findUniqueOrThrow({ where: { applicationId }, include: { contacts: { where: { selected: true } } } });
        // A choice the user made for an icon survives a new research when the contact is still there.
        const chosen = new Set(research.contacts.map((contact) => `${contact.channel}:${contact.value}`));
        await tx.companyContact.deleteMany({ where: { researchId: research.id } });
        await tx.companyContact.createMany({
          data: checked.contacts.map((contact) => ({ ...contact, researchId: research.id, sources: json(contact.sources.filter(Boolean)), selected: chosen.has(`${contact.channel}:${contact.value}`) })),
        });
        await tx.companyResearch.update({
          where: { id: research.id },
          data: {
            status: "READY", error: null, website: checked.website, domain: checked.domain, brief: json(checked.brief), sources: json(checked.sources),
            researchedWith: `${researchAi.provider}:${researchAi.model}`, researchedAt: new Date(), revision: { increment: 1 },
          },
        });
      });
      return { contacts: checked.contacts.length };
    } catch (error) {
      await prisma.companyResearch.updateMany({ where: { applicationId }, data: { status: "FAILED", error: error instanceof Error ? error.message.slice(0, 1000) : "The research stopped." } });
      throw error;
    } finally {
      wake?.();
    }
  },
});

let wake: (() => void) | null = null;

/**
 * Queues research for an application: after it was sent (when the setting is
 * on), or on "Research again". The timer starts it.
 */
export async function queueCompanyResearch(applicationId: string, { requested = false } = {}): Promise<void> {
  if (!requested && !(await loadSettings()).researchAfterApplying) return;
  await prisma.companyResearch.upsert({ where: { applicationId }, create: { applicationId, status: "QUEUED" }, update: { status: "QUEUED", error: null } });
  wake?.();
}

/** Starts the next queued research when none is running; marks one whose job ended without it as failed. */
export async function tickCompanyResearch(): Promise<void> {
  const running = await prisma.companyResearch.findFirst({ where: { status: "RUNNING" }, select: { id: true, jobId: true } });
  if (running) {
    const job = running.jobId ? await getJob(running.jobId) : null;
    if (job && !isFinished(job)) return;
    await prisma.companyResearch.updateMany({ where: { id: running.id, status: "RUNNING" }, data: { status: "FAILED", error: job?.error ?? "The research stopped. Research again." } });
  }
  const next = await prisma.companyResearch.findFirst({ where: { status: "QUEUED" }, orderBy: { updatedAt: "asc" }, select: { id: true, applicationId: true } });
  if (!next) return;
  const { count } = await prisma.companyResearch.updateMany({ where: { id: next.id, status: "QUEUED" }, data: { status: "RUNNING" } });
  if (!count) return;
  const jobId = await startJob(researchCompanyJob, { applicationId: next.applicationId }, { key: `company-research:${next.applicationId}`, applicationId: next.applicationId });
  await prisma.companyResearch.update({ where: { id: next.id }, data: { jobId } });
}

const globalForResearch = globalThis as unknown as { companyResearchTimer?: ReturnType<typeof setInterval> };

/** Checks the queue every minute and whenever research is queued or finishes; once per process. */
export function startCompanyResearchSchedule(): void {
  if (globalForResearch.companyResearchTimer) return;
  const tick = () => void tickCompanyResearch().catch((error: unknown) => logServerError("company research", error));
  wake = () => setTimeout(tick, 0);
  globalForResearch.companyResearchTimer = setInterval(tick, 60_000);
  globalForResearch.companyResearchTimer.unref?.();
  tick();
}
