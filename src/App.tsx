import { FormEvent, useEffect, useRef, useState } from 'react';
import { onAuthStateChanged, sendPasswordResetEmail, signInWithEmailAndPassword, signOut, User } from 'firebase/auth';
import { doc, getDoc } from 'firebase/firestore';
import { auth, db } from './firebase';
import type { UserProfile } from './models';
import { LockScreen, LockSettings } from './DeviceLock';
import { hasLock } from './deviceLock';
import Admin from './ui/Admin';
import Owner from './ui/Owner';

/** Time in the background after which the app locks again. */
const RELOCK_MS = 5 * 60 * 1000;

export default function App() {
  const [user, setUser] = useState<User | null>();
  const [profile, setProfile] = useState<UserProfile>();
  const [error, setError] = useState('');
  const [notice, setNotice] = useState('');
  const [email, setEmail] = useState('');
  const [busy, setBusy] = useState(false);
  const [locked, setLocked] = useState(false);
  // True while signing in with the password, so that session is not locked straight away.
  const typedPassword = useRef(false);

  useEffect(() => onAuthStateChanged(auth, async (u) => {
    setLocked(!!u && !typedPassword.current && hasLock(u.uid));
    typedPassword.current = false;
    setUser(u); setProfile(undefined); setError('');
    if (!u) return;
    try {
      const snap = await getDoc(doc(db, 'users', u.uid));
      if (auth.currentUser?.uid !== u.uid) return;
      if (!snap.exists()) {
        setError(`الحساب غير مفعّل. تواصل مع مسؤول العمارة. (UID: ${u.uid})`);
        return;
      }
      const data = snap.data();
      const rawRole = data.role ?? data.Role;
      const role = typeof rawRole === 'string' ? rawRole.trim().toLowerCase() : '';
      if (role === 'admin' || role === 'owner') {
        setProfile({ name: String(data.name ?? data.Name ?? ''), role, apartmentId: typeof data.apartmentId === 'string' ? data.apartmentId : null });
      } else {
        setError(`دور الحساب غير معروف. تواصل مع مسؤول العمارة. (UID: ${u.uid})`);
      }
    } catch {
      setError('تعذر تحميل الحساب. تأكد من الاتصال ثم أعد فتح التطبيق.');
    }
  }), []);

  const uid = user?.uid;
  useEffect(() => {
    if (!uid) return;
    let hiddenAt = 0;
    const onVisibility = () => {
      if (document.hidden) hiddenAt = Date.now();
      else if (hiddenAt && Date.now() - hiddenAt > RELOCK_MS && hasLock(uid)) setLocked(true);
    };
    document.addEventListener('visibilitychange', onVisibility);
    return () => document.removeEventListener('visibilitychange', onVisibility);
  }, [uid]);

  async function login(e: FormEvent<HTMLFormElement>) {
    e.preventDefault();
    const f = new FormData(e.currentTarget);
    setBusy(true); setError(''); setNotice('');
    typedPassword.current = true;
    try { await signInWithEmailAndPassword(auth, String(f.get('email')), String(f.get('password'))); }
    catch { typedPassword.current = false; setError('تعذر الدخول. تأكد من البريد وكلمة المرور والاتصال.'); }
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
        <h1>إدارة العمارة</h1>
        {user && <button onClick={() => signOut(auth)}>خروج</button>}
      </header>
      <main>
        {profile && !locked && <p className="no-print">{profile.name} · {profile.role === 'admin' ? 'مسؤول' : 'مالك'}</p>}
        {error && <p role="alert">{error}</p>}
        {notice && <p role="status">{notice}</p>}
        {!user && (
          <form className="card" onSubmit={login}>
            <h2>تسجيل الدخول</h2>
            <label>البريد الإلكتروني<input name="email" type="email" value={email} onChange={(e) => setEmail(e.target.value)} autoComplete="username" dir="ltr" required /></label>
            <label>كلمة المرور<input name="password" type="password" autoComplete="current-password" dir="ltr" required /></label>
            <button className="primary" disabled={busy}>دخول</button>
            <button type="button" disabled={busy} onClick={resetPassword}>نسيت كلمة المرور؟</button>
          </form>
        )}
        {user && locked && <LockScreen uid={user.uid} onUnlock={() => setLocked(false)} onPassword={() => signOut(auth)} />}
        {user && !locked && profile?.role === 'admin' && <Admin key={user.uid} uid={user.uid} />}
        {user && !locked && profile?.role === 'owner' && (profile.apartmentId
          ? <Owner key={user.uid} profile={profile} uid={user.uid} />
          : <p role="alert">لا توجد شقة مرتبطة بحسابك.</p>)}
        {user && !locked && profile && <LockSettings key={user.uid} uid={user.uid} label={user.email ?? profile.name} />}
      </main>
    </>
  );
}
