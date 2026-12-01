import { z } from "zod";

import type { WorkMode } from "@/generated/prisma/enums";
import { countryCodeFor, EU_EEA } from "@/lib/job-search/countries";
import { WORK_MODE_LABELS } from "@/lib/job-search/search";

// Which branch of the LaTeX project an application's sources and its
// follow-up letter (company contacts) start from: the user keeps one base CV
// and letter per kind of job. The rules are fixed and checked in this order;
// their branches and letter files are edited in Settings → LaTeX project.

export const FOLLOWUP_RULES = ["PHD", "TUNISIA", "REMOTE", "EU_ONSITE"] as const;
export const followupRuleSchema = z.enum(FOLLOWUP_RULES);
export type FollowupRule = (typeof FOLLOWUP_RULES)[number];
export const FOLLOWUP_RULE_LABELS: Record<FollowupRule, string> = {
  PHD: "PhD",
  TUNISIA: "Job in Tunisia",
  REMOTE: "Remote job",
  EU_ONSITE: "On-site or hybrid job in the EU/EEA",
};

const texPath = z.string().trim().min(1).max(500).regex(/^(?!\/)(?!.*(?:^|\/)\.\.(?:\/|$))[^\\\x00-\x1f]+\.tex$/);
export const followupTemplateSchema = z.object({
  rule: z.enum(FOLLOWUP_RULES),
  baseRef: z.string().trim().min(1).max(200).regex(/^(?!-)[\w./-]+$/),
  letterPath: texPath,
});
export type FollowupTemplate = z.infer<typeof followupTemplateSchema>;
export const followupTemplatesSchema = z
  .array(followupTemplateSchema)
  .length(FOLLOWUP_RULES.length)
  .refine((templates) => FOLLOWUP_RULES.every((rule) => templates.some((template) => template.rule === rule)), "Give each rule one branch.");

const LETTER = "BenHamouda_Dhia-Motivation_letter.tex";
export const DEFAULT_FOLLOWUP_TEMPLATES: FollowupTemplate[] = [
  { rule: "PHD", baseRef: "base/phd", letterPath: LETTER },
  { rule: "TUNISIA", baseRef: "base/jobs-tn", letterPath: LETTER },
  { rule: "REMOTE", baseRef: "base/jobs", letterPath: LETTER },
  { rule: "EU_ONSITE", baseRef: "base/jobs-eu", letterPath: LETTER },
];

export type FollowupTarget = {
  applicationType: string;
  /** The kind chosen or detected when the application was created; decides alone when set. */
  baseRule?: string | null;
  /** The application's place, e.g. "Hannover, Germany". */
  location: string;
  /** The application's work arrangement as written; "Remote", "Hybrid" or "On-site" when it came from a posting. */
  mode: string;
  /** The posting it was opened from, if any. */
  posting: { place: string; workMode: WorkMode | null } | null;
};

/** The country named in a place, last part first ("Hannover, Germany" → "de"); "" when none is. */
function countryOf(...places: string[]): string {
  for (const place of places)
    for (const part of place.split(",").reverse()) {
      const code = countryCodeFor(part.trim());
      if (code) return code;
    }
  return "";
}

function workModeOf({ mode, posting }: FollowupTarget): WorkMode | null {
  if (posting?.workMode) return posting.workMode;
  const label = Object.entries(WORK_MODE_LABELS).find(([, text]) => text.toLowerCase() === mode.trim().toLowerCase());
  return label ? (label[0] as WorkMode) : null;
}

/** The rule an application falls under, or null when its country or work mode doesn't decide it: the user picks then. */
export function followupRule(target: FollowupTarget): FollowupRule | null {
  if (target.baseRule) return followupRuleSchema.parse(target.baseRule);
  if (target.applicationType === "PHD") return "PHD";
  const country = countryOf(target.location, target.posting?.place ?? "");
  if (country === "tn") return "TUNISIA";
  const workMode = workModeOf(target);
  if (workMode === "REMOTE") return "REMOTE";
  if ((workMode === "ONSITE" || workMode === "HYBRID") && EU_EEA.has(country)) return "EU_ONSITE";
  return null;
}

export function followupTemplate(target: FollowupTarget, templates: readonly FollowupTemplate[]): FollowupTemplate | null {
  const rule = followupRule(target);
  return templates.find((template) => template.rule === rule) ?? null;
}

/** The rule a Find jobs posting falls under (a PhD by its title), or null when its place and work mode don't decide it. */
export function postingRule(posting: { title: string; place: string; workMode: WorkMode | null }): FollowupRule | null {
  return followupRule({ applicationType: /\b(ph\.?\s?d|doctoral|doktorand)/i.test(posting.title) ? "PHD" : "JOB", location: "", mode: "", posting });
}
