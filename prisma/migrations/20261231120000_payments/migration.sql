-- CreateEnum
CREATE TYPE "PaymentStatus" AS ENUM ('PENDING', 'PAID', 'EXPIRED', 'REFUND_PENDING', 'REFUNDED', 'UNDER_REVIEW');

-- CreateEnum
CREATE TYPE "RefundReason" AS ENUM ('ORDER_CANCELED', 'PAYMENT_REFUSED');

-- AlterTable
ALTER TABLE "orders" ADD COLUMN     "refunded_at" TIMESTAMPTZ(3);

-- CreateTable
CREATE TABLE "payments" (
    "id" UUID NOT NULL,
    "order_id" UUID NOT NULL,
    "status" "PaymentStatus" NOT NULL DEFAULT 'PENDING',
    "amount_cents" BIGINT NOT NULL,
    "gateway_charge_id" TEXT,
    "pix_code" TEXT,
    "expires_at" TIMESTAMPTZ(3) NOT NULL,
    "paid_at" TIMESTAMPTZ(3),
    "refund_reason" "RefundReason",
    "refunded_at" TIMESTAMPTZ(3),
    "next_check_at" TIMESTAMPTZ(3),
    "attempts" INTEGER NOT NULL DEFAULT 0,
    "created_at" TIMESTAMPTZ(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updated_at" TIMESTAMPTZ(3) NOT NULL,

    CONSTRAINT "payments_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "payment_events" (
    "id" TEXT NOT NULL,
    "type" TEXT NOT NULL,
    "gateway_charge_id" TEXT NOT NULL,
    "payment_id" UUID,
    "received_at" TIMESTAMPTZ(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "payment_events_pkey" PRIMARY KEY ("id")
);

-- CreateIndex
CREATE UNIQUE INDEX "payments_order_id_key" ON "payments"("order_id");

-- CreateIndex
CREATE UNIQUE INDEX "payments_gateway_charge_id_key" ON "payments"("gateway_charge_id");

-- CreateIndex
CREATE INDEX "payments_next_check_at_idx" ON "payments"("next_check_at");

-- CreateIndex
CREATE INDEX "payments_status_id_idx" ON "payments"("status", "id");

-- CreateIndex
CREATE INDEX "payment_events_payment_id_idx" ON "payment_events"("payment_id");

-- AddForeignKey
ALTER TABLE "payments" ADD CONSTRAINT "payments_order_id_fkey" FOREIGN KEY ("order_id") REFERENCES "orders"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "payment_events" ADD CONSTRAINT "payment_events_payment_id_fkey" FOREIGN KEY ("payment_id") REFERENCES "payments"("id") ON DELETE RESTRICT ON UPDATE CASCADE;


-- ---- Escrito à mão ---------------------------------------------------------------------------

-- Só se devolve o dinheiro de pedido cancelado que tinha sido pago.
ALTER TABLE "orders" ADD CONSTRAINT "orders_refunded_at_check"
  CHECK ("refunded_at" IS NULL OR ("status" = 'CANCELED' AND "paid_at" IS NOT NULL));

ALTER TABLE "payments" ADD CONSTRAINT "payments_amount_cents_check" CHECK ("amount_cents" > 0);
ALTER TABLE "payments" ADD CONSTRAINT "payments_attempts_check" CHECK ("attempts" >= 0);
-- Em análise pode ter data de pagamento ou não; nos outros, ela diz se o dinheiro chegou.
ALTER TABLE "payments" ADD CONSTRAINT "payments_paid_at_check" CHECK (
  CASE "status"
    WHEN 'PENDING' THEN "paid_at" IS NULL
    WHEN 'EXPIRED' THEN "paid_at" IS NULL
    WHEN 'UNDER_REVIEW' THEN TRUE
    ELSE "paid_at" IS NOT NULL
  END
);
ALTER TABLE "payments" ADD CONSTRAINT "payments_refund_reason_check"
  CHECK (("status" IN ('REFUND_PENDING', 'REFUNDED')) = ("refund_reason" IS NOT NULL));
ALTER TABLE "payments" ADD CONSTRAINT "payments_refunded_at_check"
  CHECK (("status" = 'REFUNDED') = ("refunded_at" IS NOT NULL));

-- O job procura os reembolsos a abrir a cada 5 s: o índice guarda só os pendentes, não o histórico.
CREATE INDEX "orders_refund_pending_idx" ON "orders" ("id")
  WHERE "status" = 'CANCELED' AND "paid_at" IS NOT NULL AND "refunded_at" IS NULL;
