import test from 'node:test';
import assert from 'node:assert/strict';
import React from 'react';
import { renderToStaticMarkup } from 'react-dom/server';
import fs from 'node:fs';
import path from 'node:path';
import express from 'express';
import jwt from 'jsonwebtoken';
import { randomBytes } from 'node:crypto';
import type { AddressInfo } from 'node:net';
import { ZenFocusMode } from '../src/components/ZenFocusMode.tsx';
import { storageService } from '../src/services/storageService.ts';
import { getCurrentIST } from '../src/utils/timeUtils.ts';
import { taskRouter } from '../server/routes/taskRoutes.ts';
import { habitRouter } from '../server/routes/habitRoutes.ts';
import type { ActiveFocusTimerState, DailySummaryItem, Task, Habit } from '../src/types.ts';

function installMockBrowserEnv(baseUrl: string, token: string, online: boolean = true) {
  const store = new Map<string, string>();
  const mockStorage = {
    getItem: (key: string) => (store.has(key) ? store.get(key)! : null),
    setItem: (key: string, value: string) => {
      store.set(key, String(value));
    },
    removeItem: (key: string) => {
      store.delete(key);
    },
    clear: () => {
      store.clear();
    },
    key: (idx: number) => Array.from(store.keys())[idx] ?? null,
    get length() {
      return store.size;
    },
  };
  store.set('habits_app_jwt_token', token);
  store.set('habits_app_user', JSON.stringify({ id: 'u_focus_sync', name: 'Focus Tester', email: 'focus@example.test', createdAt: new Date().toISOString() }));

  const prevWindow = (globalThis as any).window;
  const prevLocalStorage = (globalThis as any).localStorage;
  const prevNavigator = (globalThis as any).navigator;
  const prevFetch = globalThis.fetch;

  (globalThis as any).window = {
    localStorage: mockStorage,
    dispatchEvent: () => true,
  };
  (globalThis as any).localStorage = mockStorage;
  Object.defineProperty(globalThis, 'navigator', {
    value: { onLine: online },
    configurable: true,
    writable: true,
  });

  const realFetch = prevFetch;
  const fetchCalls: Array<{ url: string; method: string }> = [];
  globalThis.fetch = (async (input: any, init?: RequestInit) => {
    const rawUrl = typeof input === 'string' ? input : input?.url || String(input);
    const fullUrl = rawUrl.startsWith('/') ? `${baseUrl}${rawUrl}` : rawUrl;
    fetchCalls.push({ url: rawUrl, method: (init?.method || 'GET').toUpperCase() });
    return realFetch(fullUrl, init);
  }) as typeof fetch;

  return {
    store,
    fetchCalls,
    restore: () => {
      globalThis.fetch = prevFetch;
      if (prevWindow === undefined) delete (globalThis as any).window;
      else (globalThis as any).window = prevWindow;
      if (prevLocalStorage === undefined) delete (globalThis as any).localStorage;
      else (globalThis as any).localStorage = prevLocalStorage;
      if (prevNavigator !== undefined) {
        Object.defineProperty(globalThis, 'navigator', {
          value: prevNavigator,
          configurable: true,
          writable: true,
        });
      }
    },
  };
}

