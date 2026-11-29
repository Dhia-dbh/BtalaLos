import "server-only";

import { cancelApplicationJobs } from "@/lib/jobs/runner";
import { prisma } from "@/lib/prisma";

/**
 * Deletes an application with its documents and their versions, chat,
 * notes, status history and background jobs, whose inputs and results hold
 * the posting and the documents too (the database cascades). Says whether it
 * was there. Git branches and exported folders on disk are left alone.
 */
export async function removeApplication(id: string): Promise<boolean> {
  await cancelApplicationJobs(id);
  const { count } = await prisma.application.deleteMany({ where: { id } });
  return count > 0;
}
