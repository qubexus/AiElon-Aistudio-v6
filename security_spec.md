# Security Specification — Ask Elon Firestore Data Isolation

## Core Invariant
Every user-owned record across `userProfiles`, `cases`, `documents`, `notes`, `sentLetters`, `chatMessages`, and `chatSessions` carries an immutable `userId` equal to `request.auth.uid`.

## Access Control Matrix
| Collection | `get` | `list` | `create` | `update` | `delete` |
|---|---|---|---|---|---|
| `/users/{userId}` | Owner or Admin | Denied | Verified Owner (`role == 'user'`) | Verified Owner (allow-listed fields) or Admin | Verified Owner or Admin |
| `/userProfiles/{profileId}` | `resource.data.userId == request.auth.uid` (`profileId == uid`) | Denied | Verified Owner (`incoming.userId == uid && profileId == uid`) | Verified Owner (`existing.userId == uid`, `userId` immutable) | Verified Owner |
| `/cases/{caseId}` | `resource.data.userId == request.auth.uid` | `resource.data.userId == request.auth.uid` (requires `where('userId','==',uid)`) | Verified Owner (`incoming.userId == uid`) | Verified Owner (`userId`, `id`, `createdAt` immutable) | Verified Owner |
| `/documents/{docId}` | `resource.data.userId == request.auth.uid` | `resource.data.userId == request.auth.uid` | Verified Owner (`incoming.userId == uid`) | Verified Owner (`userId`, `id` immutable) | Verified Owner |
| `/notes/{noteId}` | `resource.data.userId == request.auth.uid` | `resource.data.userId == request.auth.uid` | Verified Owner (`incoming.userId == uid`) | Verified Owner (`userId`, `id` immutable) | Verified Owner |
| `/sentLetters/{letterId}` | `resource.data.userId == request.auth.uid` | `resource.data.userId == request.auth.uid` | Verified Owner (`incoming.userId == uid`) | Verified Owner (`userId`, `id` immutable) | Verified Owner |
| `/chatMessages/{messageId}` | `resource.data.userId == request.auth.uid` | `resource.data.userId == request.auth.uid` | Verified Owner (`incoming.userId == uid`) | Verified Owner (`userId`, `id`, `role`, `createdAtMs` immutable) | Verified Owner |
| `/chatSessions/{sessionId}` | `resource.data.userId == request.auth.uid` | `resource.data.userId == request.auth.uid` | Verified Owner (`incoming.userId == uid`) | Verified Owner (`userId`, `id` immutable) | Verified Owner |

## Security Guarantees
- Default-deny root rule (`match /{document=**} { allow read, write: if false; }`).
- Zero `get()` calls in `list` rules so Firestore query-constraint enforcement works cleanly with `where("userId", "==", uid)`.
- Strict `hasAll` / `hasOnly` allow-lists, field type checks, and size limits on all writes.
- Records without `userId` or belonging to another `userId` are rejected by both Firestore rules and client-side queries.
