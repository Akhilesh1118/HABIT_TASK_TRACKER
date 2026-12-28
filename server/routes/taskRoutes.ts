import express, { type Request, type Response } from 'express';
import { requireAuth } from '../middleware/authMiddleware.ts';
import {
  getISTDateKeyFromTimestamp,
  isTodayDateKey,
  isValidDateKey,
  normalizeNullableCompletionTimestamp,
} from '../utils/dateValidation.ts';
import { TaskModel, TaskCompletionModel } from '../models/HabitData.ts';
import { dbService, getTodayISTStr } from '../services/dbService.ts';
import {
  DatabasePersistenceError,
  classifyMongoPersistenceError,
  ensureAuthoritativeMongoReady,
  sendMongoPersistenceError,
} from '../utils/mongoPersistence.ts';
import type { Task, TaskCompletion } from '../../src/types.ts';

function sanitizeUpdateBody(input: unknown): Record<string, any> {
  if (!input || typeof input !== 'object' || Array.isArray(input)) return {};
  const clean: Record<string, any> = {};
  for (const [key, value] of Object.entries(input as Record<string, any>)) {
    if (
      key.startsWith('$') ||
      key.includes('.') ||
      key === '_id' ||
      key === '__v' ||
      key === '__proto__' ||
      key === 'constructor' ||
      key === 'prototype' ||
      key === 'userId'
    ) {
      continue;
    }
    clean[key] = value;
  }
  return clean;
}

export const taskRouter = express.Router();

// GET /api/tasks - Retrieve all tasks for the authenticated user
taskRouter.get('/', requireAuth, async (req: Request, res: Response) => {
  try {
    const userId = (req as any).user.userId;
    let tasks: Task[] = [];

    const useMongo = await ensureAuthoritativeMongoReady('GET /api/tasks');

    if (useMongo) {
      try {
        const mongoTasks = await TaskModel.find({ userId }).sort({ createdAt: -1 }).lean();
        tasks = (mongoTasks as any[]).map((t) => ({
          ...t,
          scheduledDate: t.scheduledDate || t.date || t.dueDate || getISTDateKeyFromTimestamp(t.createdAt) || '',
          status: t.status || (t.completed ? 'completed' : 'pending'),
          completed: Boolean(t.completed || t.status === 'completed'),
          completedAt: t.completedAt || (t.completed ? t.updatedAt || t.createdAt : null),
        }));
      } catch (dbErr: any) {
        throw classifyMongoPersistenceError(dbErr, 'GET /api/tasks');
      }
    } else {
      tasks = dbService.getTasks(userId).map((t) => ({
        ...t,
        scheduledDate: t.scheduledDate || t.date || t.dueDate || getISTDateKeyFromTimestamp(t.createdAt) || '',
        status: t.status || (t.completed ? 'completed' : 'pending'),
        completed: Boolean(t.completed || t.status === 'completed'),
        completedAt: t.completedAt || (t.completed ? t.updatedAt || t.createdAt : null),
      }));
    }

    return res.json({
      success: true,
      tasks,
    });
  } catch (err: any) {
    if (err instanceof DatabasePersistenceError) {
      return sendMongoPersistenceError(res, err);
    }
    console.error('[TaskRoutes] GET / error:', err?.message || err);
    return res.status(500).json({
      success: false,
      error: 'Failed to retrieve tasks',
    });
  }
});

