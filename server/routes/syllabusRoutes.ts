import express, { type Request, type Response } from 'express';
import { requireAuth } from '../middleware/authMiddleware.ts';
import { SyllabusPlanModel } from '../models/Syllabus.ts';
import { dbService } from '../services/dbService.ts';
import {
  DatabasePersistenceError,
  classifyMongoPersistenceError,
  ensureAuthoritativeMongoReady,
  sendMongoPersistenceError,
} from '../utils/mongoPersistence.ts';
import {
  generateSyllabusId,
  selectActiveSyllabusPlan,
  sortSyllabusPlans,
} from '../../shared/syllabusUtils.ts';
import { emitSyllabusDiagLog } from '../../shared/syllabusDiag.ts';
import {
  SYLLABUS_TEMPLATES,
  cloneTemplateForUser,
} from '../../shared/syllabusTemplates.ts';
import type {
  SyllabusPlan,
  SyllabusSubject,
  SyllabusChapter,
  SyllabusTopic,
} from '../../src/types.ts';

function sanitizeUpdateBody(input: unknown): Record<string, any> {
  if (!input || typeof input !== 'object' || Array.isArray(input)) return {};
  const clean: Record<string, any> = {};
  for (const [key, value] of Object.entries(input as Record<string, any>)) {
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

/**
 * Strictly scopes all MongoDB syllabus queries to the authenticated user.
 * Matches plans owned via either `userId` or `ownerUserId` for the exact
 * authenticated `req.user.userId` without ever relaxing user isolation.
 */
function buildOwnedPlansFilter(userId: string) {
  return {
    $or: [{ userId }, { ownerUserId: userId }],
  };
}

function buildOwnedPlanByIdFilter(planId: string, userId: string) {
  return {
    id: planId,
    $or: [{ userId }, { ownerUserId: userId }],
  };
}

function normalizeLoadedPlan(raw: any, userId: string): SyllabusPlan {
  return {
    ...raw,
    id: String(raw?.id || ''),
    userId: String(raw?.userId || userId),
    ownerUserId: String(raw?.ownerUserId || raw?.userId || userId),
    subjects: Array.isArray(raw?.subjects) ? raw.subjects : [],
  } as SyllabusPlan;
}

async function findOwnedPlanForMutation(
  planId: string,
  userId: string,
  useMongo: boolean,
  contextLabel: string
): Promise<SyllabusPlan | null> {
  if (useMongo) {
    try {
      const doc = (await SyllabusPlanModel.findOne(buildOwnedPlanByIdFilter(planId, userId))
        .select('-_id -__v')
        .lean()) as any;
      return doc ? normalizeLoadedPlan(doc, userId) : null;
    } catch (err) {
      throw classifyMongoPersistenceError(err, contextLabel);
    }
  }
  return dbService.getSyllabusPlans(userId).find((p) => p.id === planId) || null;
}

async function persistSubjectsUpdate(
  planId: string,
  userId: string,
  plan: SyllabusPlan,
  useMongo: boolean,
  contextLabel: string
): Promise<void> {
  if (useMongo) {
    try {
      await SyllabusPlanModel.updateOne(buildOwnedPlanByIdFilter(planId, userId), {
        $set: {
          userId,
          ownerUserId: userId,
          subjects: plan.subjects,
          updatedAt: plan.updatedAt,
        },
      });
    } catch (err) {
      throw classifyMongoPersistenceError(err, contextLabel);
    }
  }
  dbService.saveSyllabusPlan(userId, plan);
}

export const syllabusRouter = express.Router();

// Private user curriculum data must never be cached by browsers, proxies, or CDNs
syllabusRouter.use((_req, res, next) => {
  res.setHeader('Cache-Control', 'no-store, no-cache, must-revalidate, private');
  res.setHeader('Pragma', 'no-cache');
  next();
});

/**
 * GET /api/syllabus/templates - List available curriculum templates
 */
syllabusRouter.get('/templates', requireAuth, (_req: Request, res: Response) => {
  return res.json({
    success: true,
    templates: SYLLABUS_TEMPLATES.map((t) => ({
      id: t.id,
      title: t.title,
      targetExam: t.targetExam,
      description: t.description,
      category: t.category,
      subjectsCount: t.subjectsCount,
      topicsCount: t.topicsCount,
      icon: t.icon,
    })),
  });
});

/**
 * POST /api/syllabus/templates/:templateId/clone - Clone a template into a user's isolated syllabus
 */
syllabusRouter.post('/templates/:templateId/clone', requireAuth, async (req: Request, res: Response) => {
  try {
    const userId = (req as any).user.userId;
    const { templateId } = req.params;
    const { customTitle } = req.body || {};

    const template = SYLLABUS_TEMPLATES.find((t) => t.id === templateId);
    if (!template) {
      return res.status(404).json({
        success: false,
        error: 'Syllabus template not found',
      });
    }

    const useMongo = await ensureAuthoritativeMongoReady('POST /api/syllabus/templates/:templateId/clone');

    // Clone into a fresh, isolated plan with all zero-states
    const clonedPlan = cloneTemplateForUser(template, userId, customTitle);

    if (useMongo) {
      try {
        await SyllabusPlanModel.updateMany(buildOwnedPlansFilter(userId), { $set: { isDefault: false } });
        await SyllabusPlanModel.create(clonedPlan);
      } catch (mErr) {
        throw classifyMongoPersistenceError(mErr, 'POST /api/syllabus/templates/:templateId/clone');
      }
    }

    dbService.saveSyllabusPlan(userId, clonedPlan);

    return res.status(201).json({
      success: true,
      message: `Template "${template.title}" cloned successfully`,
      plan: clonedPlan,
    });
  } catch (err: any) {
    if (err instanceof DatabasePersistenceError) {
      return sendMongoPersistenceError(res, err);
    }
    return res.status(500).json({
      success: false,
      error: err?.message || 'Failed to clone syllabus template',
    });
  }
});

/**
 * GET /api/syllabus - Retrieve all syllabus plans for the authenticated user
 * Strictly user-isolated; fails closed with HTTP 503 if authoritative MongoDB is unavailable
 * instead of returning fabricated empty plans from ephemeral storage.
 */
syllabusRouter.get('/', requireAuth, async (req: Request, res: Response) => {
  try {
    const userId = (req as any).user.userId;
    const useMongo = await ensureAuthoritativeMongoReady('GET /api/syllabus');
    let plans: SyllabusPlan[] = [];

    if (useMongo) {
      try {
        const mongoPlans = await SyllabusPlanModel.find(buildOwnedPlansFilter(userId))
          .select('-_id -__v')
          .lean();
        plans = (mongoPlans as any[]).map((plan) => normalizeLoadedPlan(plan, userId));
      } catch (err) {
        throw classifyMongoPersistenceError(err, 'GET /api/syllabus');
      }
    } else {
      plans = dbService.getSyllabusPlans(userId);
    }

    const sortedPlans = sortSyllabusPlans(plans || []);
    const activePlan = selectActiveSyllabusPlan(sortedPlans);

    emitSyllabusDiagLog(
      '[Syllabus API] GET /api/syllabus',
      {
        source: useMongo ? 'mongodb_atlas' : 'local_fallback',
        plansCount: sortedPlans.length,
        activePlanId: activePlan?.id || null,
        activeSubjectsCount: activePlan?.subjects?.length || 0,
      },
      { queryDebug: req.query?.debug_syllabus }
    );

    return res.json({
      success: true,
      plans: sortedPlans,
      activePlanId: activePlan?.id || null,
      source: useMongo ? 'mongodb_atlas' : 'local_fallback',
    });
  } catch (err: any) {
    if (err instanceof DatabasePersistenceError) {
      return sendMongoPersistenceError(res, err);
    }
    return res.status(500).json({
      success: false,
      error: err?.message || 'Failed to retrieve syllabus plans',
    });
  }
});

/**
 * POST /api/syllabus - Create a new syllabus plan
 */
syllabusRouter.post('/', requireAuth, async (req: Request, res: Response) => {
  try {
    const userId = (req as any).user.userId;
    const { title, description, targetExam, examDate, isDefault, subjects } = req.body || {};

    if (typeof title !== 'string' || !title.trim()) {
      return res.status(400).json({
        success: false,
        error: 'Syllabus plan title is required',
      });
    }

    const useMongo = await ensureAuthoritativeMongoReady('POST /api/syllabus');

    const now = new Date().toISOString();
    const newPlan: SyllabusPlan = {
      id: generateSyllabusId('plan'),
      userId,
      ownerUserId: userId,
      title: title.trim(),
      description: (description || '').trim(),
      targetExam: (targetExam || '').trim(),
      examDate: examDate || null,
      isDefault: Boolean(isDefault),
      subjects: Array.isArray(subjects) ? subjects : [],
      createdAt: now,
      updatedAt: now,
    };

    if (useMongo) {
      try {
        if (newPlan.isDefault) {
          await SyllabusPlanModel.updateMany(buildOwnedPlansFilter(userId), { $set: { isDefault: false } });
        }
        await SyllabusPlanModel.create(newPlan);
      } catch (mErr) {
        throw classifyMongoPersistenceError(mErr, 'POST /api/syllabus');
      }
    }

    dbService.saveSyllabusPlan(userId, newPlan);

    return res.status(201).json({
      success: true,
      plan: newPlan,
    });
  } catch (err: any) {
    if (err instanceof DatabasePersistenceError) {
      return sendMongoPersistenceError(res, err);
    }
    return res.status(500).json({
      success: false,
      error: err?.message || 'Failed to create syllabus plan',
    });
  }
});

/**
 * PUT /api/syllabus/:id - Update an entire syllabus plan
 */
syllabusRouter.put('/:id', requireAuth, async (req: Request, res: Response) => {
  try {
    const userId = (req as any).user.userId;
    const planId = req.params.id;
    const updateData = req.body || {};

    const useMongo = await ensureAuthoritativeMongoReady('PUT /api/syllabus/:id');
    const existingPlan = await findOwnedPlanForMutation(planId, userId, useMongo, 'PUT /api/syllabus/:id');

    if (!existingPlan) {
      return res.status(404).json({
        success: false,
        error: 'Syllabus plan not found or unauthorized',
      });
    }

    const now = new Date().toISOString();
    const updatedPlan: SyllabusPlan = {
      ...existingPlan,
      ...sanitizeUpdateBody(updateData),
      id: planId,
      userId,
      ownerUserId: userId,
      updatedAt: now,
    };

    if (useMongo) {
      try {
        if (updatedPlan.isDefault) {
          await SyllabusPlanModel.updateMany(
            { id: { $ne: planId }, ...buildOwnedPlansFilter(userId) },
            { $set: { isDefault: false } }
          );
        }
        await SyllabusPlanModel.findOneAndUpdate(
          buildOwnedPlanByIdFilter(planId, userId),
          { $set: updatedPlan },
          { upsert: false }
        );
      } catch (mErr) {
        throw classifyMongoPersistenceError(mErr, 'PUT /api/syllabus/:id');
      }
    }

    dbService.saveSyllabusPlan(userId, updatedPlan);

    return res.json({
      success: true,
      plan: updatedPlan,
    });
  } catch (err: any) {
    if (err instanceof DatabasePersistenceError) {
      return sendMongoPersistenceError(res, err);
    }
    return res.status(500).json({
      success: false,
      error: err?.message || 'Failed to update syllabus plan',
    });
  }
});

/**
 * DELETE /api/syllabus/:id - Delete a syllabus plan
 */
syllabusRouter.delete('/:id', requireAuth, async (req: Request, res: Response) => {
  try {
    const userId = (req as any).user.userId;
    const planId = req.params.id;
    const useMongo = await ensureAuthoritativeMongoReady('DELETE /api/syllabus/:id');

    let mongoDeleted = false;
    if (useMongo) {
      try {
        const result = await SyllabusPlanModel.deleteOne(buildOwnedPlanByIdFilter(planId, userId));
        mongoDeleted = Boolean(result?.deletedCount && result.deletedCount > 0);
      } catch (mErr) {
        throw classifyMongoPersistenceError(mErr, 'DELETE /api/syllabus/:id');
      }
    }

    const localDeleted = dbService.deleteSyllabusPlan(userId, planId);

    return res.json({
      success: true,
      message: 'Syllabus plan deleted successfully',
      deleted: useMongo ? mongoDeleted : localDeleted,
    });
  } catch (err: any) {
    if (err instanceof DatabasePersistenceError) {
      return sendMongoPersistenceError(res, err);
    }
    return res.status(500).json({
      success: false,
      error: err?.message || 'Failed to delete syllabus plan',
    });
  }
});

/**
 * POST /api/syllabus/:planId/subjects - Add a subject to a plan
 */
syllabusRouter.post('/:planId/subjects', requireAuth, async (req: Request, res: Response) => {
  try {
    const userId = (req as any).user.userId;
    const planId = req.params.planId;
    const { name, description, icon, color } = req.body || {};

    if (typeof name !== 'string' || !name.trim()) {
      return res.status(400).json({
        success: false,
        error: 'Subject name is required',
      });
    }

    const useMongo = await ensureAuthoritativeMongoReady('POST /api/syllabus/:planId/subjects');
    const plan = await findOwnedPlanForMutation(planId, userId, useMongo, 'POST /api/syllabus/:planId/subjects');

    if (!plan) {
      return res.status(404).json({ success: false, error: 'Syllabus plan not found' });
    }

    const newSubject: SyllabusSubject = {
      id: generateSyllabusId('subj'),
      name: name.trim(),
      description: (description || '').trim(),
      icon: icon || '📚',
      color: color || '#10b981',
      order: (plan.subjects?.length || 0) + 1,
      chapters: [],
    };

    plan.subjects = [...(plan.subjects || []), newSubject];
    plan.updatedAt = new Date().toISOString();

    await persistSubjectsUpdate(planId, userId, plan, useMongo, 'POST /api/syllabus/:planId/subjects');

    return res.status(201).json({
      success: true,
      subject: newSubject,
      plan,
    });
  } catch (err: any) {
    if (err instanceof DatabasePersistenceError) {
      return sendMongoPersistenceError(res, err);
    }
    return res.status(500).json({
      success: false,
      error: err?.message || 'Failed to add subject',
    });
  }
});

/**
 * PUT /api/syllabus/:planId/subjects/:subjectId - Edit a subject
 */
syllabusRouter.put('/:planId/subjects/:subjectId', requireAuth, async (req: Request, res: Response) => {
  try {
    const userId = (req as any).user.userId;
    const { planId, subjectId } = req.params;
    const { name, description, icon, color, order } = req.body || {};

    const useMongo = await ensureAuthoritativeMongoReady('PUT /api/syllabus/:planId/subjects/:subjectId');
    const plan = await findOwnedPlanForMutation(
      planId,
      userId,
      useMongo,
      'PUT /api/syllabus/:planId/subjects/:subjectId'
    );

    if (!plan) {
      return res.status(404).json({ success: false, error: 'Syllabus plan not found' });
    }

    const subIdx = (plan.subjects || []).findIndex((s) => s.id === subjectId);
    if (subIdx === -1) {
      return res.status(404).json({ success: false, error: 'Subject not found' });
    }

    const currentSub = plan.subjects[subIdx];
    plan.subjects[subIdx] = {
      ...currentSub,
      name: name !== undefined ? String(name).trim() : currentSub.name,
      description: description !== undefined ? String(description).trim() : currentSub.description,
      icon: icon !== undefined ? icon : currentSub.icon,
      color: color !== undefined ? color : currentSub.color,
      order: order !== undefined ? order : currentSub.order,
    };
    plan.updatedAt = new Date().toISOString();

    await persistSubjectsUpdate(planId, userId, plan, useMongo, 'PUT /api/syllabus/:planId/subjects/:subjectId');

    return res.json({
      success: true,
      subject: plan.subjects[subIdx],
      plan,
    });
  } catch (err: any) {
    if (err instanceof DatabasePersistenceError) {
      return sendMongoPersistenceError(res, err);
    }
    return res.status(500).json({
      success: false,
      error: err?.message || 'Failed to update subject',
    });
  }
});

/**
 * DELETE /api/syllabus/:planId/subjects/:subjectId - Delete a subject
 */
syllabusRouter.delete('/:planId/subjects/:subjectId', requireAuth, async (req: Request, res: Response) => {
  try {
    const userId = (req as any).user.userId;
    const { planId, subjectId } = req.params;

    const useMongo = await ensureAuthoritativeMongoReady('DELETE /api/syllabus/:planId/subjects/:subjectId');
    const plan = await findOwnedPlanForMutation(
      planId,
      userId,
      useMongo,
      'DELETE /api/syllabus/:planId/subjects/:subjectId'
    );

    if (!plan) {
      return res.status(404).json({ success: false, error: 'Syllabus plan not found' });
    }

    plan.subjects = (plan.subjects || []).filter((s) => s.id !== subjectId);
    plan.updatedAt = new Date().toISOString();

    await persistSubjectsUpdate(planId, userId, plan, useMongo, 'DELETE /api/syllabus/:planId/subjects/:subjectId');

    return res.json({
      success: true,
      message: 'Subject deleted successfully',
      plan,
    });
  } catch (err: any) {
    if (err instanceof DatabasePersistenceError) {
      return sendMongoPersistenceError(res, err);
    }
    return res.status(500).json({
      success: false,
      error: err?.message || 'Failed to delete subject',
    });
  }
});

/**
 * POST /api/syllabus/:planId/subjects/:subjectId/chapters - Add a chapter to a subject
 */
syllabusRouter.post('/:planId/subjects/:subjectId/chapters', requireAuth, async (req: Request, res: Response) => {
  try {
    const userId = (req as any).user.userId;
    const { planId, subjectId } = req.params;
    const { name, description } = req.body || {};

    if (typeof name !== 'string' || !name.trim()) {
      return res.status(400).json({ success: false, error: 'Chapter name is required' });
    }

    const useMongo = await ensureAuthoritativeMongoReady('POST /api/syllabus/:planId/subjects/:subjectId/chapters');
    const plan = await findOwnedPlanForMutation(
      planId,
      userId,
      useMongo,
      'POST /api/syllabus/:planId/subjects/:subjectId/chapters'
    );

    if (!plan) {
      return res.status(404).json({ success: false, error: 'Syllabus plan not found' });
    }

    const sub = (plan.subjects || []).find((s) => s.id === subjectId);
    if (!sub) {
      return res.status(404).json({ success: false, error: 'Subject not found' });
    }

    const newChapter: SyllabusChapter = {
      id: generateSyllabusId('chap'),
      name: name.trim(),
      description: (description || '').trim(),
      order: (sub.chapters?.length || 0) + 1,
      topics: [],
    };

    sub.chapters = [...(sub.chapters || []), newChapter];
    plan.updatedAt = new Date().toISOString();

    await persistSubjectsUpdate(
      planId,
      userId,
      plan,
      useMongo,
      'POST /api/syllabus/:planId/subjects/:subjectId/chapters'
    );

    return res.status(201).json({
      success: true,
      chapter: newChapter,
      plan,
    });
  } catch (err: any) {
    if (err instanceof DatabasePersistenceError) {
      return sendMongoPersistenceError(res, err);
    }
    return res.status(500).json({
      success: false,
      error: err?.message || 'Failed to add chapter',
    });
  }
});

/**
 * PUT /api/syllabus/:planId/subjects/:subjectId/chapters/:chapterId - Edit a chapter
 */
syllabusRouter.put('/:planId/subjects/:subjectId/chapters/:chapterId', requireAuth, async (req: Request, res: Response) => {
  try {
    const userId = (req as any).user.userId;
    const { planId, subjectId, chapterId } = req.params;
    const { name, description, order } = req.body || {};

    const useMongo = await ensureAuthoritativeMongoReady(
      'PUT /api/syllabus/:planId/subjects/:subjectId/chapters/:chapterId'
    );
    const plan = await findOwnedPlanForMutation(
      planId,
      userId,
      useMongo,
      'PUT /api/syllabus/:planId/subjects/:subjectId/chapters/:chapterId'
    );

    if (!plan) {
      return res.status(404).json({ success: false, error: 'Syllabus plan not found' });
    }

    const sub = (plan.subjects || []).find((s) => s.id === subjectId);
    if (!sub) {
      return res.status(404).json({ success: false, error: 'Subject not found' });
    }

    const chapIdx = (sub.chapters || []).findIndex((c) => c.id === chapterId);
    if (chapIdx === -1) {
      return res.status(404).json({ success: false, error: 'Chapter not found' });
    }

    const currentChap = sub.chapters[chapIdx];
    sub.chapters[chapIdx] = {
      ...currentChap,
      name: name !== undefined ? String(name).trim() : currentChap.name,
      description: description !== undefined ? String(description).trim() : currentChap.description,
      order: order !== undefined ? order : currentChap.order,
    };
    plan.updatedAt = new Date().toISOString();

    await persistSubjectsUpdate(
      planId,
      userId,
      plan,
      useMongo,
      'PUT /api/syllabus/:planId/subjects/:subjectId/chapters/:chapterId'
    );

    return res.json({
      success: true,
      chapter: sub.chapters[chapIdx],
      plan,
    });
  } catch (err: any) {
    if (err instanceof DatabasePersistenceError) {
      return sendMongoPersistenceError(res, err);
    }
    return res.status(500).json({
      success: false,
      error: err?.message || 'Failed to update chapter',
    });
  }
});

/**
 * DELETE /api/syllabus/:planId/subjects/:subjectId/chapters/:chapterId - Delete a chapter
 */
syllabusRouter.delete('/:planId/subjects/:subjectId/chapters/:chapterId', requireAuth, async (req: Request, res: Response) => {
  try {
    const userId = (req as any).user.userId;
    const { planId, subjectId, chapterId } = req.params;

    const useMongo = await ensureAuthoritativeMongoReady(
      'DELETE /api/syllabus/:planId/subjects/:subjectId/chapters/:chapterId'
    );
    const plan = await findOwnedPlanForMutation(
      planId,
      userId,
      useMongo,
      'DELETE /api/syllabus/:planId/subjects/:subjectId/chapters/:chapterId'
    );

    if (!plan) {
      return res.status(404).json({ success: false, error: 'Syllabus plan not found' });
    }

    const sub = (plan.subjects || []).find((s) => s.id === subjectId);
    if (!sub) {
      return res.status(404).json({ success: false, error: 'Subject not found' });
    }

    sub.chapters = (sub.chapters || []).filter((c) => c.id !== chapterId);
    plan.updatedAt = new Date().toISOString();

    await persistSubjectsUpdate(
      planId,
      userId,
      plan,
      useMongo,
      'DELETE /api/syllabus/:planId/subjects/:subjectId/chapters/:chapterId'
    );

    return res.json({
      success: true,
      message: 'Chapter deleted successfully',
      plan,
    });
  } catch (err: any) {
    if (err instanceof DatabasePersistenceError) {
      return sendMongoPersistenceError(res, err);
    }
    return res.status(500).json({
      success: false,
      error: err?.message || 'Failed to delete chapter',
    });
  }
});

/**
 * POST /api/syllabus/:planId/subjects/:subjectId/chapters/:chapterId/topics - Add a topic
 */
syllabusRouter.post('/:planId/subjects/:subjectId/chapters/:chapterId/topics', requireAuth, async (req: Request, res: Response) => {
  try {
    const userId = (req as any).user.userId;
    const { planId, subjectId, chapterId } = req.params;
    const { name, difficulty, notes, targetDate, subtopics } = req.body || {};

    if (typeof name !== 'string' || !name.trim()) {
      return res.status(400).json({ success: false, error: 'Topic name is required' });
    }

    const useMongo = await ensureAuthoritativeMongoReady(
      'POST /api/syllabus/:planId/subjects/:subjectId/chapters/:chapterId/topics'
    );
    const plan = await findOwnedPlanForMutation(
      planId,
      userId,
      useMongo,
      'POST /api/syllabus/:planId/subjects/:subjectId/chapters/:chapterId/topics'
    );

    if (!plan) {
      return res.status(404).json({ success: false, error: 'Syllabus plan not found' });
    }

    const sub = (plan.subjects || []).find((s) => s.id === subjectId);
    if (!sub) {
      return res.status(404).json({ success: false, error: 'Subject not found' });
    }

    const chap = (sub.chapters || []).find((c) => c.id === chapterId);
    if (!chap) {
      return res.status(404).json({ success: false, error: 'Chapter not found' });
    }

    const now = new Date().toISOString();
    const newTopic: SyllabusTopic = {
      id: generateSyllabusId('top'),
      name: name.trim(),
      status: 'not_started',
      difficulty: difficulty || 'medium',
      notes: (notes || '').trim(),
      studyTimeMinutes: 0,
      targetDate: targetDate || null,
      subtopics: Array.isArray(subtopics) ? subtopics : [],
      revision1: { completed: false },
      revision2: { completed: false },
      revision3: { completed: false },
      createdAt: now,
      updatedAt: now,
    };

    chap.topics = [...(chap.topics || []), newTopic];
    plan.updatedAt = now;

    await persistSubjectsUpdate(
      planId,
      userId,
      plan,
      useMongo,
      'POST /api/syllabus/:planId/subjects/:subjectId/chapters/:chapterId/topics'
    );

    return res.status(201).json({
      success: true,
      topic: newTopic,
      plan,
    });
  } catch (err: any) {
    if (err instanceof DatabasePersistenceError) {
      return sendMongoPersistenceError(res, err);
    }
    return res.status(500).json({
      success: false,
      error: err?.message || 'Failed to add topic',
    });
  }
});

/**
 * PUT /api/syllabus/:planId/subjects/:subjectId/chapters/:chapterId/topics/:topicId - Update a topic
 */
syllabusRouter.put('/:planId/subjects/:subjectId/chapters/:chapterId/topics/:topicId', requireAuth, async (req: Request, res: Response) => {
  try {
    const userId = (req as any).user.userId;
    const { planId, subjectId, chapterId, topicId } = req.params;
    const updateData = req.body || {};

    const useMongo = await ensureAuthoritativeMongoReady(
      'PUT /api/syllabus/:planId/subjects/:subjectId/chapters/:chapterId/topics/:topicId'
    );
    const plan = await findOwnedPlanForMutation(
      planId,
      userId,
      useMongo,
      'PUT /api/syllabus/:planId/subjects/:subjectId/chapters/:chapterId/topics/:topicId'
    );

    if (!plan) {
      return res.status(404).json({ success: false, error: 'Syllabus plan not found' });
    }

    const sub = (plan.subjects || []).find((s) => s.id === subjectId);
    if (!sub) {
      return res.status(404).json({ success: false, error: 'Subject not found' });
    }

    const chap = (sub.chapters || []).find((c) => c.id === chapterId);
    if (!chap) {
      return res.status(404).json({ success: false, error: 'Chapter not found' });
    }

    const topIdx = (chap.topics || []).findIndex((t) => t.id === topicId);
    if (topIdx === -1) {
      return res.status(404).json({ success: false, error: 'Topic not found' });
    }

    const currentTopic = chap.topics[topIdx];
    const now = new Date().toISOString();

    let completedAt = currentTopic.completedAt;
    if (updateData.status === 'completed' && currentTopic.status !== 'completed') {
      completedAt = now;
    } else if (updateData.status && updateData.status !== 'completed') {
      completedAt = null;
    }

    const updatedTopic: SyllabusTopic = {
      ...currentTopic,
      ...sanitizeUpdateBody(updateData),
      id: topicId,
      completedAt,
      updatedAt: now,
    };

    chap.topics[topIdx] = updatedTopic;
    plan.updatedAt = now;

    await persistSubjectsUpdate(
      planId,
      userId,
      plan,
      useMongo,
      'PUT /api/syllabus/:planId/subjects/:subjectId/chapters/:chapterId/topics/:topicId'
    );

    return res.json({
      success: true,
      topic: updatedTopic,
      plan,
    });
  } catch (err: any) {
    if (err instanceof DatabasePersistenceError) {
      return sendMongoPersistenceError(res, err);
    }
    return res.status(500).json({
      success: false,
      error: err?.message || 'Failed to update topic',
    });
  }
});

/**
 * DELETE /api/syllabus/:planId/subjects/:subjectId/chapters/:chapterId/topics/:topicId - Delete a topic
 */
syllabusRouter.delete('/:planId/subjects/:subjectId/chapters/:chapterId/topics/:topicId', requireAuth, async (req: Request, res: Response) => {
  try {
    const userId = (req as any).user.userId;
    const { planId, subjectId, chapterId, topicId } = req.params;

    const useMongo = await ensureAuthoritativeMongoReady(
      'DELETE /api/syllabus/:planId/subjects/:subjectId/chapters/:chapterId/topics/:topicId'
    );
    const plan = await findOwnedPlanForMutation(
      planId,
      userId,
      useMongo,
      'DELETE /api/syllabus/:planId/subjects/:subjectId/chapters/:chapterId/topics/:topicId'
    );

    if (!plan) {
      return res.status(404).json({ success: false, error: 'Syllabus plan not found' });
    }

    const sub = (plan.subjects || []).find((s) => s.id === subjectId);
    if (!sub) {
      return res.status(404).json({ success: false, error: 'Subject not found' });
    }

    const chap = (sub.chapters || []).find((c) => c.id === chapterId);
    if (!chap) {
      return res.status(404).json({ success: false, error: 'Chapter not found' });
    }

    chap.topics = (chap.topics || []).filter((t) => t.id !== topicId);
    plan.updatedAt = new Date().toISOString();

    await persistSubjectsUpdate(
      planId,
      userId,
      plan,
      useMongo,
      'DELETE /api/syllabus/:planId/subjects/:subjectId/chapters/:chapterId/topics/:topicId'
    );

    return res.json({
      success: true,
      message: 'Topic deleted successfully',
      plan,
    });
  } catch (err: any) {
    if (err instanceof DatabasePersistenceError) {
      return sendMongoPersistenceError(res, err);
    }
    return res.status(500).json({
      success: false,
      error: err?.message || 'Failed to delete topic',
    });
  }
});

/**
 * POST /api/syllabus/topics/:topicId/study-time - Increment study time from Focus Mode
 */
syllabusRouter.post('/topics/:topicId/study-time', requireAuth, async (req: Request, res: Response) => {
  try {
    const userId = (req as any).user.userId;
    const topicId = req.params.topicId;
    const { minutes } = req.body || {};

    const addMins = Math.max(1, parseInt(minutes, 10) || 0);
    const useMongo = await ensureAuthoritativeMongoReady('POST /api/syllabus/topics/:topicId/study-time');

    let found = false;
    if (useMongo) {
      try {
        const plan = await SyllabusPlanModel.findOne({
          ...buildOwnedPlansFilter(userId),
          'subjects.chapters.topics.id': topicId,
        });

        if (plan) {
          for (const s of plan.subjects) {
            for (const c of s.chapters) {
              for (const t of c.topics) {
                if (t.id === topicId) {
                  t.studyTimeMinutes = (t.studyTimeMinutes || 0) + addMins;
                  if (t.status === 'not_started') {
                    t.status = 'in_progress';
                  }
                  t.updatedAt = new Date().toISOString();
                  found = true;
                }
              }
            }
          }
          plan.updatedAt = new Date().toISOString();
          await plan.save();
        }
      } catch (err) {
        throw classifyMongoPersistenceError(err, 'POST /api/syllabus/topics/:topicId/study-time');
      }
    }

    const fallbackFound = dbService.addStudyTimeToTopic(userId, topicId, addMins);

    return res.json({
      success: true,
      updated: useMongo ? found : fallbackFound,
      addedMinutes: addMins,
    });
  } catch (err: any) {
    if (err instanceof DatabasePersistenceError) {
      return sendMongoPersistenceError(res, err);
    }
    return res.status(500).json({
      success: false,
      error: err?.message || 'Failed to update topic study time',
    });
  }
});
