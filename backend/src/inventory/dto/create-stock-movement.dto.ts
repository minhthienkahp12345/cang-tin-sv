import { Type } from 'class-transformer';
import {
  IsIn,
  IsNumber,
  IsOptional,
  IsString,
  Length,
  Min,
} from 'class-validator';
import { InventoryMovementType } from '../../entities/inventory-movement.entity';

export class CreateStockMovementDto {
  @IsIn([InventoryMovementType.IN, InventoryMovementType.OUT])
  type!: InventoryMovementType;

  @Type(() => Number)
  @IsNumber({ maxDecimalPlaces: 3 })
  @Min(0.001)
  quantity!: number;

  @IsOptional()
  @IsString()
  @Length(1, 255)
  note?: string;
}
