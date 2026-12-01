import express, { type Request, type Response } from 'express';
import { requireAuth } from '../middleware/authMiddleware.ts';
import { isTodayDateKey } from '../utils/dateValidation.ts';
import { HabitModel, HabitCompletionModel } from '../models/HabitData.ts';
import { dbService, getTodayISTStr } from '../services/dbService.ts';
import {
  DatabasePersistenceError,
  classifyMongoPersistenceError,
  ensureAuthoritativeMongoReady,
  sendMongoPersistenceError,
} from '../utils/mongoPersistence.ts';
import type { Habit, HabitCompletion } from '../../src/types.ts';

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

export const habitRouter = express.Router();

// GET /api/habits - Retrieve all habits for the authenticated user
habitRouter.get('/', requireAuth, async (req: Request, res: Response) => {
  try {
    const userId = (req as any).user.userId;
    let habits: Habit[] = [];

    const useMongo = await ensureAuthoritativeMongoReady('GET /api/habits');

    if (useMongo) {
      try {
        const mongoHabits = await HabitModel.find({ userId }).sort({ createdAt: 1 }).lean();
        habits = mongoHabits as any[];
      } catch (dbErr: any) {
        throw classifyMongoPersistenceError(dbErr, 'GET /api/habits');
      }
    } else {
      habits = dbService.getHabits(userId);
    }

    return res.json({
      success: true,
      habits,
    });
  } catch (err: any) {
    if (err instanceof DatabasePersistenceError) {
      return sendMongoPersistenceError(res, err);
    }
    return res.status(500).json({
      success: false,
      error: err?.message || 'Failed to retrieve habits',
    });
  }
});

// POST /api/habits - Create a new habit
habitRouter.post('/', requireAuth, async (req: Request, res: Response) => {
  try {
    const userId = (req as any).user.userId;
    const body = req.body || {};

    if (typeof body.name !== 'string' || !body.name.trim()) {
      return res.status(400).json({
        success: false,
        error: 'Habit name is required',
      });
    }

    if (typeof body.category !== 'string' || !body.category.trim()) {
      return res.status(400).json({
        success: false,
        error: 'Habit category is required',
      });
    }

    const now = new Date().toISOString();
    const habitId =
      typeof body.id === 'string' && body.id.trim()
        ? body.id.trim()
        : `habit_${Date.now()}_${Math.random().toString(36).substr(2, 5)}`;

    const newHabit: Habit = {
      id: habitId,
      userId,
      name: body.name.trim(),
      description: body.description || '',
      category: body.category,
      frequency: body.frequency || 'daily',
      target: body.target,
      dueTime: body.dueTime,
      startDate: body.startDate || now.split('T')[0],
      active: body.active !== undefined ? Boolean(body.active) : true,
      createdAt: body.createdAt || now,
    };

    const useMongo = await ensureAuthoritativeMongoReady('POST /api/habits');

    if (useMongo) {
      try {
        await HabitModel.findOneAndUpdate(
          { id: habitId, userId },
          { $set: newHabit },
          { upsert: true, returnDocument: 'after' }
        );
      } catch (dbErr: any) {
        throw classifyMongoPersistenceError(dbErr, 'POST /api/habits');
      }
    }

    const currentHabits = dbService.getHabits(userId).filter((h) => h.id !== habitId);
    currentHabits.push(newHabit);
    dbService.syncHabits(currentHabits, userId);

    return res.status(201).json({
      success: true,
      habit: newHabit,
    });
  } catch (err: any) {
    if (err instanceof DatabasePersistenceError) {
      return sendMongoPersistenceError(res, err);
    }
    return res.status(500).json({
      success: false,
      error: err?.message || 'Failed to create habit',
    });
  }
});

// PUT / PATCH /api/habits/:id - Update an existing habit
async function handleUpdateHabit(req: Request, res: Response) {
  try {
    const userId = (req as any).user.userId;
    const habitId = req.params.id;
    const body = req.body || {};

    if (!habitId) {
      return res.status(400).json({
        success: false,
        error: 'Habit ID is required',
      });
    }

    const updateData: Partial<Habit> = {
      ...sanitizeUpdateBody(body),
      id: habitId,
      userId,
    };

    const useMongo = await ensureAuthoritativeMongoReady('PUT/PATCH /api/habits/:id');
    let updatedHabit: Habit | null = null;

    if (useMongo) {
      try {
        const doc = await HabitModel.findOneAndUpdate(
          { id: habitId, userId },
          { $set: updateData },
          { returnDocument: 'after' }
        ).lean();

        if (!doc) {
          return res.status(404).json({
            success: false,
            error: 'Habit not found',
          });
        }
        updatedHabit = doc as any;
      } catch (dbErr: any) {
        throw classifyMongoPersistenceError(dbErr, 'PUT/PATCH /api/habits/:id');
      }
    }

    const currentHabits = dbService.getHabits(userId);
    const idx = currentHabits.findIndex((h) => h.id === habitId);
    if (idx !== -1) {
      currentHabits[idx] = { ...currentHabits[idx], ...updateData, userId };
      if (!updatedHabit) updatedHabit = currentHabits[idx];
      dbService.syncHabits(currentHabits, userId);
    } else if (!updatedHabit) {
      return res.status(404).json({
        success: false,
        error: 'Habit not found',
      });
    }

    return res.json({
      success: true,
      habit: updatedHabit,
    });
  } catch (err: any) {
    if (err instanceof DatabasePersistenceError) {
      return sendMongoPersistenceError(res, err);
    }
    return res.status(500).json({
      success: false,
      error: err?.message || 'Failed to update habit',
    });
  }
}

