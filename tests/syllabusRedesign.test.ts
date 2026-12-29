import test from 'node:test';
import assert from 'node:assert/strict';
import React from 'react';
import { renderToStaticMarkup } from 'react-dom/server';
import type { SyllabusPlan, SyllabusTopic, TopicRevisionSchedule } from '../src/types.ts';
import {
  applyTopicOrderPreference,
  computeRevisionOverview,
  filterAndSortSubjects,
  getTopicOrderKey,
  getTopicRevisionState,
  reorderTopicsInList,
  type SyllabusFilterState,
} from '../src/components/syllabus/syllabusViewHelpers.ts';

function makeTopic(overrides: Partial<SyllabusTopic> & { id: string; name: string }): SyllabusTopic {
  return {
    status: 'not_started',
    difficulty: 'medium',
    studyTimeMinutes: 0,
    revision1: { completed: false },
    revision2: { completed: false },
    revision3: { completed: false },
    createdAt: '2026-04-01T00:00:00.000Z',
    updatedAt: '2026-04-01T00:00:00.000Z',
    ...overrides,
  };
}

function makePlan(): SyllabusPlan {
  return {
    id: 'plan_ssc_test',
    userId: 'user_test',
    title: 'SSC CGL 2026 Comprehensive',
    targetExam: 'SSC CGL',
    description: 'Tier 1 and Tier 2 structured curriculum',
    examDate: '2026-06-30',
    isDefault: true,
    createdAt: '2026-04-01T00:00:00.000Z',
    updatedAt: '2026-04-01T00:00:00.000Z',
    subjects: [
      {
        id: 'sub_quant',
        name: 'Quantitative Aptitude',
        icon: '📐',
        color: '#10b981',
        order: 1,
        chapters: [
          {
            id: 'ch_arith',
            name: 'Arithmetic',
            order: 1,
            topics: [
              makeTopic({
                id: 't_pct',
                name: 'Percentage',
                status: 'completed',
                difficulty: 'easy',
                studyTimeMinutes: 95,
                targetDate: '2026-04-12',
                notes: 'Master fraction-to-percentage table',
                revision1: { completed: true, date: '2026-04-05' },
                revision2: { completed: true, date: '2026-04-08' },
                createdAt: '2026-04-01T10:00:00.000Z',
              }),
              makeTopic({
                id: 't_ratio',
                name: 'Ratio and Proportion',
                status: 'in_progress',
                difficulty: 'medium',
                studyTimeMinutes: 40,
                targetDate: '2026-04-10',
                subtopics: ['Compounding', 'Mean Proportional'],
                revision1: { completed: true, date: '2026-04-06' },
                nextRevisionDate: '2026-04-10',
                createdAt: '2026-04-03T10:00:00.000Z',
              }),
              makeTopic({
                id: 't_si',
                name: 'Simple Interest',
                status: 'needs_revision',
                difficulty: 'hard',
                targetDate: '2026-04-08',
                nextRevisionDate: '2026-04-09',
                createdAt: '2026-04-02T10:00:00.000Z',
              }),
            ],
          },
          {
            id: 'ch_alg',
            name: 'Algebra',
            order: 2,
            topics: [
              makeTopic({
                id: 't_ident',
                name: 'Algebraic Identities',
                status: 'not_started',
                difficulty: 'hard',
                targetDate: '2026-04-20',
                createdAt: '2026-04-04T10:00:00.000Z',
              }),
            ],
          },
        ],
      },
      {
        id: 'sub_eng',
        name: 'English',
        icon: '📚',
        color: '#0ea5e9',
        order: 2,
        chapters: [
          {
            id: 'ch_gram',
            name: 'Grammar',
            order: 1,
            topics: [
              makeTopic({
                id: 't_tense',
                name: 'Tenses',
                status: 'completed',
                difficulty: 'easy',
                revision1: { completed: true, date: '2026-04-07' },
                revision2: { completed: true, date: '2026-04-08' },
                revision3: { completed: true, date: '2026-04-09' },
                createdAt: '2026-04-05T10:00:00.000Z',
              }),
            ],
          },
        ],
      },
    ],
  };
}

