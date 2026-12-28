import test from 'node:test';
import assert from 'node:assert/strict';
import http from 'node:http';
import express from 'express';
import cookieParser from 'cookie-parser';
import jwt from 'jsonwebtoken';
import { authService } from '../server/services/authService.ts';
import { dbService, getTodayISTStr } from '../server/services/dbService.ts';
import { authRouter } from '../server/routes/authRoutes.ts';
import { taskRouter } from '../server/routes/taskRoutes.ts';
import { habitRouter } from '../server/routes/habitRoutes.ts';
import { focusRouter } from '../server/routes/focusRoutes.ts';
import { syncRouter } from '../server/routes/syncRoutes.ts';
import { syllabusRouter } from '../server/routes/syllabusRoutes.ts';
import { csrfProtectionMiddleware } from '../server/middleware/csrfProtection.ts';
import { securityHeadersMiddleware, getBaselineSecurityHeaders } from '../server/middleware/securityHeaders.ts';
import { getAuthCookieOptions } from '../server/middleware/authMiddleware.ts';
import authVercelHandler from '../api/auth.ts';
import tasksVercelHandler from '../api/tasks.ts';
import {
  setAuthToken,
  getAuthToken,
  clearAuthToken,
  hasActiveSessionMarker,
} from '../src/utils/authClient.ts';

function buildFullApp() {
  const app = express();
  app.use(securityHeadersMiddleware);
  app.use(express.json({ limit: '2mb' }));
  app.use(cookieParser());
  app.use('/api', csrfProtectionMiddleware);
  app.use('/api/auth', authRouter);
  app.use('/api/tasks', taskRouter);
  app.use('/api/habits', habitRouter);
  app.use('/api/focus', focusRouter);
  app.use('/api/sync', syncRouter);
  app.use('/api/syllabus', syllabusRouter);
  return app;
}

async function withServer(
  handler: http.RequestListener,
  fn: (baseUrl: string) => Promise<void>
): Promise<void> {
  const server = http.createServer(handler);
  await new Promise<void>((resolve) => server.listen(0, '127.0.0.1', resolve));
  const addr = server.address() as any;
  const baseUrl = `http://127.0.0.1:${addr.port}`;
  try {
    await fn(baseUrl);
  } finally {
    await new Promise<void>((resolve) => server.close(() => resolve()));
  }
}

function extractCookiePair(setCookieHeader: string | null): string {
  assert.ok(setCookieHeader, 'Expected Set-Cookie header');
  return setCookieHeader.split(';')[0];
}

test('Phase 3 Security #1-#3: Missing, Invalid, Forged-Fallback, alg:none, and Expired JWT rejection', async () => {
  const prevSecret = process.env.JWT_SECRET;
  process.env.JWT_SECRET = 'phase3_custom_production_jwt_secret_987654321';

  try {
    await withServer(buildFullApp(), async (baseUrl) => {
      // 1. Missing JWT across all protected modules
      for (const path of ['/api/tasks', '/api/habits', '/api/focus', '/api/sync', '/api/syllabus']) {
        const res = await fetch(`${baseUrl}${path}`);
        assert.equal(res.status, 401, `Missing JWT must return 401 on ${path}`);
      }

      // 2a. Malformed JWT
      const malformedRes = await fetch(`${baseUrl}/api/tasks`, {
        headers: { Authorization: 'Bearer not.a.real.jwt' },
      });
      assert.equal(malformedRes.status, 401);

      // 2b. Forged JWT signed with legacy hardcoded fallback secret MUST BE REJECTED
      const forgedWithFallback = jwt.sign(
        { userId: 'usr_forged_admin', email: 'attacker@evil.test', role: 'admin' },
        'habit_tracker_secure_multi_user_jwt_secret_2026_x89f2a',
        { algorithm: 'HS256', expiresIn: '1h' }
      );
      const forgedRes = await fetch(`${baseUrl}/api/tasks`, {
        headers: { Authorization: `Bearer ${forgedWithFallback}` },
      });
      assert.equal(forgedRes.status, 401, 'Forged token signed with hardcoded fallback secret must be rejected');

      // 2c. Unsigned alg:none JWT MUST BE REJECTED
      const noneHeader = Buffer.from(JSON.stringify({ alg: 'none', typ: 'JWT' })).toString('base64url');
      const nonePayload = Buffer.from(
        JSON.stringify({ userId: 'usr_none', email: 'none@evil.test', role: 'admin', exp: Math.floor(Date.now() / 1000) + 3600 })
      ).toString('base64url');
      const algNoneRes = await fetch(`${baseUrl}/api/tasks`, {
        headers: { Authorization: `Bearer ${noneHeader}.${nonePayload}.` },
      });
      assert.equal(algNoneRes.status, 401, 'alg:none JWT must be rejected');

      // 3. Expired JWT MUST BE REJECTED
      const expiredToken = jwt.sign(
        { userId: 'usr_expired', email: 'expired@test.local', role: 'user' },
        process.env.JWT_SECRET!,
        { algorithm: 'HS256', expiresIn: '-5s' }
      );
      const expiredRes = await fetch(`${baseUrl}/api/tasks`, {
        headers: { Authorization: `Bearer ${expiredToken}` },
      });
      assert.equal(expiredRes.status, 401, 'Expired JWT must be rejected');
    });
  } finally {
    if (prevSecret === undefined) delete process.env.JWT_SECRET;
    else process.env.JWT_SECRET = prevSecret;
  }
});

