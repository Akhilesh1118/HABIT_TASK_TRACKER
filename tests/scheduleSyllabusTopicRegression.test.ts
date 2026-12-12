import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import React from 'react';
import { renderToStaticMarkup } from 'react-dom/server';
import {
  isValidDateKey,
  scheduleSyllabusTopicTask,
  type ScheduleTopicTaskPayload,
} from '../src/utils/scheduleTopicTask.ts';
import { ScheduleTopicModal } from '../src/components/syllabus/SyllabusModals.tsx';
import { FeatureErrorBoundary } from '../src/components/FeatureErrorBoundary.tsx';
import { storageService, parseDateKey } from '../src/services/storageService.ts';
import type { SyllabusPlan, SyllabusTopic, Task } from '../src/types.ts';

// ---------------------------------------------------------------------------
// Isolated Mock Browser Environment (never touches production or live MongoDB)
// ---------------------------------------------------------------------------

interface BrowserEnvHandle {
  storage: Map<string, string>;
  setOnline: (online: boolean) => void;
  restore: () => void;
}

function installIsolatedBrowserEnv(
  fetchImpl: typeof fetch,
  initialStorage: Record<string, string> = {}
): BrowserEnvHandle {
  const prevWindow = (globalThis as any).window;
  const prevLocalStorage = (globalThis as any).localStorage;
  const prevSessionStorage = (globalThis as any).sessionStorage;
  const prevFetch = globalThis.fetch;
  const prevCustomEvent = (globalThis as any).CustomEvent;
  const prevNavigatorDescriptor = Object.getOwnPropertyDescriptor(globalThis, 'navigator');

  const storage = new Map<string, string>(Object.entries(initialStorage));
  const sessionStore = new Map<string, string>();
  let onlineState = true;

  const makeStorage = (backing: Map<string, string>) => ({
    get length() {
      return backing.size;
    },
    clear() {
      backing.clear();
    },
    getItem(key: string) {
      return backing.has(key) ? backing.get(key)! : null;
    },
    setItem(key: string, value: string) {
      backing.set(key, String(value));
    },
    removeItem(key: string) {
      backing.delete(key);
    },
    key(index: number) {
      return Array.from(backing.keys())[index] ?? null;
    },
  });

  const mockLocalStorage = makeStorage(storage);
  const mockSessionStorage = makeStorage(sessionStore);

  class MockCustomEvent {
    type: string;
    detail: any;
    constructor(type: string, init?: { detail?: any }) {
      this.type = type;
      this.detail = init?.detail;
    }
  }

  const mockWindow: any = {
    localStorage: mockLocalStorage,
    sessionStorage: mockSessionStorage,
    location: { origin: 'http://localhost:3000', href: 'http://localhost:3000/', reload: () => {} },
    addEventListener: () => {},
    removeEventListener: () => {},
    dispatchEvent: () => true,
    setTimeout,
    clearTimeout,
  };

  (globalThis as any).window = mockWindow;
  (globalThis as any).localStorage = mockLocalStorage;
  (globalThis as any).sessionStorage = mockSessionStorage;
  (globalThis as any).CustomEvent = MockCustomEvent;
  globalThis.fetch = fetchImpl;

  Object.defineProperty(globalThis, 'navigator', {
    configurable: true,
    value: {
      get onLine() {
        return onlineState;
      },
    },
  });

  return {
    storage,
    setOnline(online: boolean) {
      onlineState = online;
    },
    restore() {
      (globalThis as any).window = prevWindow;
      (globalThis as any).localStorage = prevLocalStorage;
      (globalThis as any).sessionStorage = prevSessionStorage;
      (globalThis as any).CustomEvent = prevCustomEvent;
      globalThis.fetch = prevFetch;
      if (prevNavigatorDescriptor) {
        Object.defineProperty(globalThis, 'navigator', prevNavigatorDescriptor);
      } else {
        delete (globalThis as any).navigator;
      }
    },
  };
}

