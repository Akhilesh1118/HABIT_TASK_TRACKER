import 'dotenv/config';
import express, { type Request, type Response } from 'express';
import http from 'http';
import path from 'path';
import cookieParser from 'cookie-parser';
import { dbService } from './server/services/dbService.ts';
import { connectToDatabase } from './server/services/mongoService.ts';
import { authService } from './server/services/authService.ts';
import { authRouter } from './server/routes/authRoutes.ts';
import { taskRouter } from './server/routes/taskRoutes.ts';
import { habitRouter } from './server/routes/habitRoutes.ts';
import { syncRouter } from './server/routes/syncRoutes.ts';
import { focusRouter } from './server/routes/focusRoutes.ts';
import { adminRouter } from './server/routes/adminRoutes.ts';
import { syllabusRouter } from './server/routes/syllabusRoutes.ts';
import { aiCoachRouter } from './server/routes/aiCoachRoutes.ts';
import {
  publicAnnouncementsRouter,
  publicSystemRouter,
  suggestionsRouter,
} from './server/routes/publicPlatformRoutes.ts';
import { requireAdmin, requireAuth, getAuthCookieOptions } from './server/middleware/authMiddleware.ts';
import { securityHeadersMiddleware } from './server/middleware/securityHeaders.ts';
import { csrfProtectionMiddleware } from './server/middleware/csrfProtection.ts';
import { getCurrentIST } from './shared/timeUtils.ts';
import {
  handleRootDiagnostics,
  handleDbDiagnostics,
  handleAuthDiagnostics,
  handleSyncDiagnostics,
} from './server/routes/diagnosticsHandlers.ts';

process.on('uncaughtException', (err) => {
  console.error('[Server Uncaught Exception]:', err);
});

process.on('unhandledRejection', (reason) => {
  console.error('[Server Unhandled Rejection]:', reason);
});