// POST /api/tasks - Create a new task
taskRouter.post('/', requireAuth, async (req: Request, res: Response) => {
  try {
    const userId = (req as any).user.userId;
    const body = req.body || {};

    if (typeof body.title !== 'string' || !body.title.trim()) {
      return res.status(400).json({
        success: false,
        error: 'Task title is required',
      });
    }
    if (body.title.trim().length > 200) {
      return res.status(400).json({
        success: false,
        error: 'Task title must be 200 characters or fewer',
      });
    }

    if (typeof body.category !== 'string' || !body.category.trim()) {
      return res.status(400).json({
        success: false,
        error: 'Task category is required',
      });
    }
    if (body.category.trim().length > 100) {
      return res.status(400).json({
        success: false,
        error: 'Task category must be 100 characters or fewer',
      });
    }
    if (typeof body.description === 'string' && body.description.length > 2000) {
      return res.status(400).json({
        success: false,
        error: 'Task description must be 2000 characters or fewer',
      });
    }

    const now = new Date().toISOString();
    const todayIST = getTodayISTStr();
    const isRevisionTask = Boolean(body.isRevisionTask);
    const revisionScheduleId =
      typeof body.revisionScheduleId === 'string' && body.revisionScheduleId.trim()
        ? body.revisionScheduleId.trim()
        : undefined;
    const revisionStepIndex =
      typeof body.revisionStepIndex === 'number' && Number.isFinite(body.revisionStepIndex)
        ? body.revisionStepIndex
        : undefined;
    const isKeyedRevision = Boolean(
      isRevisionTask && revisionScheduleId && revisionStepIndex !== undefined
    );

    let taskId =
      typeof body.id === 'string' && body.id.trim()
        ? body.id.trim()
        : isKeyedRevision
          ? `rev_task_${revisionScheduleId}_step_${revisionStepIndex}`
          : `task_${Date.now()}_${Math.random().toString(36).substr(2, 5)}`;
    const scheduledDate = body.scheduledDate || body.date || body.dueDate || todayIST;
    const isCompleted = Boolean(body.completed || body.status === 'completed');
    const normalizedCompletedAt = normalizeNullableCompletionTimestamp(body.completedAt);
    if (isCompleted) {
      if (!isValidDateKey(scheduledDate) || scheduledDate > todayIST) {
        return res.status(400).json({ success: false, error: 'A future task cannot be created completed.' });
      }
      const completionDateIST =
        normalizedCompletedAt !== null
          ? getISTDateKeyFromTimestamp(normalizedCompletedAt)
          : scheduledDate === todayIST
            ? todayIST
            : null;
      if (completionDateIST !== todayIST) {
        return res.status(400).json({ success: false, error: 'A task can only be created completed for today.' });
      }
    }
    const status = body.status || (isCompleted ? 'completed' : 'pending');
    const completedAt = isCompleted ? (normalizedCompletedAt || now) : null;

    const newTask: Task = {
      id: taskId,
      userId,
      title: body.title.trim(),
      category: body.category,
      date: scheduledDate,
      scheduledDate,
      dueDate: body.dueDate || scheduledDate,
      dueTime: body.dueTime,
      duration: body.duration,
      description: body.description || '',
      completed: isCompleted,
      status,
      completedAt,
      recurringSchedule: body.recurringSchedule || 'none',
      excludedDates: body.excludedDates || [],
      recurringParentId: body.recurringParentId,
      isTopPriority: Boolean(body.isTopPriority),
      priorityRank: body.priorityRank,
      isStudySession: Boolean(body.isStudySession),
      studySubject: body.studySubject,
      studyTopic: body.studyTopic,
      studyDurationMinutes: body.studyDurationMinutes,
      questionsAttempted: body.questionsAttempted,
      questionsCorrect: body.questionsCorrect,
      accuracy: body.accuracy,
      syllabusTopicId: typeof body.syllabusTopicId === 'string' && body.syllabusTopicId.trim() ? body.syllabusTopicId.trim() : undefined,
      syllabusPlanId: typeof body.syllabusPlanId === 'string' && body.syllabusPlanId.trim() ? body.syllabusPlanId.trim() : undefined,
      isRevisionTask,
      revisionScheduleId,
      revisionStepIndex,
      revisionDayOffset: typeof body.revisionDayOffset === 'number' && Number.isFinite(body.revisionDayOffset) ? body.revisionDayOffset : undefined,
      revisionTopic: typeof body.revisionTopic === 'string' && body.revisionTopic.trim() ? body.revisionTopic.trim() : undefined,
      revisionSubject: typeof body.revisionSubject === 'string' && body.revisionSubject.trim() ? body.revisionSubject.trim() : undefined,
      enableSpacedRevision: Boolean(body.enableSpacedRevision),
      createdAt: body.createdAt || now,
      updatedAt: now,
    };

    const useMongo = await ensureAuthoritativeMongoReady('POST /api/tasks');
    let persistedTask: Task = newTask;

    if (useMongo) {
      try {
        // Atomic, idempotent upsert scoped to userId:
        // - For keyed revision tasks, converge atomically on (userId, isRevisionTask, revisionScheduleId, revisionStepIndex)
        //   so concurrent creates never duplicate and stale pending replays never reset completed: true -> false.
        // - For normal tasks, converge on (id, userId) with $setOnInsert so offline create replays never clobber completed state.
        const atomicFilter: Record<string, unknown> = isKeyedRevision
          ? {
              userId,
              isRevisionTask: true,
              revisionScheduleId: newTask.revisionScheduleId,
              revisionStepIndex: newTask.revisionStepIndex,
            }
          : { id: taskId, userId };

        let upsertedDoc: any = null;
        try {
          // Disable Mongoose auto-timestamps here: `newTask` already provides explicit ISO
          // `createdAt` / `updatedAt` inside `$setOnInsert`, and Mongoose's pre-hook would
          // otherwise inject `$set: { updatedAt }` alongside `$setOnInsert.updatedAt` (MongoDB code 40 conflict).
          upsertedDoc = await TaskModel.findOneAndUpdate(
            atomicFilter,
            { $setOnInsert: newTask },
            { upsert: true, returnDocument: 'after', lean: true, timestamps: false }
          );
        } catch (upsertErr: any) {
          // Concurrent upsert race on unique index: read back the winning document deterministically
          if (upsertErr?.code === 11000) {
            upsertedDoc =
              (await TaskModel.findOne(atomicFilter).lean()) ||
              (await TaskModel.findOne({ id: taskId, userId }).lean());
          } else {
            throw upsertErr;
          }
        }

        // If the request explicitly creates-as-completed today and the existing record was still pending,
        // promote pending -> completed atomically without ever downgrading completed -> pending or overwriting completedAt.
        if (
          upsertedDoc &&
          isCompleted &&
          !Boolean(upsertedDoc.completed || upsertedDoc.status === 'completed')
        ) {
          const promotedDoc = await TaskModel.findOneAndUpdate(
            { id: upsertedDoc.id, userId, completed: { $ne: true } },
            {
              $set: {
                completed: true,
                status: 'completed',
                completedAt: newTask.completedAt,
                updatedAt: now,
              },
            },
            { returnDocument: 'after', lean: true, timestamps: false }
          );
          if (promotedDoc) {
            upsertedDoc = promotedDoc;
          }
        }

        if (upsertedDoc) {
          const plainDoc = typeof upsertedDoc.toObject === 'function' ? upsertedDoc.toObject() : upsertedDoc;
          const { _id: _omitId, __v: _omitV, ...cleanDoc } = plainDoc as Record<string, any>;
          persistedTask = cleanDoc as Task;
          taskId = persistedTask.id || taskId;
        }
      } catch (dbErr: any) {
        throw classifyMongoPersistenceError(dbErr, 'POST /api/tasks');
      }
    } else {
      const existingTasks = dbService.getTasks(userId);
      const existingMatch = isKeyedRevision
        ? existingTasks.find(
            (t) =>
              (t.isRevisionTask &&
                t.revisionScheduleId === newTask.revisionScheduleId &&
                t.revisionStepIndex === newTask.revisionStepIndex) ||
              t.id === taskId
          )
        : existingTasks.find((t) => t.id === taskId);

      if (existingMatch) {
        taskId = existingMatch.id;
        const alreadyCompleted = Boolean(existingMatch.completed || existingMatch.status === 'completed');
        if (alreadyCompleted || !isCompleted) {
          // Preserve existing record (including completed: true, completedAt, id, and original dates) on replay
          persistedTask = existingMatch;
        } else {
          // Pending -> completed promotion when explicitly created completed today
          persistedTask = {
            ...existingMatch,
            completed: true,
            status: 'completed',
            completedAt: newTask.completedAt,
            updatedAt: now,
          };
        }
      }
    }

    // Keep dbService mirror in sync only after authoritative write succeeds
    const currentTasks = dbService.getTasks(userId).filter((t) => t.id !== taskId);
    currentTasks.unshift(persistedTask);
    dbService.syncTasks(currentTasks, userId);

    return res.status(201).json({
      success: true,
      task: persistedTask,
    });
  } catch (err: any) {
    if (err instanceof DatabasePersistenceError) {
      return sendMongoPersistenceError(res, err);
    }
    console.error('[TaskRoutes] POST / error:', err?.message || err);
    return res.status(500).json({
      success: false,
      error: 'Failed to create task',
    });
  }
});