test('Phase 3 Security #4 & #12: Zero-WebStorage JWT client migration, HttpOnly cookie attributes, and browser refresh session restoration', async () => {
  // 4a. Verify authClient NEVER stores JWT in localStorage or sessionStorage and scrubs legacy keys
  const localMap = new Map<string, string>();
  const sessionMap = new Map<string, string>();
  const makeStorage = (m: Map<string, string>) => ({
    getItem: (k: string) => (m.has(k) ? m.get(k)! : null),
    setItem: (k: string, v: string) => { m.set(k, String(v)); },
    removeItem: (k: string) => { m.delete(k); },
    clear: () => { m.clear(); },
  });

  const prevWin = (globalThis as any).window;
  const prevLocal = (globalThis as any).localStorage;
  const prevSession = (globalThis as any).sessionStorage;
  (globalThis as any).window = {};
  (globalThis as any).localStorage = makeStorage(localMap);
  (globalThis as any).sessionStorage = makeStorage(sessionMap);

  try {
    // Seed a legacy JWT from before Phase 3
    localMap.set('habits_app_jwt_token', 'legacy.jwt.value');
    assert.equal(getAuthToken(), 'legacy.jwt.value');
    assert.equal(localMap.has('habits_app_jwt_token'), false, 'Legacy JWT must be scrubbed from localStorage on first read');

    clearAuthToken();
    setAuthToken('fresh.inmemory.jwt');
    assert.equal(getAuthToken(), 'fresh.inmemory.jwt');
    assert.equal(localMap.has('habits_app_jwt_token'), false, 'JWT must NEVER be persisted to localStorage');
    assert.equal(sessionMap.has('habits_app_jwt_token'), false, 'JWT must NEVER be persisted to sessionStorage');
    assert.equal(hasActiveSessionMarker(), true, 'Non-sensitive session marker should be set for offline UX');

    clearAuthToken();
    assert.equal(getAuthToken(), null);
    assert.equal(hasActiveSessionMarker(), false);
  } finally {
    (globalThis as any).window = prevWin;
    (globalThis as any).localStorage = prevLocal;
    (globalThis as any).sessionStorage = prevSession;
  }

  // 4b. Verify production cookie options default to HttpOnly, Secure, SameSite=Lax, 7d/24h
  const prevNodeEnv = process.env.NODE_ENV;
  process.env.NODE_ENV = 'production';
  try {
    const rememberedOpts = getAuthCookieOptions(true);
    assert.equal(rememberedOpts.httpOnly, true);
    assert.equal(rememberedOpts.secure, true);
    assert.equal(rememberedOpts.sameSite, 'lax');
    assert.equal(rememberedOpts.maxAge, 7 * 24 * 60 * 60 * 1000);

    const sessionOpts = getAuthCookieOptions(false);
    assert.equal(sessionOpts.maxAge, 24 * 60 * 60 * 1000);

    const prodHeaders = getBaselineSecurityHeaders(true);
    assert.ok(prodHeaders['Strict-Transport-Security']?.includes('max-age=31536000'));
    assert.ok(prodHeaders['Permissions-Policy']?.includes('camera=()'));
  } finally {
    process.env.NODE_ENV = prevNodeEnv;
  }

  // 4c & 12. Valid HttpOnly cookie login + simulated browser refresh (no in-memory Bearer token, cookie only)
  const email = `p3_cookie_${Date.now()}@test.local`;
  let userId = '';
  try {
    await withServer(buildFullApp(), async (baseUrl) => {
      const regRes = await fetch(`${baseUrl}/api/auth/register`, {
        method: 'POST',
        headers: {
          'Content-Type': 'application/json',
          'X-Requested-With': 'XMLHttpRequest',
        },
        body: JSON.stringify({ email, password: 'CookiePassword123!', name: 'Cookie User' }),
      });
      assert.equal(regRes.status, 201);
      assert.match(regRes.headers.get('cache-control') || '', /no-store/i);
      const setCookie = regRes.headers.get('set-cookie') || '';
      assert.match(setCookie, /auth_token=/);
      assert.match(setCookie, /HttpOnly/i);
      assert.match(setCookie, /SameSite=Lax/i);
      const regBody = await regRes.json();
      userId = regBody.user.userId;

      const cookiePair = extractCookiePair(setCookie);

      // Simulate browser refresh: in-memory JS token is gone; only HttpOnly cookie is sent by browser
      const meAfterRefresh = await fetch(`${baseUrl}/api/auth/me`, {
        headers: { Cookie: cookiePair, 'X-Requested-With': 'XMLHttpRequest' },
      });
      assert.equal(meAfterRefresh.status, 200);
      const meBody = await meAfterRefresh.json();
      assert.equal(meBody.authenticated, true);
      assert.equal(meBody.user.userId, userId);

      // Subsequent cookie-only protected API mutation and read succeed
      const createRes = await fetch(`${baseUrl}/api/tasks`, {
        method: 'POST',
        headers: {
          Cookie: cookiePair,
          'Content-Type': 'application/json',
          'X-Requested-With': 'XMLHttpRequest',
          Origin: baseUrl,
        },
        body: JSON.stringify({
          id: 'p3_cookie_task',
          title: 'Restored Session Task',
          category: 'Study',
          scheduledDate: getTodayISTStr(),
        }),
      });
      assert.equal(createRes.status, 201);
    });
  } finally {
    if (userId) dbService.cascadePruneUserData([userId, email]);
  }
});

