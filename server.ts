import 'dotenv/config';
import express, { type Request, type Response } from 'express';
import http from 'http';
import path from 'path';
import cookieParser from 'cookie-parser';
import { createServer as createViteServer } from 'vite';
import { dbService } from './server/services/dbService.ts';
import { aiCoachService } from './server/services/aiCoachService.ts';
import { connectToDatabase } from './server/services/mongoService.ts';
import { authService } from './server/services/authService.ts';
import { authRouter } from './server/routes/authRoutes.ts';
import { taskRouter } from './server/routes/taskRoutes.ts';
import { habitRouter } from './server/routes/habitRoutes.ts';
import { syncRouter } from './server/routes/syncRoutes.ts';
import { focusRouter } from './server/routes/focusRoutes.ts';
import { adminRouter } from './server/routes/adminRoutes.ts';
import { syllabusRouter } from './server/routes/syllabusRoutes.ts';
import { requireAdmin, requireAuth, getAuthCookieOptions } from './server/middleware/authMiddleware.ts';
import { getCurrentIST } from './src/utils/timeUtils.ts';
import diagnosticsHandler from './api/diagnostics.ts';
import dbDiagnosticsHandler from './api/diagnostics/db.ts';
import authDiagnosticsHandler from './api/diagnostics/auth.ts';
import syncDiagnosticsHandler from './api/diagnostics/sync.ts';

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

  // Security Headers Middleware (Point 7: API security & hardening)
  app.use((_req, res, next) => {
    res.setHeader('X-Content-Type-Options', 'nosniff');
    res.setHeader('X-Frame-Options', 'SAMEORIGIN');
    res.setHeader('X-XSS-Protection', '1; mode=block');
    res.setHeader('Referrer-Policy', 'strict-origin-when-cross-origin');
    next();
  });

  app.use(express.json({ limit: '2mb' }));
  app.use(cookieParser());

  // Mount Routers
  app.use('/api/auth', authRouter);
  app.use('/api/tasks', taskRouter);
  app.use('/api/habits', habitRouter);
  app.use('/api/sync', syncRouter);
  app.use('/api/focus', focusRouter);
  app.use('/api/admin', adminRouter);
  app.use('/api/syllabus', syllabusRouter);

  // Public Announcements (for student view & persistent dashboard banner)
  app.get('/api/announcements/active', (_req: Request, res: Response) => {
    try {
      const announcements = dbService.getAnnouncements(true);
      res.json({ success: true, announcements });
    } catch {
      res.json({ success: true, announcements: [] });
    }
  });

  // Public Platform Flow & Module Status
  app.get('/api/system/public-flow', (_req: Request, res: Response) => {
    try {
      const flow = dbService.getSystemFlowSettings();
      res.json({
        success: true,
        featureToggles: flow.featureToggles,
        maintenanceNotice: flow.maintenanceNotice,
        defaultStudyTargetHours: flow.defaultStudyTargetHours,
        activeAcademicCycle: flow.activeAcademicCycle,
      });
    } catch {
      res.json({
        success: true,
        featureToggles: {
          focusMode: true,
          spacedRevision: true,
          mockTests: true,
          aiCoach: true,
          streakProtection: true,
          quickNotes: true,
          publicRegistration: true,
          maintenanceMode: false,
        },
      });
    }
  });

  // Self-elevate to admin: allows user in demo/workspace to activate Master Admin role
  app.post('/api/auth/elevate-admin', requireAuth, (req: Request, res: Response) => {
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

  // Public Suggestions API (students can submit ideas, view planned features, and upvote)
  app.get('/api/suggestions', (_req: Request, res: Response) => {
    try {
      const suggestions = dbService.getStudentSuggestions();
      res.json({ success: true, suggestions });
    } catch {
      res.json({ success: true, suggestions: [] });
    }
  });

  app.post('/api/suggestions', (req: Request, res: Response) => {
    try {
      const { title, description, category = 'feature_request', userName, userEmail } = req.body || {};
      if (
        typeof title !== 'string' ||
        !title.trim() ||
        typeof description !== 'string' ||
        !description.trim()
      ) {
        return res.status(400).json({ success: false, error: 'Title and description are required' });
      }
      const allowedCategories = new Set(['feature_request', 'bug_report', 'improvement', 'other']);
      const safeCategory =
        typeof category === 'string' && allowedCategories.has(category) ? category : 'feature_request';
      const created = dbService.addStudentSuggestion({
        title: title.trim().slice(0, 160),
        description: description.trim().slice(0, 2000),
        category: safeCategory as any,
        userName: typeof userName === 'string' && userName.trim() ? userName.trim().slice(0, 80) : 'Student',
        userEmail: typeof userEmail === 'string' && userEmail.trim() ? userEmail.trim().slice(0, 160) : undefined,
      });
      res.status(201).json({ success: true, suggestion: created });
    } catch (err: any) {
      res.status(500).json({ success: false, error: err?.message || 'Failed to submit suggestion' });
    }
  });

  app.post('/api/suggestions/:id/upvote', (req: Request, res: Response) => {
    try {
      const { id } = req.params;
      const ok = dbService.upvoteStudentSuggestion(id);
      if (!ok) {
        return res.status(404).json({ success: false, error: 'Suggestion not found' });
      }
      res.json({ success: true, message: 'Upvoted successfully' });
    } catch (err: any) {
      res.status(500).json({ success: false, error: err?.message || 'Failed to upvote' });
    }
  });

  // In-memory sliding window rate limiter for the AI Coach endpoint (max 12 requests per minute per IP)
  const aiCoachRateLimitMap = new Map<string, number[]>();
  function checkAICoachRateLimit(ip: string, maxRequests = 12, windowMs = 60000): boolean {
    const now = Date.now();
    // Periodically prune stale IP entries so map size stays bounded
    if (aiCoachRateLimitMap.size > 500) {
      for (const [key, times] of aiCoachRateLimitMap.entries()) {
        if (!times.some((t) => now - t < windowMs)) {
          aiCoachRateLimitMap.delete(key);
        }
      }
    }
    const timestamps = aiCoachRateLimitMap.get(ip) || [];
    const valid = timestamps.filter((t) => now - t < windowMs);
    if (valid.length >= maxRequests) {
      aiCoachRateLimitMap.set(ip, valid);
      return false;
    }
    valid.push(now);
    aiCoachRateLimitMap.set(ip, valid);
    return true;
  }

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
    syncDiagnosticsHandler(req, res);
  });

  app.all('/api/diagnostics/auth', requireAdmin, (req: Request, res: Response) => {
    authDiagnosticsHandler(req, res);
  });

  app.all('/api/diagnostics/db', requireAdmin, (req: Request, res: Response) => {
    dbDiagnosticsHandler(req, res);
  });

  app.all('/api/diagnostics', requireAdmin, (req: Request, res: Response) => {
    diagnosticsHandler(req, res);
  });

  // AI Productivity Coach (Protected)
  app.post('/api/ai-coach', requireAuth, async (req: Request, res: Response) => {
    const clientIp = (req.headers['x-forwarded-for'] as string)?.split(',')[0]?.trim() || req.socket.remoteAddress || 'unknown';
    if (!checkAICoachRateLimit(clientIp)) {
      res.status(429).json({
        success: false,
        error: 'Too Many Requests: Rate limit exceeded. Please wait a moment before generating another analysis.',
      });
      return;
    }

    try {
      let body = req.body;
      if (typeof body === 'string') {
        try {
          body = JSON.parse(body);
        } catch {
          // fallback
        }
      }

      const inputData = body?.inputData;
      if (!inputData || typeof inputData !== 'object') {
        res.status(400).json({
          success: false,
          error: 'Missing or invalid inputData: structured application tracking data is required.',
        });
        return;
      }

      const userId = (req as any).user?.userId;
      const analysis = await aiCoachService.analyzeWeeklyProductivity(inputData, userId);
      res.json({
        success: true,
        analysis,
      });
    } catch (err: any) {
      console.error('[AI Coach Endpoint Error]', err);
      res.status(500).json({
        success: false,
        error: err?.message || 'Failed to generate AI Coach analysis',
      });
    }
  });

  // CRITICAL route-level fallback: handle database queries failing gracefully when MongoDB is offline
  app.use((err: any, req: Request, res: Response, next: any) => {
    if (
      err &&
      (err.name === 'MongooseError' ||
        err.name === 'MongoNetworkError' ||
        (typeof err.message === 'string' && err.message.includes('buffering timed out')))
    ) {
      console.warn('[AI Studio] Database offline — returning fallback response');
      if (req.method === 'GET') {
        return res.json(req.path.endsWith('s') || req.path.endsWith('s/') ? [] : {});
      }
      return res.status(503).json({ error: 'Service temporarily unavailable (database offline)' });
    }
    next(err);
  });

  // --- VITE MIDDLEWARE SETUP ---
  if (process.env.NODE_ENV !== 'production') {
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
    app.use(express.static(distPath));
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
