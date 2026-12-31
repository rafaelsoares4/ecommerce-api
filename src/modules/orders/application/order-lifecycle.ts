import { Inject, Injectable } from '@nestjs/common';
import { DomainError, NotFoundError } from '../../../shared/errors/application-errors';
import { StockLevels } from '../../inventory/application/stock-levels';
import { StockReservations } from '../../inventory/application/stock-reservations';
import { InsufficientStockError, orderHolder } from '../../inventory/inventory.module';
import {
  acceptsPayment,
  assertTransition,
  PaymentRefusedError,
  refundPending,
  type CancelReason,
} from '../domain/order';
import {
  CLOCK,
  ORDER_REPOSITORY,
  UNIT_OF_WORK,
  type Clock,
  type OrderForChange,
  type OrderRepository,
  type UnitOfWork,
} from './ports';

const EXPIRE_BATCH = 100;

/**
 * Mudanças de status depois do checkout. Cada uma trava a linha do pedido antes de ler o
 * status, então pagamento, cancelamento, envio e vencimento simultâneos passam um de cada vez.
 * Ordem das travas: pedido, depois os saldos (por variante).
 */
@Injectable()
export class OrderLifecycle {
  constructor(
    @Inject(ORDER_REPOSITORY) private readonly orders: OrderRepository,
    @Inject(UNIT_OF_WORK) private readonly uow: UnitOfWork,
    @Inject(CLOCK) private readonly clock: Clock,
    private readonly levels: StockLevels,
    private readonly reservations: StockReservations,
  ) {}

  /**
   * Pagamento confirmado: dá baixa no estoque. Sem rota HTTP: quem chama é o módulo de
   * pagamentos. Repetir a confirmação não tem efeito (webhooks se repetem). Com o prazo
   * vencido, o pedido cancelado ou sem estoque, lança PaymentRefusedError: o módulo de
   * pagamentos deve devolver o dinheiro.
   */
  confirmPayment(id: string): Promise<void> {
    return this.change(id, undefined, async (order) => {
      const now = this.clock.now();
      if (!acceptsPayment(order, now)) return;
      try {
        await this.levels.sell(orderHolder(id), order.items, {
          actorId: order.userId,
          reason: `Pedido ${id}`,
        });
      } catch (error) {
        // Um ajuste deixou o físico abaixo do vendido. O throw desfaz a baixa dos outros itens.
        if (error instanceof InsufficientStockError) throw new PaymentRefusedError(error.message);
        throw error;
      }
      await this.orders.updateStatus(id, {
        from: order.status,
        to: 'PAID',
        actorId: null,
        paidAt: now,
      });
    });
  }

  /** O dinheiro do pedido pago e cancelado voltou ao cliente. Repetir não tem efeito. */
  markRefunded(id: string): Promise<void> {
    return this.change(id, undefined, async (order) => {
      if (order.refundedAt !== null) return;
      if (!refundPending(order)) throw new DomainError('Este pedido não tem reembolso pendente');
      await this.orders.markRefunded(id, this.clock.now());
    });
  }

  /** O próprio cliente cancela até o envio; pedido de outro responde 404. */
  cancelOwn(userId: string, id: string): Promise<void> {
    return this.change(id, userId, (order) => this.cancel(order, 'CUSTOMER', userId));
  }

  cancelByAdmin(actorId: string, id: string): Promise<void> {
    return this.change(id, undefined, (order) => this.cancel(order, 'ADMIN', actorId));
  }

  ship(actorId: string, id: string): Promise<void> {
    return this.advance(id, 'SHIPPED', actorId);
  }

  deliver(actorId: string, id: string): Promise<void> {
    return this.advance(id, 'DELIVERED', actorId);
  }

  /**
   * Cancela os pedidos com o prazo vencido; devolve quantos. Uma transação por pedido: a falha
   * de um não segura os outros, e aparece no fim. Pode rodar em paralelo sem repetir efeito.
   */
  async cancelExpired(): Promise<number> {
    const now = this.clock.now();
    const failures: unknown[] = [];
    let canceled = 0;
    for (const id of await this.orders.findExpired(now, EXPIRE_BATCH)) {
      try {
        await this.change(id, undefined, async (order) => {
          // Entre a busca e a trava, o cliente pode ter pagado ou cancelado.
          if (order.status !== 'PENDING') return;
          await this.cancel(order, 'EXPIRED', null);
          canceled++;
        });
      } catch (error) {
        failures.push(new Error(`Pedido ${id} não cancelado`, { cause: error }));
      }
    }
    if (failures.length > 0) {
      throw new AggregateError(failures, `${failures.length} pedidos vencidos não cancelados`);
    }
    return canceled;
  }

  /** Antes de pagar, solta a reserva; depois, devolve as unidades ao físico. */
  private async cancel(order: OrderForChange, reason: CancelReason, actorId: string | null) {
    assertTransition(order.status, 'CANCELED');
    if (order.status === 'PAID') {
      await this.levels.restock(order.items, {
        actorId: actorId ?? order.userId,
        reason: `Cancelamento do pedido ${order.id}`,
      });
    } else {
      await this.reservations.releaseAll(orderHolder(order.id));
    }
    await this.orders.updateStatus(order.id, {
      from: order.status,
      to: 'CANCELED',
      actorId,
      cancelReason: reason,
    });
  }

  private advance(id: string, to: 'SHIPPED' | 'DELIVERED', actorId: string): Promise<void> {
    return this.change(id, undefined, async (order) => {
      assertTransition(order.status, to);
      await this.orders.updateStatus(id, { from: order.status, to, actorId });
    });
  }

  private change(
    id: string,
    ownerId: string | undefined,
    work: (order: OrderForChange) => Promise<void>,
  ): Promise<void> {
    return this.uow.run(async () => {
      const order = (await this.orders.lock(id, ownerId))
        ? await this.orders.findForChange(id)
        : null;
      if (!order) throw new NotFoundError('Pedido não encontrado');
      await work(order);
    });
  }
}