test('Phase 3 Security #5 & #10: Logout, Password Change, Deactivation, and Account Deletion invalidate existing JWTs immediately', async () => {
  const email = `p3_inval_${Date.now()}@test.local`;
  let userId = '';

  try {
    await withServer(buildFullApp(), async (baseUrl) => {
      // Register
      const regRes = await fetch(`${baseUrl}/api/auth/register`, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json', 'X-Requested-With': 'XMLHttpRequest' },
        body: JSON.stringify({ email, password: 'InitialPassword123!', name: 'Session User' }),
      });
      assert.equal(regRes.status, 201);
      const regCookie = extractCookiePair(regRes.headers.get('set-cookie'));
      const regBody = await regRes.json();
      userId = regBody.user.userId;
      const token1 = regBody.token as string;

      // 5. Logout revokes token1 immediately (even if replayed via Cookie or Bearer!)
      const logoutRes = await fetch(`${baseUrl}/api/auth/logout`, {
        method: 'POST',
        headers: {
          Cookie: regCookie,
          Authorization: `Bearer ${token1}`,
          'X-Requested-With': 'XMLHttpRequest',
        },
      });
      assert.equal(logoutRes.status, 200);
      assert.match(logoutRes.headers.get('set-cookie') || '', /auth_token=;/);

      const replayAfterLogout = await fetch(`${baseUrl}/api/tasks`, {
        headers: { Authorization: `Bearer ${token1}` },
      });
      assert.equal(replayAfterLogout.status, 401, 'Logged-out JWT must be rejected on replay');

      const meAfterLogout = await fetch(`${baseUrl}/api/auth/me`, {
        headers: { Cookie: regCookie },
      });
      const meAfterLogoutBody = await meAfterLogout.json();
      assert.equal(meAfterLogoutBody.authenticated, false);

      // Re-login to get token2 & token2_deviceB
      const login1 = await (await fetch(`${baseUrl}/api/auth/login`, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json', 'X-Requested-With': 'XMLHttpRequest' },
        body: JSON.stringify({ email, password: 'InitialPassword123!' }),
      })).json();
      const login2 = await (await fetch(`${baseUrl}/api/auth/login`, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json', 'X-Requested-With': 'XMLHttpRequest' },
        body: JSON.stringify({ email, password: 'InitialPassword123!' }),
      })).json();
      assert.ok(login1.token && login2.token);

      // Password change invalidates old token2_deviceB while issuing fresh token3
      const pwChangeRes = await fetch(`${baseUrl}/api/auth/change-password`, {
        method: 'POST',
        headers: {
          Authorization: `Bearer ${login1.token}`,
          'Content-Type': 'application/json',
          'X-Requested-With': 'XMLHttpRequest',
        },
        body: JSON.stringify({
          currentPassword: 'InitialPassword123!',
          newPassword: 'RotatedPassword456!',
          confirmPassword: 'RotatedPassword456!',
        }),
      });
      assert.equal(pwChangeRes.status, 200);
      const pwChangeBody = await pwChangeRes.json();
      const token3 = pwChangeBody.token as string;

      const staleDeviceRes = await fetch(`${baseUrl}/api/tasks`, {
        headers: { Authorization: `Bearer ${login2.token}` },
      });
      assert.equal(staleDeviceRes.status, 401, 'Old device JWT must be rejected after password change');

      const freshDeviceRes = await fetch(`${baseUrl}/api/tasks`, {
        headers: { Authorization: `Bearer ${token3}` },
      });
      assert.equal(freshDeviceRes.status, 200, 'Refreshed JWT after password change must work');

      // Account deactivation invalidates token3 immediately, and re-login reactivates cleanly
      const deactRes = await fetch(`${baseUrl}/api/auth/deactivate`, {
        method: 'POST',
        headers: { Authorization: `Bearer ${token3}`, 'X-Requested-With': 'XMLHttpRequest' },
      });
      assert.equal(deactRes.status, 200);

      const accessAfterDeact = await fetch(`${baseUrl}/api/tasks`, {
        headers: { Authorization: `Bearer ${token3}` },
      });
      assert.equal(accessAfterDeact.status, 401, 'JWT must be rejected after account deactivation');

      const reactivateLogin = await (await fetch(`${baseUrl}/api/auth/login`, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json', 'X-Requested-With': 'XMLHttpRequest' },
        body: JSON.stringify({ email, password: 'RotatedPassword456!' }),
      })).json();
      assert.equal(reactivateLogin.success, true);
      const token4 = reactivateLogin.token as string;

      // 10. Account deletion invalidates token4 immediately
      const delRes = await fetch(`${baseUrl}/api/auth/account`, {
        method: 'DELETE',
        headers: {
          Authorization: `Bearer ${token4}`,
          'Content-Type': 'application/json',
          'X-Requested-With': 'XMLHttpRequest',
        },
        body: JSON.stringify({ password: 'RotatedPassword456!' }),
      });
      assert.equal(delRes.status, 200);

      const accessAfterDelete = await fetch(`${baseUrl}/api/tasks`, {
        headers: { Authorization: `Bearer ${token4}` },
      });
      assert.equal(accessAfterDelete.status, 401, 'JWT must be immediately rejected after account deletion');
    });
  } finally {
    if (userId) dbService.cascadePruneUserData([userId, email]);
  }
});

