import { describe, it, beforeEach } from 'node:test';
import assert from 'node:assert/strict';
import React from 'react';
import { renderToStaticMarkup } from 'react-dom/server';
import { storageService } from '../src/services/storageService';
import { offlineSyncService } from '../src/services/offlineSyncService';
import {
  buildStudyTrendReport,
  formatStudyTrendSummaryText,
  type StudyTrendDataSource,
} from '../src/utils/studyTrendReports';
import { OfflineIndicator } from '../src/components/OfflineIndicator';
import { StudyTrendReportsPanel } from '../src/components/StudyTrendReportsPanel';
import { ProductivityDashboard } from '../src/components/ProductivityDashboard';
import type { FocusSession, DailySummaryItem } from '../src/types';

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
    key: (index: number) => Array.from(store.keys())[index] ?? null,
    get length() {
      return store.size;
    },
  };
}

function setupBrowserGlobals(opts: { online?: boolean } = {}) {
  const localStorage = createMemoryStorage();
  const listeners = new Map<string, Function[]>();
  const mockWindow: any = {
    localStorage,
    location: { origin: 'http://localhost:3000', pathname: '/', search: '', hash: '' },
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
    setTimeout: globalThis.setTimeout.bind(globalThis),
    clearTimeout: globalThis.clearTimeout.bind(globalThis),
  };

  Object.defineProperty(globalThis, 'navigator', {
    configurable: true,
    value: { onLine: opts.online ?? true, userAgent: 'node-test' },
  });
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
    json: async () => ({ success: true, dailyNotesPersisted: true }),
  });

  return { localStorage, listeners, mockWindow };
}

function setNavigatorOnline(online: boolean) {
  Object.defineProperty(globalThis, 'navigator', {
    configurable: true,
    value: { onLine: online, userAgent: 'node-test' },
  });
}

function makeFocusSession(overrides: Partial<FocusSession> = {}): FocusSession {
  return {
    id: overrides.id || 'foc_test_1',
    userId: overrides.userId || 'usr_outbox_1',
    taskId: overrides.taskId || 'task_1',
    taskTitle: overrides.taskTitle || 'Polity Revision',
    taskCategory: overrides.taskCategory || 'General Studies',
    syllabusSubject: overrides.syllabusSubject,
    date: overrides.date || '2026-12-20',
    startedAt: overrides.startedAt || '2026-12-20T09:00:00.000Z',
    completedAt: overrides.completedAt || '2026-12-20T09:45:00.000Z',
    targetFocusMinutes: overrides.targetFocusMinutes ?? 45,
    actualSecondsSpent: overrides.actualSecondsSpent ?? 2700,
    isHabit: overrides.isHabit ?? false,
    mode: overrides.mode || 'custom',
    wasCompletedNaturally: overrides.wasCompletedNaturally ?? true,
    ...overrides,
  };
}