// PUT / PATCH /api/tasks/:id - Update an existing task
async function handleUpdateTask(req: Request, res: Response) {
  try {
    const userId = (req as any).user.userId;
    const taskId = req.params.id;
    const body = req.body || {};

    if (!taskId) {
      return res.status(400).json({
        success: false,
        error: 'Task ID is required',
      });
    }

    const now = new Date().toISOString();
    const useMongo = await ensureAuthoritativeMongoReady('PUT/PATCH /api/tasks/:id');
    if (body.completed !== undefined || body.status !== undefined) {
      let existingTask: any = null;
      if (useMongo) {
        try {
          existingTask = await TaskModel.findOne({ id: taskId, userId }).lean();
        } catch (dbErr: any) {
          throw classifyMongoPersistenceError(dbErr, 'PUT/PATCH /api/tasks/:id:read');
        }
      }
      const fallbackTask = existingTask || (!useMongo ? dbService.getTasks(userId).find((task) => task.id === taskId) : null);
      const requestedCompleted = body.completed !== undefined ? Boolean(body.completed) : body.status === 'completed';
      const currentlyCompleted = Boolean(fallbackTask?.completed || fallbackTask?.status === 'completed');
      const normalizedIncomingCompletedAt = normalizeNullableCompletionTimestamp(body.completedAt);
      const normalizedExistingCompletedAt = normalizeNullableCompletionTimestamp(fallbackTask?.completedAt);
      const completionTimeChanged =
        body.completedAt !== undefined && normalizedIncomingCompletedAt !== normalizedExistingCompletedAt;
      if (requestedCompleted !== currentlyCompleted || completionTimeChanged) {
        const todayIST = getTodayISTStr();
        const effectiveScheduledDate =
          body.scheduledDate || body.date || fallbackTask?.scheduledDate || fallbackTask?.date || todayIST;
        if (requestedCompleted) {
          if (!isValidDateKey(effectiveScheduledDate) || effectiveScheduledDate > todayIST) {
            return res.status(400).json({ success: false, error: 'A future task cannot be completed before its scheduled date.' });
          }
          if (currentlyCompleted) {
            const prevCompDate =
              getISTDateKeyFromTimestamp(normalizedExistingCompletedAt) || fallbackTask?.scheduledDate || fallbackTask?.date;
            if (prevCompDate !== todayIST) {
              return res.status(400).json({ success: false, error: 'Task completion can only be changed for today.' });
            }
          }
          const effectiveCompletedAt = normalizedIncomingCompletedAt !== null ? normalizedIncomingCompletedAt : now;
          if (getISTDateKeyFromTimestamp(effectiveCompletedAt) !== todayIST) {
            return res.status(400).json({ success: false, error: 'Task completion timestamp must be today in Asia/Kolkata.' });
          }
        } else {
          const prevCompDate =
            getISTDateKeyFromTimestamp(normalizedExistingCompletedAt) || fallbackTask?.scheduledDate || fallbackTask?.date;
          if (prevCompDate !== todayIST) {
            return res.status(400).json({ success: false, error: 'Task completion can only be changed for today.' });
          }
        }
      }
    }
    const updateData: any = {
      ...sanitizeUpdateBody(body),
      id: taskId,
      userId,
      updatedAt: now,
    };

    if (body.scheduledDate !== undefined && body.scheduledDate !== null && body.scheduledDate !== '') {
      if (!isValidDateKey(body.scheduledDate)) {
        return res.status(400).json({ success: false, error: 'Invalid scheduledDate. Expected YYYY-MM-DD.' });
      }
      updateData.scheduledDate = body.scheduledDate;
      updateData.date = body.scheduledDate;
    } else if (body.date !== undefined && body.date !== null && body.date !== '') {
      if (!isValidDateKey(body.date)) {
        return res.status(400).json({ success: false, error: 'Invalid date. Expected YYYY-MM-DD.' });
      }
      if (!updateData.scheduledDate) {
        updateData.scheduledDate = body.date;
      }
    }
    if (body.dueDate !== undefined && body.dueDate !== null && body.dueDate !== '' && !isValidDateKey(body.dueDate)) {
      return res.status(400).json({ success: false, error: 'Invalid dueDate. Expected YYYY-MM-DD.' });
    }

    if (body.completed !== undefined || body.status !== undefined) {
      const isCompleted = body.completed !== undefined ? Boolean(body.completed) : body.status === 'completed';
      const normalizedCompletedAt = normalizeNullableCompletionTimestamp(body.completedAt);
      updateData.completed = isCompleted;
      updateData.status = isCompleted ? 'completed' : 'pending';
      updateData.completedAt = isCompleted ? (normalizedCompletedAt || now) : null;
    }

    let updatedTask: Task | null = null;

    if (useMongo) {
      try {
        const doc = await TaskModel.findOneAndUpdate(
          { id: taskId, userId },
          { $set: updateData },
          { returnDocument: 'after' }
        ).lean();

        if (!doc) {
          return res.status(404).json({
            success: false,
            error: 'Task not found',
          });
        }
        updatedTask = doc as any;
      } catch (dbErr: any) {
        throw classifyMongoPersistenceError(dbErr, 'PUT/PATCH /api/tasks/:id');
      }
    }

    // Keep dbService mirror in sync (or authoritative in local dev without MongoDB)
    const currentTasks = dbService.getTasks(userId);
    const idx = currentTasks.findIndex((t) => t.id === taskId);
    if (idx !== -1) {
      currentTasks[idx] = { ...currentTasks[idx], ...updateData, userId };
      if (!updatedTask) updatedTask = currentTasks[idx];
      dbService.syncTasks(currentTasks, userId);
    } else if (!updatedTask) {
      return res.status(404).json({
        success: false,
        error: 'Task not found',
      });
    }

    return res.json({
      success: true,
      task: updatedTask,
    });
  } catch (err: any) {
    if (err instanceof DatabasePersistenceError) {
      return sendMongoPersistenceError(res, err);
    }
    console.error('[TaskRoutes] UPDATE /:id error:', err?.message || err);
    return res.status(500).json({
      success: false,
      error: 'Failed to update task',
    });
  }
}