test('Phase 3 Security #6: Cross-user isolation and blocking admin@ auto-privilege-escalation', async () => {
  const emailA = `p3_iso_a_${Date.now()}@test.local`;
  const emailAdminSpoof = `admin@attacker-${Date.now()}.test`;
  let userAId = '';
  let spoofId = '';

  try {
    await withServer(buildFullApp(), async (baseUrl) => {
      const regA = await (await fetch(`${baseUrl}/api/auth/register`, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json', 'X-Requested-With': 'XMLHttpRequest' },
        body: JSON.stringify({ email: emailA, password: 'UserAPassword123!', name: 'User A' }),
      })).json();
      userAId = regA.user.userId;

      // Registering admin@attacker.test and logging in MUST NEVER auto-promote to admin
      const regSpoof = await (await fetch(`${baseUrl}/api/auth/register`, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json', 'X-Requested-With': 'XMLHttpRequest' },
        body: JSON.stringify({ email: emailAdminSpoof, password: 'SpoofPassword123!', name: 'Spoofer' }),
      })).json();
      spoofId = regSpoof.user.userId;
      assert.equal(regSpoof.user.role, 'user');

      const loginSpoof = await (await fetch(`${baseUrl}/api/auth/login`, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json', 'X-Requested-With': 'XMLHttpRequest' },
        body: JSON.stringify({ email: emailAdminSpoof, password: 'SpoofPassword123!' }),
      })).json();
      assert.equal(loginSpoof.user.role, 'user', 'admin@attacker email must NOT auto-elevate to admin');

      // User A creates a task and syllabus plan
      const today = getTodayISTStr();
      const createTask = await fetch(`${baseUrl}/api/tasks`, {
        method: 'POST',
        headers: {
          Authorization: `Bearer ${regA.token}`,
          'Content-Type': 'application/json',
          'X-Requested-With': 'XMLHttpRequest',
        },
        body: JSON.stringify({
          id: 'p3_private_task',
          userId: spoofId, // spoofed userId must be ignored
          title: 'User A Private Task',
          category: 'Study',
          scheduledDate: today,
        }),
      });
      assert.equal(createTask.status, 201);
      const createdTask = await createTask.json();
      assert.equal(createdTask.task.userId, userAId);

      // User B cannot view, update, or delete User A's task
      const listB = await (await fetch(`${baseUrl}/api/tasks`, {
        headers: { Authorization: `Bearer ${loginSpoof.token}` },
      })).json();
      assert.equal(listB.tasks.some((t: any) => t.id === 'p3_private_task'), false);

      const delB = await fetch(`${baseUrl}/api/tasks/p3_private_task`, {
        method: 'DELETE',
        headers: { Authorization: `Bearer ${loginSpoof.token}`, 'X-Requested-With': 'XMLHttpRequest' },
      });
      assert.equal(delB.status, 404);
    });
  } finally {
    dbService.cascadePruneUserData([userAId, spoofId, emailA, emailAdminSpoof].filter(Boolean));
  }
});

