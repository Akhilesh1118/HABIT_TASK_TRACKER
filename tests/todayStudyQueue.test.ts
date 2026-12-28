import { describe, it } from 'node:test';
import assert from 'node:assert/strict';
import React from 'react';
import { renderToStaticMarkup } from 'react-dom/server';
import type {
  DailySummaryItem,
  MockTestRecord,
  SyllabusPlan,
  Task,
  TopicRevisionSchedule,
} from '../src/types';
import {
  buildDueRevisionQueue,
  buildRecommendedWeakTopics,
  buildWeakAreaLinks,
  matchMockSubjectToSyllabusSubject,
} from '../src/utils/todayStudyQueue';
import { scheduleSyllabusTopicTask } from '../src/utils/scheduleTopicTask';
import { TodayStudyQueueCard } from '../src/components/today/TodayStudyQueueCard';
import { TodayWeakAreasCard } from '../src/components/today/TodayWeakAreasCard';
import { TodayTasksPage } from '../src/components/TodayTasksPage';

const TODAY = '2026-12-27';
const CATEGORIES = [
  { id: 'cat_ssc', name: 'SSC CGL', icon: '📘' },
  { id: 'cat_tech', name: 'Technical', icon: '💻' },
];

const SAMPLE_PLANS: SyllabusPlan[] = [
  {
    id: 'plan_cgl_1',
    userId: 'usr_1',
    title: 'SSC CGL Tier 1',
    targetExam: 'SSC CGL',
    examDate: '2027-02-15',
    isDefault: true,
    createdAt: '2026-11-01T00:00:00Z',
    updatedAt: '2026-11-01T00:00:00Z',
    subjects: [
      {
        id: 'sub_quant',
        name: 'Quantitative Aptitude',
        order: 1,
        chapters: [
          {
            id: 'ch_alg',
            name: 'Algebra',
            order: 1,
            topics: [
              {
                id: 'top_q_done',
                name: 'Linear Equations',
                status: 'completed',
                difficulty: 'easy',
                studyTimeMinutes: 45,
                revision1: { completed: true, date: '2026-12-01' },
                revision2: { completed: false },
                revision3: { completed: false },
                createdAt: '2026-11-01T00:00:00Z',
                updatedAt: '2026-12-01T00:00:00Z',
              },
              {
                id: 'top_q_next',
                name: 'Quadratic Identities',
                status: 'needs_revision',
                difficulty: 'hard',
                studyTimeMinutes: 60,
                revision1: { completed: false },
                revision2: { completed: false },
                revision3: { completed: false },
                createdAt: '2026-11-01T00:00:00Z',
                updatedAt: '2026-12-10T00:00:00Z',
              },
              {
                id: 'top_q_later',
                name: 'Surds and Indices',
                status: 'not_started',
                difficulty: 'medium',
                studyTimeMinutes: 0,
                revision1: { completed: false },
                revision2: { completed: false },
                revision3: { completed: false },
                createdAt: '2026-11-01T00:00:00Z',
                updatedAt: '2026-11-01T00:00:00Z',
              },
            ],
          },
        ],
      },
      {
        id: 'sub_ga',
        name: 'General Awareness',
        order: 2,
        chapters: [
          {
            id: 'ch_polity',
            name: 'Indian Polity',
            order: 1,
            topics: [
              {
                id: 'top_gk_1',
                name: 'Fundamental Rights',
                status: 'in_progress',
                difficulty: 'medium',
                studyTimeMinutes: 30,
                revision1: { completed: false },
                revision2: { completed: false },
                revision3: { completed: false },
                createdAt: '2026-11-01T00:00:00Z',
                updatedAt: '2026-12-20T00:00:00Z',
              },
            ],
          },
        ],
      },
    ],
  },
];

const SAMPLE_MOCKS: MockTestRecord[] = [
  {
    id: 'mock_1',
    userId: 'usr_1',
    title: 'Full Mock #1',
    date: '2026-12-20',
    examType: 'SSC CGL',
    totalScore: 116,
    maxScore: 200,
    accuracy: 83,
    quantScore: 18, // 36% weak
    generalAwarenessScore: 22, // 44% weak
    reasoningScore: 42, // 84% strong
    englishScore: 34, // 68% developing
    createdAt: '2026-12-20T10:00:00Z',
  },
  {
    id: 'mock_2',
    userId: 'usr_1',
    title: 'Full Mock #2',
    date: '2026-12-25',
    examType: 'SSC CGL',
    totalScore: 126,
    maxScore: 200,
    accuracy: 85,
    quantScore: 24, // avg 21/50 = 42% (trend +6)
    generalAwarenessScore: 20, // avg 21/50 = 42% (trend -2)
    reasoningScore: 46, // avg 44/50 = 88% strong
    englishScore: 36, // avg 35/50 = 70% developing
    createdAt: '2026-12-25T10:00:00Z',
  },
];

