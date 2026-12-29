// Finance additions on top of A's contract (src/models.ts). Money is integer piastres.
import type { Expense, Payment } from '../models';

export const DEFAULT_MONTHLY_FEE = 10_000; // 100 EGP
export const MAX_ADVANCE_MONTHS = 24;
export const PAYMENT_METHODS = ['cash', 'vodafone_cash', 'instapay'] as const;
export type PaymentMethod = (typeof PAYMENT_METHODS)[number];
export const EXPENSE_CATEGORIES = [
  'كهرباء السلم', 'النظافة', 'صيانة الأسانسير', 'السباكة', 'الإصلاحات', 'الكاميرات', 'أخرى',
] as const;

export interface FinanceSettings { startPeriod: string; monthlyFee: number } // periods are yyyy-mm

export interface PaymentInput {
  amount: number; paidAt: string; method: PaymentMethod;
  reference?: string; // required except for cash
  proofPath?: string;
  periods?: string[]; // months the payer asked to cover
}
export interface PaymentRequest extends PaymentInput {
  apartmentId: string; ownerUid: string; status: 'pending' | 'approved' | 'rejected'; rejectReason?: string;
}
/** One document per month covered by a payment. */
export interface PaymentRecord extends Payment {
  method: PaymentMethod; reference?: string; proofPath?: string; requestId?: string; recordedBy: string;
}
export interface ExpenseRecord extends Expense {
  name: string; category: string; recordedBy: string; invoicePath?: string;
}
/** A correction is a new negative entry; the original is never changed. */
export interface Reversal { reversalOf: string; reason: string }

export const FINANCE_COLLECTIONS = {
  settings: 'financeSettings', accounts: 'financeAccounts', paymentRequests: 'paymentRequests',
  transactionRefs: 'transactionRefs', expenseCategories: 'expenseCategories', log: 'financialLog',
} as const;
