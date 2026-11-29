"use client";
import { useRouter } from "next/navigation";
import { useState } from "react";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Select } from "@/components/ui/select";
import { useJob } from "@/hooks/use-job";
import { SUBMISSION_CHANNELS, type Submission } from "@/lib/application-tracking";
import { preparationRequest } from "./client";

const EMPTY: Submission = { channel: "PORTAL", url: "", account: "" };

/** How the application was submitted: the channel, the portal's link and the account used there. */
export function SubmissionRecord({ applicationId, initial }: { applicationId: string; initial: Submission | null }) {
  const [saved, setSaved] = useState<Submission>(initial ?? EMPTY);
  const [draft, setDraft] = useState<Submission>(initial ?? EMPTY);
  const [busy, setBusy] = useState(false);
  const [message, setMessage] = useState<{ error: boolean; text: string } | null>(null);
  const changed = JSON.stringify(saved) !== JSON.stringify(draft);
  const save = async () => {
    setBusy(true); setMessage(null);
    try {
      const submission = { ...draft, url: draft.url.trim(), account: draft.account.trim() };
      await preparationRequest("submission", { applicationId, submission });
      setSaved(submission); setDraft(submission); setMessage({ error: false, text: "Submission saved." });
    } catch (failure) { setMessage({ error: true, text: (failure as Error).message }); }
    finally { setBusy(false); }
  };
  return <section aria-label="Submission" className="grid gap-3 rounded-control border border-line p-4">
    <div className="flex flex-wrap items-center justify-between gap-2">
      <h3 className="font-medium">Submission</h3>
      {/^https?:\/\//i.test(saved.url) && <a href={saved.url} target="_blank" rel="noopener noreferrer" className="text-sm underline">Open the portal</a>}
    </div>
    {message && <p role={message.error ? "alert" : "status"} className="text-sm">{message.text}</p>}
    <Select label="Submitted through" value={draft.channel} onChange={(event) => setDraft({ ...draft, channel: event.target.value as Submission["channel"] })}>
      {SUBMISSION_CHANNELS.map((channel) => <option key={channel.value} value={channel.value}>{channel.label}</option>)}
    </Select>
    <Input label={draft.channel === "PORTAL" ? "Portal link" : "Application link"} type="url" value={draft.url} maxLength={2000} onChange={(event) => setDraft({ ...draft, url: event.target.value })} />
    <Input label="Account or email used" value={draft.account} maxLength={300} onChange={(event) => setDraft({ ...draft, account: event.target.value })} />
    <div><Button disabled={busy || !changed} onClick={() => void save()}>{busy ? "Saving…" : "Save submission"}</Button></div>
  </section>;
}

/** "Write CV and letter" for an application tracked without documents, when the portal asks for them. */
export function WriteDocuments({ applicationId, initialJob }: { applicationId: string; initialJob: string | null }) {
  const router = useRouter();
  const [jobId, setJobId] = useState(initialJob);
  const [error, setError] = useState("");
  const job = useJob(jobId, 0, (current) => {
    if (current.status === "DONE") router.push(`/applications/${applicationId}?tab=resume`);
    if (current.status === "FAILED") { setError(current.error ?? "Writing the documents failed."); setJobId(null); }
  });
  const start = async () => {
    setError("");
    try { setJobId((await preparationRequest<{ jobId: string }>("write-documents", { applicationId })).jobId); }
    catch (failure) { setError((failure as Error).message); }
  };
  return <section aria-label="Documents" className="grid gap-3 rounded-control border border-line p-4">
    <h3 className="font-medium">Documents</h3>
    <p className="text-sm text-muted">This application has no CV or cover letter. Write them from the posting if the portal asks for them.</p>
    {error && <p role="alert" className="text-sm text-error">{error}</p>}
    <div><Button disabled={jobId !== null} onClick={() => void start()}>{jobId ? job?.step ?? "Starting…" : "Write CV and letter"}</Button></div>
  </section>;
}
