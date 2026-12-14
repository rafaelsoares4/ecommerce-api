import { Body, Controller, Get, Param, Patch, Post } from '@nestjs/common';
import { RequirePermissions } from '../../../shared/auth/require-permissions.decorator';
import { CategoriesService } from './categories.service';
import { IdParamDto } from '../../../shared/http/params';
import { CreateCategoryDto, UpdateCategoryDto } from './dto/category.dto';

@Controller('categories')
export class CategoriesController {
  constructor(private readonly categories: CategoriesService) {}

  @Get()
  async list() {
    return { items: await this.categories.tree() };
  }
}

@Controller('admin/categories')
@RequirePermissions('catalog:write')
export class AdminCategoriesController {
  constructor(private readonly categories: CategoriesService) {}

  @Post()
  create(@Body() body: CreateCategoryDto) {
    return this.categories.create(body);
  }

  @Patch(':id')
  update(@Param() { id }: IdParamDto, @Body() body: UpdateCategoryDto) {
    return this.categories.update(id, body);
  }
}
