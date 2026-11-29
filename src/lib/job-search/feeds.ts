import "server-only";

import { POSTED_WITHIN, type FoundPosting, type SearchQuery } from "./search";

// Sources that hand over their whole list (remote-job feeds, company boards)
// are searched here, on the server: every word of the keywords in the title,
// company or text, posted within the chosen time, and remote only when asked.

/** The most postings a feed search keeps, newest first. */
export const FEED_LIMIT = 100;

export function matchingPostings(postings: FoundPosting[], query: SearchQuery, { place = false, now = Date.now() } = {}): FoundPosting[] {
  const terms = query.keywords.toLowerCase().split(/\s+/).filter(Boolean);
  const days = POSTED_WITHIN.find((option) => option.value === query.postedWithin)?.days ?? null;
  const where = query.place.trim().toLowerCase();
  return postings
    .filter((posting) => {
      const text = `${posting.title} ${posting.company} ${posting.description}`.toLowerCase();
      if (!terms.every((term) => text.includes(term))) return false;
      if (days !== null && (!posting.postedAt || now - Date.parse(posting.postedAt) > days * 86_400_000)) return false;
      if (query.remoteOnly && posting.workMode !== "REMOTE") return false;
      if (place && where && posting.workMode !== "REMOTE" && !posting.place.toLowerCase().includes(where)) return false;
      return true;
    })
    .sort((a, b) => Date.parse(b.postedAt ?? "") - Date.parse(a.postedAt ?? "") || 0)
    .slice(0, FEED_LIMIT);
}

/** An ISO date-time from a feed's date, or null when it isn't one. */
export function isoDate(value: string | number | null | undefined): string | null {
  if (value === null || value === undefined || value === "") return null;
  const time = typeof value === "number" ? (value < 1e12 ? value * 1000 : value) : Date.parse(value);
  return Number.isNaN(time) ? null : new Date(time).toISOString();
}
