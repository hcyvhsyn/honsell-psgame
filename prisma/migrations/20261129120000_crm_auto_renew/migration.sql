-- Profil → Abunəliklərim: CRM abunəliklərini balansdan avtomatik uzatma (lib/abunelik/autoRenew.ts).
-- Yalnız yeni cədvəl + default-lu sütun — mövcud sətirlər EPOINT olaraq qalır.
ALTER TABLE "CrmRenewalOrder" ADD COLUMN IF NOT EXISTS "paymentSource" TEXT NOT NULL DEFAULT 'EPOINT';

CREATE TABLE IF NOT EXISTS "CrmAutoRenew" (
    "id" TEXT NOT NULL,
    "userId" TEXT NOT NULL,
    "phone" TEXT NOT NULL,
    "ref" TEXT NOT NULL,
    "months" INTEGER NOT NULL,
    "enabled" BOOLEAN NOT NULL DEFAULT true,
    "renewedForEnd" TEXT,
    "lastAttemptAt" TIMESTAMP(3),
    "lastError" TEXT,
    "lastOrderId" TEXT,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updatedAt" TIMESTAMP(3) NOT NULL,
    CONSTRAINT "CrmAutoRenew_pkey" PRIMARY KEY ("id")
);
CREATE UNIQUE INDEX IF NOT EXISTS "CrmAutoRenew_userId_ref_key" ON "CrmAutoRenew"("userId", "ref");
CREATE INDEX IF NOT EXISTS "CrmAutoRenew_enabled_phone_idx" ON "CrmAutoRenew"("enabled", "phone");

DO $$ BEGIN
  ALTER TABLE "CrmAutoRenew" ADD CONSTRAINT "CrmAutoRenew_userId_fkey"
    FOREIGN KEY ("userId") REFERENCES "User"("id") ON DELETE CASCADE ON UPDATE CASCADE;
EXCEPTION WHEN duplicate_object THEN NULL;
END $$;
