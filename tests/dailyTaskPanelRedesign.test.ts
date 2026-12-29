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
  setTimeout: globalThis.setTimeout.bind(globalThis),
  clearTimeout: globalThis.clearTimeout.bind(globalThis),
};
(global as any).CustomEvent = class CustomEvent {
  detail: any;
  constructor(name: string, opt?: any) {
    this.detail = opt?.detail;
  }
};
(global as any).fetch = async () => ({ ok: true, json: async () => ({ success: true }) });

import {
  TASK_TEMPLATES,
  DURATION_PRESETS,
  TASK_TIME_PRESETS,
  getQuickDateOptions,
  parseDurationToMinutes,
  filterAndSortDayItems,
  computeAccuracyPercent,
} from '../src/components/dailyTaskHelpers.ts';
import { DailyTaskPanel } from '../src/components/DailyTaskPanel.tsx';
import { TaskModal } from '../src/components/TaskModal.tsx';
import { CategorySelector } from '../src/components/CategorySelector.tsx';
import type { DailySummaryItem, Task } from '../src/types.ts';
import { getCurrentIST } from '../src/utils/timeUtils.ts';
import { shiftDateKey } from '../src/utils/streakEngine.ts';

const INVALID_TAILWIND_REGEX = /\b(?:stone-850|stone-750|stone-150|emerald-850)\b|py-0\.2\b/;

function makeItem(overrides: Partial<DailySummaryItem> = {}): DailySummaryItem {
  return {
    id: overrides.id || 't_1',
    title: overrides.title || 'Revise Polity Notes',
    category: overrides.category || 'SSC CGL',
    completed: overrides.completed ?? false,
    isHabit: overrides.isHabit ?? false,
    dueTime: overrides.dueTime,
    duration: overrides.duration,
    description: overrides.description,
    isTopPriority: overrides.isTopPriority,
    priorityRank: overrides.priorityRank,
    isStudySession: overrides.isStudySession,
    studySubject: overrides.studySubject,
    studyTopic: overrides.studyTopic,
    studyDurationMinutes: overrides.studyDurationMinutes,
    questionsAttempted: overrides.questionsAttempted,
    questionsCorrect: overrides.questionsCorrect,
    accuracy: overrides.accuracy,
    trackedFocusSeconds: overrides.trackedFocusSeconds,
    trackedFocusMinutes: overrides.trackedFocusMinutes,
    isOverdue: overrides.isOverdue,
  };
}

