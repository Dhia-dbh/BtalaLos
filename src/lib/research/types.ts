import { z } from "zod";

// The research agent (scripts/application-worker/host-actions.mjs research):
// a host CLI with web search and page reading only. Shared by Settings and
// the server.

export const researchAiSchema = z.object({
  provider: z.enum(["claude", "codex"]),
  model: z.string().trim().min(1).max(100),
  effort: z.enum(["minimal", "low", "medium", "high", "xhigh"]),
});
export type ResearchAi = z.infer<typeof researchAiSchema>;
export const DEFAULT_RESEARCH_AI: ResearchAi = { provider: "claude", model: "sonnet", effort: "medium" };

/** A job board the agent searches: a search page to start from, {keywords} filled in. */
export const discoveryBoardSchema = z.object({
  name: z.string().trim().min(1).max(100),
  url: z.string().trim().max(500).refine((url) => /^https:\/\/[^\s]+$/.test(url) && !/linkedin\.com/i.test(url), "Use an https address, and not LinkedIn."),
});
export type DiscoveryBoard = z.infer<typeof discoveryBoardSchema>;

// The boards the earlier Claude Code sessions searched by hand; search pages
// to start from, which the agent follows through each site.
export const DEFAULT_DISCOVERY_BOARDS: DiscoveryBoard[] = [
  { name: "HelloWork", url: "https://www.hellowork.com/fr-fr/emploi/recherche.html?k={keywords}&d=d3" },
  { name: "France Travail", url: "https://candidat.francetravail.fr/offres/recherche?motsCles={keywords}&emission=3" },
  { name: "EU-Startups", url: "https://www.eu-startups.com/jobs/?search_keywords={keywords}" },
  { name: "Berlin Startup Jobs", url: "https://berlinstartupjobs.com/?s={keywords}" },
  { name: "get in IT", url: "https://www.get-in-it.de/jobsuche?query={keywords}" },
  { name: "werk.nl", url: "https://www.werk.nl/werkzoekenden/vacatures/?zoekterm={keywords}" },
  { name: "Wellfound", url: "https://wellfound.com/jobs?q={keywords}" },
  { name: "Keejob", url: "https://www.keejob.com/offres-emploi/?keywords={keywords}" },
  { name: "Tanitjobs", url: "https://www.tanitjobs.com/jobs/?keyword={keywords}" },
  { name: "Bayt", url: "https://www.bayt.com/en/international/jobs/{keywords}-jobs/" },
];

/** A saved set of the research agent's search fields (Find jobs → Research agent), picked from a list. */
export const discoveryProfileSchema = z.object({
  id: z.string().min(1).max(100),
  name: z.string().trim().min(1).max(80),
  keywords: z.string().trim().min(1).max(200),
  /** ISO codes in lower case; none for anywhere. */
  countries: z.array(z.string().regex(/^[a-z]{2}$/)).max(10),
  maxAgeDays: z.number().int().min(1).max(30),
  /** Board names; ones no longer in Settings are skipped when the profile is picked. */
  boards: z.array(z.string().min(1).max(100)).max(30),
});
export type DiscoveryProfile = z.infer<typeof discoveryProfileSchema>;

/** Words a found posting's title must have one of (none: any title) and must not have. */
export const titleRulesSchema = z.object({
  include: z.array(z.string().trim().min(1).max(60)).max(60),
  exclude: z.array(z.string().trim().min(1).max(60)).max(60),
});
export type TitleRules = z.infer<typeof titleRulesSchema>;
// The title filter of the earlier sessions (filt.py).
export const DEFAULT_TITLE_RULES: TitleRules = {
  include: ["software", "developer", "engineer", "machine learning", "ML", "AI", "LLM", "Python", "backend", "full stack", "fullstack", "NLP", "computer vision", "data scientist"],
  exclude: ["senior", "lead", "staff", "principal", "manager", "architect", "intern", "working student", "Werkstudent", "apprentice", "Ausbildung", "thesis", "freelance", "CDD", "sales", "electrical", "mechanical"],
};

/** Whether a title passes the rules: one included word (when there are any), no excluded word, whole words only. */
export function titleAllowed(title: string, rules: TitleRules): boolean {
  const has = (word: string) => new RegExp(`(^|[^\\p{L}\\p{N}])${word.replace(/[.*+?^${}()|[\]\\]/g, "\\$&")}($|[^\\p{L}\\p{N}])`, "iu").test(title);
  return (rules.include.length === 0 || rules.include.some(has)) && !rules.exclude.some(has);
}
