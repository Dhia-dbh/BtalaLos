"use client";

import { Bot, Ellipsis, Globe, Info, Search, SlidersHorizontal, Target, X, type LucideIcon } from "lucide-react";
import Link from "next/link";
import { useRouter } from "next/navigation";
import { useId, useState, useTransition, type FormEvent, type ReactNode } from "react";

import { ArbeitsagenturNote } from "@/components/arbeitsagentur-note";
import { Checkbox } from "@/components/ui/checkbox";
import { Textarea } from "@/components/ui/textarea";
import { AgentDiscovery } from "./agent-discovery";
import { WebDiscovery } from "./web-discovery";
import { SearchInterests } from "./search-interests";
import { PageHeader } from "@/components/page-header";
import { toast, toastResult } from "@/components/toast";
import { Button, buttonClassName } from "@/components/ui/button";
import { ConfirmDialog } from "@/components/ui/confirm-dialog";
import { DropdownMenu, DropdownMenuContent, DropdownMenuItem, DropdownMenuTrigger } from "@/components/ui/dropdown-menu";
import { IconButton } from "@/components/ui/icon-button";
import { Tooltip } from "@/components/ui/tooltip";
import { cn } from "@/lib/cn";
import type { Country } from "@/lib/job-search/countries";
import {
  POSTED_WITHIN,
  searchHref,
  searchRunHref,
  viewHref,
  type SearchSource,
  type JobsView,
  type PastSearchDay,
  type SearchProblem as Problem,
  type SearchQuery,
  type ShownPosting,
  type StoredSearch,
} from "@/lib/job-search/search";
import { SOURCE_INFO } from "@/lib/job-search/sources";

import { acceptArbeitsagenturNote, clearScoresAndSearchCache, runJobSearch } from "./actions";
import { PastSearches } from "./past-searches";
import { PostingResults } from "./posting-results";
import { RadiusField, RemoteOnlyField, SearchFields, uncoveredCountry } from "./search-fields";

export type JobsScreenProps = {
  /** The source chosen in Settings; null while job search is off. */
  source: SearchSource | null;
  availableSources?: SearchSource[];
  interests?: string;
  /** The research agent's boards, by name (Settings → Job search). */
  discoveryBoards?: string[];
  /** The Bundesagentur für Arbeit is chosen, but its note isn't accepted yet: it isn't searched until then (#223). */
  arbeitsagenturNote?: boolean;
  /** Score opens a Claude chat, which scores through the connector (#221). */
  scoreInClaude?: boolean;
  /** Every country by name, named on the server. */
  countries: readonly Country[];
  /** The search, past searches, or the Saved or Dismissed postings. */
  view: JobsView;
  /** What the form starts from: the open search, else the last one, else the profile's. */
  query: SearchQuery;
  /** The kept search that's open (E14-10): the one in the URL, else the latest. */
  search: StoredSearch | null;
  /** The URL names a search that's no longer kept. */
  missingSearch?: boolean;
  /** The Saved, Dismissed or Filtered postings, in those views. */
  kept?: ShownPosting[];
  /** Past searches by day, in that view. */
  history?: PastSearchDay[];
  /** How many searches, saved, dismissed and filtered postings there are, for the tabs. */
  counts: Counts;
  /** Postings scored below this go to the Filtered tab; 0 is off (Settings → Job search). */
  minScore?: number;
  /** Now, from the server, so "3 days ago" reads the same on both sides. */
  today: string;
};

const SETTINGS_HREF = "/settings?section=jobs";

type Tool = "interests" | "agent" | "web";

