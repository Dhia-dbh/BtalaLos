import { beforeEach, describe, expect, it, vi } from "vitest";
import { searchWeb } from "./web-search";
import { loadSettings } from "./settings-data";
vi.mock("./settings-data", () => ({ loadSettings: vi.fn() }));
vi.mock("./secrets", () => ({ JOB_SOURCE_KEY: {}, decryptSecret: () => "private-key" }));

beforeEach(() => { vi.unstubAllGlobals(); vi.mocked(loadSettings).mockResolvedValue({ braveSearchKeyEnc: "encrypted" } as never); });

describe("public indexed search", () => {
  it("requires explicit API configuration", async () => {
    vi.mocked(loadSettings).mockResolvedValue({ braveSearchKeyEnc: null } as never);
    await expect(searchWeb("recruiter")).rejects.toThrow(/Add a Brave Search/);
  });
  it("uses the fixed API host, bounded results and private request headers", async () => {
    const fetch = vi.fn(async () => new Response(JSON.stringify({ web: { results: [{ title: "Recruiter", url: "https://linkedin.com/in/jane", description: "Example recruiter" }, { title: "Unsafe", url: "javascript:alert(1)" }] } })));
    vi.stubGlobal("fetch", fetch);
    expect(await searchWeb("Example recruiter")).toHaveLength(1);
    const [url, options] = fetch.mock.calls[0] as unknown as [URL, RequestInit];
    expect(url.origin).toBe("https://api.search.brave.com");
    expect(url.searchParams.get("count")).toBe("10");
    expect(url.toString()).not.toContain("private-key");
    expect(options.headers).toMatchObject({ "X-Subscription-Token": "private-key" });
  });
  it.each([[401, /rejected your key/], [429, /limiting requests/], [500, /unavailable/]])("reports HTTP %s explicitly", async (status, message) => {
    vi.stubGlobal("fetch", vi.fn(async () => new Response("", { status })));
    await expect(searchWeb("recruiter")).rejects.toThrow(message);
  });
});
