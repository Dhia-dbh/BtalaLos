import "server-only";
import { z } from "zod";
import { ActionError } from "@/lib/action";
import { decryptSecret, JOB_SOURCE_KEY } from "@/lib/secrets";
import { loadSettings } from "@/lib/settings-data";

export const webResultSchema = z.object({ title: z.string(), url: z.url(), description: z.string().default("") });
export type WebResult = z.infer<typeof webResultSchema>;
const responseSchema = z.object({ web: z.object({ results: z.array(z.unknown()) }).optional() });

export async function searchWeb(query: string, signal?: AbortSignal): Promise<WebResult[]> {
  const settings = await loadSettings();
  if (!settings.braveSearchKeyEnc) throw new ActionError("Add a Brave Search API key in Settings → Job search to find indexed recruiter profiles.");
  let key: string;
  try { key = decryptSecret(JOB_SOURCE_KEY, settings.braveSearchKeyEnc); }
  catch { throw new ActionError("Your Brave Search key cannot be read. Enter it again in Settings → Job search."); }
  const url = new URL("https://api.search.brave.com/res/v1/web/search");
  url.searchParams.set("q", query);
  url.searchParams.set("count", "10");
  url.searchParams.set("text_decorations", "false");
  const timeout = AbortSignal.timeout(20000);
  let response: Response;
  try { response = await fetch(url, { headers: { accept: "application/json", "X-Subscription-Token": key }, signal: signal ? AbortSignal.any([signal, timeout]) : timeout, cache: "no-store" }); }
  catch { throw new ActionError("Brave Search could not be reached. Try the search again."); }
  if ([401, 403].includes(response.status)) throw new ActionError("Brave Search rejected your key. Check it in Settings → Job search.");
  if (response.status === 429) throw new ActionError("Brave Search is limiting requests. Wait and search again.");
  if (!response.ok) throw new ActionError("Brave Search is unavailable. Try the search again.");
  if (!response.body) throw new ActionError("Brave Search returned an empty response.");
  const reader = response.body.getReader(), chunks: Uint8Array[] = [];
  let size = 0;
  for (;;) {
    const { done, value } = await reader.read();
    if (done) break;
    size += value.byteLength;
    if (size > 1024 * 1024) { await reader.cancel(); throw new ActionError("Brave Search returned an oversized response."); }
    chunks.push(value);
  }
  let parsed: ReturnType<typeof responseSchema.safeParse>;
  try { parsed = responseSchema.safeParse(JSON.parse(Buffer.concat(chunks).toString("utf8"))); }
  catch { throw new ActionError("Brave Search returned an unreadable response."); }
  if (!parsed.success) throw new ActionError("Brave Search returned an unsupported response.");
  return (parsed.data.web?.results ?? []).flatMap((value) => { const result = webResultSchema.safeParse(value); return result.success && /^https?:\/\//i.test(result.data.url) ? [result.data] : []; });
}
