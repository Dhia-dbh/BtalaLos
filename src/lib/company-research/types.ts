import type { ContactChannel, ContactCheck, ContactRole } from "@/generated/prisma/enums";

// Company contacts (CompanyResearch, CompanyContact): who to reach after an
// application is sent, in the user's order of preference. Shared by the
// server and the screens.

/** People to reach, most useful first. */
export const ROLE_ORDER: readonly ContactRole[] = ["RECRUITER", "TALENT_ACQUISITION", "LEAD_DEVELOPER", "CEO"];
/** Ways to reach them, most useful first: also the order of the icons. */
export const CHANNEL_ORDER: readonly ContactChannel[] = ["EMAIL", "LINKEDIN", "GITHUB"];

export function roleLabel(role: ContactRole, applicationType: "JOB" | "PHD" = "JOB"): string {
  if (role === "LEAD_DEVELOPER") return applicationType === "PHD" ? "Group leader" : "Lead developer";
  return { RECRUITER: "Recruiter", TALENT_ACQUISITION: "Talent acquisition", CEO: "CEO" }[role];
}
/** LinkedIn's limit for a connection note. */
export const LINKEDIN_NOTE_MAX = 200;

export const CHANNEL_LABELS: Record<ContactChannel, string> = { EMAIL: "Email", LINKEDIN: "LinkedIn", GITHUB: "GitHub" };
export const CHECK_LABELS: Record<ContactCheck, string> = { VERIFIED: "Verified", GUESSED: "Guessed", CITED: "From search" };

export type ContactView = {
  id: string;
  name: string;
  title: string;
  role: ContactRole;
  channel: ContactChannel;
  value: string;
  check: ContactCheck;
  sources: string[];
  patternFrom: string;
  selected: boolean;
};

/**
 * The contact behind each channel's icon: the one the user chose, else the
 * first by role order. A guessed email never makes the Gmail icon, and an
 * email address only counts once it was found on a page.
 */
export function bestContacts<C extends Pick<ContactView, "role" | "channel" | "check" | "selected" | "name">>(contacts: readonly C[]): Partial<Record<ContactChannel, C>> {
  const best: Partial<Record<ContactChannel, C>> = {};
  for (const channel of CHANNEL_ORDER) {
    const usable = contacts.filter((contact) => contact.channel === channel && (channel !== "EMAIL" || contact.check === "VERIFIED"));
    const chosen = usable.find((contact) => contact.selected)
      ?? [...usable].sort((a, b) => ROLE_ORDER.indexOf(a.role) - ROLE_ORDER.indexOf(b.role) || Number(Boolean(b.name)) - Number(Boolean(a.name)))[0];
    if (chosen) best[channel] = chosen;
  }
  return best;
}

/** Where a channel's icon leads: Gmail's compose window for an email, else the profile. */
export function channelHref({ channel, value }: Pick<ContactView, "channel" | "value">): string {
  return channel === "EMAIL" ? `https://mail.google.com/mail/?view=cm&fs=1&to=${encodeURIComponent(value)}` : value;
}

/** A LinkedIn person profile in one form, https://www.linkedin.com/in/<slug>/; null for anything else. */
export function linkedInProfile(value: string): string | null {
  try {
    const url = new URL(value);
    if (url.protocol !== "https:" || url.username || url.password || url.port || !/(^|\.)linkedin\.com$/i.test(url.hostname) || !/^\/in\/[^/]+\/?$/.test(url.pathname)) return null;
    return `https://www.linkedin.com${url.pathname.replace(/\/$/, "")}/`;
  } catch {
    return null;
  }
}

/** A GitHub user's profile, https://github.com/<login>; null for anything else, repositories included. */
export function gitHubProfile(value: string): string | null {
  try {
    const url = new URL(value);
    const login = url.pathname.replace(/^\/|\/$/g, "");
    if (url.protocol !== "https:" || !/^(www\.)?github\.com$/i.test(url.hostname) || !/^[a-z\d](?:[a-z\d]|-(?=[a-z\d])){0,38}$/i.test(login)) return null;
    if (["orgs", "about", "features", "topics", "collections", "sponsors", "marketplace", "pricing", "enterprise", "login", "join"].includes(login.toLowerCase())) return null;
    return `https://github.com/${login}`;
  } catch {
    return null;
  }
}
