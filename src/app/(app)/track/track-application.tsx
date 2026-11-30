"use client";

import { useRouter } from "next/navigation";
import { useState } from "react";

import { PageHeader } from "@/components/page-header";
import { toastResult } from "@/components/toast";
import { Button } from "@/components/ui/button";
import { Card } from "@/components/ui/card";
import { Checkbox } from "@/components/ui/checkbox";
import { Input } from "@/components/ui/input";
import { Select } from "@/components/ui/select";
import { Textarea } from "@/components/ui/textarea";
import { useJob } from "@/hooks/use-job";
import type { ReadPostingResult } from "@/lib/jobs/read-posting";
import { SUBMISSION_CHANNELS, type Submission } from "@/lib/application-tracking";
import type { ApplicationType } from "@/lib/application-type";

import { fetchPostingText } from "../new/actions";
import { startTrackReading, trackApplication } from "./actions";

type Details = { title: string; company: string; role: string; location: string; mode: string; salary: string; deadline: string };

export type TrackPosting = { id: string; text: string; url: string; title: string; company: string; location: string };

const FIELDS: { key: keyof Details; label: string }[] = [
  { key: "company", label: "Company" },
  { key: "role", label: "Role" },
  { key: "title", label: "Title (optional)" },
  { key: "location", label: "Location" },
  { key: "mode", label: "Work mode" },
  { key: "salary", label: "Salary" },
];

/**
 * Track application: a posting recorded as it is, without generated
 * documents. The AI can fill in the details; everything stays editable.
 */
