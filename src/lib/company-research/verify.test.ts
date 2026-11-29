import { beforeEach, describe, expect, it, vi } from "vitest";

const state = vi.hoisted(() => ({ pages: new Map<string, string>(), github: new Map<string, number>(), fetched: [] as string[] }));
vi.mock("@/lib/posting-fetch", () => ({
  fetchHtml: async (url: string) => {
    state.fetched.push(url);
    return state.pages.has(url) ? { ok: true, html: state.pages.get(url), url } : { ok: false, error: "HTTP 404" };
  },
}));
vi.mock("@/lib/startups/robots", () => ({ robotsAllowed: async (url: string) => !url.includes("/private") }));

import type { ResearchAnswer } from "./agent";
import { bestContacts, channelHref, gitHubProfile, linkedInProfile, type ContactView } from "./types";
import { checkResearch, cloudflareEmails, emailPattern, guessedEmail } from "./verify";

const person = (extra: Partial<ResearchAnswer["people"][number]>): ResearchAnswer["people"][number] => ({
  name: "", title: "", role: "RECRUITER", email: null, emailSource: null, linkedin: null, linkedinSource: null, github: null, ...extra,
});
const answer = (extra: Partial<ResearchAnswer>): ResearchAnswer => ({
  website: "https://www.acme.io/", brief: { summary: "Builds tools.", products: ["Tools"], teams: [], stack: ["Python"], values: [], sources: ["https://www.acme.io/about"] }, people: [], publishedEmails: [], ...extra,
});

beforeEach(() => {
  state.pages = new Map();
  state.fetched = [];
  state.github = new Map();
  vi.stubGlobal("fetch", vi.fn(async (url: string) => new Response("{}", { status: state.github.get(url.split("/").at(-1)!) ?? 404 })));
});

describe("address helpers", () => {
  it("decodes addresses Cloudflare hides", () => {
    // "jane@acme.io" XOR 0x42, key first.
    const hex = "42" + [..."jane@acme.io"].map((char) => (char.charCodeAt(0) ^ 0x42).toString(16).padStart(2, "0")).join("");
    expect(cloudflareEmails(`<a data-cfemail="${hex}">[email protected]</a>`)).toEqual(["jane@acme.io"]);
  });

  it("recognises an address's pattern from the name, accents and all, and applies it to others", () => {
    expect(emailPattern("Jane Doe", "jane.doe@acme.io")).toEqual({ format: "first.last", umlauts: false });
    expect(emailPattern("Éloïse Martin-Durand", "emartin-durand@acme.io")).toBeNull();
    expect(emailPattern("Éloïse Durand", "edurand@acme.io")).toEqual({ format: "flast", umlauts: false });
    expect(emailPattern("Jane", "jane@acme.io")).toBeNull();
    expect(guessedEmail("Jörg Müller", { format: "first.last", umlauts: false }, "acme.io")).toBe("jorg.muller@acme.io");
  });

  it("follows an address that spells umlauts out, as German addresses mostly do", () => {
    const pattern = emailPattern("Marc-André Weismüller", "m.weismueller@wzl.rwth-aachen.de");
    expect(pattern).toEqual({ format: "f.last", umlauts: true });
    expect(guessedEmail("Jörg Größer", pattern!, "wzl.rwth-aachen.de")).toBe("j.groesser@wzl.rwth-aachen.de");
    expect(emailPattern("Jürgen Kühn", "j.kuhn@acme.de")).toEqual({ format: "f.last", umlauts: false });
    expect(emailPattern("Klaus Weiß", "klaus.weiss@acme.de")).toEqual({ format: "first.last", umlauts: false });
  });

  it("keeps LinkedIn and GitHub people profiles only, in one form", () => {
    expect(linkedInProfile("https://de.linkedin.com/in/jane-doe-123?trk=x")).toBe("https://www.linkedin.com/in/jane-doe-123/");
    expect(linkedInProfile("https://www.linkedin.com/company/acme")).toBeNull();
    expect(gitHubProfile("https://github.com/janedoe/")).toBe("https://github.com/janedoe");
    expect(gitHubProfile("https://github.com/acme/tools")).toBeNull();
    expect(gitHubProfile("https://github.com/orgs")).toBeNull();
  });
});

