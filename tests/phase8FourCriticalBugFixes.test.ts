import { describe, it, beforeEach } from 'node:test';
import assert from 'node:assert/strict';
import React from 'react';
import { renderToStaticMarkup } from 'react-dom/server';

// Mock browser globals for Node.js test execution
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

const sessionStorageMock = (() => {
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
  json: async () => ({ success: true }),
});

(global as any).fetch = async (url: string, init?: any) => fetchHandler(String(url), init);

import {
  storageService,
  buildStreakTargetMilestones,
  formatDateKey,
  parseDateKey,
} from '../src/services/storageService';
import {
  getInitialTopicFormState,
  TopicModal,
} from '../src/components/syllabus/SyllabusModals';
import {
  HabitTargetCelebrationModal,
} from '../src/components/HabitTargetCelebrationModal';
import {
  validateAndSanitizeRevisionSchedules,
  validateAndSanitizeStreakProtection,
} from '../server/utils/studySyncValidation';
import { validateTaskCompletionSync } from '../server/utils/dateValidation';
import { getCurrentIST } from '../src/utils/timeUtils';
import { SyllabusTopic, Task } from '../src/types';

function addDays(dateStr: string, offset: number): string {
  const d = parseDateKey(dateStr);
  d.setDate(d.getDate() + offset);
  return formatDateKey(d);
}

function seedAuthenticatedUser(userId = 'usr_phase8') {
  localStorageMock.setItem(
    'habits_app_user',
    JSON.stringify({ id: userId, name: 'Phase 8 Tester', email: 'phase8@example.com' })
  );
  localStorageMock.setItem(
    'habits_app_auth_user',
    JSON.stringify({ userId, name: 'Phase 8 Tester', email: 'phase8@example.com' })
  );
  localStorageMock.setItem('habits_app_auth_hint', '1');
}

async function flushAsync(ms = 25): Promise<void> {
  await new Promise((resolve) => setTimeout(resolve, ms));
}

function createSampleSyllabus(planName = 'SSC CGL 2026') {
  const plan = storageService.saveSyllabusPlan({
    title: planName,
    description: 'Comprehensive exam prep',
    targetExam: 'Competitive Exam',
    examDate: addDays(getCurrentIST().dateStr, 120),
    isDefault: true,
  });
  const subject = storageService.addSubjectToPlan(plan.id, {
    name: 'History',
    color: '#6366f1',
  })!;
  const chapter = storageService.addChapterToSubject(plan.id, subject.id, {
    name: 'Ancient India',
  })!;
  return { plan, subject, chapter };
}

