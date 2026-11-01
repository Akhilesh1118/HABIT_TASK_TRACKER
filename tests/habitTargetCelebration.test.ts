import { describe, it, beforeEach } from 'node:test';
import assert from 'node:assert/strict';
import React from 'react';
import { renderToStaticMarkup } from 'react-dom/server';

// Mock localStorage in Node.js test runner environment
const localStorageMock = (() => {
  let store: Record<string, string> = {};
  return {
    getItem: (key: string) => store[key] || null,
    setItem: (key: string, value: string) => {
      store[key] = value.toString();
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
  storageService,
  detectHabitTargetReached,
  formatDateKey,
  parseDateKey,
} from '../src/services/storageService';
import { fireHabitTargetConfetti } from '../src/utils/celebration';
import {
  HabitTargetCelebrationModal,
  HabitCelebrationData,
} from '../src/components/HabitTargetCelebrationModal';
import { getCurrentIST } from '../src/utils/timeUtils';

describe('Habit Target Celebration (7, 15, 30 Days) with canvas-confetti', () => {
  beforeEach(() => {
    localStorageMock.clear();
  });

  it('detectHabitTargetReached correctly detects 7, 15, and 30 day target transitions', () => {
    // 1. Moving from 6 to 7 days
    assert.equal(
      detectHabitTargetReached(
        { currentStreak: 6, totalCompletedDays: 6 },
        { currentStreak: 7, totalCompletedDays: 7 }
      ),
      7,
      'Should detect 7-day target reached'
    );

    // 2. Moving from 14 to 15 days
    assert.equal(
      detectHabitTargetReached(
        { currentStreak: 14, totalCompletedDays: 14 },
        { currentStreak: 15, totalCompletedDays: 15 }
      ),
      15,
      'Should detect 15-day target reached'
    );

    // 3. Moving from 29 to 30 days
    assert.equal(
      detectHabitTargetReached(
        { currentStreak: 29, totalCompletedDays: 29 },
        { currentStreak: 30, totalCompletedDays: 30 }
      ),
      30,
      'Should detect 30-day target reached'
    );

    // 4. Moving from 4 to 5 days (no target hit)
    assert.equal(
      detectHabitTargetReached(
        { currentStreak: 4, totalCompletedDays: 4 },
        { currentStreak: 5, totalCompletedDays: 5 }
      ),
      null,
      'Should return null when milestone target is not reached'
    );

    // 5. Total completions reaching target (e.g. non-consecutive total days reaching 15)
    assert.equal(
      detectHabitTargetReached(
        { currentStreak: 3, totalCompletedDays: 14 },
        { currentStreak: 4, totalCompletedDays: 15 }
      ),
      15,
      'Should detect total completed days hitting 15'
    );
  });

  it('getHabitStreak calculates habit consecutive streak and total completions accurately', () => {
    const today = getCurrentIST().dateStr;
    const todayObj = parseDateKey(today);

    const habit = storageService.saveHabit({
      name: '💪 Daily Workout',
      category: 'Health/Fitness',
      frequency: 'daily',
      startDate: '2026-01-01',
      active: true,
      userId: 'usr_test',
    });

    // Before any completions
    const stats0 = storageService.getHabitStreak(habit.id, today);
    assert.equal(stats0.currentStreak, 0);
    assert.equal(stats0.totalCompletedDays, 0);

    // Add 7 consecutive days completed
    const completions = [];
    for (let i = 6; i >= 0; i--) {
      const d = new Date(todayObj);
      d.setDate(d.getDate() - i);
      const dateStr = formatDateKey(d);
      completions.push({
        id: `hc_test_${i}`,
        habitId: habit.id,
        userId: 'usr_test',
        date: dateStr,
        completed: true,
      });
    }
    localStorageMock.setItem('habits_app_habit_completions', JSON.stringify(completions));

    const stats7 = storageService.getHabitStreak(habit.id, today);
    assert.equal(stats7.currentStreak, 7, 'Should have 7-day streak');
    assert.equal(stats7.totalCompletedDays, 7, 'Should have 7 total completed days');
  });

  it('HabitTargetCelebrationModal renders celebration details and confetti replay action for 7 days', () => {
    const celebration: HabitCelebrationData = {
      habitId: 'habit_123',
      habitName: '📚 SSC CGL Prep',
      targetDays: 7,
      streakCount: 7,
    };

    const html = renderToStaticMarkup(
      React.createElement(HabitTargetCelebrationModal, {
        celebration,
        isOpen: true,
        onClose: () => {},
      })
    );

    assert.ok(html.includes('id="habit-target-celebration-modal"'), 'Must have modal overlay id');
    assert.ok(html.includes('7-Day Foundation Reached!'), 'Must display 7-day target title');
    assert.ok(html.includes('SSC CGL Prep'), 'Must display habit name');
    assert.ok(html.includes('Week Warrior'), 'Must display bronze badge');
    assert.ok(html.includes('id="celebrate-confetti-replay-btn"'), 'Must have confetti replay button');
    assert.ok(html.includes('id="close-habit-celebration-btn"'), 'Must have close button');
  });

  it('HabitTargetCelebrationModal renders 15 and 30 day milestone tiers correctly', () => {
    // 15 Days
    const celebration15: HabitCelebrationData = {
      habitId: 'habit_123',
      habitName: '💻 Coding Practice',
      targetDays: 15,
      streakCount: 15,
    };
    const html15 = renderToStaticMarkup(
      React.createElement(HabitTargetCelebrationModal, {
        celebration: celebration15,
        isOpen: true,
        onClose: () => {},
      })
    );
    assert.ok(html15.includes('15-Day Iron Will Reached!'), 'Must display 15-day title');
    assert.ok(html15.includes('Fortnight Champion'), 'Must display silver badge');

    // 30 Days
    const celebration30: HabitCelebrationData = {
      habitId: 'habit_123',
      habitName: '🗣️ English Speaking',
      targetDays: 30,
      streakCount: 30,
    };
    const html30 = renderToStaticMarkup(
      React.createElement(HabitTargetCelebrationModal, {
        celebration: celebration30,
        isOpen: true,
        onClose: () => {},
      })
    );
    assert.ok(html30.includes('30-Day Master Habit Reached!'), 'Must display 30-day title');
    assert.ok(html30.includes('Monthly Legend'), 'Must display monthly legend badge');
    assert.ok(html30.includes('Gold Trophy'), 'Must mention gold trophy reward');
  });

  it('fireHabitTargetConfetti executes safely without throwing', () => {
    assert.doesNotThrow(() => {
      fireHabitTargetConfetti(7);
      fireHabitTargetConfetti(15);
      fireHabitTargetConfetti(30);
    });
  });
});
