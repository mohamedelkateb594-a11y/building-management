import { type FormEvent, useEffect, useState } from 'react';
import { doc, getDoc, setDoc } from 'firebase/firestore';
import { auth, db } from '../firebase';
import { saveApartmentOpeningBalance, saveApartmentRate, setApartmentExempt } from '../finance/service';
import { addApartment, editApartment, editOwner, setApartmentOwnerName } from './building';
import { errorText, parseMoney } from './format';
import type { AdminData } from './data';

const PREFIXES = ['A', 'B', 'C', 'D', 'أ', 'ب', 'ج', 'د'];
const NAMES = ['الأرضي', 'الأول', 'الثاني', 'الثالث', 'الرابع', 'الخامس', 'السادس', 'السابع', 'الثامن', 'التاسع', 'العاشر'];
const floorName = (n: number) => (NAMES[n] ? `الطابق ${NAMES[n]}` : `الطابق ${n}`);

const css = `
.as-bg{position:fixed;inset:0;background:#0009;z-index:30;display:flex;align-items:flex-end;justify-content:center}
.as{background:var(--card);width:100%;max-width:48rem;max-height:94dvh;overflow:auto;border-radius:28px 28px 0 0;padding:.6rem 1rem calc(1rem + env(safe-area-inset-bottom));direction:rtl}
.as-grip{width:48px;height:5px;border-radius:9px;background:#c4c8cc;margin:0 auto}
.as h2{text-align:center;font-size:1.4rem;margin:.6rem 0 0}
.as-sub{display:block;text-align:center;color:var(--muted);margin-bottom:.8rem}
.as-sub select{display:inline;width:auto;border:0;padding:0;color:inherit}
.as fieldset{border:1.5px solid #bfe3df;border-radius:18px;padding:1rem;margin:0 0 .8rem;min-width:0}
.as h3{color:var(--brand);font-size:1.05rem;margin:0 0 .6rem}
.as input,.as select{background:#f5fafa;border-radius:18px;min-height:56px;font-size:1.15rem}
.as small{display:block;color:var(--muted);margin-bottom:.75rem}
.as-row{display:grid;grid-template-columns:3fr 2fr;gap:.7rem}
.as-seg{display:flex;border:1px solid #b8c8c6;border-radius:40px;overflow:hidden;margin-bottom:.6rem}
.as-seg button{flex:1;border:0;border-radius:0;color:var(--brand)}
.as-seg button[aria-pressed=true]{background:var(--brand);color:#fff}
.as-money{position:relative}
.as-money b{position:absolute;left:1rem;bottom:1rem;color:var(--muted);font-weight:400}
.as-mine{display:flex;justify-content:space-between;align-items:center;font-size:1.1rem}
.as .as-mine input{width:52px;min-height:44px;accent-color:var(--brand)}
.as-actions{position:sticky;bottom:0;background:var(--card);display:flex;gap:.5rem;padding-top:.5rem}
.as-actions button{flex:1;border-radius:18px}
`;

