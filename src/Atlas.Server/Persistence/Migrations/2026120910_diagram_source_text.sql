-- Atlas 5.4 (diagrams 4): a diagram's source is the node's text, so two people typing into it merge per character. The code reads a stored
-- diagram either way (the text, else attrs.data.source) and repairs it on read (LegacyDocumentRepair diagram_text, the editor's
-- legacyDocument.ts); the job pages.diagram-source rewrites the working and published revisions in place and raises their declaration
-- to diagrams 4 (its own test), history stays as stored. A page with unsaved live edits waits for them to be saved; its live state is moved
-- by the server when it is opened (LiveContentUpgrade). Board blocks keep the stored shape until their next change, read through the repair.
-- Queued only where such a revision holds a diagram in that shape (every page declares the plugin, so the declaration says nothing).
INSERT INTO "JobRun"("JobId","Trigger","Reason","State")
SELECT 'pages.diagram-source', 'event', 'Aktualizace na verzi 5.4 (zdroj diagramu jako text)', 'queued'
WHERE EXISTS (SELECT 1 FROM "PageRevision" r JOIN "Page" p ON p."Id" = r."PageId"
  WHERE p."PurgedAt" IS NULL AND (r."ActiveTo" IS NULL OR r."Id" = p."PublishedRevisionId") AND strpos(r."ContentJson", '{"type":"diagram","attrs":{"data":{"version":1,"source":') > 0)
ON CONFLICT DO NOTHING;
