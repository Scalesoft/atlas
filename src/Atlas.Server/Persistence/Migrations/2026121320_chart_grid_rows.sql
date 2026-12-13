-- Atlas 5.4 (charts 2): a chart's grid is the node's rows of cells, so two people changing different cells of one chart both keep their
-- change. The code reads a stored chart either way (the rows, else attrs.data.grid) and repairs it on read (LegacyDocumentRepair chart_grid,
-- the editor's legacyDocument.ts); the job pages.chart-grid rewrites the working and published revisions in place and raises their
-- declaration to charts 2, then the board blocks (its own test); history stays as stored. A page with unsaved live edits waits for them to be
-- saved; its live state is moved by the server when it is opened (LiveContentUpgrade).
-- Queued only where such a revision or block holds a grid in a chart's data (every page declares the plugin, so the declaration says nothing).
INSERT INTO "JobRun"("JobId","Trigger","Reason","State")
SELECT 'pages.chart-grid', 'event', 'Aktualizace na verzi 5.4 (data grafu v buňkách)', 'queued'
WHERE EXISTS (SELECT 1 FROM "PageRevision" r JOIN "Page" p ON p."Id" = r."PageId"
  WHERE p."PurgedAt" IS NULL AND (r."ActiveTo" IS NULL OR r."Id" = p."PublishedRevisionId") AND strpos(r."ContentJson", '"grid":[[') > 0)
  OR EXISTS (SELECT 1 FROM "BoardItem" i WHERE i."Kind" = 'block' AND strpos(i."PropsJson"::text, '"grid": [[') > 0)
ON CONFLICT DO NOTHING;
