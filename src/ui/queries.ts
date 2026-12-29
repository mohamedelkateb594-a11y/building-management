// The owner's list reads made by the UI (B's getStatement applies the same filters), testable in one place.
import { FINANCE_COLLECTIONS as F } from '../finance/types';
import { COLLECTIONS as C, type UserProfile } from '../models';

export interface Spec { collection: string; where: [string, string][] }

export function ownerQueries(profile: UserProfile, uid: string) {
  const apartmentId = profile.apartmentId;
  if (!apartmentId) throw new Error('owner without apartment');
  const mine: [string, string][] = [['apartmentId', apartmentId]];
  const own: [string, string][] = [...mine, ['ownerUid', uid]];
  return {
    payments: { collection: C.payments, where: mine },
    travel: { collection: C.travelRequests, where: own },
    paymentRequests: { collection: F.paymentRequests, where: own },
  } satisfies Record<string, Spec>;
}
