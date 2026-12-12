import test from 'node:test';
import assert from 'node:assert';
import {
  validateAndSanitizeMockTests,
  validateAndSanitizeRevisionSchedules,
  validateAndSanitizeRevisionSubjects,
  validateAndSanitizeStreakProtection,
  validateAndSanitizeDailyStudyTargets,
} from '../server/utils/studySyncValidation.ts';
import { dbService } from '../server/services/dbService.ts';
import { userDeletionService } from '../server/services/userDeletionService.ts';
import type { MockTestRecord, TopicRevisionSchedule, StreakProtectionState, SyllabusPlan } from '../src/types.ts';

test('Task #1: Study Sync Validation & Security Hardening', async (t) => {
  await t.test('validateAndSanitizeMockTests stamps authenticated userId and rejects invalid entries', () => {
    const validRes = validateAndSanitizeMockTests(
      [
        {
          id: 'mt_1',
          userId: 'spoofed_other_user',
          date: '2026-11-20',
          title: 'SSC CGL Tier 1 Full Mock #4',
          examType: 'SSC CGL Tier 1',
          totalScore: 148.5,
          maxScore: 200,
          accuracy: 84,
          quantScore: 42,
          reasoningScore: 44,
          englishScore: 38.5,
          generalAwarenessScore: 24,
          timeSpentMinutes: 58,
          notes: 'Strong quant speed',
        },
      ],
      'auth_user_123'
    );

    assert.strictEqual(validRes.valid, true);
    assert.strictEqual(validRes.items.length, 1);
    assert.strictEqual(validRes.items[0].userId, 'auth_user_123');
    assert.strictEqual(validRes.items[0].totalScore, 148.5);
    assert.strictEqual(validRes.items[0].accuracy, 84);

    const invalidDate = validateAndSanitizeMockTests(
      [{ id: 'mt_bad', title: 'Bad Date', date: '2026-99-99', totalScore: 50, maxScore: 100 }],
      'auth_user_123'
    );
    assert.strictEqual(invalidDate.valid, false);

    const invalidType = validateAndSanitizeMockTests({ $ne: null }, 'auth_user_123');
    assert.strictEqual(invalidType.valid, false);
  });

  await t.test('validateAndSanitizeRevisionSchedules enforces ownership and sanitizes steps', () => {
    const res = validateAndSanitizeRevisionSchedules(
      [
        {
          id: 'rev_101',
          userId: 'attacker_id',
          subject: 'Quant',
          topic: 'Geometry Circles',
          learnedDate: '2026-11-18',
          customIntervals: [0, 1, 3, 7],
          steps: [
            { stepIndex: 0, dayOffset: 0, label: 'Day 0', scheduledDate: '2026-11-18', completed: true },
            { stepIndex: 1, dayOffset: 1, label: 'Day 1', scheduledDate: '2026-11-19', completed: false },
          ],
          currentStepIndex: 1,
          nextRevisionDate: '2026-11-19',
          status: 'active',
        },
      ],
      'owner_456'
    );

    assert.strictEqual(res.valid, true);
    assert.strictEqual(res.items.length, 1);
    assert.strictEqual(res.items[0].userId, 'owner_456');
    assert.strictEqual(res.items[0].totalRevisionsCompleted, 1);
    assert.strictEqual(res.items[0].steps.length, 2);

    const bad = validateAndSanitizeRevisionSchedules(
      [{ id: 'rev_bad', subject: 'Quant', topic: 'Test', learnedDate: 'invalid', steps: [] }],
      'owner_456'
    );
    assert.strictEqual(bad.valid, false);
  });

  await t.test('validateAndSanitizeRevisionSubjects deduplicates case-insensitively', () => {
    const res = validateAndSanitizeRevisionSubjects(['Quant', ' quant ', 'GK', '', 'English']);
    assert.strictEqual(res.valid, true);
    assert.deepStrictEqual(res.items, ['Quant', 'GK', 'English']);
  });

  await t.test('validateAndSanitizeStreakProtection prevents freeze inflation and strips bad dates', () => {
    const res = validateAndSanitizeStreakProtection({
      availableFreezes: 99,
      maxFreezes: 50,
      activeFreezeDate: '2026-11-25',
      frozenDates: ['2026-11-25', 'not-a-date', '2026-11-25'],
      recoveredDates: ['2026-11-10'],
      recoveredHistory: [
        {
          id: 'rec_1',
          recoveredDate: '2026-11-10',
          recoveredAt: '2026-11-11T10:00:00.000Z',
          previousStreak: 5,
          newStreak: 6,
          tasksCompletedCount: 3,
        },
        {
          id: 'rec_bad',
          recoveredDate: 'bad-date',
          recoveredAt: '2026-11-11T10:00:00.000Z',
          previousStreak: 5,
          newStreak: 6,
          tasksCompletedCount: 2,
        },
      ],
      lastMilestoneAwardedStreak: 7,
    });

    assert.strictEqual(res.valid, true);
    assert.ok(res.state);
    assert.strictEqual(res.state.maxFreezes, 2);
    assert.strictEqual(res.state.availableFreezes, 2);
    assert.deepStrictEqual(res.state.frozenDates, ['2026-11-25']);
    assert.strictEqual(res.state.recoveredHistory.length, 1);
  });

  await t.test('validateAndSanitizeDailyStudyTargets blocks operator/prototype keys and enforces numeric bounds', () => {
    const valid = validateAndSanitizeDailyStudyTargets({
      default: 6.5,
      '2026-11-25': 8,
    });
    assert.strictEqual(valid.valid, true);
    assert.deepStrictEqual(valid.targets, { default: 6.5, '2026-11-25': 8 });

    const badOperatorKey = validateAndSanitizeDailyStudyTargets({
      $ne: 5,
    });
    assert.strictEqual(badOperatorKey.valid, false);

    const outOfRange = validateAndSanitizeDailyStudyTargets({
      default: 40,
    });
    assert.strictEqual(outOfRange.valid, false);

    const protoPayload = JSON.parse('{"__proto__":{"polluted":true},"default":7}');
    const sanitizedProto = validateAndSanitizeDailyStudyTargets(protoPayload);
    assert.strictEqual(sanitizedProto.valid, true);
    assert.deepStrictEqual(sanitizedProto.targets, { default: 7 });
    assert.strictEqual(({} as Record<string, unknown>).polluted, undefined);
  });
});

