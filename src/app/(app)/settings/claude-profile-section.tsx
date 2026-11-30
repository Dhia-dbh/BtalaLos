"use client";

import { useEffect, useState } from "react";

import { useTrackSave } from "@/components/save-tracker";
import { toastResult } from "@/components/toast";
import { Button } from "@/components/ui/button";
import { Card } from "@/components/ui/card";
import { Select } from "@/components/ui/select";
import { claudeProfileDir, type ClaudeProfileOption } from "@/lib/ai/claude-profile";

import { listClaudeProfiles, saveClaudeProfile } from "./actions";

type ProfileList = { loading: true } | { loading: false; profiles: ClaudeProfileOption[]; problem: string | null };

const toProfileList = (result: Awaited<ReturnType<typeof listClaudeProfiles>>): ProfileList =>
  result.ok ? { loading: false, ...result.data } : { loading: false, profiles: [], problem: result.error };

const SERVICE_DEFAULT = "";

/**
 * The Claude Code profile (config directory) for every Claude call on the
 * host: preparation, research, browser AI, and the Claude bridge behind
 * OpenAI-compatible. Listed by the host companion; saves when picked.
 */
export function ClaudeProfileSection({ initial }: { initial: string | null }) {
  const track = useTrackSave();
  const [profile, setProfile] = useState(initial ?? SERVICE_DEFAULT);
  const [list, setList] = useState<ProfileList>({ loading: true });

  const reload = () => {
    setList({ loading: true });
    void listClaudeProfiles({}).then((result) => setList(toProfileList(result)));
  };

  useEffect(() => {
    let current = true;
    void listClaudeProfiles({}).then((result) => {
      if (current) setList(toProfileList(result));
    });
    return () => {
      current = false;
    };
  }, []);

  const choose = (next: string) => {
    const previous = profile;
    setProfile(next);
    void track(saveClaudeProfile({ profile: next || null })).then((result) => {
      if (!toastResult(result).ok) setProfile(previous);
    });
  };

  const profiles = list.loading ? [] : list.profiles;
  // A saved profile the host no longer lists stays selectable, so the select shows what's in effect.
  const missing = profile && !profiles.some((entry) => entry.id === profile) ? profile : null;
  const chosen = profiles.find((entry) => entry.id === profile);

  return (
    <Card className="mt-5 flex flex-col gap-3">
      <h2 className="font-display text-section">Claude profile</h2>
      <p className="text-sm text-muted">
        The Claude Code account the host uses wherever Btalalos runs Claude: preparation, research, browser AI and the Claude bridge. Each profile is a config directory, ~/.claude or ~/.claude-&lt;name&gt;.
      </p>
      <div className="flex flex-wrap items-end gap-3">
        <Select label="Profile" value={profile} disabled={list.loading} onChange={(event) => choose(event.target.value)}>
          <option value={SERVICE_DEFAULT}>Service default (DOSSIER_CLAUDE_BIN)</option>
          {profiles.map((entry) => (
            <option key={entry.id} value={entry.id}>
              {entry.id} · {entry.signedIn ? (entry.email ?? "signed in") : "not signed in"}
            </option>
          ))}
          {missing && <option value={missing}>{missing} · not found on the host</option>}
        </Select>
        <Button variant="secondary" disabled={list.loading} onClick={reload}>
          {list.loading ? "Loading…" : "Reload profiles"}
        </Button>
      </div>
      {!list.loading && list.problem && <p role="alert" className="text-sm text-error">{list.problem}</p>}
      {profile && (chosen ? !chosen.signedIn : missing) && (
        <p role="alert" className="text-sm text-error">
          Sign in on the host: CLAUDE_CONFIG_DIR={claudeProfileDir(profile)} claude auth login
        </p>
      )}
    </Card>
  );
}
