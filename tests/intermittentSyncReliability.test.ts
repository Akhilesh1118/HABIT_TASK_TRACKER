import { describe, it, beforeEach, afterEach } from 'node:test';
import assert from 'node:assert/strict';
import http from 'node:http';
import fs from 'node:fs';
import path from 'node:path';
import express from 'express';
import cookieParser from 'cookie-parser';

// ============================================================================
// Mock Browser Globals BEFORE Importing Client Services
// ============================================================================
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

const windowListeners = new Map<string, Set<(event: any) => void>>();
const swListeners = new Set<(event: any) => void>();
const dispatchedWindowEvents: Array<{ type: string; detail: any }> = [];

(global as any).localStorage = localStorageMock;
(global as any).sessionStorage = sessionStorageMock;
(global as any).window = {
  dispatchEvent: (evt: any) => {
    if (evt?.type) {
      dispatchedWindowEvents.push({ type: evt.type, detail: evt.detail });
      const set = windowListeners.get(evt.type);
      if (set) {
        for (const fn of set) {
          fn(evt);
        }
      }
    }
    return true;
  },
  addEventListener: (type: string, fn: (event: any) => void) => {
    let set = windowListeners.get(type);
    if (!set) {
      set = new Set();
      windowListeners.set(type, set);
    }
    set.add(fn);
  },
  removeEventListener: (type: string, fn: (event: any) => void) => {
    windowListeners.get(type)?.delete(fn);
  },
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
  value: {
    onLine: true,
    serviceWorker: {
      addEventListener: (_type: string, fn: (event: any) => void) => swListeners.add(fn),
      removeEventListener: (_type: string, fn: (event: any) => void) => swListeners.delete(fn),
      controller: null,
    },
  },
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

import { taskRouter } from '../server/routes/taskRoutes.ts';
import { syncRouter } from '../server/routes/syncRoutes.ts';
import { syllabusRouter } from '../server/routes/syllabusRoutes.ts';
import { authService } from '../server/services/authService.ts';
import { dbService } from '../server/services/dbService.ts';
import { storageService } from '../src/services/storageService.ts';
import { offlineSyncService } from '../src/services/offlineSyncService.ts';
import { getCurrentIST } from '../src/utils/timeUtils.ts';
import type { SyllabusPlan, Task } from '../src/types.ts';

function makeAuthToken(userId: string) {
  return authService.issueToken({
    userId,
    email: `${userId}@test.local`,
    name: 'Sync Reliability Tester',
    role: 'user',
  });
}

function seedAuthenticatedUser(userId: string) {
  localStorageMock.setItem(
    'habits_app_auth_user',
    JSON.stringify({ userId, name: 'Sync Reliability Tester', email: `${userId}@test.local` })
  );
  localStorageMock.setItem('habits_app_auth_hint', '1');
  storageService.setCurrentUser({
    id: userId,
    name: 'Sync Reliability Tester',
    email: `${userId}@test.local`,
  });
}

function seedTasksLocally(_userId: string, tasks: Task[]) {
  localStorageMock.setItem('habits_app_tasks', JSON.stringify(tasks));
}

function seedSyllabusPlanLocally(userId: string, plan: SyllabusPlan) {
  localStorageMock.setItem(`habits_app_syllabus_plans_${userId.toLowerCase()}`, JSON.stringify([plan]));
}

function createSamplePlan(userId: string, planId: string, subjectId = 'sub_math'): SyllabusPlan {
  const now = new Date().toISOString();
  return {
    id: planId,
    userId,
    ownerUserId: userId,
    title: 'Sync Reliability Plan',
    isDefault: true,
    createdAt: now,
    updatedAt: now,
    subjects: [
      {
        id: subjectId,
        name: 'Mathematics',
        order: 0,
        chapters: [
          {
            id: 'chap_seed',
            name: 'Seed Chapter',
            order: 0,
            topics: [],
          },
        ],
      },
    ],
  };
}

function createSampleTask(id: string, title = 'Daily Practice Task'): Task {
  const today = getCurrentIST().dateStr;
  const now = new Date().toISOString();
  return {
    id,
    userId: 'usr_sync_test',
    title,
    category: 'Study',
    date: today,
    completed: false,
    createdAt: now,
    updatedAt: now,
  };
}

async function flushAsync(ms = 40): Promise<void> {
  await new Promise((r) => setTimeout(r, ms));
}

async function waitUntil(
  predicate: () => boolean,
  timeoutMs = 5000,
  label = 'condition'
): Promise<void> {
  const deadline = Date.now() + timeoutMs;
  while (Date.now() < deadline) {
    if (predicate()) return;
    await flushAsync(20);
  }
  throw new Error(`Timed out after ${timeoutMs}ms waiting for ${label}`);
}

async function withExpressApp(fn: (baseUrl: string) => Promise<void>): Promise<void> {
  const app = express();
  app.use(express.json({ limit: '5mb' }));
  app.use(cookieParser());
  app.use('/api/tasks', taskRouter);
  app.use('/api/sync', syncRouter);
  app.use('/api/syllabus', syllabusRouter);

  const server = http.createServer(app);
  await new Promise<void>((resolve) => server.listen(0, '127.0.0.1', resolve));
  const address = server.address() as { port: number };
  const baseUrl = `http://127.0.0.1:${address.port}`;

  try {
    await fn(baseUrl);
  } finally {
    await new Promise<void>((resolve, reject) => server.close((err) => (err ? reject(err) : resolve())));
  }
}

function forwardToExpress(
  baseUrl: string,
  token: string,
  inspector?: (url: string, init?: any) => Promise<Response | null> | Response | null
) {
  return async (url: string, init?: any) => {
    if (inspector) {
      const intercepted = await inspector(url, init);
      if (intercepted) return intercepted;
    }
    const headers = new Headers(init?.headers || {});
    headers.set('Authorization', `Bearer ${token}`);
    const fullUrl = url.startsWith('http') ? url : `${baseUrl}${url}`;
    const forwardedInit = { ...init, headers };
    delete forwardedInit.keepalive;
    return realFetch(fullUrl, forwardedInit);
  };
}

describe('Intermittent Sync Reliability & Queue Coordination Regression Suite (15 Scenarios)', () => {
  beforeEach(() => {
    storageService.clearUserData();
    localStorageMock.clear();
    sessionStorageMock.clear();
    dispatchedWindowEvents.length = 0;
    mockFetchHandler = null;
    (navigator as any).onLine = true;
    offlineSyncService.init();
    offlineSyncService.clearPendingChanges();
  });

  afterEach(() => {
    mockFetchHandler = null;
    storageService.clearUserData();
  });

  it('1. Completing a task while online persists cleanly without keepalive 64 KiB failure or false Sync Failed', async () => {
    await withExpressApp(async (baseUrl) => {
      const userId = `usr_sync_t1_${Date.now()}`;
      const token = makeAuthToken(userId);
      seedAuthenticatedUser(userId);

      const syncInitSnapshots: Array<{ url: string; keepalive: any; bodyLen: number; outboxHeader: string | null }> = [];
      mockFetchHandler = forwardToExpress(baseUrl, token, (url, init) => {
        if (url.includes('/api/sync') && (init?.method || 'GET').toUpperCase() === 'POST') {
          const bodyLen = typeof init?.body === 'string' ? Buffer.byteLength(init.body, 'utf8') : 0;
          const headers = new Headers(init?.headers || {});
          syncInitSnapshots.push({
            url,
            keepalive: init?.keepalive,
            bodyLen,
            outboxHeader: headers.get('X-Tracker-Outbox'),
          });
          // Simulate Chromium's hard 64 KiB keepalive limit rejection!
          if (init?.keepalive === true && bodyLen > 64 * 1024) {
            throw new TypeError('Failed to fetch (keepalive 64 KiB limit exceeded)');
          }
        }
        return null;
      });

      // Seed > 70 KiB of existing tasks so POST /api/sync payload strictly exceeds 64 KiB
      const bulkTasks: Task[] = [createSampleTask('task_large_complete', 'Complete Me Online')];
      for (let i = 0; i < 45; i++) {
        bulkTasks.push({
          ...createSampleTask(`task_pad_${i}`, `Padding Task ${i}`),
          description: 'X'.repeat(1800),
        });
      }
      dbService.syncTasks(bulkTasks, userId);
      seedTasksLocally(userId, bulkTasks);

      // Complete the task online (triggers both task completion outbox + debounced syncWithServer)
      storageService.toggleTaskCompletion('task_large_complete');
      await waitUntil(
        () => dbService.getTasks(userId).find((t) => t.id === 'task_large_complete')?.completed === true,
        4000,
        'task completion persisted on server'
      );
      await storageService.flushPendingTaskMutations();
      await storageService.flushSyncToServer();

      assert.ok(syncInitSnapshots.length > 0, 'Expected at least one POST /api/sync call');
      for (const snap of syncInitSnapshots) {
        assert.notEqual(snap.keepalive, true, 'POST /api/sync must NEVER pass keepalive: true (64 KiB Chromium trap)');
        assert.equal(snap.outboxHeader, '1', 'POST /api/sync must carry X-Tracker-Outbox: 1 to avoid Workbox dual-queueing');
      }
      assert.ok(
        syncInitSnapshots.some((s) => s.bodyLen > 64 * 1024),
        'Test payload must exceed 64 KiB to prove keepalive trap is eliminated'
      );

      const syncFailedEvents = dispatchedWindowEvents.filter((e) => e.type === 'tracker:sync_failed');
      assert.equal(syncFailedEvents.length, 0, 'Online task completion must not emit tracker:sync_failed');
      assert.equal(storageService.getTotalPendingSyncCount(), 0);
      assert.equal(offlineSyncService.hasPendingChanges(), false);

      const saved = dbService.getTasks(userId).find((t) => t.id === 'task_large_complete');
      assert.equal(saved?.completed, true, 'Task completion must be persisted on server');
    });
  });

  it('2. Creating a chapter while online persists cleanly to backend with zero pending ops', async () => {
    await withExpressApp(async (baseUrl) => {
      const userId = `usr_sync_t2_${Date.now()}`;
      const token = makeAuthToken(userId);
      seedAuthenticatedUser(userId);

      const plan = createSamplePlan(userId, 'plan_t2', 'sub_math');
      dbService.saveSyllabusPlan(userId, plan);
      seedSyllabusPlanLocally(userId, plan);

      mockFetchHandler = forwardToExpress(baseUrl, token);

      const created = storageService.addChapterToSubject('plan_t2', 'sub_math', { name: 'Linear Algebra' });
      assert.ok(created, 'Chapter should be created optimistically');

      await waitUntil(() => {
        const srv = dbService.getSyllabusPlans(userId).find((p) => p.id === 'plan_t2');
        return Boolean(srv?.subjects[0]?.chapters.some((c) => c.id === created.id));
      }, 3000, 'chapter persisted on server');

      await flushAsync(60);
      assert.equal(storageService.getPendingSyllabusMutations().length, 0);
      assert.equal(dispatchedWindowEvents.filter((e) => e.type === 'tracker:sync_failed').length, 0);
    });
  });

  it('3. Adding a topic while online persists cleanly to backend with zero pending ops', async () => {
    await withExpressApp(async (baseUrl) => {
      const userId = `usr_sync_t3_${Date.now()}`;
      const token = makeAuthToken(userId);
      seedAuthenticatedUser(userId);

      const plan = createSamplePlan(userId, 'plan_t3', 'sub_math');
      dbService.saveSyllabusPlan(userId, plan);
      seedSyllabusPlanLocally(userId, plan);

      mockFetchHandler = forwardToExpress(baseUrl, token);

      const res = await storageService.addTopicToChapterAsync('plan_t3', 'sub_math', 'chap_seed', {
        name: 'Eigenvalues & Eigenvectors',
        difficulty: 'hard',
      });

      assert.equal(res.success, true);
      assert.ok(res.topic);

      const srv = dbService.getSyllabusPlans(userId).find((p) => p.id === 'plan_t3');
      const topics = srv?.subjects[0]?.chapters[0]?.topics || [];
      assert.equal(topics.length, 1);
      assert.equal(topics[0].name, 'Eigenvalues & Eigenvectors');
      assert.equal(storageService.getPendingSyllabusMutations().length, 0);
      assert.equal(dispatchedWindowEvents.filter((e) => e.type === 'tracker:sync_failed').length, 0);
    });
  });

  it('4. Completing a task and creating a chapter rapidly both succeed cleanly without race errors', async () => {
    await withExpressApp(async (baseUrl) => {
      const userId = `usr_sync_t4_${Date.now()}`;
      const token = makeAuthToken(userId);
      seedAuthenticatedUser(userId);

      const plan = createSamplePlan(userId, 'plan_t4', 'sub_math');
      const task = createSampleTask('task_rapid_4', 'Rapid Task 4');
      dbService.saveSyllabusPlan(userId, plan);
      dbService.syncTasks([task], userId);
      seedSyllabusPlanLocally(userId, plan);
      seedTasksLocally(userId, [task]);

      mockFetchHandler = forwardToExpress(baseUrl, token);

      // Fire both mutations back-to-back synchronously
      storageService.toggleTaskCompletion('task_rapid_4');
      const chapter = storageService.addChapterToSubject('plan_t4', 'sub_math', { name: 'Probability' });
      assert.ok(chapter);

      await waitUntil(() => {
        const srvTask = dbService.getTasks(userId).find((t) => t.id === 'task_rapid_4');
        const srvPlan = dbService.getSyllabusPlans(userId).find((p) => p.id === 'plan_t4');
        return Boolean(
          srvTask?.completed && srvPlan?.subjects[0]?.chapters.some((c) => c.id === chapter.id)
        );
      }, 4000, 'task and chapter persisted');

      await storageService.flushSyncToServer();
      assert.equal(dispatchedWindowEvents.filter((e) => e.type === 'tracker:sync_failed').length, 0);
      assert.equal(storageService.getTotalPendingSyncCount(), 0);
    });
  });

  it('5. Creating a chapter and immediately adding a topic serializes cleanly (no 404 Chapter not found race)', async () => {
    await withExpressApp(async (baseUrl) => {
      const userId = `usr_sync_t5_${Date.now()}`;
      const token = makeAuthToken(userId);
      seedAuthenticatedUser(userId);

      const plan = createSamplePlan(userId, 'plan_t5', 'sub_math');
      dbService.saveSyllabusPlan(userId, plan);
      seedSyllabusPlanLocally(userId, plan);

      const callOrder: string[] = [];
      mockFetchHandler = forwardToExpress(baseUrl, token, async (url, init) => {
        const method = (init?.method || 'GET').toUpperCase();
        if (method === 'POST' && url.includes('/chapters') && !url.includes('/topics')) {
          callOrder.push('POST_CHAPTER_START');
          // Artificially delay chapter persistence by 120ms to reproduce the exact real-world race!
          await flushAsync(120);
          callOrder.push('POST_CHAPTER_END');
        } else if (method === 'POST' && url.includes('/topics')) {
          callOrder.push('POST_TOPIC_START');
        }
        return null;
      });

      // Exact SyllabusDashboard flow: addChapterToSubject (async chain) immediately followed by addTopicToChapterAsync
      const chapter = storageService.addChapterToSubject('plan_t5', 'sub_math', { name: 'Differential Calculus' });
      assert.ok(chapter);

      const topicRes = await storageService.addTopicToChapterAsync('plan_t5', 'sub_math', chapter.id, {
        name: 'Chain Rule',
        difficulty: 'medium',
      });

      assert.equal(topicRes.success, true, `Topic creation must succeed after chapter creation: ${topicRes.error}`);
      assert.ok(topicRes.topic);
      assert.deepEqual(
        callOrder,
        ['POST_CHAPTER_START', 'POST_CHAPTER_END', 'POST_TOPIC_START'],
        'POST /topics MUST wait until POST /chapters finishes so it never hits 404 Chapter not found'
      );

      const srvPlan = dbService.getSyllabusPlans(userId).find((p) => p.id === 'plan_t5');
      const srvChap = srvPlan?.subjects[0]?.chapters.find((c) => c.id === chapter.id);
      assert.ok(srvChap, 'New chapter must exist on server');
      assert.equal(srvChap?.topics.length, 1);
      assert.equal(srvChap?.topics[0].name, 'Chain Rule');
    });
  });

  it('6. Performing task completion + chapter creation + topic creation in quick succession persists all 3 cleanly', async () => {
    await withExpressApp(async (baseUrl) => {
      const userId = `usr_sync_t6_${Date.now()}`;
      const token = makeAuthToken(userId);
      seedAuthenticatedUser(userId);

      const plan = createSamplePlan(userId, 'plan_t6', 'sub_math');
      const task = createSampleTask('task_combo_6', 'Combo Study Task');
      dbService.saveSyllabusPlan(userId, plan);
      dbService.syncTasks([task], userId);
      seedSyllabusPlanLocally(userId, plan);
      seedTasksLocally(userId, [task]);

      mockFetchHandler = forwardToExpress(baseUrl, token);

      storageService.toggleTaskCompletion('task_combo_6');
      const chapter = storageService.addChapterToSubject('plan_t6', 'sub_math', { name: 'Number Theory' });
      assert.ok(chapter);
      const topicRes = await storageService.addTopicToChapterAsync('plan_t6', 'sub_math', chapter.id, {
        name: 'Modular Arithmetic',
      });

      assert.equal(topicRes.success, true);
      await storageService.flushPendingTaskMutations();
      await storageService.flushPendingSyllabusMutations();
      await storageService.flushSyncToServer();

      assert.equal(dispatchedWindowEvents.filter((e) => e.type === 'tracker:sync_failed').length, 0);
      assert.equal(storageService.getTotalPendingSyncCount(), 0);
      assert.equal(dbService.getTasks(userId).find((t) => t.id === 'task_combo_6')?.completed, true);

      const srvPlan = dbService.getSyllabusPlans(userId).find((p) => p.id === 'plan_t6');
      const srvChap = srvPlan?.subjects[0]?.chapters.find((c) => c.id === chapter.id);
      assert.equal(srvChap?.topics.length, 1);
      assert.equal(srvChap?.topics[0].name, 'Modular Arithmetic');
    });
  });

  it('7. Temporary network failure (503) preserves durable queue accurately without phantom "2 pending changes" duplication', async () => {
    await withExpressApp(async () => {
      const userId = `usr_sync_t7_${Date.now()}`;
      seedAuthenticatedUser(userId);

      const task = createSampleTask('task_netfail_7', 'Fails First Time');
      dbService.syncTasks([task], userId);
      seedTasksLocally(userId, [task]);

      // Simulate transient 503 outage across all API endpoints
      mockFetchHandler = async () =>
        new Response(JSON.stringify({ error: 'Database temporarily unavailable' }), {
          status: 503,
          headers: { 'Content-Type': 'application/json' },
        });

      storageService.toggleTaskCompletion('task_netfail_7');
      await waitUntil(
        () => offlineSyncService.getStatus().state === 'error',
        3000,
        'offlineSyncService enters error state'
      );
      await flushAsync(80);

      const status = offlineSyncService.getStatus();
      assert.equal(status.state, 'error');
      assert.equal(status.hasPendingChanges, true);
      assert.equal(
        storageService.getPendingTaskMutations().length,
        1,
        'Exactly 1 durable task mutation must remain queued'
      );
      assert.equal(
        status.pendingCount,
        1,
        'Single failed task completion must report 1 pending change, NOT inflated phantom "2 pending changes"'
      );
      assert.equal(status.isAuthError, false);
    });
  });

  it('8. Retry after network recovery flushes queued task & syllabus changes in order and reaches synced state', async () => {
    await withExpressApp(async (baseUrl) => {
      const userId = `usr_sync_t8_${Date.now()}`;
      const token = makeAuthToken(userId);
      seedAuthenticatedUser(userId);

      const plan = createSamplePlan(userId, 'plan_t8', 'sub_math');
      const task = createSampleTask('task_retry_8', 'Recoverable Task');
      dbService.saveSyllabusPlan(userId, plan);
      dbService.syncTasks([task], userId);
      seedSyllabusPlanLocally(userId, plan);
      seedTasksLocally(userId, [task]);

      let outageActive = true;
      mockFetchHandler = forwardToExpress(baseUrl, token, () => {
        if (outageActive) {
          return new Response(JSON.stringify({ error: 'Temporary 503' }), {
            status: 503,
            headers: { 'Content-Type': 'application/json' },
          });
        }
        return null;
      });

      storageService.toggleTaskCompletion('task_retry_8');
      const chapter = storageService.addChapterToSubject('plan_t8', 'sub_math', { name: 'Recovered Chapter' });
      assert.ok(chapter);

      await waitUntil(
        () =>
          storageService.getPendingTaskMutations().length === 1 &&
          storageService.getPendingSyllabusMutations().length === 1,
        3000,
        'both task and syllabus mutations queued during outage'
      );
      await flushAsync(80);

      assert.equal(offlineSyncService.getStatus().state, 'error');
      assert.equal(offlineSyncService.getPendingCount(), 2);

      // Network recovers -> user clicks Retry
      outageActive = false;
      const synced = await offlineSyncService.triggerSync();
      assert.equal(synced, true);

      const status = offlineSyncService.getStatus();
      assert.equal(status.state, 'synced');
      assert.equal(status.hasPendingChanges, false);
      assert.equal(status.pendingCount, 0);
      assert.equal(storageService.getTotalPendingSyncCount(), 0);

      assert.equal(dbService.getTasks(userId).find((t) => t.id === 'task_retry_8')?.completed, true);
      const srvPlan = dbService.getSyllabusPlans(userId).find((p) => p.id === 'plan_t8');
      assert.ok(srvPlan?.subjects[0]?.chapters.some((c) => c.id === chapter.id));
    });
  });

  it('9. Overlapping sync triggers deduplicate into a single active flush loop without duplicate requests', async () => {
    await withExpressApp(async (baseUrl) => {
      const userId = `usr_sync_t9_${Date.now()}`;
      const token = makeAuthToken(userId);
      seedAuthenticatedUser(userId);

      const task = createSampleTask('task_overlap_9', 'Dedup Task');
      dbService.syncTasks([task], userId);
      seedTasksLocally(userId, [task]);

      // Put one task completion in the outbox while offline
      (navigator as any).onLine = false;
      storageService.toggleTaskCompletion('task_overlap_9');
      await flushAsync(40);
      assert.equal(storageService.getPendingTaskMutations().length, 1);

      let completeCalls = 0;
      let syncPostCalls = 0;
      (navigator as any).onLine = true;
      mockFetchHandler = forwardToExpress(baseUrl, token, async (url, init) => {
        const method = (init?.method || 'GET').toUpperCase();
        if (url.includes('/api/tasks/task_overlap_9/complete') && method === 'PATCH') {
          completeCalls++;
          await flushAsync(80);
        }
        if (url.includes('/api/sync') && method === 'POST') {
          syncPostCalls++;
          await flushAsync(60);
        }
        return null;
      });

      // Fire 4 overlapping sync triggers simultaneously (online event + Retry + timer)
      const results = await Promise.all([
        offlineSyncService.triggerSync(),
        offlineSyncService.triggerSync(),
        offlineSyncService.triggerSync(),
        offlineSyncService.triggerSync(),
      ]);

      assert.deepEqual(results, [true, true, true, true]);
      assert.equal(completeCalls, 1, 'Task completion outbox op must be replayed exactly ONCE');
      assert.equal(syncPostCalls, 1, 'POST /api/sync must be executed exactly ONCE across overlapping triggers');
    });
  });

  it('10. Authentication failure (401) preserves durable queues safely and reports isAuthError without deleting local edits', async () => {
    const userId = `usr_sync_t10_${Date.now()}`;
    seedAuthenticatedUser(userId);

    const task = createSampleTask('task_auth_10', 'Unauthenticated Task');
    seedTasksLocally(userId, [task]);

    mockFetchHandler = async () =>
      new Response(JSON.stringify({ error: 'Authentication required' }), {
        status: 401,
        headers: { 'Content-Type': 'application/json' },
      });

    storageService.toggleTaskCompletion('task_auth_10');
    await waitUntil(
      () => offlineSyncService.getStatus().state === 'error',
      3000,
      '401 error surfaced to offlineSyncService'
    );
    await flushAsync(60);

    const status = offlineSyncService.getStatus();
    assert.equal(status.state, 'error');
    assert.equal(status.isAuthError, true, '401 must set isAuthError: true');
    assert.equal(status.statusCode, 401);
    assert.equal(
      storageService.getPendingTaskMutations().length,
      1,
      '401 must NEVER discard the locally queued task mutation'
    );
    assert.equal(status.hasPendingChanges, true);

    // Retrying while still 401 must still preserve the queue and auth error state
    const retryResult = await offlineSyncService.triggerSync();
    assert.equal(retryResult, false);
    assert.equal(storageService.getPendingTaskMutations().length, 1);
    assert.equal(offlineSyncService.getStatus().isAuthError, true);
  });

  it('11. Server validation failure (400/422) does not get stuck in an infinite retry loop', async () => {
    const userId = `usr_sync_t11_${Date.now()}`;
    seedAuthenticatedUser(userId);

    const plan = createSamplePlan(userId, 'plan_t11', 'sub_math');
    seedSyllabusPlanLocally(userId, plan);

    let postCalls = 0;
    mockFetchHandler = async (url, init) => {
      if ((init?.method || 'GET').toUpperCase() === 'POST' && url.includes('/topics')) {
        postCalls++;
        return new Response(JSON.stringify({ error: 'Invalid topic payload (422)' }), {
          status: 422,
          headers: { 'Content-Type': 'application/json' },
        });
      }
      return new Response(JSON.stringify({ success: true }), { status: 200 });
    };

    const res = await storageService.addTopicToChapterAsync('plan_t11', 'sub_math', 'chap_seed', {
      name: 'Invalid Topic',
    });
    assert.equal(res.success, false);
    assert.equal(postCalls, 1, '422 validation error must NOT loop endlessly');
    assert.equal(
      storageService.getPendingSyllabusMutations().length,
      0,
      'Permanent 422 validation failure must not poison the durable outbox'
    );

    // Also verify task outbox drops permanent 400 validation errors instead of blocking the entire queue forever
    let taskValidationCalls = 0;
    mockFetchHandler = async (url, init) => {
      if (url.includes('/api/tasks') && (init?.method || 'GET').toUpperCase() === 'PATCH') {
        taskValidationCalls++;
        return new Response(JSON.stringify({ error: 'Malformed task completion request' }), {
          status: 400,
          headers: { 'Content-Type': 'application/json' },
        });
      }
      return new Response(JSON.stringify({ success: true }), { status: 200 });
    };

    const task = createSampleTask('task_val_11', 'Validation Error Task');
    seedTasksLocally(userId, [task]);
    storageService.toggleTaskCompletion('task_val_11');
    await waitUntil(() => taskValidationCalls >= 1, 2000, 'task validation 400 called');
    await flushAsync(80);

    assert.equal(taskValidationCalls, 1, '400 validation error must NOT infinitely retry');
    assert.equal(
      storageService.getPendingTaskMutations().length,
      0,
      'Permanent 400 task validation error is not left blocking the outbox'
    );
  });

  it('12. Acknowledged operations are removed strictly by stable ID — newer concurrent ops are never dropped or overwritten', async () => {
    await withExpressApp(async (baseUrl) => {
      const userId = `usr_sync_t12_${Date.now()}`;
      const token = makeAuthToken(userId);
      seedAuthenticatedUser(userId);

      const plan = createSamplePlan(userId, 'plan_t12', 'sub_math');
      dbService.saveSyllabusPlan(userId, plan);
      seedSyllabusPlanLocally(userId, plan);

      // Go offline and enqueue chapter A
      (navigator as any).onLine = false;
      const chapA = storageService.addChapterToSubject('plan_t12', 'sub_math', { name: 'Chapter A' });
      assert.ok(chapA);
      await flushAsync(40);
      assert.equal(storageService.getPendingSyllabusMutations().length, 1);
      const firstOpId = storageService.getPendingSyllabusMutations()[0].id;
      assert.ok(firstOpId, 'Queued syllabus op must carry a stable unique ID');

      // Go online; while Chapter A's POST is in-flight, enqueue Chapter B!
      (navigator as any).onLine = true;
      let chapBCreatedMidFlight = false;
      let chapBId = '';

      mockFetchHandler = forwardToExpress(baseUrl, token, async (url, init) => {
        const method = (init?.method || 'GET').toUpperCase();
        if (method === 'POST' && url.includes('/chapters') && !chapBCreatedMidFlight) {
          chapBCreatedMidFlight = true;
          const chapB = storageService.addChapterToSubject('plan_t12', 'sub_math', { name: 'Chapter B' });
          assert.ok(chapB);
          chapBId = chapB.id;
          await flushAsync(60);
        }
        return null;
      });

      const flushed = await storageService.flushPendingSyllabusMutations();
      assert.equal(flushed, true);
      await waitUntil(
        () => storageService.getPendingSyllabusMutations().length === 0,
        3000,
        'all syllabus mutations flushed'
      );

      const srvPlan = dbService.getSyllabusPlans(userId).find((p) => p.id === 'plan_t12');
      const chapterIds = (srvPlan?.subjects[0]?.chapters || []).map((c) => c.id);
      assert.ok(chapterIds.includes(chapA.id), 'Chapter A must be persisted on server');
      assert.ok(chapterIds.includes(chapBId), 'Chapter B enqueued mid-flight must NOT be overwritten or dropped');
    });
  });

  it('13. UI sync state NEVER shows "synced" while durable queues still hold pending operations', async () => {
    const userId = `usr_sync_t13_${Date.now()}`;
    seedAuthenticatedUser(userId);

    const task = createSampleTask('task_guard_13', 'Still Pending Task');
    seedTasksLocally(userId, [task]);

    // Queue a durable task mutation while offline
    (navigator as any).onLine = false;
    storageService.toggleTaskCompletion('task_guard_13');
    await flushAsync(40);
    assert.equal(storageService.getPendingTaskMutations().length, 1);

    // Return online without flushing the durable queue yet
    (navigator as any).onLine = true;
    mockFetchHandler = async () =>
      new Response(JSON.stringify({ error: 'Still down' }), { status: 503 });

    // Even if a stray tracker:sync_succeeded or WORKBOX_SYNC_COMPLETED event arrives,
    // offlineSyncService MUST refuse to show 'synced' while durable queue is non-empty!
    window.dispatchEvent(new CustomEvent('tracker:sync_succeeded', { detail: { source: 'stale' } }));
    for (const listener of swListeners) {
      listener({ data: { type: 'WORKBOX_SYNC_COMPLETED', count: 1 } });
    }
    await flushAsync(60);

    const status = offlineSyncService.getStatus();
    assert.notEqual(status.state, 'synced', 'UI must NEVER show "All Changes Synced" while durable ops remain');
    assert.equal(status.hasPendingChanges, true);
    assert.ok(status.pendingCount >= 1);

    // Also verify public/sw.js skips Workbox dual-queueing for X-Tracker-Outbox requests and checks response.status
    const swSrc = fs.readFileSync(path.join(process.cwd(), 'public', 'sw.js'), 'utf8');
    assert.match(swSrc, /X-Tracker-Outbox/i, 'Service Worker must bypass Workbox queueing for outbox-managed requests');
    assert.match(swSrc, /response\.status === 401/, 'Service Worker background sync replay must not treat 401/5xx as synced');
  });

  it('14. Concurrent retries of chapter and topic creation produce zero duplicate entities', async () => {
    await withExpressApp(async (baseUrl) => {
      const userId = `usr_sync_t14_${Date.now()}`;
      const token = makeAuthToken(userId);
      const plan = createSamplePlan(userId, 'plan_t14', 'sub_math');
      dbService.saveSyllabusPlan(userId, plan);

      // Fire 3 concurrent identical POST /chapters requests with the exact same chapter ID
      const chapterBody = JSON.stringify({ id: 'chap_idempotent_14', name: 'Idempotent Chapter' });
      const chapterResponses = await Promise.all(
        [1, 2, 3].map(() =>
          realFetch(`${baseUrl}/api/syllabus/plan_t14/subjects/sub_math/chapters`, {
            method: 'POST',
            headers: {
              'Content-Type': 'application/json',
              Authorization: `Bearer ${token}`,
            },
            body: chapterBody,
          })
        )
      );

      for (const res of chapterResponses) {
        assert.ok(res.status === 200 || res.status === 201, `Expected 200/201, got ${res.status}`);
      }

      // Fire 3 concurrent identical POST /topics requests with the exact same topic ID
      const topicBody = JSON.stringify({ id: 'top_idempotent_14', name: 'Idempotent Topic' });
      const topicResponses = await Promise.all(
        [1, 2, 3].map(() =>
          realFetch(`${baseUrl}/api/syllabus/plan_t14/subjects/sub_math/chapters/chap_idempotent_14/topics`, {
            method: 'POST',
            headers: {
              'Content-Type': 'application/json',
              Authorization: `Bearer ${token}`,
            },
            body: topicBody,
          })
        )
      );

      for (const res of topicResponses) {
        assert.ok(res.status === 200 || res.status === 201, `Expected 200/201, got ${res.status}`);
      }

      const srvPlan = dbService.getSyllabusPlans(userId).find((p) => p.id === 'plan_t14');
      const matchingChapters = (srvPlan?.subjects[0]?.chapters || []).filter((c) => c.id === 'chap_idempotent_14');
      assert.equal(matchingChapters.length, 1, 'Concurrent retries must produce exactly 1 chapter (zero duplicates)');
      const matchingTopics = matchingChapters[0].topics.filter((t) => t.id === 'top_idempotent_14');
      assert.equal(matchingTopics.length, 1, 'Concurrent retries must produce exactly 1 topic (zero duplicates)');
    });
  });

  it('15. Refreshing the application after sync loads completed task, new chapter, and new topic cleanly from cloud', async () => {
    await withExpressApp(async (baseUrl) => {
      const userId = `usr_sync_t15_${Date.now()}`;
      const token = makeAuthToken(userId);
      seedAuthenticatedUser(userId);

      const plan = createSamplePlan(userId, 'plan_t15', 'sub_math');
      const task = createSampleTask('task_refresh_15', 'Refresh Persistence Task');
      dbService.saveSyllabusPlan(userId, plan);
      dbService.syncTasks([task], userId);
      seedSyllabusPlanLocally(userId, plan);
      seedTasksLocally(userId, [task]);

      mockFetchHandler = forwardToExpress(baseUrl, token);

      // Perform all 3 operations and wait for clean synchronization
      storageService.toggleTaskCompletion('task_refresh_15');
      const chapter = storageService.addChapterToSubject('plan_t15', 'sub_math', { name: 'Topology' });
      assert.ok(chapter);
      const topicRes = await storageService.addTopicToChapterAsync('plan_t15', 'sub_math', chapter.id, {
        name: 'Metric Spaces',
      });
      assert.equal(topicRes.success, true);

      const synced = await offlineSyncService.triggerSync();
      assert.equal(synced, true);
      assert.equal(storageService.getTotalPendingSyncCount(), 0);

      // Simulate full browser refresh: wipe local client state & caches, re-seed auth identity, reload from server
      storageService.clearUserData();
      localStorageMock.clear();
      seedAuthenticatedUser(userId);

      const loadedCore = await storageService.loadFromServer({ force: true, timeoutMs: 5000 });
      assert.equal(loadedCore, true);
      await storageService.syncSyllabusFromServer({ force: true, timeoutMs: 5000 });

      const reloadedTask = storageService.getTasks().find((t) => t.id === 'task_refresh_15');
      assert.ok(reloadedTask, 'Task must survive refresh from server');
      assert.equal(reloadedTask?.completed, true, 'Task completion must persist across refresh');

      const reloadedPlan = storageService.getSyllabusPlans().find((p) => p.id === 'plan_t15');
      const reloadedChapter = reloadedPlan?.subjects[0]?.chapters.find((c) => c.id === chapter.id);
      assert.ok(reloadedChapter, 'Chapter must survive refresh from server');
      assert.equal(reloadedChapter?.name, 'Topology');
      assert.equal(reloadedChapter?.topics.length, 1);
      assert.equal(reloadedChapter?.topics[0].name, 'Metric Spaces');
    });
  });
});
