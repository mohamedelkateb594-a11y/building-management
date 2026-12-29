import { useEffect, useState } from 'react';
import { disableLock, enableLock, hasLock, lockSupported, unlock } from './deviceLock';

export function LockScreen({ uid, onUnlock, onPassword }: { uid: string; onUnlock: () => void; onPassword: () => void }) {
  const [error, setError] = useState('');
  const [busy, setBusy] = useState(false);
  async function open() {
    setBusy(true); setError('');
    try {
      if (await unlock(uid)) onUnlock();
      else setError('تعذر التحقق. حاول مرة أخرى أو ادخل بكلمة المرور.');
    } catch { setError('تعذر التحقق. حاول مرة أخرى أو ادخل بكلمة المرور.'); }
    setBusy(false);
  }
  return (
    <section className="card">
      <h2>التطبيق مقفول</h2>
      <button className="primary" disabled={busy} onClick={open}>فتح بالبصمة أو الوجه أو قفل الجهاز</button>
      <button onClick={onPassword}>الدخول بكلمة المرور</button>
      {error && <p role="alert">{error}</p>}
    </section>
  );
}

export function LockSettings({ uid, label }: { uid: string; label: string }) {
  const [supported, setSupported] = useState(false);
  const [enabled, setEnabled] = useState(() => hasLock(uid));
  const [error, setError] = useState('');
  useEffect(() => { void lockSupported().then(setSupported); }, []);
  if (!supported && !enabled) return null;
  async function toggle() {
    setError('');
    try {
      if (enabled) disableLock(uid); else await enableLock(uid, label);
      setEnabled(!enabled);
    } catch { setError('تعذر تفعيل القفل على هذا الجهاز.'); }
  }
  return (
    <details className="card no-print">
      <summary>قفل التطبيق على هذا الجهاز</summary>
      <p>يطلب البصمة أو الوجه أو قفل الجهاز عند فتح التطبيق. كلمة المرور تظل متاحة.</p>
      <button onClick={toggle}>{enabled ? 'إيقاف القفل' : 'تفعيل القفل'}</button>
      {error && <p role="alert">{error}</p>}
    </details>
  );
}
