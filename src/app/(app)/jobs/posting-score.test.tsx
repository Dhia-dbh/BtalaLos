import { render, screen, waitFor, within } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { beforeEach, describe, expect, it, vi } from "vitest";

import { toast } from "@/components/toast";
import { TooltipProvider } from "@/components/ui/tooltip";
import type { PostingFit } from "@/lib/fit";
import type { JobView } from "@/lib/jobs/runner";
import type { ShownPosting } from "@/lib/job-search/search";

import { cancel } from "@/lib/jobs/actions";

import { scorePostings, startScoringPosting } from "./actions";
import { PostingResults } from "./posting-results";

vi.mock("next/navigation", () => ({ useRouter: () => ({ push: vi.fn(), refresh: vi.fn() }), usePathname: () => null }));
vi.mock("@/components/toast", () => ({ toast: vi.fn(), toastResult: (result: { ok: boolean; error?: string }) => (result.ok ? result : (toast(result.error!), result)) }));
vi.mock("./actions", () => ({
  startApplicationFrom: vi.fn(),
  showMorePostings: vi.fn(),
  loadFullText: vi.fn(),
  savePostingForLater: vi.fn(),
  unsavePosting: vi.fn(),
  dismissFoundPosting: vi.fn(),
  restorePosting: vi.fn(),
  startScoringPosting: vi.fn(async () => ({ ok: true, data: { jobId: "score-job" } })),
  // One job per posting, named after it.
  scorePostings: vi.fn(async ({ postings }: { postings: { source: string; externalId: string }[] }) => ({
    ok: true,
    data: { jobIds: Object.fromEntries(postings.map((p) => [`${p.source}:${p.externalId}`, `job-${p.externalId}`])) },
  })),
}));
vi.mock("@/lib/jobs/actions", () => ({ cancel: vi.fn(async () => ({ ok: true, data: null })) }));
// The scoring job, as a test moves it along.
const jobs = vi.hoisted(() => ({ listeners: new Map<string, (job: JobView<PostingFit>) => void>() }));
vi.mock("@/hooks/use-job", () => ({
  useJob: (id: string | null, _revision: number, onChange: (job: JobView<PostingFit>) => void) => {
    if (id) jobs.listeners.set(id, onChange);
    return null;
  },
}));
const finish = (job: Partial<JobView<PostingFit>>) =>
  jobs.listeners.get("score-job")!({ id: "score-job", type: "posting-score", status: "DONE", step: null, error: null, result: null, ...job });

const fit: PostingFit = { score: 78, reasons: ["Built a design system at Northwind."], redFlags: ["Dutch is required."] };
const posting = (id: string, score: PostingFit | null = null): ShownPosting => ({
  source: "JSEARCH",
  externalId: id,
  title: `Designer ${id}`,
  company: "Ledgerly",
  place: "Amsterdam",
  workMode: null, employmentType: null, deadline: null,
  salary: "",
  postedAt: null,
  url: `https://jobs.example/${id}`,
  via: "",
  description: "The whole posting.",
  complete: true,
  state: { postingId: "row", saved: true, dismissed: false, opened: false, applicationId: null, applied: false, score },
});
const open = (postings: ShownPosting[]) => render(<PostingResults mode="saved" postings={postings} today="2026-10-20T10:00:00.000Z" />, { wrapper: TooltipProvider });

beforeEach(() => {
  vi.clearAllMocks();
  jobs.listeners.clear();
});

