"use client";

import Link from "next/link";
import { useRouter } from "next/navigation";
import { useState, useTransition, type FormEvent } from "react";

import { ArbeitsagenturNote } from "@/components/arbeitsagentur-note";
import { Checkbox } from "@/components/ui/checkbox";
import { Textarea } from "@/components/ui/textarea";
import { AgentDiscovery } from "./agent-discovery";
import { WebDiscovery } from "./web-discovery";
import { SearchInterests } from "./search-interests";
import { PageHeader } from "@/components/page-header";
import { toast, toastResult } from "@/components/toast";
import { Button, buttonClassName } from "@/components/ui/button";
import { cn } from "@/lib/cn";
import type { Country } from "@/lib/job-search/countries";
import {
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
import { RemoteOnlyField, SearchFields, uncoveredCountry } from "./search-fields";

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
  const header = (
    <>
      <PageHeader
        title="Find jobs"
        actions={
          <Button variant="secondary" size="sm" onClick={clearScoresAndCache} disabled={pending || clearing}>
            {clearing ? "Clearing…" : "Clear scores and search cache"}
          </Button>
        }
        description="Search selected sources and topics, inspect the evidence, then start an application."
      />
      <ViewTabs view={view} counts={counts} />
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
        <AgentDiscovery boards={discoveryBoards} initialKeywords={query.keywords} initialCountry={query.country} />
        <WebDiscovery />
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
      {arbeitsagenturNote && <ArbeitsagenturNote accepted={false} onAccept={acceptArbeitsagentur} className="mx-10 mb-5 max-w-[760px]" />}
      <SearchInterests initial={interests} />
      <AgentDiscovery boards={discoveryBoards} initialKeywords={query.keywords} initialCountry={query.country} />
      <WebDiscovery />
      <SearchForm source={source} availableSources={availableSources ?? [source]} countries={countries} query={query} pending={pending} onSearch={run} />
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
          <p className="px-10 pb-16 text-sm text-muted">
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
}: {
  source: SearchSource;
  availableSources: SearchSource[];
  countries: readonly Country[];
  query: SearchQuery;
  pending: boolean;
  onSearch: (query: SearchQuery) => void;
}) {
  const [form, setForm] = useState<SearchQuery>({ ...query, requireAllTerms: query.requireAllTerms ?? false });
  const [alternativeText, setAlternativeText] = useState((query.alternatives ?? []).join("\n"));
  const [errors, setErrors] = useState<{ keywords?: string; country?: string }>({});
  // Back and forward change the URL's search; the form follows.
  const [shown, setShown] = useState(query);
  if (searchHref(query) !== searchHref(shown)) {
    setShown(query);
    setForm({ ...query, requireAllTerms: query.requireAllTerms ?? false });
    setAlternativeText((query.alternatives ?? []).join("\n"));
    setErrors({});
  }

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
    if (problems.keywords || problems.country) return;
    onSearch({ ...form, alternatives, keywords: form.keywords.trim(), place: form.place.trim() });
  };

  return (
    <form
      role="search"
      aria-label="Search postings"
      noValidate
      onSubmit={submit}
      className="mx-10 mb-7 grid grid-cols-1 items-start gap-x-4 gap-y-4 rounded-panel border border-line-card bg-card p-6 sm:grid-cols-2 lg:grid-cols-[2fr_1.5fr_1.3fr_1fr_1fr]"
    >
      <SearchFields value={form} onChange={set} source={filterSource} allowAllCountries={selectedSources.every((source) => source === "FREEHIRE")} countries={countries} errors={errors} />
      <div className="flex flex-col gap-3 sm:col-span-2 lg:col-span-5">
        <Textarea label="Alternative searches" rows={2} value={alternativeText} onChange={(event) => setAlternativeText(event.target.value)} hint="Up to two additional queries, one per line. Each runs separately with the same filters. Short topic queries usually retrieve more useful results than a long mixed keyword list." />
        <fieldset className="flex flex-wrap gap-4"><legend className="mb-2 text-sm font-medium">Search sources</legend>{availableSources.map((selected) => <Checkbox key={selected} label={SOURCE_INFO[selected].name} checked={(form.sources ?? [source]).includes(selected)} onChange={(event) => { const sources = event.target.checked ? [...(form.sources ?? [source]), selected] : (form.sources ?? [source]).filter((entry) => entry !== selected); if (sources.length) set({ sources }); }} />)}</fieldset>
        <p className="text-sm text-muted">Add source credentials in Settings → Job search. Each search or Show more requests one page per selected source and query: at most 24 requests. Results are merged by URL; source failures stay visible. Freehire supports city searches without a radius.</p>
        {(form.sources ?? [source]).includes("FREEHIRE") && <Checkbox label="Require every keyword in Freehire" checked={Boolean(form.requireAllTerms)} onChange={(event) => set({ requireAllTerms: event.target.checked })} hint="Freehire otherwise drops trailing words when matches are sparse. Required words may occur anywhere in the posting; this is not exact-phrase matching." />}
      </div>
      <div className="flex flex-wrap items-center justify-between gap-4 sm:col-span-2 lg:col-span-5">
        <RemoteOnlyField value={form} onChange={set} source={source} />
        <Button type="submit" aria-disabled={pending || undefined}>
          {pending ? "Searching…" : "Search"}
        </Button>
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
    <nav aria-label="Find jobs views" className="flex flex-wrap gap-1.5 px-10 pb-[18px]">
      {tabs.map((tab) => (
        <Link
          key={tab.view}
          href={tab.href}
          aria-current={tab.view === view ? "page" : undefined}
          className={cn(
            "flex items-baseline gap-1.5 rounded-control border px-3 py-2 text-control",
            tab.view === view ? "border-primary bg-selected font-medium text-primary-text hover:text-primary-text" : "border-line-field bg-card text-ink hover:border-line-strong hover:bg-hover hover:text-ink",
          )}
        >
          {tab.label}
          {tab.count !== null && <span className="text-xs opacity-65">{tab.count}</span>}
        </Link>
      ))}
    </nav>
  );
}

/** Before a source is chosen: where to set one up. */
function NoSource() {
  return (
    <div className="mx-10 mb-16 flex max-w-[640px] flex-col items-start gap-3 rounded-panel border border-line-card bg-card px-7 py-7">
      <h2 className="font-serif text-section">Choose where to search</h2>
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
    <div role="alert" className="mx-10 mb-16 flex max-w-[640px] flex-col items-start gap-3 rounded-panel border border-line-card bg-card px-7 py-6">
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
