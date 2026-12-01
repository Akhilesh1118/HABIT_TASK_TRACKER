import test from 'node:test';
import assert from 'node:assert/strict';
import http from 'node:http';
import express from 'express';
import cookieParser from 'cookie-parser';
import { authService } from '../server/services/authService.ts';
import { dbService, getTodayISTStr } from '../server/services/dbService.ts';
import { taskRouter } from '../server/routes/taskRoutes.ts';
import tasksVercelHandler from '../api/tasks.ts';
import { habitRouter } from '../server/routes/habitRoutes.ts';
import habitsVercelHandler from '../api/habits.ts';
import { focusRouter } from '../server/routes/focusRoutes.ts';
import focusVercelHandler from '../api/focus.ts';
import { syncRouter } from '../server/routes/syncRoutes.ts';
import syncVercelHandler from '../api/sync.ts';
import { authRouter } from '../server/routes/authRoutes.ts';
import authVercelHandler from '../api/auth.ts';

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

function makeAuthToken(userId: string, email: string, name = 'Phase2 Tester') {
  return authService.issueToken({ userId, email, name, role: 'user' });
}

test('Module 1 (Tasks): local Express router and Vercel serverless wrapper share identical CRUD, validation, auth, isolation, and rewrite behavior', async () => {
  const userA = `usr_p2_tasks_a_${Date.now()}`;
  const userB = `usr_p2_tasks_b_${Date.now()}`;
  const tokenA = makeAuthToken(userA, `${userA}@test.local`);
  const tokenB = makeAuthToken(userB, `${userB}@test.local`);
  const today = getTodayISTStr();

  const expressApp = express();
  expressApp.use(express.json());
  expressApp.use(cookieParser());
  expressApp.use('/api/tasks', taskRouter);

  const runSuite = async (baseUrl: string, useVercelRewrites: boolean, prefix: string) => {
    // 1. Unauthenticated request -> 401
    const unauthRes = await fetch(`${baseUrl}/api/tasks`);
    assert.equal(unauthRes.status, 401);

    // 2. Malformed JSON -> 400
    const badJsonRes = await fetch(`${baseUrl}/api/tasks`, {
      method: 'POST',
      headers: {
        Authorization: `Bearer ${tokenA}`,
        'Content-Type': 'application/json',
      },
      body: '{invalid-json',
    });
    assert.equal(badJsonRes.status, 400);

    // 3. Input validation (reject non-string title / NoSQL object injection)
    const badTitleRes = await fetch(`${baseUrl}/api/tasks`, {
      method: 'POST',
      headers: {
        Authorization: `Bearer ${tokenA}`,
        'Content-Type': 'application/json',
      },
      body: JSON.stringify({ title: { $ne: '' }, category: 'Study' }),
    });
    assert.equal(badTitleRes.status, 400);

    // 4. Create task via POST /api/tasks
    const taskId = `${prefix}_task_1`;
    const createRes = await fetch(`${baseUrl}/api/tasks`, {
      method: 'POST',
      headers: {
        Authorization: `Bearer ${tokenA}`,
        'Content-Type': 'application/json',
      },
      body: JSON.stringify({
        id: taskId,
        title: 'Revise Constitutional Articles',
        category: 'Polity',
        scheduledDate: today,
      }),
    });
    assert.equal(createRes.status, 201);
    const createdBody = await createRes.json();
    assert.equal(createdBody.success, true);
    assert.equal(createdBody.task.id, taskId);
    assert.equal(createdBody.task.userId, userA);

    // 5. User B isolation: cannot see or delete User A's task
    const listBRes = await fetch(`${baseUrl}/api/tasks`, {
      headers: { Authorization: `Bearer ${tokenB}` },
    });
    assert.equal(listBRes.status, 200);
    const listBBody = await listBRes.json();
    assert.equal(listBBody.tasks.some((t: any) => t.id === taskId), false);

    const deleteUrl = useVercelRewrites
      ? `${baseUrl}/api/tasks?id=${encodeURIComponent(taskId)}`
      : `${baseUrl}/api/tasks/${encodeURIComponent(taskId)}`;
    const delBRes = await fetch(deleteUrl, {
      method: 'DELETE',
      headers: { Authorization: `Bearer ${tokenB}` },
    });
    assert.equal(delBRes.status, 404);

    // 6. PUT /api/tasks/:id strips dangerous keys and updates title
    const updateUrl = useVercelRewrites
      ? `${baseUrl}/api/tasks?id=${encodeURIComponent(taskId)}`
      : `${baseUrl}/api/tasks/${encodeURIComponent(taskId)}`;
    const putRes = await fetch(updateUrl, {
      method: 'PUT',
      headers: {
        Authorization: `Bearer ${tokenA}`,
        'Content-Type': 'application/json',
      },
      body: JSON.stringify({
        title: 'Revise Fundamental Rights',
        $set: { hacked: true },
        userId: userB,
      }),
    });
    assert.equal(putRes.status, 200);
    const putBody = await putRes.json();
    assert.equal(putBody.task.title, 'Revise Fundamental Rights');
    assert.equal(putBody.task.userId, userA);
    assert.equal('$set' in putBody.task, false);

    // 7. PATCH /api/tasks/:id/complete (including Vercel ?id=...&action=complete rewrite)
    const completeUrl = useVercelRewrites
      ? `${baseUrl}/api/tasks?id=${encodeURIComponent(taskId)}&action=complete`
      : `${baseUrl}/api/tasks/${encodeURIComponent(taskId)}/complete`;
    const compRes = await fetch(completeUrl, {
      method: 'PATCH',
      headers: {
        Authorization: `Bearer ${tokenA}`,
        'Content-Type': 'application/json',
      },
      body: JSON.stringify({ completed: true, date: today }),
    });
    assert.equal(compRes.status, 200);
    const compBody = await compRes.json();
    assert.equal(compBody.success, true);
    assert.equal(compBody.completion.completed, true);
    assert.equal(compBody.task.completed, true);

    // 8. Reject non-today completion date
    const pastCompRes = await fetch(completeUrl, {
      method: 'PATCH',
      headers: {
        Authorization: `Bearer ${tokenA}`,
        'Content-Type': 'application/json',
      },
      body: JSON.stringify({ completed: true, date: '2020-01-01' }),
    });
    assert.equal(pastCompRes.status, 400);

    // 9. Concurrent creates preserve both tasks
    const [c1, c2] = await Promise.all([
      fetch(`${baseUrl}/api/tasks`, {
        method: 'POST',
        headers: { Authorization: `Bearer ${tokenA}`, 'Content-Type': 'application/json' },
        body: JSON.stringify({ id: `${prefix}_conc_1`, title: 'Concurrent 1', category: 'Study', scheduledDate: today }),
      }),
      fetch(`${baseUrl}/api/tasks`, {
        method: 'POST',
        headers: { Authorization: `Bearer ${tokenA}`, 'Content-Type': 'application/json' },
        body: JSON.stringify({ id: `${prefix}_conc_2`, title: 'Concurrent 2', category: 'Study', scheduledDate: today }),
      }),
    ]);
    assert.equal(c1.status, 201);
    assert.equal(c2.status, 201);

    // 10. GET returns created tasks
    const listARes = await fetch(`${baseUrl}/api/tasks`, {
      headers: { Authorization: `Bearer ${tokenA}` },
    });
    assert.equal(listARes.status, 200);
    const listABody = await listARes.json();
    const ids = new Set(listABody.tasks.map((t: any) => t.id));
    assert.ok(ids.has(taskId));
    assert.ok(ids.has(`${prefix}_conc_1`));
    assert.ok(ids.has(`${prefix}_conc_2`));

    // 11. DELETE removes task cleanly
    const delARes = await fetch(deleteUrl, {
      method: 'DELETE',
      headers: { Authorization: `Bearer ${tokenA}` },
    });
    assert.equal(delARes.status, 200);
    const delABody = await delARes.json();
    assert.equal(delABody.success, true);
  };

  try {
    await withServer(expressApp, (baseUrl) => runSuite(baseUrl, false, 'exp'));
    await withServer(
      (req, res) => {
        void tasksVercelHandler(req as any, res as any);
      },
      (baseUrl) => runSuite(baseUrl, true, 'vcl')
    );
  } finally {
    dbService.syncTasks([], userA);
    dbService.syncTaskCompletions([], userA);
    dbService.syncTasks([], userB);
    dbService.syncTaskCompletions([], userB);
  }
});

