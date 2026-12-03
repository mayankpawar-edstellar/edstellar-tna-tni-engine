-- Competency & skills library (additive). Applied to the platform schema and to every organisation
-- schema; LibraryItem / LibrarySubmission are only used in the platform schema.

CREATE TABLE "LibraryItem" (
    "id" TEXT NOT NULL,
    "kind" TEXT NOT NULL,
    "name" TEXT NOT NULL,
    "definition" TEXT,
    "category" TEXT,
    "domain" TEXT,
    "scope" TEXT NOT NULL DEFAULT 'general',
    "industriesJson" TEXT,
    "roleTypesJson" TEXT,
    "suggestedLevel" INTEGER NOT NULL DEFAULT 3,
    "suggestedCrit" TEXT NOT NULL DEFAULT 'C2',
    "statementsJson" TEXT,
    "source" TEXT,
    "status" TEXT NOT NULL DEFAULT 'draft',
    "version" INTEGER NOT NULL DEFAULT 1,
    "createdByName" TEXT,
    "updatedByName" TEXT,
    "publishedAt" TIMESTAMP(3),
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updatedAt" TIMESTAMP(3) NOT NULL,
    CONSTRAINT "LibraryItem_pkey" PRIMARY KEY ("id")
);
CREATE UNIQUE INDEX "LibraryItem_kind_name_key" ON "LibraryItem"("kind", "name");
CREATE INDEX "LibraryItem_kind_status_idx" ON "LibraryItem"("kind", "status");

CREATE TABLE "LibrarySubmission" (
    "id" TEXT NOT NULL,
    "tenantId" TEXT NOT NULL,
    "orgName" TEXT NOT NULL,
    "orgIndustry" TEXT,
    "kind" TEXT NOT NULL,
    "name" TEXT NOT NULL,
    "payloadJson" TEXT NOT NULL,
    "note" TEXT,
    "submittedByName" TEXT NOT NULL,
    "submittedByEmail" TEXT,
    "sourceItemId" TEXT,
    "status" TEXT NOT NULL DEFAULT 'pending',
    "libraryItemId" TEXT,
    "decidedByName" TEXT,
    "decidedAt" TIMESTAMP(3),
    "decisionNote" TEXT,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    CONSTRAINT "LibrarySubmission_pkey" PRIMARY KEY ("id")
);
CREATE INDEX "LibrarySubmission_status_idx" ON "LibrarySubmission"("status");
CREATE INDEX "LibrarySubmission_tenantId_idx" ON "LibrarySubmission"("tenantId");

-- Library provenance on the tenant's own items
ALTER TABLE "Skill" ADD COLUMN "libraryItemId" TEXT;
ALTER TABLE "Skill" ADD COLUMN "libraryVersion" INTEGER;
ALTER TABLE "Competency" ADD COLUMN "libraryItemId" TEXT;
ALTER TABLE "Competency" ADD COLUMN "libraryVersion" INTEGER;

-- Amendments proposed from the library (adding a library item to a locked framework)
ALTER TABLE "FrameworkAmendment" ADD COLUMN "libraryItemId" TEXT;
