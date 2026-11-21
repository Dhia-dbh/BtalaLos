import { z } from "zod";

export const recruiterCandidateSchema = z.object({ title: z.string().max(1000), url: z.url().max(2000).refine((url) => linkedInProfile(url) !== null, "Use a LinkedIn person-profile URL."), description: z.string().max(5000) });
export type RecruiterCandidate = z.infer<typeof recruiterCandidateSchema>;
export type RecruiterDraft = { id: string; candidates: RecruiterCandidate[]; selectedUrl: string; message: string; query: string; revision: number; updatedAt: string };

export function linkedInProfile(value: string): string | null {
  try {
    const url = new URL(value);
    if (url.protocol !== "https:" || url.username || url.password || url.port || !/(^|\.)linkedin\.com$/i.test(url.hostname) || !/^\/in\/[^/]+\/?$/.test(url.pathname)) return null;
    return `https://www.linkedin.com${url.pathname.replace(/\/$/, "")}/`;
  } catch { return null; }
}

export function recruiterSearchQuery(company: string, name: string): string {
  const quoted = (value: string) => `"${value.replace(/["\\\r\n]/g, " ").trim()}"`;
  return `site:linkedin.com/in/ ${quoted(company)} ${name.trim() ? quoted(name) : '(recruiter OR "talent acquisition")'}`;
}
