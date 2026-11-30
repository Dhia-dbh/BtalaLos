import { ArrowRight, Plus } from "lucide-react";
import Link from "next/link";
import type { ReactNode } from "react";

import { CountStrip } from "@/components/count-strip";
import { PageHeader } from "@/components/page-header";
import { buttonClassName } from "@/components/ui/button";
import { StatusDot } from "@/components/ui/status-dot";
import type { ApplicationStatus } from "@/generated/prisma/enums";
import { DASHBOARD_PERIODS, DEFAULT_QUIET_DAYS, type DashboardFigures, type DashboardPeriod } from "@/lib/dashboard";
import type { DayPeriod } from "@/lib/greeting";
import { STATUSES } from "@/lib/status";
import { cn } from "@/lib/cn";

import { ActivityChart } from "./activity-chart";
import { FunnelChart } from "./funnel-chart";
import { Greeting } from "./greeting";
import { PeriodFilter, PeriodScoped } from "./period-filter";
import { QuietDays } from "./quiet-days";

const card = "flex flex-col rounded-panel border border-line-card bg-card";
const plural = (count: number, one: string, many: string) => `${count} ${count === 1 ? one : many}`;

/**
 * The dashboard (DSH-1 to DSH-6). Tracking first: what's worth a look and the
 * calendar lead; the funnel, where things stand and the weeks follow, under
 * the time filter that scopes them.
 */
export function Dashboard({
  figures,
  firstName,
  period,
  range = "all",
  quietDays = DEFAULT_QUIET_DAYS,
  empty,
  calendar,
  documentMode = "NATIVE",
}: {
  figures: DashboardFigures;
  firstName: string;
  period: DayPeriod;
  /** The time filter (E9-8). */
  range?: DashboardPeriod;
  /** Days without news before a follow-up is suggested (E9-9). */
  quietDays?: number;
  /** No applications at all yet. */
  empty: boolean;
  /** The calendar (E15-6), which the time filter doesn't scope. */
  calendar?: ReactNode;
  documentMode?: "NATIVE" | "LATEX";
}) {
  const { sent } = figures;
  // Only an empty period needs words; the funnel's numbers say the rest.
  const within = range === "all" ? null : DASHBOARD_PERIODS.find((entry) => entry.value === range)?.label.toLowerCase();
  return (
    <>
      <PageHeader
        title={<Greeting name={firstName} serverPeriod={period} />}
        description={
          empty || sent > 0
            ? undefined
            : within
              ? `Nothing sent in the ${within}. Your next application is only a paste away.`
              : "Nothing sent yet. Your first application is only a paste away."
        }
        actions={
          <>
            <Link href="/track" className={buttonClassName("secondary", "md")}>
              Track application
            </Link>
            <Link href="/new?fresh=1" className={buttonClassName("primary", "md", "hover:text-on-primary")}>
              <Plus size={16} aria-hidden />
              New application
            </Link>
          </>
        }
      />

      <div className="@container flex flex-col gap-5 px-page pb-[72px]">
        {/* Now: what needs action, beside the calendar where there's room for both. */}
        <div className="grid grid-cols-[minmax(0,1fr)] items-start gap-5 @min-[860px]:grid-cols-[minmax(0,1fr)_minmax(340px,400px)]">
          {empty ? <Welcome latex={documentMode === "LATEX"} /> : <WorthALook items={figures.attention} quietDays={quietDays} />}
          {calendar && <div className="min-w-0">{calendar}</div>}
        </div>
        {!empty && (
          <PeriodFilter period={range}>
            <PeriodScoped className="grid grid-cols-[minmax(0,1fr)] items-start gap-5 @min-[860px]:grid-cols-[minmax(0,1fr)_minmax(340px,400px)]">
              <Funnel figures={figures} />
              <ActivityChart weeks={figures.weeks} />
              <WhereThingsStand byStatus={figures.byStatus} />
            </PeriodScoped>
          </PeriodFilter>
        )}
      </div>
    </>
  );
}

/** "Your funnel" (DSH-2): how far every sent application got, closed ones included, as a Sankey diagram. */
function Funnel({ figures }: { figures: DashboardFigures }) {
  const { funnel, sent, heardBackPercent, reachedInterview } = figures;
  return (
    <section aria-labelledby="funnel-heading" className={`${card} col-span-full gap-6 p-5 sm:p-7`}>
      <div className="flex flex-wrap items-baseline justify-between gap-4">
        <div className="flex flex-col gap-1">
          <h2 id="funnel-heading" className="font-display text-section">
            Your funnel
          </h2>
          <p className="text-control text-muted">How far each application you&apos;ve sent has made it, and where the ones that stopped are now.</p>
        </div>
        <CountStrip
          counts={[
            { label: "sent", value: sent },
            { label: "heard back", value: heardBackPercent === null ? "None yet" : `${heardBackPercent}%` },
            { label: "reached interview", value: reachedInterview },
          ]}
        />
      </div>
      <FunnelChart funnel={funnel} />
    </section>
  );
}

