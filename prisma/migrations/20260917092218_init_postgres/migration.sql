-- CreateTable
CREATE TABLE "User" (
    "id" TEXT NOT NULL,
    "email" TEXT NOT NULL,
    "name" TEXT NOT NULL,
    "passwordHash" TEXT NOT NULL,
    "role" TEXT NOT NULL,
    "active" BOOLEAN NOT NULL DEFAULT true,
    "employeeId" TEXT,
    "lastLoginAt" TIMESTAMP(3),
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updatedAt" TIMESTAMP(3) NOT NULL,

    CONSTRAINT "User_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "Organisation" (
    "id" TEXT NOT NULL,
    "name" TEXT NOT NULL,
    "sector" TEXT,
    "industry" TEXT,
    "structureType" TEXT,
    "hasBusinessUnits" BOOLEAN NOT NULL DEFAULT false,
    "headcount" INTEGER NOT NULL DEFAULT 0,
    "region" TEXT,
    "currency" TEXT NOT NULL DEFAULT 'INR',
    "logoPath" TEXT,
    "sponsor" TEXT,
    "programmeOwner" TEXT,
    "primaryContact" TEXT,
    "cycleName" TEXT,
    "cycleStart" TIMESTAMP(3),
    "cycleEnd" TIMESTAMP(3),
    "hierarchyShape" TEXT,
    "operatingModel" TEXT,
    "sizeBand" TEXT,
    "vision" TEXT,
    "goals" TEXT,
    "priorities" TEXT,
    "standardsJson" TEXT,
    "frameworkVersion" TEXT NOT NULL DEFAULT 'draft',
    "status" TEXT NOT NULL DEFAULT 'setup',
    "setupComplete" BOOLEAN NOT NULL DEFAULT false,
    "extendedJson" TEXT,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updatedAt" TIMESTAMP(3) NOT NULL,

    CONSTRAINT "Organisation_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "CustomFieldDef" (
    "id" TEXT NOT NULL,
    "organisationId" TEXT NOT NULL,
    "name" TEXT NOT NULL,
    "requirement" TEXT NOT NULL DEFAULT 'Optional',
    "source" TEXT NOT NULL DEFAULT 'Custom',
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "CustomFieldDef_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "ImportBatch" (
    "id" TEXT NOT NULL,
    "organisationId" TEXT NOT NULL,
    "source" TEXT NOT NULL,
    "method" TEXT,
    "status" TEXT NOT NULL DEFAULT 'not_started',
    "fileName" TEXT,
    "filePath" TEXT,
    "statsJson" TEXT,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updatedAt" TIMESTAMP(3) NOT NULL,

    CONSTRAINT "ImportBatch_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "JobLevelBand" (
    "id" TEXT NOT NULL,
    "organisationId" TEXT NOT NULL,
    "code" TEXT NOT NULL,
    "name" TEXT NOT NULL,
    "rank" INTEGER NOT NULL,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "JobLevelBand_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "Employee" (
    "id" TEXT NOT NULL,
    "organisationId" TEXT NOT NULL,
    "employeeCode" TEXT NOT NULL,
    "fullName" TEXT NOT NULL,
    "workEmail" TEXT NOT NULL,
    "department" TEXT NOT NULL,
    "businessUnit" TEXT,
    "jobRole" TEXT NOT NULL,
    "jobLevel" TEXT NOT NULL,
    "managerId" TEXT,
    "consent" BOOLEAN NOT NULL DEFAULT false,
    "employmentType" TEXT,
    "location" TEXT,
    "team" TEXT,
    "availableTrainingDays" INTEGER,
    "extendedJson" TEXT,
    "active" BOOLEAN NOT NULL DEFAULT true,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updatedAt" TIMESTAMP(3) NOT NULL,

    CONSTRAINT "Employee_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "ActivityLog" (
    "id" TEXT NOT NULL,
    "actorId" TEXT,
    "actorName" TEXT NOT NULL,
    "category" TEXT NOT NULL,
    "action" TEXT NOT NULL,
    "entityType" TEXT,
    "entityId" TEXT,
    "beforeJson" TEXT,
    "afterJson" TEXT,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "ActivityLog_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "Notification" (
    "id" TEXT NOT NULL,
    "recipientId" TEXT,
    "event" TEXT NOT NULL,
    "title" TEXT NOT NULL,
    "body" TEXT,
    "payloadJson" TEXT,
    "channel" TEXT NOT NULL DEFAULT 'inapp',
    "readAt" TIMESTAMP(3),
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "Notification_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "Domain" (
    "id" TEXT NOT NULL,
    "organisationId" TEXT NOT NULL,
    "name" TEXT NOT NULL,
    "knowledgeArea" TEXT,
    "criticality" TEXT,
    "rank" INTEGER NOT NULL DEFAULT 0,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "Domain_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "Skill" (
    "id" TEXT NOT NULL,
    "organisationId" TEXT NOT NULL,
    "name" TEXT NOT NULL,
    "domainId" TEXT,
    "criticality" TEXT NOT NULL DEFAULT 'C2',
    "typicalRequired" INTEGER,
    "manuallyAdded" BOOLEAN NOT NULL DEFAULT false,
    "retired" BOOLEAN NOT NULL DEFAULT false,
    "isModified" BOOLEAN NOT NULL DEFAULT false,
    "sourceRoles" INTEGER NOT NULL DEFAULT 0,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "Skill_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "Competency" (
    "id" TEXT NOT NULL,
    "organisationId" TEXT NOT NULL,
    "name" TEXT NOT NULL,
    "definition" TEXT,
    "category" TEXT,
    "criticality" TEXT NOT NULL DEFAULT 'C2',
    "requiredLevel" INTEGER NOT NULL DEFAULT 3,
    "manuallyAdded" BOOLEAN NOT NULL DEFAULT false,
    "retired" BOOLEAN NOT NULL DEFAULT false,
    "isModified" BOOLEAN NOT NULL DEFAULT false,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "Competency_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "CompetencyStatement" (
    "id" TEXT NOT NULL,
    "competencyId" TEXT NOT NULL,
    "order" INTEGER NOT NULL,
    "text" TEXT NOT NULL,

    CONSTRAINT "CompetencyStatement_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "Role" (
    "id" TEXT NOT NULL,
    "organisationId" TEXT NOT NULL,
    "title" TEXT NOT NULL,
    "department" TEXT,
    "jobLevel" TEXT,
    "type" TEXT,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "Role_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "RoleSkill" (
    "id" TEXT NOT NULL,
    "roleId" TEXT NOT NULL,
    "skillId" TEXT NOT NULL,
    "requiredLevel" INTEGER NOT NULL,
    "isModified" BOOLEAN NOT NULL DEFAULT false,

    CONSTRAINT "RoleSkill_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "RoleCompetency" (
    "id" TEXT NOT NULL,
    "roleId" TEXT NOT NULL,
    "competencyId" TEXT NOT NULL,
    "requiredLevel" INTEGER NOT NULL,

    CONSTRAINT "RoleCompetency_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "FrameworkVersion" (
    "id" TEXT NOT NULL,
    "organisationId" TEXT NOT NULL,
    "version" TEXT NOT NULL,
    "status" TEXT NOT NULL DEFAULT 'draft',
    "note" TEXT,
    "current" BOOLEAN NOT NULL DEFAULT true,
    "lockedByName" TEXT,
    "lockedAt" TIMESTAMP(3),
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "FrameworkVersion_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "FlagQueueItem" (
    "id" TEXT NOT NULL,
    "organisationId" TEXT NOT NULL,
    "item" TEXT NOT NULL,
    "issue" TEXT NOT NULL,
    "kind" TEXT NOT NULL,
    "optionsJson" TEXT NOT NULL,
    "status" TEXT NOT NULL DEFAULT 'open',
    "resolution" TEXT,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "FlagQueueItem_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "Survey" (
    "id" TEXT NOT NULL,
    "organisationId" TEXT NOT NULL,
    "frameworkVersion" TEXT,
    "status" TEXT NOT NULL DEFAULT 'draft',
    "selfEnabled" BOOLEAN NOT NULL DEFAULT true,
    "managerEnabled" BOOLEAN NOT NULL DEFAULT true,
    "opensAt" TIMESTAMP(3),
    "closesAt" TIMESTAMP(3),
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updatedAt" TIMESTAMP(3) NOT NULL,

    CONSTRAINT "Survey_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "SurveyResponse" (
    "id" TEXT NOT NULL,
    "surveyId" TEXT NOT NULL,
    "employeeId" TEXT NOT NULL,
    "raterType" TEXT NOT NULL,
    "status" TEXT NOT NULL DEFAULT 'in_progress',
    "submittedAt" TIMESTAMP(3),
    "updatedAt" TIMESTAMP(3) NOT NULL,

    CONSTRAINT "SurveyResponse_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "Rating" (
    "id" TEXT NOT NULL,
    "responseId" TEXT NOT NULL,
    "itemType" TEXT NOT NULL,
    "itemKey" TEXT NOT NULL,
    "level" INTEGER NOT NULL,

    CONSTRAINT "Rating_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "DevRequest" (
    "id" TEXT NOT NULL,
    "surveyId" TEXT NOT NULL,
    "employeeId" TEXT NOT NULL,
    "what" TEXT NOT NULL,
    "why" TEXT,
    "format" TEXT,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "DevRequest_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "FocusGroup" (
    "id" TEXT NOT NULL,
    "organisationId" TEXT NOT NULL,
    "name" TEXT NOT NULL,
    "facilitatorName" TEXT,
    "location" TEXT,
    "scheduledAt" TIMESTAMP(3),
    "status" TEXT NOT NULL DEFAULT 'scheduled',
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "FocusGroup_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "FGParticipant" (
    "id" TEXT NOT NULL,
    "focusGroupId" TEXT NOT NULL,
    "employeeId" TEXT,
    "name" TEXT NOT NULL,
    "department" TEXT,
    "role" TEXT,

    CONSTRAINT "FGParticipant_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "Observation" (
    "id" TEXT NOT NULL,
    "organisationId" TEXT NOT NULL,
    "focusGroupId" TEXT,
    "linkedItemName" TEXT NOT NULL,
    "linkedItemType" TEXT NOT NULL DEFAULT 'skill',
    "linkedItemKey" TEXT,
    "direction" TEXT NOT NULL DEFAULT 'Gap',
    "rootCause" TEXT NOT NULL DEFAULT 'Skill / knowledge',
    "severity" TEXT NOT NULL DEFAULT 'Medium',
    "note" TEXT NOT NULL,
    "source" TEXT NOT NULL DEFAULT 'manual',
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "Observation_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "Theme" (
    "id" TEXT NOT NULL,
    "organisationId" TEXT NOT NULL,
    "focusGroupId" TEXT,
    "name" TEXT NOT NULL,
    "linkedItemType" TEXT NOT NULL DEFAULT 'skill',
    "linkedItemKey" TEXT,
    "linkedItemName" TEXT NOT NULL,
    "domain" TEXT,
    "direction" TEXT NOT NULL DEFAULT 'Gap',
    "severity" TEXT NOT NULL DEFAULT 'Medium',
    "rootCause" TEXT NOT NULL DEFAULT 'Skill / knowledge',
    "evidenceJson" TEXT,
    "affected" TEXT,
    "surveyFinding" TEXT,
    "surveyRelation" TEXT,
    "status" TEXT NOT NULL DEFAULT 'draft',
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updatedAt" TIMESTAMP(3) NOT NULL,

    CONSTRAINT "Theme_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "TnaReport" (
    "id" TEXT NOT NULL,
    "organisationId" TEXT NOT NULL,
    "status" TEXT NOT NULL DEFAULT 'draft',
    "narrativeJson" TEXT,
    "excludedJson" TEXT,
    "version" TEXT NOT NULL DEFAULT 'v1',
    "approvedByName" TEXT,
    "approvedAt" TIMESTAMP(3),
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updatedAt" TIMESTAMP(3) NOT NULL,

    CONSTRAINT "TnaReport_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "TniProgramme" (
    "id" TEXT NOT NULL,
    "organisationId" TEXT NOT NULL,
    "name" TEXT NOT NULL,
    "itemType" TEXT NOT NULL DEFAULT 'skill',
    "itemKey" TEXT,
    "domain" TEXT,
    "targetLevel" INTEGER NOT NULL DEFAULT 3,
    "criticality" TEXT NOT NULL DEFAULT 'C2',
    "headcount" INTEGER NOT NULL DEFAULT 0,
    "priority" DOUBLE PRECISION NOT NULL DEFAULT 0,
    "audienceJson" TEXT,
    "interventionType" TEXT,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "TniProgramme_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "NonTrainingIntervention" (
    "id" TEXT NOT NULL,
    "organisationId" TEXT NOT NULL,
    "themeId" TEXT,
    "name" TEXT NOT NULL,
    "rootCause" TEXT NOT NULL,
    "surveyRead" TEXT,
    "fgdFinding" TEXT,
    "recommendedAction" TEXT,
    "route" TEXT,
    "evidence" TEXT,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "NonTrainingIntervention_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "LearningPath" (
    "id" TEXT NOT NULL,
    "organisationId" TEXT NOT NULL,
    "employeeId" TEXT NOT NULL,
    "generatedByAI" BOOLEAN NOT NULL DEFAULT true,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updatedAt" TIMESTAMP(3) NOT NULL,

    CONSTRAINT "LearningPath_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "LearningStep" (
    "id" TEXT NOT NULL,
    "pathId" TEXT NOT NULL,
    "order" INTEGER NOT NULL,
    "title" TEXT NOT NULL,
    "itemName" TEXT NOT NULL,
    "currentLevel" INTEGER NOT NULL,
    "targetLevel" INTEGER NOT NULL,
    "intervention" TEXT NOT NULL,
    "quarter" TEXT,
    "prerequisite" BOOLEAN NOT NULL DEFAULT false,
    "status" TEXT NOT NULL DEFAULT 'accept',
    "isModified" BOOLEAN NOT NULL DEFAULT false,

    CONSTRAINT "LearningStep_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "Budget" (
    "id" TEXT NOT NULL,
    "organisationId" TEXT NOT NULL,
    "enabled" BOOLEAN NOT NULL DEFAULT false,
    "totalPot" DOUBLE PRECISION NOT NULL DEFAULT 0,
    "ratesJson" TEXT,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updatedAt" TIMESTAMP(3) NOT NULL,

    CONSTRAINT "Budget_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "CalendarPlan" (
    "id" TEXT NOT NULL,
    "organisationId" TEXT NOT NULL,
    "status" TEXT NOT NULL DEFAULT 'draft',
    "version" TEXT NOT NULL DEFAULT 'v1.0',
    "constraintsDone" BOOLEAN NOT NULL DEFAULT false,
    "blackoutsJson" TEXT,
    "lockedByName" TEXT,
    "lockedAt" TIMESTAMP(3),
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updatedAt" TIMESTAMP(3) NOT NULL,

    CONSTRAINT "CalendarPlan_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "CalendarEvent" (
    "id" TEXT NOT NULL,
    "organisationId" TEXT NOT NULL,
    "calendarPlanId" TEXT NOT NULL,
    "programmeId" TEXT,
    "name" TEXT NOT NULL,
    "cohort" TEXT,
    "department" TEXT,
    "headcount" INTEGER NOT NULL DEFAULT 0,
    "deliveryMode" TEXT NOT NULL DEFAULT 'ILT',
    "startDate" TIMESTAMP(3) NOT NULL,
    "endDate" TIMESTAMP(3) NOT NULL,
    "facilitator" TEXT,
    "location" TEXT,
    "criticality" TEXT NOT NULL DEFAULT 'C2',
    "priority" DOUBLE PRECISION NOT NULL DEFAULT 0,
    "status" TEXT NOT NULL DEFAULT 'Scheduled',
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updatedAt" TIMESTAMP(3) NOT NULL,

    CONSTRAINT "CalendarEvent_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "Job" (
    "id" TEXT NOT NULL,
    "type" TEXT NOT NULL,
    "status" TEXT NOT NULL DEFAULT 'queued',
    "progress" INTEGER NOT NULL DEFAULT 0,
    "inputJson" TEXT,
    "resultJson" TEXT,
    "error" TEXT,
    "startedAt" TIMESTAMP(3),
    "finishedAt" TIMESTAMP(3),
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updatedAt" TIMESTAMP(3) NOT NULL,

    CONSTRAINT "Job_pkey" PRIMARY KEY ("id")
);

