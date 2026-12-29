import { describe, it } from 'node:test';
import assert from 'node:assert/strict';
import React from 'react';
import { renderToStaticMarkup } from 'react-dom/server';
import { Header } from '../src/components/Header';
import { buildHeaderNavItems, HeaderNavigation } from '../src/components/HeaderNavigation';
import { CommandPaletteModal } from '../src/components/CommandPaletteModal';
import {
  MAX_RECENT_COMMANDS,
  RECENT_COMMANDS_STORAGE_KEY,
  filterMatchesAllTerms,
  loadRecentCommandIds,
  parseCommandQuery,
  saveRecentCommandId,
} from '../src/components/commandPaletteHelpers';
import { DailySummaryItem, User } from '../src/types';

function createMemoryStorage() {
  const map = new Map<string, string>();
  return {
    getItem: (k: string) => map.get(k) ?? null,
    setItem: (k: string, v: string) => {
      map.set(k, v);
    },
    dump: () => map,
  };
}

describe('Command Palette Helpers', () => {
  it('parses scope prefixes accurately', () => {
    assert.deepEqual(parseCommandQuery(''), {
      raw: '',
      prefixScope: null,
      prefixSymbol: null,
      searchText: '',
      isQuickAddExplicit: false,
      quickAddTitle: '',
      prefersTomorrow: false,
    });

    const actions = parseCommandQuery('> theme');
    assert.equal(actions.prefixScope, 'actions');
    assert.equal(actions.searchText, 'theme');
    assert.equal(actions.quickAddTitle, '');

    const tasks = parseCommandQuery('# polity');
    assert.equal(tasks.prefixScope, 'tasks');
    assert.equal(tasks.searchText, 'polity');
    assert.equal(tasks.quickAddTitle, 'polity');

    const syllabus = parseCommandQuery('/algebra');
    assert.equal(syllabus.prefixScope, 'syllabus');
    assert.equal(syllabus.searchText, 'algebra');
    assert.equal(syllabus.quickAddTitle, '');

    const revisions = parseCommandQuery('r history');
    assert.equal(revisions.prefixScope, 'revisions');
    assert.equal(revisions.searchText, 'history');
    assert.equal(revisions.quickAddTitle, '');
  });

  it('parses explicit quick-add prefixes and natural tomorrow cues', () => {
    const plus = parseCommandQuery('+ Revise Articles');
    assert.equal(plus.isQuickAddExplicit, true);
    assert.equal(plus.quickAddTitle, 'Revise Articles');
    assert.equal(plus.prefersTomorrow, false);

    const trailingTomorrow = parseCommandQuery('Read Polity tomorrow');
    assert.equal(trailingTomorrow.quickAddTitle, 'Read Polity');
    assert.equal(trailingTomorrow.prefersTomorrow, true);

    const leadingTomorrow = parseCommandQuery('t tomorrow: Solve 25 Quant PYQs');
    assert.equal(leadingTomorrow.isQuickAddExplicit, true);
    assert.equal(leadingTomorrow.quickAddTitle, 'Solve 25 Quant PYQs');
    assert.equal(leadingTomorrow.prefersTomorrow, true);

    const shortGuard = parseCommandQuery('tomorrow');
    assert.equal(shortGuard.prefersTomorrow, false);
    assert.equal(shortGuard.quickAddTitle, 'tomorrow');
  });

  it('matches multi-term queries case-insensitively', () => {
    assert.equal(filterMatchesAllTerms('SSC CGL Polity Mock Test', 'polity mock'), true);
    assert.equal(filterMatchesAllTerms('SSC CGL Polity Mock Test', 'polity quant'), false);
    assert.equal(filterMatchesAllTerms('Anything', '   '), true);
  });

  it('persists recent commands with deduplication, cap, and SSR safety', () => {
    assert.deepEqual(loadRecentCommandIds(null), []);
    assert.deepEqual(saveRecentCommandId('open-focus-mode', null), ['open-focus-mode']);
    assert.deepEqual(loadRecentCommandIds(null), []);

    const store = createMemoryStorage();
    saveRecentCommandId('quick-add-today', store);
    assert.deepEqual(loadRecentCommandIds(store), []);

    saveRecentCommandId('a', store);
    saveRecentCommandId('b', store);
    saveRecentCommandId('c', store);
    saveRecentCommandId('d', store);
    saveRecentCommandId('e', store);
    saveRecentCommandId('f', store);
    saveRecentCommandId('c', store);

    const loaded = loadRecentCommandIds(store);
    assert.equal(loaded.length, MAX_RECENT_COMMANDS);
    assert.deepEqual(loaded, ['c', 'f', 'e', 'd', 'b']);

    // Handles corrupt JSON gracefully
    store.setItem(RECENT_COMMANDS_STORAGE_KEY, '{bad json');
    assert.deepEqual(loadRecentCommandIds(store), []);
  });
});

