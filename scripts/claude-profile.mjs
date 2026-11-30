import { readdir } from "node:fs/promises";
import { homedir } from "node:os";
import path from "node:path";

// A Claude profile is a Claude Code config directory in the home directory,
// named like the shell aliases: ~/.claude is "default", ~/.claude-work is
// "work". Settings → AI provider stores the name; the host resolves it, so the
// app never sends a path.
export const CLAUDE_PROFILE = /^[a-z0-9][a-z0-9_-]{0,39}$/;

/** The config directory of `profile`; throws on a name that isn't one. */
export function claudeConfigDir(profile, home = homedir()) {
  if (typeof profile !== "string" || !CLAUDE_PROFILE.test(profile)) throw new Error("Invalid Claude profile.");
  return path.join(home, profile === "default" ? ".claude" : `.claude-${profile}`);
}

/** `env` with CLAUDE_CONFIG_DIR set for `profile`, or unchanged without one (the service's own default). */
export function withClaudeProfile(env, profile, home = homedir()) {
  return profile === undefined || profile === null ? env : { ...env, CLAUDE_CONFIG_DIR: claudeConfigDir(profile, home) };
}

/** The profiles in the home directory, sorted by name. */
export async function listClaudeProfiles(home = homedir()) {
  const entries = await readdir(home, { withFileTypes: true });
  return entries
    .filter((entry) => entry.isDirectory())
    .map((entry) => (entry.name === ".claude" ? "default" : entry.name.startsWith(".claude-") ? entry.name.slice(".claude-".length) : null))
    .filter((profile) => profile !== null && CLAUDE_PROFILE.test(profile))
    .sort();
}
