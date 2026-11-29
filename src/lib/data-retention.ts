import "server-only";

import { ApplicationStatus } from "@/generated/prisma/enums";
import { removeApplication } from "@/lib/application-remove";
import { prisma } from "@/lib/prisma";
import { loadSettings } from "@/lib/settings-data";

// What's deleted on its own, as chosen in Settings → Your data: found
// contacts after some days, and applications never sent once left unchanged
// for some days. Both default to keeping contacts, and to 14 days for drafts.

const DAY_MS = 24 * 60 * 60 * 1000;

/** Deletes contacts found more than the chosen days ago; returns how many. */
export async function sweepContacts(now = new Date()): Promise<number> {
  const { contactRetentionDays: days } = await loadSettings();
  if (!days) return 0;
  const { count } = await prisma.companyContact.deleteMany({ where: { createdAt: { lt: new Date(now.getTime() - days * DAY_MS) } } });
  return count;
}

/**
 * Deletes applications never sent (still Draft, no sent date) whose last
 * change, theirs or their documents', notes', preparations' or browser runs',
 * is older than the chosen days. One with a preparation or browser run under
 * way stays. Returns how many went.
 */
export async function sweepUnsentDrafts(now = new Date()): Promise<number> {
  const { draftRetentionDays: days } = await loadSettings();
  if (!days) return 0;
  const cutoff = now.getTime() - days * DAY_MS;
  const drafts = await prisma.application.findMany({
    where: { status: ApplicationStatus.DRAFT, sentAt: null, updatedAt: { lt: new Date(cutoff) } },
    select: {
      id: true,
      updatedAt: true,
      documents: { select: { updatedAt: true } },
      notes: { select: { updatedAt: true } },
      preparations: { select: { status: true, createdAt: true, finishedAt: true } },
      browserRuns: { select: { activeKey: true, updatedAt: true } },
    },
  });
  let removed = 0;
  for (const draft of drafts) {
    if (draft.preparations.some((run) => ["QUEUED", "RUNNING"].includes(run.status)) || draft.browserRuns.some((run) => run.activeKey)) continue;
    const last = Math.max(
      draft.updatedAt.getTime(),
      ...draft.documents.map((document) => document.updatedAt.getTime()),
      ...draft.notes.map((note) => note.updatedAt.getTime()),
      ...draft.preparations.map((run) => (run.finishedAt ?? run.createdAt).getTime()),
      ...draft.browserRuns.map((run) => run.updatedAt.getTime()),
    );
    if (last < cutoff && (await removeApplication(draft.id))) removed++;
  }
  return removed;
}
