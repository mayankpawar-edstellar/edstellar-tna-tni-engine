-- AlterTable
ALTER TABLE "Rating" ALTER COLUMN "level" SET DATA TYPE DOUBLE PRECISION;

-- CreateTable
CREATE TABLE "RatingCalibration" (
    "id" TEXT NOT NULL,
    "organisationId" TEXT NOT NULL,
    "employeeId" TEXT NOT NULL,
    "employeeName" TEXT NOT NULL,
    "itemType" TEXT NOT NULL,
    "itemKey" TEXT NOT NULL,
    "itemName" TEXT NOT NULL,
    "managerName" TEXT NOT NULL,
    "action" TEXT NOT NULL,
    "originalLevel" DOUBLE PRECISION NOT NULL,
    "calibratedLevel" DOUBLE PRECISION,
    "reason" TEXT,
    "byUserId" TEXT,
    "byName" TEXT NOT NULL,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "RatingCalibration_pkey" PRIMARY KEY ("id")
);

-- CreateIndex
CREATE INDEX "RatingCalibration_organisationId_idx" ON "RatingCalibration"("organisationId");

-- CreateIndex
CREATE INDEX "RatingCalibration_employeeId_idx" ON "RatingCalibration"("employeeId");

-- CreateIndex
CREATE UNIQUE INDEX "RatingCalibration_organisationId_employeeId_itemType_itemKe_key" ON "RatingCalibration"("organisationId", "employeeId", "itemType", "itemKey");
