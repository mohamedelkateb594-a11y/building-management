// Corrections, history and receivables. Originals stay untouched.
import {
  collection, doc, getDocFromServer, getDocsFromServer, query, runTransaction, where, type Firestore,
} from 'firebase/firestore';
import { COLLECTIONS } from '../models';
import { referenceKey } from './logic';
import { getStatement } from './service';
import { FINANCE_COLLECTIONS as F, type ExpenseRecord, type PaymentRecord, type Reversal } from './types';

type Stored<T> = T & Partial<Reversal> & { id: string };

async function list<T>(db: Firestore, name: string, field?: string, value?: string): Promise<Stored<T>[]> {
  const base = collection(db, name);
  const snap = await getDocsFromServer(field ? query(base, where(field, '==', value)) : query(base));
  return snap.docs.map((d) => ({ ...(d.data() as T), id: d.id }) as Stored<T>);
}

/** Payment history of one apartment, reversals included. */
export const getPayments = (db: Firestore, apartmentId: string) =>
  list<PaymentRecord>(db, COLLECTIONS.payments, 'apartmentId', apartmentId);

export const getExpenses = (db: Firestore) => list<ExpenseRecord>(db, COLLECTIONS.expenses);

/** Total receivables (arrears plus current month) across apartments, admin only. */
export async function getTotalDue(db: Firestore, apartmentIds: string[]) {
  const all = await Promise.all(apartmentIds.map((id) => getStatement(db, id)));
  return all.reduce((t, s) => t + s.totalDue, 0);
}

/**
 * Reverses a whole receipt: every month paid by the same request or operation number.
 * A cash payment without a number is reversed one month entry at a time.
 */
export async function reversePayment(db: Firestore, paymentId: string, adminUid: string, reason: string) {
  if (!reason.trim()) throw new Error('reason-required');
  const snap = await getDocFromServer(doc(db, COLLECTIONS.payments, paymentId));
  const target = snap.data() as (PaymentRecord & Partial<Reversal>) | undefined;
  if (!target || target.reversalOf) throw new Error('payment-not-reversible');
  const { apartmentId, requestId, reference } = target;
  const group = requestId || reference
    ? (await getPayments(db, apartmentId)).filter((p) => !p.reversalOf
        && (requestId ? p.requestId === requestId : p.reference === reference && !p.requestId))
    : [{ ...target, id: paymentId }];

  await runTransaction(db, async (tx) => {
    const account = doc(db, F.accounts, apartmentId);
    const version: number = (await tx.get(account)).data()?.version ?? 0;
    const reversalRefs = group.map((p) => doc(db, COLLECTIONS.payments, `${p.id}_reversal`));
    for (const r of reversalRefs) if ((await tx.get(r)).exists()) throw new Error('already-reversed');
    // Free the operation number so the corrected payment can be recorded again.
    const lock = reference ? doc(db, F.transactionRefs, referenceKey(reference)) : null;
    const held = lock ? await tx.get(lock) : null;

    group.forEach(({ id, ...original }, i) => {
      tx.set(reversalRefs[i], { ...original, amount: -original.amount, reversalOf: id, reason, recordedBy: adminUid });
    });
    if (lock && held?.exists() && held.data().requestId === (requestId ?? null)) tx.delete(lock);
    tx.set(account, { version: version + 1 });
    tx.set(doc(collection(db, F.log)), {
      action: 'payment-reversed', byUid: adminUid, refId: paymentId,
      details: { apartmentId, reason, payments: group.map((p) => p.id) }, at: new Date().toISOString(),
    });
  });
}

export async function reverseExpense(db: Firestore, expenseId: string, adminUid: string, reason: string) {
  if (!reason.trim()) throw new Error('reason-required');
  await runTransaction(db, async (tx) => {
    const original = (await tx.get(doc(db, COLLECTIONS.expenses, expenseId))).data();
    if (!original || original.reversalOf) throw new Error('expense-not-reversible');
    const reversal = doc(db, COLLECTIONS.expenses, `${expenseId}_reversal`);
    if ((await tx.get(reversal)).exists()) throw new Error('already-reversed');
    tx.set(reversal, { ...original, amount: -original.amount, reversalOf: expenseId, reason, recordedBy: adminUid });
    tx.set(doc(collection(db, F.log)), {
      action: 'expense-reversed', byUid: adminUid, refId: expenseId, details: { reason }, at: new Date().toISOString(),
    });
  });
}
