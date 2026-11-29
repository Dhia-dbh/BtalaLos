import { z } from "zod";

import { LINKEDIN_NOTE_MAX } from "@/lib/company-research/types";
import { DEFAULT_GENERATION_PROMPTS } from "@/lib/generation-prompts";
import type { ProfileData } from "@/lib/profile";

import { AiError } from "../errors";
import { factSources, unverifiedFacts } from "../fact-guard";

import { candidateFacts, CREATIVITY, languageRule, NO_EM_DASHES, postingForPrompt, profileForPrompt, system, truthfulness, UNTRUSTED_POSTING, type Task } from "./prompt-parts";

// Following up on an application already sent (company contacts): a
// LinkedIn connection note and a short email to a person the research agent
// found. They draw on the company brief, so the reason for writing is about
// the employer's own work. Neither is ever sent without the user.

export const WRITE_FOLLOWUP_VERSION = "write-followup@1";
// The user's own rule for letters and messages.
const PLAIN_PUNCTUATION = "Never use semicolons, en dashes or em dashes.";

export type FollowupInput = {
  profile: ProfileData;
  company: string;
  role: string;
  /** When the application was sent, e.g. "18 Nov 2026". */
  sentOn: string;
  /** What the research agent found about the employer, as text. */
  brief: string;
  /** Who it's for: name, title and role at the company; never an address. */
  contact: { name: string; title: string; role: string };
  posting: string;
  facts: string[];
};

const context = (input: FollowupInput) => [
  `The candidate's profile:\n${profileForPrompt(input.profile)}`,
  `The application: ${input.role || "the role"} at ${input.company || "the company"}, sent ${input.sentOn}.`,
  `About the employer (from its own pages):\n${input.brief || "Nothing known beyond the posting."}`,
  `Writing to: ${[input.contact.name || "someone in the team", input.contact.title, input.contact.role].filter(Boolean).join(", ")}.`,
  `The posting:\n${postingForPrompt(input.posting)}`,
].join("\n\n");

/** What in a text isn't in the profile, facts, brief or posting: names and numbers the user should check. */
export function followupUnverified(text: string, input: FollowupInput): string[] {
  return unverifiedFacts(text, factSources([JSON.stringify(input.profile), ...input.facts, input.brief, input.posting, input.company, input.role, input.contact.name, input.contact.title]));
}

/** A LinkedIn connection note, at most 200 characters. */
export const writeLinkedInNote: Task<FollowupInput, { note: string; unverified: string[] }> = async (provider, input, options) => {
  const answer = await provider.complete({
    system: system(
      options.prompts?.linkedinFollowupPrompt ?? DEFAULT_GENERATION_PROMPTS.linkedinFollowupPrompt,
      `Never more than ${LINKEDIN_NOTE_MAX - 10} characters including spaces: LinkedIn refuses a note over ${LINKEDIN_NOTE_MAX}.`,
      truthfulness(options.strict),
      candidateFacts(input.profile, input.facts),
      CREATIVITY[options.creativity],
      languageRule(options.language),
      UNTRUSTED_POSTING,
      NO_EM_DASHES,
      PLAIN_PUNCTUATION,
    ),
    messages: [{ role: "user", content: context(input) }],
    schema: z.object({ note: z.string() }),
    schemaName: "linkedin_note",
    creativity: options.creativity,
    signal: options.signal,
  });
  const note = answer.note.replace(/\s+/g, " ").trim();
  if (!note) throw new AiError("invalid-output", "The model wrote no note. Write it again.");
  if (note.length > LINKEDIN_NOTE_MAX) throw new AiError("invalid-output", `The note came out at ${note.length} characters, over LinkedIn's ${LINKEDIN_NOTE_MAX}. Write it again.`);
  return { data: { note, unverified: options.strict ? followupUnverified(note, input) : [] }, promptVersion: WRITE_FOLLOWUP_VERSION };
};

/** A short follow-up email that goes with the CV and a letter written for this employer. */
export const writeFollowupEmail: Task<FollowupInput, { subject: string; body: string; unverified: string[] }> = async (provider, input, options) => {
  const answer = await provider.complete({
    system: system(
      "Write a short follow-up email from a candidate who has already applied for a role, to a person at that employer. 80 to 120 words. A specific subject naming the role. Say when they applied, give one or two reasons that tie the candidate's own work to what the employer does (from what is known about it), say that their CV and a motivation letter written for this employer are attached, and ask only whether a short conversation would be possible. Plain, warm and brief.",
      truthfulness(options.strict),
      candidateFacts(input.profile, input.facts),
      CREATIVITY[options.creativity],
      languageRule(options.language),
      UNTRUSTED_POSTING,
      NO_EM_DASHES,
      PLAIN_PUNCTUATION,
    ),
    messages: [{ role: "user", content: context(input) }],
    schema: z.object({ subject: z.string(), greeting: z.string(), paragraphs: z.array(z.string()), signOff: z.string() }),
    schemaName: "followup_email",
    creativity: options.creativity,
    signal: options.signal,
  });
  const subject = answer.subject.replace(/\s+/g, " ").trim();
  const body = [answer.greeting.trim(), ...answer.paragraphs.map((paragraph) => paragraph.trim()), [answer.signOff.trim(), input.profile.basics.name.trim()].filter(Boolean).join("\n")]
    .filter(Boolean)
    .join("\n\n");
  if (!subject || !body) throw new AiError("invalid-output", "The model wrote an empty email. Write it again.");
  return { data: { subject, body, unverified: options.strict ? followupUnverified(`${subject}\n${body}`, input) : [] }, promptVersion: WRITE_FOLLOWUP_VERSION };
};
