import { initializeApp } from 'firebase/app';
import { getAuth } from 'firebase/auth';
import { getFirestore } from 'firebase/firestore';
import { getStorage } from 'firebase/storage';

const env = import.meta.env;
const bucket = env.VITE_FIREBASE_STORAGE_BUCKET;
const app = initializeApp({
  apiKey: env.VITE_FIREBASE_API_KEY,
  authDomain: env.VITE_FIREBASE_AUTH_DOMAIN,
  projectId: env.VITE_FIREBASE_PROJECT_ID,
  appId: env.VITE_FIREBASE_APP_ID,
  storageBucket: bucket,
});
export const auth = getAuth(app);
export const db = getFirestore(app);
/** null until a Storage bucket is configured; image fields stay hidden. */
export const storage = bucket ? getStorage(app) : null;
