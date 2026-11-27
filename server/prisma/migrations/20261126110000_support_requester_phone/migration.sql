ALTER TABLE "support_requests" ADD COLUMN "requester_phone" TEXT;
ALTER TABLE "support_requests"
    ADD CONSTRAINT "support_requests_requester_phone_check"
    CHECK ("requester_phone" IS NULL OR "requester_phone" ~ '^\+[0-9]{9,15}$');
