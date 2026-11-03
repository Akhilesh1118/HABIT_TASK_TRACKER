import { describe, it } from 'node:test';
import assert from 'node:assert/strict';
import React from 'react';
import { renderToStaticMarkup } from 'react-dom/server';
import { Header } from '../src/components/Header';
import { User, StreakStatusInfo } from '../src/types';

describe('Mobile Header & Navigation Redesign (UX & Responsiveness)', () => {
  const dummyUser: User = {
    id: 'usr_mobile_test',
    name: 'Akhilesh Yadav',
    email: 'akhilesh@example.com',
    createdAt: '2026-01-01T00:00:00.000Z',
  };

  const dummyStreakStatus: any = {
    isAtRisk: false,
    isTodayFrozen: false,
    availableFreezes: 1,
    currentStreak: 12,
    longestStreak: 20,
    isTodayActive: true,
  };

  it('renders a sticky header with safe-area support and compact mobile height', () => {
    const html = renderToStaticMarkup(
      React.createElement(Header, {
        user: dummyUser,
        currentStreak: 12,
        streakStatus: dummyStreakStatus,
        activeTab: 'today',
        onSelectTab: () => {},
        onGoToToday: () => {},
        onOpenHabitManager: () => {},
      })
    );

    // 1. Sticky positioning & safe area
    assert.ok(html.includes('sticky top-0'), 'Header must be sticky at the top');
    assert.ok(html.includes('pt-[env(safe-area-inset-top,0px)]'), 'Header must support mobile safe-area inset');
    assert.ok(html.includes('h-14 sm:h-[72px]') || html.includes('h-15 sm:h-20'), 'Header must have compact mobile height');
  });

  it('hides duplicate top-row Today button on mobile screens (<640px)', () => {
    const html = renderToStaticMarkup(
      React.createElement(Header, {
        user: dummyUser,
        currentStreak: 12,
        streakStatus: dummyStreakStatus,
        activeTab: 'today',
        onSelectTab: () => {},
        onGoToToday: () => {},
        onOpenHabitManager: () => {},
      })
    );

    // jump-today-btn must have hidden sm:flex to prevent horizontal overcrowding on mobile
    assert.ok(
      html.includes('id="jump-today-btn"') && html.includes('hidden sm:flex'),
      'jump-today-btn must be hidden on mobile (< 640px) to prevent right-edge clipping'
    );
  });

  it('renders single-row horizontal scrolling navigation strip with 40px touch targets and invisible scrollbars', () => {
    const html = renderToStaticMarkup(
      React.createElement(Header, {
        user: dummyUser,
        currentStreak: 12,
        streakStatus: dummyStreakStatus,
        activeTab: 'schedule',
        productivityScore: 92,
        revisionsDueCount: 4,
        onSelectTab: () => {},
        onGoToToday: () => {},
        onOpenHabitManager: () => {},
        onOpenRevisionModal: () => {},
        onOpenMockTests: () => {},
      })
    );

    // 1. Navigation strip container
    assert.ok(html.includes('id="mobile-navigation-strip"'), 'Must have mobile-navigation-strip id');
    assert.ok(html.includes('overflow-x-auto'), 'Must be horizontally scrollable');
    assert.ok(html.includes('whitespace-nowrap'), 'Must not wrap items into multiple rows');
    assert.ok(html.includes('[scrollbar-width:none]'), 'Must hide scrollbar cross-browser');

    // 2. Primary 4 tabs with 40px minimum touch target height
    assert.ok(html.includes('id="mobile-nav-today"'), 'Must have mobile Today tab');
    assert.ok(html.includes('id="mobile-nav-schedule"'), 'Must have mobile Schedule tab');
    assert.ok(html.includes('id="mobile-nav-analytics"'), 'Must have mobile Analytics tab');
    assert.ok(html.includes('id="mobile-nav-revisions"'), 'Must have mobile Revisions tab');
    assert.ok(html.includes('min-h-[40px]'), 'Navigation tabs must provide at least 40px touch target');

    // 3. Revisions badge
    assert.ok(html.includes('4'), 'Must display due revisions count badge');
  });

  it('highlights active tab in mobile navigation strip with high-contrast styles', () => {
    // 1. Schedule active
    const scheduleHtml = renderToStaticMarkup(
      React.createElement(Header, {
        user: dummyUser,
        currentStreak: 12,
        activeTab: 'schedule',
        onSelectTab: () => {},
        onGoToToday: () => {},
        onOpenHabitManager: () => {},
      })
    );
    assert.ok(scheduleHtml.includes('bg-stone-900 dark:bg-stone-100'), 'Schedule must have active dark pill styling');

    // 2. Today active
    const todayHtml = renderToStaticMarkup(
      React.createElement(Header, {
        user: dummyUser,
        currentStreak: 12,
        activeTab: 'today',
        onSelectTab: () => {},
        onGoToToday: () => {},
        onOpenHabitManager: () => {},
      })
    );
    assert.ok(todayHtml.includes('bg-emerald-600 text-white'), 'Today must have active emerald pill styling');
  });
});
