import { useEffect, useState } from 'react';
import { doc, getDoc, setDoc } from 'firebase/firestore';
import { db } from '../firebase';
import { Form } from './components';
import { addApartment } from './building';
import type { Floor, Apartment } from '../models';
export function useTowerName() {
 const [name,setName]=useState('العمارة');
 useEffect(()=>{getDoc(doc(db,'building','main')).then(s=>{if(s.exists() && typeof s.data().name==='string')setName(s.data().name);}).catch(()=>{});},[]);
 return [name,setName] as const;
}
export function TowerNameForm({name,onSave}:{name:string;onSave:(n:string)=>void}) {
 return <Form title="اسم البرج" submit="حفظ الاسم" onSubmit={async f=>{const n=String(f.get('name')).trim();if(!n||n.length>80)return 'اكتب اسمًا صحيحًا.';await setDoc(doc(db,'building','main'),{name:n},{merge:true});onSave(n);}}><label>اسم البرج<input name="name" defaultValue={name} maxLength={80} required/></label></Form>;
}
export function Drawer({open,close,items}:{open:boolean;close:()=>void;items:{label:string;action:()=>void}[]}) {
 useEffect(()=>{if(!open)return;const f=(e:KeyboardEvent)=>{if(e.key==='Escape')close();};window.addEventListener('keydown',f);return()=>window.removeEventListener('keydown',f);},[open,close]);
 if(!open)return null;
 return <div className="drawer-overlay no-print" onClick={close}><aside className="drawer" role="dialog" aria-modal="true" aria-label="القائمة" onClick={e=>e.stopPropagation()}><div className="drawer-head"><strong>القائمة والإعدادات</strong><button onClick={close} aria-label="إغلاق">×</button></div>{items.map(i=><button className="drawer-item" key={i.label} onClick={()=>{close();i.action();}}>{i.label} ‹</button>)}</aside></div>;
}
export function Tower({name,floors,apartments,owner,selected,onSelect,editable=false,reload}:{name:string;floors:(Floor & {id:string})[];apartments:(Apartment & {id:string})[];owner:(id:string|null)=>string;selected?:string|null;onSelect?:(id:string)=>void;editable?:boolean;reload?:()=>Promise<void>}) {
 const [all,setAll]=useState(true);const [adding,setAdding]=useState<string|null>(null);
 const sorted=[...floors].sort((a,b)=>b.number-a.number);
 return <section className="tower-section"><h2>🏢 سكان العمارة</h2><p className="muted">تعرّف على جيرانك</p><div className="tower"><div className="tower-roof"><span>🌳</span><strong>{name}</strong><span>🌳</span></div>
 {(all?sorted:sorted.slice(0,3)).map(f=><div className="tower-floor" key={f.id}><div className="floor-label">الدور {f.number}</div><div className="floor-rooms">{apartments.filter(a=>a.floorId===f.id).sort((a,b)=>a.number.localeCompare(b.number,undefined,{numeric:true})).map(a=><button key={a.id} className={'room '+(selected===a.id?'my-room':'')} onClick={()=>onSelect?.(a.id)} disabled={!onSelect}><b>{a.number}</b><span>{a.ownerUid?owner(a.ownerUid):(a.ownerName || 'شقة شاغرة')}</span></button>)}
 {editable&&<button className="room add-room" onClick={()=>setAdding(adding===f.id?null:f.id)}>＋</button>}</div>
 {adding===f.id&&editable&&reload&&<Form title={'إضافة شقة للدور '+f.number} submit="إضافة" onSubmit={async form=>{const n=String(form.get('number')).trim();if(!n||apartments.some(a=>a.number===n))return 'رقم الشقة مستخدم أو غير صحيح.';await addApartment(f.id,n);setAdding(null);await reload();}}><label>رقم الشقة<input name="number" required maxLength={10}/></label></Form>}</div>)}
 <div className="tower-entry">🚪</div></div>{sorted.length>3&&<button className="wide" onClick={()=>setAll(!all)}>{all?'عرض أقل':'عرض جميع الطوابق'} ⌄</button>}</section>;
}
