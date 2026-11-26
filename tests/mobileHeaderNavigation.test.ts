import { describe, it } from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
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

  it('eliminates duplicate Today button and makes hamburger (<640px) mutually exclusive with horizontal strip (640px-767px)', () => {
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

    // No duplicate jump-today-btn in top bar when primary navigation tabs are active
    assert.ok(
      !html.includes('id="jump-today-btn"'),
      'Must NOT render duplicate jump-today-btn in top bar when navigation tabs already include Today'
    );

    // Hamburger button only appears on narrow mobile (<640px) where horizontal strip is hidden
    assert.ok(
      html.includes('id="mobile-menu-toggle-btn"') && html.includes('sm:hidden'),
      'Hamburger menu toggle must be restricted to narrow screens (<640px) via sm:hidden'
    );

    // Horizontal strip only appears on 640px-767px where hamburger is hidden and desktop bar is not yet shown
    assert.ok(
      html.includes('hidden sm:block md:hidden'),
      'Horizontal navigation strip must be strictly mutually exclusive with mobile hamburger (<640px) and desktop bar (>=768px)'
    );

    // Fallback jump-today-btn renders cleanly when onSelectTab is omitted
    const fallbackHtml = renderToStaticMarkup(
      React.createElement(Header, {
        user: dummyUser,
        currentStreak: 12,
        streakStatus: dummyStreakStatus,
        activeTab: 'today',
        onGoToToday: () => {},
        onOpenHabitManager: () => {},
      })
    );
    assert.ok(
      fallbackHtml.includes('id="jump-today-btn"') && fallbackHtml.includes('hidden sm:flex'),
      'Fallback jump-today-btn should render when onSelectTab is omitted'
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

  it('uses HeaderNavigation single source of truth across desktop, horizontal strip, and mobile drawer without duplicates', async () => {
    const { buildHeaderNavItems, HeaderNavigation } = await import('../src/components/HeaderNavigation');
    const selectedTabs: string[] = [];
    let navigatedHome = 0;
    let wentToToday = 0;
    let openedHabits = 0;
    let openedRevisions = 0;
    let openedMocks = 0;

    const items = buildHeaderNavItems({
      activeTab: 'syllabus',
      productivityScore: 76,
      revisionsDueCount: 3,
      onSelectTab: (t) => selectedTabs.push(t),
      onGoToToday: () => {
        wentToToday += 1;
      },
      onNavigateHome: () => {
        navigatedHome += 1;
      },
      onOpenHabitManager: () => {
        openedHabits += 1;
      },
      onOpenRevisionModal: () => {
        openedRevisions += 1;
      },
      onOpenMockTests: () => {
        openedMocks += 1;
      },
    });

    // Verify all 7 core items exist exactly once in the shared list
    const keys = items.map((i) => i.key);
    assert.deepEqual(keys, ['today', 'schedule', 'analytics', 'syllabus', 'revisions', 'mocks', 'habits']);

    // Verify clicking Schedule routes home without accidentally calling onGoToToday (which switches to 'today')
    items.find((i) => i.key === 'schedule')!.onSelect();
    assert.equal(navigatedHome, 1);
    assert.equal(wentToToday, 0);

    // Verify clicking Today selects today and calls onGoToToday
    items.find((i) => i.key === 'today')!.onSelect();
    assert.deepEqual(selectedTabs, ['today']);
    assert.equal(wentToToday, 1);

    // Verify modal items route cleanly
    items.find((i) => i.key === 'revisions')!.onSelect();
    items.find((i) => i.key === 'mocks')!.onSelect();
    items.find((i) => i.key === 'habits')!.onSelect();
    assert.equal(openedRevisions, 1);
    assert.equal(openedMocks, 1);
    assert.equal(openedHabits, 1);

    // Render mobile-drawer variant and confirm active Syllabus tab + single instance of each route
    const drawerHtml = renderToStaticMarkup(
      React.createElement(HeaderNavigation, {
        items,
        variant: 'mobile-drawer',
      })
    );
    assert.equal((drawerHtml.match(/id="mobile-drawer-today"/g) || []).length, 1);
    assert.equal((drawerHtml.match(/id="mobile-drawer-schedule"/g) || []).length, 1);
    assert.equal((drawerHtml.match(/id="mobile-drawer-syllabus"/g) || []).length, 1);
    assert.ok(drawerHtml.includes('aria-current="page"'), 'Active tab must carry aria-current="page"');
    assert.ok(!drawerHtml.includes('Unified Zen Focus'), 'Mobile drawer must not duplicate top-bar Focus CTA');
  });

  it('preserves viewport sticky header compatibility and accessible smooth scrolling rules', () => {
    const cssPath = path.resolve(process.cwd(), 'src/index.css');
    const css = fs.readFileSync(cssPath, 'utf-8');

    // Root container must use overflow-x: clip rather than overflow-x: hidden so position: sticky sticks to the viewport
    const rootBlockMatch = css.match(/html,\s*body,\s*#root\s*\{[^}]*\}/);
    assert.ok(rootBlockMatch, 'Expected html, body, #root base rule in src/index.css');
    assert.ok(
      rootBlockMatch[0].includes('overflow-x: clip;'),
      'html, body, #root must use overflow-x: clip to avoid breaking position: sticky'
    );
    assert.ok(
      !rootBlockMatch[0].includes('overflow-x: hidden'),
      'html, body, #root must not use overflow-x: hidden which breaks sticky headers'
    );

    // Smooth scrolling + sticky offset + reduced motion compliance
    assert.ok(css.includes('--app-header-offset:'), 'Responsive --app-header-offset CSS variable must be defined');
    assert.ok(css.includes('scroll-behavior: smooth;'), 'Global smooth scrolling must be enabled on html');
    assert.ok(css.includes('scroll-padding-top: var(--app-header-offset);'), 'html must define scroll-padding-top for sticky header clearance');
    assert.ok(css.includes('scroll-margin-top: var(--app-header-offset);'), 'Main sections must define scroll-margin-top for sticky header clearance');
    assert.ok(
      css.includes('@media (prefers-reduced-motion: reduce)') && css.includes('scroll-behavior: auto !important;'),
      'Reduced motion preference must disable smooth scrolling'
    );

    // Header renders sticky top-0 z-40 with stable non-jumping height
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
    assert.ok(html.includes('id="app-header"'), 'Main header must have id="app-header"');
    assert.ok(html.includes('sticky top-0 z-40'), 'Main header must be sticky at top-0 with z-40');
    assert.ok(html.includes('h-14 sm:h-[72px]'), 'Header height must stay consistent across scroll states');
  });

  it('applies subtle tactile active:scale-95 press transitions consistently to clickable Header and Zen Focus controls', async () => {
    const cssPath = path.resolve(process.cwd(), 'src/index.css');
    const css = fs.readFileSync(cssPath, 'utf-8');
    assert.ok(css.includes('touch-action: manipulation;'), 'Buttons should use touch-action: manipulation for snappy mobile touch response');
    assert.ok(css.includes('scale: 1 !important;'), 'Reduced-motion media query must neutralize active press scaling');

    // Render full Header with all interactive buttons enabled
    const headerHtml = renderToStaticMarkup(
      React.createElement(Header, {
        user: dummyUser,
        isAdmin: true,
        currentStreak: 12,
        streakStatus: dummyStreakStatus,
        activeTab: 'today',
        onSelectTab: () => {},
        onGoToToday: () => {},
        onOpenHabitManager: () => {},
        onOpenStreakProtection: () => {},
        onOpenCommandPalette: () => {},
        onToggleTheme: () => {},
        onOpenAdminPortal: () => {},
        onOpenAccountSettings: () => {},
      })
    );

    const headerButtonIds = [
      'brand-home-link',
      'nav-tab-today',
      'streak-badge',
      'tablet-tools-menu-btn',
      'focus-mode-nav-btn',
      'open-command-palette-btn',
      'theme-toggle-btn',
      'admin-portal-header-btn',
      'mobile-menu-toggle-btn',
      'user-profile-menu-btn',
    ];

    for (const id of headerButtonIds) {
      const btnMatch = headerHtml.match(new RegExp(`<button[^>]*id="${id}"[^>]*>`));
      assert.ok(btnMatch, `Expected header button #${id}`);
      assert.ok(btnMatch[0].includes('active:scale-95'), `Button #${id} must include active:scale-95`);
      assert.ok(btnMatch[0].includes('duration-150 ease-out'), `Button #${id} must include smooth 150ms ease-out transition`);
    }

    // Streak indicator must NOT have active:scale-95 when non-clickable (no handler)
    const staticStreakHtml = renderToStaticMarkup(
      React.createElement(Header, {
        user: dummyUser,
        currentStreak: 12,
        activeTab: 'today',
        onSelectTab: () => {},
        onGoToToday: () => {},
        onOpenHabitManager: () => {},
      })
    );
    const staticStreakBtn = staticStreakHtml.match(/<button[^>]*id="streak-badge"[^>]*>/);
    assert.ok(staticStreakBtn, 'Expected streak badge');
    assert.ok(!staticStreakBtn[0].includes('active:scale-95'), 'Non-clickable streak badge must not apply active:scale-95');

    // Render ZenFocusMode in idle state and verify all interactive controls use active:scale-95 (and no excessive active:scale-90)
    const { ZenFocusMode } = await import('../src/components/ZenFocusMode');
    const zenHtml = renderToStaticMarkup(
      React.createElement(ZenFocusMode, {
        isOpen: true,
        onClose: () => {},
        timerState: {
          status: 'idle',
          mode: '50/10',
          focusMinutes: 50,
          breakMinutes: 10,
          totalSeconds: 3000,
          remainingSeconds: 3000,
          elapsedSeconds: 0,
          isBreakPhase: false,
          taskTitle: 'Deep Work',
        },
        onStart: () => {},
        onPause: () => {},
        onResume: () => {},
        onStop: () => {},
        onComplete: () => {},
        onStartBreak: () => {},
        onAddTime: () => {},
        onSelectMode: () => {},
        onSelectTask: () => {},
        soundEnabled: true,
        onToggleSound: () => {},
        todayDate: '2026-11-26',
      })
    );

    const zenButtonIds = [
      'zen-theme-selector-btn',
      'zen-preset-selector-btn',
      'zen-subject-selector-btn',
      'zen-checklist-toggle-btn',
      'zen-history-toggle-btn',
      'zen-breathe-toggle-btn',
      'zen-audio-toggle-btn',
      'zen-chime-toggle-btn',
      'zen-fullscreen-toggle-btn',
      'zen-close-btn',
      'zen-reset-btn',
      'zen-primary-action-btn',
      'zen-complete-btn',
      'zen-break-btn',
    ];

    for (const id of zenButtonIds) {
      const btnMatch = zenHtml.match(new RegExp(`<button[^>]*id="${id}"[^>]*>`));
      assert.ok(btnMatch, `Expected Zen Focus button #${id}`);
      assert.ok(btnMatch[0].includes('active:scale-95'), `Zen button #${id} must include active:scale-95`);
      assert.ok(btnMatch[0].includes('duration-150 ease-out'), `Zen button #${id} must include smooth 150ms ease-out transition`);
    }
    assert.ok(!zenHtml.includes('active:scale-90'), 'ZenFocusMode must not use excessive active:scale-90 scaling');
  });
});
