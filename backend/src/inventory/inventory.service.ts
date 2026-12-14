import {
  BadRequestException,
  ConflictException,
  Injectable,
  NotFoundException,
} from '@nestjs/common';
import { InjectDataSource } from '@nestjs/typeorm';
import ExcelJS from 'exceljs';
import { DataSource, EntityManager, In } from 'typeorm';
import { Ingredient } from '../entities/ingredient.entity';
import {
  InventoryMovement,
  InventoryMovementType,
} from '../entities/inventory-movement.entity';
import { Product } from '../entities/product.entity';
import { ProductIngredient } from '../entities/product-ingredient.entity';
import { CreateIngredientDto } from './dto/create-ingredient.dto';
import { CreateStockMovementDto } from './dto/create-stock-movement.dto';
import { InventoryMovementQueryDto } from './dto/inventory-movement-query.dto';
import { UpdateIngredientDto } from './dto/update-ingredient.dto';
import { UpdateProductRecipeDto } from './dto/update-product-recipe.dto';
import { fromMilliUnits, toMilliUnits } from './inventory-quantity';

type OrderedProduct = { productId: number; quantity: number };

@Injectable()
export class InventoryService {
  constructor(@InjectDataSource() private readonly dataSource: DataSource) {}

  findIngredients(): Promise<Ingredient[]> {
    return this.dataSource.getRepository(Ingredient).find({
      order: { name: 'ASC' },
    });
  }

  async createIngredient(dto: CreateIngredientDto): Promise<Ingredient> {
    const repository = this.dataSource.getRepository(Ingredient);
    const name = dto.name.trim();
    const unit = dto.unit.trim();
    if (!name || !unit) {
      throw new BadRequestException(
        'Tên nguyên liệu và đơn vị không được để trống',
      );
    }
    const existing = await repository.findOne({ where: { name } });
    if (existing) throw new ConflictException('Tên nguyên liệu đã tồn tại');

    return repository.save(
      repository.create({
        name,
        unit,
        stockQuantity: '0.000',
        lowStockThreshold: fromMilliUnits(
          toMilliUnits(dto.low_stock_threshold ?? 0),
        ),
      }),
    );
  }

  async updateIngredient(
    id: number,
    dto: UpdateIngredientDto,
  ): Promise<Ingredient> {
    const repository = this.dataSource.getRepository(Ingredient);
    const ingredient = await repository.findOne({ where: { id } });
    if (!ingredient) {
      throw new NotFoundException(`Không tìm thấy nguyên liệu với id ${id}`);
    }

    if (dto.name !== undefined) {
      const name = dto.name.trim();
      if (!name) {
        throw new BadRequestException('Tên nguyên liệu không được để trống');
      }
      const duplicate = await repository.findOne({ where: { name } });
      if (duplicate && duplicate.id !== id) {
        throw new ConflictException('Tên nguyên liệu đã tồn tại');
      }
      ingredient.name = name;
    }
    if (dto.unit !== undefined) {
      const unit = dto.unit.trim();
      if (!unit) {
        throw new BadRequestException('Đơn vị không được để trống');
      }
      ingredient.unit = unit;
    }
    if (dto.low_stock_threshold !== undefined) {
      ingredient.lowStockThreshold = fromMilliUnits(
        toMilliUnits(dto.low_stock_threshold),
      );
    }
    return repository.save(ingredient);
  }

  async createStockMovement(
    ingredientId: number,
    dto: CreateStockMovementDto,
    createdById: number,
  ): Promise<InventoryMovement> {
    return this.dataSource.transaction(async (manager) => {
      const ingredient = await this.lockIngredients(manager, [
        ingredientId,
      ]).then((ingredients) => ingredients[0]);
      if (!ingredient) {
        throw new NotFoundException(
          `Không tìm thấy nguyên liệu với id ${ingredientId}`,
        );
      }

      const stock = toMilliUnits(ingredient.stockQuantity);
      const quantity = toMilliUnits(dto.quantity);
      const incoming = dto.type === InventoryMovementType.IN;
      if (!incoming && quantity > stock) {
        throw new BadRequestException(
          `Tồn kho ${ingredient.name} không đủ để xuất`,
        );
      }

      ingredient.stockQuantity = fromMilliUnits(
        stock + (incoming ? quantity : -quantity),
      );
      await manager.getRepository(Ingredient).save(ingredient);

      const movementRepository = manager.getRepository(InventoryMovement);
      return movementRepository.save(
        movementRepository.create({
          ingredientId,
          movementType: dto.type,
          quantity: fromMilliUnits(quantity),
          note: dto.note?.trim() || null,
          orderId: null,
          createdById,
        }),
      );
    });
  }