describe("Score in Find jobs (#208)", () => {
  it("scores the open posting in the background and shows how it fits", async () => {
    const user = userEvent.setup();
    open([posting("a")]);
    await user.click(screen.getByRole("button", { name: "Score" }));
    expect(startScoringPosting).toHaveBeenCalledWith({ posting: expect.not.objectContaining({ state: expect.anything() }) });
    expect(screen.getByRole("button", { name: "Scoring…" })).toHaveAttribute("aria-disabled", "true");

    await waitFor(() => expect(jobs.listeners.has("score-job")).toBe(true));
    finish({ status: "RUNNING", step: "Scoring it against your profile" });
    expect(await screen.findByText("Scoring it against your profile")).toHaveAttribute("role", "status");
    finish({ status: "DONE", result: fit });

    expect(await screen.findByText("Good fit · 78 of 100")).toBeInTheDocument();
    expect(screen.getByRole("list", { name: "Why it fits" })).toHaveTextContent("Built a design system at Northwind.");
    expect(screen.getByText("Dutch is required.")).toBeInTheDocument();
    expect(screen.getByRole("button", { name: "Score again" })).toBeInTheDocument();
    // The list shows it too.
    expect(within(screen.getByRole("list", { name: "Postings" })).getByRole("img", { name: "Score 78 of 100" })).toBeInTheDocument();
  });

  it("shows a score it already has, in the list and the posting", () => {
    open([posting("a", { ...fit, score: 91 }), posting("b")]);
    const list = screen.getByRole("list", { name: "Postings" });
    expect(within(list).getAllByRole("img")).toHaveLength(1);
    expect(screen.getByText("Excellent fit · 91 of 100")).toBeInTheDocument();
    // Only the unscored one has a Score pill.
    expect(within(list).queryByRole("button", { name: "Score “Designer a”" })).not.toBeInTheDocument();
    expect(within(list).getByRole("button", { name: "Score “Designer b”" })).toBeInTheDocument();
  });

  it("scores a posting from its pill in the list, keeping the open one open", async () => {
    const user = userEvent.setup();
    open([posting("a"), posting("b")]);
    const list = screen.getByRole("list", { name: "Postings" });
    await user.click(within(list).getByRole("button", { name: "Score “Designer b”" }));
    expect(startScoringPosting).toHaveBeenCalledWith({ posting: expect.objectContaining({ externalId: "b" }) });
    expect(within(list).getByRole("button", { name: "Scoring… “Designer b”" })).toHaveAttribute("aria-disabled", "true");
    expect(screen.getByRole("heading", { level: 2 })).toHaveTextContent("Designer a");

    await waitFor(() => expect(jobs.listeners.has("score-job")).toBe(true));
    finish({ status: "DONE", result: fit });
    expect(await within(list).findByRole("img", { name: "Score 78 of 100" })).toBeInTheDocument();
    expect(within(list).queryByRole("button", { name: /Designer b”$/ })).not.toBeInTheDocument();
    expect(within(list).getByRole("button", { name: "Score “Designer a”" })).toBeInTheDocument();
  });

  it("says why when it can't score", async () => {
    const user = userEvent.setup();
    vi.mocked(startScoringPosting).mockResolvedValueOnce({ ok: false, error: "Choose an AI provider in Settings → AI provider first." });
    open([posting("a")]);
    await user.click(screen.getByRole("button", { name: "Score" }));
    expect(toast).toHaveBeenCalledWith("Choose an AI provider in Settings → AI provider first.");
    expect(screen.getByRole("button", { name: "Score" })).toBeInTheDocument();
  });

  it("says when the scoring itself failed", async () => {
    const user = userEvent.setup();
    open([posting("a")]);
    await user.click(screen.getByRole("button", { name: "Score" }));
    await waitFor(() => expect(jobs.listeners.has("score-job")).toBe(true));
    finish({ status: "FAILED", error: "The model's answer didn't come back in the expected shape. Try again." });
    await waitFor(() => expect(toast).toHaveBeenCalledWith("The model's answer didn't come back in the expected shape. Try again."));
    expect(screen.getByRole("button", { name: "Score" })).toBeInTheDocument();
  });
});

describe("Score in Claude (#221)", () => {
  it("opens a Claude chat that scores the posting through the connector", async () => {
    const user = userEvent.setup();
    const tab = { closed: false, opener: {}, location: { href: "about:blank" }, close: vi.fn() };
    const windowOpen = vi.spyOn(window, "open").mockReturnValue(tab as unknown as Window);
    vi.mocked(startScoringPosting).mockResolvedValueOnce({ ok: true, data: { handoff: "https://claude.ai/new?q=score" } });
    render(<PostingResults mode="saved" postings={[posting("a")]} today="2026-10-20T10:00:00.000Z" scoreInClaude />, { wrapper: TooltipProvider });
    await user.click(screen.getByRole("button", { name: "Score" }));
    expect(windowOpen).toHaveBeenCalledWith("about:blank", "_blank");
    expect(tab.location.href).toBe("https://claude.ai/new?q=score");
    expect(toast).toHaveBeenCalledWith("Scoring it in Claude. Reload this page once Claude has saved the score.");
    // Nothing is scoring here.
    expect(screen.getByRole("button", { name: "Score" })).not.toHaveAttribute("aria-disabled");
    windowOpen.mockRestore();
  });

  it("closes the waiting tab when Btalalos scores it after all", async () => {
    const user = userEvent.setup();
    const tab = { closed: false, opener: {}, location: { href: "about:blank" }, close: vi.fn() };
    const windowOpen = vi.spyOn(window, "open").mockReturnValue(tab as unknown as Window);
    render(<PostingResults mode="saved" postings={[posting("a")]} today="2026-10-20T10:00:00.000Z" scoreInClaude />, { wrapper: TooltipProvider });
    await user.click(screen.getByRole("button", { name: "Score" }));
    expect(tab.close).toHaveBeenCalled();
    expect(screen.getByRole("button", { name: "Scoring…" })).toBeInTheDocument();
    windowOpen.mockRestore();
  });
});

