import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import http from 'node:http';
import express from 'express';
import cookieParser from 'cookie-parser';
import mongoose from 'mongoose';

import { syncRouter } from '../server/routes/syncRoutes.ts';
import { taskRouter } from '../server/routes/taskRoutes.ts';
import { habitRouter } from '../server/routes/habitRoutes.ts';
import { focusRouter } from '../server/routes/focusRoutes.ts';
import { dbService } from '../server/services/dbService.ts';
import { authService } from '../server/services/authService.ts';
import {
  DatabasePersistenceError,
  classifyMongoPersistenceError,
  ensureAuthoritativeMongoReady,
  isMongoAuthoritative,
  sanitizeMongoErrorMessage,
} from '../server/utils/mongoPersistence.ts';
import {
  TaskModel,
  HabitModel,
  HabitCompletionModel,
  TaskCompletionModel,
  FocusSessionModel,
} from '../server/models/HabitData.ts';
import { UserModel } from '../server/models/User.ts';
import { RevokedTokenModel } from '../server/models/AuthSecurity.ts';
import {
  clearPrivateApiCaches,
  isPrivateApiCacheName,
  LEGACY_PRIVATE_API_CACHE_NAMES,
} from '../src/utils/cacheCleanup.ts';
function getTodayDateKey(): string {
  const parts = new Intl.DateTimeFormat('en-CA', {
    timeZone: 'Asia/Kolkata',
    year: 'numeric',
    month: '2-digit',
    day: '2-digit',
  }).formatToParts(new Date());
  return `${parts.find((p) => p.type === 'year')?.value}-${parts.find((p) => p.type === 'month')?.value}-${parts.find((p) => p.type === 'day')?.value}`;
}

const ROOT = process.cwd();

function collectFilesRecursive(dir: string): string[] {
  if (!fs.existsSync(dir)) return [];
  const results: string[] = [];
  for (const entry of fs.readdirSync(dir, { withFileTypes: true })) {
    const full = path.join(dir, entry.name);
    if (entry.isDirectory()) {
      results.push(...collectFilesRecursive(full));
    } else {
      results.push(full);
    }
  }
  return results;
}

async function withServer(
  app: express.Express,
  fn: (baseUrl: string) => Promise<void>
): Promise<void> {
  const server = http.createServer(app);
  await new Promise<void>((resolve) => server.listen(0, '127.0.0.1', resolve));
  const address = server.address();
  const port = typeof address === 'object' && address ? address.port : 0;
  try {
    await fn(`http://127.0.0.1:${port}`);
  } finally {
    await new Promise<void>((resolve) => server.close(() => resolve()));
  }
}

function createAuthedTestApp(
  userId: string,
  email: string = `${userId}@example.com`
): express.Express {
  const app = express();
  app.use(express.json({ limit: '5mb' }));
  app.use(cookieParser());
  const prevSecret = process.env.JWT_SECRET;
  if (!prevSecret || prevSecret.length < 16) {
    process.env.JWT_SECRET = 'phase4a_test_jwt_secret_key_at_least_32_chars_long';
  }
  const authHeaderToken = authService.issueToken({
    userId,
    email,
    name: `Test ${userId}`,
    role: 'user',
    tv: 0,
  });
  app.use((req, _res, next) => {
    if (!req.headers.authorization) {
      req.headers.authorization = `Bearer ${authHeaderToken}`;
    }
    next();
  });
  app.use('/api/sync', syncRouter);
  app.use('/api/tasks', taskRouter);
  app.use('/api/habits', habitRouter);
  app.use('/api/focus', focusRouter);
  return app;
}

function createFakeReadyState(value: number): () => void {
  const originalDesc = Object.getOwnPropertyDescriptor(mongoose.connection, 'readyState');
  Object.defineProperty(mongoose.connection, 'readyState', {
    configurable: true,
    get: () => value,
  });
  return () => {
    if (originalDesc) {
      Object.defineProperty(mongoose.connection, 'readyState', originalDesc);
    } else {
      delete (mongoose.connection as any).readyState;
    }
  };
}

// ============================================================================
// BLOCKER 1 — PUBLIC SERVER BUILD OUTPUT REMOVAL & HARDENING
// ============================================================================

test('Blocker 1: package.json separates server bundle into dist-server/server.cjs', () => {
  const pkg = JSON.parse(fs.readFileSync(path.join(ROOT, 'package.json'), 'utf8'));
  assert.match(pkg.scripts['build:server'], /dist-server\/server\.cjs/);
  assert.doesNotMatch(pkg.scripts['build:server'], /--outfile=dist\/server\.cjs/);
  assert.equal(pkg.scripts.start, 'node dist-server/server.cjs');
  assert.ok(pkg.scripts.build.includes('build:client') && pkg.scripts.build.includes('build:server'));

  const gitignore = fs.readFileSync(path.join(ROOT, '.gitignore'), 'utf8');
  assert.match(gitignore, /^dist-server\/?$/m);
});

