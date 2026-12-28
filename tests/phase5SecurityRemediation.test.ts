import test from 'node:test';
import assert from 'node:assert/strict';
import http from 'node:http';
import express from 'express';
import cookieParser from 'cookie-parser';
import mongoose from 'mongoose';
import { authService } from '../server/services/authService.ts';
import { dbService, getTodayISTStr } from '../server/services/dbService.ts';
import { authRouter } from '../server/routes/authRoutes.ts';
import { taskRouter } from '../server/routes/taskRoutes.ts';
import { habitRouter } from '../server/routes/habitRoutes.ts';
import { focusRouter } from '../server/routes/focusRoutes.ts';
import { syncRouter } from '../server/routes/syncRoutes.ts';
import { adminRouter } from '../server/routes/adminRoutes.ts';
import { csrfProtectionMiddleware } from '../server/middleware/csrfProtection.ts';
import { securityHeadersMiddleware } from '../server/middleware/securityHeaders.ts';
import bcrypt from 'bcryptjs';
import { UserModel } from '../server/models/User.ts';
import {
  TaskModel,
  HabitModel,
  HabitCompletionModel,
  TaskCompletionModel,
  FocusSessionModel,
  UserCategoryModel,
  MockTestModel,
  RevisionScheduleModel,
} from '../server/models/HabitData.ts';
function addDaysToDateKey(dateKey: string, days: number): string {
  const [y, m, d] = dateKey.split('-').map(Number);
  const dt = new Date(Date.UTC(y, m - 1, d));
  dt.setUTCDate(dt.getUTCDate() + days);
  return dt.toISOString().slice(0, 10);
}

function buildTestApp() {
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
  app.use('/api/admin', adminRouter);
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

function stubConnectedMongo(fn: () => Promise<void>): Promise<void> {
  const origReadyState = Object.getOwnPropertyDescriptor(mongoose.connection, 'readyState');
  const origMongoUri = process.env.MONGODB_URI;
  const securityStore = authService.getSecurityStore();
  const origIsTokenRevoked = securityStore.isTokenRevoked;
  process.env.MONGODB_URI = 'mongodb://127.0.0.1:27017/phase5_unit_mock';
  Object.defineProperty(mongoose.connection, 'readyState', {
    configurable: true,
    get: () => 1,
  });
  securityStore.isTokenRevoked = async () => false;
  return fn().finally(() => {
    securityStore.isTokenRevoked = origIsTokenRevoked;
    if (origReadyState) {
      Object.defineProperty(mongoose.connection, 'readyState', origReadyState);
    } else {
      delete (mongoose.connection as any).readyState;
    }
    if (origMongoUri === undefined) delete process.env.MONGODB_URI;
    else process.env.MONGODB_URI = origMongoUri;
  });
}

test('Phase 5 #1-#4: Account deletion strictly requires valid password and immediately revokes JWT', async () => {
  const email = `p5_del_${Date.now()}@test.local`;
  const password = 'StrongPassword#2026';
  let userId = '';

  try {
    await withServer(buildTestApp(), async (baseUrl) => {
      const regRes = await fetch(`${baseUrl}/api/auth/register`, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json', 'X-Requested-With': 'XMLHttpRequest' },
        body: JSON.stringify({ email, password, name: 'Delete Check' }),
      });
      assert.equal(regRes.status, 201);
      const regBody = await regRes.json();
      userId = regBody.user.userId;
      const token = regBody.token as string;

      // 1. Missing password -> 400
      const missingRes = await fetch(`${baseUrl}/api/auth/account`, {
        method: 'DELETE',
        headers: {
          Authorization: `Bearer ${token}`,
          'Content-Type': 'application/json',
          'X-Requested-With': 'XMLHttpRequest',
        },
        body: JSON.stringify({}),
      });
      assert.equal(missingRes.status, 400);

      // 2. Empty / whitespace password -> 400
      const emptyRes = await fetch(`${baseUrl}/api/auth/account`, {
        method: 'DELETE',
        headers: {
          Authorization: `Bearer ${token}`,
          'Content-Type': 'application/json',
          'X-Requested-With': 'XMLHttpRequest',
        },
        body: JSON.stringify({ password: '   ' }),
      });
      assert.equal(emptyRes.status, 400);

      // 3. Incorrect password -> 401
      const wrongRes = await fetch(`${baseUrl}/api/auth/account`, {
        method: 'DELETE',
        headers: {
          Authorization: `Bearer ${token}`,
          'Content-Type': 'application/json',
          'X-Requested-With': 'XMLHttpRequest',
        },
        body: JSON.stringify({ password: 'WrongPassword#9999' }),
      });
      assert.equal(wrongRes.status, 401);

      // Account still exists and token still works after failed deletion attempts
      const meStillValid = await fetch(`${baseUrl}/api/auth/me`, {
        headers: { Authorization: `Bearer ${token}` },
      });
      const meStillBody = await meStillValid.json();
      assert.equal(meStillBody.authenticated, true);

      // 4. Valid password -> 200 and old JWT immediately rejected
      const okRes = await fetch(`${baseUrl}/api/auth/account`, {
        method: 'DELETE',
        headers: {
          Authorization: `Bearer ${token}`,
          'Content-Type': 'application/json',
          'X-Requested-With': 'XMLHttpRequest',
        },
        body: JSON.stringify({ password }),
      });
      assert.equal(okRes.status, 200);

      const replayRes = await fetch(`${baseUrl}/api/tasks`, {
        headers: { Authorization: `Bearer ${token}` },
      });
      assert.equal(replayRes.status, 401);
    });
  } finally {
    if (userId) dbService.cascadePruneUserData([userId, email]);
  }
});