/** Find jobs (E14-6, E14-7, E14-10): the search form and a kept search's postings, past searches, or the postings kept from them. */
export function JobsScreen({
  source,
  availableSources,
  interests = "",
  discoveryBoards = [],
  arbeitsagenturNote = false,
  scoreInClaude = false,
  countries,
  view,
  query,
  search,
  missingSearch = false,
  kept = [],
  history = [],
  counts,
  minScore = 0,
  today,
}: JobsScreenProps) {
  const router = useRouter();
  const [pending, startTransition] = useTransition();
  const [clearing, startClearing] = useTransition();
  const [resultsVersion, setResultsVersion] = useState(0);
  const clearScoresAndCache = () => startClearing(async () => {
    const result = toastResult(await clearScoresAndSearchCache({}));
    if (!result.ok) return;
    setResultsVersion((version) => version + 1);
    router.refresh();
  });
  // A search that didn't work, with what was asked, for Try again.
  const [failed, setFailed] = useState<{ problem: Problem; query: SearchQuery } | null>(null);
  // The search tool open under the tabs, one at a time.
  const [tool, setTool] = useState<Tool | null>(null);
  const [confirmingClear, setConfirmingClear] = useState(false);
  const toolPanelId = useId();
  const tools: { id: Tool; label: string; icon: LucideIcon; panel: ReactNode }[] = [
    ...(source ? [{ id: "interests" as const, label: "Interests", icon: Target, panel: <SearchInterests initial={interests} /> }] : []),
    { id: "agent", label: "Research agent", icon: Bot, panel: <AgentDiscovery boards={discoveryBoards} initialKeywords={query.keywords} initialCountry={query.country} /> },
    { id: "web", label: "Web discovery", icon: Globe, panel: <WebDiscovery /> },
  ];
  const openTool = view === "search" ? tools.find((entry) => entry.id === tool) : undefined;
  const header = (
    <>
      <PageHeader
        title="Find jobs"
        tight
        actions={
          <>
            {view === "search" &&
              tools.map(({ id, label, icon: Icon }) => (
                <Button key={id} variant="secondary" size="sm" aria-expanded={tool === id} aria-controls={tool === id ? toolPanelId : undefined} onClick={() => setTool(tool === id ? null : id)} className="aria-expanded:border-primary aria-expanded:bg-selected">
                  <Icon size={15} aria-hidden />
                  <span className="max-sm:sr-only">{label}</span>
                </Button>
              ))}
            <DropdownMenu>
              <DropdownMenuTrigger asChild>
                <IconButton size="sm" label="More actions" icon={<Ellipsis size={16} aria-hidden />} disabled={pending || clearing} />
              </DropdownMenuTrigger>
              <DropdownMenuContent>
                <DropdownMenuItem onSelect={() => setConfirmingClear(true)}>{clearing ? "Clearing…" : "Clear scores and search cache…"}</DropdownMenuItem>
              </DropdownMenuContent>
            </DropdownMenu>
            <ConfirmDialog
              open={confirmingClear}
              onOpenChange={setConfirmingClear}
              title="Clear scores and search cache?"
              description="Every fit score is deleted, and the next search asks the sources again instead of using cached results. Saved and dismissed postings stay."
              confirmLabel="Clear scores and search cache"
              onConfirm={clearScoresAndCache}
            />
          </>
        }
      />
      <ViewTabs view={view} counts={counts} />
      {openTool && (
        <section id={toolPanelId} aria-label={openTool.label} className="relative mx-page mb-6 rounded-panel border border-line-card bg-card p-5 pr-14">
          <IconButton variant="ghost" size="sm" label={`Close ${openTool.label.toLowerCase()}`} icon={<X size={16} aria-hidden />} onClick={() => setTool(null)} className="absolute top-3 right-3" />
          {openTool.panel}
        </section>
      )}
    </>
  );

  if (view === "history") {
    return (
      <>
        {header}
        <PastSearches days={history} countries={countries} />
      </>
    );
  }

  if (view !== "search") {
    return (
      <>
        {header}
        <PostingResults key={`${view}:${resultsVersion}:${JSON.stringify(kept.map((posting) => posting.state.score))}`} mode={view} postings={kept} today={today} scoreInClaude={scoreInClaude} minScore={minScore} />
      </>
    );
  }

  if (!source) {
    return (
      <>
        {header}
        <NoSource />
      </>
    );
  }

  // Each search is kept and gets its own history entry, so Back returns to it without asking the source again.
  const run = (next: SearchQuery) =>
    startTransition(async () => {
      const result = await runJobSearch({ query: next });
      if (!result.ok) return void toast(result.error);
      if (!result.data.ok) return void setFailed({ problem: result.data, query: next });
      setFailed(null);
      router.push(searchRunHref(result.data.id), { scroll: false });
    });

  const acceptArbeitsagentur = async () => {
    const result = toastResult(await acceptArbeitsagenturNote({}));
    if (result.ok) {
      setFailed(null);
      router.refresh();
    }
    return result.ok;
  };

  return (
    <>
      {header}
      {arbeitsagenturNote && <ArbeitsagenturNote accepted={false} onAccept={acceptArbeitsagentur} className="mx-page mb-5 max-w-[760px]" />}
      <SearchForm source={source} availableSources={availableSources ?? [source]} countries={countries} query={query} pending={pending} onSearch={run} collapsible={Boolean(search) && !failed} />
      {/* Announces each new set of results; the list itself is replaced. */}
      <p role="status" className="sr-only">
        {pending ? "Searching…" : failed ? failed.problem.message : search ? `${search.postings.length} postings found.` : ""}
      </p>
      <div className={cn("flex flex-1 flex-col motion-safe:transition-opacity", pending && "opacity-60")} aria-busy={pending || undefined}>
        {failed ? (
          <SearchProblem problem={failed.problem.problem} message={failed.problem.message} onRetry={() => run(failed.query)} />
        ) : search ? (
          <PostingResults
            key={`${search.id}:${resultsVersion}:${JSON.stringify(search.postings.map((posting) => posting.state.score))}`}
            mode="search"
            search={search}
            today={today}
            scoreInClaude={scoreInClaude}
            minScore={minScore}
            onSearchAgain={() => run(search.query)}
            searching={pending}
          />
        ) : (
          <p className="px-page pb-16 text-sm text-muted">
            {missingSearch
              ? "That search is no longer kept. Search again, or open one from Past searches."
              : "Search for a role, a skill or a company. Every search is kept with what it found, so you can come back to it without spending another search."}
          </p>
        )}
      </div>
    </>
  );
}

