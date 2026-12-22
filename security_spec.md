# Security Specification & Payload-First TDD

## 1. Data Invariants
1. **Default Deny**: Every unmatched Firestore path denies read and write access.
2. **Public Catalog Read Only**: `/config/hub` and `/subjects/{subjectId}` are intentionally public for students reading the curriculum; they contain zero PII.
3. **Admin-Only Mutations**: Only verified admins (`request.auth.token.email_verified == true` AND either bootstrapped owner email `egzhak20@gmail.com` or an existing `/admins/{request.auth.uid}` document) may create, update, or delete `/config/hub`, `/subjects/{subjectId}`, or `/admins/{uid}`.
4. **PII Isolation**: `/admins/{uid}` stores admin email addresses; non-admin users may only `get` their own document ID (`uid == request.auth.uid`) to check privileges and may NEVER `list` all admins.
5. **Immutable Identity & Timestamps**: `createdAt`, `addedAt`, and `id` cannot be altered on update; `createdAt` and `updatedAt` must equal `request.time`; `updatedBy` and `addedBy` must equal `request.auth.uid`.
6. **Bounded Arrays & Strings**: Every string has an explicit `.size()` limit, `topics.size() <= 25`, `prerequisites.size() <= 20`, and non-empty arrays validate index `0` is a string.
7. **Strict URL Format**: `repoUrl`, `quartzUrl`, and `ticketsUrl` must be either empty string `""` or start with `https://` / `http://`.

## 2. The "Dirty Dozen" Attack Payloads
1. **Unauthenticated Write to `/config/hub`**: Missing `request.auth` -> `PERMISSION_DENIED`.
2. **Unverified Admin Email Spoof**: `email == 'egzhak20@gmail.com'`, `email_verified == false` -> `PERMISSION_DENIED`.
3. **Non-Admin Subject Create**: Signed-in verified user not in `/admins` creates `/subjects/hack` -> `PERMISSION_DENIED`.
4. **Self-Assigned Admin Escalation**: Non-admin creates `/admins/{ownUid}` -> `PERMISSION_DENIED`.
5. **Admin Roster Scraping (PII Leak)**: Non-admin runs `list` on `/admins` -> `PERMISSION_DENIED`.
6. **Shadow Field Injection**: Admin sends `{ ...validSubject, isSuperAdmin: true }` -> `PERMISSION_DENIED` (`hasOnly` rejects extra key).
7. **ID Poisoning**: Admin creates `/subjects/a$bad!id` or 200-char ID -> `PERMISSION_DENIED` (`isValidSubjectId`).
8. **Slug Mismatch**: Admin creates `/subjects/calc-1` with `id: "calc-2"` -> `PERMISSION_DENIED`.
9. **Immutable Timestamp Tampering**: Admin updates subject with forged `createdAt` or client `updatedAt != request.time` -> `PERMISSION_DENIED`.
10. **Invalid Status / Assessment Enum**: Admin sends `status: "hacked"` -> `PERMISSION_DENIED`.
11. **Unbounded Array / Type Poisoning**: Admin sends `topics: [123]` or 40 items -> `PERMISSION_DENIED`.
12. **Malicious JavaScript URL**: Admin sends `quartzUrl: "javascript:alert(1)"` -> `PERMISSION_DENIED`.
