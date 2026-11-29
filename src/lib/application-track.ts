import "server-only";

import { ApplicationStatus, JobStatus } from "@/generated/prisma/enums";
import { ActionError } from "@/lib/action";
import type { ApplicationDetails } from "@/lib/application-create";
import type { Submission } from "@/lib/application-tracking";
import type { ApplicationType } from "@/lib/application-type";
import { readPostingJob } from "@/lib/jobs/read-posting";
import { prisma } from "@/lib/prisma";
import { loadSettings } from "@/lib/settings-data";
import { applyStatusChange } from "@/lib/status-changes";

// Tracking an application without generated documents: most postings are
// answered on the employer's portal, so the application is recorded as it
// is, and documents can be written later from its page.

export type TrackInput = {
  applicationType: ApplicationType;
  details: ApplicationDetails;
  /** A checked http(s) link, or "". */
  postingUrl: string;
  postingText: string;
  /** The read-posting job whose result fills extracted and match, when the posting was read. */
  readJobId: string | null;
  /** The Find jobs posting it was tracked from (E14-8). */
  postingId: string | null;
  submission: Submission;
  /** Already submitted: the application is moved to Sent. */
  applied: boolean;
};

const CLAIMED = "application:";

/** Creates the tracked application; tracking again from the same reading returns the one that exists. */
export async function createTrackedApplication({ applicationType, details, postingUrl, postingText, readJobId, postingId, submission, applied }: TrackInput): Promise<string> {
  const settings = await loadSettings();
  const reading = readJobId ? await finishedReading(readJobId) : null;

  const created = await prisma.$transaction(async (tx) => {
    if (readJobId) {
      const { count } = await tx.job.updateMany({ where: { id: readJobId, key: null }, data: { key: `${CLAIMED}pending` } });
      if (count === 0) {
        const claimed = await tx.job.findUniqueOrThrow({ where: { id: readJobId }, select: { key: true } });
        if (claimed.key?.startsWith(CLAIMED) && claimed.key !== `${CLAIMED}pending`) return { id: claimed.key.slice(CLAIMED.length), isNew: false };
        throw new ActionError("This application is already being saved.");
      }
    }
    const application = await tx.application.create({
      data: {
        applicationType,
        title: details.title || [details.role, details.company].filter(Boolean).join(" · ") || "Untitled application",
        company: details.company,
        role: details.role,
        location: details.location,
        mode: details.mode,
        salary: details.salary,
        deadline: details.deadline ? new Date(`${details.deadline}T00:00:00Z`) : null,
        postingUrl,
        postingText,
        tone: settings.defaultTone,
        language: settings.docLanguage ?? reading?.extracted.language ?? "",
        submission,
        ...(reading ? { extracted: reading.extracted, extractedWith: reading.extractedWith, match: reading.match, matchedWith: reading.matchedWith } : {}),
      },
      select: { id: true },
    });
    if (readJobId) await tx.job.update({ where: { id: readJobId }, data: { key: `${CLAIMED}${application.id}`, applicationId: application.id } });
    if (postingId) await tx.posting.updateMany({ where: { id: postingId, applicationId: null }, data: { applicationId: application.id } });
    return { id: application.id, isNew: true };
  });

  if (created.isNew && applied) await applyStatusChange(prisma, created.id, ApplicationStatus.SENT);
  return created.id;
}

async function finishedReading(id: string) {
  const job = await prisma.job.findUnique({ where: { id } });
  if (!job || job.type !== readPostingJob.type || job.status !== JobStatus.DONE) throw new ActionError("That reading of the posting is no longer available. Read the posting again.");
  return readPostingJob.result.parse(job.result);
}
