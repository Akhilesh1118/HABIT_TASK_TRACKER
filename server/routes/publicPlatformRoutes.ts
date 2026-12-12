import express, { type Request, type Response } from 'express';
import { requireAuth } from '../middleware/authMiddleware.ts';
import { authService } from '../services/authService.ts';
import { AuthSecurityUnavailableError, normalizeIpKey } from '../services/authSecurityStore.ts';
import {
  DEFAULT_SYSTEM_FLOW_SETTINGS,
  platformConfigService,
  sanitizePublicSuggestion,
} from '../services/platformConfigService.ts';
import {
  DatabasePersistenceError,
  sendMongoPersistenceError,
} from '../utils/mongoPersistence.ts';
import type { PlatformSuggestionItem } from '../../src/types.ts';

const ALLOWED_SUGGESTION_CATEGORIES = new Set<PlatformSuggestionItem['category']>([
  'feature_request',
  'exam_prep',
  'ui_ux',
  'bug_report',
  'general',
]);

// Map legacy UI/API aliases cleanly onto the canonical schema categories
const CATEGORY_ALIASES: Record<string, PlatformSuggestionItem['category']> = {
  improvement: 'ui_ux',
  other: 'general',
};

function getClientIp(req: Request): string {
  const forwarded = req.headers['x-forwarded-for'];
  if (typeof forwarded === 'string' && forwarded.trim()) {
    return normalizeIpKey(forwarded.split(',')[0].trim());
  }
  return normalizeIpKey(req.ip || 'unknown_ip');
}

function resolveSuggestionCategory(raw: unknown): PlatformSuggestionItem['category'] | null {
  if (raw === undefined || raw === null || raw === '') {
    return 'feature_request';
  }
  if (typeof raw !== 'string') return null;
  const trimmed = raw.trim().toLowerCase();
  if (ALLOWED_SUGGESTION_CATEGORIES.has(trimmed as PlatformSuggestionItem['category'])) {
    return trimmed as PlatformSuggestionItem['category'];
  }
  if (trimmed in CATEGORY_ALIASES) {
    return CATEGORY_ALIASES[trimmed];
  }
  return null;
}

// --- 1. Public Announcements Router (/api/announcements) ---
export const publicAnnouncementsRouter = express.Router();

publicAnnouncementsRouter.get('/active', async (_req: Request, res: Response) => {
  try {
    const announcements = await platformConfigService.getAnnouncements(true);
    return res.json({ success: true, announcements });
  } catch (err: any) {
    if (err instanceof DatabasePersistenceError) {
      return sendMongoPersistenceError(res, err);
    }
    return res.status(503).json({
      success: false,
      code: 'DATABASE_UNAVAILABLE',
      retryable: true,
      error: 'Announcements are temporarily unavailable. Please try again shortly.',
    });
  }
});

// --- 2. Public System Flow Router (/api/system) ---
export const publicSystemRouter = express.Router();

publicSystemRouter.get('/public-flow', async (_req: Request, res: Response) => {
  try {
    const flow = await platformConfigService.getSystemFlowSettings();
    return res.json({
      success: true,
      featureToggles: flow.featureToggles,
      maintenanceNotice: flow.maintenanceNotice || '',
      defaultStudyTargetHours: flow.defaultStudyTargetHours,
      activeAcademicCycle: flow.activeAcademicCycle,
    });
  } catch (err: any) {
    if (err instanceof DatabasePersistenceError) {
      return sendMongoPersistenceError(res, err);
    }
    return res.status(503).json({
      success: false,
      code: 'DATABASE_UNAVAILABLE',
      retryable: true,
      error: 'Platform settings are temporarily unavailable. Please try again shortly.',
      fallbackFeatureToggles: DEFAULT_SYSTEM_FLOW_SETTINGS.featureToggles,
    });
  }
});

// --- 3. Suggestions Router (/api/suggestions) ---
// GET / is public read-only with PII/admin fields stripped.
// POST / and POST /:id/upvote require authentication, strict validation, and distributed rate limiting.
export const suggestionsRouter = express.Router();

suggestionsRouter.get('/', async (_req: Request, res: Response) => {
  try {
    const suggestions = await platformConfigService.getPublicSuggestions();
    return res.json({ success: true, suggestions });
  } catch (err: any) {
    if (err instanceof DatabasePersistenceError) {
      return sendMongoPersistenceError(res, err);
    }
    return res.status(503).json({
      success: false,
      code: 'DATABASE_UNAVAILABLE',
      retryable: true,
      error: 'Suggestions are temporarily unavailable. Please try again shortly.',
    });
  }
});

