"use client";

import Link from "next/link";
import { useState, type ReactNode } from "react";

import { toast } from "@/components/toast";
import { Button, buttonClassName } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Select } from "@/components/ui/select";
import { Textarea } from "@/components/ui/textarea";
import type { ContactsView } from "@/lib/company-research/followup";
import { bestContacts, CHECK_LABELS, LINKEDIN_NOTE_MAX, roleLabel, type ContactView } from "@/lib/company-research/types";
import { copyText } from "@/lib/copy-text";
import { formatDate } from "@/lib/dates";

export type FollowupAction = "linkedin-note" | "followup-letter" | "followup-email" | "send-followup";
type Act = (action: FollowupAction, body?: Record<string, string>) => Promise<boolean>;
type Props = { applicationId: string; view: ContactsView; busy: string | null; act: Act; unverified: Partial<Record<FollowupAction, string[]>>; error: { action: FollowupAction; message: string } | null };

const NEW_TAB = <span className="sr-only"> (opens in a new tab)</span>;

/** One way to follow up, with the error of its own actions. */
function Block({ title, error, actions, children }: { title: string; error: Props["error"]; actions: FollowupAction[]; children: ReactNode }) {
  return (
    <section aria-label={title} className="flex flex-col gap-2.5">
      <h5 className="text-label font-medium text-muted">{title}</h5>
      {children}
      {error && actions.includes(error.action) && <p role="alert" className="text-meta text-error">{error.message}</p>}
    </section>
  );
}

const contactName = (contact: ContactView, type: ContactsView["applicationType"]) =>
  [contact.name || contact.title || contact.value, roleLabel(contact.role, type), contact.check === "GUESSED" && CHECK_LABELS.GUESSED].filter(Boolean).join(" · ");

/** Who to write to, among a channel's contacts; the icon's contact first. */
function useRecipient(view: ContactsView, channel: "EMAIL" | "LINKEDIN") {
  const options = view.contacts.filter((contact) => contact.channel === channel);
  const [chosen, setChosen] = useState("");
  const contact = options.find((entry) => entry.id === chosen) ?? bestContacts(view.contacts)[channel] ?? options[0];
  const picker = contact && (
    options.length > 1 ? (
      <Select label="To" value={contact.id} onChange={(event) => setChosen(event.target.value)} className="max-w-md">
        {options.map((entry) => (
          <option key={entry.id} value={entry.id}>
            {contactName(entry, view.applicationType)}
          </option>
        ))}
      </Select>
    ) : (
      <p className="text-sm break-words">
        <span className="text-muted">To </span>
        {contactName(contact, view.applicationType)}
      </p>
    )
  );
  return { contact, picker };
}

function Unverified({ items }: { items: string[] | undefined }) {
  if (!items?.length) return null;
  return <p className="rounded-card bg-warning-surface px-3 py-2 text-meta text-warning">Not found in your profile or the research, so check it before sending: {items.join(", ")}.</p>;
}

function NoteEditor({ initial, profile }: { initial: string; profile: string }) {
  const [note, setNote] = useState(initial);
  const over = note.length - LINKEDIN_NOTE_MAX;
  const copy = () => void copyText(note).then((copied) => toast(copied ? "Note copied." : "Couldn't copy it. Select the text instead."));
  return (
    <>
      <Textarea
        label="Note"
        rows={3}
        value={note}
        onChange={(event) => setNote(event.target.value)}
        hint={`${note.length} of ${LINKEDIN_NOTE_MAX} characters`}
        error={over > 0 ? `LinkedIn takes at most ${LINKEDIN_NOTE_MAX} characters. Remove ${over}.` : undefined}
      />
      <div className="flex flex-wrap items-center gap-3">
        <Button size="sm" variant="secondary" aria-disabled={over > 0 || undefined} onClick={over > 0 ? undefined : copy}>
          Copy note
        </Button>
        <a href={profile} target="_blank" rel="noopener noreferrer" className={buttonClassName("text", "sm")}>
          Open LinkedIn profile{NEW_TAB}
        </a>
      </div>
    </>
  );
}