-- CreateIndex
CREATE UNIQUE INDEX "User_email_key" ON "User"("email");

-- CreateIndex
CREATE UNIQUE INDEX "User_employeeId_key" ON "User"("employeeId");

-- CreateIndex
CREATE INDEX "User_role_idx" ON "User"("role");

-- CreateIndex
CREATE INDEX "CustomFieldDef_organisationId_idx" ON "CustomFieldDef"("organisationId");

-- CreateIndex
CREATE INDEX "ImportBatch_organisationId_idx" ON "ImportBatch"("organisationId");

-- CreateIndex
CREATE UNIQUE INDEX "ImportBatch_organisationId_source_key" ON "ImportBatch"("organisationId", "source");

-- CreateIndex
CREATE INDEX "JobLevelBand_organisationId_idx" ON "JobLevelBand"("organisationId");

-- CreateIndex
CREATE UNIQUE INDEX "JobLevelBand_organisationId_code_key" ON "JobLevelBand"("organisationId", "code");

-- CreateIndex
CREATE INDEX "Employee_organisationId_department_idx" ON "Employee"("organisationId", "department");

-- CreateIndex
CREATE INDEX "Employee_managerId_idx" ON "Employee"("managerId");

-- CreateIndex
CREATE UNIQUE INDEX "Employee_organisationId_employeeCode_key" ON "Employee"("organisationId", "employeeCode");

