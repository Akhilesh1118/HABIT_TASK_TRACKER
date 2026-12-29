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
  };
})();

(global as any).localStorage = localStorageMock;
(global as any).window = {
  dispatchEvent: () => true,
  addEventListener: () => {},
  removeEventListener: () => {},
};
(global as any).CustomEvent = class CustomEvent {
  detail: any;
  constructor(name: string, opt?: any) {
    this.detail = opt?.detail;
  }
};
(global as any).fetch = async () => ({ ok: true, json: async () => ({ success: true }) });

import {
  getLastNDates,
  getShortWeekdayLabel,
  buildHabitCompletionMap,
  computeHabitStreakFromSet,
  filterAndSortHabits,
  getNextStreakMilestone,
} from '../src/components/habitHelpers.ts';
import { HabitManagerModal } from '../src/components/HabitManagerModal.tsx';
import { StreakProtectionModal } from '../src/components/StreakProtectionModal.tsx';
import { HabitTargetCelebrationModal } from '../src/components/HabitTargetCelebrationModal.tsx';
import { ActivityGrid, ActivityGridSkeleton } from '../src/components/ActivityGrid.tsx';
import { StatsBanner, StatsBannerSkeleton } from '../src/components/StatsBanner.tsx';
import type { Habit, HabitCompletion, DayActivity, ProductivityStats } from '../src/types.ts';

const INVALID_TAILWIND_REGEX = /\b(?:stone-850|stone-750|stone-150|emerald-850)\b/;

function makeHabit(overrides: Partial<Habit> = {}): Habit {
  return {
    id: overrides.id || 'h_1',
    userId: overrides.userId || 'usr_test',
    name: overrides.name || 'Morning Reading',
    category: overrides.category || 'Personal Learning',
    frequency: overrides.frequency || 'daily',
    startDate: overrides.startDate || '2026-12-01',
    dueTime: overrides.dueTime || '08:00',
    target: overrides.target || '30 min',
    description: overrides.description || 'Read 20 pages focused',
    active: overrides.active !== undefined ? overrides.active : true,
    createdAt: overrides.createdAt || '2026-12-01T00:00:00.000Z',
    endDate: overrides.endDate ?? null,
  };
}

