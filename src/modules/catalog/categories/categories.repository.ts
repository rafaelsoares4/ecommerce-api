import { Injectable } from '@nestjs/common';
import { PrismaService } from '../../../shared/database/prisma.service';

export interface CategoryRecord {
  id: string;
  name: string;
  slug: string;
  parentId: string | null;
}

const select = { id: true, name: true, slug: true, parentId: true } as const;

@Injectable()
export class CategoriesRepository {
  constructor(private readonly prisma: PrismaService) {}

  findById(id: string): Promise<CategoryRecord | null> {
    return this.prisma.category.findUnique({ where: { id }, select });
  }

  listAll(): Promise<CategoryRecord[]> {
    return this.prisma.category.findMany({ select, orderBy: { name: 'asc' } });
  }

  create(data: { name: string; slug: string; parentId?: string }): Promise<CategoryRecord> {
    return this.prisma.category.create({ data, select });
  }

  update(id: string, data: { name?: string; slug?: string }): Promise<CategoryRecord> {
    return this.prisma.category.update({ where: { id }, data, select });
  }
}
