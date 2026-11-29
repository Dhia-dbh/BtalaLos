import type { Metadata } from "next";

import { isAiConfigured } from "@/lib/ai/config";
import { postingText } from "@/lib/job-search/search";
import { foundFromPosting } from "@/lib/postings";
import { prisma } from "@/lib/prisma";

import { TrackApplication } from "./track-application";

export const metadata: Metadata = { title: "Track application" };

/** An application recorded as it is, without generated documents: most postings are answered on a portal. */
export default async function TrackPage({ searchParams }: PageProps<"/track">) {
  const { posting } = await searchParams;
  const [aiReady, fromFindJobs] = await Promise.all([
    isAiConfigured(),
    // "Track" on Find jobs.
    typeof posting === "string" ? prisma.posting.findUnique({ where: { id: posting } }) : null,
  ]);
  return (
    <TrackApplication
      aiReady={aiReady}
      fromPosting={fromFindJobs && {
        id: fromFindJobs.id,
        text: postingText(foundFromPosting(fromFindJobs)),
        url: fromFindJobs.url,
        title: fromFindJobs.title,
        company: fromFindJobs.company,
        location: fromFindJobs.place,
      }}
    />
  );
}
