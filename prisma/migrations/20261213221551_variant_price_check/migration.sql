-- Regra que o schema do Prisma não expressa: preço nunca negativo, garantido também pelo banco.
ALTER TABLE "product_variants" ADD CONSTRAINT "product_variants_price_cents_check" CHECK ("price_cents" >= 0);
