-- Multi-tenant onboarding (additive). Applied to the platform schema and to every organisation schema.

-- User: password reset, mandatory profile, Edstellar staff shadow account
ALTER TABLE "User" ADD COLUMN "resetToken" TEXT;
ALTER TABLE "User" ADD COLUMN "resetExpires" TIMESTAMP(3);
ALTER TABLE "User" ADD COLUMN "profileCompletedAt" TIMESTAMP(3);
ALTER TABLE "User" ADD COLUMN "isPlatformStaff" BOOLEAN NOT NULL DEFAULT false;
CREATE UNIQUE INDEX "User_resetToken_key" ON "User"("resetToken");

-- Platform registry
CREATE TABLE "Tenant" (
    "id" TEXT NOT NULL,
    "name" TEXT NOT NULL,
    "schemaName" TEXT NOT NULL,
    "status" TEXT NOT NULL DEFAULT 'provisioning',
    "industry" TEXT,
    "superAdminName" TEXT,
    "superAdminEmail" TEXT,
    "detailsJson" TEXT,
    "error" TEXT,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updatedAt" TIMESTAMP(3) NOT NULL,
    "activatedAt" TIMESTAMP(3),
    CONSTRAINT "Tenant_pkey" PRIMARY KEY ("id")
);
CREATE UNIQUE INDEX "Tenant_schemaName_key" ON "Tenant"("schemaName");

CREATE TABLE "PlatformUser" (
    "id" TEXT NOT NULL,
    "email" TEXT NOT NULL,
    "name" TEXT NOT NULL,
    "passwordHash" TEXT,
    "active" BOOLEAN NOT NULL DEFAULT true,
    "resetToken" TEXT,
    "resetExpires" TIMESTAMP(3),
    "lastLoginAt" TIMESTAMP(3),
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updatedAt" TIMESTAMP(3) NOT NULL,
    CONSTRAINT "PlatformUser_pkey" PRIMARY KEY ("id")
);
CREATE UNIQUE INDEX "PlatformUser_email_key" ON "PlatformUser"("email");
CREATE UNIQUE INDEX "PlatformUser_resetToken_key" ON "PlatformUser"("resetToken");

CREATE TABLE "UserDirectory" (
    "email" TEXT NOT NULL,
    "tenantId" TEXT NOT NULL,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    CONSTRAINT "UserDirectory_pkey" PRIMARY KEY ("email")
);
CREATE INDEX "UserDirectory_tenantId_idx" ON "UserDirectory"("tenantId");
