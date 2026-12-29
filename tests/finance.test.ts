import { describe, expect, it } from 'vitest';
import { allocate, buildStatement, cleanPayment, currentPeriod, exemptionDates, referenceKey, totals } from '../src/finance/logic';
import type { Payment, TravelRequest } from '../src/models';

const settings = { startPeriod: '2026-01', monthlyFee: 10_000 };
const pay = (period: string, amount: number): Payment =>
  ({ apartmentId: 'a1', subscriptionId: `a1_${period}`, amount, paidAt: '2026-03-01' });
const leave = (from: string, to: string, status: TravelRequest['status'] = 'approved'): TravelRequest =>
  ({ apartmentId: 'a1', ownerUid: 'u1', ...exemptionDates(from, to), status });
const st = (payments: Payment[] = [], requests: TravelRequest[] = [], current = '2026-03', through?: string) =>
  buildStatement({ apartmentId: 'a1', settings, current, through, subscriptions: [], payments, requests });

describe('arrears', () => {
  it('charges 100 EGP per month and splits arrears from the current month', () => {
    const s = st();
    expect([s.arrears, s.currentDue, s.totalDue]).toEqual([20_000, 10_000, 30_000]);
  });
  it('works across a year boundary', () => {
    expect(st([], [], '2027-02').arrears).toBe(130_000);
  });
});

describe('payments', () => {
  it('pays the oldest month first, partially', () => {
    expect(allocate(st().lines, 15_000)).toEqual([{ period: '2026-01', amount: 10_000 }, { period: '2026-02', amount: 5_000 }]);
    expect(st([pay('2026-01', 10_000), pay('2026-02', 5_000)]).arrears).toBe(5_000);
  });
  it('pays several months in advance', () => {
    const parts = allocate(st([], [], '2026-03', '2026-12').lines, 50_000);
    expect(parts.map((p) => p.period)).toEqual(['2026-01', '2026-02', '2026-03', '2026-04', '2026-05']);
    const s = st(parts.map((p) => pay(p.period, p.amount)));
    expect([s.totalDue, s.advance]).toEqual([0, 20_000]);
  });
  it('honours months chosen by the admin', () => {
    expect(allocate(st().lines, 10_000, ['2026-03'])).toEqual([{ period: '2026-03', amount: 10_000 }]);
  });
  it('rejects bad months, excess and invalid amounts', () => {
    expect(() => allocate(st().lines, 10_001, ['2026-03'])).toThrow('amount-exceeds-payable');
    expect(() => allocate(st().lines, 100, ['2025-12'])).toThrow('month-not-payable');
    expect(() => allocate(st().lines, 0)).toThrow('invalid-amount');
  });
});

describe('travel exemption', () => {
  it('skips approved months only and keeps older debt', () => {
    const s = st([], [leave('2026-02', '2026-03')], '2026-04');
    expect([s.arrears, s.currentDue]).toEqual([10_000, 10_000]); // January stays, April resumes
  });
  it('ignores pending and rejected requests', () => {
    expect(st([], [leave('2026-01', '2026-03', 'pending'), leave('2026-01', '2026-03', 'rejected')]).totalDue).toBe(30_000);
  });
  it('never allocates to an exempt month', () => {
    const parts = allocate(st([], [leave('2026-02', '2026-02')]).lines, 20_000);
    expect(parts.map((p) => p.period)).toEqual(['2026-01', '2026-03']);
  });
  it('carries money paid for a later-exempted month to older debt', () => {
    const s = st([pay('2026-03', 10_000)], [leave('2026-03', '2026-03')]);
    expect([s.arrears, s.credit]).toEqual([10_000, 0]);
  });
  it('builds whole-month dates including leap years', () => {
    expect(exemptionDates('2028-02', '2028-02')).toEqual({ fromDate: '2028-02-01', toDate: '2028-02-29' });
    expect(() => exemptionDates('2026-03', '2026-02')).toThrow('invalid-range');
  });
});

describe('references, input and totals', () => {
  it('treats spacing, case and Arabic digits as the same number', () => {
    expect(referenceKey(' ab-\u0661\u0662 \u0663 ')).toBe(referenceKey('AB123'));
  });
  it('requires a number except for cash and drops empty fields', () => {
    const base = { amount: 100, paidAt: '2026-03-01' };
    expect(() => cleanPayment({ ...base, method: 'instapay' })).toThrow('reference-required');
    expect(cleanPayment({ ...base, method: 'cash', reference: ' ' })).toEqual({ ...base, method: 'cash' });
  });
  it('uses Cairo time and computes the net balance', () => {
    expect(currentPeriod(new Date('2026-12-31T23:30:00Z'))).toBe('2027-01');
    expect(totals([{ amount: 30_000 }], [{ amount: 12_000 }])).toEqual({ revenue: 30_000, expenses: 12_000, net: 18_000 });
  });
});

describe('corrections', () => {
  it('nets a reversed payment and expense to zero', () => {
    const s = st([pay('2026-01', 10_000), pay('2026-01', -10_000)]);
    expect([s.totalDue, s.totalPaid]).toEqual([30_000, 0]);
    expect(totals([], [{ amount: 500 }, { amount: -500 }]).expenses).toBe(0);
  });
});
