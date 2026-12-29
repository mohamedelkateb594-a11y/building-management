// Shared contract. Dates are ISO yyyy-mm-dd; money is integer piastres.
export type Role = 'admin' | 'owner';
export interface Building { name: string }
export interface Floor { number: number }
export interface Apartment { floorId: string; number: string; ownerUid: string | null }
export interface UserProfile { name: string; role: Role; apartmentId: string | null }
export interface Subscription { apartmentId: string; period: string; amount: number }
export interface Payment { apartmentId: string; subscriptionId: string; amount: number; paidAt: string }
export interface Expense { description: string; amount: number; spentAt: string }
export interface TravelRequest {
  apartmentId: string; ownerUid: string; fromDate: string; toDate: string;
  status: 'pending' | 'approved' | 'rejected';
}
export type AuditAction = 'floor.add' | 'apartment.add' | 'apartment.edit' | 'owner.create' | 'owner.edit' | 'owner.remove';
/** Immutable record of a building/owner change. `at` is the server time. */
export interface AuditEntry { action: AuditAction; byUid: string; refId: string; details: string }
export const COLLECTIONS = {
  building: 'building', floors: 'floors', apartments: 'apartments', users: 'users',
  subscriptions: 'subscriptions', payments: 'payments', expenses: 'expenses', travelRequests: 'travelRequests',
  auditLog: 'auditLog',
} as const;
