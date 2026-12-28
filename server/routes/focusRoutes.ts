import express, { type Request, type Response } from 'express';
import { requireAuth } from '../middleware/authMiddleware.ts';
import { FocusSessionModel } from '../models/HabitData.ts';
import { dbService, getTodayISTStr } from '../services/dbService.ts';
import { isValidDateKey } from '../utils/dateValidation.ts';
import {
  DatabasePersistenceError,
  classifyMongoPersistenceError,
  ensureAuthoritativeMongoReady,
  sendMongoPersistenceError,
} from '../utils/mongoPersistence.ts';
import type { FocusSession } from '../../src/types.ts';

export const focusRouter = express.Router();

const SAFE_FOCUS_ID_PATTERN = /^[a-zA-Z0-9._:-]+$/;
const MAX_FOCUS_ID_LENGTH = 128;

// GET /api/focus - Retrieve focus sessions for authenticated user
focusRouter.get('/', requireAuth, async (req: Request, res: Response) => {
  try {
    const userId = (req as any).user.userId;
    const { date } = req.query;
    let dateFilter: string | undefined;
    if (date !== undefined && date !== '') {
      if (typeof date !== 'string' || !isValidDateKey(date.trim())) {
        return res.status(400).json({
          success: false,
          error: 'Invalid date query parameter. Expected valid YYYY-MM-DD.',
        });
      }
      dateFilter = date.trim();
    }

    let focusSessions: FocusSession[] = [];
    const useMongo = await ensureAuthoritativeMongoReady('GET /api/focus');

    if (useMongo) {
      try {
        const filter: any = { userId };
        if (dateFilter) {
          filter.date = dateFilter;
        }
        const docs = await FocusSessionModel.find(filter).sort({ startedAt: -1 }).lean();
        focusSessions = docs as any[];
      } catch (err: any) {
        throw classifyMongoPersistenceError(err, 'GET /api/focus');
      }
    } else {
      focusSessions = dbService.getFocusSessions(userId);
      if (dateFilter) {
        focusSessions = focusSessions.filter((s) => s.date === dateFilter);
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
    console.error('[FocusRoutes] GET / error:', err?.message || err);
    return res.status(500).json({
      success: false,
      error: 'Failed to fetch focus sessions',
    });
  }
});

const ALLOWED_ENTITY_TYPES = new Set(['task', 'habit', 'revision', 'syllabus', 'custom']);
const MAX_SESSION_SECONDS = 86400; // 24h hard sanity cap

function normalizeFocusSession(
  sessionData: any,
  userId: string,
  existing?: FocusSession | null,
  forcedId?: string
): { session?: FocusSession; error?: string } {
  if (!sessionData || typeof sessionData !== 'object') {
    return { error: 'Invalid focus session payload.' };
  }

  const rawId = typeof forcedId === 'string' && forcedId.trim() ? forcedId.trim() : sessionData.id;
  if (
    typeof rawId !== 'string' ||
    !rawId.trim() ||
    rawId.trim().length > MAX_FOCUS_ID_LENGTH ||
    !SAFE_FOCUS_ID_PATTERN.test(rawId.trim())
  ) {
    return { error: 'Invalid focus session ID.' };
  }

  const mergedDate = sessionData.date !== undefined ? sessionData.date : existing?.date;
  if (typeof mergedDate !== 'string' || !isValidDateKey(mergedDate.trim())) {
    return { error: 'Invalid session date. Expected valid calendar YYYY-MM-DD.' };
  }
  const todayIST = getTodayISTStr();
  if (mergedDate.trim() > todayIST) {
    return { error: 'Future-dated focus sessions are not allowed.' };
  }

  const mergedSeconds =
    sessionData.actualSecondsSpent !== undefined
      ? sessionData.actualSecondsSpent
      : existing?.actualSecondsSpent;
  if (
    typeof mergedSeconds !== 'number' ||
    !Number.isFinite(mergedSeconds) ||
    mergedSeconds < 0 ||
    mergedSeconds > MAX_SESSION_SECONDS
  ) {
    return {
      error: `Invalid actualSecondsSpent. Must be a number between 0 and ${MAX_SESSION_SECONDS}.`,
    };
  }

  const rawEntityType =
    sessionData.entityType !== undefined ? sessionData.entityType : existing?.entityType;
  const normalizedEntityType =
    typeof rawEntityType === 'string' && ALLOWED_ENTITY_TYPES.has(rawEntityType)
      ? (rawEntityType as FocusSession['entityType'])
      : undefined;

  const pickOptionalString = (field: keyof FocusSession): string | undefined => {
    const val = sessionData[field] !== undefined ? sessionData[field] : existing?.[field];
    if (val === null) return undefined;
    if (typeof val === 'string' && val.trim()) return val.trim();
    return undefined;
  };

  const pickOptionalNumber = (field: keyof FocusSession): number | undefined => {
    const val = sessionData[field] !== undefined ? sessionData[field] : existing?.[field];
    if (val === null) return undefined;
    if (typeof val === 'number' && Number.isFinite(val)) return val;
    return undefined;
  };

  const parentSessionId = pickOptionalString('parentSessionId');
  const segmentIndex = pickOptionalNumber('segmentIndex');
  const taskId = pickOptionalString('taskId');
  const habitId = pickOptionalString('habitId');
  const syllabusTopicId = pickOptionalString('syllabusTopicId');
  const syllabusSubject = pickOptionalString('syllabusSubject');
  const revisionScheduleId = pickOptionalString('revisionScheduleId');
  const revisionStepIndex = pickOptionalNumber('revisionStepIndex');
  const revisionLabel = pickOptionalString('revisionLabel');
  const taskCategory = pickOptionalString('taskCategory') as FocusSession['taskCategory'];
  const notes =
    sessionData.notes !== undefined
      ? typeof sessionData.notes === 'string'
        ? sessionData.notes.trim().slice(0, 1000) || undefined
        : undefined
      : existing?.notes;

  const rawTags = sessionData.tags !== undefined ? sessionData.tags : existing?.tags;
  const tags: string[] | undefined = Array.isArray(rawTags)
    ? (() => {
        const seen = new Set<string>();
        const cleaned: string[] = [];
        for (const t of rawTags) {
          if (typeof t !== 'string') continue;
          const val = t.trim().replace(/\s+/g, ' ').slice(0, 32);
          if (!val) continue;
          const key = val.toLowerCase();
          if (seen.has(key)) continue;
          seen.add(key);
          cleaned.push(val);
          if (cleaned.length >= 8) break;
        }
        return cleaned.length > 0 ? cleaned : undefined;
      })()
    : undefined;

  const rawBreak =
    sessionData.actualBreakSeconds !== undefined
      ? sessionData.actualBreakSeconds
      : existing?.actualBreakSeconds;
  const rawScheduledBreak =
    sessionData.scheduledBreakSeconds !== undefined
      ? sessionData.scheduledBreakSeconds
      : existing?.scheduledBreakSeconds;

  const rawTitle =
    sessionData.taskTitle !== undefined ? sessionData.taskTitle : existing?.taskTitle;
  const taskTitle =
    typeof rawTitle === 'string' && rawTitle.trim() ? rawTitle.trim().slice(0, 200) : 'Focus Session';

  const rawTargetMins =
    sessionData.targetFocusMinutes !== undefined
      ? sessionData.targetFocusMinutes
      : existing?.targetFocusMinutes;
  const targetFocusMinutes =
    typeof rawTargetMins === 'number' && Number.isFinite(rawTargetMins) && rawTargetMins > 0
      ? Math.min(720, Math.round(rawTargetMins))
      : Math.max(1, Math.round(mergedSeconds / 60) || 25);

  const session: FocusSession = {
    id: rawId.trim(),
    userId,
    ...(parentSessionId ? { parentSessionId } : {}),
    ...(segmentIndex !== undefined ? { segmentIndex } : {}),
    ...(normalizedEntityType ? { entityType: normalizedEntityType } : {}),
    ...(taskId ? { taskId } : {}),
    ...(habitId ? { habitId } : {}),
    taskTitle,
    ...(taskCategory ? { taskCategory } : {}),
    isHabit: Boolean(sessionData.isHabit !== undefined ? sessionData.isHabit : existing?.isHabit),
    ...(syllabusTopicId ? { syllabusTopicId } : {}),
    ...(syllabusSubject ? { syllabusSubject } : {}),
    ...(revisionScheduleId ? { revisionScheduleId } : {}),
    ...(revisionStepIndex !== undefined ? { revisionStepIndex } : {}),
    ...(revisionLabel ? { revisionLabel } : {}),
    mode:
      (sessionData.mode !== undefined ? sessionData.mode : existing?.mode) || '50/10',
    targetFocusMinutes,
    actualSecondsSpent: Math.round(mergedSeconds),
    ...(typeof rawBreak === 'number' && Number.isFinite(rawBreak) && rawBreak >= 0
      ? { actualBreakSeconds: Math.round(rawBreak) }
      : {}),
    ...(typeof rawScheduledBreak === 'number' &&
    Number.isFinite(rawScheduledBreak) &&
    rawScheduledBreak >= 0
      ? { scheduledBreakSeconds: Math.round(rawScheduledBreak) }
      : {}),
    date: mergedDate.trim(),
    startedAt:
      (typeof sessionData.startedAt === 'string' && sessionData.startedAt.trim()
        ? sessionData.startedAt.trim()
        : existing?.startedAt) || new Date().toISOString(),
    completedAt:
      (typeof sessionData.completedAt === 'string' && sessionData.completedAt.trim()
        ? sessionData.completedAt.trim()
        : existing?.completedAt) || new Date().toISOString(),
    wasCompletedNaturally: Boolean(
      sessionData.wasCompletedNaturally !== undefined
        ? sessionData.wasCompletedNaturally
        : existing?.wasCompletedNaturally
    ),
    ...(notes !== undefined ? { notes } : {}),
    ...(tags !== undefined ? { tags } : {}),
  };

  return { session };
}

// POST /api/focus - Save or update a focus session
focusRouter.post('/', requireAuth, async (req: Request, res: Response) => {
  try {
    const userId = (req as any).user.userId;
    const { session, error } = normalizeFocusSession(req.body, userId);

    if (error || !session) {
      return res.status(400).json({
        success: false,
        error: error || 'Invalid focus session payload. Required: id, date, actualSecondsSpent',
      });
    }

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
    console.error('[FocusRoutes] POST / error:', err?.message || err);
    return res.status(500).json({
      success: false,
      error: 'Failed to save focus session',
    });
  }
});

// Shared handler for PUT /api/focus/:id and PATCH /api/focus/:id
async function handleUpdateFocusSession(req: Request, res: Response) {
  try {
    const userId = (req as any).user.userId;
    const rawId = typeof req.params.id === 'string' ? req.params.id.trim() : '';

    if (!rawId) {
      return res.status(400).json({ success: false, error: 'Session ID required' });
    }

    const useMongo = await ensureAuthoritativeMongoReady(`${req.method} /api/focus/:id`);
    let existing: FocusSession | null = null;

    if (useMongo) {
      try {
        const doc = await FocusSessionModel.findOne({ id: rawId, userId }).lean();
        existing = doc ? (doc as any as FocusSession) : null;
      } catch (err: any) {
        throw classifyMongoPersistenceError(err, `${req.method} /api/focus/:id`);
      }
    } else {
      existing = dbService.getFocusSessions(userId).find((s) => s.id === rawId) || null;
    }

    if (!existing && req.method === 'PATCH') {
      return res.status(404).json({
        success: false,
        error: 'Focus session not found',
      });
    }

    const { session, error } = normalizeFocusSession(req.body, userId, existing, rawId);
    if (error || !session) {
      return res.status(400).json({
        success: false,
        error: error || 'Invalid focus session update payload',
      });
    }

    if (session.actualSecondsSpent < 1) {
      return res.status(400).json({
        success: false,
        error: 'Duration must be at least 1 second.',
      });
    }

    if (useMongo) {
      try {
        await FocusSessionModel.findOneAndUpdate(
          { id: session.id, userId },
          { $set: { ...session, userId } },
          { upsert: req.method === 'PUT', returnDocument: 'after' }
        );
      } catch (err: any) {
        throw classifyMongoPersistenceError(err, `${req.method} /api/focus/:id`);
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
    console.error('[FocusRoutes] UPDATE /:id error:', err?.message || err);
    return res.status(500).json({
      success: false,
      error: 'Failed to update focus session',
    });
  }
}

focusRouter.put('/:id', requireAuth, handleUpdateFocusSession);
focusRouter.patch('/:id', requireAuth, handleUpdateFocusSession);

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
    console.error('[FocusRoutes] DELETE /:id error:', err?.message || err);
    return res.status(500).json({
      success: false,
      error: 'Failed to delete focus session',
    });
  }
});