test('Phase 5 #5: Google-only account deletion requires fresh verified Google ID token matching account email', async () => {
  const prevGoogleClientId = process.env.GOOGLE_CLIENT_ID;
  const origFetch = globalThis.fetch;
  process.env.GOOGLE_CLIENT_ID = 'p5-google-client-id.apps.googleusercontent.com';

  const googleEmail = `p5_google_${Date.now()}@gmail.com`;
  let googleUserId = '';

  try {
    await withServer(buildTestApp(), async (baseUrl) => {
      globalThis.fetch = (async (input: any, init?: RequestInit) => {
        const url = typeof input === 'string' ? input : input?.url || '';
        if (url.startsWith('https://oauth2.googleapis.com/tokeninfo?id_token=')) {
          if (url.includes('valid_p5_google_token')) {
            return new Response(
              JSON.stringify({
                iss: 'https://accounts.google.com',
                aud: 'p5-google-client-id.apps.googleusercontent.com',
                email: googleEmail,
                email_verified: true,
                name: 'Google Delete Tester',
                exp: String(Math.floor(Date.now() / 1000) + 3600),
              }),
              { status: 200, headers: { 'Content-Type': 'application/json' } }
            );
          }
          if (url.includes('other_email_google_token')) {
            return new Response(
              JSON.stringify({
                iss: 'https://accounts.google.com',
                aud: 'p5-google-client-id.apps.googleusercontent.com',
                email: 'someone-else@gmail.com',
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

      const signInRes = await fetch(`${baseUrl}/api/auth/google`, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json', 'X-Requested-With': 'XMLHttpRequest' },
        body: JSON.stringify({ credential: 'valid_p5_google_token' }),
      });
      assert.equal(signInRes.status, 200);
      const signInBody = await signInRes.json();
      assert.equal(signInBody.user.authProvider, 'google');
      googleUserId = signInBody.user.userId;
      const token = signInBody.token as string;

      // Missing googleCredential rejected
      const missingCred = await fetch(`${baseUrl}/api/auth/account`, {
        method: 'DELETE',
        headers: {
          Authorization: `Bearer ${token}`,
          'Content-Type': 'application/json',
          'X-Requested-With': 'XMLHttpRequest',
        },
        body: JSON.stringify({}),
      });
      assert.equal(missingCred.status, 401);

      // Invalid token rejected
      const badCred = await fetch(`${baseUrl}/api/auth/account`, {
        method: 'DELETE',
        headers: {
          Authorization: `Bearer ${token}`,
          'Content-Type': 'application/json',
          'X-Requested-With': 'XMLHttpRequest',
        },
        body: JSON.stringify({ googleCredential: 'invalid_p5_token' }),
      });
      assert.equal(badCred.status, 401);

      // Token for a different email rejected
      const wrongEmailCred = await fetch(`${baseUrl}/api/auth/account`, {
        method: 'DELETE',
        headers: {
          Authorization: `Bearer ${token}`,
          'Content-Type': 'application/json',
          'X-Requested-With': 'XMLHttpRequest',
        },
        body: JSON.stringify({ googleCredential: 'other_email_google_token' }),
      });
      assert.equal(wrongEmailCred.status, 403);

      // Fresh valid matching token succeeds and revokes JWT
      const okDel = await fetch(`${baseUrl}/api/auth/account`, {
        method: 'DELETE',
        headers: {
          Authorization: `Bearer ${token}`,
          'Content-Type': 'application/json',
          'X-Requested-With': 'XMLHttpRequest',
        },
        body: JSON.stringify({ googleCredential: 'valid_p5_google_token' }),
      });
      assert.equal(okDel.status, 200);

      const replay = await fetch(`${baseUrl}/api/tasks`, {
        headers: { Authorization: `Bearer ${token}` },
      });
      assert.equal(replay.status, 401);
    });
  } finally {
    globalThis.fetch = origFetch;
    if (prevGoogleClientId === undefined) delete process.env.GOOGLE_CLIENT_ID;
    else process.env.GOOGLE_CLIENT_ID = prevGoogleClientId;
    if (googleUserId) dbService.cascadePruneUserData([googleUserId, googleEmail]);
  }
});

test('Phase 5 #6: Missing non-ObjectId user session fails closed when MongoDB / production mode is active', async () => {
  const prevNodeEnv = process.env.NODE_ENV;
  const origFindById = UserModel.findById;
  const origFindOne = UserModel.findOne;
  const fakeUserId = 'legacy_non_objectid_user_123';
  const fakeEmail = `missing_legacy_${Date.now()}@test.local`;

  process.env.NODE_ENV = 'production';
  const prevSecret = process.env.JWT_SECRET;
  process.env.JWT_SECRET = 'phase5_production_test_secret_1234567890';

  try {
    await stubConnectedMongo(async () => {
      (UserModel as any).findById = () => ({
        select: () => ({ lean: async () => null }),
      });
      (UserModel as any).findOne = () => ({
        select: () => ({ lean: async () => null }),
      });

      const token = authService.issueToken({
        userId: fakeUserId,
        email: fakeEmail,
        role: 'user',
        tv: 0,
      });
      const decoded = authService.verifyToken(token);
      assert.ok(decoded);

      const status = await authService.verifySessionStateWithStatus(decoded!);
      assert.equal(status.active, false, 'Missing non-ObjectId user MUST fail closed in authoritative mode');
    });
  } finally {
    (UserModel as any).findById = origFindById;
    (UserModel as any).findOne = origFindOne;
    process.env.NODE_ENV = prevNodeEnv;
    if (prevSecret === undefined) delete process.env.JWT_SECRET;
    else process.env.JWT_SECRET = prevSecret;
  }
});

test('Phase 5 #7-#9: Authoritative MongoDB failures propagate HTTP 503 on delete, profile update, and deactivate', async () => {
  const email = `p5_mongo_fail_${Date.now()}@test.local`;
  const password = 'ValidPassword#2026';
  const passwordHash = await bcrypt.hash(password, 4);
  const userId = new mongoose.Types.ObjectId().toString();

  const origFindById = UserModel.findById;
  const origFindOne = UserModel.findOne;
  const origFindByIdAndUpdate = UserModel.findByIdAndUpdate;
  const origFindOneAndUpdate = UserModel.findOneAndUpdate;
  const origUpdateOne = UserModel.updateOne;
  const origFindByIdAndDelete = UserModel.findByIdAndDelete;
  const origTaskDeleteMany = TaskModel.deleteMany;
  const origRevoke = authService.revokeToken;

  try {
    dbService.saveUserAuth({
      id: userId,
      email,
      name: 'Mongo Fail User',
      passwordHash,
      role: 'user',
      authProvider: 'password',
      tokenVersion: 0,
      isDeactivated: false,
      createdAt: new Date().toISOString(),
    });
    const token = authService.issueToken({ userId, email, role: 'user', tv: 0 });
    const mongoLikeErr = Object.assign(new Error('MongoNetworkError: connection timed out'), {
      name: 'MongoNetworkError',
    });

    await stubConnectedMongo(async () => {
      const mockDoc = {
        _id: userId,
        email,
        role: 'user',
        authProvider: 'password',
        isDeactivated: false,
        tokenVersion: 0,
        passwordHash,
      };
      (UserModel as any).findById = () => ({
        select: () => ({ lean: async () => mockDoc }),
        lean: async () => mockDoc,
      });
      (UserModel as any).findOne = () => ({
        select: () => ({ lean: async () => mockDoc }),
        lean: async () => mockDoc,
      });
      (UserModel as any).findByIdAndUpdate = () => ({
        lean: async () => {
          throw mongoLikeErr;
        },
      });
      (UserModel as any).findOneAndUpdate = () => ({
        lean: async () => {
          throw mongoLikeErr;
        },
      });
      (UserModel as any).updateOne = async () => {
        throw mongoLikeErr;
      };
      (UserModel as any).findByIdAndDelete = async () => {
        throw mongoLikeErr;
      };
      (TaskModel as any).deleteMany = async () => {
        throw mongoLikeErr;
      };
      (authService as any).revokeToken = async () => {};

      await withServer(buildTestApp(), async (baseUrl) => {
        // #8 Profile update failure -> 503
        const profRes = await fetch(`${baseUrl}/api/auth/profile`, {
          method: 'PUT',
          headers: {
            Authorization: `Bearer ${token}`,
            'Content-Type': 'application/json',
            'X-Requested-With': 'XMLHttpRequest',
          },
          body: JSON.stringify({ name: 'Should Not Succeed' }),
        });
        assert.equal(profRes.status, 503);
        const profBody = await profRes.json();
        assert.equal(profBody.success, false);
        assert.equal(String(profBody.error || '').includes('MongoNetworkError'), false);
        assert.equal(String(profBody.error || '').includes('Authentication security'), false);

        // #9 Self-deactivation failure -> 503
        const deactRes = await fetch(`${baseUrl}/api/auth/deactivate`, {
          method: 'POST',
          headers: {
            Authorization: `Bearer ${token}`,
            'X-Requested-With': 'XMLHttpRequest',
          },
        });
        assert.equal(deactRes.status, 503);
        const deactBody = await deactRes.json();
        assert.equal(deactBody.success, false);
        assert.equal(String(deactBody.error || '').includes('Authentication security'), false);

        // #7 Account deletion failure -> 503 and local record preserved
        const delRes = await fetch(`${baseUrl}/api/auth/account`, {
          method: 'DELETE',
          headers: {
            Authorization: `Bearer ${token}`,
            'Content-Type': 'application/json',
            'X-Requested-With': 'XMLHttpRequest',
          },
          body: JSON.stringify({ password }),
        });
        assert.equal(delRes.status, 503);
        const delBody = await delRes.json();
        assert.equal(String(delBody.error || '').includes('Authentication security'), false);
        assert.ok(dbService.findUserById(userId), 'Local user record must not be pruned when authoritative Mongo deletion fails');
      });
    });
  } finally {
    (UserModel as any).findById = origFindById;
    (UserModel as any).findOne = origFindOne;
    (UserModel as any).findByIdAndUpdate = origFindByIdAndUpdate;
    (UserModel as any).findOneAndUpdate = origFindOneAndUpdate;
    (UserModel as any).updateOne = origUpdateOne;
    (UserModel as any).findByIdAndDelete = origFindByIdAndDelete;
    (TaskModel as any).deleteMany = origTaskDeleteMany;
    (authService as any).revokeToken = origRevoke;
    dbService.cascadePruneUserData([userId, email]);
  }
});

test('Phase 5 #10: GET /api/sync never invokes updateMany ownership reassignment', async () => {
  const adminEmail = `p5_admin_sync_${Date.now()}@test.local`;
  const userId = new mongoose.Types.ObjectId().toString();
  const origTaskUpdateMany = TaskModel.updateMany;
  const origHabitUpdateMany = HabitModel.updateMany;
  const origHcUpdateMany = HabitCompletionModel.updateMany;
  const origTcUpdateMany = TaskCompletionModel.updateMany;
  const origFocusUpdateMany = FocusSessionModel.updateMany;
  const origFindById = UserModel.findById;
  const origFindOne = UserModel.findOne;
  const origTaskFind = TaskModel.find;
  const origHabitFind = HabitModel.find;
  const origHcFind = HabitCompletionModel.find;
  const origTcFind = TaskCompletionModel.find;
  const origFocusFind = FocusSessionModel.find;
  const origCatFind = UserCategoryModel.find;
  const origMockFind = MockTestModel.find;
  const origRevFind = RevisionScheduleModel.find;

  let updateManyCalls = 0;
  const observedTaskFilters: any[] = [];

  try {
    const token = authService.issueToken({ userId, email: adminEmail, role: 'admin', tv: 0 });

    const failOnUpdateMany = async () => {
      updateManyCalls += 1;
      throw new Error('GET /api/sync must never call updateMany!');
    };

    await stubConnectedMongo(async () => {
      (TaskModel as any).updateMany = failOnUpdateMany;
      (HabitModel as any).updateMany = failOnUpdateMany;
      (HabitCompletionModel as any).updateMany = failOnUpdateMany;
      (TaskCompletionModel as any).updateMany = failOnUpdateMany;
      (FocusSessionModel as any).updateMany = failOnUpdateMany;

      const adminDoc = {
        _id: userId,
        email: adminEmail,
        role: 'admin',
        isDeactivated: false,
        tokenVersion: 0,
        customCategories: [],
      };
      const adminQuery: any = {
        select: () => adminQuery,
        lean: async () => adminDoc,
      };
      (UserModel as any).findById = () => adminQuery;
      (UserModel as any).findOne = () => adminQuery;

      const emptyFind = (record?: any[]) => (filter: any) => {
        if (record) record.push(filter);
        const queryChain: any = {
          select: () => queryChain,
          sort: () => queryChain,
          lean: async () => [],
        };
        return queryChain;
      };
      (TaskModel as any).find = emptyFind(observedTaskFilters);
      (HabitModel as any).find = emptyFind();
      (HabitCompletionModel as any).find = emptyFind();
      (TaskCompletionModel as any).find = emptyFind();
      (FocusSessionModel as any).find = emptyFind();
      (UserCategoryModel as any).find = emptyFind();
      (MockTestModel as any).find = emptyFind();
      (RevisionScheduleModel as any).find = emptyFind();

      await withServer(buildTestApp(), async (baseUrl) => {
        const res = await fetch(`${baseUrl}/api/sync`, {
          headers: { Authorization: `Bearer ${token}` },
        });
        assert.equal(res.status, 200);
        assert.equal(updateManyCalls, 0, 'GET /api/sync must never mutate ownership via updateMany');
        assert.ok(observedTaskFilters.length >= 1);
        assert.deepEqual(observedTaskFilters[0], { userId });
      });
    });
  } finally {
    (TaskModel as any).updateMany = origTaskUpdateMany;
    (HabitModel as any).updateMany = origHabitUpdateMany;
    (HabitCompletionModel as any).updateMany = origHcUpdateMany;
    (TaskCompletionModel as any).updateMany = origTcUpdateMany;
    (FocusSessionModel as any).updateMany = origFocusUpdateMany;
    (UserModel as any).findById = origFindById;
    (UserModel as any).findOne = origFindOne;
    (TaskModel as any).find = origTaskFind;
    (HabitModel as any).find = origHabitFind;
    (HabitCompletionModel as any).find = origHcFind;
    (TaskCompletionModel as any).find = origTcFind;
    (FocusSessionModel as any).find = origFocusFind;
    (UserCategoryModel as any).find = origCatFind;
    (MockTestModel as any).find = origMockFind;
    (RevisionScheduleModel as any).find = origRevFind;
  }
});

test('Phase 5 #11-#12: Strict CSRF full-origin check (protocol/port mismatch, missing X-Requested-With) and valid same-origin acceptance', async () => {
  const email = `p5_csrf_${Date.now()}@test.local`;
  const prevNodeEnv = process.env.NODE_ENV;
  let userId = '';

  try {
    await withServer(buildTestApp(), async (baseUrl) => {
      const regRes = await fetch(`${baseUrl}/api/auth/register`, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json', 'X-Requested-With': 'XMLHttpRequest' },
        body: JSON.stringify({ email, password: 'CsrfStrongPassword#1', name: 'CSRF User' }),
      });
      assert.equal(regRes.status, 201);
      const cookiePair = extractCookiePair(regRes.headers.get('set-cookie'));
      const regBody = await regRes.json();
      userId = regBody.user.userId;

      const parsed = new URL(baseUrl);

      // Missing X-Requested-With on cookie-authenticated JSON mutation -> 403
      const missingHeaderRes = await fetch(`${baseUrl}/api/tasks`, {
        method: 'POST',
        headers: {
          Cookie: cookiePair,
          Origin: baseUrl,
          'Content-Type': 'application/json',
        },
        body: JSON.stringify({ title: 'No custom header' }),
      });
      assert.equal(missingHeaderRes.status, 403);

      // Port mismatch -> 403
      const wrongPortRes = await fetch(`${baseUrl}/api/tasks`, {
        method: 'POST',
        headers: {
          Cookie: cookiePair,
          Origin: `http://127.0.0.1:${Number(parsed.port) + 1}`,
          'X-Requested-With': 'XMLHttpRequest',
          'Content-Type': 'application/json',
        },
        body: JSON.stringify({ title: 'Wrong port' }),
      });
      assert.equal(wrongPortRes.status, 403);

      // Protocol mismatch in production -> 403
      process.env.NODE_ENV = 'production';
      const wrongProtoRes = await fetch(`${baseUrl}/api/tasks`, {
        method: 'POST',
        headers: {
          Cookie: cookiePair,
          Origin: `http://${parsed.host}`,
          'X-Forwarded-Proto': 'https',
          'X-Requested-With': 'XMLHttpRequest',
          'Content-Type': 'application/json',
        },
        body: JSON.stringify({ title: 'Protocol downgrade' }),
      });
      assert.equal(wrongProtoRes.status, 403);
      process.env.NODE_ENV = prevNodeEnv;

      // Valid same-origin request with X-Requested-With -> 201
      const okRes = await fetch(`${baseUrl}/api/tasks`, {
        method: 'POST',
        headers: {
          Cookie: cookiePair,
          Origin: baseUrl,
          'X-Requested-With': 'XMLHttpRequest',
          'Content-Type': 'application/json',
        },
        body: JSON.stringify({
          id: 'p5_csrf_ok_task',
          title: 'Same-origin OK',
          category: 'Study',
          scheduledDate: getTodayISTStr(),
        }),
      });
      assert.equal(okRes.status, 201);
    });
  } finally {
    process.env.NODE_ENV = prevNodeEnv;
    if (userId) dbService.cascadePruneUserData([userId, email]);
  }
});

test('Phase 5 #13: Focus session validation rejects invalid calendar dates, future dates, and malformed/oversized IDs', async () => {
  const email = `p5_focus_${Date.now()}@test.local`;
  let userId = '';

  try {
    await withServer(buildTestApp(), async (baseUrl) => {
      const regRes = await fetch(`${baseUrl}/api/auth/register`, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json', 'X-Requested-With': 'XMLHttpRequest' },
        body: JSON.stringify({ email, password: 'FocusStrongPassword#1', name: 'Focus User' }),
      });
      const regBody = await regRes.json();
      userId = regBody.user.userId;
      const token = regBody.token as string;
      const tomorrow = addDaysToDateKey(getTodayISTStr(), 1);

      const invalidPayloads = [
        { label: 'invalid Feb 30', body: { id: 'f_bad1', date: '2025-02-30', actualSecondsSpent: 60 } },
        { label: 'invalid month', body: { id: 'f_bad2', date: '2099-99-99', actualSecondsSpent: 60 } },
        { label: 'future date', body: { id: 'f_bad3', date: tomorrow, actualSecondsSpent: 60 } },
        { label: 'oversized ID', body: { id: 'a'.repeat(129), date: getTodayISTStr(), actualSecondsSpent: 60 } },
        { label: 'unsafe ID chars', body: { id: '../escape$id', date: getTodayISTStr(), actualSecondsSpent: 60 } },
      ];

      for (const item of invalidPayloads) {
        const res = await fetch(`${baseUrl}/api/focus`, {
          method: 'POST',
          headers: {
            Authorization: `Bearer ${token}`,
            'Content-Type': 'application/json',
            'X-Requested-With': 'XMLHttpRequest',
          },
          body: JSON.stringify(item.body),
        });
        assert.equal(res.status, 400, `Expected 400 for ${item.label}, got ${res.status}`);
      }
    });
  } finally {
    if (userId) dbService.cascadePruneUserData([userId, email]);
  }
});

test('Phase 5 #14: Toggling a non-existent habit returns 404 while owned habit toggles cleanly', async () => {
  const email = `p5_habit_${Date.now()}@test.local`;
  let userId = '';

  try {
    await withServer(buildTestApp(), async (baseUrl) => {
      const regRes = await fetch(`${baseUrl}/api/auth/register`, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json', 'X-Requested-With': 'XMLHttpRequest' },
        body: JSON.stringify({ email, password: 'HabitStrongPassword#1', name: 'Habit User' }),
      });
      const regBody = await regRes.json();
      userId = regBody.user.userId;
      const token = regBody.token as string;
      const today = getTodayISTStr();

      // Non-existent habit -> 404
      const missingRes = await fetch(`${baseUrl}/api/habits/does_not_exist_123/toggle`, {
        method: 'POST',
        headers: {
          Authorization: `Bearer ${token}`,
          'Content-Type': 'application/json',
          'X-Requested-With': 'XMLHttpRequest',
        },
        body: JSON.stringify({ date: today, completed: true }),
      });
      assert.equal(missingRes.status, 404);

      // Create habit then toggle -> 200
      const createRes = await fetch(`${baseUrl}/api/habits`, {
        method: 'POST',
        headers: {
          Authorization: `Bearer ${token}`,
          'Content-Type': 'application/json',
          'X-Requested-With': 'XMLHttpRequest',
        },
        body: JSON.stringify({
          id: 'p5_owned_habit',
          name: 'Daily Reading',
          category: 'Study',
          targetDaysPerWeek: 7,
        }),
      });
      assert.equal(createRes.status, 201);

      const toggleRes = await fetch(`${baseUrl}/api/habits/p5_owned_habit/toggle`, {
        method: 'POST',
        headers: {
          Authorization: `Bearer ${token}`,
          'Content-Type': 'application/json',
          'X-Requested-With': 'XMLHttpRequest',
        },
        body: JSON.stringify({ date: today, completed: true }),
      });
      assert.equal(toggleRes.status, 200);
    });
  } finally {
    if (userId) dbService.cascadePruneUserData([userId, email]);
  }
});

test('Phase 5 #15-#16: Active user metric does not fabricate 1, and HTTP 500 responses hide internal error details', async () => {
  // #15: Admin metrics with zero activity today returns 0
  const adminEmail = `p5_metrics_${Date.now()}@test.local`;
  const userId = new mongoose.Types.ObjectId().toString();
  const origFindById = UserModel.findById;
  const origUserCount = UserModel.countDocuments;
  const origTaskCount = TaskModel.countDocuments;
  const origHabitCount = HabitModel.countDocuments;
  const origFocusAgg = FocusSessionModel.aggregate;
  const origTcDistinct = TaskCompletionModel.distinct;
  const origHcDistinct = HabitCompletionModel.distinct;
  const origFocusDistinct = FocusSessionModel.distinct;

  try {
    const adminToken = authService.issueToken({ userId, email: adminEmail, role: 'admin', tv: 0 });

    await stubConnectedMongo(async () => {
      (UserModel as any).findById = () => ({
        select: () => ({
          lean: async () => ({ _id: userId, email: adminEmail, role: 'admin', isDeactivated: false, tokenVersion: 0 }),
        }),
      });
      (UserModel as any).countDocuments = async () => 5;
      (TaskModel as any).countDocuments = async () => 0;
      (HabitModel as any).countDocuments = async () => 0;
      (FocusSessionModel as any).aggregate = async () => [];
      (TaskCompletionModel as any).distinct = async () => [];
      (HabitCompletionModel as any).distinct = async () => [];
      (FocusSessionModel as any).distinct = async () => [];

      await withServer(buildTestApp(), async (baseUrl) => {
        const metricsRes = await fetch(`${baseUrl}/api/admin/metrics`, {
          headers: { Authorization: `Bearer ${adminToken}` },
        });
        assert.equal(metricsRes.status, 200);
        const body = await metricsRes.json();
        assert.equal(body.metrics.activeUsersToday, 0, 'activeUsersToday must be 0 when no activity occurred today');
      });

      // #16: Simulated internal error with secret string must NOT leak in response body
      const origTaskFind = TaskModel.find;
      (TaskModel as any).find = () => {
        throw new Error('SECRET_DB_PASSWORD_LEAK_XYZ');
      };
      try {
        await withServer(buildTestApp(), async (baseUrl) => {
          const errRes = await fetch(`${baseUrl}/api/tasks`, {
            headers: { Authorization: `Bearer ${adminToken}` },
          });
          assert.ok(errRes.status === 500 || errRes.status === 503, `Expected 500 or 503, got ${errRes.status}`);
          const errText = await errRes.text();
          assert.equal(errText.includes('SECRET_DB_PASSWORD_LEAK_XYZ'), false);
          assert.equal(errText.includes('stack'), false);
        });
      } finally {
        (TaskModel as any).find = origTaskFind;
      }
    });
  } finally {
    (UserModel as any).findById = origFindById;
    (UserModel as any).countDocuments = origUserCount;
    (TaskModel as any).countDocuments = origTaskCount;
    (HabitModel as any).countDocuments = origHabitCount;
    (FocusSessionModel as any).aggregate = origFocusAgg;
    (TaskCompletionModel as any).distinct = origTcDistinct;
    (HabitCompletionModel as any).distinct = origHcDistinct;
    (FocusSessionModel as any).distinct = origFocusDistinct;
    if (userId) dbService.cascadePruneUserData([userId, adminEmail]);
  }
});

test('Phase 5 #17-#18: 8-char minimum password policy, XSS-safe JSON/headers, and strict CORS/origin policy', async () => {
  const email = `p5_pw_${Date.now()}@test.local`;
  let userId = '';

  try {
    await withServer(buildTestApp(), async (baseUrl) => {
      // #17: 7-char password rejected on register
      const shortReg = await fetch(`${baseUrl}/api/auth/register`, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json', 'X-Requested-With': 'XMLHttpRequest' },
        body: JSON.stringify({ email, password: '1234567', name: 'Short Pw' }),
      });
      assert.equal(shortReg.status, 400);

      // 8-char password accepted
      const okReg = await fetch(`${baseUrl}/api/auth/register`, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json', 'X-Requested-With': 'XMLHttpRequest' },
        body: JSON.stringify({ email, password: '12345678', name: 'Valid Pw' }),
      });
      assert.equal(okReg.status, 201);
      const regBody = await okReg.json();
      userId = regBody.user.userId;
      const token = regBody.token as string;

      // 7-char password rejected on change-password
      const shortChange = await fetch(`${baseUrl}/api/auth/change-password`, {
        method: 'POST',
        headers: {
          Authorization: `Bearer ${token}`,
          'Content-Type': 'application/json',
          'X-Requested-With': 'XMLHttpRequest',
        },
        body: JSON.stringify({
          currentPassword: '12345678',
          newPassword: 'abcdefg',
          confirmPassword: 'abcdefg',
        }),
      });
      assert.equal(shortChange.status, 400);

      // #18: XSS payload returned as JSON with nosniff + CSP, never wildcard CORS
      const xssPayload = '<script>alert("xss")</script>';
      const xssRes = await fetch(`${baseUrl}/api/tasks`, {
        method: 'POST',
        headers: {
          Authorization: `Bearer ${token}`,
          Origin: baseUrl,
          'Content-Type': 'application/json',
          'X-Requested-With': 'XMLHttpRequest',
        },
        body: JSON.stringify({
          id: 'p5_xss_task',
          title: xssPayload,
          category: 'Study',
          scheduledDate: getTodayISTStr(),
        }),
      });
      assert.equal(xssRes.status, 201);
      assert.match(xssRes.headers.get('content-type') || '', /application\/json/i);
      assert.equal(xssRes.headers.get('x-content-type-options'), 'nosniff');
      assert.ok(xssRes.headers.get('content-security-policy')?.includes("default-src 'self'"));
      assert.notEqual(xssRes.headers.get('access-control-allow-origin'), '*');
    });
  } finally {
    if (userId) dbService.cascadePruneUserData([userId, email]);
  }
});
