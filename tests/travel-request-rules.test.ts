import { readFileSync } from 'node:fs';
import { afterAll, beforeAll, beforeEach, test } from 'vitest';
import { assertFails, assertSucceeds, initializeTestEnvironment, type RulesTestEnvironment } from '@firebase/rules-unit-testing';
import { doc, getDoc, setDoc, updateDoc } from 'firebase/firestore';

let env: RulesTestEnvironment;
beforeAll(async () => {
  env = await initializeTestEnvironment({ projectId: 'demo-bm', firestore: { rules: readFileSync('firestore.rules', 'utf8') } });
});
afterAll(async () => { await env.cleanup(); });
beforeEach(async () => {
  await env.clearFirestore();
  await env.withSecurityRulesDisabled(async (ctx) => {
    const db = ctx.firestore();
    await setDoc(doc(db, 'users/owner'), { role: 'owner', apartmentId: 'a1' });
    await setDoc(doc(db, 'users/other'), { role: 'owner', apartmentId: 'a2' });
    await setDoc(doc(db, 'users/admin'), { role: 'admin', apartmentId: null });
  });
});
const db = (uid: string) => env.authenticatedContext(uid).firestore();
const request = { apartmentId: 'a1', ownerUid: 'owner', fromDate: '2026-01-01', toDate: '2026-02-28', status: 'pending' };
test('owner can request but cannot approve or read another owner request', async () => {
  const ref = doc(db('owner'), 'travelRequests/r1');
  await assertSucceeds(setDoc(ref, request));
  await assertFails(updateDoc(ref, { status: 'approved' }));
  await assertFails(getDoc(doc(db('other'), 'travelRequests/r1')));
  await assertFails(setDoc(doc(db('owner'), 'travelRequests/r2'), { ...request, status: 'approved' }));
  await assertFails(setDoc(doc(db('owner'), 'travelRequests/r3'), { ...request, apartmentId: 'a2' }));
  await assertSucceeds(updateDoc(doc(db('admin'), 'travelRequests/r1'), { status: 'approved' }));
  await assertSucceeds(getDoc(ref));
});
test('invalid date ranges are rejected', async () => {
  await assertFails(setDoc(doc(db('owner'), 'travelRequests/r1'), { ...request, fromDate: '2026-03-01' }));
  await assertFails(setDoc(doc(db('owner'), 'travelRequests/r2'), { ...request, fromDate: '2026-01-15' }));
});
