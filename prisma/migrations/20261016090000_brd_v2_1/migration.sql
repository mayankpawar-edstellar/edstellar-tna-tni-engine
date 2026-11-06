-- AlterTable
ALTER TABLE "ActivityLog" ADD COLUMN     "actorRole" TEXT,
ADD COLUMN     "reason" TEXT;

-- AlterTable
ALTER TABLE "Budget" ADD COLUMN     "potMax" DOUBLE PRECISION,
ADD COLUMN     "potMin" DOUBLE PRECISION;

-- AlterTable
ALTER TABLE "CalendarEvent" ADD COLUMN     "cohortIndex" INTEGER,
ADD COLUMN     "intervention" TEXT,
ADD COLUMN     "quarter" TEXT;

-- AlterTable
ALTER TABLE "CalendarPlan" ADD COLUMN     "lmsSyncedAt" TIMESTAMP(3),
ADD COLUMN     "lmsTarget" TEXT,
ADD COLUMN     "unlockReason" TEXT;

-- AlterTable
ALTER TABLE "Competency" ADD COLUMN     "addedInVersion" TEXT,
ADD COLUMN     "definitionMissing" BOOLEAN NOT NULL DEFAULT false,
ADD COLUMN     "retiredAt" TIMESTAMP(3),
ADD COLUMN     "retiredByName" TEXT,
ADD COLUMN     "retiredReason" TEXT;

-- AlterTable
ALTER TABLE "CompetencyStatement" ADD COLUMN     "placeholder" BOOLEAN NOT NULL DEFAULT false;

-- AlterTable
ALTER TABLE "CustomFieldDef" ADD COLUMN     "dataType" TEXT NOT NULL DEFAULT 'text',
ADD COLUMN     "optionsJson" TEXT;

-- AlterTable
ALTER TABLE "Employee" ADD COLUMN     "excludedFromAssessment" BOOLEAN NOT NULL DEFAULT false,
ADD COLUMN     "issuesJson" TEXT,
ADD COLUMN     "secondaryManagerId" TEXT,
ALTER COLUMN "workEmail" DROP NOT NULL,
ALTER COLUMN "department" DROP NOT NULL,
ALTER COLUMN "jobRole" DROP NOT NULL,
ALTER COLUMN "jobLevel" DROP NOT NULL;

-- AlterTable
ALTER TABLE "FGParticipant" ADD COLUMN     "email" TEXT;

-- AlterTable
ALTER TABLE "FlagQueueItem" ADD COLUMN     "payloadJson" TEXT,
ADD COLUMN     "resolvedAt" TIMESTAMP(3),
ADD COLUMN     "resolvedByName" TEXT,
ADD COLUMN     "source" TEXT,
ADD COLUMN     "suggestedAction" TEXT;

-- AlterTable
ALTER TABLE "FocusGroup" ALTER COLUMN "status" SET DEFAULT 'Scheduled';

-- AlterTable
ALTER TABLE "FrameworkVersion" ADD COLUMN     "lockedByRole" TEXT,
ADD COLUMN     "unlockReason" TEXT;

-- AlterTable
ALTER TABLE "LearningStep" ADD COLUMN     "durationDays" INTEGER NOT NULL DEFAULT 2,
ADD COLUMN     "itemKey" TEXT,
ADD COLUMN     "kind" TEXT NOT NULL DEFAULT 'skill',
ADD COLUMN     "prerequisiteOrder" INTEGER,
ADD COLUMN     "proposalStatus" TEXT,
ADD COLUMN     "proposedByName" TEXT,
ADD COLUMN     "proposedJson" TEXT,
ALTER COLUMN "currentLevel" SET DATA TYPE DOUBLE PRECISION,
ALTER COLUMN "status" SET DEFAULT 'unreviewed';

-- AlterTable
ALTER TABLE "Notification" ADD COLUMN     "link" TEXT;

-- AlterTable
ALTER TABLE "Observation" ALTER COLUMN "rootCause" SET DEFAULT 'Skill or knowledge';

-- AlterTable
ALTER TABLE "Organisation" ADD COLUMN     "aiModePending" TEXT,
ADD COLUMN     "aiModePendingBy" TEXT,
ADD COLUMN     "declaredHeadcount" INTEGER,
ADD COLUMN     "settingsJson" TEXT,
ADD COLUMN     "tniSentToRoadmapAt" TIMESTAMP(3);

-- AlterTable
ALTER TABLE "Role" ADD COLUMN     "roleCode" TEXT;

