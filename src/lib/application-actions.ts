"use server";

import { revalidatePath } from "next/cache";
import { z } from "zod";

import { action, ActionError } from "@/lib/action";
import { AiError } from "@/lib/ai/errors";
import { safeLink } from "@/lib/job-search/search";
import { removeApplication } from "@/lib/application-remove";
import { prisma } from "@/lib/prisma";

// Archiving and deleting an application (E9-5, LST-8), from its page, a
// card or a table row.

const GONE = "That application no longer exists.";

// The list, the dashboard and the application all show it.
const refreshEverything = () => revalidatePath("/", "layout");

/**
 * Archives an application, or brings it back. Archived ones leave the board
 * but still count on the dashboard. Tidying up isn't news, so "Updated"
 * stays as it was.
 */
export const setArchived = action(z.object({ id: z.string().min(1), archived: z.boolean() }), async ({ id, archived }) => {
  const current = await prisma.application.findUnique({ where: { id }, select: { updatedAt: true } });
  if (!current) throw new ActionError(GONE);
  await prisma.application.update({
    where: { id },
    data: { archivedAt: archived ? new Date() : null, updatedAt: current.updatedAt },
  });
  refreshEverything();
  return null;
});

/** Deletes an application and everything that belongs to it (removeApplication). */
export const deleteApplication = action(z.object({ id: z.string().min(1) }), async ({ id }) => {
  if (!(await removeApplication(id))) throw new ActionError(GONE);
  refreshEverything();
  return null;
});

/**
 * "Open in Chrome": the application's portal link, or else its posting, as a
 * tab in the shared Chrome where the user's logins are.
 */
export const openApplicationInChrome = action(z.object({ id: z.string().min(1) }), async ({ id }, { toast }) => {
  const application = await prisma.application.findUnique({ where: { id }, select: { postingUrl: true, extracted: true, submission: true } });
  if (!application) throw new ActionError(GONE);
  const portal = z.object({ applicationUrl: z.string().nullish() }).safeParse(application.extracted).data?.applicationUrl;
  const submitted = z.object({ url: z.string() }).safeParse(application.submission).data?.url;
  const url = [portal, application.postingUrl, submitted].map((link) => safeLink(link)).find(Boolean);
  if (!url) throw new ActionError("This application has no posting or portal link to open.");
  const { hostBrowser } = await import("@/lib/browser/service");
  try {
    await hostBrowser("open-tabs", { profile: "portals", urls: [url] }, AbortSignal.timeout(60_000));
  } catch (error) {
    if (error instanceof AiError) throw new ActionError(error.message);
    throw error;
  }
  toast("Opened in Chrome.");
  return null;
});
