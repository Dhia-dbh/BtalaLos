import "server-only";

import { z } from "zod";

import { AiError } from "@/lib/ai/errors";
import { documentRows } from "@/lib/application-create";
import { extractedSchema, matchSchema } from "@/lib/application-data";
import { readJson } from "@/lib/application-documents";
import { applicationTypeSchema } from "@/lib/application-type";
import { prisma } from "@/lib/prisma";
import { loadProfile } from "@/lib/profile-data";
import { loadSettings } from "@/lib/settings-data";

import { readPostingJob } from "./read-posting";
import { defineJob } from "./runner";
import { writeDocumentsJob } from "./write-documents";

/** Keyed per application, so its page finds a writing under way after a reload. */
export const documentsJobKey = (applicationId: string) => `documents:${applicationId}`;

/**
 * "Write CV and letter" on a tracked application: reads the posting when it
 * wasn't read yet, writes the documents as New application does, and adds
 * them to the application. An application that has documents keeps them.
 */
export const addDocumentsJob = defineJob({
  type: "add-documents",
  input: z.object({ applicationId: z.string().min(1) }),
  result: z.object({ applicationId: z.string() }),
  async run({ applicationId }, context) {
    const application = await prisma.application.findUniqueOrThrow({
      where: { id: applicationId },
      include: { documents: { select: { kind: true } }, facts: { select: { text: true } } },
    });
    if (application.documents.some((document) => document.kind !== "EMAIL")) return { applicationId };
    const posting = application.postingText.trim();
    if (!posting) throw new AiError("config", "Add the posting's text in Overview before writing documents.");

    let extracted = readJson(extractedSchema, application.extracted);
    let match = readJson(matchSchema, application.match);
    let versions: { extractedWith: string; matchedWith: string } | null = null;
    if (!extracted || !match) {
      const reading = await readPostingJob.run({ posting }, context);
      ({ extracted, match } = reading);
      versions = { extractedWith: reading.extractedWith, matchedWith: reading.matchedWith };
    }
    const orNull = (value: string) => value || null;
    const documents = await writeDocumentsJob.run({
      readJobId: context.id,
      applicationType: applicationTypeSchema.catch("JOB").parse(application.applicationType),
      posting,
      extracted: { ...extracted, company: orNull(application.company), role: orNull(application.role), location: orNull(application.location) },
      match,
      tone: application.tone,
      note: application.facts.map((fact) => fact.text).join("\n").slice(0, 2000),
    }, context);

    const [settings, profile] = await Promise.all([loadSettings(), loadProfile()]);
    const language = application.language || settings.docLanguage || extracted.language || "English";
    await prisma.$transaction(async (tx) => {
      if (await tx.document.count({ where: { applicationId, kind: { not: "EMAIL" } } })) return;
      for (const row of documentRows(documents, { company: application.company, location: application.location, language }, settings, profile)) {
        await tx.document.create({ data: { applicationId, ...row } });
      }
      await tx.application.update({
        where: { id: applicationId },
        data: { language, ...(versions ? { extracted, match, ...versions } : {}) },
      });
    });
    return { applicationId };
  },
});
