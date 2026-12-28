# MongoDB Index Migration Runbook

This runbook provides a **read-only inspection**, **duplicate-detection**, **safe non-destructive remediation**, and **index-creation** procedure for MongoDB Atlas.

> **Important:** The application runs with `autoIndex: false` in production/serverless environments so startup never triggers unexpected foreground index builds or write locks. All index additions must be inspected and applied explicitly during a planned maintenance window.
>
> **Safety Rule:** Never run blind automated duplicate deletion scripts against production data. Always export/back up affected documents before any remediation.

---

## 1. Collections Covered

| Collection | Model | Key Recommended Indexes |
| --- | --- | --- |
| `users` | `User` | `{ email: 1 }` (unique), `{ role: 1, isDeactivated: 1 }`, `{ createdAt: -1 }`, `{ lastActiveAt: -1 }` (recommended) |
| `tasks` | `Task` | Schema declares `{ id: 1, userId: 1 }` (unique); `{ userId: 1, id: 1 }` (unique, preferred prefix order), `{ userId: 1, date: 1 }`, `{ userId: 1, createdAt: -1 }` |
| `habits` | `Habit` | Schema declares `{ id: 1, userId: 1 }` (unique); `{ userId: 1, id: 1 }` (unique, preferred prefix order), `{ userId: 1, createdAt: 1 }` |
| `habitcompletions` | `HabitCompletion` | **CONFLICT IN SCHEMA:** `{ id: 1 }` (unique) & `{ habitId: 1, date: 1 }` (unique, omits `userId`). Replace with `{ userId: 1, habitId: 1, date: 1 }` (unique) after duplicate check; keep `{ userId: 1, date: 1 }`, `{ date: 1, completed: 1 }` |
| `taskcompletions` | `TaskCompletion` | **CONFLICT IN SCHEMA:** `{ id: 1 }` (unique, global). Compound `{ taskId: 1, date: 1, userId: 1 }` (unique) already includes `userId`; keep `{ userId: 1, date: 1 }`, `{ date: 1, completed: 1 }` |
| `focussessions` | `FocusSession` | Schema declares `{ id: 1, userId: 1 }` (unique); `{ userId: 1, startedAt: -1 }`, `{ userId: 1, date: 1 }` |
| `usercategories` | `UserCategory` | Schema declares non-unique `{ userId: 1, id: 1 }` & `{ userId: 1, name: 1 }`. Upgrade to unique only after duplicate check |
| `mocktests` | `MockTest` | Schema declares `{ id: 1, userId: 1 }` (unique), `{ userId: 1, date: -1, createdAt: -1 }` |
| `revisionschedules` | `RevisionSchedule` | Schema declares `{ id: 1, userId: 1 }` (unique), `{ userId: 1, updatedAt: -1 }` |
| `syllabusplans` | `SyllabusPlan` | `{ userId: 1, id: 1 }` (unique), `{ userId: 1, isDefault: 1 }`, `{ userId: 1, clientRequestId: 1 }` |
| `revoked_tokens` | `RevokedToken` | `{ jti: 1 }` (unique), `{ expiresAt: 1 }` (TTL `expireAfterSeconds: 0`), `{ userId: 1 }` |
| `auth_rate_limits` | `AuthRateLimit` | `{ keyHash: 1 }` (unique), `{ expiresAt: 1 }` (TTL `expireAfterSeconds: 0`), `{ scope: 1, expiresAt: 1 }` |
| `auditlogs` | `AuditLog` | Schema declares `{ createdAt: -1 }`. Missing recommended compound indexes: `{ action: 1, createdAt: -1 }`, `{ actorId: 1, createdAt: -1 }`, `{ targetUserId: 1, createdAt: -1 }` |

*(Verify exact physical collection names in your cluster with `db.getCollectionNames()` before executing any write commands.)*

---

## 2. Step 1 — Read-Only Index Inspection

Connect to Atlas via `mongosh` using a read-only user first:

```javascript
const targetCollections = [
  'users',
  'tasks',
  'habits',
  'habitcompletions',
  'taskcompletions',
  'focussessions',
  'usercategories',
  'mocktests',
  'revisionschedules',
  'syllabusplans',
  'revoked_tokens',
  'auth_rate_limits',
  'auditlogs',
];

for (const name of targetCollections) {
  if (!db.getCollectionNames().includes(name)) {
    print(`\n=== ${name} (MISSING) ===`);
    continue;
  }
  print(`\n=== ${name} ===`);
  printjson(db.getCollection(name).getIndexes());
}
```

Check specifically for any **global unique indexes** that omit `userId` (for example `{ id: 1 }` unique on `usercategories` or `{ habitId: 1, date: 1 }` unique on `habitcompletions`). Those must be replaced by user-scoped compound unique indexes so two users cannot collide.

---

## 3. Step 2 — Read-Only Duplicate Detection

Run these aggregations **before** creating any unique index:

### 3.1 `habitcompletions` duplicates on `{ userId, habitId, date }`

```javascript
db.habitcompletions.aggregate([
  {
    $group: {
      _id: { userId: '$userId', habitId: '$habitId', date: '$date' },
      count: { $sum: 1 },
      docs: { $push: { _id: '$_id', completed: '$completed', updatedAt: '$updatedAt' } },
    },
  },
  { $match: { count: { $gt: 1 } } },
  { $limit: 50 },
]).forEach(printjson);
```

### 3.2 `usercategories` duplicates on `{ userId, id }`

```javascript
db.usercategories.aggregate([
  {
    $group: {
      _id: { userId: '$userId', id: '$id' },
      count: { $sum: 1 },
      docs: { $push: { _id: '$_id', name: '$name', updatedAt: '$updatedAt' } },
    },
  },
  { $match: { count: { $gt: 1 } } },
  { $limit: 50 },
]).forEach(printjson);
```

### 3.3 `usercategories` duplicates on `{ userId, name }`

```javascript
db.usercategories.aggregate([
  {
    $group: {
      _id: { userId: '$userId', name: '$name' },
      count: { $sum: 1 },
      docs: { $push: { _id: '$_id', id: '$id', updatedAt: '$updatedAt' } },
    },
  },
  { $match: { count: { $gt: 1 } } },
  { $limit: 50 },
]).forEach(printjson);
```

### 3.4 `tasks` / `habits` / `focussessions` duplicates on `{ userId, id }`

```javascript
for (const name of ['tasks', 'habits', 'focussessions', 'taskcompletions']) {
  const key =
    name === 'taskcompletions'
      ? { userId: '$userId', taskId: '$taskId', date: '$date' }
      : { userId: '$userId', id: '$id' };
  const dupes = db.getCollection(name).aggregate([
    { $group: { _id: key, count: { $sum: 1 } } },
    { $match: { count: { $gt: 1 } } },
    { $count: 'duplicateGroups' },
  ]).toArray();
  print(`${name}: ${JSON.stringify(dupes)}`);
}
```

---

## 4. Step 3 — Safe Non-Destructive Remediation

If any duplicates are reported:

1. **Snapshot / Backup:** Trigger an Atlas on-demand snapshot and/or export the duplicate documents with `mongoexport` before making edits.
2. **Manual Review:** For each duplicate group, determine the canonical document (prefer the record with `completed: true` if representing a confirmed completion, or the latest `updatedAt` timestamp).
3. **Archive Before Delete:** Insert superseded duplicate documents into a dated archive collection (e.g. `archive_dupes_habitcompletions_YYYYMMDD`) before removing only the confirmed duplicate `_id` values.
4. **Never Reassign Ownership:** Do not merge records across different `userId` values or transfer records to an admin account.

---

## 5. Step 4 — Create User-Scoped Unique & Performance Indexes

MongoDB Atlas builds indexes in a rolling/background-compatible manner on modern versions (4.2+), but schedule builds during low traffic and verify cluster CPU/IOPS headroom.