-- AlterTable
ALTER TABLE "Skill" ADD COLUMN     "addedInVersion" TEXT,
ADD COLUMN     "confirmed" BOOLEAN NOT NULL DEFAULT false,
ADD COLUMN     "proposedByAi" BOOLEAN NOT NULL DEFAULT false,
ADD COLUMN     "provenanceJson" TEXT,
ADD COLUMN     "retiredAt" TIMESTAMP(3),
ADD COLUMN     "retiredByName" TEXT,
ADD COLUMN     "retiredReason" TEXT,
ALTER COLUMN "criticality" DROP NOT NULL,
ALTER COLUMN "criticality" DROP DEFAULT;

-- AlterTable
ALTER TABLE "Survey" ADD COLUMN     "agendaJson" TEXT,
ADD COLUMN     "agendaSentAt" TIMESTAMP(3),
ADD COLUMN     "lastReminderAt" TIMESTAMP(3),
ADD COLUMN     "reminderEveryDays" INTEGER NOT NULL DEFAULT 3;

-- AlterTable
ALTER TABLE "Theme" ADD COLUMN     "affectedDepartmentsJson" TEXT,
ADD COLUMN     "affectedLevelsJson" TEXT,
ADD COLUMN     "affectedRolesJson" TEXT,
ADD COLUMN     "focusGroupFinding" TEXT,
ADD COLUMN     "reclassified" BOOLEAN NOT NULL DEFAULT false,
ALTER COLUMN "rootCause" SET DEFAULT 'Skill or knowledge';

-- AlterTable
ALTER TABLE "TnaReport" ADD COLUMN     "excludedSectionsJson" TEXT,
ADD COLUMN     "unlockReason" TEXT;

-- AlterTable
ALTER TABLE "TniProgramme" ADD COLUMN     "costOverride" DOUBLE PRECISION,
ADD COLUMN     "funded" BOOLEAN NOT NULL DEFAULT true,
ADD COLUMN     "sourceCountsJson" TEXT,
ADD COLUMN     "traceJson" TEXT;

-- AlterTable
ALTER TABLE "User" ADD COLUMN     "inviteExpires" TIMESTAMP(3),
ADD COLUMN     "inviteToken" TEXT,
ADD COLUMN     "previousRole" TEXT,
ADD COLUMN     "status" TEXT NOT NULL DEFAULT 'Active',
ALTER COLUMN "passwordHash" DROP NOT NULL;

-- CreateTable
CREATE TABLE "FrameworkAmendment" (
    "id" TEXT NOT NULL,
    "organisationId" TEXT NOT NULL,
    "itemName" TEXT NOT NULL,
    "itemType" TEXT NOT NULL DEFAULT 'skill',
    "source" TEXT,
    "themeId" TEXT,
    "domainId" TEXT,
    "requiredLevel" INTEGER NOT NULL DEFAULT 3,
    "criticality" TEXT NOT NULL DEFAULT 'C2',
    "status" TEXT NOT NULL DEFAULT 'Pending',
    "versionCreated" TEXT,
    "proposedByName" TEXT,
    "decidedByName" TEXT,
    "decidedAt" TIMESTAMP(3),
    "note" TEXT,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "FrameworkAmendment_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "RoadmapPlan" (
    "id" TEXT NOT NULL,
    "organisationId" TEXT NOT NULL,
    "status" TEXT NOT NULL DEFAULT 'draft',
    "version" INTEGER NOT NULL DEFAULT 1,
    "constraintsJson" TEXT,
    "lockedByName" TEXT,
    "lockedAt" TIMESTAMP(3),
    "unlockReason" TEXT,
    "sentToCalendarAt" TIMESTAMP(3),
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updatedAt" TIMESTAMP(3) NOT NULL,

    CONSTRAINT "RoadmapPlan_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "TniRequestItem" (
    "id" TEXT NOT NULL,
    "organisationId" TEXT NOT NULL,
    "key" TEXT NOT NULL,
    "name" TEXT NOT NULL,
    "requesters" INTEGER NOT NULL DEFAULT 0,
    "departmentsJson" TEXT,
    "reason" TEXT,
    "matchClass" TEXT NOT NULL,
    "matchedProgrammeId" TEXT,
    "disposition" TEXT,
    "decidedByName" TEXT,
    "decidedAt" TIMESTAMP(3),
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updatedAt" TIMESTAMP(3) NOT NULL,

    CONSTRAINT "TniRequestItem_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "IdpItem" (
    "id" TEXT NOT NULL,
    "organisationId" TEXT NOT NULL,
    "employeeId" TEXT NOT NULL,
    "itemType" TEXT NOT NULL,
    "itemKey" TEXT NOT NULL,
    "itemName" TEXT NOT NULL,
    "action" TEXT,
    "quarter" TEXT,
    "status" TEXT NOT NULL DEFAULT 'Not started',
    "proposedStatus" TEXT,
    "updatedByName" TEXT,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updatedAt" TIMESTAMP(3) NOT NULL,

    CONSTRAINT "IdpItem_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "SavedView" (
    "id" TEXT NOT NULL,
    "organisationId" TEXT NOT NULL,
    "userId" TEXT NOT NULL,
    "screen" TEXT NOT NULL,
    "name" TEXT NOT NULL,
    "stateJson" TEXT NOT NULL,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "SavedView_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "PermissionOverride" (
    "id" TEXT NOT NULL,
    "organisationId" TEXT NOT NULL,
    "action" TEXT NOT NULL,
    "role" TEXT NOT NULL,
    "code" TEXT NOT NULL,
    "status" TEXT NOT NULL DEFAULT 'active',
    "requestedByName" TEXT,
    "approvedByName" TEXT,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updatedAt" TIMESTAMP(3) NOT NULL,

    CONSTRAINT "PermissionOverride_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "ServiceRequest" (
    "id" TEXT NOT NULL,
    "organisationId" TEXT NOT NULL,
    "servicesJson" TEXT NOT NULL,
    "scope" TEXT,
    "timeline" TEXT,
    "budget" TEXT,
    "contact" TEXT,
    "notes" TEXT,
    "requestedById" TEXT,
    "requestedByName" TEXT,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "ServiceRequest_pkey" PRIMARY KEY ("id")
);

