"use client";

import { ArrowDown, ArrowUp } from "lucide-react";
import Link from "next/link";
import { Fragment, type ReactNode } from "react";
import { PackageFolderButton } from "@/components/preparation/folder-button";
import { useRouter } from "next/navigation";

import { StatusDot } from "@/components/ui/status-dot";
import type { ApplicationStatus } from "@/generated/prisma/enums";
import type { ApplicationRow } from "@/lib/applications-data";
import { groupRowsByDay, NATURAL_ORDER, type Sort, type SortKey } from "@/lib/applications-list";
import { cn } from "@/lib/cn";
import { STATUSES } from "@/lib/status";

import { RowMenu } from "./row-menu";
import { ContactLinks } from "@/components/contact-links";

const COLUMNS: { key: SortKey; label: string; className: string }[] = [
  // Role takes what the others leave.
  { key: "role", label: "Role", className: "" },
  { key: "status", label: "Status", className: "w-[136px]" },
  { key: "match", label: "Match", className: "w-[100px]" },
  { key: "location", label: "Location", className: "w-[15%]" },
  { key: "sent", label: "Sent", className: "w-[72px]" },
  { key: "deadline", label: "Deadline", className: "w-[108px]" },
  { key: "updated", label: "Updated", className: "w-[104px]" },
];

/** An empty cell: a dash to see, its words for screen readers. */
function Missing({ children }: { children: ReactNode }) {
  return (
    <>
      <span aria-hidden="true" className="text-faint">
        –
      </span>
      <span className="sr-only">{children}</span>
    </>
  );
}

/** A column's direction as `aria-sort` names it. */
function direction({ key, reversed }: Sort): "ascending" | "descending" {
  const natural = NATURAL_ORDER[key];
  return reversed ? (natural === "ascending" ? "descending" : "ascending") : natural;
}

/**
 * The table (LST-5, LST-6): sortable columns, a status select on each row,
 * and a click anywhere on a row to open it. The role is a link, so rows are
 * reachable by keyboard. Below md each row stacks as a card: role and menu,
 * then status and dates, with a word before each date.
 */
