// Local app lock using the device's fingerprint / face / screen lock (WebAuthn platform authenticator).
// It hides the UI of an already signed-in session. It is NOT server-side authentication:
// Firebase Auth and the security rules remain the real protection.
const key = (uid: string) => `bm-lock:${uid}`;

const read = (uid: string) => { try { return localStorage.getItem(key(uid)); } catch { return null; } };
const random = () => crypto.getRandomValues(new Uint8Array(32));

/** The "user verified" flag is bit 2 of byte 32 of the authenticator data. */
export const userVerified = (data: ArrayBuffer) => ((new Uint8Array(data)[32] ?? 0) & 0x04) !== 0;

export const hasLock = (uid: string) => read(uid) !== null;

export async function lockSupported() {
  try { return await window.PublicKeyCredential.isUserVerifyingPlatformAuthenticatorAvailable(); }
  catch { return false; }
}

export async function enableLock(uid: string, label: string) {
  const credential = await navigator.credentials.create({
    publicKey: {
      challenge: random(),
      rp: { name: 'إدارة العمارة' },
      user: { id: new TextEncoder().encode(uid.slice(0, 64)), name: label, displayName: label },
      pubKeyCredParams: [{ type: 'public-key', alg: -7 }, { type: 'public-key', alg: -257 }],
      authenticatorSelection: { authenticatorAttachment: 'platform', userVerification: 'required' },
      timeout: 60000,
    },
  }) as PublicKeyCredential | null;
  if (!credential) throw new Error('lock-not-created');
  localStorage.setItem(key(uid), btoa(String.fromCharCode(...new Uint8Array(credential.rawId))));
}

export async function unlock(uid: string) {
  const id = read(uid);
  if (!id) return false;
  const credential = await navigator.credentials.get({
    publicKey: {
      challenge: random(),
      allowCredentials: [{ type: 'public-key', id: Uint8Array.from(atob(id), (c) => c.charCodeAt(0)) }],
      userVerification: 'required',
      timeout: 60000,
    },
  }) as PublicKeyCredential | null;
  return !!credential && userVerified((credential.response as AuthenticatorAssertionResponse).authenticatorData);
}

export function disableLock(uid: string) {
  try { localStorage.removeItem(key(uid)); } catch { /* storage unavailable */ }
}
