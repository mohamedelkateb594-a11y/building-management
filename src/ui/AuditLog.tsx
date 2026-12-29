import { collection, getDocs, limit, orderBy, query, type Timestamp } from 'firebase/firestore';
import { db } from '../firebase';
import { COLLECTIONS as C, type AuditAction, type AuditEntry } from '../models';
import { Loading, useLoad } from './components';

const actionLabel: Record<AuditAction, string> = {
  'floor.add': 'إضافة دور',
  'apartment.add': 'إضافة شقة',
  'apartment.edit': 'تعديل شقة',
  'owner.create': 'إنشاء مالك',
  'owner.edit': 'تعديل مالك',
  'owner.remove': 'إلغاء ربط مالك',
};

type Row = AuditEntry & { id: string; at: Timestamp | null };

async function load() {
  const snap = await getDocs(query(collection(db, C.auditLog), orderBy('at', 'desc'), limit(50)));
  return snap.docs.map((d) => ({ ...(d.data() as Omit<Row, 'id'>), id: d.id }));
}

/** Latest building and owner changes. Mounted again after each reload of the parent. */
export default function AuditLog() {
  const { data, failed, reload } = useLoad(load);
  return (
    <details className="card" onToggle={(e) => { if (e.currentTarget.open) void reload(); }}>
      <summary>سجل التعديلات على الشقق والملاك</summary>
      {!data ? <Loading failed={failed} retry={reload} /> :
        <ul className="list">
          {data.map((r) => <li key={r.id}>
            <span>{actionLabel[r.action] ?? r.action}: {r.details}</span>
            <small>{r.at?.toDate().toLocaleString('ar-EG') ?? ''}</small>
          </li>)}
          {!data.length && <li>لا توجد تعديلات مسجلة.</li>}
        </ul>}
    </details>
  );
}