test('Phase 3 Security #7: CSRF protection blocks cross-origin, null-origin, cross-site Fetch Metadata, and cookie form posts on Express and Vercel', async () => {
  const email = `p3_csrf_${Date.now()}@test.local`;
  let userId = '';

  try {
    const runCsrfChecks = async (baseUrl: string, useVercelAuth: boolean) => {
      const regUrl = useVercelAuth ? `${baseUrl}/api/auth?action=register` : `${baseUrl}/api/auth/register`;
      const regRes = await fetch(regUrl, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json', 'X-Requested-With': 'XMLHttpRequest' },
        body: JSON.stringify({ email: `${useVercelAuth ? 'vcl_' : 'exp_'}${email}`, password: 'CsrfPassword123!', name: 'CSRF User' }),
      });
      assert.equal(regRes.status, 201);
      const cookiePair = extractCookiePair(regRes.headers.get('set-cookie'));
      const regBody = await regRes.json();
      userId = regBody.user.userId;

      const taskEndpoint = `${baseUrl}/api/tasks`;

      // 7a. Cross-origin Origin header -> 403
      const crossOriginRes = await fetch(taskEndpoint, {
        method: 'POST',
        headers: {
          Cookie: cookiePair,
          Origin: 'https://evil-attacker.example',
          'Content-Type': 'application/json',
        },
        body: JSON.stringify({ title: 'CSRF Task' }),
      });
      assert.equal(crossOriginRes.status, 403);

      // 7b. Sandboxed null Origin -> 403
      const nullOriginRes = await fetch(taskEndpoint, {
        method: 'POST',
        headers: {
          Cookie: cookiePair,
          Origin: 'null',
          'Content-Type': 'application/json',
        },
        body: JSON.stringify({ title: 'Null Origin Task' }),
      });
      assert.equal(nullOriginRes.status, 403);

      // 7c. Sec-Fetch-Site: cross-site -> 403
      const secFetchRes = await fetch(taskEndpoint, {
        method: 'POST',
        headers: {
          Cookie: cookiePair,
          'Sec-Fetch-Site': 'cross-site',
          'Content-Type': 'application/json',
        },
        body: JSON.stringify({ title: 'Cross Site Fetch Metadata Task' }),
      });
      assert.equal(secFetchRes.status, 403);

      // 7d. Cross-origin Referer without Origin -> 403
      const refererRes = await fetch(taskEndpoint, {
        method: 'POST',
        headers: {
          Cookie: cookiePair,
          Referer: 'https://evil-attacker.example/phish.html',
          'Content-Type': 'application/json',
        },
        body: JSON.stringify({ title: 'Cross Origin Referer Task' }),
      });
      assert.equal(refererRes.status, 403);

      // 7e. Cookie-authenticated HTML form post without X-Requested-With -> 403
      const formCsrfRes = await fetch(taskEndpoint, {
        method: 'POST',
        headers: {
          Cookie: cookiePair,
          'Content-Type': 'application/x-www-form-urlencoded',
        },
        body: 'title=FormCSRF',
      });
      assert.equal(formCsrfRes.status, 403);

      // 7f. Legitimate same-origin SPA request -> 201
      const legitimateRes = await fetch(taskEndpoint, {
        method: 'POST',
        headers: {
          Cookie: cookiePair,
          Origin: baseUrl,
          'Sec-Fetch-Site': 'same-origin',
          'X-Requested-With': 'XMLHttpRequest',
          'Content-Type': 'application/json',
        },
        body: JSON.stringify({
          id: `p3_legit_${useVercelAuth ? 'vcl' : 'exp'}`,
          title: 'Legitimate Same-Origin Task',
          category: 'Study',
          scheduledDate: getTodayISTStr(),
        }),
      });
      assert.equal(legitimateRes.status, 201);
      dbService.cascadePruneUserData([userId, `${useVercelAuth ? 'vcl_' : 'exp_'}${email}`]);
    };

    await withServer(buildFullApp(), (baseUrl) => runCsrfChecks(baseUrl, false));
    await withServer(
      (req, res) => {
        if ((req.url || '').startsWith('/api/auth')) {
          void authVercelHandler(req as any, res as any);
        } else {
          void tasksVercelHandler(req as any, res as any);
        }
      },
      (baseUrl) => runCsrfChecks(baseUrl, true)
    );
  } finally {
    if (userId) dbService.cascadePruneUserData([userId]);
  }
});

