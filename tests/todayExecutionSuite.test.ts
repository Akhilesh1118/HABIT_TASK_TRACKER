import { describe, it, beforeEach } from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import express from 'express';
import http from 'node:http';
import React from 'react';
import { renderToStaticMarkup } from 'react-dom/server';
import {
  calculateDailyStudyGoalProgress,
  formatHoursMinutes,
  buildManualFocusSession,
  resolveActiveExamPlan,
  computeExamPaceWithStudyGoal,
  buildSubjectWeakAreas,
  appendQuickDailyNote,
  countDailyNoteLines,
} from '../src/utils/todayExecution';
import { TodayTasksPage } from '../src/components/TodayTasksPage';
import { TodayQuickCaptureBar } from '../src/components/today/TodayQuickCaptureBar';
import { TodayStudyGoalCard } from '../src/components/today/TodayStudyGoalCard';
import { TodayExamCountdownCard } from '../src/components/today/TodayExamCountdownCard';
import { TodayFocusSessionsPanel } from '../src/components/today/TodayFocusSessionsPanel';
import { TodayWeakAreasCard } from '../src/components/today/TodayWeakAreasCard';
import { storageService } from '../src/services/storageService';
import { focusRouter } from '../server/routes/focusRoutes';
import { authService } from '../server/services/authService';
import { dbService } from '../server/services/dbService';
import type { DailySummaryItem, FocusSession, MockTestRecord, SyllabusPlan } from '../src/types';

const realFetch = globalThis.fetch;

function createMemoryStorage() {
  const store = new Map<string, string>();
  return {
    getItem: (key: string) => (store.has(key) ? store.get(key)! : null),
    setItem: (key: string, value: string) => {
      store.set(key, String(value));
    },
    removeItem: (key: string) => {
      store.delete(key);
    },
    clear: () => {
      store.clear();
    },
  };
}

function setupBrowserGlobals() {
  const localStorage = createMemoryStorage();
  const listeners = new Map<string, Function[]>();
  const mockWindow: any = {
    localStorage,
    addEventListener: (event: string, fn: Function) => {
      const list = listeners.get(event) || [];
      list.push(fn);
      listeners.set(event, list);
    },
    removeEventListener: (event: string, fn: Function) => {
      const list = (listeners.get(event) || []).filter((f) => f !== fn);
      listeners.set(event, list);
    },
    dispatchEvent: (evt: any) => {
      const list = listeners.get(evt?.type) || [];
      for (const fn of list) fn(evt);
      return true;
    },
  };
  (globalThis as any).window = mockWindow;
  (globalThis as any).localStorage = localStorage;
  (globalThis as any).CustomEvent = class CustomEvent {
    type: string;
    detail: any;
    constructor(type: string, opts?: any) {
      this.type = type;
      this.detail = opts?.detail;
    }
  };
  (globalThis as any).fetch = async () => ({
    ok: true,
    status: 200,
    json: async () => ({ success: true }),
  });
  return { localStorage, listeners };
}

async function withFocusServer(
  run: (baseUrl: string, token: string, userId: string) => Promise<void>
) {
  const app = express();
  app.use(express.json());
  app.use('/api/focus', focusRouter);

  const server = http.createServer(app);
  await new Promise<void>((resolve) => server.listen(0, '127.0.0.1', resolve));
  const address = server.address() as any;
  const baseUrl = `http://127.0.0.1:${address.port}`;

  const testUserId = `usr_today_exec_${Date.now()}`;
  const token = authService.issueToken({
    userId: testUserId,
    email: `${testUserId}@example.com`,
    name: 'Today Test User',
    role: 'user',
  });

  try {
    await run(baseUrl, token, testUserId);
  } finally {
    // Clean up only this test user's synthetic focus sessions
    const sessions = dbService.getFocusSessions(testUserId);
    for (const s of sessions) {
      dbService.deleteFocusSession(s.id, testUserId);
    }
    await new Promise<void>((resolve) => server.close(() => resolve()));
  }
}

