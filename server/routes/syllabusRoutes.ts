import express, { type Request, type Response } from 'express';
import { requireAuth } from '../middleware/authMiddleware.ts';
import { SyllabusPlanModel } from '../models/Syllabus.ts';
import { dbService } from '../services/dbService.ts';
import { isMongoConnected } from '../services/mongoService.ts';
import {
  DatabasePersistenceError,
  classifyMongoPersistenceError,
  ensureAuthoritativeMongoReady,
  sanitizeMongoErrorMessage,
  sendMongoPersistenceError,
} from '../utils/mongoPersistence.ts';
import {
  applyChapterOrder,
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
  TopicStatus,
  TopicDifficulty,
  TopicRevisionInfo,
} from '../../src/types.ts';

const VALID_TOPIC_STATUSES = new Set<TopicStatus>([
  'not_started',
  'in_progress',
  'completed',
  'needs_revision',
]);

const VALID_TOPIC_DIFFICULTIES = new Set<TopicDifficulty>(['easy', 'medium', 'hard']);

const CLIENT_REQUEST_ID_PATTERN = /^[a-zA-Z0-9_.:-]{4,128}$/;

// Ownership-scoped in-flight idempotency map (prevents concurrent double-click/retry duplicates)
const inFlightPlanCreates = new Map<string, Promise<SyllabusPlan>>();

interface SyllabusDiagRecord {
  method: string;
  endpoint: string;
  operation: string;
  errorCategory: string | null;
  dbState: 'connected' | 'disconnected';
  authResolved: boolean;
  dbAttempted: boolean;
  succeeded: boolean;
  statusCode: number;
}

/**
 * Emits safe structured diagnostics for Syllabus API requests.
 * Never logs JWTs, cookies, passwords, database URIs, emails, or stack traces.
 */
function logSyllabusOperation(record: SyllabusDiagRecord, queryDebug?: unknown): void {
  const safeRecord: Record<string, unknown> = {
    method: record.method,
    endpoint: record.endpoint,
    operation: record.operation,
    ...(record.errorCategory ? { errorCategory: record.errorCategory } : {}),
    dbState: record.dbState,
    authResolved: record.authResolved,
    dbAttempted: record.dbAttempted,
    succeeded: record.succeeded,
    statusCode: record.statusCode,
  };

  if (!record.succeeded && record.statusCode >= 500) {
    console.warn('[SyllabusAPI]', JSON.stringify(safeRecord));
    return;
  }

  emitSyllabusDiagLog(
    `[SyllabusAPI] ${record.method} ${record.endpoint}`,
    safeRecord,
    { queryDebug }
  );
}

function classifyErrorCategory(err: unknown, statusCode: number): string {
  if (err instanceof DatabasePersistenceError) {
    return err.code;
  }
  if (statusCode === 400) return 'VALIDATION_ERROR';
  if (statusCode === 401) return 'UNAUTHORIZED';
  if (statusCode === 403) return 'FORBIDDEN';
  if (statusCode === 404) return 'NOT_FOUND';
  if (statusCode === 409) return 'CONFLICT';
  if (err && typeof err === 'object' && 'name' in err) {
    const name = String((err as any).name || '');
    if (name === 'ValidationError' || name === 'CastError') return 'SCHEMA_VALIDATION_ERROR';
    if (name === 'MongoServerError' && (err as any).code === 11000) return 'DUPLICATE_KEY_ERROR';
  }
  return 'INTERNAL_SERVER_ERROR';
}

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
      key === 'userId' ||
      key === 'ownerUserId'
    ) {
      continue;
    }
    clean[key] = value;
  }
  return clean;
}

function normalizeClientRequestId(raw: unknown): string | undefined {
  if (typeof raw !== 'string') return undefined;
  const trimmed = raw.trim();
  if (!trimmed || !CLIENT_REQUEST_ID_PATTERN.test(trimmed)) return undefined;
  return trimmed;
}

function normalizeEntityId(raw: unknown, prefix: 'plan' | 'subj' | 'chap' | 'top'): string {
  if (typeof raw === 'string') {
    const trimmed = raw.trim();
    const pattern = new RegExp(`^${prefix}_[a-zA-Z0-9_-]{3,90}$`);
    if (pattern.test(trimmed)) {
      return trimmed;
    }
  }
  return generateSyllabusId(prefix);
}

function sanitizeRevisionInfo(
  raw: unknown,
  fallback: TopicRevisionInfo = { completed: false }
): TopicRevisionInfo {
  if (!raw || typeof raw !== 'object' || Array.isArray(raw)) {
    return { ...fallback };
  }
  const obj = raw as Record<string, any>;
  const completed = Boolean(obj.completed);
  const date =
    completed && typeof obj.date === 'string' && obj.date.trim()
      ? obj.date.trim().slice(0, 40)
      : undefined;
  return date ? { completed, date } : { completed };
}

function sanitizeSubtopics(raw: unknown): string[] {
  if (!Array.isArray(raw)) return [];
  return raw
    .filter((item): item is string => typeof item === 'string')
    .map((item) => item.trim())
    .filter(Boolean)
    .slice(0, 100);
}

function sanitizeTopicInput(raw: any, now: string): SyllabusTopic {
  const status: TopicStatus = VALID_TOPIC_STATUSES.has(raw?.status)
    ? raw.status
    : 'not_started';
  const difficulty: TopicDifficulty = VALID_TOPIC_DIFFICULTIES.has(raw?.difficulty)
    ? raw.difficulty
    : 'medium';
  const studyTimeMinutes =
    typeof raw?.studyTimeMinutes === 'number' && Number.isFinite(raw.studyTimeMinutes) && raw.studyTimeMinutes >= 0
      ? Math.floor(raw.studyTimeMinutes)
      : 0;

  return {
    id: normalizeEntityId(raw?.id, 'top'),
    name: typeof raw?.name === 'string' && raw.name.trim() ? raw.name.trim().slice(0, 240) : 'Untitled Topic',
    status,
    difficulty,
    notes: typeof raw?.notes === 'string' ? raw.notes.slice(0, 10000) : '',
    studyTimeMinutes,
    targetDate: typeof raw?.targetDate === 'string' && raw.targetDate.trim() ? raw.targetDate.trim().slice(0, 40) : undefined,
    subtopics: sanitizeSubtopics(raw?.subtopics),
    revision1: sanitizeRevisionInfo(raw?.revision1),
    revision2: sanitizeRevisionInfo(raw?.revision2),
    revision3: sanitizeRevisionInfo(raw?.revision3),
    lastRevisionDate:
      typeof raw?.lastRevisionDate === 'string' && raw.lastRevisionDate.trim()
        ? raw.lastRevisionDate.trim().slice(0, 40)
        : undefined,
    nextRevisionDate:
      typeof raw?.nextRevisionDate === 'string' && raw.nextRevisionDate.trim()
        ? raw.nextRevisionDate.trim().slice(0, 40)
        : undefined,
    completedAt:
      status === 'completed'
        ? (typeof raw?.completedAt === 'string' && raw.completedAt.trim() ? raw.completedAt.trim() : now)
        : null,
    createdAt: typeof raw?.createdAt === 'string' && raw.createdAt.trim() ? raw.createdAt.trim() : now,
    updatedAt: typeof raw?.updatedAt === 'string' && raw.updatedAt.trim() ? raw.updatedAt.trim() : now,
  };
}

function sanitizeChapterInput(raw: any, index: number, now: string): SyllabusChapter {
  const topics = Array.isArray(raw?.topics)
    ? raw.topics.map((t: any) => sanitizeTopicInput(t, now))
    : [];
  return {
    id: normalizeEntityId(raw?.id, 'chap'),
    name: typeof raw?.name === 'string' && raw.name.trim() ? raw.name.trim().slice(0, 200) : 'Untitled Chapter',
    description: typeof raw?.description === 'string' ? raw.description.trim().slice(0, 1000) : '',
    order: typeof raw?.order === 'number' && Number.isFinite(raw.order) ? raw.order : index + 1,
    topics,
  };
}

