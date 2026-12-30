// Reads for the screens. All financial writes and calculations go through B's src/finance.
import { collection, doc, getDoc, getDocs, query, where } from 'firebase/firestore';
import { db } from '../firebase';
import { generateSubscriptions, getSettings, getStatement } from '../finance/service';
import { FINANCE_COLLECTIONS as F, type ExpenseRecord, type FinanceSettings, type PaymentRecord, type PaymentRequest } from '../finance/types';
import { COLLECTIONS as C, type Apartment, type Floor, type Subscription, type TravelRequest, type UserProfile } from '../models';
import { ownerQueries, type Spec } from './queries';
import type { WithId } from './reports';

async function list<T>(s: Spec): Promise<WithId<T>[]> {
  const snap = await getDocs(query(collection(db, s.collection), ...s.where.map(([f, v]) => where(f, '==', v))));
  return snap.docs.map((d) => ({ ...(d.data() as T), id: d.id }));
}
const all = <T,>(name: string) => list<T>({ collection: name, where: [] });

/** null = not available yet: rules missing (A) or finance not set up. Never replaced by made-up numbers. */
const optional = <T,>(p: Promise<T>) => p.catch((e: { code?: string; message?: string }) => {
  if (e.code === 'permission-denied' || e.message === 'finance-not-configured') return null;
  throw e;
});

export async function loadOwner(profile: UserProfile, uid: string) {
  const apartmentId = profile.apartmentId!;
  const q = ownerQueries(profile, uid);
  const [apartment, settings, statement, payments, travel, paymentRequests, expenses, floors, vacant] = await Promise.all([
    getDoc(doc(db, C.apartments, apartmentId)),
    optional(getSettings(db)),
    optional(getStatement(db, apartmentId, uid)),
    list<PaymentRecord>(q.payments),
    list<TravelRequest>(q.travel),
    optional(list<PaymentRequest>(q.paymentRequests)),
    all<ExpenseRecord>(C.expenses),
    all<Floor>(C.floors),
    getDocs(query(collection(db,C.apartments),where('ownerUid','==',null))).then(s=>s.docs.map(d=>({...d.data() as Apartment,id:d.id}))),
  ]);
  return { floors, towerApartments: [...vacant, ...(apartment.exists() ? [{...apartment.data() as Apartment,id:apartment.id}] : [])], apartmentNumber: (apartment.data() as Apartment | undefined)?.number ?? '', settings, statement, payments, travel, paymentRequests, expenses };
}

export async function loadAdmin() {
  const [floors, apartments, users] = await Promise.all([
    all<Floor>(C.floors), all<Apartment>(C.apartments), all<UserProfile>(C.users),
  ]);

  let settings: FinanceSettings | null = null;
  let finance: 'ready' | 'not-configured' | 'blocked' = 'ready';
  try { settings = await getSettings(db); } catch (e) {
    const { code, message } = e as { code?: string; message?: string };
    if (message === 'finance-not-configured') finance = 'not-configured';
    else if (code === 'permission-denied') finance = 'blocked';
    else throw e;
  }
  let generationFailed = false;
  if (settings) {
    try { await generateSubscriptions(db, apartments.map((a) => a.id)); } catch { generationFailed = true; }
  }

  const [subscriptions, payments, expenses, requests, paymentRequests] = await Promise.all([
    all<Subscription>(C.subscriptions), all<PaymentRecord>(C.payments), all<ExpenseRecord>(C.expenses),
    all<TravelRequest>(C.travelRequests), optional(all<PaymentRequest>(F.paymentRequests)),
  ]);
  return {
    floors, users, finance, generationFailed, paymentRequests,
    ledger: { settings, apartments, subscriptions, payments, expenses, requests, ownerNames: Object.fromEntries(users.map((u) => [u.id, u.name])) },
  };
}
export type AdminData = Awaited<ReturnType<typeof loadAdmin>>;