test('Issue 1: Zen Deep Work fullscreen renders viewport-responsive desktop layout without background-tap exit', () => {
  const baseTimer: ActiveFocusTimerState = {
    sessionId: 'foc_fs_1',
    status: 'running',
    mode: '50/10',
    focusMinutes: 50,
    breakMinutes: 10,
    totalSeconds: 3000,
    remainingSeconds: 2999,
    elapsedSeconds: 1,
    targetEndTime: Date.now() + 2999000,
    lastTickAt: Date.now(),
    startedAt: new Date().toISOString(),
    taskId: 'task_fs_1',
    taskTitle: 'Quant Geometry Drill',
    taskCategory: 'Quant',
    isHabit: false,
    isBreakPhase: false,
    autoMarkTaskComplete: true,
  };

  const tasks: DailySummaryItem[] = [
    {
      id: 'task_fs_1',
      title: 'Quant Geometry Drill',
      category: 'Quant',
      completed: false,
      isHabit: false,
    },
  ];

  const html = renderToStaticMarkup(
    React.createElement(ZenFocusMode, {
      isOpen: true,
      onClose: () => {},
      timerState: baseTimer,
      onStart: () => {},
      onPause: () => {},
      onResume: () => {},
      onStop: () => {},
      onComplete: () => {},
      onStartBreak: () => {},
      onResumeFocus: () => {},
      soundEnabled: true,
      onToggleSound: () => {},
      todayTasks: tasks,
      todayDate: getCurrentIST().dateStr,
      initialMinimalFullscreen: true,
    })
  );

  // Obsidian Void background + emerald digits + viewport-responsive clamp scaling up to 21rem on desktop
  assert.match(html, /id="zen-minimal-fullscreen-timer"/);
  assert.match(html, /bg-black/);
  assert.match(html, /h-\[100dvh\]/);
  assert.match(html, /text-\[clamp\(4\.25rem,min\(22vw,36dvh\),21rem\)\]/);
  assert.match(html, /text-emerald-400/);
  assert.match(html, /49:59/);

  // Comfortable desktop button sizing and 3-column symmetric controls
  assert.match(html, /id="fullscreen-timer-controls"/);
  assert.match(html, /grid grid-cols-3/);
  assert.match(html, /lg:max-w-3xl/);
  assert.match(html, /lg:min-h-\[64px\]/);
  assert.match(html, /xl:min-h-\[72px\]/);
  assert.match(html, /id="fullscreen-exit-btn"/);

  // No misleading background-tap tooltip or cursor-pointer on backdrop
  assert.doesNotMatch(html, /Tap background or press Esc to exit fullscreen/);
  const rootMatch = html.match(/<div id="zen-minimal-fullscreen-timer"[^>]*>/);
  assert.ok(rootMatch, 'Root fullscreen container must exist');
  assert.doesNotMatch(rootMatch[0], /cursor-pointer/);

  // Long (>1h) timer scales smoothly to prevent horizontal overflow
  const longHtml = renderToStaticMarkup(
    React.createElement(ZenFocusMode, {
      isOpen: true,
      onClose: () => {},
      timerState: { ...baseTimer, remainingSeconds: 5400, totalSeconds: 5400 },
      onStart: () => {},
      onPause: () => {},
      onResume: () => {},
      onStop: () => {},
      onComplete: () => {},
      onStartBreak: () => {},
      onResumeFocus: () => {},
      soundEnabled: true,
      onToggleSound: () => {},
      todayTasks: tasks,
      todayDate: getCurrentIST().dateStr,
      initialMinimalFullscreen: true,
    })
  );
  assert.match(longHtml, /1:30:00/);
  assert.match(longHtml, /text-\[clamp\(3\.25rem,min\(16vw,32dvh\),17rem\)\]/);

  // Source verification: #zen-minimal-fullscreen-timer has no onClick backdrop exit
  const zenSource = fs.readFileSync(path.resolve(process.cwd(), 'src/components/ZenFocusMode.tsx'), 'utf8');
  const fsBlockStart = zenSource.indexOf('id="zen-minimal-fullscreen-timer"');
  const fsBlockSnippet = zenSource.slice(fsBlockStart, fsBlockStart + 350);
  assert.doesNotMatch(fsBlockSnippet, /onClick=/, 'Fullscreen background container must not exit on click');
});

