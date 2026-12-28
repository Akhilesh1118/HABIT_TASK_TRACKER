import { describe, it, after } from 'node:test';
import assert from 'node:assert/strict';
import express from 'express';
import cookieParser from 'cookie-parser';
import { AddressInfo } from 'node:net';
import { buildSplitFocusSessions } from '../src/utils/focusMidnightSplit.ts';
import { deduplicateFocusSessions } from '../src/utils/focusSessionAggregation.ts';
import { getCookieFromRequest, requireAuthOrCronSecret } from '../server/middleware/authMiddleware.ts';
import { taskRouter } from '../server/routes/taskRoutes.ts';
import { habitRouter } from '../server/routes/habitRoutes.ts';
import { focusRouter } from '../server/routes/focusRoutes.ts';
import { adminRouter } from '../server/routes/adminRoutes.ts';
import { authService } from '../server/services/authService.ts';
import { dbService } from '../server/services/dbService.ts';
import { getCurrentIST } from '../shared/timeUtils.ts';
import type { FocusSession } from '../src/types.ts';

function startTestApp(mount: (app: express.Express) => void): Promise<{ baseUrl: string; close: () => Promise<void> }> {
  const app = express();
  app.use(express.json());
  app.use(cookieParser());
  mount(app);
  return new Promise((resolve) => {
    const server = app.listen(0, '127.0.0.1', () => {
      const { port } = server.address() as AddressInfo;
      resolve({
        baseUrl: `http://127.0.0.1:${port}`,
        close: () => new Promise<void>((done) => server.close(() => done())),
      });
    });
  });
}

