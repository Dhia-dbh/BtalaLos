"use client";

import Link from "next/link";
import { AppWindow, ArrowRight, Bookmark, BookmarkCheck, ExternalLink, EyeOff, Gauge, Info, Landmark, LoaderCircle, RefreshCw, TriangleAlert, X } from "lucide-react";
import { Fragment, useEffect, useId, useRef, useState, type KeyboardEvent, type ReactNode, type Ref } from "react";

import { CountStrip } from "@/components/count-strip";
import { ScoreRing } from "@/components/score-badge";
import { linksAttribution, SourceAttribution } from "@/components/source-attribution";
import { toast, toastResult } from "@/components/toast";
import { Button } from "@/components/ui/button";
import { IconButton, iconButtonClassName } from "@/components/ui/icon-button";
import { SegmentedControl } from "@/components/ui/segmented-control";
import { Tooltip } from "@/components/ui/tooltip";
import { useJob } from "@/hooks/use-job";
import { cancel } from "@/lib/jobs/actions";
import { openPendingTab, sendPendingTab } from "@/lib/claude-tab";
import { cn } from "@/lib/cn";
import { fitBand, type PostingFit } from "@/lib/fit";
import type { JobView } from "@/lib/jobs/runner";
import { EMPLOYMENT_LABELS, postedAgo, postingFacts, postingKey, viewHref, WORK_MODE_LABELS, type FoundPosting, type PostingState, type SearchCoverage, type ShownPosting, type StoredSearch } from "@/lib/job-search/search";
import { arbeitsagenturPage, SOURCE_INFO } from "@/lib/job-search/sources";

import { dismissFoundPosting, loadFullText, openPostingsInChrome, restorePosting, savePostingForLater, scorePostings, showMorePostings, startScoringPosting, unsavePosting } from "./actions";
import { useStartApplication } from "./use-start-application";

/** Narrow windows show the posting above the list. */
const NARROW = "(max-width: 1023px)";

export type PostingResultsProps = {
  today: string;
  /** Score opens a Claude chat, which scores through the connector: it's on, and Btalalos has no AI model of its own (#221). */
  scoreInClaude?: boolean;
  /** Postings scored below this leave the search for the Filtered tab; 0 is off. */
  minScore?: number;
} & (
  | {
      mode: "search";
      /** The kept search (E14-10). */
      search: StoredSearch;
      /** Runs the same search anew, as a new kept search. */
      onSearchAgain: () => void;
      searching: boolean;
    }
  | { mode: "saved" | "dismissed" | "filtered"; postings: ShownPosting[] }
);

const plural = (count: number, one: string, many: string) => `${count} ${count === 1 ? one : many}`;
/** Tabs opened at once in Chrome, and postings scored at once. */
const MAX_TABS = 10;
const MAX_SCORES = 30;
/** Postings "Score all" scores at once; the rest wait their turn, so Stop leaves them unstarted. */
const SCORE_ALL_AT_ONCE = 3;

/**
 * Postings in a list, and the selected one's whole text beside it, or above
 * it on narrow windows: what a kept search found (E14-6, E14-10), with
 * dismissed ones left out unless shown, or the Saved or Dismissed postings
 * (E14-7), which leave the list when they're no longer saved or dismissed,
 * or the Filtered ones, scored below the score filter.
 */
