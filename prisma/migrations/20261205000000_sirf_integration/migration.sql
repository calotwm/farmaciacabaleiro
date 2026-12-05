-- SIRF integration: catalog mapping and imported sales.
-- The local agent only pushes data; this schema keeps the external identifiers so retries are idempotent.

CREATE TYPE "external_sale_status" AS ENUM ('IMPORTED', 'PENDING_STOCK', 'CANCELLED');

CREATE TABLE "external_products" (
    "id" UUID NOT NULL DEFAULT gen_random_uuid(),
    "source" TEXT NOT NULL DEFAULT 'SIRF',
    "external_id" TEXT NOT NULL,
    "product_id" UUID NOT NULL,
    "last_synced_at" TIMESTAMPTZ(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "created_at" TIMESTAMPTZ(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updated_at" TIMESTAMPTZ(3) NOT NULL,

    CONSTRAINT "external_products_pkey" PRIMARY KEY ("id")
);

CREATE TABLE "external_sales" (
    "id" UUID NOT NULL DEFAULT gen_random_uuid(),
    "source" TEXT NOT NULL DEFAULT 'SIRF',
    "external_id" TEXT NOT NULL,
    "status" "external_sale_status" NOT NULL DEFAULT 'PENDING_STOCK',
    "sold_at" TIMESTAMPTZ(3) NOT NULL,
    "document_number" INTEGER,
    "ticket_number" INTEGER,
    "total_amount" DECIMAL(14,2) NOT NULL,
    "insurance_amount" DECIMAL(14,2) NOT NULL DEFAULT 0,
    "patient_amount" DECIMAL(14,2) NOT NULL DEFAULT 0,
    "cancelled_at" TIMESTAMPTZ(3),
    "cancellation_external_id" TEXT,
    "raw" JSONB,
    "created_at" TIMESTAMPTZ(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updated_at" TIMESTAMPTZ(3) NOT NULL,

    CONSTRAINT "external_sales_pkey" PRIMARY KEY ("id")
);

CREATE TABLE "external_sale_items" (
    "id" UUID NOT NULL DEFAULT gen_random_uuid(),
    "sale_id" UUID NOT NULL,
    "external_item_id" TEXT NOT NULL,
    "product_id" UUID NOT NULL,
    "quantity" INTEGER NOT NULL,
    "unit_price" DECIMAL(14,2) NOT NULL,
    "total_amount" DECIMAL(14,2) NOT NULL,
    "created_at" TIMESTAMPTZ(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "external_sale_items_pkey" PRIMARY KEY ("id")
);

CREATE TABLE "external_sale_allocations" (
    "id" UUID NOT NULL DEFAULT gen_random_uuid(),
    "sale_item_id" UUID NOT NULL,
    "lot_id" UUID NOT NULL,
    "quantity" INTEGER NOT NULL,
    "created_at" TIMESTAMPTZ(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "external_sale_allocations_pkey" PRIMARY KEY ("id")
);

CREATE UNIQUE INDEX "external_products_source_external_id_key" ON "external_products"("source", "external_id");
CREATE INDEX "external_products_product_id_idx" ON "external_products"("product_id");

CREATE UNIQUE INDEX "external_sales_source_external_id_key" ON "external_sales"("source", "external_id");
CREATE INDEX "external_sales_sold_at_idx" ON "external_sales"("sold_at");
CREATE INDEX "external_sales_status_idx" ON "external_sales"("status");

CREATE UNIQUE INDEX "external_sale_items_sale_id_external_item_id_key" ON "external_sale_items"("sale_id", "external_item_id");
CREATE INDEX "external_sale_items_product_id_idx" ON "external_sale_items"("product_id");

CREATE UNIQUE INDEX "external_sale_allocations_sale_item_id_lot_id_key" ON "external_sale_allocations"("sale_item_id", "lot_id");
CREATE INDEX "external_sale_allocations_lot_id_idx" ON "external_sale_allocations"("lot_id");

ALTER TABLE "external_products" ADD CONSTRAINT "external_products_product_id_fkey" FOREIGN KEY ("product_id") REFERENCES "products"("id") ON DELETE CASCADE ON UPDATE CASCADE;
ALTER TABLE "external_sale_items" ADD CONSTRAINT "external_sale_items_sale_id_fkey" FOREIGN KEY ("sale_id") REFERENCES "external_sales"("id") ON DELETE CASCADE ON UPDATE CASCADE;
ALTER TABLE "external_sale_items" ADD CONSTRAINT "external_sale_items_product_id_fkey" FOREIGN KEY ("product_id") REFERENCES "products"("id") ON DELETE RESTRICT ON UPDATE CASCADE;
ALTER TABLE "external_sale_allocations" ADD CONSTRAINT "external_sale_allocations_sale_item_id_fkey" FOREIGN KEY ("sale_item_id") REFERENCES "external_sale_items"("id") ON DELETE CASCADE ON UPDATE CASCADE;
ALTER TABLE "external_sale_allocations" ADD CONSTRAINT "external_sale_allocations_lot_id_fkey" FOREIGN KEY ("lot_id") REFERENCES "lots"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

ALTER TABLE "external_sales"
  ADD CONSTRAINT "external_sales_total_amount_non_negative" CHECK ("total_amount" >= 0),
  ADD CONSTRAINT "external_sales_insurance_amount_non_negative" CHECK ("insurance_amount" >= 0),
  ADD CONSTRAINT "external_sales_patient_amount_non_negative" CHECK ("patient_amount" >= 0);

ALTER TABLE "external_sale_items"
  ADD CONSTRAINT "external_sale_items_quantity_positive" CHECK ("quantity" > 0),
  ADD CONSTRAINT "external_sale_items_unit_price_non_negative" CHECK ("unit_price" >= 0),
  ADD CONSTRAINT "external_sale_items_total_amount_non_negative" CHECK ("total_amount" >= 0);

ALTER TABLE "external_sale_allocations"
  ADD CONSTRAINT "external_sale_allocations_quantity_positive" CHECK ("quantity" > 0);
