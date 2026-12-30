import { useEffect, useState } from 'react';
import { Drawer, Tower, useTowerName } from './Tower';
import { db } from '../firebase';
import { requestPayment, requestTravel } from '../finance/service';
import type { UserProfile } from '../models';
import { Form, Loading, PaymentFields, readPayment, Report, Stats, Tabs, useLoad } from './components';
import { loadOwner } from './data';
import { formatMoney, methodLabel, statusLabel } from './format';
import { statementTable } from './reports';

const tabs = { account: 'حسابي', statement: 'كشف الحساب', requests: 'طلباتي' };
const unavailable = <p className="card" role="alert">بيانات الحساب المالي غير متاحة بعد. تواصل مع مسؤول العمارة.</p>;

export default function Owner({ profile, uid }: { profile: UserProfile; uid: string }) {
  const [towerName]=useTowerName();
  const [menu,setMenu]=useState(false);
  useEffect(()=>{const open=()=>setMenu(true);window.addEventListener('open-building-menu',open);return()=>window.removeEventListener('open-building-menu',open);},[]);
  const [tab, setTab] = useState<keyof typeof tabs>('account');
  const { data, failed, reload } = useLoad(() => loadOwner(profile, uid));
  if (!data) return <Loading failed={failed} retry={reload} />;
  const apartmentId = profile.apartmentId!;
  const { statement: s, settings } = data;
  const payments = [...data.payments].sort((a, b) => b.paidAt.localeCompare(a.paidAt));

  return (
    <>
      <Drawer open={menu} close={()=>setMenu(false)} items={[{label:'حسابي',action:()=>setTab('account')},{label:'كشف الحساب',action:()=>setTab('statement')},{label:'طلباتي',action:()=>setTab('requests')}]}/>
      <Tabs tabs={tabs} value={tab} onChange={setTab} />
      {failed && <p role="alert">تعذر تحديث البيانات، المعروض قد يكون قديمًا.</p>}
      {tab === 'account' && <>
        <h2>شقة {data.apartmentNumber}</h2>
        <Tower name={towerName} floors={data.floors} apartments={data.towerApartments} owner={()=>profile.name} selected={apartmentId}/>
        {s && settings ? <Stats items={[
          ['الاشتراك الشهري', formatMoney(settings.monthlyFee)], ['إجمالي المدفوع', formatMoney(s.totalPaid)],
          ['المتبقي', formatMoney(s.totalDue)], ['المتأخرات', formatMoney(s.arrears)],
        ]} /> : unavailable}
        <section className="card">
          <h2>سجل الدفعات</h2>
          <ul className="list">
            {payments.map((p) => <li key={p.id}><span>{p.paidAt} · {methodLabel[p.method]}</span><b>{formatMoney(p.amount)}</b></li>)}
          </ul>
          {!payments.length && <p>لا توجد دفعات.</p>}
        </section>
        <section className="card">
          <h2>مصروفات العمارة</h2>
          <ul className="list">
            {[...data.expenses].sort((a, b) => b.spentAt.localeCompare(a.spentAt)).map((e, i) => (
              <li key={i}><span>{e.spentAt} · {e.category} · {e.description}</span><b>{formatMoney(e.amount)}</b></li>
            ))}
          </ul>
          {!data.expenses.length && <p>لا توجد مصروفات مسجلة.</p>}
        </section>
      </>}
      {tab === 'statement' && (s ? <Report table={statementTable(data.apartmentNumber, s)} /> : unavailable)}
      {tab === 'requests' && <>
        {data.paymentRequests === null
          ? <p className="card">طلب تأكيد الدفع غير مفعّل بعد.</p>
          : <>
            <Form title="طلب تأكيد دفع" submit="إرسال الطلب" onSubmit={async (f) => {
              const input = readPayment(f);
              if (!input) return 'أدخل مبلغًا صحيحًا.';
              await requestPayment(db, apartmentId, uid, input);
              await reload();
            }}><PaymentFields /></Form>
            <ul className="list card">
              {data.paymentRequests.map((r) => <li key={r.id}>
                <span>{r.paidAt} — {formatMoney(r.amount)}{r.rejectReason ? ` — ${r.rejectReason}` : ''}</span>
                <b className={r.status}>{statusLabel[r.status]}</b>
              </li>)}
              {!data.paymentRequests.length && <li>لا توجد طلبات دفع.</li>}
            </ul>
          </>}
        <section className="card">
          <h2>حالة إعفاء الشقة الشاغرة</h2>
          <p>يمكنك طلب إعفاء لشهور كاملة. لا يتغير حسابك إلا بعد موافقة المسؤول.</p>
          <Form title="طلب إعفاء لأن الشقة شاغرة" submit="إرسال الطلب" onSubmit={async (f) => {
            const from = String(f.get('from')), to = String(f.get('to'));
            if (!from || !to || to < from) return 'راجع فترة شغور الشقة.';
            await requestTravel(db, apartmentId, uid, from, to);
            await reload();
          }}>
            <label>من شهر<input name="from" type="month" required /></label>
            <label>إلى شهر<input name="to" type="month" required /></label>
          </Form>
          <ul className="list">
            {data.travel.map((r) => <li key={r.id}><span>من {r.fromDate.slice(0, 7)} إلى {r.toDate.slice(0, 7)}{r.rejectReason ? ` — ${r.rejectReason}` : ''}</span><b className={r.status}>{statusLabel[r.status]}</b></li>)}
            {!data.travel.length && <li>لا يوجد إعفاء شقة شاغرة مسجل لشقتك.</li>}
          </ul>
        </section>
      </>}
    </>
  );
}