export function PostingResults(props: PostingResultsProps) {
  const { mode, minScore = 0 } = props;
  const [postings, setPostings] = useState(mode === "search" ? props.search.postings : props.postings);
  const [next, setNext] = useState(mode === "search" ? props.search.next : null);
  const [coverage, setCoverage] = useState(mode === "search" ? props.search.coverage ?? [] : []);
  const [loadingMore, setLoadingMore] = useState(false);
  const [showDismissed, setShowDismissed] = useState(false);
  const below = ({ state }: ShownPosting) => minScore > 0 && state.score !== null && state.score.score < minScore;
  const inView = (posting: ShownPosting) => {
    const { state } = posting;
    if (mode === "saved") return state.saved;
    if (mode === "dismissed") return state.dismissed;
    if (mode === "filtered") return below(posting) && !state.dismissed;
    return (showDismissed || !state.dismissed) && !below(posting);
  };
  // Best score first, unscored last, otherwise as found (a stable sort).
  const [order, setOrder] = useState<"score" | "found">("score");
  const inViewPostings = postings.filter(inView);
  const visible = order === "score" ? [...inViewPostings].sort((a, b) => (b.state.score?.score ?? -1) - (a.state.score?.score ?? -1)) : inViewPostings;
  const hidden = mode === "search" ? postings.filter((posting) => posting.state.dismissed).length : 0;
  const filteredOut = mode === "search" ? postings.filter((posting) => below(posting) && !posting.state.dismissed).length : 0;
  // Closed, the list has the whole width; picking a posting opens it again.
  const [detailOpen, setDetailOpen] = useState(true);
  const [selectedKey, setSelectedKey] = useState(visible[0] ? postingKey(visible[0]) : null);
  const selected = visible.find((posting) => postingKey(posting) === selectedKey) ?? visible[0] ?? null;
  const detail = useRef<HTMLElement>(null);
  const now = new Date(props.today);
  const { starting, start } = useStartApplication();
  // Postings being scored (#208), with the step under way, by postingKey.
  const [scoring, setScoring] = useState<Record<string, { jobId: string; step: string | null }>>({});
  // "Score all": how far it is; whether Stop was pressed; the jobs it runs; the finished scorings it waits for, by postingKey.
  const [scoringAll, setScoringAll] = useState<{ total: number; done: number; failed: number; stopping: boolean } | null>(null);
  const stopAll = useRef(false);
  const allJobs = useRef(new Set<string>());
  const waiting = useRef(new Map<string, (scored: boolean) => void>());
  // Postings ticked for the selection bar, by postingKey; the anchor of a shift-click range.
  const [chosen, setChosen] = useState<ReadonlySet<string>>(new Set());
  const anchor = useRef<string | null>(null);
  const [opening, setOpening] = useState(false);
  const picked = visible.filter((posting) => chosen.has(postingKey(posting)));

  const toggle = (key: string, range: boolean) => {
    const keys = visible.map(postingKey);
    const from = anchor.current ? keys.indexOf(anchor.current) : -1;
    const to = keys.indexOf(key);
    setChosen((current) => {
      const next = new Set(current);
      const on = !current.has(key);
      for (const entry of range && from >= 0 ? keys.slice(Math.min(from, to), Math.max(from, to) + 1) : [key]) {
        if (on) next.add(entry);
        else next.delete(entry);
      }
      return next;
    });
    anchor.current = key;
  };
  const clear = () => {
    setChosen(new Set());
    anchor.current = null;
  };

  const updateState = (key: string, change: Partial<PostingState>) =>
    setPostings((list) => list.map((posting) => (postingKey(posting) === key ? { ...posting, state: { ...posting.state, ...change } } : posting)));

  const select = (key: string, { reveal = false } = {}) => {
    setSelectedKey(key);
    setDetailOpen(true);
    if (reveal && window.matchMedia?.(NARROW).matches) detail.current?.scrollIntoView({ block: "start" });
  };

  /** Changes a posting's state; when that takes it out of the list, the next one takes its place. */
  const change = (posting: ShownPosting, state: Partial<PostingState>) => {
    const key = postingKey(posting);
    const index = visible.findIndex((entry) => postingKey(entry) === key);
    const after = visible[index + 1] ?? visible[index - 1];
    updateState(key, state);
    if (!inView({ ...posting, state: { ...posting.state, ...state } }) && after) setSelectedKey(postingKey(after));
  };

  const save = async (posting: ShownPosting) => {
    const result = toastResult(await savePostingForLater({ posting: withoutState(posting) }));
    if (!result.ok) return;
    change(posting, { saved: true, dismissed: false, postingId: result.data.postingId });
    setSelectedKey(postingKey(posting));
  };

  const unsave = async (posting: ShownPosting) => {
    const result = await unsavePosting({ source: posting.source, externalId: posting.externalId });
    if (!result.ok) return void toast(result.error);
    change(posting, { saved: false });
    // In Saved, the posting leaves the list: Undo puts it back.
    if (mode === "saved") toast("Removed from Saved.", { action: { label: "Undo", onClick: () => void save(posting) } });
    else toastResult(result);
  };

  const restore = async (posting: ShownPosting, saved: boolean) => {
    const result = toastResult(await restorePosting({ source: posting.source, externalId: posting.externalId, saved }));
    if (!result.ok) return;
    change(posting, { dismissed: false, saved });
    if (mode === "dismissed") toast("Brought back. It'll show in your searches again.");
  };

  const dismiss = async (posting: ShownPosting) => {
    const result = await dismissFoundPosting({ posting: withoutState(posting) });
    if (!result.ok) return void toast(result.error);
    change(posting, { dismissed: true, saved: false });
    toast("Dismissed. It won't show in your searches.", {
      action: {
        label: "Undo",
        onClick: () => {
          void restore(posting, result.data.wasSaved);
          setSelectedKey(postingKey(posting));
        },
      },
    });
  };

  const score = async (posting: ShownPosting) => {
    const key = postingKey(posting);
    if (scoring[key]) return;
    setScoring((current) => ({ ...current, [key]: { jobId: "", step: null } }));
    // Opened now, while the click still counts: a tab opened after waiting is blocked as a pop-up (#221).
    const chat = props.scoreInClaude ? openPendingTab() : null;
    const result = toastResult(await startScoringPosting({ posting: withoutState(posting) }));
    if (result.ok && "handoff" in result.data) {
      sendPendingTab(chat, result.data.handoff);
      setScoring((current) => without(current, key));
      toast("Scoring it in Claude. Reload this page once Claude has saved the score.");
      return;
    }
    chat?.close();
    setScoring((current) => (result.ok && "jobId" in result.data ? { ...current, [key]: { jobId: result.data.jobId, step: null } } : without(current, key)));
  };

  const scoringChanged = (key: string, job: JobView<PostingFit>) => {
    if (job.status === "DONE" || job.status === "FAILED") {
      setScoring((current) => without(current, key));
      const posting = postings.find((entry) => postingKey(entry) === key);
      if (job.status === "DONE" && job.result && posting) change(posting, { score: job.result });
      const waiter = waiting.current.get(key);
      waiting.current.delete(key);
      // "Score all" counts its failures instead of a toast for each.
      if (waiter) waiter(job.status === "DONE" && job.result !== null);
      else if (job.status !== "DONE" || !job.result) toast(job.error ?? "The posting couldn't be scored. Try again.");
      else if (posting && minScore > 0) {
        const low = job.result.score < minScore;
        if (mode === "search" && low) toast(`Scored ${job.result.score}, below ${minScore}. Moved to Filtered.`);
        if (mode === "filtered" && !low) toast(`Scored ${job.result.score}. Back in your searches.`);
      }
      return;
    }
    setScoring((current) => (current[key] ? { ...current, [key]: { ...current[key], step: job.step } } : current));
  };

  const openInChrome = async (list: ShownPosting[]) => {
    if (opening) return;
    if (list.length > MAX_TABS) return void toast(`Open at most ${MAX_TABS} postings at a time.`);
    setOpening(true);
    const result = toastResult(await openPostingsInChrome({ postings: list.map(withoutState) }));
    setOpening(false);
    if (!result.ok) return;
    for (const posting of list) updateState(postingKey(posting), { opened: true, postingId: result.data.postingIds[postingKey(posting)] ?? posting.state.postingId });
    clear();
  };

  const scoreAll = async (list: ShownPosting[]) => {
    const todo = list.filter((posting) => !scoring[postingKey(posting)]);
    if (todo.length === 0) return;
    if (todo.length > MAX_SCORES) return void toast(`Score at most ${MAX_SCORES} postings at a time.`);
    const result = toastResult(await scorePostings({ postings: todo.map(withoutState) }));
    if (!result.ok) return;
    setScoring((current) => ({ ...current, ...Object.fromEntries(Object.entries(result.data.jobIds).map(([key, jobId]) => [key, { jobId, step: null }])) }));
    clear();
  };

  /** Scores one posting for "Score all" and waits for it: whether it was scored, or why scoring can't start at all. */
  const scoreForAll = async (posting: ShownPosting): Promise<boolean | { error: string }> => {
    const key = postingKey(posting);
    const result = await scorePostings({ postings: [withoutState(posting)] });
    if (!result.ok) return { error: result.error };
    const jobId = result.data.jobIds[key];
    const finished = new Promise<boolean>((resolve) => waiting.current.set(key, resolve));
    allJobs.current.add(jobId);
    setScoring((current) => ({ ...current, [key]: { jobId, step: null } }));
    // Stop was pressed while this one was starting.
    if (stopAll.current) void cancel({ id: jobId });
    const scored = await finished;
    allJobs.current.delete(jobId);
    return scored;
  };

  /** "Score all": every unscored posting in view, a few at a time, until done or stopped. */
  const scoreEvery = async () => {
    const todo = visible.filter((posting) => !posting.state.score && !scoring[postingKey(posting)]);
    if (todo.length === 0 || scoringAll) return;
    stopAll.current = false;
    setScoringAll({ total: todo.length, done: 0, failed: 0, stopping: false });
    let index = 0;
    let scored = 0;
    let failed = 0;
    let broken = false;
    const lane = async () => {
      while (!stopAll.current && !broken && index < todo.length) {
        const result = await scoreForAll(todo[index++]);
        if (typeof result === "object") {
          if (!broken) toast(result.error);
          broken = true;
          return;
        }
        if (result) scored++;
        // A scoring Stop cancelled isn't a failure.
        else if (!stopAll.current) failed++;
        setScoringAll((current) => current && { ...current, done: scored + failed, failed });
      }
    };
    await Promise.all(Array.from({ length: SCORE_ALL_AT_ONCE }, lane));
    setScoringAll(null);
    if (broken) return;
    if (stopAll.current) toast(`Stopped. Scored ${scored} of ${todo.length}.`);
    else if (failed) toast(`Scored ${scored} of ${todo.length}. ${plural(failed, "posting", "postings")} couldn't be scored; score them again one by one.`);
    else toast(scored === 1 ? "Scored 1 posting." : `Scored ${scored} postings.`);
  };

  const stopScoringAll = () => {
    stopAll.current = true;
    setScoringAll((current) => current && { ...current, stopping: true });
    for (const id of allJobs.current) void cancel({ id });
  };

  const saveAll = async (list: ShownPosting[]) => {
    const todo = list.filter((posting) => !posting.state.saved);
    for (const posting of todo) {
      const result = await savePostingForLater({ posting: withoutState(posting) });
      if (!result.ok) return void toast(result.error);
      updateState(postingKey(posting), { saved: true, dismissed: false, postingId: result.data.postingId });
    }
    toast(todo.length === 1 ? "Saved for later." : `Saved ${todo.length} postings for later.`);
    clear();
  };

  const dismissAll = async (list: ShownPosting[]) => {
    const done: { posting: ShownPosting; wasSaved: boolean }[] = [];
    for (const posting of list) {
      const result = await dismissFoundPosting({ posting: withoutState(posting) });
      if (!result.ok) return void toast(result.error);
      done.push({ posting, wasSaved: result.data.wasSaved });
      updateState(postingKey(posting), { dismissed: true, saved: false });
    }
    clear();
    toast(done.length === 1 ? "Dismissed. It won't show in your searches." : `Dismissed ${done.length} postings. They won't show in your searches.`, {
      action: { label: "Undo", onClick: () => void Promise.all(done.map(({ posting, wasSaved }) => restore(posting, wasSaved))) },
    });
  };

  const showMore = async () => {
    if (props.mode !== "search" || !next || loadingMore) return;
    setLoadingMore(true);
    const result = await showMorePostings({ searchId: props.search.id });
    setLoadingMore(false);
    if (!result.ok) return void toast(result.error);
    if (!result.data.ok) return void toast(result.data.message);
    const seen = new Set(postings.map(postingKey));
    setPostings([...postings, ...result.data.postings.filter((posting) => !seen.has(postingKey(posting)))]);
    setNext(result.data.next);
    if (result.data.coverage) setCoverage(result.data.coverage);
  };

  const orderControl =
    visible.length > 1 ? (
      <SegmentedControl
        size="sm"
        aria-label="Order"
        value={order}
        onValueChange={setOrder}
        options={[
          { value: "score", label: "Best score" },
          { value: "found", label: "As found" },
        ]}
        className="shrink-0"
      />
    ) : null;
  const unscored = visible.filter((posting) => !posting.state.score && !scoring[postingKey(posting)]).length;
  const searched = props.mode === "search" ? props.search.query : null;
  const empty =
    mode === "saved"
      ? "Nothing saved yet. Save a posting from your search results to keep it here."
      : mode === "dismissed"
        ? "Nothing dismissed. Postings you dismiss stay out of your searches and wait here."
        : mode === "filtered"
          ? minScore > 0
            ? `Nothing filtered. Postings scored below ${minScore} wait here.`
            : "The score filter is off. Turn it on in Settings → Job search."
          : postings.length > 0 || !searched
          ? filteredOut > 0
            ? "Every posting here is dismissed or filtered."
            : "You've dismissed every posting here."
          : `No postings for “${searched.keywords}”${searched.place ? ` within ${searched.radiusKm} km of ${searched.place}` : ""}. Try a bigger radius or fewer words.`;

  return (
    <div className="flex flex-wrap items-start gap-x-6 gap-y-4 px-page pb-16">
      {/* Across the whole width, above the posting even where that moves above the list. */}
      <div className={cn("order-[-10000] min-w-0 basis-full", props.mode !== "search" && visible.length === 0 && "hidden")}>
        {props.mode === "search" ? (
          <ResultsSummary
            postings={postings}
            coverage={coverage}
            ranAt={props.search.ranAt}
            scored={postings.length - postings.filter((posting) => !posting.state.score).length}
            unscored={unscored}
            onScoreAll={!props.scoreInClaude && !scoringAll && unscored > 0 ? () => void scoreEvery() : undefined}
            searching={props.searching}
            onSearchAgain={props.onSearchAgain}
            orderControl={orderControl}
            hiddenLines={
              <>
                {filteredOut > 0 && (
                  <Link href={viewHref("filtered")} className="leading-6 hover:text-ink">
                    <span className="font-medium text-ink tabular-nums">{filteredOut}</span> below {minScore} · <span className="underline underline-offset-3">Show</span>
                  </Link>
                )}
                {hidden > 0 && (
                  <button
                    type="button"
                    aria-pressed={showDismissed}
                    onClick={() => setShowDismissed(!showDismissed)}
                    className="leading-6 hover:text-ink"
                  >
                    <span className="font-medium text-ink tabular-nums">{hidden}</span> dismissed · <span className="underline underline-offset-3">{showDismissed ? "Hide" : "Show"}</span>
                  </button>
                )}
              </>
            }
          />
        ) : (
          <div className="flex flex-wrap items-center gap-x-4 gap-y-2 text-meta text-muted">
            <p>
              {mode === "saved"
                ? plural(visible.length, "saved posting", "saved postings")
                : mode === "filtered"
                  ? `${plural(visible.length, "posting", "postings")} scored below ${minScore}, kept out of your searches`
                  : `${plural(visible.length, "dismissed posting", "dismissed postings")}, kept out of your searches`}
            </p>
            {!props.scoreInClaude && !scoringAll && unscored > 0 && <ScoreAllButton count={unscored} onClick={() => void scoreEvery()} />}
            <span className="ml-auto">{orderControl}</span>
          </div>
        )}
      </div>
      {Object.entries(scoring).map(([key, { jobId }]) =>
        jobId ? <ScoreWatcher key={jobId} jobId={jobId} onChange={(job) => scoringChanged(key, job)} /> : null,
      )}
      <div className="flex min-w-0 flex-[1_1_340px] flex-col gap-3">
        {scoringAll && <ScoreAllProgress {...scoringAll} onStop={stopScoringAll} />}
        {visible.length === 0 ? (
          <div className="rounded-panel border border-line-card bg-card px-5 py-9 text-center text-sm text-muted">{empty}</div>
        ) : (
          <PostingList
            postings={visible}
            wide={!detailOpen}
            selectedKey={selected && detailOpen ? postingKey(selected) : null}
            now={now}
            onSelect={select}
            scoring={scoring}
            onScore={(posting) => void score(posting)}
            chosen={chosen}
            onToggle={toggle}
            onClear={clear}
          />
        )}

        {picked.length > 0 && (
          <SelectionBar
            count={picked.length}
            opening={opening}
            onOpen={() => void openInChrome(picked)}
            onScore={() => void scoreAll(picked)}
            onSave={mode === "dismissed" ? undefined : () => void saveAll(picked)}
            onDismiss={mode === "dismissed" ? undefined : () => void dismissAll(picked)}
            onClear={clear}
          />
        )}

        {next && (
          <Button variant="secondary" className="self-start" onClick={() => void showMore()} aria-disabled={loadingMore || undefined}>
            {loadingMore ? "Loading more…" : "Show more"}
          </Button>
        )}
      </div>

      {selected && detailOpen && (
        <PostingDetail
          key={postingKey(selected)}
          ref={detail}
          posting={selected}
          now={now}
          onClose={() => setDetailOpen(false)}
          onSave={() => void save(selected)}
          onUnsave={() => void unsave(selected)}
          onDismiss={() => void dismiss(selected)}
          onRestore={() => void restore(selected, false)}
          scoring={scoring[postingKey(selected)] ?? null}
          onScore={() => void score(selected)}
          opening={opening}
          onOpen={() => void openInChrome([selected])}
        >
          {!selected.state.dismissed && (
            <StartButton starting={starting === postingKey(selected)} onClick={() => void start(withoutState(selected), postingKey(selected))} />
          )}
          {!selected.state.dismissed && !selected.state.applicationId && (
            <Button size="sm" variant="secondary" aria-disabled={starting !== null || undefined} onClick={starting ? undefined : () => void start(withoutState(selected), postingKey(selected), "track")}>
              Track
              <ArrowRight size={15} aria-hidden />
            </Button>
          )}
        </PostingDetail>
      )}
    </div>
  );
}

