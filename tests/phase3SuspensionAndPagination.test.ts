import { describe, it, beforeEach, afterEach } from 'node:test';
import assert from 'node:assert/strict';
import express from 'express';
import http from 'node:http';
import cookieParser from 'cookie-parser';
import { authService } from '../server/services/authService.ts';
import { dbService } from '../server/services/dbService.ts';
import { authRouter } from '../server/routes/authRoutes.ts';
import { adminRouter } from '../server/routes/adminRoutes.ts';

function startTestServer() {
  const app = express();
  app.use(express.json());
  app.use(cookieParser());
  app.use('/api/auth', authRouter);
  app.use('/api/admin', adminRouter);
  return new Promise<{ server: http.Server; baseUrl: string }>((resolve) => {
    const server = app.listen(0, '127.0.0.1', () => {
      const addr = server.address() as any;
      resolve({ server, baseUrl: `http://127.0.0.1:${addr.port}` });
    });
  });
}

describe('Phase 3: Admin Suspension Security & Server-Side Admin Pagination', () => {
  const origFetch = globalThis.fetch;
  const origGoogleClientId = process.env.GOOGLE_CLIENT_ID;
  const TEST_GOOGLE_CLIENT_ID = 'phase3-test-google-client.apps.googleusercontent.com';
  const createdIds: string[] = [];
  let srv: { server: http.Server; baseUrl: string };

  async function registerUser(email: string, password: string, name: string, role: 'user' | 'admin' = 'user') {
    const reg = await authService.register(email, password, name, `ip-${email}`);
    assert.equal(reg.success, true, `Expected register success for ${email}: ${reg.error}`);
    assert.ok(reg.user?.userId && reg.token);
    createdIds.push(reg.user!.userId);
    if (role === 'admin') {
      dbService.updateUserRole(reg.user!.userId, 'admin', 'phase3-test-bootstrap');
      const token = authService.issueToken({
        userId: reg.user!.userId,
        email: reg.user!.email,
        name: reg.user!.name,
        role: 'admin',
        tv: dbService.findUserById(reg.user!.userId)?.tokenVersion || 0,
      });
      return { userId: reg.user!.userId, email, token };
    }
    return { userId: reg.user!.userId, email, token: reg.token! };
  }

  function mockGoogleTokenInfo(email: string) {
    globalThis.fetch = (async (input: any, init?: any) => {
      const url = typeof input === 'string' ? input : input?.url || '';
      if (url.includes('oauth2.googleapis.com/tokeninfo')) {
        return new Response(
          JSON.stringify({
            aud: TEST_GOOGLE_CLIENT_ID,
            iss: 'https://accounts.google.com',
            email,
            email_verified: 'true',
            name: 'Google Test User',
            exp: String(Math.floor(Date.now() / 1000) + 3600),
          }),
          { status: 200, headers: { 'Content-Type': 'application/json' } }
        );
      }
      return origFetch(input, init);
    }) as typeof fetch;
  }

  beforeEach(async () => {
    process.env.GOOGLE_CLIENT_ID = TEST_GOOGLE_CLIENT_ID;
    srv = await startTestServer();
  });

  afterEach(async () => {
    globalThis.fetch = origFetch;
    if (origGoogleClientId === undefined) delete process.env.GOOGLE_CLIENT_ID;
    else process.env.GOOGLE_CLIENT_ID = origGoogleClientId;
    await new Promise<void>((resolve) => srv.server.close(() => resolve()));
    if (createdIds.length > 0) {
      dbService.cascadePruneUserData(createdIds.splice(0, createdIds.length));
    }
  });

  it('enforces 403 on password and Google login for admin-suspended users, blocks old tokens, and allows only admin reactivation', async () => {
    const suffix = `${Date.now()}_${Math.random().toString(36).slice(2, 6)}`;
    const admin = await registerUser(`p3_admin_${suffix}@example.test`, 'AdminPass!234', 'P3 Admin', 'admin');
    const student = await registerUser(`p3_student_${suffix}@example.test`, 'StudentPass!234', 'P3 Student', 'user');
    const oldStudentToken = student.token;

    // 1. Admin suspends student
    const suspendRes = await origFetch(`${srv.baseUrl}/api/admin/users/${student.userId}/status`, {
      method: 'PATCH',
      headers: {
        'Content-Type': 'application/json',
        Authorization: `Bearer ${admin.token}`,
      },
      body: JSON.stringify({ isDeactivated: true }),
    });
    assert.equal(suspendRes.status, 200);
    const storedAfterSuspend = dbService.findUserById(student.userId);
    assert.equal(storedAfterSuspend?.isDeactivated, true);
    assert.equal(storedAfterSuspend?.suspensionSource, 'admin');

    // 2. Previously issued token cannot bypass suspension
    const meRes = await origFetch(`${srv.baseUrl}/api/auth/me`, {
      headers: { Authorization: `Bearer ${oldStudentToken}` },
    });
    const meJson = await meRes.json();
    assert.equal(meJson.authenticated, false, 'Old JWT must NOT authenticate a suspended account');

    // 3. Wrong password still returns 401 (no account status leak)
    const wrongPassRes = await origFetch(`${srv.baseUrl}/api/auth/login`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ email: student.email, password: 'WrongPassword!1' }),
    });
    assert.equal(wrongPassRes.status, 401);

    // 4. Suspended user attempts password login -> 403, stays suspended
    const passLoginRes = await origFetch(`${srv.baseUrl}/api/auth/login`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ email: student.email, password: 'StudentPass!234' }),
    });
    assert.equal(passLoginRes.status, 403);
    assert.equal(dbService.findUserById(student.userId)?.isDeactivated, true);
    assert.equal(dbService.findUserById(student.userId)?.suspensionSource, 'admin');

    // 5. Suspended user attempts Google login -> 403, stays suspended
    mockGoogleTokenInfo(student.email);
    const googleLoginRes = await authService.loginWithGoogle('fake-google-id-token', 'ip-google-suspended');
    assert.equal(googleLoginRes.success, false);
    assert.equal(googleLoginRes.statusCode, 403);
    assert.equal(dbService.findUserById(student.userId)?.isDeactivated, true);
    assert.equal(dbService.findUserById(student.userId)?.suspensionSource, 'admin');

    // 6. Non-admin cannot reactivate suspended user
    const unauthReactivateRes = await origFetch(`${srv.baseUrl}/api/admin/users/${student.userId}/status`, {
      method: 'PATCH',
      headers: {
        'Content-Type': 'application/json',
        Authorization: `Bearer ${oldStudentToken}`,
      },
      body: JSON.stringify({ isDeactivated: false }),
    });
    assert.equal(unauthReactivateRes.status, 401);

    // 7. Admin reactivates suspended user -> clears flags, logins succeed again
    const reactivateRes = await origFetch(`${srv.baseUrl}/api/admin/users/${student.userId}/status`, {
      method: 'PATCH',
      headers: {
        'Content-Type': 'application/json',
        Authorization: `Bearer ${admin.token}`,
      },
      body: JSON.stringify({ isDeactivated: false }),
    });
    assert.equal(reactivateRes.status, 200);
    const storedAfterReactivate = dbService.findUserById(student.userId);
    assert.equal(storedAfterReactivate?.isDeactivated, false);
    assert.equal(storedAfterReactivate?.suspensionSource, null);

    // Password login works again
    const restoredPassRes = await origFetch(`${srv.baseUrl}/api/auth/login`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ email: student.email, password: 'StudentPass!234' }),
    });
    assert.equal(restoredPassRes.status, 200);

    // Google login works again
    const restoredGoogleRes = await authService.loginWithGoogle('fake-google-id-token-2', 'ip-google-restored');
    assert.equal(restoredGoogleRes.success, true);
  });

  it('preserves self-deactivation auto-reactivation on password & Google login and handles legacy records without migration', async () => {
    const suffix = `${Date.now()}_${Math.random().toString(36).slice(2, 6)}`;
    const user = await registerUser(`p3_self_${suffix}@example.test`, 'SelfPass!2345', 'P3 Self', 'user');

    // Self-deactivate
    const deactRes = await authService.deactivateAccount(user.userId, [user.token]);
    assert.equal(deactRes.success, true);
    const stored = dbService.findUserById(user.userId);
    assert.equal(stored?.isDeactivated, true);
    assert.equal(stored?.suspensionSource, 'self');

    // Old token rejected after self-deactivation
    const meRes = await origFetch(`${srv.baseUrl}/api/auth/me`, {
      headers: { Authorization: `Bearer ${user.token}` },
    });
    assert.equal((await meRes.json()).authenticated, false);

    // Password login reactivates self-deactivated account
    const loginRes = await origFetch(`${srv.baseUrl}/api/auth/login`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ email: user.email, password: 'SelfPass!2345' }),
    });
    assert.equal(loginRes.status, 200);
    assert.equal(dbService.findUserById(user.userId)?.isDeactivated, false);
    assert.equal(dbService.findUserById(user.userId)?.suspensionSource, null);

    // Legacy record (isDeactivated: true, suspensionSource: undefined) reactivates cleanly without manual migration
    const legacyRecord = dbService.findUserById(user.userId)!;
    legacyRecord.isDeactivated = true;
    delete (legacyRecord as any).suspensionSource;
    dbService.saveUserAuth(legacyRecord);

    mockGoogleTokenInfo(user.email);
    const legacyGoogleLogin = await authService.loginWithGoogle('fake-legacy-google-token', 'ip-legacy-google');
    assert.equal(legacyGoogleLogin.success, true);
    assert.equal(dbService.findUserById(user.userId)?.isDeactivated, false);
    assert.equal(dbService.findUserById(user.userId)?.suspensionSource, null);
  });

  it('GET /api/admin/users paginates, filters, sorts, omits allUsers, and reports suspensionSource', async () => {
    const suffix = `${Date.now()}_${Math.random().toString(36).slice(2, 6)}`;
    const admin = await registerUser(`p3_padmin_${suffix}@example.test`, 'AdminPass!234', 'Page Admin', 'admin');
    const u1 = await registerUser(`p3_page_a_${suffix}@example.test`, 'UserPass!2345', 'Alpha PageUser', 'user');
    const u2 = await registerUser(`p3_page_b_${suffix}@example.test`, 'UserPass!2345', 'Bravo PageUser', 'user');
    const u3 = await registerUser(`p3_page_c_${suffix}@example.test`, 'UserPass!2345', 'Charlie PageUser', 'user');

    // Admin suspends u2, u3 self-deactivates
    dbService.adminToggleUserStatus(u2.userId, true, admin.email);
    await authService.deactivateAccount(u3.userId, [u3.token]);

    const res = await origFetch(
      `${srv.baseUrl}/api/admin/users?search=${encodeURIComponent(`p3_page_`)}&sortBy=name&sortOrder=asc&page=1&limit=2`,
      { headers: { Authorization: `Bearer ${admin.token}` } }
    );
    assert.equal(res.status, 200);
    const data = await res.json();

    assert.equal(data.success, true);
    assert.equal('allUsers' in data, false, 'GET /api/admin/users must NOT return unbounded allUsers array');
    assert.equal(data.users.length, 2, 'Page size limit=2 must return 2 rows');
    assert.equal(data.total, 3, 'Total matching users must be 3');
    assert.equal(data.page, 1);
    assert.equal(data.limit, 2);
    assert.equal(data.totalPages, 2);
    assert.equal(data.users[0].id, u1.userId);
    assert.equal(data.users[1].id, u2.userId);
    assert.equal(data.users[1].suspensionSource, 'admin');

    const page2Res = await origFetch(
      `${srv.baseUrl}/api/admin/users?search=${encodeURIComponent(`p3_page_`)}&sortBy=name&sortOrder=asc&page=2&limit=2`,
      { headers: { Authorization: `Bearer ${admin.token}` } }
    );
    const page2 = await page2Res.json();
    assert.equal(page2.users.length, 1);
    assert.equal(page2.users[0].id, u3.userId);
    assert.equal(page2.users[0].suspensionSource, 'self');
  });
});
