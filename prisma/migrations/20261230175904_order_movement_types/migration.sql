-- Baixa de pedido pago (SALE) e devolução ao físico (RETURN). Sozinhos numa migração: o Postgres
-- não deixa usar um valor novo de enum na mesma transação que o criou, e a CHECK vem na seguinte.
ALTER TYPE "StockMovementType" ADD VALUE 'SALE';
ALTER TYPE "StockMovementType" ADD VALUE 'RETURN';
