import { describe, it, beforeEach, afterEach } from 'node:test';
import assert from 'node:assert/strict';
import http from 'node:http';
import express from 'express';
import cookieParser from 'cookie-parser';
import React from 'react';
import { renderToStaticMarkup } from 'react-dom/server';

// ============================================================================
// Mock Browser Globals BEFORE Importing Client Modules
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

const dispatchedEvents: Array<{ type: string; detail: any }> = [];
const windowListeners = new Map<string, Set<(e: any) => void>>();

(global as any).localStorage = localStorageMock;
(global as any).sessionStorage = sessionStorageMock;
(global as any).window = {
  dispatchEvent: (evt: any) => {
    if (evt?.type) {
      dispatchedEvents.push({ type: evt.type, detail: evt.detail });
      const set = windowListeners.get(evt.type);
      if (set) {
        for (const fn of set) fn(evt);
      }
    }
    return true;
  },
  addEventListener: (type: string, fn: (e: any) => void) => {
    if (!windowListeners.has(type)) windowListeners.set(type, new Set());
    windowListeners.get(type)!.add(fn);
  },
  removeEventListener: (type: string, fn: (e: any) => void) => {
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

import { deduplicateCategories } from '../shared/categoryUtils.ts';
import { computeCanonicalStreak, shiftDateKey } from '../src/utils/streakEngine.ts';
import {
  splitFocusIntervalAcrossMidnight,
  buildSplitFocusSessions,
  getNextISTMidnightMs,
} from '../src/utils/focusMidnightSplit.ts';
import {
  validateTaskCompletionSync,
  validateSyncCompletionDates,
} from '../server/utils/dateValidation.ts';
import { storageService } from '../src/services/storageService.ts';
import { ZenFocusMode } from '../src/components/ZenFocusMode.tsx';
import { syncRouter } from '../server/routes/syncRoutes.ts';
import { authService } from '../server/services/authService.ts';
import { dbService } from '../server/services/dbService.ts';
import { getCurrentIST } from '../src/utils/timeUtils.ts';
import type { ActiveFocusTimerState, CategoryItem, FocusSession, Task } from '../src/types.ts';

function makeAuthToken(userId: string) {
  return authService.issueToken({
    userId,
    email: `${userId}@test.local`,
    name: 'Master Audit User',
    role: 'user',
  });
}

function seedAuth(userId: string) {
  localStorageMock.setItem(
    'habits_app_auth_user',
    JSON.stringify({ userId, name: 'Master Audit User', email: `${userId}@test.local` })
  );
  localStorageMock.setItem('habits_app_auth_hint', '1');
  storageService.setCurrentUser({
    id: userId,
    name: 'Master Audit User',
    email: `${userId}@test.local`,
  });
}

async function withSyncExpress(fn: (baseUrl: string) => Promise<void>): Promise<void> {
  const app = express();
  app.use(express.json({ limit: '5mb' }));
  app.use(cookieParser());
  app.use('/api/sync', syncRouter);

  const server = http.createServer(app);
  await new Promise<void>((resolve) => server.listen(0, '127.0.0.1', resolve));
  const addr = server.address() as { port: number };
  const baseUrl = `http://127.0.0.1:${addr.port}`;
  try {
    await fn(baseUrl);
  } finally {
    await new Promise<void>((resolve, reject) => server.close((e) => (e ? reject(e) : resolve())));
  }
}

async function flushAsync(ms = 30) {
  await new Promise((r) => setTimeout(r, ms));
}

describe('Master Audit Reliability Suite — Categories, Historical Integrity, Streaks, Focus Mode, Midnight Split & Sync', () => {
  beforeEach(() => {
    storageService.clearUserData();
    localStorageMock.clear();
    sessionStorageMock.clear();
    dispatchedEvents.length = 0;
    mockFetchHandler = null;
    (navigator as any).onLine = true;
  });

  afterEach(() => {
    mockFetchHandler = null;
    storageService.clearUserData();
  });

  // ==========================================================================
  // 1. CATEGORIES (DEDUPLICATION & SYNC)
  // ==========================================================================
  describe('1. Category Deduplication & Concurrency Safety', () => {
    it('collapses duplicate English and Personal Learning categories deterministically', () => {
      const dirty: CategoryItem[] = [
        { id: 'cat_1', name: 'English', icon: '📘', color: '#3b82f6' },
        { id: 'cat_2', name: '  english  ', icon: '📘', color: '#2563eb' },
        { id: 'cat_3', name: 'ENGLISH', icon: '📘', color: '#1d4ed8' },
        { id: 'cat_pl_1', name: 'Personal Learning', icon: '📚', color: '#10b981', isDefault: true },
        { id: 'cat_pl_2', name: 'personal learning', icon: '📚', color: '#059669' },
        { id: 'cat_pl_1', name: 'Personal Learning', icon: '📚', color: '#10b981' },
      ];

      const clean = deduplicateCategories(dirty);
      assert.equal(clean.length, 2, 'Duplicate names and IDs must collapse into 2 unique categories');
      assert.deepEqual(
        clean.map((c) => c.name),
        ['English', 'Personal Learning']
      );
      assert.equal(clean[1].isDefault, true, 'Default flag must be preserved when collapsing duplicates');
    });

    it('self-heals localStorage duplicates and rejects duplicate creation or rename', () => {
      seedAuth('usr_audit');
      localStorageMock.setItem(
        storageService.getCategoryStorageKey(),
        JSON.stringify([
          { id: 'cat_eng_1', name: 'English', icon: '📘', color: '#3b82f6' },
          { id: 'cat_eng_2', name: 'English', icon: '📘', color: '#3b82f6' },
          { id: 'cat_math_1', name: 'Mathematics', icon: '📐', color: '#10b981' },
        ])
      );

      const loaded = storageService.getCategories();
      assert.equal(loaded.length, 2, 'getCategories must self-heal pre-existing duplicates');

      const dupAdd = storageService.addCategory({ name: '  english ', color: '#ef4444' });
      assert.equal(dupAdd.id, 'cat_eng_1', 'addCategory must return existing category instead of creating a duplicate');
      assert.equal(storageService.getCategories().length, 2);

      const dupRename = storageService.updateCategory('cat_math_1', { name: 'ENGLISH' });
      assert.equal(dupRename, null, 'updateCategory must reject renaming to an existing category name');
      assert.equal(storageService.getCategories().length, 2);
    });

    it('concurrent POST /api/sync requests with duplicate categories store strictly unique categories', async () => {
      await withSyncExpress(async (baseUrl) => {
        const userId = `usr_cat_sync_${Date.now()}`;
        const token = makeAuthToken(userId);

        const payload = {
          tasks: [],
          habits: [],
          categories: [
            { id: 'cat_e1', name: 'English', color: '#3b82f6' },
            { id: 'cat_e2', name: 'English', color: '#3b82f6' },
            { id: 'cat_pl1', name: 'Personal Learning', color: '#10b981', isDefault: true },
            { id: 'cat_pl2', name: 'personal learning', color: '#10b981' },
          ],
        };

        const responses = await Promise.all(
          [1, 2, 3].map(() =>
            realFetch(`${baseUrl}/api/sync`, {
              method: 'POST',
              headers: {
                'Content-Type': 'application/json',
                Authorization: `Bearer ${token}`,
              },
              body: JSON.stringify(payload),
            })
          )
        );
        for (const r of responses) {
          assert.equal(r.status, 200);
        }

        const getRes = await realFetch(`${baseUrl}/api/sync`, {
          headers: { Authorization: `Bearer ${token}` },
        });
        assert.equal(getRes.status, 200);
        const body = await getRes.json();
        assert.equal(body.categories.length, 2, 'GET /api/sync must return strictly deduplicated categories');
        assert.deepEqual(
          body.categories.map((c: CategoryItem) => c.name),
          ['English', 'Personal Learning']
        );
      });
    });
  });

  // ==========================================================================
  // 2. HISTORICAL TASK COMPLETION & STUDY TIME INTEGRITY
  // ==========================================================================
  describe('2. Historical Task Completion & Study Time Integrity', () => {
    it('deleting or renaming a category NEVER modifies completed historical tasks or FocusSession study time', () => {
      seedAuth('usr_audit');
      const today = getCurrentIST().dateStr;
      const threeDaysAgo = shiftDateKey(today, -3);

      localStorageMock.setItem(
        storageService.getCategoryStorageKey(),
        JSON.stringify([
          { id: 'cat_other', name: 'Other', icon: '🏷️', color: '#64748b', isDefault: true },
          { id: 'cat_eng', name: 'English', icon: '📘', color: '#3b82f6' },
        ])
      );

      const historicalCompletedTask: Task = {
        id: 'task_hist_eng_1',
        userId: 'usr_audit',
        title: 'Grammar Essay',
        category: 'English',
        date: threeDaysAgo,
        scheduledDate: threeDaysAgo,
        completed: true,
        status: 'completed',
        completedAt: `${threeDaysAgo}T14:30:00.000Z`,
        createdAt: `${threeDaysAgo}T09:00:00.000Z`,
        updatedAt: `${threeDaysAgo}T14:30:00.000Z`,
      };

      const activeTodayTask: Task = {
        id: 'task_today_eng_2',
        userId: 'usr_audit',
        title: 'Reading Comprehension',
        category: 'English',
        date: today,
        scheduledDate: today,
        completed: false,
        status: 'pending',
        createdAt: `${today}T09:00:00.000Z`,
        updatedAt: `${today}T09:00:00.000Z`,
      };

      const focusSession: FocusSession = {
        id: 'fs_hist_eng_1',
        taskId: 'task_hist_eng_1',
        taskTitle: 'Grammar Essay',
        taskCategory: 'English',
        mode: '50/10',
        targetFocusMinutes: 50,
        actualSecondsSpent: 2700,
        startedAt: `${threeDaysAgo}T13:45:00.000Z`,
        completedAt: `${threeDaysAgo}T14:30:00.000Z`,
        date: threeDaysAgo,
        wasCompletedNaturally: true,
      };

      localStorageMock.setItem('habits_app_tasks', JSON.stringify([historicalCompletedTask, activeTodayTask]));
      localStorageMock.setItem('habits_app_focus_sessions', JSON.stringify([focusSession]));

      // Step 1: Rename English -> English Literature
      const renamed = storageService.updateCategory('cat_eng', { name: 'English Literature' });
      assert.ok(renamed, 'Renaming to a unique category name should succeed');

      let tasks = storageService.getTasks();
      let hist = tasks.find((t) => t.id === 'task_hist_eng_1')!;
      let active = tasks.find((t) => t.id === 'task_today_eng_2')!;
      assert.equal(hist.category, 'English', 'Historical completed task category snapshot must remain immutable on rename');
      assert.equal(hist.completed, true);
      assert.equal(hist.completedAt, `${threeDaysAgo}T14:30:00.000Z`);
      assert.equal(hist.date, threeDaysAgo);
      assert.equal(active.category, 'English Literature', 'Active task should adopt renamed category');

      // Step 2: Delete English Literature -> fallback Other
      const deleted = storageService.deleteCategory('cat_eng', 'Other');
      assert.equal(deleted, true);

      tasks = storageService.getTasks();
      hist = tasks.find((t) => t.id === 'task_hist_eng_1')!;
      active = tasks.find((t) => t.id === 'task_today_eng_2')!;
      assert.equal(hist.category, 'English', 'Historical completed task category snapshot must remain immutable on delete');
      assert.equal(hist.completed, true, 'Historical completion must remain true');
      assert.equal(hist.status, 'completed');
      assert.equal(hist.completedAt, `${threeDaysAgo}T14:30:00.000Z`);
      assert.equal(hist.date, threeDaysAgo);
      assert.equal(active.category, 'Other', 'Active task should move to fallback category');

      const sessions = storageService.getFocusSessions();
      assert.equal(sessions.length, 1);
      assert.equal(sessions[0].actualSecondsSpent, 2700, 'Historical FocusSession study time must remain intact');
      assert.equal(sessions[0].taskCategory, 'English');
    });
  });

  // ==========================================================================
  // 3. STREAKS (UNIFIED ENGINE, FREEZE, GRACE, OVERNIGHT & RECOVERY)
  // ==========================================================================
  describe('3. Canonical Streak Calculation, Grace Period, Freeze & Recovery', () => {
    const emptyStreakState = {
      activeFreezeDate: null,
      frozenDates: [] as string[],
      recoveredDates: [] as string[],
      lastRecoveryAt: null,
      recoveryCooldownDays: 14,
    };

    it('counts consecutive days accurately, deduplicates same-day tasks, and keeps yesterday streak alive while today is pending', () => {
      const res = computeCanonicalStreak({
        todayStr: '2026-12-16',
        activeDates: new Set(['2026-12-15']),
        todayCompletedCount: 0,
        streakState: emptyStreakState,
      });
      assert.equal(res.currentStreak, 1);
      assert.equal(res.longestStreak, 1);
      assert.equal(res.isTodayActive, false);
      assert.equal(res.isInGracePeriod, false);

      // Multiple completions on the same day count as 1 streak day
      const sameDayRes = computeCanonicalStreak({
        todayStr: '2026-12-16',
        activeDates: ['2026-12-14', '2026-12-15', '2026-12-16', '2026-12-16', '2026-12-16'],
        todayCompletedCount: 3,
        streakState: emptyStreakState,
      });
      assert.equal(sameDayRes.currentStreak, 3);
      assert.equal(sameDayRes.longestStreak, 3);
    });

    it('grace period bridges ONLY yesterday — never older historical gaps and never drops overnight', () => {
      // History: Dec 10, Dec 11, [Dec 12 missed], Dec 13, [Dec 14 missed], Dec 15 (today)
      // Yesterday (Dec 14) was missed -> grace bridges Dec 14 ONLY to Dec 13 (streak = 2: Dec 15 + Dec 13).
      // Dec 12 MUST NOT also be bridged!
      const dec15 = computeCanonicalStreak({
        todayStr: '2026-12-15',
        activeDates: new Set(['2026-12-10', '2026-12-11', '2026-12-13', '2026-12-15']),
        todayCompletedCount: 1,
        streakState: emptyStreakState,
      });
      assert.equal(dec15.currentStreak, 2, 'Grace must bridge yesterday (Dec 14) ONLY, not older gap on Dec 12');

      // Consecutive run Dec 13, 14, 15 does NOT drop on Dec 16 pending
      const dec16Pending = computeCanonicalStreak({
        todayStr: '2026-12-16',
        activeDates: new Set(['2026-12-13', '2026-12-14', '2026-12-15']),
        todayCompletedCount: 0,
        streakState: emptyStreakState,
      });
      assert.equal(dec16Pending.currentStreak, 3, 'Streak must remain 3 overnight while Dec 16 is still pending');
    });

    it('Streak Freeze (activeFreezeDate & frozenDates) preserves streak without inflating count and matches calculateStats', () => {
      const today = getCurrentIST().dateStr;
      const yesterday = shiftDateKey(today, -1);
      const day2 = shiftDateKey(today, -2);
      const day3 = shiftDateKey(today, -3);

      const tasks: Task[] = [day3, day2].map((d, i) => ({
        id: `t_frz_${i}`,
        userId: 'usr_audit',
        title: `Task ${i}`,
        category: 'Study',
        date: d,
        scheduledDate: d,
        completed: true,
        status: 'completed',
        completedAt: `${d}T10:00:00.000Z`,
        createdAt: `${d}T09:00:00.000Z`,
        updatedAt: `${d}T10:00:00.000Z`,
      }));
      localStorageMock.setItem('habits_app_tasks', JSON.stringify(tasks));
      localStorageMock.setItem(
        'habits_app_streak_protection',
        JSON.stringify({
          freezesAvailable: 1,
          maxFreezes: 3,
          activeFreezeDate: yesterday,
          frozenDates: [yesterday],
          recoveredDates: [],
          lastRecoveryAt: null,
          recoveryCooldownDays: 14,
          freezeHistory: [],
        })
      );

      const status = storageService.getStreakStatus(today);
      const stats = storageService.calculateStats(today);

      assert.equal(status.currentStreak, 2, 'Freeze preserves 2 completed days without inflating to 3');
      assert.equal(status.isInGracePeriod, false, 'Frozen yesterday is protected, not in danger grace period');
      assert.equal(stats.currentStreak, status.currentStreak, 'calculateStats and getStreakStatus must agree identically');
      assert.equal(stats.longestStreak, status.longestStreak);
    });

    it('broken-streak recovery works after completing 2 tasks today (fixes catch-22 bug) and enforces 14-day cooldown', () => {
      const today = getCurrentIST().dateStr;
      const day3 = shiftDateKey(today, -3);
      const day4 = shiftDateKey(today, -4);
      const day5 = shiftDateKey(today, -5);

      const priorTasks: Task[] = [day5, day4, day3].map((d, idx) => ({
        id: `t_prior_${idx}`,
        userId: 'usr_audit',
        title: `Prior ${idx}`,
        category: 'Study',
        date: d,
        scheduledDate: d,
        completed: true,
        status: 'completed',
        completedAt: `${d}T10:00:00.000Z`,
        createdAt: `${d}T09:00:00.000Z`,
        updatedAt: `${d}T10:00:00.000Z`,
      }));

      // Today: user completes 2 tasks to unlock recovery!
      const todayTasks: Task[] = [1, 2].map((n) => ({
        id: `t_rec_today_${n}`,
        userId: 'usr_audit',
        title: `Recovery Task ${n}`,
        category: 'Study',
        date: today,
        scheduledDate: today,
        completed: true,
        status: 'completed',
        completedAt: `${today}T11:0${n}:00.000Z`,
        createdAt: `${today}T09:00:00.000Z`,
        updatedAt: `${today}T11:0${n}:00.000Z`,
      }));

      localStorageMock.setItem('habits_app_tasks', JSON.stringify([...priorTasks, ...todayTasks]));

      const beforeRecovery = storageService.getStreakStatus(today);
      assert.equal(beforeRecovery.isBrokenStreakDetected, true, 'Broken streak must still be detectable after completing 2 tasks today');
      assert.equal(beforeRecovery.canRecover, true, 'canRecover MUST be true once 2 tasks are completed today');
      assert.equal(beforeRecovery.currentStreak, 1, 'Before recovery, only today counts (no fabricated days)');

      const recoveryResult = storageService.recoverBrokenStreak(today);
      assert.equal(recoveryResult.success, true, `Recovery must succeed: ${recoveryResult.error || ''}`);

      const afterRecovery = storageService.getStreakStatus(today);
      assert.equal(afterRecovery.currentStreak, 4, 'Recovered streak must bridge prior 3 days + today = 4 (without inflating missed days)');
      assert.equal(afterRecovery.canRecover, false, '14-day cooldown must prevent immediate second recovery');
      assert.ok(afterRecovery.recoveryCooldownRemainingDays > 0);
    });
  });

  // ==========================================================================
  // 4. FOCUS MODE BREAK MANAGEMENT & FULLSCREEN UI
  // ==========================================================================
  describe('4. Focus Mode Break Management & Fullscreen UI', () => {
    const breakTimerState: ActiveFocusTimerState = {
      sessionId: 'fs_break_1',
      parentSessionId: 'fs_break_1',
      taskId: 'task_math_1',
      taskTitle: 'Linear Algebra Deep Work',
      taskCategory: 'Mathematics',
      isHabit: false,
      mode: '50/10',
      focusMinutes: 50,
      breakMinutes: 10,
      originalFocusSeconds: 3000, // 50m
      totalSeconds: 600, // 10m break
      remainingSeconds: 300, // 5m left in break
      elapsedSeconds: 300, // 5m break elapsed
      status: 'running',
      isBreakPhase: true,
      targetEndTime: Date.now() + 300_000,
      lastTickAt: Date.now(),
      startedAt: new Date(Date.now() - 1_500_000).toISOString(),
      accumulatedFocusSeconds: 1200, // 20m focused before break
      savedRemainingFocusSeconds: 1800, // 30m exact remaining focus
      actualBreakSeconds: 0,
      scheduledBreakSeconds: 600,
    };

    it('standard ZenFocusMode displays Skip Break & Resume Focus, Pause Break, and exact duration breakdown during break', () => {
      const html = renderToStaticMarkup(
        React.createElement(ZenFocusMode, {
          isOpen: true,
          onClose: () => {},
          timerState: breakTimerState,
          onStart: () => {},
          onPause: () => {},
          onResume: () => {},
          onStop: () => {},
          onComplete: () => {},
          onStartBreak: () => {},
          onResumeFocus: () => {},
          onAddTime: () => {},
          soundEnabled: true,
          onToggleSound: () => {},
          todayDate: '2026-12-16',
        })
      );

      assert.ok(html.includes('id="zen-skip-break-resume-btn"'), 'Must render prominent Skip Break & Resume Focus button');
      assert.ok(html.includes('Skip Break &amp; Resume Focus (30:00 left)'), 'Button must display exact preserved 30:00 remaining focus');
      assert.ok(html.includes('Pause Break'), 'Primary CTA during break must say Pause Break (not Pause Focus)');
      assert.ok(html.includes('On Break'), 'Status must show On Break');
      assert.ok(html.includes('id="zen-session-breakdown"'), 'Must display structured session breakdown strip');
      assert.ok(html.includes('50m'), 'Must show original 50m focus duration');
      assert.ok(html.includes('20m'), 'Must show completed 20m focus duration');
      assert.ok(html.includes('30:00'), 'Must show preserved 30:00 remaining focus duration');
      assert.ok(html.includes('5m / 10m'), 'Must show actual vs scheduled break duration');
    });

    it('minimal distraction-free fullscreen renders Skip Break & Resume, accessible audio controls, and preserved focus readout', () => {
      const html = renderToStaticMarkup(
        React.createElement(ZenFocusMode, {
          isOpen: true,
          onClose: () => {},
          timerState: breakTimerState,
          onStart: () => {},
          onPause: () => {},
          onResume: () => {},
          onStop: () => {},
          onComplete: () => {},
          onStartBreak: () => {},
          onResumeFocus: () => {},
          soundEnabled: true,
          onToggleSound: () => {},
          todayDate: '2026-12-16',
          initialMinimalFullscreen: true,
        })
      );

      assert.ok(html.includes('id="zen-minimal-fullscreen-timer"'));
      assert.ok(html.includes('id="fullscreen-ambient-toggle-btn"'), 'Ambient audio toggle must be accessible in fullscreen');
      assert.ok(html.includes('id="fullscreen-sound-toggle-btn"'), 'Sound chime toggle must be accessible in fullscreen');
      assert.ok(html.includes('id="fullscreen-exit-btn"'), 'Exit fullscreen button must be present');
      assert.ok(html.includes('title="Skip Break &amp; Resume Focus (S)"'), 'Fullscreen break button must offer Skip Break & Resume Focus');
      assert.ok(html.includes('Resume Focus'), 'Fullscreen break button must show Resume Focus');
      assert.ok(html.includes('title="Pause Break (Space)"'), 'Fullscreen pause button tooltip must indicate Pause Break during break');
      assert.ok(html.includes('30:00'), 'Fullscreen view must show preserved remaining focus time');
      assert.ok(html.includes('Linear Algebra Deep Work'), 'Fullscreen view must show task title');
    });
  });

  // ==========================================================================
  // 5. AUTOMATIC MIDNIGHT FOCUS TRACKING
  // ==========================================================================
  describe('5. Automatic Midnight Focus Tracking (IST Timestamp Splitting)', () => {
    it('splits 11:00 PM IST -> 1:00 AM IST into exact 60m Day 1 + 60m Day 2 with linked deterministic segment IDs', () => {
      // 2026-12-15 23:00:00 IST == 2026-12-15T17:30:00.000Z
      // 2026-12-16 01:00:00 IST == 2026-12-15T19:30:00.000Z
      const startMs = Date.parse('2026-12-15T17:30:00.000Z');
      const endMs = Date.parse('2026-12-15T19:30:00.000Z');

      const slices = splitFocusIntervalAcrossMidnight(startMs, endMs);
      assert.equal(slices.length, 2, 'Cross-midnight interval must split into 2 day slices');
      assert.equal(slices[0].date, '2026-12-15');
      assert.equal(slices[0].durationSeconds, 3600, 'Day 1 must receive exact 60 minutes (3600s)');
      assert.equal(slices[1].date, '2026-12-16');
      assert.equal(slices[1].durationSeconds, 3600, 'Day 2 must receive exact 60 minutes (3600s)');

      const nextMidnight = getNextISTMidnightMs(startMs);
      assert.equal(nextMidnight, Date.parse('2026-12-15T18:30:00.000Z'), 'IST midnight must be exact 18:30:00 UTC');

      const sessions = buildSplitFocusSessions({
        parentSessionId: 'fs_midnight_demo',
        intervals: [{ startMs, endMs }],
        metadata: {
          taskId: 'task_night_owl',
          taskTitle: 'Night Study Session',
          taskCategory: 'Study',
          mode: 'custom',
          targetFocusMinutes: 120,
          wasCompletedNaturally: true,
          actualBreakSeconds: 300,
          scheduledBreakSeconds: 600,
        },
      });

      assert.equal(sessions.length, 2);
      assert.equal(sessions[0].id, 'fs_midnight_demo_day_2026-12-15');
      assert.equal(sessions[0].parentSessionId, 'fs_midnight_demo');
      assert.equal(sessions[0].segmentIndex, 0);
      assert.equal(sessions[0].date, '2026-12-15');
      assert.equal(sessions[0].actualSecondsSpent, 3600);

      assert.equal(sessions[1].id, 'fs_midnight_demo_day_2026-12-16');
      assert.equal(sessions[1].parentSessionId, 'fs_midnight_demo');
      assert.equal(sessions[1].segmentIndex, 1);
      assert.equal(sessions[1].date, '2026-12-16');
      assert.equal(sessions[1].actualSecondsSpent, 3600);
      assert.equal(sessions[1].actualBreakSeconds, 300);

      // Persisting twice (e.g. midnight checkpoint + final completion flush) must NEVER double count!
      storageService.saveFocusSession(sessions[0]);
      storageService.saveFocusSession(sessions[0]);
      storageService.saveFocusSession(sessions[1]);
      storageService.saveFocusSession(sessions[1]);

      const stored = storageService.getFocusSessions();
      assert.equal(stored.length, 2, 'Deterministic segment IDs must prevent duplicate session records');
      const totalSeconds = stored.reduce((sum, s) => sum + s.actualSecondsSpent, 0);
      assert.equal(totalSeconds, 7200, 'Total study time across both days must equal exact 120 minutes (7200s)');
    });

    it('handles multi-interval sessions with a break across midnight without counting break as focus time', () => {
      // Focus 1: 23:20 -> 23:50 IST (30m on Dec 15)
      // Break:   23:50 -> 00:10 IST (20m break — NOT included in focusIntervals!)
      // Focus 2: 00:10 -> 00:40 IST (30m on Dec 16)
      const f1Start = Date.parse('2026-12-15T17:50:00.000Z');
      const f1End = Date.parse('2026-12-15T18:20:00.000Z');
      const f2Start = Date.parse('2026-12-15T18:40:00.000Z');
      const f2End = Date.parse('2026-12-15T19:10:00.000Z');

      const sessions = buildSplitFocusSessions({
        parentSessionId: 'fs_break_midnight',
        intervals: [
          { startMs: f1Start, endMs: f1End },
          { startMs: f2Start, endMs: f2End },
        ],
        metadata: {
          taskTitle: 'Midnight With Break',
          mode: '50/10',
          targetFocusMinutes: 60,
          wasCompletedNaturally: true,
          actualBreakSeconds: 1200,
          scheduledBreakSeconds: 1200,
        },
      });

      assert.equal(sessions.length, 2);
      assert.equal(sessions[0].date, '2026-12-15');
      assert.equal(sessions[0].actualSecondsSpent, 1800, 'Day 1 must have exact 30m focus (0 break counted)');
      assert.equal(sessions[1].date, '2026-12-16');
      assert.equal(sessions[1].actualSecondsSpent, 1800, 'Day 2 must have exact 30m focus (0 break counted)');
    });
  });

  // ==========================================================================
  // 6. SYNCHRONIZATION (HTTP 400 FIX, TRANSIENT RETRIES, COALESCING)
  // ==========================================================================
  describe('6. Synchronization Reliability, Legacy HTTP 400 Fix & Transient Retries', () => {
    it('legacy completed task with null DB completedAt and synthesized GET /api/sync timestamp passes validation (zero false 400)', () => {
      const today = '2026-12-16';
      const pastDate = '2026-12-10';
      const legacyTimestamp = '2026-12-10T12:00:00.000Z';

      const existingDbTasks = [
        {
          id: 't_legacy_1',
          date: pastDate,
          completed: true,
          completedAt: null,
          updatedAt: new Date(legacyTimestamp),
          createdAt: new Date(legacyTimestamp),
        },
      ];

      // Incoming payload mimics GET /api/sync synthesized completedAt!
      const incomingTasks = [
        {
          id: 't_legacy_1',
          date: pastDate,
          completed: true,
          completedAt: legacyTimestamp,
        },
      ];

      const valid = validateTaskCompletionSync(incomingTasks, existingDbTasks, today);
      assert.equal(valid, true, 'Synthesized completedAt matching legacy updatedAt/createdAt MUST NOT trigger HTTP 400');

      // Equivalent timestamp format validation in completions list
      const listValid = validateSyncCompletionDates(
        [{ habitId: 'h1', date: pastDate, completed: true, completedAt: '2026-12-10T12:00:00Z' }],
        [{ habitId: 'h1', date: pastDate, completed: true, completedAt: '2026-12-10T12:00:00.000Z' }],
        (r) => `${r.habitId}_${r.date}`,
        today
      );
      assert.equal(listValid, true, 'Equivalent ISO timestamps must be accepted');

      // Actual tampering with a past date completion MUST STILL be rejected!
      const tamperValid = validateTaskCompletionSync(
        [{ id: 't_legacy_1', date: pastDate, completed: false, completedAt: null }],
        existingDbTasks,
        today
      );
      assert.equal(tamperValid, false, 'Tampering with a past date completion status must still be rejected');
    });

    it('transient HTTP 503 on POST /api/sync recovers cleanly, while permanent HTTP 400 does NOT loop', async () => {
      const userId = `usr_retry_test_${Date.now()}`;
      seedAuth(userId);

      // Case A: Permanent HTTP 400 -> 1 attempt, zero auto-retry loop
      let badReqAttempts = 0;
      mockFetchHandler = async (url, init) => {
        if (url.includes('/api/sync') && (init?.method || 'GET').toUpperCase() === 'POST') {
          badReqAttempts++;
          return new Response(
            JSON.stringify({ error: 'Invalid sync payload', code: 'COMPLETION_DATE_VALIDATION_FAILED' }),
            { status: 400, headers: { 'Content-Type': 'application/json' } }
          );
        }
        return new Response(JSON.stringify({ success: true }), { status: 200 });
      };

      const res400 = await storageService.flushSyncToServer();
      assert.equal(res400, false);
      await flushAsync(100);
      assert.equal(badReqAttempts, 1, 'Permanent HTTP 400 must NOT schedule automatic retries');

      // Case B: Transient HTTP 503 followed by HTTP 200 -> recovers cleanly
      let transientAttempts = 0;
      mockFetchHandler = async (url, init) => {
        if (url.includes('/api/sync') && (init?.method || 'GET').toUpperCase() === 'POST') {
          transientAttempts++;
          if (transientAttempts === 1) {
            return new Response(JSON.stringify({ error: 'Temporary outage' }), {
              status: 503,
              headers: { 'Content-Type': 'application/json' },
            });
          }
          return new Response(JSON.stringify({ success: true }), {
            status: 200,
            headers: { 'Content-Type': 'application/json' },
          });
        }
        return new Response(JSON.stringify({ success: true }), { status: 200 });
      };

      const firstFlush = await storageService.flushSyncToServer();
      assert.equal(firstFlush, false);
      assert.equal(transientAttempts, 1);

      const secondFlush = await storageService.flushSyncToServer();
      assert.equal(secondFlush, true);
      assert.equal(transientAttempts, 2);
    });

    it('rapid syncWithServer triggers coalesce into single-flight execution without overlapping POST /api/sync calls', async () => {
      const userId = `usr_coalesce_${Date.now()}`;
      seedAuth(userId);

      let activePostCount = 0;
      let maxConcurrentPosts = 0;
      let totalPosts = 0;

      mockFetchHandler = async (url, init) => {
        if (url.includes('/api/sync') && (init?.method || 'GET').toUpperCase() === 'POST') {
          totalPosts++;
          activePostCount++;
          maxConcurrentPosts = Math.max(maxConcurrentPosts, activePostCount);
          await flushAsync(40);
          activePostCount--;
          return new Response(JSON.stringify({ success: true }), {
            status: 200,
            headers: { 'Content-Type': 'application/json' },
          });
        }
        return new Response(JSON.stringify({ success: true }), { status: 200 });
      };

      // Fire 6 rapid sync triggers in a burst
      for (let i = 0; i < 6; i++) {
        storageService.syncWithServer();
      }
      await storageService.flushSyncToServer();
      await flushAsync(100);

      assert.equal(maxConcurrentPosts, 1, 'POST /api/sync MUST strictly run single-flight (never overlapping)');
      assert.ok(totalPosts >= 1 && totalPosts <= 2, `Burst of 6 triggers should coalesce into 1-2 POSTs (got ${totalPosts})`);
    });

    it('end-to-end Express GET /api/sync -> POST /api/sync round-trip succeeds cleanly with legacy tasks and categories', async () => {
      await withSyncExpress(async (baseUrl) => {
        const userId = `usr_e2e_roundtrip_${Date.now()}`;
        const token = makeAuthToken(userId);
        const pastDate = shiftDateKey(getCurrentIST().dateStr, -4);

        // Seed existing legacy completed task on server
        dbService.syncTasks(
          [
            {
              id: 't_e2e_legacy',
              userId,
              title: 'Legacy Completed Task',
              category: 'English',
              date: pastDate,
              scheduledDate: pastDate,
              completed: true,
              status: 'completed',
              createdAt: `${pastDate}T08:00:00.000Z`,
              updatedAt: `${pastDate}T11:00:00.000Z`,
            },
          ],
          userId
        );

        const getRes = await realFetch(`${baseUrl}/api/sync`, {
          headers: { Authorization: `Bearer ${token}` },
        });
        assert.equal(getRes.status, 200);
        const syncedData = await getRes.json();

        // Post exact retrieved payload back to POST /api/sync -> MUST succeed with 200!
        const postRes = await realFetch(`${baseUrl}/api/sync`, {
          method: 'POST',
          headers: {
            'Content-Type': 'application/json',
            Authorization: `Bearer ${token}`,
          },
          body: JSON.stringify(syncedData),
        });
        assert.equal(postRes.status, 200, 'Round-tripping GET /api/sync payload to POST /api/sync must never return 400');
      });
    });
  });
});
