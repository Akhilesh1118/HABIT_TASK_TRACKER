import test from 'node:test';
import assert from 'node:assert/strict';

// Mock localStorage and window in Node.js test runner environment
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

import { storageService } from '../src/services/storageService.ts';
import {
  calculateSyllabusStats,
  createDefaultSyllabusPlan,
  getTopicsRequiringRevision,
  getTodayPlannedTopics,
} from '../src/utils/syllabusUtils.ts';
import { SyllabusPlan } from '../src/types.ts';

test('syllabus utility: calculateSyllabusStats calculates real data metrics correctly', () => {
  const plan = createDefaultSyllabusPlan('test_user_stats');

  const stats = calculateSyllabusStats(plan);
  assert.equal(stats.totalSubjects, 4);
  assert.ok(stats.totalChapters >= 4);
  assert.ok(stats.totalTopics >= 10);
  assert.equal(typeof stats.completionPercentage, 'number');
  assert.ok(stats.completionPercentage >= 0 && stats.completionPercentage <= 100);

  // Check subject-wise stats calculation
  assert.equal(stats.subjectStats.length, 4);
  for (const s of stats.subjectStats) {
    assert.ok(s.subjectName);
    assert.ok(s.totalTopics > 0);
    assert.equal(typeof s.percentage, 'number');
  }
});

test('syllabus utility: topic revision tracking and pending revisions', () => {
  const now = new Date().toISOString();
  const plan: SyllabusPlan = {
    id: 'plan_test_rev',
    userId: 'user_rev_1',
    title: 'Custom Exam 2026',
    isDefault: true,
    createdAt: now,
    updatedAt: now,
    subjects: [
      {
        id: 'subj_1',
        name: 'Mathematics',
        color: '#10b981',
        order: 1,
        chapters: [
          {
            id: 'chap_1',
            name: 'Algebra',
            order: 1,
            topics: [
              {
                id: 'top_1',
                name: 'Quadratic Equations',
                status: 'in_progress',
                difficulty: 'medium',
                studyTimeMinutes: 30,
                revision1: { completed: false, date: '2026-11-04' },
                revision2: { completed: false },
                revision3: { completed: false },
                createdAt: now,
                updatedAt: now,
              },
              {
                id: 'top_2',
                name: 'Polynomials',
                status: 'needs_revision',
                difficulty: 'hard',
                studyTimeMinutes: 45,
                revision1: { completed: true, date: '2026-11-01' },
                revision2: { completed: false, date: '2026-11-05' },
                revision3: { completed: false },
                createdAt: now,
                updatedAt: now,
              },
              {
                id: 'top_3',
                name: 'Matrices',
                status: 'completed',
                difficulty: 'easy',
                studyTimeMinutes: 60,
                targetDate: '2026-11-04',
                revision1: { completed: true, date: '2026-11-02' },
                revision2: { completed: true, date: '2026-11-03' },
                revision3: { completed: true, date: '2026-11-04' },
                createdAt: now,
                updatedAt: now,
              },
            ],
          },
        ],
      },
    ],
  };

  const needingRevision = getTopicsRequiringRevision(plan);
  // top_2 has status 'needs_revision'
  assert.ok(needingRevision.some((item) => item.topic.id === 'top_2'));

  const todayTopics = getTodayPlannedTopics(plan, '2026-11-04');
  assert.ok(todayTopics.some((item) => item.topic.id === 'top_3'));
});

