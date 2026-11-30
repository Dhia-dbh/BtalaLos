import { z } from "zod";

/**
 * A Claude profile: the name of a Claude Code config directory on the host,
 * ~/.claude ("default") or ~/.claude-<name>. The host resolves the name
 * (scripts/claude-profile.mjs, same pattern), so no path leaves the app.
 */
export const claudeProfileSchema = z.string().regex(/^[a-z0-9][a-z0-9_-]{0,39}$/);

/** A profile as Settings lists it, from the host companion. */
export type ClaudeProfileOption = { id: string; signedIn: boolean; email: string | null };

/** The directory `profile` names, as the host resolves it. */
export const claudeProfileDir = (profile: string) => (profile === "default" ? "~/.claude" : `~/.claude-${profile}`);
