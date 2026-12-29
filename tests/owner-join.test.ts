import { readFileSync } from 'node:fs';
import { afterAll, beforeAll, beforeEach, test } from 'vitest';
import { assertFails, assertSucceeds, initializeTestEnvironment, RulesTestEnvironment } from '@firebase/rules-unit-testing';
import { collection, doc, getDoc, getDocs, query, setDoc, updateDoc, where, writeBatch } from 'firebase/firestore';

let env: RulesTestEnvironment;
const db = (uid: string) => env.authenticatedContext(uid, { email: uid + '@example.com' }).firestore() as any;
const request = (uid: string) => ({ name: uid, phone: '01012345678', email: uid + '@example.com', apartmentId: 'a1', status: 'pending' });
beforeAll(async () => {
  env = await initializeTestEnvironment({ projectId: 'demo-bm', firestore: { rules: readFileSync('firestore.rules', 'utf8') } });
});
afterAll(() => env.cleanup());
beforeEach(async () => {
  await env.clearFirestore();
  await env.withSecurityRulesDisabled(async c => {
    const d = c.firestore() as any;
    await setDoc(doc(d, 'users/admin'), { name: 'Admin', role: 'admin', apartmentId: null });
    await setDoc(doc(d, 'apartments/a1'), { number: '1', floorId: 'f1', ownerUid: null });
    await setDoc(doc(d, 'apartments/a2'), { number: '2', floorId: 'f1', ownerUid: 'other' });
    await setDoc(doc(d, 'users/other'), { name: 'Other', role: 'owner', apartmentId: 'a2' });
    await setDoc(doc(d, 'expenses/e1'), { description: 'expense' });
  });
});
test('applicant can request vacant apartment but cannot read private data or assign role', async () => {
  const d = db('new');
  await assertSucceeds(getDocs(query(collection(d, 'apartments'), where('ownerUid', '==', null))));
  await assertFails(getDocs(collection(d, 'apartments')));
  await assertFails(getDoc(doc(d, 'apartments/a2')));
  await assertFails(getDoc(doc(d, 'expenses/e1')));
  await assertFails(setDoc(doc(d, 'users/new'), { name: 'new', role: 'admin', apartmentId: null }));
  await assertFails(setDoc(doc(d, 'joinRequests/new'), { ...request('new'), status: 'approved' }));
  await assertFails(setDoc(doc(d, 'joinRequests/new'), { ...request('new'), apartmentId: 'a2' }));
  await assertSucceeds(setDoc(doc(d, 'joinRequests/new'), request('new')));
  await assertFails(updateDoc(doc(d, 'joinRequests/new'), { status: 'approved' }));
  await assertFails(getDoc(doc(d, 'expenses/e1')));
});
function approve(d: any, uid: string) {
  const b = writeBatch(d);
  b.set(doc(d, 'users/' + uid), { name: uid, phone: '01012345678', role: 'owner', apartmentId: 'a1' });
  b.update(doc(d, 'apartments/a1'), { ownerUid: uid });
  b.update(doc(d, 'joinRequests/' + uid), { status: 'approved', reason: '' });
  return b.commit();
}
test('approval links atomically and grants access', async () => {
  const d = db('new'), admin = db('admin');
  await assertSucceeds(setDoc(doc(d, 'joinRequests/new'), request('new')));
  await assertFails(updateDoc(doc(admin, 'joinRequests/new'), { status: 'approved' }));
  await assertSucceeds(approve(admin, 'new'));
  await assertSucceeds(getDoc(doc(d, 'expenses/e1')));
  await assertSucceeds(getDoc(doc(d, 'apartments/a1')));
});
test('rejection leaves apartment free and applicant blocked', async () => {
  const d = db('new'), admin = db('admin');
  await assertSucceeds(setDoc(doc(d, 'joinRequests/new'), request('new')));
  await assertSucceeds(updateDoc(doc(admin, 'joinRequests/new'), { status: 'rejected', reason: 'رفض' }));
  await assertFails(getDoc(doc(d, 'expenses/e1')));
  await assertFails(approve(admin, 'new'));
  await assertSucceeds(getDocs(query(collection(d, 'apartments'), where('ownerUid', '==', null))));
});
test('two requests cannot both claim the same apartment', async () => {
  await assertSucceeds(setDoc(doc(db('one'), 'joinRequests/one'), request('one')));
  await assertSucceeds(setDoc(doc(db('two'), 'joinRequests/two'), request('two')));
  const admin = db('admin');
  await assertSucceeds(approve(admin, 'one'));
  await assertFails(approve(admin, 'two'));
  await assertFails(getDoc(doc(db('two'), 'expenses/e1')));
  await assertFails(getDoc(doc(db('two'), 'apartments/a1')));
});