test('storageService: syllabus plans CRUD and subject/chapter/topic mutations', () => {
  const userId = 'user_storage_crud_test';
  storageService.setCurrentUser({ id: userId, email: 'crud@test.com', name: 'CRUD User' });

  // 1. Create a new plan
  const now = new Date().toISOString();
  const newPlan: SyllabusPlan = {
    id: 'test_plan_crud_1',
    userId,
    title: 'State PSC Exam 2026',
    targetExam: 'State PSC',
    isDefault: true,
    subjects: [],
    createdAt: now,
    updatedAt: now,
  };
  storageService.saveSyllabusPlan(newPlan);

  const activePlan = storageService.getActiveSyllabusPlan();
  assert.ok(activePlan);
  assert.equal(activePlan.id, 'test_plan_crud_1');
  assert.equal(activePlan.title, 'State PSC Exam 2026');

  // 2. Add subject
  const subject = storageService.addSubjectToPlan(activePlan.id, {
    name: 'Indian Polity & Governance',
    description: 'Constitutional framework and judiciary',
    icon: '⚖️',
    color: '#8b5cf6',
  });
  assert.ok(subject);
  assert.equal(subject.name, 'Indian Polity & Governance');

  // 3. Add chapter
  const chapter = storageService.addChapterToSubject(activePlan.id, subject.id, {
    name: 'Preamble and Fundamental Rights',
    description: 'Articles 12 to 35',
  });
  assert.ok(chapter);
  assert.equal(chapter.name, 'Preamble and Fundamental Rights');

  // 4. Add topic
  const topic = storageService.addTopicToChapter(activePlan.id, subject.id, chapter.id, {
    name: 'Right to Equality (Articles 14-18)',
    status: 'in_progress',
    difficulty: 'medium',
  });
  assert.ok(topic);
  assert.equal(topic.name, 'Right to Equality (Articles 14-18)');
  assert.equal(topic.status, 'in_progress');

  // 5. Update topic status
  const updatedTopic = storageService.updateTopic(activePlan.id, subject.id, chapter.id, topic.id, {
    status: 'completed',
    notes: 'Revised key landmark cases: Kesavananda Bharati & Maneka Gandhi',
  });
  assert.ok(updatedTopic);
  assert.equal(updatedTopic.status, 'completed');
  assert.equal(updatedTopic.notes?.includes('Kesavananda Bharati'), true);

  // 6. Toggle revision R1
  const revToggled = storageService.toggleTopicRevision(activePlan.id, topic.id, 1);
  assert.ok(revToggled);
  assert.equal(revToggled.revision1?.completed, true);
  assert.ok(revToggled.revision1?.date);
  assert.ok(revToggled.lastRevisionDate);
  // Topic should remain completed
  assert.equal(revToggled.status, 'completed');

  // 7. Add focus study time to topic
  const timeAdded = storageService.addStudyTimeToTopic(topic.id, 45);
  assert.equal(timeAdded, true);
  const reloadedPlan = storageService.getActiveSyllabusPlan();
  const reloadedTopic = reloadedPlan?.subjects[0]?.chapters[0]?.topics[0];
  assert.equal(reloadedTopic?.studyTimeMinutes, 45);

  // 8. Delete topic
  const deletedTopic = storageService.deleteTopic(activePlan.id, subject.id, chapter.id, topic.id);
  assert.equal(deletedTopic, true);
  const planAfterTopicDel = storageService.getActiveSyllabusPlan();
  assert.equal(planAfterTopicDel?.subjects[0]?.chapters[0]?.topics.length, 0);

  // Clean up
  storageService.deleteSyllabusPlan(activePlan.id);
});

test('focus session integration: saving focus session with syllabusTopicId accumulates study time', () => {
  const userId = 'user_focus_acc_test';
  storageService.setCurrentUser({ id: userId, email: 'focus@test.com', name: 'Focus User' });
  const now = new Date().toISOString();

  const plan: SyllabusPlan = {
    id: 'plan_focus_acc',
    userId,
    title: 'UPSC CSE 2026',
    isDefault: true,
    createdAt: now,
    updatedAt: now,
    subjects: [
      {
        id: 'subj_geo',
        name: 'Geography',
        order: 1,
        chapters: [
          {
            id: 'chap_phys',
            name: 'Physical Geography',
            order: 1,
            topics: [
              {
                id: 'topic_geomorph',
                name: 'Geomorphology & Plate Tectonics',
                status: 'in_progress',
                difficulty: 'medium',
                studyTimeMinutes: 20,
                revision1: { completed: false },
                revision2: { completed: false },
                revision3: { completed: false },
                createdAt: now,
                updatedAt: now,
              },
            ],
          },
        ],
      },
    ],
  };
  storageService.saveSyllabusPlan(plan);

  // Save a completed focus session with 1800 actual seconds (30 minutes)
  storageService.saveFocusSession({
    id: `foc_${Date.now()}`,
    taskTitle: 'Geography: Plate Tectonics',
    actualSecondsSpent: 1800,
    targetFocusMinutes: 30,
    date: '2026-11-04',
    mode: '50/10',
    syllabusTopicId: 'topic_geomorph',
    syllabusSubject: 'Geography',
    startedAt: now,
    completedAt: now,
    wasCompletedNaturally: true,
  });

  const refreshedPlan = storageService.getActiveSyllabusPlan();
  const topic = refreshedPlan?.subjects[0]?.chapters[0]?.topics[0];
  // Started with 20 min + 30 min focus session = 50 min
  assert.equal(topic?.studyTimeMinutes, 50);

  // Clean up
  storageService.deleteSyllabusPlan('plan_focus_acc');
});
