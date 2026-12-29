import { readFileSync } from 'node:fs';
import { afterAll, beforeAll, beforeEach, test } from 'vitest';
import { assertFails, assertSucceeds, initializeTestEnvironment, RulesTestEnvironment } from '@firebase/rules-unit-testing';
import { collection, deleteDoc, doc, getDoc, getDocs, query, serverTimestamp, setDoc, updateDoc, where, writeBatch } from 'firebase/firestore';
import { getBytes, ref, uploadString } from 'firebase/storage';

let env: RulesTestEnvironment;
const db = (uid: string) => env.authenticatedContext(uid).firestore() as any;
const st = (uid: string) => env.authenticatedContext(uid).storage() as any;

beforeAll(async () => {
  env = await initializeTestEnvironment({
    projectId: 'demo-bm',
    firestore: { rules: readFileSync('firestore.rules', 'utf8') },
    storage: { rules: readFileSync('storage.rules', 'utf8') },
  });
});
afterAll(() => env.cleanup());

beforeEach(async () => {
  await env.clearFirestore();
  await env.withSecurityRulesDisabled(async (c) => {
    const d = c.firestore() as any;
    await setDoc(doc(d, 'users/admin'), { name: 'A', role: 'admin', apartmentId: null });
    for (const n of ['1', '2']) {
      await setDoc(doc(d, `users/o${n}`), { name: n, role: 'owner', apartmentId: `a${n}` });
      await setDoc(doc(d, `apartments/a${n}`), { floorId: 'f1', number: n, ownerUid: `o${n}` });
      await setDoc(doc(d, `payments/p${n}`), { apartmentId: `a${n}`, amount: 100 });
      await setDoc(doc(d, `expenses/e${n}`), { description: 'مصروف', category: 'نظافة', amount: 500, spentAt: '2026-12-01' });
      await uploadString(ref(c.storage() as any, `apartments/a${n}/x.txt`), 'x');
    }
  });
});

test('owner reads only their own apartment data', async () => {
  const d = db('o1');
  await assertSucceeds(getDoc(doc(d, 'apartments/a1')));
  await assertSucceeds(getDocs(query(collection(d, 'payments'), where('apartmentId', '==', 'a1'))));
  await assertFails(getDoc(doc(d, 'apartments/a2')));
  await assertFails(getDoc(doc(d, 'payments/p2')));
  await assertFails(getDocs(collection(d, 'payments')));
  await assertFails(getDoc(doc(d, 'users/o2')));
});

test('owner cannot change apartment, role or payments', async () => {
  const d = db('o1');
  await assertFails(updateDoc(doc(d, 'users/o1'), { apartmentId: 'a2' }));
  await assertFails(updateDoc(doc(d, 'users/o1'), { role: 'admin' }));
  await assertFails(updateDoc(doc(d, 'payments/p1'), { amount: 0 }));
});

test('a self-registered account cannot make itself an admin', async () => {
  await assertFails(setDoc(doc(db('stranger'), 'users/stranger'), { name: 'S', role: 'admin', apartmentId: null }));
});

test('audit log is admin-only and append-only', async () => {
  const admin = db('admin');
  const entry = { action: 'floor.add', byUid: 'admin', refId: 'f1', details: '1', at: serverTimestamp() };
  await assertSucceeds(setDoc(doc(admin, 'auditLog/l1'), entry));
  await assertFails(updateDoc(doc(admin, 'auditLog/l1'), { details: '2' }));
  await assertFails(deleteDoc(doc(admin, 'auditLog/l1')));
  await assertFails(setDoc(doc(admin, 'auditLog/l2'), { ...entry, byUid: 'o1' }));
  await assertFails(setDoc(doc(db('o1'), 'auditLog/l3'), { ...entry, byUid: 'o1' }));
  await assertFails(getDoc(doc(db('o1'), 'auditLog/l1')));
});

test('admin unlinks an owner, who then loses access', async () => {
  const batch = writeBatch(db('admin'));
  batch.update(doc(db('admin'), 'apartments/a1'), { ownerUid: null });
  await assertFails(deleteDoc(doc(db('admin'), 'users/o1')));
  const admin = db('admin');
  const unlink = writeBatch(admin);
  unlink.update(doc(admin, 'apartments/a1'), { ownerUid: null });
  unlink.delete(doc(admin, 'users/o1'));
  await assertSucceeds(unlink.commit());
  await assertFails(getDoc(doc(db('o1'), 'apartments/a1')));
  await assertFails(getDoc(doc(db('o1'), 'payments/p1')));
});