function makeSchedules(): TopicRevisionSchedule[] {
  return [
    {
      id: 'rev_ratio',
      userId: 'user_test',
      subject: 'Quantitative Aptitude',
      topic: 'Ratio and Proportion',
      learnedDate: '2026-04-06',
      customIntervals: [0, 1, 3, 7],
      steps: [],
      currentStepIndex: 1,
      nextRevisionDate: '2026-04-10', // due today
      status: 'active',
      totalRevisionsCompleted: 1,
      syllabusPlanId: 'plan_ssc_test',
      syllabusTopicId: 't_ratio',
      createdAt: '2026-04-06T00:00:00.000Z',
      updatedAt: '2026-04-06T00:00:00.000Z',
    },
    {
      id: 'rev_si',
      userId: 'user_test',
      subject: 'Quantitative Aptitude',
      topic: 'Simple Interest',
      learnedDate: '2026-04-02',
      customIntervals: [0, 1, 3, 7],
      steps: [],
      currentStepIndex: 1,
      nextRevisionDate: '2026-04-08', // overdue
      status: 'active',
      totalRevisionsCompleted: 0,
      syllabusPlanId: 'plan_ssc_test',
      syllabusTopicId: 't_si',
      createdAt: '2026-04-02T00:00:00.000Z',
      updatedAt: '2026-04-02T00:00:00.000Z',
    },
    {
      id: 'rev_pct',
      userId: 'user_test',
      subject: 'Quantitative Aptitude',
      topic: 'Percentage',
      learnedDate: '2026-04-01',
      customIntervals: [0, 1, 3, 7],
      steps: [],
      currentStepIndex: 2,
      nextRevisionDate: '2026-04-15', // upcoming
      status: 'active',
      totalRevisionsCompleted: 2,
      syllabusPlanId: 'plan_ssc_test',
      syllabusTopicId: 't_pct',
      createdAt: '2026-04-01T00:00:00.000Z',
      updatedAt: '2026-04-08T00:00:00.000Z',
    },
    {
      id: 'rev_tense',
      userId: 'user_test',
      subject: 'English',
      topic: 'Tenses',
      learnedDate: '2026-04-01',
      customIntervals: [0, 1, 3, 7],
      steps: [],
      currentStepIndex: 3,
      status: 'completed',
      totalRevisionsCompleted: 3,
      syllabusPlanId: 'plan_ssc_test',
      syllabusTopicId: 't_tense',
      createdAt: '2026-04-01T00:00:00.000Z',
      updatedAt: '2026-04-09T00:00:00.000Z',
    },
  ];
}

const DEFAULT_FILTERS: SyllabusFilterState = {
  searchQuery: '',
  subjectId: 'all',
  chapterId: 'all',
  status: 'all',
  difficulty: 'all',
  revisionDue: 'all',
  sortBy: 'order',
};

test('computeRevisionOverview accurately counts R1/R2/R3 and real due/overdue/upcoming/completed states', () => {
  const empty = computeRevisionOverview(null, [], '2026-04-10');
  assert.equal(empty.totalTopics, 0);
  assert.equal(empty.dueToday, 0);
  assert.equal(empty.overdue, 0);
  assert.equal(empty.upcoming, 0);
  assert.equal(empty.completedSchedules, 0);

  const plan = makePlan();
  const schedules = makeSchedules();
  const overview = computeRevisionOverview(plan, schedules, '2026-04-10');

  assert.equal(overview.totalTopics, 5);
  assert.equal(overview.r1Done, 3);
  assert.equal(overview.r2Done, 2);
  assert.equal(overview.r3Done, 1);
  assert.equal(overview.totalTopicRevisionsDone, 6);
  assert.equal(overview.totalSynced, 4);
  assert.equal(overview.dueToday, 1);
  assert.equal(overview.overdue, 1);
  assert.equal(overview.upcoming, 1);
  assert.equal(overview.completedSchedules, 1);

  assert.equal(getTopicRevisionState(plan.subjects[0].chapters[0].topics[1], schedules[0], '2026-04-10'), 'due_today');
  assert.equal(getTopicRevisionState(plan.subjects[0].chapters[0].topics[2], schedules[1], '2026-04-10'), 'overdue');
  assert.equal(getTopicRevisionState(plan.subjects[0].chapters[0].topics[0], schedules[2], '2026-04-10'), 'upcoming');
  assert.equal(getTopicRevisionState(plan.subjects[1].chapters[0].topics[0], schedules[3], '2026-04-10'), 'completed');
});

