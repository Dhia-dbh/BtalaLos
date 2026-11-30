"use client";
import { useState } from "react";
import { Button } from "@/components/ui/button";
import { Card } from "@/components/ui/card";
import { Input } from "@/components/ui/input";
import { toastResult } from "@/components/toast";
import { saveBraveSearchKey, testBraveSearch } from "./actions";

export function WebSearchSettings({ configured }: { configured: boolean }) {
  const [value, setValue] = useState(""), [saved, setSaved] = useState(configured), [busy, setBusy] = useState(false);
  const change = async (clear = false) => {
    setBusy(true);
    const result = toastResult(await saveBraveSearchKey({ change: clear ? { action: "clear" } : { action: "set", value } }));
    if (result.ok) { setSaved(result.data.configured); setValue(""); }
    setBusy(false);
  };
  return <Card className="mt-5 flex flex-col gap-3"><h2 className="font-display text-section">Recruiter web search</h2><p className="text-sm text-muted">Brave Search finds publicly indexed LinkedIn profile links. It does not open LinkedIn or send messages. Searches use the company and recruiter name from the application. A separate API key is required; requests count against your Brave plan.</p><a className="text-sm underline" href="https://brave.com/search/api/" target="_blank" rel="noopener noreferrer">Get a Brave Search API key</a><p role="status" className="text-sm">{saved ? "Key saved" : "No key configured"}</p><Input label="Brave Search API key" type="password" autoComplete="new-password" value={value} onChange={(event) => setValue(event.target.value)} /><div className="flex flex-wrap gap-3"><Button disabled={busy || !value.trim()} onClick={() => void change()}>Save key</Button><Button variant="secondary" disabled={busy || !saved} onClick={() => void change(true)}>Remove key</Button><Button variant="secondary" disabled={busy || !saved || Boolean(value)} onClick={async () => { setBusy(true); toastResult(await testBraveSearch({})); setBusy(false); }}>Test search</Button></div></Card>;
}
