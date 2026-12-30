import { useState } from 'react';
import { db } from '../firebase';
import { recordPayment } from '../finance/service';
import { Form, PaymentFields, readPayment } from './components';
import { formatMoney } from './format';
import { dashboard, statements, type Ledger } from './reports';
import type { Floor } from '../models';

export default function BuildingHome({ ledger, floors, ready, uid, reload }: {
 ledger: Ledger; floors: (Floor & {id:string})[]; ready:boolean; uid:string; reload:()=>Promise<void>;
}) {
 const [search,setSearch]=useState('');
 const [view,setView]=useState<'fund'|'debt'|'apartment'|null>(null);
 const [selected,setSelected]=useState('');
 const [paid,setPaid]=useState(false);
 const all=statements(ledger);
 const d=dashboard(ledger,floors.length);
 const money=(v:number)=>ready?formatMoney(v):'—';
 const owner=(id:string|null)=>(id&&ledger.ownerNames[id])||'بدون مالك';
 const current=ledger.apartments.find(a=>a.id===selected);
 const statement=current&&all.get(current.id);
 const debt=ledger.apartments.filter(a=>(all.get(a.id)?.totalDue??0)>0);
 const norm=(s:string)=>s.trim().toLowerCase().replace(/[٠-٩]/g,c=>String(c.charCodeAt(0)-1632));
 const matches=(a:typeof ledger.apartments[number])=>norm(a.number+' '+owner(a.ownerUid)).includes(norm(search));
 const groups=[...floors].sort((a,b)=>b.number-a.number).map(f=>({id:f.id,title:'الطابق '+f.number,items:ledger.apartments.filter(a=>a.floorId===f.id&&matches(a))}));
 const unknown=ledger.apartments.filter(a=>!floors.some(f=>f.id===a.floorId)&&matches(a));
 if(unknown.length)groups.push({id:'other',title:'بدون دور',items:unknown});
 const open=(id:string)=>{setSelected(id);setPaid(false);setView('apartment');};
 const entries=[...ledger.payments.map(p=>({date:p.paidAt,label:'دفعة من سكان العمارة',amount:p.amount})),...ledger.expenses.map(e=>({date:e.spentAt,label:e.description,amount:-e.amount}))].sort((a,b)=>b.date.localeCompare(a.date));
 return <>
 <button className="balance-hero home-card" onClick={()=>setView('fund')}><span>رصيد صندوق العمارة</span><strong>{money(d.net+(ledger.settings?.openingBalance??0))}</strong><small>اضغط لكشف حساب العمارة ‹</small></button>
 <button className="debt-card home-card" onClick={()=>setView('debt')}><span>ديون على السكان</span><strong>{money(d.due)}</strong><small>{ready?debt.length+' شقة مدينة':'—'}</small></button>
 <label className="home-search"><input placeholder="بحث عن اسم أو رقم شقة" value={search} onChange={e=>setSearch(e.target.value)}/></label>
 {groups.map(g=>g.items.length>0&&<section key={g.id}><h2>{g.title}</h2><div className="home-grid">{g.items.sort((a,b)=>a.number.localeCompare(b.number,undefined,{numeric:true})).map(a=>{
 const s=all.get(a.id);return <button key={a.id} className={'apt-card '+(!ready?'':s?.totalDue?'owing':'settled')} onClick={()=>open(a.id)}><b>شقة رقم {a.number}</b><span>{owner(a.ownerUid)}</span><strong>{ready?(s?.totalDue?formatMoney(s.totalDue):'مدفوعة ✓'):'—'}</strong></button>;
 })}</div></section>)}
 {!groups.some(g=>g.items.length>0)&&<p>لا توجد شقق مطابقة.</p>}
 {view&&<div className="home-overlay" onClick={()=>setView(null)}><section className="home-sheet" role="dialog" aria-modal="true" onClick={e=>e.stopPropagation()}>
 <button className="sheet-close" onClick={()=>setView(null)} aria-label="إغلاق">×</button>
 {view==='fund'&&<><h2>كشف حساب العمارة</h2><p>الرصيد الافتتاحي: {money(ledger.settings?.openingBalance??0)}</p><p>الإيرادات: {money(d.revenue)} · المصروفات: {money(d.expenses)}</p><ul className="list">{entries.map((e,i)=><li key={i}><span>{e.date} · {e.label}</span><b>{money(e.amount)}</b></li>)}</ul></>}
 {view==='debt'&&<><h2>ديون على السكان</h2><p>{ready?debt.length+' شقة مدينة':'البيانات المالية غير متاحة'} · {money(d.due)}</p>{debt.map(a=><button className="row" key={a.id} onClick={()=>open(a.id)}><span>شقة {a.number} · {owner(a.ownerUid)}</span><b>{money(all.get(a.id)?.totalDue??0)}</b></button>)}</>}
 {view==='apartment'&&current&&<><h2>شقة {current.number}</h2><p>{owner(current.ownerUid)}</p><p>الرصيد المتأخر: <b>{money(statement?.arrears??0)}</b></p><p>إجمالي المستحق: <b>{money(statement?.totalDue??0)}</b></p>
 {ready&&<Form title="تسديد دفعة للمالك" submit="تأكيد التسديد" onSubmit={async f=>{const input=readPayment(f);if(!input)return 'أدخل مبلغًا صحيحًا.';await recordPayment(db,current.id,uid,{...input,notes:String(f.get('notes')??'').trim()});await reload();setPaid(true);}}>
 <PaymentFields/><label>ملاحظات (اختياري)<textarea name="notes" maxLength={500}/></label></Form>}
 {paid&&<p role="status">تم تسجيل الدفعة.</p>}
 <h2>سجل حركات الدفع</h2><ul className="list">{ledger.payments.filter(p=>p.apartmentId===current.id).sort((a,b)=>b.paidAt.localeCompare(a.paidAt)).map(p=><li key={p.id}><span>{p.paidAt}{(p as typeof p & {notes?:string}).notes?' · '+(p as typeof p & {notes?:string}).notes:''}</span><b>{formatMoney(p.amount)}</b></li>)}</ul>
 </>}
 </section></div>}
 </>;
}
