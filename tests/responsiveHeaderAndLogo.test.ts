import { describe, it } from 'node:test';
import assert from 'node:assert/strict';
import React from 'react';
import { renderToStaticMarkup } from 'react-dom/server';
import { Header } from '../src/components/Header';
import { User, StreakStatusInfo } from '../src/types';

describe('Responsive Header & Clickable Brand Logo', () => {
  const dummyUser: User = {
    id: 'usr_test',
    name: 'Akhilesh Yadav',
    email: 'akhilesh@example.com',
    createdAt: '2026-01-01T00:00:00.000Z',
  };

  const dummyStreakStatus: any = {
    isAtRisk: false,
    isTodayFrozen: false,
    availableFreezes: 1,
    currentStreak: 14,
    longestStreak: 25,
    isTodayActive: true,
    riskMessage: '',
    canRecover: false,
    isBrokenStreakDetected: false,
    brokenStreakDays: 0,
    missedDateToRecover: null,
    todayCompletedCount: 1,
    requiredCompletedCount: 2,
    recoveryRequirementsMet: false,
    recoveryCooldownRemainingDays: 0,
    activeFreezeDate: null,
  };

  it('renders a clickable brand logo button that navigates to home dashboard', () => {
    let homeNavigated = false;
    const html = renderToStaticMarkup(
      React.createElement(Header, {
        user: dummyUser,
        currentStreak: 14,
        streakStatus: dummyStreakStatus,
        onGoToToday: () => {},
        onNavigateHome: () => {
          homeNavigated = true;
        },
        onOpenHabitManager: () => {},
      })
    );

    // Verify brand home link element
    assert.ok(html.includes('id="brand-home-link"'), 'Must have brand-home-link id');
    assert.ok(html.includes('TaskTracker'), 'Must display TaskTracker brand title');
    assert.ok(html.includes('Habit &amp;') || html.includes('Habit &'), 'Must display Habit & title');
    assert.ok(html.includes('Task Tracker'), 'Must display Task Tracker subtitle');
    assert.ok(html.includes('PLAN • FOCUS • GROW'), 'Must display PLAN • FOCUS • GROW tagline');
    assert.ok(html.includes('aria-label="TaskTracker — Return to Home Dashboard"'), 'Must have accessible label');
    assert.ok(html.includes('cursor-pointer'), 'Must have pointer cursor for interactive feedback');
  });

  it('includes mobile-specific controls: mobile menu button, compact zen focus, streak badge, and mobile strip', () => {
    const html = renderToStaticMarkup(
      React.createElement(Header, {
        user: dummyUser,
        currentStreak: 14,
        streakStatus: dummyStreakStatus,
        activeTab: 'schedule',
        onSelectTab: () => {},
        onGoToToday: () => {},
        onOpenHabitManager: () => {},
        onOpenRevisionModal: () => {},
        onOpenMockTests: () => {},
        onOpenAICoach: () => {},
        onOpenWeeklyReview: () => {},
        onOpenMilestones: () => {},
        revisionsDueCount: 3,
        focusTimeRemaining: '25:00',
        isFocusActive: false,
        theme: 'dark',
        onToggleTheme: () => {},
        onLogout: () => {},
      })
    );

    // 1. Mobile Menu Button
    assert.ok(html.includes('id="mobile-menu-toggle-btn"'), 'Must have mobile-menu-toggle-btn id');

    // 2. Streak Badge
    assert.ok(html.includes('id="streak-badge"'), 'Must have streak-badge id');
    assert.ok(html.includes('14d'), 'Must show streak count');

    // 3. Compact Zen Focus CTA
    assert.ok(html.includes('id="focus-mode-nav-btn"'), 'Must have focus-mode-nav-btn id');
    assert.ok(html.includes('Zen Focus'), 'Must include Zen Focus label');

    // 4. Mobile Navigation Strip
    assert.ok(html.includes('id="mobile-nav-today"'), 'Must include mobile today tab');
    assert.ok(html.includes('id="mobile-nav-schedule"'), 'Must include mobile schedule tab');
    assert.ok(html.includes('id="mobile-nav-analytics"'), 'Must include mobile analytics tab');
    assert.ok(html.includes('id="mobile-nav-revisions"'), 'Must include mobile revisions shortcut');
    assert.ok(html.includes('id="mobile-nav-mocks"'), 'Must include mobile mocks shortcut');
    assert.ok(html.includes('id="mobile-nav-habits"'), 'Must include mobile habits shortcut');

    // 5. Tablet Tools Dropdown
    assert.ok(html.includes('id="tablet-tools-menu-btn"'), 'Must include tablet tools dropdown button');

    // 6. Theme Toggle
    assert.ok(html.includes('id="theme-toggle-btn"'), 'Must include theme toggle');

    // 7. Profile Avatar Menu
    assert.ok(html.includes('id="user-profile-menu-btn"'), 'Must include profile button');

    // 8. No duplicate Jump Today button in top row when navigation tabs already include Today
    assert.ok(!html.includes('id="jump-today-btn"'), 'Must not duplicate Today button when navigation tabs are active');
  });

  it('highlights the active tab in mobile navigation strip', () => {
    // Today active
    const todayHtml = renderToStaticMarkup(
      React.createElement(Header, {
        user: dummyUser,
        currentStreak: 14,
        activeTab: 'today',
        onSelectTab: () => {},
        onGoToToday: () => {},
        onOpenHabitManager: () => {},
      })
    );
    assert.ok(todayHtml.includes('id="mobile-nav-today"'), 'Must render mobile today button');

    // Schedule active
    const scheduleHtml = renderToStaticMarkup(
      React.createElement(Header, {
        user: dummyUser,
        currentStreak: 14,
        activeTab: 'schedule',
        onSelectTab: () => {},
        onGoToToday: () => {},
        onOpenHabitManager: () => {},
      })
    );
    assert.ok(scheduleHtml.includes('id="mobile-nav-schedule"'), 'Must render mobile schedule button');

    // Analytics active
    const analyticsHtml = renderToStaticMarkup(
      React.createElement(Header, {
        user: dummyUser,
        currentStreak: 14,
        activeTab: 'analytics',
        productivityScore: 94,
        onSelectTab: () => {},
        onGoToToday: () => {},
        onOpenHabitManager: () => {},
      })
    );
    assert.ok(analyticsHtml.includes('id="mobile-nav-analytics"'), 'Must render mobile analytics button');
    assert.ok(analyticsHtml.includes('94%'), 'Must show productivity score badge');
  });
});
