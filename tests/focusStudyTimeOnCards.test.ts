import { describe, it, beforeEach, afterEach } from 'node:test';
import assert from 'node:assert/strict';
import React from 'react';
import { renderToStaticMarkup } from 'react-dom/server';
import { TodayTasksPage } from '../src/components/TodayTasksPage';
import { DailyTaskPanel } from '../src/components/DailyTaskPanel';
import { storageService } from '../src/services/storageService';
import { getCurrentIST } from '../src/utils/timeUtils';
import {
  formatTrackedDuration,
  getItemDisplayStudyTime,
  mergeFocusSessions,
} from '../src/utils/focusSessionAggregation';
import type { DailySummaryItem, FocusSession, Habit, SyllabusPlan, Task } from '../src/types';

class MemoryStorage {
  private map = new Map<string, string>();
  get length(): number {
    return this.map.size;
  }
  clear(): void {
    this.map.clear();
  }
  getItem(key: string): string | null {
    return this.map.has(key) ? this.map.get(key)! : null;
  }
  key(index: number): string | null {
    return Array.from(this.map.keys())[index] ?? null;
  }
  removeItem(key: string): void {
    this.map.delete(key);
  }
  setItem(key: string, value: string): void {
    this.map.set(key, String(value));
  }
}

const origWindow = (globalThis as any).window;
const origLocalStorage = (globalThis as any).localStorage;
const origFetch = (globalThis as any).fetch;

const TEST_USER_ID = 'usr_focus_card_test';

function setupIsolatedEnv(fetchImpl?: (url: any, init?: any) => Promise<any>) {
  const mem = new MemoryStorage();
  mem.setItem('habits_clean_start_2026_v1', 'true');
  mem.setItem(
    'habits_app_user',
    JSON.stringify({
      id: TEST_USER_ID,
      name: 'Test Learner',
      email: 'learner@example.com',
      createdAt: '2026-01-01T00:00:00.000Z',
    })
  );
  mem.setItem('habits_app_auth_token', 'test-token-focus-study');

  const fakeWindow: any = {
    localStorage: mem,
    addEventListener: () => {},
    removeEventListener: () => {},
    dispatchEvent: () => true,
  };

  (globalThis as any).window = fakeWindow;
  (globalThis as any).localStorage = mem;
  (globalThis as any).fetch =
    fetchImpl ||
    (async () => ({
      ok: true,
      status: 200,
      json: async () => ({ success: true }),
    }));

  return mem;
}

function renderToday(items: DailySummaryItem[], dateStr: string): string {
  return renderToStaticMarkup(
    React.createElement(TodayTasksPage, {
      todayDate: dateStr,
      items,
      userName: 'Test Learner',
      focusMinutesToday: items.reduce((acc, i) => acc + (i.trackedFocusMinutes || 0), 0),
      onToggleTask: () => {},
      onAddTask: () => {},
      onEditTask: () => {},
      onDeleteTask: () => {},
      onSwitchToCalendar: () => {},
    })
  );
}

function renderSchedule(items: DailySummaryItem[], dateStr: string): string {
  return renderToStaticMarkup(
    React.createElement(DailyTaskPanel, {
      selectedDate: dateStr,
      todayDate: dateStr,
      items,
      userName: 'Test Learner',
      focusMinutesToday: items.reduce((acc, i) => acc + (i.trackedFocusMinutes || 0), 0),
      focusMinutesSelectedDate: items.reduce((acc, i) => acc + (i.trackedFocusMinutes || 0), 0),
      onToggleTask: () => {},
      onAddTask: () => {},
      onEditTask: () => {},
      onDeleteTask: () => {},
    })
  );
}