test('filterAndSortSubjects handles search, subject, chapter, status, difficulty, revisionDue, and sorting', () => {
  const plan = makePlan();
  const schedules = makeSchedules();
  const today = '2026-04-10';

  // Search by topic note
  const byNote = filterAndSortSubjects(
    plan.subjects,
    plan.id,
    { ...DEFAULT_FILTERS, searchQuery: 'fraction-to-percentage' },
    schedules,
    today
  );
  assert.equal(byNote.length, 1);
  assert.equal(byNote[0].chapters[0].topics[0].id, 't_pct');

  // Filter by subject + chapter
  const byChapter = filterAndSortSubjects(
    plan.subjects,
    plan.id,
    { ...DEFAULT_FILTERS, subjectId: 'sub_quant', chapterId: 'ch_alg' },
    schedules,
    today
  );
  assert.equal(byChapter.length, 1);
  assert.equal(byChapter[0].chapters.length, 1);
  assert.equal(byChapter[0].chapters[0].id, 'ch_alg');

  // Filter by difficulty + status
  const hardRev = filterAndSortSubjects(
    plan.subjects,
    plan.id,
    { ...DEFAULT_FILTERS, difficulty: 'hard', status: 'needs_revision' },
    schedules,
    today
  );
  assert.equal(hardRev.length, 1);
  assert.equal(hardRev[0].chapters[0].topics.length, 1);
  assert.equal(hardRev[0].chapters[0].topics[0].id, 't_si');

  // Filter by revisionDue = overdue
  const overdueOnly = filterAndSortSubjects(
    plan.subjects,
    plan.id,
    { ...DEFAULT_FILTERS, revisionDue: 'overdue' },
    schedules,
    today
  );
  assert.equal(overdueOnly.length, 1);
  assert.equal(overdueOnly[0].chapters[0].topics[0].id, 't_si');

  // Sort by target_date ascending
  const byTarget = filterAndSortSubjects(
    plan.subjects,
    plan.id,
    { ...DEFAULT_FILTERS, subjectId: 'sub_quant', chapterId: 'ch_arith', sortBy: 'target_date' },
    schedules,
    today
  );
  assert.deepEqual(
    byTarget[0].chapters[0].topics.map((t) => t.id),
    ['t_si', 't_ratio', 't_pct']
  );

  // Sort by created_at descending (newest first)
  const byCreated = filterAndSortSubjects(
    plan.subjects,
    plan.id,
    { ...DEFAULT_FILTERS, subjectId: 'sub_quant', chapterId: 'ch_arith', sortBy: 'created_at' },
    schedules,
    today
  );
  assert.deepEqual(
    byCreated[0].chapters[0].topics.map((t) => t.id),
    ['t_ratio', 't_si', 't_pct']
  );
});

test('reorderTopicsInList and applyTopicOrderPreference are immutable and never drop or duplicate topics', () => {
  const topics = makePlan().subjects[0].chapters[0].topics;
  const originalIds = topics.map((t) => t.id);

  const reordered = reorderTopicsInList(topics, 't_si', 't_pct');
  assert.deepEqual(
    reordered.map((t) => t.id),
    ['t_si', 't_pct', 't_ratio']
  );
  // Original array must stay unmutated
  assert.deepEqual(topics.map((t) => t.id), originalIds);
  // Topic revision metadata stays intact
  assert.equal(reordered[1].revision2.completed, true);

  // Merging with a newly added topic and a stale deleted ID preserves all live topics once
  const merged = applyTopicOrderPreference(
    [...topics, makeTopic({ id: 't_new', name: 'Profit and Loss' })],
    ['deleted_id', 't_si', 't_pct', 't_ratio']
  );
  assert.deepEqual(
    merged.map((t) => t.id),
    ['t_si', 't_pct', 't_ratio', 't_new']
  );
  assert.equal(new Set(merged.map((t) => t.id)).size, merged.length);

  // Filter integration respects local order preference when sortBy === 'order'
  const plan = makePlan();
  const key = getTopicOrderKey(plan.id, 'ch_arith');
  const filtered = filterAndSortSubjects(
    plan.subjects,
    plan.id,
    { ...DEFAULT_FILTERS, subjectId: 'sub_quant', chapterId: 'ch_arith' },
    [],
    '2026-04-10',
    { [key]: ['t_ratio', 't_si', 't_pct'] }
  );
  assert.deepEqual(
    filtered[0].chapters[0].topics.map((t) => t.id),
    ['t_ratio', 't_si', 't_pct']
  );
});

