import { useState } from 'react';
import { collection, doc, getDocs, runTransaction, query, where } from 'firebase/firestore';
import { db } from '../firebase';
import { useLoad, Loading } from './components';
import type { JoinRequest } from './Join';

async function load() {
  const s = await getDocs(query(collection(db, 'joinRequests'), where('status', '==', 'pending')));
  return s.docs.map(d => ({ ...d.data(), id: d.id }) as JoinRequest);
}

export async function decideJoin(uid: string, decision: 'approved' | 'rejected', reason = '') {
  await runTransaction(db, async tx => {
    const ref = doc(db, 'joinRequests', uid);
    const r = await tx.get(ref);
    if (!r.exists() || r.data().status !== 'pending') throw new Error('الطلب لم يعد معلقًا.');
    const data = r.data();
    if (decision === 'approved') {
      const apt = doc(db, 'apartments', data.apartmentId), user = doc(db, 'users', uid);
      const [a, u] = await Promise.all([tx.get(apt), tx.get(user)]);
      if (!a.exists() || a.data().ownerUid !== null || u.exists()) throw new Error('الشقة محجوزة أو الحساب مرتبط بالفعل.');
      tx.set(user, { name: data.name, phone: data.phone, role: 'owner', apartmentId: data.apartmentId });
      tx.update(apt, { ownerUid: uid });
    }
    tx.update(ref, { status: decision, reason });
  });
}

export default function JoinRequests({ apartments }: { apartments: { id: string; number: string }[] }) {
  const { data, failed, reload } = useLoad(load);
  const [busy, setBusy] = useState('');
  const [error, setError] = useState('');
  if (!data) return <Loading failed={failed} retry={reload} />;
  async function decide(id: string, status: 'approved' | 'rejected') {
    setBusy(id); setError('');
    try { await decideJoin(id, status); await reload(); }
    catch (e) { setError(e instanceof Error ? e.message : 'تعذر تنفيذ الطلب.'); }
    finally { setBusy(''); }
  }
  return <section className="card"><h2>طلبات تسجيل الملاك</h2>
    {error && <p role="alert">{error}</p>}
    {failed && <p role="alert">تعذر تحديث الطلبات.</p>}
    {!data.length && <p>لا توجد طلبات معلقة.</p>}
    <ul className="list">{data.map(r => <li key={r.id} className="request">
      <p>{r.name} · <bdi>{r.phone}</bdi> · <bdi>{r.email}</bdi></p>
      <p>الشقة: {apartments.find(a => a.id === r.apartmentId)?.number ?? r.apartmentId}</p>
      <div className="actions"><button disabled={!!busy} className="primary" onClick={() => decide(r.id, 'approved')}>قبول</button>
      <button disabled={!!busy} onClick={() => decide(r.id, 'rejected')}>رفض</button></div>
    </li>)}</ul>
  </section>;
}