function SearchForm({
  source,
  availableSources,
  countries,
  query,
  pending,
  onSearch,
  collapsible,
}: {
  source: SearchSource;
  availableSources: SearchSource[];
  countries: readonly Country[];
  query: SearchQuery;
  pending: boolean;
  onSearch: (query: SearchQuery) => void;
  /** Results are showing: on phones the form folds to one line, so they're in view. */
  collapsible: boolean;
}) {
  const [form, setForm] = useState<SearchQuery>({ ...query, requireAllTerms: query.requireAllTerms ?? false });
  const [alternativeText, setAlternativeText] = useState((query.alternatives ?? []).join("\n"));
  const [errors, setErrors] = useState<{ keywords?: string; country?: string }>({});
  // Sources, Remote only and the rarer options; open from the start when the search uses the rarer ones.
  const [options, setOptions] = useState(Boolean(query.alternatives?.length || query.requireAllTerms));
  const optionsId = useId();
  // On phones, the form folded to one line until Edit.
  const [editing, setEditing] = useState(false);
  // Back and forward change the URL's search; the form follows.
  const [shown, setShown] = useState(query);
  if (searchHref(query) !== searchHref(shown)) {
    setShown(query);
    setForm({ ...query, requireAllTerms: query.requireAllTerms ?? false });
    setAlternativeText((query.alternatives ?? []).join("\n"));
    setErrors({});
    setEditing(false);
  }
  const folded = collapsible && !editing;

  const set = (patch: Partial<SearchQuery>) => setForm((current) => ({ ...current, ...patch }));
  const selectedSources = form.sources ?? [source];
  const filterSource = selectedSources.length === 1 ? selectedSources[0] : null;
  const uncovered = uncoveredCountry(filterSource, form, countries);

  const submit = (event: FormEvent) => {
    event.preventDefault();
    if (pending) return;
    const alternatives = alternativeText.split("\n").map((text) => text.trim()).filter(Boolean);
    const problems = {
      keywords: alternatives.length > 2 ? "Use at most two alternative searches." : !form.keywords.trim() && !alternatives.length && (form.sources ?? [source]).includes("JSEARCH") ? "JSearch needs keywords; enter a topic or deselect JSearch." : undefined,
      country: form.country ? uncovered : selectedSources.every((source) => source === "FREEHIRE") ? undefined : "Choose a country.",
    };
    setErrors(problems);
    // The fix may be in Sources, which sit under Options.
    if (problems.keywords) setOptions(true);
    if (problems.keywords || problems.country) return;
    onSearch({ ...form, alternatives, keywords: form.keywords.trim(), place: form.place.trim() });
  };

  const toggleSource = (source: SearchSource, on: boolean) => {
    const sources = on ? [...selectedSources, source] : selectedSources.filter((entry) => entry !== source);
    if (sources.length) set({ sources });
  };

  const radiusShown = form.place.trim() && filterSource !== "FREEHIRE";
  const optionSummary = [
    `${selectedSources.length} ${selectedSources.length === 1 ? "source" : "sources"}`,
    radiusShown && `${form.radiusKm} km`,
    form.remoteOnly && "Remote",
  ].filter(Boolean);
  const summary = [
    form.place && `${form.place}${form.radiusKm ? `, ${form.radiusKm} km` : ""}`,
    countries.find((country) => country.code === form.country)?.name,
    POSTED_WITHIN.find((option) => option.value === form.postedWithin)?.label,
    form.remoteOnly && "Remote only",
    `${selectedSources.length} ${selectedSources.length === 1 ? "source" : "sources"}`,
  ].filter(Boolean);

  return (
    <form role="search" aria-label="Search postings" noValidate onSubmit={submit} className="mx-page mb-6 flex flex-col gap-4 rounded-panel border border-line-card bg-card p-4 sm:p-5">
      {folded && (
        <div className="flex items-center justify-between gap-3 sm:hidden">
          <p className="min-w-0 text-sm">
            <span className="font-semibold">{form.keywords || "Any role"}</span>
            <span className="text-muted"> · {summary.join(" · ")}</span>
          </p>
          <Button size="sm" variant="secondary" onClick={() => setEditing(true)}>
            Edit
          </Button>
        </div>
      )}
      <div className={cn("flex flex-col gap-4", folded && "max-sm:hidden")}>
        <div className="grid grid-cols-1 items-start gap-3 sm:grid-cols-2 lg:grid-cols-[minmax(10rem,2fr)_minmax(7rem,1.2fr)_minmax(8rem,1.1fr)_minmax(8rem,1fr)_auto_auto]">
          <SearchFields value={form} onChange={set} source={filterSource} allowAllCountries={selectedSources.every((source) => source === "FREEHIRE")} countries={countries} errors={errors} radius={false} />
          {/* Says what the options hold, so nothing set there is out of sight. */}
          <Button variant="secondary" size="lg" aria-expanded={options} aria-controls={optionsId} onClick={() => setOptions(!options)} className="lg:mt-[25px]">
            <SlidersHorizontal size={16} aria-hidden />
            {optionSummary.join(" · ")}
          </Button>
          <Button type="submit" size="lg" aria-disabled={pending || undefined} className="lg:mt-[25px]">
            <Search size={16} aria-hidden />
            {pending ? "Searching…" : "Search"}
          </Button>
        </div>
        <div id={optionsId} hidden={!options} className="grid gap-x-8 gap-y-4 border-t border-line pt-4 lg:grid-cols-2">
          <fieldset className="min-w-0">
            <legend className="mb-2 flex items-center gap-1 text-label font-medium">
              Sources
              <Tooltip label="Each search asks every selected source for one page per query, 24 requests at most. Results are merged by URL. Add keys in Settings → Job search.">
                <button type="button" aria-label="About sources" className="grid size-6 place-items-center rounded-full text-muted hover:bg-hover hover:text-ink">
                  <Info size={14} aria-hidden />
                </button>
              </Tooltip>
            </legend>
            <div className="flex flex-wrap gap-x-4 gap-y-2">
              {availableSources.map((entry) => (
                <Checkbox key={entry} label={SOURCE_INFO[entry].name} checked={selectedSources.includes(entry)} onChange={(event) => toggleSource(entry, event.target.checked)} />
              ))}
            </div>
          </fieldset>
          <div className="flex flex-col gap-4">
            <div className="max-w-[12rem]">
              <RadiusField value={form} onChange={set} source={filterSource} />
            </div>
            <RemoteOnlyField value={form} onChange={set} source={source} />
            {selectedSources.includes("FREEHIRE") && (
              <Checkbox
                label="Require every keyword in Freehire"
                checked={Boolean(form.requireAllTerms)}
                onChange={(event) => set({ requireAllTerms: event.target.checked })}
                hint="Otherwise Freehire drops trailing words when matches are few. Words may appear anywhere; this isn't phrase matching."
              />
            )}
            <Textarea label="Alternative searches" rows={2} value={alternativeText} onChange={(event) => setAlternativeText(event.target.value)} hint="Up to two more queries, one per line, with the same filters. Short topics find more than long keyword lists." />
          </div>
        </div>
      </div>
    </form>
  );
}

