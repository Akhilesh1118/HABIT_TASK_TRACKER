import { describe, it, beforeEach } from 'node:test';
import assert from 'node:assert/strict';
import React from 'react';
import { renderToStaticMarkup } from 'react-dom/server';
import {
  analyzePeakHours,
  extractISTDateAndHour,
  formatFocusMinutesCompact,
  getPeriodKeyForHour,
} from '../src/utils/peakHourAnalytics';
import { Header } from '../src/components/Header';
import { PeakHourAnalyticsCard } from '../src/components/PeakHourAnalyticsCard';
import { storageService } from '../src/services/storageService';
import { FocusSession, Task, TaskCompletion, User } from '../src/types';

// Minimal in-memory localStorage polyfill for Node SSR tests
class MemoryStorage {
  private store = new Map<string, string>();
  get length() {
    return this.store.size;
  }
  clear() {
    this.store.clear();
  }
  getItem(key: string) {
    return this.store.has(key) ? this.store.get(key)! : null;
  }
  key(index: number) {
    return Array.from(this.store.keys())[index] ?? null;
  }
  removeItem(key: string) {
    this.store.delete(key);
  }
  setItem(key: string, value: string) {
    this.store.set(key, String(value));
  }
}

if (typeof (globalThis as any).localStorage === 'undefined') {
  (globalThis as any).localStorage = new MemoryStorage();
}
if (typeof (globalThis as any).window === 'undefined') {
  (globalThis as any).window = globalThis;
}