-- CreateIndex
CREATE INDEX "ActivityLog_category_idx" ON "ActivityLog"("category");

-- CreateIndex
CREATE INDEX "ActivityLog_createdAt_idx" ON "ActivityLog"("createdAt");

-- CreateIndex
CREATE INDEX "Notification_recipientId_idx" ON "Notification"("recipientId");

-- CreateIndex
CREATE INDEX "Notification_event_idx" ON "Notification"("event");

-- CreateIndex
CREATE INDEX "Domain_organisationId_idx" ON "Domain"("organisationId");

-- CreateIndex
CREATE UNIQUE INDEX "Domain_organisationId_name_key" ON "Domain"("organisationId", "name");

-- CreateIndex
CREATE INDEX "Skill_organisationId_domainId_idx" ON "Skill"("organisationId", "domainId");

-- CreateIndex
CREATE UNIQUE INDEX "Skill_organisationId_name_key" ON "Skill"("organisationId", "name");

-- CreateIndex
CREATE INDEX "Competency_organisationId_idx" ON "Competency"("organisationId");

-- CreateIndex
CREATE UNIQUE INDEX "Competency_organisationId_name_key" ON "Competency"("organisationId", "name");

-- CreateIndex
CREATE INDEX "CompetencyStatement_competencyId_idx" ON "CompetencyStatement"("competencyId");

