import { type ReactNode, useEffect, useRef, useState } from 'react';
import { db } from '../firebase';
import { addExpense, decideTravel, approvePayment, changeExemption, endExemption, generateSubscriptions, recordExemption, recordPayment, rejectPayment, saveSettings, saveOpeningBalance, saveApartmentRate, setApartmentExempt, resetJanuary2027Debt } from '../finance/service';
import { reverseExpense, reversePayment } from '../finance/corrections';
import { Form, Loading, PaymentFields, readPayment, Report, useLoad } from './components';
import { loadAdmin } from './data';
import { errorText, formatMoney, methodLabel, parseMoney, statusLabel, today } from './format';
import Manage from './Manage';
import { editOwner } from './building';
import { Tower, Drawer, TowerNameForm, useTowerName } from './Tower';
import JoinRequests from './JoinRequests';
import { annualTable, arrearsTable, byNumber, dashboard, expenseTable, monthlyTable, paymentsTable, revenueTable, statements, statementTable, type WithId } from './reports';
import type { TravelRequest } from '../models';

const tabs = { settings:'الإعدادات', home: 'الرئيسية', apartments: 'الشقق', record: 'تسجيل', requests: 'الطلبات', reports: 'التقارير' };
const reportKinds = { monthly: 'شهري', annual: 'سنوي', revenue: 'الإيرادات', expenses: 'المصروفات', arrears: 'المتأخرات' };

function Decide({ children, months = [], run }: {
  children: ReactNode;
  months?: { period: string; outstanding: number }[];
  run: (s: 'approved' | 'rejected', reason: string, selected?: string[]) => Promise<unknown>;
}) {
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState('');
  const [reason, setReason] = useState('');
  const [selected, setSelected] = useState<string[]>([]);
  const go = async (s: 'approved' | 'rejected') => {
    if (s === 'rejected' && !reason.trim()) { setError('اكتب سبب الرفض أولاً.'); return; }
    setBusy(true); setError('');
    try { await run(s, reason.trim(), selected.length ? selected : undefined); }
    catch (e) { setError(errorText(e)); }
    setBusy(false);
  };
  return (
    <li className="request">
      <span>{children}</span>
      {!!months.length && <fieldset>
        <legend>تخصيص أشهر السداد (اختياري؛ اتركها فارغة للسداد من الأقدم)</legend>
        {months.map((m) => <label key={m.period}>
          <input type="checkbox" checked={selected.includes(m.period)}
            onChange={(e) => setSelected((old) => e.target.checked ? [...old, m.period] : old.filter((p) => p !== m.period))} />
          {' '}{m.period} — متبقي {formatMoney(m.outstanding)}
        </label>)}
      </fieldset>}
      <label>سبب الرفض (مطلوب عند الرفض)
        <textarea value={reason} onChange={(e) => setReason(e.target.value)} maxLength={300} />
      </label>
      <div className="actions">
        <button className="primary" disabled={busy} onClick={() => go('approved')}>قبول</button>
        <button disabled={busy} onClick={() => go('rejected')}>رفض</button>
      </div>
      {error && <p role="alert">{error}</p>}
    </li>
  );
}