test('SyllabusDashboard SSR renders redesigned overview, revision tracker, subject nav, filter/sort controls, and quick inline add', async () => {
  const realLocalStorage = (globalThis as any).localStorage;
  const realWindow = (globalThis as any).window;
  const store = new Map<string, string>();
  const mockLocalStorage = {
    getItem: (k: string) => store.get(k) ?? null,
    setItem: (k: string, v: string) => void store.set(k, String(v)),
    removeItem: (k: string) => void store.delete(k),
    clear: () => store.clear(),
  };
  (globalThis as any).localStorage = mockLocalStorage;
  (globalThis as any).window = {
    localStorage: mockLocalStorage,
    addEventListener: () => {},
    removeEventListener: () => {},
    dispatchEvent: () => true,
  };

  try {
    const { storageService } = await import('../src/services/storageService.ts');
    const { SyllabusDashboard } = await import('../src/components/syllabus/SyllabusDashboard.tsx');

    const plan = makePlan();
    storageService.setCurrentUser({ id: 'user_test', name: 'Tester', email: 't@example.com' });
    storageService.saveSyllabusPlans([plan]);
    storageService.setActiveSyllabusPlanId(plan.id);

    const html = renderToStaticMarkup(
      React.createElement(SyllabusDashboard, {
        todayDate: '2026-04-10',
        onStartFocusForTopic: () => {},
        onScheduleTopicAsTask: () => {},
        theme: 'dark',
      })
    );

    assert.ok(html.includes('SSC CGL 2026 Comprehensive'), 'Plan title missing');
    assert.ok(html.includes('Overview &amp; Exam Prep'), 'Collapsible overview header missing');
    assert.ok(html.includes('Subject Progress'), 'Clickable subject progress section missing');
    assert.ok(html.includes('Revision Tracker'), 'Revision tracker section missing');
    assert.ok(html.includes('Due Today'), 'Due Today revision status missing');
    assert.ok(html.includes('Overdue'), 'Overdue revision status missing');
    assert.ok(html.includes('Upcoming'), 'Upcoming revision status missing');
    assert.ok(html.includes('Completed'), 'Completed revision status missing');
    assert.ok(html.includes('aria-label="Subject navigation"'), 'Desktop sticky subject nav missing');
    assert.ok(html.includes('aria-label="Quick jump to subject"'), 'Mobile subject jump strip missing');
    assert.ok(html.includes('aria-label="Filter by subject"'), 'Subject filter missing');
    assert.ok(html.includes('aria-label="Filter by chapter"'), 'Chapter filter missing');
    assert.ok(html.includes('aria-label="Filter by revision due state"'), 'Revision due filter missing');
    assert.ok(html.includes('aria-label="Sort topics"'), 'Sort selector missing');
    assert.ok(html.includes('Quick add topic to Arithmetic...'), 'Quick inline add topic input missing');
    assert.ok(html.includes('tabular-nums'), 'tabular-nums typography missing');
    assert.ok(!html.includes('📝 Notes:'), 'Legacy emoji notes prefix should be removed');
    assert.ok(html.includes('Select topic Percentage'), 'Bulk selection checkbox missing');
  } finally {
    (globalThis as any).localStorage = realLocalStorage;
    (globalThis as any).window = realWindow;
  }
});
