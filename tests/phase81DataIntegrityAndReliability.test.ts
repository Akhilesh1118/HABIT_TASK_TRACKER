import { describe, it, beforeEach } from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';

// Mock browser globals for Node.js test execution
const localStorageStore: Record<string, string> = {};
let localStorageSetItemSpy: ((key: string, value: string) => void) | null = null;

const localStorageMock = {
  getItem: (key: string) =>
    Object.prototype.hasOwnProperty.call(localStorageStore, key) ? localStorageStore[key] : null,
  setItem: (key: string, value: string) => {
    if (localStorageSetItemSpy) {
      localStorageSetItemSpy(key, String(value));
    }
    localStorageStore[key] = String(value);
  },
  removeItem: (key: string) => {
    delete localStorageStore[key];
  },
  clear: () => {
    for (const k of Object.keys(localStorageStore)) {
      delete localStorageStore[k];
    }
  },
};

const sessionStorageStore: Record<string, string> = {};
const sessionStorageMock = {
  getItem: (key: string) =>
    Object.prototype.hasOwnProperty.call(sessionStorageStore, key) ? sessionStorageStore[key] : null,
  setItem: (key: string, value: string) => {
    sessionStorageStore[key] = String(value);
  },
  removeItem: (key: string) => {
    delete sessionStorageStore[key];
  },
  clear: () => {
    for (const k of Object.keys(sessionStorageStore)) {
      delete sessionStorageStore[k];
    }
  },
};

(global as any).localStorage = localStorageMock;
(global as any).sessionStorage = sessionStorageMock;
(global as any).window = {
  dispatchEvent: () => true,
  addEventListener: () => {},
  removeEventListener: () => {},
  location: { origin: 'http://localhost:3000', hostname: 'localhost' },
};
(global as any).CustomEvent = class CustomEvent {
  type: string;
  detail: any;
  constructor(name: string, opt?: any) {
    this.type = name;
    this.detail = opt?.detail;
  }
};
Object.defineProperty(global, 'navigator', {
  value: { onLine: true },
  configurable: true,
  writable: true,
});

let fetchHandler: (url: string, init?: any) => Promise<any> = async () => ({
  ok: true,
  status: 200,
  clone() {
    return this;
  },
  json: async () => ({ success: true }),
});

(global as any).fetch = async (url: string, init?: any) => fetchHandler(String(url), init);

import {
  storageService,
  formatDateKey,
  parseDateKey,
} from '../src/services/storageService';
import {
  validateTaskCompletionSync,
  getISTDateKeyFromTimestamp,
} from '../server/utils/dateValidation';
import {
  validateAndSanitizeRevisionSchedules,
  mergeUnlockedMilestones,
  mergeStreakProtectionState,
} from '../server/utils/studySyncValidation';
import {
  TaskModel,
  RevisionScheduleModel,
} from '../server/models/HabitData';
import {
  getAuthCookieOptions,
} from '../server/middleware/authMiddleware';
import { getCurrentIST } from '../src/utils/timeUtils';
import { Task } from '../src/types';

function addDays(dateStr: string, offset: number): string {
  const d = parseDateKey(dateStr);
  d.setDate(d.getDate() + offset);
  return formatDateKey(d);
}

function seedAuthenticatedUser(userId = 'usr_phase81') {
  localStorageMock.setItem(
    'habits_app_user',
    JSON.stringify({ id: userId, name: 'Phase 8.1 Tester', email: 'phase81@example.com' })
  );
  localStorageMock.setItem(
    'habits_app_auth_user',
    JSON.stringify({ userId, name: 'Phase 8.1 Tester', email: 'phase81@example.com' })
  );
  localStorageMock.setItem('habits_app_auth_hint', '1');
}

function createSampleSyllabus(planName = 'SSC CGL 2026') {
  const plan = storageService.saveSyllabusPlan({
    title: planName,
    description: 'Phase 8.1 exam prep',
    targetExam: 'Competitive Exam',
    examDate: addDays(getCurrentIST().dateStr, 90),
    isDefault: true,
  });
  const subject = storageService.addSubjectToPlan(plan.id, {
    name: 'Quantitative Aptitude',
    color: '#6366f1',
    icon: 'calculator',
  })!;
  const chapter = storageService.addChapterToSubject(plan.id, subject.id, {
    name: 'Arithmetic',
  })!;
  return { plan, subject, chapter };
}

async function flushAsync(ms = 30): Promise<void> {
  await new Promise((resolve) => setTimeout(resolve, ms));
}

