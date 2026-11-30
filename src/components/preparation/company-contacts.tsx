"use client";

import { useCallback, useEffect, useState } from "react";

import { GitHubIcon, GmailIcon, LinkedInIcon } from "@/components/icons/brand";
import { Button } from "@/components/ui/button";
import { Card } from "@/components/ui/card";

import { CompanyFollowup, type FollowupAction } from "./company-followup";
import { cn } from "@/lib/cn";
import { formatDate } from "@/lib/dates";
import type { ContactsView } from "@/lib/company-research/followup";
import { CHANNEL_LABELS, CHECK_LABELS, ROLE_ORDER, bestContacts, channelHref, roleLabel, type ContactView } from "@/lib/company-research/types";

const ICONS = { EMAIL: GmailIcon, LINKEDIN: LinkedInIcon, GITHUB: GitHubIcon } as const;
const CHECK_STYLES = { VERIFIED: "bg-success/12 text-success", GUESSED: "bg-warning-surface text-warning", CITED: "bg-track text-muted" } as const;

type Answer = ContactsView & { unverified?: string[] };

async function companyRequest(method: "GET" | "POST", action: string, body: Record<string, string>): Promise<Answer> {
  const response = method === "GET"
    ? await fetch(`/api/company/${action}?${new URLSearchParams(body)}`, { cache: "no-store" })
    : await fetch(`/api/company/${action}`, { method: "POST", headers: { "content-type": "application/json" }, body: JSON.stringify(body) });
  const data = await response.json();
  if (!response.ok) throw new Error(data.error ?? "Company research failed.");
  return data;
}

/** One person, with every way to reach them. */
type Person = { key: string; name: string; title: string; role: ContactView["role"]; contacts: ContactView[] };

function people(contacts: ContactView[]): Person[] {
  const byPerson = new Map<string, Person>();
  for (const contact of contacts) {
    const key = `${contact.role}:${contact.name || contact.value}`;
    const person = byPerson.get(key) ?? { key, name: contact.name, title: contact.title, role: contact.role, contacts: [] };
    person.contacts.push(contact);
    byPerson.set(key, person);
  }
  return [...byPerson.values()];
}

/**
 * Company contacts (Overview): what the research agent found about the
 * employer once the application was sent, and its people in order of
 * interest, each way to reach them with how Btalalos knows it.
 */
