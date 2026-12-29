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

Storage: `apartments/{apartmentId}/{file}`.

الصلاحيات في [security.md](security.md).

**قيد:** `financialLog` يغطي العمليات المالية فقط؛ تغييرات الشقق والملاك غير مسجلة بعد.

## طلبات انضمام الملاك

`joinRequests/{uid}`: name, phone, email, apartmentId, status (pending/approved/rejected), reason (اختياري عند المراجعة).

- ينشئ المستخدم طلبًا واحدًا بحسابه بعد التسجيل، ولا ينشئ مستند users بنفسه.
- الشقة المعروضة يجب أن تكون بلا ownerUid. يمكن تقديم أكثر من طلب لنفس الشقة؛ لا يُحجز أي منها نهائيًا إلا بالموافقة.
- يراجع المسؤول الطلب. الموافقة تنشئ users/{uid} وتربط الشقة وتحدّث الطلب في معاملة واحدة؛ يُعاد فحص شغور الشقة.
- الطلب المرفوض لا يمنح صلاحيات. لا تستخدم هذه العملية Firebase Storage.