test('Module 2 (Habits): local Express router and Vercel serverless wrapper share identical CRUD, completions, toggle, validation, isolation, and rewrite behavior', async () => {
  const userA = `usr_p2_habits_a_${Date.now()}`;
  const userB = `usr_p2_habits_b_${Date.now()}`;
  const tokenA = makeAuthToken(userA, `${userA}@test.local`);
  const tokenB = makeAuthToken(userB, `${userB}@test.local`);
  const today = getTodayISTStr();

  const expressApp = express();
  expressApp.use(express.json());
  expressApp.use(cookieParser());
  expressApp.use('/api/habits', habitRouter);

  const runSuite = async (baseUrl: string, useVercelRewrites: boolean, prefix: string) => {
    // 1. Unauthenticated -> 401
    const unauthRes = await fetch(`${baseUrl}/api/habits`);
    assert.equal(unauthRes.status, 401);

    // 2. Reject non-string habit name
    const badNameRes = await fetch(`${baseUrl}/api/habits`, {
      method: 'POST',
      headers: { Authorization: `Bearer ${tokenA}`, 'Content-Type': 'application/json' },
      body: JSON.stringify({ name: { $gt: '' }, category: 'Health' }),
    });
    assert.equal(badNameRes.status, 400);

    // 3. Create habit
    const habitId = `${prefix}_habit_1`;
    const createRes = await fetch(`${baseUrl}/api/habits`, {
      method: 'POST',
      headers: { Authorization: `Bearer ${tokenA}`, 'Content-Type': 'application/json' },
      body: JSON.stringify({ id: habitId, name: 'Morning Meditation', category: 'Health', frequency: 'daily' }),
    });
    assert.equal(createRes.status, 201);
    const createdBody = await createRes.json();
    assert.equal(createdBody.habit.id, habitId);
    assert.equal(createdBody.habit.userId, userA);

    // 4. User B isolation
    const listBRes = await fetch(`${baseUrl}/api/habits`, {
      headers: { Authorization: `Bearer ${tokenB}` },
    });
    assert.equal(listBRes.status, 200);
    const listBBody = await listBRes.json();
    assert.equal(listBBody.habits.some((h: any) => h.id === habitId), false);

    // 5. PUT /api/habits/:id sanitizes dangerous keys
    const itemUrl = useVercelRewrites
      ? `${baseUrl}/api/habits?id=${encodeURIComponent(habitId)}`
      : `${baseUrl}/api/habits/${encodeURIComponent(habitId)}`;
    const putRes = await fetch(itemUrl, {
      method: 'PUT',
      headers: { Authorization: `Bearer ${tokenA}`, 'Content-Type': 'application/json' },
      body: JSON.stringify({ name: 'Morning Pranayama', $where: '1==1', userId: userB }),
    });
    assert.equal(putRes.status, 200);
    const putBody = await putRes.json();
    assert.equal(putBody.habit.name, 'Morning Pranayama');
    assert.equal(putBody.habit.userId, userA);
    assert.equal('$where' in putBody.habit, false);

    // 6. POST /api/habits/:id/toggle (including Vercel ?id=...&action=toggle rewrite)
    const toggleUrl = useVercelRewrites
      ? `${baseUrl}/api/habits?id=${encodeURIComponent(habitId)}&action=toggle`
      : `${baseUrl}/api/habits/${encodeURIComponent(habitId)}/toggle`;
    const toggleRes = await fetch(toggleUrl, {
      method: 'POST',
      headers: { Authorization: `Bearer ${tokenA}`, 'Content-Type': 'application/json' },
      body: JSON.stringify({ date: today, completed: true }),
    });
    assert.equal(toggleRes.status, 200);
    const toggleBody = await toggleRes.json();
    assert.equal(toggleBody.success, true);
    assert.equal(toggleBody.completed, true);

    // 7. Reject historical date toggle
    const pastToggleRes = await fetch(toggleUrl, {
      method: 'POST',
      headers: { Authorization: `Bearer ${tokenA}`, 'Content-Type': 'application/json' },
      body: JSON.stringify({ date: '2020-01-01', completed: true }),
    });
    assert.equal(pastToggleRes.status, 400);

    // 8. GET /api/habits/completions (including Vercel ?action=completions rewrite)
    const completionsUrl = useVercelRewrites
      ? `${baseUrl}/api/habits?action=completions`
      : `${baseUrl}/api/habits/completions`;
    const compRes = await fetch(completionsUrl, {
      headers: { Authorization: `Bearer ${tokenA}` },
    });
    assert.equal(compRes.status, 200);
    const compBody = await compRes.json();
    assert.equal(compBody.completions.some((c: any) => c.habitId === habitId && c.date === today), true);

    // 9. DELETE removes habit and its completions
    const delRes = await fetch(itemUrl, {
      method: 'DELETE',
      headers: { Authorization: `Bearer ${tokenA}` },
    });
    assert.equal(delRes.status, 200);

    const compAfterRes = await fetch(completionsUrl, {
      headers: { Authorization: `Bearer ${tokenA}` },
    });
    const compAfterBody = await compAfterRes.json();
    assert.equal(compAfterBody.completions.some((c: any) => c.habitId === habitId), false);
  };

  try {
    await withServer(expressApp, (baseUrl) => runSuite(baseUrl, false, 'exp'));
    await withServer(
      (req, res) => {
        void habitsVercelHandler(req as any, res as any);
      },
      (baseUrl) => runSuite(baseUrl, true, 'vcl')
    );
  } finally {
    dbService.syncHabits([], userA);
    dbService.syncHabitCompletions([], userA);
    dbService.syncHabits([], userB);
    dbService.syncHabitCompletions([], userB);
  }
});