/** A copy of `record` without `key`. */
function without<T>(record: Record<string, T>, key: string): Record<string, T> {
  const copy = { ...record };
  delete copy[key];
  return copy;
}

/** "Score all" under way: how far it is, with Stop. */
function ScoreAllProgress({ total, done, failed, stopping, onStop }: { total: number; done: number; failed: number; stopping: boolean; onStop: () => void }) {
  const labelId = useId();
  return (
    <div className="flex flex-col gap-2 rounded-card border border-line-card bg-card px-4 py-3">
      <div className="flex items-center justify-between gap-3 text-meta">
        <span id={labelId} role="status" className="tabular-nums">
          {stopping ? "Stopping…" : `Scoring ${done} of ${total}`}
          {failed > 0 && ` · ${failed} failed`}
        </span>
        <Button size="sm" variant="secondary" aria-disabled={stopping || undefined} onClick={stopping ? undefined : onStop}>
          Stop
        </Button>
      </div>
      <div role="progressbar" aria-labelledby={labelId} aria-valuemin={0} aria-valuemax={total} aria-valuenow={done} className="h-1 overflow-hidden rounded-full bg-line">
        <div className="h-full rounded-full bg-primary motion-safe:transition-[width] motion-safe:duration-300" style={{ width: `${(done / total) * 100}%` }} />
      </div>
    </div>
  );
}