test('Blocker 1: public dist/ contains no server.cjs, server.cjs.map, or *.map files, while dist-server/server.cjs exists', () => {
  const distDir = path.join(ROOT, 'dist');
  assert.ok(fs.existsSync(distDir), 'dist/ directory must exist after build');
  assert.equal(fs.existsSync(path.join(distDir, 'server.cjs')), false, 'dist/server.cjs must not exist');
  assert.equal(fs.existsSync(path.join(distDir, 'server.cjs.map')), false, 'dist/server.cjs.map must not exist');

  const distFiles = collectFilesRecursive(distDir);
  const mapFiles = distFiles.filter((f) => f.toLowerCase().endsWith('.map'));
  assert.deepEqual(mapFiles, [], `dist/ must not contain source maps: ${mapFiles.join(', ')}`);

  const serverBundlePath = path.join(ROOT, 'dist-server', 'server.cjs');
  assert.ok(fs.existsSync(serverBundlePath), 'dist-server/server.cjs must exist after build');
  assert.ok(fs.statSync(serverBundlePath).size > 10_000, 'dist-server/server.cjs must be non-empty');
});

test('Blocker 1: server.ts production static guard blocks /server.cjs, *.map, and /dist-server/*', async () => {
  const serverSrc = fs.readFileSync(path.join(ROOT, 'server.ts'), 'utf8');
  assert.match(serverSrc, /normalizedPath\.endsWith\('\.map'\)/);
  assert.match(serverSrc, /normalizedPath === '\/server\.cjs'/);
  assert.match(serverSrc, /normalizedPath\.startsWith\('\/dist-server\/'\)/);
  assert.match(serverSrc, /express\.static\(distPath,\s*\{\s*dotfiles:\s*'ignore'\s*\}\)/);

  // Verify the exact middleware behavior against live Express HTTP requests
  const app = express();
  app.use((req, res, next) => {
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
  app.use(express.static(path.join(ROOT, 'dist'), { dotfiles: 'ignore' }));

  await withServer(app, async (baseUrl) => {
    for (const blockedPath of ['/server.cjs', '/server.cjs.map', '/assets/index.js.map', '/dist-server/server.cjs']) {
      const res = await fetch(`${baseUrl}${blockedPath}`);
      assert.equal(res.status, 404, `Expected 404 for ${blockedPath}`);
    }
    const indexRes = await fetch(`${baseUrl}/index.html`);
    assert.equal(indexRes.status, 200, 'Public frontend index.html must still be served');
  });
});

test('Blocker 1: Vercel serverless entrypoints remain intact and importable', async () => {
  const entrypoints = [
    '../api/auth.ts',
    '../api/tasks.ts',
    '../api/habits.ts',
    '../api/focus.ts',
    '../api/sync.ts',
    '../api/syllabus.ts',
    '../api/ai-coach.ts',
    '../api/health.ts',
  ];
  for (const modPath of entrypoints) {
    const mod = await import(modPath);
    assert.equal(typeof mod.default, 'function', `${modPath} must export default handler function`);
  }
});

// ============================================================================
// BLOCKER 2 — UNREFERENCED PUBLIC SCREENSHOTS REMOVAL
// ============================================================================

test('Blocker 2: public/assets/aistudio and dist/assets/aistudio are removed with zero remaining references', () => {
  assert.equal(fs.existsSync(path.join(ROOT, 'public', 'assets', 'aistudio')), false);
  assert.equal(fs.existsSync(path.join(ROOT, 'dist', 'assets', 'aistudio')), false);

  const filesToCheck = [
    path.join(ROOT, 'index.html'),
    path.join(ROOT, 'public', 'manifest.json'),
    path.join(ROOT, 'vite.config.ts'),
    ...collectFilesRecursive(path.join(ROOT, 'src')),
  ];

  for (const file of filesToCheck) {
    const content = fs.readFileSync(file, 'utf8');
    assert.equal(
      content.includes('assets/aistudio'),
      false,
      `Stale assets/aistudio reference found in ${path.relative(ROOT, file)}`
    );
  }
});

test('Blocker 2: required PWA icons and manifests remain intact in public/ and dist/', () => {
  const requiredPublicFiles = [
    'favicon.svg',
    'apple-touch-icon.png',
    'pwa-192x192.png',
    'pwa-512x512.png',
    'manifest.json',
  ];

  for (const rel of requiredPublicFiles) {
    const pubPath = path.join(ROOT, 'public', rel);
    const distPath = path.join(ROOT, 'dist', rel);
    assert.ok(fs.existsSync(pubPath) && fs.statSync(pubPath).size > 0, `public/${rel} must exist`);
    assert.ok(fs.existsSync(distPath) && fs.statSync(distPath).size > 0, `dist/${rel} must exist`);
  }

  const manifest = JSON.parse(fs.readFileSync(path.join(ROOT, 'public', 'manifest.json'), 'utf8'));
  const iconSrcs = manifest.icons.map((i: any) => i.src);
  assert.ok(iconSrcs.includes('/pwa-192x192.png'));
  assert.ok(iconSrcs.includes('/pwa-512x512.png'));
});

// ============================================================================
// BLOCKER 3 — PREVENT PRIVATE API SYNC CACHING & CLEAR LEGACY CACHES
// ============================================================================

test('Blocker 3: vite.config.ts, generated dist/sw.js, and public/sw.js never cache /api/sync and enforce NetworkOnly for private APIs', () => {
  const viteConfig = fs.readFileSync(path.join(ROOT, 'vite.config.ts'), 'utf8');
  assert.equal(viteConfig.includes('api-sync-cache'), false, 'vite.config.ts must not configure api-sync-cache');
  assert.match(viteConfig, /cleanupOutdatedCaches:\s*true/);
  assert.match(viteConfig, /handler:\s*'NetworkOnly'/);

  const builtSwPath = path.join(ROOT, 'dist', 'sw.js');
  assert.ok(fs.existsSync(builtSwPath), 'dist/sw.js must be generated by vite-plugin-pwa');
  const builtSw = fs.readFileSync(builtSwPath, 'utf8');
  assert.equal(builtSw.includes('api-sync-cache'), false, 'Generated dist/sw.js must NOT contain api-sync-cache');
  assert.match(builtSw, /NetworkOnly/, 'Generated dist/sw.js must register NetworkOnly for private API routes');
  assert.match(builtSw, /api-announcements-cache/, 'Public announcements cache should remain intact');

  const publicSw = fs.readFileSync(path.join(ROOT, 'public', 'sw.js'), 'utf8');
  assert.match(publicSw, /api-sync-cache/, 'public/sw.js must explicitly target legacy api-sync-cache for deletion');
  assert.match(publicSw, /NetworkOnly/, 'public/sw.js must register NetworkOnly for private API routes');
});

test('Blocker 3: clearPrivateApiCaches removes legacy api-sync caches while preserving static/public caches', async () => {
  const existing = new Set<string>([
    'api-sync-cache',
    'api-sync-legacy-v1',
    'google-fonts-cache',
    'images-cache',
    'api-announcements-cache',
  ]);
  const deleted: string[] = [];

  const mockCacheStorage: Pick<CacheStorage, 'keys' | 'delete'> = {
    async keys() {
      return Array.from(existing);
    },
    async delete(name: string) {
      deleted.push(name);
      return existing.delete(name);
    },
  };

  assert.ok(LEGACY_PRIVATE_API_CACHE_NAMES.includes('api-sync-cache'));
  assert.equal(isPrivateApiCacheName('api-sync-cache'), true);
  assert.equal(isPrivateApiCacheName('google-fonts-cache'), false);
  assert.equal(isPrivateApiCacheName('api-announcements-cache'), false);

  const removed = await clearPrivateApiCaches(mockCacheStorage);
  assert.deepEqual(removed.sort(), ['api-sync-cache', 'api-sync-legacy-v1']);
  assert.equal(existing.has('api-sync-cache'), false);
  assert.equal(existing.has('api-sync-legacy-v1'), false);
  assert.equal(existing.has('google-fonts-cache'), true);
  assert.equal(existing.has('images-cache'), true);
  assert.equal(existing.has('api-announcements-cache'), true);
});

test('Blocker 3: logout and shared-browser user switching clear User A data and legacy api-sync-cache', async () => {
  const store = new Map<string, string>();
  const cacheNames = new Set<string>(['api-sync-cache', 'images-cache']);
  const dispatchedEvents: string[] = [];

  const prevWindow = (globalThis as any).window;
  const prevLocalStorage = (globalThis as any).localStorage;
  const prevCaches = (globalThis as any).caches;
  const prevNavigator = (globalThis as any).navigator;

  const mockLocalStorage = {
    getItem: (k: string) => (store.has(k) ? store.get(k)! : null),
    setItem: (k: string, v: string) => {
      store.set(k, String(v));
    },
    removeItem: (k: string) => {
      store.delete(k);
    },
    clear: () => store.clear(),
  };

  const mockCaches = {
    keys: async () => Array.from(cacheNames),
    delete: async (k: string) => cacheNames.delete(k),
  };

  const listeners = new Map<string, Set<(e: any) => void>>();
  const mockWindow = {
    localStorage: mockLocalStorage,
    caches: mockCaches,
    addEventListener: (type: string, fn: (e: any) => void) => {
      if (!listeners.has(type)) listeners.set(type, new Set());
      listeners.get(type)!.add(fn);
    },
    removeEventListener: (type: string, fn: (e: any) => void) => {
      listeners.get(type)?.delete(fn);
    },
    dispatchEvent: (ev: any) => {
      dispatchedEvents.push(ev?.type || 'unknown');
      listeners.get(ev?.type)?.forEach((fn) => fn(ev));
      return true;
    },
  };

  (globalThis as any).window = mockWindow;
  (globalThis as any).localStorage = mockLocalStorage;
  (globalThis as any).caches = mockCaches;
  Object.defineProperty(globalThis, 'navigator', {
    configurable: true,
    value: { onLine: false },
  });

  try {
    const { storageService } = await import('../src/services/storageService.ts');

    // User A creates private offline task
    storageService.setCurrentUser({ id: 'user-a', name: 'Alice', email: 'alice@example.com' });
    storageService.saveTask({
      id: 'task-alice-secret',
      userId: 'user-a',
      title: 'Alice Private Plan',
      category: 'Study',
      priority: 'high',
      completed: false,
      date: '2026-11-29',
      createdAt: new Date().toISOString(),
    } as any);
    assert.equal(storageService.getTasks().length, 1);

    // Logout / switch user clears User A's localStorage AND legacy api-sync-cache
    storageService.clearUserData();
    await new Promise((r) => setTimeout(r, 20));

    assert.equal(cacheNames.has('api-sync-cache'), false, 'api-sync-cache must be deleted on clearUserData');
    assert.equal(cacheNames.has('images-cache'), true, 'Static images-cache must remain');
    assert.equal(store.get('habits_app_tasks'), undefined);
    assert.equal(store.get('habits_app_user'), undefined);

    // User B logs in on the same browser — must see ZERO of User A's tasks
    storageService.setCurrentUser({ id: 'user-b', name: 'Bob', email: 'bob@example.com' });
    assert.deepEqual(storageService.getTasks(), []);
    assert.ok(dispatchedEvents.includes('habits:user_changed'));
  } finally {
    (globalThis as any).window = prevWindow;
    (globalThis as any).localStorage = prevLocalStorage;
    (globalThis as any).caches = prevCaches;
    if (prevNavigator !== undefined) {
      Object.defineProperty(globalThis, 'navigator', { configurable: true, value: prevNavigator });
    }
  }
});

// ============================================================================
// BLOCKER 4 — NEVER REPORT FAILED MONGODB WRITES AS SUCCESS
// ============================================================================

test('Blocker 4: sanitizeMongoErrorMessage strips credentials and URIs', () => {
  const sanitized = sanitizeMongoErrorMessage(
    new Error('connect failed for mongodb+srv://admin:SuperSecretPass123@cluster0.example.mongodb.net/tracker')
  );
  assert.equal(sanitized.includes('SuperSecretPass123'), false);
  assert.equal(sanitized.includes('mongodb+srv://'), false);
  assert.match(sanitized, /\[REDACTED_URI\]/);
});

test('Blocker 4: MongoDB connection loss returns HTTP 503 retryable error (never 200 success) across sync, tasks, habits, and focus', async () => {
  const prevVercel = process.env.VERCEL;
  const prevMongoUri = process.env.MONGODB_URI;
  const prevMongoAlt = process.env.MONGO_URI;
  const restoreReadyState = createFakeReadyState(0);
  const origVerifySessionState = authService.verifySessionStateWithStatus.bind(authService);

  // Use VERCEL=1 with no connection so ensureAuthoritativeMongoReady fails closed immediately
  process.env.VERCEL = '1';
  delete process.env.MONGODB_URI;
  delete process.env.MONGO_URI;

  const userId = 'phase4a_unavail_user';
  const app = createAuthedTestApp(userId);

  try {
    // Simulate a warm auth session cache hit so requests reach the route-level MongoDB persistence guards
    (authService as any).verifySessionStateWithStatus = async () => ({ active: true });
    assert.equal(isMongoAuthoritative(), true);

    const today = getTodayDateKey();
    await withServer(app, async (baseUrl) => {
      const checks: Array<{ method: string; url: string; body?: any }> = [
        { method: 'GET', url: '/api/sync' },
        { method: 'POST', url: '/api/sync', body: { tasks: [{ id: 't1', title: 'Offline Task', category: 'Study', date: today }] } },
        { method: 'GET', url: '/api/tasks' },
        { method: 'POST', url: '/api/tasks', body: { id: 't2', title: 'Task 2', category: 'Study', date: today } },
        { method: 'PUT', url: '/api/tasks/t2', body: { title: 'Updated' } },
        { method: 'PATCH', url: '/api/tasks/t2/complete', body: { date: today, completed: true } },
        { method: 'DELETE', url: '/api/tasks/t2' },
        { method: 'GET', url: '/api/habits' },
        { method: 'POST', url: '/api/habits', body: { id: 'h1', name: 'Read 20m', category: 'Study' } },
        { method: 'POST', url: '/api/habits/h1/toggle', body: { date: today } },
        { method: 'GET', url: '/api/focus' },
        { method: 'POST', url: '/api/focus', body: { id: 'f1', actualSecondsSpent: 1500, date: today } },
      ];

      for (const check of checks) {
        const res = await fetch(`${baseUrl}${check.url}`, {
          method: check.method,
          headers: check.body ? { 'Content-Type': 'application/json' } : undefined,
          body: check.body ? JSON.stringify(check.body) : undefined,
        });
        const data: any = await res.json();
        assert.equal(res.status, 503, `${check.method} ${check.url} must return HTTP 503, got ${res.status}`);
        assert.equal(data.success, false, `${check.method} ${check.url} must return success: false`);
        assert.equal(data.code, 'DATABASE_UNAVAILABLE', `${check.method} ${check.url} code mismatch`);
        assert.equal(data.retryable, true, `${check.method} ${check.url} must be retryable: true`);
        assert.equal(typeof data.error, 'string');
      }

      // Verify dbService was NOT silently mutated with failed writes
      assert.equal(dbService.getTasks(userId).length, 0);
      assert.equal(dbService.getHabits(userId).length, 0);
    });
  } finally {
    (authService as any).verifySessionStateWithStatus = origVerifySessionState;
    restoreReadyState();
    if (prevVercel === undefined) delete process.env.VERCEL;
    else process.env.VERCEL = prevVercel;
    if (prevMongoUri === undefined) delete process.env.MONGODB_URI;
    else process.env.MONGODB_URI = prevMongoUri;
    if (prevMongoAlt === undefined) delete process.env.MONGO_URI;
    else process.env.MONGO_URI = prevMongoAlt;
  }
});

test('Blocker 4: MongoDB write failure & timeout return HTTP 503 with structured codes and do not fake success', async () => {
  const prevMongoUri = process.env.MONGODB_URI;
  const restoreReadyState = createFakeReadyState(1);
  process.env.MONGODB_URI = 'mongodb+srv://user:secretpass@cluster.example.net/testdb';

  const origTaskBulkWrite = TaskModel.bulkWrite;
  const origTaskFind = TaskModel.find;
  const origTaskFindOneAndUpdate = TaskModel.findOneAndUpdate;
  const origHabitFindOneAndUpdate = HabitModel.findOneAndUpdate;
  const origHabitCompFind = HabitCompletionModel.find;
  const origHabitCompFindOne = HabitCompletionModel.findOne;
  const origHabitCompFindOneAndUpdate = HabitCompletionModel.findOneAndUpdate;
  const origTaskCompFind = TaskCompletionModel.find;
  const origFocusFindOneAndUpdate = FocusSessionModel.findOneAndUpdate;
  const origUserUpdateOne = UserModel.updateOne;
  const origUserFindOne = UserModel.findOne;
  const origRevokedFindOne = RevokedTokenModel.findOne;
  const origVerifySessionState = authService.verifySessionStateWithStatus.bind(authService);

  const userId = 'phase4a_writefail_user';
  const app = createAuthedTestApp(userId);
  const today = getTodayDateKey();

  try {
    // Allow auth verification and read pre-checks cleanly so every request hits the write op
    (authService as any).verifySessionStateWithStatus = async () => ({ active: true });
    (RevokedTokenModel as any).findOne = () => ({
      select: () => ({ lean: async () => null }),
    });
    (UserModel as any).findOne = () => ({
      select: () => ({
        lean: async () => ({
          id: userId,
          email: `${userId}@example.com`,
          tokenVersion: 0,
          isDeactivated: false,
          role: 'user',
        }),
      }),
    });
    const emptyQueryChain = () => ({
      select: () => ({ lean: async () => [] }),
      lean: async () => [],
    });
    (TaskModel as any).find = emptyQueryChain;
    (HabitCompletionModel as any).find = emptyQueryChain;
    (HabitCompletionModel as any).findOne = () => ({
      select: () => ({ lean: async () => null }),
      lean: async () => null,
    });
    (TaskCompletionModel as any).find = emptyQueryChain;

    // 1. Write failure on sync, tasks, habits, habit toggle, focus
    (TaskModel as any).bulkWrite = async () => {
      throw new Error('WriteConcernError: NotWritablePrimary');
    };
    (TaskModel as any).findOneAndUpdate = async () => {
      throw new Error('WriteError: primary stepped down');
    };
    (HabitModel as any).findOneAndUpdate = async () => {
      throw new Error('WriteError: storage quota exceeded');
    };
    (HabitCompletionModel as any).findOneAndUpdate = async () => {
      throw new Error('WriteError: replication failure');
    };
    (FocusSessionModel as any).findOneAndUpdate = async () => {
      throw new Error('WriteError: disk full');
    };
    (UserModel as any).updateOne = async () => ({ acknowledged: true });

    await withServer(app, async (baseUrl) => {
      // POST /api/sync write failure -> 503 DATABASE_WRITE_FAILED
      const syncRes = await fetch(`${baseUrl}/api/sync`, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          tasks: [{ id: 'task-wf-1', title: 'Should Not Claim Success', category: 'Study', date: today }],
        }),
      });
      const syncBody: any = await syncRes.json();
      assert.equal(syncRes.status, 503);
      assert.equal(syncBody.success, false);
      assert.equal(syncBody.code, 'DATABASE_WRITE_FAILED');
      assert.equal(syncBody.retryable, true);
      assert.equal(dbService.getTasks(userId).length, 0, 'dbService must not be falsely mutated on Mongo write failure');

      // POST /api/tasks write failure -> 503 DATABASE_WRITE_FAILED
      const taskRes = await fetch(`${baseUrl}/api/tasks`, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ id: 'task-wf-2', title: 'Task Write Fail', category: 'Study', date: today }),
      });
      const taskBody: any = await taskRes.json();
      assert.equal(taskRes.status, 503);
      assert.equal(taskBody.success, false);
      assert.equal(taskBody.code, 'DATABASE_WRITE_FAILED');
      assert.equal(taskBody.retryable, true);

      // POST /api/habits write failure -> 503 DATABASE_WRITE_FAILED
      const habitRes = await fetch(`${baseUrl}/api/habits`, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ id: 'habit-wf-1', name: 'Habit Write Fail', category: 'Study' }),
      });
      const habitBody: any = await habitRes.json();
      assert.equal(habitRes.status, 503);
      assert.equal(habitBody.success, false);
      assert.equal(habitBody.code, 'DATABASE_WRITE_FAILED');

      // POST /api/habits/:id/toggle write failure -> 503 DATABASE_WRITE_FAILED
      const toggleRes = await fetch(`${baseUrl}/api/habits/habit-wf-1/toggle`, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ date: today }),
      });
      const toggleBody: any = await toggleRes.json();
      assert.equal(toggleRes.status, 503);
      assert.equal(toggleBody.success, false);
      assert.equal(toggleBody.code, 'DATABASE_WRITE_FAILED');

      // POST /api/focus write failure -> 503 DATABASE_WRITE_FAILED
      const focusRes = await fetch(`${baseUrl}/api/focus`, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ id: 'focus-wf-1', actualSecondsSpent: 1800, date: today }),
      });
      const focusBody: any = await focusRes.json();
      assert.equal(focusRes.status, 503);
      assert.equal(focusBody.success, false);
      assert.equal(focusBody.code, 'DATABASE_WRITE_FAILED');

      // 2. MongoDB timeout classification -> 503 DATABASE_TIMEOUT
      (TaskModel as any).findOneAndUpdate = async () => {
        const timeoutErr: any = new Error('operation timed out after 15000ms (mongodb+srv://u:secretpass@h/db)');
        timeoutErr.name = 'MongoNetworkTimeoutError';
        throw timeoutErr;
      };
      const timeoutRes = await fetch(`${baseUrl}/api/tasks`, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ id: 'task-to-1', title: 'Task Timeout', category: 'Study', date: today }),
      });
      const timeoutBody: any = await timeoutRes.json();
      assert.equal(timeoutRes.status, 503);
      assert.equal(timeoutBody.success, false);
      assert.equal(timeoutBody.code, 'DATABASE_TIMEOUT');
      assert.equal(timeoutBody.retryable, true);
      assert.equal(JSON.stringify(timeoutBody).includes('secretpass'), false);
    });
  } finally {
    (authService as any).verifySessionStateWithStatus = origVerifySessionState;
    TaskModel.bulkWrite = origTaskBulkWrite;
    TaskModel.find = origTaskFind;
    TaskModel.findOneAndUpdate = origTaskFindOneAndUpdate;
    HabitModel.findOneAndUpdate = origHabitFindOneAndUpdate;
    HabitCompletionModel.find = origHabitCompFind;
    HabitCompletionModel.findOne = origHabitCompFindOne;
    HabitCompletionModel.findOneAndUpdate = origHabitCompFindOneAndUpdate;
    TaskCompletionModel.find = origTaskCompFind;
    FocusSessionModel.findOneAndUpdate = origFocusFindOneAndUpdate;
    UserModel.updateOne = origUserUpdateOne;
    UserModel.findOne = origUserFindOne;
    RevokedTokenModel.findOne = origRevokedFindOne;
    restoreReadyState();
    if (prevMongoUri === undefined) delete process.env.MONGODB_URI;
    else process.env.MONGODB_URI = prevMongoUri;
  }
});