function seedAuthenticatedUserWithSyllabus(
  userId: string,
  todayDate: string
): { plan: SyllabusPlan; topic: SyllabusTopic } {
  const topic: SyllabusTopic = {
    id: 'topic_gupta_dynasty',
    name: 'GUPTA DYNASTY',
    status: 'not_started',
    difficulty: 'medium',
    studyTimeMinutes: 0,
    revision1: { completed: false },
    revision2: { completed: false },
    revision3: { completed: false },
    notes: 'Golden Age of India: Chandragupta I, Samudragupta, Chandragupta II',
    createdAt: '2026-04-01T00:00:00.000Z',
    updatedAt: '2026-04-01T00:00:00.000Z',
  };

  const plan: SyllabusPlan = {
    id: 'plan_ssc_cgl',
    userId,
    title: 'SSC CGL 2026',
    targetExam: 'SSC CGL',
    description: 'Tier 1 + Tier 2 Complete Syllabus',
    subjects: [
      {
        id: 'subj_history',
        name: 'History',
        color: '#10b981',
        icon: '🏛️',
        order: 0,
        chapters: [
          {
            id: 'chap_ancient',
            name: 'Ancient India',
            order: 0,
            topics: [topic],
          },
        ],
      },
    ],
    createdAt: '2026-04-01T00:00:00.000Z',
    updatedAt: '2026-04-01T00:00:00.000Z',
  };

  // Seed existing user, tasks, habits, and streak history to prove preservation
  localStorage.setItem(
    'habits_app_user',
    JSON.stringify({ id: userId, name: 'Test Aspirant', email: 'aspirant@example.com' })
  );
  localStorage.setItem('habits_app_initialized', 'true');
  localStorage.setItem(
    `habits_app_syllabus_plans_${userId.toLowerCase()}`,
    JSON.stringify([plan])
  );
  localStorage.setItem(
    'habits_app_tasks',
    JSON.stringify([
      {
        id: 'existing_task_1',
        userId,
        title: 'Existing Quant Practice',
        category: 'SSC CGL',
        date: todayDate,
        scheduledDate: todayDate,
        completed: true,
        status: 'completed',
        completedAt: `${todayDate}T08:00:00.000Z`,
        createdAt: `${todayDate}T07:00:00.000Z`,
        updatedAt: `${todayDate}T08:00:00.000Z`,
      },
    ])
  );
  localStorage.setItem(
    'habits_app_habits',
    JSON.stringify([
      {
        id: 'existing_habit_1',
        name: 'Daily Newspaper Editorial',
        category: 'SSC CGL',
        active: true,
        createdAt: '2026-03-01T00:00:00.000Z',
      },
    ])
  );
  localStorage.setItem(
    'habits_app_habit_completions',
    JSON.stringify([
      {
        id: 'hl_1',
        habitId: 'existing_habit_1',
        date: todayDate,
        completed: true,
        completedAt: `${todayDate}T07:30:00.000Z`,
      },
    ])
  );
  localStorage.setItem(
    'habits_app_streak_protection',
    JSON.stringify({
      freezesAvailable: 2,
      freezeDatesUsed: ['2026-04-02'],
      longestStreak: 14,
      lastFreezeMonth: '2026-04',
    })
  );

  return { plan, topic };
}

function buildGuptaPayload(date: string, durationMinutes = 120): ScheduleTopicTaskPayload {
  return {
    title: 'Study GUPTA DYNASTY (History)',
    category: 'History',
    date,
    durationMinutes,
    description: 'Golden Age of India: Chandragupta I, Samudragupta, Chandragupta II',
    isStudySession: true,
    studySubject: 'History',
    studyTopic: 'GUPTA DYNASTY',
    syllabusTopicId: 'topic_gupta_dynasty',
    syllabusPlanId: 'plan_ssc_cgl',
  };
}