function sanitizeSubjectInput(raw: any, index: number, now: string): SyllabusSubject {
  const chapters = Array.isArray(raw?.chapters)
    ? raw.chapters.map((c: any, cIdx: number) => sanitizeChapterInput(c, cIdx, now))
    : [];
  return {
    id: normalizeEntityId(raw?.id, 'subj'),
    name: typeof raw?.name === 'string' && raw.name.trim() ? raw.name.trim().slice(0, 200) : 'Untitled Subject',
    description: typeof raw?.description === 'string' ? raw.description.trim().slice(0, 1000) : '',
    icon: typeof raw?.icon === 'string' && raw.icon.trim() ? raw.icon.trim().slice(0, 16) : '📚',
    color: typeof raw?.color === 'string' && raw.color.trim() ? raw.color.trim().slice(0, 32) : '#10b981',
    order: typeof raw?.order === 'number' && Number.isFinite(raw.order) ? raw.order : index + 1,
    chapters,
  };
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
  const normalized: SyllabusPlan = {
    ...raw,
    id: String(raw?.id || ''),
    userId: String(raw?.userId || userId),
    ownerUserId: String(raw?.ownerUserId || raw?.userId || userId),
    subjects: Array.isArray(raw?.subjects) ? raw.subjects : [],
  };
  return normalized;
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

async function findOwnedPlanByClientRequestId(
  userId: string,
  clientRequestId: string,
  useMongo: boolean,
  contextLabel: string
): Promise<SyllabusPlan | null> {
  if (useMongo) {
    try {
      const doc = (await SyllabusPlanModel.findOne({
        ...buildOwnedPlansFilter(userId),
        clientRequestId,
      })
        .select('-_id -__v')
        .lean()) as any;
      return doc ? normalizeLoadedPlan(doc, userId) : null;
    } catch (err) {
      throw classifyMongoPersistenceError(err, contextLabel);
    }
  }
  return dbService.getSyllabusPlans(userId).find((p) => p.clientRequestId === clientRequestId) || null;
}

function handleSyllabusRouteError(
  req: Request,
  res: Response,
  err: unknown,
  endpoint: string,
  operation: string,
  dbAttempted: boolean
): Response {
  const dbState = isMongoConnected() ? 'connected' : 'disconnected';
  const authResolved = Boolean((req as any).user?.userId);

  if (err instanceof DatabasePersistenceError) {
    logSyllabusOperation(
      {
        method: req.method,
        endpoint,
        operation,
        errorCategory: err.code,
        dbState,
        authResolved,
        dbAttempted,
        succeeded: false,
        statusCode: err.statusCode,
      },
      req.query?.debug_syllabus
    );
    return sendMongoPersistenceError(res, err);
  }

  const errObj = err as any;
  if (errObj?.name === 'ValidationError' || errObj?.name === 'CastError') {
    logSyllabusOperation(
      {
        method: req.method,
        endpoint,
        operation,
        errorCategory: 'SCHEMA_VALIDATION_ERROR',
        dbState,
        authResolved,
        dbAttempted,
        succeeded: false,
        statusCode: 400,
      },
      req.query?.debug_syllabus
    );
    return res.status(400).json({
      success: false,
      error: 'Invalid syllabus data provided.',
    });
  }

  if (errObj?.code === 11000) {
    logSyllabusOperation(
      {
        method: req.method,
        endpoint,
        operation,
        errorCategory: 'DUPLICATE_KEY_ERROR',
        dbState,
        authResolved,
        dbAttempted,
        succeeded: false,
        statusCode: 409,
      },
      req.query?.debug_syllabus
    );
    return res.status(409).json({
      success: false,
      error: 'A syllabus plan with this identifier already exists.',
    });
  }

  const safeMsg = sanitizeMongoErrorMessage(err);
  logSyllabusOperation(
    {
      method: req.method,
      endpoint,
      operation,
      errorCategory: classifyErrorCategory(err, 500),
      dbState,
      authResolved,
      dbAttempted,
      succeeded: false,
      statusCode: 500,
    },
    req.query?.debug_syllabus
  );

  return res.status(500).json({
    success: false,
    error: safeMsg || `Failed to ${operation}`,
  });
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
 * Supports ownership-scoped `clientRequestId` idempotency to prevent duplicate creation on
 * double-click, refresh, or network retry without ever restricting legitimate new plans.
 */
syllabusRouter.post('/templates/:templateId/clone', requireAuth, async (req: Request, res: Response) => {
  const endpoint = '/api/syllabus/templates/:templateId/clone';
  const operation = 'clone_syllabus_template';
  let dbAttempted = false;

  try {
    const userId = (req as any).user.userId;
    const { templateId } = req.params;
    const customTitle =
      typeof req.body?.customTitle === 'string' && req.body.customTitle.trim()
        ? req.body.customTitle.trim().slice(0, 200)
        : undefined;
    const clientRequestId = normalizeClientRequestId(req.body?.clientRequestId);

    const template = SYLLABUS_TEMPLATES.find((t) => t.id === templateId);
    if (!template) {
      return res.status(404).json({
        success: false,
        error: 'Syllabus template not found',
      });
    }

    dbAttempted = true;
    const useMongo = await ensureAuthoritativeMongoReady(`POST ${endpoint}`);

    // Ownership-scoped idempotency check (handles concurrent double-click + post-commit retries)
    const lockKey = clientRequestId ? `${userId}:${clientRequestId}` : null;
    if (lockKey && inFlightPlanCreates.has(lockKey)) {
      const existingPlan = await inFlightPlanCreates.get(lockKey)!;
      logSyllabusOperation(
        {
          method: req.method,
          endpoint,
          operation,
          errorCategory: null,
          dbState: isMongoConnected() ? 'connected' : 'disconnected',
          authResolved: true,
          dbAttempted,
          succeeded: true,
          statusCode: 200,
        },
        req.query?.debug_syllabus
      );
      return res.status(200).json({
        success: true,
        deduplicated: true,
        message: `Template "${template.title}" already cloned for this request`,
        plan: existingPlan,
      });
    }

    if (clientRequestId) {
      const existingPlan = await findOwnedPlanByClientRequestId(
        userId,
        clientRequestId,
        useMongo,
        `POST ${endpoint} idempotency lookup`
      );
      if (existingPlan) {
        logSyllabusOperation(
          {
            method: req.method,
            endpoint,
            operation,
            errorCategory: null,
            dbState: isMongoConnected() ? 'connected' : 'disconnected',
            authResolved: true,
            dbAttempted,
            succeeded: true,
            statusCode: 200,
          },
          req.query?.debug_syllabus
        );
        return res.status(200).json({
          success: true,
          deduplicated: true,
          message: `Template "${template.title}" already cloned for this request`,
          plan: existingPlan,
        });
      }
    }

    const createTask = (async (): Promise<SyllabusPlan> => {
      const clonedPlan = cloneTemplateForUser(template, userId, customTitle);
      if (clientRequestId) {
        clonedPlan.clientRequestId = clientRequestId;
      }

      if (useMongo) {
        try {
          await SyllabusPlanModel.updateMany(buildOwnedPlansFilter(userId), { $set: { isDefault: false } });
          await SyllabusPlanModel.create(clonedPlan);
          const persisted = (await SyllabusPlanModel.findOne(buildOwnedPlanByIdFilter(clonedPlan.id, userId))
            .select('-_id -__v')
            .lean()) as any;
          return persisted ? normalizeLoadedPlan(persisted, userId) : clonedPlan;
        } catch (mErr) {
          throw classifyMongoPersistenceError(mErr, `POST ${endpoint}`);
        }
      }

      return dbService.saveSyllabusPlan(userId, clonedPlan);
    })();

    if (lockKey) {
      inFlightPlanCreates.set(lockKey, createTask);
    }

    let persistedPlan: SyllabusPlan;
    try {
      persistedPlan = await createTask;
    } finally {
      if (lockKey) {
        inFlightPlanCreates.delete(lockKey);
      }
    }

    logSyllabusOperation(
      {
        method: req.method,
        endpoint,
        operation,
        errorCategory: null,
        dbState: isMongoConnected() ? 'connected' : 'disconnected',
        authResolved: true,
        dbAttempted,
        succeeded: true,
        statusCode: 201,
      },
      req.query?.debug_syllabus
    );

    return res.status(201).json({
      success: true,
      deduplicated: false,
      message: `Template "${template.title}" cloned successfully`,
      plan: persistedPlan,
    });
  } catch (err: unknown) {
    return handleSyllabusRouteError(req, res, err, endpoint, operation, dbAttempted);
  }
});

/**
 * GET /api/syllabus - Retrieve all syllabus plans for the authenticated user
 * Strictly user-isolated; fails closed with HTTP 503 if authoritative MongoDB is unavailable
 * instead of returning fabricated empty plans from ephemeral storage.
 */
syllabusRouter.get('/', requireAuth, async (req: Request, res: Response) => {
  const endpoint = '/api/syllabus';
  const operation = 'load_syllabus_plans';
  let dbAttempted = false;

  try {
    const userId = (req as any).user.userId;
    dbAttempted = true;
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

    logSyllabusOperation(
      {
        method: req.method,
        endpoint,
        operation,
        errorCategory: null,
        dbState: isMongoConnected() ? 'connected' : 'disconnected',
        authResolved: true,
        dbAttempted,
        succeeded: true,
        statusCode: 200,
      },
      req.query?.debug_syllabus
    );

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
  } catch (err: unknown) {
    return handleSyllabusRouteError(req, res, err, endpoint, operation, dbAttempted);
  }
});

/**
 * POST /api/syllabus - Create a new syllabus plan
 * Supports validated client-supplied plan IDs (for client/server ID parity) and
 * ownership-scoped `clientRequestId` idempotency.
 */
syllabusRouter.post('/', requireAuth, async (req: Request, res: Response) => {
  const endpoint = '/api/syllabus';
  const operation = 'create_syllabus_plan';
  let dbAttempted = false;

  try {
    const userId = (req as any).user.userId;
    const body = sanitizeUpdateBody(req.body);
    const { title, description, targetExam, examDate, isDefault, subjects } = body;

    if (typeof title !== 'string' || !title.trim()) {
      return res.status(400).json({
        success: false,
        error: 'Syllabus plan title is required',
      });
    }

    const clientRequestId = normalizeClientRequestId(body.clientRequestId);
    dbAttempted = true;
    const useMongo = await ensureAuthoritativeMongoReady('POST /api/syllabus');

    const lockKey = clientRequestId ? `${userId}:${clientRequestId}` : null;
    if (lockKey && inFlightPlanCreates.has(lockKey)) {
      const existingPlan = await inFlightPlanCreates.get(lockKey)!;
      return res.status(200).json({
        success: true,
        deduplicated: true,
        plan: existingPlan,
      });
    }

    if (clientRequestId) {
      const existingByReq = await findOwnedPlanByClientRequestId(
        userId,
        clientRequestId,
        useMongo,
        'POST /api/syllabus idempotency lookup'
      );
      if (existingByReq) {
        return res.status(200).json({
          success: true,
          deduplicated: true,
          plan: existingByReq,
        });
      }
    }

    const resolvedPlanId = normalizeEntityId(body.id, 'plan');
    if (typeof body.id === 'string' && body.id.trim() === resolvedPlanId) {
      const existingById = await findOwnedPlanForMutation(
        resolvedPlanId,
        userId,
        useMongo,
        'POST /api/syllabus duplicate id lookup'
      );
      if (existingById) {
        return res.status(409).json({
          success: false,
          error: 'A syllabus plan with this ID already exists. Use PUT /api/syllabus/:id to update it.',
          plan: existingById,
        });
      }
    }

    const createTask = (async (): Promise<SyllabusPlan> => {
      const now = new Date().toISOString();
      const sanitizedSubjects = Array.isArray(subjects)
        ? subjects.map((s: any, idx: number) => sanitizeSubjectInput(s, idx, now))
        : [];

      const newPlan: SyllabusPlan = {
        id: resolvedPlanId,
        userId,
        ownerUserId: userId,
        ...(clientRequestId ? { clientRequestId } : {}),
        title: title.trim().slice(0, 200),
        description: typeof description === 'string' ? description.trim().slice(0, 2000) : '',
        targetExam: typeof targetExam === 'string' ? targetExam.trim().slice(0, 200) : '',
        examDate: typeof examDate === 'string' && examDate.trim() ? examDate.trim().slice(0, 40) : undefined,
        isDefault: Boolean(isDefault),
        subjects: sanitizedSubjects,
        createdAt: now,
        updatedAt: now,
      };

      if (useMongo) {
        try {
          if (newPlan.isDefault) {
            await SyllabusPlanModel.updateMany(buildOwnedPlansFilter(userId), { $set: { isDefault: false } });
          }
          await SyllabusPlanModel.create(newPlan);
          const persisted = (await SyllabusPlanModel.findOne(buildOwnedPlanByIdFilter(newPlan.id, userId))
            .select('-_id -__v')
            .lean()) as any;
          return persisted ? normalizeLoadedPlan(persisted, userId) : newPlan;
        } catch (mErr) {
          throw classifyMongoPersistenceError(mErr, 'POST /api/syllabus');
        }
      }

      return dbService.saveSyllabusPlan(userId, newPlan);
    })();

    if (lockKey) {
      inFlightPlanCreates.set(lockKey, createTask);
    }

    let persistedPlan: SyllabusPlan;
    try {
      persistedPlan = await createTask;
    } finally {
      if (lockKey) {
        inFlightPlanCreates.delete(lockKey);
      }
    }

    logSyllabusOperation(
      {
        method: req.method,
        endpoint,
        operation,
        errorCategory: null,
        dbState: isMongoConnected() ? 'connected' : 'disconnected',
        authResolved: true,
        dbAttempted,
        succeeded: true,
        statusCode: 201,
      },
      req.query?.debug_syllabus
    );

    return res.status(201).json({
      success: true,
      deduplicated: false,
      plan: persistedPlan,
    });
  } catch (err: unknown) {
    return handleSyllabusRouteError(req, res, err, endpoint, operation, dbAttempted);
  }
});

/**
 * PUT /api/syllabus/:id - Update a syllabus plan's metadata or reordered subjects
 * Strictly scoped to authenticated owner; preserves subjects when only plan metadata is updated.
 */
syllabusRouter.put('/:id', requireAuth, async (req: Request, res: Response) => {
  const endpoint = '/api/syllabus/:id';
  const operation = 'update_syllabus_plan';
  let dbAttempted = false;

  try {
    const userId = (req as any).user.userId;
    const planId = req.params.id;
    const updateData = sanitizeUpdateBody(req.body);

    if (updateData.title !== undefined && (typeof updateData.title !== 'string' || !updateData.title.trim())) {
      return res.status(400).json({
        success: false,
        error: 'Syllabus plan title cannot be empty',
      });
    }

    dbAttempted = true;
    const useMongo = await ensureAuthoritativeMongoReady('PUT /api/syllabus/:id');
    const existingPlan = await findOwnedPlanForMutation(planId, userId, useMongo, 'PUT /api/syllabus/:id');

    if (!existingPlan) {
      return res.status(404).json({
        success: false,
        error: 'Syllabus plan not found or unauthorized',
      });
    }

    const now = new Date().toISOString();
    const nextPatch: Record<string, any> = {
      userId,
      ownerUserId: userId,
      updatedAt: now,
    };

    if (updateData.title !== undefined) {
      nextPatch.title = String(updateData.title).trim().slice(0, 200);
    }
    if (updateData.description !== undefined) {
      nextPatch.description = typeof updateData.description === 'string' ? updateData.description.trim().slice(0, 2000) : '';
    }
    if (updateData.targetExam !== undefined) {
      nextPatch.targetExam = typeof updateData.targetExam === 'string' ? updateData.targetExam.trim().slice(0, 200) : '';
    }
    if (updateData.examDate !== undefined) {
      nextPatch.examDate =
        typeof updateData.examDate === 'string' && updateData.examDate.trim()
          ? updateData.examDate.trim().slice(0, 40)
          : null;
    }
    if (updateData.isDefault !== undefined) {
      nextPatch.isDefault = Boolean(updateData.isDefault);
    }

    if (Array.isArray(updateData.subjectIds)) {
      const subMap = new Map((existingPlan.subjects || []).map((s) => [s.id, s]));
      const reordered: SyllabusSubject[] = [];
      for (const rawId of updateData.subjectIds) {
        const sub = subMap.get(String(rawId));
        if (sub) {
          reordered.push({ ...sub, order: reordered.length + 1 });
          subMap.delete(sub.id);
        }
      }
      subMap.forEach((s) => {
        reordered.push({ ...s, order: reordered.length + 1 });
      });
      nextPatch.subjects = reordered;
    } else if (Array.isArray(updateData.subjects)) {
      nextPatch.subjects = updateData.subjects.map((s: any, idx: number) => sanitizeSubjectInput(s, idx, now));
    }

    let persistedPlan: SyllabusPlan;

    if (useMongo) {
      try {
        if (nextPatch.isDefault) {
          await SyllabusPlanModel.updateMany(
            { id: { $ne: planId }, ...buildOwnedPlansFilter(userId) },
            { $set: { isDefault: false } }
          );
        }
        const doc = (await SyllabusPlanModel.findOneAndUpdate(
          buildOwnedPlanByIdFilter(planId, userId),
          { $set: nextPatch },
          { upsert: false, returnDocument: 'after' }
        )
          .select('-_id -__v')
          .lean()) as any;
        if (!doc) {
          return res.status(404).json({
            success: false,
            error: 'Syllabus plan not found or unauthorized',
          });
        }
        persistedPlan = normalizeLoadedPlan(doc, userId);
      } catch (mErr) {
        throw classifyMongoPersistenceError(mErr, 'PUT /api/syllabus/:id');
      }
    } else {
      persistedPlan = dbService.saveSyllabusPlan(userId, {
        ...existingPlan,
        ...nextPatch,
        id: planId,
        createdAt: existingPlan.createdAt,
      });
    }

    logSyllabusOperation(
      {
        method: req.method,
        endpoint,
        operation,
        errorCategory: null,
        dbState: isMongoConnected() ? 'connected' : 'disconnected',
        authResolved: true,
        dbAttempted,
        succeeded: true,
        statusCode: 200,
      },
      req.query?.debug_syllabus
    );

    return res.json({
      success: true,
      plan: persistedPlan,
    });
  } catch (err: unknown) {
    return handleSyllabusRouteError(req, res, err, endpoint, operation, dbAttempted);
  }
});

/**
 * DELETE /api/syllabus/:id - Delete a syllabus plan (strictly scoped to owner)
 */
syllabusRouter.delete('/:id', requireAuth, async (req: Request, res: Response) => {
  const endpoint = '/api/syllabus/:id';
  const operation = 'delete_syllabus_plan';
  let dbAttempted = false;

  try {
    const userId = (req as any).user.userId;
    const planId = req.params.id;
    dbAttempted = true;
    const useMongo = await ensureAuthoritativeMongoReady('DELETE /api/syllabus/:id');

    let deleted = false;
    if (useMongo) {
      try {
        const result = await SyllabusPlanModel.deleteOne(buildOwnedPlanByIdFilter(planId, userId));
        deleted = Boolean(result?.deletedCount && result.deletedCount > 0);
      } catch (mErr) {
        throw classifyMongoPersistenceError(mErr, 'DELETE /api/syllabus/:id');
      }
    } else {
      deleted = dbService.deleteSyllabusPlan(userId, planId);
    }

    if (!deleted) {
      return res.status(404).json({
        success: false,
        error: 'Syllabus plan not found or unauthorized',
      });
    }

    logSyllabusOperation(
      {
        method: req.method,
        endpoint,
        operation,
        errorCategory: null,
        dbState: isMongoConnected() ? 'connected' : 'disconnected',
        authResolved: true,
        dbAttempted,
        succeeded: true,
        statusCode: 200,
      },
      req.query?.debug_syllabus
    );

    return res.json({
      success: true,
      message: 'Syllabus plan deleted successfully',
      deleted: true,
    });
  } catch (err: unknown) {
    return handleSyllabusRouteError(req, res, err, endpoint, operation, dbAttempted);
  }
});

/**
 * POST /api/syllabus/:planId/subjects - Atomically add a subject to a plan
 */
syllabusRouter.post('/:planId/subjects', requireAuth, async (req: Request, res: Response) => {
  const endpoint = '/api/syllabus/:planId/subjects';
  const operation = 'add_subject';
  let dbAttempted = false;

  try {
    const userId = (req as any).user.userId;
    const planId = req.params.planId;
    const body = sanitizeUpdateBody(req.body);
    const { name, description, icon, color } = body;

    if (typeof name !== 'string' || !name.trim()) {
      return res.status(400).json({
        success: false,
        error: 'Subject name is required',
      });
    }

    dbAttempted = true;
    const useMongo = await ensureAuthoritativeMongoReady(`POST ${endpoint}`);
    const existingPlan = await findOwnedPlanForMutation(planId, userId, useMongo, `POST ${endpoint}`);

    if (!existingPlan) {
      return res.status(404).json({ success: false, error: 'Syllabus plan not found' });
    }

    const now = new Date().toISOString();
    const subjectId = normalizeEntityId(body.id, 'subj');
    const duplicate = (existingPlan.subjects || []).find((s) => s.id === subjectId);
    if (duplicate) {
      return res.status(200).json({
        success: true,
        deduplicated: true,
        subject: duplicate,
        plan: existingPlan,
      });
    }

    const newSubject: SyllabusSubject = {
      id: subjectId,
      name: name.trim().slice(0, 200),
      description: typeof description === 'string' ? description.trim().slice(0, 1000) : '',
      icon: typeof icon === 'string' && icon.trim() ? icon.trim().slice(0, 16) : '📚',
      color: typeof color === 'string' && color.trim() ? color.trim().slice(0, 32) : '#10b981',
      order: (existingPlan.subjects?.length || 0) + 1,
      chapters: [],
    };

    let persistedPlan: SyllabusPlan;

    if (useMongo) {
      try {
        const doc = (await SyllabusPlanModel.findOneAndUpdate(
          { ...buildOwnedPlanByIdFilter(planId, userId), 'subjects.id': { $ne: subjectId } },
          {
            $push: { subjects: newSubject },
            $set: { userId, ownerUserId: userId, updatedAt: now },
          },
          { returnDocument: 'after' }
        )
          .select('-_id -__v')
          .lean()) as any;
        if (!doc) {
          const latestPlan = await findOwnedPlanForMutation(planId, userId, true, `POST ${endpoint}:dedupe`);
          const concurrentDuplicate = (latestPlan?.subjects || []).find((s) => s.id === subjectId);
          if (latestPlan && concurrentDuplicate) {
            return res.status(200).json({
              success: true,
              deduplicated: true,
              subject: concurrentDuplicate,
              plan: latestPlan,
            });
          }
          return res.status(404).json({ success: false, error: 'Syllabus plan not found' });
        }
        persistedPlan = normalizeLoadedPlan(doc, userId);
      } catch (mErr) {
        throw classifyMongoPersistenceError(mErr, `POST ${endpoint}`);
      }
    } else {
      existingPlan.subjects = [...(existingPlan.subjects || []), newSubject];
      existingPlan.updatedAt = now;
      persistedPlan = dbService.saveSyllabusPlan(userId, existingPlan);
    }

    return res.status(201).json({
      success: true,
      subject: newSubject,
      plan: persistedPlan,
    });
  } catch (err: unknown) {
    return handleSyllabusRouteError(req, res, err, endpoint, operation, dbAttempted);
  }
});

/**
 * PUT /api/syllabus/:planId/subjects/:subjectId - Atomically edit a subject (without clobbering chapters)
 */
syllabusRouter.put('/:planId/subjects/:subjectId', requireAuth, async (req: Request, res: Response) => {
  const endpoint = '/api/syllabus/:planId/subjects/:subjectId';
  const operation = 'update_subject';
  let dbAttempted = false;

  try {
    const userId = (req as any).user.userId;
    const { planId, subjectId } = req.params;
    const body = sanitizeUpdateBody(req.body);
    const { name, description, icon, color, order, chapterIds } = body;

    if (name !== undefined && (typeof name !== 'string' || !name.trim())) {
      return res.status(400).json({ success: false, error: 'Subject name cannot be empty' });
    }
    if (chapterIds !== undefined && !Array.isArray(chapterIds)) {
      return res.status(400).json({ success: false, error: 'chapterIds must be an array of chapter IDs' });
    }

    dbAttempted = true;
    const useMongo = await ensureAuthoritativeMongoReady(`PUT ${endpoint}`);
    const plan = await findOwnedPlanForMutation(planId, userId, useMongo, `PUT ${endpoint}`);

    if (!plan) {
      return res.status(404).json({ success: false, error: 'Syllabus plan not found' });
    }

    const subIdx = (plan.subjects || []).findIndex((s) => s.id === subjectId);
    if (subIdx === -1) {
      return res.status(404).json({ success: false, error: 'Subject not found' });
    }

    const now = new Date().toISOString();
    const currentSub = plan.subjects[subIdx];
    const setFields: Record<string, any> = {
      userId,
      ownerUserId: userId,
      updatedAt: now,
    };

    if (name !== undefined) setFields['subjects.$[s].name'] = name.trim().slice(0, 200);
    if (description !== undefined) setFields['subjects.$[s].description'] = String(description).trim().slice(0, 1000);
    if (icon !== undefined) setFields['subjects.$[s].icon'] = String(icon).trim().slice(0, 16) || '📚';
    if (color !== undefined) setFields['subjects.$[s].color'] = String(color).trim().slice(0, 32) || '#10b981';
    if (order !== undefined && typeof order === 'number' && Number.isFinite(order)) {
      setFields['subjects.$[s].order'] = order;
    }

    let reorderedChapters: SyllabusChapter[] | undefined;
    if (Array.isArray(chapterIds)) {
      reorderedChapters = applyChapterOrder(
        currentSub.chapters || [],
        chapterIds.map((rawId: unknown) => String(rawId))
      );
      setFields['subjects.$[s].chapters'] = reorderedChapters;
    }

    let persistedPlan: SyllabusPlan;

    if (useMongo) {
      try {
        const doc = (await SyllabusPlanModel.findOneAndUpdate(
          { ...buildOwnedPlanByIdFilter(planId, userId), 'subjects.id': subjectId },
          { $set: setFields },
          { arrayFilters: [{ 's.id': subjectId }], returnDocument: 'after' }
        )
          .select('-_id -__v')
          .lean()) as any;
        if (!doc) {
          return res.status(404).json({ success: false, error: 'Subject not found' });
        }
        persistedPlan = normalizeLoadedPlan(doc, userId);
      } catch (mErr) {
        throw classifyMongoPersistenceError(mErr, `PUT ${endpoint}`);
      }
    } else {
      plan.subjects[subIdx] = {
        ...currentSub,
        name: name !== undefined ? name.trim().slice(0, 200) : currentSub.name,
        description: description !== undefined ? String(description).trim().slice(0, 1000) : currentSub.description,
        icon: icon !== undefined ? String(icon).trim().slice(0, 16) || '📚' : currentSub.icon,
        color: color !== undefined ? String(color).trim().slice(0, 32) || '#10b981' : currentSub.color,
        order: order !== undefined && typeof order === 'number' && Number.isFinite(order) ? order : currentSub.order,
        chapters: reorderedChapters || currentSub.chapters,
      };
      plan.updatedAt = now;
      persistedPlan = dbService.saveSyllabusPlan(userId, plan);
    }

    const updatedSubject = persistedPlan.subjects.find((s) => s.id === subjectId);

    return res.json({
      success: true,
      subject: updatedSubject,
      plan: persistedPlan,
    });
  } catch (err: unknown) {
    return handleSyllabusRouteError(req, res, err, endpoint, operation, dbAttempted);
  }
});

/**
 * DELETE /api/syllabus/:planId/subjects/:subjectId - Atomically delete a subject
 */
syllabusRouter.delete('/:planId/subjects/:subjectId', requireAuth, async (req: Request, res: Response) => {
  const endpoint = '/api/syllabus/:planId/subjects/:subjectId';
  const operation = 'delete_subject';
  let dbAttempted = false;

  try {
    const userId = (req as any).user.userId;
    const { planId, subjectId } = req.params;

    dbAttempted = true;
    const useMongo = await ensureAuthoritativeMongoReady(`DELETE ${endpoint}`);
    const plan = await findOwnedPlanForMutation(planId, userId, useMongo, `DELETE ${endpoint}`);

    if (!plan) {
      return res.status(404).json({ success: false, error: 'Syllabus plan not found' });
    }

    if (!(plan.subjects || []).some((s) => s.id === subjectId)) {
      return res.status(404).json({ success: false, error: 'Subject not found' });
    }

    const now = new Date().toISOString();
    let persistedPlan: SyllabusPlan;

    if (useMongo) {
      try {
        const doc = (await SyllabusPlanModel.findOneAndUpdate(
          buildOwnedPlanByIdFilter(planId, userId),
          {
            $pull: { subjects: { id: subjectId } },
            $set: { userId, ownerUserId: userId, updatedAt: now },
          },
          { returnDocument: 'after' }
        )
          .select('-_id -__v')
          .lean()) as any;
        if (!doc) {
          return res.status(404).json({ success: false, error: 'Syllabus plan not found' });
        }
        persistedPlan = normalizeLoadedPlan(doc, userId);
      } catch (mErr) {
        throw classifyMongoPersistenceError(mErr, `DELETE ${endpoint}`);
      }
    } else {
      plan.subjects = (plan.subjects || []).filter((s) => s.id !== subjectId);
      plan.updatedAt = now;
      persistedPlan = dbService.saveSyllabusPlan(userId, plan);
    }

    return res.json({
      success: true,
      message: 'Subject deleted successfully',
      plan: persistedPlan,
    });
  } catch (err: unknown) {
    return handleSyllabusRouteError(req, res, err, endpoint, operation, dbAttempted);
  }
});

/**
 * POST /api/syllabus/:planId/subjects/:subjectId/chapters - Atomically add a chapter
 */
syllabusRouter.post('/:planId/subjects/:subjectId/chapters', requireAuth, async (req: Request, res: Response) => {
  const endpoint = '/api/syllabus/:planId/subjects/:subjectId/chapters';
  const operation = 'add_chapter';
  let dbAttempted = false;

  try {
    const userId = (req as any).user.userId;
    const { planId, subjectId } = req.params;
    const body = sanitizeUpdateBody(req.body);
    const { name, description } = body;

    if (typeof name !== 'string' || !name.trim()) {
      return res.status(400).json({ success: false, error: 'Chapter name is required' });
    }

    dbAttempted = true;
    const useMongo = await ensureAuthoritativeMongoReady(`POST ${endpoint}`);
    const plan = await findOwnedPlanForMutation(planId, userId, useMongo, `POST ${endpoint}`);

    if (!plan) {
      return res.status(404).json({ success: false, error: 'Syllabus plan not found' });
    }

    const sub = (plan.subjects || []).find((s) => s.id === subjectId);
    if (!sub) {
      return res.status(404).json({ success: false, error: 'Subject not found' });
    }

    const chapterId = normalizeEntityId(body.id, 'chap');
    const duplicate = (sub.chapters || []).find((c) => c.id === chapterId);
    if (duplicate) {
      return res.status(200).json({
        success: true,
        deduplicated: true,
        chapter: duplicate,
        plan,
      });
    }

    const now = new Date().toISOString();
    const newChapter: SyllabusChapter = {
      id: chapterId,
      name: name.trim().slice(0, 200),
      description: typeof description === 'string' ? description.trim().slice(0, 1000) : '',
      order: (sub.chapters?.length || 0) + 1,
      topics: [],
    };

    let persistedPlan: SyllabusPlan;

    if (useMongo) {
      try {
        const doc = (await SyllabusPlanModel.findOneAndUpdate(
          {
            ...buildOwnedPlanByIdFilter(planId, userId),
            subjects: { $elemMatch: { id: subjectId, 'chapters.id': { $ne: chapterId } } },
          },
          {
            $push: { 'subjects.$[s].chapters': newChapter },
            $set: { userId, ownerUserId: userId, updatedAt: now },
          },
          { arrayFilters: [{ 's.id': subjectId }], returnDocument: 'after' }
        )
          .select('-_id -__v')
          .lean()) as any;
        if (!doc) {
          const latestPlan = await findOwnedPlanForMutation(planId, userId, true, `POST ${endpoint}:dedupe`);
          const latestSub = (latestPlan?.subjects || []).find((s) => s.id === subjectId);
          const concurrentDuplicate = (latestSub?.chapters || []).find((c) => c.id === chapterId);
          if (latestPlan && concurrentDuplicate) {
            return res.status(200).json({
              success: true,
              deduplicated: true,
              chapter: concurrentDuplicate,
              plan: latestPlan,
            });
          }
          return res.status(404).json({ success: false, error: 'Subject not found' });
        }
        persistedPlan = normalizeLoadedPlan(doc, userId);
      } catch (mErr) {
        throw classifyMongoPersistenceError(mErr, `POST ${endpoint}`);
      }
    } else {
      sub.chapters = [...(sub.chapters || []), newChapter];
      plan.updatedAt = now;
      persistedPlan = dbService.saveSyllabusPlan(userId, plan);
    }

    return res.status(201).json({
      success: true,
      chapter: newChapter,
      plan: persistedPlan,
    });
  } catch (err: unknown) {
    return handleSyllabusRouteError(req, res, err, endpoint, operation, dbAttempted);
  }
});

/**
 * PUT /api/syllabus/:planId/subjects/:subjectId/chapters/:chapterId - Atomically edit a chapter (preserves topics)
 */
syllabusRouter.put('/:planId/subjects/:subjectId/chapters/:chapterId', requireAuth, async (req: Request, res: Response) => {
  const endpoint = '/api/syllabus/:planId/subjects/:subjectId/chapters/:chapterId';
  const operation = 'update_chapter';
  let dbAttempted = false;

  try {
    const userId = (req as any).user.userId;
    const { planId, subjectId, chapterId } = req.params;
    const body = sanitizeUpdateBody(req.body);
    const { name, description, order } = body;

    if (name !== undefined && (typeof name !== 'string' || !name.trim())) {
      return res.status(400).json({ success: false, error: 'Chapter name cannot be empty' });
    }

    dbAttempted = true;
    const useMongo = await ensureAuthoritativeMongoReady(`PUT ${endpoint}`);
    const plan = await findOwnedPlanForMutation(planId, userId, useMongo, `PUT ${endpoint}`);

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

    const now = new Date().toISOString();
    const setFields: Record<string, any> = {
      userId,
      ownerUserId: userId,
      updatedAt: now,
    };

    if (name !== undefined) setFields['subjects.$[s].chapters.$[c].name'] = name.trim().slice(0, 200);
    if (description !== undefined) {
      setFields['subjects.$[s].chapters.$[c].description'] = String(description).trim().slice(0, 1000);
    }
    if (order !== undefined && typeof order === 'number' && Number.isFinite(order)) {
      setFields['subjects.$[s].chapters.$[c].order'] = order;
    }

    let persistedPlan: SyllabusPlan;

    if (useMongo) {
      try {
        const doc = (await SyllabusPlanModel.findOneAndUpdate(
          {
            ...buildOwnedPlanByIdFilter(planId, userId),
            'subjects.id': subjectId,
            'subjects.chapters.id': chapterId,
          },
          { $set: setFields },
          {
            arrayFilters: [{ 's.id': subjectId }, { 'c.id': chapterId }],
            returnDocument: 'after',
          }
        )
          .select('-_id -__v')
          .lean()) as any;
        if (!doc) {
          return res.status(404).json({ success: false, error: 'Chapter not found' });
        }
        persistedPlan = normalizeLoadedPlan(doc, userId);
      } catch (mErr) {
        throw classifyMongoPersistenceError(mErr, `PUT ${endpoint}`);
      }
    } else {
      const currentChap = sub.chapters[chapIdx];
      sub.chapters[chapIdx] = {
        ...currentChap,
        name: name !== undefined ? name.trim().slice(0, 200) : currentChap.name,
        description: description !== undefined ? String(description).trim().slice(0, 1000) : currentChap.description,
        order: order !== undefined && typeof order === 'number' && Number.isFinite(order) ? order : currentChap.order,
      };
      plan.updatedAt = now;
      persistedPlan = dbService.saveSyllabusPlan(userId, plan);
    }

    const updatedChapter = persistedPlan.subjects
      .find((s) => s.id === subjectId)
      ?.chapters.find((c) => c.id === chapterId);

    return res.json({
      success: true,
      chapter: updatedChapter,
      plan: persistedPlan,
    });
  } catch (err: unknown) {
    return handleSyllabusRouteError(req, res, err, endpoint, operation, dbAttempted);
  }
});

/**
 * DELETE /api/syllabus/:planId/subjects/:subjectId/chapters/:chapterId - Atomically delete a chapter
 */
syllabusRouter.delete('/:planId/subjects/:subjectId/chapters/:chapterId', requireAuth, async (req: Request, res: Response) => {
  const endpoint = '/api/syllabus/:planId/subjects/:subjectId/chapters/:chapterId';
  const operation = 'delete_chapter';
  let dbAttempted = false;

  try {
    const userId = (req as any).user.userId;
    const { planId, subjectId, chapterId } = req.params;

    dbAttempted = true;
    const useMongo = await ensureAuthoritativeMongoReady(`DELETE ${endpoint}`);
    const plan = await findOwnedPlanForMutation(planId, userId, useMongo, `DELETE ${endpoint}`);

    if (!plan) {
      return res.status(404).json({ success: false, error: 'Syllabus plan not found' });
    }

    const sub = (plan.subjects || []).find((s) => s.id === subjectId);
    if (!sub) {
      return res.status(404).json({ success: false, error: 'Subject not found' });
    }

    if (!(sub.chapters || []).some((c) => c.id === chapterId)) {
      return res.status(404).json({ success: false, error: 'Chapter not found' });
    }

    const now = new Date().toISOString();
    let persistedPlan: SyllabusPlan;

    if (useMongo) {
      try {
        const doc = (await SyllabusPlanModel.findOneAndUpdate(
          { ...buildOwnedPlanByIdFilter(planId, userId), 'subjects.id': subjectId },
          {
            $pull: { 'subjects.$[s].chapters': { id: chapterId } },
            $set: { userId, ownerUserId: userId, updatedAt: now },
          },
          { arrayFilters: [{ 's.id': subjectId }], returnDocument: 'after' }
        )
          .select('-_id -__v')
          .lean()) as any;
        if (!doc) {
          return res.status(404).json({ success: false, error: 'Subject not found' });
        }
        persistedPlan = normalizeLoadedPlan(doc, userId);
      } catch (mErr) {
        throw classifyMongoPersistenceError(mErr, `DELETE ${endpoint}`);
      }
    } else {
      sub.chapters = (sub.chapters || []).filter((c) => c.id !== chapterId);
      plan.updatedAt = now;
      persistedPlan = dbService.saveSyllabusPlan(userId, plan);
    }

    return res.json({
      success: true,
      message: 'Chapter deleted successfully',
      plan: persistedPlan,
    });
  } catch (err: unknown) {
    return handleSyllabusRouteError(req, res, err, endpoint, operation, dbAttempted);
  }
});

/**
 * POST /api/syllabus/:planId/subjects/:subjectId/chapters/:chapterId/topics - Atomically add a topic
 */
syllabusRouter.post('/:planId/subjects/:subjectId/chapters/:chapterId/topics', requireAuth, async (req: Request, res: Response) => {
  const endpoint = '/api/syllabus/:planId/subjects/:subjectId/chapters/:chapterId/topics';
  const operation = 'add_topic';
  let dbAttempted = false;

  try {
    const userId = (req as any).user.userId;
    const { planId, subjectId, chapterId } = req.params;
    const body = sanitizeUpdateBody(req.body);
    const { name, status, difficulty, notes, targetDate, subtopics } = body;

    if (typeof name !== 'string' || !name.trim()) {
      return res.status(400).json({ success: false, error: 'Topic name is required' });
    }
    if (status !== undefined && !VALID_TOPIC_STATUSES.has(status)) {
      return res.status(400).json({ success: false, error: 'Invalid topic status value' });
    }
    if (difficulty !== undefined && !VALID_TOPIC_DIFFICULTIES.has(difficulty)) {
      return res.status(400).json({ success: false, error: 'Invalid topic difficulty value' });
    }

    dbAttempted = true;
    const useMongo = await ensureAuthoritativeMongoReady(`POST ${endpoint}`);
    const plan = await findOwnedPlanForMutation(planId, userId, useMongo, `POST ${endpoint}`);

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

    const topicId = normalizeEntityId(body.id, 'top');
    const duplicate = (chap.topics || []).find((t) => t.id === topicId);
    if (duplicate) {
      return res.status(200).json({
        success: true,
        deduplicated: true,
        topic: duplicate,
        plan,
      });
    }

    const now = new Date().toISOString();
    const resolvedStatus: TopicStatus = status || 'not_started';
    const newTopic: SyllabusTopic = {
      id: topicId,
      name: name.trim().slice(0, 240),
      status: resolvedStatus,
      difficulty: difficulty || 'medium',
      notes: typeof notes === 'string' ? notes.trim().slice(0, 10000) : '',
      studyTimeMinutes: 0,
      targetDate: typeof targetDate === 'string' && targetDate.trim() ? targetDate.trim().slice(0, 40) : undefined,
      subtopics: sanitizeSubtopics(subtopics),
      revision1: { completed: false },
      revision2: { completed: false },
      revision3: { completed: false },
      completedAt: resolvedStatus === 'completed' ? now : null,
      createdAt: now,
      updatedAt: now,
    };

    let persistedPlan: SyllabusPlan;

    if (useMongo) {
      try {
        const doc = (await SyllabusPlanModel.findOneAndUpdate(
          {
            ...buildOwnedPlanByIdFilter(planId, userId),
            subjects: {
              $elemMatch: {
                id: subjectId,
                chapters: { $elemMatch: { id: chapterId, 'topics.id': { $ne: topicId } } },
              },
            },
          },
          {
            $push: { 'subjects.$[s].chapters.$[c].topics': newTopic },
            $set: { userId, ownerUserId: userId, updatedAt: now },
          },
          {
            arrayFilters: [{ 's.id': subjectId }, { 'c.id': chapterId }],
            returnDocument: 'after',
          }
        )
          .select('-_id -__v')
          .lean()) as any;
        if (!doc) {
          const latestPlan = await findOwnedPlanForMutation(planId, userId, true, `POST ${endpoint}:dedupe`);
          const latestSub = (latestPlan?.subjects || []).find((s) => s.id === subjectId);
          const latestChap = (latestSub?.chapters || []).find((c) => c.id === chapterId);
          const concurrentDuplicate = (latestChap?.topics || []).find((t) => t.id === topicId);
          if (latestPlan && concurrentDuplicate) {
            return res.status(200).json({
              success: true,
              deduplicated: true,
              topic: concurrentDuplicate,
              plan: latestPlan,
            });
          }
          return res.status(404).json({ success: false, error: 'Chapter not found' });
        }
        persistedPlan = normalizeLoadedPlan(doc, userId);
      } catch (mErr) {
        throw classifyMongoPersistenceError(mErr, `POST ${endpoint}`);
      }
    } else {
      chap.topics = [...(chap.topics || []), newTopic];
      plan.updatedAt = now;
      persistedPlan = dbService.saveSyllabusPlan(userId, plan);
    }

    return res.status(201).json({
      success: true,
      topic: newTopic,
      plan: persistedPlan,
    });
  } catch (err: unknown) {
    return handleSyllabusRouteError(req, res, err, endpoint, operation, dbAttempted);
  }
});

/**
 * PUT /api/syllabus/:planId/subjects/:subjectId/chapters/:chapterId/topics/:topicId
 * Atomically updates ONLY the explicitly supplied fields on the targeted topic via MongoDB
 * `arrayFilters` so concurrent updates to different topics or fields never overwrite each other.
 */
syllabusRouter.put(
  '/:planId/subjects/:subjectId/chapters/:chapterId/topics/:topicId',
  requireAuth,
  async (req: Request, res: Response) => {
    const endpoint = '/api/syllabus/:planId/subjects/:subjectId/chapters/:chapterId/topics/:topicId';
    const operation = 'update_topic';
    let dbAttempted = false;

    try {
      const userId = (req as any).user.userId;
      const { planId, subjectId, chapterId, topicId } = req.params;
      const updateData = sanitizeUpdateBody(req.body);

      if (updateData.name !== undefined && (typeof updateData.name !== 'string' || !updateData.name.trim())) {
        return res.status(400).json({ success: false, error: 'Topic name cannot be empty' });
      }
      if (updateData.status !== undefined && !VALID_TOPIC_STATUSES.has(updateData.status)) {
        return res.status(400).json({ success: false, error: 'Invalid topic status value' });
      }
      if (updateData.difficulty !== undefined && !VALID_TOPIC_DIFFICULTIES.has(updateData.difficulty)) {
        return res.status(400).json({ success: false, error: 'Invalid topic difficulty value' });
      }
      if (
        updateData.studyTimeMinutes !== undefined &&
        (typeof updateData.studyTimeMinutes !== 'number' ||
          !Number.isFinite(updateData.studyTimeMinutes) ||
          updateData.studyTimeMinutes < 0)
      ) {
        return res.status(400).json({ success: false, error: 'studyTimeMinutes must be a non-negative number' });
      }

      dbAttempted = true;
      const useMongo = await ensureAuthoritativeMongoReady(`PUT ${endpoint}`);
      const plan = await findOwnedPlanForMutation(planId, userId, useMongo, `PUT ${endpoint}`);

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

      let completedAt: string | null | undefined = currentTopic.completedAt;
      let completedAtChanged = false;
      if (updateData.status === 'completed' && currentTopic.status !== 'completed') {
        completedAt = now;
        completedAtChanged = true;
      } else if (updateData.status && updateData.status !== 'completed') {
        completedAt = null;
        completedAtChanged = true;
      }

      const topicPrefix = 'subjects.$[s].chapters.$[c].topics.$[t]';
      const setFields: Record<string, any> = {
        userId,
        ownerUserId: userId,
        updatedAt: now,
        [`${topicPrefix}.updatedAt`]: now,
      };

      const fieldPatch: Partial<SyllabusTopic> = { updatedAt: now };

      if (updateData.name !== undefined) {
        const cleanName = updateData.name.trim().slice(0, 240);
        setFields[`${topicPrefix}.name`] = cleanName;
        fieldPatch.name = cleanName;
      }
      if (updateData.status !== undefined) {
        setFields[`${topicPrefix}.status`] = updateData.status;
        fieldPatch.status = updateData.status;
      }
      if (completedAtChanged) {
        setFields[`${topicPrefix}.completedAt`] = completedAt ?? null;
        fieldPatch.completedAt = completedAt ?? null;
      }
      if (updateData.difficulty !== undefined) {
        setFields[`${topicPrefix}.difficulty`] = updateData.difficulty;
        fieldPatch.difficulty = updateData.difficulty;
      }
      if (updateData.notes !== undefined) {
        const cleanNotes = typeof updateData.notes === 'string' ? updateData.notes.slice(0, 10000) : '';
        setFields[`${topicPrefix}.notes`] = cleanNotes;
        fieldPatch.notes = cleanNotes;
      }
      if (updateData.studyTimeMinutes !== undefined) {
        const mins = Math.floor(updateData.studyTimeMinutes);
        setFields[`${topicPrefix}.studyTimeMinutes`] = mins;
        fieldPatch.studyTimeMinutes = mins;
      }
      if (updateData.targetDate !== undefined) {
        const cleanDate =
          typeof updateData.targetDate === 'string' && updateData.targetDate.trim()
            ? updateData.targetDate.trim().slice(0, 40)
            : null;
        setFields[`${topicPrefix}.targetDate`] = cleanDate;
        fieldPatch.targetDate = cleanDate || undefined;
      }
      if (updateData.subtopics !== undefined) {
        const cleanSubtopics = sanitizeSubtopics(updateData.subtopics);
        setFields[`${topicPrefix}.subtopics`] = cleanSubtopics;
        fieldPatch.subtopics = cleanSubtopics;
      }
      if (updateData.revision1 !== undefined) {
        const r1 = sanitizeRevisionInfo(updateData.revision1, currentTopic.revision1);
        setFields[`${topicPrefix}.revision1`] = r1;
        fieldPatch.revision1 = r1;
      }
      if (updateData.revision2 !== undefined) {
        const r2 = sanitizeRevisionInfo(updateData.revision2, currentTopic.revision2);
        setFields[`${topicPrefix}.revision2`] = r2;
        fieldPatch.revision2 = r2;
      }
      if (updateData.revision3 !== undefined) {
        const r3 = sanitizeRevisionInfo(updateData.revision3, currentTopic.revision3);
        setFields[`${topicPrefix}.revision3`] = r3;
        fieldPatch.revision3 = r3;
      }
      if (updateData.lastRevisionDate !== undefined) {
        const val =
          typeof updateData.lastRevisionDate === 'string' && updateData.lastRevisionDate.trim()
            ? updateData.lastRevisionDate.trim().slice(0, 40)
            : null;
        setFields[`${topicPrefix}.lastRevisionDate`] = val;
        fieldPatch.lastRevisionDate = val || undefined;
      }
      if (updateData.nextRevisionDate !== undefined) {
        const val =
          typeof updateData.nextRevisionDate === 'string' && updateData.nextRevisionDate.trim()
            ? updateData.nextRevisionDate.trim().slice(0, 40)
            : null;
        setFields[`${topicPrefix}.nextRevisionDate`] = val;
        fieldPatch.nextRevisionDate = val || undefined;
      }

      let persistedPlan: SyllabusPlan;

      if (useMongo) {
        try {
          const doc = (await SyllabusPlanModel.findOneAndUpdate(
            {
              ...buildOwnedPlanByIdFilter(planId, userId),
              'subjects.id': subjectId,
              'subjects.chapters.id': chapterId,
              'subjects.chapters.topics.id': topicId,
            },
            { $set: setFields },
            {
              arrayFilters: [{ 's.id': subjectId }, { 'c.id': chapterId }, { 't.id': topicId }],
              returnDocument: 'after',
            }
          )
            .select('-_id -__v')
            .lean()) as any;
          if (!doc) {
            return res.status(404).json({ success: false, error: 'Topic not found' });
          }
          persistedPlan = normalizeLoadedPlan(doc, userId);
        } catch (mErr) {
          throw classifyMongoPersistenceError(mErr, `PUT ${endpoint}`);
        }
      } else {
        chap.topics[topIdx] = {
          ...currentTopic,
          ...fieldPatch,
          id: topicId,
        };
        plan.updatedAt = now;
        persistedPlan = dbService.saveSyllabusPlan(userId, plan);
      }

      const persistedTopic = persistedPlan.subjects
        .find((s) => s.id === subjectId)
        ?.chapters.find((c) => c.id === chapterId)
        ?.topics.find((t) => t.id === topicId);

      return res.json({
        success: true,
        topic: persistedTopic,
        plan: persistedPlan,
      });
    } catch (err: unknown) {
      return handleSyllabusRouteError(req, res, err, endpoint, operation, dbAttempted);
    }
  }
);

/**
 * DELETE /api/syllabus/:planId/subjects/:subjectId/chapters/:chapterId/topics/:topicId - Atomically delete a topic
 */
syllabusRouter.delete(
  '/:planId/subjects/:subjectId/chapters/:chapterId/topics/:topicId',
  requireAuth,
  async (req: Request, res: Response) => {
    const endpoint = '/api/syllabus/:planId/subjects/:subjectId/chapters/:chapterId/topics/:topicId';
    const operation = 'delete_topic';
    let dbAttempted = false;

    try {
      const userId = (req as any).user.userId;
      const { planId, subjectId, chapterId, topicId } = req.params;

      dbAttempted = true;
      const useMongo = await ensureAuthoritativeMongoReady(`DELETE ${endpoint}`);
      const plan = await findOwnedPlanForMutation(planId, userId, useMongo, `DELETE ${endpoint}`);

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

      if (!(chap.topics || []).some((t) => t.id === topicId)) {
        return res.status(404).json({ success: false, error: 'Topic not found' });
      }

      const now = new Date().toISOString();
      let persistedPlan: SyllabusPlan;

      if (useMongo) {
        try {
          const doc = (await SyllabusPlanModel.findOneAndUpdate(
            {
              ...buildOwnedPlanByIdFilter(planId, userId),
              'subjects.id': subjectId,
              'subjects.chapters.id': chapterId,
            },
            {
              $pull: { 'subjects.$[s].chapters.$[c].topics': { id: topicId } },
              $set: { userId, ownerUserId: userId, updatedAt: now },
            },
            {
              arrayFilters: [{ 's.id': subjectId }, { 'c.id': chapterId }],
              returnDocument: 'after',
            }
          )
            .select('-_id -__v')
            .lean()) as any;
          if (!doc) {
            return res.status(404).json({ success: false, error: 'Chapter not found' });
          }
          persistedPlan = normalizeLoadedPlan(doc, userId);
        } catch (mErr) {
          throw classifyMongoPersistenceError(mErr, `DELETE ${endpoint}`);
        }
      } else {
        chap.topics = (chap.topics || []).filter((t) => t.id !== topicId);
        plan.updatedAt = now;
        persistedPlan = dbService.saveSyllabusPlan(userId, plan);
      }

      return res.json({
        success: true,
        message: 'Topic deleted successfully',
        plan: persistedPlan,
      });
    } catch (err: unknown) {
      return handleSyllabusRouteError(req, res, err, endpoint, operation, dbAttempted);
    }
  }
);

/**
 * POST /api/syllabus/topics/:topicId/study-time - Atomically increment study time from Focus Mode
 */
syllabusRouter.post('/topics/:topicId/study-time', requireAuth, async (req: Request, res: Response) => {
  const endpoint = '/api/syllabus/topics/:topicId/study-time';
  const operation = 'increment_topic_study_time';
  let dbAttempted = false;

  try {
    const userId = (req as any).user.userId;
    const topicId = req.params.topicId;
    const { minutes } = req.body || {};

    const parsedMins = typeof minutes === 'number' ? minutes : parseInt(String(minutes ?? ''), 10);
    if (!Number.isFinite(parsedMins) || parsedMins < 1 || parsedMins > 1440) {
      return res.status(400).json({
        success: false,
        error: 'minutes must be a valid number between 1 and 1440',
      });
    }
    const addMins = Math.floor(parsedMins);

    dbAttempted = true;
    const useMongo = await ensureAuthoritativeMongoReady(`POST ${endpoint}`);

    let updated = false;
    let persistedPlan: SyllabusPlan | null = null;
    const now = new Date().toISOString();

    if (useMongo) {
      try {
        const incrementedDoc = (await SyllabusPlanModel.findOneAndUpdate(
          {
            ...buildOwnedPlansFilter(userId),
            'subjects.chapters.topics.id': topicId,
          },
          {
            $inc: { 'subjects.$[s].chapters.$[c].topics.$[t].studyTimeMinutes': addMins },
            $set: {
              'subjects.$[s].chapters.$[c].topics.$[t].updatedAt': now,
              updatedAt: now,
            },
          },
          {
            arrayFilters: [
              { 's.chapters.topics.id': topicId },
              { 'c.topics.id': topicId },
              { 't.id': topicId },
            ],
            returnDocument: 'after',
          }
        )
          .select('-_id -__v')
          .lean()) as any;

        if (incrementedDoc) {
          updated = true;
          persistedPlan = normalizeLoadedPlan(incrementedDoc, userId);

          // Atomically transition status from not_started -> in_progress if still not_started
          let isNotStarted = false;
          for (const s of persistedPlan.subjects || []) {
            for (const c of s.chapters || []) {
              for (const t of c.topics || []) {
                if (t.id === topicId && t.status === 'not_started') {
                  isNotStarted = true;
                }
              }
            }
          }

          if (isNotStarted) {
            const promotedDoc = (await SyllabusPlanModel.findOneAndUpdate(
              {
                ...buildOwnedPlanByIdFilter(persistedPlan.id, userId),
                'subjects.chapters.topics.id': topicId,
              },
              {
                $set: {
                  'subjects.$[s].chapters.$[c].topics.$[t].status': 'in_progress',
                  'subjects.$[s].chapters.$[c].topics.$[t].updatedAt': now,
                  updatedAt: now,
                },
              },
              {
                arrayFilters: [
                  { 's.chapters.topics.id': topicId },
                  { 'c.topics.id': topicId },
                  { 't.id': topicId, 't.status': 'not_started' },
                ],
                returnDocument: 'after',
              }
            )
              .select('-_id -__v')
              .lean()) as any;
            if (promotedDoc) {
              persistedPlan = normalizeLoadedPlan(promotedDoc, userId);
            }
          }
        }
      } catch (err) {
        throw classifyMongoPersistenceError(err, `POST ${endpoint}`);
      }
    } else {
      updated = dbService.addStudyTimeToTopic(userId, topicId, addMins);
      if (updated) {
        persistedPlan =
          dbService
            .getSyllabusPlans(userId)
            .find((p) =>
              (p.subjects || []).some((s) =>
                (s.chapters || []).some((c) => (c.topics || []).some((t) => t.id === topicId))
              )
            ) || null;
      }
    }

    if (!updated) {
      return res.status(404).json({
        success: false,
        error: 'Topic not found or unauthorized',
      });
    }

    return res.json({
      success: true,
      updated: true,
      addedMinutes: addMins,
      ...(persistedPlan ? { plan: persistedPlan } : {}),
    });
  } catch (err: unknown) {
    return handleSyllabusRouteError(req, res, err, endpoint, operation, dbAttempted);
  }
});
