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
import { isMongoConnected } from '../services/mongoService.ts';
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

// GET /api/sync - Retrieve authoritative data directly from MongoDB
syncRouter.get('/', requireAuth, async (req: Request, res: Response) => {
  try {
    const userId = (req as any).user.userId;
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

    if (isMongoConnected()) {
      try {
        const userFilter = { userId };

        const [mTasks, mHabits, mCompletions, mTaskCompletions, mFocus, mCategories, mMocks, mRevs] = await Promise.all([
          TaskModel.find(userFilter).sort({ createdAt: -1 }).lean(),
          HabitModel.find(userFilter).sort({ createdAt: 1 }).lean(),
          HabitCompletionModel.find(userFilter).lean(),
          TaskCompletionModel.find(userFilter).lean(),
          FocusSessionModel.find(userFilter).sort({ startedAt: -1 }).lean(),
          UserCategoryModel.find(userFilter).sort({ createdAt: 1 }).lean(),
          MockTestModel.find(userFilter).sort({ date: -1, createdAt: -1 }).lean(),
          RevisionScheduleModel.find(userFilter).sort({ updatedAt: -1 }).lean(),
        ]);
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
        mockTests = (mMocks as any[]).map(({ _id, __v, ...rest }) => rest);
        revisionSchedules = (mRevs as any[]).map(({ _id, __v, ...rest }) => rest);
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
      } catch (err: any) {
        console.warn('[SyncRoutes] Error reading from MongoDB, falling back to local:', err?.message);
        tasks = dbService.getTasks(userId);
        habits = dbService.getHabits(userId);
        habitCompletions = dbService.getHabitCompletions(userId);
        taskCompletions = dbService.getTaskCompletions(userId);
        focusSessions = dbService.getFocusSessions(userId);
        categories = dbService.getCategories(userId);
        mockTests = dbService.getMockTests(userId);
        revisionSchedules = dbService.getRevisionSchedules(userId);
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

    if (isMongoConnected()) {
      try {
        const filter = mongoose.Types.ObjectId.isValid(userId) ? { _id: userId } : { id: userId };
        const priorityOwner = await UserModel.findOne(filter)
          .select('dailyPriorities dailyNotes revisionSubjects streakProtection dailyStudyTargets studyModulesPersisted')
          .lean() as any;
        if (priorityOwner?.dailyPriorities && typeof priorityOwner.dailyPriorities === 'object') {
          dailyPriorities = { ...dbService.getUserDailyPriorities(userId), ...priorityOwner.dailyPriorities };
        } else {
          dailyPriorities = dbService.getUserDailyPriorities(userId);
        }
        if (priorityOwner?.dailyNotes && typeof priorityOwner.dailyNotes === 'object') {
          for (const [date, text] of Object.entries(priorityOwner.dailyNotes)) {
            if (typeof text === 'string' && text.trim().length > 0) {
              userDailyNotes[date] = text;
            } else if (!userDailyNotes[date]) {
              userDailyNotes[date] = text as string;
            }
          }
          dbService.syncUserDailyNotes(userId, userDailyNotes);
        }
        if (Array.isArray(priorityOwner?.revisionSubjects)) {
          revisionSubjects = priorityOwner.revisionSubjects;
        }
        if (priorityOwner?.streakProtection && typeof priorityOwner.streakProtection === 'object') {
          streakProtection = priorityOwner.streakProtection as StreakProtectionState;
        }
        if (priorityOwner?.dailyStudyTargets && typeof priorityOwner.dailyStudyTargets === 'object') {
          dailyStudyTargets = { ...dailyStudyTargets, ...priorityOwner.dailyStudyTargets };
        }
        if (priorityOwner?.studyModulesPersisted) {
          studyModulesPersisted = true;
        }
      } catch (err: any) {
        console.warn('[SyncRoutes] Non-fatal: error loading notes/study state from MongoDB:', err?.message);
        dailyPriorities = dbService.getUserDailyPriorities(userId);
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
      source: isMongoConnected() ? 'mongodb' : 'local_fallback',
    });
  } catch (err: any) {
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
    const existingTasksForValidation = isMongoConnected()
      ? await TaskModel.find({ userId }).select('id date scheduledDate completed status completedAt').lean() as any[]
      : dbService.getTasks(userId);
    const existingHabitCompletions = isMongoConnected()
      ? await HabitCompletionModel.find({ userId }).select('habitId date completed').lean() as any[]
      : dbService.getHabitCompletions(userId);
    const existingTaskCompletions = isMongoConnected()
      ? await TaskCompletionModel.find({ userId }).select('taskId date completed completedAt').lean() as any[]
      : dbService.getTaskCompletions(userId);
    if (!validateTaskCompletionSync(hasTasks ? tasks : undefined, existingTasksForValidation, todayIST) ||
        !validateSyncCompletionDates(hasCompletions ? habitCompletions : undefined, existingHabitCompletions, (c: HabitCompletion) => `${c.habitId}_${c.date}`, todayIST) ||
        !validateSyncCompletionDates(hasTaskCompletions ? taskCompletions : undefined, existingTaskCompletions, (c: TaskCompletion) => `${c.taskId}_${c.date}`, todayIST)) {
      return res.status(400).json({ success: false, error: 'Sync cannot add or change completion records outside today.' });
    }

    // 1. Authoritative synchronization in MongoDB
    if (isMongoConnected()) {
      try {
        // Tasks - Non-destructive upsert of incoming tasks
        if (hasTasks && tasks.length > 0) {
          const taskOps = tasks.map((task: Task) => {
            const { _id, __v, ...cleanTask } = (task as any);
            const scheduledDate = cleanTask.scheduledDate || cleanTask.date || cleanTask.dueDate || (cleanTask.createdAt ? cleanTask.createdAt.split('T')[0] : '');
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
          await (TaskModel as any).bulkWrite(taskOps, { ordered: false });
        }

        // Habits - Non-destructive upsert of incoming habits
        if (Array.isArray(habits) && habits.length > 0) {
          const habitOps = habits.map((habit: Habit) => {
            const { _id, __v, ...cleanHabit } = (habit as any);
            return {
              updateOne: {
                filter: { id: cleanHabit.id, userId },
                update: { $set: { ...cleanHabit, userId } },
                upsert: true,
              },
            };
          });
          await (HabitModel as any).bulkWrite(habitOps, { ordered: false });
        }

        // Habit Completions - Non-destructive upsert of incoming habit completions
        const todayIST = getTodayISTStr();
        if (Array.isArray(habitCompletions) && habitCompletions.length > 0) {
          const validHabitComps = habitCompletions.filter((comp: HabitCompletion) => !comp.completed || comp.date <= todayIST);
          if (validHabitComps.length > 0) {
            const compOps = validHabitComps.map((comp: HabitCompletion) => {
              const { _id, __v, ...cleanComp } = (comp as any);
              return {
                updateOne: {
                  filter: { habitId: cleanComp.habitId, date: cleanComp.date, userId },
                  update: { $set: { ...cleanComp, userId } },
                  upsert: true,
                },
              };
            });
            await (HabitCompletionModel as any).bulkWrite(compOps, { ordered: false });
          }
        }

        // Task Completions - Non-destructive upsert of incoming date-specific task completions
        if (Array.isArray(taskCompletions) && taskCompletions.length > 0) {
          const validTaskComps = taskCompletions.filter((comp: TaskCompletion) => !comp.completed || comp.date <= todayIST);
          if (validTaskComps.length > 0) {
            const taskCompOps = validTaskComps.map((comp: TaskCompletion) => {
              const { _id, __v, ...cleanComp } = (comp as any);
              return {
                updateOne: {
                  filter: { taskId: cleanComp.taskId, date: cleanComp.date, userId },
                  update: { $set: { ...cleanComp, userId } },
                  upsert: true,
                },
              };
            });
            await (TaskCompletionModel as any).bulkWrite(taskCompOps, { ordered: false });
          }
        }

        // Focus Sessions - authoritative upsert preserving all user history (excluding future dates)
        if (Array.isArray(focusSessions) && focusSessions.length > 0) {
          const validSessions = focusSessions.filter((session: FocusSession) => !session.date || session.date <= todayIST);
          if (validSessions.length > 0) {
            const userPrefix = (userId || 'usr').replace(/[^a-zA-Z0-9_-]/g, '_');
            const focusOps = validSessions.map((session: FocusSession) => {
              // Strip internal MongoDB _id and __v so MongoDB never attempts to insert or update existing _id
              const { _id, __v, ...cleanSession } = (session as any);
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
            try {
              await (FocusSessionModel as any).bulkWrite(focusOps, { ordered: false });
            } catch (focusErr: any) {
              if (focusErr?.code === 11000 || focusErr?.message?.includes('E11000')) {
                console.warn('[SyncRoutes] Duplicate key warning handled gracefully for focus sessions:', focusErr?.message);
              } else {
                throw focusErr;
              }
            }
          }
        }

        // Categories - Authoritative replace of user's categories in MongoDB
        if (hasCategories) {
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
        }

        // Mock Tests - Authoritative upsert + prune deleted records for this user
        if (hasMockTests) {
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
        }

        // Spaced Revision Schedules - Authoritative upsert + prune deleted schedules for this user
        if (hasRevisionSchedules) {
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
        }

      } catch (mongoErr: any) {
        console.warn('[SyncRoutes] Authoritative MongoDB sync warning:', mongoErr?.message);
      }
    }

    let dailyPrioritiesPersisted = false;
    if (hasPriorities) {
      // 1. Always persist to dbService first for guaranteed persistence
      dbService.syncUserDailyPriorities(userId, dailyPriorities);
      dailyPrioritiesPersisted = true;

      // 2. If MongoDB is connected, also mirror into UserModel
      if (isMongoConnected()) {
        try {
          const filter = mongoose.Types.ObjectId.isValid(userId)
            ? { _id: new mongoose.Types.ObjectId(userId) }
            : { id: userId };
          const updateFields: Record<string, any> = {};
          for (const [date, priorityIds] of Object.entries(dailyPriorities)) {
            if (Array.isArray(priorityIds)) {
              updateFields[`dailyPriorities.${date}`] = priorityIds;
            }
          }
          if (Object.keys(updateFields).length > 0) {
            await UserModel.updateOne(filter, { $set: updateFields });
          }
        } catch (priorityErr: any) {
          console.warn('[SyncRoutes] Notice: Failed to mirror Today’s Top 3 to MongoDB:', priorityErr?.message);
        }
      }
    }

    let dailyNotesPersisted = false;
    if (hasNotes) {
      // 1. Always persist to dbService first for guaranteed persistence
      dbService.syncUserDailyNotes(userId, dailyNotes);
      dailyNotesPersisted = true;

      // 2. If MongoDB is connected, also mirror into UserModel
      if (isMongoConnected()) {
        try {
          const filter = mongoose.Types.ObjectId.isValid(userId)
            ? { _id: new mongoose.Types.ObjectId(userId) }
            : { id: userId };
          const updateFields: Record<string, string> = {};
          for (const [date, noteText] of Object.entries(dailyNotes)) {
            if (typeof noteText === 'string') {
              updateFields[`dailyNotes.${date}`] = noteText;
            }
          }
          if (Object.keys(updateFields).length > 0) {
            await UserModel.updateOne(filter, { $set: updateFields });
          }
        } catch (notesErr: any) {
          console.warn('[SyncRoutes] Notice: Failed to mirror Quick Notes to MongoDB:', notesErr?.message);
        }
      }
    }

    // 1b. Persist user-level study module state (revisionSubjects, streakProtection, dailyStudyTargets)
    const hasAnyStudyModuleUpdate =
      hasMockTests ||
      hasRevisionSchedules ||
      hasRevisionSubjects ||
      hasStreakProtection ||
      hasDailyStudyTargets;

    if (hasMockTests) dbService.syncUserMockTests(userId, sanitizedMockTests);
    if (hasRevisionSchedules) dbService.syncUserRevisionSchedules(userId, sanitizedRevisionSchedules);
    if (hasRevisionSubjects) dbService.syncUserRevisionSubjects(userId, sanitizedRevisionSubjects);
    if (hasStreakProtection && sanitizedStreakProtection) {
      dbService.syncUserStreakProtection(userId, sanitizedStreakProtection);
    }
    if (hasDailyStudyTargets && sanitizedDailyStudyTargets) {
      dbService.syncUserDailyStudyTargets(userId, sanitizedDailyStudyTargets);
    }

    if (hasAnyStudyModuleUpdate && isMongoConnected()) {
      try {
        const filter = mongoose.Types.ObjectId.isValid(userId)
          ? { _id: new mongoose.Types.ObjectId(userId) }
          : { id: userId };
        const userSetFields: Record<string, unknown> = {
          studyModulesPersisted: true,
        };
        if (hasRevisionSubjects) userSetFields.revisionSubjects = sanitizedRevisionSubjects;
        if (hasStreakProtection && sanitizedStreakProtection) {
          userSetFields.streakProtection = sanitizedStreakProtection;
        }
        if (hasDailyStudyTargets && sanitizedDailyStudyTargets) {
          for (const [k, v] of Object.entries(sanitizedDailyStudyTargets)) {
            userSetFields[`dailyStudyTargets.${k}`] = v;
          }
        }
        await UserModel.updateOne(filter, { $set: userSetFields });
      } catch (studyErr: any) {
        console.warn('[SyncRoutes] Notice: Failed to mirror study module state to MongoDB:', studyErr?.message);
      }
    }

    // 2. Also keep dbService in sync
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
        focusSessions: hasFocus ? focusSessions.length : undefined,
        categories: hasCategories ? categories.length : undefined,
        mockTests: hasMockTests ? sanitizedMockTests.length : undefined,
        revisionSchedules: hasRevisionSchedules ? sanitizedRevisionSchedules.length : undefined,
      },
      categories: dbService.getCategories(userId),
    });
  } catch (err: any) {
    console.error('[Sync API Error]', err);
    return res.status(500).json({
      success: false,
      error: err?.message || 'Failed to sync data',
    });
  }
});