suggestionsRouter.post('/', requireAuth, async (req: Request, res: Response) => {
  try {
    const authUser = req.user!;
    const body = req.body;
    if (!body || typeof body !== 'object' || Array.isArray(body)) {
      return res.status(400).json({
        success: false,
        error: 'Invalid request body.',
      });
    }

    // Reject oversized raw JSON payloads even when mounted behind server.ts's larger global JSON parser
    const approxBytes = Buffer.byteLength(JSON.stringify(body), 'utf8');
    if (approxBytes > 16 * 1024) {
      return res.status(413).json({
        success: false,
        error: 'Suggestion payload exceeds the 16 KB limit.',
      });
    }

    const { title, description, category } = body;
    if (typeof title !== 'string' || typeof description !== 'string') {
      return res.status(400).json({
        success: false,
        error: 'Title and description are required.',
      });
    }

    const cleanTitle = title.trim();
    const cleanDescription = description.trim();
    if (cleanTitle.length < 3 || cleanTitle.length > 160) {
      return res.status(400).json({
        success: false,
        error: 'Title must be between 3 and 160 characters.',
      });
    }
    if (cleanDescription.length < 10 || cleanDescription.length > 2000) {
      return res.status(400).json({
        success: false,
        error: 'Description must be between 10 and 2000 characters.',
      });
    }

    const resolvedCategory = resolveSuggestionCategory(category);
    if (!resolvedCategory) {
      return res.status(400).json({
        success: false,
        error: 'Invalid suggestion category.',
      });
    }

    // Distributed rate limiting (per user + per IP, fail-closed on security store outage)
    const clientIp = getClientIp(req);
    const securityStore = authService.getSecurityStore();
    try {
      const userLimit = await securityStore.consumeWindowLimit(
        'suggestion_submit_user',
        [authUser.userId],
        5,
        15 * 60 * 1000
      );
      if (!userLimit.allowed) {
        return res.status(429).json({
          success: false,
          error: `You have submitted too many suggestions recently. Please wait ${userLimit.remainingSeconds} seconds.`,
          retryAfterSeconds: userLimit.remainingSeconds,
        });
      }

      const ipLimit = await securityStore.consumeWindowLimit(
        'suggestion_submit_ip',
        [clientIp],
        10,
        15 * 60 * 1000
      );
      if (!ipLimit.allowed) {
        return res.status(429).json({
          success: false,
          error: `Too many suggestion submissions from this network. Please wait ${ipLimit.remainingSeconds} seconds.`,
          retryAfterSeconds: ipLimit.remainingSeconds,
        });
      }
    } catch (err: any) {
      return res.status(503).json({
        success: false,
        error:
          err instanceof AuthSecurityUnavailableError
            ? err.message
            : 'Rate limit service is temporarily unavailable. Please try again shortly.',
      });
    }

    // Derive author identity strictly from the verified session user (never trust client-supplied identity/status)
    const authorName =
      typeof authUser.name === 'string' && authUser.name.trim()
        ? authUser.name.trim().slice(0, 80)
        : 'Student';

    const created = await platformConfigService.addStudentSuggestion({
      userId: authUser.userId,
      userName: authorName,
      userEmail: authUser.email,
      title: cleanTitle,
      description: cleanDescription,
      category: resolvedCategory,
    });

    return res.status(201).json({
      success: true,
      suggestion: sanitizePublicSuggestion(created),
    });
  } catch (err: any) {
    if (err instanceof DatabasePersistenceError) {
      return sendMongoPersistenceError(res, err);
    }
    return res.status(500).json({
      success: false,
      error: 'Failed to submit suggestion. Please try again.',
    });
  }
});

suggestionsRouter.post('/:id/upvote', requireAuth, async (req: Request, res: Response) => {
  try {
    const authUser = req.user!;
    const rawId = typeof req.params.id === 'string' ? req.params.id.trim() : '';
    if (!rawId || rawId.length > 120 || !/^[a-zA-Z0-9_-]+$/.test(rawId)) {
      return res.status(400).json({
        success: false,
        error: 'Invalid suggestion identifier.',
      });
    }

    const securityStore = authService.getSecurityStore();
    try {
      const rateLimit = await securityStore.consumeWindowLimit(
        'suggestion_upvote_user',
        [authUser.userId],
        30,
        15 * 60 * 1000
      );
      if (!rateLimit.allowed) {
        return res.status(429).json({
          success: false,
          error: `Too many upvote requests. Please wait ${rateLimit.remainingSeconds} seconds.`,
          retryAfterSeconds: rateLimit.remainingSeconds,
        });
      }
    } catch (err: any) {
      return res.status(503).json({
        success: false,
        error:
          err instanceof AuthSecurityUnavailableError
            ? err.message
            : 'Rate limit service is temporarily unavailable. Please try again shortly.',
      });
    }

    const result = await platformConfigService.upvoteStudentSuggestion(rawId, authUser.userId);
    if (!result.found) {
      return res.status(404).json({
        success: false,
        error: 'Suggestion not found.',
      });
    }

    return res.json({
      success: true,
      alreadyUpvoted: result.alreadyUpvoted,
      upvotes: result.upvotes,
      message: result.alreadyUpvoted ? 'Already upvoted' : 'Upvoted successfully',
    });
  } catch (err: any) {
    if (err instanceof DatabasePersistenceError) {
      return sendMongoPersistenceError(res, err);
    }
    return res.status(500).json({
      success: false,
      error: 'Failed to upvote suggestion. Please try again.',
    });
  }
});
