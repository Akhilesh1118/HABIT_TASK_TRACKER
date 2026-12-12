import { Router, type Request, type Response, type NextFunction } from 'express';
import {
  AI_COACH_CONFIG,
  aiCoachService,
  validateAICoachPayload,
  type AICoachService,
} from '../services/aiCoachService.ts';
import {
  AuthSecurityUnavailableError,
  defaultAuthSecurityStore,
  normalizeIpKey,
  type AuthSecurityStore,
} from '../services/authSecurityStore.ts';
import { requireAuth } from '../middleware/authMiddleware.ts';

export interface AICoachRouterDeps {
  securityStore?: AuthSecurityStore;
  coachService?: AICoachService;
  authMiddleware?: (req: Request, res: Response, next: NextFunction) => any;
  limits?: {
    perIpPerMinuteLimit?: number;
    perUserPerMinuteLimit?: number;
    perUserDailyQuota?: number;
    minuteWindowMs?: number;
    dailyWindowMs?: number;
    maxBodyBytes?: number;
  };
}

function extractClientIp(req: Request): string {
  const xff = req.headers['x-forwarded-for'];
  const raw =
    (typeof xff === 'string' ? xff.split(',')[0]?.trim() : Array.isArray(xff) ? xff[0]?.trim() : '') ||
    req.ip ||
    req.socket?.remoteAddress ||
    'unknown';
  return normalizeIpKey(raw);
}

/**
 * Single source of truth Express router for `/api/ai-coach` (mounted in both `server.ts` and `api/ai-coach.ts`).
 * - Enforces distributed authentication & revocation via `requireAuth` (fail-closed 503 on DB outage).
 * - Enforces distributed atomic rate limiting (per-IP minute, per-user minute, per-user daily quota)
 *   using the shared `AuthSecurityStore` (SHA-256 hashed keys, zero raw IPs, zero module-level Maps).
 * - Validates JSON body size (`maxBodyBytes`), field allowlist, prompt lengths, and array limits.
 */
export function createAICoachRouter(deps: AICoachRouterDeps = {}): Router {
  const router = Router();
  const securityStore = deps.securityStore || defaultAuthSecurityStore;
  const coachService = deps.coachService || aiCoachService;
  const authMw = deps.authMiddleware || requireAuth;

  const perIpPerMinuteLimit =
    deps.limits?.perIpPerMinuteLimit ?? AI_COACH_CONFIG.perIpPerMinuteLimit;
  const perUserPerMinuteLimit =
    deps.limits?.perUserPerMinuteLimit ?? AI_COACH_CONFIG.perUserPerMinuteLimit;
  const perUserDailyQuota =
    deps.limits?.perUserDailyQuota ?? AI_COACH_CONFIG.perUserDailyQuota;
  const minuteWindowMs = deps.limits?.minuteWindowMs ?? AI_COACH_CONFIG.minuteWindowMs;
  const dailyWindowMs = deps.limits?.dailyWindowMs ?? AI_COACH_CONFIG.dailyWindowMs;
  const maxBodyBytes = deps.limits?.maxBodyBytes ?? AI_COACH_CONFIG.maxBodyBytes;

  router.post('/', authMw, async (req: Request, res: Response) => {
    res.setHeader('Cache-Control', 'no-store');

    const userId = req.user?.userId;
    if (!userId) {
      return res.status(401).json({
        success: false,
        error: 'Unauthorized: Personal authentication required.',
      });
    }

    // Early Content-Length guard before validating parsed body
    const rawContentLength = Number.parseInt(String(req.headers['content-length'] || ''), 10);
    if (Number.isFinite(rawContentLength) && rawContentLength > maxBodyBytes) {
      return res.status(413).json({
        success: false,
        error: `Request payload exceeds the maximum allowed size of ${maxBodyBytes} bytes.`,
      });
    }

    // Distributed atomic rate limiting (single shared MongoDB-backed limiter: IP + user burst + user daily quota)
    const clientIp = extractClientIp(req);
    try {
      const ipDecision = await securityStore.consumeWindowLimit(
        'ai_coach_ip_min',
        [clientIp],
        perIpPerMinuteLimit,
        minuteWindowMs
      );
      if (!ipDecision.allowed) {
        res.setHeader('Retry-After', String(ipDecision.remainingSeconds));
        return res.status(429).json({
          success: false,
          error: 'Too Many Requests: IP rate limit exceeded. Please wait before generating another analysis.',
          retryAfterSeconds: ipDecision.remainingSeconds,
        });
      }

      const userMinDecision = await securityStore.consumeWindowLimit(
        'ai_coach_user_min',
        [userId],
        perUserPerMinuteLimit,
        minuteWindowMs
      );
      if (!userMinDecision.allowed) {
        res.setHeader('Retry-After', String(userMinDecision.remainingSeconds));
        return res.status(429).json({
          success: false,
          error: 'Too Many Requests: Please wait a moment before generating another AI Coach analysis.',
          retryAfterSeconds: userMinDecision.remainingSeconds,
        });
      }

      const userDayDecision = await securityStore.consumeWindowLimit(
        'ai_coach_user_day',
        [userId],
        perUserDailyQuota,
        dailyWindowMs
      );
      if (!userDayDecision.allowed) {
        res.setHeader('Retry-After', String(userDayDecision.remainingSeconds));
        return res.status(429).json({
          success: false,
          error: 'Daily AI Coach generation quota reached. Please try again later.',
          retryAfterSeconds: userDayDecision.remainingSeconds,
        });
      }
    } catch (err: any) {
      if (err instanceof AuthSecurityUnavailableError || err?.statusCode === 503) {
        return res.status(503).json({
          success: false,
          error: 'AI Coach rate-limit service is temporarily unavailable. Please try again shortly.',
        });
      }
      return res.status(503).json({
        success: false,
        error: 'AI Coach rate-limit service is temporarily unavailable. Please try again shortly.',
      });
    }

    // Parse raw string body if needed, then run strict payload validation
    let body: unknown = req.body;
    if (typeof body === 'string') {
      if (Buffer.byteLength(body, 'utf8') > maxBodyBytes) {
        return res.status(413).json({
          success: false,
          error: `Request payload exceeds the maximum allowed size of ${maxBodyBytes} bytes.`,
        });
      }
      try {
        body = JSON.parse(body);
      } catch {
        return res.status(400).json({
          success: false,
          error: 'Malformed JSON request payload.',
        });
      }
    }

    const validation = validateAICoachPayload(body, maxBodyBytes);
    if (!validation.ok) {
      return res.status(validation.statusCode).json({
        success: false,
        error: validation.error,
      });
    }

    try {
      const analysis = await coachService.analyzeWeeklyProductivity(validation.inputData, userId);
      return res.status(200).json({
        success: true,
        analysis,
      });
    } catch (err: any) {
      console.error('[AI Coach Route Error]', err?.message || err);
      return res.status(500).json({
        success: false,
        error: 'Failed to generate AI Coach analysis. Please try again later.',
      });
    }
  });

  // Explicit 405 for non-POST methods on `/api/ai-coach`
  router.all('/', (_req: Request, res: Response) => {
    res.setHeader('Cache-Control', 'no-store');
    return res.status(405).json({
      success: false,
      error: 'Method Not Allowed: Use POST to generate AI coach analysis.',
    });
  });

  return router;
}

export const aiCoachRouter = createAICoachRouter();