describe('Phase 8 — Four Critical Bug Fixes Regression Suite', () => {
  beforeEach(() => {
    localStorageMock.clear();
    sessionStorageMock.clear();
    (global as any).navigator.onLine = true;
    fetchHandler = async () => ({
      ok: true,
      status: 200,
      json: async () => ({ success: true }),
    });
  });

  // =========================================================================
  // BUG 1 — ADD TOPIC FORM RETAINS PREVIOUS DATA
  // =========================================================================
  describe('Bug 1 — Add Topic Form Reset & Save Confirmation', () => {
    it('getInitialTopicFormState initializes a completely clean form for new topics and populates saved values when editing', () => {
      const fresh = getInitialTopicFormState(null);
      assert.deepEqual(fresh, {
        name: '',
        status: 'not_started',
        difficulty: 'medium',
        notes: '',
        targetDate: '',
        subtopicsText: '',
      });

      const savedTopic: SyllabusTopic = {
        id: 'top_stone_age',
        name: 'STONE AGE',
        status: 'in_progress',
        difficulty: 'hard',
        notes: 'Focus on Paleolithic vs Neolithic sites',
        studyTimeMinutes: 45,
        targetDate: '2026-04-20',
        subtopics: ['Paleolithic', 'Mesolithic', 'Neolithic'],
        revision1: { completed: false },
        revision2: { completed: false },
        revision3: { completed: false },
        createdAt: '2026-04-10T00:00:00.000Z',
        updatedAt: '2026-04-10T00:00:00.000Z',
      };

      const editState = getInitialTopicFormState(savedTopic);
      assert.equal(editState.name, 'STONE AGE');
      assert.equal(editState.status, 'in_progress');
      assert.equal(editState.difficulty, 'hard');
      assert.equal(editState.notes, 'Focus on Paleolithic vs Neolithic sites');
      assert.equal(editState.targetDate, '2026-04-20');
      assert.equal(editState.subtopicsText, 'Paleolithic\nMesolithic\nNeolithic');

      // Reopening for a new topic must return clean defaults again
      const reopenedFresh = getInitialTopicFormState(undefined);
      assert.equal(reopenedFresh.name, '');
      assert.equal(reopenedFresh.notes, '');
      assert.equal(reopenedFresh.targetDate, '');
      assert.equal(reopenedFresh.subtopicsText, '');
    });

    it('TopicModal renders empty inputs for Add Topic and populated values for Edit Topic', () => {
      const addHtml = renderToStaticMarkup(
        React.createElement(TopicModal, {
          isOpen: true,
          onClose: () => {},
          onSave: async () => ({ success: true }),
          chapterName: 'Ancient India',
          editingTopic: null,
        })
      );
      assert.ok(addHtml.includes('Add Topic'), 'Should render Add Topic heading');
      assert.ok(!addHtml.includes('STONE AGE'), 'New topic modal must not leak stale topic text');

      const editingTopic: SyllabusTopic = {
        id: 'top_indus',
        name: 'INDUS VALLEY CIVILIZATION',
        status: 'completed',
        difficulty: 'medium',
        notes: 'Harappa and Mohenjo-daro seals',
        studyTimeMinutes: 60,
        targetDate: '2026-04-22',
        subtopics: ['Harappa', 'Lothal'],
        revision1: { completed: false },
        revision2: { completed: false },
        revision3: { completed: false },
        createdAt: '2026-04-10T00:00:00.000Z',
        updatedAt: '2026-04-10T00:00:00.000Z',
      };

      const editHtml = renderToStaticMarkup(
        React.createElement(TopicModal, {
          isOpen: true,
          onClose: () => {},
          onSave: async () => ({ success: true }),
          chapterName: 'Ancient India',
          editingTopic,
        })
      );
      assert.ok(editHtml.includes('Edit Topic'), 'Should render Edit Topic heading');
      assert.ok(editHtml.includes('INDUS VALLEY CIVILIZATION'), 'Should render saved topic name');
      assert.ok(editHtml.includes('Harappa and Mohenjo-daro seals'), 'Should render saved notes');
      assert.ok(editHtml.includes('2026-04-22'), 'Should render saved target date');
    });

    it('creates multiple topics consecutively without modifying earlier topics and preserves state on failed API save', async () => {
      seedAuthenticatedUser('usr_bug1');
      const { plan, subject, chapter } = createSampleSyllabus();

      // 1. Successful consecutive creations
      fetchHandler = async (_url, init) => {
        const body = init?.body ? JSON.parse(init.body) : {};
        return {
          ok: true,
          status: 201,
          json: async () => ({
            success: true,
            topic: {
              ...body,
              studyTimeMinutes: 0,
              revision1: { completed: false },
              revision2: { completed: false },
              revision3: { completed: false },
              createdAt: new Date().toISOString(),
              updatedAt: new Date().toISOString(),
            },
          }),
        };
      };

      const res1 = await storageService.addTopicToChapterAsync(plan.id, subject.id, chapter.id, {
        name: 'STONE AGE',
        difficulty: 'medium',
        notes: 'Notes 1',
        targetDate: getCurrentIST().dateStr,
      });
      assert.equal(res1.success, true);
      assert.equal(res1.topic?.name, 'STONE AGE');

      const res2 = await storageService.addTopicToChapterAsync(plan.id, subject.id, chapter.id, {
        name: 'VEDIC AGE',
        difficulty: 'hard',
        notes: 'Notes 2',
      });
      assert.equal(res2.success, true);
      assert.equal(res2.topic?.name, 'VEDIC AGE');
      assert.notEqual(res1.topic?.id, res2.topic?.id, 'Each consecutive topic must get a unique ID');

      // 2. Failed API creation must return failure and NOT mutate or delete existing topics
      fetchHandler = async () => ({
        ok: false,
        status: 500,
        json: async () => ({ success: false, error: 'Database temporarily unavailable' }),
      });

      const failedRes = await storageService.addTopicToChapterAsync(plan.id, subject.id, chapter.id, {
        name: 'MAURYAN EMPIRE',
        notes: 'Do not discard this input',
      });
      assert.equal(failedRes.success, false, 'Failed API call must report success: false');
      assert.ok(
        failedRes.error?.includes('Database temporarily unavailable'),
        'Should surface server error message so modal keeps user input'
      );

      const currentPlan = storageService.getSyllabusPlans().find((p) => p.id === plan.id)!;
      const topics = currentPlan.subjects[0].chapters[0].topics;
      assert.equal(topics.length, 2, 'Failed creation must not leave partial/ghost topic or delete existing topics');
      assert.equal(topics[0].name, 'STONE AGE');
      assert.equal(topics[0].notes, 'Notes 1');
      assert.equal(topics[1].name, 'VEDIC AGE');
      assert.equal(topics[1].notes, 'Notes 2');
    });
  });

  // =========================================================================
  // BUG 2 — SYLLABUS TOPICS NOT APPEARING IN TODAY'S TASKS
  // =========================================================================
  describe("Bug 2 — Syllabus Topics in Today's Tasks & Focus Session Sync", () => {
    it("surfaces today's and overdue incomplete syllabus topics in Today's Tasks, excludes future topics, and syncs completion + focus time", () => {
      const todayIST = getCurrentIST().dateStr;
      const yesterdayIST = addDays(todayIST, -1);
      const tomorrowIST = addDays(todayIST, 1);

      const { plan, subject, chapter } = createSampleSyllabus();

      const todayTopic = storageService.addTopicToChapter(plan.id, subject.id, chapter.id, {
        name: 'STONE AGE',
        targetDate: todayIST,
        difficulty: 'medium',
      })!;
      const overdueTopic = storageService.addTopicToChapter(plan.id, subject.id, chapter.id, {
        name: 'INDUS VALLEY',
        targetDate: yesterdayIST,
        difficulty: 'hard',
      })!;
      const futureTopic = storageService.addTopicToChapter(plan.id, subject.id, chapter.id, {
        name: 'GUPTA EMPIRE',
        targetDate: tomorrowIST,
        difficulty: 'easy',
      })!;

      const todayItems = storageService.getDayItems(todayIST);
      const todayTopicItem = todayItems.find((i) => i.syllabusTopicId === todayTopic.id);
      const overdueTopicItem = todayItems.find((i) => i.syllabusTopicId === overdueTopic.id);
      const futureTopicItem = todayItems.find((i) => i.syllabusTopicId === futureTopic.id);

      assert.ok(todayTopicItem, "Today's scheduled syllabus topic MUST appear in Today's Tasks");
      assert.equal(todayTopicItem!.id, `syl_task_${todayTopic.id}`);
      assert.equal(todayTopicItem!.isSyllabusBacked, true);
      assert.equal(todayTopicItem!.isOverdue, false);

      assert.ok(overdueTopicItem, "Overdue incomplete syllabus topic MUST appear in Today's Tasks");
      assert.equal(overdueTopicItem!.isOverdue, true);
      assert.equal(overdueTopicItem!.dueDate, yesterdayIST);

      assert.equal(futureTopicItem, undefined, "Future syllabus topic must NOT appear prematurely in Today's Tasks");

      // Focus session against syl_task_<topicId> logs study minutes to the exact syllabus topic
      const nowIso = new Date().toISOString();
      storageService.saveFocusSession({
        id: 'fs_phase8_1',
        taskId: todayTopicItem!.id,
        taskTitle: todayTopicItem!.title,
        syllabusTopicId: todayTopic.id,
        mode: '25/5',
        targetFocusMinutes: 25,
        actualSecondsSpent: 25 * 60,
        date: todayIST,
        startedAt: nowIso,
        completedAt: nowIso,
        wasCompletedNaturally: true,
        userId: 'usr_default',
      });
      const afterFocus = storageService.findSyllabusTopicContext(todayTopic.id)!;
      assert.equal(afterFocus.topic.studyTimeMinutes, 25, 'Focus session must log duration to linked syllabus topic');

      // Completing the syllabus task updates SyllabusTopic.status and does NOT duplicate topic records
      const completed = storageService.toggleTaskCompletion(todayTopicItem!.id, todayIST);
      assert.equal(completed?.completed, true);

      const updatedPlan = storageService.getSyllabusPlans().find((p) => p.id === plan.id)!;
      const allTopics = updatedPlan.subjects[0].chapters[0].topics;
      assert.equal(allTopics.length, 3, 'Completing syllabus task must NOT create duplicate syllabus topics');
      assert.equal(
        allTopics.find((t) => t.id === todayTopic.id)?.status,
        'completed',
        'Completing syllabus task in Today must mark SyllabusTopic completed'
      );

      // Global streak should count the syllabus task completion for today
      const stats = storageService.calculateStats(todayIST);
      assert.ok(stats.currentStreak >= 1, 'Completed syllabus task in Today must count toward global streak');

      // Rescheduling the overdue topic to tomorrow removes it from Today's Tasks
      storageService.updateTopic(plan.id, subject.id, chapter.id, overdueTopic.id, {
        targetDate: tomorrowIST,
      });
      const afterReschedule = storageService.getDayItems(todayIST);
      assert.equal(
        afterReschedule.find((i) => i.syllabusTopicId === overdueTopic.id),
        undefined,
        'Rescheduled overdue topic should no longer appear in Today'
      );
    });

    it('deduplicates when both syllabus targetDate and manual non-revision task exist for the same topic on today', () => {
      const todayIST = getCurrentIST().dateStr;
      const { plan, subject, chapter } = createSampleSyllabus();
      const topic = storageService.addTopicToChapter(plan.id, subject.id, chapter.id, {
        name: 'MAURYAN EMPIRE',
        targetDate: todayIST,
      })!;

      const manualTask = storageService.saveTask({
        userId: 'usr_default',
        title: 'Study: MAURYAN EMPIRE',
        category: 'Study',
        date: todayIST,
        completed: false,
        isStudySession: true,
        studySubject: subject.name,
        studyTopic: topic.name,
        syllabusTopicId: topic.id,
        syllabusPlanId: plan.id,
      });

      const items = storageService.getDayItems(todayIST).filter((i) => i.syllabusTopicId === topic.id);
      assert.equal(items.length, 1, 'Must deduplicate scheduled syllabus topic when manual task exists');
      assert.equal(items[0].id, manualTask.id);

      // Completing manual linked task must also mark the syllabus topic completed
      storageService.toggleTaskCompletion(manualTask.id, todayIST);
      const ctx = storageService.findSyllabusTopicContext(topic.id)!;
      assert.equal(ctx.topic.status, 'completed');
    });
  });

  // =========================================================================
  // BUG 3 — R1/R2/R3 REVISION TASKS DISAPPEAR AFTER REFRESH
  // =========================================================================
  describe('Bug 3 — Persistent R1/R2/R3 Revision Tasks & Strict Sync Compatibility', () => {
    it('persists R1/R2/R3 revision tasks across refresh/loadFromServer, shows overdue revisions, prevents duplicates, and keeps original topic completed', async () => {
      seedAuthenticatedUser('usr_bug3');
      const todayIST = getCurrentIST().dateStr;
      const yesterdayIST = addDays(todayIST, -1);

      const serverTasks = new Map<string, Task>();
      let serverRevisionSchedules: any[] = [];
      let serverSyllabusPlans: any[] = [];

      let lastSyncStatus = 200;

      fetchHandler = async (url, init) => {
        const method = (init?.method || 'GET').toUpperCase();
        const body = init?.body ? JSON.parse(init.body) : null;

        if (url === '/api/tasks' && method === 'POST') {
          serverTasks.set(body.id, { ...body });
          return { ok: true, status: 201, json: async () => ({ success: true, data: body }) };
        }
        if (url.startsWith('/api/tasks/') && url.endsWith('/complete') && method === 'PATCH') {
          const id = decodeURIComponent(url.slice('/api/tasks/'.length, -'/complete'.length));
          const existing = serverTasks.get(id);
          if (existing) {
            existing.completed = body.completed;
            existing.completedAt = body.completed ? (body.completedAt || new Date().toISOString()) : null;
            serverTasks.set(id, existing);
          }
          return { ok: true, status: 200, json: async () => ({ success: true, data: existing }) };
        }
        if (url === '/api/sync' && method === 'POST') {
          // Enforce real production strict date-lock validator!
          const valid = validateTaskCompletionSync(
            body.tasks,
            Array.from(serverTasks.values()),
            todayIST
          );
          if (!valid) {
            lastSyncStatus = 400;
            return {
              ok: false,
              status: 400,
              json: async () => ({ success: false, error: 'Task completion date lock violation' }),
            };
          }
          lastSyncStatus = 200;
          if (Array.isArray(body.tasks)) {
            serverTasks.clear();
            for (const t of body.tasks) serverTasks.set(t.id, { ...t });
          }
          if (Array.isArray(body.revisionSchedules)) {
            const check = validateAndSanitizeRevisionSchedules(body.revisionSchedules, 'usr_bug3');
            assert.equal(check.valid, true, 'Revision schedules must pass server sanitization');
            serverRevisionSchedules = check.items;
          }
          return { ok: true, status: 200, json: async () => ({ success: true }) };
        }
        if (url === '/api/sync' && method === 'GET') {
          return {
            ok: true,
            status: 200,
            json: async () => ({
              success: true,
              habits: [],
              habitCompletions: [],
              tasks: Array.from(serverTasks.values()),
              taskCompletions: [],
              studySessions: [],
              focusSessions: [],
              revisionSchedules: serverRevisionSchedules,
            }),
          };
        }
        if (url.startsWith('/api/syllabus') && method === 'GET') {
          return { ok: true, status: 200, json: async () => ({ success: true, plans: serverSyllabusPlans }) };
        }
        if (url.startsWith('/api/syllabus/') && url.includes('/topics/') && method === 'PUT') {
          const topicId = url.split('/topics/')[1];
          for (const p of serverSyllabusPlans) {
            for (const s of p.subjects || []) {
              for (const c of s.chapters || []) {
                for (const t of c.topics || []) {
                  if (t.id === topicId && body) {
                    Object.assign(t, body);
                  }
                }
              }
            }
          }
          return { ok: true, status: 200, json: async () => ({ success: true }) };
        }
        return { ok: true, status: 200, json: async () => ({ success: true }) };
      };

      const { plan, subject, chapter } = createSampleSyllabus();
      const topic = storageService.addTopicToChapter(plan.id, subject.id, chapter.id, {
        name: 'STONE AGE',
        status: 'completed',
      })!;

      // Create/find revision schedule where stepIndex 1 (R1) is overdue (yesterday) and stepIndex 2 (R2) is today
      const schedule = storageService.createTopicRevision({
        subject: subject.name,
        topic: topic.name,
        learnedDate: addDays(todayIST, -4),
        syllabusTopicId: topic.id,
        syllabusPlanId: plan.id,
      });
      storageService.adjustRevisionSchedule(schedule.id, {
        rescheduleStep: { stepIndex: 1, newDate: yesterdayIST },
      });
      storageService.adjustRevisionSchedule(schedule.id, {
        rescheduleStep: { stepIndex: 2, newDate: todayIST },
      });

      // Persist snapshot to mock server
      serverSyllabusPlans = JSON.parse(JSON.stringify(storageService.getSyllabusPlans()));
      storageService.syncWithServer(true);
      await flushAsync();
      assert.equal(lastSyncStatus, 200);

      // Verify server received the revision tasks with all metadata intact
      const persistedRevTasks = Array.from(serverTasks.values()).filter((t) => t.isRevisionTask);
      assert.ok(persistedRevTasks.length >= 2, 'R1 (overdue) and R2 (today) revision tasks must persist to server');
      for (const rt of persistedRevTasks) {
        assert.equal(rt.revisionScheduleId, schedule.id);
        assert.equal(rt.syllabusTopicId, topic.id);
        assert.equal(rt.syllabusPlanId, plan.id);
        assert.equal(rt.isRevisionTask, true);
      }

      // Repeated sync calls must NEVER duplicate schedules or revision tasks
      storageService.syncRevisionTasksForDate(todayIST, { persist: false });
      storageService.syncRevisionTasksForDate(todayIST, { persist: false });
      const tasksBeforeRefresh = storageService.getTasksByDate(todayIST).filter((t) => t.isRevisionTask);
      assert.equal(tasksBeforeRefresh.length, 2, 'Repeated sync must not duplicate R1/R2 tasks');

      // Simulate full page refresh / incognito login: wipe localStorage completely & hydrate from server
      localStorageMock.clear();
      seedAuthenticatedUser('usr_bug3');
      const hydrated = await storageService.loadFromServer();
      await storageService.syncSyllabusFromServer({ force: true });
      assert.equal(hydrated, true);

      const afterRefreshItems = storageService.getDayItems(todayIST).filter((i) => i.isRevisionTask);
      assert.equal(
        afterRefreshItems.length,
        2,
        'Pending due & overdue R1/R2 revision tasks MUST survive refresh/loadFromServer'
      );
      const r1Item = afterRefreshItems.find((i) => i.revisionStepIndex === 1)!;
      assert.ok(r1Item, 'R1 (stepIndex 1) must be present');
      assert.equal(r1Item.isOverdue, true, 'Overdue R1 revision must be flagged overdue');
      assert.equal(r1Item.dueDate, yesterdayIST);

      // Complete overdue R1 revision task -> must pass strict validateTaskCompletionSync AND keep original topic completed!
      storageService.toggleTaskCompletion(r1Item.id, todayIST);
      storageService.syncWithServer(true);
      await flushAsync();
      assert.equal(lastSyncStatus, 200, 'Completing overdue revision task must pass strict server date-lock sync (HTTP 200)');

      const topicAfterR1 = storageService.findSyllabusTopicContext(topic.id)!;
      assert.equal(
        topicAfterR1.topic.status,
        'completed',
        'Completing a revision task must NEVER mark the original syllabus topic incomplete'
      );
      assert.equal(topicAfterR1.topic.revision1?.completed, true, 'R1 status must sync back to syllabus topic');

      // Simulate a SECOND refresh: completed R1 must NEVER be recreated as pending
      serverSyllabusPlans = storageService.getSyllabusPlans();
      localStorageMock.clear();
      seedAuthenticatedUser('usr_bug3');
      await storageService.loadFromServer();

      const afterSecondRefresh = storageService.getDayItems(todayIST).filter((i) => i.isRevisionTask);
      const r1AfterRefresh = afterSecondRefresh.find((i) => i.revisionStepIndex === 1);
      assert.ok(r1AfterRefresh, 'R1 completed today remains visible as completed for today');
      assert.equal(r1AfterRefresh!.completed, true, 'Completed R1 must NEVER revert to pending after refresh');
      const r2AfterRefresh = afterSecondRefresh.find((i) => i.revisionStepIndex === 2);
      assert.equal(r2AfterRefresh?.completed, false, 'Uncompleted R2 remains pending after refresh');
    });

    it('validateAndSanitizeRevisionSchedules preserves step.taskId and rejects malformed schedules', () => {
      const check = validateAndSanitizeRevisionSchedules(
        [
          {
            id: 'rev_stone_age',
            subject: 'History',
            topic: 'STONE AGE',
            learnedDate: '2026-04-10',
            syllabusTopicId: 'top_stone_age',
            syllabusPlanId: 'syl_1',
            steps: [
              {
                stepIndex: 1,
                dayOffset: 1,
                label: 'Day 1',
                scheduledDate: '2026-04-11',
                completed: false,
                taskId: 'rev_task_rev_stone_age_step_1',
              },
            ],
            createdAt: '2026-04-10T00:00:00.000Z',
          },
        ],
        'usr_bug3'
      );
      assert.equal(check.valid, true);
      assert.equal(check.items[0].steps[0].taskId, 'rev_task_rev_stone_age_step_1');

      const bad = validateAndSanitizeRevisionSchedules([{ id: 'bad_only' }], 'usr_bug3');
      assert.equal(bad.valid, false);
    });
  });

  // =========================================================================
  // BUG 4 — REPLACE HABIT-SPECIFIC MILESTONES WITH GLOBAL STREAK MILESTONES
  // =========================================================================
  describe('Bug 4 — Global Streak Milestones (7 / 15 / 30 Days) & Persistence', () => {
    it('unlocks Week Warrior (7), Consistency Champion (15), and Monthly Legend (30) across tasks/habits/syllabus, persists without duplicates, and preserves freezes & per-habit stats', async () => {
      seedAuthenticatedUser('usr_bug4');
      const todayIST = getCurrentIST().dateStr;

      let serverStreakProtection: any = null;
      fetchHandler = async (url, init) => {
        const method = (init?.method || 'GET').toUpperCase();
        const body = init?.body ? JSON.parse(init.body) : null;
        if (url === '/api/sync' && method === 'POST') {
          if (body.streakProtection) {
            const check = validateAndSanitizeStreakProtection(body.streakProtection);
            assert.equal(check.valid, true, 'Streak protection with unlockedMilestones must pass server validation');
            serverStreakProtection = check.state;
          }
          return { ok: true, status: 200, json: async () => ({ success: true }) };
        }
        if (url === '/api/sync' && method === 'GET') {
          return {
            ok: true,
            status: 200,
            json: async () => ({
              success: true,
              habits: [],
              habitCompletions: [],
              tasks: [],
              taskCompletions: [],
              streakProtection: serverStreakProtection,
            }),
          };
        }
        if (url.startsWith('/api/syllabus') && method === 'GET') {
          return { ok: true, status: 200, json: async () => ({ success: true, plans: [] }) };
        }
        return { ok: true, status: 200, json: async () => ({ success: true }) };
      };

      // Seed 6 consecutive days of normal non-habit task completions (NO Meditation habit at all)
      const tasks: Task[] = [];
      const taskCompletions: any[] = [];
      for (let i = 6; i >= 1; i--) {
        const d = addDays(todayIST, -i);
        const id = `tsk_streak_${i}`;
        const historicalIso = `${d}T08:00:00.000Z`;
        tasks.push({
          id,
          userId: 'usr_bug4',
          title: `Daily Study Block ${i}`,
          category: 'Study',
          date: d,
          completed: true,
          createdAt: historicalIso,
          updatedAt: historicalIso,
        });
        taskCompletions.push({
          id: `tc_${id}_${d}`,
          taskId: id,
          userId: 'usr_bug4',
          date: d,
          completed: true,
        });
      }
      localStorageMock.setItem('habits_app_tasks', JSON.stringify(tasks));
      localStorageMock.setItem('habits_app_task_completions', JSON.stringify(taskCompletions));

      // Opening the app / reading stats MUST NOT unlock any milestone
      const beforeStats = storageService.calculateStats(todayIST);
      assert.equal(beforeStats.currentStreak, 6);
      assert.equal(storageService.getStreakProtectionState().unlockedMilestones?.length || 0, 0);

      // No-op check (prev === new) must NOT unlock
      assert.equal(storageService.evaluateAndPersistGlobalStreakMilestone(7, 7), null);

      // Complete today's task (transition 6 -> 7)
      const todayTask = storageService.saveTask({
        userId: 'usr_bug4',
        title: 'Day 7 Syllabus Revision',
        category: 'Study',
        date: todayIST,
        completed: false,
      });
      storageService.toggleTaskCompletion(todayTask.id, todayIST);
      const afterStats = storageService.calculateStats(todayIST);
      assert.equal(afterStats.currentStreak, 7);

      const m7 = storageService.evaluateAndPersistGlobalStreakMilestone(
        beforeStats.currentStreak,
        afterStats.currentStreak
      );
      assert.ok(m7, 'Transition 6 -> 7 must unlock Week Warrior');
      assert.equal(m7!.id, 'streak_7');
      assert.equal(m7!.targetDays, 7);
      assert.equal(m7!.title, 'Week Warrior');

      // Duplicate award prevention even if called again on a 6 -> 7 transition
      const dup7 = storageService.evaluateAndPersistGlobalStreakMilestone(6, 7);
      assert.equal(dup7, null, 'Already-unlocked 7-day milestone must NEVER award again');

      // 14 -> 15 unlocks Consistency Champion; 29 -> 30 unlocks Monthly Legend
      const m15 = storageService.evaluateAndPersistGlobalStreakMilestone(14, 15);
      assert.equal(m15?.id, 'streak_15');
      assert.equal(m15?.title, 'Consistency Champion');

      const m30 = storageService.evaluateAndPersistGlobalStreakMilestone(29, 30);
      assert.equal(m30?.id, 'streak_30');
      assert.equal(m30?.title, 'Monthly Legend');

      // Sync to mock server, wipe localStorage, hydrate (simulating refresh / second browser)
      storageService.syncWithServer(true);
      await flushAsync();
      assert.ok(serverStreakProtection, 'Streak protection must sync to server');
      assert.equal(serverStreakProtection.unlockedMilestones.length, 3);
      assert.equal(
        serverStreakProtection.availableFreezes,
        2,
        'Existing 7-day streak freeze reward mechanism (1 -> 2 freezes, max 2) must remain preserved'
      );

      localStorageMock.clear();
      seedAuthenticatedUser('usr_bug4');
      await storageService.loadFromServer();

      const hydratedState = storageService.getStreakProtectionState();
      assert.equal(hydratedState.unlockedMilestones?.length, 3, 'Unlocked milestones must persist across refresh/browsers');
      assert.equal(
        storageService.evaluateAndPersistGlobalStreakMilestone(6, 7),
        null,
        'Persisted 7-day milestone must remain locked against duplicate awards after refresh'
      );

      // buildStreakTargetMilestones returns exact global milestone names
      const milestones = buildStreakTargetMilestones(13, 13, hydratedState.unlockedMilestones);
      assert.deepEqual(
        milestones.map((m) => ({ days: m.targetDays, name: m.badgeName })),
        [
          { days: 7, name: 'Week Warrior' },
          { days: 15, name: 'Consistency Champion' },
          { days: 30, name: 'Monthly Legend' },
        ]
      );

      // Modal renders Global Streak Milestone without any individual habit name
      const html = renderToStaticMarkup(
        React.createElement(HabitTargetCelebrationModal, {
          celebration: {
            habitId: 'global_streak_15',
            habitName: 'Meditation',
            targetDays: 15,
            streakCount: 15,
          },
          isOpen: true,
          onClose: () => {},
        })
      );
      assert.ok(html.includes('Consistency Champion Unlocked!'));
      assert.ok(html.includes('Global Streak Milestone'));
      assert.ok(!html.includes('Meditation'));
      assert.ok(!html.includes('7-Day Foundation Reached!'));

      // Per-habit streak analytics remain intact
      const habit = storageService.saveHabit({
        userId: 'usr_bug4',
        name: 'Reading',
        category: 'Study',
        frequency: 'daily',
        startDate: addDays(todayIST, -10),
        active: true,
      });
      storageService.toggleHabitCompletion(habit.id, todayIST);
      const habitStats = storageService.getHabitStreak(habit.id, todayIST);
      assert.equal(habitStats.currentStreak, 1, 'Individual habit streak analytics must remain intact');
    });

    it('validateAndSanitizeStreakProtection deduplicates unlockedMilestones and normalizes canonical titles', () => {
      const check = validateAndSanitizeStreakProtection({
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
        unlockedMilestones: [
          {
            id: 'streak_7',
            targetDays: 7,
            title: 'tampered',
            badgeName: 'tampered',
            unlockedAt: '2026-04-15T10:00:00.000Z',
            streakAtUnlock: 7,
          },
          {
            id: 'streak_7',
            targetDays: 7,
            title: 'duplicate',
            badgeName: 'duplicate',
            unlockedAt: '2026-04-16T10:00:00.000Z',
            streakAtUnlock: 8,
          },
          {
            id: 'streak_15',
            targetDays: 15,
            title: 'Consistency Champion',
            badgeName: 'Consistency Champion',
            unlockedAt: '2026-04-23T10:00:00.000Z',
            streakAtUnlock: 15,
          },
        ],
      });

      assert.equal(check.valid, true);
      assert.equal(check.state!.unlockedMilestones!.length, 2, 'Duplicate targetDays must be deduplicated');
      assert.equal(check.state!.unlockedMilestones![0].title, 'Week Warrior');
      assert.equal(check.state!.unlockedMilestones![1].title, 'Consistency Champion');
    });
  });
});