describe('Today Daily Execution Suite (All 5 Features)', () => {
  beforeEach(() => {
    setupBrowserGlobals();
    storageService.setCurrentUser({
      id: 'usr_exec_local',
      name: 'Alex Student',
      email: 'alex.exec@example.com',
    });
  });

  it('defaults App activeTab to today', () => {
    const appSource = fs.readFileSync(path.join(process.cwd(), 'src', 'App.tsx'), 'utf8');
    assert.ok(
      appSource.includes("useState<'today' | 'schedule' | 'analytics' | 'syllabus'>('today')"),
      'App must open on Today view by default'
    );
  });

  it('calculates daily study hour goal progress including live running timer seconds', () => {
    const partial = calculateDailyStudyGoalProgress({
      loggedSeconds: 7200, // 2h
      activeRunningSeconds: 900, // +15m live
      targetHours: 5,
    });
    assert.equal(partial.loggedMinutes, 135);
    assert.equal(partial.remainingMinutes, 165);
    assert.equal(partial.percent, 45);
    assert.equal(partial.isMet, false);
    assert.equal(formatHoursMinutes(partial.loggedMinutes), '2h 15m');

    const overGoal = calculateDailyStudyGoalProgress({
      loggedSeconds: 21600, // 6h
      targetHours: 5,
    });
    assert.equal(overGoal.percent, 100);
    assert.equal(overGoal.remainingMinutes, 0);
    assert.equal(overGoal.isMet, true);
    assert.equal(overGoal.isOverGoal, true);

    const saved = storageService.setDailyStudyTargetHours(6.5, '2026-12-27', 'usr_exec_local');
    assert.equal(saved, 6.5);
    assert.equal(storageService.getDailyStudyTargetHours('2026-12-27', 'usr_exec_local'), 6.5);
  });

  it('validates and builds manual focus sessions and edits/deletes cleanly in storageService', () => {
    const today = '2026-12-27';
    assert.ok(
      buildManualFocusSession({ title: '  ', date: today, durationMinutes: 30 }, today).error,
      'Blank title must be rejected'
    );
    assert.ok(
      buildManualFocusSession({ title: 'Math', date: '2026-12-28', durationMinutes: 30 }, today).error,
      'Future date must be rejected'
    );
    assert.ok(
      buildManualFocusSession({ title: 'Math', date: today, durationMinutes: 0 }, today).error,
      'Zero minutes must be rejected'
    );
    assert.ok(
      buildManualFocusSession({ title: 'Math', date: today, durationMinutes: 900 }, today).error,
      'Over 720 minutes must be rejected'
    );
    assert.ok(
      buildManualFocusSession(
        { title: 'Math', date: today, durationMinutes: 30, startTime: '25:99' },
        today
      ).error,
      'Invalid start time must be rejected'
    );

    const linkedTask: DailySummaryItem = {
      id: 'task_math_1',
      title: 'Algebra Practice',
      category: 'Personal Learning',
      dueDate: today,
      completed: false,
      isHabit: false,
    };

    const created = buildManualFocusSession(
      {
        title: 'Algebra Practice',
        date: today,
        durationMinutes: 45,
        startTime: '09:30',
        notes: 'Solved 25 equations',
        linkedItem: linkedTask,
      },
      today
    );
    assert.ok(created.session);
    assert.equal(created.session.taskId, 'task_math_1');
    assert.equal(created.session.actualSecondsSpent, 2700);
    assert.equal(created.session.entityType, 'task');

    let eventCount = 0;
    window.addEventListener('habits:focus_sessions_updated', () => {
      eventCount++;
    });

    storageService.saveFocusSession(created.session);
    assert.equal(storageService.getFocusSessionsForDate(today).length, 1);
    assert.equal(eventCount, 1);

    const updated = storageService.updateFocusSession(created.session.id, {
      taskTitle: 'Algebra Revision',
      actualSecondsSpent: 3600,
    });
    assert.ok(updated);
    assert.equal(updated.taskTitle, 'Algebra Revision');
    assert.equal(updated.actualSecondsSpent, 3600);
    assert.equal(updated.taskId, 'task_math_1', 'Linked taskId must survive edits');
    assert.equal(storageService.getTotalFocusSecondsForDate(today), 3600);
    assert.equal(eventCount, 2);

    storageService.deleteFocusSession(created.session.id);
    assert.equal(storageService.getFocusSessionsForDate(today).length, 0);
    assert.equal(eventCount, 3);
  });

  it('supports POST, PATCH, PUT, and DELETE /api/focus with validation', async () => {
    await withFocusServer(async (baseUrl, token) => {
      const headers = {
        'Content-Type': 'application/json',
        Authorization: `Bearer ${token}`,
      };

      // Reject negative duration and bad date
      const badDuration = await realFetch(`${baseUrl}/api/focus`, {
        method: 'POST',
        headers,
        body: JSON.stringify({ id: 'foc_bad_1', date: '2026-12-27', actualSecondsSpent: -10 }),
      });
      assert.equal(badDuration.status, 400);

      const badDate = await realFetch(`${baseUrl}/api/focus`, {
        method: 'POST',
        headers,
        body: JSON.stringify({ id: 'foc_bad_2', date: 'not-a-date', actualSecondsSpent: 600 }),
      });
      assert.equal(badDate.status, 400);

      // PATCH non-existent session returns 404
      const missingPatch = await realFetch(`${baseUrl}/api/focus/foc_does_not_exist`, {
        method: 'PATCH',
        headers,
        body: JSON.stringify({ actualSecondsSpent: 1800 }),
      });
      assert.equal(missingPatch.status, 404);

      // Create valid manual session
      const createRes = await realFetch(`${baseUrl}/api/focus`, {
        method: 'POST',
        headers,
        body: JSON.stringify({
          id: 'foc_man_api_1',
          date: '2026-12-27',
          taskId: 'task_api_9',
          taskTitle: 'English Reading Drill',
          actualSecondsSpent: 1800,
          mode: 'custom',
          entityType: 'task',
          notes: 'Editorial passage',
        }),
      });
      assert.equal(createRes.status, 200);
      const createJson: any = await createRes.json();
      assert.equal(createJson.focusSession.actualSecondsSpent, 1800);

      // PATCH updates duration while preserving taskId and notes
      const patchRes = await realFetch(`${baseUrl}/api/focus/foc_man_api_1`, {
        method: 'PATCH',
        headers,
        body: JSON.stringify({ actualSecondsSpent: 2700 }),
      });
      assert.equal(patchRes.status, 200);
      const patchJson: any = await patchRes.json();
      assert.equal(patchJson.focusSession.actualSecondsSpent, 2700);
      assert.equal(patchJson.focusSession.taskId, 'task_api_9');
      assert.equal(patchJson.focusSession.notes, 'Editorial passage');

      // PUT updates title cleanly
      const putRes = await realFetch(`${baseUrl}/api/focus/foc_man_api_1`, {
        method: 'PUT',
        headers,
        body: JSON.stringify({
          date: '2026-12-27',
          taskTitle: 'English RC + Vocab',
          actualSecondsSpent: 3000,
        }),
      });
      assert.equal(putRes.status, 200);
      const putJson: any = await putRes.json();
      assert.equal(putJson.focusSession.taskTitle, 'English RC + Vocab');
      assert.equal(putJson.focusSession.actualSecondsSpent, 3000);

      // DELETE removes session
      const delRes = await realFetch(`${baseUrl}/api/focus/foc_man_api_1`, {
        method: 'DELETE',
        headers,
      });
      assert.equal(delRes.status, 200);

      const getRes = await realFetch(`${baseUrl}/api/focus?date=2026-12-27`, { headers });
      const getJson: any = await getRes.json();
      assert.equal(getJson.focusSessions.length, 0);
    });
  });

  it('computes exam countdown, required daily pace, and goal gap', () => {
    const samplePlan: SyllabusPlan = {
      id: 'plan_cgl_1',
      userId: 'usr_exec_local',
      title: 'SSC CGL Tier 1',
      targetExam: 'SSC CGL',
      examDate: '2027-01-16',
      isDefault: true,
      createdAt: '2026-12-01T00:00:00.000Z',
      updatedAt: '2026-12-20T00:00:00.000Z',
      subjects: [
        {
          id: 'sub_1',
          name: 'Quant',
          order: 0,
          chapters: [
            {
              id: 'chap_1',
              name: 'Arithmetic',
              order: 0,
              topics: Array.from({ length: 20 }, (_, idx) => ({
                id: `top_${idx}`,
                name: `Topic ${idx + 1}`,
                status: idx < 4 ? 'completed' : 'not_started',
                difficulty: 'medium',
                studyTimeMinutes: idx < 4 ? 45 : 0,
                revision1: { completed: false },
                revision2: { completed: false },
                revision3: { completed: false },
                createdAt: '2026-12-01T00:00:00.000Z',
                updatedAt: '2026-12-20T00:00:00.000Z',
              })),
            },
          ],
        },
      ],
    };

    const resolved = resolveActiveExamPlan([samplePlan]);
    assert.equal(resolved?.id, 'plan_cgl_1');

    const pace = computeExamPaceWithStudyGoal(samplePlan, '2026-12-27', [], 2);
    assert.equal(pace.hasExamDate, true);
    assert.equal(pace.daysRemaining, 20);
    assert.equal(pace.pendingTopics, 16);
    assert.equal(pace.requiredTopicsPerDay, 0.8);
    assert.equal(pace.estimatedMinutesPerDay, 36);
    assert.ok(pace.goalGapMinutes !== null && pace.goalGapMinutes < 0);
  });

  it('appends quick daily notes without overwriting existing notes', () => {
    const first = appendQuickDailyNote('', 'Revise trigonometry identities', '09:15 AM');
    assert.equal(first, '[09:15 AM] Revise trigonometry identities');
    const second = appendQuickDailyNote(first, 'Check mock error log', '10:00 AM');
    assert.ok(second.includes('[09:15 AM] Revise trigonometry identities'));
    assert.ok(second.includes('[10:00 AM] Check mock error log'));
    assert.equal(countDailyNoteLines(second), 2);

    storageService.saveDailyNotes('2026-12-27', 'Existing line', 'usr_exec_local');
    const appended = storageService.appendDailyNote(
      '2026-12-27',
      'New captured thought',
      'usr_exec_local',
      '11:20 AM'
    );
    assert.ok(appended.startsWith('Existing line\n[11:20 AM] New captured thought'));
    assert.equal(storageService.getDailyNotes('2026-12-27', 'usr_exec_local'), appended);
  });

  it('ranks subject weak areas weakest-first with trend deltas and explicit status labels', () => {
    assert.deepEqual(buildSubjectWeakAreas([]), []);

    const mocks: MockTestRecord[] = [
      {
        id: 'm1',
        userId: 'usr_exec_local',
        date: '2026-12-10',
        title: 'Mock 1',
        examType: 'SSC CGL',
        totalScore: 120,
        maxScore: 200,
        accuracy: 78,
        quantScore: 20,
        reasoningScore: 42,
        englishScore: 30,
        generalAwarenessScore: 28,
        createdAt: '2026-12-10T10:00:00.000Z',
      },
      {
        id: 'm2',
        userId: 'usr_exec_local',
        date: '2026-12-20',
        title: 'Mock 2',
        examType: 'SSC CGL',
        totalScore: 136,
        maxScore: 200,
        accuracy: 83,
        quantScore: 24,
        reasoningScore: 44,
        englishScore: 38,
        generalAwarenessScore: 30,
        createdAt: '2026-12-20T10:00:00.000Z',
      },
    ];

    const weakAreas = buildSubjectWeakAreas(mocks);
    assert.equal(weakAreas.length, 4);
    assert.equal(weakAreas[0].label, 'Quantitative Aptitude');
    assert.equal(weakAreas[0].status, 'weak');
    assert.equal(weakAreas[0].statusLabel, 'Weak Area');
    assert.equal(weakAreas[0].trendDelta, 4);
    assert.equal(weakAreas[3].label, 'Reasoning');
    assert.equal(weakAreas[3].status, 'strong');
  });

  it('renders TodayTasksPage and all 5 new components cleanly in SSR with responsive layouts', () => {
    const today = '2026-12-27';
    const categories = [{ id: 'c1', name: 'Personal Learning', icon: '📚' }];
    const items: DailySummaryItem[] = [
      {
        id: 't1',
        title: 'Solve 30 Geometry Questions',
        category: 'Personal Learning',
        dueDate: today,
        completed: false,
        isHabit: false,
      },
    ];
    const sessions: FocusSession[] = [
      {
        id: 'foc_man_1',
        taskTitle: 'Geometry Practice',
        taskCategory: 'Personal Learning',
        mode: 'custom',
        targetFocusMinutes: 45,
        actualSecondsSpent: 2700,
        date: today,
        startedAt: '2026-12-27T04:00:00.000Z',
        completedAt: '2026-12-27T04:45:00.000Z',
        wasCompletedNaturally: true,
      },
    ];

    const pageHtml = renderToStaticMarkup(
      React.createElement(TodayTasksPage, {
        todayDate: today,
        items,
        userId: 'usr_exec_local',
        focusMinutesToday: 45,
        activeFocusSeconds: 600,
        isFocusRunning: true,
        onToggleTask: () => {},
        onAddTask: () => {},
        onEditTask: () => {},
        onDeleteTask: () => {},
        onOpenFocusModal: () => {},
        onOpenMockTests: () => {},
        onOpenSyllabus: () => {},
        onSwitchToCalendar: () => {},
      })
    );

    assert.ok(pageHtml.includes('id="today-study-goal-card"'));
    assert.ok(pageHtml.includes('id="today-exam-countdown-card"'));
    assert.ok(pageHtml.includes('id="today-quick-capture"'));
    assert.ok(pageHtml.includes('id="today-focus-sessions-panel"'));
    assert.ok(pageHtml.includes('id="today-weak-areas-card"'));
    assert.ok(pageHtml.includes('Live timer +10m'));
    assert.ok(pageHtml.includes('lg:grid-cols-12'));
    assert.ok(!pageHtml.includes('Quick Notes'));
    assert.ok(!pageHtml.includes('Consistency Rule'));
    assert.ok(!pageHtml.includes('calendar-grid'));

    // Sanity check standalone empty/populated states
    const quickHtml = renderToStaticMarkup(
      React.createElement(TodayQuickCaptureBar, {
        todayDate: today,
        userId: 'usr_exec_local',
        userCategories: categories,
        onTaskCreated: () => {},
      })
    );
    assert.ok(quickHtml.includes('quick-capture-tab-task'));
    assert.ok(quickHtml.includes('quick-capture-tab-note'));

    const goalHtml = renderToStaticMarkup(
      React.createElement(TodayStudyGoalCard, {
        todayDate: today,
        userId: 'usr_exec_local',
        loggedSeconds: 5400,
        targetHours: 4,
        onTargetChanged: () => {},
      })
    );
    assert.ok(goalHtml.includes('1h 30m'));

    const examHtml = renderToStaticMarkup(
      React.createElement(TodayExamCountdownCard, {
        todayDate: today,
        plans: [],
        mockTests: [],
        dailyGoalHours: 4,
        onPlanUpdated: () => {},
        onOpenSyllabus: () => {},
      })
    );
    assert.ok(examHtml.includes('Open Syllabus'));

    const sessionsHtml = renderToStaticMarkup(
      React.createElement(TodayFocusSessionsPanel, {
        todayDate: today,
        sessions,
        todayItems: items,
        userCategories: categories,
        onSessionsChanged: () => {},
      })
    );
    assert.ok(sessionsHtml.includes('Geometry Practice'));
    assert.ok(sessionsHtml.includes('45m'));

    const weakHtml = renderToStaticMarkup(
      React.createElement(TodayWeakAreasCard, {
        todayDate: today,
        userId: 'usr_exec_local',
        mockTests: [],
        userCategories: categories,
        onOpenMockTests: () => {},
        onPracticeTaskAdded: () => {},
      })
    );
    assert.ok(weakHtml.includes('Log First Mock Test'));
  });
});