async function startServer() {
  try {
    // Connect to MongoDB Atlas (if MONGODB_URI is provided), ensure personal account, and preserve data
    await connectToDatabase();
    await authService.ensurePersonalAccount();
    await dbService.syncWithMongoDB();
  } catch (initErr) {
    console.warn('[Server] Non-fatal initialization notice:', initErr);
  }

  // Support CLI arguments (e.g. --port 3000 --host 0.0.0.0) passed by dev runner
  let cliPort: number | null = null;
  const portArgIndex = process.argv.indexOf('--port');
  if (portArgIndex !== -1 && process.argv[portArgIndex + 1]) {
    const parsed = parseInt(process.argv[portArgIndex + 1], 10);
    if (!isNaN(parsed)) cliPort = parsed;
  }

  let host = '0.0.0.0';
  const hostArgIndex = process.argv.indexOf('--host');
  if (hostArgIndex !== -1 && process.argv[hostArgIndex + 1]) {
    host = process.argv[hostArgIndex + 1];
  }

  // Dev server must run on port 3000. Use CLI port or default to 3000; only use process.env.PORT in production if no CLI flag passed.
  const PORT = cliPort || (process.env.NODE_ENV === 'production' && process.env.PORT ? Number(process.env.PORT) : 3000);

  const app = express();
  const httpServer = http.createServer(app);

  // Security Headers Middleware (aligned with vercel.json baseline headers & CSP)
  app.use(securityHeadersMiddleware);

  app.use(express.json({ limit: '2mb' }));
  app.use(cookieParser());
  app.use('/api', csrfProtectionMiddleware);

  // Mount Routers
  app.use('/api/auth', authRouter);
  app.use('/api/tasks', taskRouter);
  app.use('/api/habits', habitRouter);
  app.use('/api/sync', syncRouter);
  app.use('/api/focus', focusRouter);
  app.use('/api/admin', adminRouter);
  app.use('/api/syllabus', syllabusRouter);
  app.use('/api/ai-coach', aiCoachRouter);

  // Mount Shared Public & Platform Routers (single source of truth shared with Vercel api/* handlers)
  app.use('/api/announcements', publicAnnouncementsRouter);
  app.use('/api/system', publicSystemRouter);
  app.use('/api/suggestions', suggestionsRouter);

  // Self-elevate to admin: strictly disabled in production / Vercel deployments
  app.post('/api/auth/elevate-admin', requireAuth, (req: Request, res: Response) => {
    if (process.env.NODE_ENV === 'production' || process.env.VERCEL) {
      return res.status(403).json({
        success: false,
        error: 'Self-elevation is disabled in production environments.',
      });
    }
    try {
      const user = (req as any).user;
      if (!user?.userId) {
        return res.status(401).json({ success: false, error: 'Unauthorized' });
      }
      dbService.updateUserRole(user.userId, 'admin', user.email);
      const updatedUser = { ...user, role: 'admin' };
      const token = authService.issueToken(updatedUser);
      res.cookie('auth_token', token, getAuthCookieOptions(true));
      return res.json({ success: true, user: updatedUser, token });
    } catch (err: any) {
      return res.status(500).json({ success: false, error: err?.message || 'Failed to elevate to admin' });
    }
  });

  // --- API ROUTES ---

  // Health check & current time in IST
  app.get('/api/health', (_req: Request, res: Response) => {
    const ist = getCurrentIST();
    res.json({
      status: 'ok',
      service: 'Habit & Task Tracker API',
      ist,
    });
  });

  // Diagnostic runtime filesystem & import checks
  app.all('/api/diagnostics/sync', requireAdmin, (req: Request, res: Response) => {
    void handleSyncDiagnostics(req, res);
  });

  app.all('/api/diagnostics/auth', requireAdmin, (req: Request, res: Response) => {
    void handleAuthDiagnostics(req, res);
  });

  app.all('/api/diagnostics/db', requireAdmin, (req: Request, res: Response) => {
    void handleDbDiagnostics(req, res);
  });

  app.all('/api/diagnostics', requireAdmin, (req: Request, res: Response) => {
    void handleRootDiagnostics(req, res);
  });

  // CRITICAL route-level fallback: never fabricate 200 empty data when authoritative MongoDB fails
  app.use((err: any, req: Request, res: Response, next: any) => {
    if (
      err &&
      (err.name === 'MongooseError' ||
        err.name === 'MongoNetworkError' ||
        (typeof err.message === 'string' && err.message.includes('buffering timed out')))
    ) {
      console.error('[Server] Unhandled database connectivity error on', req.method, req.path, err?.message);
      return res.status(503).json({
        success: false,
        code: 'DATABASE_UNAVAILABLE',
        retryable: true,
        error: 'Database temporarily unavailable. Please try again shortly.',
      });
    }
    next(err);
  });

  // --- VITE MIDDLEWARE SETUP ---
  if (process.env.NODE_ENV !== 'production') {
    const { createServer: createViteServer } = await import('vite');
    const vite = await createViteServer({
      server: {
        middlewareMode: true,
        hmr: {
          server: httpServer,
        },
        watch: {
          ignored: [
            '**/.data/**',
            '**/database.json',
            '**/*.tmp*',
            '**/*.tmp.*',
            '**/data/**',
            '**/cron_execution.lock',
          ],
        },
      },
      appType: 'spa',
    });
    app.use(vite.middlewares);
  } else {
    const distPath = path.join(process.cwd(), 'dist');
    // Defense-in-depth: never serve compiled backend bundles or source maps as public static assets
    app.use((req: Request, res: Response, next) => {
      const normalizedPath = (req.path || '').toLowerCase();
      if (
        normalizedPath.endsWith('.map') ||
        normalizedPath === '/server.cjs' ||
        normalizedPath.startsWith('/server.cjs.') ||
        normalizedPath.startsWith('/dist-server/')
      ) {
        return res.status(404).end();
      }
      next();
    });
    app.use(express.static(distPath, { dotfiles: 'ignore' }));
    app.get('*', (_req: Request, res: Response) => {
      res.sendFile(path.join(distPath, 'index.html'));
    });
  }

  httpServer.listen(PORT, host, () => {
    console.log(`Server running on http://${host}:${PORT}`);
  });
}

startServer().catch((err) => {
  console.error('[Server Startup Fatal Error]:', err);
});