```javascript
// Habit completions — user-scoped uniqueness + timeline lookup
db.habitcompletions.createIndex(
  { userId: 1, habitId: 1, date: 1 },
  { unique: true, name: 'uniq_user_habit_date' }
);
db.habitcompletions.createIndex(
  { userId: 1, date: -1 },
  { name: 'idx_habitcompletions_user_date' }
);

// Task completions — user-scoped uniqueness + timeline lookup
db.taskcompletions.createIndex(
  { userId: 1, taskId: 1, date: 1 },
  { unique: true, name: 'uniq_user_task_date' }
);

// User categories — user-scoped uniqueness
db.usercategories.createIndex(
  { userId: 1, id: 1 },
  { unique: true, name: 'uniq_user_category_id' }
);
db.usercategories.createIndex(
  { userId: 1, name: 1 },
  { unique: true, name: 'uniq_user_category_name' }
);

// Core user-owned entities
db.tasks.createIndex({ userId: 1, id: 1 }, { unique: true, name: 'uniq_user_task_id' });
db.tasks.createIndex({ userId: 1, date: 1, completed: 1 }, { name: 'idx_tasks_user_date_completed' });
db.habits.createIndex({ userId: 1, id: 1 }, { unique: true, name: 'uniq_user_habit_id' });
db.focussessions.createIndex({ userId: 1, id: 1 }, { unique: true, name: 'uniq_user_focus_id' });
db.focussessions.createIndex({ userId: 1, date: -1 }, { name: 'idx_focus_user_date' });

// Admin directory & audit pagination
db.users.createIndex({ lastActiveAt: -1 }, { name: 'idx_users_last_active' });
db.auditlogs.createIndex({ createdAt: -1 }, { name: 'idx_auditlogs_created_desc' });
db.auditlogs.createIndex({ action: 1, createdAt: -1 }, { name: 'idx_auditlogs_action_created' });
db.auditlogs.createIndex({ actorId: 1, createdAt: -1 }, { name: 'idx_auditlogs_actor_created' });
db.auditlogs.createIndex({ targetUserId: 1, createdAt: -1 }, { name: 'idx_auditlogs_target_created' });
```

### Replacing a Legacy Non-User-Scoped Unique Index

If an older global unique index exists (e.g., `id_1` on `usercategories` or `habitId_1_date_1` on `habitcompletions`):

1. Create the new user-scoped unique index **first** (so there is zero gap in protection).
2. Confirm the new index is built and active with `getIndexes()`.
3. Only then drop the old global unique index by exact name: `db.<collection>.dropIndex('<old_index_name>')`.

---

## 6. Optional Future Scale Strategy — Denormalized User Counters

The admin user directory (`GET /api/admin/users`) now uses indexed `$lookup` joins on `localField: '__uidStr'`, `foreignField: 'userId'` with `maxTimeMS: 8000` when sorting by task count or study time. For datasets exceeding ~50,000 users or millions of focus sessions, consider maintaining denormalized summary fields on `users`:

- `stats.taskCount` (integer)
- `stats.totalFocusSeconds` (integer)
- `stats.statsUpdatedAt` (Date)

Update them incrementally on create/delete/sync operations and reconcile periodically via a read-only-checked background job. Do **not** add these fields until real Atlas query explain plans show `$lookup` latency exceeding SLA.

---

## 7. Rollback & Verification Checklist

### Verification

1. Run `.explain('executionStats')` on:
   - `GET /api/sync` queries (`{ userId }`) — confirm `IXSCAN`, zero `COLLSCAN`.
   - `GET /api/admin/audit-logs` (`sort({ createdAt: -1 }).skip(...).limit(...)`) — confirm `IXSCAN`.
   - `GET /api/admin/users` sorted by `tasks` and `studyTime` — confirm `maxTimeMS` is never hit.
2. Confirm duplicate-write attempts for the same `{ userId, habitId, date }` return idempotent upsert behavior or `E11000` handled gracefully.
3. Confirm two **different** users can create categories with the same `name` and habits/tasks with the same client `id`.

### Rollback

- Drop only the newly added index by explicit name (`db.<collection>.dropIndex('<name>')`) if an unexpected write regression occurs.
- If a legacy index was dropped prematurely, recreate it only after verifying no multi-user collisions exist.
- Never restore an entire cluster snapshot over live traffic unless catastrophic data corruption occurred; export/merge only affected documents.