// Mirrors App.tsx handleSaveTask + handleScheduleTopicAsTask execution path
function executeAppScheduleFlow(payload: ScheduleTopicTaskPayload, todayDate: string) {
  let focusedDate: string | undefined;
  let calendarYear: number | undefined;
  let calendarMonth: number | undefined;

  const saveTaskLikeApp = (taskData: any): Task => {
    const currentUserId = storageService.getUser().id;
    const savedTask = storageService.saveTask({
      ...taskData,
      userId: currentUserId,
    });
    if (savedTask?.syllabusTopicId && !savedTask.isRevisionTask && taskData.date) {
      const ctx = storageService.findSyllabusTopicContext(savedTask.syllabusTopicId);
      if (ctx && ctx.topic.targetDate !== taskData.date) {
        storageService.updateTopic(ctx.plan.id, ctx.subject.id, ctx.chapter.id, ctx.topic.id, {
          targetDate: taskData.date,
        });
      }
    }
    const targetFocusDate =
      taskData.targetOccurrenceDate ||
      taskData.date ||
      savedTask?.scheduledDate ||
      savedTask?.date ||
      todayDate;
    if (isValidDateKey(targetFocusDate)) {
      focusedDate = targetFocusDate;
      const d = parseDateKey(targetFocusDate);
      calendarYear = d.getFullYear();
      calendarMonth = d.getMonth();
    }
    return savedTask;
  };

  const result = scheduleSyllabusTopicTask(payload, {
    getTasks: () => storageService.getTasks(),
    saveTask: saveTaskLikeApp,
  });

  return { result, focusedDate, calendarYear, calendarMonth };
}

// ---------------------------------------------------------------------------
// 1. Opening the scheduling modal
// ---------------------------------------------------------------------------
test('1. ScheduleTopicModal renders cleanly when opened for GUPTA DYNASTY with date and 120-min option', () => {
  const topic: SyllabusTopic = {
    id: 'topic_gupta_dynasty',
    name: 'GUPTA DYNASTY',
    status: 'not_started',
    difficulty: 'medium',
    studyTimeMinutes: 0,
    revision1: { completed: false },
    revision2: { completed: false },
    revision3: { completed: false },
    createdAt: '2026-04-01T00:00:00.000Z',
    updatedAt: '2026-04-01T00:00:00.000Z',
  };

  const html = renderToStaticMarkup(
    React.createElement(ScheduleTopicModal, {
      isOpen: true,
      onClose: () => {},
      topic,
      subjectName: 'History',
      planId: 'plan_ssc_cgl',
      todayDate: '2026-04-15',
      onSchedule: () => ({ ok: true }),
    })
  );

  assert.match(html, /Schedule Topic as Daily Task/);
  assert.match(html, /Study GUPTA DYNASTY \(History\)/);
  assert.match(html, /value="2026-04-15"/);
  assert.match(html, /value="120"/);
  assert.match(html, /Add to Schedule/);

  // Closed modal renders empty
  const closedHtml = renderToStaticMarkup(
    React.createElement(ScheduleTopicModal, {
      isOpen: false,
      onClose: () => {},
      topic,
      subjectName: 'History',
      planId: 'plan_ssc_cgl',
      todayDate: '2026-04-15',
      onSchedule: () => ({ ok: true }),
    })
  );
  assert.equal(closedHtml, '');
});