test('all owners can read shared building expenses, but only admins can write', async () => {
  const owner = db('o1');
  const admin = db('admin');
  const rows = await assertSucceeds(getDocs(collection(owner, 'expenses')));
  if (rows.size !== 2) throw new Error('owners should see all building expenses');
  await assertFails(setDoc(doc(owner, 'expenses/owner-added'), {
    description: 'غير مصرح', category: 'أخرى', amount: 100, spentAt: '2026-12-01',
  }));
  await assertSucceeds(setDoc(doc(admin, 'expenses/admin-added'), {
    description: 'مسموح', category: 'نظافة', amount: 100, spentAt: '2026-12-01',
  }));
});

test('travel exemptions are admin-controlled and owners read only their apartment', async () => {
  const owner = db('o1');
  const admin = db('admin');
  const r = { ownerUid: 'o1', fromDate: '2027-01-01', toDate: '2027-01-31', status: 'approved' };
  await assertFails(setDoc(doc(owner, 'travelRequests/owner-created'), { ...r, apartmentId: 'a1' }));
  await assertSucceeds(setDoc(doc(admin, 'travelRequests/admin-created'), { ...r, apartmentId: 'a1' }));
  await assertSucceeds(getDoc(doc(owner, 'travelRequests/admin-created')));
  await assertFails(getDoc(doc(db('o2'), 'travelRequests/admin-created')));
  await assertFails(setDoc(doc(owner, 'travelRequests/owner-edited'), { ...r, apartmentId: 'a1' }));
});

test('admin cannot break one owner / one apartment', async () => {
  const d = db('admin');
  await assertFails(updateDoc(doc(d, 'users/o1'), { apartmentId: 'a2' }));
  await assertFails(updateDoc(doc(d, 'apartments/a2'), { ownerUid: 'o1' }));
  await assertFails(setDoc(doc(d, 'users/o3'), { name: '3', role: 'owner', apartmentId: 'a1' }));
  const ok = writeBatch(d);
  ok.set(doc(d, 'apartments/a3'), { floorId: 'f1', number: '3', ownerUid: 'o3' });
  ok.set(doc(d, 'users/o3'), { name: '3', role: 'owner', apartmentId: 'a3' });
  await assertSucceeds(ok.commit());
});

test('unregistered user gets nothing', async () => {
  await assertFails(getDoc(doc(db('stranger'), 'apartments/a1')));
});

test('storage is isolated per apartment', async () => {
  await assertSucceeds(getBytes(ref(st('o1'), 'apartments/a1/x.txt')));
  await assertFails(getBytes(ref(st('o1'), 'apartments/a2/x.txt')));
  await assertFails(uploadString(ref(st('o1'), 'apartments/a1/y.txt'), 'y'));
});

test('owner adds a proof image to own apartment only, without replacing it', async () => {
  const image = { contentType: 'image/png' };
  const name = `proof-${Date.now()}`;
  await assertFails(uploadString(ref(st('o1'), `apartments/a2/${name}`), 'x', 'raw', image));
  await assertSucceeds(uploadString(ref(st('o1'), `apartments/a1/${name}`), 'x', 'raw', image));
  await assertFails(uploadString(ref(st('o1'), `apartments/a1/${name}`), 'z', 'raw', image));
});

test('admins can manage invoices across apartments; owners cannot read other apartments or upload non-images', async () => {
  const admin = st('admin');
  const owner = st('o1');
  await assertSucceeds(getBytes(ref(admin, 'apartments/a2/x.txt')));
  await assertFails(getBytes(ref(owner, 'apartments/a2/x.txt')));
  await assertSucceeds(uploadString(ref(admin, 'apartments/a2/invoice.png'), 'invoice', 'raw', { contentType: 'image/png' }));
  await assertFails(uploadString(ref(owner, 'apartments/a1/not-an-image.txt'), 'text', 'raw', { contentType: 'text/plain' }));
});