describe('Durable Focus Session Outbox', () => {
  beforeEach(() => {
    setupBrowserGlobals({ online: true });
    storageService.setCurrentUser({
      id: 'usr_outbox_1',
      email: 'outbox@test.local',
      name: 'Outbox Tester',
      role: 'user',
    });
  });

  it('queues offline POST, coalesces edits into a single POST, and cancels on delete before flush', async () => {
    setNavigatorOnline(false);

    const session = makeFocusSession({ id: 'foc_offline_1', actualSecondsSpent: 1800, taskTitle: 'Initial Title' });
    storageService.saveFocusSession(session);

    let pending = storageService.getPendingFocusMutations('usr_outbox_1');
    assert.equal(pending.length, 1);
    assert.equal(pending[0].method, 'POST');
    assert.equal(pending[0].sessionId, 'foc_offline_1');

    // Edit before flush — must coalesce and stay a single POST with updated payload
    storageService.updateFocusSession('foc_offline_1', {
      taskTitle: 'Updated Offline Title',
      actualSecondsSpent: 3600,
    });

    pending = storageService.getPendingFocusMutations('usr_outbox_1');
    assert.equal(pending.length, 1);
    assert.equal(pending[0].method, 'POST');
    assert.equal(pending[0].body?.taskTitle, 'Updated Offline Title');
    assert.equal(pending[0].body?.actualSecondsSpent, 3600);

    // Delete before it ever reached the server — must cancel cleanly with 0 ops
    storageService.deleteFocusSession('foc_offline_1');
    pending = storageService.getPendingFocusMutations('usr_outbox_1');
    assert.equal(pending.length, 0);
  });

  it('replaces PATCH with DELETE for synced sessions and protects against resurrection during loadFromServer', async () => {
    const synced = makeFocusSession({ id: 'foc_synced_1', taskTitle: 'Original', actualSecondsSpent: 1200 });
    const otherSynced = makeFocusSession({ id: 'foc_synced_2', taskTitle: 'Other', actualSecondsSpent: 1500 });
    localStorage.setItem('habits_app_focus_sessions', JSON.stringify([synced, otherSynced]));

    setNavigatorOnline(false);
    // Edit synced_1 -> queues PATCH
    storageService.updateFocusSession('foc_synced_1', { taskTitle: 'Edited Offline', actualSecondsSpent: 2400 });
    let pending = storageService.getPendingFocusMutations('usr_outbox_1');
    assert.equal(pending.length, 1);
    assert.equal(pending[0].method, 'PATCH');

    // Delete synced_2 -> queues DELETE
    storageService.deleteFocusSession('foc_synced_2');
    pending = storageService.getPendingFocusMutations('usr_outbox_1');
    assert.equal(pending.length, 2);
    assert.equal(pending.find((p) => p.sessionId === 'foc_synced_2')?.method, 'DELETE');

    // Now come online and hydrate from server returning stale versions of both
    setNavigatorOnline(true);
    (globalThis as any).fetch = async (url: string) => {
      if (String(url).includes('/api/sync')) {
        return {
          ok: true,
          status: 200,
          json: async () => ({
            success: true,
            tasks: [],
            habits: [],
            habitCompletions: [],
            taskCompletions: [],
            focusSessions: [synced, otherSynced],
            dailyPriorities: {},
            dailyNotes: {},
            dailyPrioritiesPersisted: true,
            dailyNotesPersisted: true,
            categories: [],
          }),
        };
      }
      return { ok: true, status: 200, json: async () => ({ success: true }) };
    };

    await storageService.loadFromServer();

    const afterLoad = storageService.getFocusSessions();
    // Deleted session must NOT be resurrected
    assert.equal(afterLoad.find((s) => s.id === 'foc_synced_2'), undefined);
    // Edited session must retain local pending edit
    const kept = afterLoad.find((s) => s.id === 'foc_synced_1');
    assert.ok(kept);
    assert.equal(kept.taskTitle, 'Edited Offline');
    assert.equal(kept.actualSecondsSpent, 2400);

    // Deleting synced_1 replaces its pending PATCH with DELETE
    setNavigatorOnline(false);
    storageService.deleteFocusSession('foc_synced_1');
    pending = storageService.getPendingFocusMutations('usr_outbox_1');
    assert.equal(pending.find((p) => p.sessionId === 'foc_synced_1')?.method, 'DELETE');
  });

  it('replays POST, PATCH (with 404 -> POST fallback), and DELETE on flush, preserving queue on 503', async () => {
    const calls: Array<{ url: string; method: string; body?: any }> = [];

    // Seed two synced sessions and one new offline session
    localStorage.setItem(
      'habits_app_focus_sessions',
      JSON.stringify([
        makeFocusSession({ id: 'foc_patch_404', taskTitle: 'Needs Fallback' }),
        makeFocusSession({ id: 'foc_del_ok', taskTitle: 'To Delete' }),
      ])
    );

    setNavigatorOnline(false);
    storageService.saveFocusSession(makeFocusSession({ id: 'foc_new_1', taskTitle: 'Brand New' }));
    storageService.updateFocusSession('foc_patch_404', { taskTitle: 'Patched Title' });
    storageService.deleteFocusSession('foc_del_ok');

    // First attempt returns 503 -> must preserve queue and return false
    setNavigatorOnline(true);
    (globalThis as any).fetch = async () => ({
      ok: false,
      status: 503,
      json: async () => ({ error: 'Service Unavailable' }),
    });

    const firstFlush = await storageService.flushPendingFocusMutations();
    assert.equal(firstFlush, false);
    assert.equal(storageService.getPendingFocusMutations('usr_outbox_1').length, 3);

    // Second attempt succeeds with PATCH returning 404 to trigger POST fallback
    (globalThis as any).fetch = async (url: string, init?: RequestInit) => {
      const method = (init?.method || 'GET').toUpperCase();
      calls.push({ url: String(url), method, body: init?.body ? JSON.parse(String(init.body)) : undefined });
      if (method === 'PATCH' && String(url).includes('foc_patch_404')) {
        return { ok: false, status: 404, json: async () => ({ error: 'Not Found' }) };
      }
      return { ok: true, status: 200, json: async () => ({ success: true }) };
    };

    const secondFlush = await storageService.flushPendingFocusMutations();
    assert.equal(secondFlush, true);
    assert.equal(storageService.getPendingFocusMutations('usr_outbox_1').length, 0);

    assert.ok(calls.some((c) => c.method === 'POST' && c.url.includes('/api/focus') && c.body?.id === 'foc_new_1'));
    assert.ok(calls.some((c) => c.method === 'PATCH' && c.url.includes('/api/focus/foc_patch_404')));
    assert.ok(calls.some((c) => c.method === 'POST' && c.url.includes('/api/focus') && c.body?.id === 'foc_patch_404'));
    assert.ok(calls.some((c) => c.method === 'DELETE' && c.url.includes('/api/focus/foc_del_ok')));
  });
});

