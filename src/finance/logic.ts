// Pure calculations (no Firebase), shared by the service, the UI and the reports.
import type { Subscription, Payment, TravelRequest } from '../models';
import { PAYMENT_METHODS, type FinanceSettings, type PaymentInput } from './types';

const PERIOD = /^\d{4}-(0[1-9]|1[0-2])$/;

export const subscriptionId = (apartmentId: string, period: string) => `${apartmentId}_${period}`;

export function addMonths(period: string, n: number): string {
  if (!PERIOD.test(period)) throw new Error('invalid-period');
  const [y, m] = period.split('-').map(Number);
  const i = y * 12 + (m - 1) + n;
  return `${Math.floor(i / 12)}-${String((i % 12) + 1).padStart(2, '0')}`;
}

export function periodsBetween(from: string, to: string): string[] {
  if (!PERIOD.test(from) || !PERIOD.test(to)) throw new Error('invalid-period');
  const out: string[] = [];
  for (let p = from; p <= to; p = addMonths(p, 1)) out.push(p);
  return out;
}

export const currentPeriod = (now = new Date()) =>
  new Intl.DateTimeFormat('en-CA', { timeZone: 'Africa/Cairo', year: 'numeric', month: '2-digit' })
    .format(now).slice(0, 7);

/** Whole months only: first day of `from` to last day of `to`. */
export function exemptionDates(from: string, to: string) {
  if (!PERIOD.test(from) || !PERIOD.test(to) || from > to) throw new Error('invalid-range');
  const [y, m] = to.split('-').map(Number);
  return { fromDate: `${from}-01`, toDate: `${to}-${new Date(Date.UTC(y, m, 0)).getUTCDate()}` };
}

export function exemptPeriods(requests: TravelRequest[]): Set<string> {
  return new Set(requests.filter((r) => r.status === 'approved')
    .flatMap((r) => periodsBetween(r.fromDate.slice(0, 7), r.toDate.slice(0, 7))));
}

export interface StatementLine {
  period: string; amount: number; exempt: boolean; paid: number; outstanding: number;
}
export interface Statement {
  lines: StatementLine[];
  arrears: number;   // unpaid months before the current one
  currentDue: number;
  totalDue: number;  // arrears + currentDue
  totalPaid: number;
  advance: number;   // applied to future months
  credit: number;    // paid but not applied to any listed month
}

export function buildStatement(input: {
  apartmentId: string; settings: FinanceSettings; current: string; through?: string;
  subscriptions: Subscription[]; payments: Payment[]; requests: TravelRequest[]; rate?: { monthlyRate?: number; rateFrom?: string; openingBalance?: number };
}): Statement {
  const { apartmentId, settings, current } = input;
  const mine = <T extends { apartmentId: string }>(a: T[]) => a.filter((x) => x.apartmentId === apartmentId);
  const subs = new Map(mine(input.subscriptions).filter((s) => s.period >= settings.startPeriod).map((s) => [s.period, s.amount]));
  const paid = new Map<string, number>();
  for (const p of mine(input.payments)) paid.set(p.subscriptionId, (paid.get(p.subscriptionId) ?? 0) + p.amount);
  const exempt = exemptPeriods(mine(input.requests));

  const paidPeriods = [...paid.keys()].map((id) => id.slice(-7));
  const last = [current, input.through ?? current, ...subs.keys(), ...paidPeriods].sort().at(-1)!;
  const periods = [...new Set([...periodsBetween(settings.startPeriod, last), ...subs.keys()])].sort();

  // Money paid for a month that was later exempted is carried to the oldest unpaid month.
  let credit = Math.max(0, input.rate?.openingBalance ?? 0);
  const openingDebt = Math.max(0, -(input.rate?.openingBalance ?? 0));
  const lines = periods.map((period, index): StatementLine => {
    const baseAmount = subs.get(period) ?? (input.rate?.monthlyRate !== undefined && input.rate.rateFrom && period >= input.rate.rateFrom ? input.rate.monthlyRate : settings.monthlyFee);
    const amount = baseAmount + (index === 0 ? openingDebt : 0);
    const got = paid.get(subscriptionId(apartmentId, period)) ?? 0;
    const due = exempt.has(period) ? 0 : amount;
    const applied = Math.min(got, due);
    credit += got - applied;
    return { period, amount, exempt: exempt.has(period), paid: applied, outstanding: due - applied };
  });
  for (const line of lines) {
    const used = Math.min(credit, line.outstanding);
    line.paid += used; line.outstanding -= used; credit -= used;
  }

  const sum = (f: (l: StatementLine) => number) => lines.reduce((t, l) => t + f(l), 0);
  const arrears = sum((l) => (l.period < current ? l.outstanding : 0));
  const currentDue = sum((l) => (l.period === current ? l.outstanding : 0));
  return {
    lines, arrears, currentDue, totalDue: arrears + currentDue, credit,
    totalPaid: mine(input.payments).reduce((t, p) => t + p.amount, 0),
    advance: sum((l) => (l.period > current ? l.paid : 0)),
  };
}

