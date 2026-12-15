import express, { type Request, type Response } from 'express';
import { requireAuth } from '../middleware/authMiddleware.ts';
import { FocusSessionModel } from '../models/HabitData.ts';
import { dbService } from '../services/dbService.ts';
import {
  DatabasePersistenceError,
  classifyMongoPersistenceError,
  ensureAuthoritativeMongoReady,
  sendMongoPersistenceError,
} from '../utils/mongoPersistence.ts';
import type { FocusSession } from '../../src/types.ts';

export const focusRouter = express.Router();

// GET /api/focus - Retrieve focus sessions for authenticated user
focusRouter.get('/', requireAuth, async (req: Request, res: Response) => {
  try {
    const userId = (req as any).user.userId;
    const { date } = req.query;

    let focusSessions: FocusSession[] = [];
    const useMongo = await ensureAuthoritativeMongoReady('GET /api/focus');

    if (useMongo) {
      try {
        const filter: any = { userId };
        if (date && typeof date === 'string') {
          filter.date = date;
        }
        const docs = await FocusSessionModel.find(filter).sort({ startedAt: -1 }).lean();
        focusSessions = docs as any[];
      } catch (err: any) {
        throw classifyMongoPersistenceError(err, 'GET /api/focus');
      }
    } else {
      focusSessions = dbService.getFocusSessions(userId);
      if (date && typeof date === 'string') {
        focusSessions = focusSessions.filter((s) => s.date === date);
      }
    }

    return res.json({
      success: true,
      focusSessions,
      source: useMongo ? 'mongodb' : 'local_fallback',
    });
  } catch (err: any) {
    if (err instanceof DatabasePersistenceError) {
      return sendMongoPersistenceError(res, err);
    }
    return res.status(500).json({
      success: false,
      error: err?.message || 'Failed to fetch focus sessions',
    });
  }
});

