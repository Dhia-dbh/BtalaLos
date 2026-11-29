import "server-only";

import type { ContactChannel, ContactCheck, ContactRole } from "@/generated/prisma/enums";
import { fetchHtml } from "@/lib/posting-fetch";
import { robotsAllowed } from "@/lib/startups/robots";
import { companySite, domainOf, emailLabel, emailOnDomain, findEmails, htmlToText } from "@/lib/startups/text";

import type { ResearchAnswer } from "./agent";
import { gitHubProfile, linkedInProfile } from "./types";

// Btalalos checks what the research agent reports before keeping it. An
// email counts when it's on the employer's domain and on the page cited for
// it; a guess is only made from the pattern of such an address. A GitHub
// profile is checked with GitHub; a LinkedIn profile can't be opened, so it's
// kept as cited. Everything else is dropped.

export type CheckedContact = {
  name: string;
  title: string;
  role: ContactRole;
  channel: ContactChannel;
  value: string;
  check: ContactCheck;
  sources: string[];
  patternFrom: string;
};
export type CheckedResearch = {
  website: string;
  domain: string;
  brief: { summary: string; products: string[]; teams: string[]; stack: string[]; values: string[]; sources: string[] };
  sources: { url: string; checked: boolean }[];
  contacts: CheckedContact[];
};

const MAX_PAGES = 12;
const httpLink = (value: string | null | undefined) => {
  try {
    const url = new URL(value ?? "");
    return url.protocol === "https:" || url.protocol === "http:" ? url.href : "";
  } catch {
    return "";
  }
};

/** Addresses Cloudflare hides as data-cfemail="…": the first byte is the key, XORed into the rest. */
export function cloudflareEmails(html: string): string[] {
  return [...html.matchAll(/data-cfemail="([0-9a-f]+)"/gi)].map(([, hex]) => {
    const key = parseInt(hex.slice(0, 2), 16);
    let email = "";
    for (let index = 2; index < hex.length; index += 2) email += String.fromCharCode(parseInt(hex.slice(index, index + 2), 16) ^ key);
    return email.toLowerCase();
  });
}

const PATTERNS: Record<string, (first: string, last: string) => string> = {
  "first.last": (first, last) => `${first}.${last}`,
  firstlast: (first, last) => `${first}${last}`,
  "f.last": (first, last) => `${first[0]}.${last}`,
  flast: (first, last) => `${first[0]}${last}`,
  first_last: (first, last) => `${first}_${last}`,
  "first-last": (first, last) => `${first}-${last}`,
  "last.first": (first, last) => `${last}.${first}`,
  first: (first) => first,
};

/** An address pattern, and whether it spells ä, ö, ü as ae, oe, ue (German addresses mostly do). */
export type EmailPattern = { format: string; umlauts: boolean };

/** First and last name as an address would write them: no accents, lower case. */
export function nameParts(name: string, umlauts = false): { first: string; last: string } | null {
  const spelled = umlauts ? name.replace(/[äöü]/gi, (letter) => `${letter.normalize("NFD")[0]}e`) : name;
  const words = spelled.replace(/ß/g, "ss").normalize("NFD").replace(/\p{M}/gu, "").toLowerCase().replace(/[^a-z\s-]/g, " ").split(/[\s-]+/).filter(Boolean);
  return words.length >= 2 ? { first: words[0], last: words.at(-1)! } : null;
}

/** Which pattern made a person's address ("first.last"), or null when none of the known ones did. */
export function emailPattern(name: string, email: string): EmailPattern | null {
  const local = email.split("@")[0];
  for (const umlauts of [false, true]) {
    const parts = nameParts(name, umlauts);
    const format = parts && Object.entries(PATTERNS).find(([, make]) => make(parts.first, parts.last) === local)?.[0];
    if (format) return { format, umlauts };
  }
  return null;
}

export function guessedEmail(name: string, { format, umlauts }: EmailPattern, domain: string): string | null {
  const parts = nameParts(name, umlauts);
  const make = PATTERNS[format];
  return parts && make ? `${make(parts.first, parts.last)}@${domain}` : null;
}

type Pages = Map<string, Promise<string | null>>;

/** A cited page's HTML, read once, within robots.txt; null when it can't be read. */
function pageOf(pages: Pages, url: string): Promise<string | null> {
  const link = httpLink(url);
  if (!link) return Promise.resolve(null);
  if (!pages.has(link)) {
    if (pages.size >= MAX_PAGES) return Promise.resolve(null);
    pages.set(link, (async () => {
      if (!(await robotsAllowed(link))) return null;
      const page = await fetchHtml(link);
      return page.ok ? page.html : null;
    })());
  }
  return pages.get(link)!;
}

