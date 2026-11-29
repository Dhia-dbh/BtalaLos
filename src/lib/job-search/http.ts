import "server-only";

import { jobSearchError } from "./errors";
import type { JobSource } from "./search";

// Requests to job sources (E14-1). Each source has a fixed host, so unlike
// fetching a posting (src/lib/posting-fetch.ts) there's no address to guard;
// requests are still limited in time and size.

export const REQUEST_TIMEOUT_MS = 60_000;
const MAX_BYTES = 5 * 1024 * 1024;

type RequestOptions = { headers?: Record<string, string>; signal?: AbortSignal; method?: "GET" | "POST"; body?: string };

/** GETs JSON from a source (or POSTs, with `body`), turning every failure into a JobSearchError. */
export async function requestJson(source: JobSource, url: URL, options: RequestOptions = {}): Promise<unknown> {
  const text = await requestText(source, url, { ...options, headers: { accept: "application/json", ...options.headers } });
  try {
    return JSON.parse(text) as unknown;
  } catch {
    throw jobSearchError("changed", source, { detail: `${url.pathname}: not JSON` });
  }
}

/** The answer's text, such as an RSS feed, with the same limits and errors as requestJson. */
export async function requestText(
  source: JobSource,
  url: URL,
  { headers = {}, signal, method = "GET", body }: RequestOptions = {},
): Promise<string> {
  const timeout = AbortSignal.timeout(REQUEST_TIMEOUT_MS);
  let response: Response;
  try {
    response = await fetch(url, {
      method,
      body,
      headers,
      signal: signal ? AbortSignal.any([signal, timeout]) : timeout,
      cache: "no-store",
    });
  } catch (error) {
    const reason = timeout.aborted ? "timed out" : ((error as { cause?: { code?: string } }).cause?.code ?? "request failed");
    throw jobSearchError("unavailable", source, { detail: `${url.pathname}: ${reason}` });
  }

  const detail = `${url.pathname}: HTTP ${response.status}`;
  if (response.status === 401 || response.status === 403) throw jobSearchError("key", source, { detail });
  if (response.status === 429) throw jobSearchError("quota", source, { detail });
  if (!response.ok) throw jobSearchError(response.status >= 500 ? "unavailable" : "changed", source, { detail });

  const text = await readLimited(response, MAX_BYTES);
  if (text === null) throw jobSearchError("changed", source, { detail: `${url.pathname}: answer over ${MAX_BYTES} bytes` });
  return text;
}

/** The body as text, or null when it's bigger than `limit` bytes. */
async function readLimited(response: Response, limit: number): Promise<string | null> {
  if (!response.body) return "";
  const reader = response.body.getReader();
  const chunks: Uint8Array[] = [];
  let size = 0;
  for (;;) {
    const { done, value } = await reader.read();
    if (done) break;
    size += value.byteLength;
    if (size > limit) {
      await reader.cancel();
      return null;
    }
    chunks.push(value);
  }
  return Buffer.concat(chunks).toString("utf8");
}
