import { describe, it, beforeEach, afterEach } from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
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

import mongoose from 'mongoose';
import {
  normalizeNullableCompletionTimestamp,
  validateTaskCompletionSync,
} from '../server/utils/dateValidation.ts';
import { TaskModel } from '../server/models/HabitData.ts';
import { taskRouter } from '../server/routes/taskRoutes.ts';
import { syncRouter } from '../server/routes/syncRoutes.ts';
import { syllabusRouter } from '../server/routes/syllabusRoutes.ts';
import { authService } from '../server/services/authService.ts';
import { getTodayISTStr } from '../server/services/dbService.ts';
import {
  storageService,
  formatDateKey,
  parseDateKey,
  type TaskMutationErrorInfo,
} from '../src/services/storageService.ts';
import { offlineSyncService } from '../src/services/offlineSyncService.ts';
import { getCurrentIST } from '../src/utils/timeUtils.ts';
import type { SyllabusPlan, Task, TopicRevisionSchedule } from '../src/types.ts';

function addDays(dateStr: string, offset: number): string {
  const d = parseDateKey(dateStr);
  d.setDate(d.getDate() + offset);
  return formatDateKey(d);
}

function makeAuthToken(userId: string, email = `${userId}@test.local`, name = 'Phase 8.5.3 Tester') {
  return authService.issueToken({ userId, email, name, role: 'user' });
}

function seedAuthenticatedUser(userId = 'usr_p853_alpha') {
  localStorageMock.setItem(
    'habits_app_user',
    JSON.stringify({ id: userId, name: 'Phase 8.5.3 Tester', email: `${userId}@example.com` })
  );
  localStorageMock.setItem(
    'habits_app_auth_user',
    JSON.stringify({ userId, name: 'Phase 8.5.3 Tester', email: `${userId}@example.com` })
  );
  localStorageMock.setItem('habits_app_auth_hint', '1');
}

async function flushAsync(ms = 25): Promise<void> {
  await new Promise((r) => setTimeout(r, ms));
}