describe('Durable Daily Notes Outbox', () => {
  beforeEach(() => {
    setupBrowserGlobals({ online: true });
    storageService.setCurrentUser({
      id: 'usr_notes_1',
      email: 'notes@test.local',
      name: 'Notes Tester',
      role: 'user',
    });
  });

  it('queues and coalesces note edits by date, protects against server overwrite, and flushes pending dates', async () => {
    setNavigatorOnline(false);

    storageService.saveDailyNotes('2026-12-20', 'Draft 1', 'usr_notes_1');
    await storageService.syncDailyNotesToServer('usr_notes_1', '2026-12-20', 'Draft 1');
    storageService.saveDailyNotes('2026-12-20', 'Final offline draft', 'usr_notes_1');
    await storageService.syncDailyNotesToServer('usr_notes_1', '2026-12-20', 'Final offline draft');
    storageService.saveDailyNotes('2026-12-21', 'Next day note', 'usr_notes_1');
    await storageService.syncDailyNotesToServer('usr_notes_1', '2026-12-21', 'Next day note');

    const pending = storageService.getPendingNoteMutations('usr_notes_1');
    assert.equal(pending.length, 2);
    assert.equal(pending.find((p) => p.date === '2026-12-20')?.notes, 'Final offline draft');

    // Hydrate from server carrying stale non-empty text for 2026-12-20
    setNavigatorOnline(true);
    (globalThis as any).fetch = async (url: string) => {
      if (String(url).includes('/api/sync')) {
        return {
          ok: true,
          status: 200,
          json: async () => ({
            success: true,
            tasks: [],
            habits: [],
            habitCompletions: [],
            taskCompletions: [],
            focusSessions: [],
            dailyPriorities: {},
            dailyNotes: { '2026-12-20': 'Old server note' },
            dailyPrioritiesPersisted: true,
            dailyNotesPersisted: true,
            categories: [],
          }),
        };
      }
      return { ok: true, status: 200, json: async () => ({ success: true, dailyNotesPersisted: true }) };
    };

    await storageService.loadFromServer();
    assert.equal(storageService.getDailyNotes('2026-12-20', 'usr_notes_1'), 'Final offline draft');
    assert.equal(storageService.getDailyNotes('2026-12-21', 'usr_notes_1'), 'Next day note');

    // Fail flush on 503 -> queue preserved
    (globalThis as any).fetch = async () => ({
      ok: false,
      status: 503,
      json: async () => ({ error: 'Temp unavailable' }),
    });
    const failedFlush = await storageService.flushPendingNoteMutations();
    assert.equal(failedFlush, false);
    assert.equal(storageService.getPendingNoteMutations('usr_notes_1').length, 2);

    // Succeed flush -> sends only pending dates and clears queue
    const sentPayloads: any[] = [];
    (globalThis as any).fetch = async (_url: string, init?: RequestInit) => {
      sentPayloads.push(init?.body ? JSON.parse(String(init.body)) : null);
      return { ok: true, status: 200, json: async () => ({ success: true, dailyNotesPersisted: true }) };
    };
    const okFlush = await storageService.flushPendingNoteMutations();
    assert.equal(okFlush, true);
    assert.equal(storageService.getPendingNoteMutations('usr_notes_1').length, 0);
    assert.equal(sentPayloads.length, 2);
    assert.deepEqual(sentPayloads[0], { dailyNotes: { '2026-12-20': 'Final offline draft' } });
    assert.deepEqual(sentPayloads[1], { dailyNotes: { '2026-12-21': 'Next day note' } });
  });
});

