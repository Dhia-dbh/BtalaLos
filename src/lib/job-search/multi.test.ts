import { describe, expect, it, vi } from "vitest";
import { EMPTY_QUERY, type FoundPosting, type JobSource, type SearchSource } from "./search";
import { JobSearchError } from "./errors";
import { searchAcross } from "./multi";
const posting = (source: JobSource, id: string, url: string): FoundPosting => ({ source, externalId: id, title: "Researcher", company: "Example", place: "Berlin", workMode: null, employmentType: null, deadline: null, salary: "", postedAt: null, url, via: "", description: "Research in EEG", complete: true });
const query = { ...EMPTY_QUERY, country: "de", keywords: "EEG", alternatives: ["neural decoding"], sources: ["FREEHIRE", "JSEARCH"] as SearchSource[] };

describe("multi-source searches", () => {
  it("runs explicit alternatives separately, deduplicates URLs and continues each live stream", async () => {
    const search = vi.fn(async (source: JobSource) => ({ postings: [posting(source, `${source}-1`, `https://careers.example/42?utm_source=${source}`)], total: 100, next: source === "JSEARCH" ? "cursor:2" : null }));
    const first = await searchAcross(query, "FREEHIRE", null, search);
    expect(search).toHaveBeenCalledTimes(4);
    expect(first.postings).toHaveLength(1);
    expect(first.coverage).toHaveLength(4);
    search.mockClear();
    await searchAcross(query, "FREEHIRE", first.next, search);
    expect(search).toHaveBeenCalledTimes(2);
    expect(search.mock.calls.every(([source]) => source === "JSEARCH")).toBe(true);
  });
  it("returns successful sources and reports failures explicitly", async () => {
    const page = await searchAcross(query, "FREEHIRE", null, async (source) => {
      if (source === "JSEARCH") throw new JobSearchError("quota", "JSearch quota reached");
      return { postings: [], next: null, total: 0 };
    });
    expect(page.coverage?.filter((entry) => entry.error)).toHaveLength(2);
    expect(page.next).toBeNull();
  });
  it("does not turn a complete provider outage into an empty successful search", async () => {
    await expect(searchAcross(query, "FREEHIRE", null, async () => { throw new JobSearchError("unavailable", "Source unavailable"); })).rejects.toThrow("Source unavailable");
  });
  it("stops repeated cursors and rejects continuation from a different query", async () => {
    const first = await searchAcross({ ...query, alternatives: [], sources: ["FREEHIRE"] }, "FREEHIRE", null, async () => ({ postings: [], next: "offset:50" }));
    const second = await searchAcross({ ...query, alternatives: [], sources: ["FREEHIRE"] }, "FREEHIRE", first.next, async () => ({ postings: [], next: "offset:50" }));
    expect(second.next).toBeNull();
    expect(second.coverage?.[0].error).toMatch(/repeated/);
    await expect(searchAcross({ ...query, keywords: "batteries", alternatives: [] }, "FREEHIRE", first.next, async () => ({ postings: [], next: null }))).rejects.toThrow(/no longer matches/);
  });
});
