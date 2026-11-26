import express, { type Request, type Response } from 'express';
import { requireAuth } from '../middleware/authMiddleware.ts';
import { isTodayDateKey, isValidDateKey } from '../utils/dateValidation.ts';
import { TaskModel, TaskCompletionModel } from '../models/HabitData.ts';
import { dbService, getTodayISTStr } from '../services/dbService.ts';
import { isMongoConnected } from '../services/mongoService.ts';
import type { Task, TaskCompletion } from '../../src/types.ts';

function sanitizeUpdateBody(input: unknown): Record<string, any> {
  if (!input || typeof input !== 'object' || Array.isArray(input)) return {};
  const clean: Record<string, any> = {};
  for (const [key, value] of Object.entries(input as Record<string, any>)) {
    if (key.startsWith('$') || key === '_id' || key === '__v' || key === '__proto__' || key === 'constructor' || key === 'prototype') {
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

    try {
      const mongoTasks = await TaskModel.find({ userId }).sort({ createdAt: -1 }).lean();
      tasks = (mongoTasks as any[]).map((t) => ({
        ...t,
        scheduledDate: t.scheduledDate || t.date || t.dueDate || (t.createdAt ? t.createdAt.split('T')[0] : ''),
        status: t.status || (t.completed ? 'completed' : 'pending'),
        completed: Boolean(t.completed || t.status === 'completed'),
        completedAt: t.completedAt || (t.completed ? t.updatedAt || t.createdAt : null),
      }));
    } catch {
      // Fallback to dbService
      tasks = dbService.getTasks(userId).map((t) => ({
        ...t,
        scheduledDate: t.scheduledDate || t.date || t.dueDate || (t.createdAt ? t.createdAt.split('T')[0] : ''),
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
    return res.status(500).json({
      success: false,
      error: err?.message || 'Failed to retrieve tasks',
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

    if (typeof body.category !== 'string' || !body.category.trim()) {
      return res.status(400).json({
        success: false,
        error: 'Task category is required',
      });
    }

    const now = new Date().toISOString();
    const taskId = body.id || `task_${Date.now()}_${Math.random().toString(36).substr(2, 5)}`;
    const scheduledDate = body.scheduledDate || body.date || body.dueDate || now.split('T')[0];
    const isCompleted = Boolean(body.completed || body.status === 'completed');
    if (isCompleted && !isTodayDateKey(scheduledDate)) {
      return res.status(400).json({ success: false, error: 'A task can only be created completed for today.' });
    }
    const status = body.status || (isCompleted ? 'completed' : 'pending');
    const completedAt = isCompleted ? (body.completedAt || now) : null;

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
      enableSpacedRevision: Boolean(body.enableSpacedRevision),
      createdAt: body.createdAt || now,
      updatedAt: now,
    };

    try {
      await TaskModel.findOneAndUpdate(
        { id: taskId, userId },
        { $set: newTask },
        { upsert: true, new: true }
      );
    } catch (dbErr: any) {
      console.warn('[TaskRoutes] MongoDB save warning:', dbErr?.message);
    }

    // Keep dbService in sync
    const currentTasks = dbService.getTasks(userId).filter((t) => t.id !== taskId);
    currentTasks.unshift(newTask);
    dbService.syncTasks(currentTasks, userId);

    return res.status(201).json({
      success: true,
      task: newTask,
    });
  } catch (err: any) {
    return res.status(500).json({
      success: false,
      error: err?.message || 'Failed to create task',
    });
  }
});

// PUT /api/tasks/:id - Update an existing task
taskRouter.put('/:id', requireAuth, async (req: Request, res: Response) => {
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
    if (body.completed !== undefined || body.status !== undefined) {
      let existingTask: any = null;
      try {
        existingTask = await TaskModel.findOne({ id: taskId, userId }).lean();
      } catch {
        // Local fallback below remains authoritative when MongoDB is unavailable.
      }
      const fallbackTask = existingTask || dbService.getTasks(userId).find((task) => task.id === taskId);
      const requestedCompleted = body.completed !== undefined ? Boolean(body.completed) : body.status === 'completed';
      const currentlyCompleted = Boolean(fallbackTask?.completed || fallbackTask?.status === 'completed');
      const completionTimeChanged = body.completedAt !== undefined && body.completedAt !== fallbackTask?.completedAt;
      if (requestedCompleted !== currentlyCompleted || completionTimeChanged) {
        const targetDate = body.date || body.scheduledDate || fallbackTask?.scheduledDate || fallbackTask?.date || getTodayISTStr();
        if (!isTodayDateKey(targetDate)) {
          return res.status(400).json({ success: false, error: 'Task completion can only be changed for today.' });
        }
      }
    }
    const updateData: any = {
      ...sanitizeUpdateBody(body),
      id: taskId,
      userId,
      updatedAt: now,
    };

    if (body.scheduledDate) {
      updateData.scheduledDate = body.scheduledDate;
      updateData.date = body.scheduledDate;
    } else if (body.date && !updateData.scheduledDate) {
      updateData.scheduledDate = body.date;
    }

    if (body.completed !== undefined || body.status !== undefined) {
      const isCompleted = body.completed !== undefined ? Boolean(body.completed) : body.status === 'completed';
      updateData.completed = isCompleted;
      updateData.status = isCompleted ? 'completed' : 'pending';
      updateData.completedAt = isCompleted ? (body.completedAt || now) : null;
    }

    let updatedTask: Task | null = null;

    try {
      const doc = await TaskModel.findOneAndUpdate(
        { id: taskId, userId },
        { $set: updateData },
        { new: true }
      ).lean();

      if (doc) {
        updatedTask = doc as any;
      }
    } catch (dbErr: any) {
      console.warn('[TaskRoutes] MongoDB update warning:', dbErr?.message);
    }

    // Also update dbService
    const currentTasks = dbService.getTasks(userId);
    const idx = currentTasks.findIndex((t) => t.id === taskId);
    if (idx !== -1) {
      currentTasks[idx] = { ...currentTasks[idx], ...updateData, userId };
      updatedTask = currentTasks[idx];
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
    return res.status(500).json({
      success: false,
      error: err?.message || 'Failed to update task',
    });
  }
});

// PATCH /api/tasks/:id/complete - Mark task complete or uncomplete for a specific date occurrence
taskRouter.patch('/:id/complete', requireAuth, async (req: Request, res: Response) => {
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

    // Find the task definition
    let task = isMongoConnected()
      ? await TaskModel.findOne({ id: taskId, userId }).lean() as any
      : undefined;
    if (!task) {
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

    // 1. Manage date-specific TaskCompletion record
    const compRecord: TaskCompletion = {
      id: `tc_${Date.now()}_${Math.random().toString(36).substring(2, 7)}`,
      taskId,
      userId,
      date: targetDate,
      completed: isCompleted,
      completedAt: isCompleted ? (completedAt || now) : null,
    };

    if (isMongoConnected() && isCompleted) {
      await TaskCompletionModel.findOneAndUpdate(
        { taskId, date: targetDate, userId },
        { $set: compRecord },
        { upsert: true, new: true }
      ).catch(() => {});
    } else if (isMongoConnected()) {
      await TaskCompletionModel.deleteOne({ taskId, date: targetDate, userId }).catch(() => {});
    }

    // Sync task completions in dbService
    const currentComps = dbService.getTaskCompletions(userId);
    const filteredComps = currentComps.filter((c) => !(c.taskId === taskId && c.date === targetDate));
    if (isCompleted) {
      filteredComps.push(compRecord);
    }
    dbService.syncTaskCompletions(filteredComps, userId);

    // 2. For non-recurring tasks, also update the main task document for backward compatibility
    let updatedTaskDoc = task;
    if (!isRecurring) {
      const updateData: {
        completed: boolean;
        status: 'pending' | 'completed' | 'in_progress';
        completedAt: string | null;
        updatedAt: string;
        userId: string;
      } = {
        completed: isCompleted,
        status: isCompleted ? 'completed' : 'pending',
        completedAt: isCompleted ? (completedAt || now) : null,
        updatedAt: now,
        userId,
      };

      if (isMongoConnected()) {
        updatedTaskDoc = await TaskModel.findOneAndUpdate(
          { id: taskId, userId },
          { $set: updateData },
          { new: true }
        ).lean();
      }

      const currentTasks = dbService.getTasks(userId);
      const idx = currentTasks.findIndex((t) => t.id === taskId);
      if (idx !== -1) {
        currentTasks[idx] = { ...currentTasks[idx], ...updateData, userId };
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
    return res.status(500).json({
      success: false,
      error: err?.message || 'Failed to complete task',
    });
  }
});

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

    let deleted = false;
    try {
      const result = await TaskModel.deleteOne({
        id: taskId,
        userId,
      });
      if (result.deletedCount && result.deletedCount > 0) {
        deleted = true;
      }
      // Also delete any task completions
      await TaskCompletionModel.deleteMany({ taskId, userId }).catch(() => {});
    } catch (dbErr: any) {
      console.warn('[TaskRoutes] MongoDB delete warning:', dbErr?.message);
    }

    // Delete from dbService
    const currentTasks = dbService.getTasks(userId);
    const existsInDbService = currentTasks.some((t) => t.id === taskId);
    if (existsInDbService) {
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
    return res.status(500).json({
      success: false,
      error: err?.message || 'Failed to delete task',
    });
  }
});
