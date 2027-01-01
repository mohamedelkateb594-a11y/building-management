// Firestore side of the finance system. Nothing here deletes a financial record.
// (The only delete frees the duplicate-number lock of a rejected request.)
import {
  collection, doc, getDocFromServer, getDocsFromServer, query, runTransaction, setDoc, where,
  writeBatch, type Firestore, type Transaction,
} from 'firebase/firestore';
import { COLLECTIONS, type Subscription, type TravelRequest } from '../models';
import {
  allocate, addMonths, buildStatement, cleanPayment, currentPeriod, exemptionDates, periodsBetween,
  referenceKey, subscriptionId, totals,
} from './logic';
import {
  DEFAULT_MONTHLY_FEE, FINANCE_COLLECTIONS as F, MAX_ADVANCE_MONTHS,
  type ExpenseRecord, type FinanceSettings, type PaymentInput, type PaymentRecord, type PaymentRequest,
} from './types';

const now = () => new Date().toISOString();

function log(db: Firestore, tx: Transaction, action: string, byUid: string, refId: string, details: object) {
  tx.set(doc(collection(db, F.log)), { action, byUid, refId, details, at: now() });
}

export async function getSettings(db: Firestore): Promise<FinanceSettings> {
  const snap = await getDocFromServer(doc(db, F.settings, 'config'));
  if (!snap.exists()) throw new Error('finance-not-configured');
  return snap.data() as FinanceSettings;
}

export function saveSettings(db: Firestore, adminUid: string, startPeriod: string, monthlyFee = DEFAULT_MONTHLY_FEE) {
  periodsBetween(startPeriod, startPeriod);
  if (!Number.isSafeInteger(monthlyFee) || monthlyFee <= 0) throw new Error('invalid-amount');
  return runTransaction(db, async (tx) => {
    const ref = doc(db, F.settings, 'config');
    const existing = await tx.get(ref);
    // New subscriptions start this month, never in the previous month.
    // Existing settings and historical charges are not silently migrated.
    const effectiveStart = !existing.exists() && startPeriod < currentPeriod() ? currentPeriod() : startPeriod;
    tx.set(ref, { startPeriod: effectiveStart, monthlyFee }, { merge: true });
    log(db, tx, 'settings-saved', adminUid, 'config', { startPeriod: effectiveStart, monthlyFee });
  });
}

/** Creates missing subscriptions up to the current month. Safe to run repeatedly (admin only). */
export async function generateSubscriptions(db: Firestore, apartmentIds: string[]) {
  const settings = await getSettings(db);
  const periods = periodsBetween(settings.startPeriod, currentPeriod());
  for (const apartmentId of apartmentIds) {
    const apartment = (await getDocFromServer(doc(db, COLLECTIONS.apartments, apartmentId))).data();
    const have = new Set((await byApartment<Subscription>(db, COLLECTIONS.subscriptions, apartmentId)).map((s) => s.period));
    const missing = periods.filter((p) => !have.has(p));
    // Two admin sessions may generate the same month concurrently. Re-read inside
    // the transaction so a retry never overwrites an already-created charge.
    for (let i = 0; i < missing.length; i += 100) {
      const chunk = missing.slice(i, i + 100);
      await runTransaction(db, async (tx) => {
        const refs = chunk.map(period => doc(db, COLLECTIONS.subscriptions, subscriptionId(apartmentId, period)));
        const existing = await Promise.all(refs.map(ref => tx.get(ref)));
        existing.forEach((snap, index) => {
          if (!snap.exists()) tx.set(refs[index], { apartmentId, period: chunk[index], amount: apartment?.monthlyRate !== undefined && apartment?.rateFrom && chunk[index] >= apartment.rateFrom ? apartment.monthlyRate : settings.monthlyFee });
        });
      });
    }
  }
}

