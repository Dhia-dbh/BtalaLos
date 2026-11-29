import { parseArgs } from "node:util";
import { readFile } from "node:fs/promises";

const { values } = parseArgs({ options: {
  country: { type: "string", default: "de" },
  pages: { type: "string", default: "1" },
  limit: { type: "string", default: "50" },
  queries: { type: "string" },
  strict: { type: "boolean", default: false },
} });
const pages = Number(values.pages), limit = Number(values.limit);
if (!/^[a-z]{2}$/.test(values.country) || !Number.isInteger(pages) || pages < 1 || pages > 3 || !Number.isInteger(limit) || limit < 1 || limit > 100) throw new Error("Use a lowercase country code, 1–3 pages and a limit of 1–100.");
const queries = values.queries ? JSON.parse(await readFile(values.queries, "utf8")) : ["", "Research Associate PhD AI ML EEG", "PhD EEG", "Doktorand EEG", "machine learning", "AI engineer", "PhD battery"];
if (!Array.isArray(queries) || queries.length > 12 || !queries.every((query) => typeof query === "string" && query.length <= 200) || queries.length * pages > 24) throw new Error("Provide a JSON list of at most 12 queries with at most 24 total page requests.");
for (const query of queries) {
  const started = performance.now(), ids = new Set(), urls = new Set();
  let returned = 0, withDescription = 0, total = null, error = null, requests = 0;
  const sample = [];
  for (let page = 0; page < pages; page++) {
    const url = new URL("https://freehire.me/api/v1/agent/jobs/search");
    url.search = new URLSearchParams({ q: values.strict && query ? `"${query.replaceAll('"', "")}"` : query, countries: values.country.toUpperCase(), description_format: "text", limit: String(limit), offset: String(page * limit) }).toString();
    try {
      requests++;
      const response = await fetch(url, { signal: AbortSignal.timeout(20000) });
      if (!response.ok) throw new Error(`HTTP ${response.status}`);
      const result = await response.json();
      if (!Array.isArray(result.data) || !Number.isFinite(result.meta?.total) || result.meta?.ignored_params?.length) throw new Error("Unsupported response or ignored filters");
      total = result.meta.total;
      for (const job of result.data) {
        returned++;
        ids.add(job.public_slug);
        if (job.description?.trim()) withDescription++;
        if (job.url) { const link = new URL(job.url); for (const key of [...link.searchParams.keys()]) if (/^(utm_|trk|ref)/i.test(key)) link.searchParams.delete(key); urls.add(`${link.hostname.replace(/^www\./, "")}${link.pathname.replace(/\/$/, "")}${link.search}`); }
        if (sample.length < 5) sample.push({ title: job.title, company: job.company, url: job.url });
      }
      if (result.data.length === 0 || (page + 1) * limit >= total) break;
    } catch (failure) { error = failure.message; break; }
  }
  console.log(JSON.stringify({ at: new Date().toISOString(), provider: "FREEHIRE", country: values.country, query, requireAllTerms: values.strict, requests, reportedTotal: total, returned, uniqueIds: ids.size, uniqueUrls: urls.size, withDescription, latencyMs: Math.round(performance.now() - started), error, sample }));
}
