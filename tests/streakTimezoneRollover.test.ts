import { describe, it, beforeEach } from 'node:test';
import assert from 'node:assert/strict';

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

import { storageService, addDaysToDateKey } from '../src/services/storageService.ts';
import {
  isValidCalendarDateKey,
  computeCanonicalStreak,
  shiftDateKey,
} from '../src/utils/streakEngine.ts';
import { getCurrentIST } from '../src/utils/timeUtils.ts';
import type { Task, Habit, HabitCompletion, StreakProtectionState } from '../src/types.ts';

function makeTask(id: string, userId: string, dateStr: string, completedAt?: string | null): Task {
  return {
    id,
    userId,
    title: `Task ${id}`,
    category: 'Personal Learning',
    date: dateStr,
    scheduledDate: dateStr,
    dueDate: dateStr,
    status: 'completed',
    completed: true,
    completedAt: completedAt === undefined ? `${dateStr}T12:00:00.000Z` : completedAt,
    recurringSchedule: 'none',
    createdAt: `${dateStr}T09:00:00.000Z`,
    updatedAt: `${dateStr}T12:00:00.000Z`,
  };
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

describe('Streak Timezone, DST & Midnight Rollover Resilience', () => {
  const user = { id: 'usr_tz_rollover', email: 'tz@example.test', name: 'TZ Test' };

  beforeEach(() => {
    localStorageMock.clear();
    storageService.clearUserData();
    storageService.setCurrentUser(user);
  });

  it('validates real calendar dates strictly in isValidCalendarDateKey', () => {
    assert.equal(isValidCalendarDateKey('2024-02-29'), true, 'leap day 2024-02-29 must be valid');
    assert.equal(isValidCalendarDateKey('2026-12-31'), true, 'year-end must be valid');
    assert.equal(isValidCalendarDateKey('2026-01-01'), true, 'year-start must be valid');

    assert.equal(isValidCalendarDateKey('2026-02-30'), false, 'impossible Feb 30 must be rejected');
    assert.equal(isValidCalendarDateKey('2025-02-29'), false, 'non-leap Feb 29 must be rejected');
    assert.equal(isValidCalendarDateKey('2026-13-01'), false, 'month 13 must be rejected');
    assert.equal(isValidCalendarDateKey('2026-00-10'), false, 'month 00 must be rejected');
    assert.equal(isValidCalendarDateKey('2026-04-31'), false, 'April 31 must be rejected');
    assert.equal(isValidCalendarDateKey('2026-5-1'), false, 'unpadded date must be rejected');
    assert.equal(isValidCalendarDateKey(null), false);
    assert.equal(isValidCalendarDateKey(undefined), false);
  });

  it('shifts dates purely in UTC across month-end, year-end, leap day, and DST boundaries', () => {
    assert.equal(addDaysToDateKey('2026-12-31', 1), '2027-01-01');
    assert.equal(addDaysToDateKey('2027-01-01', -1), '2026-12-31');
    assert.equal(addDaysToDateKey('2024-02-28', 1), '2024-02-29');
    assert.equal(addDaysToDateKey('2024-02-29', 1), '2024-03-01');
    assert.equal(addDaysToDateKey('2024-03-01', -1), '2024-02-29');
    assert.equal(addDaysToDateKey('2025-02-28', 1), '2025-03-01');

    // US Spring Forward (2026-03-08) and Fall Back (2026-11-01)
    assert.equal(addDaysToDateKey('2026-03-08', 1), '2026-03-09');
    assert.equal(addDaysToDateKey('2026-03-09', -1), '2026-03-08');
    assert.equal(addDaysToDateKey('2026-11-01', 1), '2026-11-02');
    assert.equal(addDaysToDateKey('2026-11-02', -1), '2026-11-01');

    // Invalid input safely falls back to current IST date shifted by delta
    const todayIST = getCurrentIST().dateStr;
    assert.equal(addDaysToDateKey('2026-02-30', 0), todayIST);
    assert.equal(addDaysToDateKey('not-a-date', 1), shiftDateKey(todayIST, 1));
  });

  it('converts timestamps to IST date keys accurately at midnight rollover regardless of host TZ', () => {
    // 2026-05-10T18:29:59.999Z === 2026-05-10 23:59:59.999 IST
    assert.equal(
      storageService.getTaskCompletionDate(makeTask('t1', user.id, '2026-05-10', '2026-05-10T18:29:59.999Z')),
      '2026-05-10'
    );
    // 2026-05-10T18:30:00.000Z === 2026-05-11 00:00:00.000 IST (exact rollover)
    assert.equal(
      storageService.getTaskCompletionDate(makeTask('t2', user.id, '2026-05-10', '2026-05-10T18:30:00.000Z')),
      '2026-05-11'
    );
    // Bare ISO datetime without timezone must be interpreted in IST (+05:30), never host local TZ
    assert.equal(
      storageService.getTaskCompletionDate(makeTask('t3', user.id, '2026-05-10', '2026-05-10T23:55:00')),
      '2026-05-10'
    );
    assert.equal(
      storageService.getTaskCompletionDate(makeTask('t4', user.id, '2026-05-11', '2026-05-11T00:05:00')),
      '2026-05-11'
    );
    // Impossible calendar date in completedAt falls back to scheduledDate/date
    assert.equal(
      storageService.getTaskCompletionDate(makeTask('t5', user.id, '2026-02-28', '2026-02-30')),
      '2026-02-28'
    );
  });

  it('keeps habit streaks strict and immune to invalid dates, future dates, DST, and leap/year rollovers', () => {
    const habit: Habit = {
      id: 'h_tz',
      userId: user.id,
      name: 'Morning Revision',
      category: 'Personal Learning',
      frequency: 'daily',
      startDate: '2025-12-20',
      active: true,
      createdAt: '2025-12-20T05:00:00.000Z',
    };
    const completions: HabitCompletion[] = [
      { id: 'hc1', habitId: habit.id, userId: user.id, date: '2025-12-29', completed: true },
      { id: 'hc2', habitId: habit.id, userId: user.id, date: '2025-12-30', completed: true },
      { id: 'hc3', habitId: habit.id, userId: user.id, date: '2025-12-31', completed: true },
      // Invalid & future entries (relative to asOfDate 2026-01-01) must be excluded
      { id: 'hc_bad', habitId: habit.id, userId: user.id, date: '2026-02-30', completed: true },
      { id: 'hc_future', habitId: habit.id, userId: user.id, date: '2026-01-05', completed: true },
    ];
    localStorageMock.setItem('habits_app_habits', JSON.stringify([habit]));
    localStorageMock.setItem('habits_app_habit_completions', JSON.stringify(completions));

    // At 2026-01-01 00:00 IST (yesterday 2025-12-31 completed, today pending): streak stays 3
    const onNewYear = storageService.getHabitStreak(habit.id, '2026-01-01');
    assert.equal(onNewYear.currentStreak, 3);
    assert.equal(onNewYear.totalCompletedDays, 3, 'invalid and future dates must not be counted');

    // After 2 missed days (2026-01-02): strict habit streak resets to 0
    const onJan2 = storageService.getHabitStreak(habit.id, '2026-01-02');
    assert.equal(onJan2.currentStreak, 0);
    assert.equal(onJan2.totalCompletedDays, 3);

    // Leap-year transition check
    const leapCompletions: HabitCompletion[] = [
      { id: 'hl1', habitId: habit.id, userId: user.id, date: '2024-02-28', completed: true },
      { id: 'hl2', habitId: habit.id, userId: user.id, date: '2024-02-29', completed: true },
      { id: 'hl3', habitId: habit.id, userId: user.id, date: '2024-03-01', completed: true },
    ];
    localStorageMock.setItem('habits_app_habit_completions', JSON.stringify(leapCompletions));
    assert.equal(storageService.getHabitStreak(habit.id, '2024-03-01').currentStreak, 3);
    assert.equal(storageService.getHabitStreak(habit.id, '2024-03-02').currentStreak, 3);
    assert.equal(storageService.getHabitStreak(habit.id, '2024-03-03').currentStreak, 0);
  });

  it('handles full midnight rollover lifecycle with preserved 1-day grace period across year-end', () => {
    const activeDates = ['2026-12-28', '2026-12-29', '2026-12-30', '2026-12-31'];
    const baseState = makeStreakState({
      frozenDates: ['2026-02-30'],
      activeFreezeDate: '2026-02-30',
      recoveredDates: ['2026-13-01'],
    });

    // 23:59 IST on 2026-12-31: today active -> streak 4, not at risk
    const beforeMidnight = computeCanonicalStreak({
      todayStr: '2026-12-31',
      activeDates: [...activeDates, '2026-02-30'],
      streakState: baseState,
      todayCompletedCount: 1,
    });
    assert.equal(beforeMidnight.currentStreak, 4);
    assert.equal(beforeMidnight.isTodayActive, true);
    assert.equal(beforeMidnight.isAtRisk, false);
    assert.deepEqual(beforeMidnight.frozenDatesNormalized, []);
    assert.deepEqual(beforeMidnight.recoveredDatesNormalized, []);

    // 00:00 IST on 2027-01-01: yesterday active, today pending -> streak 4, at risk
    const onNewYear = computeCanonicalStreak({
      todayStr: '2027-01-01',
      activeDates: [...activeDates, '2026-02-30'],
      streakState: baseState,
      todayCompletedCount: 0,
    });
    assert.equal(onNewYear.currentStreak, 4);
    assert.equal(onNewYear.isYesterdayCovered, true);
    assert.equal(onNewYear.isAtRisk, true);
    assert.equal(onNewYear.isInGracePeriod, false);

    // 00:00 IST on 2027-01-02: missed 2027-01-01 only -> 1-day grace period active
    const onJan2 = computeCanonicalStreak({
      todayStr: '2027-01-02',
      activeDates: [...activeDates, '2026-02-30'],
      streakState: baseState,
      todayCompletedCount: 0,
    });
    assert.equal(onJan2.currentStreak, 4);
    assert.equal(onJan2.isInGracePeriod, true);
    assert.equal(onJan2.consecutiveMissedDays, 1);

    // Completing a task on 2027-01-02 bridges the 1-day gap on 2027-01-01
    const bridged = computeCanonicalStreak({
      todayStr: '2027-01-02',
      activeDates: [...activeDates, '2027-01-02'],
      streakState: baseState,
      todayCompletedCount: 1,
    });
    assert.equal(bridged.currentStreak, 5);
    assert.equal(bridged.isInGracePeriod, false);

    // Missing both 2027-01-01 and 2027-01-02 -> resets to 0 on 2027-01-03 with broken streak detected
    const broken = computeCanonicalStreak({
      todayStr: '2027-01-03',
      activeDates,
      streakState: baseState,
      todayCompletedCount: 0,
    });
    assert.equal(broken.currentStreak, 0);
    assert.equal(broken.consecutiveMissedDays, 2);
    assert.equal(broken.isBrokenStreakDetected, true);
    assert.equal(broken.brokenStreakDays, 4);
  });

  it('filters invalid dates and computes UTC-safe streak status, graceExpiresDate, and stats across year-end', () => {
    const tasks: Task[] = [
      makeTask('t1', user.id, '2026-12-29', '2026-12-29T18:29:00.000Z'), // 2026-12-29 23:59 IST
      makeTask('t2', user.id, '2026-12-29', '2026-12-29T18:30:00.000Z'), // 2026-12-30 00:00 IST
      makeTask('t3', user.id, '2026-12-31', '2026-12-31T10:00:00.000Z'),
      makeTask('t_invalid', user.id, '2026-02-30', '2026-02-30'),
    ];
    localStorageMock.setItem('habits_app_tasks', JSON.stringify(tasks));
    localStorageMock.setItem(
      'habits_app_streak_protection',
      JSON.stringify(
        makeStreakState({
          frozenDates: ['2026-02-30'],
          activeFreezeDate: '2026-02-30',
          recoveredDates: ['2026-13-01'],
        })
      )
    );

    const activeSet = storageService.getStreakActiveDateSet('2027-01-02');
    assert.deepEqual(Array.from(activeSet).sort(), ['2026-12-29', '2026-12-30', '2026-12-31']);

    const status = storageService.getStreakStatus('2027-01-02');
    assert.equal(status.currentStreak, 3);
    assert.equal(status.isInGracePeriod, true);
    assert.equal(status.graceExpiresDate, '2027-01-03');

    const stats = storageService.calculateStats('2027-01-02');
    assert.equal(stats.currentStreak, 3);
    assert.equal(stats.streakStatus?.graceExpiresDate, '2027-01-03');
  });
});