export interface Allocation { period: string; amount: number }

/** Oldest first; `selected` limits the payment to the months the admin chose. */
export function allocate(lines: StatementLine[], amount: number, selected?: string[]): Allocation[] {
  if (!Number.isSafeInteger(amount) || amount <= 0) throw new Error('invalid-amount');
  let targets = lines.filter((l) => l.outstanding > 0);
  if (selected) {
    if (selected.length === 0) throw new Error('no-months-selected');
    const chosen = new Set(selected);
    targets = targets.filter((l) => chosen.has(l.period));
    if (targets.length !== chosen.size) throw new Error('month-not-payable');
  }
  const out: Allocation[] = [];
  let left = amount;
  for (const l of [...targets].sort((a, b) => a.period.localeCompare(b.period))) {
    if (left === 0) break;
    const part = Math.min(left, l.outstanding);
    out.push({ period: l.period, amount: part });
    left -= part;
  }
  if (left > 0) throw new Error('amount-exceeds-payable');
  return out;
}

/** Key used to block duplicate operation numbers (spacing, case and Arabic digits ignored). */
export function referenceKey(reference: string): string {
  const clean = reference
    .replace(/[\u0660-\u0669]/g, (d) => String(d.charCodeAt(0) - 0x0660))
    .replace(/[\u06f0-\u06f9]/g, (d) => String(d.charCodeAt(0) - 0x06f0))
    .replace(/[\s-]/g, '').toUpperCase();
  if (!clean) throw new Error('invalid-reference');
  return `ref:${encodeURIComponent(clean)}`;
}

/** Validates and strips empty or unknown fields (Firestore rejects undefined). */
export function cleanPayment(p: PaymentInput): PaymentInput {
  if (!Number.isSafeInteger(p.amount) || p.amount <= 0) throw new Error('invalid-amount');
  if (!/^\d{4}-\d{2}-\d{2}$/.test(p.paidAt)) throw new Error('invalid-date');
  if (!PAYMENT_METHODS.includes(p.method)) throw new Error('invalid-method');
  const reference = p.reference?.trim();
  if (!reference && p.method !== 'cash') throw new Error('reference-required');
  return {
    amount: p.amount, paidAt: p.paidAt, method: p.method,
    ...(reference ? { reference } : {}), ...(p.notes?.trim() ? { notes: p.notes.trim().slice(0, 500) } : {}), ...(p.proofPath ? { proofPath: p.proofPath } : {}),
  };
}

export function totals(payments: { amount: number }[], expenses: { amount: number }[]) {
  const revenue = payments.reduce((t, p) => t + p.amount, 0);
  const spent = expenses.reduce((t, e) => t + e.amount, 0);
  return { revenue, expenses: spent, net: revenue - spent };
}
