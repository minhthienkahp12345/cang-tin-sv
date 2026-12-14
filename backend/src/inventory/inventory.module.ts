import { Module } from '@nestjs/common';
import { TypeOrmModule } from '@nestjs/typeorm';
import { Ingredient } from '../entities/ingredient.entity';
import { InventoryMovement } from '../entities/inventory-movement.entity';
import { Order } from '../entities/order.entity';
import { Product } from '../entities/product.entity';
import { ProductIngredient } from '../entities/product-ingredient.entity';
import { User } from '../entities/user.entity';
import { RolesGuard } from '../auth/guards/roles.guard';
import { InventoryController } from './inventory.controller';
import { InventoryService } from './inventory.service';

@Module({
  imports: [
    TypeOrmModule.forFeature([
      Ingredient,
      InventoryMovement,
      Product,
      ProductIngredient,
      Order,
      User,
    ]),
  ],
  controllers: [InventoryController],
  providers: [InventoryService, RolesGuard],
  exports: [InventoryService],
})
export class InventoryModule {}