// ---------------------------------------------------------------------------
// 2, 3, 4, 5, 6. End-to-end scheduling, callback contract, date, 120m duration, persistence
// ---------------------------------------------------------------------------
test('2-6. Scheduling GUPTA DYNASTY persists task with exact date, 120m duration, syllabus link, and API sync', async () => {
  const requests: Array<{ url: string; method: string; body: any }> = [];
  const env = installIsolatedBrowserEnv(async (input, init) => {
    const url = typeof input === 'string' ? input : input.toString();
    const method = (init?.method || 'GET').toUpperCase();
    const body = init?.body ? JSON.parse(String(init.body)) : undefined;
    requests.push({ url, method, body });
    return new Response(JSON.stringify({ success: true, task: body }), {
      status: 200,
      headers: { 'Content-Type': 'application/json' },
    });
  });

  try {
    seedAuthenticatedUserWithSyllabus('usr_sched_ok', '2026-04-15');
    const payload = buildGuptaPayload('2026-04-16', 120);

    const { result, focusedDate, calendarYear, calendarMonth } = executeAppScheduleFlow(
      payload,
      '2026-04-15'
    );

    // Wait briefly for async outbox flush microtasks
    await new Promise((r) => setTimeout(r, 25));

    assert.equal(result.ok, true);
    assert.equal(result.deduplicated, false);
    assert.ok(result.task);
    assert.equal(result.task!.title, 'Study GUPTA DYNASTY (History)');
    assert.equal(result.task!.category, 'History');
    assert.equal(result.task!.date, '2026-04-16');
    assert.equal(result.task!.scheduledDate, '2026-04-16');
    assert.equal(result.task!.studyDurationMinutes, 120);
    assert.equal(result.task!.duration, '120m');
    assert.equal(result.task!.isStudySession, true);
    assert.equal(result.task!.studySubject, 'History');
    assert.equal(result.task!.studyTopic, 'GUPTA DYNASTY');
    assert.equal(result.task!.syllabusTopicId, 'topic_gupta_dynasty');
    assert.equal(result.task!.syllabusPlanId, 'plan_ssc_cgl');

    // Date focus updated cleanly (no undefined.split crash)
    assert.equal(focusedDate, '2026-04-16');
    assert.equal(calendarYear, 2026);
    assert.equal(calendarMonth, 3); // April = 3

    // Persisted in localStorage
    const savedTasks = storageService.getTasks();
    const guptaTask = savedTasks.find((t) => t.syllabusTopicId === 'topic_gupta_dynasty');
    assert.ok(guptaTask);
    assert.equal(guptaTask!.studyDurationMinutes, 120);
    assert.equal(guptaTask!.date, '2026-04-16');

    // Posted to /api/tasks with exact payload
    const postTaskReq = requests.find((r) => r.method === 'POST' && r.url === '/api/tasks');
    assert.ok(postTaskReq, 'Expected POST /api/tasks request');
    assert.equal(postTaskReq!.body.syllabusTopicId, 'topic_gupta_dynasty');
    assert.equal(postTaskReq!.body.studyDurationMinutes, 120);
    assert.equal(postTaskReq!.body.date, '2026-04-16');

    // Syllabus topic targetDate synchronized
    const ctx = storageService.findSyllabusTopicContext('topic_gupta_dynasty');
    assert.ok(ctx);
    assert.equal(ctx!.topic.targetDate, '2026-04-16');
  } finally {
    env.restore();
  }
});

