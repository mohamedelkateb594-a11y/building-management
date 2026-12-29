import { useEffect, useState } from 'react';
import { collection, doc, getDoc, getDocs, query, setDoc, where } from 'firebase/firestore';
import { db } from '../firebase';
import { Form } from './components';

type Request = { name: string; phone: string; email: string; apartmentId: string; status: 'pending' | 'approved' | 'rejected'; reason?: string };
export type JoinRequest = Request & { id: string };

export default function Join({ uid, email }: { uid: string; email: string }) {
  const [request, setRequest] = useState<Request | null>();
  const [apartments, setApartments] = useState<{ id: string; number: string }[]>([]);
  const [failed, setFailed] = useState(false);
  const [attempt, retry] = useState(0);
  useEffect(() => {
    let active = true;
    (async () => {
      try {
        const r = await getDoc(doc(db, 'joinRequests', uid));
        if (!active) return;
        setRequest(r.exists() ? r.data() as Request : null);
        if (!r.exists()) {
          const a = await getDocs(query(collection(db, 'apartments'), where('ownerUid', '==', null)));
          if (active) setApartments(a.docs.map(d => ({ id: d.id, number: String(d.data().number) })));
        }
        setFailed(false);
      } catch { if (active) setFailed(true); }
    })();
    return () => { active = false; };
  }, [uid, attempt]);
  if (failed) return <p role="alert">تعذر تحميل الطلب. <button onClick={() => retry(attempt + 1)}>إعادة المحاولة</button></p>;
  if (request === undefined) return <p>جارٍ التحميل…</p>;
  if (request) return <section className="card"><h2>طلب التسجيل</h2><p>{request.status === 'rejected' ? 'تم رفض الطلب. تواصل مع مسؤول العمارة.' : request.status === 'approved' ? 'تمت الموافقة. سجل الخروج ثم ادخل مجددًا.' : 'طلبك قيد المراجعة من مسؤول العمارة.'}</p>{request.reason && <p>{request.reason}</p>}<button type="button" onClick={() => window.location.reload()}>تحديث حالة الطلب</button></section>;
  return <Form title="استكمال تسجيل المالك" submit="إرسال طلب الانضمام" onSubmit={async f => {
    const name = String(f.get('name')).trim(), phone = String(f.get('phone')).trim(), apartmentId = String(f.get('apartment'));
    if (!name || !/^[+0-9 -]{8,20}$/.test(phone) || !apartmentId) return 'راجع الاسم والموبايل والشقة.';
    const r: Request = { name, phone, email, apartmentId, status: 'pending' };
    await setDoc(doc(db, 'joinRequests', uid), r);
    setRequest(r);
  }}>
    <p>لن يتاح لك الوصول للبيانات قبل موافقة المسؤول.</p>
    <label>الاسم<input name="name" maxLength={120} required /></label>
    <label>رقم الموبايل<input name="phone" type="tel" dir="ltr" required /></label>
    <label>الشقة<select name="apartment" required defaultValue=""><option value="">اختر شقتك</option>{apartments.map(a => <option key={a.id} value={a.id}>شقة {a.number}</option>)}</select></label>
    {!apartments.length && <p>لا توجد شقق متاحة حاليًا.</p>}
  </Form>;
}
