# قاعدة البيانات وعقد البيانات

المبالغ بالقرش، التواريخ `yyyy-mm-dd`، الأشهر `yyyy-mm`.

| المجموعة | الحقول |
|---|---|
| `building/{id}` | name |
| `floors/{id}` | number |
| `apartments/{id}` | floorId, number, ownerUid أو null |
| `users/{uid}` | name, role (admin/owner), apartmentId أو null |
| `financeSettings/config` | startPeriod, monthlyFee |
| `subscriptions/{apartmentId_period}` | apartmentId, period, amount |
| `paymentRequests/{id}` | apartmentId, ownerUid, amount, paidAt, method, reference?, proofPath?, status, rejectReason? |
| `payments/{id}` | apartmentId, subscriptionId, amount, paidAt, method, recordedBy, reference?, proofPath?, requestId?, reversalOf?, reason? |
| `transactionRefs/{key}` | requestId أو null |
| `financeAccounts/{apartmentId}` | version |
| `expenses/{id}` | name, description, category, amount, spentAt, recordedBy, invoicePath?, reversalOf?, reason? |
| `expenseCategories/{id}` | name |
| `travelRequests/{id}` | apartmentId, ownerUid, fromDate, toDate, status |
| `financialLog/{id}` | action, byUid, refId, details, at |
| `auditLog/{id}` | action, byUid, refId, details, at (وقت الخادم) |

Storage: `apartments/{apartmentId}/{file}`.

الصلاحيات في [security.md](security.md).

**قيد:** التطبيق يكتب `auditLog` مع كل تعديل للأدوار والشقق والملاك في نفس العملية، لكن القواعد لا تُجبر المسؤول على كتابته لو عدّل من خارج التطبيق.