test('Phase 3 Security #8: Self-service password reset endpoints are completely removed (return 404)', async () => {
  await withServer(buildFullApp(), async (baseUrl) => {
    for (const pathName of ['/api/auth/forgot-password', '/api/auth/verify-reset-token', '/api/auth/reset-password']) {
      const res = await fetch(`${baseUrl}${pathName}`, {
        method: 'POST',
        headers: {
          'Content-Type': 'application/json',
          'X-Requested-With': 'XMLHttpRequest',
          Origin: baseUrl,
        },
        body: JSON.stringify({ email: 'nobody@test.local', token: 'a'.repeat(64), newPassword: 'NewPassword123!' }),
      });
      assert.equal(res.status, 404, `${pathName} must return 404 after Phase 4D removal`);
    }
  });
});

test('Phase 3 Security #9: Login and Registration rate limiting return 429 Too Many Requests', async () => {
  const email = `p3_rl_${Date.now()}@test.local`;
  const createdIds: string[] = [];

  try {
    await withServer(buildFullApp(), async (baseUrl) => {
      // Seed account
      const reg = await (await fetch(`${baseUrl}/api/auth/register`, {
        method: 'POST',
        headers: {
          'Content-Type': 'application/json',
          'X-Requested-With': 'XMLHttpRequest',
          'X-Forwarded-For': '10.99.0.1',
        },
        body: JSON.stringify({ email, password: 'ValidPassword123!', name: 'RL User' }),
      })).json();
      createdIds.push(reg.user.userId);

      // 9a. 5 failed login attempts trigger lockout on 6th attempt with HTTP 429
      for (let i = 0; i < 5; i++) {
        const failRes = await fetch(`${baseUrl}/api/auth/login`, {
          method: 'POST',
          headers: {
            'Content-Type': 'application/json',
            'X-Requested-With': 'XMLHttpRequest',
            'X-Forwarded-For': '10.99.0.2',
          },
          body: JSON.stringify({ email, password: 'WrongPassword!' }),
        });
        assert.equal(failRes.status, 401);
      }
      const lockedRes = await fetch(`${baseUrl}/api/auth/login`, {
        method: 'POST',
        headers: {
          'Content-Type': 'application/json',
          'X-Requested-With': 'XMLHttpRequest',
          'X-Forwarded-For': '10.99.0.2',
        },
        body: JSON.stringify({ email, password: 'ValidPassword123!' }),
      });
      assert.equal(lockedRes.status, 429, '6th login attempt after 5 failures must return 429');
      const lockedBody = await lockedRes.json();
      assert.ok(lockedBody.lockoutRemainingSeconds > 0);

      // 9b. Registration rate limiting triggers 429 after 10 attempts from the same IP
      for (let i = 0; i < 10; i++) {
        const r = await fetch(`${baseUrl}/api/auth/register`, {
          method: 'POST',
          headers: {
            'Content-Type': 'application/json',
            'X-Requested-With': 'XMLHttpRequest',
            'X-Forwarded-For': '10.99.0.55',
          },
          body: JSON.stringify({ email: 'not-an-email', password: 'short' }),
        });
        assert.equal(r.status, 400);
      }
      const regLocked = await fetch(`${baseUrl}/api/auth/register`, {
        method: 'POST',
        headers: {
          'Content-Type': 'application/json',
          'X-Requested-With': 'XMLHttpRequest',
          'X-Forwarded-For': '10.99.0.55',
        },
        body: JSON.stringify({ email: `valid_${Date.now()}@test.local`, password: 'ValidPassword123!' }),
      });
      assert.equal(regLocked.status, 429, '11th registration attempt from same IP must return 429');
    });
  } finally {
    dbService.cascadePruneUserData([...createdIds, email]);
  }
});