test('Task #1: Multi-Device Cloud Persistence & Complete Cascade Deletion', async (t) => {
  const adminId = 'admin_sync_cascade_99';
  const targetUserId = 'user_cloud_sync_target_01';
  const survivorUserId = 'user_cloud_sync_survivor_02';

  dbService.saveUserAuth({
    id: adminId,
    email: 'admin.sync@platform.test',
    name: 'Sync Admin',
    passwordHash: 'hash_admin',
    role: 'admin',
    createdAt: new Date().toISOString(),
  });

  dbService.saveUserAuth({
    id: targetUserId,
    email: 'target.sync@platform.test',
    name: 'Target Sync User',
    passwordHash: 'hash_target',
    role: 'user',
    createdAt: new Date().toISOString(),
  });

  dbService.saveUserAuth({
    id: survivorUserId,
    email: 'survivor.sync@platform.test',
    name: 'Survivor Sync User',
    passwordHash: 'hash_survivor',
    role: 'user',
    createdAt: new Date().toISOString(),
  });

  const targetMockTests: MockTestRecord[] = [
    {
      id: 'mt_target_1',
      userId: targetUserId,
      date: '2026-11-20',
      title: 'Tier 1 Full Mock',
      examType: 'SSC CGL',
      totalScore: 152,
      maxScore: 200,
      accuracy: 86,
      createdAt: new Date().toISOString(),
    },
  ];
  const survivorMockTests: MockTestRecord[] = [
    {
      id: 'mt_survivor_1',
      userId: survivorUserId,
      date: '2026-11-20',
      title: 'Survivor Mock',
      examType: 'SSC CGL',
      totalScore: 165,
      maxScore: 200,
      accuracy: 90,
      createdAt: new Date().toISOString(),
    },
  ];

  const targetRevisions: TopicRevisionSchedule[] = [
    {
      id: 'rev_target_1',
      userId: targetUserId,
      subject: 'Quant',
      topic: 'Trigonometry',
      learnedDate: '2026-11-18',
      customIntervals: [0, 1, 3, 7],
      steps: [
        { stepIndex: 0, dayOffset: 0, label: 'Day 0', scheduledDate: '2026-11-18', completed: true },
        { stepIndex: 1, dayOffset: 1, label: 'Day 1', scheduledDate: '2026-11-19', completed: false },
      ],
      currentStepIndex: 1,
      nextRevisionDate: '2026-11-19',
      status: 'active',
      totalRevisionsCompleted: 1,
      createdAt: new Date().toISOString(),
      updatedAt: new Date().toISOString(),
    },
  ];
  const survivorRevisions: TopicRevisionSchedule[] = [
    {
      id: 'rev_survivor_1',
      userId: survivorUserId,
      subject: 'English',
      topic: 'Idioms',
      learnedDate: '2026-11-18',
      customIntervals: [0, 1, 3],
      steps: [
        { stepIndex: 0, dayOffset: 0, label: 'Day 0', scheduledDate: '2026-11-18', completed: true },
      ],
      currentStepIndex: 0,
      status: 'completed',
      totalRevisionsCompleted: 1,
      createdAt: new Date().toISOString(),
      updatedAt: new Date().toISOString(),
    },
  ];

  const targetStreak: StreakProtectionState = {
    availableFreezes: 2,
    maxFreezes: 2,
    activeFreezeDate: '2026-11-24',
    frozenDates: ['2026-11-24'],
    lastFreezeUsedAt: '2026-11-24T10:00:00.000Z',
    lastRecoveryAt: null,
    recoveryCooldownDays: 14,
    recoveredDates: [],
    recoveredHistory: [],
    lastMilestoneAwardedStreak: 7,
  };

  const targetPlan: SyllabusPlan = {
    id: 'syl_target_1',
    userId: targetUserId,
    ownerUserId: targetUserId,
    title: 'Target Syllabus',
    targetExam: 'SSC CGL',
    description: 'Target plan',
    subjects: [],
    isDefault: true,
    createdAt: new Date().toISOString(),
    updatedAt: new Date().toISOString(),
  };

  const survivorPlan: SyllabusPlan = {
    id: 'syl_survivor_1',
    userId: survivorUserId,
    ownerUserId: survivorUserId,
    title: 'Survivor Syllabus',
    targetExam: 'SSC CGL',
    description: 'Survivor plan',
    subjects: [],
    isDefault: true,
    createdAt: new Date().toISOString(),
    updatedAt: new Date().toISOString(),
  };

  await t.test('dbService persists and isolates all 5 newly cloud-synced study modules per user', () => {
    dbService.syncUserMockTests(targetUserId, targetMockTests);
    dbService.syncUserMockTests(survivorUserId, survivorMockTests);

    dbService.syncUserRevisionSchedules(targetUserId, targetRevisions);
    dbService.syncUserRevisionSchedules(survivorUserId, survivorRevisions);

    dbService.syncUserRevisionSubjects(targetUserId, ['Quant', 'Polity']);
    dbService.syncUserRevisionSubjects(survivorUserId, ['English', 'History']);

    dbService.syncUserStreakProtection(targetUserId, targetStreak);
    dbService.syncUserDailyStudyTargets(targetUserId, { default: 6, '2026-11-25': 7.5 });
    dbService.syncUserDailyStudyTargets(survivorUserId, { default: 4 });

    dbService.saveSyllabusPlan(targetUserId, targetPlan);
    dbService.saveSyllabusPlan(survivorUserId, survivorPlan);

    assert.strictEqual(dbService.getMockTests(targetUserId).length, 1);
    assert.strictEqual(dbService.getRevisionSchedules(targetUserId).length, 1);
    assert.deepStrictEqual(dbService.getUserRevisionSubjects(targetUserId), ['Quant', 'Polity']);
    assert.strictEqual(dbService.getUserStreakProtection(targetUserId)?.availableFreezes, 2);
    assert.strictEqual(dbService.getUserDailyStudyTargets(targetUserId)['2026-11-25'], 7.5);
    assert.strictEqual(dbService.hasUserPersistedStudyModules(targetUserId), true);
  });

  await t.test('cascadeDeleteUser purges target syllabus plans, mock tests, revisions, and preferences without touching survivor', async () => {
    const adminActor = {
      userId: adminId,
      email: 'admin.sync@platform.test',
      name: 'Sync Admin',
      role: 'admin' as const,
    };

    const result = await userDeletionService.cascadeDeleteUser(adminActor, targetUserId, '127.0.0.1');

    assert.strictEqual(result.success, true, result.error || 'Expected cascadeDeleteUser to succeed');
    assert.ok(result.deletionSummary);
    assert.strictEqual(result.deletionSummary.deletedCounts.syllabusPlans, 1);
    assert.strictEqual(result.deletionSummary.deletedCounts.mockTests, 1);
    assert.strictEqual(result.deletionSummary.deletedCounts.revisionSchedules, 1);

    // Target user's study modules must be completely purged
    assert.strictEqual(dbService.getMockTests(targetUserId).length, 0);
    assert.strictEqual(dbService.getRevisionSchedules(targetUserId).length, 0);
    assert.strictEqual(dbService.getUserRevisionSubjects(targetUserId), undefined);
    assert.strictEqual(dbService.getUserStreakProtection(targetUserId), null);
    assert.deepStrictEqual(dbService.getUserDailyStudyTargets(targetUserId), {});
    assert.strictEqual(dbService.getSyllabusPlans(targetUserId).length, 0);
    assert.strictEqual(dbService.hasUserPersistedStudyModules(targetUserId), false);

    // Survivor user's study modules must remain untouched
    assert.strictEqual(dbService.getMockTests(survivorUserId).length, 1);
    assert.strictEqual(dbService.getRevisionSchedules(survivorUserId).length, 1);
    assert.deepStrictEqual(dbService.getUserRevisionSubjects(survivorUserId), ['English', 'History']);
    assert.strictEqual(dbService.getUserDailyStudyTargets(survivorUserId).default, 4);
    assert.strictEqual(dbService.getSyllabusPlans(survivorUserId).length, 1);

    // Clean up test fixtures from dbService
    await userDeletionService.cascadeDeleteUser(adminActor, survivorUserId, '127.0.0.1');
    dbService.cascadePruneUserData([adminId, 'admin.sync@platform.test']);
  });
});