function ScoreAllButton({ count, onClick }: { count: number; onClick: () => void }) {
  return (
    <Button size="sm" variant="secondary" onClick={onClick}>
      <Gauge size={15} aria-hidden />
      {/* Phones show the unscored count in the strip above, so the button stays short there. */}
      <span>
        Score all <span className="max-sm:sr-only">unscored ({count})</span>
      </span>
    </Button>
  );
}

/** What a search found, in numbers: totals, what's hidden, and how many came from each source. */
function ResultsSummary({
  postings,
  coverage,
  ranAt,
  scored,
  unscored,
  onScoreAll,
  searching,
  onSearchAgain,
  hiddenLines,
  orderControl,
}: {
  postings: ShownPosting[];
  coverage: SearchCoverage;
  ranAt: string;
  scored: number;
  unscored: number;
  /** Absent while Score all can't run. */
  onScoreAll?: () => void;
  searching: boolean;
  onSearchAgain: () => void;
  /** "16 below 65 · Show" and "1 dismissed · Show". */
  hiddenLines: ReactNode;
  /** Best score or as found, at the end of the sources' row. */
  orderControl: ReactNode;
}) {
  const sources = [...new Set([...postings.map((posting) => posting.source), ...coverage.map((entry) => entry.source)])]
    .map((source) => {
      const entries = coverage.filter((entry) => entry.source === source);
      const totals = entries.flatMap((entry) => (entry.total === undefined ? [] : [entry.total]));
      return {
        source,
        shown: postings.filter((posting) => posting.source === source).length,
        reported: totals.length > 0 ? totals.reduce((sum, total) => sum + total, 0) : null,
        errors: entries.flatMap((entry) => (entry.error ? [entry.error] : [])),
      };
    })
    .sort((a, b) => Number(b.errors.length > 0) - Number(a.errors.length > 0) || b.shown - a.shown);
  // One row: failed sources always show; the rest beyond four go under "+N".
  const shownSources = sources.filter((entry, index) => index < 4 || entry.errors.length > 0);
  const moreSources = sources.filter((entry) => !shownSources.includes(entry));
  const sourceText = ({ source, shown, reported }: (typeof sources)[number]) => `${SOURCE_INFO[source].name} ${shown}${reported !== null ? ` / ${reported.toLocaleString("en")}` : ""}`;

  return (
    <div className="flex flex-col gap-2.5 border-b border-line pb-3.5">
      {/* One wrapping row of parts, ordered per width. On phones Score all pairs with the searched time and the order
          control with the hidden lines, so the sources keep a row of their own; from sm the sources' row ends with
          the order control. */}
      <div className="flex flex-wrap items-center gap-x-2.5 gap-y-2.5 text-meta text-muted sm:gap-x-5">
        <CountStrip
          className="order-1"
          counts={[
            { label: "postings", value: postings.length },
            { label: "scored", value: scored },
            { label: "unscored", value: unscored },
          ]}
        />
        {onScoreAll && (
          <span className="order-2">
            <ScoreAllButton count={unscored} onClick={onScoreAll} />
          </span>
        )}
        <span className="order-4 flex flex-wrap items-center gap-x-5 gap-y-2 empty:hidden sm:order-3">{hiddenLines}</span>
        {/* No gap before the icon button: its own padding spaces it, and phones need the width for Score all beside it. */}
        <span className="order-3 flex items-center sm:order-4 sm:ml-auto">
          Searched {ranAt}
          <IconButton
            variant="ghost"
            size="sm"
            label="Search again"
            icon={<RefreshCw size={15} aria-hidden className={cn(searching && "motion-safe:animate-spin")} />}
            aria-disabled={searching || undefined}
            onClick={searching ? undefined : onSearchAgain}
          />
        </span>
        <span aria-hidden="true" className="hidden basis-full sm:order-5 sm:block" />
        {sources.length > 0 && (
          // From sm, -mt-2.5 here and on the order control takes back the second row gap the line break adds.
          <div className="order-6 flex min-w-0 basis-full items-center gap-2 sm:-mt-2.5 sm:flex-1 sm:basis-0">
            <span className="flex h-6 shrink-0 items-center gap-0.5">
              By source
              <Tooltip label="Postings shown from each source, after merging duplicates, out of the total the source reported. Reported totals can overlap and may include other countries.">
                <button type="button" aria-label="About these counts" className="grid size-6 place-items-center rounded-full hover:bg-hover hover:text-ink">
                  <Info size={14} aria-hidden />
                </button>
              </Tooltip>
            </span>
            {/* One row: it scrolls sideways on phones rather than wrap. */}
            <ul aria-label="Postings by source" className="flex min-w-0 flex-1 gap-1.5 max-sm:overflow-x-auto max-sm:[scrollbar-width:none] max-sm:[&::-webkit-scrollbar]:hidden sm:flex-wrap [&>li]:shrink-0">
              {shownSources.map(({ source, shown, reported, errors }) => (
                <li
                  key={source}
                  className={cn(
                    "inline-flex h-6 items-center gap-1 rounded-full border px-2 text-xs",
                    // Failed needs action; a source that found nothing is only quiet.
                    errors.length > 0 ? "border-danger-line bg-danger-surface text-error" : shown === 0 ? "border-dashed border-line-strong text-muted" : "border-line-card text-muted",
                  )}
                >
                  {errors.length > 0 && <TriangleAlert size={12} role="img" aria-label="Failed" />}
                  {SOURCE_INFO[source].name}
                  <span className={cn("font-medium tabular-nums", shown === 0 && errors.length === 0 ? "text-muted" : "text-ink")}>{shown}</span>
                  {reported !== null && <span className="tabular-nums">/ {reported.toLocaleString("en")}</span>}
                </li>
              ))}
              {moreSources.length > 0 && (
                <li>
                  <Tooltip label={moreSources.map(sourceText).join(" · ")}>
                    <button type="button" aria-label={`${moreSources.length} more: ${moreSources.map(sourceText).join(", ")}`} className="inline-flex h-6 items-center rounded-full border border-line-card px-2 text-xs text-muted hover:border-line-strong hover:text-ink">
                      +{moreSources.length}
                    </button>
                  </Tooltip>
                </li>
              )}
            </ul>
          </div>
        )}
        {orderControl && <span className="order-5 ml-auto sm:order-7 sm:-mt-2.5">{orderControl}</span>}
      </div>
      {sources.flatMap(({ source, errors }) =>
        errors.map((error, index) => (
          <p key={`${source}:${index}`} role="alert" className="text-meta text-error">
            {SOURCE_INFO[source].name}: {error}
          </p>
        )),
      )}
    </div>
  );
}