describe('Master Audit Hardening & Bug Fixes', () => {
  const createdUsers: string[] = [];

  it('buildSplitFocusSessions preserves tags on single-day and midnight-crossing segments', () => {
    // Single-day interval
    const singleStart = Date.parse('2026-05-10T04:00:00.000Z'); // 09:30 IST
    const singleEnd = Date.parse('2026-05-10T04:30:00.000Z'); // 10:00 IST
    const single = buildSplitFocusSessions({
      parentSessionId: 'foc_tag_single',
      intervals: [{ startMs: singleStart, endMs: singleEnd }],
      metadata: {
        taskTitle: 'Polity Notes',
        mode: '25/5',
        targetFocusMinutes: 30,
        wasCompletedNaturally: true,
        notes: 'Finished Articles 12-35',
        tags: ['Deep Work', 'Revision'],
      },
    });
    assert.equal(single.length, 1);
    assert.deepEqual(single[0].tags, ['Deep Work', 'Revision']);
    assert.equal(single[0].notes, 'Finished Articles 12-35');

    // Midnight-crossing interval in IST (23:30 IST -> 00:30 IST next day)
    const crossStart = Date.parse('2026-05-10T18:00:00.000Z');
    const crossEnd = Date.parse('2026-05-10T19:00:00.000Z');
    const split = buildSplitFocusSessions({
      parentSessionId: 'foc_tag_split',
      intervals: [{ startMs: crossStart, endMs: crossEnd }],
      metadata: {
        taskTitle: 'Quant Practice',
        mode: '50/10',
        targetFocusMinutes: 60,
        wasCompletedNaturally: true,
        tags: ['Practice'],
      },
    });
    assert.equal(split.length, 2);
    assert.deepEqual(split[0].tags, ['Practice']);
    assert.deepEqual(split[1].tags, ['Practice']);
  });

  it('deduplicateFocusSessions preserves notes and unions unique tags case-insensitively', () => {
    const a: FocusSession = {
      id: 'foc_merge_1',
      taskTitle: 'English RC',
      mode: '25/5',
      targetFocusMinutes: 25,
      actualSecondsSpent: 1500,
      date: '2026-05-10',
      startedAt: '2026-05-10T10:00:00.000Z',
      completedAt: '2026-05-10T10:25:00.000Z',
      wasCompletedNaturally: true,
      notes: 'Good pacing',
      tags: ['Reading', 'Practice'],
    };
    const b: FocusSession = {
      ...a,
      actualSecondsSpent: 1800,
      completedAt: '2026-05-10T10:30:00.000Z',
      notes: undefined,
      tags: ['practice', 'Mock Test'],
    };
    const merged = deduplicateFocusSessions([a, b]);
    assert.equal(merged.length, 1);
    assert.equal(merged[0].actualSecondsSpent, 1800);
    assert.equal(merged[0].notes, 'Good pacing');
    assert.deepEqual(merged[0].tags, ['Practice', 'Mock Test', 'Reading']);
  });

  it('getCookieFromRequest safely handles malformed percent-encoding without throwing URIError', () => {
    const fakeReq = { headers: { cookie: 'auth_token=%E0%A4%A; other=ok' } } as any;
    assert.equal(getCookieFromRequest(fakeReq, 'auth_token'), null);
    assert.equal(getCookieFromRequest(fakeReq, 'other'), 'ok');
    assert.equal(getCookieFromRequest(fakeReq, 'a.*b'), null);
  });

  it('requireAuthOrCronSecret validates CRON_SECRET safely including mismatched lengths', async () => {
    const prev = process.env.CRON_SECRET;
    process.env.CRON_SECRET = 'super_secret_cron_value_12345';
    try {
      let nextCalled = false;
      const okReq = { headers: { authorization: 'Bearer super_secret_cron_value_12345' }, query: {} } as any;
      const okRes = { status: () => okRes, json: () => okRes } as any;
      await requireAuthOrCronSecret(okReq, okRes, () => {
        nextCalled = true;
      });
      assert.equal(nextCalled, true);

      let statusCode = 0;
      const badReq = { headers: { authorization: 'Bearer short' }, query: {} } as any;
      const badRes = {
        status(code: number) {
          statusCode = code;
          return badRes;
        },
        json() {
          return badRes;
        },
      } as any;
      let badNext = false;
      await requireAuthOrCronSecret(badReq, badRes, () => {
        badNext = true;
      });
      assert.equal(badNext, false);
      assert.equal(statusCode, 401);
    } finally {
      if (prev === undefined) delete process.env.CRON_SECRET;
      else process.env.CRON_SECRET = prev;
    }
  });

  it('task, habit, and focus routes reject dot-notation, invalid dates, and orphan habit completions', async () => {
    const email = `audit_hardening_${Date.now()}@example.com`;
    const reg = await authService.register(email, 'AuditPass2026!', 'Audit User', '127.0.0.1');
    assert.equal(reg.success, true);
    const token = reg.token!;
    const userId = reg.user!.userId;
    createdUsers.push(userId);
    const authHeaders = {
      'Content-Type': 'application/json',
      Authorization: `Bearer ${token}`,
    };
    const today = getCurrentIST().dateStr;

    const srv = await startTestApp((app) => {
      app.use('/api/tasks', taskRouter);
      app.use('/api/habits', habitRouter);
      app.use('/api/focus', focusRouter);
    });

    try {
      // 1. Create a task and test dot-notation stripping + invalid date rejection
      const createTaskRes = await fetch(`${srv.baseUrl}/api/tasks`, {
        method: 'POST',
        headers: authHeaders,
        body: JSON.stringify({ title: 'Audit Task', category: 'Personal Learning', scheduledDate: today }),
      });
      assert.equal(createTaskRes.status, 201);
      const { task } = (await createTaskRes.json()) as any;

      const badDateRes = await fetch(`${srv.baseUrl}/api/tasks/${encodeURIComponent(task.id)}`, {
        method: 'PUT',
        headers: authHeaders,
        body: JSON.stringify({ scheduledDate: '2026-99-99' }),
      });
      assert.equal(badDateRes.status, 400);

      const dotKeyRes = await fetch(`${srv.baseUrl}/api/tasks/${encodeURIComponent(task.id)}`, {
        method: 'PUT',
        headers: authHeaders,
        body: JSON.stringify({ title: 'Updated Audit Task', 'nested.injected': 'bad', userId: 'attacker' }),
      });
      assert.equal(dotKeyRes.status, 200);
      const updatedTaskJson = (await dotKeyRes.json()) as any;
      assert.equal(updatedTaskJson.task.title, 'Updated Audit Task');
      assert.equal(updatedTaskJson.task['nested.injected'], undefined);
      assert.equal(updatedTaskJson.task.userId, userId);

      // 2. Cross-user habit toggle -> 404 (no foreign collision), while offline-first own-habit toggle -> 200
      const otherEmail = `audit_other_${Date.now()}@example.com`;
      const otherReg = await authService.register(otherEmail, 'OtherPass2026!', 'Other User', '127.0.0.1');
      assert.equal(otherReg.success, true);
      const otherUserId = otherReg.user!.userId;
      createdUsers.push(otherUserId);
      try {
        const createOtherHabitRes = await fetch(`${srv.baseUrl}/api/habits`, {
          method: 'POST',
          headers: {
            'Content-Type': 'application/json',
            Authorization: `Bearer ${otherReg.token!}`,
          },
          body: JSON.stringify({ id: 'habit_foreign_guard_1', name: 'Other Habit', category: 'Personal Learning' }),
        });
        assert.equal(createOtherHabitRes.status, 201);

        const foreignToggleRes = await fetch(`${srv.baseUrl}/api/habits/habit_foreign_guard_1/toggle`, {
          method: 'POST',
          headers: authHeaders,
          body: JSON.stringify({ date: today, completed: true }),
        });
        assert.equal(foreignToggleRes.status, 404);
        assert.equal(
          dbService.getHabitCompletions(userId).some((c) => c.habitId === 'habit_foreign_guard_1'),
          false
        );
      } finally {
        dbService.cascadePruneUserData([otherUserId, otherEmail]);
      }

      const nonexistentToggleRes = await fetch(`${srv.baseUrl}/api/habits/local_unsynced_habit_1/toggle`, {
        method: 'POST',
        headers: authHeaders,
        body: JSON.stringify({ date: today, completed: true }),
      });
      assert.equal(nonexistentToggleRes.status, 404);
      assert.equal(
        dbService.getHabitCompletions(userId).some((c) => c.habitId === 'local_unsynced_habit_1'),
        false
      );

      // 3. GET /api/focus?date=invalid -> 400; valid -> 200
      const badFocusRes = await fetch(`${srv.baseUrl}/api/focus?date=not-a-date`, {
        headers: authHeaders,
      });
      assert.equal(badFocusRes.status, 400);

      const okFocusRes = await fetch(`${srv.baseUrl}/api/focus?date=${today}`, {
        headers: authHeaders,
      });
      assert.equal(okFocusRes.status, 200);
    } finally {
      await srv.close();
      dbService.cascadePruneUserData([userId, email]);
    }
  });

  it('GET /api/admin/users clamps negative page and oversized limit parameters', async () => {
    const email = `audit_admin_${Date.now()}@example.com`;
    const reg = await authService.register(email, 'AdminPass2026!', 'Audit Admin', '127.0.0.1');
    assert.equal(reg.success, true);
    const userId = reg.user!.userId;
    createdUsers.push(userId);
    const localUser = dbService.findUserById(userId);
    assert.ok(localUser);
    dbService.saveUserAuth({ ...localUser, role: 'admin' });
    const adminToken = authService.issueToken({ userId, email, name: 'Audit Admin', role: 'admin', tv: 0 });

    const srv = await startTestApp((app) => {
      app.use('/api/admin', adminRouter);
    });

    try {
      const res = await fetch(`${srv.baseUrl}/api/admin/users?page=-5&limit=99999`, {
        headers: { Authorization: `Bearer ${adminToken}` },
      });
      assert.equal(res.status, 200);
      const data = (await res.json()) as any;
      assert.equal(data.page, 1);
      assert.ok(Array.isArray(data.users) && data.users.length <= 100);
    } finally {
      await srv.close();
      dbService.cascadePruneUserData([userId, email]);
    }
  });

  it('authService.loginWithGoogle handles network failure and invalid claims gracefully', async () => {
    const prevClientId = process.env.GOOGLE_CLIENT_ID;
    const prevFetch = globalThis.fetch;
    process.env.GOOGLE_CLIENT_ID = 'test-google-client-id';

    try {
      // Missing exp claim -> 401
      globalThis.fetch = async () =>
        new Response(
          JSON.stringify({
            aud: 'test-google-client-id',
            iss: 'https://accounts.google.com',
            email: 'googleuser@example.com',
            email_verified: true,
          }),
          { status: 200, headers: { 'Content-Type': 'application/json' } }
        );
      const missingExp = await authService.loginWithGoogle('fake-token', '127.0.0.1');
      assert.equal(missingExp.success, false);
      assert.equal(missingExp.statusCode, 401);

      // Invalid issuer -> 401
      globalThis.fetch = async () =>
        new Response(
          JSON.stringify({
            aud: 'test-google-client-id',
            iss: 'https://evil.example.com',
            email: 'googleuser@example.com',
            email_verified: true,
            exp: String(Math.floor(Date.now() / 1000) + 3600),
          }),
          { status: 200, headers: { 'Content-Type': 'application/json' } }
        );
      const badIssuer = await authService.loginWithGoogle('fake-token', '127.0.0.1');
      assert.equal(badIssuer.success, false);
      assert.equal(badIssuer.statusCode, 401);

      // Network timeout/error -> 503 (never throws unhandled error)
      globalThis.fetch = async () => {
        throw new Error('network down');
      };
      const netErr = await authService.loginWithGoogle('fake-token', '127.0.0.1');
      assert.equal(netErr.success, false);
      assert.equal(netErr.statusCode, 503);
    } finally {
      globalThis.fetch = prevFetch;
      if (prevClientId === undefined) delete process.env.GOOGLE_CLIENT_ID;
      else process.env.GOOGLE_CLIENT_ID = prevClientId;
    }
  });

  after(() => {
    for (const id of createdUsers) {
      try {
        dbService.cascadePruneUserData([id]);
      } catch {
        // ignore cleanup errors
      }
    }
  });
});
