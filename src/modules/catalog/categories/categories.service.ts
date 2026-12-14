import { Injectable } from '@nestjs/common';
import {
  ConflictError,
  DomainError,
  NotFoundError,
} from '../../../shared/errors/application-errors';
import { uniqueViolation } from '../../../shared/database/prisma-errors';
import { slugify } from '../slug';
import { CategoriesRepository, CategoryRecord } from './categories.repository';
import type { CreateCategoryDto, UpdateCategoryDto } from './dto/category.dto';

export interface CategoryView extends CategoryRecord {
  children: CategoryRecord[];
}

@Injectable()
export class CategoriesService {
  constructor(private readonly categories: CategoriesRepository) {}

  /** Árvore de dois níveis: categorias raiz, cada uma com as suas subcategorias. */
  async tree(): Promise<CategoryView[]> {
    const all = await this.categories.listAll();
    return all
      .filter((c) => c.parentId === null)
      .map((root) => ({ ...root, children: all.filter((c) => c.parentId === root.id) }));
  }

  async create(input: CreateCategoryDto): Promise<CategoryRecord> {
    if (input.parentId) {
      const parent = await this.categories.findById(input.parentId);
      if (!parent) throw new DomainError('A categoria-pai não existe');
      if (parent.parentId) {
        throw new DomainError('Só há um nível de subcategoria: a categoria-pai precisa ser raiz');
      }
    }
    const slug = input.slug ?? slugify(input.name);
    if (!slug) throw new DomainError('Não foi possível gerar um slug a partir do nome; informe um');

    return this.withSlugConflict(slug, () =>
      this.categories.create({ name: input.name, slug, parentId: input.parentId }),
    );
  }

  async update(id: string, input: UpdateCategoryDto): Promise<CategoryRecord> {
    if (!(await this.categories.findById(id))) throw new NotFoundError('Categoria não encontrada');
    return this.withSlugConflict(input.slug, () => this.categories.update(id, input));
  }

  private async withSlugConflict<T>(slug: string | undefined, write: () => Promise<T>): Promise<T> {
    try {
      return await write();
    } catch (error) {
      if (uniqueViolation(error) !== null) {
        throw new ConflictError(`Já existe uma categoria com o slug "${slug}"`);
      }
      throw error;
    }
  }
}
