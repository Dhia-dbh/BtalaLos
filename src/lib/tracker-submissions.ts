import "server-only";

import { z } from "zod";

import { ApplicationStatus } from "@/generated/prisma/enums";
import { createTrackedApplication } from "@/lib/application-track";
import { submissionSchema, type Submission } from "@/lib/application-tracking";
import { SUBMISSION_CONFIRMED } from "@/lib/browser/confirmation";
import { deadlineText, linkKey, WORK_MODE_LABELS } from "@/lib/job-search/search";
import { prisma } from "@/lib/prisma";
import { applyStatusChange } from "@/lib/status-changes";

// Submissions the tracker browser extension saw on a portal outside Btalalos
// (extension/tracker). Each one is matched to an existing application, which
// moves to Sent, or recorded as a new tracked application.

const httpUrl = z.url().max(2000).refine((value) => /^https?:\/\//i.test(value), "Use an http(s) link.");
const text = z.string().trim().max(300).default("");

export const detectedSubmissionSchema = z.object({
  /** Pages of this application, the posting first and the form last. */
  urls: z.array(httpUrl).min(1).max(10),
  /** The page that confirmed the submission. */
  pageUrl: httpUrl,
  title: text,
  company: text,
  role: text,
  /** Confirmation text from the page. */
  evidence: z.string().max(1000).default(""),
  /** Recorded with the extension's button rather than detected. */
  manual: z.boolean().default(false),
}).refine((value) => value.manual || SUBMISSION_CONFIRMED.test(value.evidence), { error: "The page text does not confirm a submission.", path: ["evidence"] });
export type DetectedSubmission = z.infer<typeof detectedSubmissionSchema>;

export type RecordedSubmission = { applicationId: string; created: boolean; changed: boolean };

const same = (a: string, b: string) => a.trim().toLowerCase() === b.trim().toLowerCase();

export async function recordDetectedSubmission(input: DetectedSubmission): Promise<RecordedSubmission> {
  const keys = new Set([...input.urls, input.pageUrl].map(linkKey).filter(Boolean));
  const submission: Submission = { channel: "PORTAL", url: input.urls.at(-1)!, account: "" };
  const applications = await prisma.application.findMany({
    where: { archivedAt: null },
    select: { id: true, status: true, company: true, role: true, postingUrl: true, submission: true, extracted: true },
    orderBy: { updatedAt: "desc" },
  });
  const links = (app: (typeof applications)[number]) => [
    app.postingUrl,
    submissionSchema.safeParse(app.submission).data?.url ?? "",
    z.object({ applicationUrl: z.string().nullish() }).safeParse(app.extracted).data?.applicationUrl ?? "",
  ];
  // A link match first; otherwise a draft for the same company and role, e.g.
  // one made from a job board posting and submitted on the employer's portal.
  const match = applications.find((app) => links(app).some((link) => keys.has(linkKey(link))))
    ?? (input.company && input.role
      ? applications.find((app) => app.status === ApplicationStatus.DRAFT && same(app.company, input.company) && same(app.role, input.role))
      : undefined);

  if (!match) {
    // A posting opened in Chrome from Find jobs: the application starts from what it said.
    const opened = (await prisma.posting.findMany({ where: { openedAt: { not: null }, applicationId: null }, orderBy: { openedAt: "desc" } }))
      .find((posting) => keys.has(linkKey(posting.url)));
    const applicationId = await createTrackedApplication({
      applicationType: "JOB",
      details: {
        title: input.title,
        company: opened?.company || input.company,
        role: opened?.title || input.role,
        location: opened?.place ?? "",
        mode: opened?.workMode ? WORK_MODE_LABELS[opened.workMode] : "",
        salary: opened?.salary ?? "",
        deadline: deadlineText(opened?.deadline ?? null) ?? "",
      },
      postingUrl: opened?.url || input.urls[0],
      postingText: opened?.description ?? "",
      readJobId: null,
      postingId: opened?.id ?? null,
      submission,
      applied: true,
    });
    return { applicationId, created: true, changed: true };
  }

  let changed = false;
  if (!submissionSchema.safeParse(match.submission).data?.url) {
    await prisma.application.update({ where: { id: match.id }, data: { submission } });
    changed = true;
  }
  if (match.status === ApplicationStatus.DRAFT) {
    changed = (await applyStatusChange(prisma, match.id, ApplicationStatus.SENT)).outcome === "changed" || changed;
  }
  return { applicationId: match.id, created: false, changed };
}