test('Issue 2 & 3: Complete button synchronizes exact task & habit by ID, persists to backend, prevents duplicates, and rolls back on API failure', async () => {
  const prevSecret = process.env.JWT_SECRET;
  process.env.JWT_SECRET = randomBytes(32).toString('hex');

  const today = getCurrentIST().dateStr;
  let forceFailTaskPatch = false;

  const app = express();
  app.use(express.json());
  app.use((req, res, next) => {
    if (forceFailTaskPatch && req.method === 'PATCH' && req.path.includes('/api/tasks/') && req.path.endsWith('/complete')) {
      return res.status(500).json({ success: false, error: 'Simulated database write error' });
    }
    next();
  });
  app.use('/api/tasks', taskRouter);
  app.use('/api/habits', habitRouter);
  app.post('/api/sync', (_req, res) => res.json({ success: true }));

  const server = await new Promise<import('node:http').Server>((resolve) => {
    const s = app.listen(0, '127.0.0.1', () => resolve(s));
  });

  const { port } = server.address() as AddressInfo;
  const baseUrl = `http://127.0.0.1:${port}`;
  const token = jwt.sign(
    { userId: 'u_focus_sync', email: 'focus@example.test', role: 'user' },
    process.env.JWT_SECRET,
    { expiresIn: '5m' }
  );

  const env = installMockBrowserEnv(baseUrl, token, true);

  try {
    const now = new Date().toISOString();
    const taskTarget: Task = {
      id: 'task_exact_1',
      userId: 'u_focus_sync',
      title: 'Solve 50 Trigonometry Questions',
      category: 'Quant',
      date: today,
      scheduledDate: today,
      completed: false,
      status: 'pending',
      recurringSchedule: 'none',
      createdAt: now,
      updatedAt: now,
    };
    const taskSameTitleDifferentId: Task = {
      id: 'task_unrelated_2',
      userId: 'u_focus_sync',
      title: 'Solve 50 Trigonometry Questions',
      category: 'Quant',
      date: today,
      scheduledDate: today,
      completed: false,
      status: 'pending',
      recurringSchedule: 'none',
      createdAt: now,
      updatedAt: now,
    };
    const taskFailTest: Task = {
      id: 'task_rollback_3',
      userId: 'u_focus_sync',
      title: 'English Mock Review',
      category: 'English',
      date: today,
      scheduledDate: today,
      completed: false,
      status: 'pending',
      recurringSchedule: 'none',
      createdAt: now,
      updatedAt: now,
    };
    const habitTarget: Habit = {
      id: 'habit_exact_1',
      userId: 'u_focus_sync',
      name: 'Daily Vocabulary Drill',
      category: 'English',
      frequency: 'daily',
      active: true,
      startDate: today,
      createdAt: now,
    };

    env.store.set('habits_app_tasks', JSON.stringify([taskTarget, taskSameTitleDifferentId, taskFailTest]));
    env.store.set('habits_app_task_completions', JSON.stringify([]));
    env.store.set('habits_app_habits', JSON.stringify([habitTarget]));
    env.store.set('habits_app_habit_completions', JSON.stringify([]));

    // 1. Completing taskTarget (even before it exists on server -> 404 -> POST /api/tasks -> retry PATCH)
    let optimisticTriggered = false;
    const res1 = await storageService.completeLinkedItemWithVerification(
      'task_exact_1',
      false,
      today,
      () => {
        optimisticTriggered = true;
        // Optimistic state must already show checkbox checked before server responds
        const midItems = storageService.getDayItems(today);
        const midTarget = midItems.find((i) => i.id === 'task_exact_1');
        assert.equal(midTarget?.completed, true);
      }
    );

    assert.equal(optimisticTriggered, true);
    assert.equal(res1.ok, true);
    assert.equal(res1.changed, true);

    // Verify Today's Tasks & stats reflect completion, and identical-title unrelated task stays UNCHECKED!
    const itemsAfter = storageService.getDayItems(today);
    assert.equal(itemsAfter.find((i) => i.id === 'task_exact_1')?.completed, true);
    assert.equal(itemsAfter.find((i) => i.id === 'task_unrelated_2')?.completed, false);
    assert.equal(itemsAfter.find((i) => i.id === 'task_rollback_3')?.completed, false);

    // Verify persistence on backend via GET /api/tasks (simulating page refresh / re-login)
    const serverTasksRes = await fetch(`${baseUrl}/api/tasks`, {
      headers: { Authorization: `Bearer ${token}` },
    });
    const serverTasksBody: any = await serverTasksRes.json();
    const persistedTask = serverTasksBody.tasks.find((t: any) => t.id === 'task_exact_1');
    assert.ok(persistedTask, 'Completed task must persist on backend');
    assert.equal(persistedTask.completed, true);
    assert.equal(persistedTask.status, 'completed');

    // 2. Repeated completion call on same task must be idempotent (zero duplicate TaskCompletion records)
    const resDup = await storageService.completeLinkedItemWithVerification('task_exact_1', false, today);
    assert.equal(resDup.ok, true);
    assert.equal(resDup.changed, false);
    const taskComps = storageService.getTaskCompletions().filter((c) => c.taskId === 'task_exact_1' && c.date === today);
    assert.equal(taskComps.length, 1, 'Must never create duplicate TaskCompletion records');

    // 3. Habit linked via DailySummaryItem prefixed ID ("h_item_habit_exact_1") normalizes to real habitId and checks checkbox
    const resHabit = await storageService.completeLinkedItemWithVerification('h_item_habit_exact_1', true, today);
    assert.equal(resHabit.ok, true);
    assert.equal(resHabit.changed, true);

    const itemsAfterHabit = storageService.getDayItems(today);
    assert.equal(itemsAfterHabit.find((i) => i.habitId === 'habit_exact_1')?.completed, true);

    // Re-completing same habit must NOT uncheck it and must NOT create duplicates!
    const resHabitDup = await storageService.completeLinkedItemWithVerification('h_item_habit_exact_1', true, today);
    assert.equal(resHabitDup.ok, true);
    assert.equal(resHabitDup.changed, false);
    assert.equal(
      storageService.getDayItems(today).find((i) => i.habitId === 'habit_exact_1')?.completed,
      true,
      'Completing an already-checked habit must remain checked'
    );
    const habitComps = storageService.getHabitCompletions().filter((c) => c.habitId === 'habit_exact_1' && c.date === today);
    assert.equal(habitComps.length, 1, 'Must never create duplicate HabitCompletion records');

    // 4. Focus session with no linked task leaves all remaining tasks untouched
    const resNoTask = await storageService.completeLinkedItemWithVerification('', false, today);
    assert.equal(resNoTask.ok, true);
    assert.equal(resNoTask.changed, false);
    assert.equal(storageService.getDayItems(today).find((i) => i.id === 'task_unrelated_2')?.completed, false);

    // 5. Server API error rolls back optimistic local state cleanly and returns understandable error
    forceFailTaskPatch = true;
    const resFail = await storageService.completeLinkedItemWithVerification('task_rollback_3', false, today);
    assert.equal(resFail.ok, false);
    assert.equal(resFail.reverted, true);
    assert.match(resFail.error || '', /Simulated database write error/);

    // Verify checkbox was rolled back to false!
    assert.equal(
      storageService.getDayItems(today).find((i) => i.id === 'task_rollback_3')?.completed,
      false,
      'Task must be rolled back to uncompleted when server update fails'
    );
    assert.equal(
      storageService.getTaskCompletions().some((c) => c.taskId === 'task_rollback_3'),
      false,
      'TaskCompletion record must be rolled back when server update fails'
    );
  } finally {
    env.restore();
    await new Promise<void>((resolve) => server.close(() => resolve()));
    if (prevSecret === undefined) delete process.env.JWT_SECRET;
    else process.env.JWT_SECRET = prevSecret;
  }
});
