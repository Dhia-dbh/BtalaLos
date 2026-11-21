"use client";
import { useEffect, useState } from "react";
import Link from "next/link";
import { Button } from "@/components/ui/button";
import { Card } from "@/components/ui/card";
import { Textarea } from "@/components/ui/textarea";
import { Select } from "@/components/ui/select";
import type { RecruiterDraft } from "@/lib/recruiter-followup";

async function request(action: string, input: unknown): Promise<RecruiterDraft> {
  const response = await fetch(`/api/recruiter/${action}`, { method: "POST", headers: { "content-type": "application/json" }, body: JSON.stringify(input) });
  const data = await response.json();
  if (!response.ok) throw new Error(data.error);
  return data;
}

export function RecruiterFollowup({ applicationId }: { applicationId: string }) {
  const [draft, setDraft] = useState<RecruiterDraft | null>(null), [message, setMessage] = useState(""), [selectedUrl, setSelectedUrl] = useState("");
  const [busy, setBusy] = useState(false), [loaded, setLoaded] = useState(false), [error, setError] = useState(""), [notice, setNotice] = useState("");
  const accept = (value: RecruiterDraft | null) => { setDraft(value); setMessage(value?.message ?? ""); setSelectedUrl(value?.selectedUrl ?? ""); };
  useEffect(() => {
    let cancelled = false;
    fetch(`/api/recruiter/draft?applicationId=${encodeURIComponent(applicationId)}`, { cache: "no-store" }).then(async (response) => { const data = await response.json(); if (!response.ok) throw new Error(data.error); if (!cancelled) { accept(data); setLoaded(true); } }).catch((failure) => { if (!cancelled) setError(failure.message); });
    return () => { cancelled = true; };
  }, [applicationId]);
  const work = async (action: string) => {
    setBusy(true); setError(""); setNotice("");
    try { accept(await request(action, { applicationId, revision: draft?.revision, selectedUrl, message })); setNotice(action === "save" ? "Draft saved." : "Draft ready for review."); }
    catch (failure) { setError((failure as Error).message); }
    finally { setBusy(false); }
  };
  const changed = Boolean(draft && (message !== draft.message || selectedUrl !== draft.selectedUrl));
  return <Card className="flex flex-col gap-3"><h3 className="font-medium">LinkedIn recruiter follow-up</h3><p className="text-sm text-muted">Find publicly indexed profiles and prepare a message. Search results are possible contacts; verify their company and role before using the draft.</p><Button className="self-start" disabled={busy || !loaded || changed} onClick={() => void work("find")}>{busy ? "Working…" : draft ? "Refresh recruiter search" : "Find recruiter and draft follow-up"}</Button>{error && <div role="alert" className="text-sm text-error">{error} <Link className="underline" href="/settings?section=jobs">Open search settings</Link><Button variant="secondary" size="sm" onClick={() => window.location.reload()}>Reload saved draft</Button></div>}{notice && <p role="status" className="text-sm">{notice}</p>}{draft && <><p className="break-words text-meta text-muted">Search: {draft.query}</p>{draft.candidates.length === 0 && <p className="text-sm">No indexed recruiter profile was found. The draft uses a neutral greeting.</p>}<Select label="Possible recruiter profile" value={selectedUrl} disabled={busy} onChange={(event) => setSelectedUrl(event.target.value)}><option value="">No profile selected — neutral greeting</option>{draft.candidates.map((candidate) => <option key={candidate.url} value={candidate.url}>{candidate.title}</option>)}</Select>{draft.candidates.map((candidate) => <div key={candidate.url} className="border-b border-line pb-2 text-sm"><a href={candidate.url} target="_blank" rel="noopener noreferrer" className="underline">{candidate.title}</a><p className="text-muted">{candidate.description}</p></div>)}<Textarea label="LinkedIn follow-up message" rows={6} maxLength={2000} value={message} onChange={(event) => setMessage(event.target.value)} hint="Draft only. Save edits before leaving this application. Messages are never sent automatically." /><div className="flex flex-wrap gap-3"><Button disabled={busy || !changed} onClick={() => void work("save")}>Save draft</Button><Button variant="secondary" disabled={busy || message !== draft.message} onClick={() => void work("generate")}>Regenerate for selected profile</Button><Button variant="secondary" disabled={busy || !message} onClick={async () => { try { await navigator.clipboard.writeText(message); setNotice("Message copied."); } catch { setError("Copy failed. Select and copy the message manually."); } }}>Copy message</Button>{selectedUrl && <a href={selectedUrl} target="_blank" rel="noopener noreferrer" className="self-center text-sm underline">Open selected profile</a>}</div></>}</Card>;
}