type Counts = { searches: number; saved: number; dismissed: number; filtered: number };

/** Search, Past searches (E14-10), Saved, Dismissed (E14-7) and Filtered, with how many each holds. */
function ViewTabs({ view, counts }: { view: JobsView; counts: Counts }) {
  const tabs = [
    // The latest search, as it was kept.
    { view: "search", label: "Search", href: "/jobs", count: null },
    { view: "history", label: "Past searches", href: viewHref("history"), count: counts.searches },
    { view: "saved", label: "Saved", href: viewHref("saved"), count: counts.saved },
    { view: "dismissed", label: "Dismissed", href: viewHref("dismissed"), count: counts.dismissed },
    { view: "filtered", label: "Filtered", href: viewHref("filtered"), count: counts.filtered },
  ] as const;
  return (
    // The line is an inset shadow: the scroll box would clip the active tab's border where it overlapped a real one.
    <nav aria-label="Find jobs views" className="mx-page mb-5 flex gap-1 overflow-x-auto overflow-y-hidden shadow-[inset_0_-1px_0_var(--color-line-card)] [scrollbar-width:none]">
      {tabs.map((tab) => (
        <Link
          key={tab.view}
          href={tab.href}
          aria-current={tab.view === view ? "page" : undefined}
          className={cn(
            "flex shrink-0 items-baseline gap-1.5 border-b-2 px-3 py-2.5 text-sm whitespace-nowrap",
            tab.view === view ? "border-primary font-semibold text-ink hover:text-ink" : "border-transparent text-muted hover:border-line-strong hover:text-ink",
          )}
        >
          {tab.label}
          {tab.count !== null && <span className="text-xs font-normal text-muted">{tab.count}</span>}
        </Link>
      ))}
    </nav>
  );
}

