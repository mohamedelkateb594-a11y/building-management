import { buildStatement, currentPeriod, exemptPeriods, totals, type Statement } from '../finance/logic';
import type { FinanceSettings } from '../finance/types';
import type { Apartment, Expense, Payment, Subscription, TravelRequest } from '../models';

export type WithId<T> = T & { id: string };
export type Cell = string | number | { money: number };
export interface Table { title: string; columns: string[]; rows: Cell[][]; totals?: Cell[] }

export interface Ledger {
  settings: FinanceSettings | null;
  apartments: WithId<Apartment>[];
  subscriptions: Subscription[];
  payments: WithId<Payment>[];
  expenses: WithId<Expense>[];
  requests: TravelRequest[];
  ownerNames: Record<string, string>;
}

export const byNumber = (a: Apartment, b: Apartment) => a.number.localeCompare(b.number, 'ar', { numeric: true });
const aptNo = (l: Ledger, id: string) => l.apartments.find((a) => a.id === id)?.number ?? '—';
const within = (l: Ledger, prefix: string) => totals(
  l.payments.filter((p) => p.paidAt.startsWith(prefix)), l.expenses.filter((e) => e.spentAt.startsWith(prefix)));

/** One statement per apartment, computed by B's rules (exemptions, carried credit). */
export function statements(l: Ledger, current = currentPeriod()): Map<string, Statement> {
  const settings = l.settings;
  if (!settings) return new Map();
  return new Map(l.apartments.map((a) => [a.id, buildStatement({
    apartmentId: a.id, settings, current, rate: a, subscriptions: l.subscriptions, payments: l.payments, requests: l.requests,
  })]));
}

export function dashboard(l: Ledger, floorCount: number, current = currentPeriod()) {
  const all = [...statements(l, current).values()];
  return {
    floors: floorCount,
    apartments: l.apartments.length,
    paid: all.filter((s) => s.totalDue === 0).length,
    unpaid: all.filter((s) => s.totalDue > 0).length,
    suspended: l.apartments.filter((a) => exemptPeriods(l.requests.filter((r) => r.apartmentId === a.id)).has(current)).length,
    due: all.reduce((t, s) => t + s.totalDue, 0),
    ...totals(l.payments, l.expenses),
  };
}

export function revenueTable(l: Ledger, prefix: string): Table {
  const list = l.payments.filter((p) => p.paidAt.startsWith(prefix)).sort((a, b) => a.paidAt.localeCompare(b.paidAt));
  return {
    title: `الإيرادات ${prefix}`, columns: ['التاريخ', 'الشقة', 'المبلغ'],
    rows: list.map((p) => [p.paidAt, aptNo(l, p.apartmentId), { money: p.amount }]),
    totals: ['الإجمالي', '', { money: within(l, prefix).revenue }],
  };
}

export function expenseTable(l: Ledger, prefix: string): Table {
  const list = l.expenses.filter((e) => e.spentAt.startsWith(prefix)).sort((a, b) => a.spentAt.localeCompare(b.spentAt));
  return {
    title: `المصروفات ${prefix}`, columns: ['التاريخ', 'البيان', 'المبلغ'],
    rows: list.map((e) => [e.spentAt, e.description, { money: e.amount }]),
    totals: ['الإجمالي', '', { money: within(l, prefix).expenses }],
  };
}

export function monthlyTable(l: Ledger, month: string): Table {
  const t = within(l, month);
  return {
    title: `التقرير الشهري ${month}`, columns: ['البند', 'المبلغ'],
    rows: [['الإيرادات', { money: t.revenue }], ['المصروفات', { money: t.expenses }]],
    totals: ['الصافي', { money: t.net }],
  };
}

export function annualTable(l: Ledger, year: string): Table {
  const rows: Cell[][] = Array.from({ length: 12 }, (_, i) => {
    const m = `${year}-${String(i + 1).padStart(2, '0')}`;
    const t = within(l, m);
    return [m, { money: t.revenue }, { money: t.expenses }, { money: t.net }];
  });
  const t = within(l, year);
  return {
    title: `التقرير السنوي ${year}`, columns: ['الشهر', 'الإيرادات', 'المصروفات', 'الصافي'],
    rows, totals: ['الإجمالي', { money: t.revenue }, { money: t.expenses }, { money: t.net }],
  };
}

export function arrearsTable(l: Ledger, current = currentPeriod()): Table {
  const by = statements(l, current);
  let total = 0;
  const rows: Cell[][] = [];
  for (const a of [...l.apartments].sort(byNumber)) {
    const arrears = by.get(a.id)?.arrears ?? 0;
    if (!arrears) continue;
    total += arrears;
    rows.push([a.number, (a.ownerUid && l.ownerNames[a.ownerUid]) || 'بدون مالك', { money: arrears }]);
  }
  return { title: `المتأخرات قبل ${current}`, columns: ['الشقة', 'المالك', 'المتأخرات'], rows, totals: ['الإجمالي', '', { money: total }] };
}

export function statementTable(apartmentNumber: string, s: Statement, current = currentPeriod()): Table {
  const lines = s.lines.filter((x) => x.period <= current || x.paid > 0);
  const sum = (f: (x: (typeof lines)[number]) => number) => lines.reduce((t, x) => t + f(x), 0);
  return {
    title: `كشف حساب شقة ${apartmentNumber}`, columns: ['الشهر', 'المستحق', 'المدفوع', 'المتبقي', 'الحالة'],
    rows: lines.map((x) => [x.period, { money: x.exempt ? 0 : x.amount }, { money: x.paid }, { money: x.outstanding },
      x.exempt ? 'شقة شاغرة' : x.period > current ? 'مقدم' : x.outstanding === 0 ? 'مدفوع' : x.period < current ? 'متأخر' : 'مستحق']),
    totals: ['الإجمالي', { money: sum((x) => (x.exempt ? 0 : x.amount)) }, { money: sum((x) => x.paid) }, { money: sum((x) => x.outstanding) }, ''],
  };
}

export function paymentsTable(apartmentNumber: string, payments: (Payment & { method?: string; reference?: string; notes?: string })[], methods: Record<string, string>): Table {
  const list = [...payments].sort((a, b) => b.paidAt.localeCompare(a.paidAt));
  return {
    title: `دفعات شقة ${apartmentNumber}`, columns: ['التاريخ', 'الشهر', 'الطريقة', 'رقم العملية', 'المبلغ', 'ملاحظات'],
    rows: list.map((p) => [p.paidAt, p.subscriptionId.slice(-7), methods[p.method ?? ''] ?? '', p.reference ?? '', { money: p.amount }, p.notes ?? '']),
  };
}
