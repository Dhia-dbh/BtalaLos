-- Company research and contacts after an application is sent; replaces the
-- recruiter follow-up (LinkedIn profiles from Brave Search and a message).
CREATE TYPE "ContactRole" AS ENUM ('RECRUITER', 'TALENT_ACQUISITION', 'LEAD_DEVELOPER', 'CEO');
CREATE TYPE "ContactChannel" AS ENUM ('EMAIL', 'LINKEDIN', 'GITHUB');
CREATE TYPE "ContactCheck" AS ENUM ('VERIFIED', 'GUESSED', 'CITED');

CREATE TABLE "CompanyResearch" (
    "id" TEXT NOT NULL,
    "applicationId" TEXT NOT NULL,
    "status" TEXT NOT NULL DEFAULT 'QUEUED',
    "error" TEXT,
    "jobId" TEXT,
    "website" TEXT NOT NULL DEFAULT '',
    "domain" TEXT NOT NULL DEFAULT '',
    "brief" JSONB NOT NULL DEFAULT '{}',
    "sources" JSONB NOT NULL DEFAULT '[]',
    "researchedWith" TEXT NOT NULL DEFAULT '',
    "researchedAt" TIMESTAMP(3),
    "linkedinNote" TEXT NOT NULL DEFAULT '',
    "followupEmail" JSONB,
    "followupLetter" JSONB,
    "revision" INTEGER NOT NULL DEFAULT 1,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updatedAt" TIMESTAMP(3) NOT NULL,
    CONSTRAINT "CompanyResearch_pkey" PRIMARY KEY ("id")
);
CREATE UNIQUE INDEX "CompanyResearch_applicationId_key" ON "CompanyResearch"("applicationId");
CREATE INDEX "CompanyResearch_status_createdAt_idx" ON "CompanyResearch"("status", "createdAt");
ALTER TABLE "CompanyResearch" ADD CONSTRAINT "CompanyResearch_applicationId_fkey" FOREIGN KEY ("applicationId") REFERENCES "Application"("id") ON DELETE CASCADE ON UPDATE CASCADE;

CREATE TABLE "CompanyContact" (
    "id" TEXT NOT NULL,
    "researchId" TEXT NOT NULL,
    "name" TEXT NOT NULL DEFAULT '',
    "title" TEXT NOT NULL DEFAULT '',
    "role" "ContactRole" NOT NULL,
    "channel" "ContactChannel" NOT NULL,
    "value" TEXT NOT NULL,
    "check" "ContactCheck" NOT NULL,
    "sources" JSONB NOT NULL DEFAULT '[]',
    "patternFrom" TEXT NOT NULL DEFAULT '',
    "selected" BOOLEAN NOT NULL DEFAULT false,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    CONSTRAINT "CompanyContact_pkey" PRIMARY KEY ("id")
);
CREATE UNIQUE INDEX "CompanyContact_researchId_channel_value_key" ON "CompanyContact"("researchId", "channel", "value");
CREATE INDEX "CompanyContact_researchId_role_idx" ON "CompanyContact"("researchId", "role");
CREATE INDEX "CompanyContact_createdAt_idx" ON "CompanyContact"("createdAt");
ALTER TABLE "CompanyContact" ADD CONSTRAINT "CompanyContact_researchId_fkey" FOREIGN KEY ("researchId") REFERENCES "CompanyResearch"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- Recruiter follow-ups move over: their message becomes the LinkedIn note and
-- each LinkedIn profile found becomes a recruiter contact from search results.
INSERT INTO "CompanyResearch" ("id", "applicationId", "status", "linkedinNote", "revision", "createdAt", "updatedAt")
SELECT "id", "applicationId", 'READY', left("message", 2000), "revision", "createdAt", "updatedAt" FROM "RecruiterFollowup";
INSERT INTO "CompanyContact" ("id", "researchId", "title", "role", "channel", "value", "check", "selected", "createdAt")
SELECT md5(r."id" || (c->>'url')), r."id", left(coalesce(c->>'title', ''), 300), 'RECRUITER', 'LINKEDIN', c->>'url', 'CITED', (c->>'url') = r."selectedUrl", r."createdAt"
FROM "RecruiterFollowup" r CROSS JOIN LATERAL jsonb_array_elements(CASE WHEN jsonb_typeof(r."candidates") = 'array' THEN r."candidates" ELSE '[]'::jsonb END) AS c
WHERE c->>'url' IS NOT NULL
ON CONFLICT DO NOTHING;

DROP TABLE "RecruiterFollowup";