test('Module 3 (Focus): local Express router and Vercel serverless wrapper share identical CRUD, date filtering, validation, isolation, and rewrite behavior', async () => {
  const userA = `usr_p2_focus_a_${Date.now()}`;
  const userB = `usr_p2_focus_b_${Date.now()}`;
  const tokenA = makeAuthToken(userA, `${userA}@test.local`);
  const tokenB = makeAuthToken(userB, `${userB}@test.local`);
  const today = getTodayISTStr();

  const expressApp = express();
  expressApp.use(express.json());
  expressApp.use(cookieParser());
  expressApp.use('/api/focus', focusRouter);

  const runSuite = async (baseUrl: string, useVercelRewrites: boolean, prefix: string) => {
    // 1. Unauthenticated -> 401
    const unauthRes = await fetch(`${baseUrl}/api/focus`);
    assert.equal(unauthRes.status, 401);

    // 2. Reject invalid payload (non-string id / missing actualSecondsSpent)
    const badRes = await fetch(`${baseUrl}/api/focus`, {
      method: 'POST',
      headers: { Authorization: `Bearer ${tokenA}`, 'Content-Type': 'application/json' },
      body: JSON.stringify({ id: { $ne: null }, date: today, actualSecondsSpent: 1200 }),
    });
    assert.equal(badRes.status, 400);

    // 3. Create focus session
    const sessionId = `${prefix}_fs_1`;
    const postRes = await fetch(`${baseUrl}/api/focus`, {
      method: 'POST',
      headers: { Authorization: `Bearer ${tokenA}`, 'Content-Type': 'application/json' },
      body: JSON.stringify({
        id: sessionId,
        taskTitle: 'Quantitative Aptitude Practice',
        date: today,
        mode: '50/10',
        targetFocusMinutes: 50,
        actualSecondsSpent: 3000,
        wasCompletedNaturally: true,
      }),
    });
    assert.equal(postRes.status, 200);
    const postBody = await postRes.json();
    assert.equal(postBody.success, true);
    assert.equal(postBody.focusSession.id, sessionId);
    assert.equal(postBody.focusSession.userId, userA);

    // 4. GET with ?date= filter returns session for userA only
    const getARes = await fetch(`${baseUrl}/api/focus?date=${encodeURIComponent(today)}`, {
      headers: { Authorization: `Bearer ${tokenA}` },
    });
    assert.equal(getARes.status, 200);
    const getABody = await getARes.json();
    assert.equal(getABody.focusSessions.some((s: any) => s.id === sessionId), true);

    const getBRes = await fetch(`${baseUrl}/api/focus?date=${encodeURIComponent(today)}`, {
      headers: { Authorization: `Bearer ${tokenB}` },
    });
    const getBBody = await getBRes.json();
    assert.equal(getBBody.focusSessions.some((s: any) => s.id === sessionId), false);

    // 5. DELETE without ID -> 400
    const delMissingRes = await fetch(`${baseUrl}/api/focus`, {
      method: 'DELETE',
      headers: { Authorization: `Bearer ${tokenA}` },
    });
    assert.equal(delMissingRes.status, 400);

    // 6. DELETE with ID (including Vercel ?id= rewrite) removes session for userA
    const delUrl = useVercelRewrites
      ? `${baseUrl}/api/focus?id=${encodeURIComponent(sessionId)}`
      : `${baseUrl}/api/focus/${encodeURIComponent(sessionId)}`;
    const delRes = await fetch(delUrl, {
      method: 'DELETE',
      headers: { Authorization: `Bearer ${tokenA}` },
    });
    assert.equal(delRes.status, 200);
    const delBody = await delRes.json();
    assert.equal(delBody.success, true);

    const afterRes = await fetch(`${baseUrl}/api/focus`, {
      headers: { Authorization: `Bearer ${tokenA}` },
    });
    const afterBody = await afterRes.json();
    assert.equal(afterBody.focusSessions.some((s: any) => s.id === sessionId), false);
  };

  try {
    await withServer(expressApp, (baseUrl) => runSuite(baseUrl, false, 'exp'));
    await withServer(
      (req, res) => {
        void focusVercelHandler(req as any, res as any);
      },
      (baseUrl) => runSuite(baseUrl, true, 'vcl')
    );
  } finally {
    dbService.syncFocusSessions([], userA);
    dbService.syncFocusSessions([], userB);
  }
});