describe('Unified Queue Breakdown & OfflineSyncService', () => {
  beforeEach(() => {
    setupBrowserGlobals({ online: false });
    storageService.setCurrentUser({
      id: 'usr_queue_1',
      email: 'queue@test.local',
      name: 'Queue Tester',
      role: 'user',
    });
  });

  it('reports accurate per-queue breakdown across focus and notes outboxes', () => {
    storageService.saveFocusSession(makeFocusSession({ id: 'foc_q_1', userId: 'usr_queue_1' }));
    storageService.saveDailyNotes('2026-12-22', 'Remember formulas', 'usr_queue_1');
    void storageService.syncDailyNotesToServer('usr_queue_1', '2026-12-22', 'Remember formulas');

    const breakdown = storageService.getPendingSyncBreakdown('usr_queue_1');
    assert.equal(breakdown.focus, 1);
    assert.equal(breakdown.notes, 1);
    assert.equal(breakdown.tasks, 0);
    assert.equal(breakdown.syllabus, 0);
    assert.ok(breakdown.total >= 2);

    const status = offlineSyncService.getStatus();
    assert.ok(status.queueBreakdown);
    assert.equal(typeof status.queueBreakdown.tasks, 'number');
    assert.equal(typeof status.queueBreakdown.syllabus, 'number');
    assert.equal(typeof status.queueBreakdown.focus, 'number');
    assert.equal(typeof status.queueBreakdown.notes, 'number');
  });
});

