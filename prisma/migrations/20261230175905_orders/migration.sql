-- CreateEnum
CREATE TYPE "OrderStatus" AS ENUM ('PENDING', 'PAID', 'SHIPPED', 'DELIVERED', 'CANCELED');

-- CreateEnum
CREATE TYPE "OrderCancelReason" AS ENUM ('CUSTOMER', 'ADMIN', 'EXPIRED');

-- CreateTable
CREATE TABLE "shipping_rates" (
    "state" CHAR(2) NOT NULL,
    "price_cents" INTEGER NOT NULL,
    "created_at" TIMESTAMPTZ(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updated_at" TIMESTAMPTZ(3) NOT NULL,

    CONSTRAINT "shipping_rates_pkey" PRIMARY KEY ("state")
);

-- CreateTable
CREATE TABLE "orders" (
    "id" UUID NOT NULL,
    "user_id" UUID NOT NULL,
    "status" "OrderStatus" NOT NULL DEFAULT 'PENDING',
    "subtotal_cents" BIGINT NOT NULL,
    "shipping_cents" BIGINT NOT NULL,
    "total_cents" BIGINT NOT NULL,
    "recipient" TEXT NOT NULL,
    "zip_code" TEXT NOT NULL,
    "street" TEXT NOT NULL,
    "number" TEXT NOT NULL,
    "complement" TEXT,
    "district" TEXT NOT NULL,
    "city" TEXT NOT NULL,
    "state" CHAR(2) NOT NULL,
    "expires_at" TIMESTAMPTZ(3) NOT NULL,
    "paid_at" TIMESTAMPTZ(3),
    "cancel_reason" "OrderCancelReason",
    "idempotency_key" TEXT NOT NULL,
    "request_hash" TEXT NOT NULL,
    "created_at" TIMESTAMPTZ(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updated_at" TIMESTAMPTZ(3) NOT NULL,

    CONSTRAINT "orders_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "order_items" (
    "order_id" UUID NOT NULL,
    "variant_id" UUID NOT NULL,
    "sku" TEXT NOT NULL,
    "product_name" TEXT NOT NULL,
    "selection" JSONB NOT NULL,
    "unit_price_cents" INTEGER NOT NULL,
    "quantity" INTEGER NOT NULL,

    CONSTRAINT "order_items_pkey" PRIMARY KEY ("order_id","variant_id")
);

-- CreateTable
CREATE TABLE "order_status_changes" (
    "id" UUID NOT NULL,
    "order_id" UUID NOT NULL,
    "from_status" "OrderStatus",
    "to_status" "OrderStatus" NOT NULL,
    "actor_id" UUID,
    "created_at" TIMESTAMPTZ(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "order_status_changes_pkey" PRIMARY KEY ("id")
);

-- CreateIndex
CREATE INDEX "orders_user_id_id_idx" ON "orders"("user_id", "id");

-- CreateIndex
CREATE INDEX "orders_status_id_idx" ON "orders"("status", "id");

-- CreateIndex
CREATE INDEX "orders_status_expires_at_idx" ON "orders"("status", "expires_at");

-- CreateIndex
CREATE UNIQUE INDEX "orders_user_id_idempotency_key_key" ON "orders"("user_id", "idempotency_key");

-- CreateIndex
CREATE INDEX "order_items_variant_id_idx" ON "order_items"("variant_id");

-- CreateIndex
CREATE INDEX "order_status_changes_order_id_id_idx" ON "order_status_changes"("order_id", "id");

-- AddForeignKey
ALTER TABLE "orders" ADD CONSTRAINT "orders_user_id_fkey" FOREIGN KEY ("user_id") REFERENCES "users"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "order_items" ADD CONSTRAINT "order_items_order_id_fkey" FOREIGN KEY ("order_id") REFERENCES "orders"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "order_items" ADD CONSTRAINT "order_items_variant_id_fkey" FOREIGN KEY ("variant_id") REFERENCES "product_variants"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "order_status_changes" ADD CONSTRAINT "order_status_changes_order_id_fkey" FOREIGN KEY ("order_id") REFERENCES "orders"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "order_status_changes" ADD CONSTRAINT "order_status_changes_actor_id_fkey" FOREIGN KEY ("actor_id") REFERENCES "users"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- ---- Escrito à mão ---------------------------------------------------------------------------

-- Sinal do movimento por tipo: entrada e devolução somam, venda subtrai, ajuste nunca é zero.
ALTER TABLE "stock_movements" DROP CONSTRAINT "stock_movements_delta_check";
ALTER TABLE "stock_movements" ADD CONSTRAINT "stock_movements_delta_check" CHECK (
  CASE "type"
    WHEN 'RECEIPT' THEN "delta" > 0
    WHEN 'RETURN' THEN "delta" > 0
    WHEN 'SALE' THEN "delta" < 0
    ELSE "delta" <> 0
  END
);

ALTER TABLE "shipping_rates" ADD CONSTRAINT "shipping_rates_state_check" CHECK ("state" ~ '^[A-Z]{2}$');
ALTER TABLE "shipping_rates" ADD CONSTRAINT "shipping_rates_price_cents_check" CHECK ("price_cents" >= 0);

ALTER TABLE "orders" ADD CONSTRAINT "orders_amounts_check" CHECK (
  "subtotal_cents" >= 0 AND "shipping_cents" >= 0
  AND "total_cents" = "subtotal_cents" + "shipping_cents"
);
-- Pago, enviado ou entregue tem data de pagamento; aguardando pagamento não tem. Cancelado pode
-- ter (reembolso pendente) ou não.
ALTER TABLE "orders" ADD CONSTRAINT "orders_paid_at_check" CHECK (
  CASE "status"
    WHEN 'PENDING' THEN "paid_at" IS NULL
    WHEN 'CANCELED' THEN TRUE
    ELSE "paid_at" IS NOT NULL
  END
);
ALTER TABLE "orders" ADD CONSTRAINT "orders_cancel_reason_check"
  CHECK (("status" = 'CANCELED') = ("cancel_reason" IS NOT NULL));

ALTER TABLE "order_items" ADD CONSTRAINT "order_items_quantity_check" CHECK ("quantity" > 0);
ALTER TABLE "order_items" ADD CONSTRAINT "order_items_unit_price_cents_check" CHECK ("unit_price_cents" >= 0);

-- Histórico de status só de inclusão, como o do estoque.
CREATE FUNCTION order_status_changes_append_only() RETURNS trigger LANGUAGE plpgsql AS $$
BEGIN
  RAISE EXCEPTION 'order_status_changes é só de inclusão';
END;
$$;
CREATE TRIGGER order_status_changes_append_only
  BEFORE UPDATE OR DELETE ON "order_status_changes"
  FOR EACH STATEMENT EXECUTE FUNCTION order_status_changes_append_only();