async function byApartment<T>(db: Firestore, name: string, apartmentId: string, ownerUid?: string): Promise<T[]> {
  const filters = [where('apartmentId', '==', apartmentId), ...(ownerUid ? [where('ownerUid', '==', ownerUid)] : [])];
  return (await getDocsFromServer(query(collection(db, name), ...filters))).docs.map((d) => d.data() as T);
}

/** Pass ownerUid when the caller is the owner (required by the travelRequests read rule). */
export async function getStatement(db: Firestore, apartmentId: string, ownerUid?: string, through?: string) {
  const [settings, subscriptions, payments, requests] = await Promise.all([
    getSettings(db),
    byApartment<Subscription>(db, COLLECTIONS.subscriptions, apartmentId),
    byApartment<PaymentRecord>(db, COLLECTIONS.payments, apartmentId),
    byApartment<TravelRequest>(db, COLLECTIONS.travelRequests, apartmentId, ownerUid),
  ]);
  const apartment = (await getDocFromServer(doc(db, COLLECTIONS.apartments, apartmentId))).data();
  return buildStatement({ apartmentId, settings, current: currentPeriod(), through, subscriptions, payments, requests, rate: apartment });
}

export async function requestPayment(db: Firestore, apartmentId: string, ownerUid: string, input: PaymentInput) {
  const data = cleanPayment(input);
  const request = doc(collection(db, F.paymentRequests));
  const batch = writeBatch(db);
  batch.set(request, { ...data, apartmentId, ownerUid, status: 'pending' } satisfies PaymentRequest);
  // Rules must allow owners to create (never update) this lock: a duplicate then fails the whole batch.
  if (data.reference) batch.set(doc(db, F.transactionRefs, referenceKey(data.reference)), { requestId: request.id });
  await batch.commit();
  return request.id;
}

/** Prepare allocation outside the Firestore transaction; transaction callbacks must not perform external reads. */
async function preparePayment(
  db: Firestore, apartmentId: string, data: PaymentInput, selected?: string[],
) {
  const account = await getDocFromServer(doc(db, F.accounts, apartmentId));
  const expectedVersion: number = account.data()?.version ?? 0;
  const horizon = addMonths(currentPeriod(), MAX_ADVANCE_MONTHS);
  const through = [horizon, ...(selected ?? [])].sort().at(-1)!;
  if (through > horizon) throw new Error('month-too-far-ahead');
  const [statement, subscriptions] = await Promise.all([
    getStatement(db, apartmentId, undefined, through),
    byApartment<Subscription>(db, COLLECTIONS.subscriptions, apartmentId),
  ]);
  const parts = allocate(statement.lines, data.amount, selected);
  const existing = new Set(subscriptions.map((item) => item.period));
  const amounts = new Map(statement.lines.map((line) => [line.period, line.amount]));
  return { expectedVersion, parts, existing, amounts };
}

/** All Firestore reads happen before the first write in the transaction. */
function applyPayment(
  db: Firestore, tx: Transaction, apartmentId: string, data: PaymentInput, adminUid: string,
  prepared: Awaited<ReturnType<typeof preparePayment>>, requestId?: string,
) {
  const account = doc(db, F.accounts, apartmentId);
  return tx.get(account).then((snapshot) => {
    const version: number = snapshot.data()?.version ?? 0;
    if (version !== prepared.expectedVersion) throw new Error('payment-data-changed-retry');
    for (const part of prepared.parts) {
      const subId = subscriptionId(apartmentId, part.period);
      if (!prepared.existing.has(part.period)) {
        const amount = prepared.amounts.get(part.period);
        if (amount === undefined) throw new Error('subscription-amount-missing');
        tx.set(doc(db, COLLECTIONS.subscriptions, subId), { apartmentId, period: part.period, amount });
      }
      const record: PaymentRecord = {
        apartmentId, subscriptionId: subId, amount: part.amount, paidAt: data.paidAt, method: data.method,
        recordedBy: adminUid, ...(data.notes ? { notes: data.notes } : {}), ...(data.reference ? { reference: data.reference } : {}), ...(requestId ? { requestId } : {}),
        ...(data.proofPath ? { proofPath: data.proofPath } : {}),
      };
      tx.set(doc(collection(db, COLLECTIONS.payments)), record);
    }
    tx.set(account, { version: version + 1 });
    log(db, tx, requestId ? 'payment-approved' : 'payment-recorded', adminUid, requestId ?? apartmentId,
      { apartmentId, total: data.amount, parts: prepared.parts });
  });
}