/** Before a source is chosen: where to set one up. */
function NoSource() {
  return (
    <div className="mx-page mb-16 flex max-w-[640px] flex-col items-start gap-3 rounded-panel border border-line-card bg-card px-7 py-7">
      <h2 className="font-display text-section">Choose where to search</h2>
      <p className="text-sm text-muted">
        Find jobs searches one job source for you, such as JSearch (LinkedIn, Indeed and more) or Adzuna. Pick one in Settings. Until then,
        nothing is sent anywhere.
      </p>
      <Link href={SETTINGS_HREF} className={buttonClassName("primary", "md", "mt-1 hover:text-on-primary")}>
        Set up job search
      </Link>
    </div>
  );
}

/** A search that didn't work, and what to do about it. */
function SearchProblem({ problem, message, onRetry }: { problem: Problem["problem"]; message: string; onRetry: () => void }) {
  const toSettings = problem === "no-key" || problem === "key" || problem === "country" || problem === "changed" || problem === "off";
  return (
    <div role="alert" className="mx-page mb-16 flex max-w-[640px] airmail-edge flex-col items-start gap-3 rounded-panel px-7 py-6">
      <p className="text-sm">{message}</p>
      {toSettings ? (
        <Link href={SETTINGS_HREF} className={buttonClassName("secondary", "sm")}>
          Open Settings → Job search
        </Link>
      ) : problem === "unavailable" ? (
        <Button variant="secondary" size="sm" onClick={onRetry}>
          Try again
        </Button>
      ) : null}
    </div>
  );
}