-- CreateIndex
CREATE INDEX "Role_organisationId_idx" ON "Role"("organisationId");

-- CreateIndex
CREATE UNIQUE INDEX "Role_organisationId_title_key" ON "Role"("organisationId", "title");

-- CreateIndex
CREATE INDEX "RoleSkill_skillId_idx" ON "RoleSkill"("skillId");

-- CreateIndex
CREATE UNIQUE INDEX "RoleSkill_roleId_skillId_key" ON "RoleSkill"("roleId", "skillId");

-- CreateIndex
CREATE INDEX "RoleCompetency_competencyId_idx" ON "RoleCompetency"("competencyId");

-- CreateIndex
CREATE UNIQUE INDEX "RoleCompetency_roleId_competencyId_key" ON "RoleCompetency"("roleId", "competencyId");

-- CreateIndex
CREATE INDEX "FrameworkVersion_organisationId_idx" ON "FrameworkVersion"("organisationId");

-- CreateIndex
CREATE INDEX "FlagQueueItem_organisationId_status_idx" ON "FlagQueueItem"("organisationId", "status");

-- CreateIndex
CREATE INDEX "Survey_organisationId_idx" ON "Survey"("organisationId");

-- CreateIndex
CREATE INDEX "SurveyResponse_surveyId_idx" ON "SurveyResponse"("surveyId");