export default function Admin({ uid, search }: { uid: string; search: string; setSearch: (v:string)=>void }) {
  const [towerName,setTowerName] = useTowerName();
  const [menu,setMenu] = useState(false);
  useEffect(()=>{const open=()=>setMenu(true);window.addEventListener('open-building-menu',open);return()=>window.removeEventListener('open-building-menu',open);},[]);
  const [nameSettings,setNameSettings] = useState(false);
  const [tab, setTab] = useState<keyof typeof tabs>('home');
  const [kind, setKind] = useState<keyof typeof reportKinds>('monthly');
  const [month, setMonth] = useState(today().slice(0, 7));
  const [selected, setSelected] = useState('');
  const [managing, setManaging] = useState(false);
  useEffect(()=>{const home=()=>{setTab('home');setSelected('');};window.addEventListener('building-home',home);return()=>window.removeEventListener('building-home',home);},[]);
  const [filter,setFilter]=useState<'all'|'due'|'paid'>('all');
  const [debtList,setDebtList]=useState(false);
  const [fundOpen,setFundOpen]=useState(false);
  const [fundFilter,setFundFilter]=useState<'all'|'income'|'expense'|'adjustment'|'cash'|'bank'>('all');
  const fundDragStart = useRef<number | null>(null);
  useEffect(() => {
    if (!fundOpen) return;
    const oldOverflow = document.body.style.overflow;
    document.body.style.overflow = 'hidden';
    return () => {
      document.body.style.overflow = oldOverflow;
    };
  }, [fundOpen]);
  const startFundDrag = (e: React.PointerEvent<HTMLDivElement>) => {
    fundDragStart.current = e.clientY;
    e.currentTarget.setPointerCapture(e.pointerId);
  };
  const endFundDrag = (e: React.PointerEvent<HTMLDivElement>) => {
    if (fundDragStart.current === null) return;
    const distance = e.clientY - fundDragStart.current;
    fundDragStart.current = null;
    if (distance > 80) setFundOpen(false);
  };
  const { data, failed, reload } = useLoad(loadAdmin);
  if (!data) return <Loading failed={failed} retry={reload} />;

  const { ledger, floors, finance } = data;
  const ready = finance === 'ready';
  const number = (id: string) => ledger.apartments.find((a) => a.id === id)?.number ?? '—';
  const owner = (id: string | null) => (id && ledger.ownerNames[id]) || 'بدون مالك';
  const apartments = [...ledger.apartments].sort(byNumber);
  const pendingPay = data.paymentRequests?.filter((r) => r.status === 'pending');
  const travelRecords = ledger.requests as WithId<TravelRequest>[];
  const current = apartments.find((a) => a.id === selected);
  const statement = current && statements(ledger).get(current.id);
  const floorIds = new Set(floors.map((f) => f.id));
  const groups = [
    ...[...floors].sort((a, b) => a.number - b.number).map((f) => ({ key: f.id, title: `الدور ${f.number}`, items: apartments.filter((a) => a.floorId === f.id) })),
    { key: '_', title: 'بدون دور', items: apartments.filter((a) => !floorIds.has(a.floorId)) },
  ].filter((g) => g.items.length || g.key !== '_');
  const d = dashboard(ledger, floors.length);
  const money = (v: number) => (ready ? formatMoney(v) : '—');
  const count = (v: number) => (ready ? v : '—');

  const openingBalance = ledger.settings?.openingBalance ?? 0;
  const fundCutoff = (() => { const d = new Date(); d.setMonth(d.getMonth() - 5, 1); return d.toISOString().slice(0, 7); })();
  const allFundEntries = [
    ...ledger.payments.map(p => ({ id:p.id, date:p.paidAt, label:(p as typeof p & {reversalOf?:string}).reversalOf ? 'تصحيح دفعة (قيد عكسي)' : 'دفعة اشتراك', income:p.amount, expense:0, method:(p as typeof p & {method?:string}).method ?? '', adjustment:!!(p as typeof p & {reversalOf?:string}).reversalOf })),
    ...ledger.expenses.map(e => ({ id:e.id, date:e.spentAt, label:(e as typeof e & {reversalOf?:string}).reversalOf ? 'تصحيح مصروف (قيد عكسي)' : e.description, income:0, expense:e.amount, method:'', adjustment:!!(e as typeof e & {reversalOf?:string}).reversalOf })),
  ].sort((a,b)=>a.date.localeCompare(b.date)||a.id.localeCompare(b.id));
  const fundEntries = allFundEntries.filter(e=>e.date.slice(0,7)>=fundCutoff);
  const fundOpeningBalance = openingBalance + allFundEntries.filter(e=>e.date.slice(0,7)<fundCutoff).reduce((s,e)=>s+e.income-e.expense,0);
  let runningFund = fundOpeningBalance;
  const fundWithBalance = fundEntries.map(e=>{ runningFund += e.income-e.expense; return {...e,balance:runningFund}; }).reverse();
  const visibleFundEntries = fundWithBalance.filter(e=>{
    if(fundFilter==='income') return e.income>0;
    if(fundFilter==='expense') return e.expense>0;
    if(fundFilter==='adjustment') return e.adjustment;
    if(fundFilter==='cash') return e.method==='cash';
    if(fundFilter==='bank') return e.method!=='' && e.method!=='cash';
    return true;
  });
  const fundIncome = fundEntries.reduce((s,e)=>s+e.income,0);
  const fundExpense = fundEntries.reduce((s,e)=>s+e.expense,0);
  const table = () => ({
    monthly: () => monthlyTable(ledger, month),
    annual: () => annualTable(ledger, month.slice(0, 4)),
    revenue: () => revenueTable(ledger, month),
    expenses: () => expenseTable(ledger, month),
    arrears: () => arrearsTable(ledger),
  })[kind]();

  return (
    <>
      <Drawer open={menu} close={()=>setMenu(false)} items={[
        {label:'الرئيسية',action:()=>{setTab('home');setSelected('');setManaging(false);}},
        {label:'اسم البرج',action:()=>{setNameSettings(true);setTab('settings');}},
        {label:'إدارة الأدوار والشقق والملاك',action:()=>{setTab('apartments');setManaging(true);setSelected('');}},
        {label:'المصروفات والإيرادات',action:()=>{setTab('record');setNameSettings(false);}},
        {label:'الرصيد الافتتاحي',action:()=>{setTab('settings');setNameSettings(false);}},
        {label:'الطلبات والإعفاءات',action:()=>{setTab('requests');setNameSettings(false);}},
        {label:'التقارير',action:()=>{setTab('reports');setNameSettings(false);}}
      ]} />

      {failed && <p role="alert">تعذر تحديث البيانات، المعروض قد يكون قديمًا.</p>}
      {data.generationFailed && <p role="alert">تعذر إنشاء اشتراكات بعض الأشهر.</p>}
      {finance === 'blocked' && <p className="card" role="alert">قواعد صلاحيات النظام المالي غير مفعّلة بعد (docs/finance.md). الأرقام المعتمدة عليها لا تظهر.</p>}

      {tab === 'home' && <>
        
        <button className="balance-hero" onClick={()=>setFundOpen(true)}><span>رصيد صندوق العمارة</span><strong>{money(d.net+(ledger.settings?.openingBalance??0))}</strong><span>اضغط لكشف حساب العمارة ‹</span></button>
        <button className="debt-card" onClick={()=>setDebtList(!debtList)}><span>ديون على السكان</span><strong>{money(d.due)}</strong><small>{count(d.unpaid)} شقة مديونة ‹</small></button>
        {debtList && ready && (
          <section className="card">
            <h2>الشقق المديونة</h2>
            {apartments.filter(a => (statements(ledger).get(a.id)?.totalDue ?? 0) > 0).map(a => (
              <button className="row" key={a.id} onClick={() => { setSelected(a.id); setTab('apartments'); }}>
                شقة {a.number} · {owner(a.ownerUid)} · {money(statements(ledger).get(a.id)?.totalDue ?? 0)}
              </button>
            ))}
          </section>
        )}
        {finance === 'not-configured' && <Form title="إعداد الاشتراك (مرة واحدة)" submit="حفظ" onSubmit={async (f) => {
          const fee = parseMoney(String(f.get('fee')));
          if (!fee) return 'أدخل قيمة صحيحة.';
          await saveSettings(db, uid, String(f.get('start')), fee);
          await generateSubscriptions(db, apartments.map((a) => a.id));
          await reload();
        }}>
          <label>شهر البداية<input name="start" type="month" required /></label>
          <label>الاشتراك الشهري (جنيه)<input name="fee" inputMode="decimal" required /></label>
        </Form>}
        <div className="filter-row">{(['all','due','paid'] as const).map(k=><button key={k} aria-pressed={filter===k} onClick={()=>setFilter(k)}>{({all:'الكل',due:'ديون',paid:'مدفوعة'})[k]}</button>)}</div>
        <h2>الشقق · {apartments.length} شقة</h2>
        <Tower name={towerName} floors={floors} apartments={apartments.filter(a=>(a.number.includes(search.trim()) || ((a.ownerUid && data.ledger.ownerNames[a.ownerUid]) || a.ownerName || '').includes(search.trim())) && (filter==='all' || (ready && (filter==='due' ? (statements(ledger).get(a.id)?.totalDue??0)>0 : (statements(ledger).get(a.id)?.totalDue??0)===0))))} owner={owner} onSelect={(id)=>{setSelected(id);setTab('apartments');}} editable reload={reload}/>
      </>}


      {fundOpen && <div className="fund-overlay" onClick={()=>setFundOpen(false)}>
        <section className="fund-sheet" role="dialog" aria-modal="true" aria-label="كشف حساب العمارة" onClick={e=>e.stopPropagation()}>
          <div className="fund-grabber" role="button" tabIndex={0} aria-label="اسحب لأسفل لإغلاق كشف الحساب" onPointerDown={startFundDrag} onPointerUp={endFundDrag} onKeyDown={e=>{if(e.key==='Enter'||e.key===' ')setFundOpen(false);}} />
          <div className="fund-heading"><h2 onPointerDown={startFundDrag} onPointerUp={endFundDrag}>كشف حساب العمارة</h2><button onClick={()=>setFundOpen(false)} aria-label="إغلاق">×</button></div>
          <div className="fund-balance"><span>الرصيد الحالي</span><strong>{money(d.net+openingBalance)} <small>EGP</small></strong></div>
          <div className="fund-summary"><span className="fund-in">+ {money(fundIncome)}</span><span className="fund-out">− {money(fundExpense)}</span><span>آخر 6 أشهر · {fundEntries.length} حركة</span></div>
          <div className="fund-filters">{([{k:'all',t:'الكل'},{k:'income',t:'دخل'},{k:'expense',t:'مصروف'},{k:'adjustment',t:'تعديلات'},{k:'cash',t:'نقد'},{k:'bank',t:'البنك'}] as const).map(x=><button key={x.k} aria-pressed={fundFilter===x.k} onClick={()=>setFundFilter(x.k)}>{x.t}</button>)}</div>
          <div className="fund-table-wrap"><table className="fund-table"><thead><tr><th>التاريخ</th><th>البيان</th><th>دخل</th><th>خرج</th><th>الرصيد</th></tr></thead>
            <tbody>
              {visibleFundEntries.map(e=><tr key={e.id}><td>{e.date.slice(5).replace('-', '/')}</td><td>{e.label}</td><td className="fund-in">{e.income?'+ '+money(e.income):'—'}</td><td className="fund-out">{e.expense?'− '+money(e.expense):'—'}</td><td>{money(e.balance)}</td></tr>)}
              <tr><td>—</td><td>رصيد أول المدة</td><td>—</td><td>—</td><td>{money(fundOpeningBalance)}</td></tr>
              {!visibleFundEntries.length && <tr><td colSpan={5}>لا توجد حركات في هذا التصنيف خلال آخر 6 أشهر.</td></tr>}
            </tbody></table></div>
          <div className="fund-footer"><strong>الإجمالي</strong><span>{money(d.net+openingBalance)}</span><b className="fund-in">+ {money(fundIncome)}</b><b className="fund-out">− {money(fundExpense)}</b></div>
        </section>
      </div>}
      {tab === 'settings' && <>
        {<details className="card" open>
          <summary>تصفير مديونية السكان السابقة</summary>
          <Form title="بدء المديونية من يناير 2027" submit="تأكيد تصفير المديونية السابقة" onSubmit={async () => {
            if (!ready || !ledger.settings?.startPeriod) return 'النظام المالي غير مهيأ بعد. راجع إعدادات النظام المالي.';
            if (!window.confirm('تأكيد تصفير مديونية جميع الشقق حتى نهاية ديسمبر 2026؟ ستبقى إعفاءات يناير والاشتراكات الحالية.')) return 'تم إلغاء العملية.';
            try { await resetJanuary2027Debt(db, uid); await reload(); }
            catch (e) {
              const msg = e instanceof Error ? e.message : '';
              if (msg === 'reset-already-done') return 'تم التصفير من قبل.';
              if (msg === 'reset-payments-exist') return 'توجد دفعات مسجلة؛ لم يتم التصفير.';
              if (msg === 'reset-wrong-month') return 'هذا الإجراء متاح في يناير 2027 فقط.';
              return 'تعذر التصفير. راجع الصلاحيات والاتصال.';
            }
          }}><p>يلغي المديونية السابقة فقط، ويحافظ على إعفاءات يناير والاشتراكات الحالية وسجل العمليات ورصيد صندوق العمارة. ينفذ مرة واحدة.</p>{!ready && <p>النظام المالي غير مهيأ بعد.</p>}</Form>
        </details>}

        {nameSettings && <TowerNameForm name={towerName} onSave={(n)=>{setTowerName(n);window.dispatchEvent(new CustomEvent('tower-name-changed',{detail:n}));}}/>}
        {ready && <details className="card"><summary>تعديل الرصيد الافتتاحي للعمارة</summary>
          <Form title="الرصيد الافتتاحي" submit="حفظ الرصيد" onSubmit={async (f) => {
            const raw = String(f.get('balance')).trim();
            const negative = raw.startsWith('-');
            const magnitude = negative ? raw.slice(1) : raw;
            const value = parseMoney(magnitude);
            if (value === null && !/^0+(?:[.,٫]0{1,2})?$/.test(magnitude)) return 'أدخل رصيدًا صحيحًا.';
            await saveOpeningBalance(db, uid, (negative ? -1 : 1) * (value || 0)); await reload();
          }}>
            <p>الرصيد النقدي للعمارة عند بداية النظام، ويمكن تعديله لاحقًا. يقبل الصفر أو الرصيد السالب.</p>
            <label>الرصيد الافتتاحي (جنيه)<input name="balance" inputMode="decimal" defaultValue={String((ledger.settings?.openingBalance ?? 0) / 100)} required /></label>
          </Form>
        </details>}

      </>}
      {tab === 'apartments' && (managing ? <>
        <button onClick={() => setManaging(false)}>رجوع للشقق</button>
        <Manage data={data} reload={reload} />
      </> : current ? <>
        <button className="no-print" onClick={() => {setSelected('');setTab('home');}}>رجوع للشقق</button>
        <details className="card no-print"><summary>تعديل اسم المالك</summary>
          {current.ownerUid ? <Form title="بيانات المالك" submit="حفظ الاسم" onSubmit={async f=>{
            const name=String(f.get('name')).trim();
            if(!name)return 'أدخل اسم المالك.';
            await editOwner(current.ownerUid!,name,current.id,current.id);await reload();
          }}><label>اسم المالك<input name="name" defaultValue={owner(current.ownerUid)} required /></label></Form>
          : <p>لا يوجد مالك مرتبط بالشقة. يمكن ربط مالك من إدارة الملاك.</p>}
        </details>
        <section className="apartment-detail" dir="rtl">
          <h2>تفاصيل الشقة</h2>
          <p className="apartment-floor">{groups.find(g=>g.key===current.floorId)?.title ?? 'بدون دور'}</p>
          <div className="apartment-info"><span>رقم الشقة</span><strong>{current.number}</strong></div>
          <div className="apartment-info owner-info"><span>اسم المالك</span><strong>{(current.ownerUid && data.ledger.ownerNames[current.ownerUid]) || current.ownerName || 'بدون مالك'}</strong></div>
        </section>
        {ready && <Form title="الإعفاء من الدفع" submit="حفظ حالة الإعفاء" onSubmit={async f=>{
          await setApartmentExempt(db,current.id,uid,f.get('exempt')==='yes'); await reload();
        }}>
          <label>حالة الدفع<select name="exempt" defaultValue={(current as typeof current & {paymentExempt?:boolean}).paymentExempt?'yes':'no'}>
            <option value="no">ملتزم بالدفع</option><option value="yes">معفي من الدفع</option>
          </select></label>
          <p>يسري تغيير الإعفاء من الشهر الحالي، دون تعديل الأشهر السابقة.</p>
        </Form>}
        {ready && <Form title="الدفعة الشهرية للشقة" submit="حفظ الاشتراك" onSubmit={async f=>{
          const amount=parseMoney(String(f.get('rate')));
          if(!amount)return 'أدخل قيمة اشتراك صحيحة.';
          await saveApartmentRate(db,current.id,amount);await reload();
        }}><p>الاشتراك الحالي: {money(current.monthlyRate ?? ledger.settings?.monthlyFee ?? 0)}. التغيير يسري من الشهر القادم، ولا يغير الحركات السابقة.</p>
          <label>قيمة الاشتراك بالجنيه<input name="rate" inputMode="decimal" required defaultValue={((current.monthlyRate ?? ledger.settings?.monthlyFee ?? 0)/100).toString()}/></label>
        </Form>}
        <div className="debt-card"><span>الرصيد المتأخر</span><strong>{statement ? money(statement.totalDue) : '—'}</strong></div>
        {ready && current.ownerUid && <Form title="تسديد دفعة للمالك" submit="تأكيد التسديد" onSubmit={async f=>{const input=readPayment(f);if(!input)return 'أدخل مبلغًا صحيحًا.';await recordPayment(db,current.id,uid,input);await reload();}}><PaymentFields /></Form>}
        {statement ? <Report table={statementTable(current.number, statement)} /> : <p className="card">كشف الحساب غير متاح قبل إعداد النظام المالي.</p>}
        <Report table={paymentsTable(current.number, ledger.payments.filter((p) => p.apartmentId === current.id), methodLabel)} />
      </> : <>
        <p><button className="primary" onClick={() => setManaging(true)}>إدارة الأدوار والشقق والملاك</button></p>
        <Tower name={towerName} floors={floors} apartments={apartments} owner={owner} onSelect={setSelected} editable reload={reload}/>
        {groups.map((g) => (
          <section className="card" key={g.key}>
            <h2>{g.title}</h2>
            <ul className="list">
              {g.items.map((a) => <li key={a.id}>
                <button className="row" onClick={() => setSelected(a.id)}><b>شقة {a.number}</b><span>{owner(a.ownerUid)}</span></button>
              </li>)}
              {!g.items.length && <li>لا توجد شقق.</li>}
            </ul>
          </section>
        ))}
        {!groups.length && <p>لا توجد أدوار أو شقق.</p>}
      </>)}

      {tab === 'record' && <>
        {!ready ? <p className="card">تسجيل الدفعات غير متاح قبل إعداد النظام المالي.</p> :
          <Form title="تسجيل دفعة نيابة عن المالك" submit="حفظ الدفعة" onSubmit={async (f) => {
            const input = readPayment(f);
            if (!input) return 'أدخل مبلغًا صحيحًا.';
            await recordPayment(db, String(f.get('apartment')), uid, input);
            await reload();
          }}>
            <label>الشقة<select name="apartment" required>
              <option value="">اختر الشقة</option>
              {apartments.map((a) => <option key={a.id} value={a.id}>{a.number} — {owner(a.ownerUid)}</option>)}
            </select></label>
            <p>يُسدد الأقدم أولًا.</p>
            <PaymentFields />
          </Form>}
        <Form title="تسجيل مصروف" submit="حفظ المصروف" onSubmit={async (f) => {
          const amount = parseMoney(String(f.get('amount')));
          const description = String(f.get('description')).trim();
          const category = String(f.get('category')).trim();
          if (!amount) return 'أدخل مبلغًا صحيحًا.';
          if (!description || !category) return 'أدخل التصنيف والبيان.';
          await addExpense(db, uid, { name: description, description, category, amount, spentAt: String(f.get('date')) });
          await reload();
        }}>
          <label>التصنيف<input name="category" list="categories" required maxLength={60} /></label>
          <datalist id="categories">{[...new Set(ledger.expenses.map((e) => (e as { category?: string }).category).filter(Boolean))].map((c) => <option key={c} value={c} />)}</datalist>
          <label>البيان<input name="description" required maxLength={200} /></label>
          <label>المبلغ (جنيه)<input name="amount" inputMode="decimal" required /></label>
          <label>التاريخ<input name="date" type="date" max={today()} defaultValue={today()} required /></label>
        </Form>
        <section className="card">
          <h2>سجل المصروفات والفواتير</h2>
          <ul className="list">
            {[...ledger.expenses].sort((a, b) => b.spentAt.localeCompare(a.spentAt)).map((e, i) => {
              const reversalOf = (e as typeof e & { reversalOf?: string }).reversalOf;
              const alreadyReversed = ledger.expenses.some((x) => (x as typeof x & { reversalOf?: string }).reversalOf === e.id);
              return <li key={i}>
                <span>{e.spentAt} · {e.category} · {e.description} · {formatMoney(e.amount)}</span>
                {!reversalOf && !alreadyReversed && <Form title="تصحيح المصروف (قيد عكسي)" submit="عكس المصروف" onSubmit={async (f) => {
                  const reason = String(f.get('reason')).trim();
                  if (!reason) return 'اكتب سبب التصحيح.';
                  await reverseExpense(db, e.id, uid, reason);
                  await reload();
                }}>
                  <label>سبب التصحيح<input name="reason" required maxLength={300} /></label>
                </Form>}
                {reversalOf && <small>قيد عكسي للمصروف الأصلي.</small>}
              </li>;
            })}
            {!ledger.expenses.length && <li>لا توجد مصروفات مسجلة.</li>}
          </ul>
        </section>
        <section className="card">
          <h2>سجل الدفعات وتصحيحها</h2>
          <ul className="list">
            {[...ledger.payments].sort((a, b) => b.paidAt.localeCompare(a.paidAt)).map((p) => {
              const reversalOf = (p as typeof p & { reversalOf?: string }).reversalOf;
              const alreadyReversed = ledger.payments.some((x) => (x as typeof x & { reversalOf?: string }).reversalOf === p.id);
              return <li key={p.id}>
                <span>شقة {number(p.apartmentId)} · {p.paidAt} · {formatMoney(p.amount)} {p.reference ? `· ${p.reference}` : ''}</span>
                {!reversalOf && !alreadyReversed && <Form title="تصحيح الدفعة (قيد عكسي)" submit="عكس الدفعة" onSubmit={async (f) => {
                  const reason = String(f.get('reason')).trim();
                  if (!reason) return 'اكتب سبب التصحيح.';
                  await reversePayment(db, p.id, uid, reason);
                  await reload();
                }}>
                  <label>سبب التصحيح<input name="reason" required maxLength={300} /></label>
                </Form>}
                {reversalOf && <small>قيد عكسي للدفعة الأصلية.</small>}
              </li>;
            })}
            {!ledger.payments.length && <li>لا توجد دفعات مسجلة.</li>}
          </ul>
        </section>
      </>}

      {tab === 'requests' && <>
        <JoinRequests apartments={apartments} />
        <section className="card">
          <h2>طلبات الدفع المعلقة</h2>
          {!pendingPay ? <p>طلبات تأكيد الدفع غير مفعّلة بعد.</p> : !pendingPay.length ? <p>لا توجد طلبات.</p> :
            <ul className="list">{pendingPay.map((r) => (
              <Decide key={r.id} months={statements(ledger).get(r.apartmentId)?.lines.filter((line) => line.outstanding > 0).map((line) => ({ period: line.period, outstanding: line.outstanding }))} run={async (s, reason, selected) => {
                await (s === 'approved' ? approvePayment(db, r.id, uid, selected) : rejectPayment(db, r.id, uid, reason));
                await reload();
              }}>
                شقة {number(r.apartmentId)} — {formatMoney(r.amount)} — {r.paidAt} — {methodLabel[r.method]} {r.reference && <bdi>{r.reference}</bdi>}
              </Decide>))}</ul>}
        </section>
        <section className="card">
          <h2>طلبات إعفاء الشقة الشاغرة المعلقة</h2>
          {!travelRecords.some((r) => r.status === 'pending') && <p>لا توجد طلبات شغور معلقة.</p>}
          <ul className="list">
            {travelRecords.filter((r) => r.status === 'pending').map((r) => (
              <Decide key={r.id} run={async (status, reason) => {
                await decideTravel(db, r.id, uid, status, reason);
                await reload();
              }}>
                شقة {number(r.apartmentId)} — من {r.fromDate.slice(0, 7)} إلى {r.toDate.slice(0, 7)}
              </Decide>
            ))}
          </ul>
          <h2>تسجيل إعفاء شقة شاغرة</h2>
          <Form title="إعفاء شقة من الاشتراك لأن الشقة شاغرة" submit="تسجيل الإعفاء" onSubmit={async (f) => {
            const apartmentId = String(f.get('apartment'));
            const apartment = apartments.find((x) => x.id === apartmentId);
            if (!apartment?.ownerUid) return 'اختر شقة مرتبطة بمالك.';
            const from = String(f.get('from'));
            const to = String(f.get('to'));
            if (!from || !to || to < from) return 'راجع فترة الإعفاء.';
            await recordExemption(db, uid, apartmentId, apartment.ownerUid, from, to);
            await reload();
          }}>
            <label>الشقة<select name="apartment" required>
              <option value="">اختر شقة</option>
              {apartments.filter((a) => a.ownerUid).map((a) => <option key={a.id} value={a.id}>{a.number} — {owner(a.ownerUid)}</option>)}
            </select></label>
            <label>من شهر<input name="from" type="month" required /></label>
            <label>إلى شهر<input name="to" type="month" required /></label>
          </Form>
          <h2>الإعفاءات المسجلة</h2>
          {!travelRecords.length && <p>لا توجد إعفاءات مسجلة.</p>}
          <ul className="list">
            {travelRecords.map((r) => (
              <li key={r.id} className="request">
                <span>شقة {number(r.apartmentId)}: من {r.fromDate.slice(0, 7)} إلى {r.toDate.slice(0, 7)}</span>
                <b className={r.status}>{statusLabel[r.status]}</b>
                {r.status === 'approved' && <>
                  <Form title="تعديل فترة الإعفاء" submit="حفظ التعديل" onSubmit={async (f) => {
                    const from = String(f.get('from'));
                    const to = String(f.get('to'));
                    if (!from || !to || to < from) return 'راجع فترة الإعفاء.';
                    await changeExemption(db, r.id, uid, from, to);
                    await reload();
                  }}>
                    <label>من شهر<input name="from" type="month" defaultValue={r.fromDate.slice(0, 7)} required /></label>
                    <label>إلى شهر<input name="to" type="month" defaultValue={r.toDate.slice(0, 7)} required /></label>
                  </Form>
                  <Form title="إنهاء الإعفاء" submit="إنهاء" onSubmit={async (f) => {
                    const lastPeriod = String(f.get('lastPeriod'));
                    if (!lastPeriod) return 'حدد آخر شهر للإعفاء.';
                    await endExemption(db, r.id, uid, lastPeriod);
                    await reload();
                  }}>
                    <label>آخر شهر معفى<input name="lastPeriod" type="month" max={r.toDate.slice(0, 7)} required /></label>
                  </Form>
                </>}
              </li>
            ))}
          </ul>
        </section>
      </>}

      {tab === 'reports' && <>
        <div className="card no-print">
          <label>نوع التقرير<select value={kind} onChange={(e) => setKind(e.target.value as keyof typeof reportKinds)}>
            {Object.entries(reportKinds).map(([k, v]) => <option key={k} value={k}>{v}</option>)}
          </select></label>
          {kind !== 'arrears' && <label>{kind === 'annual' ? 'أي شهر من السنة' : 'الشهر'}
            <input type="month" value={month} onChange={(e) => e.target.value && setMonth(e.target.value)} />
          </label>}
        </div>
        {kind === 'arrears' && !ready ? <p className="card">تقرير المتأخرات غير متاح قبل إعداد النظام المالي.</p> : <Report table={table()} />}
      </>}
    </>
  );
}