  async findMovements(
    query: InventoryMovementQueryDto,
  ): Promise<InventoryMovement[]> {
    return this.dataSource.getRepository(InventoryMovement).find({
      relations: { ingredient: true, order: true, createdBy: true },
      order: { createdAt: 'DESC', id: 'DESC' },
      take: query.limit,
    });
  }

  async findProductRecipe(productId: number): Promise<ProductIngredient[]> {
    await this.ensureProduct(productId);
    return this.dataSource.getRepository(ProductIngredient).find({
      where: { productId },
      relations: { ingredient: true },
      order: { id: 'ASC' },
    });
  }

  async updateProductRecipe(
    productId: number,
    dto: UpdateProductRecipeDto,
  ): Promise<ProductIngredient[]> {
    const ingredientIds = dto.items.map((item) => item.ingredient_id);
    if (new Set(ingredientIds).size !== ingredientIds.length) {
      throw new BadRequestException(
        'Không thể thêm cùng một nguyên liệu nhiều lần vào công thức',
      );
    }

    await this.dataSource.transaction(async (manager) => {
      const product = await manager
        .getRepository(Product)
        .createQueryBuilder('product')
        .where('product.id = :productId', { productId })
        .setLock('pessimistic_write')
        .getOne();
      if (!product) {
        throw new NotFoundException(
          `Không tìm thấy món ăn với id ${productId}`,
        );
      }

      if (ingredientIds.length) {
        const ingredients = await manager.getRepository(Ingredient).findBy({
          id: In(ingredientIds),
        });
        if (ingredients.length !== ingredientIds.length) {
          throw new BadRequestException(
            'Một hoặc nhiều nguyên liệu không tồn tại',
          );
        }
      }

      const recipeRepository = manager.getRepository(ProductIngredient);
      await recipeRepository.delete({ productId });
      if (dto.items.length) {
        await recipeRepository.save(
          dto.items.map((item) =>
            recipeRepository.create({
              productId,
              ingredientId: item.ingredient_id,
              quantity: fromMilliUnits(toMilliUnits(item.quantity)),
            }),
          ),
        );
      }
    });

    return this.findProductRecipe(productId);
  }