export function CompanyContacts({ applicationId }: { applicationId: string }) {
  const [view, setView] = useState<ContactsView | null>(null);
  const [error, setError] = useState<{ action: string; message: string } | null>(null);
  const [busy, setBusy] = useState<string | null>(null);
  const [unverified, setUnverified] = useState<Partial<Record<FollowupAction, string[]>>>({});

  const load = useCallback(
    () => companyRequest("GET", "research", { applicationId }).then(setView, (failure: Error) => setError({ action: "load", message: failure.message })),
    [applicationId],
  );
  useEffect(() => {
    void load();
  }, [load]);
  // While research or a follow-up letter is under way, check back every few seconds.
  const letterRun = view?.followup.latex?.run?.status;
  const waiting = view?.status === "QUEUED" || view?.status === "RUNNING" || letterRun === "QUEUED" || letterRun === "RUNNING";
  useEffect(() => {
    if (!waiting) return;
    const timer = setInterval(() => void load(), 5000);
    return () => clearInterval(timer);
  }, [waiting, load]);

  const act = async (action: string, body: Record<string, string> = {}): Promise<boolean> => {
    setBusy(action);
    setError(null);
    try {
      const { unverified: flagged, ...next } = await companyRequest("POST", action, { applicationId, ...body });
      setView(next);
      if (flagged) setUnverified((current) => ({ ...current, [action]: flagged }));
      return true;
    } catch (failure) {
      setError({ action, message: (failure as Error).message });
      return false;
    } finally {
      setBusy(null);
    }
  };

  if (!view) return <Card><p role={error ? "alert" : "status"} className="text-sm">{error?.message || "Loading contacts…"}</p></Card>;
  const researching = view.status === "QUEUED" || view.status === "RUNNING";
  const followupError = error && ["linkedin-note", "followup-letter", "followup-email", "send-followup"].includes(error.action) ? (error as { action: FollowupAction; message: string }) : null;
  const best = bestContacts(view.contacts);
  const isBest = (contact: ContactView) => best[contact.channel] === contact;
  const groups = ROLE_ORDER.map((role) => ({ role, people: people(view.contacts.filter((contact) => contact.role === role)) })).filter((group) => group.people.length);

  return (
    <Card className="flex min-w-0 flex-col gap-4">
      <div className="flex flex-wrap items-start justify-between gap-3">
        <div>
          <h3 className="font-display text-section">Company contacts</h3>
          <p className="text-meta text-muted">
            {researching
              ? "The research agent is looking up the company and its people…"
              : view.status === "NONE"
                ? "Found once the application is sent, or now if you ask."
                : view.researchedAt
                  ? `Researched ${formatDate(new Date(view.researchedAt))}${view.website ? ` · ${new URL(view.website).hostname}` : ""}`
                  : ""}
          </p>
        </div>
        <Button size="sm" variant="secondary" aria-disabled={Boolean(busy) || researching || undefined} onClick={busy || researching ? undefined : () => void act("research")}>
          {view.status === "NONE" ? "Research now" : "Research again"}
        </Button>
      </div>
      {view.status === "FAILED" && <p role="alert" className="rounded-card bg-warning-surface px-4 py-3 text-meta text-warning">{view.error ?? "The research stopped."}</p>}
      {error && !followupError && <p role="alert" className="text-meta text-error">{error.message}</p>}

      {groups.length > 0 && (
        <div className="flex flex-col gap-4">
          {groups.map((group) => (
            <section key={group.role} aria-label={roleLabel(group.role, view.applicationType)} className="flex flex-col gap-2">
              <h4 className="text-label font-medium text-muted">{roleLabel(group.role, view.applicationType)}</h4>
              <ul className="flex flex-col gap-2">
                {group.people.map((person) => (
                  <li key={person.key} className="flex flex-col gap-1.5 rounded-card border border-line-card px-4 py-3">
                    <p className="text-sm break-words">
                      <span className="font-medium">{person.name || person.title || "Shared address"}</span>
                      {person.name && person.title && <span className="text-muted"> · {person.title}</span>}
                    </p>
                    <ul className="flex flex-col gap-1">
                      {person.contacts.map((contact) => {
                        const Icon = ICONS[contact.channel];
                        const shown = contact.channel === "EMAIL" ? contact.value : contact.value.replace(/^https:\/\/(www\.)?/, "");
                        return (
                          <li key={contact.id} className="flex flex-wrap items-center gap-x-2 gap-y-1 text-meta">
                            <span className="flex max-w-full min-w-0 items-center gap-2">
                              <Icon className="size-3.5 shrink-0 text-muted" />
                              {/* aria-label, not an sr-only span: a clipped span still widens the page at phone width. */}
                              <a href={channelHref(contact)} target="_blank" rel="noopener noreferrer" aria-label={`${shown} (opens in a new tab)`} className="min-w-0 truncate leading-6 underline underline-offset-2">
                                {shown}
                              </a>
                            </span>
                            <span className={cn("rounded-full px-2 py-px text-xs", CHECK_STYLES[contact.check])}>{CHECK_LABELS[contact.check]}</span>
                            {contact.check === "GUESSED" && contact.patternFrom && <span className="min-w-0 text-xs break-all text-muted">pattern of {contact.patternFrom}</span>}
                            {contact.sources.slice(0, 2).map((source) => (
                              <a key={source} href={source} target="_blank" rel="noopener noreferrer" aria-label={`Source: ${new URL(source).hostname} (opens in a new tab)`} className="text-xs leading-6 text-muted underline underline-offset-2">
                                source
                              </a>
                            ))}
                            <span className="ml-auto flex items-center gap-1">
                              {isBest(contact) ? (
                                <span className="text-xs text-muted">On the card</span>
                              ) : contact.channel !== "EMAIL" || contact.check === "VERIFIED" ? (
                                <Button size="sm" variant="text" aria-disabled={Boolean(busy) || undefined} onClick={busy ? undefined : () => void act("select", { contactId: contact.id })}>
                                  Use for the {CHANNEL_LABELS[contact.channel]} icon
                                </Button>
                              ) : null}
                              <Button size="sm" variant="text" aria-label={`Delete ${contact.value}`} aria-disabled={Boolean(busy) || undefined} onClick={busy ? undefined : () => void act("delete-contact", { contactId: contact.id })}>
                                Delete
                              </Button>
                            </span>
                          </li>
                        );
                      })}
                    </ul>
                  </li>
                ))}
              </ul>
            </section>
          ))}
        </div>
      )}
      {view.status === "READY" && groups.length === 0 && <p className="text-sm text-muted">No contact could be checked. Research again later, or look on the company&apos;s site.</p>}

      {view.brief.summary && (
        <details className="rounded-card bg-paper px-4 py-3 text-sm">
          <summary className="cursor-pointer font-medium">About the company</summary>
          <div className="mt-2 flex flex-col gap-2 text-muted">
            <p>{view.brief.summary}</p>
            {([["Products", view.brief.products], ["Teams", view.brief.teams], ["Stack", view.brief.stack], ["Values", view.brief.values]] as const).map(([label, items]) =>
              items.length ? <p key={label}><span className="font-medium text-ink">{label}:</span> {items.join(", ")}</p> : null,
            )}
            {view.brief.sources.length > 0 && (
              <p className="flex flex-wrap gap-x-3 leading-6">
                {view.brief.sources.map((source) => {
                  const { hostname, pathname } = new URL(source);
                  const page = `${hostname.replace(/^www\./, "")}${pathname === "/" ? "" : pathname}`;
                  return (
                    <a key={source} href={source} target="_blank" rel="noopener noreferrer" aria-label={`${page} (opens in a new tab)`} className="max-w-full min-w-0 truncate underline underline-offset-2">
                      {page}
                    </a>
                  );
                })}
              </p>
            )}
          </div>
        </details>
      )}

      {view.status !== "NONE" && !researching && (
        <CompanyFollowup applicationId={applicationId} view={view} busy={busy} act={act} unverified={unverified} error={followupError} />
      )}
    </Card>
  );
}
