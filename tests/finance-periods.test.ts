import { describe, expect, it } from 'vitest';
import { cleanPayment } from '../src/finance/logic';

const base = { amount: 100, paidAt: '2026-03-01', method: 'cash' as const };

describe('requested months', () => {
  it('sorts and de-duplicates them', () => {
    expect(cleanPayment({ ...base, periods: ['2026-03', '2026-02', '2026-03'] }).periods).toEqual(['2026-02', '2026-03']);
  });
  it('drops an empty list and rejects bad values', () => {
    expect(cleanPayment({ ...base, periods: [] })).toEqual(base);
    expect(() => cleanPayment({ ...base, periods: ['2026-13'] })).toThrow('invalid-period');
  });
});