export async function approvePayment(db: Firestore, requestId: string, adminUid: string, selected?: string[]) {
  const requestRef = doc(db, F.paymentRequests, requestId);
  const initial = (await getDocFromServer(requestRef)).data() as PaymentRequest | undefined;
  if (initial?.status !== 'pending') throw new Error('request-not-pending');
  const data = cleanPayment(initial);
  const prepared = await preparePayment(db, initial.apartmentId, data, selected);
  return runTransaction(db, async (tx) => {
    const requestSnap = await tx.get(requestRef);
    const request = requestSnap.data() as PaymentRequest | undefined;
    if (request?.status !== 'pending') throw new Error('request-not-pending');
    if (data.reference) {
      const lock = await tx.get(doc(db, F.transactionRefs, referenceKey(data.reference)));
      if (lock.data()?.requestId !== requestId) throw new Error('duplicate-reference');
    }
    await applyPayment(db, tx, initial.apartmentId, data, adminUid, prepared, requestId);
    tx.update(requestRef, { status: 'approved' });
  });
}

export function rejectPayment(db: Firestore, requestId: string, adminUid: string, reason = '') {
  return runTransaction(db, async (tx) => {
    const ref = doc(db, F.paymentRequests, requestId);
    const request = (await tx.get(ref)).data() as PaymentRequest | undefined;
    if (request?.status !== 'pending') throw new Error('request-not-pending');
    const lockRef = request.reference ? doc(db, F.transactionRefs, referenceKey(request.reference)) : null;
    const owns = lockRef && (await tx.get(lockRef)).data()?.requestId === requestId;
    tx.update(ref, { status: 'rejected', rejectReason: reason });
    if (lockRef && owns) tx.delete(lockRef);
    log(db, tx, 'payment-rejected', adminUid, requestId, { reason });
  });
}

/** Direct payment recorded by the admin on the owner's behalf. */
export async function recordPayment(db: Firestore, apartmentId: string, adminUid: string, input: PaymentInput, selected?: string[]) {
  const data = cleanPayment(input);
  const prepared = await preparePayment(db, apartmentId, data, selected);
  return runTransaction(db, async (tx) => {
    const lockRef = data.reference ? doc(db, F.transactionRefs, referenceKey(data.reference)) : null;
    if (lockRef && (await tx.get(lockRef)).exists()) throw new Error('duplicate-reference');
    await applyPayment(db, tx, apartmentId, data, adminUid, prepared);
    if (lockRef) tx.set(lockRef, { requestId: null });
  });
}

/** Admin records an approved exemption directly. */
export function recordExemption(db: Firestore, adminUid: string, apartmentId: string, ownerUid: string, from: string, to: string) {
  const effectiveFrom = from < currentPeriod() ? currentPeriod() : from;
  if (effectiveFrom > to) throw new Error('exemption-historical');
  const request: TravelRequest = { apartmentId, ownerUid, ...exemptionDates(effectiveFrom, to), status: 'approved' };
  const ref = doc(collection(db, COLLECTIONS.travelRequests));
  return runTransaction(db, async (tx) => {
    const account = doc(db, F.accounts, apartmentId);
    const version: number = (await tx.get(account)).data()?.version ?? 0;
    tx.set(ref, request);
    tx.set(account, { version: version + 1 });
    log(db, tx, 'exemption-recorded', adminUid, ref.id, request);
  });
}

