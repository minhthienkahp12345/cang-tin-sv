import {
  Column,
  CreateDateColumn,
  Entity,
  PrimaryGeneratedColumn,
  Unique,
  UpdateDateColumn,
} from 'typeorm';

@Entity('ingredients')
@Unique('uq_ingredients_name', ['name'])
export class Ingredient {
  @PrimaryGeneratedColumn()
  id!: number;

  @Column({ type: 'varchar', length: 100 })
  name!: string;

  @Column({ type: 'varchar', length: 20 })
  unit!: string;

  @Column({
    name: 'stock_quantity',
    type: 'decimal',
    precision: 12,
    scale: 3,
    default: 0,
  })
  stockQuantity!: string;

  @Column({
    name: 'low_stock_threshold',
    type: 'decimal',
    precision: 12,
    scale: 3,
    default: 0,
  })
  lowStockThreshold!: string;

  @CreateDateColumn({ name: 'created_at' })
  createdAt!: Date;

  @UpdateDateColumn({ name: 'updated_at' })
  updatedAt!: Date;
}
