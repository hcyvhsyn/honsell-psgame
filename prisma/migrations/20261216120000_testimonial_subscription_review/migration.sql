-- Profil → Abunəliklərim-dən yazılan rəy: müəllif + abunəlik ref-i (bir abunəliyə bir rəy).
ALTER TABLE "Testimonial" ADD COLUMN "userId" TEXT;
ALTER TABLE "Testimonial" ADD COLUMN "subscriptionRef" TEXT;
ALTER TABLE "Testimonial" ADD COLUMN "updatedAt" TIMESTAMP(3);

CREATE UNIQUE INDEX "Testimonial_userId_subscriptionRef_key" ON "Testimonial"("userId", "subscriptionRef");

ALTER TABLE "Testimonial" ADD CONSTRAINT "Testimonial_userId_fkey" FOREIGN KEY ("userId") REFERENCES "User"("id") ON DELETE SET NULL ON UPDATE CASCADE;