const SAMPLE_REVISIONS: TopicRevisionSchedule[] = [
  {
    id: 'rev_polity',
    userId: 'usr_1',
    subject: 'GK',
    topic: 'Constitutional Amendments',
    learnedDate: '2026-12-20',
    customIntervals: [0, 1, 3, 7],
    currentStepIndex: 2,
    nextRevisionDate: '2026-12-24',
    status: 'active',
    totalRevisionsCompleted: 2,
    syllabusPlanId: 'plan_cgl_1',
    syllabusTopicId: 'top_gk_1',
    createdAt: '2026-12-20T00:00:00Z',
    updatedAt: '2026-12-21T00:00:00Z',
    steps: [
      { stepIndex: 0, dayOffset: 0, label: 'Day 0', scheduledDate: '2026-12-20', completed: true },
      { stepIndex: 1, dayOffset: 1, label: 'Day 1', scheduledDate: '2026-12-21', completed: true },
      { stepIndex: 2, dayOffset: 3, label: 'Day 3', scheduledDate: '2026-12-24', completed: false }, // 3d overdue
      { stepIndex: 3, dayOffset: 7, label: 'Day 7', scheduledDate: '2026-12-30', completed: false }, // future
    ],
  },
  {
    id: 'rev_quant',
    userId: 'usr_1',
    subject: 'Quant',
    topic: 'Trigonometric Identities',
    learnedDate: '2026-12-24',
    customIntervals: [0, 3],
    currentStepIndex: 1,
    nextRevisionDate: TODAY,
    status: 'active',
    totalRevisionsCompleted: 1,
    createdAt: '2026-12-24T00:00:00Z',
    updatedAt: '2026-12-24T00:00:00Z',
    steps: [
      { stepIndex: 0, dayOffset: 0, label: 'Day 0', scheduledDate: '2026-12-24', completed: true },
      { stepIndex: 1, dayOffset: 3, label: 'Day 3', scheduledDate: TODAY, completed: false }, // due today
    ],
  },
  {
    id: 'rev_paused',
    userId: 'usr_1',
    subject: 'English',
    topic: 'Idioms',
    learnedDate: '2026-12-10',
    customIntervals: [0, 1],
    currentStepIndex: 1,
    nextRevisionDate: '2026-12-11',
    status: 'paused',
    totalRevisionsCompleted: 1,
    createdAt: '2026-12-10T00:00:00Z',
    updatedAt: '2026-12-11T00:00:00Z',
    steps: [
      { stepIndex: 0, dayOffset: 0, label: 'Day 0', scheduledDate: '2026-12-10', completed: true },
      { stepIndex: 1, dayOffset: 1, label: 'Day 1', scheduledDate: '2026-12-11', completed: false },
    ],
  },
];