taskRouter.put('/:id', requireAuth, handleUpdateTask);
taskRouter.patch('/:id', requireAuth, handleUpdateTask);

// PATCH / PUT /api/tasks/:id/complete - Mark task complete or uncomplete for a specific date occurrence
async function handleCompleteTask(req: Request, res: Response) {
  try {
    const userId = (req as any).user.userId;
    const taskId = req.params.id;
    const { completed, date, completedAt } = req.body || {};
    const now = new Date().toISOString();
    const todayIST = getTodayISTStr();
    if (date !== undefined && !isValidDateKey(date)) {
      return res.status(400).json({ success: false, error: 'Task completion date must use a valid YYYY-MM-DD value.' });
    }
    const targetDate = date || todayIST;
    const isCompleted = completed !== undefined ? Boolean(completed) : true;

    if (!isTodayDateKey(targetDate)) {
      return res.status(400).json({ success: false, error: 'Task completion can only be changed for today using a valid YYYY-MM-DD date.' });
    }

    if (isCompleted && targetDate > todayIST) {
      return res.status(400).json({
        success: false,
        error: 'A future task cannot be completed before its scheduled date.',
      });
    }

    if (isCompleted && targetDate < todayIST) {
      return res.status(400).json({
        success: false,
        error: 'A previous task cannot be completed after its scheduled date.',
      });
    }

    if (isCompleted && completedAt !== undefined && getISTDateKeyFromTimestamp(completedAt) !== todayIST) {
      return res.status(400).json({
        success: false,
        error: 'Actual completion timestamp must match today in Asia/Kolkata.',
      });
    }

    const useMongo = await ensureAuthoritativeMongoReady('PATCH /api/tasks/:id/complete');

    // Find the task definition
    let task: any = undefined;
    if (useMongo) {
      try {
        task = (await TaskModel.findOne({ id: taskId, userId }).lean()) as any;
      } catch (dbErr: any) {
        throw classifyMongoPersistenceError(dbErr, 'PATCH /api/tasks/:id/complete:read');
      }
    } else {
      const currentTasks = dbService.getTasks(userId);
      task = currentTasks.find((t) => t.id === taskId);
    }

    if (!task) {
      return res.status(404).json({
        success: false,
        error: 'Task not found',
      });
    }

    const isRecurring = Boolean(task.recurringSchedule && task.recurringSchedule !== 'none');
    const taskScheduledDate = task.scheduledDate || task.date || task.dueDate || targetDate;

    if (!isRecurring && isCompleted && isValidDateKey(taskScheduledDate) && taskScheduledDate > todayIST) {
      return res.status(400).json({
        success: false,
        error: 'A future task cannot be completed before its scheduled date.',
      });
    }

    if (!isRecurring && !isCompleted && (task.completed || task.status === 'completed')) {
      const prevCompDate = getISTDateKeyFromTimestamp(task.completedAt) || taskScheduledDate;
      if (prevCompDate !== todayIST) {
        return res.status(400).json({
          success: false,
          error: 'Task completion can only be changed for today.',
        });
      }
    }

    // 1. Manage date-specific TaskCompletion record (records actual completion date = todayIST)
    const effectiveCompletedAt = isCompleted ? (completedAt || now) : null;
    const compRecord: TaskCompletion = {
      id: `tc_${Date.now()}_${Math.random().toString(36).substring(2, 7)}`,
      taskId,
      userId,
      date: targetDate,
      completed: isCompleted,
      completedAt: effectiveCompletedAt,
    };

    let updatedTaskDoc = task;
    // Preserve original scheduledDate, date, and dueDate — never overwrite historical planned date!
    const originalDueDate = task.dueDate || task.scheduledDate || task.date || targetDate;
    const nonRecurringUpdateData: {
      completed: boolean;
      status: 'pending' | 'completed' | 'in_progress';
      completedAt: string | null;
      updatedAt: string;
      userId: string;
      dueDate: string;
    } = {
      completed: isCompleted,
      status: isCompleted ? 'completed' : 'pending',
      completedAt: effectiveCompletedAt,
      updatedAt: now,
      userId,
      dueDate: originalDueDate,
    };

    if (useMongo) {
      try {
        if (isCompleted) {
          await TaskCompletionModel.findOneAndUpdate(
            { taskId, date: targetDate, userId },
            { $set: compRecord },
            { upsert: true, returnDocument: 'after' }
          );
        } else {
          await TaskCompletionModel.deleteOne({ taskId, date: targetDate, userId });
        }

        // 2. For non-recurring tasks, update completion state while preserving original date/scheduledDate
        if (!isRecurring) {
          updatedTaskDoc = await TaskModel.findOneAndUpdate(
            { id: taskId, userId },
            { $set: nonRecurringUpdateData },
            { returnDocument: 'after' }
          ).lean();
        }
      } catch (dbErr: any) {
        throw classifyMongoPersistenceError(dbErr, 'PATCH /api/tasks/:id/complete');
      }
    }

    // Sync task completions in local dbService mirror ONLY after authoritative persistence succeeds
    const currentComps = dbService.getTaskCompletions(userId);
    const filteredComps = currentComps.filter((c) => !(c.taskId === taskId && c.date === targetDate));
    if (isCompleted) {
      filteredComps.push(compRecord);
    }
    dbService.syncTaskCompletions(filteredComps, userId);

    if (!isRecurring) {
      const currentTasks = dbService.getTasks(userId);
      const idx = currentTasks.findIndex((t) => t.id === taskId);
      if (idx !== -1) {
        currentTasks[idx] = { ...currentTasks[idx], ...nonRecurringUpdateData, userId };
        if (!useMongo) updatedTaskDoc = currentTasks[idx];
        dbService.syncTasks(currentTasks, userId);
      }
    }

    return res.json({
      success: true,
      task: updatedTaskDoc || task,
      completion: {
        taskId,
        date: targetDate,
        completed: isCompleted,
      },
    });
  } catch (err: any) {
    if (err instanceof DatabasePersistenceError) {
      return sendMongoPersistenceError(res, err);
    }
    console.error('[TaskRoutes] COMPLETE /:id error:', err?.message || err);
    return res.status(500).json({
      success: false,
      error: 'Failed to complete task',
    });
  }
}

