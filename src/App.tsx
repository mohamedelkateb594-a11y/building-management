import { FormEvent, useEffect, useState } from 'react';
import { onAuthStateChanged, sendPasswordResetEmail, signInWithEmailAndPassword, signOut, User } from 'firebase/auth';
import { doc, getDoc } from 'firebase/firestore';
import { auth, db } from './firebase';
import type { UserProfile } from './models';
import Admin from './ui/Admin';
import { useTowerName } from './ui/Tower';
import Owner from './ui/Owner';
import Join from './ui/Join';
import { createUserWithEmailAndPassword } from 'firebase/auth';

export default function App() {
  const [towerName,setTowerName] = useTowerName();
  useEffect(()=>{const f=(e:Event)=>setTowerName((e as CustomEvent<string>).detail);window.addEventListener('tower-name-changed',f);return()=>window.removeEventListener('tower-name-changed',f);},[setTowerName]);
  const [user, setUser] = useState<User | null>();
  const [profile, setProfile] = useState<UserProfile>();
  const [error, setError] = useState('');
  const [notice, setNotice] = useState('');
  const [search,setSearch] = useState('');
  const [email, setEmail] = useState('');
  const [busy, setBusy] = useState(false);
  const [, setDebugInfo] = useState('');
  const [register, setRegister] = useState(false);
  const [loaded, setLoaded] = useState(false);

  useEffect(() => onAuthStateChanged(auth, async (u) => {
    setUser(u); setProfile(undefined); setError(''); setDebugInfo(''); setLoaded(false);
    if (!u) { setLoaded(true); return; }
    try {
      const userDoc = doc(db, 'users', u.uid);
      const snap = await getDoc(userDoc);
      if (auth.currentUser?.uid !== u.uid) return;
      if (snap.exists()) {
        const data = snap.data();
        const rawRole = data.role ?? data.Role;
        const normalizedRole = typeof rawRole === 'string' ? rawRole.trim().toLowerCase() : '';
        setDebugInfo([
          `Firebase project: ${db.app.options.projectId}`,
          `Document path: users/${u.uid}`,
          `Document exists: ${snap.exists()}`,
          `Field names: ${Object.keys(data).join(', ')}`,
          `Full document data: ${JSON.stringify(data)}`,
          `Role value: ${JSON.stringify(rawRole)}`,
          `Role type: ${typeof rawRole}`,
        ].join(' | '));
        if (normalizedRole === 'admin' || normalizedRole === 'owner') {
          setProfile({ name: String(data.name ?? data.Name ?? ''), role: normalizedRole, apartmentId: typeof data.apartmentId === 'string' ? data.apartmentId : null });
        } else {
          setProfile(undefined);
          setError('دور الحساب غير معروف. تواصل مع مسؤول العمارة.');
        }
      } else {
        setDebugInfo(`Firebase project: ${db.app.options.projectId} | Document path: users/${u.uid} | Document exists: false`);
        // Applicant has no approved profile yet.
      }
    } catch (e) {
      setDebugInfo(`Firebase project: ${db.app.options.projectId} | UID: ${u.uid} | Read error: ${e instanceof Error ? e.message : String(e)}`);
      setError('تعذر تحميل الحساب. حاول مرة أخرى أو تواصل مع المسؤول.');
    } finally { if (auth.currentUser?.uid === u.uid) setLoaded(true); }
  }), []);

  async function login(e: FormEvent<HTMLFormElement>) {
    e.preventDefault();
    const f = new FormData(e.currentTarget);
    setBusy(true); setError(''); setNotice('');
    try {
      if (register) await createUserWithEmailAndPassword(auth, String(f.get('email')).trim(), String(f.get('password')));
      else await signInWithEmailAndPassword(auth, String(f.get('email')).trim(), String(f.get('password')));
    }
    catch { setError('تعذر الدخول. تأكد من البريد وكلمة المرور والاتصال.'); }
    setBusy(false);
  }

  async function resetPassword() {
    if (!email.trim()) { setError('اكتب البريد الإلكتروني أولاً.'); return; }
    setBusy(true); setError(''); setNotice('');
    try {
      await sendPasswordResetEmail(auth, email.trim());
      setNotice('لو البريد مسجل، هيوصلك رابط إعادة تعيين كلمة المرور.');
    } catch {
      setError('تعذر إرسال رابط إعادة التعيين. راجع البريد وإعدادات Firebase Authentication.');
    }
    setBusy(false);
  }

  if (user === undefined) return <p role="status">جارٍ التحميل…</p>;
  return (
    <>
      <header className="no-print">
        
        {user && profile && <button aria-label="القائمة والإعدادات" onClick={()=>window.dispatchEvent(new Event('open-building-menu'))}>☰</button>}
        <h1>🏢 {user ? towerName : 'إدارة العمارة'}</h1>
        {user && <button onClick={() => signOut(auth)}>خروج</button>}
      </header>
      {user && profile?.role === 'admin' && <div className="top-search no-print"><label className="search-box"><input aria-label="بحث عن اسم أو رقم شقة" value={search} onChange={e=>{setSearch(e.target.value);window.dispatchEvent(new Event('building-home'));}} placeholder="بحث عن اسم أو رقم شقة" /></label></div>}
      <main>
        {profile && <p className="no-print">{profile.name} · {profile.role === 'admin' ? 'مسؤول' : 'مالك'}</p>}
        {error && <p role="alert">{error}</p>}
        {notice && <p role="status">{notice}</p>}
        {!user && (
          <form className="card" onSubmit={login}>
            <h2>{register ? 'إنشاء حساب مالك' : 'تسجيل الدخول'}</h2>
            <label>البريد الإلكتروني<input name="email" type="email" value={email} onChange={(e) => setEmail(e.target.value)} autoComplete="username" dir="ltr" required /></label>
            <label>كلمة المرور<input name="password" type="password" autoComplete={register ? "new-password" : "current-password"} minLength={6} dir="ltr" required /></label>
            <button className="primary" disabled={busy}>{register ? "إنشاء الحساب" : "دخول"}</button>
            <button type="button" disabled={busy} onClick={() => { setRegister(!register); setError(""); setNotice(""); }}>{register ? "لدي حساب بالفعل" : "إنشاء حساب مالك جديد"}</button>
            <button type="button" disabled={busy} onClick={resetPassword}>نسيت كلمة المرور؟</button>
          </form>
        )}
        {user && loaded && !profile && !error && <Join key={user.uid} uid={user.uid} email={user.email ?? ""} />}
        {user && profile?.role === 'admin' && <Admin key={user.uid} uid={user.uid} search={search} setSearch={setSearch} />}
        {user && profile?.role === 'owner' && (profile.apartmentId
          ? <Owner key={user.uid} profile={profile} uid={user.uid} />
          : <p role="alert">لا توجد شقة مرتبطة بحسابك.</p>)}
      </main>
    </>
  );
}
