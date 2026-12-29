# إدارة العمارة

## التشغيل
`npm install` ثم انسخ `.env.example` إلى `.env.local` واملأ إعدادات Firebase، ثم `npm run dev`. الاختبارات: `npm test` (تحتاج Java 21).

في Firebase Console فعّل Email/Password وأنشئ Firestore. أنشئ أول مسؤول يدويًا: مستخدم في Authentication، ثم مستند `users/{uid}` به `name` و`role: "admin"` و`apartmentId: null`.

## عقد الربط مع B وC (مسودة)
- النماذج وأسماء المجموعات في `src/models.ts`. أي تغيير يمر عبر PR.
- استعلامات المالك على الاشتراكات والدفعات يجب أن تتضمن `where('apartmentId','==',profile.apartmentId)`.
- استعلام طلبات السفر يضيف أيضًا `where('ownerUid','==',uid)`.
- ربط المالك بالشقة أو تغييره يتم في `writeBatch` واحدة تحدّث `users` و`apartments` معًا.
- B: منطق الحسابات المالية. C: الواجهات والتقارير.

## لم يكتمل
- Passkeys (Firebase لا يدعمها أصلًا).
- واجهات المالك والمسؤول وربطها بالخدمات المالية.

## ملف الفحوص `.github/workflows/ci.yml` (يضاف يدويًا)
```yaml
name: CI
on:
  pull_request:
  push:
    branches: [main]
permissions:
  contents: read
jobs:
  check:
    runs-on: ubuntu-latest
    steps:
      - uses: actions/checkout@v4
      - uses: actions/setup-node@v4
        with: { node-version: 22 }
      - uses: actions/setup-java@v4
        with: { distribution: temurin, java-version: 21 }
      - run: npm install
      - run: npm run typecheck
      - run: npm run build
      - run: npm test
```
