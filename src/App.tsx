import { FormEvent, useEffect, useState } from 'react';
import { onAuthStateChanged, signInWithEmailAndPassword, signOut, User } from 'firebase/auth';
import { doc, getDoc } from 'firebase/firestore';
import { auth, db } from './firebase';
import type { UserProfile } from './models';
import Admin from './ui/Admin';
import Owner from './ui/Owner';

export default function App() {
  const [user, setUser] = useState<User | null>();
  const [profile, setProfile] = useState<UserProfile>();
  const [error, setError] = useState('');
  const [busy, setBusy] = useState(false);

  useEffect(() => onAuthStateChanged(auth, async (u) => {
    setUser(u); setProfile(undefined); setError('');
    if (!u) return;
    try {
      const snap = await getDoc(doc(db, 'users', u.uid));
      if (auth.currentUser?.uid !== u.uid) return; // account changed while loading
      if (snap.exists()) setProfile(snap.data() as UserProfile);
      else setError('الحساب غير مفعّل. تواصل مع مسؤول العمارة.');
    } catch { setError('تعذر تحميل الحساب. أعد المحاولة.'); }
  }), []);

  async function login(e: FormEvent<HTMLFormElement>) {
    e.preventDefault();
    const f = new FormData(e.currentTarget);
    setBusy(true); setError('');
    try { await signInWithEmailAndPassword(auth, String(f.get('email')), String(f.get('password'))); }
    catch { setError('تعذر الدخول. تأكد من البريد وكلمة المرور والاتصال.'); }
    setBusy(false);
  }

  if (user === undefined) return <p role="status">جارٍ التحميل…</p>;
  return (
    <>
      <header className="no-print">
        <h1>إدارة العمارة</h1>
        {user && <button onClick={() => signOut(auth)}>خروج</button>}
      </header>
      <main>
        {profile && <p className="no-print">{profile.name} · {profile.role === 'admin' ? 'مسؤول' : 'مالك'}</p>}
        {error && <p role="alert">{error}</p>}
        {!user && (
          <form className="card" onSubmit={login}>
            <h2>تسجيل الدخول</h2>
            <label>البريد الإلكتروني<input name="email" type="email" autoComplete="username" dir="ltr" required /></label>
            <label>كلمة المرور<input name="password" type="password" autoComplete="current-password" dir="ltr" required /></label>
            <button className="primary" disabled={busy}>دخول</button>
          </form>
        )}
        {user && profile?.role === 'admin' && <Admin key={user.uid} uid={user.uid} />}
        {user && profile?.role === 'owner' && (profile.apartmentId
          ? <Owner key={user.uid} profile={profile} uid={user.uid} />
          : <p role="alert">لا توجد شقة مرتبطة بحسابك.</p>)}
      </main>
    </>
  );
}
