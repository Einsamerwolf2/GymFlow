CREATE INDEX "memberships_status_start_date_end_date_idx"
    ON "memberships"("status", "start_date", "end_date");
CREATE INDEX "payments_paid_at_status_idx"
    ON "payments"("paid_at", "status");
