import { describe, expect, it } from '@jest/globals';
import { fromMilliUnits, toMilliUnits } from './inventory-quantity';

describe('đơn vị tồn kho đến 3 chữ số thập phân', () => {
  it('chuyển đổi giữa lượng nguyên liệu và milli-units không sai số số thực', () => {
    expect(toMilliUnits('0.125')).toBe(125);
    expect(fromMilliUnits(toMilliUnits('1.005'))).toBe('1.005');
  });
});
