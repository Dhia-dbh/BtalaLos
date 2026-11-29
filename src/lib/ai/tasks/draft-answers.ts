import { z } from "zod";

import type { Extracted } from "@/lib/application-data";
import type { LibraryAnswer } from "@/lib/application-tracking";
import type { ProfileData } from "@/lib/profile";

import { guardSources, unverifiedFacts } from "../fact-guard";

import {
  applicationFacts,
  candidateFacts,
  CREATIVITY,
  languageRule,
  NO_EM_DASHES,
  postingForPrompt,
  profileForPrompt,
  system,
  truthfulness,
  UNTRUSTED_POSTING,
  type Task,
} from "./prompt-parts";

export const DRAFT_ANSWERS_VERSION = "draft-answers@1";

const answerSchema = z.object({ answers: z.array(z.object({ id: z.string(), answer: z.string() })) });

export type DraftAnswersInput = {
  profile: ProfileData;
  extracted: Extracted | null;
  posting: string;
  /** What the candidate tells the AI for this application (APP-15). */
  facts: string[];
  /** The candidate's standard answers, reused where a question asks the same. */
  library: LibraryAnswer[];
  questions: { id: string; question: string }[];
};

export type DraftedAnswer = { id: string; answer: string; unverified: string[] };

/**
 * Answers to an application form's questions, from the profile, the posting
 * and the candidate's standard answers. A question the material can't answer
 * gets an empty answer rather than a guess. In strict mode, names and numbers
 * no source backs are listed with each answer.
 */
export const draftAnswers: Task<DraftAnswersInput, DraftedAnswer[]> = async (provider, { profile, extracted, posting, facts, library, questions }, options) => {
  const result = await provider.complete({
    system: system(
      "You fill in a job application form for the candidate. Answer each question in the first person, as the candidate, concisely and specifically for this employer. Reuse a standard answer when a question asks the same thing, adapted to the question. For questions about personal data the material doesn't contain (salary expectations, start date, notice period, work permit, availability), answer with an empty string. Return one answer per question id.",
      truthfulness(options.strict),
      candidateFacts(profile, facts),
      CREATIVITY[options.creativity],
      languageRule(options.language),
      UNTRUSTED_POSTING,
      NO_EM_DASHES,
    ),
    messages: [
      {
        role: "user",
        content: [
          `The candidate's profile:\n${profileForPrompt(profile)}`,
          extracted && `The job:\n${JSON.stringify({ title: extracted.title, company: extracted.company, role: extracted.role }, null, 2)}`,
          applicationFacts(facts),
          library.length > 0 && `The candidate's standard answers:\n${JSON.stringify(library.map(({ question, answer }) => ({ question, answer })), null, 2)}`,
          posting.trim() && `The posting:\n${postingForPrompt(posting)}`,
          `The form's questions:\n${JSON.stringify(questions, null, 2)}`,
        ]
          .filter(Boolean)
          .join("\n\n"),
      },
    ],
    schema: answerSchema,
    schemaName: "form_answers",
    creativity: options.creativity,
    signal: options.signal,
  });

  const sources = guardSources(profile, extracted, posting, [...facts, ...library.map((entry) => entry.answer)]);
  const byId = new Map(result.answers.map((entry) => [entry.id, entry.answer.trim()]));
  return {
    data: questions.map(({ id }) => {
      const answer = byId.get(id) ?? "";
      return { id, answer, unverified: options.strict && answer ? unverifiedFacts(answer, sources) : [] };
    }),
    promptVersion: DRAFT_ANSWERS_VERSION,
  };
};