function LinkedInNote({ view, busy, act, unverified, error }: Props) {
  const { contact, picker } = useRecipient(view, "LINKEDIN");
  return (
    <Block title="LinkedIn note" error={error} actions={["linkedin-note"]}>
      {!contact ? (
        <p className="text-sm text-muted">No LinkedIn profile was found.</p>
      ) : (
        <>
          {picker}
          <Button className="self-start" size="sm" variant="secondary" aria-disabled={Boolean(busy) || undefined} onClick={busy ? undefined : () => void act("linkedin-note", { contactId: contact.id })}>
            {busy === "linkedin-note" ? "Writing…" : view.linkedinNote ? "Write again" : "Write note"}
          </Button>
          {view.linkedinNote && <NoteEditor key={view.linkedinNote} initial={view.linkedinNote} profile={contact.value} />}
          <Unverified items={unverified["linkedin-note"]} />
          <p className="text-meta text-muted">Btalalos never posts on LinkedIn: copy the note into your connection request.</p>
        </>
      )}
    </Block>
  );
}

function FollowupLetter({ applicationId, view, busy, act, error }: Props) {
  const [instructions, setInstructions] = useState("");
  const [branch, setBranch] = useState("");
  const { latex, nativeLetter } = view.followup;
  const running = latex?.run?.status === "QUEUED" || latex?.run?.status === "RUNNING";
  const written = latex ? latex.versions.length > 0 : nativeLetter;
  const pickBranch = latex !== null && !latex.base;
  const blocked = Boolean(busy) || running || (pickBranch && !branch) || (written && Boolean(latex) && !instructions.trim());
  const write = async () => {
    if (await act("followup-letter", { instructions, ...(pickBranch ? { baseRef: branch } : {}) })) setInstructions("");
  };
  return (
    <Block title="Letter for this employer" error={error} actions={["followup-letter"]}>
      <p className="text-meta text-muted">
        {latex
          ? latex.base
            ? `Written in your LaTeX project from ${latex.base.baseRef} (${latex.base.letterPath}), on its own branch. The letter you sent stays as it was.`
            : "No rule in Settings → LaTeX project picks the base letter for this application. Pick the branch it starts from."
          : "Written like the application's cover letter, about what the company does. The letter you sent stays as it was."}
      </p>
      {pickBranch && (
        <Select label="Start from" value={branch} onChange={(event) => setBranch(event.target.value)} className="max-w-xs">
          <option value="">Choose a branch</option>
          {latex.branches.map((ref) => (
            <option key={ref} value={ref}>
              {ref}
            </option>
          ))}
        </Select>
      )}
      <Textarea
        label={written ? "What to change" : "Instructions"}
        hint={written ? (latex ? "Say what to change. Each change is a new version." : "The letter is written again with these.") : "Optional"}
        rows={2}
        maxLength={4000}
        value={instructions}
        onChange={(event) => setInstructions(event.target.value)}
      />
      <Button className="self-start" size="sm" variant="secondary" aria-disabled={blocked || undefined} onClick={blocked ? undefined : () => void write()}>
        {busy === "followup-letter" || running ? "Writing…" : written ? (latex ? "Refine letter" : "Write again") : "Write letter"}
      </Button>
      {running && <p role="status" className="text-meta text-muted">Writing version {(latex?.versions[0]?.version ?? 0) + 1}. This takes a few minutes.</p>}
      {latex?.run?.status === "FAILED" && <p role="alert" className="text-meta text-error">{latex.run.error ?? "The letter couldn't be written."}</p>}
      {latex && latex.versions.length > 0 && (
        <ul aria-label="Letter versions" className="flex flex-col text-meta leading-6">
          {latex.versions.map((file) => (
            <li key={file.id} className="flex flex-wrap items-center gap-x-2">
              <span className="font-medium">Version {file.version}</span>
              <span className="text-muted">
                {[file.commit && `commit ${file.commit.slice(0, 7)}`, file.pages && `${file.pages} ${file.pages === 1 ? "page" : "pages"}`, formatDate(new Date(file.createdAt))].filter(Boolean).join(" · ")}
              </span>
              <a href={`/api/artifacts/${file.id}?inline=1`} target="_blank" rel="noopener noreferrer" className="underline underline-offset-2">
                View{NEW_TAB}
              </a>
            </li>
          ))}
        </ul>
      )}
      {!latex && nativeLetter && (
        <a href={`/print/followup/${applicationId}`} target="_blank" rel="noopener noreferrer" className="self-start text-meta underline underline-offset-2">
          View letter{NEW_TAB}
        </a>
      )}
    </Block>
  );
}

