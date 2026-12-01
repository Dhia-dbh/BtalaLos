import { render, screen, waitFor } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { beforeEach, describe, expect, it, vi } from "vitest";

import type { DiscoveryProfile } from "@/lib/research/types";

import { saveDiscoveryProfile, startDiscovery } from "./actions";
import { AgentDiscovery } from "./agent-discovery";

const router = vi.hoisted(() => ({ push: vi.fn(), refresh: vi.fn() }));
vi.mock("next/navigation", () => ({ useRouter: () => router }));
vi.mock("@/components/toast", () => ({ toast: vi.fn(), toastResult: (result: unknown) => result }));
vi.mock("@/hooks/use-job", () => ({ useJob: vi.fn() }));
vi.mock("./actions", () => ({ saveDiscoveryProfile: vi.fn(), startDiscovery: vi.fn() }));

const boards = ["Wellfound", "Keejob", "EU-Startups"];
const remote: DiscoveryProfile = { id: "p1", name: "Remote deep learning", keywords: "deep learning engineer", countries: [], maxAgeDays: 7, boards: ["Wellfound", "Gone board"] };
const tunisia: DiscoveryProfile = { id: "p2", name: "Tunisia", keywords: "software engineer", countries: ["tn"], maxAgeDays: 14, boards: ["Keejob"] };

function renderPanel() {
  render(<AgentDiscovery boards={boards} profiles={[remote, tunisia]} initialKeywords="python" initialCountry="de" />);
}

beforeEach(() => {
  vi.clearAllMocks();
  vi.mocked(saveDiscoveryProfile).mockResolvedValue({ ok: true, data: { id: "p3" } });
  vi.mocked(startDiscovery).mockResolvedValue({ ok: true, data: { jobId: "job-1" } });
});

describe("research agent search profiles", () => {
  it("fills the fields from the picked profile, skipping boards no longer set up", async () => {
    renderPanel();
    await userEvent.selectOptions(screen.getByLabelText("Search profile"), "p2");
    expect(screen.getByLabelText("What to look for")).toHaveValue("software engineer");
    expect(screen.getByLabelText("Countries")).toHaveValue("tn");
    expect(screen.getByLabelText("Posted within (days)")).toHaveValue(14);
    expect(screen.getByLabelText("Keejob")).toBeChecked();
    expect(screen.getByLabelText("Wellfound")).not.toBeChecked();

    await userEvent.selectOptions(screen.getByLabelText("Search profile"), "p1");
    await userEvent.click(screen.getByRole("button", { name: "Ask the agent" }));
    expect(startDiscovery).toHaveBeenCalledWith({ keywords: "deep learning engineer", countries: [], maxAgeDays: 7, boards: ["Wellfound"] });
  });

  it("updates the picked profile with the fields as they are", async () => {
    renderPanel();
    expect(screen.queryByRole("button", { name: "Update profile" })).not.toBeInTheDocument();
    await userEvent.selectOptions(screen.getByLabelText("Search profile"), "p2");
    await userEvent.clear(screen.getByLabelText("Countries"));
    await userEvent.type(screen.getByLabelText("Countries"), "tn, fr");
    await userEvent.click(screen.getByRole("button", { name: "Update profile" }));
    expect(saveDiscoveryProfile).toHaveBeenCalledWith({ id: "p2", name: "Tunisia", keywords: "software engineer", countries: ["tn", "fr"], maxAgeDays: 14, boards: ["Keejob"] });
  });

  it("saves the fields as a new, named profile and picks it", async () => {
    renderPanel();
    await userEvent.click(screen.getByRole("button", { name: "Save as new profile" }));
    await userEvent.type(screen.getByLabelText("Profile name"), "Germany python");
    await userEvent.click(screen.getByRole("button", { name: "Save" }));
    expect(saveDiscoveryProfile).toHaveBeenCalledWith({ id: null, name: "Germany python", keywords: "python", countries: ["de"], maxAgeDays: 3, boards });
    await waitFor(() => expect(router.refresh).toHaveBeenCalled());
    expect(screen.queryByLabelText("Profile name")).not.toBeInTheDocument();
  });
});
