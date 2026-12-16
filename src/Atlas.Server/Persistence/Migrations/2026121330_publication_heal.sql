-- Atlas 5.4: the release candidate saved a page of an older release as a new, unpublished revision of the same document when a writer
-- opened it. The job pages.publication-heal carries the publication over to such a working revision (PagePublications.HealAsync) and
-- writes nothing else. Queued only where a page's working revision is not its published one.
INSERT INTO "JobRun"("JobId","Trigger","Reason","State")
SELECT 'pages.publication-heal', 'event', 'Aktualizace na verzi 5.4 (publikace stránek otevřených bez úprav)', 'queued'
WHERE EXISTS (SELECT 1 FROM "Page" p JOIN "PageRevision" r ON r."PageId" = p."Id" AND r."ActiveTo" IS NULL
  WHERE p."PurgedAt" IS NULL AND p."PublishedRevisionId" IS NOT NULL AND p."PublishedRevisionId" <> r."Id")
ON CONFLICT DO NOTHING;
