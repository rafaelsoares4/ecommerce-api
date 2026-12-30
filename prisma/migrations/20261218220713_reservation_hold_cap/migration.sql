-- Teto da reserva contínua (2 h). Reservas que já existem começam no created_at, ou mais
-- tarde se já foram renovadas além do teto (senão o CHECK abaixo falharia).
ALTER TABLE "stock_reservations" ADD COLUMN "held_since" TIMESTAMPTZ(3);
UPDATE "stock_reservations"
  SET "held_since" = GREATEST("created_at", "expires_at" - interval '2 hours');
ALTER TABLE "stock_reservations" ALTER COLUMN "held_since" SET NOT NULL;

-- Escrito à mão: o banco repete a regra do domínio (MAX_HOLD_MS em domain/stock.ts).
-- Mudar o teto exige uma migração nova junto com a constante.
ALTER TABLE "stock_reservations" ADD CONSTRAINT "stock_reservations_hold_cap_check"
  CHECK ("expires_at" <= "held_since" + interval '2 hours');