describe('Study Trend Reports (Weekly & Monthly)', () => {
  function buildMockSource(data: {
    focusByDate?: Record<string, FocusSession[]>;
    itemsByDate?: Record<string, DailySummaryItem[]>;
    targetHours?: number;
  }): StudyTrendDataSource {
    const focusByDate = data.focusByDate || {};
    const itemsByDate = data.itemsByDate || {};
    const targetHours = data.targetHours ?? 4;
    return {
      getDayItems: (date) => itemsByDate[date] || [],
      getFocusSessionsForDate: (date) => focusByDate[date] || [],
      getTotalFocusSecondsForDate: (date) =>
        (focusByDate[date] || []).reduce((sum, s) => sum + s.actualSecondsSpent, 0),
      getDailyStudyTargetHours: () => targetHours,
    };
  }

  it('computes weekly Mon-Sun trend, skips future days, tolerates today-in-progress streak, ranks subjects, and computes deltas', () => {
    // Reference week: Mon 2026-12-21 .. Sun 2026-12-27; today is Thu 2026-12-24
    const source = buildMockSource({
      targetHours: 4,
      focusByDate: {
        // Previous week (Mon 14 .. Sun 20): 2h total
        '2026-12-15': [makeFocusSession({ id: 'p1', date: '2026-12-15', actualSecondsSpent: 7200, syllabusSubject: 'History' })],
        // Current week: Mon 4h (hit), Tue 5h (hit), Wed 4h (hit), Thu 1h (today in progress -> streak stays 3!)
        '2026-12-21': [
          makeFocusSession({ id: 'c1', date: '2026-12-21', actualSecondsSpent: 10800, syllabusSubject: 'Polity' }),
          makeFocusSession({ id: 'c2', date: '2026-12-21', actualSecondsSpent: 3600, syllabusSubject: 'Economy' }),
        ],
        '2026-12-22': [
          makeFocusSession({ id: 'c3', date: '2026-12-22', actualSecondsSpent: 14400, syllabusSubject: 'Polity' }),
          makeFocusSession({ id: 'c4', date: '2026-12-22', actualSecondsSpent: 3600, syllabusSubject: 'Geography' }),
        ],
        '2026-12-23': [
          makeFocusSession({ id: 'c5', date: '2026-12-23', actualSecondsSpent: 14400, syllabusSubject: 'Economy' }),
        ],
        '2026-12-24': [
          makeFocusSession({ id: 'c6', date: '2026-12-24', actualSecondsSpent: 3600, syllabusSubject: 'Polity' }),
        ],
        // Future day should be ignored
        '2026-12-26': [
          makeFocusSession({ id: 'f1', date: '2026-12-26', actualSecondsSpent: 28800, syllabusSubject: 'FutureSubject' }),
        ],
      },
      itemsByDate: {
        '2026-12-21': [{ id: 't1', title: 'Read Laxmikanth', isHabit: false, completed: true, category: 'Polity' }],
        '2026-12-22': [{ id: 't2', title: 'Solve MCQs', isHabit: false, completed: false, category: 'Economy' }],
      },
    });

    const report = buildStudyTrendReport({
      period: 'weekly',
      referenceDate: '2026-12-24',
      todayDate: '2026-12-24',
      source,
    });

    assert.equal(report.period, 'weekly');
    assert.equal(report.rangeStart, '2026-12-21');
    assert.equal(report.rangeEnd, '2026-12-27');
    assert.equal(report.days.length, 7);
    assert.equal(report.elapsedDays, 4);
    assert.equal(report.activeDays, 4);
    assert.equal(report.goalDaysHit, 3);
    assert.equal(report.goalHitRate, 75);
    assert.equal(report.currentGoalStreak, 3);
    assert.equal(report.bestGoalStreak, 3);
    assert.equal(report.totalActualMinutes, 14 * 60); // 4+5+4+1 = 14h (ignores future 8h)
    assert.equal(report.deltas.actualMinutes, 12 * 60); // 14h - 2h prev week
    assert.equal(report.tasksCompleted, 1);
    assert.equal(report.tasksTotal, 2);
    assert.equal(report.completionRate, 50);

    // Subject share ranked descending and excludes future day
    assert.equal(report.subjectShare.length, 3);
    assert.equal(report.subjectShare[0].subject, 'Polity'); // 8h / 14h = 57%
    assert.equal(report.subjectShare[0].percentage, 57);
    assert.equal(report.subjectShare[1].subject, 'Economy'); // 5h / 14h = 36%
    assert.equal(report.subjectShare[2].subject, 'Geography'); // 1h / 14h = 7%
    assert.ok(!report.subjectShare.some((s) => s.subject === 'FutureSubject'));

    const text = formatStudyTrendSummaryText(report);
    assert.ok(text.includes('WEEKLY STUDY REPORT'));
    assert.ok(text.includes('Goal Streak: 3d current · 3d best'));
    assert.ok(text.includes('Polity:'));
  });

  it('computes monthly calendar report with weekBuckets rollups', () => {
    const source = buildMockSource({
      targetHours: 3,
      focusByDate: {
        '2026-12-01': [makeFocusSession({ id: 'm1', date: '2026-12-01', actualSecondsSpent: 10800, syllabusSubject: 'Maths' })],
        '2026-12-02': [makeFocusSession({ id: 'm2', date: '2026-12-02', actualSecondsSpent: 12600, syllabusSubject: 'Maths' })],
        '2026-12-10': [makeFocusSession({ id: 'm3', date: '2026-12-10', actualSecondsSpent: 10800, syllabusSubject: 'Reasoning' })],
      },
    });

    const report = buildStudyTrendReport({
      period: 'monthly',
      referenceDate: '2026-12-15',
      todayDate: '2026-12-15',
      source,
    });

    assert.equal(report.period, 'monthly');
    assert.equal(report.rangeStart, '2026-12-01');
    assert.equal(report.rangeEnd, '2026-12-31');
    assert.equal(report.days.length, 31);
    assert.equal(report.elapsedDays, 15);
    assert.equal(report.goalDaysHit, 3);
    assert.equal(report.weekBuckets.length, 5); // 31 days -> 5 weekly buckets
    assert.equal(report.weekBuckets[0].label, 'Wk 1');
    assert.equal(report.weekBuckets[0].goalDaysHit, 2);
    assert.equal(report.weekBuckets[1].goalDaysHit, 1);

    const text = formatStudyTrendSummaryText(report);
    assert.ok(text.includes('MONTHLY STUDY REPORT'));
  });
});

