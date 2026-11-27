CREATE TYPE "ProductSaleStatus" AS ENUM ('PAID', 'ON_ACCOUNT', 'CANCELLED');

CREATE TABLE "products" (
    "id" SERIAL NOT NULL,
    "gym_id" INTEGER NOT NULL,
    "sku" TEXT,
    "name" TEXT NOT NULL,
    "description" TEXT,
    "price" DECIMAL(10,2) NOT NULL,
    "stock_quantity" INTEGER NOT NULL DEFAULT 0,
    "is_active" BOOLEAN NOT NULL DEFAULT true,
    "created_at" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updated_at" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    CONSTRAINT "products_pkey" PRIMARY KEY ("id"),
    CONSTRAINT "products_price_check" CHECK ("price" > 0),
    CONSTRAINT "products_stock_quantity_check" CHECK ("stock_quantity" >= 0)
);

CREATE TABLE "product_sales" (
    "id" SERIAL NOT NULL,
    "gym_id" INTEGER NOT NULL,
    "member_id" INTEGER,
    "created_by_account_id" INTEGER NOT NULL,
    "total" DECIMAL(10,2) NOT NULL,
    "status" "ProductSaleStatus" NOT NULL DEFAULT 'PAID',
    "payment_method" "PaymentMethod",
    "paid_at" TIMESTAMP(3),
    "due_at" TIMESTAMP(3),
    "receipt_number" TEXT,
    "notes" TEXT,
    "created_at" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updated_at" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    CONSTRAINT "product_sales_pkey" PRIMARY KEY ("id"),
    CONSTRAINT "product_sales_total_check" CHECK ("total" > 0),
    CONSTRAINT "product_sales_status_check" CHECK (
        ("status" = 'PAID' AND "payment_method" IS NOT NULL AND "paid_at" IS NOT NULL)
        OR
        ("status" = 'ON_ACCOUNT' AND "member_id" IS NOT NULL
            AND "payment_method" IS NULL AND "paid_at" IS NULL AND "due_at" IS NOT NULL)
        OR
        "status" = 'CANCELLED'
    )
);

CREATE TABLE "product_sale_items" (
    "id" SERIAL NOT NULL,
    "sale_id" INTEGER NOT NULL,
    "product_id" INTEGER NOT NULL,
    "product_name" TEXT NOT NULL,
    "sku" TEXT,
    "unit_price" DECIMAL(10,2) NOT NULL,
    "quantity" INTEGER NOT NULL,
    "line_total" DECIMAL(10,2) NOT NULL,
    "created_at" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    CONSTRAINT "product_sale_items_pkey" PRIMARY KEY ("id"),
    CONSTRAINT "product_sale_items_price_check" CHECK ("unit_price" > 0),
    CONSTRAINT "product_sale_items_quantity_check" CHECK ("quantity" > 0),
    CONSTRAINT "product_sale_items_line_total_check"
        CHECK ("line_total" = "unit_price" * "quantity")
);

CREATE UNIQUE INDEX "products_gym_id_sku_key"
    ON "products"("gym_id", "sku");
CREATE INDEX "products_gym_id_is_active_name_idx"
    ON "products"("gym_id", "is_active", "name");
CREATE INDEX "product_sales_gym_id_created_at_idx"
    ON "product_sales"("gym_id", "created_at");
CREATE INDEX "product_sales_gym_id_status_due_at_idx"
    ON "product_sales"("gym_id", "status", "due_at");
CREATE INDEX "product_sales_member_id_status_due_at_idx"
    ON "product_sales"("member_id", "status", "due_at");
CREATE INDEX "product_sale_items_sale_id_idx"
    ON "product_sale_items"("sale_id");
CREATE INDEX "product_sale_items_product_id_idx"
    ON "product_sale_items"("product_id");

ALTER TABLE "products"
    ADD CONSTRAINT "products_gym_id_fkey"
    FOREIGN KEY ("gym_id") REFERENCES "gyms"("id")
    ON DELETE RESTRICT ON UPDATE CASCADE;
ALTER TABLE "product_sales"
    ADD CONSTRAINT "product_sales_gym_id_fkey"
    FOREIGN KEY ("gym_id") REFERENCES "gyms"("id")
    ON DELETE RESTRICT ON UPDATE CASCADE;
ALTER TABLE "product_sales"
    ADD CONSTRAINT "product_sales_member_id_fkey"
    FOREIGN KEY ("member_id") REFERENCES "members"("id")
    ON DELETE RESTRICT ON UPDATE CASCADE;
ALTER TABLE "product_sales"
    ADD CONSTRAINT "product_sales_created_by_account_id_fkey"
    FOREIGN KEY ("created_by_account_id") REFERENCES "accounts"("id")
    ON DELETE RESTRICT ON UPDATE CASCADE;
ALTER TABLE "product_sale_items"
    ADD CONSTRAINT "product_sale_items_sale_id_fkey"
    FOREIGN KEY ("sale_id") REFERENCES "product_sales"("id")
    ON DELETE CASCADE ON UPDATE CASCADE;
ALTER TABLE "product_sale_items"
    ADD CONSTRAINT "product_sale_items_product_id_fkey"
    FOREIGN KEY ("product_id") REFERENCES "products"("id")
    ON DELETE RESTRICT ON UPDATE CASCADE;
