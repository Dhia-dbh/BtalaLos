"use server";

import { z } from "zod";

import { action, ActionError } from "@/lib/action";
import { isAiConfigured, isAiUsable } from "@/lib/ai/config";
import { AiError } from "@/lib/ai/errors";
import { handOffFoundPosting, handsOffToClaude } from "@/lib/connector/handoff";
import { clearJobSearchCache } from "@/lib/job-search/cache";
import { loadJobSearchConfig } from "@/lib/job-search/config";
import { fullText } from "@/lib/job-search/find";
import { foundPostingSchema, POSTING_SOURCES, postingKey, safeLink, searchQuerySchema } from "@/lib/job-search/search";
import { discoverPostingsJob, discoveryInputSchema, DISCOVERY_JOB_KEY } from "@/lib/job-search/discover";
import { findUnfinishedJobs, startJob } from "@/lib/jobs/runner";
import { scoreJobKey, scorePostingJob } from "@/lib/jobs/score-posting";
import { removeSearch, runSearch, showMoreFor } from "@/lib/posting-searches";
import { dismissPosting, openPosting, savePosting, storePosting, unmarkPosting } from "@/lib/postings";
import { prisma } from "@/lib/prisma";
import { discoveryProfileSchema } from "@/lib/research/types";
import { loadSettings, saveSettings } from "@/lib/settings-data";

// Find jobs (E14-6). Each search is kept with what it found (E14-10).
// Postings come back from the screen as the search gave them, checked
// against the posting shape.

const postingRef = z.object({ source: z.enum(POSTING_SOURCES), externalId: z.string().min(1).max(500) });
const searchId = z.string().min(1).max(100);

/** "I understand" under the Bundesagentur für Arbeit's note (#223), for a BA choice made before it, or by DOSSIER_JOBS_SOURCE. */
export const acceptArbeitsagenturNote = action(z.object({}), async () => {
  const { arbeitsagentur } = await loadJobSearchConfig();
  if (!arbeitsagentur.offered) throw new ActionError("The Bundesagentur für Arbeit isn't offered on this server.");
  await saveSettings({ arbeitsagenturAcceptedAt: new Date().toISOString() });
  return null;
});

/** "Search": asks the chosen source and keeps the search with what it found; gives its id, or what went wrong. */
export const runJobSearch = action(z.object({ query: searchQuerySchema }), ({ query }) => runSearch(query));

/** "Show more": the next page, added to the kept search. */
export const showMorePostings = action(z.object({ searchId }), ({ searchId }) => showMoreFor(searchId));

/** Removes a kept search and what it found; saved postings stay. */
export const removeJobSearch = action(z.object({ id: searchId }), async ({ id }, { toast }) => {
  await removeSearch(id);
  toast("Search removed. Saved postings from it stay in Saved.");
  return null;
});

export const clearScoresAndSearchCache = action(z.object({}), async (_, { toast }) => {
  await prisma.postingScore.deleteMany();
  clearJobSearchCache();
  toast("Job-fit scores and search cache cleared. Search or score again to retry.");
  return null;
});

/** The whole text of a posting the search only gave the start of; null when it can't be had. */
export const loadFullText = action(z.object({ posting: foundPostingSchema }), async ({ posting }) => ({ text: await fullText(posting) }));

export const savePostingForLater = action(z.object({ posting: foundPostingSchema }), async ({ posting }, { toast }) => {
  const saved = await savePosting(posting);
  toast("Saved for later.");
  return { postingId: saved.id };
});

export const unsavePosting = action(postingRef, async (ref, { toast }) => {
  await unmarkPosting(ref, "saved");
  toast("Removed from Saved.");
  return null;
});

/** Dismiss: out of this and later searches. Says whether it was saved, so Undo can put it back. */
export const dismissFoundPosting = action(z.object({ posting: foundPostingSchema }), ({ posting }) => dismissPosting(posting));

/**
 * "Start application" (E14-8): keeps the posting with its whole text when it
 * can be had, for New application to open from its id.
 */
export const startApplicationFrom = action(z.object({ posting: foundPostingSchema }), async ({ posting }) => {
  const text = await fullText(posting);
  const stored = await storePosting(text ? { ...posting, description: text, complete: true } : posting);
  return { postingId: stored.id };
});

/** Brings a dismissed posting back, into Saved again when it was there (Undo). */
export const restorePosting = action(postingRef.extend({ saved: z.boolean() }), async ({ saved, ...ref }) => {
  await unmarkPosting(ref, "dismissed", { saved });
  return null;
});

/**
 * "Score" (#208): how well a posting fits the profile, in the background; a
 * scoring under way is followed, not started again. With the Claude connector
 * on and no AI model of Btalalos's own, a Claude chat scores it instead (#221).
 */
