// Floors, apartments and owner accounts, within A's rules. Every change is written with its audit entry.
import { initializeApp } from 'firebase/app';
import { createUserWithEmailAndPassword, deleteUser, inMemoryPersistence, initializeAuth, signOut, type Auth } from 'firebase/auth';
import { collection, doc, serverTimestamp, writeBatch, type WriteBatch } from 'firebase/firestore';
import { auth, db } from '../firebase';
import { COLLECTIONS as C, type AuditAction } from '../models';

function log(batch: WriteBatch, action: AuditAction, refId: string, details: string) {
  batch.set(doc(collection(db, C.auditLog)), { action, byUid: auth.currentUser!.uid, refId, details, at: serverTimestamp() });
}

export function addFloor(number: number) {
  const batch = writeBatch(db);
  const floor = doc(collection(db, C.floors));
  batch.set(floor, { number });
  log(batch, 'floor.add', floor.id, String(number));
  return batch.commit();
}

export function addApartment(floorId: string, number: string) {
  const batch = writeBatch(db);
  const apartment = doc(collection(db, C.apartments));
  batch.set(apartment, { floorId, number, ownerUid: null });
  log(batch, 'apartment.add', apartment.id, number);
  return batch.commit();
}

export function editApartment(id: string, floorId: string, number: string) {
  const batch = writeBatch(db);
  batch.update(doc(db, C.apartments, id), { floorId, number });
  log(batch, 'apartment.edit', id, number);
  return batch.commit();
}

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
    log(batch, 'owner.create', apartmentId, name);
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
  log(batch, 'owner.edit', apartmentId, name);
  return batch.commit();
}

/**
 * Frees the apartment and deletes the owner's profile, which removes all data access.
 * The Authentication login itself can only be deleted from the Firebase Console.
 */
export function removeOwner(uid: string, name: string, apartmentId: string) {
  const batch = writeBatch(db);
  batch.update(doc(db, C.apartments, apartmentId), { ownerUid: null });
  batch.delete(doc(db, C.users, uid));
  log(batch, 'owner.remove', apartmentId, name);
  return batch.commit();
}
