import { aiCoachRouter } from '../server/routes/aiCoachRoutes.ts';
import { createVercelExpressHandler } from '../server/utils/vercelExpressHandler.ts';

/**
 * Thin Vercel serverless wrapper around the shared `aiCoachRouter`.
 * All authentication, CSRF protection, distributed rate limiting, payload validation,
 * and AI cost controls live in a single source of truth (`server/routes/aiCoachRoutes.ts`).
 */
export default createVercelExpressHandler({
  basePath: '/api/ai-coach',
  router: aiCoachRouter,
  jsonLimit: '32kb',
  dbMode: 'none',
  notFoundMessage: 'AI Coach endpoint not found',
});