// ---------------------------------------------------------------------------
// 3b. Source contract verification: no positional mismatch and no `any` in Dashboard/App
// ---------------------------------------------------------------------------
test('3b. Source contract enforces ScheduleTopicTaskPayload across Modal, Dashboard, and App', () => {
  const appSource = fs.readFileSync(path.resolve('src/App.tsx'), 'utf8');
  const dashboardSource = fs.readFileSync(
    path.resolve('src/components/syllabus/SyllabusDashboard.tsx'),
    'utf8'
  );
  const modalsSource = fs.readFileSync(
    path.resolve('src/components/syllabus/SyllabusModals.tsx'),
    'utf8'
  );

  // App must accept ScheduleTopicTaskPayload (NOT positional topic, subjectName, date)
  assert.match(appSource, /handleScheduleTopicAsTask\s*=\s*useCallback\(\s*\(payload:\s*ScheduleTopicTaskPayload\)/);
  assert.doesNotMatch(
    appSource,
    /handleScheduleTopicAsTask\s*=\s*useCallback\(\s*\(topic:\s*\{\s*id:\s*string;\s*name:\s*string\s*\}/
  );

  // Dashboard must NOT use `any` for onScheduleTopicAsTask
  assert.doesNotMatch(dashboardSource, /onScheduleTopicAsTask:\s*\(taskData:\s*any\)/);
  assert.match(dashboardSource, /onScheduleTopicAsTask:\s*\(\s*taskData:\s*ScheduleTopicTaskPayload/);

  // Modal must NOT close unconditionally before awaiting result
  assert.match(modalsSource, /if \(result && result\.ok === false\)/);
  assert.match(modalsSource, /role="alert"/);
});

// ---------------------------------------------------------------------------
// 4b. Strict calendar date validation & parseDateKey resilience
// ---------------------------------------------------------------------------
test('4b. Date validation rejects invalid/missing dates and parseDateKey never throws on undefined', () => {
  assert.equal(isValidDateKey('2026-04-16'), true);
  assert.equal(isValidDateKey('2026-02-29'), false); // 2026 is not a leap year
  assert.equal(isValidDateKey('2024-02-29'), true);  // 2024 is a leap year
  assert.equal(isValidDateKey(''), false);
  assert.equal(isValidDateKey(undefined), false);
  assert.equal(isValidDateKey('16-04-2026'), false);

  const env = installIsolatedBrowserEnv(async () => new Response('{}', { status: 200 }));
  try {
    // Regression guard: parseDateKey(undefined) previously threw TypeError reading 'split'
    const fallbackDate = parseDateKey(undefined as unknown as string);
    assert.ok(fallbackDate instanceof Date);
    assert.equal(Number.isNaN(fallbackDate.getTime()), false);
  } finally {
    env.restore();
  }
});

// ---------------------------------------------------------------------------
// 7. Duplicate scheduling prevention
// ---------------------------------------------------------------------------
test('7. Re-scheduling the same syllabus topic on the same date updates existing task instead of duplicating', async () => {
  const env = installIsolatedBrowserEnv(async () =>
    new Response(JSON.stringify({ success: true }), { status: 200 })
  );

  try {
    seedAuthenticatedUserWithSyllabus('usr_dedup', '2026-04-15');

    const first = executeAppScheduleFlow(buildGuptaPayload('2026-04-16', 90), '2026-04-15');
    assert.equal(first.result.ok, true);
    assert.equal(first.result.deduplicated, false);

    // Schedule same topic on same date with updated duration 120m
    const second = executeAppScheduleFlow(buildGuptaPayload('2026-04-16', 120), '2026-04-15');
    assert.equal(second.result.ok, true);
    assert.equal(second.result.deduplicated, true);
    assert.equal(second.result.task!.id, first.result.task!.id);
    assert.equal(second.result.task!.studyDurationMinutes, 120);
    assert.equal(second.result.task!.duration, '120m');

    const matchingTasks = storageService
      .getTasks()
      .filter((t) => t.syllabusTopicId === 'topic_gupta_dynasty' && t.date === '2026-04-16');
    assert.equal(matchingTasks.length, 1, 'Must never create duplicate tasks for same topic & date');
  } finally {
    env.restore();
  }
});

// ---------------------------------------------------------------------------
// 8. API failure handling (503/500) + invalid payload error without crashing React
// ---------------------------------------------------------------------------
test('8. API 503 failure queues op durably in TASK_PENDING_OPS without crashing; invalid input returns structured error', async () => {
  const env = installIsolatedBrowserEnv(async () =>
    new Response(JSON.stringify({ success: false, error: 'Database temporarily unavailable' }), {
      status: 503,
      headers: { 'Content-Type': 'application/json' },
    })
  );

  try {
    seedAuthenticatedUserWithSyllabus('usr_api_fail', '2026-04-15');

    // 8a. Invalid date returns structured error and does NOT mutate tasks
    const invalidRes = executeAppScheduleFlow(buildGuptaPayload('invalid-date', 120), '2026-04-15');
    assert.equal(invalidRes.result.ok, false);
    assert.match(invalidRes.result.error || '', /valid schedule date/i);
    assert.equal(storageService.getTasks().length, 1);

    // 8b. Valid scheduling during API 503 persists locally & retains durable TASK_PENDING_OPS without throwing
    const okRes = executeAppScheduleFlow(buildGuptaPayload('2026-04-16', 120), '2026-04-15');
    await new Promise((r) => setTimeout(r, 30));

    assert.equal(okRes.result.ok, true);
    const pendingTaskOps = storageService.getPendingTaskMutations('usr_api_fail');
    assert.ok(
      pendingTaskOps.some((op) => op.opKey === `task:upsert:${okRes.result.task!.id}`),
      'Failed 503 API task mutation must remain queued in TASK_PENDING_OPS'
    );
  } finally {
    env.restore();
  }
});

// ---------------------------------------------------------------------------
// 9 & 10. Network interruption & Offline queue preservation (FIFO + stable op IDs)
// ---------------------------------------------------------------------------
test('9-10. Network interruption and offline mode preserve TASK_PENDING_OPS & SYLLABUS_PENDING_OPS in FIFO order', async () => {
  const env = installIsolatedBrowserEnv(async () => {
    throw new TypeError('Failed to fetch');
  });

  try {
    seedAuthenticatedUserWithSyllabus('usr_offline', '2026-04-15');

    // Pre-seed an existing pending task op to verify FIFO ordering and preservation
    const existingTaskOpKey = 'task:upsert:preexisting_offline_task';
    localStorage.setItem(
      'habits_app_task_pending_ops_usr_offline',
      JSON.stringify([
        {
          id: 'op_existing_1',
          userId: 'usr_offline',
          opKey: existingTaskOpKey,
          method: 'POST',
          url: '/api/tasks',
          body: { id: 'preexisting_offline_task', title: 'Preexisting Offline Task' },
          createdAt: '2026-04-15T06:00:00.000Z',
        },
      ])
    );

    // Simulate network drop while online flag is still true (mid-flight interruption)
    const firstAttempt = executeAppScheduleFlow(buildGuptaPayload('2026-04-16', 120), '2026-04-15');
    await new Promise((r) => setTimeout(r, 30));
    assert.equal(firstAttempt.result.ok, true);

    const taskQueue = storageService.getPendingTaskMutations('usr_offline');
    assert.equal(taskQueue.length, 2, 'Pre-existing op and new op must both be preserved');
    assert.equal(taskQueue[0].opKey, existingTaskOpKey, 'FIFO order must keep earlier op at index 0');
    assert.equal(taskQueue[0].id, 'op_existing_1', 'Existing op ID must remain stable');
    assert.equal(taskQueue[1].opKey, `task:upsert:${firstAttempt.result.task!.id}`);

    // Syllabus outbox must also contain the targetDate sync op
    assert.equal(
      storageService.hasPendingSyllabusMutations('usr_offline'),
      true,
      'SYLLABUS_PENDING_OPS must durably retain topic targetDate sync mutation'
    );

    // Re-scheduling while explicitly offline keeps stable opKey (coalesced, no duplicate op)
    env.setOnline(false);
    const secondAttempt = executeAppScheduleFlow(buildGuptaPayload('2026-04-16', 90), '2026-04-15');
    assert.equal(secondAttempt.result.ok, true);
    assert.equal(secondAttempt.result.deduplicated, true);

    const taskQueueAfterOfflineEdit = storageService.getPendingTaskMutations('usr_offline');
    assert.equal(taskQueueAfterOfflineEdit.length, 2, 'Coalesced offline edit must not duplicate pending ops');
    assert.equal(taskQueueAfterOfflineEdit[0].id, 'op_existing_1');
    assert.equal(taskQueueAfterOfflineEdit[1].body?.studyDurationMinutes, 90);
  } finally {
    env.restore();
  }
});

// ---------------------------------------------------------------------------
// 11. Modal closes ONLY after successful scheduling; stays open with error on failure
// ---------------------------------------------------------------------------
test('11. Scheduling helper returns { ok: false, error } on thrown persistence error so modal stays open', () => {
  const result = scheduleSyllabusTopicTask(buildGuptaPayload('2026-04-16', 120), {
    getTasks: () => [],
    saveTask: () => {
      throw new Error('Storage quota exceeded');
    },
  });

  assert.equal(result.ok, false);
  assert.equal(result.error, 'Storage quota exceeded');
  assert.equal(result.task, undefined);
});

// ---------------------------------------------------------------------------
// 12. No white screen after submission & ErrorBoundary catches lazy dynamic import failures
// ---------------------------------------------------------------------------
test('12. ErrorBoundary protection covers root App, lazy modals (AccountSettingsModal), and catches dynamic import failures', () => {
  const mainSource = fs.readFileSync(path.resolve('src/main.tsx'), 'utf8');
  const appSource = fs.readFileSync(path.resolve('src/App.tsx'), 'utf8');

  assert.match(mainSource, /<FeatureErrorBoundary\s+featureName="Application">/);
  assert.match(appSource, /<FeatureErrorBoundary\s+featureName="Modal">/);
  assert.match(appSource, /<FeatureErrorBoundary\s+featureName="Syllabus Management">/);
  assert.match(appSource, /<FeatureErrorBoundary\s+featureName="Today Tasks">/);

  // Verify FeatureErrorBoundary recognizes AccountSettingsModal dynamic import failure
  const env = installIsolatedBrowserEnv(async () => new Response('{}', { status: 200 }));
  try {
    const dynamicImportErr = new TypeError(
      'Failed to fetch dynamically imported module: https://example.test/src/components/AccountSettingsModal.tsx'
    );
    const derived = FeatureErrorBoundary.getDerivedStateFromError(dynamicImportErr);
    assert.equal(derived.hasError, true);
    assert.equal(derived.isReloading, true);
  } finally {
    env.restore();
  }
});

// ---------------------------------------------------------------------------
// 13 & 14. Existing task/syllabus sync deduplication & zero impact on existing tasks, habits, streaks
// ---------------------------------------------------------------------------
test('13-14. Day items deduplicate linked task vs virtual syllabus item and preserve existing tasks, habits, and streaks', () => {
  const env = installIsolatedBrowserEnv(async () =>
    new Response(JSON.stringify({ success: true }), { status: 200 })
  );

  try {
    seedAuthenticatedUserWithSyllabus('usr_preserve', '2026-04-15');
    const beforeTasks = storageService.getTasks();
    const beforeHabits = storageService.getHabits();
    const beforeStreakRaw = localStorage.getItem('habits_app_streak_protection');

    const { result } = executeAppScheduleFlow(buildGuptaPayload('2026-04-16', 120), '2026-04-15');
    assert.equal(result.ok, true);

    // 13. getDayItems('2026-04-16') must show exactly ONE item for GUPTA DYNASTY (no duplicate virtual syl_task_ item)
    const dayItems = storageService.getDayItems('2026-04-16');
    const guptaItems = dayItems.filter((item) => item.syllabusTopicId === 'topic_gupta_dynasty');
    assert.equal(guptaItems.length, 1, 'Linked task and syllabus topic targetDate must reconcile to a single day item');
    assert.equal(guptaItems[0].id, result.task!.id);
    assert.equal(guptaItems[0].studyDurationMinutes, 120);

    // 14. Existing task, habit, habit logs, and streak data remain completely intact
    const afterTasks = storageService.getTasks();
    const existingTask = afterTasks.find((t) => t.id === 'existing_task_1');
    assert.deepEqual(existingTask, beforeTasks[0]);

    const afterHabits = storageService.getHabits();
    assert.deepEqual(afterHabits, beforeHabits);

    const afterStreakRaw = localStorage.getItem('habits_app_streak_protection');
    assert.equal(afterStreakRaw, beforeStreakRaw);
  } finally {
    env.restore();
  }
});
