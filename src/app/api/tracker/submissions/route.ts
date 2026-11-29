import { timingSafeEqual } from "node:crypto";

import { env } from "@/lib/env";
import { logServerError } from "@/lib/log";
import { detectedSubmissionSchema, recordDetectedSubmission } from "@/lib/tracker-submissions";

// The tracker browser extension (extension/tracker) reports submissions made
// on portals outside Btalalos here. It has no session cookie, so it signs with
// DOSSIER_TRACKER_TOKEN instead; the proxy lets /api/tracker through. Unset
// token, the endpoint isn't there.

const MAX_BODY = 16 * 1024;
const headers = { "cache-control": "no-store" };

function authorized(request: Request, token: string): boolean {
  const supplied = Buffer.from(request.headers.get("authorization") ?? "");
  const expected = Buffer.from(`Bearer ${token}`);
  return supplied.length === expected.length && timingSafeEqual(supplied, expected);
}

export async function POST(request: Request): Promise<Response> {
  const token = env.DOSSIER_TRACKER_TOKEN;
  if (!token) return new Response(null, { status: 404 });
  if (!authorized(request, token)) return Response.json({ error: "The tracker token is missing or incorrect." }, { status: 401, headers });

  const body = await request.text();
  if (Buffer.byteLength(body) > MAX_BODY) return Response.json({ error: "The report is too large." }, { status: 413, headers });
  let json: unknown;
  try { json = JSON.parse(body); } catch { return Response.json({ error: "The report must be JSON." }, { status: 400, headers }); }
  const parsed = detectedSubmissionSchema.safeParse(json);
  if (!parsed.success) return Response.json({ error: parsed.error.issues[0]?.message ?? "Invalid report." }, { status: 400, headers });

  try {
    return Response.json(await recordDetectedSubmission(parsed.data), { headers });
  } catch (error) {
    logServerError("POST /api/tracker/submissions", error);
    return Response.json({ error: "Btalalos couldn't record the submission." }, { status: 500, headers });
  }
}
