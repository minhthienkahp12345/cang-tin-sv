import {
  Body,
  Controller,
  Get,
  Param,
  ParseIntPipe,
  Post,
  Put,
  Query,
  Req,
  StreamableFile,
  UseGuards,
} from '@nestjs/common';
import type { Request } from 'express';
import { JwtAuthGuard } from '../auth/guards/jwt-auth.guard';
import { Roles } from '../auth/decorators/roles.decorator';
import { RolesGuard } from '../auth/guards/roles.guard';
import { JwtPayload } from '../auth/strategies/jwt.strategy';
import { UserRole } from '../entities/user.entity';
import { CreateIngredientDto } from './dto/create-ingredient.dto';
import { CreateStockMovementDto } from './dto/create-stock-movement.dto';
import { InventoryMovementQueryDto } from './dto/inventory-movement-query.dto';
import { UpdateIngredientDto } from './dto/update-ingredient.dto';
import { UpdateProductRecipeDto } from './dto/update-product-recipe.dto';
import { InventoryService } from './inventory.service';

type AuthenticatedRequest = Request & { user: JwtPayload };

@Controller('inventory')
@UseGuards(JwtAuthGuard, RolesGuard)
@Roles(UserRole.ADMIN)
export class InventoryController {
  constructor(private readonly inventoryService: InventoryService) {}

  @Get('export')
  async exportWorkbook(): Promise<StreamableFile> {
    const workbook = await this.inventoryService.exportWorkbook();
    return new StreamableFile(workbook, {
      type: 'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet',
      disposition: `attachment; filename="inventory-${new Date().toISOString().slice(0, 10)}.xlsx"`,
    });
  }

  @Get('ingredients')
  findIngredients() {
    return this.inventoryService.findIngredients();
  }

  @Post('ingredients')
  createIngredient(@Body() dto: CreateIngredientDto) {
    return this.inventoryService.createIngredient(dto);
  }

  @Put('ingredients/:id')
  updateIngredient(
    @Param('id', ParseIntPipe) id: number,
    @Body() dto: UpdateIngredientDto,
  ) {
    return this.inventoryService.updateIngredient(id, dto);
  }

  @Post('ingredients/:id/movements')
  createStockMovement(
    @Param('id', ParseIntPipe) id: number,
    @Body() dto: CreateStockMovementDto,
    @Req() request: AuthenticatedRequest,
  ) {
    return this.inventoryService.createStockMovement(id, dto, request.user.id);
  }

  @Get('movements')
  findMovements(@Query() query: InventoryMovementQueryDto) {
    return this.inventoryService.findMovements(query);
  }

  @Get('products/:productId/recipe')
  findProductRecipe(@Param('productId', ParseIntPipe) productId: number) {
    return this.inventoryService.findProductRecipe(productId);
  }

  @Put('products/:productId/recipe')
  updateProductRecipe(
    @Param('productId', ParseIntPipe) productId: number,
    @Body() dto: UpdateProductRecipeDto,
  ) {
    return this.inventoryService.updateProductRecipe(productId, dto);
  }
}
