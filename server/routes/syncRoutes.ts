import express, { type Request, type Response } from 'express';
import mongoose from 'mongoose';
import { requireAuth } from '../middleware/authMiddleware.ts';
import {
  TaskModel,
  HabitModel,
  HabitCompletionModel,
  TaskCompletionModel,
  FocusSessionModel,
  UserCategoryModel,
  MockTestModel,
  RevisionScheduleModel,
} from '../models/HabitData.ts';
import { UserModel } from '../models/User.ts';
import { isValidDateKey, validateSyncCompletionDates, validateTaskCompletionSync } from '../utils/dateValidation.ts';
import { isValidDailyPriorities } from '../utils/dailyPriorities.ts';
import {
  validateAndSanitizeMockTests,
  validateAndSanitizeRevisionSchedules,
  validateAndSanitizeRevisionSubjects,
  validateAndSanitizeStreakProtection,
  validateAndSanitizeDailyStudyTargets,
} from '../utils/studySyncValidation.ts';
import { dbService, getTodayISTStr } from '../services/dbService.ts';
import {
  DatabasePersistenceError,
  classifyMongoPersistenceError,
  ensureAuthoritativeMongoReady,
  sendMongoPersistenceError,
} from '../utils/mongoPersistence.ts';
import type {
  Task,
  Habit,
  HabitCompletion,
  TaskCompletion,
  FocusSession,
  CategoryItem,
  MockTestRecord,
  TopicRevisionSchedule,
  StreakProtectionState,
} from '../../src/types.ts';

export const syncRouter = express.Router();

// Private user sync payloads must never be cached by browsers, proxies, or CDNs
syncRouter.use((_req, res, next) => {
  res.setHeader('Cache-Control', 'no-store, no-cache, must-revalidate, private');
  res.setHeader('Pragma', 'no-cache');
  next();
});

function sanitizeSyncRecord<T extends Record<string, any>>(record: T): Record<string, any> {
  if (!record || typeof record !== 'object' || Array.isArray(record)) return {};
  const clean: Record<string, any> = {};
  for (const [key, value] of Object.entries(record)) {
    if (
      key.startsWith('$') ||
      key === '_id' ||
      key === '__v' ||
      key === '__proto__' ||
      key === 'constructor' ||
      key === 'prototype'
    ) {
      continue;
    }
    clean[key] = value;
  }
  return clean;
}

