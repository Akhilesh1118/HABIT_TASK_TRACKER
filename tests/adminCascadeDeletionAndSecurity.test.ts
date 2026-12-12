import test from 'node:test';
import assert from 'node:assert';
import { dbService } from '../server/services/dbService.ts';
import { userDeletionService } from '../server/services/userDeletionService.ts';
import type { Task, Habit, HabitCompletion, TaskCompletion, FocusSession } from '../src/types.ts';

test('Admin Cascade User Deletion & Security RBAC Suite', async (t) => {
  // Setup mock admin and target student
  const mockAdmin = {
    userId: 'admin_test_id_99',
    email: 'master.admin@platform.internal',
    name: 'Master Admin',
    role: 'admin' as const,
  };

  const studentTargetId = 'student_cascade_target_01';
  const otherStudentId = 'student_survivor_02';

  // Seed Admin into dbService
  dbService.saveUserAuth({
    id: mockAdmin.userId,
    email: mockAdmin.email,
    name: mockAdmin.name,
    passwordHash: 'hashed_admin_pass',
    role: 'admin',
    createdAt: new Date().toISOString(),
  });

  // Seed Target Student
  dbService.saveUserAuth({
    id: studentTargetId,
    email: 'target.student@domain.test',
    name: 'Target Student',
    passwordHash: 'hashed_student_pass',
    role: 'user',
    createdAt: new Date().toISOString(),
  });

  // Seed Survivor Student
  dbService.saveUserAuth({
    id: otherStudentId,
    email: 'survivor.student@domain.test',
    name: 'Survivor Student',
    passwordHash: 'hashed_survivor_pass',
    role: 'user',
    createdAt: new Date().toISOString(),
  });

  // Seed Target Student records across all collections
  const studentTasks: Task[] = [
    {
      id: 'task_target_1',
      userId: studentTargetId,
      title: 'Target Task 1',
      category: 'SSC CGL',
      date: '2026-11-03',
      completed: true,
      createdAt: new Date().toISOString(),
      updatedAt: new Date().toISOString(),
    },
    {
      id: 'task_target_2',
      userId: studentTargetId,
      title: 'Target Task 2',
      category: 'Technical',
      date: '2026-11-03',
      completed: false,
      createdAt: new Date().toISOString(),
      updatedAt: new Date().toISOString(),
    },
  ];

  const survivorTasks: Task[] = [
    {
      id: 'task_survivor_1',
      userId: otherStudentId,
      title: 'Survivor Task 1',
      category: 'SSC CGL',
      date: '2026-11-03',
      completed: true,
      createdAt: new Date().toISOString(),
      updatedAt: new Date().toISOString(),
    },
  ];

  const studentHabits: Habit[] = [
    {
      id: 'habit_target_1',
      userId: studentTargetId,
      name: 'Target Daily Reading',
      category: 'Personal Learning',
      frequency: 'daily',
      startDate: '2026-11-01',
      active: true,
      createdAt: new Date().toISOString(),
    },
  ];

  const survivorHabits: Habit[] = [
    {
      id: 'habit_survivor_1',
      userId: otherStudentId,
      name: 'Survivor Habit 1',
      category: 'Personal Learning',
      frequency: 'daily',
      startDate: '2026-11-01',
      active: true,
      createdAt: new Date().toISOString(),
    },
  ];

  const studentCompletions: HabitCompletion[] = [
    {
      id: 'comp_target_1',
      habitId: 'habit_target_1',
      userId: studentTargetId,
      date: '2026-11-03',
      completed: true,
    },
  ];

  const survivorCompletions: HabitCompletion[] = [
    {
      id: 'comp_survivor_1',
      habitId: 'habit_survivor_1',
      userId: otherStudentId,
      date: '2026-11-03',
      completed: true,
    },
  ];

  const studentFocusSessions: FocusSession[] = [
    {
      id: 'foc_target_1',
      userId: studentTargetId,
      taskTitle: 'Quant Speed Drill',
      actualSecondsSpent: 1800,
      targetFocusMinutes: 30,
      mode: '25/5',
      wasCompletedNaturally: true,
      date: '2026-11-03',
      startedAt: new Date().toISOString(),
      completedAt: new Date().toISOString(),
    },
  ];

  const survivorFocusSessions: FocusSession[] = [
    {
      id: 'foc_survivor_1',
      userId: otherStudentId,
      taskTitle: 'Reasoning Drill',
      actualSecondsSpent: 2400,
      targetFocusMinutes: 40,
      mode: 'custom',
      wasCompletedNaturally: true,
      date: '2026-11-03',
      startedAt: new Date().toISOString(),
      completedAt: new Date().toISOString(),
    },
  ];

  // Sync records accurately scoped per user into dbService
  dbService.syncTasks(studentTasks, studentTargetId);
  dbService.syncTasks(survivorTasks, otherStudentId);
  dbService.syncHabits(studentHabits, studentTargetId);
  dbService.syncHabits(survivorHabits, otherStudentId);
  dbService.syncHabitCompletions(studentCompletions, studentTargetId);
  dbService.syncHabitCompletions(survivorCompletions, otherStudentId);
  dbService.syncFocusSessions(studentFocusSessions, studentTargetId);
  dbService.syncFocusSessions(survivorFocusSessions, otherStudentId);
  dbService.syncUserDailyPriorities(studentTargetId, { '2026-11-03': ['task_target_1'] });
  dbService.syncUserDailyPriorities(otherStudentId, { '2026-11-03': ['task_survivor_1'] });
  dbService.syncUserDailyNotes(studentTargetId, { '2026-11-03': 'Study notes for target' });
  dbService.syncUserDailyNotes(otherStudentId, { '2026-11-03': 'Study notes for survivor' });

  await t.test('1. Self-deletion protection: Administrator cannot delete their own account', async () => {
    const result = await userDeletionService.cascadeDeleteUser(mockAdmin, mockAdmin.userId);
    assert.strictEqual(result.success, false, 'Self-deletion must be blocked');
    assert.strictEqual(result.statusCode, 400);
    assert.ok(result.error?.includes('Self-deletion'), 'Must return self-deletion error');
  });

  await t.test('2. Missing user deletion returns 404', async () => {
    const result = await userDeletionService.cascadeDeleteUser(mockAdmin, 'non_existent_user_999');
    assert.strictEqual(result.success, false);
    assert.strictEqual(result.statusCode, 404);
  });

  await t.test('3. Last active administrator protection: Cannot delete the only remaining admin', async () => {
    // Ensure mockAdmin is the only active admin for this test case
    const allUsers = dbService.getAllUsers();
    const otherAdmins = allUsers.filter((u) => u.id !== mockAdmin.userId && u.role === 'admin' && !u.isDeactivated);
    otherAdmins.forEach((u) => {
      dbService.adminToggleUserStatus(u.id, true, 'system@test.local');
    });

    try {
      const result = await userDeletionService.cascadeDeleteUser(
        { userId: 'different_admin', email: 'diff@admin.com', role: 'admin' },
        mockAdmin.userId
      );
      assert.strictEqual(result.success, false, 'Deletion of last admin must fail');
      assert.strictEqual(result.statusCode, 400);
      assert.ok(result.error?.includes('last remaining platform administrator'));
    } finally {
      // Restore other admins
      otherAdmins.forEach((u) => {
        dbService.adminToggleUserStatus(u.id, false, 'system@test.local');
      });
    }
  });

  await t.test('4. Full cascade deletion permanently purges all records of target user', async () => {
    const result = await userDeletionService.cascadeDeleteUser(mockAdmin, studentTargetId, '127.0.0.1');

    assert.strictEqual(result.success, true, 'Deletion must succeed');
    assert.strictEqual(result.statusCode, 200);
    assert.ok(result.deletionSummary, 'Must provide deletion summary');
    assert.strictEqual(result.deletionSummary.targetUserId, studentTargetId);

    // Verify Target User is completely gone from users
    const targetAfter = dbService.findUserById(studentTargetId);
    assert.strictEqual(targetAfter, undefined, 'Target user must not exist in dbService');

    // Verify Target Tasks are completely gone
    const targetTasksAfter = dbService.getTasks(studentTargetId);
    assert.strictEqual(targetTasksAfter.length, 0, 'Target tasks must be 0');

    // Verify Target Habits are completely gone
    const targetHabitsAfter = dbService.getHabits(studentTargetId);
    assert.strictEqual(targetHabitsAfter.length, 0, 'Target habits must be 0');

    // Verify Target Completions are completely gone
    const targetCompletionsAfter = dbService.getHabitCompletions(studentTargetId);
    assert.strictEqual(targetCompletionsAfter.length, 0, 'Target habit completions must be 0');

    // Verify Target Focus Sessions are completely gone
    const targetFocusAfter = dbService.getFocusSessions(studentTargetId);
    assert.strictEqual(targetFocusAfter.length, 0, 'Target focus sessions must be 0');

    // Verify Priorities and Notes are wiped
    const targetPrioritiesAfter = dbService.getUserDailyPriorities(studentTargetId);
    assert.deepStrictEqual(targetPrioritiesAfter, {}, 'Daily priorities must be empty');

    const targetNotesAfter = dbService.getUserDailyNotes(studentTargetId);
    assert.deepStrictEqual(targetNotesAfter, {}, 'Daily notes must be empty');

    // CRITICAL: Verify Survivor user records are completely untouched
    const survivorUser = dbService.findUserById(otherStudentId);
    assert.ok(survivorUser, 'Survivor user must remain intact');
    assert.strictEqual(survivorUser.email, 'survivor.student@domain.test');

    const survivorTasksAfter = dbService.getTasks(otherStudentId);
    assert.ok(survivorTasksAfter.length >= 1, 'Survivor tasks must remain intact');

    const survivorHabitsAfter = dbService.getHabits(otherStudentId);
    assert.ok(survivorHabitsAfter.length >= 1, 'Survivor habits must remain intact');

    const survivorFocusAfter = dbService.getFocusSessions(otherStudentId);
    assert.ok(survivorFocusAfter.length >= 1, 'Survivor focus sessions must remain intact');

    const survivorPriorities = dbService.getUserDailyPriorities(otherStudentId);
    assert.ok(survivorPriorities['2026-11-03']?.includes('task_survivor_1'), 'Survivor priorities must remain');
  });

  await t.test('5. Audit log is created and preserved permanently for deletion', async () => {
    const logs = dbService.getAuditLogs();
    assert.ok(logs.length > 0, 'Audit logs must exist');
    const deleteLog = logs.find(
      (l) => l.action === 'DELETE_USER_PERMANENT' && (l.targetUserId === studentTargetId || l.details.includes(studentTargetId) || l.details.includes('target.student@domain.test'))
    );
    assert.ok(deleteLog, 'DELETE_USER_PERMANENT audit log must be recorded');
    assert.strictEqual(deleteLog.status, 'SUCCESS');
    assert.strictEqual(deleteLog.adminEmail, mockAdmin.email);
  });
});