export default function ApartmentSheet({ data, floorId, id, reload, close }: {
  data: AdminData; floorId: string; id?: string; reload: () => Promise<void>; close: () => void;
}) {
  const { ledger, floors, users, finance } = data;
  const ready = finance === 'ready';
  const [savedId, setSavedId] = useState(id);
  const current = ledger.apartments.find((a) => a.id === id) as
    (typeof ledger.apartments[number] & { paymentExempt?: boolean }) | undefined;
  const owner = users.find((u) => u.id === current?.ownerUid);
  const letter = current && PREFIXES.includes(current.number[0]) ? current.number[0] : '';
  const defaultRate = String((current?.monthlyRate || ledger.settings?.monthlyFee || 0) / 100);
  const [prefix, setPrefix] = useState(letter);
  const [number, setNumber] = useState(current?.number.slice(letter.length) ?? '');
  const [floor, setFloor] = useState(current?.floorId ?? floorId);
  const [name, setName] = useState(owner?.name ?? current?.ownerName ?? '');
  const [openingBalance, setOpeningBalance] = useState(String((current?.openingBalance ?? 0) / 100));
  const [exempt, setExempt] = useState(!!current?.paymentExempt);
  const [rate, setRate] = useState(defaultRate);
  const [mine, setMine] = useState(false);
  const [wasMine, setWasMine] = useState(false);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState('');

  useEffect(() => {
    getDoc(doc(db, 'building', 'main')).then((s) => {
      const is = !!id && s.data()?.adminApartmentId === id;
      setMine(is); setWasMine(is);
    }).catch(() => {});
    const esc = (e: KeyboardEvent) => { if (e.key === 'Escape') close(); };
    window.addEventListener('keydown', esc);
    return () => window.removeEventListener('keydown', esc);
  }, [id, close]);

  async function save(e: FormEvent) {
    e.preventDefault();
    const full = prefix + number.trim();
    const amount = parseMoney(rate);
    if (!number.trim() || ledger.apartments.some((a) => a.number === full && a.id !== savedId)) { setError('رقم الشقة فارغ أو مستخدم.'); return; }
    const rawOpening = openingBalance.trim();
    const openingNegative = rawOpening.startsWith('-');
    const openingMagnitude = openingNegative ? rawOpening.slice(1) : rawOpening;
    const openingValue = parseMoney(openingMagnitude);
    if (openingValue === null && !/^0+(?:[.,٫]0{1,2})?$/.test(openingMagnitude)) { setError('أدخل رصيدًا افتتاحيًا صحيحًا.'); return; }
    if (ready && !exempt && !amount) { setError('أدخل دفعة شهرية صحيحة.'); return; }
    setBusy(true); setError('');
    try {
      let target = savedId;
      if (!target) { target = (await addApartment(floor, full)).id; setSavedId(target); }
      else await editApartment(target, floor, full);
      if (owner && name.trim() !== owner.name) await editOwner(owner.id, name.trim(), target, target);
      else if (!owner && name.trim() !== (current?.ownerName ?? '')) await setApartmentOwnerName(target, name.trim());
      const signedOpening = (openingNegative ? -1 : 1) * (openingValue || 0);
      if (ready && signedOpening !== (current?.openingBalance ?? 0)) await saveApartmentOpeningBalance(db, auth.currentUser!.uid, target, signedOpening);
      if (ready) {
        const exemptChanged = exempt !== !!current?.paymentExempt;
        if (exemptChanged) await setApartmentExempt(db, target, auth.currentUser!.uid, exempt);
        if (!exempt && amount && rate !== defaultRate) await saveApartmentRate(db, target, amount);
      }
      if (mine !== wasMine) await setDoc(doc(db, 'building', 'main'), { adminApartmentId: mine ? target : null }, { merge: true });
      await reload();
      close();
    } catch (err) { setError(errorText(err)); setBusy(false); }
  }

  return (
    <div className="as-bg no-print" onClick={close}>
      <style>{css}</style>
      <form className="as" role="dialog" aria-modal="true" aria-labelledby="as-title" onClick={(e) => e.stopPropagation()} onSubmit={save}>
        <div className="as-grip" />
        <h2 id="as-title">{id ? 'تعديل الشقة' : 'إضافة شقة'}</h2>
        <span className="as-sub">
          <select aria-label="الطابق" value={floor} onChange={(e) => setFloor(e.target.value)}>
            {floors.map((f) => <option key={f.id} value={f.id}>{floorName(f.number)}</option>)}
          </select> · الموقع المختار
        </span>
        <fieldset>
          <h3>بيانات الشقة</h3>
          <div className="as-row">
            <label>رقم الشقة *<input value={number} onChange={(e) => setNumber(e.target.value)} inputMode="numeric" maxLength={9} required /></label>
            <label>حرف البداية<select value={prefix} onChange={(e) => setPrefix(e.target.value)}>
              <option value="">بدون</option>
              {PREFIXES.map((p) => <option key={p}>{p}</option>)}
            </select></label>
          </div>
          <small>إذا كان رقم الوحدة يبدأ بحرف، اختره أولاً ثم أكمل الأرقام.</small>
          <label>اسم المالك أو المستأجر<input value={name} onChange={(e) => setName(e.target.value)} maxLength={120} /></label>
          <small>يمكن حفظ الاسم حتى لو لم يتم إنشاء حساب دخول للمالك بعد.</small>
        </fieldset>
        <fieldset>
          <h3>الدفع</h3>
          {!ready ? <small>أكمل إعداد النظام المالي أولاً.</small> : <>
            <div className="as-seg">
              <button type="button" aria-pressed={!exempt} onClick={() => setExempt(false)}>✓ ملتزم بالدفع</button>
              <button type="button" aria-pressed={exempt} onClick={() => setExempt(true)}>معفي من الدفع</button>
            </div>
            <small>{exempt ? 'الشقة معفاة من الفوترة الشهرية.' : 'تظهر الشقة في الفوترة الشهرية وتترتب عليها مستحقات.'} التغيير يسري من الشهر القادم.</small>
            {!exempt && <label className="as-money">الدفعة الشهرية *<input value={rate} onChange={(e) => setRate(e.target.value)} inputMode="decimal" required /><b>EGP</b></label>}
          </>}
          <label>الرصيد الافتتاحي (جنيه)<input value={openingBalance} onChange={(e) => setOpeningBalance(e.target.value)} inputMode="decimal" disabled={!ready} /></label>
          <small>{ready ? 'مبلغ موجب = رصيد دائن/دفع مقدم، ومبلغ سالب = مديونية سابقة. يُرحّل تلقائيًا إلى كشف حساب الشقة.' : 'يتاح بعد إعداد النظام المالي.'}</small>
        </fieldset>
        <label className="as-mine">شقتي<input type="checkbox" role="switch" checked={mine} onChange={(e) => setMine(e.target.checked)} /></label>
        {error && <p role="alert">{error}</p>}
        <div className="as-actions">
          <button className="primary" disabled={busy}>{busy ? 'جارٍ الحفظ…' : id ? 'حفظ التعديلات' : 'إضافة الشقة'}</button>
          <button type="button" onClick={close}>إلغاء</button>
        </div>
      </form>
    </div>
  );
}
