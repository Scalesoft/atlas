-- Atlas 5.4: a page's search body is computed in code (SearchText.Body) and passed to the statement that writes the documents. Since the
-- page source (P8) the Markdown carries an OpenAPI specification in its ```a-openapi fence, and the body no longer appends that
-- specification a second time. A body of Markdown stored before 5.4 is the same as the database computed it (SearchBodyTests), so the
-- rebuild is queued only where a current revision may carry a specification; the job search.documents-rebuild (Úlohy) rewrites every
-- page's documents in batches of 50, checkpointed and idempotent.
INSERT INTO "JobRun"("JobId","Trigger","Reason","State")
SELECT 'search.documents-rebuild', 'event', 'Aktualizace na verzi 5.4 (specifikace OpenAPI ve vyhledávání jednou)', 'queued'
WHERE EXISTS (SELECT 1 FROM "PageRevision" r JOIN "Page" p ON p."Id" = r."PageId"
  WHERE p."PurgedAt" IS NULL AND (r."ActiveTo" IS NULL OR r."Id" = p."PublishedRevisionId") AND strpos(r."Markdown", 'a-openapi') > 0)
ON CONFLICT DO NOTHING;
