# Security Specification for Project Spark 2.0

## 1. Data Invariants
1. **User Profile Invariant**: A user can only create, read, update, and manage their own profile document under `/users/{userId}` where `userId == request.auth.uid`.
2. **Conversation Invariant**: A conversation document under `/conversations/{conversationId}` must have `userId == request.auth.uid`. No user can read, list, update, or delete another user's conversation.
3. **Message Relational Invariant (Master Gate)**: A message in `/conversations/{conversationId}/messages/{messageId}` can only be read or written if the parent conversation belongs to `request.auth.uid`.
4. **Lesson Path Invariant**: A lesson path in `/lessonPaths/{lessonPathId}` must have `userId == request.auth.uid`. Users can only access and update their own lesson paths.
5. **Temporal & Identity Invariant**: `createdAt` and `userId` are immutable after creation.
6. **Path ID Integrity**: Path parameters (`userId`, `conversationId`, `messageId`, `lessonPathId`) must be valid alphanumeric IDs with maximum length bounds.
7. **Size Bounds**: String lengths and field types are strictly bounded to avoid denial of wallet / memory exhaustion attacks.

## 2. The "Dirty Dozen" Threat Payloads (Must Return PERMISSION_DENIED)
1. **Payload 1 (Unauthenticated write)**: Anonymous / unauthenticated write to `/conversations/conv123`.
2. **Payload 2 (Cross-user conversation read)**: User A tries to get or list User B's `/conversations/conv456`.
3. **Payload 3 (Spoofed Owner)**: User A creates a conversation with `userId: "user_B"`.
4. **Payload 4 (Parent Bypass)**: User A creates a message in User B's conversation `/conversations/userB_conv/messages/msg1`.
5. **Payload 5 (Owner Mutation)**: User A tries to change `userId` on existing conversation during update.
6. **Payload 6 (Oversized Payload)**: Message content exceeding 30,000 characters.
7. **Payload 7 (Junk ID Poisoning)**: Creating a document with a 2048-byte invalid character ID.
8. **Payload 8 (Foreign Profile Access)**: User A tries to read or modify User B's `/users/userB`.
9. **Payload 9 (Cross-User Lesson Path Mutate)**: User A attempts to mark complete on User B's lesson path.
10. **Payload 10 (Ghost Field Injection)**: Injecting undeclared administrative flag `isAdmin: true` into conversation.
11. **Payload 11 (Malformed Message Role)**: Submitting a message with `role: "hacker"`.
12. **Payload 12 (Negative Completion Count)**: Updating completedModules to a negative value.

## 3. Test Runner
Defined in `firestore.rules.test.ts`.
