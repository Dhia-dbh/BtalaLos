import { beforeEach, describe, expect, it, vi } from "vitest";

const environment = vi.hoisted(() => ({ DOSSIER_TRACKER_TOKEN: undefined as string | undefined }));
vi.mock("@/lib/env", () => ({ env: environment }));
const recorded = vi.hoisted(() => ({ calls: [] as unknown[] }));
vi.mock("@/lib/tracker-submissions", async (original) => ({
  ...(await original<typeof import("@/lib/tracker-submissions")>()),
  recordDetectedSubmission: async (input: unknown) => (recorded.calls.push(input), { applicationId: "a1", created: true, changed: true }),
}));

import { POST } from "./route";

const token = "t".repeat(40);
const body = { urls: ["https://jobs.example/1"], pageUrl: "https://jobs.example/1/done", company: "Ledgerly", role: "Designer", evidence: "Your application has been submitted." };
const post = (value: unknown, authorization = `Bearer ${token}`) =>
  POST(new Request("http://localhost:3000/api/tracker/submissions", { method: "POST", headers: { authorization, "content-type": "application/json" }, body: typeof value === "string" ? value : JSON.stringify(value) }));

beforeEach(() => {
  environment.DOSSIER_TRACKER_TOKEN = token;
  recorded.calls = [];
});

describe("POST /api/tracker/submissions", () => {
  it("isn't there without a tracker token", async () => {
    environment.DOSSIER_TRACKER_TOKEN = undefined;
    expect((await post(body)).status).toBe(404);
  });

  it("refuses a missing or wrong token", async () => {
    expect((await post(body, "")).status).toBe(401);
    expect((await post(body, `Bearer ${"x".repeat(40)}`)).status).toBe(401);
    expect(recorded.calls).toEqual([]);
  });

  it("records a confirmed submission", async () => {
    const response = await post(body);
    expect(response.status).toBe(200);
    expect(response.headers.get("cache-control")).toBe("no-store");
    expect(await response.json()).toEqual({ applicationId: "a1", created: true, changed: true });
    expect(recorded.calls).toMatchObject([{ company: "Ledgerly", manual: false }]);
  });

  it("rejects reports without confirmation text, invalid JSON and oversized bodies", async () => {
    expect((await post({ ...body, evidence: "Next step" })).status).toBe(400);
    expect((await post("{")).status).toBe(400);
    expect((await post({ ...body, evidence: "x".repeat(20_000) })).status).toBe(413);
    expect((await post({ ...body, evidence: "", manual: true })).status).toBe(200);
    expect(recorded.calls).toHaveLength(1);
  });
});
