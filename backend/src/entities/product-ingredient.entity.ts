import {
  Column,
  Entity,
  JoinColumn,
  ManyToOne,
  PrimaryGeneratedColumn,
  Unique,
} from 'typeorm';
import { Ingredient } from './ingredient.entity';
import { Product } from './product.entity';

@Entity('product_ingredients')
@Unique('uq_product_ingredients_product_ingredient', [
  'productId',
  'ingredientId',
])
export class ProductIngredient {
  @PrimaryGeneratedColumn()
  id!: number;

  @Column({ name: 'product_id' })
  productId!: number;

  @Column({ name: 'ingredient_id' })
  ingredientId!: number;

  @Column({ type: 'decimal', precision: 12, scale: 3 })
  quantity!: string;

  @ManyToOne(() => Product)
  @JoinColumn({ name: 'product_id' })
  product!: Product;

  @ManyToOne(() => Ingredient)
  @JoinColumn({ name: 'ingredient_id' })
  ingredient!: Ingredient;
}
