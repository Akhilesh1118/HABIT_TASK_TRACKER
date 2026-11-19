import { describe, it, beforeEach } from 'node:test';
import assert from 'node:assert/strict';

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
  buildStreakTargetMilestones,
  formatDateKey,
  parseDateKey,
} from '../src/services/storageService.ts';
import { getCurrentIST } from '../src/utils/timeUtils.ts';

describe('Streak Target Milestones (7, 15, 30 Days) & 1-Day Miss Grace Period', () => {
  beforeEach(() => {
    localStorageMock.clear();
  });

  it('buildStreakTargetMilestones calculates progress and completion for 7, 15, and 30 days targets', () => {
    // Test 1: 0 days streak
    const targets0 = buildStreakTargetMilestones(0, 0);
    assert.equal(targets0.length, 3);
    assert.equal(targets0[0].targetDays, 7);
    assert.equal(targets0[0].isCompleted, false);
    assert.equal(targets0[0].daysRemaining, 7);
    assert.equal(targets0[0].progressPercent, 0);

    // Test 2: 7 days streak
    const targets7 = buildStreakTargetMilestones(7, 7);
    assert.equal(targets7[0].isCompleted, true);
    assert.equal(targets7[0].progressDays, 7);
    assert.equal(targets7[0].progressPercent, 100);
    assert.equal(targets7[0].daysRemaining, 0);
    assert.equal(targets7[1].targetDays, 15);
    assert.equal(targets7[1].isCompleted, false);
    assert.equal(targets7[1].progressDays, 7);
    assert.equal(targets7[1].daysRemaining, 8);

    // Test 3: 15 days streak
    const targets15 = buildStreakTargetMilestones(15, 15);
    assert.equal(targets15[0].isCompleted, true);
    assert.equal(targets15[1].isCompleted, true);
    assert.equal(targets15[2].targetDays, 30);
    assert.equal(targets15[2].isCompleted, false);
    assert.equal(targets15[2].progressDays, 15);
    assert.equal(targets15[2].progressPercent, 50);

    // Test 4: 30 days streak
    const targets30 = buildStreakTargetMilestones(30, 30);
    assert.equal(targets30[0].isCompleted, true);
    assert.equal(targets30[1].isCompleted, true);
    assert.equal(targets30[2].isCompleted, true);
    assert.equal(targets30[2].progressPercent, 100);
  });

  it('preserves streak in danger grace mode when 1 day was missed (does not break)', () => {
    const today = getCurrentIST().dateStr;
    const todayObj = parseDateKey(today);

    // yesterday: missed (0 tasks)
    const yesterdayDate = new Date(todayObj);
    yesterdayDate.setDate(yesterdayDate.getDate() - 1);
    const yesterday = formatDateKey(yesterdayDate);

    // 2 days ago: completed
    const day2Date = new Date(todayObj);
    day2Date.setDate(day2Date.getDate() - 2);
    const day2 = formatDateKey(day2Date);

    // 3 days ago: completed
    const day3Date = new Date(todayObj);
    day3Date.setDate(day3Date.getDate() - 3);
    const day3 = formatDateKey(day3Date);

    // Create completed tasks on day 2 and day 3
    const tasks = [
      {
        id: 't_day3',
        userId: 'usr_test',
        title: 'Task Day 3',
        category: 'Personal Learning',
        date: day3,
        scheduledDate: day3,
        status: 'completed',
        completed: true,
        completedAt: `${day3}T10:00:00.000Z`,
        createdAt: `${day3}T10:00:00.000Z`,
        updatedAt: `${day3}T10:00:00.000Z`,
      },
      {
        id: 't_day2',
        userId: 'usr_test',
        title: 'Task Day 2',
        category: 'Personal Learning',
        date: day2,
        scheduledDate: day2,
        status: 'completed',
        completed: true,
        completedAt: `${day2}T10:00:00.000Z`,
        createdAt: `${day2}T10:00:00.000Z`,
        updatedAt: `${day2}T10:00:00.000Z`,
      },
    ];
    localStorageMock.setItem('habits_app_tasks', JSON.stringify(tasks));

    // Calculate streak status for today (yesterday had 0 tasks)
    const status = storageService.getStreakStatus(today);

    // 1-Day Miss Rule Verification:
    // Streak should NOT be 0! It must be preserved (2 days)
    assert.equal(status.currentStreak, 2, 'Streak must NOT break after missing 1 day');
    assert.equal(status.isInGracePeriod, true, 'Streak must enter 1-day grace period');
    assert.equal(status.isInDanger, true, 'Streak must be flagged in danger mode');
    assert.equal(status.consecutiveMissedDays, 1, 'Consecutive missed days must be 1');
    assert.ok(
      status.dangerMessage && status.dangerMessage.toLowerCase().includes('ends tomorrow'),
      'Danger message must state that streak ends tomorrow'
    );
  });

  it('breaks streak and resets to 0 when 2 consecutive days pass with no tasks completed', () => {
    const today = getCurrentIST().dateStr;
    const todayObj = parseDateKey(today);

    // yesterday: missed (0 tasks)
    // 2 days ago: missed (0 tasks)
    // 3 days ago: completed
    const day3Date = new Date(todayObj);
    day3Date.setDate(day3Date.getDate() - 3);
    const day3 = formatDateKey(day3Date);

    const tasks = [
      {
        id: 't_day3',
        userId: 'usr_test',
        title: 'Task Day 3',
        category: 'Personal Learning',
        date: day3,
        scheduledDate: day3,
        status: 'completed',
        completed: true,
        completedAt: `${day3}T10:00:00.000Z`,
        createdAt: `${day3}T10:00:00.000Z`,
        updatedAt: `${day3}T10:00:00.000Z`,
      },
    ];
    localStorageMock.setItem('habits_app_tasks', JSON.stringify(tasks));

    const status = storageService.getStreakStatus(today);

    // 2-Day Miss Rule Verification:
    // User did not do tasks for 2 days (yesterday AND day before yesterday)
    // Streak breaks and starts from 0
    assert.equal(status.currentStreak, 0, 'Streak must reset to 0 after 2 consecutive missed days');
    assert.equal(status.isInGracePeriod, false);
    assert.equal(status.consecutiveMissedDays, 2);
  });

  it('bridges and saves streak when task is completed during the 1-day grace period', () => {
    const today = getCurrentIST().dateStr;
    const todayObj = parseDateKey(today);

    // 2 days ago: completed
    const day2Date = new Date(todayObj);
    day2Date.setDate(day2Date.getDate() - 2);
    const day2 = formatDateKey(day2Date);

    // Task completed 2 days ago
    const taskDay2 = {
      id: 't_day2',
      userId: 'usr_test',
      title: 'Task Day 2',
      category: 'Personal Learning',
      date: day2,
      scheduledDate: day2,
      status: 'completed',
      completed: true,
      completedAt: `${day2}T10:00:00.000Z`,
      createdAt: `${day2}T10:00:00.000Z`,
      updatedAt: `${day2}T10:00:00.000Z`,
    };

    // Task completed today during the grace period!
    const taskToday = {
      id: 't_today',
      userId: 'usr_test',
      title: 'Task Today Saving Streak',
      category: 'Health/Fitness',
      date: today,
      scheduledDate: today,
      status: 'completed',
      completed: true,
      completedAt: `${today}T12:00:00.000Z`,
      createdAt: `${today}T12:00:00.000Z`,
      updatedAt: `${today}T12:00:00.000Z`,
    };

    localStorageMock.setItem('habits_app_tasks', JSON.stringify([taskDay2, taskToday]));

    const status = storageService.getStreakStatus(today);

    assert.equal(status.isTodayActive, true, 'Today is active');
    assert.ok(status.currentStreak >= 2, 'Streak was saved and continues');
    assert.equal(status.isInGracePeriod, false, 'Grace period is successfully cleared when today is completed');
  });

  it('computes real all-time longestStreak in getStreakStatus even when currentStreak is 0 and returns 7 recent days', () => {
    const today = getCurrentIST().dateStr;
    const todayObj = parseDateKey(today);

    // Seed a 4-day streak from 10 days ago to 7 days ago (so currentStreak is 0, longestStreak is 4)
    const tasks = [10, 9, 8, 7].map((daysAgo) => {
      const d = new Date(todayObj);
      d.setDate(d.getDate() - daysAgo);
      const dStr = formatDateKey(d);
      return {
        id: `t_hist_${daysAgo}`,
        userId: 'usr_test',
        title: `Historical Task ${daysAgo}`,
        category: 'Personal Learning',
        date: dStr,
        scheduledDate: dStr,
        status: 'completed',
        completed: true,
        completedAt: `${dStr}T10:00:00.000Z`,
        createdAt: `${dStr}T10:00:00.000Z`,
        updatedAt: `${dStr}T10:00:00.000Z`,
      };
    });
    localStorageMock.setItem('habits_app_tasks', JSON.stringify(tasks));

    const status = storageService.getStreakStatus(today);
    assert.equal(status.currentStreak, 0, 'Current streak should be 0');
    assert.equal(status.longestStreak, 4, 'All-time longest streak must reflect historical 4-day run');

    const recent = storageService.getRecentStreakDays(today, 7);
    assert.equal(recent.length, 7, 'Must return exactly 7 days');
    assert.equal(recent[6].date, today, 'Last item must be today');
    assert.equal(recent[6].isToday, true, 'Last item must be marked isToday');
    assert.equal(recent[6].status, 'pending', 'Incomplete today must be pending');
  });

  it('StreakProtectionModal renders unified single-view Daily Streak without 15-day or 30-day target cards', async () => {
    const React = (await import('react')).default;
    const { renderToStaticMarkup } = await import('react-dom/server');
    const { StreakProtectionModal } = await import('../src/components/StreakProtectionModal.tsx');
    const today = getCurrentIST().dateStr;

    const html = renderToStaticMarkup(
      React.createElement(StreakProtectionModal, {
        isOpen: true,
        onClose: () => {},
        todayDate: today,
      })
    );

    assert.ok(html.includes('Daily Streak'), 'Must render unified Daily Streak heading');
    assert.ok(html.includes('Last 7 Days'), 'Must render Last 7 Days consistency strip');
    assert.ok(html.includes('Streak Freeze'), 'Must render Streak Freeze control');
    assert.ok(html.includes('All-Time Best'), 'Must render All-Time Best metric');
    assert.equal(html.includes('15-Day Iron Will'), false, 'Must NOT render 15-Day target card');
    assert.equal(html.includes('30-Day Master Habit'), false, 'Must NOT render 30-Day target card');
    assert.equal(html.includes('7-Day Foundation'), false, 'Must NOT render 7-Day target card');
    assert.equal(html.includes('Targets (7, 15, 30 Days)'), false, 'Must NOT render legacy targets tab');
  });
});