test('Blocker 4: frontend offlineSyncService preserves pending edits on 503 and succeeds cleanly on retry', async () => {
  const store = new Map<string, string>();
  const listeners = new Map<string, Set<(e: any) => void>>();

  const prevWindow = (globalThis as any).window;
  const prevLocalStorage = (globalThis as any).localStorage;
  const prevFetch = globalThis.fetch;
  const prevNavigator = (globalThis as any).navigator;

  const mockLocalStorage = {
    getItem: (k: string) => (store.has(k) ? store.get(k)! : null),
    setItem: (k: string, v: string) => store.set(k, String(v)),
    removeItem: (k: string) => store.delete(k),
    clear: () => store.clear(),
  };

  const mockWindow = {
    localStorage: mockLocalStorage,
    addEventListener: (type: string, fn: (e: any) => void) => {
      if (!listeners.has(type)) listeners.set(type, new Set());
      listeners.get(type)!.add(fn);
    },
    removeEventListener: (type: string, fn: (e: any) => void) => {
      listeners.get(type)?.delete(fn);
    },
    dispatchEvent: (ev: any) => {
      listeners.get(ev?.type)?.forEach((fn) => fn(ev));
      return true;
    },
  };

  (globalThis as any).window = mockWindow;
  (globalThis as any).localStorage = mockLocalStorage;
  Object.defineProperty(globalThis, 'navigator', {
    configurable: true,
    value: { onLine: true },
  });

  let syncPostCalls = 0;
  let syncGetCalls = 0;
  let failPostWith503 = true;

  globalThis.fetch = (async (input: any, init?: any) => {
    const url = typeof input === 'string' ? input : input?.url || '';
    const method = (init?.method || 'GET').toUpperCase();

    if (url.includes('/api/sync') && method === 'POST') {
      syncPostCalls += 1;
      if (failPostWith503) {
        return new Response(
          JSON.stringify({
            success: false,
            code: 'DATABASE_UNAVAILABLE',
            retryable: true,
            error: 'Database temporarily unavailable',
          }),
          { status: 503, headers: { 'Content-Type': 'application/json' } }
        );
      }
      return new Response(JSON.stringify({ success: true }), {
        status: 200,
        headers: { 'Content-Type': 'application/json' },
      });
    }

    if (url.includes('/api/sync') && method === 'GET') {
      syncGetCalls += 1;
      const tasks = JSON.parse(store.get('habits_app_tasks') || '[]');
      return new Response(
        JSON.stringify({
          success: true,
          data: {
            tasks,
            habits: [],
            habitCompletions: [],
            taskCompletions: [],
            focusSessions: [],
            dailyPriorities: {},
            dailyNotes: {},
            categories: [],
            mockTests: [],
            revisionSchedules: [],
            revisionSubjects: [],
            dailyStudyTargets: {},
          },
        }),
        { status: 200, headers: { 'Content-Type': 'application/json' } }
      );
    }

    // Syllabus sync call triggered asynchronously after loadFromServer
    return new Response(JSON.stringify({ success: true, plans: [] }), {
      status: 200,
      headers: { 'Content-Type': 'application/json' },
    });
  }) as any;

  try {
    const { storageService } = await import('../src/services/storageService.ts');
    const { offlineSyncService } = await import('../src/services/offlineSyncService.ts');
    offlineSyncService.init();

    storageService.setCurrentUser({ id: 'retry-user', name: 'Retry User', email: 'retry@example.com' });
    storageService.saveTask({
      id: 'unsaved-local-task',
      userId: 'retry-user',
      title: 'Critical Local Edit',
      category: 'Study',
      priority: 'high',
      completed: false,
      date: '2026-11-29',
      createdAt: new Date().toISOString(),
    } as any);

    // Attempt 1: MongoDB returns 503 -> must preserve pending changes and NOT pull stale server data
    const firstResult = await offlineSyncService.triggerSync();
    assert.equal(firstResult, false, 'triggerSync must return false when /api/sync returns 503');
    assert.equal(syncPostCalls, 1);
    assert.equal(syncGetCalls, 0, 'Must NOT call GET /api/sync when POST failed, to avoid overwriting unsaved local edits');
    assert.equal(offlineSyncService.hasPendingChanges(), true, 'Pending changes must stay preserved after 503');
    assert.equal(offlineSyncService.getStatus().state, 'error');
    assert.equal(storageService.getTasks()[0]?.title, 'Critical Local Edit');

    // Attempt 2: MongoDB recovers -> retry succeeds and clears pending changes
    failPostWith503 = false;
    const secondResult = await offlineSyncService.triggerSync();
    assert.equal(secondResult, true, 'triggerSync must succeed once MongoDB recovers');
    assert.equal(syncPostCalls, 2);
    assert.equal(syncGetCalls, 1);
    assert.equal(offlineSyncService.hasPendingChanges(), false, 'Pending changes must clear after confirmed sync');
    assert.equal(offlineSyncService.getStatus().state, 'synced');
    assert.equal(storageService.getTasks()[0]?.title, 'Critical Local Edit');

    // Clean up any 3.5s toast timer by clearing user data
    storageService.clearUserData();
  } finally {
    globalThis.fetch = prevFetch;
    (globalThis as any).window = prevWindow;
    (globalThis as any).localStorage = prevLocalStorage;
    if (prevNavigator !== undefined) {
      Object.defineProperty(globalThis, 'navigator', { configurable: true, value: prevNavigator });
    }
  }
});

