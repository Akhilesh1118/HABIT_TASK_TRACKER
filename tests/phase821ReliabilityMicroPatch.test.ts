import { describe, it, beforeEach } from 'node:test';
import assert from 'node:assert/strict';
import http from 'node:http';
import express from 'express';
import cookieParser from 'cookie-parser';

// Mock browser globals for storageService unit/integration tests
const localStorageStore: Record<string, string> = {};
const localStorageMock = {
  getItem: (key: string) =>
    Object.prototype.hasOwnProperty.call(localStorageStore, key) ? localStorageStore[key] : null,
  setItem: (key: string, value: string) => {
    localStorageStore[key] = String(value);
  },
  removeItem: (key: string) => {
    delete localStorageStore[key];
  },
  clear: () => {
    for (const k of Object.keys(localStorageStore)) {
      delete localStorageStore[k];
    }
  },
};

const sessionStorageStore: Record<string, string> = {};
const sessionStorageMock = {
  getItem: (key: string) =>
    Object.prototype.hasOwnProperty.call(sessionStorageStore, key) ? sessionStorageStore[key] : null,
  setItem: (key: string, value: string) => {
    sessionStorageStore[key] = String(value);
  },
  removeItem: (key: string) => {
    delete sessionStorageStore[key];
  },
  clear: () => {
    for (const k of Object.keys(sessionStorageStore)) {
      delete sessionStorageStore[k];
    }
  },
};

(global as any).localStorage = localStorageMock;
(global as any).sessionStorage = sessionStorageMock;
(global as any).window = {
  dispatchEvent: () => true,
  addEventListener: () => {},
  removeEventListener: () => {},
  location: { origin: 'http://localhost:3000', hostname: 'localhost' },
};
(global as any).CustomEvent = class CustomEvent {
  type: string;
  detail: any;
  constructor(name: string, opt?: any) {
    this.type = name;
    this.detail = opt?.detail;
  }
};
Object.defineProperty(global, 'navigator', {
  value: { onLine: true },
  configurable: true,
  writable: true,
});

const realFetch = global.fetch;
let mockFetchHandler: ((url: string, init?: any) => Promise<any>) | null = null;
(global as any).fetch = async (url: any, init?: any) => {
  if (mockFetchHandler) {
    return mockFetchHandler(String(url), init);
  }
  return realFetch(url, init);
};

import {
  TaskModel,
  RevisionScheduleModel,
  STUDY_INDEX_DEFINITIONS,
} from '../server/models/HabitData.ts';
import { resolveMongoConnectionOptions } from '../server/services/mongoService.ts';
import {
  syncRouter,
  computeTodayTaskCompletionReconciliation,
} from '../server/routes/syncRoutes.ts';
import { taskRouter } from '../server/routes/taskRoutes.ts';
import { habitRouter } from '../server/routes/habitRoutes.ts';
import { authService } from '../server/services/authService.ts';
import { dbService, getTodayISTStr } from '../server/services/dbService.ts';
import { mergeStreakProtectionState } from '../server/utils/studySyncValidation.ts';
import { getISTDateKeyFromTimestamp } from '../server/utils/dateValidation.ts';
import { resolveISTTrailingWeekRange } from '../server/services/aiCoachService.ts';
import {
  storageService,
  formatDateKey,
  parseDateKey,
} from '../src/services/storageService.ts';
import { getCurrentIST } from '../src/utils/timeUtils.ts';
import type { StreakProtectionState, Task, Habit } from '../src/types.ts';

function addDays(dateStr: string, offset: number): string {
  const d = parseDateKey(dateStr);
  d.setDate(d.getDate() + offset);
  return formatDateKey(d);
}

function makeAuthToken(userId: string, email = `${userId}@test.local`, name = 'Phase 8.2.1 Tester') {
  return authService.issueToken({ userId, email, name, role: 'user' });
}

function seedAuthenticatedUser(userId = 'usr_p821_client') {
  localStorageMock.setItem(
    'habits_app_user',
    JSON.stringify({ id: userId, name: 'Phase 8.2.1 Tester', email: `${userId}@example.com` })
  );
  localStorageMock.setItem(
    'habits_app_auth_user',
    JSON.stringify({ userId, name: 'Phase 8.2.1 Tester', email: `${userId}@example.com` })
  );
  localStorageMock.setItem('habits_app_auth_hint', '1');
}

async function withExpressApp(
  fn: (baseUrl: string) => Promise<void>
): Promise<void> {
  const app = express();
  app.use(express.json());
  app.use(cookieParser());
  app.use('/api/tasks', taskRouter);
  app.use('/api/habits', habitRouter);
  app.use('/api/sync', syncRouter);

  const server = http.createServer(app);
  await new Promise<void>((resolve) => server.listen(0, '127.0.0.1', resolve));
  const addr = server.address() as any;
  const baseUrl = `http://127.0.0.1:${addr.port}`;
  try {
    await fn(baseUrl);
  } finally {
    await new Promise<void>((resolve) => server.close(() => resolve()));
  }
}

function makeStreakState(overrides: Partial<StreakProtectionState> = {}): StreakProtectionState {
  return {
    availableFreezes: 1,
    maxFreezes: 2,
    activeFreezeDate: null,
    frozenDates: [],
    lastFreezeUsedAt: null,
    lastRecoveryAt: null,
    recoveryCooldownDays: 14,
    recoveredDates: [],
    recoveredHistory: [],
    lastMilestoneAwardedStreak: 0,
    unlockedMilestones: [],
    ...overrides,
  };
}

