import { ref, uploadBytes, type FirebaseStorage } from 'firebase/storage';

/** Optional proof image; returns the path to send as `proofPath`. Needs owner write access in storage.rules (see docs/finance.md). */
export async function uploadProof(storage: FirebaseStorage, apartmentId: string, file: File) {
  if (!file.type.startsWith('image/') || file.size >= 5 * 1024 * 1024) throw new Error('invalid-proof');
  const path = `apartments/${apartmentId}/proof-${crypto.randomUUID()}`;
  await uploadBytes(ref(storage, path), file, { contentType: file.type });
  return path;
}

/** Optional expense invoice (admin only). Returns the path to send as `invoicePath`. */
export const uploadInvoice = (storage: FirebaseStorage, file: File) => uploadProof(storage, 'building', file);
