import { describe, it, beforeEach } from 'node:test';
import assert from 'node:assert/strict';
import React from 'react';
import { renderToStaticMarkup } from 'react-dom/server';

// Isolated in-memory localStorage mock (never touches any real user data)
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
  };
})();

(global as any).localStorage = localStorageMock;
(global as any).window = {
  dispatchEvent: () => true,
  addEventListener: () => {},
  removeEventListener: () => {},
  matchMedia: () => ({ matches: false, addEventListener: () => {}, removeEventListener: () => {} }),
};
(global as any).document = {
  addEventListener: () => {},
  removeEventListener: () => {},
};
(global as any).CustomEvent = class CustomEvent {
  type: string;
  detail: any;
  constructor(name: string, opt?: any) {
    this.type = name;
    this.detail = opt?.detail;
  }
};
(global as any).fetch = async () => ({
  ok: true,
  status: 200,
  json: async () => ({ success: true }),
});

import { storageService, parseDateKey } from '../src/services/storageService.ts';
import { computeCanonicalStreak, shiftDateKey } from '../src/utils/streakEngine.ts';
import { buildMonthGrid } from '../src/utils/calendarUtils.ts';
import { ActivityGrid } from '../src/components/ActivityGrid.tsx';
import { StreakProtectionModal } from '../src/components/StreakProtectionModal.tsx';
import { StatsBanner } from '../src/components/StatsBanner.tsx';
import { Header } from '../src/components/Header.tsx';
import { getCurrentIST } from '../src/utils/timeUtils.ts';
import type { Task, Habit, HabitCompletion, TaskCompletion, StreakProtectionState } from '../src/types.ts';

function makeCompletedTask(id: string, userId: string, dateStr: string, title = `Task ${id}`): Task {
  return {
    id,
    userId,
    title,
    category: 'Personal Learning',
    date: dateStr,
    scheduledDate: dateStr,
    dueDate: dateStr,
    status: 'completed',
    completed: true,
    completedAt: `${dateStr}T10:00:00.000Z`,
    recurringSchedule: 'none',
    createdAt: `${dateStr}T09:00:00.000Z`,
    updatedAt: `${dateStr}T10:00:00.000Z`,
  };
}

function getAllStreakDaysAcrossMonths(dates: string[], selectedDate: string, today: string) {
  const seen = new Map<string, ReturnType<typeof buildMonthGrid>['days'][number]>();
  for (const dStr of dates) {
    const d = parseDateKey(dStr);
    const grid = buildMonthGrid(d.getFullYear(), d.getMonth(), selectedDate, today);
    for (const cell of grid.days) {
      if (!seen.has(cell.date)) {
        seen.set(cell.date, cell);
      }
    }
  }
  return Array.from(seen.values());
}