describe('Focus Session Study Time Display on Today & Schedule Cards (Regression Suite)', () => {
  const today = getCurrentIST().dateStr;

  beforeEach(() => {
    setupIsolatedEnv();
  });

  afterEach(() => {
    (globalThis as any).window = origWindow;
    (globalThis as any).localStorage = origLocalStorage;
    (globalThis as any).fetch = origFetch;
  });

  it('1. Normal task displays Study Time: 5m after a 5-minute focus session (exact bug repro)', () => {
    const task: Task = {
      id: 'task_check_study_1',
      userId: TEST_USER_ID,
      title: 'Check study tracking system',
      category: 'Personal Learning',
      date: today,
      scheduledDate: today,
      completed: true,
      status: 'completed',
      completedAt: `${today}T10:00:00.000Z`,
      createdAt: `${today}T09:00:00.000Z`,
      updatedAt: `${today}T10:00:00.000Z`,
    };
    localStorage.setItem('habits_app_tasks', JSON.stringify([task]));

    // Before focus session: dayItems cached without study time
    const beforeItems = storageService.getDayItems(today);
    assert.equal(beforeItems[0].trackedFocusMinutes, undefined);

    // Record 5-minute FocusSession via existing storageService.saveFocusSession
    const session: FocusSession = {
      id: 'foc_repro_5m',
      userId: TEST_USER_ID,
      taskId: task.id,
      taskTitle: task.title,
      taskCategory: task.category,
      isHabit: false,
      mode: '25/5',
      targetFocusMinutes: 25,
      actualSecondsSpent: 300,
      date: today,
      startedAt: `${today}T09:50:00.000Z`,
      completedAt: `${today}T09:55:00.000Z`,
      wasCompletedNaturally: false,
    };
    storageService.saveFocusSession(session);

    // Cache must invalidate immediately and expose 5m on getDayItems
    const afterItems = storageService.getDayItems(today);
    const targetItem = afterItems.find((i) => i.id === task.id);
    assert.ok(targetItem, 'Task must appear in Today dayItems');
    assert.equal(targetItem.trackedFocusSeconds, 300);
    assert.equal(targetItem.trackedFocusMinutes, 5);

    // Today card must render Study Time: 5m
    const todayHtml = renderToday(afterItems, today);
    assert.ok(todayHtml.includes('Check study tracking system'), 'Today card must show task title');
    assert.ok(todayHtml.includes('Study Time:') && todayHtml.includes('5m'), 'Today card must render Study Time: 5m');
    assert.ok(todayHtml.includes(`data-testid="card-study-time-${task.id}"`), 'Today card must render study time badge');
  });

  it('2. Habit displays Time Spent: 15m after a 15-minute focus session', () => {
    const habit: Habit = {
      id: 'hab_meditation_1',
      userId: TEST_USER_ID,
      name: 'Meditation',
      category: 'Health/Fitness',
      frequency: 'daily',
      startDate: today,
      active: true,
      createdAt: `${today}T06:00:00.000Z`,
    };
    localStorage.setItem('habits_app_habits', JSON.stringify([habit]));

    storageService.saveFocusSession({
      id: 'foc_habit_15m',
      userId: TEST_USER_ID,
      entityType: 'habit',
      taskId: habit.id,
      habitId: habit.id,
      taskTitle: habit.name,
      taskCategory: habit.category,
      isHabit: true,
      mode: '25/5',
      targetFocusMinutes: 25,
      actualSecondsSpent: 900,
      date: today,
      startedAt: `${today}T06:30:00.000Z`,
      completedAt: `${today}T06:45:00.000Z`,
      wasCompletedNaturally: false,
    });

    const items = storageService.getDayItems(today);
    const habitItem = items.find((i) => i.isHabit && i.habitId === habit.id);
    assert.ok(habitItem, 'Habit must appear in dayItems');
    assert.equal(habitItem.trackedFocusMinutes, 15);

    const todayHtml = renderToday(items, today);
    const scheduleHtml = renderSchedule(items, today);
    assert.ok(todayHtml.includes('Time Spent:') && todayHtml.includes('15m'), 'Today habit card must render Time Spent: 15m');
    assert.ok(scheduleHtml.includes('Time Spent:') && scheduleHtml.includes('15m'), 'Schedule habit card must render Time Spent: 15m');
  });

  it('3. Revision tasks (R1, R2, R3) each display their own isolated accumulated study time', () => {
    const revR1: Task = {
      id: 'rev_task_sched_gupta_step_1',
      userId: TEST_USER_ID,
      title: 'Gupta Dynasty R1',
      category: 'SSC CGL',
      date: today,
      scheduledDate: today,
      completed: false,
      isRevisionTask: true,
      revisionScheduleId: 'sched_gupta',
      revisionStepIndex: 1,
      revisionDayOffset: 1,
      revisionTopic: 'Gupta Dynasty',
      revisionSubject: 'History',
      createdAt: `${today}T08:00:00.000Z`,
      updatedAt: `${today}T08:00:00.000Z`,
    };
    const revR2: Task = {
      ...revR1,
      id: 'rev_task_sched_gupta_step_2',
      title: 'Gupta Dynasty R2',
      revisionStepIndex: 2,
      revisionDayOffset: 3,
    };
    const revR3: Task = {
      ...revR1,
      id: 'rev_task_sched_gupta_step_3',
      title: 'Gupta Dynasty R3',
      revisionStepIndex: 3,
      revisionDayOffset: 7,
    };
    localStorage.setItem('habits_app_tasks', JSON.stringify([revR1, revR2, revR3]));

    // Log 30m on R1 and 20m on R3; leave R2 untouched
    storageService.saveFocusSession({
      id: 'foc_rev_r1',
      userId: TEST_USER_ID,
      entityType: 'revision',
      taskId: revR1.id,
      taskTitle: revR1.title,
      taskCategory: 'SSC CGL',
      revisionScheduleId: 'sched_gupta',
      revisionStepIndex: 1,
      revisionLabel: 'R1',
      mode: '50/10',
      targetFocusMinutes: 50,
      actualSecondsSpent: 1800,
      date: today,
      startedAt: `${today}T09:00:00.000Z`,
      completedAt: `${today}T09:30:00.000Z`,
      wasCompletedNaturally: false,
    });
    storageService.saveFocusSession({
      id: 'foc_rev_r3',
      userId: TEST_USER_ID,
      entityType: 'revision',
      taskId: revR3.id,
      taskTitle: revR3.title,
      taskCategory: 'SSC CGL',
      revisionScheduleId: 'sched_gupta',
      revisionStepIndex: 3,
      revisionLabel: 'R3',
      mode: '25/5',
      targetFocusMinutes: 25,
      actualSecondsSpent: 1200,
      date: today,
      startedAt: `${today}T11:00:00.000Z`,
      completedAt: `${today}T11:20:00.000Z`,
      wasCompletedNaturally: false,
    });

    const items = storageService.getDayItems(today);
    const r1Item = items.find((i) => i.id === revR1.id)!;
    const r2Item = items.find((i) => i.id === revR2.id)!;
    const r3Item = items.find((i) => i.id === revR3.id)!;

    assert.equal(r1Item.trackedFocusMinutes, 30, 'R1 must show 30m');
    assert.equal(r2Item.trackedFocusMinutes, undefined, 'R2 must remain isolated with no focus time');
    assert.equal(r3Item.trackedFocusMinutes, 20, 'R3 must show 20m');

    const scheduleHtml = renderSchedule(items, today);
    assert.ok(scheduleHtml.includes(`data-testid="schedule-study-time-${revR1.id}"`) && scheduleHtml.includes('30m'));
    assert.ok(!scheduleHtml.includes(`data-testid="schedule-study-time-${revR2.id}"`));
    assert.ok(scheduleHtml.includes(`data-testid="schedule-study-time-${revR3.id}"`) && scheduleHtml.includes('20m'));
  });

  it('4. Multiple focus sessions on the same task accumulate accurately', () => {
    const task: Task = {
      id: 'task_math_multi',
      userId: TEST_USER_ID,
      title: 'Mathematics',
      category: 'SSC CGL',
      date: today,
      scheduledDate: today,
      completed: false,
      createdAt: `${today}T08:00:00.000Z`,
      updatedAt: `${today}T08:00:00.000Z`,
    };
    localStorage.setItem('habits_app_tasks', JSON.stringify([task]));

    storageService.saveFocusSession({
      id: 'foc_math_s1',
      userId: TEST_USER_ID,
      taskId: task.id,
      taskTitle: task.title,
      mode: '25/5',
      targetFocusMinutes: 25,
      actualSecondsSpent: 20 * 60,
      date: today,
      startedAt: `${today}T09:00:00.000Z`,
      completedAt: `${today}T09:20:00.000Z`,
      wasCompletedNaturally: false,
    });
    storageService.saveFocusSession({
      id: 'foc_math_s2',
      userId: TEST_USER_ID,
      taskId: task.id,
      taskTitle: task.title,
      mode: '25/5',
      targetFocusMinutes: 25,
      actualSecondsSpent: 25 * 60,
      date: today,
      startedAt: `${today}T10:00:00.000Z`,
      completedAt: `${today}T10:25:00.000Z`,
      wasCompletedNaturally: true,
    });

    const item = storageService.getDayItems(today).find((i) => i.id === task.id)!;
    assert.equal(item.trackedFocusSeconds, 45 * 60);
    assert.equal(item.trackedFocusMinutes, 45);
    assert.equal(getItemDisplayStudyTime(item)?.formatted, '45m');
    assert.equal(formatTrackedDuration(80), '1h 20m');
  });

  it('5. Today and Schedule display identical accumulated study time values', () => {
    const task: Task = {
      id: 'task_sync_views',
      userId: TEST_USER_ID,
      title: 'English Editorial Analysis',
      category: 'English',
      date: today,
      scheduledDate: today,
      completed: false,
      createdAt: `${today}T07:00:00.000Z`,
      updatedAt: `${today}T07:00:00.000Z`,
    };
    localStorage.setItem('habits_app_tasks', JSON.stringify([task]));

    storageService.saveFocusSession({
      id: 'foc_views_1',
      userId: TEST_USER_ID,
      taskId: task.id,
      taskTitle: task.title,
      mode: '50/10',
      targetFocusMinutes: 50,
      actualSecondsSpent: 75 * 60, // 1h 15m
      date: today,
      startedAt: `${today}T07:00:00.000Z`,
      completedAt: `${today}T08:15:00.000Z`,
      wasCompletedNaturally: true,
    });

    const items = storageService.getDayItems(today);
    const todayHtml = renderToday(items, today);
    const scheduleHtml = renderSchedule(items, today);

    assert.ok(todayHtml.includes('Study Time:') && todayHtml.includes('1h 15m'), 'Today must show 1h 15m');
    assert.ok(scheduleHtml.includes('Study Time:') && scheduleHtml.includes('1h 15m'), 'Schedule must show 1h 15m');
  });

  it('6. Refresh preserves study time even when server hydration lags behind a local session', async () => {
    const task: Task = {
      id: 'task_refresh_persist',
      userId: TEST_USER_ID,
      title: 'Check study tracking system',
      category: 'Personal Learning',
      date: today,
      scheduledDate: today,
      completed: true,
      status: 'completed',
      completedAt: `${today}T10:00:00.000Z`,
      createdAt: `${today}T09:00:00.000Z`,
      updatedAt: `${today}T10:00:00.000Z`,
    };
    localStorage.setItem('habits_app_tasks', JSON.stringify([task]));

    const localSession: FocusSession = {
      id: 'foc_local_unsynced_5m',
      userId: TEST_USER_ID,
      taskId: task.id,
      taskTitle: task.title,
      mode: '25/5',
      targetFocusMinutes: 25,
      actualSecondsSpent: 300,
      date: today,
      startedAt: `${today}T09:50:00.000Z`,
      completedAt: `${today}T09:55:00.000Z`,
      wasCompletedNaturally: false,
    };
    storageService.saveFocusSession(localSession);

    // Simulate a page refresh calling loadFromServer where server has an older session list without localSession yet
    (globalThis as any).fetch = async (url: string) => {
      if (String(url).includes('/api/sync')) {
        return {
          ok: true,
          status: 200,
          json: async () => ({
            success: true,
            tasks: [task],
            habits: [],
            habitCompletions: [],
            taskCompletions: [],
            focusSessions: [], // Server hasn't caught up yet
          }),
        };
      }
      return { ok: true, status: 200, json: async () => ({ success: true }) };
    };

    await storageService.loadFromServer();

    const itemsAfterRefresh = storageService.getDayItems(today);
    const refreshedItem = itemsAfterRefresh.find((i) => i.id === task.id)!;
    assert.equal(refreshedItem.trackedFocusMinutes, 5, 'Local focus session must survive server refresh merge');

    // Also verify mergeFocusSessions deduplicates when server HAS the session
    const merged = mergeFocusSessions([localSession], [localSession]);
    assert.equal(merged.length, 1);
  });

  it('7. Completed tasks retain Study Time on Today and Schedule cards', () => {
    const completedTask: Task = {
      id: 'task_done_retain',
      userId: TEST_USER_ID,
      title: 'Completed Polity Revision',
      category: 'SSC CGL',
      date: today,
      scheduledDate: today,
      completed: true,
      status: 'completed',
      completedAt: `${today}T12:00:00.000Z`,
      createdAt: `${today}T11:00:00.000Z`,
      updatedAt: `${today}T12:00:00.000Z`,
    };
    localStorage.setItem('habits_app_tasks', JSON.stringify([completedTask]));

    storageService.saveFocusSession({
      id: 'foc_done_1',
      userId: TEST_USER_ID,
      taskId: completedTask.id,
      taskTitle: completedTask.title,
      mode: '25/5',
      targetFocusMinutes: 25,
      actualSecondsSpent: 12 * 60,
      date: today,
      startedAt: `${today}T11:30:00.000Z`,
      completedAt: `${today}T11:42:00.000Z`,
      wasCompletedNaturally: false,
    });

    const items = storageService.getDayItems(today);
    assert.equal(items[0].completed, true);
    assert.equal(items[0].trackedFocusMinutes, 12);

    const todayHtml = renderToday(items, today);
    const scheduleHtml = renderSchedule(items, today);
    assert.ok(todayHtml.includes('Study Time:') && todayHtml.includes('12m'));
    assert.ok(scheduleHtml.includes('Study Time:') && scheduleHtml.includes('12m'));
  });

  it('8. Uncompleted tasks retain Study Time on Today and Schedule cards', () => {
    const pendingTask: Task = {
      id: 'task_pending_retain',
      userId: TEST_USER_ID,
      title: 'In-Progress Reasoning Set',
      category: 'SSC CGL',
      date: today,
      scheduledDate: today,
      completed: false,
      status: 'pending',
      createdAt: `${today}T11:00:00.000Z`,
      updatedAt: `${today}T11:00:00.000Z`,
    };
    localStorage.setItem('habits_app_tasks', JSON.stringify([pendingTask]));

    storageService.saveFocusSession({
      id: 'foc_pending_1',
      userId: TEST_USER_ID,
      taskId: pendingTask.id,
      taskTitle: pendingTask.title,
      mode: '25/5',
      targetFocusMinutes: 25,
      actualSecondsSpent: 8 * 60,
      date: today,
      startedAt: `${today}T11:10:00.000Z`,
      completedAt: `${today}T11:18:00.000Z`,
      wasCompletedNaturally: false,
    });

    const items = storageService.getDayItems(today);
    assert.equal(items[0].completed, false);
    assert.equal(items[0].trackedFocusMinutes, 8);

    const todayHtml = renderToday(items, today);
    const scheduleHtml = renderSchedule(items, today);
    assert.ok(todayHtml.includes('Study Time:') && todayHtml.includes('8m'));
    assert.ok(scheduleHtml.includes('Study Time:') && scheduleHtml.includes('8m'));
  });

  it('9. Duplicate FocusSession IDs and study tasks with focus sessions are never double-counted', () => {
    const studyTask: Task = {
      id: 'task_study_dedup',
      userId: TEST_USER_ID,
      title: 'Study: Indian Polity',
      category: 'SSC CGL',
      date: today,
      scheduledDate: today,
      completed: true,
      status: 'completed',
      isStudySession: true,
      studySubject: 'GK',
      studyTopic: 'Indian Polity',
      studyDurationMinutes: 60,
      createdAt: `${today}T08:00:00.000Z`,
      updatedAt: `${today}T09:00:00.000Z`,
    };
    localStorage.setItem('habits_app_tasks', JSON.stringify([studyTask]));

    // Deliberately inject duplicate session ID entries directly into storage
    const dupSession: FocusSession = {
      id: 'foc_dup_same_id',
      userId: TEST_USER_ID,
      taskId: studyTask.id,
      taskTitle: studyTask.title,
      mode: '25/5',
      targetFocusMinutes: 25,
      actualSecondsSpent: 300,
      date: today,
      startedAt: `${today}T08:00:00.000Z`,
      completedAt: `${today}T08:05:00.000Z`,
      wasCompletedNaturally: false,
    };
    localStorage.setItem('habits_app_focus_sessions', JSON.stringify([dupSession, { ...dupSession }]));

    // Saving the same session ID again must stay deduplicated
    storageService.saveFocusSession(dupSession);

    const sessions = storageService.getFocusSessionsForDate(today);
    assert.equal(sessions.length, 1, 'Duplicate session IDs must be deduplicated');

    const item = storageService.getDayItems(today).find((i) => i.id === studyTask.id)!;
    assert.equal(item.trackedFocusSeconds, 300, 'Task card must count 300s once, not 600s');
    assert.equal(item.trackedFocusMinutes, 5);

    // Analytics total focus seconds must count 300s once and NOT also add studyDurationMinutes (60 * 60)
    const totalSeconds = storageService.getTotalFocusSecondsForDate(today);
    assert.equal(totalSeconds, 300, 'Analytics total focus seconds must not double-count study task + focus session');
  });

  it('10. Existing syllabus topic studyTimeMinutes remains intact and unchanged without double-counting', () => {
    const plan: SyllabusPlan = {
      id: 'plan_cgl_1',
      userId: TEST_USER_ID,
      title: 'SSC CGL',
      targetExam: 'SSC CGL',
      subjects: [
        {
          id: 'sub_hist',
          name: 'History',
          order: 0,
          chapters: [
            {
              id: 'ch_ancient',
              name: 'Ancient India',
              order: 0,
              topics: [
                {
                  id: 'top_gupta',
                  name: 'Gupta Dynasty',
                  status: 'in_progress',
                  difficulty: 'medium',
                  targetDate: today,
                  studyTimeMinutes: 40, // Pre-existing syllabus topic study time
                  revision1: { completed: false },
                  revision2: { completed: false },
                  revision3: { completed: false },
                  createdAt: `${today}T07:00:00.000Z`,
                  updatedAt: `${today}T07:00:00.000Z`,
                },
              ],
            },
          ],
        },
      ],
      createdAt: `${today}T07:00:00.000Z`,
      updatedAt: `${today}T07:00:00.000Z`,
    };
    const syllabusKey = storageService.getSyllabusStorageKey();
    localStorage.setItem(syllabusKey, JSON.stringify([plan]));

    // 1. Pre-existing syllabus studyTimeMinutes (40m) must remain visible even with 0 FocusSessions
    const initialItems = storageService.getDayItems(today);
    const sylItemBefore = initialItems.find((i) => i.id === 'syl_task_top_gupta')!;
    assert.ok(sylItemBefore, 'Scheduled syllabus topic must appear as virtual syllabus item');
    assert.equal(sylItemBefore.studyDurationMinutes, 40);
    assert.equal(getItemDisplayStudyTime(sylItemBefore)?.formatted, '40m');

    // 2. Completing a 10m FocusSession linked to that syllabus topic increments topic studyTimeMinutes once (40 -> 50)
    const sylSession: FocusSession = {
      id: 'foc_syl_gupta_10m',
      userId: TEST_USER_ID,
      entityType: 'syllabus',
      taskId: 'syl_task_top_gupta',
      taskTitle: 'History: Gupta Dynasty',
      syllabusTopicId: 'top_gupta',
      syllabusSubject: 'History',
      mode: '25/5',
      targetFocusMinutes: 25,
      actualSecondsSpent: 600,
      date: today,
      startedAt: `${today}T10:00:00.000Z`,
      completedAt: `${today}T10:10:00.000Z`,
      wasCompletedNaturally: false,
    };
    storageService.saveFocusSession(sylSession);
    // Replaying same session ID must NOT add another +10m to topic.studyTimeMinutes
    storageService.saveFocusSession(sylSession);

    const updatedPlans: SyllabusPlan[] = JSON.parse(localStorage.getItem(syllabusKey) || '[]');
    const updatedTopic = updatedPlans[0].subjects[0].chapters[0].topics[0];
    assert.equal(updatedTopic.studyTimeMinutes, 50, 'Syllabus topic studyTimeMinutes must be 40 + 10 = 50 (never 60)');

    const sylItemAfter = storageService.getDayItems(today).find((i) => i.id === 'syl_task_top_gupta')!;
    assert.equal(getItemDisplayStudyTime(sylItemAfter)?.formatted, '50m');
  });
});
