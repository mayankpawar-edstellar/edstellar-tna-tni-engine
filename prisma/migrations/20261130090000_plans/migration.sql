-- Plans: Free trial (instant, stops after Consolidation) and Enterprise (activated after payment).
-- Existing organisations keep full access (default 'enterprise').
ALTER TABLE "Tenant" ADD COLUMN "plan" TEXT NOT NULL DEFAULT 'enterprise';
ALTER TABLE "Tenant" ADD COLUMN "upgradeRequestedAt" TIMESTAMP(3);
ALTER TABLE "Tenant" ADD COLUMN "paidAt" TIMESTAMP(3);
ALTER TABLE "Tenant" ADD COLUMN "paymentRef" TEXT;
