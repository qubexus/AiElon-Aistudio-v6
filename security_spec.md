# Security Specification — Ask Elon Authentication & User Profiles

## 1. Data Invariants
1. **Owner-Only PII Isolation**: Every document in `/users/{userId}` contains PII (`email`, `displayName`). Only the authenticated owner (`request.auth.uid == userId`) or a verified admin may `get` a user profile. `list` on `/users` is permanently denied (`false`).
2. **Verified Identity**: All create, update, and delete operations require `request.auth != null && request.auth.token.email_verified == true`.
3. **Immutable Identity & Privilege Lock**: On creation, `uid` must equal `request.auth.uid` and `userId`, `provider` must equal `'google'`, and `role` must equal `'user'`. Neither `uid`, `provider`, `role`, nor `createdAt` may ever be modified by the user on update.
4. **Strict Schema & Size Bounds**: Every string field enforces exact `minLength`/`maxLength` boundaries from `firebase-blueprint.json` and `hasOnly` / `affectedKeys().hasOnly` rejects any unknown or shadow fields.
5. **Server Timestamps**: `createdAt`, `updatedAt`, and `lastLoginAt` must strictly equal `request.time` when written.
6. **Path Variable Hardening**: Single-document operations validate `isValidId(userId)` matching `^[a-zA-Z0-9_\-]+$` with length `<= 128`.

## 2. The "Dirty Dozen" Adversarial Payloads (All Must Return PERMISSION_DENIED)
1. **Unauthenticated Read**: `GET /users/user_a` with `auth = null`.
2. **Cross-User PII Read**: `GET /users/user_b` while signed in as `user_a`.
3. **Collection Scraping (List)**: `LIST /users` while signed in as `user_a`.
4. **Self-Assigned Admin Escalation on Create**: `CREATE /users/user_a` with `{ role: "admin", ... }`.
5. **Identity Spoofing on Create**: `CREATE /users/user_a` with `{ uid: "user_b", ... }`.
6. **Unverified Email Write**: `CREATE /users/user_a` with `token.email_verified = false`.
7. **Shadow Field Injection on Create**: `CREATE /users/user_a` adding `{ isPro: true }` or `{ isVerified: true }`.
8. **Privilege Escalation on Update**: `UPDATE /users/user_a` changing `{ role: "admin" }`.
9. **Immutable Timestamp Tampering**: `UPDATE /users/user_a` modifying `createdAt` or setting `updatedAt` to a client-forged timestamp != `request.time`.
10. **Value Poisoning / Size Overflow**: `UPDATE /users/user_a` setting `displayName` to a 500-character string or non-string boolean.
11. **Invalid Locale Enum**: `UPDATE /users/user_a` setting `locale: "fr"`.
12. **Path ID Poisoning**: `CREATE /users/bad..id$with%chars` or 200-character document ID.