describe("checkResearch", () => {
  it("keeps employer-domain addresses found on their cited page, guesses others from that pattern, and drops the rest", async () => {
    state.pages.set("https://www.acme.io/team", "<p>Jane Doe, recruiter: jane.doe@acme.io</p><p>Write to jobs@acme.io</p>");
    // A talk page may show someone's work address too.
    state.pages.set("https://conference.example/speakers", "<p>Tom Lee, tom@acme.io</p>");
    state.github.set("janedoe", 200);
    const checked = await checkResearch(answer({
      people: [
        person({ name: "Jane Doe", title: "Recruiter", email: "Jane.Doe@acme.io", emailSource: "https://www.acme.io/team", linkedin: "https://www.linkedin.com/in/janedoe", linkedinSource: "https://search.example/q", github: "https://github.com/janedoe" }),
        person({ name: "Tom Lee", title: "Talent Partner", role: "TALENT_ACQUISITION", email: "tom@acme.io", emailSource: "https://conference.example/speakers" }),
        person({ name: "Ana Ruiz", title: "Engineering Manager", role: "LEAD_DEVELOPER", email: "ana@other.example", emailSource: "https://www.acme.io/team", github: "https://github.com/ghost-user" }),
        person({ name: "Max Bell", title: "CEO", role: "CEO", email: "max.bell@acme.io", emailSource: "https://www.acme.io/private/team" }),
      ],
      publishedEmails: [{ email: "jobs@acme.io", source: "https://www.acme.io/team" }, { email: "press@acme.io", source: "https://www.acme.io/team" }],
    }));
    expect(checked.domain).toBe("acme.io");
    expect(checked.contacts.map(({ name, role, channel, value, check, patternFrom }) => ({ name, role, channel, value, check, patternFrom }))).toEqual([
      { name: "Jane Doe", role: "RECRUITER", channel: "EMAIL", value: "jane.doe@acme.io", check: "VERIFIED", patternFrom: "" },
      { name: "Jane Doe", role: "RECRUITER", channel: "LINKEDIN", value: "https://www.linkedin.com/in/janedoe/", check: "CITED", patternFrom: "" },
      { name: "Jane Doe", role: "RECRUITER", channel: "GITHUB", value: "https://github.com/janedoe", check: "VERIFIED", patternFrom: "" },
      { name: "Tom Lee", role: "TALENT_ACQUISITION", channel: "EMAIL", value: "tom@acme.io", check: "VERIFIED", patternFrom: "" },
      { name: "", role: "RECRUITER", channel: "EMAIL", value: "jobs@acme.io", check: "VERIFIED", patternFrom: "" },
      { name: "Ana Ruiz", role: "LEAD_DEVELOPER", channel: "EMAIL", value: "ana.ruiz@acme.io", check: "GUESSED", patternFrom: "jane.doe@acme.io" },
      { name: "Max Bell", role: "CEO", channel: "EMAIL", value: "max.bell@acme.io", check: "GUESSED", patternFrom: "jane.doe@acme.io" },
    ]);
    // Robots.txt said no to the private page, so it wasn't read.
    expect(state.fetched).not.toContain("https://www.acme.io/private/team");
  });

  it("verifies no address when the website is a job board rather than the employer's own", async () => {
    state.pages.set("https://boards.greenhouse.io/acme", "jane@greenhouse.io");
    const checked = await checkResearch(answer({ website: "https://boards.greenhouse.io/acme", people: [person({ name: "Jane Doe", email: "jane@greenhouse.io", emailSource: "https://boards.greenhouse.io/acme" })] }));
    expect(checked.domain).toBe("");
    expect(checked.contacts).toEqual([]);
  });
});

describe("bestContacts", () => {
  const contact = (extra: Partial<ContactView>): ContactView => ({ id: "c", name: "", title: "", role: "CEO", channel: "EMAIL", value: "x@acme.io", check: "VERIFIED", sources: [], patternFrom: "", selected: false, ...extra });

  it("picks each channel's contact by role order, never a guessed address, and the user's choice first", () => {
    const ceo = contact({ id: "1", role: "CEO", value: "ceo@acme.io" });
    const guessed = contact({ id: "2", role: "RECRUITER", value: "rec@acme.io", check: "GUESSED" });
    const lead = contact({ id: "3", role: "LEAD_DEVELOPER", value: "lead@acme.io" });
    const linkedin = contact({ id: "4", role: "TALENT_ACQUISITION", channel: "LINKEDIN", value: "https://www.linkedin.com/in/x/", check: "CITED" });
    expect(bestContacts([ceo, guessed, lead, linkedin])).toEqual({ EMAIL: lead, LINKEDIN: linkedin });
    expect(bestContacts([ceo, { ...lead }, { ...ceo, id: "5", selected: true }]).EMAIL?.id).toBe("5");
    expect(channelHref(lead)).toBe("https://mail.google.com/mail/?view=cm&fs=1&to=lead%40acme.io");
    expect(channelHref(linkedin)).toBe("https://www.linkedin.com/in/x/");
  });
});