-- CreateIndex
CREATE INDEX "FrameworkAmendment_organisationId_status_idx" ON "FrameworkAmendment"("organisationId", "status");

-- CreateIndex
CREATE UNIQUE INDEX "RoadmapPlan_organisationId_key" ON "RoadmapPlan"("organisationId");

-- CreateIndex
CREATE INDEX "TniRequestItem_organisationId_idx" ON "TniRequestItem"("organisationId");

-- CreateIndex
CREATE UNIQUE INDEX "TniRequestItem_organisationId_key_key" ON "TniRequestItem"("organisationId", "key");

-- CreateIndex
CREATE INDEX "IdpItem_organisationId_employeeId_idx" ON "IdpItem"("organisationId", "employeeId");

-- CreateIndex
CREATE UNIQUE INDEX "IdpItem_organisationId_employeeId_itemType_itemKey_key" ON "IdpItem"("organisationId", "employeeId", "itemType", "itemKey");

-- CreateIndex
CREATE INDEX "SavedView_userId_screen_idx" ON "SavedView"("userId", "screen");

-- CreateIndex
CREATE UNIQUE INDEX "PermissionOverride_organisationId_action_role_key" ON "PermissionOverride"("organisationId", "action", "role");

-- CreateIndex
CREATE INDEX "ServiceRequest_organisationId_idx" ON "ServiceRequest"("organisationId");

-- CreateIndex
CREATE UNIQUE INDEX "User_inviteToken_key" ON "User"("inviteToken");

-- AddForeignKey
ALTER TABLE "Employee" ADD CONSTRAINT "Employee_secondaryManagerId_fkey" FOREIGN KEY ("secondaryManagerId") REFERENCES "Employee"("id") ON DELETE SET NULL ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "SavedView" ADD CONSTRAINT "SavedView_organisationId_fkey" FOREIGN KEY ("organisationId") REFERENCES "Organisation"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "SavedView" ADD CONSTRAINT "SavedView_userId_fkey" FOREIGN KEY ("userId") REFERENCES "User"("id") ON DELETE CASCADE ON UPDATE CASCADE;


-- Data alignment for v2.1 wording/state
UPDATE "Observation" SET "rootCause" = 'Skill or knowledge' WHERE "rootCause" = 'Skill / knowledge';
UPDATE "Theme" SET "rootCause" = 'Skill or knowledge' WHERE "rootCause" = 'Skill / knowledge';
UPDATE "FocusGroup" SET "status" = CASE lower("status") WHEN 'invited' THEN 'Invited' WHEN 'done' THEN 'Done' ELSE 'Scheduled' END;
UPDATE "User" SET "status" = CASE WHEN "active" THEN 'Active' ELSE 'Deactivated' END;
UPDATE "Organisation" SET "declaredHeadcount" = "headcount" WHERE "declaredHeadcount" IS NULL;
