CREATE TYPE "SupportDeliveryStatus" AS ENUM ('PENDING', 'SENT', 'FAILED');

ALTER TABLE "support_messages"
    ADD COLUMN "delivery_status" "SupportDeliveryStatus",
    ADD COLUMN "delivery_error" TEXT,
    ADD COLUMN "sent_at" TIMESTAMP(3);
