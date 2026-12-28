import { describe, it, beforeEach } from 'node:test';
import assert from 'node:assert/strict';
import React from 'react';
import { renderToStaticMarkup } from 'react-dom/server';

const localStorageMock = (() => {
  let store: Record<string, string> = {};
  return {
    getItem: (key: string) => (Object.prototype.hasOwnProperty.call(store, key) ? store[key] : null),
    setItem: (key: string, value: string) => {
      store[key] = String(value);
    },
    removeItem: (key: string) => {
      delete store[key];
    },
    clear: () => {
      store = {};
    },
    getStoreKeys: () => Object.keys(store),
  };
})();

const sessionStorageMock = (() => {
  let store: Record<string, string> = {};
  return {
    getItem: (key: string) => (Object.prototype.hasOwnProperty.call(store, key) ? store[key] : null),
    setItem: (key: string, value: string) => {
      store[key] = String(value);
    },
    removeItem: (key: string) => {
      delete store[key];
    },
    clear: () => {
      store = {};
    },
  };
})();

const dispatchedEvents: Array<{ type: string; detail?: any }> = [];

(global as any).localStorage = localStorageMock;
(global as any).sessionStorage = sessionStorageMock;
(global as any).window = {
  dispatchEvent: (evt: any) => {
    dispatchedEvents.push({ type: evt?.type || 'unknown', detail: evt?.detail });
    return true;
  },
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

let fetchHandler: (url: string, init?: any) => Promise<any> = async () => ({
  ok: true,
  status: 200,
  json: async () => ({ success: true }),
  clone() {
    return this;
  },
});

(global as any).fetch = async (url: string, init?: any) => fetchHandler(String(url), init);

import {
  storageService,
  buildStreakTargetMilestones,
  formatDateKey,
  parseDateKey,
} from '../src/services/storageService';
import { TodayTasksPage } from '../src/components/TodayTasksPage';
import { TopicModal } from '../src/components/syllabus/SyllabusModals';
import { getCurrentIST } from '../src/utils/timeUtils';
import { Task } from '../src/types';

function addDays(dateStr: string, offset: number): string {
  const d = parseDateKey(dateStr);
  d.setDate(d.getDate() + offset);
  return formatDateKey(d);
}

function seedAuthenticatedUser(userId = 'usr_phase9_a', email = 'usera@example.com') {
  storageService.setCurrentUser({ id: userId, email, name: 'Phase 9 Tester' });
  localStorageMock.setItem(
    'habits_app_auth_user',
    JSON.stringify({ userId, email, name: 'Phase 9 Tester' })
  );
  localStorageMock.setItem('habits_app_auth_hint', '1');
}

async function flushAsync(ms = 35): Promise<void> {
  await new Promise((resolve) => setTimeout(resolve, ms));
}

describe('Master Phase 9 — Complete Reliability & Security Regression Suite', () => {
  beforeEach(() => {
    localStorageMock.clear();
    sessionStorageMock.clear();
    dispatchedEvents.length = 0;
    (global as any).navigator.onLine = true;
    fetchHandler = async () => ({
      ok: true,
      status: 200,
      json: async () => ({ success: true }),
      clone() {
        return this;
      },
    });
    storageService.clearUserData();
  });

  it('A1. restoreCarriedForwardTasks (Undo Carry Forward) persists via durable TASK_PENDING_OPS across offline/reload', async () => {
    seedAuthenticatedUser('usr_p9_undo_cf');
    const todayIST = getCurrentIST().dateStr;
    const yesterdayIST = addDays(todayIST, -1);

    const serverTasks = new Map<string, Task>();
    fetchHandler = async (url, init) => {
      const method = (init?.method || 'GET').toUpperCase();
      const body = init?.body ? JSON.parse(init.body) : null;
      if (url === '/api/tasks' && method === 'POST') {
        serverTasks.set(body.id, { ...body });
        return { ok: true, status: 201, json: async () => ({ success: true, task: body }), clone() { return this; } };
      }
      if (url.startsWith('/api/tasks/') && method === 'PUT') {
        const id = decodeURIComponent(url.slice('/api/tasks/'.length));
        serverTasks.set(id, { ...body });
        return { ok: true, status: 200, json: async () => ({ success: true, task: body }), clone() { return this; } };
      }
      if (url === '/api/sync' && method === 'GET') {
        return {
          ok: true,
          status: 200,
          json: async () => ({
            success: true,
            tasks: Array.from(serverTasks.values()),
            habits: [],
            habitCompletions: [],
            taskCompletions: [],
          }),
          clone() { return this; },
        };
      }
      return { ok: true, status: 200, json: async () => ({ success: true }), clone() { return this; } };
    };

    const yTask = storageService.saveTask({
      userId: 'usr_p9_undo_cf',
      title: 'Carry Forward Target',
      category: 'SSC CGL',
      date: yesterdayIST,
      completed: false,
    });
    await flushAsync();
    assert.equal(serverTasks.get(yTask.id)?.scheduledDate, yesterdayIST);

    const moved = storageService.carryForwardTasksToDate([yTask.id], yesterdayIST, todayIST);
    await flushAsync();
    assert.equal(moved.movedCount, 1);
    assert.equal(serverTasks.get(yTask.id)?.scheduledDate, todayIST);

    // Go offline and Undo Carry Forward
    (global as any).navigator.onLine = false;
    const restoredCount = storageService.restoreCarriedForwardTasks(moved.previousDates, todayIST);
    assert.equal(restoredCount, 1);
    assert.equal(
      storageService.hasPendingTaskMutations('usr_p9_undo_cf'),
      true,
      'restoreCarriedForwardTasks must enqueue task:update into durable TASK_PENDING_OPS when offline'
    );
    const pendingOps = storageService.getPendingTaskMutations('usr_p9_undo_cf');
    assert.equal(pendingOps[0].method, 'PUT');
    assert.equal(pendingOps[0].opKey, `task:update:${yTask.id}`);

    // Reconnect and hydrate: server must receive yesterday date before GET overwrites local
    (global as any).navigator.onLine = true;
    await storageService.loadFromServer({ force: true });
    assert.equal(
      serverTasks.get(yTask.id)?.scheduledDate,
      yesterdayIST,
      'Replaying undo carry-forward outbox op must restore yesterday scheduledDate on server'
    );
    assert.equal(storageService.hasPendingTaskMutations('usr_p9_undo_cf'), false);
  });

  it('D1. deleteRevisionSchedule deletes linked revision tasks via durable TASK_PENDING_OPS so deleted tasks do not resurrect', async () => {
    seedAuthenticatedUser('usr_p9_del_rev');
    const todayIST = getCurrentIST().dateStr;
    const yesterdayIST = addDays(todayIST, -1);
    const serverTasks = new Map<string, Task>();

    fetchHandler = async (url, init) => {
      const method = (init?.method || 'GET').toUpperCase();
      const body = init?.body ? JSON.parse(init.body) : null;
      if (url === '/api/tasks' && method === 'POST') {
        serverTasks.set(body.id, { ...body });
        return { ok: true, status: 201, json: async () => ({ success: true, task: body }), clone() { return this; } };
      }
      if (url.startsWith('/api/tasks/') && method === 'DELETE') {
        const id = decodeURIComponent(url.slice('/api/tasks/'.length));
        serverTasks.delete(id);
        return { ok: true, status: 200, json: async () => ({ success: true }), clone() { return this; } };
      }
      if (url === '/api/sync' && method === 'GET') {
        return {
          ok: true,
          status: 200,
          json: async () => ({
            success: true,
            tasks: Array.from(serverTasks.values()),
            habits: [],
            habitCompletions: [],
            taskCompletions: [],
          }),
          clone() { return this; },
        };
      }
      return { ok: true, status: 200, json: async () => ({ success: true }), clone() { return this; } };
    };

    const sched = storageService.createTopicRevision({
      subject: 'History',
      topic: 'Mughal Architecture',
      learnedDate: yesterdayIST,
    });
    storageService.syncRevisionTasksForDate(todayIST, { persist: true });
    await flushAsync();

    const createdRevTask = storageService.getTasks().find((t) => t.revisionScheduleId === sched.id)!;
    assert.ok(createdRevTask, 'Expected materialized revision task');
    assert.ok(serverTasks.has(createdRevTask.id), 'Expected revision task on mock server');

    // Go offline and delete revision schedule
    (global as any).navigator.onLine = false;
    const deleted = storageService.deleteRevisionSchedule(sched.id);
    assert.equal(deleted, true);
    assert.equal(
      storageService.hasPendingTaskMutations('usr_p9_del_rev'),
      true,
      'deleteRevisionSchedule must enqueue task:delete into durable outbox'
    );

    // Reconnect and sync -> linked revision task must be deleted on server and not resurrect
    (global as any).navigator.onLine = true;
    await storageService.loadFromServer({ force: true });
    assert.equal(serverTasks.has(createdRevTask.id), false, 'Linked revision task must be deleted from server');
    assert.equal(
      storageService.getTasks().some((t) => t.id === createdRevTask.id),
      false,
      'Deleted revision task must not resurrect after loadFromServer'
    );
  });

  it('E1. 401 session expiry preserves user-scoped TASK & SYLLABUS outboxes for same-user re-login while purging on logout or user-switch', async () => {
    seedAuthenticatedUser('usr_p9_user_a', 'usera@example.com');
    const todayIST = getCurrentIST().dateStr;

    const serverTasksA = new Map<string, Task>();
    const serverPlansA = new Map<string, any>();
    let rejectWith401 = false;

    fetchHandler = async (url, init) => {
      const method = (init?.method || 'GET').toUpperCase();
      const body = init?.body ? JSON.parse(init.body) : null;
      if (rejectWith401 && url !== '/api/auth/logout') {
        return {
          ok: false,
          status: 401,
          json: async () => ({ success: false, error: 'Session expired' }),
          clone() { return this; },
        };
      }
      if (url === '/api/tasks' && method === 'POST') {
        serverTasksA.set(body.id, { ...body });
        return { ok: true, status: 201, json: async () => ({ success: true, task: body }), clone() { return this; } };
      }
      if (url === '/api/syllabus' && method === 'POST') {
        serverPlansA.set(body.id, { ...body, subjects: body.subjects || [] });
        return { ok: true, status: 201, json: async () => ({ success: true, plan: serverPlansA.get(body.id) }), clone() { return this; } };
      }
      if (url === '/api/sync' && method === 'GET') {
        return {
          ok: true,
          status: 200,
          json: async () => ({
            success: true,
            tasks: Array.from(serverTasksA.values()),
            habits: [],
            habitCompletions: [],
            taskCompletions: [],
          }),
          clone() { return this; },
        };
      }
      if (url === '/api/syllabus' && method === 'GET') {
        return {
          ok: true,
          status: 200,
          json: async () => ({ success: true, plans: Array.from(serverPlansA.values()) }),
          clone() { return this; },
        };
      }
      return { ok: true, status: 200, json: async () => ({ success: true }), clone() { return this; } };
    };

    // Enqueue a task + syllabus edit right as JWT expires (401)
    rejectWith401 = true;
    const offlineTask = storageService.saveTask({
      userId: 'usr_p9_user_a',
      title: 'Survive 401 Reauth Task',
      category: 'SSC CGL',
      date: todayIST,
      completed: false,
    });
    storageService.saveSyllabusPlan({
      title: 'Survive 401 Plan',
      description: 'Auth expiry test plan',
      targetExam: 'SSC',
    });
    await flushAsync();

    assert.equal(storageService.hasPendingTaskMutations('usr_p9_user_a'), true, '401 must preserve TASK_PENDING_OPS');
    assert.equal(storageService.hasPendingSyllabusMutations('usr_p9_user_a'), true, '401 must preserve SYLLABUS_PENDING_OPS');

    // Simulate App session expiration cleanup (preserveOutboxes: true)
    storageService.clearUserData({ preserveOutboxes: true });

    assert.equal(storageService.getTasks().length, 0, 'Cached tasks must be cleared on session expiry');
    assert.equal(storageService.getPreservedOutboxOwnerId(), 'usr_p9_user_a');
    assert.equal(storageService.hasPendingTaskMutations('usr_p9_user_a'), true, 'clearUserData({ preserveOutboxes: true }) must keep TASK_PENDING_OPS');
    assert.equal(storageService.hasPendingSyllabusMutations('usr_p9_user_a'), true, 'clearUserData({ preserveOutboxes: true }) must keep SYLLABUS_PENDING_OPS');

    // Same user logs back in with fresh session
    rejectWith401 = false;
    seedAuthenticatedUser('usr_p9_user_a', 'usera@example.com');
    await storageService.loadFromServer({ force: true });
    await storageService.syncSyllabusFromServer({ force: true });

    assert.equal(serverTasksA.has(offlineTask.id), true, 'Queued task must replay and persist after same-user re-login');
    assert.equal(Array.from(serverPlansA.values()).some((p) => p.title === 'Survive 401 Plan'), true, 'Queued syllabus plan must replay after same-user re-login');
    assert.equal(storageService.hasPendingTaskMutations('usr_p9_user_a'), false);
    assert.equal(storageService.hasPendingSyllabusMutations('usr_p9_user_a'), false);
    assert.equal(storageService.getPreservedOutboxOwnerId(), null);

    // Now test user-switch isolation: User A expires with pending op -> User B logs in -> User A outbox MUST be purged!
    rejectWith401 = true;
    storageService.saveTask({
      userId: 'usr_p9_user_a',
      title: 'User A Private Offline Task',
      category: 'SSC CGL',
      date: todayIST,
      completed: false,
    });
    storageService.saveSyllabusPlan({ title: 'User A Private Plan', description: 'Private' });
    await flushAsync();
    storageService.clearUserData({ preserveOutboxes: true });

    assert.equal(storageService.hasPendingTaskMutations('usr_p9_user_a'), true);
    assert.equal(storageService.hasPendingSyllabusMutations('usr_p9_user_a'), true);

    seedAuthenticatedUser('usr_p9_user_b', 'userb@example.com');
    assert.equal(storageService.hasPendingTaskMutations('usr_p9_user_a'), false, 'Switching to User B must purge User A task outbox');
    assert.equal(storageService.hasPendingSyllabusMutations('usr_p9_user_a'), false, 'Switching to User B must purge User A syllabus outbox');
    assert.equal(storageService.getPreservedOutboxOwnerId(), null);

    // Explicit logout (clearUserData() with default args) must purge even pending ops
    rejectWith401 = true;
    storageService.saveTask({
      userId: 'usr_p9_user_b',
      title: 'User B Task Before Logout',
      category: 'SSC CGL',
      date: todayIST,
      completed: false,
    });
    await flushAsync();
    assert.equal(storageService.hasPendingTaskMutations('usr_p9_user_b'), true);
    storageService.clearUserData();
    assert.equal(storageService.hasPendingTaskMutations('usr_p9_user_b'), false, 'Explicit logout clearUserData() must purge all outboxes');
  });

  it('E2. Workbox HTTP 202 { offline: true, queued: true } keeps BOTH TASK_PENDING_OPS and SYLLABUS_PENDING_OPS intact until server confirms 200/201', async () => {
    seedAuthenticatedUser('usr_p9_wb202');
    const todayIST = getCurrentIST().dateStr;
    let simulateWorkbox202 = true;
    let serverSavedTask = false;
    let serverSavedPlan = false;

    fetchHandler = async (url, init) => {
      const method = (init?.method || 'GET').toUpperCase();
      const body = init?.body ? JSON.parse(init.body) : null;
      if (simulateWorkbox202 && (method === 'POST' || method === 'PUT' || method === 'PATCH')) {
        return {
          ok: true,
          status: 202,
          json: async () => ({ success: true, offline: true, queued: true }),
          clone() { return this; },
        };
      }
      if (url === '/api/tasks' && method === 'POST') {
        serverSavedTask = true;
        return { ok: true, status: 201, json: async () => ({ success: true, task: body }), clone() { return this; } };
      }
      if (url === '/api/syllabus' && method === 'POST') {
        serverSavedPlan = true;
        return { ok: true, status: 201, json: async () => ({ success: true, plan: body }), clone() { return this; } };
      }
      return { ok: true, status: 200, json: async () => ({ success: true }), clone() { return this; } };
    };

    storageService.saveTask({
      userId: 'usr_p9_wb202',
      title: 'Workbox Queued Task',
      category: 'Technical',
      date: todayIST,
      completed: false,
    });
    storageService.saveSyllabusPlan({
      title: 'Workbox Queued Syllabus',
      description: 'Offline Workbox test',
    });
    await flushAsync();

    assert.equal(storageService.hasPendingTaskMutations('usr_p9_wb202'), true, 'Workbox 202 must keep TASK_PENDING_OPS queued');
    assert.equal(storageService.hasPendingSyllabusMutations('usr_p9_wb202'), true, 'Workbox 202 must keep SYLLABUS_PENDING_OPS queued');
    assert.equal(serverSavedTask, false);
    assert.equal(serverSavedPlan, false);

    // Flush while Workbox 202 is still active must NOT drop syllabus queue either
    const flushWhile202 = await storageService.flushPendingSyllabusMutations();
    assert.equal(flushWhile202, false);
    assert.equal(storageService.hasPendingSyllabusMutations('usr_p9_wb202'), true);

    // Once real network/server responds 201, replay completes cleanly
    simulateWorkbox202 = false;
    await storageService.flushPendingTaskMutations();
    await storageService.flushPendingSyllabusMutations();
    assert.equal(serverSavedTask, true);
    assert.equal(serverSavedPlan, true);
    assert.equal(storageService.hasPendingTaskMutations('usr_p9_wb202'), false);
    assert.equal(storageService.hasPendingSyllabusMutations('usr_p9_wb202'), false);
  });

  it('A2. loadFromServer merge preserves pending local task while accepting fresher server updates on unrelated tasks', async () => {
    seedAuthenticatedUser('usr_p9_merge');
    const todayIST = getCurrentIST().dateStr;

    const syncedTask: Task = {
      id: 'task_unrelated_server_newer',
      userId: 'usr_p9_merge',
      title: 'Old Title',
      category: 'SSC CGL',
      date: todayIST,
      scheduledDate: todayIST,
      completed: false,
      status: 'pending',
      createdAt: '2026-12-01T10:00:00.000Z',
      updatedAt: '2026-12-01T10:00:00.000Z',
    };
    localStorageMock.setItem('habits_app_tasks', JSON.stringify([syncedTask]));

    // Offline create Task A (so TASK_PENDING_OPS is non-empty when loadFromServer runs)
    (global as any).navigator.onLine = false;
    const pendingLocalTask = storageService.saveTask({
      userId: 'usr_p9_merge',
      title: 'Pending Local Task A',
      category: 'SSC CGL',
      date: todayIST,
      completed: false,
    });

    // Server returns fresher Task B (500 on POST /api/tasks so Task A stays pending, 200 on GET /api/sync)
    (global as any).navigator.onLine = true;
    fetchHandler = async (url, init) => {
      const method = (init?.method || 'GET').toUpperCase();
      if (url === '/api/tasks' && method === 'POST') {
        return { ok: false, status: 503, json: async () => ({ success: false, error: 'Retry later' }), clone() { return this; } };
      }
      if (url === '/api/sync' && method === 'GET') {
        return {
          ok: true,
          status: 200,
          json: async () => ({
            success: true,
            tasks: [
              {
                ...syncedTask,
                title: 'Updated On Server By Other Device',
                updatedAt: '2026-12-08T12:00:00.000Z',
              },
            ],
            habits: [],
            habitCompletions: [],
            taskCompletions: [],
          }),
          clone() { return this; },
        };
      }
      return { ok: true, status: 200, json: async () => ({ success: true }), clone() { return this; } };
    };

    await storageService.loadFromServer({ force: true });
    const mergedTasks = storageService.getTasks();
    assert.ok(mergedTasks.some((t) => t.id === pendingLocalTask.id), 'Pending local task A must survive loadFromServer');
    const mergedB = mergedTasks.find((t) => t.id === syncedTask.id);
    assert.equal(
      mergedB?.title,
      'Updated On Server By Other Device',
      'Fresher server update for unrelated task B must not be overwritten by stale local snapshot'
    );
  });

  it('B1 & F1. TodayTasksPage renders Today + Overdue syllabus topics without future leakage or duplicates, app-open adds 0 streak/activity, and no legacy meditation achievement exists', async () => {
    seedAuthenticatedUser('usr_p9_ui_streak');
    const todayIST = getCurrentIST().dateStr;
    const yesterdayIST = addDays(todayIST, -1);
    const tomorrowIST = addDays(todayIST, 1);

    // App open with empty data creates zero completions / zero streak
    await storageService.loadFromServer({ force: true });
    const cleanStats = storageService.calculateStats(todayIST);
    const cleanStreak = storageService.getStreakStatus(todayIST);
    assert.equal(cleanStats.completedToday, 0);
    assert.equal(cleanStats.currentStreak, 0);
    assert.equal(cleanStreak.currentStreak, 0);

    // Milestones must NEVER include legacy "Complete 7 day meditation"
    const milestones = buildStreakTargetMilestones(0, 0, []);
    assert.deepEqual(
      milestones.map((m) => m.title),
      ['Week Warrior', 'Consistency Champion', 'Monthly Legend']
    );
    assert.equal(
      JSON.stringify(milestones).toLowerCase().includes('complete 7 day meditation'),
      false,
      'Legacy "Complete 7 day meditation" milestone must not exist'
    );

    const plan = storageService.saveSyllabusPlan({ title: 'CGL Tier 2', description: 'Phase 9 UI check' });
    const subject = storageService.addSubjectToPlan(plan.id, { name: 'Quant', color: '#4f46e5' })!;
    const chapter = storageService.addChapterToSubject(plan.id, subject.id, { name: 'Geometry' })!;

    storageService.addTopicToChapter(plan.id, subject.id, chapter.id, { name: 'Triangles Today', targetDate: todayIST });
    storageService.addTopicToChapter(plan.id, subject.id, chapter.id, { name: 'Circles Overdue', targetDate: yesterdayIST });
    storageService.addTopicToChapter(plan.id, subject.id, chapter.id, { name: 'Trigonometry Future', targetDate: tomorrowIST });

    const todayItems = storageService.getDayItems(todayIST);
    const html = renderToStaticMarkup(
      React.createElement(TodayTasksPage, {
        todayDate: todayIST,
        items: todayItems,
        streakStatus: cleanStreak,
        onToggleTask: () => {},
        onAddTask: () => {},
        onEditTask: () => {},
        onDeleteTask: () => {},
        onSwitchToCalendar: () => {},
      })
    );

    assert.ok(html.includes('Study: Triangles Today'), 'Today syllabus topic must render in TodayTasksPage');
    assert.ok(html.includes('Study: Circles Overdue'), 'Overdue syllabus topic must render in TodayTasksPage');
    assert.ok(html.includes('Overdue'), 'Overdue badge must render for overdue syllabus topic');
    assert.equal(
      todayItems.some((i) => i.title.includes('Trigonometry Future')),
      false,
      'Future syllabus topic must NOT be included in scheduled Today day items'
    );
    const suggestedSectionMarker = html.indexOf('Suggested');
    const scheduledListHtml = suggestedSectionMarker !== -1 ? html.slice(0, suggestedSectionMarker) : html;
    assert.equal(
      scheduledListHtml.includes('Trigonometry Future'),
      false,
      'Future syllabus topic must NOT render in the scheduled Today task list'
    );
    assert.ok(
      html.includes('Trigonometry Future'),
      'Suggested Queue may recommend upcoming incomplete syllabus topics'
    );
    assert.equal(
      todayItems.filter((i) => i.title === 'Study: Triangles Today').length,
      1,
      'No duplicate syllabus tasks on TodayTasksPage'
    );

    // Verify clean new TopicModal markup still resets cleanly
    const cleanModalHtml = renderToStaticMarkup(
      React.createElement(TopicModal, {
        isOpen: true,
        onClose: () => {},
        onSave: async () => ({ success: true }),
        chapterName: 'Geometry',
        editingTopic: null,
      })
    );
    assert.ok(cleanModalHtml.includes('Add Topic'));
    assert.equal(cleanModalHtml.includes('Triangles Today'), false);
  });

  it('A3. Delete + Restore Task Snapshot persists reliably via TASK_PENDING_OPS', async () => {
    seedAuthenticatedUser('usr_p9_undo_del');
    const todayIST = getCurrentIST().dateStr;
    const serverTasks = new Map<string, Task>();

    fetchHandler = async (url, init) => {
      const method = (init?.method || 'GET').toUpperCase();
      const body = init?.body ? JSON.parse(init.body) : null;
      if (url === '/api/tasks' && method === 'POST') {
        serverTasks.set(body.id, { ...body });
        return { ok: true, status: 201, json: async () => ({ success: true, task: body }), clone() { return this; } };
      }
      if (url.startsWith('/api/tasks/') && method === 'DELETE') {
        const id = decodeURIComponent(url.slice('/api/tasks/'.length));
        serverTasks.delete(id);
        return { ok: true, status: 200, json: async () => ({ success: true }), clone() { return this; } };
      }
      return { ok: true, status: 200, json: async () => ({ success: true }), clone() { return this; } };
    };

    const task = storageService.saveTask({
      userId: 'usr_p9_undo_del',
      title: 'Undo Delete Durable Task',
      category: 'Technical',
      date: todayIST,
      completed: false,
    });
    await flushAsync();
    assert.equal(serverTasks.has(task.id), true);

    const snapshot = storageService.captureTaskSnapshot(task.id)!;
    assert.ok(snapshot);
    assert.equal(storageService.deleteTask(task.id, todayIST), true);
    await flushAsync();
    assert.equal(serverTasks.has(task.id), false);

    storageService.restoreTaskSnapshot(snapshot);
    await flushAsync();
    assert.equal(serverTasks.has(task.id), true, 'Restored task snapshot must persist back to server');
  });
});
