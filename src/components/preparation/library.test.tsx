import { render, screen, waitFor } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { beforeEach, expect, it, vi } from "vitest";
import { PreparationLibrary } from "./library";
import { ProjectSettings } from "./project-settings";
import { NewLatex } from "./new-latex";
import { preparationRequest } from "./client";
import { EMPTY_PROJECT } from "@/lib/preparation/types";
import { TooltipProvider } from "@/components/ui/tooltip";
const push = vi.fn();
vi.mock("next/navigation", () => ({
  useRouter: () => ({ push, refresh: vi.fn() }),
}));
vi.mock("./client", () => ({
  preparationRequest: vi.fn(async () => ({ id: "app1" })),
}));
vi.mock("@/components/toast", () => ({ toast: vi.fn() }));
const initial = {
  project: EMPTY_PROJECT,
  profiles: [
    {
      id: "phd",
      name: "PhD",
      version: 1,
      items: [{ role: "cv" }, { role: "letter" }],
    },
  ],
  documents: [
    {
      id: "diploma",
      name: "Diploma",
      versions: [{ id: "v1", version: 1, pages: 2 }],
    },
  ],
};
beforeEach(() => {
  vi.clearAllMocks();
  localStorage.clear();
  vi.stubGlobal(
    "fetch",
    vi.fn(async () => Response.json(initial)),
  );
});
it("edits an ordered profile without altering its documents", async () => {
  const user = userEvent.setup();
  render(<PreparationLibrary initial={initial} />, { wrapper: TooltipProvider });
  await user.selectOptions(screen.getByLabelText("Edit a profile"), "phd");
  await user.click(screen.getByRole("button", { name: "Add document" }));
  await user.selectOptions(
    screen.getByRole("combobox", { name: "Document 3" }),
    "diploma",
  );
  await user.click(screen.getByRole("button", { name: "Move document 3 up" }));
  await user.click(screen.getByRole("button", { name: "Save profile" }));
  expect(preparationRequest).toHaveBeenCalledWith("profile", {
    id: "phd",
    name: "PhD",
    version: 1,
    items: [
      { role: "cv" },
      { role: "supporting", documentId: "diploma" },
      { role: "letter" },
    ],
  });
});
it("requires a profile before starting automatic LaTeX preparation and preserves the posting", async () => {
  const user = userEvent.setup();
  render(
    <NewLatex
      configured
      profiles={initial.profiles}
      initialCli={{ ...EMPTY_PROJECT, model: "fixture" }}
      initialPosting="Researcher at Example"
    />,
  );
  await user.selectOptions(screen.getByLabelText("Kind of application"), "PHD");
  await user.selectOptions(screen.getByLabelText("Application profile"), "phd");
  await user.type(
    screen.getByLabelText("Tailoring instructions (optional)"),
    "Emphasize Python",
  );
  await user.click(screen.getByRole("button", { name: "Prepare application" }));
  await waitFor(() => expect(push).toHaveBeenCalledWith("/applications/app1"));
  expect(preparationRequest).toHaveBeenCalledWith(
    "create",
    expect.objectContaining({
      posting: "Researcher at Example",
      profileId: "phd",
      instructions: "Emphasize Python",
    }),
  );
});
it("keeps native document mode accessible without creating an application", async () => {
  const user = userEvent.setup();
  render(<NewLatex configured profiles={initial.profiles} />);
  await user.selectOptions(screen.getByLabelText("Document mode"), "NATIVE");
  expect(push).toHaveBeenCalledWith("/new?mode=NATIVE");
  expect(preparationRequest).not.toHaveBeenCalled();
});
it("loads CLI models and limits effort choices to the selected model", async () => {
  const user = userEvent.setup();
  vi.mocked(preparationRequest).mockResolvedValueOnce({
    models: [
      {
        id: "test-model",
        display_name: "Test model",
        reasoning_efforts: ["medium"],
        default_reasoning_effort: "medium",
      },
    ],
  });
  render(<ProjectSettings initial={initial} initialMode="NATIVE" />);
  await user.click(
    screen.getByRole("button", { name: "Load available models" }),
  );
  await waitFor(() =>
    expect(screen.getByLabelText("Model").tagName).toBe("SELECT"),
  );
  await user.selectOptions(screen.getByLabelText("Model"), "test-model");
  expect(screen.getByLabelText("Thinking effort").children).toHaveLength(1);
});

it("persists LaTeX as the default document mode", async () => {
  const user = userEvent.setup();
  render(<ProjectSettings initial={initial} initialMode="NATIVE" />);
  await user.selectOptions(
    screen.getByLabelText("Default document mode"),
    "LATEX",
  );
  await waitFor(() =>
    expect(preparationRequest).toHaveBeenCalledWith("document-mode", {
      documentMode: "LATEX",
    }),
  );
});
it("directs an unconfigured LaTeX application to settings before it can start", () => {
  render(<NewLatex configured={false} profiles={initial.profiles} />);
  expect(
    screen.getByRole("button", { name: "Prepare application" }),
  ).toBeDisabled();
  expect(
    screen.getByRole("link", { name: "Configure LaTeX project" }),
  ).toHaveAttribute("href", "/settings?section=latex");
});