describe('Task #5 — Peak-Hour Analytics & Cleaner Navigation', () => {
  beforeEach(() => {
    (globalThis as any).localStorage.clear();
  });

  describe('extractISTDateAndHour & formatting helpers', () => {
    it('converts UTC timestamps accurately to IST (Asia/Kolkata UTC+5:30) including date rollover', () => {
      // 01:00 UTC => 06:30 IST same day
      const morning = extractISTDateAndHour('2026-11-25T01:00:00.000Z');
      assert.deepEqual(morning, { dateStr: '2026-11-25', hour: 6 });

      // 19:00 UTC => 00:30 IST next day
      const midnightRollover = extractISTDateAndHour('2026-11-24T19:00:00.000Z');
      assert.deepEqual(midnightRollover, { dateStr: '2026-11-25', hour: 0 });

      // Invalid / missing timestamps return null
      assert.equal(extractISTDateAndHour(null), null);
      assert.equal(extractISTDateAndHour(''), null);
      assert.equal(extractISTDateAndHour('not-a-date'), null);
    });

    it('maps IST hours to the right time-of-day periods and formats focus minutes cleanly', () => {
      assert.equal(getPeriodKeyForHour(5), 'morning');
      assert.equal(getPeriodKeyForHour(11), 'morning');
      assert.equal(getPeriodKeyForHour(12), 'afternoon');
      assert.equal(getPeriodKeyForHour(16), 'afternoon');
      assert.equal(getPeriodKeyForHour(17), 'evening');
      assert.equal(getPeriodKeyForHour(20), 'evening');
      assert.equal(getPeriodKeyForHour(21), 'night');
      assert.equal(getPeriodKeyForHour(2), 'night');

      assert.equal(formatFocusMinutesCompact(0), '0m');
      assert.equal(formatFocusMinutesCompact(45), '45m');
      assert.equal(formatFocusMinutesCompact(60), '1h');
      assert.equal(formatFocusMinutesCompact(135), '2h 15m');
    });
  });

  describe('analyzePeakHours', () => {
    it('returns clean empty analysis when no activity exists in the requested window', () => {
      const result = analyzePeakHours({
        focusSessions: [],
        tasks: [],
        taskCompletions: [],
        referenceDate: '2026-11-25',
        rangeDays: 14,
      });

      assert.equal(result.hasData, false);
      assert.equal(result.peakWindow, null);
      assert.equal(result.bestPeriod, null);
      assert.equal(result.buckets.length, 12);
      assert.equal(result.periods.length, 4);
      assert.equal(result.totalFocusMinutes, 0);
      assert.equal(result.totalTasksCompleted, 0);
    });

    it('aggregates focus sessions and deduplicated task completions by IST 2-hour window and detects peak', () => {
      const focusSessions: FocusSession[] = [
        // 06:30 IST on 2026-11-25 -> 6 AM – 8 AM bucket (90 mins)
        {
          id: 'fs_1',
          taskTitle: 'Polity Revision',
          mode: '50/10',
          targetFocusMinutes: 90,
          actualSecondsSpent: 5400,
          date: '2026-11-25',
          startedAt: '2026-11-25T01:00:00.000Z',
          completedAt: '2026-11-25T02:30:00.000Z',
          wasCompletedNaturally: true,
        },
        // 18:30 IST on 2026-11-24 -> 6 PM – 8 PM bucket (30 mins)
        {
          id: 'fs_2',
          taskTitle: 'Quant Drills',
          mode: '50/10',
          targetFocusMinutes: 30,
          actualSecondsSpent: 1800,
          date: '2026-11-24',
          startedAt: '2026-11-24T13:00:00.000Z',
          completedAt: '2026-11-24T13:30:00.000Z',
          wasCompletedNaturally: true,
        },
        // Out of 7-day range (2026-11-10) -> must be excluded for rangeDays=7
        {
          id: 'fs_old',
          taskTitle: 'Old Session',
          mode: '50/10',
          targetFocusMinutes: 120,
          actualSecondsSpent: 7200,
          date: '2026-11-10',
          startedAt: '2026-11-10T16:00:00.000Z',
          completedAt: '2026-11-10T18:00:00.000Z',
          wasCompletedNaturally: true,
        },
      ];

      const tasks: Task[] = [
        // Same task recorded in both Task[] and TaskCompletion[] -> should count ONLY ONCE
        {
          id: 'task_1',
          userId: 'u1',
          title: 'Finish Article 32 Notes',
          category: 'SSC CGL',
          date: '2026-11-25',
          scheduledDate: '2026-11-25',
          completed: true,
          completedAt: '2026-11-25T01:45:00.000Z', // 07:15 IST -> 6 AM – 8 AM
          createdAt: '2026-11-25T00:00:00.000Z',
          updatedAt: '2026-11-25T01:45:00.000Z',
        },
        // Distinct completed task only on Task[] -> should count once
        {
          id: 'task_2',
          userId: 'u1',
          title: 'Solve 25 Reasoning Questions',
          category: 'SSC CGL',
          date: '2026-11-24',
          scheduledDate: '2026-11-24',
          completed: true,
          completedAt: '2026-11-24T13:15:00.000Z', // 18:45 IST -> 6 PM – 8 PM
          createdAt: '2026-11-24T00:00:00.000Z',
          updatedAt: '2026-11-24T13:15:00.000Z',
        },
      ];

      const taskCompletions: TaskCompletion[] = [
        {
          id: 'tc_1',
          taskId: 'task_1',
          userId: 'u1',
          date: '2026-11-25',
          completed: true,
          completedAt: '2026-11-25T01:45:00.000Z', // duplicate of task_1
        },
      ];

      const result7d = analyzePeakHours({
        focusSessions,
        tasks,
        taskCompletions,
        referenceDate: '2026-11-25',
        rangeDays: 7,
      });

      assert.equal(result7d.hasData, true);
      assert.equal(result7d.totalFocusMinutes, 120);
      assert.equal(result7d.totalFocusSessions, 2);
      assert.equal(result7d.totalTasksCompleted, 2); // deduplicated!
      assert.equal(result7d.activeDaysCount, 2);
      assert.equal(result7d.peakWindow?.rangeLabel, '6 AM – 8 AM');
      assert.equal(result7d.peakWindow?.focusMinutes, 90);
      assert.equal(result7d.peakWindow?.tasksCompleted, 1);
      assert.equal(result7d.bestPeriod?.key, 'morning');
      assert.equal(result7d.bestPeriod?.isBest, true);
      assert.ok(result7d.recommendation.includes('6 AM – 8 AM'));

      // Expanding to 30 days should include fs_old (21:30 IST on Nov 10 -> Night, 120m)
      const result30d = analyzePeakHours({
        focusSessions,
        tasks,
        taskCompletions,
        referenceDate: '2026-11-25',
        rangeDays: 30,
      });
      assert.equal(result30d.totalFocusMinutes, 240);
      assert.equal(result30d.totalFocusSessions, 3);
      assert.equal(result30d.activeDaysCount, 3);
    });
  });

  describe('Header unified navigation & PeakHourAnalyticsCard SSR', () => {
    const dummyUser: User = {
      id: 'usr_nav',
      name: 'Priya Sharma',
      email: 'priya@example.com',
      createdAt: '2026-01-01T00:00:00.000Z',
    };

    it('renders unified Tools dropdown across tablet & desktop and hides duplicate desktop Today button', () => {
      const html = renderToStaticMarkup(
        React.createElement(Header, {
          user: dummyUser,
          currentStreak: 9,
          activeTab: 'analytics',
          productivityScore: 88,
          revisionsDueCount: 4,
          onSelectTab: () => {},
          onGoToToday: () => {},
          onOpenHabitManager: () => {},
          onOpenRevisionModal: () => {},
          onOpenMockTests: () => {},
          onOpenAICoach: () => {},
          onOpenWeeklyReview: () => {},
          onOpenMilestones: () => {},
          onOpenSuggestModal: () => {},
          onOpenCommandPalette: () => {},
          onToggleTheme: () => {},
          onLogout: () => {},
        })
      );

      // Unified Tools button is visible at md+ (no lg:hidden restriction)
      assert.ok(html.includes('id="tablet-tools-menu-btn"'), 'Must render unified Tools menu button');
      assert.ok(!html.includes('hidden md:block lg:hidden'), 'Tools dropdown should be unified across tablet and desktop');
      assert.ok(html.includes('· 4'), 'Tools trigger should display clean inline due revisions count');

      // Duplicate Today button is omitted completely when primary navigation tabs are present
      assert.ok(!html.includes('id="jump-today-btn"'), 'Duplicate jump-today button must not render when primary Today tab exists');
      assert.ok(html.includes('id="mobile-menu-toggle-btn"') && html.includes('sm:hidden'), 'Hamburger toggle must stay hidden on wide screens (>=640px)');

      // Cluttered desktop-only inline button group removed (dropdown closed by default)
      assert.ok(!html.includes('id="header-suggest-feature-btn"'), 'Secondary tool buttons should live inside the Tools menu, not crowd the top bar');

      // Core primary controls remain visible
      assert.ok(html.includes('id="nav-tab-today"'));
      assert.ok(html.includes('id="nav-tab-schedule"'));
      assert.ok(html.includes('id="nav-tab-analytics"'));
      assert.ok(html.includes('id="nav-tab-syllabus"'));
      assert.ok(html.includes('id="focus-mode-nav-btn"'));
      assert.ok(html.includes('id="open-command-palette-btn"'));
    });

    it('renders PeakHourAnalyticsCard cleanly in both empty and populated states', () => {
      const emptyHtml = renderToStaticMarkup(
        React.createElement(PeakHourAnalyticsCard, {
          referenceDate: '2026-11-25',
          refreshTrigger: 0,
          onStartFocusSession: () => {},
        })
      );

      assert.ok(emptyHtml.includes('id="peak-hour-analytics-card"'));
      assert.ok(emptyHtml.includes('id="peak-hour-empty-state"'));
      assert.ok(emptyHtml.includes('Start Focus Session'));
      assert.ok(emptyHtml.includes('id="peak-hour-range-7d"'));
      assert.ok(emptyHtml.includes('id="peak-hour-range-14d"'));
      assert.ok(emptyHtml.includes('id="peak-hour-range-30d"'));

      // Log a real focus session into storageService and re-render
      storageService.saveFocusSession({
        id: 'fs_live_1',
        taskTitle: 'Mock Paper Review',
        mode: '50/10',
        targetFocusMinutes: 50,
        actualSecondsSpent: 3000,
        date: '2026-11-25',
        startedAt: '2026-11-25T03:00:00.000Z', // 08:30 IST -> 8 AM – 10 AM
        completedAt: '2026-11-25T03:50:00.000Z',
        wasCompletedNaturally: true,
      });

      const populatedHtml = renderToStaticMarkup(
        React.createElement(PeakHourAnalyticsCard, {
          referenceDate: '2026-11-25',
          refreshTrigger: 1,
          onStartFocusSession: () => {},
        })
      );

      assert.ok(!populatedHtml.includes('id="peak-hour-empty-state"'));
      assert.ok(populatedHtml.includes('8 AM – 10 AM'), 'Must display computed IST peak window');
      assert.ok(populatedHtml.includes('Morning'), 'Must display best time-of-day period');
      assert.ok(populatedHtml.includes('50m'), 'Must display total timed focus');
    });
  });
});
