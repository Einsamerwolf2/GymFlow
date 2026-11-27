CREATE UNIQUE INDEX "accounts_single_super_admin_key"
    ON "accounts"("role")
    WHERE "role" = 'SUPER_ADMIN';