test('Blocker 4: local non-Vercel dev fallback still works when MONGODB_URI is unset, with strict cross-user isolation', async () => {
  const prevVercel = process.env.VERCEL;
  const prevMongoUri = process.env.MONGODB_URI;
  const prevMongoAlt = process.env.MONGO_URI;
  const restoreReadyState = createFakeReadyState(0);

  delete process.env.VERCEL;
  delete process.env.MONGODB_URI;
  delete process.env.MONGO_URI;

  const userA = 'phase4a_local_user_a';
  const userB = 'phase4a_local_user_b';
  const appA = createAuthedTestApp(userA);
  const appB = createAuthedTestApp(userB);

  try {
    assert.equal(isMongoAuthoritative(), false);
    assert.equal(await ensureAuthoritativeMongoReady('test-local'), false);

    const today = getTodayDateKey();
    // User A creates a task in local dev fallback mode
    await withServer(appA, async (baseUrlA) => {
      const createRes = await fetch(`${baseUrlA}/api/tasks`, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ id: 'local-task-a', title: 'User A Local Task', category: 'Study', date: today }),
      });
      assert.equal(createRes.status, 201);

      const syncRes = await fetch(`${baseUrlA}/api/sync`, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          tasks: [{ id: 'local-task-a', title: 'User A Local Task', category: 'Study', date: today }],
        }),
      });
      assert.equal(syncRes.status, 200);
      const syncJson: any = await syncRes.json();
      assert.equal(syncJson.success, true);
    });

    // User B must see zero of User A's tasks in both /api/tasks and /api/sync
    await withServer(appB, async (baseUrlB) => {
      const tasksRes = await fetch(`${baseUrlB}/api/tasks`);
      const tasksBody: any = await tasksRes.json();
      assert.equal(tasksRes.status, 200);
      assert.equal(tasksBody.tasks.some((t: any) => t.id === 'local-task-a'), false);

      const syncRes = await fetch(`${baseUrlB}/api/sync`);
      const syncBody: any = await syncRes.json();
      assert.equal(syncRes.status, 200);
      const syncTasks = syncBody.tasks || syncBody.data?.tasks || [];
      assert.equal(syncTasks.some((t: any) => t.id === 'local-task-a'), false);
    });
    // Clean up User A's test task via DELETE endpoint
    await withServer(appA, async (baseUrlA) => {
      const delRes = await fetch(`${baseUrlA}/api/tasks/local-task-a`, { method: 'DELETE' });
      assert.equal(delRes.status, 200);
    });
  } finally {
    restoreReadyState();
    if (prevVercel === undefined) delete process.env.VERCEL;
    else process.env.VERCEL = prevVercel;
    if (prevMongoUri === undefined) delete process.env.MONGODB_URI;
    else process.env.MONGODB_URI = prevMongoUri;
    if (prevMongoAlt === undefined) delete process.env.MONGO_URI;
    else process.env.MONGO_URI = prevMongoAlt;
  }
});

test('Blocker 4: classifyMongoPersistenceError returns structured DatabasePersistenceError for timeouts, disconnects, and writes', () => {
  const errTimeout = classifyMongoPersistenceError(
    Object.assign(new Error('Request timed out'), { name: 'MongoNetworkTimeoutError' }),
    'unit'
  );
  assert.ok(errTimeout instanceof DatabasePersistenceError);
  assert.equal(errTimeout.statusCode, 503);
  assert.equal(errTimeout.code, 'DATABASE_TIMEOUT');
  assert.equal(errTimeout.retryable, true);

  const errDisconnect = classifyMongoPersistenceError(
    Object.assign(new Error('Topology was destroyed'), { name: 'MongoNotConnectedError' }),
    'unit'
  );
  assert.equal(errDisconnect.code, 'DATABASE_UNAVAILABLE');

  const errWrite = classifyMongoPersistenceError(new Error('E11000 duplicate key'), 'unit');
  assert.equal(errWrite.code, 'DATABASE_WRITE_FAILED');
});