taskRouter.patch('/:id/complete', requireAuth, handleCompleteTask);
taskRouter.put('/:id/complete', requireAuth, handleCompleteTask);

// DELETE /api/tasks/:id - Delete a task and its completion records
taskRouter.delete('/:id', requireAuth, async (req: Request, res: Response) => {
  try {
    const userId = (req as any).user.userId;
    const taskId = req.params.id;

    if (!taskId) {
      return res.status(400).json({
        success: false,
        error: 'Task ID is required',
      });
    }

    const useMongo = await ensureAuthoritativeMongoReady('DELETE /api/tasks/:id');
    let deleted = false;
    if (useMongo) {
      try {
        const result = await TaskModel.deleteOne({
          id: taskId,
          userId,
        });
        if (result.deletedCount && result.deletedCount > 0) {
          deleted = true;
          await TaskCompletionModel.deleteMany({ taskId, userId });
        }
      } catch (dbErr: any) {
        throw classifyMongoPersistenceError(dbErr, 'DELETE /api/tasks/:id');
      }
    }

    // Delete from dbService mirror (or authoritative local dev store)
    const currentTasks = dbService.getTasks(userId);
    const existsInDbService = currentTasks.some((t) => t.id === taskId);
    if (!useMongo && existsInDbService) {
      deleted = true;
    }
    const remainingTasks = currentTasks.filter((t) => t.id !== taskId);
    dbService.syncTasks(remainingTasks, userId);

    const currentComps = dbService.getTaskCompletions(userId);
    const remainingComps = currentComps.filter((c) => c.taskId !== taskId);
    dbService.syncTaskCompletions(remainingComps, userId);

    if (!deleted) {
      return res.status(404).json({
        success: false,
        error: 'Task not found',
      });
    }

    return res.json({
      success: true,
      message: 'Task deleted successfully',
    });
  } catch (err: any) {
    if (err instanceof DatabasePersistenceError) {
      return sendMongoPersistenceError(res, err);
    }
    console.error('[TaskRoutes] DELETE /:id error:', err?.message || err);
    return res.status(500).json({
      success: false,
      error: 'Failed to delete task',
    });
  }
});