describe('Phase 8.2.1 — Targeted Reliability Micro-Patch Regression Suite', () => {
  beforeEach(() => {
    mockFetchHandler = null;
    localStorageMock.clear();
    sessionStorageMock.clear();
    (global as any).navigator.onLine = true;
    seedAuthenticatedUser();
  });

  // ============================================================================
  // FIX 1 — MONGODB INDEX COMPATIBILITY & COLD-START SAFETY
  // ============================================================================
  describe('FIX 1 — MongoDB index compatibility & cold-start safety', () => {
    it('1.1 Keeps tasks {userId, syllabusTopicId} non-unique and aligns partial unique revision indexes with STUDY_INDEX_DEFINITIONS', () => {
      const taskIndexes = TaskModel.schema.indexes();
      const revIndexes = RevisionScheduleModel.schema.indexes();

      // 1. tasks {userId, syllabusTopicId} MUST remain non-unique
      const taskSyllabusIdx = taskIndexes.find(
        ([spec]) => spec.userId === 1 && spec.syllabusTopicId === 1 && Object.keys(spec).length === 2
      );
      assert.ok(taskSyllabusIdx, 'TaskSchema must retain non-unique { userId: 1, syllabusTopicId: 1 } lookup index');
      assert.notEqual(
        taskSyllabusIdx[1]?.unique,
        true,
        'tasks { userId, syllabusTopicId } must NEVER be unique (1 topic can own study task + R1/R2/R3)'
      );
      assert.equal(taskSyllabusIdx[1]?.name, STUDY_INDEX_DEFINITIONS.taskSyllabusLookup.options.name);

      // 2. tasks {userId, revisionScheduleId, revisionStepIndex} partial unique index excludes empty strings
      const taskRevIdx = taskIndexes.find(
        ([spec]) =>
          spec.userId === 1 &&
          spec.revisionScheduleId === 1 &&
          spec.revisionStepIndex === 1
      );
      assert.ok(taskRevIdx, 'TaskSchema must define partial unique index for revision tasks');
      assert.equal(taskRevIdx[1]?.unique, true);
      assert.equal(taskRevIdx[1]?.name, STUDY_INDEX_DEFINITIONS.taskRevisionStepUnique.options.name);
      assert.deepEqual(
        taskRevIdx[1]?.partialFilterExpression,
        STUDY_INDEX_DEFINITIONS.taskRevisionStepUnique.options.partialFilterExpression
      );
      assert.deepEqual(
        (taskRevIdx[1]?.partialFilterExpression as any).revisionScheduleId,
        { $type: 'string', $gt: '' },
        'Partial filter must exclude empty strings using MongoDB-supported {$type: "string", $gt: ""}'
      );

      // 3. revisionschedules {userId, syllabusTopicId} partial unique index excludes empty strings
      const revTopicIdx = revIndexes.find(
        ([spec]) => spec.userId === 1 && spec.syllabusTopicId === 1 && Object.keys(spec).length === 2
      );
      assert.ok(revTopicIdx, 'RevisionScheduleSchema must define partial unique index for syllabus-linked schedules');
      assert.equal(revTopicIdx[1]?.unique, true);
      assert.equal(revTopicIdx[1]?.name, STUDY_INDEX_DEFINITIONS.revisionScheduleSyllabusTopicUnique.options.name);
      assert.deepEqual(
        revTopicIdx[1]?.partialFilterExpression,
        STUDY_INDEX_DEFINITIONS.revisionScheduleSyllabusTopicUnique.options.partialFilterExpression
      );
      assert.deepEqual(
        (revTopicIdx[1]?.partialFilterExpression as any).syllabusTopicId,
        { $type: 'string', $gt: '' }
      );
    });

    it('1.2 Disables Mongoose autoIndex on production/serverless cold starts to prevent IndexOptionsConflict', () => {
      assert.equal(resolveMongoConnectionOptions({}).autoIndex, false, 'Default autoIndex must be false');
      assert.equal(
        resolveMongoConnectionOptions({ NODE_ENV: 'production' }).autoIndex,
        false,
        'Production must never auto-index'
      );
      assert.equal(
        resolveMongoConnectionOptions({ NODE_ENV: 'production', MONGODB_AUTO_INDEX: 'true' }).autoIndex,
        false,
        'Production must ignore MONGODB_AUTO_INDEX=true'
      );
      assert.equal(
        resolveMongoConnectionOptions({ VERCEL: '1', MONGODB_AUTO_INDEX: 'true' }).autoIndex,
        false,
        'Vercel serverless cold starts must never auto-index'
      );
      assert.equal(
        resolveMongoConnectionOptions({ NODE_ENV: 'development', MONGODB_AUTO_INDEX: 'true' }).autoIndex,
        true,
        'Explicit non-prod dev opt-in may enable autoIndex'
      );
    });
  });

  // ============================================================================
  // FIX 2 — TASK COMPLETION PRUNING
  // ============================================================================
  describe('FIX 2 — Task completion pruning in POST /api/sync', () => {
    it('2.1 Unit reconciliation: normal uncheck, virtual syllabus uncheck, incomplete offline payload protection, and historical preservation', () => {
      const today = getTodayISTStr();
      const yesterday = addDays(today, -1);

      const result = computeTodayTaskCompletionReconciliation({
        todayIST: today,
        incomingTaskCompletions: [
          { id: 'tc_hist', taskId: 't_normal', userId: 'u1', date: yesterday, completed: true },
        ],
        existingTaskCompletions: [
          { taskId: 't_normal', date: yesterday, completed: true },
          { taskId: 't_normal', date: today, completed: true },
          { taskId: 'syl_task_topic_pure', date: today, completed: true },
          { taskId: 't_other_device_done', date: today, completed: true },
          { taskId: 't_inconsistent_still_done', date: today, completed: true },
        ],
        incomingTasks: [
          { id: 't_normal', completed: false, status: 'pending' },
          { id: 't_inconsistent_still_done', completed: true, status: 'completed' },
        ],
        existingTasks: [
          { id: 't_normal', completed: true, status: 'completed', completedAt: new Date().toISOString() },
          { id: 't_other_device_done', completed: true, status: 'completed', completedAt: new Date().toISOString() },
          { id: 't_inconsistent_still_done', completed: true, status: 'completed', completedAt: new Date().toISOString() },
        ],
      });

      assert.ok(result.todayTaskIdsToDelete.includes('t_normal'), 'Explicitly unchecked normal task must be pruned');
      assert.ok(
        result.todayTaskIdsToDelete.includes('syl_task_topic_pure'),
        'Pure virtual syllabus task absent from incoming today completions must be pruned'
      );
      assert.ok(
        !result.todayTaskIdsToDelete.includes('t_other_device_done'),
        'Task completed today on another device (missing from incomplete offline payload) must NOT be pruned'
      );
      assert.ok(
        !result.todayTaskIdsToDelete.includes('t_inconsistent_still_done'),
        'Task still marked completed: true in incoming tasks must NOT be pruned'
      );
      assert.equal(result.toUpsert.length, 1);
      assert.equal(result.toUpsert[0].date, yesterday, 'Historical completion must be preserved');
    });

    it('2.2 End-to-end POST /api/sync: normal task uncheck, virtual syllabus uncheck, offline retry idempotency, cross-user isolation, and historical preservation', async () => {
      const userA = `usr_p821_prune_a_${Date.now()}`;
      const userB = `usr_p821_prune_b_${Date.now()}`;
      const tokenA = makeAuthToken(userA);
      const tokenB = makeAuthToken(userB);
      const today = getTodayISTStr();
      const yesterday = addDays(today, -1);
      const nowIso = new Date().toISOString();

      // Seed historical completion for yesterday on User A's task directly in authoritative local store
      const histTaskId = `t_hist_${Date.now()}`;
      const normalTaskId = `t_norm_${Date.now()}`;
      const virtualSylId = `syl_task_topic_${Date.now()}`;

      dbService.syncTaskCompletions(
        [
          { id: `tc_y_${histTaskId}`, taskId: histTaskId, userId: userA, date: yesterday, completed: true, completedAt: `${yesterday}T10:00:00.000Z` },
          { id: `tc_t_${histTaskId}`, taskId: histTaskId, userId: userA, date: today, completed: true, completedAt: nowIso },
        ],
        userA
      );

      await withExpressApp(async (baseUrl) => {
        // 1. User A completes normal task, hist task (today), and virtual syllabus task
        const seedARes = await fetch(`${baseUrl}/api/sync`, {
          method: 'POST',
          headers: { Authorization: `Bearer ${tokenA}`, 'Content-Type': 'application/json' },
          body: JSON.stringify({
            tasks: [
              { id: normalTaskId, userId: userA, title: 'Normal Task', category: 'Study', date: today, scheduledDate: today, completed: true, status: 'completed', completedAt: nowIso, createdAt: nowIso, updatedAt: nowIso },
              { id: histTaskId, userId: userA, title: 'Recurring Task', category: 'Study', date: yesterday, scheduledDate: yesterday, recurringSchedule: 'daily', completed: false, status: 'pending', createdAt: nowIso, updatedAt: nowIso },
            ],
            taskCompletions: [
              { id: `tc_y_${histTaskId}`, taskId: histTaskId, userId: userA, date: yesterday, completed: true, completedAt: `${yesterday}T10:00:00.000Z` },
              { id: `tc_t_${histTaskId}`, taskId: histTaskId, userId: userA, date: today, completed: true, completedAt: nowIso },
              { id: `tc_t_${normalTaskId}`, taskId: normalTaskId, userId: userA, date: today, completed: true, completedAt: nowIso },
              { id: `tc_t_${virtualSylId}`, taskId: virtualSylId, userId: userA, date: today, completed: true, completedAt: nowIso },
            ],
          }),
        });
        assert.equal(seedARes.status, 200);

        // 2. User B also completes same normalTaskId & virtualSylId on today (cross-user isolation test)
        const seedBRes = await fetch(`${baseUrl}/api/sync`, {
          method: 'POST',
          headers: { Authorization: `Bearer ${tokenB}`, 'Content-Type': 'application/json' },
          body: JSON.stringify({
            tasks: [
              { id: normalTaskId, userId: userB, title: 'User B Task', category: 'Study', date: today, scheduledDate: today, completed: true, status: 'completed', completedAt: nowIso, createdAt: nowIso, updatedAt: nowIso },
            ],
            taskCompletions: [
              { id: `tc_b_${normalTaskId}`, taskId: normalTaskId, userId: userB, date: today, completed: true, completedAt: nowIso },
              { id: `tc_b_${virtualSylId}`, taskId: virtualSylId, userId: userB, date: today, completed: true, completedAt: nowIso },
            ],
          }),
        });
        assert.equal(seedBRes.status, 200);

        // 3. User A unchecks normalTaskId, histTaskId (today), and virtualSylId offline, then syncs (and retries!)
        const uncheckPayload = {
          tasks: [
            { id: normalTaskId, userId: userA, title: 'Normal Task', category: 'Study', date: today, scheduledDate: today, completed: false, status: 'pending', completedAt: null, createdAt: nowIso, updatedAt: new Date(Date.now() + 1000).toISOString() },
            { id: histTaskId, userId: userA, title: 'Recurring Task', category: 'Study', date: yesterday, scheduledDate: yesterday, recurringSchedule: 'daily', completed: false, status: 'pending', createdAt: nowIso, updatedAt: new Date(Date.now() + 1000).toISOString() },
          ],
          taskCompletions: [
            // Historical yesterday record retained; all today records removed
            { id: `tc_y_${histTaskId}`, taskId: histTaskId, userId: userA, date: yesterday, completed: true, completedAt: `${yesterday}T10:00:00.000Z` },
          ],
        };

        const uncheckRes1 = await fetch(`${baseUrl}/api/sync`, {
          method: 'POST',
          headers: { Authorization: `Bearer ${tokenA}`, 'Content-Type': 'application/json' },
          body: JSON.stringify(uncheckPayload),
        });
        assert.equal(uncheckRes1.status, 200);

        // Offline retry (idempotency check)
        const uncheckRes2 = await fetch(`${baseUrl}/api/sync`, {
          method: 'POST',
          headers: { Authorization: `Bearer ${tokenA}`, 'Content-Type': 'application/json' },
          body: JSON.stringify(uncheckPayload),
        });
        assert.equal(uncheckRes2.status, 200);

        // 4. Refresh User A via GET /api/sync -> today's completions are gone, yesterday's history is preserved
        const getARes = await fetch(`${baseUrl}/api/sync`, {
          headers: { Authorization: `Bearer ${tokenA}` },
        });
        assert.equal(getARes.status, 200);
        const dataA = await getARes.json();
        const aTodayComps = dataA.taskCompletions.filter((c: any) => c.date === today);
        const aHistComps = dataA.taskCompletions.filter((c: any) => c.date === yesterday);
        assert.equal(aTodayComps.length, 0, 'All unchecked today completions (normal, recurring, virtual syllabus) must be pruned');
        assert.equal(aHistComps.length, 1, 'Historical completion record for yesterday must remain intact');
        assert.equal(aHistComps[0].taskId, histTaskId);

        // 5. Refresh User B via GET /api/sync -> User B's completions MUST be untouched
        const getBRes = await fetch(`${baseUrl}/api/sync`, {
          headers: { Authorization: `Bearer ${tokenB}` },
        });
        assert.equal(getBRes.status, 200);
        const dataB = await getBRes.json();
        assert.equal(
          dataB.taskCompletions.filter((c: any) => c.date === today).length,
          2,
          'User A unchecking must never delete User B completion records'
        );
      });
    });
  });

  // ============================================================================
  // FIX 3 — REVISION TASK STALE REPLAY
  // ============================================================================
  describe('FIX 3 — Revision task stale POST /api/tasks replay & concurrent deduplication', () => {
    it('3.1 Exact 6-step replay scenario: Create R1 -> Complete on Device A -> Replay stale Device B create -> R1 stays completed -> Explicit uncheck -> Pending', async () => {
      const userId = `usr_p821_rev_${Date.now()}`;
      const otherUserId = `usr_p821_rev_other_${Date.now()}`;
      const tokenA = makeAuthToken(userId);
      const tokenOther = makeAuthToken(otherUserId);
      const today = getTodayISTStr();
      const scheduleId = `rev_topic_polity_${Date.now()}`;
      const expectedDeterministicId = `rev_task_${scheduleId}_step_0`;

      await withExpressApp(async (baseUrl) => {
        // Step 1: Create R1 (omit id to verify deterministic ID generation)
        const createRes = await fetch(`${baseUrl}/api/tasks`, {
          method: 'POST',
          headers: { Authorization: `Bearer ${tokenA}`, 'Content-Type': 'application/json' },
          body: JSON.stringify({
            title: 'Revise Fundamental Rights (R1)',
            category: 'Polity',
            scheduledDate: today,
            isRevisionTask: true,
            revisionScheduleId: scheduleId,
            revisionStepIndex: 0,
            revisionDayOffset: 1,
            completed: false,
            status: 'pending',
          }),
        });
        assert.equal(createRes.status, 201);
        const created = await createRes.json();
        assert.equal(created.task.id, expectedDeterministicId);
        assert.equal(created.task.completed, false);
        assert.equal(created.task.userId, userId);

        // Step 2: Complete R1 on Device A
        const completedAt = new Date().toISOString();
        const completeRes = await fetch(`${baseUrl}/api/tasks/${encodeURIComponent(expectedDeterministicId)}/complete`, {
          method: 'PATCH',
          headers: { Authorization: `Bearer ${tokenA}`, 'Content-Type': 'application/json' },
          body: JSON.stringify({ completed: true, date: today, completedAt }),
        });
        assert.equal(completeRes.status, 200);
        const completedBody = await completeRes.json();
        assert.equal(completedBody.task.completed, true);
        assert.equal(completedBody.task.completedAt, completedAt);

        // Step 3: Replay old pending POST /api/tasks from Device B (even with a different stale client ID!)
        const replayRes = await fetch(`${baseUrl}/api/tasks`, {
          method: 'POST',
          headers: { Authorization: `Bearer ${tokenA}`, 'Content-Type': 'application/json' },
          body: JSON.stringify({
            id: `stale_device_b_id_${Date.now()}`,
            title: 'Revise Fundamental Rights (R1)',
            category: 'Polity',
            scheduledDate: today,
            isRevisionTask: true,
            revisionScheduleId: scheduleId,
            revisionStepIndex: 0,
            completed: false,
            status: 'pending',
            completedAt: null,
          }),
        });
        assert.equal(replayRes.status, 201);
        const replayed = await replayRes.json();

        // Step 4: Verify R1 remains completed with original completedAt, canonical id, and no duplicate created
        assert.equal(replayed.task.id, expectedDeterministicId, 'Must converge to canonical revision ID');
        assert.equal(replayed.task.completed, true, 'Stale creation replay MUST NOT reset completed: true -> false');
        assert.equal(replayed.task.status, 'completed');
        assert.equal(replayed.task.completedAt, completedAt, 'Original completedAt must be preserved');

        const listAfterReplay = await (
          await fetch(`${baseUrl}/api/tasks`, { headers: { Authorization: `Bearer ${tokenA}` } })
        ).json();
        const matchingR1 = listAfterReplay.tasks.filter(
          (t: any) => t.revisionScheduleId === scheduleId && t.revisionStepIndex === 0
        );
        assert.equal(matchingR1.length, 1, 'No duplicate R1 tasks may exist after replay');
        assert.equal(matchingR1[0].completed, true);

        // Concurrent duplicate creation check + user ownership isolation
        const concurrentCreates = await Promise.all([
          fetch(`${baseUrl}/api/tasks`, {
            method: 'POST',
            headers: { Authorization: `Bearer ${tokenA}`, 'Content-Type': 'application/json' },
            body: JSON.stringify({
              title: 'Revise Fundamental Rights (R1)',
              category: 'Polity',
              scheduledDate: today,
              isRevisionTask: true,
              revisionScheduleId: scheduleId,
              revisionStepIndex: 0,
              completed: false,
            }),
          }),
          fetch(`${baseUrl}/api/tasks`, {
            method: 'POST',
            headers: { Authorization: `Bearer ${tokenOther}`, 'Content-Type': 'application/json' },
            body: JSON.stringify({
              title: 'Other User R1',
              category: 'Polity',
              scheduledDate: today,
              isRevisionTask: true,
              revisionScheduleId: scheduleId,
              revisionStepIndex: 0,
              completed: false,
            }),
          }),
        ]);
        assert.equal(concurrentCreates[0].status, 201);
        assert.equal(concurrentCreates[1].status, 201);
        const otherTask = (await concurrentCreates[1].json()).task;
        assert.equal(otherTask.userId, otherUserId, 'Other user gets isolated own revision task');
        assert.equal(otherTask.completed, false);

        // Step 5: Explicitly uncheck R1 via authorized completion endpoint
        const uncheckRes = await fetch(`${baseUrl}/api/tasks/${encodeURIComponent(expectedDeterministicId)}/complete`, {
          method: 'PATCH',
          headers: { Authorization: `Bearer ${tokenA}`, 'Content-Type': 'application/json' },
          body: JSON.stringify({ completed: false, date: today }),
        });
        assert.equal(uncheckRes.status, 200);
        const unchecked = await uncheckRes.json();

        // Step 6: Verify R1 becomes pending cleanly
        assert.equal(unchecked.task.completed, false);
        assert.equal(unchecked.task.status, 'pending');
        assert.equal(unchecked.task.completedAt, null);
      });
    });
  });

  // ============================================================================
  // FIX 4 — STREAK FREEZE SERVER AUTHORITY
  // ============================================================================
  describe('FIX 4 — Streak freeze server authority & multi-device convergence', () => {
    it('4.1 Freeze consumption on Device A cannot be undone by stale Device B; earned rewards & concurrent sync converge commutatively', () => {
      const today = getTodayISTStr();
      const yesterday = addDays(today, -1);
      const t1 = '2026-12-07T01:00:00.000Z';

      // 1. Freeze consumption on Device A (1 -> 0)
      const initialServer = makeStreakState({ availableFreezes: 1 });
      const deviceAConsume = makeStreakState({
        availableFreezes: 0,
        activeFreezeDate: yesterday,
        frozenDates: [yesterday],
        lastFreezeUsedAt: t1,
      });
      const afterDeviceA = mergeStreakProtectionState(initialServer, deviceAConsume);
      assert.equal(afterDeviceA.availableFreezes, 0);
      assert.equal(afterDeviceA.activeFreezeDate, yesterday);
      assert.deepEqual(afterDeviceA.frozenDates, [yesterday]);

      // 2. Stale Device B syncs old state (availableFreezes: 1, frozenDates: [], lastFreezeUsedAt: null)
      const staleDeviceB = makeStreakState({
        availableFreezes: 1,
        activeFreezeDate: null,
        frozenDates: [],
        lastFreezeUsedAt: null,
      });
      const afterStaleB = mergeStreakProtectionState(afterDeviceA, staleDeviceB);
      assert.equal(afterStaleB.availableFreezes, 0, 'Stale Device B MUST NOT restore spent freeze');
      assert.equal(afterStaleB.activeFreezeDate, yesterday, 'Stale Device B MUST NOT clear activeFreezeDate');
      assert.deepEqual(afterStaleB.frozenDates, [yesterday]);

      // 3. Legitimate earned 7-day freeze reward (0 -> 1) + milestone preserved
      const rewardUnlock = {
        id: 'streak_7' as const,
        targetDays: 7 as const,
        title: 'Week Warrior',
        badgeName: 'Week Warrior',
        unlockedAt: '2026-12-07T02:00:00.000Z',
        streakAtUnlock: 7,
      };
      const earnedUpdate = makeStreakState({
        availableFreezes: 1,
        activeFreezeDate: yesterday,
        frozenDates: [yesterday],
        lastFreezeUsedAt: t1,
        lastMilestoneAwardedStreak: 7,
        unlockedMilestones: [rewardUnlock],
      });
      const afterReward = mergeStreakProtectionState(afterStaleB, earnedUpdate);
      assert.equal(afterReward.availableFreezes, 1, 'Earned 7-day freeze reward must be credited');
      assert.equal(afterReward.lastMilestoneAwardedStreak, 7);
      assert.equal(afterReward.unlockedMilestones?.length, 1);

      // 4. Concurrent sync commutativity: Device A spends on yesterday while Device B earns 7-day reward
      const deviceBEarnFromStale = makeStreakState({
        availableFreezes: 2,
        lastMilestoneAwardedStreak: 7,
        unlockedMilestones: [rewardUnlock],
      });
      // Order 1: A arrives first, then B
      const orderAB = mergeStreakProtectionState(
        mergeStreakProtectionState(initialServer, deviceAConsume),
        deviceBEarnFromStale
      );
      // Order 2: B arrives first, then A
      const orderBA = mergeStreakProtectionState(
        mergeStreakProtectionState(initialServer, deviceBEarnFromStale),
        deviceAConsume
      );
      assert.equal(orderAB.availableFreezes, 1, 'Order A->B must converge to 1 freeze (1 - 1 spent + 1 earned)');
      assert.equal(orderBA.availableFreezes, 1, 'Order B->A must converge to 1 freeze (1 + 1 earned - 1 spent)');
      assert.deepEqual(orderAB.frozenDates, [yesterday]);
      assert.deepEqual(orderBA.frozenDates, [yesterday]);
      assert.equal(orderAB.unlockedMilestones?.length, 1);
      assert.equal(orderBA.unlockedMilestones?.length, 1);
    });

    it('4.2 Client absorbServerStreakProtection, reload, and logout/login convergence obey server freeze authority without Math.max', async () => {
      const userId = `usr_p821_freeze_${Date.now()}`;
      const token = makeAuthToken(userId);
      const today = getTodayISTStr();
      const yesterday = addDays(today, -1);
      const usedAt = new Date().toISOString();

      await withExpressApp(async (baseUrl) => {
        // Device A consumes freeze and syncs to server
        const deviceARes = await fetch(`${baseUrl}/api/sync`, {
          method: 'POST',
          headers: { Authorization: `Bearer ${token}`, 'Content-Type': 'application/json' },
          body: JSON.stringify({
            streakProtection: makeStreakState({
              availableFreezes: 0,
              activeFreezeDate: yesterday,
              frozenDates: [yesterday],
              lastFreezeUsedAt: usedAt,
              unlockedMilestones: [
                {
                  id: 'streak_7',
                  targetDays: 7,
                  title: 'Week Warrior',
                  badgeName: 'Week Warrior',
                  unlockedAt: usedAt,
                  streakAtUnlock: 7,
                },
              ],
            }),
          }),
        });
        assert.equal(deviceARes.status, 200);
        const deviceABody = await deviceARes.json();
        assert.equal(deviceABody.streakProtection.availableFreezes, 0);

        // Stale Device B client has availableFreezes: 1 locally and runs flushSyncToServer against real Express API
        seedAuthenticatedUser(userId);
        localStorageMock.setItem(
          'habits_app_streak_protection',
          JSON.stringify(makeStreakState({ availableFreezes: 1, frozenDates: [], activeFreezeDate: null }))
        );

        mockFetchHandler = async (url, init) => {
          const target = url.startsWith('http') ? url : `${baseUrl}${url}`;
          const headers = new Headers(init?.headers);
          headers.set('Authorization', `Bearer ${token}`);
          return realFetch(target, {
            ...init,
            headers,
          });
        };

        const flushed = await storageService.flushSyncToServer();
        assert.equal(flushed, true);

        const afterSyncSp = storageService.getStreakProtectionState();
        assert.equal(
          afterSyncSp.availableFreezes,
          0,
          'Stale Device B must adopt server availableFreezes=0 after POST /api/sync response'
        );
        assert.equal(afterSyncSp.activeFreezeDate, yesterday);
        assert.equal(afterSyncSp.unlockedMilestones?.length, 1);

        // Reload simulation (loadFromServer) preserves authoritative availableFreezes=0 and milestone
        const loaded = await storageService.loadFromServer({ force: true });
        assert.equal(loaded, true);
        assert.equal(storageService.getStreakProtectionState().availableFreezes, 0);
        assert.equal(storageService.getStreakProtectionState().unlockedMilestones?.length, 1);

        // Logout -> clearUserData -> Re-login -> loadFromServer preserves persisted state
        storageService.clearUserData();
        seedAuthenticatedUser(userId);
        const reloadedAfterLogin = await storageService.loadFromServer({ force: true });
        assert.equal(reloadedAfterLogin, true);
        const finalSp = storageService.getStreakProtectionState();
        assert.equal(finalSp.availableFreezes, 0);
        assert.equal(finalSp.activeFreezeDate, yesterday);
        assert.deepEqual(finalSp.frozenDates, [yesterday]);
        assert.equal(finalSp.unlockedMilestones?.length, 1);
      });
    });
  });

  // ============================================================================
  // FIX 5 — OUTBOX RACE AND IST DATE FALLBACKS
  // ============================================================================
  describe('FIX 5 — Outbox entry.id removal, stale GET merge protection, and IST midnight boundaries', () => {
    it('5.1 Outbox removes strictly by entry.id: newer op with same opKey is never dropped when earlier in-flight op resolves', async () => {
      const today = getCurrentIST().dateStr;
      const taskId = `t_race_${Date.now()}`;
      const nowIso = new Date().toISOString();
      const seedTask: Task = {
        id: taskId,
        userId: 'usr_p821_client',
        title: 'Rapid toggle task',
        category: 'Study',
        date: today,
        scheduledDate: today,
        completed: false,
        status: 'pending',
        completedAt: null,
        createdAt: nowIso,
        updatedAt: nowIso,
      };
      localStorageMock.setItem('habits_app_tasks', JSON.stringify([seedTask]));

      let resolveFirstPatch!: () => void;
      let patchCallCount = 0;

      mockFetchHandler = async (url, init) => {
        if (url.includes(`/api/tasks/${taskId}/complete`)) {
          patchCallCount += 1;
          if (patchCallCount === 1) {
            await new Promise<void>((resolve) => {
              resolveFirstPatch = resolve;
            });
            return { ok: true, status: 200, clone() { return this; }, json: async () => ({ success: true }) };
          }
          // Second toggle fails offline/503 so it must stay in outbox
          return { ok: false, status: 503, clone() { return this; }, json: async () => ({ success: false }) };
        }
        return { ok: true, status: 200, clone() { return this; }, json: async () => ({ success: true }) };
      };

      // Toggle 1 (check -> true): starts in-flight PATCH #1
      storageService.toggleTaskCompletion(taskId, today);
      await new Promise((r) => setTimeout(r, 15));

      // Toggle 2 (uncheck -> false) while PATCH #1 is still in-flight: same opKey, newer entry.id!
      storageService.toggleTaskCompletion(taskId, today);
      await new Promise((r) => setTimeout(r, 15));

      // Now resolve PATCH #1 (200 OK)
      resolveFirstPatch();
      await new Promise((r) => setTimeout(r, 25));

      // Verify Toggle 2 (completed: false) was NOT mistakenly deleted by Toggle 1 resolving!
      const pending = storageService.getPendingTaskMutations();
      assert.equal(pending.length, 1, 'Newer op sharing opKey must survive earlier in-flight op completion');
      assert.equal(pending[0].body?.completed, false, 'Remaining queued op must be the newer uncheck mutation');
    });

    it('5.2 flushPendingTaskMutations removes by head.id (not .slice(1)), preserves FIFO order, and keeps ops on retryable failure', async () => {
      const op1 = storageService.enqueueTaskMutation({
        opKey: 'task:complete:t_a:2026-12-07',
        method: 'PATCH',
        url: '/api/tasks/t_a/complete',
        body: { completed: true, date: '2026-12-07' },
      });
      const op2 = storageService.enqueueTaskMutation({
        opKey: 'task:complete:t_b:2026-12-07',
        method: 'PATCH',
        url: '/api/tasks/t_b/complete',
        body: { completed: true, date: '2026-12-07' },
      });
      assert.ok(op1 && op2 && op1.id !== op2.id);

      let resolveOp1!: () => void;
      const deliveredBodies: Array<{ url: string; completed: unknown }> = [];
      let replacedDuringFlight = false;

      mockFetchHandler = async (url, init) => {
        const parsedBody = init?.body ? JSON.parse(init.body) : {};
        deliveredBodies.push({ url, completed: parsedBody.completed });

        if (!replacedDuringFlight && url === '/api/tasks/t_a/complete') {
          replacedDuringFlight = true;
          // While head (op1) is in-flight, user enqueues a newer op with same opKey replacing index 0!
          storageService.enqueueTaskMutation({
            opKey: 'task:complete:t_a:2026-12-07',
            method: 'PATCH',
            url: '/api/tasks/t_a/complete',
            body: { completed: false, date: '2026-12-07' },
          });
          await new Promise<void>((resolve) => {
            resolveOp1 = resolve;
          });
          return { ok: true, status: 200, clone() { return this; }, json: async () => ({ success: true }) };
        }
        return { ok: true, status: 200, clone() { return this; }, json: async () => ({ success: true }) };
      };

      const flushPromise = storageService.flushPendingTaskMutations();
      await new Promise((r) => setTimeout(r, 15));
      resolveOp1();
      const flushed = await flushPromise;

      assert.equal(flushed, true);
      assert.equal(storageService.getPendingTaskMutations().length, 0);
      // Must have delivered op1 (true), then op1-replacement (false) (NOT discarded by .slice(1)!), then op2 (true) in FIFO order
      assert.deepEqual(deliveredBodies, [
        { url: '/api/tasks/t_a/complete', completed: true },
        { url: '/api/tasks/t_a/complete', completed: false },
        { url: '/api/tasks/t_b/complete', completed: true },
      ]);
    });

    it('5.3 Stale GET /api/sync response does NOT temporarily resurrect an offline-unchecked task while outbox op is pending', async () => {
      const today = getCurrentIST().dateStr;
      const taskId = 't_offline_uncheck';
      const nowIso = new Date().toISOString();

      // Local state: user unchecked t_offline_uncheck while offline (completed: false, removed from TASK_COMPLETIONS, queued in outbox)
      const localTask: Task = {
        id: taskId,
        userId: 'usr_p821_client',
        title: 'Offline Unchecked Task',
        category: 'Study',
        date: today,
        scheduledDate: today,
        completed: false,
        status: 'pending',
        completedAt: null,
        createdAt: nowIso,
        updatedAt: nowIso,
      };
      localStorageMock.setItem('habits_app_tasks', JSON.stringify([localTask]));
      localStorageMock.setItem('habits_app_task_completions', JSON.stringify([]));
      storageService.enqueueTaskMutation({
        opKey: `task:complete:${taskId}:${today}`,
        method: 'PATCH',
        url: `/api/tasks/${taskId}/complete`,
        body: { completed: false, date: today, status: 'pending', completedAt: null },
      });

      mockFetchHandler = async (url, init) => {
        if (url.includes(`/api/tasks/${taskId}/complete`)) {
          // Outbox flush temporarily fails with 503 so op remains pending
          return { ok: false, status: 503, clone() { return this; }, json: async () => ({ success: false }) };
        }
        if (url.includes('/api/sync') && (!init?.method || init.method === 'GET')) {
          // Stale GET /api/sync still thinks task is completed today!
          return {
            ok: true,
            status: 200,
            clone() { return this; },
            json: async () => ({
              success: true,
              tasks: [{ ...localTask, completed: true, status: 'completed', completedAt: nowIso }],
              habits: [],
              habitCompletions: [],
              taskCompletions: [
                { id: 'tc_stale', taskId, userId: 'usr_p821_client', date: today, completed: true, completedAt: nowIso },
                { id: 'tc_other', taskId: 't_other_done', userId: 'usr_p821_client', date: today, completed: true, completedAt: nowIso },
              ],
              focusSessions: [],
              studyModulesPersisted: true,
            }),
          };
        }
        return { ok: true, status: 200, clone() { return this; }, json: async () => ({ success: true, plans: [] }) };
      };

      const ok = await storageService.loadFromServer({ force: true });
      assert.equal(ok, true);

      const mergedTasks = storageService.getTasks();
      const mergedComps = storageService.getTaskCompletions();
      const targetTask = mergedTasks.find((t) => t.id === taskId);
      assert.equal(targetTask?.completed, false, 'Offline-unchecked task must remain unchecked after stale GET');
      assert.equal(
        mergedComps.some((c) => c.taskId === taskId && c.date === today),
        false,
        'Stale GET /api/sync must NOT temporarily re-add today completion for offline-unchecked task'
      );
      assert.equal(
        mergedComps.some((c) => c.taskId === 't_other_done' && c.date === today),
        true,
        'Unrelated server completions from other tasks must still merge cleanly'
      );
    });

    it('5.4 IST midnight boundary (00:00–05:29 IST): AI Coach week range, habit startDate, habit stopDate, and completion dates use Asia/Kolkata', async () => {
      // 2026-12-06T18:30:00.000Z === 2026-12-07 00:00:00 IST
      // 2026-12-06T23:59:59.000Z === 2026-12-07 05:29:59 IST
      // 2026-12-06T18:29:59.000Z === 2026-12-06 23:59:59 IST
      assert.equal(getISTDateKeyFromTimestamp('2026-12-06T18:29:59.000Z'), '2026-12-06');
      assert.equal(getISTDateKeyFromTimestamp('2026-12-06T18:30:00.000Z'), '2026-12-07');
      assert.equal(getISTDateKeyFromTimestamp('2026-12-06T23:59:59.000Z'), '2026-12-07');

      // AI Coach trailing 7-day reporting window at 02:15 IST (20:45 UTC previous day)
      const rangeAt0215IST = resolveISTTrailingWeekRange(new Date('2026-12-06T20:45:00.000Z'));
      assert.deepEqual(rangeAt0215IST, {
        weekStartDate: '2026-12-01',
        weekEndDate: '2026-12-07',
      });

      // AI Coach trailing 7-day window at 00:00:01 IST (18:30:01 UTC previous day)
      const rangeAt0000IST = resolveISTTrailingWeekRange(new Date('2026-12-06T18:30:01.000Z'));
      assert.deepEqual(rangeAt0000IST, {
        weekStartDate: '2026-12-01',
        weekEndDate: '2026-12-07',
      });

      // storageService.getTaskCompletionDate at 00:30 IST (19:00 UTC Dec 6) -> Dec 7 IST
      const lateNightTask: Task = {
        id: 't_ist_midnight',
        userId: 'usr_p821_client',
        title: 'Midnight Study',
        category: 'Study',
        date: '2026-12-06',
        scheduledDate: '2026-12-06',
        completed: true,
        status: 'completed',
        completedAt: '2026-12-06T19:00:00.000Z', // 00:30 IST on 2026-12-07
        createdAt: '2026-12-06T10:00:00.000Z',
        updatedAt: '2026-12-06T19:00:00.000Z',
      };
      assert.equal(storageService.getTaskCompletionDate(lateNightTask), '2026-12-07');

      // storageService.getHabitsForDate stopDate fallback for inactive habit created at 00:30 IST on Dec 7
      const inactiveHabit: Habit = {
        id: 'h_ist_midnight',
        userId: 'usr_p821_client',
        name: 'Morning Walk',
        category: 'Health',
        frequency: 'daily',
        startDate: '2026-12-01',
        active: false,
        endDate: null,
        createdAt: '2026-12-06T19:00:00.000Z', // 00:30 IST on 2026-12-07 -> stopDate must be 2026-12-07 (not UTC 2026-12-06)
      };
      localStorageMock.setItem('habits_app_habits', JSON.stringify([inactiveHabit]));
      localStorageMock.setItem('habits_app_habit_completions', JSON.stringify([]));
      assert.equal(
        storageService.getHabitsForDate('2026-12-06').some((h) => h.id === 'h_ist_midnight'),
        true,
        'Dec 6 is strictly before IST stopDate Dec 7 so historical habit must still appear on Dec 6'
      );
      assert.equal(
        storageService.getHabitsForDate('2026-12-07').some((h) => h.id === 'h_ist_midnight'),
        false,
        'On IST stopDate Dec 7, inactive habit without completion must not appear'
      );

      // POST /api/habits default startDate uses getTodayISTStr()
      const userId = `usr_p821_habit_${Date.now()}`;
      const token = makeAuthToken(userId);
      await withExpressApp(async (baseUrl) => {
        const res = await fetch(`${baseUrl}/api/habits`, {
          method: 'POST',
          headers: { Authorization: `Bearer ${token}`, 'Content-Type': 'application/json' },
          body: JSON.stringify({ name: 'IST Default Habit', category: 'Study' }),
        });
        assert.equal(res.status, 201);
        const body = await res.json();
        assert.equal(body.habit.startDate, getTodayISTStr());
      });
    });
  });
});
