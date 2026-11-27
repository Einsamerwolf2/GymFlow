ALTER TABLE "accounts"
    ADD COLUMN "pin_fingerprint" TEXT,
    ADD COLUMN "must_change_credential" BOOLEAN NOT NULL DEFAULT false,
    ADD COLUMN "credential_change_expires_at" TIMESTAMP(3);

CREATE UNIQUE INDEX "accounts_pin_fingerprint_key"
    ON "accounts"("pin_fingerprint");

ALTER TABLE "accounts"
    ADD CONSTRAINT "accounts_pin_fingerprint_check"
    CHECK ("pin_fingerprint" IS NULL OR "pin_hash" IS NOT NULL);

ALTER TABLE "accounts"
    ADD CONSTRAINT "accounts_credential_change_expiry_check"
    CHECK (
        "must_change_credential" = false
        OR "credential_change_expires_at" IS NOT NULL
    );