-- CreateIndex
CREATE UNIQUE INDEX "SurveyResponse_surveyId_employeeId_raterType_key" ON "SurveyResponse"("surveyId", "employeeId", "raterType");

-- CreateIndex
CREATE INDEX "Rating_responseId_idx" ON "Rating"("responseId");

-- CreateIndex
CREATE UNIQUE INDEX "Rating_responseId_itemType_itemKey_key" ON "Rating"("responseId", "itemType", "itemKey");

-- CreateIndex
CREATE INDEX "DevRequest_surveyId_idx" ON "DevRequest"("surveyId");

-- CreateIndex
CREATE INDEX "FocusGroup_organisationId_idx" ON "FocusGroup"("organisationId");

-- CreateIndex
CREATE INDEX "FGParticipant_focusGroupId_idx" ON "FGParticipant"("focusGroupId");

-- CreateIndex
CREATE INDEX "Observation_organisationId_idx" ON "Observation"("organisationId");

-- CreateIndex
CREATE INDEX "Observation_focusGroupId_idx" ON "Observation"("focusGroupId");

-- CreateIndex
CREATE INDEX "Theme_organisationId_idx" ON "Theme"("organisationId");

-- CreateIndex
CREATE UNIQUE INDEX "TnaReport_organisationId_key" ON "TnaReport"("organisationId");

