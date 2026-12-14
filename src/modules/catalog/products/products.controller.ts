import { Body, Controller, Get, HttpCode, Param, Patch, Post, Query } from '@nestjs/common';
import { RequirePermissions } from '../../../shared/auth/require-permissions.decorator';
import { IdParamDto } from '../categories/dto/category.dto';
import {
  AddVariantDto,
  AdminListProductsQueryDto,
  CreateProductDto,
  ListProductsQueryDto,
  SlugParamDto,
  UpdateProductDto,
  UpdateVariantDto,
} from './dto/product.dto';
import { ProductsService } from './products.service';

/** Vitrine: público, só produtos publicados e variantes ativas. */
@Controller('products')
export class ProductsController {
  constructor(private readonly products: ProductsService) {}

  @Get()
  list(@Query() query: ListProductsQueryDto) {
    return this.products.listForStorefront(query);
  }

  @Get(':slug')
  get(@Param() { slug }: SlugParamDto) {
    return this.products.getForStorefront(slug);
  }
}

@Controller('admin/products')
@RequirePermissions('catalog:write')
export class AdminProductsController {
  constructor(private readonly products: ProductsService) {}

  @Get()
  list(@Query() query: AdminListProductsQueryDto) {
    return this.products.listForAdmin(query);
  }

  @Get(':id')
  get(@Param() { id }: IdParamDto) {
    return this.products.getForAdmin(id);
  }

  @Post()
  create(@Body() body: CreateProductDto) {
    return this.products.create(body);
  }

  @Patch(':id')
  update(@Param() { id }: IdParamDto, @Body() body: UpdateProductDto) {
    return this.products.update(id, body);
  }

  @Post(':id/publish')
  @HttpCode(200)
  publish(@Param() { id }: IdParamDto) {
    return this.products.transition(id, 'publish');
  }

  @Post(':id/unpublish')
  @HttpCode(200)
  unpublish(@Param() { id }: IdParamDto) {
    return this.products.transition(id, 'unpublish');
  }

  @Post(':id/archive')
  @HttpCode(200)
  archive(@Param() { id }: IdParamDto) {
    return this.products.transition(id, 'archive');
  }

  @Post(':id/restore')
  @HttpCode(200)
  restore(@Param() { id }: IdParamDto) {
    return this.products.transition(id, 'restore');
  }

  @Post(':id/variants')
  addVariant(@Param() { id }: IdParamDto, @Body() body: AddVariantDto) {
    return this.products.addVariant(id, body);
  }
}

@Controller('admin/variants')
@RequirePermissions('catalog:write')
export class AdminVariantsController {
  constructor(private readonly products: ProductsService) {}

  @Patch(':id')
  update(@Param() { id }: IdParamDto, @Body() body: UpdateVariantDto) {
    return this.products.updateVariant(id, body);
  }

  @Post(':id/archive')
  @HttpCode(200)
  archive(@Param() { id }: IdParamDto) {
    return this.products.archiveVariant(id);
  }

  @Post(':id/restore')
  @HttpCode(200)
  restore(@Param() { id }: IdParamDto) {
    return this.products.restoreVariant(id);
  }
}
