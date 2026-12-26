# USY Link Security Specification

## 1. Data Invariants
1. **Unverified Users Locked Out**: Only users with `request.auth.token.email_verified == true` AND `verificationStatus == 'verified'` on `/users/{uid}` (or the bootstrapped Admin `suspended.future@gmail.com`) may read or write `/posts`, `/pages`, `/chats`, `/reports`, or other members' profiles.
2. **No Self-Verification / Privilege Escalation**: A non-admin user can ONLY create `/users/{uid}` with `verificationStatus == 'pending'` and `role in ['mahasiswa', 'dosen']`. Only the Admin Pangkalan Data USY may transition `verificationStatus` to `'verified'` or `'rejected'`.
3. **PII Isolation**: User email addresses are stored exclusively in `/users_private/{uid}`, readable only by `uid == request.auth.uid` or Admin.
4. **Page Approval Gate**: Civitas can propose a new Page only with `status == 'pending'` and `isOfficial == false`. Only Admin can transition `status` to `'approved'` or `'rejected'`. Posts targeting a `pageId` must reference an existing approved Page.
5. **Private Chat Isolation**: Only UIDs in `participantIds` may read/list a `/chats/{chatId}` room or read/write `/chats/{chatId}/messages/{messageId}`. Admin cannot snoop on private DMs.
6. **Strict Schema & Timestamps**: All creates enforce `hasAll` + `hasOnly`, strict string `.size()` limits, bounded lists, and `request.time` server timestamps.
7. **Atomic Counter Integrity**: Liking a post and toggling `likeCount` (±1) and commenting and updating `commentCount` (±1) enforce bounded ±1 deltas and subcollection synchronization.

## 2. The "Dirty Dozen" Malicious Payloads (All Must Fail with PERMISSION_DENIED)
1. **Self-Verify on Signup**: Create `/users/{uid}` with `verificationStatus: "verified"` as non-admin.
2. **Self-Promote to Admin**: Create `/users/{uid}` with `role: "admin"` as non-admin.
3. **Shadow Field Injection**: Update `/users/{uid}` with extra field `isSuperUser: true`.
4. **Read Another User's Email**: `get /users_private/{otherUid}` as a verified student.
5. **Unverified Timeline Scraping**: `list /posts` as a `pending` user.
6. **Auto-Approve Proposed Page**: Create `/pages/{id}` with `status: "approved"` or `isOfficial: true` as a regular civitas.
7. **Spoof Post Author**: Create `/posts/{id}` with `authorId: "someone_else"`.
8. **Fake Announcement / Pin**: Create `/posts/{id}` with `category: "Pengumuman"` or `isPinned: true` as a student.
9. **Oversized Payload / Resource Poisoning**: Create `/posts/{id}` with `content` length > 2500 chars or invalid ID containing spaces/symbols.
10. **DM Eavesdropping**: `get /chats/dm_userA_userB/messages/msg1` as `userC` (not in `participantIds`).
11. **Unverified Report Manipulation**: Update `/reports/{id}` to `status: "dismissed"` as a regular civitas.
12. **Timestamp Spoofing**: Create `/posts/{id}` with a client-supplied past timestamp instead of `serverTimestamp()`.
