import { Injectable } from '@nestjs/common';
import { PrismaService } from '../../shared/database/prisma.service';

export interface ShippingRate {
  state: string;
  priceCents: number;
}

@Injectable()
export class ShippingRepository {
  constructor(private readonly prisma: PrismaService) {}

  /** No máximo uma linha por UF (27). */
  list(): Promise<ShippingRate[]> {
    return this.prisma.shippingRate.findMany({
      orderBy: { state: 'asc' },
      take: 27,
      select: { state: true, priceCents: true },
    });
  }

  async findPrice(state: string): Promise<number | null> {
    const rate = await this.prisma.shippingRate.findUnique({
      where: { state },
      select: { priceCents: true },
    });
    return rate?.priceCents ?? null;
  }

  set(state: string, priceCents: number): Promise<ShippingRate> {
    return this.prisma.shippingRate.upsert({
      where: { state },
      create: { state, priceCents },
      update: { priceCents },
      select: { state: true, priceCents: true },
    });
  }

  async remove(state: string): Promise<boolean> {
    const { count } = await this.prisma.shippingRate.deleteMany({ where: { state } });
    return count === 1;
  }
}
