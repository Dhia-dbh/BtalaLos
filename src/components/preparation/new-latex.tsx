"use client";
import { EmailDraftingSelect } from "./email-drafting-select";
import type { EmailDraftMode } from "@/lib/email-drafting";
import Link from "next/link";
import { useRouter } from "next/navigation";
import { useState } from "react";
import { Button } from "@/components/ui/button";
import { Card } from "@/components/ui/card";
import { Input } from "@/components/ui/input";
import { Select } from "@/components/ui/select";
import { Textarea } from "@/components/ui/textarea";
import { toast } from "@/components/toast";
import { CliPicker } from "./cli-picker";
import { EMPTY_PROJECT, type CliOptions } from "@/lib/preparation/types";
import { DEFAULT_FOLLOWUP_TEMPLATES, FOLLOWUP_RULE_LABELS, type FollowupRule, type FollowupTemplate } from "@/lib/preparation/followup-template";
import { preparationRequest } from "./client";
export function NewLatex({
  profiles,
  initialPosting = "",
  initialUrl = "",
  initialCli = EMPTY_PROJECT,
  configured,
  globalEmailDraftMode = "AUTO",
  templates = DEFAULT_FOLLOWUP_TEMPLATES,
  detectedRule = null,
}: {
  profiles: { id: string; name: string }[];
  initialPosting?: string;
  initialUrl?: string;
  initialCli?: CliOptions;
  configured: boolean;
  globalEmailDraftMode?: EmailDraftMode;
  /** The base branch of each kind of application (Settings → LaTeX project). */
  templates?: FollowupTemplate[];
  /** The kind read from the Find jobs posting it starts from, if it decides one. */
  detectedRule?: FollowupRule | null;
}) {
  const router = useRouter();
  const [baseRule, setBaseRule] = useState<FollowupRule | "">(detectedRule ?? "");
  const [emailDraftMode, setEmailDraftMode] = useState<EmailDraftMode | null>(null);
  const [cliOverride, setCli] = useState<CliOptions | null>(null);
  const cli = cliOverride ?? initialCli;
  const [posting, setPosting] = useState(initialPosting),
    [postingUrl, setPostingUrl] = useState(initialUrl),
    [profileId, setProfileId] = useState("");
  const [instructions, setInstructions] = useState("");
  const [busy, setBusy] = useState(false);
  return (
    <form
      className="flex max-w-4xl flex-col gap-5 px-page pb-16"
      onSubmit={async (event) => {
        event.preventDefault();
        if (busy) return;
        setBusy(true);
        try {
          const result = await preparationRequest<{ id: string }>("create", {
            posting,
            baseRule,
            postingUrl,
            profileId,
            emailDraftMode,
            instructions,
            ...(cli.model ? { cli: { provider: cli.provider, model: cli.model, effort: cli.effort } } : {}),
          });
          router.push(`/applications/${result.id}`);
        } catch (error) {
          toast((error as Error).message);
        } finally {
          setBusy(false);
        }
      }}
    >
      {/* Two to a row, like the native New application's options. */}
      <div className="grid items-start gap-4 sm:grid-cols-2">
      <Select
        label="Kind of application"
        value={baseRule}
        onChange={(event) => setBaseRule(event.target.value as FollowupRule | "")}
        required
        hint={detectedRule ? "Read from the posting. Change it if it's wrong." : "Its CV and letter start from this branch."}
      >
        <option value="">Choose the kind</option>
        {templates.map((template) => (
          <option key={template.rule} value={template.rule}>
            {FOLLOWUP_RULE_LABELS[template.rule]} · {template.baseRef}
          </option>
        ))}
      </Select>
      <Select
        label="Document mode"
        value="LATEX"
        onChange={() => {
          const query = new URLSearchParams(window.location.search);
          query.set("mode", "NATIVE");
          router.push(`/new?${query}`);
        }}
      >
        <option value="NATIVE">Btalalos documents</option>
        <option value="LATEX">LaTeX project</option>
      </Select>
      </div>
      <Card className="flex flex-col gap-4">
        {!configured && (
          <p role="status" className="text-sm text-muted">
            Configure and save your existing LaTeX project in Settings before
            preparing an application.
          </p>
        )}
        <Textarea
          label="Job posting"
          rows={13}
          value={posting}
          onChange={(event) => setPosting(event.target.value)}
          required
          maxLength={100_000}
        />
        <Input
          label="Posting URL (optional)"
          value={postingUrl}
          onChange={(event) => setPostingUrl(event.target.value)}
        />
        <Select
          label="Application profile"
          value={profileId}
          onChange={(event) => setProfileId(event.target.value)}
          required
        >
          <option value="">Select a profile</option>
          {profiles.map((profile) => (
            <option key={profile.id} value={profile.id}>
              {profile.name}
            </option>
          ))}
        </Select>
        <EmailDraftingSelect value={emailDraftMode} globalMode={globalEmailDraftMode} onChange={setEmailDraftMode} disabled={busy} />
        <p className="text-sm text-muted">
          Defaults come from Settings → LaTeX project. Changes here apply only to this application.
        </p>
        <CliPicker value={cli} onChange={setCli} disabled={busy} />
        <Textarea
          label="Tailoring instructions (optional)"
          rows={3}
          value={instructions}
          onChange={(event) => setInstructions(event.target.value)}
          maxLength={4000}
        />
        <p className="text-sm text-muted">
          {baseRule === "PHD" ? "Preparation tailors your CV and cover letter." : "Preparation keeps your base CV unchanged and writes a cover letter."} A merged PDF and email drafting follow your selected policy.
        </p>
        <div className="flex flex-wrap items-center gap-4">
          <Button
            type="submit"
            disabled={busy || !profiles.length || !configured || !cli.model.trim()}
          >
            {busy ? "Starting preparation…" : "Prepare application"}
          </Button>
          <Link href="/settings?section=latex" className="text-sm underline">
            Configure LaTeX project
          </Link>
          <Link href="/settings?section=profiles" className="text-sm underline">
            Manage job profiles and PDF bundles
          </Link>
        </div>
      </Card>
    </form>
  );
}
