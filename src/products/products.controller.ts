import { Controller, Get, Post, Body, Patch, Param, Delete, Query, UseGuards, Request } from '@nestjs/common';
import { ProductsService } from './products.service';
import { JwtAuthGuard } from '../auth/jwt-auth.guard';
import { TenantGuard } from '../auth/tenant.guard';
import { PermissionsGuard } from '../common/guards/permissions.guard';
import { RequirePermissions } from '../common/decorators/permissions.decorator';
import { CreateProductDto, UpdateProductDto } from './products.dto';

/**
 * The tenant always comes from the authenticated user (req.tenantId).
 * It used to be read from the body/query, which let any signed-in user act on another tenant's products.
 */
@Controller('products')
@UseGuards(JwtAuthGuard, TenantGuard, PermissionsGuard)
export class ProductsController {
  constructor(private readonly productsService: ProductsService) {}

  @Post() @RequirePermissions('quotes:write')
  create(@Request() req: any, @Body() dto: CreateProductDto) {
    return this.productsService.create(req.tenantId, dto);
  }

  @Get() @RequirePermissions('quotes:read')
  findAll(@Request() req: any, @Query('active') active?: string) {
    const isActive = active ? active === 'true' : undefined;
    return this.productsService.findAll(req.tenantId, isActive);
  }

  @Get(':id') @RequirePermissions('quotes:read')
  findOne(@Request() req: any, @Param('id') id: string) {
    return this.productsService.findOne(req.tenantId, id);
  }

  @Patch(':id') @RequirePermissions('quotes:write')
  update(@Request() req: any, @Param('id') id: string, @Body() dto: UpdateProductDto) {
    return this.productsService.update(req.tenantId, id, dto);
  }

  @Delete(':id') @RequirePermissions('quotes:write')
  remove(@Request() req: any, @Param('id') id: string) {
    return this.productsService.remove(req.tenantId, id);
  }
}
