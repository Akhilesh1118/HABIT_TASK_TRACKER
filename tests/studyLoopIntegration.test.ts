import { describe, it, before, beforeEach } from 'node:test';
import assert from 'node:assert/strict';
import type { MockTestRecord, SyllabusPlan, SyllabusTopic } from '../src/types';
import {
  buildMockTestTrendData,
  analyzeMockTestSections,
  getWeakestSectionForSingleMock,
  calculateExamCountdownAndPace,
} from '../src/utils/studyLoopAnalytics';
import { validateAndSanitizeRevisionSchedules } from '../server/utils/studySyncValidation';
import { storageService } from '../src/services/storageService';

function createTopic(overrides: Partial<SyllabusTopic> & { id: string; name: string }): SyllabusTopic {
  return {
    status: 'not_started',
    difficulty: 'medium',
    studyTimeMinutes: 0,
    revision1: { completed: false },
    revision2: { completed: false },
    revision3: { completed: false },
    createdAt: '2026-11-01T00:00:00.000Z',
    updatedAt: '2026-11-01T00:00:00.000Z',
    ...overrides,
  };
}

function createSamplePlan(overrides: Partial<SyllabusPlan> = {}): SyllabusPlan {
  return {
    id: 'plan-1',
    userId: 'user-1',
    title: 'SSC CGL 2026',
    targetExam: 'SSC CGL',
    examDate: '2026-12-20',
    isDefault: true,
    createdAt: '2026-11-01T00:00:00.000Z',
    updatedAt: '2026-11-20T00:00:00.000Z',
    subjects: [
      {
        id: 'sub-1',
        name: 'Quant',
        order: 0,
        chapters: [
          {
            id: 'chap-1',
            name: 'Arithmetic',
            order: 0,
            topics: [
              createTopic({
                id: 'top-1',
                name: 'Percentage',
                status: 'completed',
                completedAt: '2026-11-18T10:00:00.000Z',
              }),
              createTopic({
                id: 'top-2',
                name: 'Profit & Loss',
                status: 'in_progress',
              }),
              createTopic({
                id: 'top-3',
                name: 'Ratio & Proportion',
                status: 'not_started',
              }),
            ],
          },
        ],
      },
    ],
    ...overrides,
  };
}

