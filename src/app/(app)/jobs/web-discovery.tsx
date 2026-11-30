"use client";

import Link from "next/link";
import { useState, type FormEvent } from "react";

import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Select } from "@/components/ui/select";

import { discoverWebPostings } from "./actions";

type Result = { title: string; url: string; description: string };

/** Vacancy pages beyond the job sources, found with Brave Search. */
export function WebDiscovery() {
  const [query, setQuery] = useState("");
  const [scope, setScope] = useState<"research" | "careers" | "web">("research");
  const [results, setResults] = useState<Result[] | null>(null);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState("");
  const submit = async (event: FormEvent) => {
    event.preventDefault();
    setBusy(true);
    setError("");
    const result = await discoverWebPostings({ query, scope });
    setBusy(false);
    if (result.ok) setResults(result.data);
    else setError(result.error);
  };
  return (
    <form className="flex flex-col gap-3" onSubmit={(event) => void submit(event)}>
      <p className="text-sm text-muted">
        Searches indexed vacancy pages with Brave Search. Put the country in the query: the search filters don&apos;t apply here. A result may be closed; check the posting before you apply.{" "}
        <Link href="/settings?section=jobs" className="underline underline-offset-2">
          Set up web search
        </Link>
      </p>
      <div className="grid gap-3 sm:grid-cols-[2fr_1fr_auto] sm:items-end">
        <Input label="Web vacancy query" value={query} maxLength={200} required placeholder="PhD EEG Germany…" onChange={(event) => setQuery(event.target.value)} />
        <Select label="Where to look" value={scope} onChange={(event) => setScope(event.target.value as typeof scope)}>
          <option value="research">EURAXESS research vacancies</option>
          <option value="careers">Company career boards</option>
          <option value="web">Whole web, including university sites</option>
        </Select>
        <Button type="submit" disabled={busy || !query.trim()}>
          {busy ? "Searching…" : "Search pages"}
        </Button>
      </div>
      {error && (
        <p role="alert" className="text-sm text-error">
          {error}
        </p>
      )}
      {results && (
        <p role="status" className="text-meta text-muted">
          {results.length} {results.length === 1 ? "page" : "pages"} found
        </p>
      )}
      {results?.map((result) => (
        <article key={result.url} className="flex flex-col items-start gap-1 border-t border-line pt-3">
          <a href={result.url} target="_blank" rel="noopener noreferrer" className="font-medium underline underline-offset-2">
            {result.title}
          </a>
          <p className="text-sm text-muted">{result.description}</p>
          <Link href={`/new?url=${encodeURIComponent(result.url)}`} className="text-sm leading-6 underline underline-offset-2">
            Start application from this page
          </Link>
        </article>
      ))}
    </form>
  );
}