describe("Score all", () => {
  const report = (id: string, job: Partial<JobView<PostingFit>>) =>
    jobs.listeners.get(`job-${id}`)!({ id: `job-${id}`, type: "posting-score", status: "DONE", step: null, error: null, result: null, ...job });

  it("scores every unscored posting a few at a time, with a progress bar", async () => {
    const user = userEvent.setup();
    open([posting("a", fit), posting("b"), posting("c"), posting("d"), posting("e")]);
    await user.click(screen.getByRole("button", { name: "Score all unscored (4)" }));
    await waitFor(() => expect(jobs.listeners.size).toBe(3));
    expect(scorePostings).toHaveBeenCalledTimes(3);
    expect(screen.getByRole("progressbar")).toHaveAttribute("aria-valuemax", "4");

    report("b", { result: fit });
    await waitFor(() => expect(jobs.listeners.has("job-e")).toBe(true));
    expect(screen.getByRole("progressbar")).toHaveAttribute("aria-valuenow", "1");
    expect(screen.getByText("Scoring 1 of 4")).toBeInTheDocument();

    report("c", { status: "FAILED", error: "The model didn't answer." });
    report("d", { result: fit });
    report("e", { result: fit });
    await waitFor(() => expect(toast).toHaveBeenCalledWith("Scored 3 of 4. 1 posting couldn't be scored; score them again one by one."));
    expect(toast).not.toHaveBeenCalledWith("The model didn't answer.");
    expect(screen.queryByRole("progressbar")).not.toBeInTheDocument();
    expect(within(screen.getByRole("list", { name: "Postings" })).getAllByRole("img", { name: "Score 78 of 100" })).toHaveLength(4);
  });

  it("stops: cancels what's running and leaves the rest unstarted", async () => {
    const user = userEvent.setup();
    open([posting("a"), posting("b"), posting("c"), posting("d")]);
    await user.click(screen.getByRole("button", { name: "Score all unscored (4)" }));
    await waitFor(() => expect(jobs.listeners.size).toBe(3));
    await user.click(screen.getByRole("button", { name: "Stop" }));
    expect(cancel).toHaveBeenCalledTimes(3);
    expect(screen.getByText("Stopping…")).toBeInTheDocument();

    report("a", { result: fit });
    for (const id of ["b", "c"]) report(id, { status: "FAILED", error: "Cancelled." });
    await waitFor(() => expect(toast).toHaveBeenCalledWith("Stopped. Scored 1 of 4."));
    expect(scorePostings).toHaveBeenCalledTimes(3);
    expect(jobs.listeners.has("job-d")).toBe(false);
  });

  it("says once why it can't start", async () => {
    const user = userEvent.setup();
    vi.mocked(scorePostings).mockResolvedValue({ ok: false, error: "Choose an AI provider in Settings → AI provider first." });
    open([posting("a"), posting("b"), posting("c")]);
    await user.click(screen.getByRole("button", { name: "Score all unscored (3)" }));
    await waitFor(() => expect(screen.getByRole("button", { name: "Score all unscored (3)" })).toBeInTheDocument());
    expect(toast).toHaveBeenCalledTimes(1);
    expect(toast).toHaveBeenCalledWith("Choose an AI provider in Settings → AI provider first.");
  });

  it("isn't offered when Claude scores", () => {
    render(<PostingResults mode="saved" postings={[posting("a")]} today="2026-10-20T10:00:00.000Z" scoreInClaude />, { wrapper: TooltipProvider });
    expect(screen.queryByRole("button", { name: /Score all/ })).not.toBeInTheDocument();
  });
});

