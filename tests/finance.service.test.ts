// Runs the finance service against the emulators with A's real security rules.
import { readFileSync } from 'node:fs';
import { afterAll, beforeAll, beforeEach, expect, test, vi } from 'vitest';
import { initializeTestEnvironment, type RulesTestEnvironment } from '@firebase/rules-unit-testing';
import { doc, setDoc } from 'firebase/firestore';
import { addMonths, currentPeriod } from '../src/finance/logic';
import * as finance from '../src/finance/service';

// Transactions against a cold emulator can exceed Vitest's 5s default.
vi.setConfig({ testTimeout: 30_000, hookTimeout: 30_000 });

let env: RulesTestEnvironment;
const clients = new Map<string, any>();
const db = (uid: string) => {
  if (!clients.has(uid)) clients.set(uid, env.authenticatedContext(uid).firestore());
  return clients.get(uid);
};
const now = currentPeriod();
const start = addMonths(now, -2);
const cash = (amount: number) => ({ amount, paidAt: `${now}-01`, method: 'cash' as const });
const wallet = (reference: string) => ({ ...cash(10_000), method: 'instapay' as const, reference });

beforeAll(async () => {
  env = await initializeTestEnvironment({
    projectId: 'demo-bm-finance', // separate from rules.test.ts, which clears its own data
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
  });
  await finance.saveSettings(db('admin'), 'admin', start);
});

const due = async () => (await finance.getStatement(db('o1'), 'a1', 'o1')).totalDue;

test('pending request changes nothing until approved', async () => {
  const id = await finance.requestPayment(db('o1'), 'a1', 'o1', wallet('100'));
  expect(await due()).toBe(30_000);
  await finance.approvePayment(db('admin'), id, 'admin');
  expect(await due()).toBe(20_000);
  await expect(finance.approvePayment(db('admin'), id, 'admin')).rejects.toThrow('request-not-pending');
});

test('duplicate operation number is blocked, and freed by rejection', async () => {
  const id = await finance.requestPayment(db('o1'), 'a1', 'o1', wallet('200'));
  await expect(finance.requestPayment(db('o1'), 'a1', 'o1', wallet('200'))).rejects.toThrow();
  await expect(finance.recordPayment(db('admin'), 'a1', 'admin', wallet('200'))).rejects.toThrow('duplicate-reference');
  await finance.rejectPayment(db('admin'), id, 'admin', 'wrong amount');
  await finance.requestPayment(db('o1'), 'a1', 'o1', wallet('200'));
});

test('direct advance payment and totals', async () => {
  await finance.recordPayment(db('admin'), 'a1', 'admin', cash(50_000));
  const s = await finance.getStatement(db('admin'), 'a1');
  expect([s.totalDue, s.advance]).toEqual([0, 20_000]);
  await finance.addExpense(db('admin'), 'admin', { description: 'x', category: 'y', amount: 12_000, spentAt: `${now}-01` });
  expect(await finance.getTotals(db('admin'))).toEqual({ revenue: 50_000, expenses: 12_000, net: 38_000 });
});

test('travel exemption is created and controlled by admin only', async () => {
  await expect(finance.requestExemption(db('o1'), 'a1', 'o1', start, now)).rejects.toThrow();
  expect(await due()).toBe(30_000);
  await finance.recordExemption(db('admin'), 'admin', 'a1', 'o1', start, now);
  expect(await due()).toBe(0);
  const { getDocs, collection, query, where } = await import('firebase/firestore');
  const records = await getDocs(query(collection(db('admin'), 'travelRequests'), where('apartmentId', '==', 'a1')));
  const id = records.docs[0].id;
  await finance.endExemption(db('admin'), id, 'admin', start);
  expect(await due()).toBe(20_000);
  await finance.recordExemption(db('admin'), 'admin', 'a1', 'o1', now, now);
  expect(await due()).toBe(10_000);
});
