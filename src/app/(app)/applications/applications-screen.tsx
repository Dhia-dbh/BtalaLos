"use client";

import { Plus } from "lucide-react";
import Link from "next/link";
import { useRouter } from "next/navigation";
import { useOptimistic, useRef, useState, useTransition, type ReactNode } from "react";

import { changeStatus } from "@/components/change-status";
import { CountStrip, type Count } from "@/components/count-strip";
import { PageHeader } from "@/components/page-header";
import { buttonClassName } from "@/components/ui/button";
import { Checkbox } from "@/components/ui/checkbox";
import { SegmentedControl } from "@/components/ui/segmented-control";
import type { ApplicationStatus } from "@/generated/prisma/enums";
import type { ApplicationRow } from "@/lib/applications-data";
import { FILTERS, listHref, statusesIn, type Filter, type ListParams, type ListTally, type View } from "@/lib/applications-list";
import { cn } from "@/lib/cn";

import { rememberListView } from "./actions";
import { SearchFilters } from "./search-filters";
import { Board } from "./board";
import { Table } from "./table";

export type ApplicationsScreenProps = {
  params: ListParams;
  timeZone?: string;
  /** The applications in view: filtered, searched and sorted. */
  rows: ApplicationRow[];
  /** How many each filter holds, before searching. */
  counts: Record<Filter, number>;
  /** The numbers above the list, over the applications not archived. */
  tally: ListTally;
  /** No applications at all yet. */
  empty: boolean;
  /** Archived applications, hidden unless shown (E9-5). */
  archivedCount: number;
  /** Drafts never sent are deleted after this many unchanged days; 0 keeps them. */
  draftRetentionDays?: number;
};

/** How long typing pauses before the search runs. */
const SEARCH_DELAY_MS = 250;

/**
 * The Applications screen (LST-1, LST-2): the summary, Board / Table, search
 * and filters. Every change goes into the URL and the server answers with
 * the matching applications.
 */