  async exportWorkbook(): Promise<Buffer> {
    const [ingredients, movements] = await Promise.all([
      this.dataSource
        .getRepository(Ingredient)
        .find({ order: { name: 'ASC' } }),
      this.dataSource.getRepository(InventoryMovement).find({
        relations: { ingredient: true, order: true, createdBy: true },
        order: { createdAt: 'DESC', id: 'DESC' },
      }),
    ]);

    const workbook = new ExcelJS.Workbook();
    workbook.creator = 'Canteen POS';
    const stockSheet = workbook.addWorksheet('Tồn kho');
    stockSheet.columns = [
      { header: 'Mã', key: 'id', width: 10 },
      { header: 'Nguyên liệu', key: 'name', width: 30 },
      { header: 'Đơn vị', key: 'unit', width: 14 },
      { header: 'Tồn kho', key: 'stock', width: 16 },
      { header: 'Ngưỡng cảnh báo', key: 'threshold', width: 20 },
      { header: 'Trạng thái', key: 'status', width: 18 },
    ];
    stockSheet.addRows(
      ingredients.map((ingredient) => ({
        id: ingredient.id,
        name: ingredient.name,
        unit: ingredient.unit,
        stock: Number(ingredient.stockQuantity),
        threshold: Number(ingredient.lowStockThreshold),
        status:
          Number(ingredient.stockQuantity) <=
          Number(ingredient.lowStockThreshold)
            ? 'Sắp hết hàng'
            : 'Đủ hàng',
      })),
    );

    const movementSheet = workbook.addWorksheet('Lịch sử nhập xuất');
    movementSheet.columns = [
      { header: 'Thời gian', key: 'createdAt', width: 22 },
      { header: 'Nguyên liệu', key: 'ingredient', width: 28 },
      { header: 'Loại', key: 'type', width: 22 },
      { header: 'Số lượng', key: 'quantity', width: 16 },
      { header: 'Đơn vị', key: 'unit', width: 12 },
      { header: 'Mã đơn', key: 'order', width: 14 },
      { header: 'Ghi chú', key: 'note', width: 34 },
      { header: 'Người thực hiện', key: 'user', width: 24 },
    ];
    movementSheet.addRows(
      movements.map((movement) => ({
        createdAt: movement.createdAt,
        ingredient: movement.ingredient.name,
        type: this.movementLabel(movement.movementType),
        quantity: Number(movement.quantity),
        unit: movement.ingredient.unit,
        order: movement.order ? `#${movement.order.orderNumber}` : '',
        note: movement.note ?? '',
        user: movement.createdBy?.fullName ?? '',
      })),
    );

    for (const sheet of [stockSheet, movementSheet]) {
      sheet.getRow(1).font = { bold: true, color: { argb: 'FFFFFFFF' } };
      sheet.getRow(1).fill = {
        type: 'pattern',
        pattern: 'solid',
        fgColor: { argb: 'FFF97316' },
      };
      sheet.autoFilter = {
        from: 'A1',
        to: `${String.fromCharCode(64 + sheet.columnCount)}${Math.max(1, sheet.rowCount)}`,
      };
      sheet.views = [{ state: 'frozen', ySplit: 1 }];
    }

    return Buffer.from(await workbook.xlsx.writeBuffer());
  }

  async deductForOrder(
    manager: EntityManager,
    orderId: number,
    items: readonly OrderedProduct[],
    createdById: number,
  ): Promise<void> {
    await this.changeOrderConsumption(
      manager,
      orderId,
      items,
      createdById,
      false,
    );
  }

  async replaceOrderConsumption(
    manager: EntityManager,
    orderId: number,
    items: readonly OrderedProduct[],
    createdById: number,
  ): Promise<void> {
    await this.changeOrderConsumption(
      manager,
      orderId,
      items,
      createdById,
      true,
    );
  }

