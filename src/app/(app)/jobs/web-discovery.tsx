"use client";
import { useState } from "react";
import Link from "next/link";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Select } from "@/components/ui/select";
import { discoverWebPostings } from "./actions";

type Result = { title: string; url: string; description: string };
export function WebDiscovery() {
  const [query, setQuery] = useState(""), [scope, setScope] = useState<"research" | "careers" | "web">("research");
  const [results, setResults] = useState<Result[] | null>(null), [busy, setBusy] = useState(false), [error, setError] = useState("");
  return <details className="mx-10 mb-5 rounded-panel border border-line bg-card p-5"><summary className="cursor-pointer text-sm font-medium">Discover academic and company vacancies on the web</summary><form className="mt-3 flex flex-col gap-3" onSubmit={async (event) => { event.preventDefault(); setBusy(true); setError(""); const result = await discoverWebPostings({ query, scope }); setBusy(false); if (result.ok) setResults(result.data); else setError(result.error); }}><p className="text-sm text-muted">Search indexed vacancy pages beyond job aggregators using Brave Search. Include your target country in this query; the job filters below do not apply here. Snippets do not confirm that a vacancy is still open. Fetch and check the original posting before preparing an application.</p><Input label="Web vacancy query" value={query} maxLength={200} required placeholder="PhD EEG Germany" onChange={(event) => setQuery(event.target.value)} /><Select label="Web search scope" value={scope} onChange={(event) => setScope(event.target.value as typeof scope)}><option value="research">EURAXESS research vacancies</option><option value="careers">Company career boards</option><option value="web">Whole web, including university sites</option></Select><Button className="self-start" type="submit" disabled={busy || !query.trim()}>{busy ? "Searching the web…" : "Search vacancy pages"}</Button><Link href="/settings?section=jobs" className="text-sm underline">Configure web search</Link>{error && <p role="alert" className="text-sm text-error">{error}</p>}{results && <p role="status" className="text-sm">{results.length} indexed pages found.</p>}{results?.map((result) => <article key={result.url} className="flex flex-col items-start gap-2 border-t border-line pt-3"><a href={result.url} target="_blank" rel="noopener noreferrer" className="font-medium underline">{result.title}</a><p className="text-sm text-muted">{result.description}</p><Link href={`/new?url=${encodeURIComponent(result.url)}`} className="text-sm underline">Start application from this URL</Link></article>)}</form></details>;
}