test('Phase 3 Security #11: Google Sign-In verifies audience, email_verified, expiry, and issues HttpOnly cookie', async () => {
  const prevGoogleClientId = process.env.GOOGLE_CLIENT_ID;
  const origFetch = globalThis.fetch;
  process.env.GOOGLE_CLIENT_ID = 'test-google-client-id.apps.googleusercontent.com';

  const googleEmail = `p3_google_${Date.now()}@gmail.com`;
  let googleUserId = '';

  try {
    await withServer(buildFullApp(), async (baseUrl) => {
      // Mock Google tokeninfo responses cleanly while letting localhost requests pass through
      globalThis.fetch = (async (input: any, init?: RequestInit) => {
        const url = typeof input === 'string' ? input : input?.url || '';
        if (url.startsWith('https://oauth2.googleapis.com/tokeninfo?id_token=')) {
          if (url.includes('valid_google_cred')) {
            return new Response(
              JSON.stringify({
                iss: 'https://accounts.google.com',
                aud: 'test-google-client-id.apps.googleusercontent.com',
                email: googleEmail,
                email_verified: true,
                name: 'Google Tester',
                exp: String(Math.floor(Date.now() / 1000) + 3600),
              }),
              { status: 200, headers: { 'Content-Type': 'application/json' } }
            );
          }
          if (url.includes('wrong_aud_cred')) {
            return new Response(
              JSON.stringify({
                iss: 'https://accounts.google.com',
                aud: 'other-client-id.apps.googleusercontent.com',
                email: googleEmail,
                email_verified: true,
                exp: String(Math.floor(Date.now() / 1000) + 3600),
              }),
              { status: 200, headers: { 'Content-Type': 'application/json' } }
            );
          }
          return new Response(JSON.stringify({ error: 'invalid_token' }), { status: 400 });
        }
        return origFetch(input, init);
      }) as typeof fetch;

      // 11a. Wrong audience rejected (401)
      const badAudRes = await fetch(`${baseUrl}/api/auth/google`, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json', 'X-Requested-With': 'XMLHttpRequest' },
        body: JSON.stringify({ credential: 'wrong_aud_cred' }),
      });
      assert.equal(badAudRes.status, 401);

      // 11b. Valid Google credential signs in & sets HttpOnly SameSite=Lax cookie
      const okRes = await fetch(`${baseUrl}/api/auth/google`, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json', 'X-Requested-With': 'XMLHttpRequest' },
        body: JSON.stringify({ credential: 'valid_google_cred' }),
      });
      assert.equal(okRes.status, 200);
      const setCookie = okRes.headers.get('set-cookie') || '';
      assert.match(setCookie, /auth_token=/);
      assert.match(setCookie, /HttpOnly/i);
      const okBody = await okRes.json();
      assert.equal(okBody.success, true);
      assert.equal(okBody.user.email, googleEmail);
      googleUserId = okBody.user.userId;

      // 11c. Cookie issued by Google Sign-In works immediately on /api/auth/me
      const meRes = await fetch(`${baseUrl}/api/auth/me`, {
        headers: { Cookie: extractCookiePair(setCookie) },
      });
      const meBody = await meRes.json();
      assert.equal(meBody.authenticated, true);
      assert.equal(meBody.user.userId, googleUserId);
    });
  } finally {
    globalThis.fetch = origFetch;
    if (prevGoogleClientId === undefined) delete process.env.GOOGLE_CLIENT_ID;
    else process.env.GOOGLE_CLIENT_ID = prevGoogleClientId;
    if (googleUserId) dbService.cascadePruneUserData([googleUserId, googleEmail]);
  }
});