function updateExemption(
  db: Firestore, id: string, adminUid: string, action: string,
  change: (current: TravelRequest) => Partial<TravelRequest>,
) {
  return runTransaction(db, async (tx) => {
    const ref = doc(db, COLLECTIONS.travelRequests, id);
    const before = (await tx.get(ref)).data() as TravelRequest | undefined;
    if (!before) throw new Error('exemption-not-found');
    const account = doc(db, F.accounts, before.apartmentId);
    const version: number = (await tx.get(account)).data()?.version ?? 0;
    const after = change(before);
    const month = currentPeriod();
    const oldFrom = before.fromDate.slice(0, 7);
    const oldTo = before.toDate.slice(0, 7);
    // Preserve the approved historical portion. Changes only affect this month onward.
    if (oldFrom < month) {
      const historicalTo = oldTo < month ? oldTo : addMonths(month, -1);
      if (oldTo < month) throw new Error('exemption-historical');
      tx.update(ref, exemptionDates(oldFrom, historicalTo));
      if (after.status !== 'rejected') {
        const next = { ...before, ...after };
        const from = next.fromDate.slice(0, 7) < month ? month : next.fromDate.slice(0, 7);
        const to = next.toDate.slice(0, 7);
        if (from <= to) tx.set(doc(collection(db, COLLECTIONS.travelRequests)), { ...next, ...exemptionDates(from, to) });
      }
    } else {
      const next = { ...after };
      if (next.fromDate && next.fromDate.slice(0, 7) < month) {
        if (!next.toDate || next.toDate.slice(0, 7) < month) throw new Error('exemption-historical');
        Object.assign(next, exemptionDates(month, next.toDate.slice(0, 7)));
      }
      tx.update(ref, next);
    }
    tx.set(account, { version: version + 1 });
    log(db, tx, action, adminUid, id, { before, after });
  });
}

/** Edit or extend an approved exemption. */
export const changeExemption = (db: Firestore, id: string, adminUid: string, from: string, to: string) =>
  updateExemption(db, id, adminUid, 'exemption-changed', (r) => {
    if (r.status !== 'approved') throw new Error('exemption-not-approved');
    return exemptionDates(from, to);
  });

/** `lastPeriod` is the last exempt month; one before the start cancels the exemption. */
export const endExemption = (db: Firestore, id: string, adminUid: string, lastPeriod: string) =>
  updateExemption(db, id, adminUid, 'exemption-ended', (r) => {
    if (r.status !== 'approved') throw new Error('exemption-not-approved');
    const from = r.fromDate.slice(0, 7);
    if (lastPeriod < from) return { status: 'rejected' };
    if (lastPeriod > r.toDate.slice(0, 7)) throw new Error('use-change-to-extend');
    return exemptionDates(from, lastPeriod);
  });

export function addExpenseCategory(db: Firestore, name: string) {
  if (!name.trim()) throw new Error('invalid-category');
  return setDoc(doc(db, F.expenseCategories, encodeURIComponent(name.trim())), { name: name.trim() });
}

export function addExpense(db: Firestore, adminUid: string, input: Omit<ExpenseRecord, 'recordedBy'>) {
  if (!Number.isSafeInteger(input.amount) || input.amount <= 0) throw new Error('invalid-amount');
  if (!input.category.trim() || !input.description.trim()) throw new Error('missing-fields');
  if (!/^\d{4}-\d{2}-\d{2}$/.test(input.spentAt)) throw new Error('invalid-date');
  const ref = doc(collection(db, COLLECTIONS.expenses));
  return runTransaction(db, async (tx) => {
    tx.set(ref, { ...input, recordedBy: adminUid });
    log(db, tx, 'expense-added', adminUid, ref.id, input);
  });
}

