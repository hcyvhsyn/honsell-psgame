-- CRM "Geri ödənişlər": müştərinin balansına yazılan geri ödəniş (externalRef üzrə bir dəfə).
CREATE TABLE "CrmRefundCredit" (
    "id" TEXT NOT NULL,
    "externalRef" TEXT NOT NULL,
    "userId" TEXT NOT NULL,
    "amountAznCents" INTEGER NOT NULL,
    "status" TEXT NOT NULL DEFAULT 'CREDITED',
    "label" TEXT,
    "creditTransactionId" TEXT,
    "reverseTransactionId" TEXT,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updatedAt" TIMESTAMP(3) NOT NULL,
    "reversedAt" TIMESTAMP(3),

    CONSTRAINT "CrmRefundCredit_pkey" PRIMARY KEY ("id")
);

CREATE UNIQUE INDEX "CrmRefundCredit_externalRef_key" ON "CrmRefundCredit"("externalRef");
CREATE INDEX "CrmRefundCredit_userId_idx" ON "CrmRefundCredit"("userId");

ALTER TABLE "CrmRefundCredit" ADD CONSTRAINT "CrmRefundCredit_userId_fkey" FOREIGN KEY ("userId") REFERENCES "User"("id") ON DELETE CASCADE ON UPDATE CASCADE;
