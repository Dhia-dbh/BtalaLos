-- Freehire stopped filling `url` and sends `apply_url`, a redirect to the
-- original posting built from the posting's slug (our externalId). Postings
-- kept without a link get that redirect.
UPDATE "Posting" SET "url" = 'https://freehire.me/api/v1/go/' || "externalId" || '?src=web'
WHERE "source" = 'FREEHIRE' AND "url" = '';

UPDATE "AgentCandidate" SET "url" = 'https://freehire.me/api/v1/go/' || "externalId" || '?src=web'
WHERE "source" = 'FREEHIRE' AND "url" = '';

-- Kept searches hold their postings as JSON in the same shape.
UPDATE "PostingSearch" SET "postings" = (
  SELECT COALESCE(jsonb_agg(
    CASE WHEN jsonb_typeof(p) = 'object' AND p->>'source' = 'FREEHIRE' AND COALESCE(p->>'url', '') = ''
      THEN p || jsonb_build_object('url', 'https://freehire.me/api/v1/go/' || (p->>'externalId') || '?src=web')
      ELSE p END
    ORDER BY n), '[]'::jsonb)
  FROM jsonb_array_elements("postings") WITH ORDINALITY AS t(p, n))
WHERE jsonb_typeof("postings") = 'array';