/** Revenue, expenses and net balance (admin only). */
export async function getTotals(db: Firestore) {
  const all = async (name: string) =>
    (await getDocsFromServer(collection(db, name))).docs.map((d) => d.data() as { amount: number });
  return totals(await all(COLLECTIONS.payments), await all(COLLECTIONS.expenses));
}

/** Submit a whole-month travel request. It has no financial effect until approved. */
export async function requestTravel(db: Firestore, apartmentId: string, ownerUid: string, from: string, to: string) {
  const dates = exemptionDates(from, to);
  const ref = doc(collection(db, COLLECTIONS.travelRequests));
  await setDoc(ref, { apartmentId, ownerUid, ...dates, status: 'pending' } satisfies TravelRequest);
  return ref.id;
}

/** Only the admin can decide a pending request. Check the current owner and
 * bump the account version so concurrent payment allocations cannot go stale. */
export function decideTravel(db: Firestore, id: string, adminUid: string, status: 'approved' | 'rejected', reason = '') {
  if (status === 'rejected' && !reason.trim()) throw new Error('reason-required');
  return runTransaction(db, async (tx) => {
    const ref = doc(db, COLLECTIONS.travelRequests, id);
    const request = (await tx.get(ref)).data() as TravelRequest | undefined;
    if (!request || request.status !== 'pending') throw new Error('request-not-pending');
    const apartment = await tx.get(doc(db, COLLECTIONS.apartments, request.apartmentId));
    if (!apartment.exists() || apartment.data().ownerUid !== request.ownerUid) throw new Error('owner-changed');
    const account = doc(db, F.accounts, request.apartmentId);
    const version = (await tx.get(account)).data()?.version ?? 0;
    tx.update(ref, { status, ...(status === 'rejected' ? { rejectReason: reason.trim() } : {}) });
    tx.set(account, { version: version + 1 });
    log(db, tx, 'travel-' + status, adminUid, id, { apartmentId: request.apartmentId, reason: reason.trim() });
  });
}

/** Building cash carried into the finance system, in signed integer piastres. */
export function saveOpeningBalance(db: Firestore, adminUid: string, openingBalance: number) {
  if (!Number.isSafeInteger(openingBalance)) throw new Error('invalid-amount');
  return runTransaction(db, async (tx) => {
    const ref = doc(db, F.settings, 'config');
    const before = await tx.get(ref);
    if (!before.exists()) throw new Error('finance-not-configured');
    log(db, tx, 'opening-balance-changed', adminUid, 'config',
      { before: before.data()?.openingBalance ?? 0, after: openingBalance });
    tx.update(ref, { openingBalance });
  });
}

/** Snapshot existing months before changing the rate, effective next month. */
export async function saveApartmentRate(db: Firestore, apartmentId: string, amount: number) {
  if (!Number.isSafeInteger(amount) || amount <= 0) throw new Error('invalid-amount');
  await generateSubscriptions(db, [apartmentId]);
  await setDoc(doc(db, COLLECTIONS.apartments, apartmentId), {
    monthlyRate: amount, rateFrom: addMonths(currentPeriod(), 1)
  }, { merge: true });
}