it("browses another repository and populates the TeX selectors", async () => {
  const user = userEvent.setup();
  vi.mocked(preparationRequest).mockImplementation(async (action) => {
    if (action === "directories")
      return {
        directory: "/another/project",
        parent: "/another",
        isRepository: true,
        folders: [],
      };
    if (action === "repository")
      return {
        repository: "/another/project",
        files: ["cv.tex", "letter.tex", "sections/skills.tex"],
      };
    return { ok: true };
  });
  render(<ProjectSettings initial={initial} initialMode="LATEX" />);
  await user.click(screen.getByRole("button", { name: "Browse repositories" }));
  await waitFor(() =>
    expect(screen.getByLabelText("Folder path")).toHaveValue(
      "/another/project",
    ),
  );
  await user.click(screen.getByRole("button", { name: "Use this repository" }));
  await waitFor(() =>
    expect(screen.getByLabelText("Git repository")).toHaveValue(
      "/another/project",
    ),
  );
  await user.selectOptions(
    screen.getByLabelText("CV entrypoint (.tex)"),
    "cv.tex",
  );
  await user.selectOptions(
    screen.getByLabelText("Cover-letter entrypoint (.tex)"),
    "letter.tex",
  );
  await user.selectOptions(screen.getByLabelText("Editable source files"), [
    "cv.tex",
    "letter.tex",
    "sections/skills.tex",
  ]);
  await user.click(
    screen.getByRole("button", { name: "Validate and save project" }),
  );
  expect(preparationRequest).toHaveBeenLastCalledWith(
    "config",
    expect.objectContaining({
      repository: "/another/project",
      cvPath: "cv.tex",
      letterPath: "letter.tex",
      editablePaths: ["cv.tex", "letter.tex", "sections/skills.tex"],
    }),
  );
});

it("uses refreshed CLI defaults and sends the displayed selection, including an explicit override", async () => {
  const user = userEvent.setup();
  const { rerender } = render(<NewLatex configured profiles={initial.profiles} initialPosting="Researcher" initialCli={{ ...EMPTY_PROJECT, model: "old" }} />);
  rerender(<NewLatex configured profiles={initial.profiles} initialPosting="Researcher" initialCli={{ ...EMPTY_PROJECT, model: "new", effort: "high" }} />);
  expect(screen.getByLabelText("Model")).toHaveValue("new");
  expect(screen.getByLabelText("Thinking effort")).toHaveValue("high");
  await user.selectOptions(screen.getByLabelText("Kind of application"), "PHD");
  await user.selectOptions(screen.getByLabelText("Application profile"), "phd");
  await user.click(screen.getByRole("button", { name: "Prepare application" }));
  expect(preparationRequest).toHaveBeenCalledWith("create", expect.objectContaining({ cli: { provider: "codex", model: "new", effort: "high" } }));
  await waitFor(() => expect(screen.getByRole("button", { name: "Prepare application" })).toBeEnabled());
  await user.clear(screen.getByLabelText("Model"));
  await user.type(screen.getByLabelText("Model"), "override");
  await user.selectOptions(screen.getByLabelText("Thinking effort"), "max");
  await user.click(screen.getByRole("button", { name: "Prepare application" }));
  expect(preparationRequest).toHaveBeenLastCalledWith("create", expect.objectContaining({ cli: { provider: "codex", model: "override", effort: "max" } }));
});

it("passes the chosen kind of application when creating a LaTeX application", async () => {
  const user = userEvent.setup();
  render(<NewLatex configured profiles={initial.profiles} initialPosting="Job posting" initialCli={{ ...EMPTY_PROJECT, model: "fixture" }} />);
  expect(screen.getByLabelText("Kind of application")).toHaveValue("");
  await user.selectOptions(screen.getByLabelText("Kind of application"), "EU_ONSITE");
  expect(screen.getByRole("option", { name: "On-site or hybrid job in the EU/EEA · base/jobs-eu" })).toBeInTheDocument();
  await user.selectOptions(screen.getByLabelText("Application profile"), "phd");
  await user.click(screen.getByRole("button", { name: "Prepare application" }));
  expect(preparationRequest).toHaveBeenCalledWith("create", expect.objectContaining({ baseRule: "EU_ONSITE" }));
});

it("preselects the kind read from a Find jobs posting", () => {
  render(<NewLatex configured profiles={initial.profiles} detectedRule="REMOTE" initialCli={{ ...EMPTY_PROJECT, model: "fixture" }} />);
  expect(screen.getByLabelText("Kind of application")).toHaveValue("REMOTE");
  expect(screen.getByText("Read from the posting. Change it if it's wrong.")).toBeInTheDocument();
});
