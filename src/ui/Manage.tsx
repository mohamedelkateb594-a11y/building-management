import { useState } from 'react';
import { collection, doc, writeBatch } from 'firebase/firestore';
import { db } from '../firebase';
import { COLLECTIONS } from '../models';
import type { AdminData } from './data';
import { Form } from './components';
import { addApartment, addFloor, editApartment, editOwner } from './building';
import { byNumber } from './reports';

export default function Manage({ data, reload }: { data: AdminData; reload: () => Promise<void> }) {
  const [drafts,setDrafts] = useState<{floorId:string;number:string}[]>([]);
  const [draftError,setDraftError] = useState('');
  const [saving,setSaving] = useState(false);
  const floors = [...data.floors].sort((a, b) => a.number - b.number);
  const apartments = [...data.ledger.apartments].sort(byNumber);
  const owners = data.users.filter((u) => u.role === 'owner');
  const vacant = apartments.filter((a) => !a.ownerUid);
  const taken = (number: string, except?: string) => apartments.some((a) => a.number === number && a.id !== except);
  const floorSelect = (value?: string) => (
    <label>الدور<select name="floor" defaultValue={value} required>
      {floors.map((f) => <option key={f.id} value={f.id}>{f.number}</option>)}
    </select></label>
  );

  return (
    <>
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
      <details className="card"><summary>إضافة شقة</summary>
        {!floors.length ? <p>أضف دورًا أولًا.</p> :
          <Form title="شقة جديدة" submit="إضافة" onSubmit={async (f) => {
            const number = String(f.get('number')).trim();
            if (!number || taken(number)) return 'رقم الشقة فارغ أو مستخدم.';
            await addApartment(String(f.get('floor')), number); await reload();
          }}>{floorSelect()}<label>رقم الشقة<input name="number" required maxLength={10} /></label></Form>}
      </details>

      <details className="card"><summary>تعديل الشقق</summary>
        {apartments.map((a) => <details key={a.id}><summary>شقة {a.number}</summary>
          <Form title={`تعديل شقة ${a.number}`} submit="حفظ" onSubmit={async (f) => {
            const number = String(f.get('number')).trim();
            if (!number || taken(number, a.id)) return 'رقم الشقة فارغ أو مستخدم.';
            await editApartment(a.id, String(f.get('floor')), number); await reload();
          }}>{floorSelect(a.floorId)}<label>رقم الشقة<input name="number" defaultValue={a.number} required maxLength={10} /></label></Form>
        </details>)}
      </details>

      <details className="card"><summary>تعديل بيانات الملاك</summary>
        {!owners.length && <p>لا يوجد ملاك.</p>}
        {owners.map((u) => <details key={u.id}><summary>{u.name}</summary>
          <Form title={u.name} submit="حفظ" onSubmit={async (f) => {
            const name = String(f.get('name')).trim();
            if (!name) return 'أدخل اسم المالك.';
            await editOwner(u.id, name, u.apartmentId!, String(f.get('apartment'))); await reload();
          }}>
            <label>الاسم<input name="name" defaultValue={u.name} required /></label>
            <label>الشقة<select name="apartment" defaultValue={u.apartmentId!}>
              {apartments.filter((a) => !a.ownerUid || a.ownerUid === u.id).map((a) => <option key={a.id} value={a.id}>{a.number}</option>)}
            </select></label>
          </Form>
        </details>)}
      </details>
    </>
  );
}
