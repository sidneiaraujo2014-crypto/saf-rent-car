# Security Specification — SAF RENT A CAR ERP 10.0

## 1. Data Invariants
1. **Default Deny**: All unmatched paths are strictly denied (`allow read, write: if false`).
2. **Verified Identity Gate**: All reads and writes require an authenticated user (`request.auth != null`) with a verified email (`request.auth.token.email_verified == true`).
3. **RBAC & Anti-Privilege-Escalation**: Only the bootstrapped owner (`sidneiaraujo2014@gmail.com` with `email_verified == true`) or users listed in `/admins/{uid}` have `isAdmin()` privileges. Users cannot self-assign `role: 'admin'` or mutate `role`/`active` fields on their own `/users/{uid}` document.
4. **PII Isolation**: `/users/{uid}` contains email and staff metadata; reads are strictly restricted to `isOwner(userId) || isAdmin()`.
5. **Relational & Owner Isolation**: All ERP domain collections (`vehicles`, `clients`, `contracts`, `bank_accounts`, `transactions`, `tvde_earnings`, `documents`, `maintenances`, `settings`) require `ownerId == request.auth.uid` on create and restrict `list`/`get` to `resource.data.ownerId == request.auth.uid || isAdmin()`.
6. **Temporal Integrity & Immutability**: `createdAt` must equal `request.time` on create and remain immutable on update. `updatedAt` must equal `request.time` on create and update. `ownerId` is immutable after creation.
7. **Strict Schema & Boundary Enforcement**: Every string enforces `.size() <= MAX`, every enum is checked against its allowlist, every document ID is validated via `isValidId()`, and every create/update enforces strict `hasAll`/`hasOnly` and `affectedKeys().hasOnly()` gates.
8. **Terminal State Locking**: Cancelled transactions and completed/cancelled contracts cannot be altered by non-admins.

## 2. The "Dirty Dozen" Adversarial Payloads
1. **Unauthenticated Vehicle Read**: Attempt to `get` `/vehicles/v1` without auth. Expected: `PERMISSION_DENIED`.
2. **Unverified Admin Email Spoof**: Auth with `email: "sidneiaraujo2014@gmail.com"`, `email_verified: false` reading `/users/otherUid`. Expected: `PERMISSION_DENIED`.
3. **Self-Assigned Admin Role**: Non-admin user creating `/users/{uid}` with `role: "admin"`. Expected: `PERMISSION_DENIED`.
4. **Role Escalation Update**: Operator updating `/users/{uid}` to change `role` from `"operator"` to `"admin"`. Expected: `PERMISSION_DENIED`.
5. **PII Cross-User Read**: User A attempting to read `/users/userB`. Expected: `PERMISSION_DENIED`.
6. **Shadow Field Injection on Vehicle Create**: Creating `/vehicles/v1` with extra ghost field `isVerified: true`. Expected: `PERMISSION_DENIED`.
7. **ID Poisoning Attack**: Creating `/vehicles/invalid$id/with spaces` or 200-char ID. Expected: `PERMISSION_DENIED`.
8. **Owner Spoofing on Transaction Create**: User A creating `/transactions/tx1` with `ownerId: "userB"`. Expected: `PERMISSION_DENIED`.
9. **Client Timestamp Forgery**: Creating `/clients/c1` with client-supplied `createdAt` instead of `serverTimestamp()`. Expected: `PERMISSION_DENIED`.
10. **Immutable Field Tampering**: Updating `/contracts/ct1` to change `ownerId` or `createdAt`. Expected: `PERMISSION_DENIED`.
11. **Terminal State Violation**: Non-admin updating a `completed` contract `/contracts/ct1` to change `totalValue`. Expected: `PERMISSION_DENIED`.
12. **Blanket List Query Scraping**: Non-admin listing `/transactions` without scoping to `ownerId == request.auth.uid`. Expected: `PERMISSION_DENIED`.
