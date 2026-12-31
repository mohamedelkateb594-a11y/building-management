import { expect, test } from 'vitest';
import { errorText, parseMoney, today } from '../src/ui/format';
import { ownerQueries } from '../src/ui/queries';
import { annualTable, arrearsTable, dashboard, statements, statementTable, type Ledger } from '../src/ui/reports';
import { toXlsx } from '../src/ui/xlsx';

// Fixtures for tests only; the app reads everything from Firestore.
const ledger: Ledger = {
  settings: { startPeriod: '2026-11', monthlyFee: 10000 },
  apartments: [{ id: 'a1', floorId: 'f', number: '1', ownerUid: 'o1' }, { id: 'a2', floorId: 'f', number: '2', ownerUid: null }],
  subscriptions: [],
  payments: [{ id: 'p1', apartmentId: 'a1', subscriptionId: 'a1_2026-11', amount: 4000, paidAt: '2026-11-05' }],
  expenses: [{ id: 'e1', description: 'كهرباء', amount: 1500, spentAt: '2026-12-01' }],
  requests: [{ apartmentId: 'a2', ownerUid: 'x', fromDate: '2026-12-01', toDate: '2026-12-31', status: 'approved' }],
  ownerNames: { o1: 'اختبار' },
};

test('every owner list query is bound to own apartment', () => {
  const q = ownerQueries({ name: 'x', role: 'owner', apartmentId: 'a1' }, 'o1');
  for (const s of Object.values(q)) expect(s.where).toContainEqual(['apartmentId', 'a1']);
  expect(q.travel.where).toContainEqual(['ownerUid', 'o1']);
  expect(() => ownerQueries({ name: 'x', role: 'owner', apartmentId: null }, 'o1')).toThrow();
});

test('dashboard and reports follow the finance rules', () => {
  const d = dashboard(ledger, 1, '2026-12');
  expect([d.paid, d.unpaid, d.suspended, d.due, d.revenue, d.expenses, d.net]).toEqual([0, 2, 1, 26000, 4000, 1500, 2500]);
  expect(arrearsTable(ledger, '2026-12').totals![2]).toEqual({ money: 16000 });
  expect(annualTable(ledger, '2026').totals!.slice(1)).toEqual([{ money: 4000 }, { money: 1500 }, { money: 2500 }]);
  const st = statementTable('2', statements(ledger, '2026-12').get('a2')!, '2026-12');
  expect(st.rows).toHaveLength(2);
  expect(st.totals![3]).toEqual({ money: 10000 });
});

test('money input, Cairo date and error messages', () => {
  expect(parseMoney('١٥٠٫٥')).toBe(15050);
  for (const bad of ['', '0', '-5', '1.234', 'abc']) expect(parseMoney(bad)).toBeNull();
  expect(today(new Date('2026-12-31T23:30:00Z'))).toBe('2027-01-01');
  expect(errorText(new Error('duplicate-reference'))).toContain('مسجل');
});

test('xlsx is a zip and keeps text as text', () => {
  const bytes = toXlsx({ title: 't', columns: ['أ'], rows: [['=1+1 <&>']] });
  expect([...bytes.slice(0, 4)]).toEqual([0x50, 0x4b, 3, 4]);
  const text = new TextDecoder().decode(bytes);
  expect(text).toContain('=1+1 &lt;&amp;&gt;');
  expect(text).not.toContain('<f>');
});
