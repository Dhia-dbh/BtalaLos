import "server-only";

// Every job type, so the runner knows them all whatever started a job, even
// after a restart. Import each module that calls defineJob() here.
import "./read-posting";
import "./write-documents";
import "./add-documents";
import "./regenerate-unit";
import "./refine";
import "./write-email";
import "./zip-pdfs";
import "./import-profile";
import "./draft-reply";
import "@/lib/agent/jobs";
import "@/lib/agent/draft";
import "./score-posting";
import "@/lib/job-search/discover";
import "@/lib/company-research/job";
import "@/lib/startups/refresh";
import "@/lib/connector/draft";

import "@/lib/preparation/service";
import "@/lib/preparation/followup";

import "@/lib/browser/service";
