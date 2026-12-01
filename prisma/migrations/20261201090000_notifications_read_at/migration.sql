-- Header 🔔 bildirişləri: oxunmuş anı (lib/notifications). Yalnız nullable sütun.
ALTER TABLE "User" ADD COLUMN IF NOT EXISTS "notificationsReadAt" TIMESTAMP(3);