describe('Today Study Queue: Syllabus, Revisions & Weak Areas', () => {
  it('matches mock test subjects to syllabus subjects via normalized aliases', () => {
    assert.equal(matchMockSubjectToSyllabusSubject('Quant', 'Quantitative Aptitude', 'Maths'), true);
    assert.equal(matchMockSubjectToSyllabusSubject('GK', 'General Awareness', 'General Studies'), true);
    assert.equal(matchMockSubjectToSyllabusSubject('Reasoning', 'Reasoning', 'General Intelligence & Reasoning'), true);
    assert.equal(matchMockSubjectToSyllabusSubject('English', 'English', 'English Comprehension'), true);
    assert.equal(matchMockSubjectToSyllabusSubject('Quant', 'Quantitative Aptitude', 'Indian Polity'), false);
  });

  it('builds due revision queue sorted oldest-overdue first and ignores paused/future/completed steps', () => {
    const existingItems: DailySummaryItem[] = [
      {
        id: 'rev_task_rev_quant_step_1',
        title: 'Revise: Trigonometric Identities (Day 3)',
        category: 'SSC CGL',
        completed: false,
        isHabit: false,
        isRevisionTask: true,
        revisionScheduleId: 'rev_quant',
        revisionStepIndex: 1,
      },
    ];

    const queue = buildDueRevisionQueue({
      revisionSchedules: SAMPLE_REVISIONS,
      todayDate: TODAY,
      existingItems,
      userCategories: CATEGORIES,
    });

    assert.equal(queue.length, 2, 'Should include only active overdue and due-today incomplete steps');
    assert.equal(queue[0].scheduleId, 'rev_polity');
    assert.equal(queue[0].isOverdue, true);
    assert.equal(queue[0].overdueDays, 3);
    assert.equal(queue[0].isScheduledToday, false);
    assert.equal(queue[0].focusItem.isRevisionTask, true);
    assert.equal(queue[0].focusItem.revisionScheduleId, 'rev_polity');
    assert.equal(queue[0].focusItem.revisionStepIndex, 2);
    assert.equal(queue[0].focusItem.syllabusTopicId, 'top_gk_1');

    assert.equal(queue[1].scheduleId, 'rev_quant');
    assert.equal(queue[1].isOverdue, false);
    assert.equal(queue[1].overdueDays, 0);
    assert.equal(queue[1].isScheduledToday, true);
    assert.equal(queue[1].linkedTaskId, 'rev_task_rev_quant_step_1');
  });

  it('links weak mock areas to incomplete syllabus topics and skips completed topics', () => {
    const existingItems: DailySummaryItem[] = [
      {
        id: 'task_q_1',
        title: 'Study Quadratic Identities (Quantitative Aptitude)',
        category: 'SSC CGL',
        completed: false,
        isHabit: false,
        isStudySession: true,
        studySubject: 'Quantitative Aptitude',
        syllabusTopicId: 'top_q_next',
        syllabusPlanId: 'plan_cgl_1',
      },
    ];

    const recommended = buildRecommendedWeakTopics({
      mockTests: SAMPLE_MOCKS,
      syllabusPlans: SAMPLE_PLANS,
      todayDate: TODAY,
      existingItems,
      userCategories: CATEGORIES,
      maxItems: 5,
    });

    const quantRec = recommended.find((r) => r.studySubject === 'Quant');
    assert.ok(quantRec, 'Should recommend Quantitative Aptitude');
    assert.equal(quantRec.topicId, 'top_q_next', 'Must skip completed Linear Equations and pick Quadratic Identities');
    assert.equal(quantRec.alreadyScheduledToday, true);
    assert.equal(quantRec.linkedTaskId, 'task_q_1');
    assert.equal(quantRec.focusItem.syllabusTopicId, 'top_q_next');

    const gkRec = recommended.find((r) => r.studySubject === 'GK');
    assert.ok(gkRec, 'Should recommend General Awareness');
    assert.equal(gkRec.topicId, 'top_gk_1');
    assert.equal(gkRec.alreadyScheduledToday, false);

    // Unlinked mock subject (English has no subject in SAMPLE_PLANS) falls back gracefully
    const engRec = recommended.find((r) => r.studySubject === 'English');
    assert.ok(engRec, 'Should include developing mock subject even without syllabus match');
    assert.equal(engRec.isLinkedToSyllabus, false);

    // Remaining slot filled with next incomplete syllabus topic (Surds and Indices)
    assert.ok(
      recommended.some((r) => r.topicId === 'top_q_later' && r.source === 'syllabus_next'),
      'Should fill remaining queue slots with next syllabus topic'
    );
  });

  it('detects already-scheduled unlinked weak-area practice tasks in TodayWeakAreasCard links', () => {
    const existingItems: DailySummaryItem[] = [
      {
        id: 'task_eng_practice',
        title: 'Practice: English',
        category: 'SSC CGL',
        completed: false,
        isHabit: false,
        isStudySession: true,
        studySubject: 'English',
      },
    ];

    const links = buildWeakAreaLinks({
      mockTests: SAMPLE_MOCKS,
      syllabusPlans: SAMPLE_PLANS,
      todayDate: TODAY,
      existingItems,
      userCategories: CATEGORIES,
    });

    const eng = links.find((l) => l.studySubject === 'English');
    assert.ok(eng);
    assert.equal(eng.alreadyScheduledToday, true);
    assert.equal(eng.linkedTaskId, 'task_eng_practice');
  });

  it('deduplicates repeated scheduling of the same syllabus topic on the same date', () => {
    const stored: Task[] = [];
    const deps = {
      getTasks: () => stored,
      saveTask: (input: any) => {
        const idx = input.id ? stored.findIndex((t) => t.id === input.id) : -1;
        const now = new Date().toISOString();
        const saved: Task = {
          id: input.id || `tsk_${stored.length + 1}`,
          userId: 'usr_1',
          title: input.title,
          category: input.category,
          date: input.date,
          scheduledDate: input.date,
          completed: input.completed,
          isStudySession: input.isStudySession,
          studySubject: input.studySubject,
          studyTopic: input.studyTopic,
          syllabusTopicId: input.syllabusTopicId,
          syllabusPlanId: input.syllabusPlanId,
          studyDurationMinutes: input.studyDurationMinutes,
          createdAt: now,
          updatedAt: now,
        };
        if (idx >= 0) stored[idx] = saved;
        else stored.push(saved);
        return saved;
      },
    };

    const first = scheduleSyllabusTopicTask(
      {
        title: 'Study Quadratic Identities (Quantitative Aptitude)',
        category: 'SSC CGL',
        date: TODAY,
        durationMinutes: 45,
        description: 'Weak-area review',
        isStudySession: true,
        studySubject: 'Quantitative Aptitude',
        studyTopic: 'Quadratic Identities',
        syllabusTopicId: 'top_q_next',
        syllabusPlanId: 'plan_cgl_1',
      },
      deps
    );
    const second = scheduleSyllabusTopicTask(
      {
        title: 'Study Quadratic Identities (Quantitative Aptitude)',
        category: 'SSC CGL',
        date: TODAY,
        durationMinutes: 45,
        description: 'Weak-area review',
        isStudySession: true,
        studySubject: 'Quantitative Aptitude',
        studyTopic: 'Quadratic Identities',
        syllabusTopicId: 'top_q_next',
        syllabusPlanId: 'plan_cgl_1',
      },
      deps
    );

    assert.equal(first.ok, true);
    assert.equal(first.deduplicated, false);
    assert.equal(second.ok, true);
    assert.equal(second.deduplicated, true);
    assert.equal(stored.length, 1, 'Must never create duplicate tasks for the same topic and date');
  });

  it('renders TodayStudyQueueCard with action-first Due Revisions controls', () => {
    const html = renderToStaticMarkup(
      React.createElement(TodayStudyQueueCard, {
        todayDate: TODAY,
        revisionSchedules: SAMPLE_REVISIONS,
        syllabusPlans: SAMPLE_PLANS,
        mockTests: SAMPLE_MOCKS,
        todayItems: [
          {
            id: 'rev_task_rev_quant_step_1',
            title: 'Revise: Trigonometric Identities (Day 3)',
            category: 'SSC CGL',
            completed: false,
            isHabit: false,
            isRevisionTask: true,
            revisionScheduleId: 'rev_quant',
            revisionStepIndex: 1,
          },
        ],
        userCategories: CATEGORIES,
        onStartFocus: () => {},
        onOpenRevisions: () => {},
        onOpenSyllabus: () => {},
        onOpenMockTests: () => {},
        onQueueUpdated: () => {},
      })
    );

    assert.ok(html.includes('id="today-study-queue-card"'));
    assert.ok(html.includes('Study Queue'));
    assert.ok(html.includes('Due Revisions (2)'));
    assert.ok(html.includes('Constitutional Amendments'));
    assert.ok(html.includes('Overdue 3d'));
    assert.ok(html.includes('Pull to Today'));
    assert.ok(html.includes('In Today'));
    assert.ok(html.includes('Done'));
    assert.ok(html.includes('Focus'));
  });

  it('renders TodayStudyQueueCard Suggested Next tab automatically when no revisions are due', () => {
    const html = renderToStaticMarkup(
      React.createElement(TodayStudyQueueCard, {
        todayDate: TODAY,
        revisionSchedules: [],
        syllabusPlans: SAMPLE_PLANS,
        mockTests: SAMPLE_MOCKS,
        todayItems: [],
        userCategories: CATEGORIES,
        onStartFocus: () => {},
        onOpenSyllabus: () => {},
        onQueueUpdated: () => {},
      })
    );

    assert.ok(html.includes('Suggested Next ('));
    assert.ok(html.includes('Quadratic Identities'));
    assert.ok(html.includes('Add to Today'));
    assert.ok(html.includes('Focus'));
  });

  it('renders upgraded TodayWeakAreasCard with linked syllabus topic, Schedule Topic, and Focus buttons', () => {
    const html = renderToStaticMarkup(
      React.createElement(TodayWeakAreasCard, {
        todayDate: TODAY,
        mockTests: SAMPLE_MOCKS,
        syllabusPlans: SAMPLE_PLANS,
        todayItems: [],
        userCategories: CATEGORIES,
        onOpenMockTests: () => {},
        onStartFocus: () => {},
        onPracticeTaskAdded: () => {},
      })
    );

    assert.ok(html.includes('Next: Quadratic Identities'));
    assert.ok(html.includes('Schedule Topic'));
    assert.ok(html.includes('Focus'));
  });

  it('renders TodayTasksPage cleanly with Study Queue integrated and preserves existing contracts', () => {
    const html = renderToStaticMarkup(
      React.createElement(TodayTasksPage, {
        todayDate: TODAY,
        items: [],
        onToggleTask: () => {},
        onAddTask: () => {},
        onEditTask: () => {},
        onDeleteTask: () => {},
        onStartFocus: () => {},
        onOpenRevisions: () => {},
        onOpenSyllabus: () => {},
        onOpenMockTests: () => {},
        onSwitchToCalendar: () => {},
      })
    );

    assert.ok(html.includes('id="today-study-queue-card"'));
    assert.ok(!html.includes('Consistency Rule'));
    assert.ok(!html.includes('calendar-grid'));
    assert.ok(!html.includes('Quick Notes'));
  });
});