describe('Habits, Streaks & Routine Redesign Suite', () => {
  beforeEach(() => {
    localStorageMock.clear();
  });

  it('habitHelpers computes last N dates, completion map, streaks, filters, sorting, and milestone horizon accurately', () => {
    const dates = getLastNDates('2026-12-29', 7);
    assert.deepEqual(dates, [
      '2026-12-23',
      '2026-12-24',
      '2026-12-25',
      '2026-12-26',
      '2026-12-27',
      '2026-12-28',
      '2026-12-29',
    ]);
    assert.equal(getShortWeekdayLabel('2026-12-29'), 'Tu');

    const completions: HabitCompletion[] = [
      { id: 'c1', habitId: 'h_1', userId: 'u1', date: '2026-12-29', completed: true },
      { id: 'c2', habitId: 'h_1', userId: 'u1', date: '2026-12-28', completed: true },
      { id: 'c3', habitId: 'h_1', userId: 'u1', date: '2026-12-27', completed: true },
      { id: 'c4', habitId: 'h_1', userId: 'u1', date: '2026-12-25', completed: true },
    ];
    const map = buildHabitCompletionMap(completions);
    const streak = computeHabitStreakFromSet(map.get('h_1'), '2026-12-29');
    assert.equal(streak.currentStreak, 3);
    assert.equal(streak.totalCompletedDays, 4);

    const list: Habit[] = [
      makeHabit({ id: 'h_a', name: 'Evening Walk', dueTime: '18:30', active: true, frequency: 'daily' }),
      makeHabit({ id: 'h_b', name: 'Morning Reading', dueTime: '07:30', active: true, frequency: 'daily' }),
      makeHabit({ id: 'h_c', name: 'Weekly Review', dueTime: '19:00', active: false, frequency: 'weekly' }),
    ];

    const byTime = filterAndSortHabits(list, {
      filter: 'all',
      query: '',
      sortBy: 'time',
      streaksById: { h_a: 2, h_b: 5, h_c: 0 },
    });
    assert.deepEqual(byTime.map((h) => h.id), ['h_b', 'h_a', 'h_c']);

    const byStreak = filterAndSortHabits(list, {
      filter: 'active',
      query: '',
      sortBy: 'streak',
      streaksById: { h_a: 8, h_b: 3, h_c: 0 },
    });
    assert.deepEqual(byStreak.map((h) => h.id), ['h_a', 'h_b']);

    const byQuery = filterAndSortHabits(list, {
      filter: 'all',
      query: 'weekly',
      sortBy: 'name',
      streaksById: {},
    });
    assert.deepEqual(byQuery.map((h) => h.id), ['h_c']);

    const m0 = getNextStreakMilestone(0);
    assert.equal(m0.nextTarget, 7);
    assert.equal(m0.daysRemaining, 7);
    const m10 = getNextStreakMilestone(10);
    assert.equal(m10.nextTarget, 15);
    assert.equal(m10.daysRemaining, 5);
    assert.equal(m10.progressPercent, 67);
    const m35 = getNextStreakMilestone(35);
    assert.equal(m35.reachedAll, true);
    assert.equal(m35.progressPercent, 100);
  });

  it('HabitManagerModal renders airy redesign with templates in empty state and zero invalid Tailwind classes', () => {
    const emptyHtml = renderToStaticMarkup(
      React.createElement(HabitManagerModal, {
        isOpen: true,
        onClose: () => {},
        habits: [],
        onSaveHabit: () => {},
        onToggleActive: () => {},
        onDeleteHabit: () => {},
        todayDate: '2026-12-29',
      })
    );

    assert.ok(emptyHtml.includes('id="habits-manager-modal"'));
    assert.ok(emptyHtml.includes('Habits &amp; Routines'));
    assert.ok(emptyHtml.includes('id="new-habit-prompt-btn"'));
    assert.ok(emptyHtml.includes('Morning Reading'));
    assert.ok(emptyHtml.includes('Build your calm daily rhythm'));
    assert.equal(INVALID_TAILWIND_REGEX.test(emptyHtml), false, 'Empty HabitManagerModal must have no invalid Tailwind classes');
  });

  it('HabitManagerModal renders search, filter tabs, sort, edit, check-in, and 7-day log strip for populated habits', () => {
    const h1 = makeHabit({ id: 'h_read', name: 'Deep Reading', dueTime: '07:30' });
    const h2 = makeHabit({ id: 'h_pause', name: 'Old Routine', active: false, endDate: '2026-12-20' });
    localStorageMock.setItem(
      'habits_app_habit_completions',
      JSON.stringify([
        { id: 'hc_1', habitId: 'h_read', userId: 'usr_test', date: '2026-12-29', completed: true },
        { id: 'hc_2', habitId: 'h_read', userId: 'usr_test', date: '2026-12-28', completed: true },
      ])
    );

    const html = renderToStaticMarkup(
      React.createElement(HabitManagerModal, {
        isOpen: true,
        onClose: () => {},
        habits: [h1, h2],
        onSaveHabit: () => {},
        onToggleActive: () => {},
        onDeleteHabit: () => {},
        todayDate: '2026-12-29',
      })
    );

    assert.ok(html.includes('id="habit-search-input"'), 'Must render search input');
    assert.ok(html.includes('id="habit-sort-select"'), 'Must render sort selector');
    assert.ok(html.includes('role="tablist"'), 'Must render accessible filter tablist');
    assert.ok(html.includes('role="progressbar"'), 'Must render routine progress bar');
    assert.ok(html.includes('id="checkin-habit-h_read"'), 'Must render today check-in button');
    assert.ok(html.includes('id="edit-habit-h_read"'), 'Must render edit habit button');
    assert.ok(html.includes('id="toggle-habit-active-h_read"'), 'Must render active toggle button');
    assert.ok(html.includes('id="delete-habit-h_read"'), 'Must render delete habit button');
    assert.ok(html.includes('7-day log'), 'Must render 7-day consistency strip');
    assert.ok(html.includes('2d'), 'Must show live 2-day habit streak');
    assert.ok(html.includes('Stopped (2026-12-20)'), 'Must retain stopped habit metadata');
    assert.equal(INVALID_TAILWIND_REGEX.test(html), false, 'Populated HabitManagerModal must have no invalid Tailwind classes');
  });

  it('StreakProtectionModal renders interactive day inspector, milestone horizon, collapsible rules, and zero invalid classes', () => {
    const html = renderToStaticMarkup(
      React.createElement(StreakProtectionModal, {
        isOpen: true,
        onClose: () => {},
        todayDate: '2026-12-29',
      })
    );

    assert.ok(html.includes('id="streak-protection-modal"'));
    assert.ok(html.includes('id="streak-day-inspector"'), 'Must render inline 7-day inspector');
    assert.ok(html.includes('id="streak-rules-toggle-btn"'), 'Must render collapsible rules toggle');
    assert.ok(html.includes('aria-expanded="false"'), 'Rules accordion should start collapsed for calm density');
    assert.ok(html.includes('Next milestone: 7 days'), 'Must render quiet milestone horizon line');
    assert.equal(INVALID_TAILWIND_REGEX.test(html), false, 'StreakProtectionModal must have no invalid Tailwind classes');
  });

  it('HabitTargetCelebrationModal renders Copy Achievement button, motion-safe badge, and clean copy without invalid classes', () => {
    const html = renderToStaticMarkup(
      React.createElement(HabitTargetCelebrationModal, {
        isOpen: true,
        onClose: () => {},
        celebration: {
          habitId: 'global_streak_30',
          targetDays: 30,
          streakCount: 30,
        },
      })
    );

    assert.ok(html.includes('id="copy-milestone-btn"'), 'Must render Copy Achievement button');
    assert.ok(html.includes('aria-live="polite"'), 'Copy button must announce status politely');
    assert.ok(html.includes('aria-modal="true"'), 'Must declare aria-modal');
    assert.ok(html.includes('motion-safe:animate-bounce'), 'Must respect reduced-motion preferences');
    assert.equal(html.includes('🎊'), false, 'Replay button must not contain raw confetti emoji');
    assert.equal(html.includes('🚀'), false, 'Dismiss button must not contain raw rocket emoji');
    assert.equal(INVALID_TAILWIND_REGEX.test(html), false, 'Celebration modal must have no invalid Tailwind classes');
  });

  it('ActivityGrid and StatsBanner (live & skeleton) expose interactive conveniences, a11y labels, and zero invalid classes', () => {
    const days: DayActivity[] = [
      {
        date: '2026-12-28',
        dayOfMonth: 28,
        dayOfWeek: 1,
        isToday: false,
        isSelected: false,
        totalItems: 4,
        completedItems: 4,
        percentage: 100,
        level: 'high',
        isCurrentMonth: true,
        isInCurrentStreak: true,
      },
      {
        date: '2026-12-29',
        dayOfMonth: 29,
        dayOfWeek: 2,
        isToday: true,
        isSelected: true,
        totalItems: 4,
        completedItems: 2,
        percentage: 50,
        level: 'medium',
        isCurrentMonth: true,
        isInCurrentStreak: true,
      },
    ];

    const gridHtml = renderToStaticMarkup(
      React.createElement(ActivityGrid, {
        monthName: 'December',
        year: 2026,
        days,
        selectedDate: '2026-12-29',
        todayDate: '2026-12-29',
        onSelectDate: () => {},
        onPrevMonth: () => {},
        onNextMonth: () => {},
        onCurrentMonth: () => {},
      })
    );
    const gridSkelHtml = renderToStaticMarkup(React.createElement(ActivityGridSkeleton));

    assert.ok(gridHtml.includes('2 active days'), 'ActivityGrid must show inline active-day summary');
    assert.ok(gridHtml.includes('6/8 done'), 'ActivityGrid must show inline completion summary');
    assert.ok(gridHtml.includes('75% rate'), 'ActivityGrid must show monthly completion rate');
    assert.ok(gridHtml.includes('Highlight calendar cells by activity level'), 'Legend must expose interactive filter group');
    assert.equal(INVALID_TAILWIND_REGEX.test(gridHtml), false, 'ActivityGrid must have no invalid Tailwind classes');
    assert.equal(INVALID_TAILWIND_REGEX.test(gridSkelHtml), false, 'ActivityGridSkeleton must have no invalid Tailwind classes');

    const stats: ProductivityStats = {
      completedToday: 3,
      completedThisWeek: 18,
      completedThisMonth: 62,
      overallCompletionPercentage: 84,
      currentStreak: 5,
      longestStreak: 12,
      mostConsistentHabit: {
        id: 'h1',
        name: 'Morning Reading',
        completionCount: 15,
        completionRate: 90,
      },
      streakStatus: {
        currentStreak: 5,
        longestStreak: 12,
        isAtRisk: false,
        isTodayActive: true,
        isTodayFrozen: false,
        isInGracePeriod: false,
        isInDanger: false,
        consecutiveMissedDays: 0,
        availableFreezes: 2,
        maxFreezes: 2,
        activeFreezeDate: null,
        targets: [],
        completedTargetsCount: 0,
        isBrokenStreakDetected: false,
        brokenStreakDays: 0,
        missedDateToRecover: null,
        canRecover: false,
        todayCompletedCount: 3,
        requiredCompletedCount: 1,
        recoveryRequirementsMet: true,
        recoveryCooldownRemainingDays: 0,
        riskMessage: 'Safe today.',
      },
    };

    const bannerHtml = renderToStaticMarkup(
      React.createElement(StatsBanner, {
        stats,
        focusMinutesToday: 75,
        productivityScore: 88,
        productivityGrade: 'A',
        onOpenFocus: () => {},
        onOpenAnalytics: () => {},
        onOpenStreakModal: () => {},
        onOpenWeeklyReview: () => {},
      })
    );
    const bannerSkelHtml = renderToStaticMarkup(React.createElement(StatsBannerSkeleton));

    assert.ok(bannerHtml.includes('aria-label="Current streak 5 days. Manage streak and freezes."'));
    assert.ok(bannerHtml.includes('aria-label="Productivity score 88% grade A. Open Analytics."'));
    assert.equal(INVALID_TAILWIND_REGEX.test(bannerHtml), false, 'StatsBanner must have no invalid Tailwind classes');
    assert.equal(INVALID_TAILWIND_REGEX.test(bannerSkelHtml), false, 'StatsBannerSkeleton must have no invalid Tailwind classes');
  });
});
