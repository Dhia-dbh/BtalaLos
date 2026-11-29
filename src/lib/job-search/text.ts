import "server-only";

import { parse } from "node-html-parser";

import type { EmploymentType, WorkMode } from "@/generated/prisma/enums";

/** Text from a source's field that may hold HTML ("<strong>Developer</strong> &amp; more"), on one line. */
export function plainText(value: string | null | undefined): string {
  if (!value) return "";
  return parse(value).text.replace(/\s+/g, " ").trim();
}

/** A description in light Markdown ("**Bold**", "- items") as plain text, line breaks kept. */
export function fromMarkdown(value: string | null | undefined): string {
  if (!value) return "";
  return value
    .replace(/\r\n?/g, "\n")
    .replace(/\*\*(.+?)\*\*/g, "$1")
    .replace(/__(.+?)__/g, "$1")
    .replace(/\n{3,}/g, "\n\n")
    .trim();
}

/** A source's own work-mode words ("remote", "Hybrid", "on-site", "TELECOMMUTE") as a work mode; null for anything else. */
export function workModeOf(value: string | null | undefined): WorkMode | null {
  const text = (value ?? "").toLowerCase();
  if (/hybrid/.test(text)) return "HYBRID";
  if (/remote|telecommute|full(y)? home ?office/.test(text)) return "REMOTE";
  if (/on.?site|in.?office|office.?based|in.?person/.test(text)) return "ONSITE";
  return null;
}

/** A source's contract words ("Full-time", "FULLTIME", "CONTRACTOR", "part_time", "CDD") as a kind of contract; null for anything else. */
export function employmentTypeOf(value: string | null | undefined): EmploymentType | null {
  const text = (value ?? "").toLowerCase().replace(/[\s_-]+/g, "");
  if (/fulltime|vollzeit|cdi\b/.test(text)) return "FULL_TIME";
  if (/parttime|teilzeit/.test(text)) return "PART_TIME";
  if (/intern|praktik|stage\b/.test(text)) return "INTERNSHIP";
  if (/apprentice|ausbildung|alternance/.test(text)) return "APPRENTICESHIP";
  if (/freelanc|selfemployed/.test(text)) return "FREELANCE";
  if (/temporar|befristet|cdd\b|interim/.test(text)) return "TEMPORARY";
  if (/contract/.test(text)) return "CONTRACT";
  return null;
}