describe('Streak Calculation & Calendar Synchronization (Isolated Suite)', () => {
  const userA = { id: 'usr_iso_streak_a', email: 'alpha@example.test', name: 'Alpha' };
  const userB = { id: 'usr_iso_streak_b', email: 'beta@example.test', name: 'Beta' };

  beforeEach(() => {
    localStorageMock.clear();
    storageService.clearUserData();
    storageService.setCurrentUser(userA);
    (global as any).fetch = async () => ({
      ok: true,
      status: 200,
      json: async () => ({ success: true }),
    });
  });

  it('1. 5 consecutive completed days = 5-day streak; calendar highlights EXACTLY those 5 days, excludes older & future dates', () => {
    const today = getCurrentIST().dateStr;
    const streak5Dates = [4, 3, 2, 1, 0].map((offset) => shiftDateKey(today, -offset));
    const olderDisconnectedDates = [shiftDateKey(today, -8), shiftDateKey(today, -9)];
    const futureDate = shiftDateKey(today, 2);

    const tasks: Task[] = [
      ...streak5Dates.map((d, i) => makeCompletedTask(`t_s5_${i}`, userA.id, d)),
      ...olderDisconnectedDates.map((d, i) => makeCompletedTask(`t_old_${i}`, userA.id, d)),
      // Dirty future completed task must never be counted or highlighted
      makeCompletedTask('t_future_dirty', userA.id, futureDate),
    ];
    localStorageMock.setItem('habits_app_tasks', JSON.stringify(tasks));

    const stats = storageService.calculateStats(today);
    const status = storageService.getStreakStatus(today);
    const snapshot = storageService.getStreakCalendarSnapshot(today);

    assert.equal(stats.currentStreak, 5, 'calculateStats must report 5-day streak');
    assert.equal(status.currentStreak, 5, 'getStreakStatus must report 5-day streak');
    assert.deepEqual(
      snapshot.canonical.currentStreakDates,
      streak5Dates,
      'currentStreakDates must match EXACTLY the 5 consecutive days'
    );

    const allCells = getAllStreakDaysAcrossMonths(
      [...streak5Dates, ...olderDisconnectedDates, futureDate],
      today,
      today
    );
    const highlightedStreakDates = allCells.filter((c) => c.isInCurrentStreak).map((c) => c.date).sort();
    assert.deepEqual(
      highlightedStreakDates,
      streak5Dates,
      'Calendar must highlight EXACTLY the 5 consecutive current-streak days'
    );

    for (const oldDate of olderDisconnectedDates) {
      const cell = allCells.find((c) => c.date === oldDate)!;
      assert.equal(cell.isInCurrentStreak, false, `Older date ${oldDate} must NOT be marked as current streak`);
    }

    const futureCell = allCells.find((c) => c.date === futureDate)!;
    assert.equal(futureCell.isFuture, true, 'Future cell must be flagged isFuture');
    assert.equal(futureCell.isInCurrentStreak, false, 'Future cell must NEVER be in current streak');

    // Verify rendered ActivityGrid HTML attributes match the exact 5 dates
    const dObj = parseDateKey(today);
    const grid = buildMonthGrid(dObj.getFullYear(), dObj.getMonth(), today, today);
    const gridHtml = renderToStaticMarkup(
      React.createElement(ActivityGrid, {
        monthName: grid.monthName,
        year: grid.year,
        days: grid.days,
        selectedDate: today,
        todayDate: today,
        onSelectDate: () => {},
        onPrevMonth: () => {},
        onNextMonth: () => {},
        onCurrentMonth: () => {},
      })
    );
    const expectedInCurrentMonth = grid.days.filter((d) => streak5Dates.includes(d.date)).length;
    const renderedStreakAttrCount = (gridHtml.match(/data-in-streak="true"/g) || []).length;
    assert.equal(
      renderedStreakAttrCount,
      expectedInCurrentMonth,
      'ActivityGrid DOM must highlight the exact visible consecutive streak cells'
    );
    assert.ok(gridHtml.includes('Streak'), 'ActivityGrid legend must include Streak');
    assert.ok(gridHtml.includes('Frozen'), 'ActivityGrid legend must include Frozen');
  });

  it('2. 6 consecutive completed days = 6-day streak across stats, status, and calendar', () => {
    const today = getCurrentIST().dateStr;
    const streak6Dates = [5, 4, 3, 2, 1, 0].map((offset) => shiftDateKey(today, -offset));
    const tasks = streak6Dates.map((d, i) => makeCompletedTask(`t_s6_${i}`, userA.id, d));
    localStorageMock.setItem('habits_app_tasks', JSON.stringify(tasks));

    const stats = storageService.calculateStats(today);
    const status = storageService.getStreakStatus(today);
    const snapshot = storageService.getStreakCalendarSnapshot(today);

    assert.equal(stats.currentStreak, 6);
    assert.equal(status.currentStreak, 6);
    assert.deepEqual(snapshot.canonical.currentStreakDates, streak6Dates);
  });

  it('3. Missing 1 day triggers existing 1-day grace period consistently across Header, StatsBanner, and StreakProtectionModal', () => {
    const today = getCurrentIST().dateStr;
    // Completed 5 consecutive days ending day-before-yesterday; missed yesterday; today pending
    const dates = [6, 5, 4, 3, 2].map((offset) => shiftDateKey(today, -offset));
    localStorageMock.setItem(
      'habits_app_tasks',
      JSON.stringify(dates.map((d, i) => makeCompletedTask(`t_g_${i}`, userA.id, d)))
    );

    const stats = storageService.calculateStats(today);
    assert.equal(stats.currentStreak, 5, '1-day grace period preserves 5-day streak');
    assert.equal(stats.streakStatus?.isInGracePeriod, true);
    assert.equal(stats.streakStatus?.consecutiveMissedDays, 1);

    const headerHtml = renderToStaticMarkup(
      React.createElement(Header, {
        user: { ...userA, createdAt: `${today}T00:00:00.000Z` },
        currentStreak: stats.currentStreak,
        streakStatus: stats.streakStatus,
        onGoToToday: () => {},
        onOpenStreakProtection: () => {},
      })
    );
    const bannerHtml = renderToStaticMarkup(
      React.createElement(StatsBanner, { stats })
    );
    const modalHtml = renderToStaticMarkup(
      React.createElement(StreakProtectionModal, {
        isOpen: true,
        onClose: () => {},
        todayDate: today,
      })
    );

    assert.ok(headerHtml.includes('5d'), 'Header must show 5d streak');
    assert.ok(headerHtml.includes('bg-rose-100'), 'Header badge must show rose danger warning during grace period');
    assert.ok(bannerHtml.includes('Ends tomorrow'), 'StatsBanner must show Ends tomorrow during grace period');
    assert.ok(modalHtml.includes('1-Day Grace Active'), 'Modal must show 1-Day Grace Active');
    assert.ok(modalHtml.includes('>5<'), 'Modal must display 5-day streak count');
  });

  it('4. Streak freeze preserves streak without inflating completed-day count and displays Frozen on calendar & modal', () => {
    const today = getCurrentIST().dateStr;
    const yesterday = shiftDateKey(today, -1);
    const activeDates = [6, 5, 4, 3, 2].map((offset) => shiftDateKey(today, -offset));

    localStorageMock.setItem(
      'habits_app_tasks',
      JSON.stringify(activeDates.map((d, i) => makeCompletedTask(`t_f_${i}`, userA.id, d)))
    );
    const sp: StreakProtectionState = {
      availableFreezes: 0,
      maxFreezes: 2,
      activeFreezeDate: yesterday,
      frozenDates: [yesterday],
      lastFreezeUsedAt: `${yesterday}T12:00:00.000Z`,
      lastRecoveryAt: null,
      recoveryCooldownDays: 14,
      recoveredDates: [],
      recoveredHistory: [],
      lastMilestoneAwardedStreak: 0,
      unlockedMilestones: [],
    };
    localStorageMock.setItem('habits_app_streak_protection', JSON.stringify(sp));

    const stats = storageService.calculateStats(today);
    const snapshot = storageService.getStreakCalendarSnapshot(today);
    assert.equal(stats.currentStreak, 5, 'Freeze must NOT inflate 5 completed days to 6');
    assert.equal(stats.streakStatus?.isInGracePeriod, false, 'Frozen yesterday prevents danger grace period');
    assert.deepEqual(snapshot.canonical.currentStreakDates, activeDates);
    assert.deepEqual(snapshot.canonical.currentStreakFrozenDates, [yesterday]);

    const allCells = getAllStreakDaysAcrossMonths([...activeDates, yesterday], today, today);
    const yesterdayCell = allCells.find((c) => c.date === yesterday)!;
    assert.equal(yesterdayCell.isFrozen, true, 'Calendar must mark frozen day');
    assert.equal(yesterdayCell.isInCurrentStreak, false, 'Frozen day must NOT be marked as completed streak day');

    const recent = storageService.getRecentStreakDays(today, 7);
    const recentYesterday = recent.find((d) => d.date === yesterday)!;
    assert.equal(recentYesterday.status, 'frozen', 'Modal 7-day strip must mark yesterday as frozen');
  });

  it('5. Duplicate, stale unchecked, mismatched-date, and orphan completion records never inflate streak', () => {
    const today = getCurrentIST().dateStr;
    const streak5Dates = [4, 3, 2, 1, 0].map((offset) => shiftDateKey(today, -offset));
    const day6Ago = shiftDateKey(today, -5);
    const day7Ago = shiftDateKey(today, -6);

    const habit: Habit = {
      id: 'h_dup_test',
      userId: userA.id,
      name: 'Read',
      category: 'Personal Learning',
      frequency: 'daily',
      startDate: shiftDateKey(today, -10),
      active: true,
      createdAt: `${shiftDateKey(today, -10)}T08:00:00.000Z`,
    };
    const uncheckedTask: Task = {
      ...makeCompletedTask('t_unchecked_stale', userA.id, day6Ago),
      completed: false,
      status: 'pending',
      completedAt: null,
    };
    const completedTasks = streak5Dates.map((d, i) => makeCompletedTask(`t_d5_${i}`, userA.id, d));
    const mismatchedCompletedTask = completedTasks[0]; // completed on shiftDateKey(today, -4)

    const habitCompletions: HabitCompletion[] = [
      // Multiple duplicates on the same day
      { id: 'hc_1', habitId: habit.id, userId: userA.id, date: today, completed: true },
      { id: 'hc_2', habitId: habit.id, userId: userA.id, date: today, completed: true },
      // Orphan completion for deleted habit on day 7 ago
      { id: 'hc_orphan', habitId: 'h_deleted_ghost', userId: userA.id, date: day7Ago, completed: true },
    ];
    const taskCompletions: TaskCompletion[] = [
      // Duplicate completion on today
      { id: 'tc_1', taskId: completedTasks[4].id, userId: userA.id, date: today, completed: true },
      // Stale completion for non-recurring unchecked task
      { id: 'tc_stale', taskId: uncheckedTask.id, userId: userA.id, date: day6Ago, completed: true },
      // Mismatched date on non-recurring completed task
      { id: 'tc_mismatch', taskId: mismatchedCompletedTask.id, userId: userA.id, date: day7Ago, completed: true },
      // Orphan completion for deleted task
      { id: 'tc_orphan', taskId: 't_deleted_ghost', userId: userA.id, date: day6Ago, completed: true },
    ];

    localStorageMock.setItem('habits_app_tasks', JSON.stringify([...completedTasks, uncheckedTask]));
    localStorageMock.setItem('habits_app_habits', JSON.stringify([habit]));
    localStorageMock.setItem('habits_app_habit_completions', JSON.stringify(habitCompletions));
    localStorageMock.setItem('habits_app_task_completions', JSON.stringify(taskCompletions));

    const stats = storageService.calculateStats(today);
    const status = storageService.getStreakStatus(today);
    assert.equal(stats.currentStreak, 5, 'Duplicates/stale/mismatched/orphans must NOT inflate streak beyond 5');
    assert.equal(status.currentStreak, 5);
  });

  it('6 & 7. Refresh (clear cache + hydrate from server) and Logout/Login preserve exact streak', async () => {
    const today = getCurrentIST().dateStr;
    const streak5Dates = [4, 3, 2, 1, 0].map((offset) => shiftDateKey(today, -offset));
    const serverTasks = streak5Dates.map((d, i) => makeCompletedTask(`t_srv_${i}`, userA.id, d));

    (global as any).fetch = async (url: string) => {
      if (String(url).includes('/api/sync')) {
        return {
          ok: true,
          status: 200,
          json: async () => ({
            success: true,
            tasks: serverTasks,
            habits: [],
            habitCompletions: [],
            taskCompletions: [],
            focusSessions: [],
            dailyPriorities: {},
            dailyNotes: {},
            categories: [],
            mockTests: [],
            revisionSchedules: [],
            streakProtection: {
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
            },
            studyModulesPersisted: true,
          }),
        };
      }
      return { ok: true, status: 200, json: async () => ({ success: true, plans: [] }) };
    };

    // Simulate logout & full local cache clear
    storageService.clearUserData();
    assert.equal(storageService.calculateStats(today).currentStreak, 0, 'After logout cache must be empty');

    // Simulate login + page refresh hydration from authoritative server
    storageService.setCurrentUser(userA);
    const ok = await storageService.loadFromServer({ force: true });
    assert.equal(ok, true);

    const statsAfterReload = storageService.calculateStats(today);
    const statusAfterReload = storageService.getStreakStatus(today);
    assert.equal(statsAfterReload.currentStreak, 5, 'Streak must remain 5 after logout/login/refresh');
    assert.equal(statusAfterReload.currentStreak, 5);
  });

  it('8. Different users have completely independent streaks with zero cross-user bleed', () => {
    const today = getCurrentIST().dateStr;
    const datesA = [4, 3, 2, 1, 0].map((offset) => shiftDateKey(today, -offset));
    const datesB = [1, 0].map((offset) => shiftDateKey(today, -offset));

    // User A: 5-day streak
    storageService.setCurrentUser(userA);
    localStorageMock.setItem(
      'habits_app_tasks',
      JSON.stringify(datesA.map((d, i) => makeCompletedTask(`ta_${i}`, userA.id, d)))
    );
    assert.equal(storageService.calculateStats(today).currentStreak, 5);

    // Switch to User B (clears User A local cache & in-memory caches)
    storageService.setCurrentUser(userB);
    assert.equal(storageService.calculateStats(today).currentStreak, 0, 'User B must NOT inherit User A streak');

    localStorageMock.setItem(
      'habits_app_tasks',
      JSON.stringify(datesB.map((d, i) => makeCompletedTask(`tb_${i}`, userB.id, d)))
    );
    assert.equal(storageService.calculateStats(today).currentStreak, 2, 'User B must show its own 2-day streak');
  });

  it('9. Calendar, popup, dashboard card, and header agree identically and distinguish recovered bridge days', () => {
    const today = getCurrentIST().dateStr;
    const day1 = shiftDateKey(today, -1);
    const day2 = shiftDateKey(today, -2);
    const prior = [5, 4, 3].map((offset) => shiftDateKey(today, -offset));

    localStorageMock.setItem(
      'habits_app_tasks',
      JSON.stringify([
        ...prior.map((d, i) => makeCompletedTask(`t_rec_${i}`, userA.id, d)),
        makeCompletedTask('t_rec_today', userA.id, today),
      ])
    );
    const sp: StreakProtectionState = {
      availableFreezes: 1,
      maxFreezes: 2,
      activeFreezeDate: null,
      frozenDates: [],
      lastFreezeUsedAt: null,
      lastRecoveryAt: `${today}T08:00:00.000Z`,
      recoveryCooldownDays: 14,
      recoveredDates: [day2, day1],
      recoveredHistory: [],
      lastMilestoneAwardedStreak: 0,
      unlockedMilestones: [],
    };
    localStorageMock.setItem('habits_app_streak_protection', JSON.stringify(sp));

    const stats = storageService.calculateStats(today);
    const status = storageService.getStreakStatus(today);
    const canonical = computeCanonicalStreak({
      todayStr: today,
      activeDates: storageService.getStreakActiveDateSet(today),
      streakState: sp,
      todayCompletedCount: 1,
    });

    // 3 prior + today = 4 completed days (recovered bridge days NEVER inflate count!)
    assert.equal(stats.currentStreak, 4);
    assert.equal(status.currentStreak, 4);
    assert.equal(canonical.currentStreak, 4);
    assert.deepEqual(canonical.currentStreakRecoveredDates, [day2, day1]);

    const modalHtml = renderToStaticMarkup(
      React.createElement(StreakProtectionModal, {
        isOpen: true,
        onClose: () => {},
        todayDate: today,
      })
    );
    assert.ok(modalHtml.includes('>4<'), 'Popup must display 4');
    assert.ok(modalHtml.includes('Recovered'), 'Popup legend must show Recovered when bridge days exist');

    const bannerHtml = renderToStaticMarkup(React.createElement(StatsBanner, { stats }));
    const headerHtml = renderToStaticMarkup(
      React.createElement(Header, {
        user: { ...userA, createdAt: `${today}T00:00:00.000Z` },
        currentStreak: stats.currentStreak,
        streakStatus: stats.streakStatus,
        onGoToToday: () => {},
      })
    );
    assert.ok(bannerHtml.includes('>4<'), 'StatsBanner must display 4');
    assert.ok(headerHtml.includes('4d'), 'Header must display 4d');

    const allCells = getAllStreakDaysAcrossMonths([...prior, day2, day1, today], today, today);
    const recoveredCells = allCells.filter((c) => c.isRecovered).map((c) => c.date).sort();
    assert.deepEqual(recoveredCells, [day2, day1], 'Calendar must mark recovered bridge days');
    assert.equal(
      allCells.filter((c) => c.isInCurrentStreak).length,
      4,
      'Calendar must highlight exactly the 4 completed streak days, not recovered bridges'
    );

    // Zero streak label check in StatsBanner
    storageService.clearUserData();
    storageService.setCurrentUser(userA);
    const zeroStats = storageService.calculateStats(today);
    const zeroBannerHtml = renderToStaticMarkup(React.createElement(StatsBanner, { stats: zeroStats }));
    assert.ok(zeroBannerHtml.includes('No streak'), 'StatsBanner must show No streak when currentStreak is 0');
  });
});