  private async changeOrderConsumption(
    manager: EntityManager,
    orderId: number,
    items: readonly OrderedProduct[],
    createdById: number,
    restorePrevious: boolean,
  ): Promise<void> {
    const previousSales = new Map<number, number>();
    if (restorePrevious) {
      const movements = await manager
        .getRepository(InventoryMovement)
        .createQueryBuilder('movement')
        .where('movement.orderId = :orderId', { orderId })
        .andWhere('movement.movementType IN (:...types)', {
          types: [
            InventoryMovementType.SALE,
            InventoryMovementType.SALE_REVERSAL,
          ],
        })
        .setLock('pessimistic_write')
        .getMany();
      for (const movement of movements) {
        const amount = toMilliUnits(movement.quantity);
        const sign =
          movement.movementType === InventoryMovementType.SALE ? 1 : -1;
        previousSales.set(
          movement.ingredientId,
          (previousSales.get(movement.ingredientId) ?? 0) + sign * amount,
        );
      }
    }

    const required = await this.getRecipeRequirements(manager, items);
    const ingredientIds = [
      ...new Set([...previousSales.keys(), ...required.keys()]),
    ];
    if (!ingredientIds.length) return;

    const ingredients = await this.lockIngredients(manager, ingredientIds);
    const ingredientsById = new Map(
      ingredients.map((ingredient) => [ingredient.id, ingredient]),
    );
    for (const id of ingredientIds) {
      if (!ingredientsById.has(id)) {
        throw new NotFoundException(`Không tìm thấy nguyên liệu với id ${id}`);
      }
    }

    const stockById = new Map(
      ingredients.map((ingredient) => [
        ingredient.id,
        toMilliUnits(ingredient.stockQuantity),
      ]),
    );
    for (const [ingredientId, amount] of previousSales) {
      if (amount < 0) {
        throw new ConflictException(
          'Lịch sử trừ kho của đơn hàng không hợp lệ',
        );
      }
      stockById.set(ingredientId, (stockById.get(ingredientId) ?? 0) + amount);
    }

    for (const [ingredientId, amount] of required) {
      const ingredient = ingredientsById.get(ingredientId)!;
      const available = stockById.get(ingredientId) ?? 0;
      if (amount > available) {
        throw new BadRequestException(
          `Không đủ ${ingredient.name}: cần ${fromMilliUnits(amount)} ${ingredient.unit}, còn ${fromMilliUnits(available)} ${ingredient.unit}`,
        );
      }
      stockById.set(ingredientId, available - amount);
    }

    for (const ingredient of ingredients) {
      ingredient.stockQuantity = fromMilliUnits(
        stockById.get(ingredient.id) ?? 0,
      );
    }
    await manager.getRepository(Ingredient).save(ingredients);

    const movementRepository = manager.getRepository(InventoryMovement);
    const reversals = [...previousSales]
      .filter(([, amount]) => amount > 0)
      .map(([ingredientId, amount]) =>
        movementRepository.create({
          ingredientId,
          movementType: InventoryMovementType.SALE_REVERSAL,
          quantity: fromMilliUnits(amount),
          note: 'Hoàn tồn khi cập nhật đơn hàng',
          orderId,
          createdById,
        }),
      );
    const sales = [...required]
      .filter(([, amount]) => amount > 0)
      .map(([ingredientId, amount]) =>
        movementRepository.create({
          ingredientId,
          movementType: InventoryMovementType.SALE,
          quantity: fromMilliUnits(amount),
          note: 'Tự động trừ theo đơn bán',
          orderId,
          createdById,
        }),
      );
    if (reversals.length || sales.length) {
      await movementRepository.save([...reversals, ...sales]);
    }
  }

  private async getRecipeRequirements(
    manager: EntityManager,
    items: readonly OrderedProduct[],
  ): Promise<Map<number, number>> {
    const productIds = [...new Set(items.map((item) => item.productId))];
    if (!productIds.length) return new Map();

    await manager
      .getRepository(Product)
      .createQueryBuilder('product')
      .where('product.id IN (:...productIds)', { productIds })
      .setLock('pessimistic_read')
      .getMany();

    const recipes = await manager
      .getRepository(ProductIngredient)
      .createQueryBuilder('recipe')
      .where('recipe.productId IN (:...productIds)', { productIds })
      .setLock('pessimistic_read')
      .getMany();
    const productQuantities = new Map<number, number>();
    for (const item of items) {
      productQuantities.set(
        item.productId,
        (productQuantities.get(item.productId) ?? 0) + item.quantity,
      );
    }

    const required = new Map<number, number>();
    for (const recipe of recipes) {
      const amount =
        toMilliUnits(recipe.quantity) *
        (productQuantities.get(recipe.productId) ?? 0);
      required.set(
        recipe.ingredientId,
        (required.get(recipe.ingredientId) ?? 0) + amount,
      );
    }
    return required;
  }

  private lockIngredients(
    manager: EntityManager,
    ids: readonly number[],
  ): Promise<Ingredient[]> {
    if (!ids.length) return Promise.resolve([]);
    return manager
      .getRepository(Ingredient)
      .createQueryBuilder('ingredient')
      .where('ingredient.id IN (:...ids)', { ids })
      .setLock('pessimistic_write')
      .getMany();
  }

  private async ensureProduct(id: number): Promise<Product> {
    const product = await this.dataSource
      .getRepository(Product)
      .findOne({ where: { id } });
    if (!product) {
      throw new NotFoundException(`Không tìm thấy món ăn với id ${id}`);
    }
    return product;
  }

  private movementLabel(type: InventoryMovementType): string {
    switch (type) {
      case InventoryMovementType.IN:
        return 'Nhập kho';
      case InventoryMovementType.OUT:
        return 'Xuất kho';
      case InventoryMovementType.SALE:
        return 'Trừ theo đơn';
      case InventoryMovementType.SALE_REVERSAL:
        return 'Hoàn kho khi sửa đơn';
    }
  }
}
