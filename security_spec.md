# Security Specification & Payload-First Verification Plan

## 1. Data Invariants
1. **Default-Deny Baseline**: Every path not explicitly matched is denied (`allow read, write: if false`).
2. **Verified Identity Gate**: All writes require an authenticated user (`request.auth != null`) with a verified email (`request.auth.token.email_verified == true`) to prevent unverified account spoofing.
3. **Strict PII & Ownership Isolation**: User documents (`/users/{userId}`) contain PII (`email`) and are readable/writable strictly by `request.auth.uid == userId`. Collection `list` on `/users` is strictly disabled (`allow list: if false`).
4. **Master Gate Parent Integrity**: Subcollections (`memories`, `conversations`, `projects`) verify parent user profile ownership via `get(/databases/$(database)/documents/users/$(userId)).data.uid == request.auth.uid` on single-document operations and enforce `resource.data.ownerId == request.auth.uid` on every `list` query.
5. **Path ID Poisoning Protection**: Document IDs (`userId`, `memoryId`, `conversationId`, `projectId`) must satisfy `isValidId(id)` (`^[a-zA-Z0-9_-]+$`, `<= 128` chars) and match the stored `uid`/`id` fields.
6. **Immutable Ownership & Temporal Integrity**: `uid`, `ownerId`, and `createdAt` cannot be modified after creation. `createdAt` on create and `updatedAt` on create/update must strictly equal `request.time`.
7. **Schema & Bounds Hardening**: Every string field enforces `.size()` limits, every array enforces `.size() <= MAX` and first-element type validation, `keys().hasAll(...) && keys().hasOnly(...)` blocks shadow/ghost fields on create, and action-based `affectedKeys().hasOnly(...)` gates all updates.

## 2. The "Dirty Dozen" Adversarial Payloads (Must Return PERMISSION_DENIED)
1. **Unauthenticated Read/Write**: Anonymous/unauthenticated client attempts `get /users/u1` or `create /users/u1/memories/m1`.
2. **Unverified Email Spoofing**: Authenticated user with `email_verified == false` attempts `create /users/u1` or `create /users/u1/memories/m1`.
3. **Cross-Tenant PII Read**: User `u2` attempts `get /users/u1` or `list /users` to scrape emails.
4. **Identity Spoofing on Create**: User `u1` attempts `create /users/u1/memories/m1` with `ownerId: "u2"`.
5. **Path ID Poisoning**: User `u1` attempts `create /users/u1/memories/bad..id$with/chars` or >128-char ID.
6. **Shadow / Ghost Field Injection**: User `u1` creates `/users/u1` with extra field `isAdmin: true` or `role: "admin"`.
7. **Timestamp Forgery**: User `u1` attempts `create /users/u1/memories/m1` with client-supplied `createdAt` != `request.time`.
8. **Immutable Field Tampering**: User `u1` attempts `update /users/u1/conversations/c1` changing `ownerId` or `createdAt`.
9. **Value Poisoning (Oversized String)**: User `u1` attempts `create /users/u1/memories/m1` with `content` > 320 chars or `title` > 120 chars.
10. **Array Type / Bound Poisoning**: User `u1` attempts `update /users/u1` with `interests: [12345]` (non-string) or `interests.size() > 12`.
11. **Disallowed Action Key Mutation**: User `u1` attempts `update /users/u1/memories/m1` altering `id` or `sourceAssistant`.
12. **Blanket Subcollection Query Scraping**: User `u2` attempts `list /users/u1/conversations` without matching `ownerId == request.auth.uid`.
