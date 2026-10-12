-- AlterTable
ALTER TABLE "FGParticipant" ADD COLUMN     "jobLevel" TEXT,
ADD COLUMN     "organisationId" TEXT,
ALTER COLUMN "focusGroupId" DROP NOT NULL;

-- AlterTable
ALTER TABLE "FocusGroup" ADD COLUMN     "coFacilitatorName" TEXT,
ADD COLUMN     "invitedAt" TIMESTAMP(3),
ADD COLUMN     "scheduledTime" TEXT,
ALTER COLUMN "status" SET DEFAULT 'draft';

-- AlterTable
ALTER TABLE "Organisation" ADD COLUMN     "aiMode" TEXT NOT NULL DEFAULT 'Standard',
ADD COLUMN     "aiStepsJson" TEXT,
ADD COLUMN     "fgdGroupsSavedAt" TIMESTAMP(3),
ADD COLUMN     "fgdParticipantFile" TEXT;

-- AlterTable
ALTER TABLE "Rating" ADD COLUMN     "answersJson" TEXT;

-- AlterTable
ALTER TABLE "Survey" ADD COLUMN     "generatedAt" TIMESTAMP(3),
ADD COLUMN     "instrumentLocked" BOOLEAN NOT NULL DEFAULT false,
ADD COLUMN     "lockedAt" TIMESTAMP(3),
ADD COLUMN     "lockedByName" TEXT,
ADD COLUMN     "qPerComp" INTEGER NOT NULL DEFAULT 3,
ADD COLUMN     "qPerSkill" INTEGER NOT NULL DEFAULT 1;

-- AlterTable
ALTER TABLE "TniProgramme" ADD COLUMN     "quarterOverride" TEXT;

-- CreateIndex
CREATE INDEX "FGParticipant_organisationId_idx" ON "FGParticipant"("organisationId");

-- Surveys already deployed before v2.0 were implicitly validated: mark them locked + generated.
UPDATE "Survey" SET "instrumentLocked" = true, "generatedAt" = COALESCE("opensAt", "createdAt"), "lockedByName" = 'HR Head (pre-v2.0)'
WHERE "status" IN ('live', 'closed');
-- Backfill participant org from its group.
UPDATE "FGParticipant" p SET "organisationId" = g."organisationId" FROM "FocusGroup" g WHERE p."focusGroupId" = g."id";