describe("the score filter", () => {
  const found = (id: string, score: number | null): ShownPosting => {
    const shown = posting(id, score === null ? null : { ...fit, score });
    return { ...shown, state: { ...shown.state, saved: false } };
  };
  const search = (postings: ShownPosting[]) => ({ id: "run-1", source: "JSEARCH" as const, query: { keywords: "designer", place: "", country: "NL", radiusKm: 25, remoteOnly: false } as never, ranAt: "today at 14:32", postings, next: null });
  const list = () => within(screen.getByRole("list", { name: "Postings" }));

  it("keeps postings scored below the minimum out of a search, with a link to Filtered", () => {
    render(<PostingResults mode="search" search={search([found("a", 80), found("b", 50), found("c", null)])} onSearchAgain={vi.fn()} searching={false} minScore={65} today="2026-10-20T10:00:00.000Z" />, { wrapper: TooltipProvider });
    expect(list().getAllByRole("listitem").map((item) => item.textContent)).toEqual([expect.stringContaining("Designer a"), expect.stringContaining("Designer c")]);
    expect(screen.getByRole("link", { name: "1 below 65 · Show" })).toHaveAttribute("href", "/jobs?view=filtered");
  });

  it("moves a posting to Filtered once it scores below the minimum", async () => {
    const user = userEvent.setup();
    render(<PostingResults mode="search" search={search([found("a", null), found("b", null)])} onSearchAgain={vi.fn()} searching={false} minScore={65} today="2026-10-20T10:00:00.000Z" />, { wrapper: TooltipProvider });
    await user.click(screen.getByRole("button", { name: "Score" }));
    await waitFor(() => expect(jobs.listeners.has("score-job")).toBe(true));
    finish({ status: "DONE", result: { ...fit, score: 40 } });
    await waitFor(() => expect(toast).toHaveBeenCalledWith("Scored 40, below 65. Moved to Filtered."));
    expect(list().getAllByRole("listitem")).toHaveLength(1);
    expect(screen.getByRole("heading", { name: "Designer b" })).toBeInTheDocument();
  });

  it("lists the filtered postings in the Filtered tab", () => {
    render(<PostingResults mode="filtered" postings={[found("a", 60), found("b", 70)]} minScore={65} today="2026-10-20T10:00:00.000Z" />, { wrapper: TooltipProvider });
    expect(screen.getByText("1 posting scored below 65, kept out of your searches")).toBeInTheDocument();
    expect(list().getAllByRole("listitem")).toHaveLength(1);
  });

  it("keeps everything in the search while it's off", () => {
    render(<PostingResults mode="search" search={search([found("a", 10), found("b", 90)])} onSearchAgain={vi.fn()} searching={false} minScore={0} today="2026-10-20T10:00:00.000Z" />, { wrapper: TooltipProvider });
    expect(list().getAllByRole("listitem")).toHaveLength(2);
  });
});

describe("closing the open posting", () => {
  it("gives the list the whole width until a posting is picked again", async () => {
    const user = userEvent.setup();
    open([posting("a"), posting("b")]);
    await user.click(screen.getByRole("button", { name: "Close posting" }));
    expect(screen.queryByRole("heading", { name: "Designer a" })).not.toBeInTheDocument();
    expect(screen.getByRole("list", { name: "Postings" })).toHaveClass("grid");
    await user.click(screen.getByRole("button", { name: /^Designer b/ }));
    expect(screen.getByRole("heading", { name: "Designer b" })).toBeInTheDocument();
    expect(screen.getByRole("list", { name: "Postings" })).not.toHaveClass("grid");
  });
});

describe("the posting text", () => {
  it("reads its Markdown: bold and headings in bold, list items as bullets, hashtags left alone", () => {
    open([{ ...posting("a"), description: "# About us\nWe build **ledgers**.\n- Remote\n* Berlin, **on site**\n• Paid\n#LI-MM3" }]);
    const text = screen.getByRole("region", { name: "Posting text" });
    expect(within(text).getByText("About us").tagName).toBe("STRONG");
    expect(within(text).getByText("ledgers").tagName).toBe("STRONG");
    // Each item is a block of its own, so a wrapped line hangs under its text.
    expect([...text.querySelectorAll("[data-item]")].map((item) => item.textContent)).toEqual(["•Remote", "•Berlin, on site", "•Paid"]);
    expect(within(text).getByText("on site").tagName).toBe("STRONG");
    expect(text).toHaveTextContent("#LI-MM3");
    expect(text).not.toHaveTextContent(/\*|# About/);
  });

  it("names the region for the fit too, once it holds one", () => {
    open([posting("a", fit)]);
    expect(screen.getByRole("region", { name: "Fit and posting text" })).toHaveTextContent("78 of 100");
  });
});