test('Module 4 (Sync): local Express router and Vercel serverless wrapper share identical sync payload handling, ownership enforcement, validation, and merge behavior', async () => {
  const userA = `usr_p2_sync_a_${Date.now()}`;
  const userB = `usr_p2_sync_b_${Date.now()}`;
  const tokenA = makeAuthToken(userA, `${userA}@test.local`);
  const tokenB = makeAuthToken(userB, `${userB}@test.local`);
  const today = getTodayISTStr();

  const expressApp = express();
  expressApp.use(express.json());
  expressApp.use(cookieParser());
  expressApp.use('/api/sync', syncRouter);

  const runSuite = async (baseUrl: string, prefix: string) => {
    // 1. Unauthenticated -> 401
    const unauthRes = await fetch(`${baseUrl}/api/sync`);
    assert.equal(unauthRes.status, 401);

    // 2. Empty object payload (no recognized sync fields) -> 400
    const emptyRes = await fetch(`${baseUrl}/api/sync`, {
      method: 'POST',
      headers: { Authorization: `Bearer ${tokenA}`, 'Content-Type': 'application/json' },
      body: JSON.stringify({ unknownField: 123 }),
    });
    assert.equal(emptyRes.status, 400);

    // 3. Unsupported method -> 405
    const methodRes = await fetch(`${baseUrl}/api/sync`, {
      method: 'DELETE',
      headers: { Authorization: `Bearer ${tokenA}` },
    });
    assert.equal(methodRes.status, 405);

    // 4. Reject historical completion injection
    const histRes = await fetch(`${baseUrl}/api/sync`, {
      method: 'POST',
      headers: { Authorization: `Bearer ${tokenA}`, 'Content-Type': 'application/json' },
      body: JSON.stringify({
        habitCompletions: [
          { id: 'hc_bad', habitId: 'h_bad', userId: userA, date: '2020-01-01', completed: true },
        ],
      }),
    });
    assert.equal(histRes.status, 400);

    // 5. Full multi-module sync payload (with spoofed userId on record -> must stamp authenticated userA)
    const syncTaskId = `${prefix}_sync_task_1`;
    const syncPostRes = await fetch(`${baseUrl}/api/sync`, {
      method: 'POST',
      headers: { Authorization: `Bearer ${tokenA}`, 'Content-Type': 'application/json' },
      body: JSON.stringify({
        tasks: [
          {
            id: syncTaskId,
            userId: userB, // spoof attempt must be overwritten with userA
            title: 'Synced Task',
            category: 'Study',
            date: today,
            scheduledDate: today,
            completed: false,
            status: 'pending',
          },
        ],
        dailyPriorities: { [today]: [syncTaskId] },
        dailyNotes: { [today]: 'Focus on mock test review' },
        dailyStudyTargets: { [today]: 4 },
      }),
    });
    assert.equal(syncPostRes.status, 200);
    const syncPostBody = await syncPostRes.json();
    assert.equal(syncPostBody.success, true);
    assert.equal(syncPostBody.dailyPrioritiesPersisted, true);
    assert.equal(syncPostBody.dailyNotesPersisted, true);
    assert.equal(syncPostBody.studyModulesPersisted, true);

    // 6. Partial dailyNotes sync for another date preserves earlier date note
    const partialNotesRes = await fetch(`${baseUrl}/api/sync`, {
      method: 'POST',
      headers: { Authorization: `Bearer ${tokenA}`, 'Content-Type': 'application/json' },
      body: JSON.stringify({
        dailyNotes: { '2026-11-27': 'Previous day note' },
      }),
    });
    assert.equal(partialNotesRes.status, 200);

    // 7. GET /api/sync returns authoritative merged state for userA
    const getARes = await fetch(`${baseUrl}/api/sync`, {
      headers: { Authorization: `Bearer ${tokenA}` },
    });
    assert.equal(getARes.status, 200);
    const getABody = await getARes.json();
    assert.equal(getABody.success, true);
    const syncedTask = getABody.tasks.find((t: any) => t.id === syncTaskId);
    assert.ok(syncedTask);
    assert.equal(syncedTask.userId, userA);
    assert.deepEqual(getABody.dailyPriorities[today], [syncTaskId]);
    assert.equal(getABody.dailyNotes[today], 'Focus on mock test review');
    assert.equal(getABody.dailyNotes['2026-11-27'], 'Previous day note');
    assert.equal(getABody.dailyStudyTargets[today], 4);

    // 8. User B isolation: sees zero tasks/notes from userA
    const getBRes = await fetch(`${baseUrl}/api/sync`, {
      headers: { Authorization: `Bearer ${tokenB}` },
    });
    assert.equal(getBRes.status, 200);
    const getBBody = await getBRes.json();
    assert.equal(getBBody.tasks.some((t: any) => t.id === syncTaskId), false);
    assert.equal(getBBody.dailyNotes[today], undefined);
  };

  try {
    await withServer(expressApp, (baseUrl) => runSuite(baseUrl, 'exp'));
    await withServer(
      (req, res) => {
        void syncVercelHandler(req as any, res as any);
      },
      (baseUrl) => runSuite(baseUrl, 'vcl')
    );
  } finally {
    dbService.cascadePruneUserData([userA, userB]);
  }
});

