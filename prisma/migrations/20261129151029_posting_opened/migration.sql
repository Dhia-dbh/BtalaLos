-- AlterTable
ALTER TABLE "Posting" ADD COLUMN     "openedAt" TIMESTAMP(3);

-- CreateIndex
CREATE INDEX "Posting_openedAt_idx" ON "Posting"("openedAt");
