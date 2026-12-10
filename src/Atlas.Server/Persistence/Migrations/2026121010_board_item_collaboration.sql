-- The live document of a board block (F2): born at the block's first edit, dropped with it. Its stored content stays the
-- item's props.block; this is only the operational Yjs state between the propagations into it.
CREATE TABLE "BoardItemCollaboration" (
    "ItemId" uuid NOT NULL CONSTRAINT "PK_BoardItemCollaboration" PRIMARY KEY
        CONSTRAINT "FK_BoardItemCollaboration_BoardItem" REFERENCES "BoardItem"("Id") ON DELETE CASCADE,
    "Generation" uuid NOT NULL,
    "Sequence" bigint NOT NULL DEFAULT 0 CHECK ("Sequence" >= 0),
    "SnapshotSequence" bigint NOT NULL DEFAULT 0,
    "LastSavedSequence" bigint NOT NULL DEFAULT 0,
    "SchemaJson" text NULL,
    "State" bytea NULL,
    "UpdatedAt" timestamptz NOT NULL,
    CONSTRAINT "UQ_BoardItemCollaboration_Generation" UNIQUE ("ItemId", "Generation"),
    CHECK ("SnapshotSequence" BETWEEN 0 AND "Sequence"),
    CHECK ("LastSavedSequence" BETWEEN 0 AND "Sequence"),
    CHECK ("State" IS NULL OR octet_length("State") <= 1048576)
);

-- Covered records double as bounded idempotency receipts; uncovered ones are the durable tail.
CREATE TABLE "BoardItemCollaborationUpdate" (
    "ItemId" uuid NOT NULL,
    "Generation" uuid NOT NULL,
    "Sequence" bigint NOT NULL CHECK ("Sequence" > 0),
    "ClientUpdateId" uuid NOT NULL,
    "UserId" uuid NOT NULL,
    "ReceivedAt" timestamptz NOT NULL,
    "Payload" bytea NOT NULL CHECK (octet_length("Payload") BETWEEN 1 AND 1048576),
    CONSTRAINT "PK_BoardItemCollaborationUpdate" PRIMARY KEY ("ItemId", "Generation", "Sequence"),
    CONSTRAINT "UQ_BoardItemCollaborationUpdate_Client" UNIQUE ("ItemId", "Generation", "ClientUpdateId"),
    CONSTRAINT "FK_BoardItemCollaborationUpdate_Document" FOREIGN KEY ("ItemId", "Generation")
        REFERENCES "BoardItemCollaboration"("ItemId", "Generation") ON DELETE CASCADE
);
