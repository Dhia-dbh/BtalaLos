// Page reading shared by the content script and src/lib/tracker-extension.test.ts.
// A classic script, not a module: content scripts cannot import.
(() => {
  // Keep equal to SUBMISSION_CONFIRMED in src/lib/browser/confirmation.ts.
  const CONFIRMED = /\b(application (has been |was |successfully )?(submitted|received|sent)|thank you for (applying|your application)|bewerbung.{0,40}(eingegangen|erfolgreich)|candidature.{0,40}(envoyée|reçue))\b/i;
  const SUBMIT = /\b(submit|apply|send)\b|bewerbung (absenden|senden|abschicken)|jetzt bewerben|absenden|envoyer|postuler|soumettre/i;
  const NOT_SUBMIT = /filter|search|suche|recherche|sign in|log ?in|subscribe|newsletter|cookie|alert/i;

  // Company slugs in applicant-tracking-system links.
  const ATS = [
    /^(?:boards|job-boards)\.(?:eu\.)?greenhouse\.io\/(?:embed\/job_app\?for=)?([^/?#&]+)/,
    /^jobs\.(?:eu\.)?lever\.co\/([^/?#]+)/,
    /^jobs\.ashbyhq\.com\/([^/?#]+)/,
    /^jobs\.smartrecruiters\.com\/([^/?#]+)/,
    /^([^.]+)\.wd\d+\.myworkdayjobs\.com\//,
    /^([^.]+)\.jobs\.personio\.(?:de|com)\//,
    /^apply\.workable\.com\/([^/?#]+)/,
  ];

  function atsCompany(link) {
    let url;
    try { url = new URL(link); } catch { return ""; }
    const address = `${url.hostname}${url.pathname}${url.search}`;
    for (const pattern of ATS) {
      const slug = pattern.exec(address)?.[1];
      if (slug) return decodeURIComponent(slug).replace(/[-_]+/g, " ").replace(/\b\w/g, (letter) => letter.toUpperCase());
    }
    return "";
  }

  function jobPosting(doc) {
    const found = [];
    const visit = (value) => {
      if (Array.isArray(value)) return value.forEach(visit);
      if (!value || typeof value !== "object") return;
      const types = [].concat(value["@type"] ?? []);
      if (types.includes("JobPosting")) found.push(value);
      if (value["@graph"]) visit(value["@graph"]);
    };
    for (const script of doc.querySelectorAll('script[type="application/ld+json"]')) {
      try { visit(JSON.parse(script.textContent)); } catch { /* Not JSON-LD we can read. */ }
    }
    const posting = found[0];
    if (!posting) return null;
    const organization = [].concat(posting.hiringOrganization ?? [])[0];
    return {
      title: typeof posting.title === "string" ? posting.title.trim() : "",
      company: typeof organization === "string" ? organization.trim() : typeof organization?.name === "string" ? organization.name.trim() : "",
    };
  }

  const meta = (doc, name) => doc.querySelector(`meta[property="${name}"], meta[name="${name}"]`)?.getAttribute("content")?.trim() ?? "";

  /** What the page says about the job: a JobPosting, then meta tags and the link. */
  function jobContext(doc, link) {
    const posting = jobPosting(doc);
    const company = posting?.company || atsCompany(link) || meta(doc, "og:site_name");
    const role = posting?.title ?? "";
    const title = (role && company ? `${role} · ${company}` : "") || meta(doc, "og:title") || doc.title.trim();
    return { title: title.slice(0, 300), company: company.slice(0, 300), role: role.slice(0, 300), isJob: Boolean(posting || atsCompany(link)) };
  }

  /** The control was a final "submit the application" button. */
  function isSubmitControl(element) {
    const control = element?.closest?.('button, input[type="submit"], input[type="button"], [role="button"], a');
    if (!control) return false;
    if (control.matches('input[type="submit"]') && control.form && !control.value) return true;
    const label = (control.innerText || control.textContent || control.value || control.getAttribute("aria-label") || "").replace(/\s+/g, " ").trim();
    return label.length > 0 && label.length <= 60 && SUBMIT.test(label) && !NOT_SUBMIT.test(label);
  }

  /** Up to 500 characters around the confirmation, or "" when the text has none. */
  function evidence(text) {
    const match = CONFIRMED.exec(text);
    if (!match) return "";
    const start = Math.max(0, match.index - 200);
    return text.slice(start, start + 500).replace(/\s+/g, " ").trim();
  }

  globalThis.BtalalosTracker = { CONFIRMED, atsCompany, jobContext, isSubmitControl, evidence };
})();