-- CreateIndex
CREATE INDEX "TniProgramme_organisationId_idx" ON "TniProgramme"("organisationId");

-- CreateIndex
CREATE INDEX "NonTrainingIntervention_organisationId_idx" ON "NonTrainingIntervention"("organisationId");

-- CreateIndex
CREATE INDEX "LearningPath_organisationId_idx" ON "LearningPath"("organisationId");

-- CreateIndex
CREATE UNIQUE INDEX "LearningPath_organisationId_employeeId_key" ON "LearningPath"("organisationId", "employeeId");

-- CreateIndex
CREATE INDEX "LearningStep_pathId_idx" ON "LearningStep"("pathId");

-- CreateIndex
CREATE UNIQUE INDEX "Budget_organisationId_key" ON "Budget"("organisationId");

-- CreateIndex
CREATE UNIQUE INDEX "CalendarPlan_organisationId_key" ON "CalendarPlan"("organisationId");

-- CreateIndex
CREATE INDEX "CalendarEvent_calendarPlanId_idx" ON "CalendarEvent"("calendarPlanId");

-- CreateIndex
CREATE INDEX "CalendarEvent_organisationId_idx" ON "CalendarEvent"("organisationId");

-- CreateIndex
CREATE INDEX "Job_type_idx" ON "Job"("type");

-- CreateIndex
CREATE INDEX "Job_status_idx" ON "Job"("status");