async function withExpressApp(fn: (baseUrl: string) => Promise<void>): Promise<void> {
  const app = express();
  app.use(express.json());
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

function buildAuthHeaders(init: any, token: string): Headers {
  const h = new Headers(init?.headers || {});
  h.set('Authorization', `Bearer ${token}`);
  return h;
}

describe('Phase 8.5.3 — Task Persistence Correction Regression Suite', () => {
  beforeEach(() => {
    storageService.clearUserData();
    localStorageMock.clear();
    sessionStorageMock.clear();
    dispatchedWindowEvents.length = 0;
    mockFetchHandler = null;
    (global as any).navigator.onLine = true;
    offlineSyncService.clearPendingChanges();
    storageService.notifySyncStatus('synced');
    seedAuthenticatedUser('usr_p853_alpha');
  });

  afterEach(() => {
    storageService.clearUserData();
    mockFetchHandler = null;
    (global as any).navigator.onLine = true;
  });

  it('1. validateTaskCompletionSync accepts a brand-new incomplete task with completedAt: null', () => {
    const today = getCurrentIST().dateStr;
    const valid = validateTaskCompletionSync(
      [
        {
          id: 'task_new_null',
          date: today,
          scheduledDate: today,
          completed: false,
          status: 'pending',
          completedAt: null,
        },
      ],
      [],
      today
    );
    assert.equal(valid, true);
    assert.equal(normalizeNullableCompletionTimestamp(null), null);
    assert.equal(normalizeNullableCompletionTimestamp(undefined), null);
    assert.equal(normalizeNullableCompletionTimestamp('  '), null);
  });

  it('2. validateTaskCompletionSync accepts a brand-new incomplete task with completedAt: undefined', () => {
    const today = getCurrentIST().dateStr;
    const valid = validateTaskCompletionSync(
      [
        {
          id: 'task_new_undef',
          date: today,
          scheduledDate: today,
          completed: false,
          status: 'pending',
          completedAt: undefined,
        },
      ],
      [],
      today
    );
    assert.equal(valid, true);
  });

  it('3. validateTaskCompletionSync accepts a brand-new incomplete task scheduled today', () => {
    const today = getCurrentIST().dateStr;
    const valid = validateTaskCompletionSync(
      [
        {
          id: 'task_today_pending',
          date: today,
          scheduledDate: today,
          completed: false,
          status: 'pending',
          completedAt: null,
        },
      ],
      [],
      today
    );
    assert.equal(valid, true);
  });

  it('4. validateTaskCompletionSync accepts a brand-new incomplete future-dated task', () => {
    const today = getCurrentIST().dateStr;
    const nextWeek = addDays(today, 7);
    const valid = validateTaskCompletionSync(
      [
        {
          id: 'task_future_pending',
          date: nextWeek,
          scheduledDate: nextWeek,
          completed: false,
          status: 'pending',
          completedAt: null,
        },
      ],
      [],
      today
    );
    assert.equal(valid, true);

    // Reject impossible date even for new incomplete task
    const invalidDate = validateTaskCompletionSync(
      [
        {
          id: 'task_invalid_date',
          date: '2026-02-30',
          scheduledDate: '2026-02-30',
          completed: false,
          status: 'pending',
          completedAt: null,
        },
      ],
      [],
      today
    );
    assert.equal(invalidDate, false);
  });

  it('5. validateTaskCompletionSync rejects a brand-new completed task outside allowed date', () => {
    const today = getCurrentIST().dateStr;
    const yesterday = addDays(today, -1);
    const tomorrow = addDays(today, 1);

    // Yesterday task created completed with backdated completedAt -> rejected
    assert.equal(
      validateTaskCompletionSync(
        [
          {
            id: 'task_past_completed',
            date: yesterday,
            scheduledDate: yesterday,
            completed: true,
            status: 'completed',
            completedAt: `${yesterday}T10:00:00.000Z`,
          },
        ],
        [],
        today
      ),
      false
    );

    // Yesterday task created completed without explicit today IST completedAt -> rejected
    assert.equal(
      validateTaskCompletionSync(
        [
          {
            id: 'task_past_no_ts',
            date: yesterday,
            scheduledDate: yesterday,
            completed: true,
            status: 'completed',
            completedAt: null,
          },
        ],
        [],
        today
      ),
      false
    );

    // Future task created completed early -> rejected
    assert.equal(
      validateTaskCompletionSync(
        [
          {
            id: 'task_future_completed',
            date: tomorrow,
            scheduledDate: tomorrow,
            completed: true,
            status: 'completed',
            completedAt: new Date().toISOString(),
          },
        ],
        [],
        today
      ),
      false
    );
  });

  it('6. Existing historical completed task cannot be downgraded or tampered with by stale sync', () => {
    const today = getCurrentIST().dateStr;
    const yesterday = addDays(today, -1);
    const historicalTask = {
      id: 'task_hist_done',
      date: yesterday,
      scheduledDate: yesterday,
      completed: true,
      status: 'completed',
      completedAt: `${yesterday}T09:00:00.000Z`,
    };

    // Attempt to downgrade yesterday's completed task back to pending -> rejected
    assert.equal(
      validateTaskCompletionSync(
        [
          {
            id: 'task_hist_done',
            date: yesterday,
            scheduledDate: yesterday,
            completed: false,
            status: 'pending',
            completedAt: null,
          },
        ],
        [historicalTask],
        today
      ),
      false
    );

    // Attempt to clear or fabricate completedAt on yesterday's completed task -> rejected
    assert.equal(
      validateTaskCompletionSync(
        [
          {
            ...historicalTask,
            completedAt: null,
          },
        ],
        [historicalTask],
        today
      ),
      false
    );
    assert.equal(
      validateTaskCompletionSync(
        [
          {
            ...historicalTask,
            completedAt: new Date().toISOString(),
          },
        ],
        [historicalTask],
        today
      ),
      false
    );
  });

  it('7. Task creation via storageService.saveTask immediately creates a durable task outbox entry and calls POST /api/tasks', async () => {
    const today = getCurrentIST().dateStr;
    const requests: Array<{ url: string; method: string; body: any }> = [];
    let releasePost!: () => void;

    mockFetchHandler = async (url, init) => {
      const method = init?.method || 'GET';
      const parsedBody = init?.body ? JSON.parse(init.body) : null;
      requests.push({ url, method, body: parsedBody });
      if (url === '/api/tasks' && method === 'POST') {
        await new Promise<void>((resolve) => {
          releasePost = resolve;
        });
        return { ok: true, status: 201, clone() { return this; }, json: async () => ({ success: true, task: parsedBody }) };
      }
      return { ok: true, status: 200, clone() { return this; }, json: async () => ({ success: true }) };
    };

    const created = storageService.saveTask({
      userId: 'usr_p853_alpha',
      title: 'Solve Polity PYQs',
      category: 'SSC CGL',
      date: today,
      scheduledDate: today,
      completed: false,
      status: 'pending',
    });

    // Synchronously verify outbox entry exists before fetch completes
    const pendingBeforeAck = storageService.getPendingTaskMutations('usr_p853_alpha');
    assert.equal(pendingBeforeAck.length, 1);
    assert.equal(pendingBeforeAck[0].opKey, `task:upsert:${created.id}`);
    assert.equal(pendingBeforeAck[0].method, 'POST');
    assert.equal(pendingBeforeAck[0].url, '/api/tasks');
    assert.equal((pendingBeforeAck[0].body as any)?.title, 'Solve Polity PYQs');
    assert.equal((pendingBeforeAck[0].body as any)?.completedAt, null);

    await flushAsync(15);
    assert.equal(requests.some((r) => r.url === '/api/tasks' && r.method === 'POST'), true);

    releasePost();
    await flushAsync(20);
    assert.equal(storageService.getPendingTaskMutations('usr_p853_alpha').length, 0);
  });

  it('8. Task updates use durable PUT /api/tasks/:id outbox, fall back to POST on 404, and coalesce offline create+edit', async () => {
    const today = getCurrentIST().dateStr;

    // 8a. Offline create + edit coalesces cleanly on POST /api/tasks without losing latest edits
    (global as any).navigator.onLine = false;
    const offlineTask = storageService.saveTask({
      id: 'task_offline_edit',
      userId: 'usr_p853_alpha',
      title: 'Initial Title',
      category: 'Study',
      date: today,
      scheduledDate: today,
      completed: false,
    });
    storageService.saveTask({
      ...offlineTask,
      title: 'Edited While Offline',
      duration: '45m',
    });

    const offlineQueue = storageService.getPendingTaskMutations('usr_p853_alpha');
    assert.equal(offlineQueue.length, 1);
    assert.equal(offlineQueue[0].method, 'POST');
    assert.equal((offlineQueue[0].body as any)?.title, 'Edited While Offline');

    // 8b. Online update of a task not yet on server (PUT -> 404 -> automatic POST fallback)
    storageService.clearUserData();
    seedAuthenticatedUser('usr_p853_alpha');
    (global as any).navigator.onLine = true;

    const nowIso = new Date().toISOString();
    const localOnlyTask: Task = {
      id: 'task_404_fallback',
      userId: 'usr_p853_alpha',
      title: 'Legacy Local Task',
      category: 'Study',
      date: today,
      scheduledDate: today,
      completed: false,
      status: 'pending',
      completedAt: null,
      createdAt: nowIso,
      updatedAt: nowIso,
    };
    localStorageMock.setItem('habits_app_tasks', JSON.stringify([localOnlyTask]));

    const delivered: Array<{ url: string; method: string; title?: string }> = [];
    mockFetchHandler = async (url, init) => {
      const method = init?.method || 'GET';
      const parsedBody = init?.body ? JSON.parse(init.body) : null;
      delivered.push({ url, method, title: parsedBody?.title });

      if (url === '/api/tasks/task_404_fallback' && method === 'PUT') {
        return {
          ok: false,
          status: 404,
          clone() { return this; },
          json: async () => ({ success: false, error: 'Task not found' }),
        };
      }
      if (url === '/api/tasks' && method === 'POST') {
        return {
          ok: true,
          status: 201,
          clone() { return this; },
          json: async () => ({ success: true, task: parsedBody }),
        };
      }
      return { ok: true, status: 200, clone() { return this; }, json: async () => ({ success: true }) };
    };

    storageService.saveTask({
      ...localOnlyTask,
      title: 'Updated Local Task Promoted',
    });
    await flushAsync(35);

    assert.equal(
      delivered.some((d) => d.url === '/api/tasks/task_404_fallback' && d.method === 'PUT'),
      true
    );
    assert.equal(
      delivered.some(
        (d) => d.url === '/api/tasks' && d.method === 'POST' && d.title === 'Updated Local Task Promoted'
      ),
      true
    );
    assert.equal(storageService.getPendingTaskMutations('usr_p853_alpha').length, 0);
  });

  it('9. Failed network request or 503 preserves queued task, emits visible error state, and Header/OfflineIndicator render error UI', async () => {
    const today = getCurrentIST().dateStr;
    const mutationErrors: TaskMutationErrorInfo[] = [];
    const syncStatuses: string[] = [];

    const unsubStatus = storageService.addSyncStatusListener((st) => syncStatuses.push(st));
    const onMutationErr = (evt: any) => {
      if (evt?.detail) mutationErrors.push(evt.detail);
    };
    window.addEventListener('habits:task_mutation_error', onMutationErr);

    mockFetchHandler = async (url, init) => {
      if (url === '/api/tasks' && init?.method === 'POST') {
        return {
          ok: false,
          status: 503,
          clone() { return this; },
          json: async () => ({ success: false, error: 'Database temporarily unavailable' }),
        };
      }
      return { ok: false, status: 503, clone() { return this; }, json: async () => ({ success: false }) };
    };

    const created = storageService.saveTask({
      userId: 'usr_p853_alpha',
      title: 'Survive 503 Outage',
      category: 'Study',
      date: today,
      scheduledDate: today,
      completed: false,
    });

    await flushAsync(40);
    unsubStatus();
    window.removeEventListener('habits:task_mutation_error', onMutationErr);

    assert.equal(storageService.getPendingTaskMutations('usr_p853_alpha').length, 1);
    assert.equal(storageService.getSyncStatus(), 'error');
    assert.equal(syncStatuses.includes('error'), true);
    assert.equal(mutationErrors.length >= 1, true);
    assert.equal(mutationErrors[0].retryable, true);
    assert.equal(mutationErrors[0].taskId, created.id);
    assert.equal(
      dispatchedWindowEvents.some((e) => e.type === 'tracker:sync_failed'),
      true,
      'Must emit tracker:sync_failed so offlineSyncService enters visible error state'
    );

    // Network exception while Workbox-cached or offline fetch fails must also retain outbox entry
    storageService.clearUserData();
    seedAuthenticatedUser('usr_p853_alpha');
    mockFetchHandler = async () => {
      throw new Error('Failed to fetch');
    };
    storageService.saveTask({
      userId: 'usr_p853_alpha',
      title: 'Survive Network Throw',
      category: 'Study',
      date: today,
      scheduledDate: today,
      completed: false,
    });
    await flushAsync(35);
    assert.equal(storageService.getPendingTaskMutations('usr_p853_alpha').length, 1);
    assert.equal(storageService.getSyncStatus(), 'error');

    // Verify OfflineIndicator, Header, and App.tsx wire up visible error handling
    const offlineIndicatorSrc = fs.readFileSync(
      path.resolve(process.cwd(), 'src/components/OfflineIndicator.tsx'),
      'utf-8'
    );
    const headerSrc = fs.readFileSync(
      path.resolve(process.cwd(), 'src/components/Header.tsx'),
      'utf-8'
    );
    const appSrc = fs.readFileSync(path.resolve(process.cwd(), 'src/App.tsx'), 'utf-8');
    assert.match(offlineIndicatorSrc, /state === 'error'/);
    assert.match(offlineIndicatorSrc, /Retry/);
    assert.match(headerSrc, /syncState === 'error'/);
    assert.match(appSrc, /habits:task_mutation_error/);
  });

  it('10. Retried POST /api/tasks operation does not create duplicate tasks', async () => {
    const userId = `usr_p853_dup_${Date.now()}`;
    const token = makeAuthToken(userId);
    const today = getTodayISTStr();
    const taskId = `task_retry_dup_${Date.now()}`;

    await withExpressApp(async (baseUrl) => {
      const payload = {
        id: taskId,
        userId,
        title: 'Idempotent Retry Task',
        category: 'Quant',
        date: today,
        scheduledDate: today,
        completed: false,
        status: 'pending',
        completedAt: null,
      };

      const res1 = await realFetch(`${baseUrl}/api/tasks`, {
        method: 'POST',
        headers: { Authorization: `Bearer ${token}`, 'Content-Type': 'application/json' },
        body: JSON.stringify(payload),
      });
      assert.equal(res1.status, 201);

      // Simulate client retry with identical task ID
      const res2 = await realFetch(`${baseUrl}/api/tasks`, {
        method: 'POST',
        headers: { Authorization: `Bearer ${token}`, 'Content-Type': 'application/json' },
        body: JSON.stringify(payload),
      });
      assert.equal(res2.status, 201);

      const listRes = await realFetch(`${baseUrl}/api/tasks`, {
        headers: { Authorization: `Bearer ${token}` },
      });
      assert.equal(listRes.status, 200);
      const listJson: any = await listRes.json();
      const matching = (listJson.tasks || []).filter((t: any) => t.id === taskId);
      assert.equal(matching.length, 1, 'Retried POST /api/tasks must not create duplicate tasks');
    });
  });

  it('11. Successful task save survives POST /api/sync and GET /api/sync against Express routes', async () => {
    const userId = `usr_p853_sync_${Date.now()}`;
    const token = makeAuthToken(userId);
    const today = getTodayISTStr();
    seedAuthenticatedUser(userId);

    await withExpressApp(async (baseUrl) => {
      mockFetchHandler = async (url, init) => {
        return realFetch(`${baseUrl}${url}`, {
          ...init,
          headers: buildAuthHeaders(init, token),
        });
      };

      const created = storageService.saveTask({
        userId,
        title: 'Quant Geometry Drill',
        category: 'Quant',
        date: today,
        scheduledDate: today,
        completed: false,
        status: 'pending',
      });

      assert.equal(created.completedAt, null);
      await flushAsync(60);

      // Explicitly flush debounced sync (/api/sync POST with completedAt: null task)
      const syncOk = await storageService.flushSyncToServer();
      assert.equal(syncOk, true, 'POST /api/sync must return 200 OK for new incomplete task with completedAt: null');
      assert.equal(storageService.getPendingTaskMutations(userId).length, 0);

      // Verify GET /api/sync returns the task cleanly
      const getSyncRes = await realFetch(`${baseUrl}/api/sync`, {
        headers: { Authorization: `Bearer ${token}` },
      });
      assert.equal(getSyncRes.status, 200);
      const syncBody: any = await getSyncRes.json();
      const serverTask = (syncBody.tasks || []).find((t: any) => t.id === created.id);
      assert.ok(serverTask, 'Newly created task must be returned by GET /api/sync');
      assert.equal(serverTask.title, 'Quant Geometry Drill');
      assert.equal(serverTask.completed, false);
    });
  });

  it('12. Task remains after application refresh (server reload and offline-queued reload)', async () => {
    const userId = `usr_p853_reload_${Date.now()}`;
    const token = makeAuthToken(userId);
    const today = getTodayISTStr();
    seedAuthenticatedUser(userId);

    await withExpressApp(async (baseUrl) => {
      mockFetchHandler = async (url, init) => {
        return realFetch(`${baseUrl}${url}`, {
          ...init,
          headers: buildAuthHeaders(init, token),
        });
      };

      const created = storageService.saveTask({
        userId,
        title: 'Persisted Across Refresh',
        category: 'English',
        date: today,
        scheduledDate: today,
        completed: false,
      });

      await storageService.flushPendingTaskMutations();
      await storageService.flushSyncToServer();

      // Simulate browser refresh clearing cached local tasks and re-hydrating from server
      localStorageMock.removeItem('habits_app_tasks');
      assert.equal(storageService.getTasks().length, 0);

      const loaded = await storageService.loadFromServer({ force: true });
      assert.equal(loaded, true);

      const reloadedTasks = storageService.getTasks();
      const found = reloadedTasks.find((t) => t.id === created.id);
      assert.ok(found, 'Saved task must reappear after loadFromServer refresh');
      assert.equal(found?.title, 'Persisted Across Refresh');

      // Also verify an unflushed offline-created task survives refresh even before server acknowledges it
      (global as any).navigator.onLine = false;
      const offlinePendingTask = storageService.saveTask({
        userId,
        title: 'Offline Queued Refresh Survivor',
        category: 'Study',
        date: today,
        scheduledDate: today,
        completed: false,
      });
      await flushAsync(20);

      // Reconnect, but server /api/tasks temporarily returns 503 during initial refresh
      (global as any).navigator.onLine = true;
      mockFetchHandler = async (url, init) => {
        if (url === '/api/tasks' && init?.method === 'POST') {
          return {
            ok: false,
            status: 503,
            clone() { return this; },
            json: async () => ({ success: false, error: 'Temporary outage' }),
          };
        }
        return realFetch(`${baseUrl}${url}`, {
          ...init,
          headers: buildAuthHeaders(init, token),
        });
      };

      const reloadedDuringOutage = await storageService.loadFromServer({ force: true });
      assert.equal(reloadedDuringOutage, true);
      assert.ok(
        storageService.getTasks().some((t) => t.id === offlinePendingTask.id),
        'Server refresh must never overwrite a locally queued task while outbox is unflushed'
      );
    });
  });

  it('13. User ownership isolation across /api/tasks, /api/sync, and client user-scoped outbox', async () => {
    const userA = `usr_p853_owner_a_${Date.now()}`;
    const userB = `usr_p853_owner_b_${Date.now()}`;
    const tokenA = makeAuthToken(userA);
    const tokenB = makeAuthToken(userB);
    const today = getTodayISTStr();

    // Client-side outbox key isolation between User A and User B
    seedAuthenticatedUser(userA);
    (global as any).navigator.onLine = false;
    const taskA = storageService.saveTask({
      userId: userA,
      title: 'User A Private Task',
      category: 'Study',
      date: today,
      scheduledDate: today,
      completed: false,
    });
    assert.equal(storageService.getPendingTaskMutations(userA).length, 1);
    assert.equal(storageService.getPendingTaskMutations(userB).length, 0);

    storageService.clearUserData();
    seedAuthenticatedUser(userB);
    assert.equal(storageService.getPendingTaskMutations(userA).length, 0);
    assert.equal(storageService.getPendingTaskMutations(userB).length, 0);

    // Server-side route ownership isolation
    (global as any).navigator.onLine = true;
    await withExpressApp(async (baseUrl) => {
      const createA = await realFetch(`${baseUrl}/api/tasks`, {
        method: 'POST',
        headers: { Authorization: `Bearer ${tokenA}`, 'Content-Type': 'application/json' },
        body: JSON.stringify({
          id: taskA.id,
          userId: userA,
          title: 'User A Private Task',
          category: 'Study',
          date: today,
          scheduledDate: today,
          completed: false,
          status: 'pending',
          completedAt: null,
        }),
      });
      assert.equal(createA.status, 201);

      // User B tries to update or delete User A's task -> 404
      const updateB = await realFetch(`${baseUrl}/api/tasks/${encodeURIComponent(taskA.id)}`, {
        method: 'PUT',
        headers: { Authorization: `Bearer ${tokenB}`, 'Content-Type': 'application/json' },
        body: JSON.stringify({ title: 'Tampered By B' }),
      });
      assert.equal(updateB.status, 404);

      const listBRes = await realFetch(`${baseUrl}/api/tasks`, {
        headers: { Authorization: `Bearer ${tokenB}` },
      });
      const listBJson: any = await listBRes.json();
      assert.equal((listBJson.tasks || []).some((t: any) => t.id === taskA.id), false);

      const listARes = await realFetch(`${baseUrl}/api/tasks`, {
        headers: { Authorization: `Bearer ${tokenA}` },
      });
      const listAJson: any = await listARes.json();
      const intactA = (listAJson.tasks || []).find((t: any) => t.id === taskA.id);
      assert.equal(intactA?.title, 'User A Private Task');
    });
  });

  it('14. Existing revision and syllabus synchronization remains intact', async () => {
    const userId = `usr_p853_syl_${Date.now()}`;
    const token = makeAuthToken(userId);
    const today = getTodayISTStr();
    const nowIso = new Date().toISOString();
    seedAuthenticatedUser(userId);

    const syllabusPlan: SyllabusPlan = {
      id: 'plan_p853',
      userId,
      title: 'SSC CGL Master Plan',
      examType: 'SSC CGL',
      isDefault: true,
      createdAt: nowIso,
      updatedAt: nowIso,
      subjects: [
        {
          id: 'subj_polity',
          name: 'Polity',
          chapters: [
            {
              id: 'chap_rights',
              name: 'Fundamental Rights',
              topics: [
                {
                  id: 'top_art_14',
                  name: 'Article 14 to 18',
                  status: 'in_progress',
                  targetDate: today,
                  studyMinutes: 0,
                  revisionCount: 0,
                  confidence: 2,
                },
              ],
            },
          ],
        },
      ],
    } as any;
    localStorageMock.setItem(`habits_app_syllabus_plans_${userId.toLowerCase()}`, JSON.stringify([syllabusPlan]));
    localStorageMock.setItem(`habits_app_active_syllabus_plan_${userId.toLowerCase()}`, syllabusPlan.id);

    await withExpressApp(async (baseUrl) => {
      mockFetchHandler = async (url, init) => {
        return realFetch(`${baseUrl}${url}`, {
          ...init,
          headers: buildAuthHeaders(init, token),
        });
      };

      // Persist initial syllabus plan on server so PUT /api/syllabus/:id succeeds
      const seedSyllabusRes = await realFetch(`${baseUrl}/api/syllabus`, {
        method: 'POST',
        headers: { Authorization: `Bearer ${token}`, 'Content-Type': 'application/json' },
        body: JSON.stringify(syllabusPlan),
      });
      assert.equal(seedSyllabusRes.status, 201);

      // 1. Virtual syllabus task (`syl_task_<topicId>`) completion persists topic + materialized task + completion
      const materialized = storageService.setTaskCompletion('syl_task_top_art_14', true, today);
      assert.ok(materialized);
      assert.equal(materialized?.completed, true);
      await flushAsync(60);

      const updatedPlan = storageService
        .getSyllabusPlans()
        .find((p) => p.id === 'plan_p853');
      assert.equal(
        updatedPlan?.subjects[0].chapters[0].topics[0].status,
        'completed',
        'Completing linked syllabus task must update authoritative SyllabusTopic status'
      );

      // 2. Spaced revision schedule + R1 task creation + completion works cleanly through /api/sync & /api/tasks
      const revSchedule: TopicRevisionSchedule = {
        id: `rev_${Date.now()}`,
        userId,
        subject: 'Polity',
        topic: 'Article 14 to 18',
        syllabusTopicId: 'top_art_14',
        learnedDate: today,
        customIntervals: [0, 1, 3, 7, 14, 30],
        currentStepIndex: 0,
        status: 'active',
        totalRevisionsCompleted: 0,
        createdAt: nowIso,
        updatedAt: nowIso,
        steps: [
          {
            stepIndex: 0,
            dayOffset: 0,
            label: 'Day 0',
            scheduledDate: today,
            completed: false,
            taskId: `rev_task_step0_${Date.now()}`,
          },
        ],
      };

      const revTask = storageService.saveTask({
        id: revSchedule.steps[0].taskId!,
        userId,
        title: 'Revise: Article 14 to 18',
        category: 'Polity',
        date: today,
        scheduledDate: today,
        completed: false,
        status: 'pending',
        isRevisionTask: true,
        revisionScheduleId: revSchedule.id,
        revisionStepIndex: 0,
        revisionDayOffset: 0,
        revisionSubject: 'Polity',
        revisionTopic: 'Article 14 to 18',
      });

      assert.equal(revTask.isRevisionTask, true);
      await flushAsync(60);
      const syncOk = await storageService.flushSyncToServer();
      assert.equal(syncOk, true);

      const verifyRes = await realFetch(`${baseUrl}/api/tasks`, {
        headers: { Authorization: `Bearer ${token}` },
      });
      const verifyJson: any = await verifyRes.json();
      assert.equal(
        (verifyJson.tasks || []).some((t: any) => t.id === 'syl_task_top_art_14' && t.completed === true),
        true
      );
      assert.equal(
        (verifyJson.tasks || []).some((t: any) => t.id === revTask.id && t.isRevisionTask === true),
        true
      );
    });
  });

  it('15. MongoDB POST /api/tasks avoids $set.updatedAt vs $setOnInsert.updatedAt conflict under Mongoose timestamps middleware', async () => {
    const userId = `usr_p853_mongo_ts_${Date.now()}`;
    const token = makeAuthToken(userId);
    const today = getTodayISTStr();

    const origReadyStateDescriptor = Object.getOwnPropertyDescriptor(mongoose.connection, 'readyState');
    const origFindOneAndUpdate = TaskModel.findOneAndUpdate;
    const origVerifySessionState = authService.verifySessionStateWithStatus;

    Object.defineProperty(mongoose.connection, 'readyState', {
      configurable: true,
      get: () => 1,
    });
    (authService as any).verifySessionStateWithStatus = async () => ({ active: true });

    const compiledCalls: Array<{
      updateKeys: string[];
      setObj: Record<string, any> | undefined;
      setOnInsertObj: Record<string, any> | undefined;
    }> = [];

    (TaskModel as any).findOneAndUpdate = function (filter: any, update: any, options?: any) {
      // Build real Mongoose Query and run real Mongoose pre('findOneAndUpdate') hooks
      // to detect any $set.updatedAt vs $setOnInsert.updatedAt collision before hitting MongoDB.
      const realQuery: any = origFindOneAndUpdate.call(TaskModel, filter, update, options);
      const promise = (async () => {
        await realQuery.model.hooks.execPre('findOneAndUpdate', realQuery);
        const compiled = realQuery.getUpdate() || {};
        const setKeys = new Set(Object.keys(compiled.$set || {}));
        const insertKeys = new Set(Object.keys(compiled.$setOnInsert || {}));
        for (const key of insertKeys) {
          if (setKeys.has(key)) {
            throw new Error(`MongoServerError: Updating the path '${key}' would create a conflict at '${key}'`);
          }
        }
        compiledCalls.push({
          updateKeys: Object.keys(compiled),
          setObj: compiled.$set ? { ...compiled.$set } : undefined,
          setOnInsertObj: compiled.$setOnInsert ? { ...compiled.$setOnInsert } : undefined,
        });
        if (compiled.$setOnInsert) {
          return { ...compiled.$setOnInsert };
        }
        return {
          id: filter.id,
          userId: filter.userId,
          title: 'Promoted Task',
          category: 'Study',
          date: today,
          scheduledDate: today,
          ...(compiled.$set || {}),
        };
      })();
      return promise;
    };

    try {
      await withExpressApp(async (baseUrl) => {
        const res = await realFetch(`${baseUrl}/api/tasks`, {
          method: 'POST',
          headers: { Authorization: `Bearer ${token}`, 'Content-Type': 'application/json' },
          body: JSON.stringify({
            id: `task_mongo_upsert_${Date.now()}`,
            userId,
            title: 'MongoDB Atlas Staging Task',
            category: 'Personal Learning',
            date: today,
            scheduledDate: today,
            completed: false,
            status: 'pending',
            completedAt: null,
          }),
        });

        assert.equal(res.status, 201, 'POST /api/tasks must succeed with 201 when MongoDB is connected');
        const json: any = await res.json();
        assert.equal(json.success, true);
        assert.equal(json.task?.title, 'MongoDB Atlas Staging Task');
        assert.equal(typeof json.task?.createdAt, 'string');
        assert.equal(typeof json.task?.updatedAt, 'string');
        assert.match(json.task.createdAt, /^\d{4}-\d{2}-\d{2}T/);
        assert.match(json.task.updatedAt, /^\d{4}-\d{2}-\d{2}T/);

        assert.equal(compiledCalls.length, 1);
        assert.deepEqual(compiledCalls[0].updateKeys, ['$setOnInsert']);
        assert.equal(compiledCalls[0].setObj, undefined);
        assert.equal(typeof compiledCalls[0].setOnInsertObj?.createdAt, 'string');
        assert.equal(typeof compiledCalls[0].setOnInsertObj?.updatedAt, 'string');

        // Also test today completed promotion path preserves ISO updatedAt without conflict
        const resCompleted = await realFetch(`${baseUrl}/api/tasks`, {
          method: 'POST',
          headers: { Authorization: `Bearer ${token}`, 'Content-Type': 'application/json' },
          body: JSON.stringify({
            id: `task_mongo_completed_${Date.now()}`,
            userId,
            title: 'Completed Today Task',
            category: 'Personal Learning',
            date: today,
            scheduledDate: today,
            completed: true,
            status: 'completed',
          }),
        });
        assert.equal(resCompleted.status, 201);
        const completedJson: any = await resCompleted.json();
        assert.equal(completedJson.task?.completed, true);
        assert.match(completedJson.task?.updatedAt, /^\d{4}-\d{2}-\d{2}T/);
      });
    } finally {
      if (origReadyStateDescriptor) {
        Object.defineProperty(mongoose.connection, 'readyState', origReadyStateDescriptor);
      } else {
        delete (mongoose.connection as any).readyState;
      }
      (TaskModel as any).findOneAndUpdate = origFindOneAndUpdate;
      (authService as any).verifySessionStateWithStatus = origVerifySessionState;
    }
  });
});
