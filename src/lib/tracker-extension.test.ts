// @vitest-environment jsdom
import { readFileSync } from "node:fs";
import path from "node:path";

import { beforeAll, describe, expect, it } from "vitest";

import manifest from "../../extension/tracker/manifest.json";
import { SUBMISSION_CONFIRMED } from "./browser/confirmation";

type Tracker = {
  CONFIRMED: RegExp;
  atsCompany: (link: string) => string;
  jobContext: (doc: Document, link: string) => { title: string; company: string; role: string; isJob: boolean };
  isSubmitControl: (element: Element | null) => boolean;
  evidence: (text: string) => string;
};
let tracker: Tracker;

beforeAll(() => {
  // A classic script, as the browser loads content scripts.
  new Function(readFileSync(path.join(process.cwd(), "extension/tracker/lib.js"), "utf8"))();
  tracker = (globalThis as unknown as { BtalalosTracker: Tracker }).BtalalosTracker;
});

const page = (html: string) => new DOMParser().parseFromString(`<!doctype html><html><head><title>Careers</title></head><body>${html}</body></html>`, "text/html");

describe("tracker extension", () => {
  it("uses the same confirmation text as portal runs", () => {
    expect(tracker.CONFIRMED.source).toBe(SUBMISSION_CONFIRMED.source);
    expect(tracker.CONFIRMED.flags).toBe(SUBMISSION_CONFIRMED.flags);
  });

  it("declares a background for both Chrome and Firefox", () => {
    expect(manifest.manifest_version).toBe(3);
    expect(manifest.background).toEqual({ service_worker: "service-worker.js", scripts: ["service-worker.js"] });
    expect(manifest.browser_specific_settings.gecko.id).toBe("tracker@btalalos.local");
  });

  it.each([
    ["https://boards.greenhouse.io/ledgerly/jobs/42", "Ledgerly"],
    ["https://job-boards.eu.greenhouse.io/north-wind/jobs/1", "North Wind"],
    ["https://jobs.lever.co/acme/123/apply", "Acme"],
    ["https://jobs.ashbyhq.com/openfin/abc", "Openfin"],
    ["https://siemens.wd3.myworkdayjobs.com/en-US/External/job/1", "Siemens"],
    ["https://zalando.jobs.personio.de/job/9", "Zalando"],
    ["https://jobs.smartrecruiters.com/Bosch/7", "Bosch"],
    ["https://example.com/careers/1", ""],
  ])("reads the company from %s", (link, company) => {
    expect(tracker.atsCompany(link)).toBe(company);
  });

  it("prefers a JobPosting, also inside @graph", () => {
    const doc = page(`<script type="application/ld+json">{"@graph":[{"@type":"WebPage"},{"@type":"JobPosting","title":"Data Engineer","hiringOrganization":{"@type":"Organization","name":"Ledgerly"}}]}</script>`);
    expect(tracker.jobContext(doc, "https://example.com/jobs/1")).toEqual({ title: "Data Engineer · Ledgerly", company: "Ledgerly", role: "Data Engineer", isJob: true });
  });

  it("falls back to meta tags and the page title on other pages", () => {
    const doc = page("");
    doc.head.insertAdjacentHTML("beforeend", '<meta property="og:site_name" content="Northwind">');
    expect(tracker.jobContext(doc, "https://northwind.example/apply")).toEqual({ title: "Careers", company: "Northwind", role: "", isJob: false });
  });

  it("recognises final submit controls and ignores others", () => {
    const doc = page(`<form><input name="cv" type="file"><button id="a" type="submit"><span>Submit application</span></button></form>
      <button id="b">Bewerbung absenden</button><button id="c">Search jobs</button><a id="d" href="#">Apply filters</a><input id="e" type="submit" value="Envoyer ma candidature">
      <button id="f">Next</button>`);
    const control = (id: string) => doc.getElementById(id);
    expect(tracker.isSubmitControl(control("a")!.firstElementChild)).toBe(true);
    expect(tracker.isSubmitControl(control("b"))).toBe(true);
    expect(tracker.isSubmitControl(control("e"))).toBe(true);
    expect(tracker.isSubmitControl(control("c"))).toBe(false);
    expect(tracker.isSubmitControl(control("d"))).toBe(false);
    expect(tracker.isSubmitControl(control("f"))).toBe(false);
  });

  it("keeps a short confirmation excerpt", () => {
    expect(tracker.evidence("Step 3 of 3")).toBe("");
    const text = `${"x".repeat(1000)} Your application was sent to Ledgerly. ${"y".repeat(1000)}`;
    const excerpt = tracker.evidence(text);
    expect(excerpt).toContain("application was sent");
    expect(excerpt.length).toBeLessThanOrEqual(500);
    expect(SUBMISSION_CONFIRMED.test(excerpt)).toBe(true);
  });
});
