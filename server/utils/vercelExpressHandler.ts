import express, { type Request, type Response, type NextFunction, type Router } from 'express';
import cookieParser from 'cookie-parser';
import { connectToDatabase, isMongoConnected } from '../services/mongoService.ts';
import { securityHeadersMiddleware } from '../middleware/securityHeaders.ts';
import { csrfProtectionMiddleware } from '../middleware/csrfProtection.ts';

export interface VercelExpressHandlerOptions {
  /** Base API mount path (e.g. '/api/tasks') */
  basePath: string;
  /** Shared Express router containing the single source of truth for this module */
  router: Router;
  /** JSON body size limit (matches server.ts default of 2mb) */
  jsonLimit?: string;
  /**
   * Database initialization mode:
   * - 'whenAuthPresent' (default): initialize/reuse MongoDB only when auth credentials are present
   *   so unauthenticated requests fail fast with 401.
   * - 'always': always initialize/reuse MongoDB before routing.
   * - 'none': defer MongoDB initialization to the underlying service/router (e.g., auth routes where /me and /logout need zero DB wait).
   */
  dbMode?: 'whenAuthPresent' | 'always' | 'none';
  /** Optional URL normalizer to map vercel.json query rewrites onto Express route paths */
  normalizeUrl?: (req: Request) => void;
  /** Optional not-found error label */
  notFoundMessage?: string;
}

/**
 * Wraps a shared Express router as a Vercel Serverless Function entrypoint while preserving:
 * - Cached MongoDB connection reuse across warm serverless invocations
 * - Vercel pre-parsed request body compatibility (object, JSON string, Buffer, or stream)
 * - Cookie parsing & single auth middleware execution inside the shared router
 * - Deterministic async response completion
 */
export function createVercelExpressHandler(options: VercelExpressHandlerOptions) {
  const {
    basePath,
    router,
    jsonLimit = '2mb',
    dbMode = 'whenAuthPresent',
    normalizeUrl,
    notFoundMessage = 'API endpoint not found',
  } = options;

  const app = express();
  app.disable('x-powered-by');
  app.set('trust proxy', 1);
  app.set('etag', false);

  const jsonBodyParser = express.json({ limit: jsonLimit });

  // Normalize Vercel serverless pre-parsed request body without double-parsing JSON
  app.use((req: Request, res: Response, next: NextFunction) => {
    if (req.method === 'GET' || req.method === 'HEAD' || req.method === 'OPTIONS') {
      return next();
    }

    const anyReq = req as any;
    if (anyReq.body !== undefined) {
      if (typeof anyReq.body === 'string') {
        const trimmed = anyReq.body.trim();
        if (!trimmed) {
          anyReq.body = {};
        } else {
          try {
            anyReq.body = JSON.parse(trimmed);
          } catch {
            return res.status(400).json({ success: false, error: 'Invalid JSON request payload' });
          }
        }
      } else if (Buffer.isBuffer(anyReq.body)) {
        const str = anyReq.body.toString('utf8').trim();
        if (!str) {
          anyReq.body = {};
        } else {
          try {
            anyReq.body = JSON.parse(str);
          } catch {
            return res.status(400).json({ success: false, error: 'Invalid JSON request payload' });
          }
        }
      }
      anyReq._body = true;
      return next();
    }

    return jsonBodyParser(req, res, next);
  });

  app.use(securityHeadersMiddleware);
  app.use(cookieParser());
  app.use(csrfProtectionMiddleware);

  // Clean JSON parse / payload-size errors (never leak stack traces)
  app.use((err: any, _req: Request, res: Response, next: NextFunction) => {
    if (err && (err.type === 'entity.parse.failed' || err instanceof SyntaxError)) {
      return res.status(400).json({ success: false, error: 'Invalid JSON request payload' });
    }
    if (err && err.type === 'entity.too.large') {
      return res.status(413).json({ success: false, error: `Request payload exceeds the ${jsonLimit} limit` });
    }
    return next(err);
  });

  // Mount shared router at both the canonical API path and root for rewrite compatibility
  app.use(basePath, router);
  app.use('/', router);

  return async function vercelHandler(req: Request, res: Response): Promise<void> {
    if (normalizeUrl) {
      normalizeUrl(req);
    }

    const hasAuthCredentials = Boolean(req.headers?.authorization || req.headers?.cookie);
    if (dbMode !== 'none' && !isMongoConnected() && (dbMode === 'always' || hasAuthCredentials)) {
      try {
        await connectToDatabase();
      } catch {
        // Shared routes handle offline/fallback gracefully
      }
    }

    await new Promise<void>((resolve) => {
      let settled = false;
      const done = () => {
        if (!settled) {
          settled = true;
          resolve();
        }
      };

      res.once('finish', done);
      res.once('close', done);

      app(req, res, () => {
        if (!res.headersSent) {
          res.status(404).json({ success: false, error: notFoundMessage });
        }
        done();
      });
    });
  };
}