habitRouter.put('/:id', requireAuth, handleUpdateHabit);
habitRouter.patch('/:id', requireAuth, handleUpdateHabit);

// DELETE /api/habits/:id - Delete a habit and its completions
habitRouter.delete('/:id', requireAuth, async (req: Request, res: Response) => {
  try {
    const userId = (req as any).user.userId;
    const habitId = req.params.id;

    if (!habitId) {
      return res.status(400).json({
        success: false,
        error: 'Habit ID is required',
      });
    }

    const useMongo = await ensureAuthoritativeMongoReady('DELETE /api/habits/:id');
    let deleted = false;
    if (useMongo) {
      try {
        const result = await HabitModel.deleteOne({
          id: habitId,
          userId,
        });
        if (result.deletedCount && result.deletedCount > 0) {
          deleted = true;
          await HabitCompletionModel.deleteMany({
            habitId,
            userId,
          });
        }
      } catch (dbErr: any) {
        throw classifyMongoPersistenceError(dbErr, 'DELETE /api/habits/:id');
      }
    }

    const currentHabits = dbService.getHabits(userId);
    const existsInDb = currentHabits.some((h) => h.id === habitId);
    if (!useMongo && existsInDb) {
      deleted = true;
    }
    const remainingHabits = currentHabits.filter((h) => h.id !== habitId);
    dbService.syncHabits(remainingHabits, userId);

    const remainingCompletions = dbService.getHabitCompletions(userId).filter(
      (c) => c.habitId !== habitId
    );
    dbService.syncHabitCompletions(remainingCompletions, userId);

    if (!deleted) {
      return res.status(404).json({
        success: false,
        error: 'Habit not found',
      });
    }

    return res.json({
      success: true,
      message: 'Habit and completions deleted successfully',
    });
  } catch (err: any) {
    if (err instanceof DatabasePersistenceError) {
      return sendMongoPersistenceError(res, err);
    }
    return res.status(500).json({
      success: false,
      error: err?.message || 'Failed to delete habit',
    });
  }
});

// GET /api/habits/completions - Retrieve habit completions
habitRouter.get('/completions', requireAuth, async (req: Request, res: Response) => {
  try {
    const userId = (req as any).user.userId;
    let completions: HabitCompletion[] = [];
    const useMongo = await ensureAuthoritativeMongoReady('GET /api/habits/completions');

    if (useMongo) {
      try {
        const mongoCompletions = await HabitCompletionModel.find({ userId }).lean();
        completions = mongoCompletions as any[];
      } catch (dbErr: any) {
        throw classifyMongoPersistenceError(dbErr, 'GET /api/habits/completions');
      }
    } else {
      completions = dbService.getHabitCompletions(userId);
    }

    return res.json({
      success: true,
      completions,
    });
  } catch (err: any) {
    if (err instanceof DatabasePersistenceError) {
      return sendMongoPersistenceError(res, err);
    }
    return res.status(500).json({
      success: false,
      error: err?.message || 'Failed to retrieve habit completions',
    });
  }
});

// POST /api/habits/:id/toggle - Toggle habit completion for a given date
habitRouter.post('/:id/toggle', requireAuth, async (req: Request, res: Response) => {
  try {
    const userId = (req as any).user.userId;
    const habitId = req.params.id;
    const { date, completed } = req.body || {};

    if (!habitId || !date) {
      return res.status(400).json({
        success: false,
        error: 'Habit ID and date are required',
      });
    }

    const todayIST = getTodayISTStr();
    const newStatus = completed !== undefined ? Boolean(completed) : true;

    if (!isTodayDateKey(date)) {
      return res.status(400).json({ success: false, error: 'Habit completion can only be changed for today using a valid YYYY-MM-DD date.' });
    }

    if (newStatus && date > todayIST) {
      return res.status(400).json({
        success: false,
        error: 'A future habit cannot be completed before its scheduled date.',
      });
    }

    if (newStatus && date < todayIST) {
      return res.status(400).json({
        success: false,
        error: 'A previous habit cannot be completed after its scheduled date.',
      });
    }

    const completionId = `hc_${habitId}_${date}`;
    const useMongo = await ensureAuthoritativeMongoReady('POST /api/habits/:id/toggle');

    if (useMongo) {
      try {
        if (newStatus) {
          await HabitCompletionModel.findOneAndUpdate(
            { habitId, date, userId },
            { $set: { id: completionId, habitId, userId, date, completed: true } },
            { upsert: true, returnDocument: 'after' }
          );
        } else {
          await HabitCompletionModel.deleteOne({ habitId, date, userId });
        }
      } catch (dbErr: any) {
        throw classifyMongoPersistenceError(dbErr, 'POST /api/habits/:id/toggle');
      }
    }

    // Update dbService mirror ONLY after authoritative persistence succeeds
    const comps = dbService.getHabitCompletions(userId).filter(
      (c) => !(c.habitId === habitId && c.date === date)
    );
    if (newStatus) {
      comps.push({
        id: completionId,
        habitId,
        userId,
        date,
        completed: true,
      });
    }
    dbService.syncHabitCompletions(comps, userId);

    return res.json({
      success: true,
      completed: newStatus,
      date,
      habitId,
    });
  } catch (err: any) {
    if (err instanceof DatabasePersistenceError) {
      return sendMongoPersistenceError(res, err);
    }
    return res.status(500).json({
      success: false,
      error: err?.message || 'Failed to toggle habit completion',
    });
  }
});