// GET /api/sync - Retrieve authoritative data directly from MongoDB
syncRouter.get('/', requireAuth, async (req: Request, res: Response) => {
  try {
    const authUser = (req as any).user;
    const userId = authUser.userId;
    const isAdmin = authUser.role === 'admin';
    let tasks: Task[] = [];
    let habits: Habit[] = [];
    let habitCompletions: HabitCompletion[] = [];
    let taskCompletions: TaskCompletion[] = [];
    let focusSessions: FocusSession[] = [];
    let dailyPriorities: Record<string, string[]> = {};
    let dailyNotes: Record<string, string> = {};
    let categories: CategoryItem[] = [];
    let mockTests: MockTestRecord[] = [];
    let revisionSchedules: TopicRevisionSchedule[] = [];
    let revisionSubjects: string[] | undefined = undefined;
    let streakProtection: StreakProtectionState | null = null;
    let dailyStudyTargets: Record<string, number> = {};
    let studyModulesPersisted = false;

    let priorityOwner: any = null;

    const useMongo = await ensureAuthoritativeMongoReady('GET /api/sync');

    if (useMongo) {
      try {
        const legacyIds = [null, '', 'default_user', 'usr_admin', '6aaa82ad324e4764b161c6dd'];
        const userFilter = isAdmin
          ? {
              $or: [
                { userId },
                { userId: { $in: legacyIds } },
                { userId: { $exists: false } },
              ],
            }
          : { userId };
        const userDocFilter = mongoose.Types.ObjectId.isValid(userId) ? { _id: userId } : { id: userId };

        const [mTasks, mHabits, mCompletions, mTaskCompletions, mFocus, mCategories, mMocks, mRevs, mUserDoc] = await Promise.all([
          TaskModel.find(userFilter).select('-_id -__v').sort({ createdAt: -1 }).lean(),
          HabitModel.find(userFilter).select('-_id -__v').sort({ createdAt: 1 }).lean(),
          HabitCompletionModel.find(userFilter).select('-_id -__v').lean(),
          TaskCompletionModel.find(userFilter).select('-_id -__v').lean(),
          FocusSessionModel.find(userFilter).select('-_id -__v').sort({ startedAt: -1 }).lean(),
          UserCategoryModel.find({ userId }).select('-_id -__v').sort({ createdAt: 1 }).lean(),
          MockTestModel.find({ userId }).select('-_id -__v').sort({ date: -1, createdAt: -1 }).lean(),
          RevisionScheduleModel.find({ userId }).select('-_id -__v').sort({ updatedAt: -1 }).lean(),
          UserModel.findOne(userDocFilter)
            .select('dailyPriorities dailyNotes revisionSubjects streakProtection dailyStudyTargets studyModulesPersisted')
            .lean(),
        ]);
        priorityOwner = mUserDoc;
        tasks = (mTasks as any[]).map((t) => ({
          ...t,
          scheduledDate: t.scheduledDate || t.date || t.dueDate || (t.createdAt ? String(t.createdAt).split('T')[0] : ''),
          status: t.status || (t.completed ? 'completed' : 'pending'),
          completed: Boolean(t.completed || t.status === 'completed'),
          completedAt: t.completedAt || (t.completed ? t.updatedAt || t.createdAt : null),
        }));
        habits = mHabits as any[];
        habitCompletions = mCompletions as any[];
        taskCompletions = mTaskCompletions as any[];
        focusSessions = mFocus as any[];
        mockTests = mMocks as any[];
        revisionSchedules = mRevs as any[];
        if (mCategories && mCategories.length > 0) {
          categories = (mCategories as any[]).map((c) => ({
            id: c.id,
            name: c.name,
            icon: c.icon || '🏷️',
            color: c.color || '#7c3aed',
            isDefault: Boolean(c.isDefault),
          }));
        } else {
          // No categories in UserCategoryModel: check if user has tasks/habits (older user)
          const entityCats = new Set<string>();
          tasks.forEach((t) => { if (t.category && t.category.trim()) entityCats.add(t.category.trim()); });
          habits.forEach((h) => { if (h.category && h.category.trim()) entityCats.add(h.category.trim()); });

          if (entityCats.size > 0) {
            const catMap = new Map<string, CategoryItem>();
            catMap.set('personal learning', {
              id: 'cat_personal_learning',
              name: 'Personal Learning',
              icon: '📖',
              color: '#7c3aed',
              isDefault: true,
            });
            entityCats.forEach((name) => {
              const norm = name.toLowerCase().trim();
              if (!catMap.has(norm)) {
                catMap.set(norm, {
                  id: 'cat_' + norm.replace(/[^a-z0-9]/g, '_'),
                  name: name.trim(),
                  icon: '🏷️',
                  color: '#6366f1',
                  isDefault: false,
                });
              }
            });
            categories = Array.from(catMap.values());
          } else {
            // New user: ONLY Personal Learning
            categories = [
              { id: 'cat_personal_learning', name: 'Personal Learning', icon: '📖', color: '#7c3aed', isDefault: true },
            ];
          }

          if (userId && categories.length > 0) {
            const catOps = categories.map((cat) => ({
              updateOne: {
                filter: { userId, name: cat.name },
                update: {
                  $setOnInsert: { id: cat.id },
                  $set: { icon: cat.icon, color: cat.color, isDefault: cat.isDefault },
                },
                upsert: true,
              },
            }));
            (UserCategoryModel as any).bulkWrite(catOps).catch(() => {});
            dbService.saveCategories(userId, categories);
          }
        }

        // Only run legacy migration writes if unowned legacy records actually exist for admin
        if (isAdmin) {
          const hasLegacy = (docs: any[]) => docs.some((d) => !d.userId || d.userId !== userId);
          const migrationOps: Promise<unknown>[] = [];
          if (hasLegacy(mTasks as any[])) {
            migrationOps.push(TaskModel.updateMany({ userId: { $in: legacyIds } }, { $set: { userId } }));
          }
          if (hasLegacy(mHabits as any[])) {
            migrationOps.push(HabitModel.updateMany({ userId: { $in: legacyIds } }, { $set: { userId } }));
          }
          if (hasLegacy(mCompletions as any[])) {
            migrationOps.push(HabitCompletionModel.updateMany({ userId: { $in: legacyIds } }, { $set: { userId } }));
          }
          if (hasLegacy(mTaskCompletions as any[])) {
            migrationOps.push(TaskCompletionModel.updateMany({ userId: { $in: legacyIds } }, { $set: { userId } }));
          }
          if (hasLegacy(mFocus as any[])) {
            migrationOps.push(FocusSessionModel.updateMany({ userId: { $in: legacyIds } }, { $set: { userId } }));
          }
          if (migrationOps.length > 0) {
            await Promise.all(migrationOps);
          }
        }
      } catch (err: any) {
        throw classifyMongoPersistenceError(err, 'GET /api/sync');
      }
    } else {
      tasks = dbService.getTasks(userId);
      habits = dbService.getHabits(userId);
      habitCompletions = dbService.getHabitCompletions(userId);
      taskCompletions = dbService.getTaskCompletions(userId);
      focusSessions = dbService.getFocusSessions(userId);
      categories = dbService.getCategories(userId);
      mockTests = dbService.getMockTests(userId);
      revisionSchedules = dbService.getRevisionSchedules(userId);
    }

    let userDailyNotes = dbService.getUserDailyNotes(userId);
    revisionSubjects = dbService.getUserRevisionSubjects(userId);
    streakProtection = dbService.getUserStreakProtection(userId);
    dailyStudyTargets = dbService.getUserDailyStudyTargets(userId);
    studyModulesPersisted =
      dbService.hasUserPersistedStudyModules(userId) ||
      mockTests.length > 0 ||
      revisionSchedules.length > 0;

    if (priorityOwner) {
      if (priorityOwner.dailyPriorities && typeof priorityOwner.dailyPriorities === 'object') {
        dailyPriorities = { ...dbService.getUserDailyPriorities(userId), ...priorityOwner.dailyPriorities };
      } else {
        dailyPriorities = dbService.getUserDailyPriorities(userId);
      }
      if (priorityOwner.dailyNotes && typeof priorityOwner.dailyNotes === 'object') {
        for (const [date, text] of Object.entries(priorityOwner.dailyNotes)) {
          if (typeof text === 'string' && text.trim().length > 0) {
            userDailyNotes[date] = text;
          } else if (!userDailyNotes[date]) {
            userDailyNotes[date] = text as string;
          }
        }
        dbService.syncUserDailyNotes(userId, userDailyNotes);
      }
      if (Array.isArray(priorityOwner.revisionSubjects)) {
        revisionSubjects = priorityOwner.revisionSubjects;
      }
      if (priorityOwner.streakProtection && typeof priorityOwner.streakProtection === 'object') {
        streakProtection = priorityOwner.streakProtection as StreakProtectionState;
      }
      if (priorityOwner.dailyStudyTargets && typeof priorityOwner.dailyStudyTargets === 'object') {
        dailyStudyTargets = { ...dailyStudyTargets, ...priorityOwner.dailyStudyTargets };
      }
      if (priorityOwner.studyModulesPersisted) {
        studyModulesPersisted = true;
      }
    } else {
      dailyPriorities = dbService.getUserDailyPriorities(userId);
    }
    dailyNotes = userDailyNotes;

    return res.json({
      success: true,
      tasks,
      habits,
      habitCompletions,
      taskCompletions,
      focusSessions,
      dailyPriorities,
      dailyNotes,
      dailyPrioritiesPersisted: true,
      dailyNotesPersisted: true,
      categories,
      mockTests,
      revisionSchedules,
      revisionSubjects,
      streakProtection,
      dailyStudyTargets,
      studyModulesPersisted,
      source: useMongo ? 'mongodb' : 'local_fallback',
    });
  } catch (err: any) {
    if (err instanceof DatabasePersistenceError) {
      return sendMongoPersistenceError(res, err);
    }
    return res.status(500).json({
      success: false,
      error: err?.message || 'Failed to fetch sync state',
    });
  }
});

