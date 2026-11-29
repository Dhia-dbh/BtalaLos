CREATE TABLE "RecruiterFollowup" (
    "id" TEXT NOT NULL,
    "applicationId" TEXT NOT NULL,
    "candidates" JSONB NOT NULL,
    "selectedUrl" TEXT NOT NULL DEFAULT '',
    "message" TEXT NOT NULL DEFAULT '',
    "query" TEXT NOT NULL,
    "evidence" JSONB NOT NULL,
    "revision" INTEGER NOT NULL DEFAULT 1,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updatedAt" TIMESTAMP(3) NOT NULL,
    CONSTRAINT "RecruiterFollowup_pkey" PRIMARY KEY ("id"),
    CONSTRAINT "RecruiterFollowup_applicationId_fkey" FOREIGN KEY ("applicationId") REFERENCES "Application"("id") ON DELETE CASCADE ON UPDATE CASCADE
);
CREATE UNIQUE INDEX "RecruiterFollowup_applicationId_key" ON "RecruiterFollowup"("applicationId");
