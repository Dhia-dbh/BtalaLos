"use client";

import type { ContactChannel } from "@/generated/prisma/enums";
import { GitHubIcon, GmailIcon, LinkedInIcon } from "@/components/icons/brand";
import { Tooltip } from "@/components/ui/tooltip";
import { cn } from "@/lib/cn";
import { CHANNEL_LABELS, CHANNEL_ORDER, CHECK_LABELS, channelHref, roleLabel, type ContactView } from "@/lib/company-research/types";

export type ContactLinksData = {
  status: "QUEUED" | "RUNNING" | "READY" | "FAILED";
  applicationType: "JOB" | "PHD";
  best: Partial<Record<ContactChannel, Pick<ContactView, "name" | "title" | "role" | "channel" | "value" | "check" | "sources">>>;
};

const ICONS = { EMAIL: GmailIcon, LINKEDIN: LinkedInIcon, GITHUB: GitHubIcon } as const;
const host = (url: string | undefined) => {
  try {
    return url ? new URL(url).hostname.replace(/^www\./, "") : "";
  } catch {
    return "";
  }
};

/**
 * The best way to reach someone at the company, one icon per channel in
 * order: Gmail's compose window, LinkedIn, GitHub, each in a new tab. While
 * research runs, three quiet dots stand in for them; nothing shows when
 * nothing was found. It sits over clickable cards: pointer and key events
 * stay here.
 */
export function ContactLinks({ data, className }: { data: ContactLinksData | null; className?: string }) {
  if (!data) return null;
  const stop = { onPointerDown: (event: { stopPropagation(): void }) => event.stopPropagation(), onKeyDown: (event: { stopPropagation(): void }) => event.stopPropagation() };
  if (data.status === "QUEUED" || data.status === "RUNNING") {
    return (
      <span role="status" className={cn("relative z-10 inline-flex h-8 items-center gap-1 px-1", className)} aria-label="Looking up contacts">
        {[0, 1, 2].map((dot) => (
          <span key={dot} className="size-1 rounded-full bg-faint motion-safe:animate-pulse" style={{ animationDelay: `${dot * 150}ms` }} />
        ))}
      </span>
    );
  }
  const shown = CHANNEL_ORDER.filter((channel) => data.best[channel]);
  if (!shown.length) return null;
  return (
    <span className={cn("relative z-10 inline-flex items-center", className)} {...stop}>
      {shown.map((channel, index) => {
        const contact = data.best[channel]!;
        const Icon = ICONS[channel];
        const who = [contact.name || contact.title, roleLabel(contact.role, data.applicationType)].filter(Boolean).join(" · ");
        const how = contact.check === "VERIFIED" && host(contact.sources[0]) ? `Verified on ${host(contact.sources[0])}` : CHECK_LABELS[contact.check];
        return (
          <Tooltip key={channel} label={<><span className="block font-medium">{who}</span><span className="block opacity-80">{how}</span></>}>
            <a
              href={channelHref(contact)}
              target="_blank"
              rel="noopener noreferrer"
              aria-label={`${CHANNEL_LABELS[channel]}: ${who} (opens in a new tab)`}
              onClick={(event) => event.stopPropagation()}
              className="grid size-8 place-items-center rounded-control text-muted hover:bg-hover hover:text-ink focus-visible:text-ink motion-safe:animate-fade-in motion-safe:[animation-fill-mode:both]"
              style={{ animationDelay: `${index * 40}ms` }}
            >
              <Icon className="size-4" />
            </a>
          </Tooltip>
        );
      })}
    </span>
  );
}