// POST /api/sync - Synchronize data with authoritative deletion of removed items
syncRouter.post('/', requireAuth, async (req: Request, res: Response) => {
  try {
    const userId = (req as any).user.userId;
    let body = req.body;
    if (typeof body === 'string') {
      try {
        body = JSON.parse(body);
      } catch {
        body = null;
      }
    } else if (Buffer.isBuffer(body)) {
      try {
        body = JSON.parse(body.toString('utf8'));
      } catch {
        body = null;
      }
    }

    if (!body || typeof body !== 'object' || Array.isArray(body)) {
      const safeUserId = userId ? `${userId.slice(0, 8)}...` : 'unknown';
      console.warn('[SyncRoutes POST Validation Failed: Invalid Body]', {
        contentType: req.headers['content-type'] || 'unknown',
        bodyType: typeof req.body,
        user: safeUserId,
      });
      return res.status(400).json({
        success: false,
        error: 'Invalid or missing sync payload. Expected JSON object with tasks, habits, habitCompletions, or taskCompletions.',
      });
    }

    const {
      tasks,
      habits,
      habitCompletions,
      taskCompletions,
      focusSessions,
      dailyPriorities,
      dailyNotes,
      categories,
      mockTests,
      revisionSchedules,
      revisionSubjects,
      streakProtection,
      dailyStudyTargets,
    } = body;

    const hasTasks = Array.isArray(tasks);
    const hasHabits = Array.isArray(habits);
    const hasCompletions = Array.isArray(habitCompletions);
    const hasTaskCompletions = Array.isArray(taskCompletions);
    const hasFocus = Array.isArray(focusSessions);
    const hasPriorities = dailyPriorities !== undefined && typeof dailyPriorities === 'object' && !Array.isArray(dailyPriorities);
    const hasNotes = dailyNotes !== undefined && typeof dailyNotes === 'object' && !Array.isArray(dailyNotes);
    const hasCategories = Array.isArray(categories);
    const hasMockTests = mockTests !== undefined;
    const hasRevisionSchedules = revisionSchedules !== undefined;
    const hasRevisionSubjects = revisionSubjects !== undefined;
    const hasStreakProtection = streakProtection !== undefined && streakProtection !== null;
    const hasDailyStudyTargets = dailyStudyTargets !== undefined && dailyStudyTargets !== null;

    if (
      !hasTasks &&
      !hasHabits &&
      !hasCompletions &&
      !hasTaskCompletions &&
      !hasFocus &&
      !hasPriorities &&
      !hasNotes &&
      !hasCategories &&
      !hasMockTests &&
      !hasRevisionSchedules &&
      !hasRevisionSubjects &&
      !hasStreakProtection &&
      !hasDailyStudyTargets
    ) {
      return res.status(400).json({
        success: false,
        error: 'Malformed sync payload: at least one valid sync field must be provided.',
      });
    }
    if (hasPriorities && !isValidDailyPriorities(dailyPriorities)) {
      return res.status(400).json({ success: false, error: 'Daily priorities must map valid YYYY-MM-DD dates to arrays of up to three task IDs.' });
    }
    if (hasNotes && !Object.entries(dailyNotes).every(([date, notes]) => isValidDateKey(date) && typeof notes === 'string')) {
      return res.status(400).json({ success: false, error: 'Daily notes must map valid YYYY-MM-DD dates to text.' });
    }

    let sanitizedMockTests: MockTestRecord[] = [];
    if (hasMockTests) {
      const check = validateAndSanitizeMockTests(mockTests, userId);
      if (!check.valid) return res.status(400).json({ success: false, error: check.error });
      sanitizedMockTests = check.items;
    }

    let sanitizedRevisionSchedules: TopicRevisionSchedule[] = [];
    if (hasRevisionSchedules) {
      const check = validateAndSanitizeRevisionSchedules(revisionSchedules, userId);
      if (!check.valid) return res.status(400).json({ success: false, error: check.error });
      sanitizedRevisionSchedules = check.items;
    }

    let sanitizedRevisionSubjects: string[] = [];
    if (hasRevisionSubjects) {
      const check = validateAndSanitizeRevisionSubjects(revisionSubjects);
      if (!check.valid) return res.status(400).json({ success: false, error: check.error });
      sanitizedRevisionSubjects = check.items;
    }

    let sanitizedStreakProtection: StreakProtectionState | undefined;
    if (hasStreakProtection) {
      const check = validateAndSanitizeStreakProtection(streakProtection);
      if (!check.valid) return res.status(400).json({ success: false, error: check.error });
      sanitizedStreakProtection = check.state;
    }

    let sanitizedDailyStudyTargets: Record<string, number> | undefined;
    if (hasDailyStudyTargets) {
      const check = validateAndSanitizeDailyStudyTargets(dailyStudyTargets);
      if (!check.valid) return res.status(400).json({ success: false, error: check.error });
      sanitizedDailyStudyTargets = check.targets;
    }

    const todayIST = getTodayISTStr();
    const mongoReady = await ensureAuthoritativeMongoReady('POST /api/sync');
    let existingTasksForValidation: any[] = [];
    let existingHabitCompletions: any[] = [];
    let existingTaskCompletions: any[] = [];
    try {
      [existingTasksForValidation, existingHabitCompletions, existingTaskCompletions] = await Promise.all([
        hasTasks
          ? (mongoReady
              ? (TaskModel.find({ userId }).select('id date scheduledDate completed status completedAt').lean() as Promise<any[]>)
              : Promise.resolve(dbService.getTasks(userId)))
          : Promise.resolve([] as any[]),
        hasCompletions
          ? (mongoReady
              ? (HabitCompletionModel.find({ userId }).select('habitId date completed').lean() as Promise<any[]>)
              : Promise.resolve(dbService.getHabitCompletions(userId)))
          : Promise.resolve([] as any[]),
        hasTaskCompletions
          ? (mongoReady
              ? (TaskCompletionModel.find({ userId }).select('taskId date completed completedAt').lean() as Promise<any[]>)
              : Promise.resolve(dbService.getTaskCompletions(userId)))
          : Promise.resolve([] as any[]),
      ]);
    } catch (readErr: any) {
      if (mongoReady) {
        throw classifyMongoPersistenceError(readErr, 'POST /api/sync:validation_read');
      }
      throw readErr;
    }
    if (!validateTaskCompletionSync(hasTasks ? tasks : undefined, existingTasksForValidation, todayIST) ||
        !validateSyncCompletionDates(hasCompletions ? habitCompletions : undefined, existingHabitCompletions, (c: HabitCompletion) => `${c.habitId}_${c.date}`, todayIST) ||
        !validateSyncCompletionDates(hasTaskCompletions ? taskCompletions : undefined, existingTaskCompletions, (c: TaskCompletion) => `${c.taskId}_${c.date}`, todayIST)) {
      return res.status(400).json({ success: false, error: 'Sync cannot add or change completion records outside today.' });
    }

    // 1. Authoritative synchronization in MongoDB (batched in parallel for minimal Atlas latency)
    const dailyPrioritiesPersisted = hasPriorities;
    const dailyNotesPersisted = hasNotes;
    const hasAnyStudyModuleUpdate =
      hasMockTests ||
      hasRevisionSchedules ||
      hasRevisionSubjects ||
      hasStreakProtection ||
      hasDailyStudyTargets;

    if (mongoReady) {
      try {
        const writePromises: Promise<unknown>[] = [];

        // Tasks - Non-destructive upsert of incoming tasks
        if (hasTasks && tasks.length > 0) {
          const taskOps = tasks.map((task: Task) => {
            const cleanTask = sanitizeSyncRecord(task as any);
            const scheduledDate = cleanTask.scheduledDate || cleanTask.date || cleanTask.dueDate || (cleanTask.createdAt ? String(cleanTask.createdAt).split('T')[0] : '');
            const isCompleted = Boolean(cleanTask.completed || cleanTask.status === 'completed');
            const status = cleanTask.status || (isCompleted ? 'completed' : 'pending');
            const completedAt = isCompleted ? (cleanTask.completedAt || new Date().toISOString()) : null;
            return {
              updateOne: {
                filter: { id: cleanTask.id, userId },
                update: {
                  $set: {
                    ...cleanTask,
                    scheduledDate,
                    date: scheduledDate,
                    status,
                    completed: isCompleted,
                    completedAt,
                    userId,
                  },
                },
                upsert: true,
              },
            };
          });
          writePromises.push((TaskModel as any).bulkWrite(taskOps, { ordered: false }));
        }

        // Habits - Non-destructive upsert of incoming habits
        if (Array.isArray(habits) && habits.length > 0) {
          const habitOps = habits.map((habit: Habit) => {
            const cleanHabit = sanitizeSyncRecord(habit as any);
            return {
              updateOne: {
                filter: { id: cleanHabit.id, userId },
                update: { $set: { ...cleanHabit, userId } },
                upsert: true,
              },
            };
          });
          writePromises.push((HabitModel as any).bulkWrite(habitOps, { ordered: false }));
        }

        // Habit Completions - Non-destructive upsert of incoming habit completions
        if (Array.isArray(habitCompletions) && habitCompletions.length > 0) {
          const validHabitComps = habitCompletions.filter((comp: HabitCompletion) => !comp.completed || comp.date <= todayIST);
          if (validHabitComps.length > 0) {
            const compOps = validHabitComps.map((comp: HabitCompletion) => {
              const cleanComp = sanitizeSyncRecord(comp as any);
              return {
                updateOne: {
                  filter: { habitId: cleanComp.habitId, date: cleanComp.date, userId },
                  update: { $set: { ...cleanComp, userId } },
                  upsert: true,
                },
              };
            });
            writePromises.push((HabitCompletionModel as any).bulkWrite(compOps, { ordered: false }));
          }
        }

        // Task Completions - Non-destructive upsert of incoming date-specific task completions
        if (Array.isArray(taskCompletions) && taskCompletions.length > 0) {
          const validTaskComps = taskCompletions.filter((comp: TaskCompletion) => !comp.completed || comp.date <= todayIST);
          if (validTaskComps.length > 0) {
            const taskCompOps = validTaskComps.map((comp: TaskCompletion) => {
              const cleanComp = sanitizeSyncRecord(comp as any);
              return {
                updateOne: {
                  filter: { taskId: cleanComp.taskId, date: cleanComp.date, userId },
                  update: { $set: { ...cleanComp, userId } },
                  upsert: true,
                },
              };
            });
            writePromises.push((TaskCompletionModel as any).bulkWrite(taskCompOps, { ordered: false }));
          }
        }

        // Focus Sessions - authoritative upsert preserving all user history (excluding future dates)
        if (Array.isArray(focusSessions) && focusSessions.length > 0) {
          const validSessions = focusSessions.filter((session: FocusSession) => !session.date || session.date <= todayIST);
          if (validSessions.length > 0) {
            const userPrefix = (userId || 'usr').replace(/[^a-zA-Z0-9_-]/g, '_');
            const focusOps = validSessions.map((session: FocusSession) => {
              const cleanSession = sanitizeSyncRecord(session as any);
              const sessionId = cleanSession.id && cleanSession.id.startsWith('foc_yest_') && !cleanSession.id.includes(userPrefix)
                ? `${cleanSession.id}_${userPrefix}`
                : cleanSession.id;
              return {
                updateOne: {
                  filter: { id: sessionId, userId },
                  update: { $set: { ...cleanSession, id: sessionId, userId } },
                  upsert: true,
                },
              };
            });
            writePromises.push(
              (FocusSessionModel as any).bulkWrite(focusOps, { ordered: false }).catch((focusErr: any) => {
                if (focusErr?.code === 11000 || focusErr?.message?.includes('E11000')) {
                  console.warn('[SyncRoutes] Duplicate key warning handled gracefully for focus sessions:', focusErr?.message);
                } else {
                  throw focusErr;
                }
              })
            );
          }
        }

        // Categories - Authoritative replace of user's categories in MongoDB
        if (hasCategories) {
          writePromises.push(
            (async () => {
              await UserCategoryModel.deleteMany({ userId });
              if (categories.length > 0) {
                await UserCategoryModel.insertMany(
                  categories.map((c: any) => ({
                    id: c.id,
                    userId,
                    name: c.name,
                    icon: c.icon || '🏷️',
                    color: c.color || '#7c3aed',
                    isDefault: Boolean(c.isDefault),
                  }))
                );
              }
            })()
          );
        }

        // Mock Tests - Authoritative upsert + prune deleted records for this user
        if (hasMockTests) {
          writePromises.push(
            (async () => {
              const incomingIds = sanitizedMockTests.map((m) => m.id);
              if (sanitizedMockTests.length > 0) {
                const mockOps = sanitizedMockTests.map((mock) => ({
                  updateOne: {
                    filter: { id: mock.id, userId },
                    update: { $set: { ...mock, userId } },
                    upsert: true,
                  },
                }));
                await (MockTestModel as any).bulkWrite(mockOps, { ordered: false });
              }
              await MockTestModel.deleteMany({ userId, id: { $nin: incomingIds } });
            })()
          );
        }

        // Spaced Revision Schedules - Authoritative upsert + prune deleted schedules for this user
        if (hasRevisionSchedules) {
          writePromises.push(
            (async () => {
              const incomingIds = sanitizedRevisionSchedules.map((r) => r.id);
              if (sanitizedRevisionSchedules.length > 0) {
                const revOps = sanitizedRevisionSchedules.map((sched) => ({
                  updateOne: {
                    filter: { id: sched.id, userId },
                    update: { $set: { ...sched, userId } },
                    upsert: true,
                  },
                }));
                await (RevisionScheduleModel as any).bulkWrite(revOps, { ordered: false });
              }
              await RevisionScheduleModel.deleteMany({ userId, id: { $nin: incomingIds } });
            })()
          );
        }

        // Consolidated single UserModel update for priorities, notes, and study module state
        const userSetFields: Record<string, unknown> = {};
        if (hasPriorities) {
          for (const [date, priorityIds] of Object.entries(dailyPriorities)) {
            if (Array.isArray(priorityIds)) {
              userSetFields[`dailyPriorities.${date}`] = priorityIds;
            }
          }
        }
        if (hasNotes) {
          for (const [date, noteText] of Object.entries(dailyNotes)) {
            if (typeof noteText === 'string') {
              userSetFields[`dailyNotes.${date}`] = noteText;
            }
          }
        }
        if (hasAnyStudyModuleUpdate) {
          userSetFields.studyModulesPersisted = true;
          if (hasRevisionSubjects) userSetFields.revisionSubjects = sanitizedRevisionSubjects;
          if (hasStreakProtection && sanitizedStreakProtection) {
            userSetFields.streakProtection = sanitizedStreakProtection;
          }
          if (hasDailyStudyTargets && sanitizedDailyStudyTargets) {
            for (const [k, v] of Object.entries(sanitizedDailyStudyTargets)) {
              userSetFields[`dailyStudyTargets.${k}`] = v;
            }
          }
        }
        if (Object.keys(userSetFields).length > 0) {
          const userDocFilter = mongoose.Types.ObjectId.isValid(userId)
            ? { _id: new mongoose.Types.ObjectId(userId) }
            : { id: userId };
          writePromises.push(UserModel.updateOne(userDocFilter, { $set: userSetFields }));
        }

        if (writePromises.length > 0) {
          await Promise.all(writePromises);
        }
      } catch (mongoErr: any) {
        throw classifyMongoPersistenceError(mongoErr, 'POST /api/sync');
      }
    }

    // 2. Keep local dbService mirror in sync ONLY after authoritative persistence succeeds
    if (hasPriorities) dbService.syncUserDailyPriorities(userId, dailyPriorities);
    if (hasNotes) dbService.syncUserDailyNotes(userId, dailyNotes);
    if (hasMockTests) dbService.syncUserMockTests(userId, sanitizedMockTests);
    if (hasRevisionSchedules) dbService.syncUserRevisionSchedules(userId, sanitizedRevisionSchedules);
    if (hasRevisionSubjects) dbService.syncUserRevisionSubjects(userId, sanitizedRevisionSubjects);
    if (hasStreakProtection && sanitizedStreakProtection) {
      dbService.syncUserStreakProtection(userId, sanitizedStreakProtection);
    }
    if (hasDailyStudyTargets && sanitizedDailyStudyTargets) {
      dbService.syncUserDailyStudyTargets(userId, sanitizedDailyStudyTargets);
    }

    const syncPayload: any = {};
    if (hasTasks) syncPayload.tasks = tasks;
    if (hasHabits) syncPayload.habits = habits;
    if (hasCompletions) syncPayload.habitCompletions = habitCompletions;
    if (hasTaskCompletions) syncPayload.taskCompletions = taskCompletions;
    if (hasPriorities && dailyPrioritiesPersisted) syncPayload.dailyPriorities = dailyPriorities;
    if (hasFocus) {
      dbService.syncFocusSessions(focusSessions, userId);
    }
    if (hasCategories) {
      dbService.saveCategories(userId, categories);
    }

    const result = dbService.syncData(syncPayload, userId);

    return res.status(200).json({
      success: true,
      syncedAt: new Date().toISOString(),
      changed: result.changed,
      dailyPrioritiesPersisted,
      dailyNotesPersisted,
      studyModulesPersisted: hasAnyStudyModuleUpdate || dbService.hasUserPersistedStudyModules(userId),
      counts: {
        tasks: result.tasksCount,
        habits: result.habitsCount,
        habitCompletions: result.completionsCount,
        taskCompletions: result.taskCompletionsCount,
        focusSessions: hasFocus ? focusSessions.length : 0,
        categories: hasCategories ? categories.length : undefined,
        mockTests: hasMockTests ? sanitizedMockTests.length : undefined,
        revisionSchedules: hasRevisionSchedules ? sanitizedRevisionSchedules.length : undefined,
      },
      categories: dbService.getCategories(userId),
    });
  } catch (err: any) {
    if (err instanceof DatabasePersistenceError) {
      return sendMongoPersistenceError(res, err);
    }
    console.error('[Sync API Error]', err);
    return res.status(500).json({
      success: false,
      error: err?.message || 'Failed to sync data',
    });
  }
});

// Reject unsupported HTTP methods on /api/sync consistently
syncRouter.all('/', requireAuth, (_req: Request, res: Response) => {
  return res.status(405).json({
    success: false,
    error: 'Method Not Allowed: Use GET or POST.',
  });
});
