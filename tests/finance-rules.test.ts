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

test('owner travel dates must be valid and ordered', async () => {
  const r = { apartmentId: 'a1', ownerUid: 'o1', status: 'pending' };
  const d = db('o1');
  await assertFails(setDoc(doc(d, 'travelRequests/bad'), { ...r, fromDate: 'x', toDate: 'y' }));
  await assertFails(setDoc(doc(d, 'travelRequests/rev'), { ...r, fromDate: '2027-02-01', toDate: '2027-01-01' }));
});