test('Module 5 (Auth): local Express router and Vercel api/auth.ts (rewrite & direct paths) share identical auth, cookie, validation, and account flows', async () => {
  const expressApp = express();
  expressApp.use(express.json());
  expressApp.use(cookieParser());
  expressApp.use('/api/auth', authRouter);

  const createdUserIds: string[] = [];

  const runAuthSuite = async (
    baseUrl: string,
    mode: 'express' | 'vercel-rewrite' | 'vercel-direct',
    suffix: string
  ) => {
    const endpoint = (action: string) =>
      mode === 'vercel-rewrite'
        ? `${baseUrl}/api/auth?action=${encodeURIComponent(action)}`
        : `${baseUrl}/api/auth/${action}`;

    const email = `phase2_auth_${suffix}_${Date.now()}@test.local`;
    const initialPassword = 'StrongPassword123!';
    const updatedPassword = 'UpdatedPassword456!';

    // 1. Unauthenticated /me returns { authenticated: false, user: null }
    const unauthMeRes = await fetch(endpoint('me'));
    assert.equal(unauthMeRes.status, 200);
    const unauthMeBody = await unauthMeRes.json();
    assert.equal(unauthMeBody.authenticated, false);
    assert.equal(unauthMeBody.user, null);

    // 2. Reject non-string NoSQL-style object injection on register & login
    const badRegRes = await fetch(endpoint('register'), {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ email: { $ne: '' }, password: initialPassword }),
    });
    assert.equal(badRegRes.status, 400);

    const badLoginRes = await fetch(endpoint('login'), {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ email: { $ne: '' }, password: initialPassword }),
    });
    assert.equal(badLoginRes.status, 401);

    // 3. POST /register creates user and sets HttpOnly auth_token cookie
    const regRes = await fetch(endpoint('register'), {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ email, password: initialPassword, name: 'Phase2 User' }),
    });
    assert.equal(regRes.status, 201);
    const regCookie = regRes.headers.get('set-cookie') || '';
    assert.match(regCookie, /auth_token=/);
    assert.match(regCookie, /HttpOnly/i);
    const regBody = await regRes.json();
    assert.equal(regBody.success, true);
    assert.ok(regBody.token);
    assert.equal(regBody.user.email, email);
    assert.equal(regBody.user.role, 'user');
    createdUserIds.push(regBody.user.userId);

    // 4. Duplicate registration returns 400
    const dupRegRes = await fetch(endpoint('register'), {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ email, password: initialPassword, name: 'Duplicate' }),
    });
    assert.equal(dupRegRes.status, 400);

    // 5. GET /me works with both Cookie and Bearer token (and Bearer takes precedence over stale cookie)
    const cookieTokenPair = regCookie.split(';')[0];
    const meCookieRes = await fetch(endpoint('me'), {
      headers: { Cookie: cookieTokenPair },
    });
    assert.equal(meCookieRes.status, 200);
    const meCookieBody = await meCookieRes.json();
    assert.equal(meCookieBody.authenticated, true);
    assert.equal(meCookieBody.user.userId, regBody.user.userId);

    const staleToken = makeAuthToken('usr_stale_other', 'stale@test.local', 'Stale');
    const meBearerRes = await fetch(endpoint('me'), {
      headers: {
        Authorization: `Bearer ${regBody.token}`,
        Cookie: `auth_token=${encodeURIComponent(staleToken)}`,
      },
    });
    assert.equal(meBearerRes.status, 200);
    const meBearerBody = await meBearerRes.json();
    assert.equal(meBearerBody.authenticated, true);
    assert.equal(meBearerBody.user.userId, regBody.user.userId);

    // 6. POST /login rejects wrong password (401) and accepts valid credentials (200 + Set-Cookie)
    const wrongPwRes = await fetch(endpoint('login'), {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ email, password: 'WrongPassword999!' }),
    });
    assert.equal(wrongPwRes.status, 401);

    const loginRes = await fetch(endpoint('login'), {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ email, password: initialPassword, rememberMe: true }),
    });
    assert.equal(loginRes.status, 200);
    const loginCookie = loginRes.headers.get('set-cookie') || '';
    assert.match(loginCookie, /auth_token=/);
    const loginBody = await loginRes.json();
    assert.equal(loginBody.success, true);
    assert.ok(loginBody.token);

    // 7. PUT /profile requires auth and updates display name
    const unauthProfileRes = await fetch(endpoint('profile'), {
      method: 'PUT',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ name: 'Should Fail' }),
    });
    assert.equal(unauthProfileRes.status, 401);

    const profileRes = await fetch(endpoint('profile'), {
      method: 'PUT',
      headers: {
        Authorization: `Bearer ${loginBody.token}`,
        'Content-Type': 'application/json',
      },
      body: JSON.stringify({ name: 'Updated Phase2 User' }),
    });
    assert.equal(profileRes.status, 200);
    const profileBody = await profileRes.json();
    assert.equal(profileBody.success, true);
    assert.equal(profileBody.user.name, 'Updated Phase2 User');

    // 8. POST /change-password rejects wrong current password and succeeds with valid password
    const badChangeRes = await fetch(endpoint('change-password'), {
      method: 'POST',
      headers: {
        Authorization: `Bearer ${profileBody.token}`,
        'Content-Type': 'application/json',
      },
      body: JSON.stringify({
        currentPassword: 'WrongCurrentPassword!',
        newPassword: updatedPassword,
        confirmPassword: updatedPassword,
      }),
    });
    assert.equal(badChangeRes.status, 400);

    const changeRes = await fetch(endpoint('change-password'), {
      method: 'POST',
      headers: {
        Authorization: `Bearer ${profileBody.token}`,
        'Content-Type': 'application/json',
      },
      body: JSON.stringify({
        currentPassword: initialPassword,
        newPassword: updatedPassword,
        confirmPassword: updatedPassword,
      }),
    });
    assert.equal(changeRes.status, 200);
    const changeBody = await changeRes.json();
    assert.equal(changeBody.success, true);
    assert.ok(changeBody.token);

    // 9. Removed self-service password-reset endpoints return 404 across Express & Vercel handlers
    const forgotRemovedRes = await fetch(endpoint('forgot-password'), {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ email }),
    });
    assert.equal(forgotRemovedRes.status, 404);

    const verifyRemovedRes = await fetch(endpoint('verify-reset-token'), {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ token: 'a'.repeat(64) }),
    });
    assert.equal(verifyRemovedRes.status, 404);

    const resetRemovedRes = await fetch(endpoint('reset-password'), {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ token: 'a'.repeat(64), newPassword: updatedPassword }),
    });
    assert.equal(resetRemovedRes.status, 404);

    // 10. POST /logout clears auth_token cookie
    const logoutRes = await fetch(endpoint('logout'), { method: 'POST' });
    assert.equal(logoutRes.status, 200);
    const logoutCookie = logoutRes.headers.get('set-cookie') || '';
    assert.match(logoutCookie, /auth_token=;/);

    // 11. DELETE /account permanently removes account with valid password
    const delAccountRes = await fetch(endpoint('account'), {
      method: 'DELETE',
      headers: {
        Authorization: `Bearer ${changeBody.token}`,
        'Content-Type': 'application/json',
      },
      body: JSON.stringify({ password: updatedPassword }),
    });
    assert.equal(delAccountRes.status, 200);
    const delAccountBody = await delAccountRes.json();
    assert.equal(delAccountBody.success, true);

    // 12. Unknown action returns 404
    const unknownRes = await fetch(endpoint('nonexistent-action'));
    assert.equal(unknownRes.status, 404);
  };

  try {
    await withServer(expressApp, (baseUrl) => runAuthSuite(baseUrl, 'express', 'exp'));
    await withServer(
      (req, res) => {
        void authVercelHandler(req as any, res as any);
      },
      (baseUrl) => runAuthSuite(baseUrl, 'vercel-rewrite', 'vcl')
    );
    await withServer(
      (req, res) => {
        void authVercelHandler(req as any, res as any);
      },
      (baseUrl) => runAuthSuite(baseUrl, 'vercel-direct', 'act')
    );
  } finally {
    if (createdUserIds.length > 0) {
      dbService.cascadePruneUserData(createdUserIds);
    }
  }
});
