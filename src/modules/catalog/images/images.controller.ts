import { Body, Controller, Delete, Param, Patch, Post, Put, Query, Req } from '@nestjs/common';
import { RouteConfig } from '@nestjs/platform-fastify';
import type { FastifyRequest } from 'fastify';
import { RequirePermissions } from '../../../shared/auth/require-permissions.decorator';
import { IMAGE_UPLOAD } from '../../../shared/http/http-server';
import { IdParamDto } from '../../../shared/http/params';
import { ProductsService } from '../products/products.service';
import { ReorderImagesDto, UpdateImageDto, UploadImageQueryDto } from './dto/image.dto';
import { readImageUpload } from './image-upload';
import { ImagesService } from './images.service';

/** Fotos de um produto. Toda rota devolve o produto como o admin o vê, com as fotos na ordem. */
@Controller('admin/products/:id/images')
@RequirePermissions('catalog:write')
export class AdminProductImagesController {
  constructor(
    private readonly images: ImagesService,
    private readonly products: ProductsService,
  ) {}

  @Post()
  @RouteConfig(IMAGE_UPLOAD)
  async add(
    @Param() { id }: IdParamDto,
    @Query() { alt, option, value }: UploadImageQueryDto,
    @Req() request: FastifyRequest,
  ) {
    const file = await readImageUpload(request);
    const chosen = option && value ? { name: option, value } : undefined;
    return this.products.getForAdmin(await this.images.add(id, file, { alt, option: chosen }));
  }

  @Put('order')
  async reorder(@Param() { id }: IdParamDto, @Body() { imageIds }: ReorderImagesDto) {
    return this.products.getForAdmin(await this.images.reorder(id, imageIds));
  }
}

@Controller('admin/images')
@RequirePermissions('catalog:write')
export class AdminImagesController {
  constructor(
    private readonly images: ImagesService,
    private readonly products: ProductsService,
  ) {}

  @Patch(':id')
  async update(@Param() { id }: IdParamDto, @Body() body: UpdateImageDto) {
    return this.products.getForAdmin(await this.images.update(id, body));
  }

  @Delete(':id')
  async remove(@Param() { id }: IdParamDto) {
    return this.products.getForAdmin(await this.images.remove(id));
  }
}