describe('Phase 8.1 — Critical Data Integrity, Revision Reliability & Global Streak Remediation', () => {
  beforeEach(() => {
    localStorageSetItemSpy = null;
    localStorageMock.clear();
    sessionStorageMock.clear();
    (global as any).navigator.onLine = true;
    seedAuthenticatedUser();
    fetchHandler = async () => ({
      ok: true,
      status: 200,
      clone() {
        return this;
      },
      json: async () => ({ success: true }),
    });
  });

  // =========================================================================
  // SECTION A — OVERDUE TASK DATE INTEGRITY & IST COMPLETION VALIDATION
  // =========================================================================
  describe('Section A — Overdue Task Date Integrity & IST Validation', () => {
    it('A1. Completing an overdue task preserves original date, scheduledDate, and dueDate while recording today IST completion', () => {
      const today = getCurrentIST().dateStr;
      const twoDaysAgo = addDays(today, -2);

      const overdueTask: Task = {
        id: 'task_overdue_1',
        userId: 'usr_phase81',
        title: 'Revise Number System Notes',
        category: 'SSC CGL',
        date: twoDaysAgo,
        scheduledDate: twoDaysAgo,
        dueDate: twoDaysAgo,
        completed: false,
        status: 'pending',
        createdAt: `${twoDaysAgo}T09:00:00.000Z`,
        updatedAt: `${twoDaysAgo}T09:00:00.000Z`,
      };
      storageService.saveTask(overdueTask);

      storageService.setTaskCompletion('task_overdue_1', true, today);

      const updated = storageService.getTasks().find((t) => t.id === 'task_overdue_1')!;
      assert.equal(updated.completed, true);
      assert.equal(updated.date, twoDaysAgo, 'Original task.date must remain D-2');
      assert.equal(updated.scheduledDate, twoDaysAgo, 'Original scheduledDate must remain D-2');
      assert.equal(updated.dueDate, twoDaysAgo, 'Original dueDate must remain D-2');
      assert.ok(updated.completedAt, 'completedAt must be set');
      assert.equal(
        getISTDateKeyFromTimestamp(updated.completedAt),
        today,
        'completedAt must fall on today in Asia/Kolkata'
      );

      const completionLog = storageService
        .getTaskCompletions()
        .find((c) => c.taskId === 'task_overdue_1' && c.date === today);
      assert.ok(completionLog, 'TaskCompletion record must be logged under today IST');

      const historicalDayLog = storageService
        .getTaskCompletions()
        .find((c) => c.taskId === 'task_overdue_1' && c.date === twoDaysAgo);
      assert.equal(
        historicalDayLog,
        undefined,
        'Must not fabricate a historical TaskCompletion on D-2'
      );
    });

    it('A2. Historical analytics on D-2 remain unaffected while today shows the completed overdue task', () => {
      const today = getCurrentIST().dateStr;
      const twoDaysAgo = addDays(today, -2);

      storageService.saveTask({
        id: 'task_hist_done',
        userId: 'usr_phase81',
        title: 'Done on D-2',
        category: 'Study',
        date: twoDaysAgo,
        scheduledDate: twoDaysAgo,
        completed: true,
        status: 'completed',
        completedAt: `${twoDaysAgo}T10:00:00.000Z`,
      });
      storageService.saveTask({
        id: 'task_hist_overdue',
        userId: 'usr_phase81',
        title: 'Missed on D-2, completed today',
        category: 'Study',
        date: twoDaysAgo,
        scheduledDate: twoDaysAgo,
        dueDate: twoDaysAgo,
        completed: false,
        status: 'pending',
      });

      storageService.setTaskCompletion('task_hist_overdue', true, today);

      const d2Items = storageService.getDayItems(twoDaysAgo);
      const d2Overdue = d2Items.find((t) => t.id === 'task_hist_overdue');
      assert.ok(d2Overdue, 'Task remains scheduled on D-2');
      assert.equal(
        d2Overdue.completed,
        false,
        'Task must still appear NOT completed on historical date D-2'
      );

      const todayItems = storageService.getDayItems(today);
      const todayOverdue = todayItems.find((t) => t.id === 'task_hist_overdue');
      assert.ok(todayOverdue, 'Overdue task completed today appears in today view');
      assert.equal(todayOverdue.completed, true, 'Overdue task shows as completed on today');
    });

    it('A3. Unchecking an overdue task completed today preserves original scheduledDate and clears completedAt', () => {
      const today = getCurrentIST().dateStr;
      const threeDaysAgo = addDays(today, -3);

      storageService.saveTask({
        id: 'task_uncheck_1',
        userId: 'usr_phase81',
        title: 'Overdue Task to Uncheck',
        category: 'Study',
        date: threeDaysAgo,
        scheduledDate: threeDaysAgo,
        dueDate: threeDaysAgo,
        completed: false,
        status: 'pending',
      });

      storageService.setTaskCompletion('task_uncheck_1', true, today);
      storageService.setTaskCompletion('task_uncheck_1', false, today);

      const task = storageService.getTasks().find((t) => t.id === 'task_uncheck_1')!;
      assert.equal(task.completed, false);
      assert.equal(task.scheduledDate, threeDaysAgo, 'Unchecking must NOT reschedule to today');
      assert.equal(task.date, threeDaysAgo, 'Unchecking must preserve original date');
      assert.equal(task.dueDate, threeDaysAgo, 'Unchecking must preserve original dueDate');
      assert.ok(!task.completedAt, 'Unchecking must clear completedAt');
      assert.equal(
        storageService.getTaskCompletions().some((c) => c.taskId === 'task_uncheck_1'),
        false,
        'Unchecking must remove today TaskCompletion record'
      );
    });

    it('A4. Server validateTaskCompletionSync allows legitimate overdue completion in IST and blocks future/backdated tampering', () => {
      const today = getCurrentIST().dateStr;
      const yesterday = addDays(today, -1);
      const tomorrow = addDays(today, 1);
      const nowIso = new Date().toISOString();

      // 1. Legitimate overdue completion (scheduled yesterday, completed today IST) -> ALLOWED
      const overdueAllowed = validateTaskCompletionSync(
        [{ id: 't1', scheduledDate: yesterday, completed: true, completedAt: nowIso }],
        [{ id: 't1', scheduledDate: yesterday, completed: false, completedAt: null }],
        today
      );
      assert.equal(overdueAllowed, true);

      // 2. Focus Timer sync of overdue task (same shape: scheduled D-4, completed today IST) -> ALLOWED (no HTTP 400)
      const focusOverdueAllowed = validateTaskCompletionSync(
        [{ id: 't_focus', date: addDays(today, -4), scheduledDate: addDays(today, -4), completed: true, completedAt: nowIso }],
        [{ id: 't_focus', date: addDays(today, -4), scheduledDate: addDays(today, -4), completed: false }],
        today
      );
      assert.equal(focusOverdueAllowed, true);

      // 3. Future scheduled task -> REJECTED
      const futureBlocked = validateTaskCompletionSync(
        [{ id: 't2', scheduledDate: tomorrow, completed: true, completedAt: nowIso }],
        [{ id: 't2', scheduledDate: tomorrow, completed: false }],
        today
      );
      assert.equal(futureBlocked, false);

      // 4. Backdated/fabricated completedAt on yesterday -> REJECTED
      const backdatedBlocked = validateTaskCompletionSync(
        [{ id: 't3', scheduledDate: yesterday, completed: true, completedAt: `${yesterday}T10:00:00.000Z` }],
        [{ id: 't3', scheduledDate: yesterday, completed: false }],
        today
      );
      assert.equal(backdatedBlocked, false);

      // 5. Overdue task completed without explicit today completedAt -> REJECTED
      const missingCompletedAtBlocked = validateTaskCompletionSync(
        [{ id: 't4', scheduledDate: yesterday, completed: true }],
        [{ id: 't4', scheduledDate: yesterday, completed: false }],
        today
      );
      assert.equal(missingCompletedAtBlocked, false);

      // 6. Unchecking a task completed on an earlier day -> REJECTED
      const pastUncheckBlocked = validateTaskCompletionSync(
        [{ id: 't5', scheduledDate: yesterday, completed: false, completedAt: null }],
        [{ id: 't5', scheduledDate: yesterday, completed: true, completedAt: `${yesterday}T11:00:00.000Z` }],
        today
      );
      assert.equal(pastUncheckBlocked, false);

      // 7. Unchecking an overdue task that was completed TODAY -> ALLOWED
      const todayUncheckAllowed = validateTaskCompletionSync(
        [{ id: 't6', scheduledDate: yesterday, completed: false, completedAt: null }],
        [{ id: 't6', scheduledDate: yesterday, completed: true, completedAt: nowIso }],
        today
      );
      assert.equal(todayUncheckAllowed, true);
    });

    it('A5. Re-completing a task with a stale historical completedAt refreshes completedAt to now', () => {
      const today = getCurrentIST().dateStr;
      const twoDaysAgo = addDays(today, -2);
      const staleTs = `${twoDaysAgo}T09:00:00.000Z`;

      storageService.saveTask({
        id: 'task_stale_ts',
        userId: 'usr_phase81',
        title: 'Task with stale completedAt',
        category: 'Study',
        date: twoDaysAgo,
        scheduledDate: twoDaysAgo,
        completed: false,
        status: 'pending',
        completedAt: staleTs,
      });

      storageService.setTaskCompletion('task_stale_ts', true, today);
      const updated = storageService.getTasks().find((t) => t.id === 'task_stale_ts')!;
      assert.notEqual(updated.completedAt, staleTs, 'Stale completedAt must be replaced');
      assert.equal(getISTDateKeyFromTimestamp(updated.completedAt), today);
    });
  });

  // =========================================================================
  // SECTION B — REVISION PERSISTENCE, CONCURRENCY & DURABLE OFFLINE OUTBOX
  // =========================================================================
  describe('Section B — Revision Persistence, Concurrency & Durable Offline Outbox', () => {
    it('B1. Mongoose schemas define step.taskId and user-scoped compound indexes', () => {
      const stepsPath: any = RevisionScheduleModel.schema.path('steps');
      assert.ok(stepsPath?.schema?.path('taskId'), 'RevisionStepSubSchema must include taskId');

      const taskIndexes = TaskModel.schema.indexes().map(([fields]) => fields);
      assert.ok(
        taskIndexes.some((idx) => idx.userId === 1 && idx.syllabusTopicId === 1),
        'TaskSchema must have compound index { userId: 1, syllabusTopicId: 1 }'
      );
      assert.ok(
        taskIndexes.some(
          (idx) => idx.userId === 1 && idx.revisionScheduleId === 1 && idx.revisionStepIndex === 1
        ),
        'TaskSchema must have compound index { userId: 1, revisionScheduleId: 1, revisionStepIndex: 1 }'
      );

      const revIndexes = RevisionScheduleModel.schema.indexes().map(([fields]) => fields);
      assert.ok(
        revIndexes.some((idx) => idx.userId === 1 && idx.syllabusTopicId === 1),
        'RevisionScheduleSchema must have compound index { userId: 1, syllabusTopicId: 1 }'
      );
    });

    it('B2. validateAndSanitizeRevisionSchedules preserves step.taskId and deduplicates concurrent syllabusTopicId schedules', () => {
      const today = getCurrentIST().dateStr;
      const raw = [
        {
          id: 'rev_dup_1',
          subject: 'Quant',
          topic: 'Percentages',
          learnedDate: today,
          syllabusTopicId: 'topic_pct',
          steps: [
            { stepIndex: 0, dayOffset: 0, label: 'Learn', scheduledDate: today, completed: true },
            { stepIndex: 1, dayOffset: 1, label: 'R1', scheduledDate: addDays(today, 1), completed: false, taskId: 'rev_task_rev_dup_1_step_1' },
            { stepIndex: 2, dayOffset: 3, label: 'R2', scheduledDate: addDays(today, 3), completed: false },
            { stepIndex: 3, dayOffset: 7, label: 'R3', scheduledDate: addDays(today, 7), completed: false },
          ],
        },
        {
          id: 'rev_topic_topic_pct',
          subject: 'Quant',
          topic: 'Percentages',
          learnedDate: today,
          syllabusTopicId: 'topic_pct',
          steps: [
            { stepIndex: 0, dayOffset: 0, label: 'Learn', scheduledDate: today, completed: true },
            { stepIndex: 1, dayOffset: 1, label: 'R1', scheduledDate: addDays(today, 1), completed: true, completedAt: new Date().toISOString(), taskId: 'rev_task_rev_topic_topic_pct_step_1' },
            { stepIndex: 2, dayOffset: 3, label: 'R2', scheduledDate: addDays(today, 3), completed: false, taskId: 'rev_task_rev_topic_topic_pct_step_2' },
            { stepIndex: 3, dayOffset: 7, label: 'R3', scheduledDate: addDays(today, 7), completed: false, taskId: 'rev_task_rev_topic_topic_pct_step_3' },
          ],
        },
      ];

      const result = validateAndSanitizeRevisionSchedules(raw, 'usr_phase81');
      assert.equal(result.valid, true, result.error);
      const sanitized = result.items;
      assert.equal(sanitized.length, 1, 'Duplicate schedules for same syllabusTopicId must merge into 1');
      assert.equal(sanitized[0].steps[1].completed, true, 'Completed R1 step must be preserved');
      assert.ok(sanitized[0].steps[1].taskId, 'step.taskId for R1 must be preserved');
      assert.ok(sanitized[0].steps[2].taskId, 'step.taskId for R2 must be preserved');
    });

    it('B3. Deterministic schedule ID rev_topic_<topicId> & step.taskId converge without duplicates on repeated creation', () => {
      const today = getCurrentIST().dateStr;
      const { plan, subject, chapter } = createSampleSyllabus();
      const topic = storageService.addTopicToChapter(plan.id, subject.id, chapter.id, {
        name: 'Profit and Loss',
        status: 'not_started',
        targetDate: today,
      })!;

      const first = storageService.createTopicRevision({
        subject: subject.name,
        topic: topic.name,
        learnedDate: today,
        syllabusTopicId: topic.id,
        syllabusPlanId: plan.id,
      });
      const second = storageService.createTopicRevision({
        subject: subject.name,
        topic: topic.name,
        learnedDate: today,
        syllabusTopicId: topic.id,
        syllabusPlanId: plan.id,
      });

      assert.equal(first.id, `rev_topic_${topic.id}`, 'Schedule ID must be deterministic for syllabus topics');
      assert.equal(second.id, first.id, 'Repeated creation must converge to the same schedule');
      assert.equal(storageService.getRevisionSchedules().length, 1, 'No duplicate revision schedules');
      assert.equal(first.steps[1].taskId, `rev_task_${first.id}_step_1`);
      assert.equal(first.steps[2].taskId, `rev_task_${first.id}_step_2`);
      assert.equal(first.steps[3].taskId, `rev_task_${first.id}_step_3`);

      // Sync revision tasks for R1 date multiple times -> no duplicate task
      const r1Date = first.steps[1].scheduledDate;
      storageService.syncRevisionTasksForDate(r1Date);
      storageService.syncRevisionTasksForDate(r1Date);
      const r1Tasks = storageService
        .getTasks()
        .filter((t) => t.isRevisionTask && t.revisionScheduleId === first.id && t.revisionStepIndex === 1);
      assert.equal(r1Tasks.length, 1, 'Repeated syncRevisionTasksForDate must not duplicate R1 task');
    });

    it('B4. Completing and uncompleting R1 via revision methods updates TASK_COMPLETIONS and preserves original syllabus topic completion', () => {
      const today = getCurrentIST().dateStr;
      const yesterday = addDays(today, -1);
      const { plan, subject, chapter } = createSampleSyllabus();
      const topic = storageService.addTopicToChapter(plan.id, subject.id, chapter.id, {
        name: 'Ratio & Proportion',
        status: 'not_started',
        targetDate: yesterday,
      })!;

      // Mark topic complete -> creates revision schedule; shift R1 (stepIndex 1) so R1 is due today
      storageService.updateTopic(plan.id, subject.id, chapter.id, topic.id, { status: 'completed' });
      const schedules = storageService.getRevisionSchedules();
      assert.equal(schedules.length, 1);
      const schedule = schedules[0];
      schedule.steps[1].scheduledDate = today;
      schedule.nextRevisionDate = today;
      localStorageMock.setItem('habits_app_spaced_revisions', JSON.stringify([schedule]));
      storageService.syncRevisionTasksForDate(today);

      const r1TaskId = `rev_task_${schedule.id}_step_1`;

      // Complete R1 (stepIndex 1)
      storageService.markRevisionStepComplete(schedule.id, 1);
      assert.ok(
        storageService.getTaskCompletions().some((c) => c.taskId === r1TaskId && c.date === today),
        'markRevisionStepComplete must log TaskCompletion'
      );

      // Uncomplete R1 via unmarkRevisionStepComplete
      storageService.unmarkRevisionStepComplete(schedule.id, 1);
      assert.equal(
        storageService.getTaskCompletions().some((c) => c.taskId === r1TaskId),
        false,
        'unmarkRevisionStepComplete must remove stale TaskCompletion'
      );

      // Toggle ON then OFF via toggleTopicRevision
      storageService.toggleTopicRevision(plan.id, topic.id, 1);
      assert.ok(
        storageService.getTaskCompletions().some((c) => c.taskId === r1TaskId && c.date === today),
        'toggleTopicRevision ON must log TaskCompletion'
      );
      storageService.toggleTopicRevision(plan.id, topic.id, 1);
      assert.equal(
        storageService.getTaskCompletions().some((c) => c.taskId === r1TaskId),
        false,
        'toggleTopicRevision OFF must remove stale TaskCompletion'
      );

      // Verify original syllabus topic remains completed throughout
      const updatedTopic = storageService.findSyllabusTopicContext(topic.id)?.topic;
      assert.equal(
        updatedTopic?.status,
        'completed',
        'Toggling R1 must never overwrite or reset original syllabus topic completion'
      );
    });

    it('B5. Durable offline task/revision outbox survives refresh, blocks stale loadFromServer wipe, replays FIFO, and clears on logout', async () => {
      const today = getCurrentIST().dateStr;
      const calls: Array<{ url: string; method: string; body: any }> = [];

      // Simulate offline mode
      (global as any).navigator.onLine = false;

      storageService.saveTask({
        id: 'task_offline_rev',
        userId: 'usr_phase81',
        title: 'Offline Revision Task',
        category: 'SSC CGL',
        date: today,
        scheduledDate: today,
        completed: false,
        status: 'pending',
      });
      storageService.setTaskCompletion('task_offline_rev', true, today);
      await flushAsync(20);

      assert.equal(
        storageService.hasPendingTaskMutations(),
        true,
        'Offline task completion must be queued in durable outbox'
      );

      // Reconnect with server still holding stale task (completed: false) until outbox replays
      (global as any).navigator.onLine = true;
      fetchHandler = async (url, init) => {
        const method = init?.method || 'GET';
        const parsedBody = init?.body ? JSON.parse(init.body) : null;
        calls.push({ url, method, body: parsedBody });

        if (url.includes('/api/tasks/') && url.includes('/complete')) {
          return {
            ok: true,
            status: 200,
            clone() { return this; },
            json: async () => ({ success: true }),
          };
        }
        if (url.includes('/api/sync') && method === 'GET') {
          return {
            ok: true,
            status: 200,
            clone() { return this; },
            json: async () => ({
              tasks: [
                {
                  id: 'task_offline_rev',
                  title: 'Offline Revision Task',
                  category: 'SSC CGL',
                  date: today,
                  scheduledDate: today,
                  completed: true,
                  completedAt: new Date().toISOString(),
                  createdAt: new Date().toISOString(),
                },
              ],
              habits: [],
              habitCompletions: [],
              taskCompletions: [{ taskId: 'task_offline_rev', date: today, completed: true }],
              focusSessions: [],
              dailyPriorities: [],
              categories: ['Study'],
              mockTests: [],
              revisionSchedules: [],
              revisionSubjects: [],
            }),
          };
        }
        return {
          ok: true,
          status: 200,
          clone() { return this; },
          json: async () => ({ success: true }),
        };
      };

      await storageService.loadFromServer({ force: true });

      // Outbox mutation must have replayed BEFORE GET /api/sync
      const replayIdx = calls.findIndex((c) => c.url.includes('/api/tasks/task_offline_rev/complete'));
      const syncGetIdx = calls.findIndex((c) => c.url.includes('/api/sync') && c.method === 'GET');
      assert.ok(replayIdx >= 0, 'Queued task mutation must replay on reconnect');
      assert.ok(syncGetIdx > replayIdx, 'Pending task outbox must replay BEFORE GET /api/sync');
      assert.equal(storageService.hasPendingTaskMutations(), false, 'Outbox cleared after replay');

      // Enqueue another offline mutation and verify clearUserData wipes it cleanly
      (global as any).navigator.onLine = false;
      storageService.setTaskCompletion('task_offline_rev', false, today);
      await flushAsync(20);
      assert.equal(storageService.hasPendingTaskMutations(), true);
      storageService.clearUserData();
      assert.equal(storageService.hasPendingTaskMutations(), false, 'clearUserData must purge task outbox');
    });
  });

  // =========================================================================
  // SECTION C — IST TIMEZONES, FOCUS TIMER & BIDIRECTIONAL SYLLABUS SYNC
  // =========================================================================
  describe('Section C — IST Timezone, Focus Timer & Bidirectional Syllabus Sync', () => {
    it('C1. Midnight IST window (00:00–05:29 IST) maps to the IST date, not previous UTC date', () => {
      // 2026-12-05T19:00:00.000Z === 2026-12-06 00:30:00 IST
      const utcMidnightWindow = '2026-12-05T19:00:00.000Z';
      assert.equal(
        getISTDateKeyFromTimestamp(utcMidnightWindow),
        '2026-12-06',
        '00:30 IST must resolve to 2026-12-06, never UTC 2026-12-05'
      );

      // 2026-12-05T23:55:00.000Z === 2026-12-06 05:25:00 IST
      assert.equal(getISTDateKeyFromTimestamp('2026-12-05T23:55:00.000Z'), '2026-12-06');

      // 2026-12-05T18:20:00.000Z === 2026-12-05 23:50:00 IST
      assert.equal(getISTDateKeyFromTimestamp('2026-12-05T18:20:00.000Z'), '2026-12-05');
    });

    it('C2. useFocusTimer natural completion (tick) preserves syllabusTopicId/syllabusSubject and resolves syl_task_<topicId>', () => {
      const hookSrc = fs.readFileSync(
        path.resolve(process.cwd(), 'src/hooks/useFocusTimer.ts'),
        'utf-8'
      );
      const tickBlockStart = hookSrc.indexOf('const tick = useCallback');
      const completeBlockStart = hookSrc.indexOf('const complete = useCallback');
      assert.ok(tickBlockStart > 0 && completeBlockStart > tickBlockStart);

      const tickBlock = hookSrc.slice(tickBlockStart, completeBlockStart);
      assert.ok(
        tickBlock.includes('syllabusTopicId: curr.syllabusTopicId'),
        'useFocusTimer tick() must preserve syllabusTopicId on completedRecord'
      );
      assert.ok(
        tickBlock.includes('syllabusSubject: curr.syllabusSubject'),
        'useFocusTimer tick() must preserve syllabusSubject on completedRecord'
      );
      assert.ok(
        tickBlock.includes('`syl_task_${curr.syllabusTopicId}`'),
        'useFocusTimer tick() must resolve virtual syl_task_<topicId> for linked completion'
      );
    });

    it('C3. completeLinkedItemWithVerification handles virtual syl_task_<topicId> cleanly without duplicate tasks', async () => {
      const today = getCurrentIST().dateStr;
      const { plan, subject, chapter } = createSampleSyllabus();
      const topic = storageService.addTopicToChapter(plan.id, subject.id, chapter.id, {
        name: 'Geometry Circles',
        status: 'in_progress',
        targetDate: today,
      })!;

      const res = await storageService.completeLinkedItemWithVerification(`syl_task_${topic.id}`, false, today);
      assert.equal(res.ok, true);

      const updatedTopic = storageService.findSyllabusTopicContext(topic.id)?.topic;
      assert.equal(updatedTopic?.status, 'completed', 'Syllabus topic must be marked completed');

      const linkedTasks = storageService
        .getTasks()
        .filter((t) => t.syllabusTopicId === topic.id && !t.isRevisionTask);
      assert.equal(linkedTasks.length, 1, 'Exactly one materialized study task for syllabus topic (no duplicates)');
      assert.equal(linkedTasks[0].completed, true);

      const dayTasks = storageService
        .getDayItems(today)
        .filter((t) => t.syllabusTopicId === topic.id);
      assert.equal(dayTasks.length, 1, 'getDayItems must render syllabus topic only once');
      assert.equal(dayTasks[0].completed, true);
    });

    it('C4. Bidirectional Syllabus <-> Today Task sync: reopening topic resets linked task, manual tasks stay independent', () => {
      const today = getCurrentIST().dateStr;
      const { plan, subject, chapter } = createSampleSyllabus();
      const topic = storageService.addTopicToChapter(plan.id, subject.id, chapter.id, {
        name: 'Trigonometry Identities',
        status: 'not_started',
        targetDate: today,
      })!;

      // Create an independent manual task on today
      storageService.saveTask({
        id: 'manual_task_indep',
        userId: 'usr_phase81',
        title: 'Buy notebook',
        category: 'Personal',
        date: today,
        scheduledDate: today,
        completed: false,
        status: 'pending',
      });

      // Complete from Today's Tasks virtual ID -> syncs Syllabus topic
      storageService.setTaskCompletion(`syl_task_${topic.id}`, true, today);
      assert.equal(storageService.findSyllabusTopicContext(topic.id)?.topic.status, 'completed');

      // Reopen topic from Syllabus Dashboard -> linked Today's Task resets to pending & TaskCompletion removed
      storageService.updateTopic(plan.id, subject.id, chapter.id, topic.id, { status: 'in_progress' });
      const linkedTask = storageService.getTasks().find((t) => t.syllabusTopicId === topic.id)!;
      assert.equal(linkedTask.completed, false, 'Reopening topic must reset linked Today task to pending');
      assert.equal(
        storageService.getTaskCompletions().some((c) => c.taskId === linkedTask.id),
        false,
        'Reopening topic must remove stale TaskCompletion'
      );

      // Day items also show pending
      const dayTopicTask = storageService
        .getDayItems(today)
        .find((t) => t.syllabusTopicId === topic.id)!;
      assert.equal(dayTopicTask.completed, false);

      // Manual task remains untouched
      const manualTask = storageService.getTasks().find((t) => t.id === 'manual_task_indep')!;
      assert.equal(manualTask.completed, false);
      assert.equal(manualTask.syllabusTopicId, undefined);
    });
  });

  // =========================================================================
  // SECTION D — GLOBAL STREAK, MILESTONES & RENDER PURITY
  // =========================================================================
  describe('Section D — Global Streak, Milestones & Render Purity', () => {
    it('D1. Completing a Syllabus topic registers qualifying activity and unlocks 7-day milestone once with no duplicates', () => {
      const today = getCurrentIST().dateStr;
      // Seed 6 consecutive prior days of qualifying habit completions (D-6 .. D-1)
      storageService.saveHabit({
        id: 'h_streak_seed',
        userId: 'usr_phase81',
        name: 'Daily Study',
        category: 'Study',
        frequency: 'daily',
        active: true,
        startDate: addDays(today, -15),
      });
      const completions = [];
      for (let offset = 6; offset >= 1; offset--) {
        completions.push({ habitId: 'h_streak_seed', date: addDays(today, -offset), completed: true });
      }
      localStorageMock.setItem('habits_app_habit_completions', JSON.stringify(completions));

      const prevStreak = storageService.calculateStats(today).currentStreak;
      assert.equal(prevStreak, 6, 'Pre-completion streak should be 6 days');

      const { plan, subject, chapter } = createSampleSyllabus();
      const topic = storageService.addTopicToChapter(plan.id, subject.id, chapter.id, {
        name: 'Modern Indian History',
        status: 'in_progress',
        targetDate: today,
      })!;

      // Complete Syllabus topic -> qualifies today for global streak (becomes 7)
      storageService.updateTopic(plan.id, subject.id, chapter.id, topic.id, { status: 'completed' });
      const newStreak = storageService.calculateStats(today).currentStreak;
      assert.equal(newStreak, 7, 'Syllabus topic completion must register qualifying activity for global streak');

      const unlocked = storageService.evaluateAndPersistGlobalStreakMilestone(prevStreak, newStreak);
      assert.equal(unlocked?.targetDays, 7, '7-day global milestone must unlock cleanly');

      // Re-evaluating again must NOT duplicate or re-trigger 7-day milestone
      const secondEval = storageService.evaluateAndPersistGlobalStreakMilestone(6, 7);
      assert.equal(secondEval, null, 'Already unlocked 7-day milestone must not re-trigger');

      const state = storageService.getStreakProtectionState();
      const sevenDayEntries = (state.unlockedMilestones || []).filter((m) => m.targetDays === 7);
      assert.equal(sevenDayEntries.length, 1, 'No duplicate milestone entries');
    });

    it('D2. Server & client monotonic milestone merging preserves earliest unlockedAt and prevents stale client overwrite', async () => {
      const earlier = '2026-11-20T10:00:00.000Z';
      const later = '2026-12-01T10:00:00.000Z';

      const m7Earlier = {
        id: 'streak_7' as const,
        targetDays: 7 as const,
        title: 'Week Warrior',
        badgeName: 'Week Warrior',
        unlockedAt: earlier,
        streakAtUnlock: 7,
      };
      const m7Later = {
        id: 'streak_7' as const,
        targetDays: 7 as const,
        title: 'Week Warrior',
        badgeName: 'Week Warrior',
        unlockedAt: later,
        streakAtUnlock: 7,
      };
      const m15Later = {
        id: 'streak_15' as const,
        targetDays: 15 as const,
        title: 'Consistency Champion',
        badgeName: 'Consistency Champion',
        unlockedAt: later,
        streakAtUnlock: 15,
      };

      const mergedMilestones = mergeUnlockedMilestones(
        [m7Earlier],
        [m7Later, m15Later]
      );
      assert.deepEqual(
        mergedMilestones.map((m) => ({ targetDays: m.targetDays, unlockedAt: m.unlockedAt })),
        [
          { targetDays: 7, unlockedAt: earlier },
          { targetDays: 15, unlockedAt: later },
        ]
      );

      // Stale client sends empty unlockedMilestones -> server preserves existing 7 & 15 day milestones + freezes
      const serverState = {
        availableFreezes: 2,
        maxFreezes: 2,
        activeFreezeDate: null,
        frozenDates: ['2026-11-25'],
        lastFreezeUsedAt: null,
        lastRecoveryAt: null,
        recoveryCooldownDays: 14,
        recoveredDates: [],
        recoveredHistory: [],
        lastMilestoneAwardedStreak: 14,
        unlockedMilestones: [m7Earlier, m15Later],
      };
      const staleClientState = {
        availableFreezes: 1,
        maxFreezes: 2,
        activeFreezeDate: null,
        frozenDates: [],
        lastFreezeUsedAt: null,
        lastRecoveryAt: null,
        recoveryCooldownDays: 14,
        recoveredDates: [],
        recoveredHistory: [],
        lastMilestoneAwardedStreak: 7,
        unlockedMilestones: [],
      };
      const mergedSp = mergeStreakProtectionState(serverState, staleClientState);
      assert.equal(mergedSp.unlockedMilestones.length, 2, 'Stale client must not erase server milestones');
      assert.equal(mergedSp.unlockedMilestones[0].unlockedAt, earlier);
      assert.deepEqual(mergedSp.frozenDates, ['2026-11-25'], 'Existing freeze dates must be preserved');
      assert.equal(mergedSp.lastMilestoneAwardedStreak, 14);
    });

    it('D3. calculateStats() is pure during render (zero localStorage.setItem side effects) and dev celebration hook is gated', () => {
      const today = getCurrentIST().dateStr;
      // Seed a 13-day streak with existing freezes
      storageService.saveHabit({
        id: 'h_pure_13',
        userId: 'usr_phase81',
        name: 'Pure Streak Habit',
        category: 'Study',
        frequency: 'daily',
        active: true,
        startDate: addDays(today, -20),
      });
      const completions = [];
      for (let offset = 12; offset >= 0; offset--) {
        completions.push({ habitId: 'h_pure_13', date: addDays(today, -offset), completed: true });
      }
      localStorageMock.setItem('habits_app_habit_completions', JSON.stringify(completions));
      localStorageMock.setItem(
        'habits_app_streak_protection',
        JSON.stringify({
          freezesAvailable: 1,
          frozenDates: [],
          recoveredDates: [],
          lastMilestoneAwardedStreak: 7,
          unlockedMilestones: [{ targetDays: 7, unlockedAt: `${addDays(today, -6)}T12:00:00.000Z` }],
        })
      );

      const writesDuringRender: string[] = [];
      localStorageSetItemSpy = (key) => writesDuringRender.push(key);
      const stats = storageService.calculateStats(today);
      localStorageSetItemSpy = null;

      assert.equal(stats.currentStreak, 13, 'Existing 13-day streak preserved accurately');
      assert.equal(
        writesDuringRender.length,
        0,
        `calculateStats() must not write to localStorage during render (wrote: ${writesDuringRender.join(', ')})`
      );

      // Verify window.triggerHabitTargetCelebration is gated behind import.meta.env.DEV
      const appSrc = fs.readFileSync(path.resolve(process.cwd(), 'src/App.tsx'), 'utf-8');
      const idx = appSrc.indexOf('triggerHabitTargetCelebration');
      assert.ok(idx > 0);
      const contextWindow = appSrc.slice(Math.max(0, idx - 300), idx + 150);
      assert.ok(
        contextWindow.includes('import.meta.env.DEV'),
        'window.triggerHabitTargetCelebration must be gated behind import.meta.env.DEV'
      );
    });
  });

  // =========================================================================
  // SECTION E — SECURITY, USER ISOLATION, CSRF & PREVIEW COOKIE HARDENING
  // =========================================================================
  describe('Section E — Security, Host Validation & Production Cookie Hardening', () => {
    it('E1. server.ts and vite.config.ts do not contain broad .run.app wildcard in allowedHosts', () => {
      const serverSrc = fs.readFileSync(path.resolve(process.cwd(), 'server.ts'), 'utf-8');
      const viteSrc = fs.readFileSync(path.resolve(process.cwd(), 'vite.config.ts'), 'utf-8');

      assert.equal(
        serverSrc.includes("'.run.app'") || serverSrc.includes('".run.app"'),
        false,
        'server.ts must not allow wildcard .run.app'
      );
      assert.equal(
        viteSrc.includes("'.run.app'") || viteSrc.includes('".run.app"'),
        false,
        'vite.config.ts must not allow wildcard .run.app'
      );
    });

    it('E2. getAuthCookieOptions rejects preview SameSite=None in production, under VERCEL=1, and for untrusted hosts, allowing only explicit non-production preview hosts', () => {
      const prevNodeEnv = process.env.NODE_ENV;
      const prevVercel = process.env.VERCEL;
      const prevAppUrl = process.env.APP_URL;
      const prevAllowed = process.env.NG_ALLOWED_HOSTS;

      try {
        process.env.APP_URL = 'https://ais-dev-abc1234567890-123456789012.asia-southeast1.run.app';
        process.env.NG_ALLOWED_HOSTS = 'ais-pre-abc1234567890-123456789012.asia-southeast1.run.app';

        const previewReq: any = {
          secure: true,
          headers: {
            host: 'ais-pre-abc1234567890-123456789012.asia-southeast1.run.app',
            'x-forwarded-proto': 'https',
          },
        };

        // 1. In production -> ALWAYS HttpOnly; Secure; SameSite=Lax (no SameSite=None / Partitioned)
        process.env.NODE_ENV = 'production';
        delete process.env.VERCEL;
        const prodCookieOpts: any = getAuthCookieOptions(true, previewReq);
        assert.equal(prodCookieOpts.httpOnly, true);
        assert.equal(prodCookieOpts.secure, true);
        assert.equal(prodCookieOpts.sameSite, 'lax');
        assert.equal(prodCookieOpts.partitioned, undefined);

        // 2. Under VERCEL=1 -> ALWAYS HttpOnly; Secure; SameSite=Lax (no SameSite=None / Partitioned)
        process.env.NODE_ENV = 'development';
        process.env.VERCEL = '1';
        const vercelCookieOpts: any = getAuthCookieOptions(true, previewReq);
        assert.equal(vercelCookieOpts.httpOnly, true);
        assert.equal(vercelCookieOpts.sameSite, 'lax');
        assert.equal(vercelCookieOpts.partitioned, undefined);

        // 3. Non-production + untrusted arbitrary *.run.app host -> REJECTED for SameSite=None
        delete process.env.VERCEL;
        process.env.NODE_ENV = 'development';
        const spoofedReq: any = {
          secure: true,
          headers: {
            host: 'evil-attacker-service.us-central1.run.app',
            'x-forwarded-proto': 'https',
          },
        };
        const spoofedOpts: any = getAuthCookieOptions(true, spoofedReq);
        assert.equal(spoofedOpts.sameSite, 'lax', 'Untrusted .run.app host must never receive SameSite=None');
        assert.equal(spoofedOpts.partitioned, undefined);

        // 4. Non-production + explicitly trusted preview host over HTTPS -> SameSite=None; Secure; Partitioned
        const trustedOpts: any = getAuthCookieOptions(true, previewReq);
        assert.equal(trustedOpts.httpOnly, true);
        assert.equal(trustedOpts.secure, true);
        assert.equal(trustedOpts.sameSite, 'none');
        assert.equal(trustedOpts.partitioned, true);
      } finally {
        if (prevNodeEnv === undefined) delete process.env.NODE_ENV;
        else process.env.NODE_ENV = prevNodeEnv;
        if (prevVercel === undefined) delete process.env.VERCEL;
        else process.env.VERCEL = prevVercel;
        if (prevAppUrl === undefined) delete process.env.APP_URL;
        else process.env.APP_URL = prevAppUrl;
        if (prevAllowed === undefined) delete process.env.NG_ALLOWED_HOSTS;
        else process.env.NG_ALLOWED_HOSTS = prevAllowed;
      }
    });

    it('E3. server/routes/taskRoutes.ts preserves original task.date/scheduledDate on completion and scopes queries by req.user.userId', () => {
      const taskRoutesSrc = fs.readFileSync(
        path.resolve(process.cwd(), 'server/routes/taskRoutes.ts'),
        'utf-8'
      );

      // Must NOT overwrite task.date or task.scheduledDate to targetDate
      assert.equal(
        taskRoutesSrc.includes('updateFields.date = targetDate'),
        false,
        'handleCompleteTask must not overwrite task.date to targetDate'
      );
      assert.equal(
        taskRoutesSrc.includes('updateFields.scheduledDate = targetDate'),
        false,
        'handleCompleteTask must not overwrite task.scheduledDate to targetDate'
      );
      // Must scope queries by userId
      assert.ok(taskRoutesSrc.includes('.user.userId'));
    });
  });
});