-- AddForeignKey
ALTER TABLE "User" ADD CONSTRAINT "User_employeeId_fkey" FOREIGN KEY ("employeeId") REFERENCES "Employee"("id") ON DELETE SET NULL ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "CustomFieldDef" ADD CONSTRAINT "CustomFieldDef_organisationId_fkey" FOREIGN KEY ("organisationId") REFERENCES "Organisation"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "ImportBatch" ADD CONSTRAINT "ImportBatch_organisationId_fkey" FOREIGN KEY ("organisationId") REFERENCES "Organisation"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "JobLevelBand" ADD CONSTRAINT "JobLevelBand_organisationId_fkey" FOREIGN KEY ("organisationId") REFERENCES "Organisation"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "Employee" ADD CONSTRAINT "Employee_organisationId_fkey" FOREIGN KEY ("organisationId") REFERENCES "Organisation"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "Employee" ADD CONSTRAINT "Employee_managerId_fkey" FOREIGN KEY ("managerId") REFERENCES "Employee"("id") ON DELETE SET NULL ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "ActivityLog" ADD CONSTRAINT "ActivityLog_actorId_fkey" FOREIGN KEY ("actorId") REFERENCES "User"("id") ON DELETE SET NULL ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "Notification" ADD CONSTRAINT "Notification_recipientId_fkey" FOREIGN KEY ("recipientId") REFERENCES "User"("id") ON DELETE SET NULL ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "Skill" ADD CONSTRAINT "Skill_domainId_fkey" FOREIGN KEY ("domainId") REFERENCES "Domain"("id") ON DELETE SET NULL ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "CompetencyStatement" ADD CONSTRAINT "CompetencyStatement_competencyId_fkey" FOREIGN KEY ("competencyId") REFERENCES "Competency"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "RoleSkill" ADD CONSTRAINT "RoleSkill_roleId_fkey" FOREIGN KEY ("roleId") REFERENCES "Role"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "RoleSkill" ADD CONSTRAINT "RoleSkill_skillId_fkey" FOREIGN KEY ("skillId") REFERENCES "Skill"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "RoleCompetency" ADD CONSTRAINT "RoleCompetency_roleId_fkey" FOREIGN KEY ("roleId") REFERENCES "Role"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "RoleCompetency" ADD CONSTRAINT "RoleCompetency_competencyId_fkey" FOREIGN KEY ("competencyId") REFERENCES "Competency"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "SurveyResponse" ADD CONSTRAINT "SurveyResponse_surveyId_fkey" FOREIGN KEY ("surveyId") REFERENCES "Survey"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "SurveyResponse" ADD CONSTRAINT "SurveyResponse_employeeId_fkey" FOREIGN KEY ("employeeId") REFERENCES "Employee"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "Rating" ADD CONSTRAINT "Rating_responseId_fkey" FOREIGN KEY ("responseId") REFERENCES "SurveyResponse"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "DevRequest" ADD CONSTRAINT "DevRequest_surveyId_fkey" FOREIGN KEY ("surveyId") REFERENCES "Survey"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "FGParticipant" ADD CONSTRAINT "FGParticipant_focusGroupId_fkey" FOREIGN KEY ("focusGroupId") REFERENCES "FocusGroup"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "Observation" ADD CONSTRAINT "Observation_focusGroupId_fkey" FOREIGN KEY ("focusGroupId") REFERENCES "FocusGroup"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "Theme" ADD CONSTRAINT "Theme_focusGroupId_fkey" FOREIGN KEY ("focusGroupId") REFERENCES "FocusGroup"("id") ON DELETE SET NULL ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "LearningStep" ADD CONSTRAINT "LearningStep_pathId_fkey" FOREIGN KEY ("pathId") REFERENCES "LearningPath"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "CalendarEvent" ADD CONSTRAINT "CalendarEvent_calendarPlanId_fkey" FOREIGN KEY ("calendarPlanId") REFERENCES "CalendarPlan"("id") ON DELETE CASCADE ON UPDATE CASCADE;