/** Follows a posting's scoring job (#208). */
function ScoreWatcher({ jobId, onChange }: { jobId: string; onChange: (job: JobView<PostingFit>) => void }) {
  useJob<PostingFit>(jobId, 0, onChange);
  return null;
}

/** "Start application" on a posting (E14-8). */
export function StartButton({ starting, onClick }: { starting: boolean; onClick: () => void }) {
  return (
    <Button size="sm" aria-disabled={starting || undefined} onClick={starting ? undefined : onClick}>
      {starting ? "Starting…" : "Start application"}
      {!starting && <ArrowRight size={15} aria-hidden />}
    </Button>
  );
}

/**
 * A posting's text with its Markdown read, not shown: **bold** in bold, "# " headings bold, and "- ", "* " and "• "
 * items as bullets whose wrapped lines hang under their text. Lines between items keep their breaks (pre-line).
 */
function withEmphasis(text: string): ReactNode[] {
  const bold = (part: string) => part.split(/\*\*(.+?)\*\*/g).map((piece, index) => (index % 2 === 1 ? <strong key={index} className="font-semibold">{piece}</strong> : piece));
  const lines = text
    .replace(/^#{1,6}\s+(.+)$/gm, "**$1**")
    .replace(/(^|\s)#{1,6}\s+(?=\S)/g, "$1")
    .split("\n");
  const blocks: ReactNode[] = [];
  let run: string[] = [];
  const endRun = () => {
    if (run.some((line) => line.trim())) blocks.push(<Fragment key={blocks.length}>{bold(run.join("\n"))}</Fragment>);
    run = [];
  };
  for (const line of lines) {
    const item = /^\s*[-*•]\s+(.*)$/.exec(line);
    if (!item) {
      run.push(line);
      continue;
    }
    endRun();
    blocks.push(
      <span key={blocks.length} data-item className="flex gap-[0.4em]">
        <span aria-hidden="true">•</span>
        <span>{bold(item[1])}</span>
      </span>,
    );
  }
  endRun();
  return blocks;
}

/** The posting as the server takes it back: without where it stands. */
function withoutState(posting: ShownPosting): FoundPosting {
  const { state, ...found } = posting;
  void state;
  return found;
}

function PostingList({
  postings,
  wide,
  selectedKey,
  now,
  onSelect,
  scoring,
  onScore,
  chosen,
  onToggle,
  onClear,
}: {
  postings: ShownPosting[];
  /** No posting open beside it: the cards fill the width in columns. */
  wide: boolean;
  selectedKey: string | null;
  now: Date;
  onSelect: (key: string, options?: { reveal?: boolean }) => void;
  /** Postings being scored, by postingKey. */
  scoring: Record<string, unknown>;
  onScore: (posting: ShownPosting) => void;
  /** Postings ticked for the selection bar, by postingKey. */
  chosen: ReadonlySet<string>;
  onToggle: (key: string, range: boolean) => void;
  onClear: () => void;
}) {
  // Up and down move through the list, as in a mail inbox; x ticks the posting, Escape unticks all.
  const move = (event: KeyboardEvent<HTMLUListElement>) => {
    const buttons = [...event.currentTarget.querySelectorAll<HTMLButtonElement>("button[data-posting]")];
    const index = buttons.indexOf(document.activeElement as HTMLButtonElement);
    if (index >= 0 && event.key === "x" && !event.metaKey && !event.ctrlKey && !event.altKey) {
      event.preventDefault();
      onToggle(buttons[index].dataset.posting!, event.shiftKey);
      return;
    }
    if (event.key === "Escape" && chosen.size > 0) {
      event.preventDefault();
      onClear();
      return;
    }
    if (event.key !== "ArrowDown" && event.key !== "ArrowUp") return;
    if (index < 0) return;
    const target = buttons[index + (event.key === "ArrowDown" ? 1 : -1)];
    if (!target) return;
    event.preventDefault();
    target.focus();
    onSelect(target.dataset.posting!);
  };

  return (
    <ul aria-label="Postings" className={cn("gap-2", wide ? "grid grid-cols-[repeat(auto-fill,minmax(340px,1fr))]" : "flex flex-col")} onKeyDown={move}>
      {postings.map((posting) => {
        const key = postingKey(posting);
        const current = key === selectedKey;
        const title = posting.title || "Untitled posting";
        const scoreLabel = scoring[key] ? "Scoring…" : "Score";
        return (
          // The last card always renders in full, so its real height, not the placeholder's, sits above Show more.
          <li key={key} className={cn("group relative [contain-intrinsic-size:auto_118px] [content-visibility:auto] last:[content-visibility:visible]", posting.state.dismissed && "opacity-60 grayscale")}>
            <button
              type="button"
              data-posting={key}
              aria-pressed={current}
              onClick={() => onSelect(key, { reveal: true })}
              className={cn(
                "flex h-full w-full items-start gap-3 rounded-card border bg-card py-3.5 pr-4 pl-11 text-left group-hover:border-line-strong",
                current ? "border-primary bg-selected shadow-[0_0_0_1px_var(--color-primary)]" : "border-line-card",
              )}
            >
              <span className="flex min-w-0 flex-1 flex-col gap-1">
                <span className="flex flex-wrap items-start gap-x-2 gap-y-1">
                  <span className="text-field font-medium text-pretty">{title}</span>
                  <StateBadges state={posting.state} />
                </span>
                <span className="line-clamp-1 text-meta text-muted">{[posting.company, posting.place].filter(Boolean).join(" · ")}</span>
                <PostingChips posting={posting} />
                <span className="flex items-center justify-between gap-3">
                  <span className="min-w-0 truncate text-xs text-muted">
                    {[postedAgo(posting.postedAt, now), posting.via && `via ${posting.via}`, posting.salary].filter(Boolean).join(" · ")}
                  </span>
                  <SourceAttribution source={posting.source} url={posting.url} placeholder />
                </span>
              </span>
              {/* The score's corner: the ring, or room for the Score button that lies over it. */}
              {posting.state.score ? <ScoreRing score={posting.state.score.score} /> : <span aria-hidden className="size-11 shrink-0" />}
            </button>
            {/* A button can't hold a checkbox either: it lies over the room the card keeps on the left, with a hit area the height of the title. */}
            <label className="absolute top-px left-px flex size-11 cursor-pointer items-center justify-center rounded-l-card pt-px">
              <input
                type="checkbox"
                checked={chosen.has(key)}
                onChange={() => {}}
                onClick={(event) => onToggle(key, event.shiftKey)}
                aria-label={`Select “${title}”`}
                className="m-0 size-4 cursor-pointer accent-primary"
              />
            </label>
            {/* A button can't hold another, so Score lies over the score's corner, inside the card's border and padding. */}
            {!posting.state.score && (
              <span className="pointer-events-none absolute top-[15px] right-[17px] grid size-11 place-items-center">
                <IconButton
                  className="pointer-events-auto border-dashed"
                  label={`${scoreLabel} “${title}”`}
                  tooltip={scoring[key] ? "Scoring…" : "Score against your profile"}
                  icon={scoring[key] ? <LoaderCircle size={17} aria-hidden className="motion-safe:animate-spin" /> : <Gauge size={17} aria-hidden />}
                  aria-disabled={scoring[key] ? true : undefined}
                  onClick={scoring[key] ? undefined : () => onScore(posting)}
                />
              </span>
            )}
            {/* Adzuna's label is a link, so it lies over room the card keeps too (E14-2). */}
            {linksAttribution(posting.source) && (
              <span className="pointer-events-none absolute inset-0 flex items-end justify-end border border-transparent py-3.5 pr-[72px] pl-4">
                <SourceAttribution source={posting.source} url={posting.url} className="pointer-events-auto" />
              </span>
            )}
          </li>
        );
      })}
    </ul>
  );
}

/** Work mode and contract at a glance; nothing when the source didn't say. */
function PostingChips({ posting }: { posting: FoundPosting }) {
  const chips = [posting.workMode && WORK_MODE_LABELS[posting.workMode], posting.employmentType && EMPLOYMENT_LABELS[posting.employmentType]].filter(Boolean) as string[];
  if (chips.length === 0) return null;
  return (
    <span className="flex flex-wrap gap-1.5">
      {chips.map((chip) => (
        <span key={chip} className="rounded-full border border-line-card px-2 py-px text-xs text-ink">
          {chip}
        </span>
      ))}
    </span>
  );
}

function StateBadges({ state }: { state: PostingState }) {
  const progress = state.applied ? "Applied" : state.applicationId ? "Draft" : state.opened ? "Opened" : "";
  const badges = [progress, state.saved && "Saved", state.dismissed && "Dismissed"].filter(Boolean) as string[];
  if (badges.length === 0) return null;
  return (
    <span className="flex shrink-0 gap-1.5">
      {badges.map((badge) => (
        <span key={badge} className="rounded-full bg-track px-2 py-0.5 text-xs text-ink">
          {badge}
        </span>
      ))}
    </span>
  );
}

/** A posting's score (#208): its band, why it fits, and what gives pause. */
function Fit({ fit }: { fit: PostingFit }) {
  return (
    <div className="flex items-start gap-3.5 border-b border-line px-5 py-4 sm:px-7">
      <ScoreRing score={fit.score} />
      <div className="flex min-w-0 flex-col gap-1.5 text-sm">
        <p className="font-medium">
          {fitBand(fit.score)} · {fit.score} of 100
        </p>
        {fit.reasons.length > 0 && (
          <ul aria-label="Why it fits" className="flex list-disc flex-col gap-0.5 pl-5 text-muted">
            {fit.reasons.map((reason, index) => (
              <li key={index}>{reason}</li>
            ))}
          </ul>
        )}
        {fit.redFlags.length > 0 && (
          <div className="text-meta text-warning">
            <p className="font-medium">Worth knowing</p>
            <ul className="flex list-disc flex-col gap-0.5 pl-5">
              {fit.redFlags.map((flag, index) => (
                <li key={index}>{flag}</li>
              ))}
            </ul>
          </div>
        )}
      </div>
    </div>
  );
}

type Text = { status: "ready"; text: string } | { status: "loading" } | { status: "partial"; text: string };

/** The selected posting: its facts, what to do with it, and its whole text. */
function PostingDetail({
  ref,
  posting,
  now,
  onClose,
  onSave,
  onUnsave,
  onDismiss,
  onRestore,
  scoring,
  onScore,
  opening,
  onOpen,
  children,
}: {
  ref: Ref<HTMLElement>;
  posting: ShownPosting;
  now: Date;
  /** Closes it, so the list has the whole width. */
  onClose: () => void;
  onSave: () => void;
  onUnsave: () => void;
  onDismiss: () => void;
  onRestore: () => void;
  /** While it's being scored (#208): the step under way. */
  scoring: { step: string | null } | null;
  onScore: () => void;
  /** Opening it in the shared Chrome. */
  opening: boolean;
  onOpen: () => void;
  /** More actions, before Save (E14-8). */
  children?: ReactNode;
}) {
  const headingId = useId();
  const sourcePage = arbeitsagenturPage(posting);
  // The posting as first shown; the component is keyed by it.
  const [initial] = useState(posting);
  const [text, setText] = useState<Text>(initial.complete ? { status: "ready", text: initial.description } : { status: "loading" });

  // A source that only sent the start: ask for the rest (E14-2, E14-3).
  useEffect(() => {
    if (initial.complete) return;
    let current = true;
    void loadFullText({ posting: withoutState(initial) }).then((result) => {
      if (!current) return;
      const full = result.ok ? result.data.text : null;
      setText(full ? { status: "ready", text: full } : { status: "partial", text: initial.description });
    });
    return () => {
      current = false;
    };
  }, [initial]);

  const { state } = posting;
  const ago = postedAgo(posting.postedAt, now);

  return (
    <section
      ref={ref}
      aria-labelledby={headingId}
      className="relative flex min-w-0 flex-[999_1_420px] scroll-mt-[121px] flex-col gap-4 rounded-panel border border-line-card bg-card p-5 max-lg:order-first max-lg:max-h-[75vh] sm:p-7 lg:sticky lg:top-[121px] lg:max-h-[calc(100dvh-145px)]"
    >
      <IconButton variant="ghost" label="Close posting" icon={<X size={18} aria-hidden />} onClick={onClose} className="absolute top-4 right-4" />
      <div className="flex flex-col gap-1.5 pr-10">
        <h2 id={headingId} className="font-display text-section text-pretty">
          {posting.title || "Untitled posting"}
        </h2>
        <p className="text-sm text-muted">{[posting.company, ...postingFacts(posting)].filter(Boolean).join(" · ")}</p>
        {(ago || posting.via) && (
          <p className="text-meta text-muted">{[ago && `Posted ${ago === "Today" || ago === "Yesterday" ? ago.toLowerCase() : ago}`, posting.via && `via ${posting.via}`].filter(Boolean).join(" · ")}</p>
        )}
      </div>

      {state.applicationId && (
        <p role="note" className="rounded-card bg-track px-4 py-3 text-meta">
          {state.applied ? "You've applied for this." : "There's a draft application for this."}{" "}
          <Link href={`/applications/${state.applicationId}`} className="underline underline-offset-2">
            Open the application
          </Link>
        </p>
      )}

      <div className="flex flex-wrap items-center gap-2">
        {children}
        {state.dismissed && (
          <Button variant="secondary" size="sm" onClick={onRestore}>
            Bring back
          </Button>
        )}
        <span className="flex flex-wrap items-center gap-1.5">
          {!state.dismissed && (
            <IconButton
              size="sm"
              label={state.saved ? "Saved" : "Save"}
              tooltip={state.saved ? "Saved. Click to remove" : "Save for later"}
              aria-pressed={state.saved}
              icon={state.saved ? <BookmarkCheck size={16} aria-hidden /> : <Bookmark size={16} aria-hidden />}
              onClick={state.saved ? onUnsave : onSave}
            />
          )}
          {posting.url && (
            <IconButton
              size="sm"
              label="Open in Chrome"
              tooltip={opening ? "Opening…" : "Open in the shared Chrome"}
              icon={opening ? <LoaderCircle size={16} aria-hidden className="motion-safe:animate-spin" /> : <AppWindow size={16} aria-hidden />}
              aria-disabled={opening || undefined}
              onClick={opening ? undefined : onOpen}
            />
          )}
          {posting.url && (
            <Tooltip label="Open posting">
              <a href={posting.url} target="_blank" rel="noopener noreferrer" aria-label="Open posting (opens in a new tab)" className={iconButtonClassName("outline", "sm", "hover:text-ink")}>
                <ExternalLink size={16} aria-hidden />
              </a>
            </Tooltip>
          )}
          {/* A BA posting with a link of its own still links to its ad on arbeitsagentur.de (#223). */}
          {sourcePage && sourcePage !== posting.url && (
            <Tooltip label="On arbeitsagentur.de">
              <a href={sourcePage} target="_blank" rel="noopener noreferrer" aria-label="On arbeitsagentur.de (opens in a new tab)" className={iconButtonClassName("outline", "sm", "hover:text-ink")}>
                <Landmark size={16} aria-hidden />
              </a>
            </Tooltip>
          )}
          <IconButton
            size="sm"
            label={scoring ? "Scoring…" : state.score ? "Score again" : "Score"}
            tooltip={scoring ? "Scoring…" : state.score ? "Score again" : "Score against your profile"}
            icon={scoring ? <LoaderCircle size={16} aria-hidden className="motion-safe:animate-spin" /> : <Gauge size={16} aria-hidden />}
            aria-disabled={scoring ? true : undefined}
            onClick={scoring ? undefined : onScore}
          />
          {!state.dismissed && (
            <IconButton size="sm" label="Dismiss" tooltip="Dismiss: keep it out of your searches" icon={<EyeOff size={16} aria-hidden />} onClick={onDismiss} />
          )}
        </span>
      </div>

      {/* The fit and the text scroll together, so the title and actions stay in view and a long fit can't squeeze the text
          away; focusable, so it scrolls from the keyboard too. */}
      <div tabIndex={0} role="region" aria-label={state.score || scoring ? "Fit and posting text" : "Posting text"} className="-mx-5 min-h-0 flex-1 scrollbar-subtle overflow-y-auto border-t border-line sm:-mx-7">
        {scoring ? (
          <p role="status" className="px-5 pt-4 text-meta text-muted sm:px-7">
            {scoring.step ?? "Starting…"}
          </p>
        ) : (
          state.score && <Fit fit={state.score} />
        )}
        <div className="px-5 pt-4 sm:px-7">
          {text.status === "loading" ? (
            <p role="status" className="text-sm text-muted">
              Getting the whole posting…
            </p>
          ) : (
            <>
              {text.status === "partial" && (
                <p className="mb-3 rounded-card bg-warning-surface px-4 py-3 text-meta text-warning">
                  This is only the start of the posting. When you start an application, you can paste the rest from the posting&apos;s page.
                </p>
              )}
              <div className="text-sm leading-relaxed whitespace-pre-line">{text.text ? withEmphasis(text.text) : "The source didn't send a description."}</div>
            </>
          )}
        </div>
      </div>
      {/* As the source's terms ask (E14-2, E14-3). */}
      <SourceAttribution source={posting.source} url={posting.url} className="self-start" />
    </section>
  );
}

/** What to do with the ticked postings; it rises into view at the bottom of the window. */
function SelectionBar({
  count,
  opening,
  onOpen,
  onScore,
  onSave,
  onDismiss,
  onClear,
}: {
  count: number;
  opening: boolean;
  onOpen: () => void;
  onScore: () => void;
  onSave?: () => void;
  onDismiss?: () => void;
  onClear: () => void;
}) {
  return (
    <div
      role="toolbar"
      aria-label="Selected postings"
      className="fixed inset-x-4 bottom-5 z-30 mx-auto flex w-fit max-w-[calc(100vw-2rem)] airmail-edge flex-wrap items-center gap-2 rounded-panel py-2 pr-2 pl-4 shadow-menu motion-safe:animate-bar-in motion-reduce:animate-fade-in"
    >
      <p role="status" className="mr-1 text-meta tabular-nums">
        {plural(count, "posting", "postings")} selected
      </p>
      <Button size="sm" aria-disabled={opening || count > MAX_TABS || undefined} title={count > MAX_TABS ? `Open at most ${MAX_TABS} at a time` : undefined} onClick={opening || count > MAX_TABS ? undefined : onOpen}>
        {opening ? "Opening…" : "Open in Chrome"}
      </Button>
      <Button size="sm" variant="secondary" onClick={onScore}>
        Score
      </Button>
      {onSave && (
        <Button size="sm" variant="secondary" onClick={onSave}>
          Save
        </Button>
      )}
      {onDismiss && (
        <Button size="sm" variant="secondary" onClick={onDismiss}>
          Dismiss
        </Button>
      )}
      <Button size="sm" variant="text" onClick={onClear}>
        Clear
      </Button>
    </div>
  );
}
