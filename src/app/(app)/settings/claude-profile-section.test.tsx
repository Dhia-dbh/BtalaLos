import { render, screen, waitFor } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { beforeEach, expect, it, vi } from "vitest";

import { listClaudeProfiles, saveClaudeProfile } from "./actions";
import { ClaudeProfileSection } from "./claude-profile-section";

vi.mock("./actions", () => ({ listClaudeProfiles: vi.fn(), saveClaudeProfile: vi.fn() }));
vi.mock("@/components/toast", () => ({ toastResult: (result: unknown) => result }));

beforeEach(() => {
  vi.mocked(saveClaudeProfile).mockReset().mockResolvedValue({ ok: true, data: null });
  vi.mocked(listClaudeProfiles).mockReset().mockResolvedValue({ ok: true, data: { problem: null, profiles: [
    { id: "personal", signedIn: true, email: "me@example.org" },
    { id: "work", signedIn: false, email: null },
  ] } });
});

it("lists the host's profiles and saves the one picked, or none for the service default", async () => {
  render(<ClaudeProfileSection initial={null} />);
  const select = screen.getByRole("combobox", { name: "Profile" });
  await screen.findByRole("option", { name: "personal · me@example.org" });
  expect(select).toHaveValue("");
  await userEvent.selectOptions(select, "work");
  expect(saveClaudeProfile).toHaveBeenLastCalledWith({ profile: "work" });
  expect(screen.getByRole("alert")).toHaveTextContent("CLAUDE_CONFIG_DIR=~/.claude-work claude auth login");
  await userEvent.selectOptions(select, "");
  expect(saveClaudeProfile).toHaveBeenLastCalledWith({ profile: null });
});

it("keeps a saved profile the host no longer has, and shows why the list is empty", async () => {
  vi.mocked(listClaudeProfiles).mockResolvedValue({ ok: true, data: { profiles: [], problem: "Cannot reach the host companion." } });
  render(<ClaudeProfileSection initial="old" />);
  await waitFor(() => expect(screen.getByRole("combobox", { name: "Profile" })).toBeEnabled());
  expect(screen.getByRole("combobox", { name: "Profile" })).toHaveValue("old");
  expect(screen.getByRole("option", { name: "old · not found on the host" })).toBeInTheDocument();
  expect(screen.getByText("Cannot reach the host companion.")).toBeInTheDocument();
});
