import { FormEvent, useEffect, useState } from 'react';
import { onAuthStateChanged, signInWithEmailAndPassword, signOut, User } from 'firebase/auth';
import { doc, getDoc } from 'firebase/firestore';
import { auth, db } from './firebase';
import type { UserProfile } from './models';

export default function App() {
  const [user, setUser] = useState<User | null>();
  const [profile, setProfile] = useState<UserProfile>();
  const [error, setError] = useState('');

  useEffect(() => onAuthStateChanged(auth, async (u) => {
    setUser(u); setProfile(undefined); setError('');
    if (!u) return;
    try {
      const snap = await getDoc(doc(db, 'users', u.uid));
      if (snap.exists()) setProfile(snap.data() as UserProfile);
      else setError('الحساب غير مفعّل. تواصل مع مسؤول العمارة.');
    } catch { setError('تعذر تحميل الحساب. أعد المحاولة.'); }
  }), []);

  async function login(e: FormEvent<HTMLFormElement>) {
    e.preventDefault();
    const f = new FormData(e.currentTarget);
    try { await signInWithEmailAndPassword(auth, String(f.get('email')), String(f.get('password'))); }
    catch { setError('البريد أو كلمة المرور غير صحيحة.'); }
  }

  if (user === undefined) return <p>جارٍ التحميل</p>;
  return (
    <main>
      <h1>إدارة العمارة</h1>
      {error && <p role="alert">{error}</p>}
      {!user ? (
        <form onSubmit={login}>
          <label>البريد الإلكتروني <input name="email" type="email" required /></label>
          <label>كلمة المرور <input name="password" type="password" required /></label>
          <button>دخول</button>
        </form>
      ) : (
        <>
          {profile && <p>{profile.name}: {profile.role === 'admin' ? 'مسؤول' : 'مالك'}</p>}
          <button onClick={() => signOut(auth)}>خروج</button>
        </>
      )}
    </main>
  );
}