describe('Task #2: Connected 4-Module Study Loop Analytics & Bidirectional Sync', () => {
  const dispatchedEvents: string[] = [];

  before(() => {
    const store = new Map<string, string>();
    const storageMock = {
      getItem: (k: string) => store.get(k) ?? null,
      setItem: (k: string, v: string) => {
        store.set(k, String(v));
      },
      removeItem: (k: string) => {
        store.delete(k);
      },
      clear: () => {
        store.clear();
      },
      key: (i: number) => Array.from(store.keys())[i] ?? null,
      get length() {
        return store.size;
      },
    };

    (globalThis as any).localStorage = storageMock;
    if (typeof (globalThis as any).CustomEvent === 'undefined') {
      (globalThis as any).CustomEvent = class CustomEvent<T = unknown> {
        type: string;
        detail?: T;
        constructor(type: string, params?: { detail?: T }) {
          this.type = type;
          this.detail = params?.detail;
        }
      };
    }
    if (typeof (globalThis as any).window === 'undefined') {
      (globalThis as any).window = {
        localStorage: storageMock,
        dispatchEvent: (evt: { type: string }) => {
          dispatchedEvents.push(evt.type);
          return true;
        },
        addEventListener: () => {},
        removeEventListener: () => {},
      };
    }
    // Prevent real HTTP requests during unit tests
    (globalThis as any).fetch = async () => ({
      ok: true,
      status: 200,
      json: async () => ({}),
    });
  });

  beforeEach(() => {
    (globalThis as any).localStorage.clear();
    dispatchedEvents.length = 0;
  });

  describe('Mock Test Trajectory & Sectional Analytics', () => {
    const mocks: MockTestRecord[] = [
      {
        id: 'm-2',
        userId: 'u1',
        date: '2026-11-18',
        title: 'Full Mock #2',
        examType: 'SSC CGL Tier 1',
        totalScore: 152,
        maxScore: 200,
        accuracy: 86,
        quantScore: 34,
        reasoningScore: 45,
        englishScore: 43,
        generalAwarenessScore: 30,
        createdAt: '2026-11-18T12:00:00.000Z',
      },
      {
        id: 'm-1',
        userId: 'u1',
        date: '2026-11-10',
        title: 'Full Mock #1',
        examType: 'SSC CGL Tier 1',
        totalScore: 130,
        maxScore: 200,
        accuracy: 78,
        quantScore: 28,
        reasoningScore: 42,
        englishScore: 40,
        generalAwarenessScore: 20,
        createdAt: '2026-11-10T12:00:00.000Z',
      },
    ];

    it('sorts mock tests chronologically and computes score % and accuracy deltas', () => {
      const summary = buildMockTestTrendData(mocks);
      assert.strictEqual(summary.points.length, 2);
      assert.strictEqual(summary.points[0].id, 'm-1');
      assert.strictEqual(summary.points[1].id, 'm-2');
      assert.strictEqual(summary.points[0].scorePercent, 65);
      assert.strictEqual(summary.points[1].scorePercent, 76);
      assert.strictEqual(summary.scoreDelta, 11);
      assert.strictEqual(summary.accuracyDelta, 8);
      assert.strictEqual(summary.latestScorePercent, 76);
      assert.strictEqual(summary.latestAccuracy, 86);
    });

    it('returns null deltas for a single baseline mock test', () => {
      const summary = buildMockTestTrendData([mocks[1]]);
      assert.strictEqual(summary.points.length, 1);
      assert.strictEqual(summary.scoreDelta, null);
      assert.strictEqual(summary.accuracyDelta, null);
      assert.strictEqual(summary.latestScorePercent, 65);
    });

    it('ranks sectional averages weakest-first and detects weakest section on a single mock', () => {
      const analysis = analyzeMockTestSections(mocks);
      assert.strictEqual(analysis.sections.length, 4);
      assert.strictEqual(analysis.weakestSection?.studySubject, 'GK');
      assert.strictEqual(analysis.weakestSection?.averageScore, 25);
      assert.strictEqual(analysis.weakestSection?.percentage, 50);
      assert.strictEqual(analysis.strongestSection?.studySubject, 'Reasoning');

      const singleWeakest = getWeakestSectionForSingleMock(mocks[0]);
      assert.strictEqual(singleWeakest?.studySubject, 'GK');
      assert.strictEqual(singleWeakest?.score, 30);
    });
  });

  describe('Exam Countdown & Daily Topic Pace Readiness', () => {
    it('handles plans with no exam date set cleanly', () => {
      const plan = createSamplePlan({ examDate: '' });
      const metrics = calculateExamCountdownAndPace(plan, '2026-11-20', []);
      assert.strictEqual(metrics.hasExamDate, false);
      assert.strictEqual(metrics.readinessStatus, 'unscheduled');
      assert.strictEqual(metrics.daysRemaining, null);
    });

    it('computes days remaining, required daily pace, and combined mock averages', () => {
      const plan = createSamplePlan({ examDate: '2026-11-30' }); // 10 days left, 2 pending topics -> 0.2 topics/day
      const mocks: MockTestRecord[] = [
        {
          id: 'm1',
          userId: 'u1',
          date: '2026-11-18',
          title: 'Mock 1',
          examType: 'SSC',
          totalScore: 140,
          maxScore: 200,
          accuracy: 80,
          createdAt: '2026-11-18T00:00:00.000Z',
        },
        {
          id: 'm2',
          userId: 'u1',
          date: '2026-11-19',
          title: 'Mock 2',
          examType: 'SSC',
          totalScore: 160,
          maxScore: 200,
          accuracy: 90,
          createdAt: '2026-11-19T00:00:00.000Z',
        },
      ];

      const metrics = calculateExamCountdownAndPace(plan, '2026-11-20', mocks);
      assert.strictEqual(metrics.hasExamDate, true);
      assert.strictEqual(metrics.daysRemaining, 10);
      assert.strictEqual(metrics.pendingTopics, 2);
      assert.strictEqual(metrics.requiredTopicsPerDay, 0.2);
      assert.strictEqual(metrics.readinessStatus, 'on_track');
      assert.strictEqual(metrics.mockTestCount, 2);
      assert.strictEqual(metrics.avgMockScorePercent, 75);
      assert.strictEqual(metrics.avgMockAccuracy, 85);
    });

    it('flags behind_pace when required daily load is high or exam date has passed', () => {
      const heavyTopics = Array.from({ length: 12 }, (_, idx) =>
        createTopic({
          id: `t-${idx}`,
          name: `Topic ${idx + 1}`,
          status: 'not_started',
        })
      );
      const plan = createSamplePlan({
        examDate: '2026-11-23', // 3 days left, 12 pending -> 4 topics/day
        subjects: [
          {
            id: 's1',
            name: 'GS',
            order: 0,
            chapters: [{ id: 'c1', name: 'History', order: 0, topics: heavyTopics }],
          },
        ],
      });

      const tightMetrics = calculateExamCountdownAndPace(plan, '2026-11-20', []);
      assert.strictEqual(tightMetrics.requiredTopicsPerDay, 4);
      assert.strictEqual(tightMetrics.readinessStatus, 'behind_pace');

      const pastMetrics = calculateExamCountdownAndPace(
        createSamplePlan({ examDate: '2026-11-10' }),
        '2026-11-20',
        []
      );
      assert.strictEqual(pastMetrics.isExamPast, true);
      assert.strictEqual(pastMetrics.readinessStatus, 'behind_pace');
    });

    it('marks syllabus as completed when 100% of topics are finished', () => {
      const donePlan = createSamplePlan({
        examDate: '2026-12-10',
        subjects: [
          {
            id: 's1',
            name: 'English',
            order: 0,
            chapters: [
              {
                id: 'c1',
                name: 'Grammar',
                order: 0,
                topics: [
                  createTopic({
                    id: 't1',
                    name: 'Tenses',
                    status: 'completed',
                    completedAt: '2026-11-19T10:00:00.000Z',
                    revision1: { completed: true },
                  }),
                ],
              },
            ],
          },
        ],
      });

      const metrics = calculateExamCountdownAndPace(donePlan, '2026-11-20', []);
      assert.strictEqual(metrics.readinessStatus, 'completed');
      assert.strictEqual(metrics.completionPercentage, 100);
      assert.strictEqual(metrics.requiredTopicsPerDay, 0);
    });
  });

  describe('Bidirectional Syllabus <-> Spaced Revision Auto-Sync', () => {
    it('auto-enrolls completed Syllabus topics into Spaced Revisions and mirrors completions both ways', () => {
      storageService.setCurrentUser({ id: 'sync_test_user', email: 'sync@test.com', name: 'Sync User' });

      const plan = createSamplePlan({
        id: 'plan-sync-1',
        userId: 'sync_test_user',
        title: 'UPSC Prep',
        targetExam: 'UPSC CSE',
        examDate: '2026-12-30',
        subjects: [
          {
            id: 'sub-polity',
            name: 'Polity',
            order: 0,
            chapters: [
              {
                id: 'chap-fr',
                name: 'Fundamental Rights',
                order: 0,
                topics: [
                  createTopic({
                    id: 'top-art19',
                    name: 'Article 19 Freedoms',
                    status: 'in_progress',
                  }),
                ],
              },
            ],
          },
        ],
      });
      storageService.saveSyllabusPlan(plan);

      // 1. Completing the topic in Syllabus auto-creates a linked Spaced Revision schedule
      const completedTopic = storageService.updateTopic('plan-sync-1', 'sub-polity', 'chap-fr', 'top-art19', {
        status: 'completed',
      });
      assert.ok(completedTopic, 'Topic update must succeed');
      assert.ok(completedTopic!.nextRevisionDate, 'Completed topic must receive nextRevisionDate from Spaced Revisions');

      const linkedSchedule = storageService.findRevisionScheduleForSyllabusTopic('top-art19');
      assert.ok(linkedSchedule, 'Linked Spaced Revision schedule must be auto-created');
      assert.strictEqual(linkedSchedule!.syllabusPlanId, 'plan-sync-1');
      assert.strictEqual(linkedSchedule!.syllabusTopicId, 'top-art19');
      assert.strictEqual(linkedSchedule!.subject, 'Polity');
      assert.strictEqual(linkedSchedule!.topic, 'Article 19 Freedoms');

      // Idempotent ensure call must not create duplicates
      const ensuredAgain = storageService.ensureRevisionScheduleForSyllabusTopic('plan-sync-1', 'Polity', completedTopic!);
      assert.strictEqual(ensuredAgain.id, linkedSchedule!.id);
      assert.strictEqual(storageService.getRevisionSchedules().length, 1);

      // 2. Completing Day 1 step (stepIndex 1) in Spaced Revisions mirrors R1 back to Syllabus
      storageService.markRevisionStepComplete(linkedSchedule!.id, 1, { notes: 'Revised cleanly' });
      const planAfterR1 = storageService.getSyllabusPlans().find((p) => p.id === 'plan-sync-1')!;
      const topicAfterR1 = planAfterR1.subjects[0].chapters[0].topics[0];
      assert.strictEqual(topicAfterR1.revision1.completed, true, 'Completing Day 1 revision must mark Syllabus R1');
      assert.strictEqual(topicAfterR1.revision2.completed, false, 'Syllabus R2 must remain false');

      // 3. Unmarking Day 1 step reverts R1 back to incomplete in Syllabus
      storageService.unmarkRevisionStepComplete(linkedSchedule!.id, 1);
      const planAfterUndo = storageService.getSyllabusPlans().find((p) => p.id === 'plan-sync-1')!;
      const topicAfterUndo = planAfterUndo.subjects[0].chapters[0].topics[0];
      assert.strictEqual(topicAfterUndo.revision1.completed, false, 'Unmarking Day 1 revision must clear Syllabus R1');

      // 4. Toggling R2 directly in Syllabus syncs forward to the 2nd post-Day-0 step (Day 3, stepIndex 2)
      storageService.toggleTopicRevision('plan-sync-1', 'top-art19', 2);
      const schedAfterToggle = storageService.findRevisionScheduleForSyllabusTopic('top-art19')!;
      const postLearnSteps = schedAfterToggle.steps.filter((s) => s.dayOffset > 0);
      assert.strictEqual(postLearnSteps[1].completed, true, 'Toggling Syllabus R2 must mark 2nd spaced revision step');
      assert.strictEqual(postLearnSteps[0].completed, false, '1st spaced revision step should stay unchanged');
    });
  });

  describe('Cloud Sync Validation for Syllabus Link Fields', () => {
    it('preserves syllabusPlanId and syllabusTopicId in validateAndSanitizeRevisionSchedules', () => {
      const result = validateAndSanitizeRevisionSchedules(
        [
          {
            id: 'rev-sync-1',
            subject: 'Quant',
            topic: 'Percentages',
            learnedDate: '2026-11-20',
            customIntervals: [0, 1, 3, 7, 14, 30],
            steps: [
              { stepIndex: 0, dayOffset: 0, label: 'Day 0', scheduledDate: '2026-11-20', completed: true },
              { stepIndex: 1, dayOffset: 1, label: 'Day 1', scheduledDate: '2026-11-21', completed: false },
            ],
            currentStepIndex: 1,
            nextRevisionDate: '2026-11-21',
            status: 'active',
            syllabusPlanId: 'plan-abc-123',
            syllabusTopicId: 'topic-xyz-456',
          },
        ],
        'user-42'
      );

      assert.strictEqual(result.valid, true);
      assert.strictEqual(result.items.length, 1);
      assert.strictEqual(result.items[0].syllabusPlanId, 'plan-abc-123');
      assert.strictEqual(result.items[0].syllabusTopicId, 'topic-xyz-456');
    });
  });
});
