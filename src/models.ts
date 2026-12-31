// Shared contract (draft until B and C agree). Dates are ISO yyyy-mm-dd; money is integer piastres.
export type Role = 'admin' | 'owner';
export interface Building { name: string }
export interface Floor { number: number }
export interface Apartment { floorId: string; number: string; ownerUid: string | null; ownerName?: string; openingBalance?: number; monthlyRate?: number; rateFrom?: string }
export interface UserProfile { name: string; role: Role; apartmentId: string | null }
export interface Subscription { apartmentId: string; period: string; amount: number }
export interface Payment { apartmentId: string; subscriptionId: string; amount: number; paidAt: string }
export interface Expense { description: string; amount: number; spentAt: string }
export interface TravelRequest {
  apartmentId: string; ownerUid: string; fromDate: string; toDate: string;
  status: 'pending' | 'approved' | 'rejected'; rejectReason?: string;
}
export const COLLECTIONS = {
  building: 'building', floors: 'floors', apartments: 'apartments', users: 'users',
  subscriptions: 'subscriptions', payments: 'payments', expenses: 'expenses', travelRequests: 'travelRequests',
} as const;
