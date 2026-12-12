import { describe, it, before, beforeEach } from 'node:test';
import assert from 'node:assert/strict';
import React from 'react';
import { renderToStaticMarkup } from 'react-dom/server';
import { storageService, addDaysToDateKey } from '../src/services/storageService';
import { getCurrentIST } from '../src/utils/timeUtils';
import { ConfirmDialog } from '../src/components/ConfirmDialog';
import { ActionToast } from '../src/components/ActionToast';
import { MorningCarryForwardBanner } from '../src/components/MorningCarryForwardBanner';
import { CommandPaletteModal } from '../src/components/CommandPaletteModal';

describe('Task #3: Frictionless Daily Execution UX (Carry-Forward, Undo, In-App Modals & Command Bar)', () => {
  before(() => {
    const store = new Map<string, string>();
    const storageMock = {
      getItem: (k: string) => store.get(k) ?? null,
      setItem: (k: string, v: string) => store.set(k, String(v)),
      removeItem: (k: string) => store.delete(k),
      clear: () => store.clear(),
      key: (i: number) => Array.from(store.keys())[i] ?? null,
      get length() {
        return store.size;
      },
    };

    (globalThis as any).localStorage = storageMock;
    if (typeof (globalThis as any).CustomEvent === 'undefined') {
      (globalThis as any).CustomEvent = class CustomEvent<T = unknown> {
        type: string;
        detail?: T;
        constructor(type: string, params?: { detail?: T }) {
          this.type = type;
          this.detail = params?.detail;
        }
      };
    }
    if (typeof (globalThis as any).window === 'undefined') {
      (globalThis as any).window = {
        localStorage: storageMock,
        dispatchEvent: () => true,
        addEventListener: () => {},
        removeEventListener: () => {},
      };
    }
    (globalThis as any).fetch = async () => ({
      ok: true,
      status: 200,
      json: async () => ({}),
    });
  });

  beforeEach(() => {
    (globalThis as any).localStorage.clear();
    storageService.setCurrentUser({ id: 'ux_user_1', email: 'ux@test.com', name: 'UX Student' });
  });

  describe('Morning Carry-Forward for Yesterday Unfinished Tasks', () => {
    it('identifies only non-recurring unfinished tasks from yesterday, moves them to today, and supports full Undo', () => {
      const today = getCurrentIST().dateStr;
      const yesterday = addDaysToDateKey(today, -1);

      const unfinishedOne = storageService.saveTask({
        userId: 'ux_user_1',
        title: 'Finish Geometry PYQs',
        category: 'SSC CGL',
        date: yesterday,
        completed: false,
      });

      const unfinishedTwo = storageService.saveTask({
        userId: 'ux_user_1',
        title: 'Revise Idioms & Phrases',
        category: 'SSC CGL',
        date: yesterday,
        completed: false,
      });

      // Completed yesterday task (completed on yesterday before midnight) should NOT appear in carry-forward
      storageService.saveTask({
        userId: 'ux_user_1',
        title: 'Daily Current Affairs',
        category: 'SSC CGL',
        date: yesterday,
        completed: true,
        completedAt: `${yesterday}T12:00:00.000Z`,
      });

      // Recurring yesterday task should NOT appear in carry-forward (it repeats automatically)
      storageService.saveTask({
        userId: 'ux_user_1',
        title: 'Morning Vocab Drill',
        category: 'SSC CGL',
        date: yesterday,
        recurringSchedule: 'daily',
        completed: false,
      });

      const detected = storageService.getYesterdayUnfinishedTasks(today);
      assert.strictEqual(detected.yesterdayDate, yesterday);
      assert.strictEqual(detected.tasks.length, 2);
      assert.deepStrictEqual(
        detected.tasks.map((t) => t.id).sort(),
        [unfinishedOne.id, unfinishedTwo.id].sort()
      );

      // Carry forward selected task to today
      const moved = storageService.carryForwardTasksToDate([unfinishedOne.id], yesterday, today);
      assert.strictEqual(moved.movedCount, 1);
      assert.strictEqual(moved.movedTasks[0].date, today);

      const remainingAfterMove = storageService.getYesterdayUnfinishedTasks(today);
      assert.strictEqual(remainingAfterMove.tasks.length, 1);
      assert.strictEqual(remainingAfterMove.tasks[0].id, unfinishedTwo.id);

      const todayItems = storageService.getDayItems(today);
      assert.ok(todayItems.some((item) => item.id === unfinishedOne.id), 'Carried task must appear on today');

      // Undo carry-forward restores task back to yesterday
      const restoredCount = storageService.restoreCarriedForwardTasks(moved.previousDates, today);
      assert.strictEqual(restoredCount, 1);

      const afterUndo = storageService.getYesterdayUnfinishedTasks(today);
      assert.strictEqual(afterUndo.tasks.length, 2);
    });

    it('persists carry-forward dismissal per user and date cleanly', () => {
      assert.strictEqual(storageService.isCarryForwardDismissed('2026-11-25'), false);
      storageService.dismissCarryForwardForDate('2026-11-25');
      assert.strictEqual(storageService.isCarryForwardDismissed('2026-11-25'), true);
      assert.strictEqual(storageService.isCarryForwardDismissed('2026-11-26'), false);

      storageService.clearCarryForwardDismissal('2026-11-25');
      assert.strictEqual(storageService.isCarryForwardDismissed('2026-11-25'), false);
    });
  });

  describe('Undo Snapshots for Task & Habit Deletion', () => {
    it('captures and restores a deleted task including its daily priority membership', () => {
      const today = getCurrentIST().dateStr;
      const task = storageService.saveTask({
        userId: 'ux_user_1',
        title: 'Solve 50 Algebra Problems',
        category: 'SSC CGL',
        date: today,
        completed: false,
        isTopPriority: true,
      });

      const snapshot = storageService.captureTaskSnapshot(task.id);
      assert.ok(snapshot, 'Snapshot must be captured');
      assert.ok(snapshot!.priorityDates.includes(today), 'Priority date must be preserved in snapshot');

      storageService.deleteTask(task.id, today);
      assert.strictEqual(
        storageService.getTasks().some((t) => t.id === task.id),
        false,
        'Task must be deleted'
      );

      storageService.restoreTaskSnapshot(snapshot!);
      assert.strictEqual(
        storageService.getTasks().some((t) => t.id === task.id),
        true,
        'Task must be restored by Undo'
      );
      const restoredItem = storageService.getDayItems(today).find((i) => i.id === task.id);
      assert.ok(restoredItem?.isTopPriority, 'Daily priority must be restored by Undo');
    });

    it('captures and restores a deleted habit with its completion history', () => {
      const today = getCurrentIST().dateStr;
      const habit = storageService.saveHabit({
        userId: 'ux_user_1',
        name: 'Read Newspaper Editorial',
        category: 'SSC CGL',
        frequency: 'daily',
        active: true,
        startDate: addDaysToDateKey(today, -5),
      });
      storageService.toggleHabitCompletion(habit.id, today);

      const snapshot = storageService.captureHabitSnapshot(habit.id);
      assert.ok(snapshot, 'Habit snapshot must be captured');
      assert.strictEqual(snapshot!.completions.length, 1);

      storageService.deleteHabit(habit.id);
      assert.strictEqual(
        storageService.getHabits().some((h) => h.id === habit.id),
        false
      );

      storageService.restoreHabitSnapshot(snapshot!);
      assert.strictEqual(
        storageService.getHabits().some((h) => h.id === habit.id),
        true
      );
      const restoredCompletions = storageService.getHabitCompletions().filter((c) => c.habitId === habit.id);
      assert.strictEqual(restoredCompletions.length, 1);
    });
  });

  describe('UI Component Rendering (ConfirmDialog, ActionToast, MorningCarryForwardBanner, CommandPaletteModal)', () => {
    it('renders ConfirmDialog, ActionToast with Undo, MorningCarryForwardBanner, and CommandPaletteModal cleanly', () => {
      const confirmHtml = renderToStaticMarkup(
        React.createElement(ConfirmDialog, {
          isOpen: true,
          title: 'Delete chapter?',
          description: 'All topics in this chapter will be removed.',
          confirmLabel: 'Delete Chapter',
          onConfirm: () => {},
          onCancel: () => {},
        })
      );
      assert.ok(confirmHtml.includes('role="alertdialog"'));
      assert.ok(confirmHtml.includes('Delete Chapter'));

      const toastHtml = renderToStaticMarkup(
        React.createElement(ActionToast, {
          toast: {
            id: 1,
            title: 'Task removed',
            message: '"Revise Polity" was deleted.',
            undoLabel: 'Undo',
            onUndo: () => {},
          },
          onDismiss: () => {},
        })
      );
      assert.ok(toastHtml.includes('Task removed'));
      assert.ok(toastHtml.includes('Undo'));

      const bannerHtml = renderToStaticMarkup(
        React.createElement(MorningCarryForwardBanner, {
          todayDate: '2026-11-25',
          yesterdayDate: '2026-11-24',
          unfinishedTasks: [
            {
              id: 't1',
              userId: 'ux_user_1',
              title: 'Finish Geometry PYQs',
              category: 'SSC CGL',
              date: '2026-11-24',
              completed: false,
              createdAt: '2026-11-24T00:00:00.000Z',
              updatedAt: '2026-11-24T00:00:00.000Z',
            },
          ],
          onMoveTasksToToday: () => {},
          onDismissForToday: () => {},
        })
      );
      assert.ok(bannerHtml.includes('Carry forward from yesterday'));
      assert.ok(bannerHtml.includes('Move All to Today (1)'));

      const paletteHtml = renderToStaticMarkup(
        React.createElement(CommandPaletteModal, {
          isOpen: true,
          onClose: () => {},
          todayDate: '2026-11-25',
          tomorrowDate: '2026-11-26',
          theme: 'light',
          revisionsDueCount: 2,
          yesterdayUnfinishedCount: 1,
          todayItems: [],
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
      assert.ok(paletteHtml.includes('Quick Command Bar'));
      assert.ok(paletteHtml.includes('Start Zen Focus Timer'));
      assert.ok(paletteHtml.includes('2 revisions due today'));
    });
  });
});
