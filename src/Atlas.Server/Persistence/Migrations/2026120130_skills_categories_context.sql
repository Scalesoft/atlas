-- Znalosti 5.3 (docs/atlas-5.3-plan.md §2–§3): topic categories, an optional level, knowledge of a topic within a product, and the
-- topic index (vectors and neighbours). Existing ratings keep their level, topics stay without a category („Nezařazeno“).

-- A category of topics (variant B): a topic without one inherits it along part_of (SkillStore.Categories). The wiki admin keeps the list;
-- anybody signed in puts a topic in it. Tone: one of the page tag tones (page-tags.css), the category's colour in Lidé only.
CREATE TABLE "TopicCategory" (
  "Id" uuid NOT NULL CONSTRAINT "PK_TopicCategory" PRIMARY KEY,
  "Name" varchar(48) NOT NULL,
  "Tone" text NOT NULL CONSTRAINT "CK_TopicCategory_Tone" CHECK ("Tone" IN ('blue','violet','teal','amber','rose')),
  "Icon" text NULL,
  "Order" int NOT NULL,
  "CreatedAt" timestamptz NOT NULL,
  -- NULL for the five a migration made.
  "CreatedById" uuid NULL CONSTRAINT "FK_TopicCategory_UserAccount" REFERENCES "UserAccount"("Id") ON DELETE SET NULL,
  CONSTRAINT "CK_TopicCategory_Name" CHECK (length(btrim("Name")) BETWEEN 1 AND 48)
);
INSERT INTO "TopicCategory"("Id","Name","Tone","Icon","Order","CreatedAt") VALUES
  ('0193e5c0-5300-7000-8000-000000000001', 'Technologie', 'blue', 'code', 1, now()),
  ('0193e5c0-5300-7000-8000-000000000002', 'Obor a legislativa', 'teal', 'scale', 2, now()),
  ('0193e5c0-5300-7000-8000-000000000003', 'Procesy a řízení', 'amber', 'workflow', 3, now()),
  ('0193e5c0-5300-7000-8000-000000000004', 'Produkty a systémy', 'violet', 'box', 4, now()),
  ('0193e5c0-5300-7000-8000-000000000005', 'Komunikace a jazyky', 'rose', 'message', 5, now());

ALTER TABLE "Tag" ADD COLUMN "CategoryId" uuid NULL CONSTRAINT "FK_Tag_TopicCategory" REFERENCES "TopicCategory"("Id") ON DELETE SET NULL;
CREATE INDEX "IX_Tag_CategoryId" ON "Tag"("CategoryId") WHERE "CategoryId" IS NOT NULL;

-- Recording a topic is enough (owner, round 9): the level is optional and a record without one is outside the 5.1 average.
ALTER TABLE "SkillRating" ALTER COLUMN "Level" DROP NOT NULL;
ALTER TABLE "SkillRating" DROP CONSTRAINT "CK_SkillRating_Level";
ALTER TABLE "SkillRating" ADD CONSTRAINT "CK_SkillRating_Level" CHECK ("Level" IS NULL OR "Level" BETWEEN 1 AND 5);

-- The product or system the knowledge is in (§2.4): the same person may know a topic in general and in several products, each its own
-- record. NULLS NOT DISTINCT keeps one general record per rater as before.
ALTER TABLE "SkillRating" ADD COLUMN "ContextTagId" uuid NULL CONSTRAINT "FK_SkillRating_Context" REFERENCES "Tag"("Id") ON DELETE RESTRICT;
ALTER TABLE "SkillRating" ADD CONSTRAINT "CK_SkillRating_Context" CHECK ("ContextTagId" IS NULL OR "ContextTagId" <> "TagId");
ALTER TABLE "SkillRating" DROP CONSTRAINT "UX_SkillRating";
ALTER TABLE "SkillRating" ADD CONSTRAINT "UX_SkillRating" UNIQUE NULLS NOT DISTINCT ("ContactId","TagId","RaterId","ContextTagId");
CREATE INDEX "IX_SkillRating_Context" ON "SkillRating"("ContextTagId") WHERE "ContextTagId" IS NOT NULL;

-- A topic's vector in an index generation (the generation's embedding model): its name, aliases, broader topics, category and the titles of
-- up to ten pages of spaces in AI (TopicIndexJob). TextHash says whether the text changed since. Derived and rebuildable: not backed up.
CREATE TABLE "TopicEmbedding" (
  "GenerationId" uuid NOT NULL CONSTRAINT "FK_TopicEmbedding_Generation" REFERENCES "IndexGeneration"("Id") ON DELETE CASCADE,
  "TagId" uuid NOT NULL CONSTRAINT "FK_TopicEmbedding_Tag" REFERENCES "Tag"("Id") ON DELETE CASCADE,
  "TextHash" bytea NOT NULL CONSTRAINT "CK_TopicEmbedding_TextHash" CHECK (octet_length("TextHash") = 32),
  "Vector" vector(1024) NOT NULL,
  "IndexedAt" timestamptz NOT NULL,
  CONSTRAINT "PK_TopicEmbedding" PRIMARY KEY ("GenerationId","TagId")
);
CREATE INDEX "IX_TopicEmbedding_Vector" ON "TopicEmbedding" USING hnsw ("Vector" vector_cosine_ops);

-- A topic's nearest topics of the generation from similarity 0.70 on (0.80 people found too, below a topic suggestion only), at most 20.
-- Identities and similarities only; every read decides what the reader may know of (SkillStore.VisibleTags).
CREATE TABLE "TopicNeighbor" (
  "GenerationId" uuid NOT NULL,
  "TagId" uuid NOT NULL,
  "NeighborTagId" uuid NOT NULL,
  "Rank" smallint NOT NULL CONSTRAINT "CK_TopicNeighbor_Rank" CHECK ("Rank" BETWEEN 1 AND 20),
  "Similarity" real NOT NULL,
  CONSTRAINT "PK_TopicNeighbor" PRIMARY KEY ("GenerationId","TagId","NeighborTagId"),
  CONSTRAINT "FK_TopicNeighbor_Topic" FOREIGN KEY ("GenerationId","TagId") REFERENCES "TopicEmbedding"("GenerationId","TagId") ON DELETE CASCADE,
  CONSTRAINT "FK_TopicNeighbor_Neighbor" FOREIGN KEY ("GenerationId","NeighborTagId") REFERENCES "TopicEmbedding"("GenerationId","TagId") ON DELETE CASCADE,
  CONSTRAINT "CK_TopicNeighbor_NotSelf" CHECK ("TagId" <> "NeighborTagId")
);
CREATE INDEX "IX_TopicNeighbor_Neighbor" ON "TopicNeighbor"("GenerationId","NeighborTagId");

-- The existing topics get their vectors once the index exists; a new installation (no topic, no generation) has nothing to do.
INSERT INTO "JobRun"("JobId","Trigger","Reason","State")
SELECT 'skills.topic-index', 'event', 'Aktualizace na verzi 5.3: index témat', 'queued'
WHERE EXISTS (SELECT 1 FROM "Tag") AND EXISTS (SELECT 1 FROM "IndexGeneration" WHERE "State" IN ('Active','Building'))
ON CONFLICT DO NOTHING;
