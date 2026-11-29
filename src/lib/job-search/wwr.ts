import "server-only";

import { parse } from "node-html-parser";

import type { JobSourceAdapter, RequestContext } from "./adapter";
import { isoDate, matchingPostings } from "./feeds";
import { requestText } from "./http";
import { safeLink, type FoundPosting, type SearchPage, type SearchQuery } from "./search";
import { employmentTypeOf, plainText } from "./text";

// We Work Remotely's public RSS feed of all remote jobs. Each item's title is
// "Company: Role". Its feeds ask for a link back (SOURCE_INFO).

const BASE = "https://weworkremotely.com";

const escaped = (text: string) => text.replace(/&/g, "&amp;").replace(/</g, "&lt;").replace(/>/g, "&gt;");

export function postingsFromFeed(xml: string): FoundPosting[] {
  // An HTML parser reads RSS well enough once CDATA is written as text,
  // except that <link> is a void element in HTML: the guid holds the same address.
  const text = xml.replace(/<!\[CDATA\[([\s\S]*?)\]\]>/g, (_, inner: string) => escaped(inner));
  return parse(text).querySelectorAll("item").flatMap((item) => {
    const field = (name: string) => item.querySelector(name)?.text.trim() ?? "";
    const url = safeLink(field("guid"));
    if (!url) return [];
    const [company, ...role] = field("title").split(":");
    return [{
      source: "WEWORKREMOTELY" as const,
      externalId: url.slice(0, 500),
      title: plainText(role.length ? role.join(":") : company).slice(0, 500),
      company: role.length ? plainText(company).slice(0, 300) : "",
      place: plainText(field("region")).slice(0, 300),
      workMode: "REMOTE" as const,
      employmentType: employmentTypeOf(field("type")),
      deadline: null,
      salary: "",
      postedAt: isoDate(field("pubDate")),
      url: url.slice(0, 2000),
      via: "",
      description: plainText(field("description")).slice(0, 100_000),
      complete: true,
    }];
  });
}

async function jobs(context: RequestContext): Promise<FoundPosting[]> {
  return postingsFromFeed(await requestText("WEWORKREMOTELY", new URL(`${context.baseUrl ?? BASE}/remote-jobs.rss`), { signal: context.signal }));
}

export const weworkremotely: JobSourceAdapter<"WEWORKREMOTELY"> = {
  source: "WEWORKREMOTELY",
  async search(query: SearchQuery, _credentials, _next, context = {}): Promise<SearchPage> {
    return { postings: matchingPostings(await jobs(context), query), next: null };
  },
  details: async (posting) => posting.description || null,
  async test(_credentials, context = {}) {
    await jobs(context);
  },
};