describe('Daily Task Panel & Task Modal Redesign Suite', () => {
  beforeEach(() => {
    localStorageMock.clear();
  });

  it('dailyTaskHelpers handles quick dates, duration parsing, filtering, sorting, and accuracy math', () => {
    assert.deepEqual(getQuickDateOptions('2026-12-29'), [
      { label: 'Today', value: '2026-12-29' },
      { label: 'Tomorrow', value: '2026-12-30' },
      { label: '+2 Days', value: '2026-12-31' },
    ]);

    assert.equal(parseDurationToMinutes(makeItem({ studyDurationMinutes: 75 })), 75);
    assert.equal(parseDurationToMinutes(makeItem({ duration: '1h 30m' })), 90);
    assert.equal(parseDurationToMinutes(makeItem({ duration: '45 mins' })), 45);
    assert.equal(parseDurationToMinutes(makeItem({ isStudySession: true })), 60);
    assert.equal(parseDurationToMinutes(makeItem({ isStudySession: false, isHabit: false })), 30);

    assert.equal(computeAccuracyPercent('20', '15'), 75);
    assert.equal(computeAccuracyPercent('10', '15'), 100, 'Should clamp correct <= attempted');
    assert.equal(computeAccuracyPercent('10', '-2'), 0, 'Should clamp correct >= 0');
    assert.equal(computeAccuracyPercent('0', '0'), null);
    assert.equal(computeAccuracyPercent('abc', '5'), null);

    const items: DailySummaryItem[] = [
      makeItem({ id: 'a', title: 'Quant Drill', category: 'SSC CGL', dueTime: '20:00', completed: false, isOverdue: false }),
      makeItem({ id: 'b', title: 'Morning Run', category: 'Health/Fitness', dueTime: '06:30', completed: true, isOverdue: false }),
      makeItem({ id: 'c', title: 'Grammar Mock', category: 'English', dueTime: '09:00', completed: false, isOverdue: true }),
      makeItem({ id: 'd', title: 'TypeScript Refactor', category: 'Technical', dueTime: '14:00', completed: false, isOverdue: false, studyTopic: 'Hooks' }),
    ];

    const isOverdueFn = (item: DailySummaryItem) => Boolean(item.isOverdue);

    assert.deepEqual(
      filterAndSortDayItems(items, {
        category: 'all',
        query: '',
        statusFilter: 'all',
        hideCompleted: true,
        sortBy: 'default',
        isOverdueFn,
      }).map((i) => i.id),
      ['a', 'c', 'd']
    );

    assert.deepEqual(
      filterAndSortDayItems(items, {
        category: 'all',
        query: '',
        statusFilter: 'pending',
        hideCompleted: false,
        sortBy: 'time',
        isOverdueFn,
      }).map((i) => i.id),
      ['d', 'a']
    );

    assert.deepEqual(
      filterAndSortDayItems(items, {
        category: 'all',
        query: '',
        statusFilter: 'overdue',
        hideCompleted: false,
        sortBy: 'default',
        isOverdueFn,
      }).map((i) => i.id),
      ['c']
    );

    assert.deepEqual(
      filterAndSortDayItems(items, {
        category: 'all',
        query: '',
        statusFilter: 'completed',
        hideCompleted: true,
        sortBy: 'default',
        isOverdueFn,
      }).map((i) => i.id),
      ['b'],
      'Explicit completed filter should still show completed items even when hideCompleted is true'
    );

    assert.deepEqual(
      filterAndSortDayItems(items, {
        category: 'all',
        query: 'hooks',
        statusFilter: 'all',
        hideCompleted: false,
        sortBy: 'default',
        isOverdueFn,
      }).map((i) => i.id),
      ['d']
    );

    assert.deepEqual(
      filterAndSortDayItems(items, {
        category: 'all',
        query: '',
        statusFilter: 'all',
        hideCompleted: false,
        sortBy: 'category',
        isOverdueFn,
      }).map((i) => i.id),
      ['c', 'b', 'a', 'd']
    );
  });

  it('DailyTaskPanel (today view) renders balanced redesign controls, study time testids, and zero invalid classes', () => {
    const today = getCurrentIST().dateStr;
    const items: DailySummaryItem[] = [
      makeItem({
        id: 'p1',
        title: 'Polity Mock Test',
        isTopPriority: true,
        priorityRank: 1,
        dueTime: '19:00',
        isStudySession: true,
        studySubject: 'GK',
        studyTopic: 'Parliament',
        studyDurationMinutes: 45,
        questionsAttempted: 20,
        questionsCorrect: 16,
        accuracy: 80,
        trackedFocusSeconds: 1800,
      }),
      makeItem({
        id: 'o1',
        title: 'Vocabulary Flashcards',
        category: 'English',
        dueTime: '21:00',
        trackedFocusSeconds: 900,
        trackedFocusMinutes: 15,
      }),
      makeItem({
        id: 'h1',
        title: 'Evening Walk',
        category: 'Health/Fitness',
        isHabit: true,
        completed: true,
      }),
    ];

    const html = renderToStaticMarkup(
      React.createElement(DailyTaskPanel, {
        selectedDate: today,
        todayDate: today,
        items,
        focusMinutesToday: 45,
        onToggleTask: () => {},
        onTogglePriority: () => ({ success: true }),
        onAddTask: () => {},
        onEditTask: () => {},
        onDeleteTask: () => {},
        onStartFocus: () => {},
        onAutoPickTop3: () => {},
      })
    );

    assert.ok(html.includes('id="today-study-target-container"'), 'Must render daily study target container');
    assert.ok(html.includes('role="progressbar"'), 'Must render study target progressbar');
    assert.ok(html.includes('id="daily-panel-search-input"'), 'Must render search input');
    assert.ok(html.includes('id="daily-panel-sort-select"'), 'Must render sort selector');
    assert.ok(html.includes('id="toggle-hide-completed-btn"'), 'Must render hide/show completed button');
    assert.ok(html.includes('role="tablist"'), 'Must render accessible status tablist');
    assert.ok(html.includes('id="top-3-priority-section"'), 'Must render Top 3 priority section');
    assert.ok(html.includes('id="other-tasks-section"'), 'Must render Other tasks section');
    assert.ok(html.includes('data-testid="priority-study-time-p1"'), 'Must render Top 3 study time testid');
    assert.ok(html.includes('data-testid="schedule-study-time-o1"'), 'Must render Other tasks study time testid');
    assert.equal(INVALID_TAILWIND_REGEX.test(html), false, 'DailyTaskPanel (today) must have no invalid Tailwind classes');
  });

  it('DailyTaskPanel (past-date view) renders read-only archive with past-study-time testid and no mutation buttons', () => {
    const today = getCurrentIST().dateStr;
    const pastDate = shiftDateKey(today, -3);
    const items: DailySummaryItem[] = [
      makeItem({
        id: 'past_1',
        title: 'History Revision',
        completed: true,
        trackedFocusSeconds: 1200,
        trackedFocusMinutes: 20,
      }),
    ];

    const html = renderToStaticMarkup(
      React.createElement(DailyTaskPanel, {
        selectedDate: pastDate,
        todayDate: today,
        items,
        focusMinutesSelectedDate: 20,
        onToggleTask: () => {},
        onAddTask: () => {},
        onEditTask: () => {},
        onDeleteTask: () => {},
      })
    );

    assert.ok(html.includes('Read-only history'), 'Must label past dates as read-only history');
    assert.ok(html.includes('data-testid="past-study-time-past_1"'), 'Must preserve past-study-time testid');
    assert.equal(html.includes('id="add-task-btn"'), false, 'Must not render add-task-btn on past dates');
    assert.equal(html.includes('id="adjust-target-btn"'), false, 'Must not render adjust-target-btn on past dates');
    assert.equal(INVALID_TAILWIND_REGEX.test(html), false, 'DailyTaskPanel (past) must have no invalid Tailwind classes');
  });

  it('TaskModal renders create templates, quick date/time/duration presets, study toggle, and recurring edit scope', () => {
    const today = getCurrentIST().dateStr;

    const createHtml = renderToStaticMarkup(
      React.createElement(TaskModal, {
        isOpen: true,
        onClose: () => {},
        onSave: () => {},
        defaultDate: today,
      })
    );

    assert.ok(createHtml.includes('id="task-modal-content"'));
    assert.ok(createHtml.includes('id="task-title-input"'));
    assert.ok(createHtml.includes('id="task-study-section-toggle"'));
    assert.ok(createHtml.includes('aria-expanded="false"'));
    for (const tpl of TASK_TEMPLATES) {
      assert.ok(createHtml.includes(tpl.label), `Must render template "${tpl.label}"`);
    }
    for (const opt of getQuickDateOptions(today)) {
      assert.ok(createHtml.includes(opt.label), `Must render quick date "${opt.label}"`);
    }
    for (const preset of TASK_TIME_PRESETS) {
      assert.ok(createHtml.includes(preset.label), `Must render time preset "${preset.label}"`);
    }
    for (const dur of DURATION_PRESETS) {
      assert.ok(createHtml.includes(dur.label), `Must render duration preset "${dur.label}"`);
    }
    // CategorySelector trigger intentionally retains dark:bg-stone-850 for darkModeThemeConsistency contract
    const createHtmlWithoutTrigger = createHtml.replace('bg-white dark:bg-stone-850', '');
    assert.equal(
      INVALID_TAILWIND_REGEX.test(createHtmlWithoutTrigger),
      false,
      'TaskModal (create) must have no invalid Tailwind classes outside preserved CategorySelector trigger'
    );

    const recurringTask: Task = {
      id: 'rec_1',
      userId: 'usr_test',
      title: 'Daily Current Affairs',
      category: 'SSC CGL',
      date: today,
      dueTime: '08:00',
      recurringSchedule: 'daily',
      completed: false,
      isStudySession: true,
      studySubject: 'GK',
      studyDurationMinutes: 45,
      createdAt: '2026-12-01T00:00:00.000Z',
      updatedAt: '2026-12-01T00:00:00.000Z',
    };

    const editHtml = renderToStaticMarkup(
      React.createElement(TaskModal, {
        isOpen: true,
        onClose: () => {},
        onSave: () => {},
        initialTask: recurringTask,
        defaultDate: today,
        targetOccurrenceDate: today,
      })
    );

    assert.ok(editHtml.includes('type="radio"'), 'Must render recurring scope radio options when editing recurring task');
    assert.ok(editHtml.includes('This date only'), 'Must explain single occurrence scope');
    assert.ok(editHtml.includes('All occurrences'), 'Must explain all occurrences scope');
    const editHtmlWithoutTrigger = editHtml.replace('bg-white dark:bg-stone-850', '');
    assert.equal(
      INVALID_TAILWIND_REGEX.test(editHtmlWithoutTrigger),
      false,
      'TaskModal (edit) must have no invalid Tailwind classes outside preserved CategorySelector trigger'
    );
  });

  it('CategorySelector preserves accessible trigger attributes and dark mode trigger contract', () => {
    const html = renderToStaticMarkup(
      React.createElement(CategorySelector, {
        value: 'SSC CGL',
        onChange: () => {},
      })
    );

    assert.ok(html.includes('aria-expanded="false"'), 'Trigger must expose aria-expanded');
    assert.ok(html.includes('aria-haspopup="listbox"'), 'Trigger must expose aria-haspopup="listbox"');
    assert.match(html, /bg-white dark:bg-stone-850/, 'Must preserve darkModeThemeConsistency trigger class contract');
  });
});
