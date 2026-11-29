import "server-only";

import { z } from "zod";

import type { JobSourceAdapter, RequestContext } from "./adapter";
import { jobSearchError } from "./errors";
import { isoDate, matchingPostings } from "./feeds";
import { requestJson } from "./http";
import { safeLink, type FoundPosting, type SearchPage, type SearchQuery } from "./search";
import { plainText } from "./text";

// Remote OK's public API: its whole list of remote jobs in one answer, the
// first entry being its terms. Those ask for a link back naming Remote OK as
// the source (SOURCE_INFO), and it wants a User-Agent.

const BASE = "https://remoteok.com";
const maybeText = z.string().nullish();
const jobSchema = z.object({
  id: z.union([z.number(), z.string()]),
  position: maybeText,
  company: maybeText,
  location: maybeText,
  tags: z.array(z.string()).nullish(),
  description: maybeText,
  epoch: z.number().nullish(),
  date: maybeText,
  url: maybeText,
  salary_min: z.number().nullish(),
  salary_max: z.number().nullish(),
});

function salaryOf(job: z.output<typeof jobSchema>): string {
  const amounts = [job.salary_min, job.salary_max].filter((value): value is number => Boolean(value));
  return amounts.length ? `USD ${[...new Set(amounts)].map((value) => value.toLocaleString("en-US")).join("–")} a year` : "";
}

export function postingFromJob(job: z.output<typeof jobSchema>): FoundPosting {
  return {
    source: "REMOTEOK",
    externalId: String(job.id).slice(0, 500),
    title: plainText(job.position).slice(0, 500),
    company: plainText(job.company).slice(0, 300),
    place: plainText(job.location).slice(0, 300),
    workMode: "REMOTE",
    employmentType: null,
    deadline: null,
    salary: salaryOf(job),
    postedAt: isoDate(job.date ?? job.epoch),
    url: safeLink(job.url).slice(0, 2000),
    via: "",
    description: [plainText(job.description), (job.tags ?? []).join(", ")].filter(Boolean).join("\n\n").slice(0, 100_000),
    complete: true,
  };
}

async function jobs(context: RequestContext): Promise<FoundPosting[]> {
  const url = new URL(`${context.baseUrl ?? BASE}/api`);
  const answer = z.array(z.unknown()).safeParse(await requestJson("REMOTEOK", url, { headers: { "user-agent": "Btalalos (self-hosted job application manager)" }, signal: context.signal }));
  if (!answer.success) throw jobSearchError("changed", "REMOTEOK");
  return answer.data.flatMap((item) => {
    const job = jobSchema.safeParse(item);
    return job.success && job.data.position ? [postingFromJob(job.data)] : [];
  });
}

export const remoteok: JobSourceAdapter<"REMOTEOK"> = {
  source: "REMOTEOK",
  async search(query: SearchQuery, _credentials, _next, context = {}): Promise<SearchPage> {
    return { postings: matchingPostings(await jobs(context), query), next: null };
  },
  details: async (posting) => posting.description || null,
  async test(_credentials, context = {}) {
    await jobs(context);
  },
};