export function Table({
  rows,
  groupByDay = false,
  sort,
  onSort,
  onMove,
}: {
  /** Already sorted by the server. */
  rows: ApplicationRow[];
  groupByDay?: boolean;
  sort: Sort;
  onSort: (sort: Sort) => void;
  onMove: (row: ApplicationRow, to: ApplicationStatus) => void;
}) {
  const router = useRouter();
  // Match only means something once a posting has been matched; until then it would be a column of dashes.
  const columns = rows.some((row) => row.match) ? COLUMNS : COLUMNS.filter((column) => column.key !== "match");
  return (
    // Relative, so screen-reader-only text is clipped with the table.
    <div className="relative mx-page mb-16 overflow-x-auto rounded-panel border border-line-card bg-card">
      <table className="w-full border-collapse text-left max-md:block md:min-w-[780px] md:table-fixed">
        <thead className="max-md:hidden">
          <tr className="border-b border-line">
            {columns.map((column) => {
              const active = sort.key === column.key;
              return (
                <th
                  key={column.key}
                  scope="col"
                  aria-sort={active ? direction(sort) : undefined}
                  className={cn("py-3 pr-4 font-normal first:pl-5", column.className)}
                >
                  <button
                    type="button"
                    onClick={() => onSort({ key: column.key, reversed: active ? !sort.reversed : false })}
                    className={cn("inline-flex items-center gap-1 text-label hover:text-ink", active ? "text-ink" : "text-muted")}
                  >
                    {column.label}
                    {active && (direction(sort) === "descending" ? <ArrowDown size={12} aria-hidden /> : <ArrowUp size={12} aria-hidden />)}
                  </button>
                </th>
              );
            })}
            <th scope="col" className="w-[76px] pr-3">
              <span className="sr-only">Actions</span>
            </th>
          </tr>
        </thead>
        <tbody className="max-md:block">
          {(groupByDay ? groupRowsByDay(rows) : [{ day: "", rows }]).map((group) => (
            <Fragment key={group.day}>
              {group.day && <tr className="bg-track max-md:block"><th colSpan={columns.length + 1} scope="rowgroup" className="px-5 py-3 text-sm font-medium max-md:block max-md:px-4"><time dateTime={group.day}>{group.day}</time></th></tr>}
              {group.rows.map((row) => (
            <tr
              key={row.id}
              onClick={(event) => {
                // The select, the menu and the link handle their own clicks.
                if (!(event.target instanceof Element) || event.target.closest("a, button, select, [role=menu]")) return;
                router.push(`/applications/${row.id}`);
              }}
              className="cursor-pointer border-b border-line last:border-b-0 hover:bg-hover max-md:flex max-md:flex-wrap max-md:items-center max-md:gap-x-4 max-md:gap-y-1.5 max-md:px-4 max-md:py-3.5"
            >
              <td className="py-3 pr-4 pl-5 max-md:w-[calc(100%-5.75rem)] max-md:p-0">
                <Link href={`/applications/${row.id}`} className="block text-field font-semibold text-pretty text-ink max-md:line-clamp-2 md:truncate">
                  {row.role}
                </Link>
                <span className="flex min-w-0 items-center gap-2 text-meta text-muted">
                  <span className="truncate">{row.company}</span>
                  {row.archived && <span className="shrink-0 rounded-[6px] bg-track px-1.5 text-xs">Archived</span>}
                  {/* Only a preparation that isn't ready needs a word here; a failed one needs action. */}
                  {row.preparation && row.preparation !== "READY" && (
                    <span className={cn("shrink-0 rounded-[6px] px-1.5 text-xs", row.preparation === "FAILED" ? "bg-danger-surface text-error" : "bg-track text-ink")}>
                      Preparation {row.preparation.toLowerCase()}
                    </span>
                  )}
                  <ContactLinks data={row.contacts ?? null} className="-my-1" />
                </span>
              </td>
              <td className="py-3 pr-4 max-md:order-1 max-md:p-0">
                <span className="flex items-center gap-2">
                  <StatusDot status={row.status} />
                  <select
                    aria-label={`Status of ${[row.role, row.company].filter(Boolean).join(", ")}`}
                    value={row.status}
                    onChange={(event) => onMove(row, event.target.value as ApplicationStatus)}
                    className="-ml-1.5 min-w-0 flex-1 cursor-pointer appearance-none rounded-[6px] border border-transparent bg-transparent py-1 pr-2 pl-1.5 text-sm text-ink hover:border-line-field focus-visible:border-primary"
                  >
                    {STATUSES.map((status) => (
                      <option key={status.value} value={status.value}>
                        {status.label}
                      </option>
                    ))}
                  </select>
                </span>
              </td>
              {columns.length === COLUMNS.length && (
                <td className="py-3 pr-4 text-sm tabular-nums max-md:hidden">
                  {row.match ? (
                    <Link href={`/applications/${row.id}?tab=overview`} className="font-medium text-ink underline-offset-3 hover:underline">
                      {row.match.hit}/{row.match.total}
                    </Link>
                  ) : (
                    <Missing>Not matched</Missing>
                  )}
                </td>
              )}
              <td className="truncate py-3 pr-4 text-sm text-muted max-md:hidden">{row.location || <Missing>Not given</Missing>}</td>
              <td className={cn("py-3 pr-4 text-sm text-muted tabular-nums max-md:order-2 max-md:p-0 max-md:before:content-['Applied_']", !row.sent && "max-md:hidden")}>
                {row.sent ?? <Missing>Not sent</Missing>}
              </td>
              <td className={cn("py-3 pr-4 text-sm text-muted tabular-nums max-md:order-3 max-md:p-0 max-md:before:content-['Due_']", !row.deadline && "max-md:hidden")}>
                {row.deadline ?? <Missing>No deadline</Missing>}
              </td>
              <td className="py-3 pr-4 text-sm text-muted max-md:hidden">{row.updated}</td>
              <td className="py-3 pr-3 max-md:ml-auto max-md:self-start max-md:p-0">
                <span className="flex items-center justify-end">
                  {row.packageId && <PackageFolderButton applicationId={row.id} />}
                  <RowMenu row={row} onMove={(to) => onMove(row, to)} />
                </span>
              </td>
            </tr>
              ))}
            </Fragment>
          ))}
        </tbody>
      </table>
    </div>
  );
}