// POST /api/focus - Save or update a focus session
focusRouter.post('/', requireAuth, async (req: Request, res: Response) => {
  try {
    const userId = (req as any).user.userId;
    const sessionData = req.body;

    if (
      !sessionData ||
      typeof sessionData.id !== 'string' ||
      !sessionData.id.trim() ||
      typeof sessionData.date !== 'string' ||
      !sessionData.date.trim() ||
      typeof sessionData.actualSecondsSpent !== 'number' ||
      !Number.isFinite(sessionData.actualSecondsSpent)
    ) {
      return res.status(400).json({
        success: false,
        error: 'Invalid focus session payload. Required: id, date, actualSecondsSpent',
      });
    }

    const allowedEntityTypes = new Set(['task', 'habit', 'revision', 'syllabus', 'custom']);
    const normalizedEntityType =
      typeof sessionData.entityType === 'string' && allowedEntityTypes.has(sessionData.entityType)
        ? (sessionData.entityType as FocusSession['entityType'])
        : undefined;

    const session: FocusSession = {
      id: sessionData.id.trim(),
      userId,
      ...(typeof sessionData.parentSessionId === 'string' && sessionData.parentSessionId.trim()
        ? { parentSessionId: sessionData.parentSessionId.trim() }
        : {}),
      ...(typeof sessionData.segmentIndex === 'number' && Number.isFinite(sessionData.segmentIndex)
        ? { segmentIndex: sessionData.segmentIndex }
        : {}),
      ...(normalizedEntityType ? { entityType: normalizedEntityType } : {}),
      ...(typeof sessionData.taskId === 'string' && sessionData.taskId.trim()
        ? { taskId: sessionData.taskId.trim() }
        : {}),
      ...(typeof sessionData.habitId === 'string' && sessionData.habitId.trim()
        ? { habitId: sessionData.habitId.trim() }
        : {}),
      taskTitle: sessionData.taskTitle || 'Focus Session',
      taskCategory: sessionData.taskCategory,
      isHabit: Boolean(sessionData.isHabit),
      ...(typeof sessionData.syllabusTopicId === 'string' && sessionData.syllabusTopicId.trim()
        ? { syllabusTopicId: sessionData.syllabusTopicId.trim() }
        : {}),
      ...(typeof sessionData.syllabusSubject === 'string' && sessionData.syllabusSubject.trim()
        ? { syllabusSubject: sessionData.syllabusSubject.trim() }
        : {}),
      ...(typeof sessionData.revisionScheduleId === 'string' && sessionData.revisionScheduleId.trim()
        ? { revisionScheduleId: sessionData.revisionScheduleId.trim() }
        : {}),
      ...(typeof sessionData.revisionStepIndex === 'number' && Number.isFinite(sessionData.revisionStepIndex)
        ? { revisionStepIndex: sessionData.revisionStepIndex }
        : {}),
      ...(typeof sessionData.revisionLabel === 'string' && sessionData.revisionLabel.trim()
        ? { revisionLabel: sessionData.revisionLabel.trim() }
        : {}),
      mode: sessionData.mode || '50/10',
      targetFocusMinutes: sessionData.targetFocusMinutes || 25,
      actualSecondsSpent: sessionData.actualSecondsSpent,
      ...(typeof sessionData.actualBreakSeconds === 'number' &&
      Number.isFinite(sessionData.actualBreakSeconds) &&
      sessionData.actualBreakSeconds >= 0
        ? { actualBreakSeconds: Math.round(sessionData.actualBreakSeconds) }
        : {}),
      ...(typeof sessionData.scheduledBreakSeconds === 'number' &&
      Number.isFinite(sessionData.scheduledBreakSeconds) &&
      sessionData.scheduledBreakSeconds >= 0
        ? { scheduledBreakSeconds: Math.round(sessionData.scheduledBreakSeconds) }
        : {}),
      date: sessionData.date,
      startedAt: sessionData.startedAt || new Date().toISOString(),
      completedAt: sessionData.completedAt || new Date().toISOString(),
      wasCompletedNaturally: Boolean(sessionData.wasCompletedNaturally),
      notes: sessionData.notes,
    };

    const useMongo = await ensureAuthoritativeMongoReady('POST /api/focus');
    if (useMongo) {
      try {
        await FocusSessionModel.findOneAndUpdate(
          { id: session.id, userId },
          { $set: { ...session, userId } },
          { upsert: true, returnDocument: 'after' }
        );
      } catch (err: any) {
        throw classifyMongoPersistenceError(err, 'POST /api/focus');
      }
    }

    dbService.saveFocusSession(session, userId);

    return res.json({
      success: true,
      focusSession: session,
    });
  } catch (err: any) {
    if (err instanceof DatabasePersistenceError) {
      return sendMongoPersistenceError(res, err);
    }
    return res.status(500).json({
      success: false,
      error: err?.message || 'Failed to save focus session',
    });
  }
});

// DELETE /api/focus (missing ID) -> 400
focusRouter.delete('/', requireAuth, (_req: Request, res: Response) => {
  return res.status(400).json({ success: false, error: 'Session ID required' });
});

// DELETE /api/focus/:id - Delete a focus session
focusRouter.delete('/:id', requireAuth, async (req: Request, res: Response) => {
  try {
    const userId = (req as any).user.userId;
    const { id } = req.params;

    if (!id) {
      return res.status(400).json({ success: false, error: 'Session ID required' });
    }

    const useMongo = await ensureAuthoritativeMongoReady('DELETE /api/focus/:id');
    if (useMongo) {
      try {
        await FocusSessionModel.deleteOne({ id, userId });
      } catch (err: any) {
        throw classifyMongoPersistenceError(err, 'DELETE /api/focus/:id');
      }
    }

    dbService.deleteFocusSession(id, userId);

    return res.json({ success: true });
  } catch (err: any) {
    if (err instanceof DatabasePersistenceError) {
      return sendMongoPersistenceError(res, err);
    }
    return res.status(500).json({
      success: false,
      error: err?.message || 'Failed to delete focus session',
    });
  }
});
