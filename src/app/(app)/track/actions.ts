"use server";

import { revalidatePath } from "next/cache";
import { z } from "zod";

import { action, ActionError } from "@/lib/action";
import { isAiConfigured } from "@/lib/ai/config";
import { createTrackedApplication } from "@/lib/application-track";
import { submissionSchema } from "@/lib/application-tracking";
import { applicationTypeSchema } from "@/lib/application-type";
import { readPostingJob } from "@/lib/jobs/read-posting";
import { startJob } from "@/lib/jobs/runner";

/** "Read with AI": the same reading as New application, for the details to fill in. */
export const startTrackReading = action(
  z.object({ posting: z.string().trim().min(1, "Paste the posting's text first.").max(100_000) }),
  async ({ posting }) => {
    if (!(await isAiConfigured())) throw new ActionError("Choose an AI provider in Settings → AI provider first, or fill in the details yourself.");
    return startJob(readPostingJob, { posting });
  },
);

/** "Track application": saves it without documents, and as sent when it was already submitted. */
export const trackApplication = action(
  z.object({
    applicationType: applicationTypeSchema,
    details: z.object({
      title: z.string().trim().max(300),
      company: z.string().trim().min(1, "Enter the company.").max(200),
      role: z.string().trim().min(1, "Enter the role.").max(200),
      location: z.string().trim().max(200),
      mode: z.string().trim().max(200),
      salary: z.string().trim().max(200),
      deadline: z.union([z.literal(""), z.iso.date()]),
    }),
    postingUrl: z.union([z.literal(""), z.url().max(2000).refine((value) => /^https?:\/\//i.test(value), "Use an http(s) link.")]),
    postingText: z.string().trim().max(100_000),
    readJobId: z.string().min(1).nullable(),
    postingId: z.string().min(1).max(100).nullable(),
    submission: submissionSchema,
    applied: z.boolean(),
  }),
  async (input, { toast }) => {
    const id = await createTrackedApplication(input);
    revalidatePath("/", "layout");
    toast(input.applied ? "Tracked as sent." : "Tracked as a draft.");
    return id;
  },
);
