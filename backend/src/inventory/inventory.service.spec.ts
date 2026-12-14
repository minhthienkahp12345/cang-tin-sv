import { BadRequestException } from '@nestjs/common';
import { describe, expect, it, jest } from '@jest/globals';
import { DataSource, EntityManager } from 'typeorm';
import { Ingredient } from '../entities/ingredient.entity';
import { InventoryMovement } from '../entities/inventory-movement.entity';
import { Product } from '../entities/product.entity';
import { ProductIngredient } from '../entities/product-ingredient.entity';
import { InventoryService } from './inventory.service';

function createManager(stockQuantity: string) {
  const ingredient = {
    id: 7,
    name: 'Gạo',
    unit: 'kg',
    stockQuantity,
  };
  const recipeBuilder = {
    where: jest.fn().mockReturnThis(),
    setLock: jest.fn().mockReturnThis(),
    getMany: jest
      .fn()
      .mockResolvedValue([
        { productId: 2, ingredientId: 7, quantity: '0.125' },
      ]),
  };
  const productBuilder = {
    where: jest.fn().mockReturnThis(),
    setLock: jest.fn().mockReturnThis(),
    getMany: jest.fn().mockResolvedValue([{ id: 2 }]),
  };
  const ingredientBuilder = {
    where: jest.fn().mockReturnThis(),
    setLock: jest.fn().mockReturnThis(),
    getMany: jest.fn().mockResolvedValue([ingredient]),
  };
  const ingredientRepository = {
    createQueryBuilder: jest.fn().mockReturnValue(ingredientBuilder),
    save: jest.fn().mockResolvedValue([ingredient]),
  };
  const movementRepository = {
    create: jest.fn((value: object) => value),
    save: jest.fn((value: object[]) => Promise.resolve(value)),
  };
  const manager = {
    getRepository: jest.fn((entity: unknown) => {
      if (entity === Product) {
        return {
          createQueryBuilder: jest.fn().mockReturnValue(productBuilder),
        };
      }
      if (entity === ProductIngredient) {
        return { createQueryBuilder: jest.fn().mockReturnValue(recipeBuilder) };
      }
      if (entity === Ingredient) return ingredientRepository;
      if (entity === InventoryMovement) return movementRepository;
      return {};
    }),
  } as unknown as EntityManager;

  return { manager, ingredient, ingredientRepository, movementRepository };
}

describe('InventoryService tự động trừ kho', () => {
  it('trừ lượng nguyên liệu theo định lượng và số phần trong đơn', async () => {
    const { manager, ingredient, movementRepository } = createManager('1.000');
    const service = new InventoryService({} as DataSource);

    await service.deductForOrder(
      manager,
      42,
      [{ productId: 2, quantity: 2 }],
      5,
    );

    expect(ingredient.stockQuantity).toBe('0.750');
    expect(movementRepository.create).toHaveBeenCalledWith(
      expect.objectContaining({
        ingredientId: 7,
        movementType: 'SALE',
        quantity: '0.250',
        orderId: 42,
      }),
    );
  });

  it('không ghi nhận đơn nếu tồn kho không đủ', async () => {
    const { manager, ingredientRepository, movementRepository } =
      createManager('0.100');
    const service = new InventoryService({} as DataSource);

    await expect(
      service.deductForOrder(manager, 42, [{ productId: 2, quantity: 2 }], 5),
    ).rejects.toBeInstanceOf(BadRequestException);

    expect(ingredientRepository.save).not.toHaveBeenCalled();
    expect(movementRepository.save).not.toHaveBeenCalled();
  });
});
