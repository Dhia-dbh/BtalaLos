-- Work mode, contract and deadline for postings; replaces the remote flag.
-- remote=true becomes REMOTE. remote=false becomes unknown: "not remote" can
-- still be hybrid.
CREATE TYPE "WorkMode" AS ENUM ('ONSITE', 'HYBRID', 'REMOTE');
CREATE TYPE "EmploymentType" AS ENUM ('FULL_TIME', 'PART_TIME', 'CONTRACT', 'TEMPORARY', 'INTERNSHIP', 'APPRENTICESHIP', 'FREELANCE');

ALTER TABLE "Posting" ADD COLUMN "workMode" "WorkMode", ADD COLUMN "employmentType" "EmploymentType", ADD COLUMN "deadline" DATE;
UPDATE "Posting" SET "workMode" = 'REMOTE' WHERE "remote" = true;
ALTER TABLE "Posting" DROP COLUMN "remote";

ALTER TABLE "AgentCandidate" ADD COLUMN "workMode" "WorkMode", ADD COLUMN "employmentType" "EmploymentType", ADD COLUMN "deadline" DATE;
UPDATE "AgentCandidate" SET "workMode" = 'REMOTE' WHERE "remote" = true;
ALTER TABLE "AgentCandidate" DROP COLUMN "remote";

-- Kept searches hold their postings as JSON in the same shape.
UPDATE "PostingSearch" SET "postings" = (
  SELECT COALESCE(jsonb_agg(
    CASE WHEN jsonb_typeof(p) = 'object'
      THEN (p - 'remote') || jsonb_build_object(
        'workMode', CASE WHEN p->'remote' = 'true'::jsonb THEN to_jsonb('REMOTE'::text) ELSE 'null'::jsonb END,
        'employmentType', 'null'::jsonb,
        'deadline', 'null'::jsonb)
      ELSE p END
    ORDER BY n), '[]'::jsonb)
  FROM jsonb_array_elements("postings") WITH ORDINALITY AS t(p, n))
WHERE jsonb_typeof("postings") = 'array';