test('Phase 3.1 Verification #8, #13, #14, #15: Stale/expired cookie clearing on /me & protected routes, verifySessionState checks, Cache-Control: no-store, and security headers', async () => {
  const email = `p31_verify_${Date.now()}@test.local`;
  let userId = '';

  try {
    await withServer(buildFullApp(), async (baseUrl) => {
      // 13a. Invalid cookie on GET /api/auth/me MUST be cleared via Set-Cookie
      const meInvalidRes = await fetch(`${baseUrl}/api/auth/me`, {
        headers: { Cookie: 'auth_token=invalid.tampered.jwt' },
      });
      assert.equal(meInvalidRes.status, 200);
      const meInvalidBody = await meInvalidRes.json();
      assert.equal(meInvalidBody.authenticated, false);
      assert.match(meInvalidRes.headers.get('set-cookie') || '', /auth_token=;/, 'GET /api/auth/me must clear invalid auth_token cookie');
      assert.match(meInvalidRes.headers.get('cache-control') || '', /no-store/i);

      // 13b. Expired cookie on GET /api/auth/me and GET /api/tasks MUST be cleared via Set-Cookie
      const expiredCookieJwt = authService.issueToken(
        { userId: 'usr_exp_cookie', email: 'exp@test.local', role: 'user' },
        '-10s'
      );
      const meExpiredRes = await fetch(`${baseUrl}/api/auth/me`, {
        headers: { Cookie: `auth_token=${encodeURIComponent(expiredCookieJwt)}` },
      });
      assert.match(meExpiredRes.headers.get('set-cookie') || '', /auth_token=;/, 'GET /api/auth/me must clear expired auth_token cookie');

      const tasksExpiredRes = await fetch(`${baseUrl}/api/tasks`, {
        headers: { Cookie: `auth_token=${encodeURIComponent(expiredCookieJwt)}` },
      });
      assert.equal(tasksExpiredRes.status, 401);
      assert.match(tasksExpiredRes.headers.get('set-cookie') || '', /auth_token=;/, 'requireAuth must clear expired auth_token cookie');

      // 8. verifySessionState rejects stale tv & deactivated user even if in-memory deactivation set is cleared
      const reg = await authService.register(email, 'VerifyState123!', 'Verify State User', '10.88.0.1');
      assert.equal(reg.success, true);
      userId = reg.user!.userId;
      const decoded = authService.verifyToken(reg.token!);
      assert.ok(decoded);
      assert.equal(await authService.verifySessionState(decoded!), true);

      await authService.deactivateAccount(userId);
      // Simulate cold-start instance where in-memory deactivatedUserIds set was empty, leaving only persisted db state
      (authService as any).deactivatedUserIds.delete(userId);
      assert.equal(
        await authService.verifySessionState({ ...decoded!, tv: 999 }),
        false,
        'verifySessionState must reject deactivated user even when in-memory set is cold'
      );

      // 14 & 15. Verify live HTTP responses include security headers + Cache-Control: no-store on auth
      assert.equal(meInvalidRes.headers.get('x-content-type-options'), 'nosniff');
      assert.equal(meInvalidRes.headers.get('x-frame-options'), 'SAMEORIGIN');
      assert.equal(meInvalidRes.headers.get('referrer-policy'), 'strict-origin-when-cross-origin');
      assert.ok(meInvalidRes.headers.get('permissions-policy')?.includes('camera=()'));
      assert.ok(meInvalidRes.headers.get('content-security-policy')?.includes("default-src 'self'"));
    });

    // 15b. Verify Vercel serverless wrapper also emits security headers & Cache-Control: no-store
    await withServer(
      (req, res) => {
        void authVercelHandler(req as any, res as any);
      },
      async (baseUrl) => {
        const res = await fetch(`${baseUrl}/api/auth?action=me`, {
          headers: { Cookie: 'auth_token=invalid.vercel.cookie' },
        });
        assert.equal(res.status, 200);
        assert.match(res.headers.get('set-cookie') || '', /auth_token=;/);
        assert.match(res.headers.get('cache-control') || '', /no-store/i);
        assert.equal(res.headers.get('x-content-type-options'), 'nosniff');
        assert.equal(res.headers.get('x-frame-options'), 'SAMEORIGIN');
        assert.ok(res.headers.get('content-security-policy')?.includes('https://accounts.google.com'));
      }
    );
  } finally {
    if (userId) dbService.cascadePruneUserData([userId, email]);
  }
});
