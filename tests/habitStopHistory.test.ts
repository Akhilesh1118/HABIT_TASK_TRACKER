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

import { storageService, parseDateKey, formatDateKey } from '../src/services/storageService.ts';
import { getCurrentIST } from '../src/utils/timeUtils.ts';

describe('Habit Deactivation & Historical Record Protection', () => {
  beforeEach(() => {
    localStorageMock.clear();
  });

  it('preserves completed habit in past dates when habit is stopped today', () => {
    const today = getCurrentIST().dateStr;
    const todayObj = parseDateKey(today);

    const yesterdayObj = new Date(todayObj);
    yesterdayObj.setDate(yesterdayObj.getDate() - 1);
    const yesterday = formatDateKey(yesterdayObj);

    const tomorrowObj = new Date(todayObj);
    tomorrowObj.setDate(tomorrowObj.getDate() + 1);
    const tomorrow = formatDateKey(tomorrowObj);

    // 1. Create a habit starting from yesterday
    const habit = storageService.saveHabit({
      userId: 'usr_test',
      name: 'Reading 30 mins',
      category: 'Personal Learning',
      frequency: 'daily',
      startDate: yesterday,
      active: true,
    });

    // 2. Mark habit completed on yesterday
    const completions = [
      {
        id: 'hc_1',
        habitId: habit.id,
        userId: 'usr_test',
        date: yesterday,
        completed: true,
      },
    ];
    localStorageMock.setItem('habits_app_habit_completions', JSON.stringify(completions));

    // Verify it is present and completed on yesterday before stopping
    const itemsBeforeStop = storageService.getDayItems(yesterday);
    const habitItemBefore = itemsBeforeStop.find((i) => i.habitId === habit.id);
    assert.ok(habitItemBefore, 'Habit must be present in yesterday tasks');
    assert.equal(habitItemBefore?.completed, true, 'Habit must be completed in yesterday tasks');

    // 3. Stop the habit today
    storageService.toggleHabitActive(habit.id, today);

    // Verify habit state
    const savedHabits = storageService.getHabits();
    const stoppedHabit = savedHabits.find((h) => h.id === habit.id);
    assert.equal(stoppedHabit?.active, false, 'Habit should be inactive');
    assert.equal(stoppedHabit?.endDate, today, 'Habit endDate should be set to today');

    // 4. VERIFY PAST DATE (yesterday): Completed habit MUST NOT be removed!
    const pastDayItems = storageService.getDayItems(yesterday);
    const pastHabitItem = pastDayItems.find((i) => i.habitId === habit.id);
    assert.ok(pastHabitItem, 'Completed habit in the past MUST NOT be removed when stopped today');
    assert.equal(pastHabitItem?.completed, true, 'Completed habit in the past must remain completed');

    // Past activity percentage must also remain intact
    const pastActivity = storageService.getDayActivity(yesterday);
    assert.ok(pastActivity.completedItems >= 1, 'Past day activity must retain completed habit count');

    // 5. VERIFY FUTURE DATE (tomorrow): No future tasks should be added for stopped habit!
    const futureDayItems = storageService.getDayItems(tomorrow);
    const futureHabitItem = futureDayItems.find((i) => i.habitId === habit.id);
    assert.equal(futureHabitItem, undefined, 'Stopped habit MUST NOT generate future tasks on tomorrow');
  });

  it('keeps today task as completed if stopped after completing today', () => {
    const today = getCurrentIST().dateStr;
    const todayObj = parseDateKey(today);

    const tomorrowObj = new Date(todayObj);
    tomorrowObj.setDate(tomorrowObj.getDate() + 1);
    const tomorrow = formatDateKey(tomorrowObj);

    // 1. Create habit
    const habit = storageService.saveHabit({
      userId: 'usr_test',
      name: 'Morning Workout',
      category: 'Health/Fitness',
      frequency: 'daily',
      startDate: today,
      active: true,
    });

    // 2. Mark completed today
    localStorageMock.setItem(
      'habits_app_habit_completions',
      JSON.stringify([
        {
          id: 'hc_today',
          habitId: habit.id,
          userId: 'usr_test',
          date: today,
          completed: true,
        },
      ])
    );

    // 3. Stop habit today
    storageService.toggleHabitActive(habit.id, today);

    // 4. Verify today's completed task remains intact
    const todayItems = storageService.getDayItems(today);
    const todayHabit = todayItems.find((i) => i.habitId === habit.id);
    assert.ok(todayHabit, 'Today completed habit must be retained');
    assert.equal(todayHabit?.completed, true, 'Today habit must remain marked completed');

    // 5. Verify tomorrow has NO task
    const tomorrowItems = storageService.getDayItems(tomorrow);
    const tomorrowHabit = tomorrowItems.find((i) => i.habitId === habit.id);
    assert.equal(tomorrowHabit, undefined, 'Tomorrow must have NO future tasks for stopped habit');
  });

  it('does not purge past daily top 3 priorities when habit is stopped', () => {
    const today = getCurrentIST().dateStr;
    const todayObj = parseDateKey(today);

    const pastDateObj = new Date(todayObj);
    pastDateObj.setDate(pastDateObj.getDate() - 1);
    const pastDate = formatDateKey(pastDateObj);

    const futureDateObj = new Date(todayObj);
    futureDateObj.setDate(futureDateObj.getDate() + 1);
    const futureDate = formatDateKey(futureDateObj);

    const habit = storageService.saveHabit({
      userId: 'usr_test',
      name: 'Vocabulary Flashcards',
      category: 'English',
      frequency: 'daily',
      startDate: pastDate,
      active: true,
    });

    const habitItemId = `h_item_${habit.id}`;

    // Set priority on pastDate, today, and futureDate
    storageService.setDailyPriorities(pastDate, [habitItemId]);
    storageService.setDailyPriorities(today, [habitItemId]);
    storageService.setDailyPriorities(futureDate, [habitItemId]);

    assert.ok(storageService.getDailyPriorities(pastDate).includes(habitItemId));
    assert.ok(storageService.getDailyPriorities(today).includes(habitItemId));
    assert.ok(storageService.getDailyPriorities(futureDate).includes(habitItemId));

    // Stop habit on today
    storageService.toggleHabitActive(habit.id, today);

    // Past date priorities MUST be preserved!
    const pastPriorities = storageService.getDailyPriorities(pastDate);
    assert.ok(
      pastPriorities.includes(habitItemId),
      'Past daily priorities must NOT be removed when habit is stopped today'
    );

    // Future date priorities (> today) SHOULD be pruned to avoid stale slots
    const futurePriorities = storageService.getDailyPriorities(futureDate);
    assert.equal(
      futurePriorities.includes(habitItemId),
      false,
      'Future daily priorities should be pruned for stopped habit'
    );
  });

  it('resumes future task generation when stopped habit is reactivated', () => {
    const today = getCurrentIST().dateStr;
    const todayObj = parseDateKey(today);

    const tomorrowObj = new Date(todayObj);
    tomorrowObj.setDate(tomorrowObj.getDate() + 1);
    const tomorrow = formatDateKey(tomorrowObj);

    const habit = storageService.saveHabit({
      userId: 'usr_test',
      name: 'Daily Meditation',
      category: 'Health/Fitness',
      frequency: 'daily',
      startDate: today,
      active: true,
    });

    // Stop it today
    storageService.toggleHabitActive(habit.id, today);
    assert.equal(storageService.getDayItems(tomorrow).some((i) => i.habitId === habit.id), false);

    // Reactivate habit
    storageService.toggleHabitActive(habit.id, today);

    const reactivatedHabit = storageService.getHabits().find((h) => h.id === habit.id);
    assert.equal(reactivatedHabit?.active, true);
    assert.equal(reactivatedHabit?.endDate, null);

    // Future items should now appear
    const resumedItems = storageService.getDayItems(tomorrow);
    assert.ok(resumedItems.some((i) => i.habitId === habit.id), 'Future tasks should resume once reactivated');
  });
});
