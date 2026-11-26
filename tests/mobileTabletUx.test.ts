import { describe, it } from 'node:test';
import assert from 'node:assert/strict';
import React from 'react';
import { renderToStaticMarkup } from 'react-dom/server';
import { Header } from '../src/components/Header';
import { StatsBanner, StatsBannerSkeleton } from '../src/components/StatsBanner';
import { TodayTasksPage } from '../src/components/TodayTasksPage';
import { ActionToast } from '../src/components/ActionToast';
import { MiniFocusBar } from '../src/components/MiniFocusBar';
import {
  ActiveFocusTimerState,
  DailySummaryItem,
  ProductivityStats,
  User,
} from '../src/types';

describe('Mobile & Tablet UI/UX Improvements', () => {
  const dummyUser: User = {
    id: 'usr_resp_test',
    name: 'Akhilesh Yadav',
    email: 'akhilesh@example.com',
    createdAt: '2026-01-01T00:00:00.000Z',
  };

  const dummyStreakStatus: any = {
    isAtRisk: false,
    isTodayFrozen: false,
    availableFreezes: 1,
    currentStreak: 9,
    longestStreak: 18,
    isTodayActive: true,
  };

  const dummyStats: ProductivityStats = {
    completedToday: 5,
    completedThisWeek: 24,
    completedThisMonth: 86,
    overallCompletionPercentage: 82,
    currentStreak: 9,
    longestStreak: 18,
    mostConsistentHabit: {
      id: 'hab_dsa',
      name: 'Morning DSA Practice',
      completionCount: 18,
      completionRate: 90,
    },
  };

  const dummyItems: DailySummaryItem[] = [
    {
      id: 'task_resp_1',
      title: 'Revise Quantitative Aptitude Algebra Formulas',
      category: 'SSC CGL',
      dueDate: '2026-11-25',
      duration: '45 min',
      completed: false,
      isHabit: false,
      isTopPriority: true,
      priorityRank: 1,
    },
  ];

  it('prevents tablet header overflow and declutters mobile top bar', () => {
    const html = renderToStaticMarkup(
      React.createElement(Header, {
        user: dummyUser,
        currentStreak: 9,
        streakStatus: dummyStreakStatus,
        activeTab: 'today',
        onSelectTab: () => {},
        onGoToToday: () => {},
        onOpenHabitManager: () => {},
        onOpenCommandPalette: () => {},
        onToggleTheme: () => {},
      })
    );

    // Compact logo mark on tablet (md) while keeping full wordmark on mobile & desktop
    assert.ok(
      html.includes('flex md:hidden lg:flex'),
      'Header brand wordmark should collapse cleanly on tablet (md) to avoid nav overflow'
    );

    // Mobile top bar decluttering: theme toggle & quick search hidden below sm (moved into mobile drawer)
    assert.ok(
      html.includes('id="open-command-palette-btn"') && html.includes('hidden sm:flex'),
      'Quick search button should stay hidden below sm in top bar to declutter mobile header'
    );
    assert.ok(
      html.includes('id="theme-toggle-btn"') && html.includes('hidden sm:flex'),
      'Theme toggle button should stay hidden below sm in top bar to declutter mobile header'
    );

    // Uniform 36px aligned mobile menu toggle matching sibling streak, focus & profile controls
    assert.ok(
      html.includes('id="mobile-menu-toggle-btn"') && html.includes('w-9 h-9'),
      'Mobile menu toggle must align cleanly at 36x36px with sibling header controls'
    );
    assert.strictEqual((html.match(/id="streak-badge"/g) || []).length, 1);
    assert.strictEqual((html.match(/id="focus-mode-nav-btn"/g) || []).length, 1);
    assert.strictEqual((html.match(/id="mobile-menu-toggle-btn"/g) || []).length, 1);

    // Subtle right-edge scroll cue on mobile nav strip
    assert.ok(
      html.includes('bg-gradient-to-l from-stone-50'),
      'Mobile navigation strip should include a subtle right-edge scroll cue'
    );
  });

  it('renders StatsBanner and skeleton with balanced 4-column tablet grid without orphan card', () => {
    const bannerHtml = renderToStaticMarkup(
      React.createElement(StatsBanner, {
        stats: dummyStats,
        focusMinutesToday: 60,
        productivityScore: 86,
        productivityGrade: 'A',
      })
    );

    const skeletonHtml = renderToStaticMarkup(React.createElement(StatsBannerSkeleton));

    assert.ok(
      bannerHtml.includes('grid-cols-2 sm:grid-cols-4 lg:grid-cols-7'),
      'StatsBanner must use a 4-column tablet grid'
    );
    assert.ok(
      bannerHtml.includes('col-span-2 sm:col-span-2 lg:col-span-1'),
      'Top Habit card must span 2 columns on tablet to eliminate the single orphan card'
    );
    assert.ok(
      skeletonHtml.includes('grid-cols-2 sm:grid-cols-4 lg:grid-cols-7'),
      'StatsBannerSkeleton must match StatsBanner tablet grid geometry'
    );
  });

  it('renders TodayTasksPage with stacked mobile rows, 40px checkbox hitboxes, and scrollable filters', () => {
    const html = renderToStaticMarkup(
      React.createElement(TodayTasksPage, {
        todayDate: '2026-11-25',
        items: dummyItems,
        userName: 'Akhilesh',
        focusMinutesToday: 45,
        onToggleTask: () => {},
        onAddTask: () => {},
        onEditTask: () => {},
        onDeleteTask: () => {},
        onOpenFocusModal: () => {},
        onSwitchToCalendar: () => {},
      })
    );

    assert.ok(
      html.includes('flex-col sm:flex-row sm:items-center'),
      'TodayTasksPage task rows must stack vertically on narrow mobile screens'
    );
    assert.ok(
      html.includes('min-w-[40px] min-h-[40px]'),
      'TodayTasksPage checkboxes must provide 40x40px mobile touch hitboxes'
    );
    assert.ok(
      html.includes('overflow-x-auto scrollbar-none whitespace-nowrap'),
      'Status filter pills should scroll smoothly horizontally on mobile'
    );
  });

  it('positions ActionToast and MiniFocusBar with mobile insets and safe-area bottom clearance', () => {
    const toastHtml = renderToStaticMarkup(
      React.createElement(ActionToast, {
        toast: {
          id: 1,
          title: 'Task deleted',
          message: 'Removed from schedule',
          undoLabel: 'Undo',
          onUndo: () => {},
        },
        onDismiss: () => {},
      })
    );

    const timerState: ActiveFocusTimerState = {
      sessionId: 'sess_resp_1',
      status: 'running',
      mode: '50/10',
      taskId: 'task_resp_1',
      taskTitle: 'Deep Practice Session',
      taskCategory: 'SSC CGL',
      focusMinutes: 50,
      breakMinutes: 10,
      isBreakPhase: false,
      totalSeconds: 3000,
      remainingSeconds: 1800,
      targetEndTime: null,
      lastTickAt: Date.now(),
      elapsedSeconds: 1200,
      startedAt: '2026-11-25T10:00:00.000Z',
    };

    const miniBarHtml = renderToStaticMarkup(
      React.createElement(MiniFocusBar, {
        timerState,
        onOpenFocusModal: () => {},
        onPause: () => {},
        onResume: () => {},
        onComplete: () => {},
      })
    );

    for (const [label, html] of [
      ['ActionToast', toastHtml],
      ['MiniFocusBar', miniBarHtml],
    ]) {
      assert.ok(
        html.includes('left-3 right-3'),
        `${label} must span full mobile width with clean 12px horizontal margins`
      );
      assert.ok(
        html.includes('env(safe-area-inset-bottom,0px)'),
        `${label} must respect mobile home-indicator safe-area inset`
      );
    }
  });
});