async function onPage(pages: Pages, url: string | null, email: string): Promise<boolean> {
  if (!url) return false;
  const html = await pageOf(pages, url);
  if (!html) return false;
  return findEmails(`${html}\n${htmlToText(html)}`).includes(email) || cloudflareEmails(html).includes(email);
}

/** Checks a GitHub login with GitHub: true when it exists, false when it doesn't, null when GitHub didn't say. */
async function gitHubUser(profile: string): Promise<boolean | null> {
  try {
    const response = await fetch(`https://api.github.com/users/${profile.split("/").at(-1)}`, { headers: { accept: "application/vnd.github+json", "user-agent": "Btalalos" }, signal: AbortSignal.timeout(10_000) });
    if (response.ok) return true;
    return response.status === 404 ? false : null;
  } catch {
    return null;
  }
}

export async function checkResearch(answer: ResearchAnswer): Promise<CheckedResearch> {
  const website = companySite(httpLink(answer.website));
  const domain = website ? domainOf(website) : "";
  const pages: Pages = new Map();
  const contacts: CheckedContact[] = [];
  const add = (contact: CheckedContact) => {
    if (!contacts.some((known) => known.channel === contact.channel && known.value === contact.value)) contacts.push(contact);
  };
  const publishedOnDomain = async (email: string | null, source: string | null) => {
    const address = (email ?? "").trim().toLowerCase();
    return /^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(address) && emailOnDomain(address, domain) && (await onPage(pages, source, address)) ? address : null;
  };

  const verifiedPeople: { name: string; email: string }[] = [];
  for (const person of answer.people) {
    const base = { name: person.name.trim().slice(0, 200), title: person.title.trim().slice(0, 300), role: person.role, patternFrom: "" };
    const email = await publishedOnDomain(person.email, person.emailSource);
    if (email) {
      add({ ...base, channel: "EMAIL", value: email, check: "VERIFIED", sources: [httpLink(person.emailSource)] });
      if (base.name) verifiedPeople.push({ name: base.name, email });
    }
    const linkedin = person.linkedin ? linkedInProfile(person.linkedin) : null;
    if (linkedin) add({ ...base, channel: "LINKEDIN", value: linkedin, check: "CITED", sources: [httpLink(person.linkedinSource)].filter(Boolean) });
    const github = person.github ? gitHubProfile(person.github) : null;
    if (github) {
      const exists = await gitHubUser(github);
      if (exists !== false) add({ ...base, channel: "GITHUB", value: github, check: exists ? "VERIFIED" : "CITED", sources: [] });
    }
  }

  // The employer's own hiring address, such as jobs@, reaches its recruiters.
  for (const published of answer.publishedEmails) {
    const email = await publishedOnDomain(published.email, published.source);
    if (email && emailLabel(email) === "Hiring") add({ name: "", title: "Hiring address", role: "RECRUITER", channel: "EMAIL", value: email, check: "VERIFIED", sources: [httpLink(published.source)], patternFrom: "" });
  }

  // A guess only from a pattern the employer's own published address shows.
  const shown = verifiedPeople.map((person) => ({ ...person, pattern: emailPattern(person.name, person.email) })).find((person) => person.pattern);
  if (shown && domain) {
    for (const person of answer.people) {
      if (!person.name.trim() || contacts.some((contact) => contact.channel === "EMAIL" && contact.name === person.name.trim())) continue;
      const guess = guessedEmail(person.name, shown.pattern!, domain);
      if (guess) add({ name: person.name.trim().slice(0, 200), title: person.title.trim().slice(0, 300), role: person.role, channel: "EMAIL", value: guess, check: "GUESSED", sources: [], patternFrom: shown.email });
    }
  }

  const list = (items: string[], max: number) => items.map((item) => item.trim()).filter(Boolean).slice(0, max);
  const citedSources = [...new Set([...answer.brief.sources, ...answer.people.flatMap((person) => [person.emailSource, person.linkedinSource]), ...answer.publishedEmails.map((entry) => entry.source)].map((source) => httpLink(source)).filter(Boolean))];
  const checked = new Set([...pages.keys()].filter(Boolean));
  return {
    website,
    domain,
    brief: {
      summary: answer.brief.summary.trim().slice(0, 4000),
      products: list(answer.brief.products, 12),
      teams: list(answer.brief.teams, 12),
      stack: list(answer.brief.stack, 30),
      values: list(answer.brief.values, 12),
      sources: list(answer.brief.sources.map((source) => httpLink(source)), 20),
    },
    sources: citedSources.slice(0, 40).map((url) => ({ url, checked: checked.has(url) })),
    contacts,
  };
}