describe('SSR Rendering of Sync Center & Trend Reports UI', () => {
  beforeEach(() => {
    setupBrowserGlobals({ online: true });
  });

  it('renders quiet OfflineIndicator trigger without animate-ping', () => {
    const html = renderToStaticMarkup(React.createElement(OfflineIndicator));
    assert.ok(html.includes('id="sync-status-trigger-btn"'));
    assert.ok(!html.includes('animate-ping'));
  });

  it('renders StudyTrendReportsPanel for weekly & monthly reports (populated and empty subject share)', () => {
    const emptyReport = buildStudyTrendReport({
      period: 'weekly',
      referenceDate: '2026-12-24',
      todayDate: '2026-12-24',
      source: {
        getDayItems: () => [],
        getFocusSessionsForDate: () => [],
        getTotalFocusSecondsForDate: () => 0,
        getDailyStudyTargetHours: () => 4,
      },
    });
    const emptyHtml = renderToStaticMarkup(React.createElement(StudyTrendReportsPanel, { report: emptyReport }));
    assert.ok(emptyHtml.includes('Goal vs Actual Study Hours'));
    assert.ok(emptyHtml.includes('Subject Share'));
    assert.ok(emptyHtml.includes('Copy Report'));

    const monthlyReport = buildStudyTrendReport({
      period: 'monthly',
      referenceDate: '2026-12-24',
      todayDate: '2026-12-24',
      source: {
        getDayItems: () => [],
        getFocusSessionsForDate: (d) =>
          d === '2026-12-10'
            ? [makeFocusSession({ id: 'ssr1', date: d, actualSecondsSpent: 7200, syllabusSubject: 'Science' })]
            : [],
        getTotalFocusSecondsForDate: (d) => (d === '2026-12-10' ? 7200 : 0),
        getDailyStudyTargetHours: () => 4,
      },
    });
    const monthlyHtml = renderToStaticMarkup(React.createElement(StudyTrendReportsPanel, { report: monthlyReport }));
    assert.ok(monthlyHtml.includes('Wk 1'));
    assert.ok(monthlyHtml.includes('Science'));
  });

  it('renders ProductivityDashboard with Daily, Weekly, and Monthly segmented toggles', () => {
    const html = renderToStaticMarkup(React.createElement(ProductivityDashboard));
    assert.ok(html.includes('id="analytics-daily-toggle-btn"'));
    assert.ok(html.includes('id="analytics-weekly-toggle-btn"'));
    assert.ok(html.includes('id="analytics-monthly-toggle-btn"'));
  });
});
