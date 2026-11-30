-- Profil → Abunəliklərim: yadda saxlanmış kartla avtomatik uzatma (lib/savedCards/, lib/abunelik/cardCharge.ts).
-- Yalnız yeni cədvəl + nullable / default-lu sütunlar — mövcud avtomatik uzatmalar WALLET olaraq qalır.
CREATE TABLE IF NOT EXISTS "SavedCard" (
    "id" TEXT NOT NULL,
    "userId" TEXT NOT NULL,
    "epointCardId" TEXT,
    "status" TEXT NOT NULL DEFAULT 'PENDING',
    "mask" TEXT,
    "cardName" TEXT,
    "recurExp" TIMESTAMP(3),
    "consentVersion" TEXT NOT NULL,
    "consentAt" TIMESTAMP(3) NOT NULL,
    "consentIp" TEXT,
    "consentUserAgent" TEXT,
    "lastUsedAt" TIMESTAMP(3),
    "lastError" TEXT,
    "removedAt" TIMESTAMP(3),
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updatedAt" TIMESTAMP(3) NOT NULL,
    CONSTRAINT "SavedCard_pkey" PRIMARY KEY ("id")
);
CREATE UNIQUE INDEX IF NOT EXISTS "SavedCard_epointCardId_key" ON "SavedCard"("epointCardId");
CREATE INDEX IF NOT EXISTS "SavedCard_userId_status_idx" ON "SavedCard"("userId", "status");

DO $$ BEGIN
  ALTER TABLE "SavedCard" ADD CONSTRAINT "SavedCard_userId_fkey"
    FOREIGN KEY ("userId") REFERENCES "User"("id") ON DELETE CASCADE ON UPDATE CASCADE;
EXCEPTION WHEN duplicate_object THEN NULL;
END $$;

ALTER TABLE "CrmAutoRenew" ADD COLUMN IF NOT EXISTS "fundingSource" TEXT NOT NULL DEFAULT 'WALLET';
ALTER TABLE "CrmAutoRenew" ADD COLUMN IF NOT EXISTS "savedCardId" TEXT;
ALTER TABLE "CrmAutoRenew" ADD COLUMN IF NOT EXISTS "approvedChargeCents" INTEGER;
ALTER TABLE "CrmAutoRenew" ADD COLUMN IF NOT EXISTS "consentAt" TIMESTAMP(3);
ALTER TABLE "CrmAutoRenew" ADD COLUMN IF NOT EXISTS "consentVersion" TEXT;
ALTER TABLE "CrmAutoRenew" ADD COLUMN IF NOT EXISTS "consentIp" TEXT;
ALTER TABLE "CrmAutoRenew" ADD COLUMN IF NOT EXISTS "noticeForEnd" TEXT;
ALTER TABLE "CrmAutoRenew" ADD COLUMN IF NOT EXISTS "noticeSentAt" TIMESTAMP(3);
ALTER TABLE "CrmAutoRenew" ADD COLUMN IF NOT EXISTS "alertKey" TEXT;
ALTER TABLE "CrmAutoRenew" ADD COLUMN IF NOT EXISTS "lastPaymentId" TEXT;

DO $$ BEGIN
  ALTER TABLE "CrmAutoRenew" ADD CONSTRAINT "CrmAutoRenew_savedCardId_fkey"
    FOREIGN KEY ("savedCardId") REFERENCES "SavedCard"("id") ON DELETE SET NULL ON UPDATE CASCADE;
EXCEPTION WHEN duplicate_object THEN NULL;
END $$;

-- Admin açarları (env yox): kartla avtomatik uzatma açıq/sönülü + Epoint ödəniş rejimi.
ALTER TABLE "Settings" ADD COLUMN IF NOT EXISTS "savedCardsEnabled" BOOLEAN NOT NULL DEFAULT false;
ALTER TABLE "Settings" ADD COLUMN IF NOT EXISTS "savedCardsRecurring" BOOLEAN NOT NULL DEFAULT true;
