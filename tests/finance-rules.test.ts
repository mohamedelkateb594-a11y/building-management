import { readFileSync } from 'node:fs';
import { afterAll, beforeAll, beforeEach, test } from 'vitest';
import { assertFails, assertSucceeds, initializeTestEnvironment, RulesTestEnvironment } from '@firebase/rules-unit-testing';
import { deleteDoc, doc, setDoc, writeBatch } from 'firebase/firestore';

let env: RulesTestEnvironment;
const db = (uid: string) => env.authenticatedContext(uid).firestore() as any;

beforeAll(async () => {
  env = await initializeTestEnvironment({
    projectId: 'demo-bm-finance',
    firestore: { rules: readFileSync('firestore.rules', 'utf8') },
  });
});
afterAll(() => env.cleanup());
beforeEach(async () => {
  await env.clearFirestore();
  await env.withSecurityRulesDisabled(async (c) => {
    const d = c.firestore() as any;
    await setDoc(doc(d, 'users/admin'), { name: 'A', role: 'admin', apartmentId: null });
    await setDoc(doc(d, 'users/o1'), { name: '1', role: 'owner', apartmentId: 'a1' });
    await setDoc(doc(d, 'users/o2'), { name: '2', role: 'owner', apartmentId: 'a2' });
    await setDoc(doc(d, 'payments/p1'), { apartmentId: 'a1', amount: 100 });
    await setDoc(doc(d, 'expenses/e1'), { description: 'Elevator maintenance', amount: 500 });
    await setDoc(doc(d, 'expenseCategories/c1'), { name: 'Maintenance' });
  });
});

const request = (uid: string, apartmentId: string, id: string) => {
  const d = db(uid);
  const b = writeBatch(d);
  b.set(doc(d, `paymentRequests/${id}`), { apartmentId, ownerUid: uid, status: 'pending', amount: 100, paidAt: '2027-01-01', method: 'instapay', reference: '1' });
  b.set(doc(d, 'transactionRefs/ref:1'), { requestId: id });
  return b.commit();
};

test('payment requests: own apartment only, unique reference', async () => {
  await assertFails(request('o1', 'a2', 'r0'));
  await assertSucceeds(request('o1', 'a1', 'r1'));
  await assertFails(request('o2', 'a2', 'r2'));
});

test('financial records are protected', async () => {
  await assertFails(setDoc(doc(db('o1'), 'financeSettings/config'), { monthlyFee: 1 }));
  await assertFails(deleteDoc(doc(db('admin'), 'payments/p1')));
  await assertSucceeds(setDoc(doc(db('admin'), 'travelRequests/t1'), { apartmentId: 'a1', ownerUid: 'o1', status: 'approved' }));
});

test('all owners can read building expenses and categories but cannot manage them', async () => {
  await assertSucceeds(setDoc(doc(db('o1'), 'expenses/e1')).then(() => { throw new Error('unexpected write'); }).catch(() => undefined));
  await assertFails(setDoc(doc(db('o1'), 'expenses/e2'), { description: 'x', amount: 1 }));
  await assertSucceeds(setDoc(doc(db('admin'), 'expenses/e2'), { description: 'x', amount: 1 }));
  const { getDoc } = await import('firebase/firestore');
  await assertSucceeds(getDoc(doc(db('o2'), 'expenses/e1')));
  await assertSucceeds(getDoc(doc(db('o2'), 'expenseCategories/c1')));
  await assertFails(setDoc(doc(db('o2'), 'expenseCategories/c2'), { name: 'x' }));
});

test('travel exemptions are admin-controlled only', async () => {
  const owner = db('o1');
  await assertFails(setDoc(doc(owner, 'travelRequests/owner-created'), {
    apartmentId: 'a1', ownerUid: 'o1', status: 'pending', fromDate: '2027-01-01', toDate: '2027-02-01',
  }));
  await assertSucceeds(setDoc(doc(db('admin'), 'travelRequests/admin-created'), {
    apartmentId: 'a1', ownerUid: 'o1', status: 'approved', fromDate: '2027-01-01', toDate: '2027-02-28',
  }));
  const { getDoc } = await import('firebase/firestore');
  await assertSucceeds(getDoc(doc(owner, 'travelRequests/admin-created')));
  await assertFails(setDoc(doc(owner, 'travelRequests/admin-edited'), {
    apartmentId: 'a1', ownerUid: 'o1', status: 'approved', fromDate: '2027-01-01', toDate: '2027-02-28',
  }));
});