describe('Decluttered Header & Upgraded CommandPaletteModal UI', () => {
  const user: User = {
    id: 'usr_nav_polish',
    name: 'Akhilesh Yadav',
    email: 'akhilesh@example.com',
    createdAt: '2026-01-01T00:00:00.000Z',
  };

  const pendingTask: DailySummaryItem = {
    id: 'task_pending_1',
    title: 'Revise Constitutional Amendments',
    category: 'Polity',
    dueDate: '2026-11-25',
    duration: '40 min',
    completed: false,
    isHabit: false,
    isTopPriority: true,
    priorityRank: 1,
  };

  it('renders clean Header & HeaderNavigation without raw emojis, invalid Tailwind stops, or pulse noise', () => {
    const headerHtml = renderToStaticMarkup(
      React.createElement(Header, {
        user,
        currentStreak: 14,
        streakStatus: {
          isInGracePeriod: true,
          isAtRisk: true,
          isTodayFrozen: false,
          freezesRemaining: 1,
        } as any,
        activeTab: 'today',
        revisionsDueCount: 3,
        onSelectTab: () => {},
        onGoToToday: () => {},
        onOpenHabitManager: () => {},
        onOpenRevisionModal: () => {},
        onOpenMockTests: () => {},
        onOpenCommandPalette: () => {},
        onToggleTheme: () => {},
        onOpenStreakProtection: () => {},
      })
    );

    assert.ok(!headerHtml.includes('🧠'), 'Header must use Lucide Brain icon instead of brain emoji');
    assert.ok(!headerHtml.includes('💡'), 'Header must use Lucide Lightbulb instead of bulb emoji');
    assert.ok(!headerHtml.includes('stone-250'), 'Header must not use invalid stone-250 class');
    assert.ok(!headerHtml.includes('stone-750'), 'Header must not use invalid stone-750 class');
    assert.ok(!headerHtml.includes('stone-850'), 'Header must not use invalid stone-850 class');
    assert.ok(!headerHtml.includes('animate-pulse'), 'Header streak badge should not pulse distractingly');

    const navItems = buildHeaderNavItems({
      activeTab: 'syllabus',
      productivityScore: 84,
      revisionsDueCount: 2,
      onSelectTab: () => {},
      onGoToToday: () => {},
      onOpenHabitManager: () => {},
      onOpenRevisionModal: () => {},
      onOpenMockTests: () => {},
    });

    const drawerHtml = renderToStaticMarkup(
      React.createElement(HeaderNavigation, { items: navItems, variant: 'mobile-drawer' })
    );
    assert.ok(!drawerHtml.includes('🧠'), 'Mobile drawer must not render raw brain emoji');
    assert.ok(drawerHtml.includes('aria-current="page"'));
  });

  it('renders CommandPaletteModal with scope tabs, listbox accessibility, and inline Focus button on pending tasks', () => {
    const html = renderToStaticMarkup(
      React.createElement(CommandPaletteModal, {
        isOpen: true,
        onClose: () => {},
        todayDate: '2026-11-25',
        tomorrowDate: '2026-11-26',
        theme: 'dark',
        revisionsDueCount: 2,
        yesterdayUnfinishedCount: 1,
        todayItems: [pendingTask],
        activeSyllabusPlan: null,
        revisionSchedules: [],
        onQuickAddTask: () => {},
        onOpenDetailedTaskModal: () => {},
        onMoveYesterdayTasks: () => {},
        onNavigateTab: () => {},
        onOpenFocusMode: () => {},
        onOpenRevisions: () => {},
        onOpenMockTests: () => {},
        onOpenHabits: () => {},
        onOpenAICoach: () => {},
        onOpenWeeklyReview: () => {},
        onOpenStreakModal: () => {},
        onOpenAccountSettings: () => {},
        onToggleTheme: () => {},
        onToggleTaskItem: () => {},
        onStartFocusForItem: () => {},
        onStartFocusForTopic: () => {},
      })
    );

    assert.ok(html.includes('id="cmd-scope-all"'));
    assert.ok(html.includes('id="cmd-scope-actions"'));
    assert.ok(html.includes('id="cmd-scope-tasks"'));
    assert.ok(html.includes('id="cmd-scope-syllabus"'));
    assert.ok(html.includes('id="cmd-scope-revisions"'));
    assert.ok(html.includes('role="listbox"'));
    assert.ok(html.includes('role="option"'));
    assert.ok(html.includes('aria-activedescendant="cmd-opt-0"'));
    assert.ok(html.includes('aria-label="Focus on Revise Constitutional Amendments"'));
    assert.ok(html.includes('Tab Filter'));
  });
});
