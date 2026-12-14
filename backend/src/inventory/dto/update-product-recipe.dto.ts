import { Type } from 'class-transformer';
import {
  ArrayMaxSize,
  IsArray,
  IsInt,
  IsNumber,
  Min,
  ValidateNested,
} from 'class-validator';

export class ProductRecipeItemDto {
  @Type(() => Number)
  @IsInt()
  @Min(1)
  ingredient_id!: number;

  @Type(() => Number)
  @IsNumber({ maxDecimalPlaces: 3 })
  @Min(0.001)
  quantity!: number;
}

export class UpdateProductRecipeDto {
  @IsArray()
  @ArrayMaxSize(100)
  @ValidateNested({ each: true })
  @Type(() => ProductRecipeItemDto)
  items!: ProductRecipeItemDto[];
}