/** Permanent exemption changes apply from the current month. */
export async function setApartmentExempt(db: Firestore, apartmentId: string, adminUid: string, exempt: boolean) {
  await generateSubscriptions(db, [apartmentId]);
  const ref = doc(db, COLLECTIONS.apartments, apartmentId);
  return runTransaction(db, async tx => {
    const snap = await tx.get(ref);
    if (!snap.exists()) throw new Error('apartment-not-found');
    const a = snap.data();
    const settings = await tx.get(doc(db, F.settings, 'config'));
    if (!settings.exists()) throw new Error('finance-not-configured');
    const account = doc(db, F.accounts, apartmentId);
    const version = (await tx.get(account)).data()?.version ?? 0;
    const month = currentPeriod();
    const subRef = doc(db, COLLECTIONS.subscriptions, subscriptionId(apartmentId, month));
    const sub = await tx.get(subRef);
    if (!!a.paymentExempt === exempt) return;
    const previousRate = a.monthlyRate ?? settings.data().monthlyFee;
    const restoreRate = a.exemptPreviousRate ?? settings.data().monthlyFee;
    // Preserve historical months and payment records; adjust only this month's charge.
    const currentRate = sub.data()?.amount ?? (a.monthlyRate !== undefined && a.rateFrom && month >= a.rateFrom ? a.monthlyRate : settings.data().monthlyFee);
    const nextRate = exempt ? 0 : restoreRate;
    tx.set(subRef, { apartmentId, period: month, amount: nextRate });
    tx.update(ref, {
      paymentExempt: exempt,
      exemptPreviousRate: exempt ? (currentRate || previousRate) : restoreRate,
      monthlyRate: exempt ? 0 : restoreRate,
      rateFrom: currentPeriod(),
    });
    tx.set(account, { version: version + 1 });
    log(db, tx, 'apartment-exemption-changed', adminUid, apartmentId, { exempt });
  });
}


/** Save an apartment's signed opening balance in piastres and invalidate concurrent allocations. */
export function saveApartmentOpeningBalance(db: Firestore, adminUid: string, apartmentId: string, openingBalance: number) {
  if (!Number.isSafeInteger(openingBalance)) throw new Error('invalid-amount');
  return runTransaction(db, async (tx) => {
    const apartmentRef = doc(db, COLLECTIONS.apartments, apartmentId);
    const accountRef = doc(db, F.accounts, apartmentId);
    const apartment = await tx.get(apartmentRef);
    if (!apartment.exists()) throw new Error('apartment-not-found');
    const version = (await tx.get(accountRef)).data()?.version ?? 0;
    log(db, tx, 'apartment-opening-balance-changed', adminUid, apartmentId,
      { before: apartment.data()?.openingBalance ?? 0, after: openingBalance });
    tx.update(apartmentRef, { openingBalance });
    tx.set(accountRef, { version: version + 1 });
  });
}

/** One-time January 2027 reset. Keep historical records and all exemptions.
 * Refuse if any payments exist; never silently discard a resident's credit.
 */
export async function resetJanuary2027Debt(db: Firestore, adminUid: string) {
  const period = '2027-01';
  if (currentPeriod() !== period) throw new Error('reset-wrong-month');
  const [payments, apartments] = await Promise.all([
    getDocsFromServer(collection(db, COLLECTIONS.payments)),
    getDocsFromServer(collection(db, COLLECTIONS.apartments)),
  ]);
  if (!payments.empty) throw new Error('reset-payments-exist');
  if (apartments.size > 450) throw new Error('reset-too-many-apartments');
  return runTransaction(db, async tx => {
    const configRef = doc(db, F.settings, 'config');
    const config = await tx.get(configRef);
    if (!config.exists()) throw new Error('finance-not-configured');
    if (config.data().debtResetPeriod === period) throw new Error('reset-already-done');
    if (config.data().startPeriod > period) throw new Error('reset-wrong-month');
    const refs = apartments.docs.map(a => a.ref);
    const snaps = await Promise.all(refs.map(ref => tx.get(ref)));
    const accounts = refs.map(ref => doc(db, F.accounts, ref.id));
    const versions = await Promise.all(accounts.map(ref => tx.get(ref)));
    // Only resident opening debt is cleared; building cash and current charges are untouched.
    snaps.forEach((snap, i) => {
      if (!snap.exists()) throw new Error('apartment-not-found');
      tx.update(refs[i], { openingBalance: 0 });
      tx.set(accounts[i], { version: (versions[i].data()?.version ?? 0) + 1 });
    });
    tx.update(configRef, { startPeriod: period, debtResetPeriod: period });
    log(db, tx, 'resident-debt-reset', adminUid, period, { previousStart: config.data().startPeriod, apartments: refs.length });
  });
}
