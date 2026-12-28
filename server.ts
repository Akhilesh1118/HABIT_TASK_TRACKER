import 'dotenv/config';
import express, { type Request, type Response } from 'express';
import http from 'http';
import path from 'path';
import zlib from 'zlib';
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
  app.disable('x-powered-by');
  app.set('trust proxy', 1);
  const httpServer = http.createServer(app);

  // Security Headers Middleware (aligned with vercel.json baseline headers & CSP)
  app.use(securityHeadersMiddleware);

  app.use(express.json({ limit: '2mb' }));
  app.use(cookieParser());

  // Zero-dependency async gzip compression for API JSON payloads >= 1 KB (cuts /api/sync & /api/syllabus bandwidth ~75-85%)
  app.use('/api', (req: Request, res: Response, next) => {
    const acceptEncoding = String(req.headers['accept-encoding'] || '');
    if (req.method === 'HEAD' || !/\bgzip\b/i.test(acceptEncoding)) {
      return next();
    }
    const originalJson = res.json.bind(res);
    res.json = ((body: unknown) => {
      if (res.headersSent || res.getHeader('Content-Encoding')) {
        return originalJson(body);
      }
      let jsonStr: string;
      try {
        jsonStr = JSON.stringify(body);
      } catch {
        return originalJson(body);
      }
      if (!jsonStr || Buffer.byteLength(jsonStr, 'utf8') < 1024) {
        return originalJson(body);
      }
      zlib.gzip(Buffer.from(jsonStr, 'utf8'), { level: 6 }, (err, compressed) => {
        if (err || res.headersSent) {
          if (!res.headersSent) originalJson(body);
          return;
        }
        res.setHeader('Content-Type', 'application/json; charset=utf-8');
        res.setHeader('Content-Encoding', 'gzip');
        res.setHeader('Vary', 'Accept-Encoding');
        res.setHeader('Content-Length', String(compressed.length));
        res.end(compressed);
      });
      return res;
    }) as typeof res.json;
    next();
  });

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
      res.cookie('auth_token', token, getAuthCookieOptions(true, req));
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

  app.get('/favicon.ico', (_req: Request, res: Response) => {
    res.redirect(302, '/favicon.svg?v=2');
  });

  // --- VITE MIDDLEWARE SETUP ---
  if (process.env.NODE_ENV !== 'production') {
    const { createServer: createViteServer } = await import('vite');
    const disableHmr = process.env.DISABLE_HMR === 'true';
    const viteAllowedHosts = ['localhost', '127.0.0.1'];
    const addTrustedPreviewHost = (rawHost: string) => {
      const host = rawHost.trim().toLowerCase().replace(/:\d+$/, '');
      if (!host) return;
      viteAllowedHosts.push(host);
      if (/^ais-dev-/i.test(host)) {
        viteAllowedHosts.push(host.replace(/^ais-dev-/i, 'ais-pre-'));
      } else if (/^ais-pre-/i.test(host)) {
        viteAllowedHosts.push(host.replace(/^ais-pre-/i, 'ais-dev-'));
      }
    };
    if (process.env.NG_ALLOWED_HOSTS) {
      for (const entry of process.env.NG_ALLOWED_HOSTS.split(',')) {
        addTrustedPreviewHost(entry);
      }
    }
    if (process.env.APP_URL) {
      try {
        addTrustedPreviewHost(new URL(process.env.APP_URL).hostname);
      } catch {
        // Ignore invalid APP_URL
      }
    }
    const vite = await createViteServer({
      server: {
        middlewareMode: true,
        allowedHosts: Array.from(new Set(viteAllowedHosts)),
        ...(disableHmr ? { ws: false as const } : {}),
        hmr: disableHmr
          ? false
          : {
              server: httpServer,
            },
        watch: disableHmr
          ? null
          : {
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

    if (disableHmr) {
      // Vite 6 still injects <script type="module" src="/@vite/client"> in middlewareMode even when
      // hmr/ws are disabled, which tries to open wss://<host>:24678 and logs a runtime console.error.
      // Serve a WebSocket-free /@vite/client module that preserves CSS updateStyle & HMR API stubs.
      const noopViteClientModule = [
        'const sheetsMap = new Map();',
        'if (typeof document !== "undefined") {',
        '  document.querySelectorAll("style[data-vite-dev-id]").forEach((el) => {',
        '    sheetsMap.set(el.getAttribute("data-vite-dev-id"), el);',
        '  });',
        '}',
        'const cspNonce = typeof document !== "undefined" ? document.querySelector("meta[property=csp-nonce]")?.nonce : undefined;',
        'let lastInsertedStyle;',
        'export function updateStyle(id, content) {',
        '  if (typeof document === "undefined") return;',
        '  let style = sheetsMap.get(id);',
        '  if (!style) {',
        '    style = document.createElement("style");',
        '    style.setAttribute("type", "text/css");',
        '    style.setAttribute("data-vite-dev-id", id);',
        '    style.textContent = content;',
        '    if (cspNonce) style.setAttribute("nonce", cspNonce);',
        '    if (!lastInsertedStyle) {',
        '      document.head.appendChild(style);',
        '      setTimeout(() => { lastInsertedStyle = undefined; }, 0);',
        '    } else {',
        '      lastInsertedStyle.insertAdjacentElement("afterend", style);',
        '    }',
        '    lastInsertedStyle = style;',
        '  } else {',
        '    style.textContent = content;',
        '  }',
        '  sheetsMap.set(id, style);',
        '}',
        'export function removeStyle(id) {',
        '  const style = sheetsMap.get(id);',
        '  if (style) {',
        '    style.remove();',
        '    sheetsMap.delete(id);',
        '  }',
        '}',
        'export function createHotContext() {',
        '  const noop = () => {};',
        '  return {',
        '    data: {},',
        '    accept: noop,',
        '    acceptExports: noop,',
        '    dispose: noop,',
        '    prune: noop,',
        '    decline: noop,',
        '    invalidate: noop,',
        '    on: noop,',
        '    off: noop,',
        '    send: noop,',
        '  };',
        '}',
        'export function injectQuery(url, queryToInject) {',
        '  if (!url || (url[0] !== "." && url[0] !== "/")) return url;',
        '  const pathname = url.replace(/[?#].*$/, "");',
        '  const { search, hash } = new URL(url, "http://vite.dev");',
        '  return `${pathname}?${queryToInject}${search ? "&" + search.slice(1) : ""}${hash || ""}`;',
        '}',
        'export class ErrorOverlay {}',
      ].join('\n');

      app.get('/@vite/client', (_req: Request, res: Response) => {
        res.setHeader('Content-Type', 'application/javascript; charset=utf-8');
        res.setHeader('Cache-Control', 'no-store');
        res.status(200).send(noopViteClientModule);
      });
    }

    // Prevent stale browser/proxy caching of Vite dev modules and pre-bundled deps across restarts
    // (mixed ?v= hashes between react-dom_client.js and lazy-loaded components load duplicate React instances).
    app.use((req: Request, res: Response, next) => {
      const p = req.path || '';
      const isDevModuleOrHtml =
        p === '/' ||
        p === '/index.html' ||
        p.startsWith('/src/') ||
        p.startsWith('/node_modules/.vite/') ||
        p.startsWith('/@vite/') ||
        p.startsWith('/@fs/') ||
        p.startsWith('/@id/') ||
        p === '/@react-refresh';

      if (isDevModuleOrHtml) {
        const noStoreValue = 'no-store, no-cache, must-revalidate';
        const originalSetHeader = res.setHeader.bind(res);
        res.setHeader = ((name: string, value: number | string | readonly string[]) => {
          if (name.toLowerCase() === 'cache-control') {
            return originalSetHeader('Cache-Control', noStoreValue);
          }
          return originalSetHeader(name, value);
        }) as typeof res.setHeader;
        originalSetHeader('Cache-Control', noStoreValue);
        originalSetHeader('Pragma', 'no-cache');
        originalSetHeader('Expires', '0');
      }
      next();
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
    // Cache immutable hashed Vite assets aggressively while keeping HTML & service worker fresh
    app.use((req: Request, res: Response, next) => {
      const p = req.path || '';
      if (p.startsWith('/assets/')) {
        res.setHeader('Cache-Control', 'public, max-age=31536000, immutable');
      } else if (p === '/' || p === '/index.html' || p === '/sw.js') {
        res.setHeader('Cache-Control', 'no-cache');
      }
      next();
    });
    app.use(express.static(distPath, { dotfiles: 'ignore' }));
    app.get('*', (_req: Request, res: Response) => {
      res.setHeader('Cache-Control', 'no-cache');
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