/** "Where things stand" (DSH-4): every application by its status now. */
function WhereThingsStand({ byStatus }: { byStatus: Record<ApplicationStatus, number> }) {
  const present = STATUSES.filter(({ value }) => byStatus[value] > 0);
  return (
    <section aria-labelledby="standing-heading" className={`${card} gap-[18px] px-5 py-[26px] sm:px-7`}>
      <div className="flex items-baseline justify-between gap-3">
        <h2 id="standing-heading" className="text-[15px] font-medium">
          Where things stand
        </h2>
        <Link href="/applications?view=board" className="text-meta text-muted underline underline-offset-3 hover:text-ink">
          Open board
        </Link>
      </div>
      {/* The legend below says the same in words. */}
      <div aria-hidden="true" className="flex h-3 gap-0.5 overflow-hidden rounded-[6px] bg-hover">
        {present.map(({ value, color }) => (
          <span key={value} style={{ flex: byStatus[value], backgroundColor: color }} />
        ))}
      </div>
      <ul className="grid grid-cols-2 gap-x-5 gap-y-1">
        {STATUSES.map(({ value, label }) => (
          <li key={value} className={`flex items-center gap-[9px] py-1.5 text-sm ${byStatus[value] > 0 ? "text-ink" : "text-muted"}`}>
            <StatusDot status={value} />
            <span className="flex-1">{label}</span>
            <span className="tabular-nums">{byStatus[value]}</span>
          </li>
        ))}
      </ul>
    </section>
  );
}

/** How many of "Worth a look" show before the rest fold into "6 more · Show"; it keeps the list beside the calendar. */
const FIRST_ITEMS = 5;

/** "Worth a look" (DSH-5): offers, drafts, quiet applications and interviews, the most urgent first. */
function WorthALook({ items, quietDays }: { items: DashboardFigures["attention"]; quietDays: number }) {
  const rest = items.slice(FIRST_ITEMS);
  return (
    // Things that need action carry Airmail's chevron edge; all caught up, it's a plain card.
    <section aria-labelledby="attention-heading" className={cn(items.length > 0 ? "flex flex-col rounded-panel airmail-edge" : card, "px-5 pt-[26px] pb-3.5 sm:px-7")}>
      <div className="flex items-baseline justify-between gap-3 pb-3">
        <h2 id="attention-heading" className="text-[15px] font-medium">
          Worth a look
        </h2>
        {items.length > 0 && <span className="rounded-full bg-live px-2 text-xs leading-5 font-semibold text-on-live">{plural(items.length, "thing", "things")}</span>}
      </div>
      {items.length === 0 ? (
        <p className="border-t border-line py-5 text-sm text-muted">All caught up. Nice.</p>
      ) : (
        <>
          <AttentionList items={items.slice(0, FIRST_ITEMS)} />
          {rest.length > 0 && (
            <details className="group">
              <summary className="-mx-2.5 cursor-pointer list-none rounded-control border-t border-line px-2.5 py-3 text-meta text-muted hover:text-ink [&::-webkit-details-marker]:hidden">
                <span className="font-medium text-ink tabular-nums">{rest.length}</span> more ·{" "}
                <span className="underline underline-offset-3 group-open:hidden">Show</span>
                <span className="hidden underline underline-offset-3 group-open:inline">Hide</span>
              </summary>
              <AttentionList items={rest} />
            </details>
          )}
        </>
      )}
      <QuietDays days={quietDays} />
    </section>
  );
}

function AttentionList({ items }: { items: DashboardFigures["attention"] }) {
  return (
    <ul>
      {items.map((item) => (
        <li key={item.id} className="-mx-2.5 border-t border-line">
          <Link href={`/applications/${item.id}${item.tab ? `?tab=${item.tab}` : ""}`} className="flex items-start gap-3 rounded-control px-2.5 py-[13px] text-ink hover:bg-hover">
            <StatusDot status={item.status} className="mt-1.5" />
            <span className="flex min-w-0 flex-1 flex-col gap-0.5">
              <span className="text-field font-medium">
                {[item.company, item.role].filter(Boolean).join(", ")}
                {item.soon && <span className="ml-2 rounded-[6px] bg-warning-surface px-2 py-[3px] align-[1px] text-xs font-normal text-warning">Soon</span>}
              </span>
              <span className="text-meta leading-[1.45] text-muted">{item.reason}</span>
            </span>
            <span className="mt-px flex flex-none items-center gap-1 text-meta text-muted">
              {item.action}
              <ArrowRight size={13} aria-hidden />
            </span>
          </Link>
        </li>
      ))}
    </ul>
  );
}

/** Before the first application: where to begin. */
function Welcome({ latex }: { latex: boolean }) {
  return (
    <Panel>
      <h2 className="font-display text-section">Welcome to Btalalos</h2>
      <p className="text-sm text-muted">
        {latex ? "Configure your existing LaTeX project and an ordered job profile in Settings. Then paste a posting to create an application branch and compile your tailored documents." : "Start with your profile: your roles, skills and education are what every tailored resume and cover letter is built from. Then paste a job posting, and your funnel and next steps will show up here."}
      </p>
      <div className="flex flex-wrap items-center gap-4 pt-1">
        <Link href={latex ? "/settings?section=latex" : "/profile"} className={buttonClassName("secondary")}>
          {latex ? "Configure LaTeX project" : "Fill in your profile"}
        </Link>
        <Link href="/new?fresh=1" className={buttonClassName("primary", "md", "hover:text-on-primary")}>
          <Plus size={16} aria-hidden />
          New application
        </Link>
      </div>
    </Panel>
  );
}

function Panel({ children }: { children: ReactNode }) {
  return <div className={`${card} max-w-[640px] items-start gap-3 p-5 sm:p-7`}>{children}</div>;
}
