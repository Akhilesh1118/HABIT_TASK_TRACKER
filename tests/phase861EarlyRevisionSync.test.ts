import { describe, it, beforeEach, afterEach } from 'node:test';
import assert from 'node:assert/strict';
import http from 'node:http';
import express from 'express';
import cookieParser from 'cookie-parser';

// Mock browser globals before importing storageService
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

import { taskRouter } from '../server/routes/taskRoutes.ts';
import { syncRouter } from '../server/routes/syncRoutes.ts';
import { syllabusRouter } from '../server/routes/syllabusRoutes.ts';
import { authService } from '../server/services/authService.ts';
import { dbService, getTodayISTStr } from '../server/services/dbService.ts';
import {
  validateAndSanitizeRevisionSchedules,
  mergeRevisionScheduleProgress,
} from '../server/utils/studySyncValidation.ts';
import {
  storageService,
  formatDateKey,
  parseDateKey,
} from '../src/services/storageService.ts';
import { offlineSyncService } from '../src/services/offlineSyncService.ts';
import { getCurrentIST } from '../src/utils/timeUtils.ts';
import type { SyllabusPlan, Task, TopicRevisionSchedule } from '../src/types.ts';

function addDays(dateStr: string, offset: number): string {
  const d = parseDateKey(dateStr);
  d.setDate(d.getDate() + offset);
  return formatDateKey(d);
}

function makeAuthToken(userId: string, email = `${userId}@test.local`, name = 'Phase 8.6.1 Tester') {
  return authService.issueToken({ userId, email, name, role: 'user' });
}

function seedAuthenticatedUser(userId: string) {
  localStorageMock.setItem(
    'habits_app_user',
    JSON.stringify({ id: userId, name: 'Phase 8.6.1 Tester', email: `${userId}@example.com` })
  );
  localStorageMock.setItem(
    'habits_app_auth_user',
    JSON.stringify({ userId, name: 'Phase 8.6.1 Tester', email: `${userId}@example.com` })
  );
  localStorageMock.setItem('habits_app_auth_hint', '1');
}

function getServerSyllabusPlan(userId: string, planId: string): SyllabusPlan | undefined {
  return dbService.getSyllabusPlans(userId).find((p) => p.id === planId);
}

async function flushAsync(ms = 45): Promise<void> {
  await new Promise((r) => setTimeout(r, ms));
}

async function waitUntil(
  predicate: () => boolean,
  timeoutMs = 5000,
  label = 'async condition'
): Promise<void> {
  const deadline = Date.now() + timeoutMs;
  while (Date.now() < deadline) {
    if (predicate()) return;
    await flushAsync(25);
  }
  throw new Error(`Timed out after ${timeoutMs}ms waiting for: ${label}`);
}

