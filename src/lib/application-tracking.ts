import { z } from "zod";

// Applications tracked without generated documents, and how each one was
// submitted: most postings are answered on the employer's portal, not by email.

export const SUBMISSION_CHANNELS = [
  { value: "PORTAL", label: "Employer portal" },
  { value: "EMAIL", label: "Email" },
  { value: "OTHER", label: "Other" },
] as const;

export const submissionSchema = z.object({
  channel: z.enum(["PORTAL", "EMAIL", "OTHER"]),
  /** Where the application was filled in: the portal's page, or "". */
  url: z.union([z.literal(""), z.url().max(2000).refine((value) => /^https?:\/\//i.test(value), "Use an http(s) link.")]),
  /** The account or email address used on the portal. */
  account: z.string().trim().max(300),
});
export type Submission = z.infer<typeof submissionSchema>;

/** Standard answers reused across application forms (Settings → Application answers). */
export const answerLibrarySchema = z.array(z.object({
  id: z.string().min(1),
  question: z.string().trim().max(4000),
  answer: z.string().max(20000),
})).max(200);
export type LibraryAnswer = z.infer<typeof answerLibrarySchema>[number];

/** Questions pasted from a form, one per line; blank lines and list markers are dropped. */
export function splitQuestions(text: string): string[] {
  return text
    .split(/\r?\n/)
    .map((line) => line.replace(/^\s*(?:[-*•]|\d+[.)])\s+/, "").trim())
    .filter(Boolean);
}