export function TrackApplication({ aiReady, fromPosting }: { aiReady: boolean; fromPosting: TrackPosting | null }) {
  const router = useRouter();
  const [applicationType, setApplicationType] = useState<ApplicationType>("JOB");
  const [postingUrl, setPostingUrl] = useState(fromPosting?.url ?? "");
  const [postingText, setPostingText] = useState(fromPosting?.text ?? "");
  const [details, setDetails] = useState<Details>({ title: "", company: fromPosting?.company ?? "", role: fromPosting?.title ?? "", location: fromPosting?.location ?? "", mode: "", salary: "", deadline: "" });
  const [submission, setSubmission] = useState<Submission>({ channel: "PORTAL", url: "", account: "" });
  const [applied, setApplied] = useState(true);
  const [readJobId, setReadJobId] = useState<string | null>(null);
  const [readFor, setReadFor] = useState("");
  const [busy, setBusy] = useState<"fetch" | "read" | "save" | null>(null);

  const reading = useJob<ReadPostingResult>(readJobId, 0, (job) => {
    if (job.status === "FAILED") setBusy(null);
    if (job.status !== "DONE" || !job.result) return;
    const { extracted } = job.result;
    setDetails((current) => ({
      title: extracted.title ?? current.title,
      company: extracted.company ?? current.company,
      role: extracted.role ?? current.role,
      location: extracted.location ?? current.location,
      mode: extracted.mode ?? current.mode,
      salary: extracted.salary ?? current.salary,
      deadline: extracted.deadline ?? current.deadline,
    }));
    setSubmission((current) => ({
      ...current,
      channel: extracted.submissionMethod === "EMAIL" ? "EMAIL" : current.channel,
      url: current.url || (extracted.applicationUrl && /^https?:\/\//i.test(extracted.applicationUrl) ? extracted.applicationUrl : ""),
    }));
    setBusy(null);
  });

  const fetchText = async () => {
    setBusy("fetch");
    const result = toastResult(await fetchPostingText({ link: postingUrl }));
    if (result.ok) {
      setPostingText(result.data.text);
      setPostingUrl(result.data.url);
    }
    setBusy(null);
  };
  const read = async () => {
    setBusy("read");
    const result = toastResult(await startTrackReading({ posting: postingText }));
    if (!result.ok) return setBusy(null);
    setReadJobId(result.data);
    setReadFor(postingText.trim());
  };
  const save = async () => {
    setBusy("save");
    const result = toastResult(await trackApplication({
      applicationType,
      details,
      postingUrl: postingUrl.trim(),
      postingText,
      // The reading only counts for the text it read.
      readJobId: readJobId && reading?.status === "DONE" && readFor === postingText.trim() ? readJobId : null,
      postingId: fromPosting?.id ?? null,
      submission: { ...submission, url: submission.url.trim() },
      applied,
    }));
    if (!result.ok) return setBusy(null);
    router.push(`/applications/${result.data}?tab=posting`);
  };

  return (
    <>
      <PageHeader title="Track application" description="Record an application you fill in on the employer's site. No CV or letter is written; you can write them later from the application if the portal asks for them." />
      <div className="grid w-full max-w-3xl gap-5 px-page pb-12">
        <Card className="flex flex-col gap-4">
          <h2 className="font-display text-section">Posting</h2>
          <div className="flex flex-wrap items-end gap-3">
            <Input className="min-w-0 flex-1" label="Link to the posting" type="url" value={postingUrl} maxLength={2000} onChange={(event) => setPostingUrl(event.target.value)} />
            {/* Large, so it's as tall as the field beside it. */}
            <Button variant="secondary" size="lg" disabled={busy !== null || !postingUrl.trim()} onClick={() => void fetchText()}>{busy === "fetch" ? "Fetching…" : "Fetch text"}</Button>
          </div>
          <Textarea label="Posting text (optional)" rows={8} value={postingText} maxLength={100_000} onChange={(event) => setPostingText(event.target.value)} />
          {aiReady && (
            <div className="flex flex-wrap items-center gap-3">
              <Button variant="secondary" disabled={busy !== null || !postingText.trim()} onClick={() => void read()}>{busy === "read" ? reading?.step ?? "Reading…" : "Fill in details with AI"}</Button>
              {reading?.status === "FAILED" && <p role="alert" className="text-sm text-error">{reading.error}</p>}
            </div>
          )}
        </Card>

        <Card className="flex flex-col gap-4">
          <h2 className="font-display text-section">Details</h2>
          <Select label="Application type" value={applicationType} onChange={(event) => setApplicationType(event.target.value as ApplicationType)}>
            <option value="JOB">Job</option>
            <option value="PHD">PhD</option>
          </Select>
          <div className="grid gap-4 sm:grid-cols-2">
            {FIELDS.map(({ key, label }) => (
              <Input key={key} label={label} value={details[key]} maxLength={key === "title" ? 300 : 200} onChange={(event) => setDetails({ ...details, [key]: event.target.value })} />
            ))}
            <Input label="Deadline" type="date" value={details.deadline} onChange={(event) => setDetails({ ...details, deadline: event.target.value })} />
          </div>
        </Card>

        <Card className="flex flex-col gap-4">
          <h2 className="font-display text-section">Submission</h2>
          <Select label="Submitted through" value={submission.channel} onChange={(event) => setSubmission({ ...submission, channel: event.target.value as Submission["channel"] })}>
            {SUBMISSION_CHANNELS.map((channel) => <option key={channel.value} value={channel.value}>{channel.label}</option>)}
          </Select>
          <Input label={submission.channel === "PORTAL" ? "Portal link" : "Application link (optional)"} type="url" value={submission.url} maxLength={2000} onChange={(event) => setSubmission({ ...submission, url: event.target.value })} />
          <Input label="Account or email used" value={submission.account} maxLength={300} onChange={(event) => setSubmission({ ...submission, account: event.target.value })} />
          <Checkbox label="I already submitted this application" hint="Saves it as sent, dated today. Leave unticked to keep it as a draft until you submit." checked={applied} onChange={(event) => setApplied(event.target.checked)} />
        </Card>

        <div className="flex flex-wrap items-center gap-3">
          <Button disabled={busy !== null || !details.company.trim() || !details.role.trim()} onClick={() => void save()}>{busy === "save" ? "Saving…" : "Track application"}</Button>
          {/* Says why the button waits, instead of leaving it greyed out unexplained. */}
          {(!details.company.trim() || !details.role.trim()) && <p className="text-meta text-muted">Add the company and role to track it.</p>}
        </div>
      </div>
    </>
  );
}