export function ApplicationsScreen({ params, rows, counts, tally, empty, archivedCount, timeZone, draftRetentionDays = 0 }: ApplicationsScreenProps) {
  const router = useRouter();
  const [pending, startTransition] = useTransition();
  const [query, setQuery] = useState(params.q);
  // Back and forward change the URL's search; the box follows.
  const [urlQuery, setUrlQuery] = useState(params.q);
  if (params.q !== urlQuery) {
    setUrlQuery(params.q);
    if (params.q !== query.trim()) setQuery(params.q);
  }
  const typing = useRef<ReturnType<typeof setTimeout>>(undefined);

  // A moved card shows in its new column at once; if the move fails, it goes back (LST-4).
  const [shown, showMove] = useOptimistic(rows, (current, { id, to }: { id: string; to: ApplicationStatus }) =>
    current.map((row) => (row.id === id ? { ...row, status: to, updated: "Today", updatedAt: Date.now() } : row)),
  );
  const [, startMove] = useTransition();
  const move = (row: ApplicationRow, to: ApplicationStatus) =>
    startMove(async () => {
      showMove({ id: row.id, to });
      await changeStatus(row.id, to);
    });

  // Each view, filter or sort gets its own history entry, so Back returns to
  // it, and is remembered for the next visit (LST-7) before the page asks
  // for it. Typing a search only updates the current entry.
  const go = (next: Partial<ListParams>, { replace = false } = {}) => {
    clearTimeout(typing.current);
    const state = { ...params, q: query.trim(), ...next };
    const href = listHref(state);
    const remember = "view" in next || "filter" in next || "sort" in next;
    startTransition(async () => {
      if (remember) await rememberListView({ view: state.view, filter: state.filter, sort: state.sort });
      if (replace) router.replace(href, { scroll: false });
      else router.push(href, { scroll: false });
    });
  };

  const search = (value: string) => {
    setQuery(value);
    clearTimeout(typing.current);
    typing.current = setTimeout(() => go({ q: value.trim() }, { replace: true }), SEARCH_DELAY_MS);
  };

  // On the board the screen keeps to the window and each column scrolls on
  // its own; the table scrolls with the page.
  const board = !empty && rows.length > 0 && params.view === "board";

  return (
    <div className={cn("flex flex-col", board ? "h-panel min-h-[520px]" : "flex-1")}>
      <PageHeader
        title="Applications"
        actions={
          <>
            <SegmentedControl<View>
              aria-label="View"
              size="sm"
              options={[
                { value: "board", label: "Board" },
                { value: "table", label: "Table" },
              ]}
              value={params.view}
              onValueChange={(view) => go({ view })}
            />
            {/* Phones keep the header to one row: the verbs alone. */}
            <Link href="/track" className={buttonClassName("secondary", "md")}>
              <span>
                Track <span className="max-sm:hidden">application</span>
              </span>
            </Link>
            <Link href="/new?fresh=1" className={buttonClassName("primary", "md", "hover:text-on-primary")}>
              <Plus size={16} aria-hidden />
              <span>
                New <span className="max-sm:hidden">application</span>
              </span>
            </Link>
          </>
        }
      />

      {empty ? (
        <FirstApplication />
      ) : (
        <>
          <CountStrip counts={tallyCounts(tally)} className="px-page pb-5" />
          <div className="flex flex-wrap items-center gap-2.5 px-page pb-[18px]">
            <input
              type="search"
              name="q"
              autoComplete="off"
              aria-label="Search applications"
              placeholder="Search all job and application details…"
              value={query}
              onChange={(event) => search(event.target.value)}
              onKeyDown={(event) => event.key === "Enter" && go({ q: query.trim() }, { replace: true })}
              className="h-9 min-w-[180px] flex-[1_1_280px] rounded-control border border-line-input bg-input px-3 text-sm placeholder:text-muted focus-visible:border-primary focus-visible:outline-offset-0 sm:flex-[0_1_300px]"
            />
            <div role="group" aria-label="Show" className="flex flex-wrap gap-1.5">
              {FILTERS.map(({ value, label }) => (
                <button
                  key={value}
                  type="button"
                  aria-pressed={params.filter === value}
                  onClick={() => go({ filter: value })}
                  className={cn(
                    "flex h-9 items-center gap-1.5 rounded-control border px-3 text-control",
                    params.filter === value ? "border-primary bg-selected font-medium text-primary-text" : "border-line-field bg-card hover:border-line-strong hover:bg-hover",
                  )}
                >
                  {label}{" "}
                  <span className="text-xs font-normal tabular-nums">{counts[value]}</span>
                </button>
              ))}
            </div>
            {archivedCount > 0 && (
              <button
                type="button"
                aria-pressed={params.archived}
                onClick={() => go({ archived: !params.archived })}
                className="rounded-control px-1 py-2 text-control text-muted underline-offset-3 hover:text-ink aria-pressed:text-ink aria-pressed:underline"
              >
                Show archived{" "}
                <span className="text-xs tabular-nums">{archivedCount}</span>
              </button>
            )}
            <SearchFilters filters={params.fields ?? []} onChange={(fields) => go({ fields })} />
            <span className="flex flex-wrap items-center gap-x-5 gap-y-2 sm:ml-auto">
              <Checkbox label="Group by creation day" checked={Boolean(params.groupByDay)} onChange={(event) => go({ groupByDay: event.target.checked })} />
              {/* Dragging is the one thing a card can't show on its own. */}
              {board && <span className="text-meta text-muted">Drag a card to change its status</span>}
            </span>
          </div>

          {params.groupByDay && (
            <p className="px-page pb-3 text-meta text-muted">Newest creation day first{timeZone ? `, in ${timeZone} time` : ""}. Sorting applies within each day.</p>
          )}
          {draftRetentionDays > 0 && rows.some((row) => row.status === "DRAFT") && (
            <p className="px-page pb-3 text-meta text-muted">
              Drafts never sent are deleted after {draftRetentionDays} days without changes.{" "}
              <Link href="/settings?section=data" className="underline underline-offset-2 hover:text-ink">
                Change in Settings
              </Link>
            </p>
          )}
          <div className={cn("flex min-h-0 flex-1 flex-col motion-safe:transition-opacity", pending && "opacity-60")} aria-busy={pending || undefined}>
            {rows.length === 0 ? (
              <Nothing>{params.q ? `No applications match “${params.q}”.` : "Nothing in this view yet."}</Nothing>
            ) : board ? (
              <Board groupByDay={params.groupByDay} rows={shown} statuses={statusesIn(params.filter)} onMove={move} />
            ) : (
              <Table groupByDay={params.groupByDay} rows={shown} sort={params.sort} onSort={(sort) => go({ sort })} onMove={move} />
            )}
          </div>
        </>
      )}
    </div>
  );
}

const plural = (value: number, one: string, many: string) => (value === 1 ? one : many);

/** "12 applications 11 waiting to hear back 0 in conversation", with drafts while there are some. */
function tallyCounts({ total, drafts, waiting, talking }: ListTally): Count[] {
  return [
    { label: plural(total, "application", "applications"), value: total },
    ...(drafts > 0 ? [{ label: plural(drafts, "draft", "drafts"), value: drafts }] : []),
    { label: "waiting to hear back", value: waiting },
    { label: "in conversation", value: talking },
  ];
}

/** When the search or filter leaves nothing to show. */
function Nothing({ children }: { children: ReactNode }) {
  return (
    <div className="mx-page mb-16 rounded-panel border border-line-card bg-card px-5 py-9 text-center text-sm text-muted">{children}</div>
  );
}

/** Before the first application: where to start. */
function FirstApplication() {
  return (
    <div className="mx-page mb-16 flex max-w-[640px] flex-col items-start gap-3 rounded-panel border border-line-card bg-card px-7 py-7">
      <h2 className="font-display text-section">Your first application</h2>
      <p className="text-sm text-muted">
        Paste a job posting and I&apos;ll read it, check it against your profile and draft a tailored resume and cover letter. Your
        profile is what everything is built from, so it&apos;s worth filling in first.
      </p>
      <div className="flex flex-wrap items-center gap-4 pt-1">
        <Link href="/new?fresh=1" className={buttonClassName("primary", "md", "hover:text-on-primary")}>
          <Plus size={16} aria-hidden />
          New application
        </Link>
        <Link href="/profile" className="text-sm text-muted underline underline-offset-2 hover:text-ink">
          Fill in your profile
        </Link>
      </div>
    </div>
  );
}
