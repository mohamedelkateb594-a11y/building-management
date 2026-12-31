// Floors, apartments and owner accounts, within A's existing rules.
import { initializeApp } from 'firebase/app';
import { createUserWithEmailAndPassword, deleteUser, inMemoryPersistence, initializeAuth, signOut, type Auth } from 'firebase/auth';
import { addDoc, collection, doc, updateDoc, writeBatch } from 'firebase/firestore';
import { auth, db } from '../firebase';
import { COLLECTIONS as C } from '../models';

export const addFloor = (number: number) => addDoc(collection(db, C.floors), { number });
export const addApartment = (floorId: string, number: string) =>
  addDoc(collection(db, C.apartments), { floorId, number, ownerUid: null });
export const editApartment = (id: string, floorId: string, number: string) =>
  updateDoc(doc(db, C.apartments, id), { floorId, number });

/** Stores a display name for vacant apartments without creating an owner login. */
export const setApartmentOwnerName = (id: string, name: string) =>
  updateDoc(doc(db, C.apartments, id), { ownerName: name.trim().slice(0, 120) || null });

let second: Auth | undefined;
/** A separate in-memory session, so creating an owner does not sign the admin out. */
const ownerAuth = () => (second ??= initializeAuth(initializeApp(auth.app.options, 'owner-setup'), { persistence: inMemoryPersistence }));

export async function createOwner(name: string, email: string, password: string, apartmentId: string) {
  const a = ownerAuth();
  const { user } = await createUserWithEmailAndPassword(a, email, password);
  try {
    const batch = writeBatch(db);
    batch.set(doc(db, C.users, user.uid), { name, role: 'owner', apartmentId });
    batch.update(doc(db, C.apartments, apartmentId), { ownerUid: user.uid });
    await batch.commit();
  } catch (e) {
    await deleteUser(user).catch(() => {}); // do not leave a login without a profile
    throw e;
  } finally {
    await signOut(a);
  }
}

/** Renames and/or moves an owner to a vacant apartment; users and apartments change together. */
export function editOwner(uid: string, name: string, oldApartmentId: string, apartmentId: string) {
  const batch = writeBatch(db);
  batch.update(doc(db, C.users, uid), { name, apartmentId });
  if (apartmentId !== oldApartmentId) {
    batch.update(doc(db, C.apartments, oldApartmentId), { ownerUid: null });
    batch.update(doc(db, C.apartments, apartmentId), { ownerUid: uid });
  }
  return batch.commit();
}