export const startScoringPosting = action(z.object({ posting: foundPostingSchema }), async ({ posting }): Promise<{ jobId: string } | { handoff: string }> => {
  if (await handsOffToClaude(await isAiUsable())) return { handoff: await handOffFoundPosting(posting, "score") };
  if (!(await isAiConfigured())) throw new ActionError("Choose an AI provider in Settings → AI provider first.");
  const key = scoreJobKey(posting);
  const [unfinished] = await findUnfinishedJobs(key);
  return { jobId: unfinished?.id ?? (await startJob(scorePostingJob, { posting }, { key })) };
});

/**
 * "Open in Chrome": opens the postings as tabs in the shared Chrome, where
 * the user's logins are, reusing a tab already on the page. They're kept as
 * opened, so the tracker's submission report links back to them.
 */
export const openPostingsInChrome = action(z.object({ postings: z.array(foundPostingSchema).min(1).max(10) }), async ({ postings }, { toast }) => {
  const urls = postings.map((posting) => safeLink(posting.url));
  if (urls.some((url) => !url)) throw new ActionError("A posting without a link can't be opened. Leave it out and try again.");
  const { hostBrowser } = await import("@/lib/browser/service");
  let tabs: { opened: number; reused: number };
  try {
    tabs = await hostBrowser("open-tabs", { profile: "portals", urls }, AbortSignal.timeout(60_000));
  } catch (error) {
    if (error instanceof AiError) throw new ActionError(error.message);
    throw error;
  }
  const stored = await Promise.all(postings.map(openPosting));
  toast(tabs.reused ? `Opened ${tabs.opened} in Chrome; ${tabs.reused} already had a tab.` : postings.length === 1 ? "Opened in Chrome." : `Opened ${tabs.opened} tabs in Chrome.`);
  return { postingIds: Object.fromEntries(postings.map((posting, index) => [postingKey(posting), stored[index].id])) };
});

/** "Score" on several selected postings: one background job each, as Score does. */
export const scorePostings = action(z.object({ postings: z.array(foundPostingSchema).min(1).max(30) }), async ({ postings }) => {
  if (!(await isAiConfigured())) throw new ActionError("Choose an AI provider in Settings → AI provider first.");
  const jobIds: Record<string, string> = {};
  for (const posting of postings) {
    const key = scoreJobKey(posting);
    const [unfinished] = await findUnfinishedJobs(key);
    jobIds[postingKey(posting)] = unfinished?.id ?? (await startJob(scorePostingJob, { posting }, { key }));
  }
  return { jobIds };
});

/**
 * "Ask the agent": the research agent searches the chosen boards in the
 * background; a run under way is followed, not started again.
 */
export const startDiscovery = action(discoveryInputSchema, async (input) => {
  const [unfinished] = await findUnfinishedJobs(DISCOVERY_JOB_KEY);
  return { jobId: unfinished?.id ?? (await startJob(discoverPostingsJob, input, { key: DISCOVERY_JOB_KEY })) };
});

/** Updates a research agent search profile, or adds it when the id is null; returns the profile's id. */
export const saveDiscoveryProfile = action(discoveryProfileSchema.extend({ id: z.string().min(1).max(100).nullable() }), async (input, { toast }) => {
  const { discoveryProfiles } = await loadSettings();
  if (input.id && !discoveryProfiles.some((profile) => profile.id === input.id)) throw new ActionError("That search profile is gone. Save it as a new one.");
  if (!input.id && discoveryProfiles.length >= 30) throw new ActionError("You have 30 search profiles. Update one instead.");
  const profile = { ...input, id: input.id ?? crypto.randomUUID() };
  await saveSettings({
    discoveryProfiles: input.id ? discoveryProfiles.map((entry) => (entry.id === profile.id ? profile : entry)) : [...discoveryProfiles, profile],
  });
  toast(input.id ? "Profile updated." : "Profile saved.");
  return { id: profile.id };
});

export const saveSearchInterests = action(z.object({ text: z.string().trim().max(6000) }), async ({ text }) => {
  await prisma.$transaction(async (tx) => {
    await saveSettings({ searchInterests: text }, tx);
    await tx.postingScore.deleteMany();
  });
  return null;
});

export const discoverWebPostings = action(z.object({ query: z.string().trim().min(1).max(200), scope: z.enum(["research", "careers", "web"]) }), async ({ query, scope }) => {
  const { searchWeb } = await import("@/lib/web-search");
  const restriction = { research: "site:euraxess.ec.europa.eu/jobs", careers: "(site:boards.greenhouse.io OR site:job-boards.greenhouse.io OR site:jobs.lever.co OR site:jobs.ashbyhq.com)", web: "" }[scope];
  return searchWeb([query, restriction].filter(Boolean).join(" "));
});
