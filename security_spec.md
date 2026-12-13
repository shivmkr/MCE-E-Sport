# Firestore Security Specification (`security_spec.md`)

## 1. Data Invariants
1. **PII Isolation**: Private contact info (`captainEmail`, `captainPhone`, `players[].rollNo`, `transactionId`), payment screenshots (`/payment_screenshots/{regId}`), private payout UTRs (`/payouts/{payoutId}`), and support inquiries (`/support_messages/{msgId}`) are strictly readable only by verified Admins (`isAdmin()`).
2. **Email Spoofing Guard**: Bootstrapped Super Admin email check (`shivamkumarsv616@gmail.com`) strictly requires `request.auth.token.email_verified == true`.
3. **Registration Atomicity**: A new `/registrations/{regId}` document cannot be created unless `/settings/public` is open (or uninitialized) AND matching `/public_teams/{regId}` and `/status_lookups/{lookupHash}` documents are created in the exact same atomic transaction/batch (`existsAfter()`).
4. **Zero Unauthenticated Enumeration**: `/registrations`, `/payment_screenshots`, `/payouts`, `/support_messages`, `/status_lookups`, `/unique_locks` never permit unauthenticated `list` queries.
5. **Counter Integrity**: `/counters/{gameSlug}` increments monotonically (`nextSeq == existing().nextSeq + 1`) and requires `existsAfter(/databases/$(database)/documents/registrations/$(incoming().lastRegId))`.
6. **Status Lookup Privacy**: `/status_lookups/{lookupHash}` enforces a 64-char SHA-256 hex ID (`SHA-256(registrationId + ":" + captainPhone)`), prohibits `list`, and stores zero phone numbers, emails, roll numbers, or UTRs.
7. **Temporal Integrity**: `createdAt == request.time` on creation and immutable on update; `updatedAt == request.time` on writes.
8. **Image Size Guard**: `/public_assets/payment_qr` and `/payment_screenshots/{regId}` limit Data URLs to `<= 750000` bytes and valid `data:image/(png|jpeg|webp);base64,...` prefixes.

## 2. The "Dirty Dozen" Attack Payloads (All Must Yield `PERMISSION_DENIED`)
1. **Unauthenticated PII Read**: Unauthenticated client calls `getDoc(doc(db, 'registrations', 'FF001'))` or `getDocs(collection(db, 'registrations'))`.
2. **Unverified Admin Email Spoof**: Signed-in user with `token.email == 'shivamkumarsv616@gmail.com'` and `token.email_verified == false` attempts `setDoc(doc(db, 'settings', 'public'), ...)`.
3. **Admin Self-Escalation**: Non-admin user attempts `setDoc(doc(db, 'admins', uid), { role: 'super_admin' })`.
4. **Ghost / Shadow Field Injection**: Student registration payload adds `isApproved: true` or `registrationStatus: 'approved'` on create.
5. **Registration When Closed**: Student attempts creating `/registrations/FF099` while `/settings/public.registrationStatus == 'closed'`.
6. **Orphaned Public Team Spoof**: Client attempts creating `/public_teams/FF099` with `totalPoints: 999` without a matching `/registrations/FF099` in the same batch.
7. **Status Lookup Enumeration**: Unauthenticated user runs `getDocs(collection(db, 'status_lookups'))` or `getDoc(doc(db, 'status_lookups', 'short_id'))`.
8. **Counter Exhaustion / Spam**: Anonymous user increments `/counters/freefire` without creating a matching `/registrations` document.
9. **Client Timestamp Forgery**: Payload passes `createdAt: new Date(0)` instead of `serverTimestamp()`.
10. **1.5 KB Document ID Poisoning**: Client writes `/support_messages/${'A'.repeat(500)}` exceeding `isValidId()` 128-char limit.
11. **Oversized Screenshot / SVG XSS**: Client uploads `data:image/svg+xml;base64,...` or > 750KB payload to `/payment_screenshots/FF001`.
12. **Draft Match Leak**: Unauthenticated client queries `/matches` without `where('isPublished', '==', true)` or reads an unpublished match directly.
