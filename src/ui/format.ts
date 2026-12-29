const money = new Intl.NumberFormat('ar-EG', { style: 'currency', currency: 'EGP' });
export const formatMoney = (piastres: number) => money.format(piastres / 100);

/** Calendar date in Cairo, matching the finance system's current month. */
export const today = (now = new Date()) =>
  new Intl.DateTimeFormat('en-CA', { timeZone: 'Africa/Cairo', year: 'numeric', month: '2-digit', day: '2-digit' }).format(now);

/** "١٥٠٫٥" or "150.5" -> 15050 piastres; null when not a positive amount with max 2 decimals. */
export function parseMoney(input: string): number | null {
  const s = input.trim()
    .replace(/[٠-٩]/g, (d) => String('٠١٢٣٤٥٦٧٨٩'.indexOf(d)))
    .replace(/[٫,]/g, '.');
  if (!/^\d{1,9}(\.\d{1,2})?$/.test(s)) return null;
  const v = Math.round(Number(s) * 100);
  return v > 0 ? v : null;
}

export const statusLabel = { pending: 'قيد المراجعة', approved: 'مقبول', rejected: 'مرفوض' } as const;
export const methodLabel = { cash: 'نقدي', vodafone_cash: 'فودافون كاش', instapay: 'InstaPay' } as const;

const errors: Record<string, string> = {
  'reference-required': 'رقم العملية مطلوب لفودافون كاش وInstaPay.',
  'invalid-reference': 'رقم العملية غير صحيح.',
  'duplicate-reference': 'رقم العملية مسجل من قبل.',
  'amount-exceeds-payable': 'المبلغ أكبر من المستحق خلال 24 شهرًا.',
  'request-not-pending': 'تم البت في هذا الطلب من قبل.',
  'finance-not-configured': 'لم يتم إعداد النظام المالي بعد.',
  'invalid-range': 'شهر العودة يسبق شهر السفر.',
  'auth/email-already-in-use': 'هذا البريد مستخدم من قبل.',
  'auth/weak-password': 'كلمة المرور قصيرة (6 أحرف على الأقل).',
  'auth/invalid-email': 'البريد الإلكتروني غير صحيح.',
  'permission-denied': 'ليست لديك صلاحية لهذا الإجراء. راجع قواعد الصلاحيات.',
};
export function errorText(e: unknown): string {
  const { code, message } = (e ?? {}) as { code?: string; message?: string };
  return errors[code ?? ''] ?? errors[message ?? ''] ?? 'تعذر تنفيذ العملية. أعد المحاولة.';
}
