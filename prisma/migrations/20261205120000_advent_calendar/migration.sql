-- Advent təqvimi (lib/adventShared.ts, lib/advent.ts). Yalnız yeni cədvəllər — mövcud data toxunulmur.
CREATE TABLE IF NOT EXISTS "AdventCalendar" (
    "id" TEXT NOT NULL,
    "token" TEXT NOT NULL,
    "status" TEXT NOT NULL DEFAULT 'PENDING_PAYMENT',
    "buyerId" TEXT NOT NULL,
    "recipientName" TEXT NOT NULL,
    "senderName" TEXT NOT NULL,
    "title" TEXT,
    "message" TEXT,
    "startsAt" TIMESTAMP(3),
    "boxCount" INTEGER NOT NULL,
    "subtotalCents" INTEGER NOT NULL,
    "serviceFeeCents" INTEGER NOT NULL,
    "chargedCents" INTEGER NOT NULL,
    "paymentSource" TEXT NOT NULL,
    "paymentTransactionId" TEXT,
    "orderCode" TEXT NOT NULL,
    "paidAt" TIMESTAMP(3),
    "expiresAt" TIMESTAMP(3),
    "recipientId" TEXT,
    "claimedAt" TIMESTAMP(3),
    "psnAccountId" TEXT,
    "completedAt" TIMESTAMP(3),
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updatedAt" TIMESTAMP(3) NOT NULL,
    CONSTRAINT "AdventCalendar_pkey" PRIMARY KEY ("id")
);
CREATE UNIQUE INDEX IF NOT EXISTS "AdventCalendar_token_key" ON "AdventCalendar"("token");
CREATE UNIQUE INDEX IF NOT EXISTS "AdventCalendar_orderCode_key" ON "AdventCalendar"("orderCode");
CREATE INDEX IF NOT EXISTS "AdventCalendar_buyerId_createdAt_idx" ON "AdventCalendar"("buyerId", "createdAt");
CREATE INDEX IF NOT EXISTS "AdventCalendar_recipientId_idx" ON "AdventCalendar"("recipientId");
CREATE INDEX IF NOT EXISTS "AdventCalendar_status_expiresAt_idx" ON "AdventCalendar"("status", "expiresAt");

CREATE TABLE IF NOT EXISTS "AdventBox" (
    "id" TEXT NOT NULL,
    "calendarId" TEXT NOT NULL,
    "position" INTEGER NOT NULL,
    "kind" TEXT NOT NULL,
    "productKind" TEXT,
    "gameId" TEXT,
    "serviceProductId" TEXT,
    "titleSnap" TEXT NOT NULL,
    "imageSnap" TEXT,
    "messageText" TEXT,
    "priceAznCents" INTEGER NOT NULL DEFAULT 0,
    "listAznCents" INTEGER NOT NULL DEFAULT 0,
    "costAznCents" INTEGER NOT NULL DEFAULT 0,
    "priceReason" TEXT,
    "priceLockUntil" TIMESTAMP(3),
    "status" TEXT NOT NULL DEFAULT 'SEALED',
    "pendingAction" TEXT,
    "outcome" TEXT,
    "openedAt" TIMESTAMP(3),
    "securedAt" TIMESTAMP(3),
    "resolvedAt" TIMESTAMP(3),
    "fulfillmentTransactionId" TEXT,
    "balanceTransactionId" TEXT,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updatedAt" TIMESTAMP(3) NOT NULL,
    CONSTRAINT "AdventBox_pkey" PRIMARY KEY ("id")
);
CREATE UNIQUE INDEX IF NOT EXISTS "AdventBox_calendarId_position_key" ON "AdventBox"("calendarId", "position");
CREATE INDEX IF NOT EXISTS "AdventBox_status_priceLockUntil_idx" ON "AdventBox"("status", "priceLockUntil");

DO $$ BEGIN
  ALTER TABLE "AdventBox" ADD CONSTRAINT "AdventBox_calendarId_fkey"
    FOREIGN KEY ("calendarId") REFERENCES "AdventCalendar"("id") ON DELETE CASCADE ON UPDATE CASCADE;
EXCEPTION WHEN duplicate_object THEN NULL;
END $$;
