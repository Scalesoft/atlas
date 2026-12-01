-- 5.3 Obrázek v záhlaví stránky (docs/atlas-5.3-plan.md §7a): the space's setting and the page's own choice, next to its icon. Nothing
-- existing changes: every space keeps it off and every decorated page inherits, so no page shows an image after the update.
ALTER TABLE "Space" ADD COLUMN "PageHeaderImage" varchar(16) NOT NULL DEFAULT 'Off'
  CONSTRAINT "CK_Space_PageHeaderImage" CHECK ("PageHeaderImage" IN ('Off','SpaceCover'));

-- The attachment is a reference without a foreign key: a deleted attachment (ActiveTo, or a purged row) reads as no image, never as an error.
ALTER TABLE "PageDecoration"
  ADD COLUMN "HeaderImage" varchar(16) NOT NULL DEFAULT 'Inherit'
    CONSTRAINT "CK_PageDecoration_HeaderImage" CHECK ("HeaderImage" IN ('Inherit','Catalog','Attachment','None')),
  ADD COLUMN "HeaderCatalogKey" varchar(64) NULL,
  ADD COLUMN "HeaderAttachmentId" uuid NULL,
  ADD COLUMN "HeaderTinted" boolean NOT NULL DEFAULT false,
  ADD CONSTRAINT "CK_PageDecoration_HeaderSource" CHECK (
    ("HeaderCatalogKey" IS NOT NULL) = ("HeaderImage" = 'Catalog') AND ("HeaderAttachmentId" IS NOT NULL) = ("HeaderImage" = 'Attachment'));