async function withExpressApp(fn: (baseUrl: string) => Promise<void>): Promise<void> {
  const app = express();
  app.use(express.json({ limit: '2mb' }));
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

function createSamplePlan(userId: string, planId: string, subId = 'sub_gk', chapId = 'chap_hist', topicId = 'top_guptas'): SyllabusPlan {
  const now = new Date().toISOString();
  return {
    id: planId,
    userId,
    ownerUserId: userId,
    title: 'Phase 8.6.1 SSC CGL Plan',
    isDefault: true,
    createdAt: now,
    updatedAt: now,
    subjects: [
      {
        id: subId,
        name: 'GK',
        order: 0,
        chapters: [
          {
            id: chapId,
            name: 'Ancient History',
            order: 0,
            topics: [
              {
                id: topicId,
                name: 'Gupta Empire',
                status: 'in_progress',
                difficulty: 'medium',
                studyTimeMinutes: 0,
                revision1: { completed: false },
                revision2: { completed: false },
                revision3: { completed: false },
                createdAt: now,
                updatedAt: now,
              },
            ],
          },
        ],
      },
    ],
  };
}

describe('Phase 8.6.1 — R1 Early Completion & Revision Synchronization Regression Suite', () => {
  beforeEach(() => {
    storageService.clearUserData();
    localStorageMock.clear();
    sessionStorageMock.clear();
    dispatchedWindowEvents.length = 0;
    mockFetchHandler = null;
    Object.defineProperty(global, 'navigator', {
      value: { onLine: true },
      configurable: true,
      writable: true,
    });
    offlineSyncService.init();
    offlineSyncService.clearPendingChanges();
  });

  afterEach(() => {
    mockFetchHandler = null;
    storageService.clearUserData();
  });

  it('1. Topic completed today creates revision schedule with R1=+1d, R2=+3d, R3=+7d and pre-creates R1 task for tomorrow', () => {
    const userId = `usr_p861_t1_${Date.now()}`;
    const todayIST = getCurrentIST().dateStr;
    const plan = createSamplePlan(userId, 'plan_t1', 'sub_gk', 'chap_hist', 'top_t1');
    seedAuthenticatedUser(userId);
    mockFetchHandler = async () => new Response(JSON.stringify({ success: true }), { status: 200 });

    storageService.saveSyllabusPlan(plan);
    storageService.updateTopic('plan_t1', 'sub_gk', 'chap_hist', 'top_t1', { status: 'completed' });

    const sched = storageService.findRevisionScheduleForSyllabusTopic('top_t1');
    assert.ok(sched, 'Revision schedule must be created on topic completion');
    assert.equal(sched!.learnedDate, todayIST);
    assert.equal(sched!.steps[1].scheduledDate, addDays(todayIST, 1), 'R1 must default to +1d');
    assert.equal(sched!.steps[2].scheduledDate, addDays(todayIST, 3), 'R2 must default to +3d');
    assert.equal(sched!.steps[3].scheduledDate, addDays(todayIST, 7), 'R3 must default to +7d');

    const r1Task = storageService.getTasks().find((t) => t.revisionScheduleId === sched!.id && t.revisionStepIndex === 1);
    assert.ok(r1Task, 'R1 revision task must be created');
    assert.equal(r1Task!.scheduledDate, addDays(todayIST, 1));
    assert.equal(r1Task!.completed, false);
  });

  it('2–7. Clicking R1 early persists PUT date -> PATCH complete (200) -> POST /api/sync (200) -> PUT /api/syllabus, preserves R2/R3/learnedDate, and survives reload', async () => {
    const userId = `usr_p861_e2e_${Date.now()}`;
    const planId = `plan_p861_${Date.now()}`;
    const topicId = `top_p861_${Date.now()}`;
    const token = makeAuthToken(userId);
    const todayIST = getTodayISTStr();
    const tomorrowIST = addDays(todayIST, 1);
    const r2DateIST = addDays(todayIST, 3);
    const r3DateIST = addDays(todayIST, 7);

    const requestLog: Array<{ method: string; path: string; status: number; body?: any }> = [];

    await withExpressApp(async (baseUrl) => {
      const seededPlan = createSamplePlan(userId, planId, 'sub_gk', 'chap_hist', topicId);
      dbService.saveSyllabusPlan(userId, seededPlan);

      mockFetchHandler = async (url, init) => {
        const parsedUrl = new URL(url.startsWith('http') ? url : `${baseUrl}${url}`);
        const headers = new Headers(init?.headers || {});
        headers.set('Authorization', `Bearer ${token}`);
        const res = await realFetch(`${baseUrl}${parsedUrl.pathname}${parsedUrl.search}`, {
          ...(init || {}),
          headers,
        });
        let reqBody: any = undefined;
        try {
          if (init?.body) reqBody = JSON.parse(String(init.body));
        } catch {}
        requestLog.push({
          method: (init?.method || 'GET').toUpperCase(),
          path: parsedUrl.pathname,
          status: res.status,
          body: reqBody,
        });
        return res;
      };

      seedAuthenticatedUser(userId);
      await storageService.syncSyllabusFromServer({ force: true });

      // Complete topic today -> auto-creates schedule (R1=tomorrow, R2=+3d, R3=+7d)
      storageService.updateTopic(planId, 'sub_gk', 'chap_hist', topicId, { status: 'completed' });
      await waitUntil(
        () =>
          !storageService.hasPendingTaskMutations(userId) &&
          requestLog.some((r) => r.method === 'PUT' && r.path.includes(`/topics/${topicId}`)) &&
          requestLog.some((r) => r.method === 'POST' && r.path === '/api/sync'),
        5000,
        'initial topic completion HTTP calls'
      );

      requestLog.length = 0;

      // Click R1 early TODAY (todayIST < tomorrowIST)
      const updatedTopic = storageService.toggleTopicRevision(planId, topicId, 1);
      assert.ok(updatedTopic);
      assert.equal(updatedTopic!.revision1.completed, true);
      assert.equal(updatedTopic!.revision1.date, todayIST);

      await waitUntil(
        () =>
          !storageService.hasPendingTaskMutations(userId) &&
          requestLog.some((r) => r.method === 'POST' && r.path === '/api/sync') &&
          requestLog.some(
            (r) => r.method === 'PUT' && r.path.includes(`/api/syllabus/${planId}/`) && r.path.endsWith(`/topics/${topicId}`)
          ),
        5000,
        'R1 early completion PUT + PATCH + sync + syllabus'
      );

      // Verify PUT /api/tasks/:id ran BEFORE PATCH /api/tasks/:id/complete and both returned 200
      const revTaskId = `rev_task_rev_topic_${topicId}_step_1`;
      const putIdx = requestLog.findIndex((r) => r.method === 'PUT' && r.path === `/api/tasks/${revTaskId}`);
      const patchIdx = requestLog.findIndex((r) => r.method === 'PATCH' && r.path === `/api/tasks/${revTaskId}/complete`);
      const syncIdx = requestLog.findIndex((r) => r.method === 'POST' && r.path === '/api/sync');
      const sylPutIdx = requestLog.findIndex(
        (r) => r.method === 'PUT' && r.path.includes(`/api/syllabus/${planId}/`) && r.path.endsWith(`/topics/${topicId}`)
      );

      assert.ok(putIdx !== -1, 'PUT /api/tasks/:id must run to move future occurrence date to todayIST');
      assert.ok(patchIdx !== -1, 'PATCH /api/tasks/:id/complete must run');
      assert.ok(putIdx < patchIdx, 'PUT date update MUST precede PATCH complete');
      assert.ok(syncIdx !== -1, 'POST /api/sync must run');
      assert.ok(sylPutIdx !== -1, 'PUT /api/syllabus/... must run');
      assert.ok(patchIdx < sylPutIdx, 'PATCH complete must succeed BEFORE PUT /api/syllabus commits R1');

      assert.equal(requestLog[putIdx].status, 200, 'PUT /api/tasks/:id must return 200');
      assert.equal(requestLog[patchIdx].status, 200, 'PATCH /api/tasks/:id/complete must return 200 (not 400)');
      assert.equal(requestLog[syncIdx].status, 200, 'POST /api/sync must return 200 (not 400)');
      assert.equal(requestLog[sylPutIdx].status, 200, 'PUT /api/syllabus/... must return 200');

      // Check zero 4xx/5xx failures
      assert.equal(
        requestLog.filter((r) => r.status >= 400).length,
        0,
        `Unexpected non-2xx requests: ${JSON.stringify(requestLog.filter((r) => r.status >= 400))}`
      );

      // Check local schedule state preserves learnedDate and future R2/R3
      const localSched = storageService.findRevisionScheduleForSyllabusTopic(topicId)!;
      assert.equal(localSched.learnedDate, todayIST, 'learnedDate must remain unchanged');
      assert.equal(localSched.steps[1].scheduledDate, todayIST, 'R1 occurrence date recorded as todayIST');
      assert.equal(localSched.steps[1].originalScheduledDate, tomorrowIST, 'R1 preserves originalScheduledDate');
      assert.equal(localSched.steps[1].completed, true);
      assert.equal(localSched.steps[2].scheduledDate, r2DateIST, 'R2 date must stay untouched at +3d');
      assert.equal(localSched.steps[2].completed, false);
      assert.equal(localSched.steps[3].scheduledDate, r3DateIST, 'R3 date must stay untouched at +7d');
      assert.equal(localSched.steps[3].completed, false);

      // Simulate full logout + reload / rehydration from backend
      storageService.clearUserData();
      seedAuthenticatedUser(userId);
      const loaded = await storageService.loadFromServer({ force: true });
      const sylLoaded = await storageService.syncSyllabusFromServer({ force: true });
      assert.equal(loaded, true);
      assert.equal(sylLoaded.success, true);

      const reloadedTask = storageService.getTasks().find((t) => t.id === revTaskId)!;
      assert.ok(reloadedTask, 'Completed R1 task must survive reload');
      assert.equal(reloadedTask.completed, true);
      assert.equal(reloadedTask.status, 'completed');
      assert.equal(reloadedTask.scheduledDate, todayIST);
      assert.equal(reloadedTask.dueDate, tomorrowIST, 'Task dueDate must preserve original planned date');

      const reloadedSched = storageService.findRevisionScheduleForSyllabusTopic(topicId)!;
      assert.equal(reloadedSched.steps[1].completed, true);
      assert.equal(reloadedSched.steps[1].scheduledDate, todayIST);
      assert.equal(reloadedSched.steps[1].originalScheduledDate, tomorrowIST);
      assert.equal(reloadedSched.steps[2].scheduledDate, r2DateIST);
      assert.equal(reloadedSched.steps[2].completed, false);
      assert.equal(reloadedSched.steps[3].scheduledDate, r3DateIST);

      const reloadedTopic = storageService.findSyllabusTopicContext(topicId)!.topic;
      assert.equal(reloadedTopic.status, 'completed', 'Original topic completion must remain completed');
      assert.equal(reloadedTopic.revision1.completed, true);
      assert.equal(reloadedTopic.revision1.date, todayIST);
      assert.equal(reloadedTopic.revision2.completed, false);
      assert.equal(reloadedTopic.revision3.completed, false);
      assert.equal(reloadedTopic.nextRevisionDate, r2DateIST);

      dbService.deleteSyllabusPlan(userId, planId);
    });
  });

  it('8. Repeated sync and retry do not create duplicate revision tasks or duplicate TaskCompletion records', async () => {
    const userId = `usr_p861_dup_${Date.now()}`;
    const planId = `plan_dup_${Date.now()}`;
    const topicId = `top_dup_${Date.now()}`;
    const token = makeAuthToken(userId);
    const todayIST = getTodayISTStr();

    await withExpressApp(async (baseUrl) => {
      dbService.saveSyllabusPlan(userId, createSamplePlan(userId, planId, 'sub_gk', 'chap_hist', topicId));

      mockFetchHandler = async (url, init) => {
        const parsedUrl = new URL(url.startsWith('http') ? url : `${baseUrl}${url}`);
        const headers = new Headers(init?.headers || {});
        headers.set('Authorization', `Bearer ${token}`);
        return realFetch(`${baseUrl}${parsedUrl.pathname}${parsedUrl.search}`, {
          ...(init || {}),
          headers,
        });
      };

      seedAuthenticatedUser(userId);
      await storageService.syncSyllabusFromServer({ force: true });
      storageService.updateTopic(planId, 'sub_gk', 'chap_hist', topicId, { status: 'completed' });
      await waitUntil(() => !storageService.hasPendingTaskMutations(userId), 5000, 'topic completion tasks flush');

      storageService.toggleTopicRevision(planId, topicId, 1);
      await waitUntil(() => !storageService.hasPendingTaskMutations(userId), 5000, 'R1 toggle tasks flush');

      // Run multiple syncs & revision task generators
      await storageService.flushSyncToServer();
      await storageService.flushSyncToServer();
      storageService.syncRevisionTasksForDate(todayIST, { persist: true });
      storageService.syncRevisionTasksForDate(addDays(todayIST, 1), { persist: true });
      await waitUntil(() => !storageService.hasPendingTaskMutations(userId), 5000, 'post-sync revision tasks flush');

      const revTaskId = `rev_task_rev_topic_${topicId}_step_1`;
      const matchingTasks = storageService.getTasks().filter((t) => t.id === revTaskId);
      assert.equal(matchingTasks.length, 1, 'Must never create duplicate R1 tasks');

      const matchingComps = storageService.getTaskCompletions().filter((c) => c.taskId === revTaskId && c.date === todayIST);
      assert.equal(matchingComps.length, 1, 'Must never create duplicate TaskCompletion records');

      const serverTasks = dbService.getTasks(userId).filter((t) => t.id === revTaskId);
      assert.equal(serverTasks.length, 1, 'Server must contain exactly 1 R1 task');

      dbService.deleteSyllabusPlan(userId, planId);
    });
  });

  it('9. Offline / 503 failure queues task & syllabus mutations in FIFO order without split-brain and replays cleanly when online', async () => {
    const userId = `usr_p861_offline_${Date.now()}`;
    const planId = `plan_off_${Date.now()}`;
    const topicId = `top_off_${Date.now()}`;
    const token = makeAuthToken(userId);
    const todayIST = getTodayISTStr();

    await withExpressApp(async (baseUrl) => {
      dbService.saveSyllabusPlan(userId, createSamplePlan(userId, planId, 'sub_gk', 'chap_hist', topicId));

      let failWith503 = false;
      const deliveredWhile503: Array<{ method: string; path: string }> = [];
      const deliveredOnReplay: Array<{ method: string; path: string; status?: number }> = [];
      let recordingReplay = false;

      mockFetchHandler = async (url, init) => {
        const parsedUrl = new URL(url.startsWith('http') ? url : `${baseUrl}${url}`);
        const method = (init?.method || 'GET').toUpperCase();
        if (failWith503) {
          deliveredWhile503.push({ method, path: parsedUrl.pathname });
          return new Response(
            JSON.stringify({ success: false, code: 'DATABASE_UNAVAILABLE', retryable: true, error: 'DB down' }),
            { status: 503, headers: { 'Content-Type': 'application/json' } }
          );
        }
        const headers = new Headers(init?.headers || {});
        headers.set('Authorization', `Bearer ${token}`);
        const res = await realFetch(`${baseUrl}${parsedUrl.pathname}${parsedUrl.search}`, {
          ...(init || {}),
          headers,
        });
        if (recordingReplay) {
          deliveredOnReplay.push({ method, path: parsedUrl.pathname, status: res.status });
        }
        return res;
      };

      seedAuthenticatedUser(userId);
      await storageService.syncSyllabusFromServer({ force: true });
      storageService.updateTopic(planId, 'sub_gk', 'chap_hist', topicId, { status: 'completed' });
      await waitUntil(() => !storageService.hasPendingTaskMutations(userId), 5000, 'initial topic tasks flush');

      // Simulate 503 outage when clicking R1 early
      failWith503 = true;
      storageService.toggleTopicRevision(planId, topicId, 1);
      await waitUntil(
        () => storageService.hasPendingSyllabusMutations(userId),
        5000,
        'syllabus mutation queued behind 503 task outbox'
      );

      // Must NOT have attempted PUT /api/syllabus while task ops failed 503!
      assert.equal(
        deliveredWhile503.some((r) => r.method === 'PUT' && r.path.includes('/api/syllabus/')),
        false,
        'PUT /api/syllabus must NOT fire while task outbox failed with 503 (prevents split-brain)'
      );
      assert.equal(storageService.hasPendingTaskMutations(userId), true, 'Task mutations must remain queued');
      assert.equal(storageService.hasPendingSyllabusMutations(userId), true, 'Syllabus mutation must be queued behind tasks');

      const revTaskId = `rev_task_rev_topic_${topicId}_step_1`;
      const pendingOps = storageService.getPendingTaskMutations(userId);
      const putPos = pendingOps.findIndex((o) => o.opKey === `task:update:${revTaskId}`);
      const patchPos = pendingOps.findIndex((o) => o.opKey === `task:complete:${revTaskId}:${todayIST}`);
      assert.ok(putPos !== -1 && patchPos !== -1 && putPos < patchPos, 'Outbox must keep PUT strictly before PATCH');

      // Server syllabus must NOT show R1 completed yet (zero split-brain!)
      const serverPlanDuringOutage = getServerSyllabusPlan(userId, planId)!;
      assert.equal(
        serverPlanDuringOutage.subjects[0].chapters[0].topics[0].revision1.completed,
        false,
        'Server syllabus must NOT mark R1 complete during task failure'
      );

      // While task queue still fails 503, flushPendingSyllabusMutations MUST stay blocked
      const blockedFlush = await storageService.flushPendingSyllabusMutations();
      assert.equal(blockedFlush, false, 'Syllabus flush must stay gated behind pending task mutations');

      // Recover connectivity and replay via offlineSyncService.triggerSync()
      failWith503 = false;
      recordingReplay = true;
      const replayed = await offlineSyncService.triggerSync();
      assert.equal(replayed, true, `Replay on reconnect must succeed completely. Calls=${JSON.stringify(deliveredOnReplay)}`);

      const rPut = deliveredOnReplay.findIndex((r) => r.method === 'PUT' && r.path === `/api/tasks/${revTaskId}`);
      const rPatch = deliveredOnReplay.findIndex((r) => r.method === 'PATCH' && r.path === `/api/tasks/${revTaskId}/complete`);
      const rSyl = deliveredOnReplay.findIndex((r) => r.method === 'PUT' && r.path.includes(`/api/syllabus/${planId}/`));
      assert.ok(rPut !== -1 && rPatch !== -1 && rSyl !== -1, 'All queued ops must replay');
      assert.ok(rPut < rPatch && rPatch < rSyl, 'Replay FIFO must execute PUT task -> PATCH complete -> PUT syllabus');

      assert.equal(storageService.hasPendingTaskMutations(userId), false);
      assert.equal(storageService.hasPendingSyllabusMutations(userId), false);

      const serverPlanAfterReplay = getServerSyllabusPlan(userId, planId)!;
      assert.equal(serverPlanAfterReplay.subjects[0].chapters[0].topics[0].revision1.completed, true);

      dbService.deleteSyllabusPlan(userId, planId);
    });
  });

  it('10. Permanent 400 task rejection prevents syllabus split-brain and rolls back local R1 state cleanly', async () => {
    const userId = `usr_p861_perm_${Date.now()}`;
    const planId = `plan_perm_${Date.now()}`;
    const topicId = `top_perm_${Date.now()}`;
    const token = makeAuthToken(userId);

    await withExpressApp(async (baseUrl) => {
      dbService.saveSyllabusPlan(userId, createSamplePlan(userId, planId, 'sub_gk', 'chap_hist', topicId));
      const syllabusPutCalls: string[] = [];

      mockFetchHandler = async (url, init) => {
        const parsedUrl = new URL(url.startsWith('http') ? url : `${baseUrl}${url}`);
        const method = (init?.method || 'GET').toUpperCase();
        if (method === 'PATCH' && parsedUrl.pathname.endsWith('/complete') && parsedUrl.pathname.includes('rev_task_')) {
          return new Response(
            JSON.stringify({ success: false, error: 'Simulated permanent task rejection' }),
            { status: 400, headers: { 'Content-Type': 'application/json' } }
          );
        }
        if (method === 'PUT' && parsedUrl.pathname.includes(`/topics/${topicId}`)) {
          const b = init?.body ? JSON.parse(String(init.body)) : {};
          if (b.revision1?.completed) {
            syllabusPutCalls.push(parsedUrl.pathname);
          }
        }
        const headers = new Headers(init?.headers || {});
        headers.set('Authorization', `Bearer ${token}`);
        return realFetch(`${baseUrl}${parsedUrl.pathname}${parsedUrl.search}`, {
          ...(init || {}),
          headers,
        });
      };

      seedAuthenticatedUser(userId);
      await storageService.syncSyllabusFromServer({ force: true });
      storageService.updateTopic(planId, 'sub_gk', 'chap_hist', topicId, { status: 'completed' });
      await waitUntil(() => !storageService.hasPendingTaskMutations(userId), 5000, 'initial topic tasks flush');

      storageService.toggleTopicRevision(planId, topicId, 1);
      await waitUntil(
        () => dispatchedWindowEvents.some((e) => e.type === 'habits:syllabus_mutation_error'),
        5000,
        'permanent 400 rollback error event'
      );

      // Syllabus R1 PUT must NOT have executed, and local R1 must be rolled back!
      assert.equal(syllabusPutCalls.length, 0, 'Syllabus R1 must NOT persist when task mutation fails permanently');
      const localTopicAfterRollback = storageService.findSyllabusTopicContext(topicId)!.topic;
      assert.equal(localTopicAfterRollback.revision1.completed, false, 'Local R1 must roll back on permanent failure');

      const sylErrEvt = dispatchedWindowEvents.find((e) => e.type === 'habits:syllabus_mutation_error');
      assert.ok(sylErrEvt, 'Must emit syllabus error event after rollback');
      assert.equal(sylErrEvt!.detail.rolledBack, true);

      const serverPlan = getServerSyllabusPlan(userId, planId)!;
      assert.equal(serverPlan.subjects[0].chapters[0].topics[0].revision1.completed, false);

      dbService.deleteSyllabusPlan(userId, planId);
    });
  });

  it('11. Unmarking early-completed R1 (via toggleTopicRevision AND unmarkRevisionStepComplete) restores planned date & pending state cleanly across reload', async () => {
    const userId = `usr_p861_unmark_${Date.now()}`;
    const planId = `plan_unmark_${Date.now()}`;
    const topicId = `top_unmark_${Date.now()}`;
    const token = makeAuthToken(userId);
    const todayIST = getTodayISTStr();
    const tomorrowIST = addDays(todayIST, 1);
    const requestLog: Array<{ method: string; path: string; status: number }> = [];

    await withExpressApp(async (baseUrl) => {
      dbService.saveSyllabusPlan(userId, createSamplePlan(userId, planId, 'sub_gk', 'chap_hist', topicId));

      mockFetchHandler = async (url, init) => {
        const parsedUrl = new URL(url.startsWith('http') ? url : `${baseUrl}${url}`);
        const headers = new Headers(init?.headers || {});
        headers.set('Authorization', `Bearer ${token}`);
        const res = await realFetch(`${baseUrl}${parsedUrl.pathname}${parsedUrl.search}`, {
          ...(init || {}),
          headers,
        });
        requestLog.push({
          method: (init?.method || 'GET').toUpperCase(),
          path: parsedUrl.pathname,
          status: res.status,
        });
        return res;
      };

      seedAuthenticatedUser(userId);
      await storageService.syncSyllabusFromServer({ force: true });
      storageService.updateTopic(planId, 'sub_gk', 'chap_hist', topicId, { status: 'completed' });
      await waitUntil(
        () =>
          !storageService.hasPendingTaskMutations(userId) &&
          requestLog.some((r) => r.method === 'PUT' && r.path.includes(`/topics/${topicId}`)) &&
          requestLog.some((r) => r.method === 'POST' && r.path === '/api/sync'),
        5000,
        'initial topic completion HTTP calls'
      );

      // Early complete R1
      requestLog.length = 0;
      storageService.toggleTopicRevision(planId, topicId, 1);
      await waitUntil(
        () =>
          !storageService.hasPendingTaskMutations(userId) &&
          requestLog.some((r) => r.method === 'POST' && r.path === '/api/sync') &&
          requestLog.some((r) => r.method === 'PUT' && r.path.includes(`/topics/${topicId}`)),
        5000,
        'early R1 completion sync'
      );

      // Now UNMARK R1 via toggleTopicRevision
      requestLog.length = 0;
      const afterUnmark = storageService.toggleTopicRevision(planId, topicId, 1)!;
      assert.equal(afterUnmark.revision1.completed, false);
      assert.equal(afterUnmark.nextRevisionDate, tomorrowIST);
      assert.equal(afterUnmark.status, 'completed', 'Unmarking R1 must keep original topic completed');

      const revTaskId = `rev_task_rev_topic_${topicId}_step_1`;
      await waitUntil(
        () =>
          !storageService.hasPendingTaskMutations(userId) &&
          requestLog.some((r) => r.method === 'PATCH' && r.path === `/api/tasks/${revTaskId}/complete`) &&
          requestLog.some((r) => r.method === 'PUT' && r.path === `/api/tasks/${revTaskId}`) &&
          requestLog.some((r) => r.method === 'POST' && r.path === '/api/sync') &&
          requestLog.some((r) => r.method === 'PUT' && r.path.includes(`/topics/${topicId}`)),
        5000,
        'unmark R1 PATCH -> PUT -> sync -> syllabus'
      );

      const patchUnIdx = requestLog.findIndex((r) => r.method === 'PATCH' && r.path === `/api/tasks/${revTaskId}/complete`);
      const putRestoreIdx = requestLog.findIndex((r) => r.method === 'PUT' && r.path === `/api/tasks/${revTaskId}`);
      const syncIdx = requestLog.findIndex((r) => r.method === 'POST' && r.path === '/api/sync');
      assert.ok(patchUnIdx !== -1 && putRestoreIdx !== -1 && syncIdx !== -1);
      assert.ok(patchUnIdx < putRestoreIdx, 'Unmark must run PATCH /complete(false) BEFORE PUT restore date');
      assert.equal(requestLog[patchUnIdx].status, 200);
      assert.equal(requestLog[putRestoreIdx].status, 200);
      assert.equal(requestLog[syncIdx].status, 200);

      // Simulate reload -> must stay unchecked & restored to tomorrowIST
      storageService.clearUserData();
      seedAuthenticatedUser(userId);
      await storageService.loadFromServer({ force: true });
      await storageService.syncSyllabusFromServer({ force: true });

      const reloadedTask = storageService.getTasks().find((t) => t.id === revTaskId)!;
      assert.equal(reloadedTask.completed, false);
      assert.equal(reloadedTask.status, 'pending');
      assert.equal(reloadedTask.completedAt, null);
      assert.equal(reloadedTask.scheduledDate, tomorrowIST, 'Unmarked task scheduledDate must restore to tomorrowIST');

      const reloadedSched = storageService.findRevisionScheduleForSyllabusTopic(topicId)!;
      assert.equal(reloadedSched.steps[1].completed, false);
      assert.equal(reloadedSched.steps[1].scheduledDate, tomorrowIST);

      // Also verify unmarkRevisionStepComplete directly after markRevisionStepComplete
      requestLog.length = 0;
      storageService.markRevisionStepComplete(reloadedSched.id, 1);
      await waitUntil(
        () =>
          !storageService.hasPendingTaskMutations(userId) &&
          requestLog.some((r) => r.method === 'PUT' && r.path.includes(`/topics/${topicId}`)),
        5000,
        'markRevisionStepComplete flush'
      );
      requestLog.length = 0;
      storageService.unmarkRevisionStepComplete(reloadedSched.id, 1);
      await waitUntil(
        () =>
          !storageService.hasPendingTaskMutations(userId) &&
          requestLog.some((r) => r.method === 'PUT' && r.path.includes(`/topics/${topicId}`)),
        5000,
        'unmarkRevisionStepComplete flush'
      );

      const finalSched = storageService.findRevisionScheduleForSyllabusTopic(topicId)!;
      assert.equal(finalSched.steps[1].completed, false);
      assert.equal(finalSched.steps[1].scheduledDate, tomorrowIST);
      const finalTopic = storageService.findSyllabusTopicContext(topicId)!.topic;
      assert.equal(finalTopic.revision1.completed, false);

      dbService.deleteSyllabusPlan(userId, planId);
    });
  });

  it('12. Backend future-task protection remains strictly intact (HTTP 400 on direct un-adjusted future PATCH & POST /api/sync)', async () => {
    const userId = `usr_p861_guard_${Date.now()}`;
    const token = makeAuthToken(userId);
    const todayIST = getTodayISTStr();
    const tomorrowIST = addDays(todayIST, 1);
    const futureTaskId = `task_future_guard_${Date.now()}`;

    await withExpressApp(async (baseUrl) => {
      // Create a normal future task scheduled tomorrow
      const createRes = await realFetch(`${baseUrl}/api/tasks`, {
        method: 'POST',
        headers: { Authorization: `Bearer ${token}`, 'Content-Type': 'application/json' },
        body: JSON.stringify({
          id: futureTaskId,
          title: 'Normal Future Task',
          category: 'Study',
          date: tomorrowIST,
          scheduledDate: tomorrowIST,
          completed: false,
          status: 'pending',
          completedAt: null,
        }),
      });
      assert.equal(createRes.status, 201);

      // Direct PATCH complete without moving scheduledDate must STILL be rejected with HTTP 400
      const patchRes = await realFetch(`${baseUrl}/api/tasks/${futureTaskId}/complete`, {
        method: 'PATCH',
        headers: { Authorization: `Bearer ${token}`, 'Content-Type': 'application/json' },
        body: JSON.stringify({ completed: true, date: todayIST, completedAt: new Date().toISOString() }),
      });
      assert.equal(patchRes.status, 400);
      const patchJson = await patchRes.json();
      assert.match(patchJson.error, /future task/i);

      // POST /api/sync with future scheduledDate + completed:true must STILL be rejected with HTTP 400
      const syncRes = await realFetch(`${baseUrl}/api/sync`, {
        method: 'POST',
        headers: { Authorization: `Bearer ${token}`, 'Content-Type': 'application/json' },
        body: JSON.stringify({
          tasks: [
            {
              id: futureTaskId,
              userId,
              title: 'Normal Future Task',
              category: 'Study',
              date: tomorrowIST,
              scheduledDate: tomorrowIST,
              completed: true,
              status: 'completed',
              completedAt: new Date().toISOString(),
            },
          ],
          habits: [],
          habitCompletions: [],
          taskCompletions: [],
        }),
      });
      assert.equal(syncRes.status, 400);
    });
  });

  it('13. SpacedRevisionModal (markRevisionStepComplete) on early R2/R3 materializes missing task at todayIST, falls back 404->POST, and persists consistently', async () => {
    const userId = `usr_p861_modal_${Date.now()}`;
    const planId = `plan_modal_${Date.now()}`;
    const topicId = `top_modal_${Date.now()}`;
    const token = makeAuthToken(userId);
    const todayIST = getTodayISTStr();
    const r2PlannedDate = addDays(todayIST, 3);
    const calls: Array<{ method: string; path: string; status: number }> = [];

    await withExpressApp(async (baseUrl) => {
      dbService.saveSyllabusPlan(userId, createSamplePlan(userId, planId, 'sub_gk', 'chap_hist', topicId));

      mockFetchHandler = async (url, init) => {
        const parsedUrl = new URL(url.startsWith('http') ? url : `${baseUrl}${url}`);
        const headers = new Headers(init?.headers || {});
        headers.set('Authorization', `Bearer ${token}`);
        const res = await realFetch(`${baseUrl}${parsedUrl.pathname}${parsedUrl.search}`, {
          ...(init || {}),
          headers,
        });
        calls.push({
          method: (init?.method || 'GET').toUpperCase(),
          path: parsedUrl.pathname,
          status: res.status,
        });
        return res;
      };

      seedAuthenticatedUser(userId);
      await storageService.syncSyllabusFromServer({ force: true });
      storageService.updateTopic(planId, 'sub_gk', 'chap_hist', topicId, { status: 'completed' });
      await waitUntil(
        () =>
          !storageService.hasPendingTaskMutations(userId) &&
          calls.some((c) => c.method === 'PUT' && c.path.includes(`/topics/${topicId}`)),
        5000,
        'initial topic completion HTTP calls'
      );

      const sched = storageService.findRevisionScheduleForSyllabusTopic(topicId)!;
      // R2 (stepIndex 2) has NOT been materialized yet in local tasks or server
      const r2TaskId = `rev_task_${sched.id}_step_2`;
      assert.equal(storageService.getTasks().some((t) => t.id === r2TaskId), false);

      calls.length = 0;
      const res = storageService.markRevisionStepComplete(sched.id, 2, {
        notes: 'Early R2 via modal',
        questionsAttempted: 20,
        questionsCorrect: 18,
        accuracy: 90,
      });
      assert.equal(res.schedule?.steps[2].completed, true);
      assert.equal(res.schedule?.steps[2].scheduledDate, todayIST);
      assert.equal(res.schedule?.steps[2].originalScheduledDate, r2PlannedDate);

      await waitUntil(
        () =>
          !storageService.hasPendingTaskMutations(userId) &&
          calls.some((c) => c.method === 'POST' && c.path === '/api/sync') &&
          calls.some((c) => c.method === 'PUT' && c.path.includes(`/topics/${topicId}`)),
        5000,
        'early R2 modal PUT->POST->PATCH->sync->syllabus'
      );

      // PUT /api/tasks/r2TaskId hit 404 -> fallback POST /api/tasks returned 201 -> PATCH /complete returned 200 -> sync returned 200 -> syllabus returned 200
      assert.equal(calls.some((c) => c.method === 'POST' && c.path === '/api/tasks' && c.status === 201), true);
      assert.equal(
        calls.some((c) => c.method === 'PATCH' && c.path === `/api/tasks/${r2TaskId}/complete` && c.status === 200),
        true
      );
      assert.equal(calls.some((c) => c.method === 'POST' && c.path === '/api/sync' && c.status === 200), true);

      const topicAfter = storageService.findSyllabusTopicContext(topicId)!.topic;
      assert.equal(topicAfter.revision2.completed, true);
      assert.equal(topicAfter.revision2.date, todayIST);

      dbService.deleteSyllabusPlan(userId, planId);
    });
  });

  it('14. User ownership & isolation: early R1 completion by User A cannot leak into or mutate User B data', async () => {
    const userA = `usr_p861_isoA_${Date.now()}`;
    const userB = `usr_p861_isoB_${Date.now()}`;
    const tokenA = makeAuthToken(userA);
    const tokenB = makeAuthToken(userB);
    const planA = createSamplePlan(userA, `plan_isoA_${Date.now()}`, 'sub_a', 'chap_a', 'top_a');
    const planB = createSamplePlan(userB, `plan_isoB_${Date.now()}`, 'sub_b', 'chap_b', 'top_b');

    await withExpressApp(async (baseUrl) => {
      dbService.saveSyllabusPlan(userA, planA);
      dbService.saveSyllabusPlan(userB, planB);

      let activeToken = tokenA;
      mockFetchHandler = async (url, init) => {
        const parsedUrl = new URL(url.startsWith('http') ? url : `${baseUrl}${url}`);
        const headers = new Headers(init?.headers || {});
        headers.set('Authorization', `Bearer ${activeToken}`);
        return realFetch(`${baseUrl}${parsedUrl.pathname}${parsedUrl.search}`, {
          ...(init || {}),
          headers,
        });
      };

      seedAuthenticatedUser(userA);
      await storageService.syncSyllabusFromServer({ force: true });
      storageService.updateTopic(planA.id, 'sub_a', 'chap_a', 'top_a', { status: 'completed' });
      await waitUntil(() => !storageService.hasPendingTaskMutations(userA), 5000, 'userA topic flush');
      storageService.toggleTopicRevision(planA.id, 'top_a', 1);
      await waitUntil(() => !storageService.hasPendingTaskMutations(userA), 5000, 'userA R1 toggle flush');

      // Cross-user PUT attempt with User A's token against User B's task/plan must be rejected
      const crossPlanRes = await realFetch(
        `${baseUrl}/api/syllabus/${planB.id}/subjects/sub_b/chapters/chap_b/topics/top_b`,
        {
          method: 'PUT',
          headers: { Authorization: `Bearer ${tokenA}`, 'Content-Type': 'application/json' },
          body: JSON.stringify({ revision1: { completed: true, date: getTodayISTStr() } }),
        }
      );
      assert.ok(crossPlanRes.status === 403 || crossPlanRes.status === 404);

      // Switch to User B and verify User B has untouched data
      activeToken = tokenB;
      storageService.clearUserData();
      seedAuthenticatedUser(userB);
      await storageService.loadFromServer({ force: true });
      await storageService.syncSyllabusFromServer({ force: true });

      assert.equal(storageService.getTasks().length, 0);
      const bPlan = storageService.getSyllabusPlans().find((p) => p.id === planB.id)!;
      assert.equal(bPlan.subjects[0].chapters[0].topics[0].revision1.completed, false);

      dbService.deleteSyllabusPlan(userA, planA.id);
      dbService.deleteSyllabusPlan(userB, planB.id);
    });
  });

  it('15. Server studySyncValidation preserves originalScheduledDate and allows explicit same-day uncheck while blocking stale offline resurrects', () => {
    const todayIST = '2026-12-08';
    const tomorrowIST = '2026-12-09';
    const userId = 'usr_p861_val';

    const validated = validateAndSanitizeRevisionSchedules(
      [
        {
          id: 'rev_topic_t1',
          userId,
          subject: 'GK',
          topic: 'Gupta Empire',
          learnedDate: todayIST,
          customIntervals: [0, 1, 3, 7, 14, 30],
          steps: [
            { stepIndex: 0, dayOffset: 0, label: 'Day 0', scheduledDate: todayIST, completed: true, completedAt: '2026-12-08T09:00:00.000Z' },
            {
              stepIndex: 1,
              dayOffset: 1,
              label: 'Day 1',
              scheduledDate: todayIST,
              originalScheduledDate: tomorrowIST,
              completed: true,
              completedAt: '2026-12-08T10:00:00.000Z',
              taskId: 'rev_task_rev_topic_t1_step_1',
            },
          ],
          status: 'active',
          updatedAt: '2026-12-08T10:00:00.000Z',
        },
      ],
      userId
    );

    assert.equal(validated.valid, true);
    assert.equal(validated.items[0].steps[1].scheduledDate, todayIST);
    assert.equal(validated.items[0].steps[1].originalScheduledDate, tomorrowIST);

    const existing = validated.items[0];
    // Stale offline sync (older updatedAt) must NOT uncheck completed R1
    const staleIncoming: TopicRevisionSchedule = {
      ...existing,
      updatedAt: '2026-12-08T08:00:00.000Z',
      steps: [
        existing.steps[0],
        { ...existing.steps[1], scheduledDate: tomorrowIST, completed: false, completedAt: undefined },
      ],
    };
    const mergedStale = mergeRevisionScheduleProgress(existing, staleIncoming, todayIST, { isExplicitSameId: true });
    assert.equal(mergedStale.steps[1].completed, true);
    assert.equal(mergedStale.steps[1].scheduledDate, todayIST);

    // Newer explicit today uncheck MUST unmark R1 and restore tomorrowIST
    const newerUncheck: TopicRevisionSchedule = {
      ...existing,
      updatedAt: '2026-12-08T11:00:00.000Z',
      steps: [
        existing.steps[0],
        {
          stepIndex: 1,
          dayOffset: 1,
          label: 'Day 1',
          scheduledDate: tomorrowIST,
          completed: false,
          taskId: 'rev_task_rev_topic_t1_step_1',
        },
      ],
    };
    const mergedUncheck = mergeRevisionScheduleProgress(existing, newerUncheck, todayIST, { isExplicitSameId: true });
    assert.equal(mergedUncheck.steps[1].completed, false);
    assert.equal(mergedUncheck.steps[1].scheduledDate, tomorrowIST);
    assert.equal(mergedUncheck.steps[1].originalScheduledDate, undefined);
  });
});
