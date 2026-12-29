import type { AdminData } from './data';
import AuditLog from './AuditLog';
import { Form } from './components';
import { addApartment, addFloor, createOwner, editApartment, editOwner, removeOwner } from './building';
import { byNumber } from './reports';

export default function Manage({ data, reload }: { data: AdminData; reload: () => Promise<void> }) {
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

      <details className="card"><summary>إنشاء حساب مالك</summary>
        {!vacant.length ? <p>لا توجد شقة بدون مالك.</p> :
          <Form title="مالك جديد" submit="إنشاء الحساب" onSubmit={async (f) => {
            const name = String(f.get('name')).trim();
            if (!name) return 'أدخل اسم المالك.';
            await createOwner(name, String(f.get('email')), String(f.get('password')), String(f.get('apartment')));
            await reload();
          }}>
            <label>الاسم<input name="name" required /></label>
            <label>البريد الإلكتروني<input name="email" type="email" dir="ltr" autoComplete="off" required /></label>
            <label>كلمة مرور مؤقتة<input name="password" type="password" dir="ltr" minLength={6} autoComplete="new-password" required /></label>
            <label>الشقة<select name="apartment" required>{vacant.map((a) => <option key={a.id} value={a.id}>{a.number}</option>)}</select></label>
          </Form>}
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
          <Form title="إلغاء ربط المالك (عند بيع الشقة مثلًا)" submit="إلغاء الربط" onSubmit={async () => {
            await removeOwner(u.id, u.name, u.apartmentId!); await reload();
          }}>
            <label><input type="checkbox" required /> أؤكد إلغاء دخول هذا المالك. سجل دفعات الشقة ومتأخراتها يبقى مع الشقة.</label>
          </Form>
        </details>)}
      </details>

      <AuditLog />
    </>
  );
}