function EmailEditor({ initial, busy, send, attachments, missing }: { initial: { subject: string; body: string }; busy: string | null; send: (email: { subject: string; body: string }) => void; attachments: string[]; missing: string }) {
  const [subject, setSubject] = useState(initial.subject);
  const [body, setBody] = useState(initial.body);
  const blocked = Boolean(busy) || Boolean(missing) || !subject.trim() || !body.trim();
  return (
    <>
      <Input label="Subject" value={subject} maxLength={500} onChange={(event) => setSubject(event.target.value)} />
      <Textarea label="Message" rows={9} value={body} maxLength={20_000} onChange={(event) => setBody(event.target.value)} />
      {attachments.length > 0 && (
        <p className="text-meta">
          <span className="text-muted">Attached: </span>
          {attachments.join(", ")}
        </p>
      )}
      {missing && <p className="text-meta text-muted">{missing}</p>}
      <Button className="self-start" size="sm" aria-disabled={blocked || undefined} onClick={blocked ? undefined : () => send({ subject, body })}>
        {busy === "send-followup" ? "Sending…" : "Send for review"}
      </Button>
    </>
  );
}

function FollowupEmail({ view, busy, act, unverified, error }: Props) {
  const { contact, picker } = useRecipient(view, "EMAIL");
  const [sent, setSent] = useState(false);
  const { latex, nativeLetter, hasCv } = view.followup;
  const latest = latex?.versions[0];
  const letter = latex ? latest && `Letter version ${latest.version}` : nativeLetter && "Letter for this employer";
  const missing = !hasCv ? "This application has no CV to attach yet." : !letter ? "Write the letter for this employer first: it goes with the email." : "";
  const send = async (email: { subject: string; body: string }) => {
    if (contact) setSent(await act("send-followup", { contactId: contact.id, ...email }));
  };
  return (
    <Block title="Follow-up email" error={error} actions={["followup-email", "send-followup"]}>
      {!contact ? (
        <p className="text-sm text-muted">No email address was found.</p>
      ) : (
        <>
          {picker}
          <Button className="self-start" size="sm" variant="secondary" aria-disabled={Boolean(busy) || undefined} onClick={busy ? undefined : () => void act("followup-email", { contactId: contact.id }).then(() => setSent(false))}>
            {busy === "followup-email" ? "Writing…" : view.followupEmail ? "Write again" : "Write email"}
          </Button>
          {view.followupEmail && (
            <EmailEditor key={JSON.stringify(view.followupEmail)} initial={view.followupEmail} busy={busy} send={(email) => void send(email)} attachments={[hasCv ? "CV" : "", letter || ""].filter(Boolean)} missing={missing} />
          )}
          <Unverified items={unverified["followup-email"]} />
          {sent && (
            <p role="status" className="text-meta">
              Waiting for your review in <Link href="/automation" className="underline underline-offset-2">Automation</Link>. Nothing is sent before you approve it.
            </p>
          )}
        </>
      )}
    </Block>
  );
}

/**
 * Following up once the application is sent (company contacts): a LinkedIn
 * note to copy, a letter written for this employer, and an email with the
 * CV and that letter, which waits for review before it's sent.
 */
export function CompanyFollowup(props: Props) {
  return (
    <section aria-labelledby="follow-up-heading" className="flex flex-col gap-5 border-t border-line pt-4">
      <h4 id="follow-up-heading" className="text-sm font-medium">
        Follow up
      </h4>
      <LinkedInNote {...props} />
      <FollowupLetter {...props} />
      <FollowupEmail {...props} />
    </section>
  );
}
