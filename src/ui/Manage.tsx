import { useCallback, useState } from 'react';
import { collection, doc, writeBatch } from 'firebase/firestore';
import { db } from '../firebase';
import { COLLECTIONS } from '../models';
import type { AdminData } from './data';
import { Form } from './components';
import { addFloor, editOwner } from './building';
import { byNumber } from './reports';
import ApartmentSheet from './ApartmentSheet';

export default function Manage({ data, reload }: { data: AdminData; reload: () => Promise<void> }) {
  const [drafts,setDrafts] = useState<{floorId:string;number:string}[]>([]);
  const [draftError,setDraftError] = useState('');
  const [saving,setSaving] = useState(false);
  const [sheet,setSheet] = useState<{floorId:string;id?:string}|null>(null);
  const close = useCallback(() => setSheet(null), []);
  const floors = [...data.floors].sort((a, b) => a.number - b.number);
  const apartments = [...data.ledger.apartments].sort(byNumber);
  const owners = data.users.filter((u) => u.role === 'owner');
  const taken = (number: string) => apartments.some((a) => a.number === number);

  return (
    <>
      <h2>إدارة الشقق</h2>
      {!floors.length && <p>أضف دورًا أولًا.</p>}
      {[...floors].reverse().map((f) => <section className="card" key={f.id}>
        <h2>الدور {f.number}</h2>
        <ul className="list">
          {apartments.filter((a) => a.floorId === f.id).map((a) => <li key={a.id}>
            <button className="row" onClick={() => setSheet({ floorId: f.id, id: a.id })}>
              <b>شقة {a.number}</b><span>{(a.ownerUid && data.ledger.ownerNames[a.ownerUid]) || a.ownerName || 'بدون اسم مسجل'} · تعديل ‹</span>
            </button>
          </li>)}
        </ul>
        <button className="wide" onClick={() => setSheet({ floorId: f.id })}>＋ إضافة شقة</button>
      </section>)}
      {sheet && <ApartmentSheet key={sheet.id ?? sheet.floorId} data={data} floorId={sheet.floorId} id={sheet.id} reload={reload} close={close} />}

      <details className="card"><summary>إضافة دور</summary>
        <Form title="دور جديد" submit="إضافة" onSubmit={async (f) => {
          const number = Number(f.get('number'));
          if (floors.some((x) => x.number === number)) return 'هذا الدور موجود.';
          await addFloor(number); await reload();
        }}><label>رقم الدور<input name="number" type="number" min="0" step="1" required /></label></Form>
      </details>

      <details className="card"><summary>تجهيز شقق جديدة قبل الحفظ</summary>
        <p>الإزالة هنا للشقق الجديدة غير المحفوظة فقط. الشقق المسجلة لا تُحذف.</p>
        {[...floors].reverse().map(f=><section className="card" key={f.id}>
          <h3>الدور {f.number}</h3>
          {drafts.map((d,i)=>d.floorId===f.id && <div className="actions" key={i}>
            <input aria-label="رقم الشقة" value={d.number} placeholder="رقم الشقة" onChange={e=>setDrafts(old=>old.map((v,j)=>j===i?{...v,number:e.target.value}:v))}/>
            <button onClick={()=>setDrafts(old=>old.filter((_,j)=>j!==i))} aria-label="إزالة الشقة الجديدة">🗑</button>
          </div>)}
          <button onClick={()=>setDrafts(old=>[...old,{floorId:f.id,number:''}])}>＋ إضافة شقة</button>
        </section>)}
        {draftError && <p role="alert">{draftError}</p>}
        <button disabled={saving || !drafts.length} onClick={async()=>{
          const numbers=drafts.map(d=>d.number.trim());
          if(numbers.some(n=>!n || taken(n)) || new Set(numbers).size!==numbers.length){setDraftError('راجع أرقام الشقق: يجب ألا تتكرر أو تكون فارغة.');return;}
          setSaving(true);setDraftError('');
          try{
            const batch=writeBatch(db);
            drafts.forEach((d,i)=>batch.set(doc(collection(db,COLLECTIONS.apartments)),{floorId:d.floorId,number:numbers[i],ownerUid:null}));
            await batch.commit();setDrafts([]);await reload();
          }catch{setDraftError('تعذر الحفظ، حاول مرة أخرى.');}finally{setSaving(false);}
        }}>حفظ الشقق الجديدة</button>
      </details>

      <details className="card"><summary>نقل مالك إلى شقة أخرى</summary>
        {!owners.length && <p>لا يوجد ملاك.</p>}
        {owners.map((u) => <details key={u.id}><summary>{u.name}</summary>
          <Form title={u.name} submit="حفظ" onSubmit={async (f) => {
            await editOwner(u.id, u.name, u.apartmentId!, String(f.get('apartment'))); await reload();
          }}>
            <label>الشقة<select name="apartment" defaultValue={u.apartmentId!}>
              {apartments.filter((a) => !a.ownerUid || a.ownerUid === u.id).map((a) => <option key={a.id} value={a.id}>{a.number}</option>)}
            </select></label>
          </Form>
        </details>)}
      </details>
    </>
  );
}
