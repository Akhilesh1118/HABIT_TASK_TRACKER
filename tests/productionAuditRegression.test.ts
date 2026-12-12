import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import express from 'express';
import jwt from 'jsonwebtoken';
import { randomBytes } from 'node:crypto';
import type { AddressInfo } from 'node:net';
import { storageService } from '../src/services/storageService.ts';
import { taskRouter } from '../server/routes/taskRoutes.ts';
import { habitRouter } from '../server/routes/habitRoutes.ts';

function installMockBrowserStorage() {
  const store = new Map<string, string>();
  const mockStorage = {
    getItem: (key: string) => (store.has(key) ? store.get(key)! : null),
    setItem: (key: string, value: string) => {
      store.set(key, String(value));
    },
    removeItem: (key: string) => {
      store.delete(key);
    },
    clear: () => {
      store.clear();
    },
    key: (idx: number) => Array.from(store.keys())[idx] ?? null,
    get length() {
      return store.size;
    },
  };
  const prevWindow = (globalThis as any).window;
  const prevLocalStorage = (globalThis as any).localStorage;
  (globalThis as any).window = { localStorage: mockStorage };
  (globalThis as any).localStorage = mockStorage;
  return {
    store,
    restore: () => {
      if (prevWindow === undefined) delete (globalThis as any).window;
      else (globalThis as any).window = prevWindow;
      if (prevLocalStorage === undefined) delete (globalThis as any).localStorage;
      else (globalThis as any).localStorage = prevLocalStorage;
    },
  };
}

test('storageService parse cache invalidates on raw localStorage updates and isolates caller mutations', () => {
  const env = installMockBrowserStorage();
  try {
    const today = new Date().toISOString().split('T')[0];
    env.store.set(
      'habits_app_tasks',
      JSON.stringify([
        {
          id: 't_cache_1',
          userId: 'u_test',
          title: 'Initial Task',
          category: 'Quant',
          date: today,
          scheduledDate: today,
          completed: false,
          status: 'pending',
          createdAt: new Date().toISOString(),
        },
      ])
    );

    const firstRead = storageService.getTasks();
    assert.equal(firstRead.length, 1);
    assert.equal(firstRead[0].title, 'Initial Task');

    // Mutating the returned array must not corrupt the cached array
    firstRead.push({ ...firstRead[0], id: 't_mutated', title: 'Mutated' });
    const secondRead = storageService.getTasks();
    assert.equal(secondRead.length, 1);
    assert.equal(secondRead[0].id, 't_cache_1');

    // External localStorage write must immediately invalidate the cache
    env.store.set(
      'habits_app_tasks',
      JSON.stringify([
        {
          id: 't_cache_2',
          userId: 'u_test',
          title: 'Externally Updated Task',
          category: 'GK',
          date: today,
          scheduledDate: today,
          completed: false,
          status: 'pending',
          createdAt: new Date().toISOString(),
        },
      ])
    );

    const thirdRead = storageService.getTasks();
    assert.equal(thirdRead.length, 1);
    assert.equal(thirdRead[0].id, 't_cache_2');
    assert.equal(thirdRead[0].title, 'Externally Updated Task');
  } finally {
    env.restore();
  }
});

test('storageService O(1) task completion map stays accurate across external storage updates', () => {
  const env = installMockBrowserStorage();
  try {
    const today = '2026-11-20';
    const alphaTask = {
      id: 'task_alpha',
      userId: 'u_test',
      title: 'Alpha Task',
      category: 'Quant',
      date: today,
      scheduledDate: today,
      completed: false,
      status: 'pending' as const,
      recurringSchedule: 'daily' as const,
      createdAt: '2026-11-20T08:00:00.000Z',
      updatedAt: '2026-11-20T08:00:00.000Z',
    };
    const betaTask = {
      ...alphaTask,
      id: 'task_beta',
      title: 'Beta Task',
    };

    env.store.set(
      'habits_app_task_completions',
      JSON.stringify([
        {
          id: 'tc_1',
          taskId: 'task_alpha',
          userId: 'u_test',
          date: today,
          completed: true,
          completedAt: '2026-11-20T09:00:00.000Z',
        },
      ])
    );

    assert.equal(storageService.isTaskCompletedOnDate(alphaTask, today), true);
    assert.equal(storageService.isTaskCompletedOnDate(betaTask, today), false);

    // Update completion record externally to false
    env.store.set(
      'habits_app_task_completions',
      JSON.stringify([
        {
          id: 'tc_1',
          taskId: 'task_alpha',
          userId: 'u_test',
          date: today,
          completed: false,
          completedAt: null,
        },
      ])
    );

    assert.equal(storageService.isTaskCompletedOnDate(alphaTask, today), false);
  } finally {
    env.restore();
  }
});

test('ZenFocusMode hydrates todaySessions and keeps minimal fullscreen active on background clicks', () => {
  const zenPath = path.resolve(process.cwd(), 'src/components/ZenFocusMode.tsx');
  const content = fs.readFileSync(zenPath, 'utf8');

  assert.match(
    content,
    /storageService\s*\.\s*getFocusSessions\(\)/,
    'ZenFocusMode must hydrate todaySessions from storageService.getFocusSessions()'
  );
  assert.doesNotMatch(
    content,
    /Tap background or press Esc to exit fullscreen/,
    'Misleading background-tap exit tooltip must be removed'
  );
  assert.equal(
    fs.existsSync(path.resolve(process.cwd(), 'src/components/FocusModeModal.tsx')),
    false,
    'Unused legacy FocusModeModal.tsx should remain removed'
  );
});

test('QuickNotesCard guards unmount sync with dirty ref and cleans up timers', () => {
  const notesPath = path.resolve(process.cwd(), 'src/components/QuickNotesCard.tsx');
  const content = fs.readFileSync(notesPath, 'utf8');

  assert.match(content, /isDirtyRef/, 'QuickNotesCard should track unsaved edits via isDirtyRef');
  assert.match(content, /isMountedRef/, 'QuickNotesCard should guard async state updates with isMountedRef');
  assert.match(content, /clearTimeout\(statusTimerRef\.current\)/, 'QuickNotesCard should clear status timer on unmount');
});

test('taskRouter and habitRouter reject non-string titles/names and strip dangerous keys on PUT', async () => {
  const prevSecret = process.env.JWT_SECRET;
  process.env.JWT_SECRET = randomBytes(32).toString('hex');

  const app = express();
  app.use(express.json());
  app.use('/api/tasks', taskRouter);
  app.use('/api/habits', habitRouter);

  const server = await new Promise<import('node:http').Server>((resolve) => {
    const s = app.listen(0, '127.0.0.1', () => resolve(s));
  });

  try {
    const { port } = server.address() as AddressInfo;
    const baseUrl = `http://127.0.0.1:${port}`;
    const token = jwt.sign(
      { userId: 'audit_route_user', email: 'audit@example.test', role: 'user' },
      process.env.JWT_SECRET,
      { expiresIn: '5m' }
    );
    const headers = {
      'Content-Type': 'application/json',
      Authorization: `Bearer ${token}`,
    };

    // 1. Non-string task title rejected with 400 (not 500 TypeError)
    const badTaskRes = await fetch(`${baseUrl}/api/tasks`, {
      method: 'POST',
      headers,
      body: JSON.stringify({ title: { $ne: '' }, category: 'Quant' }),
    });
    assert.equal(badTaskRes.status, 400);

    // 2. Non-string habit name rejected with 400
    const badHabitRes = await fetch(`${baseUrl}/api/habits`, {
      method: 'POST',
      headers,
      body: JSON.stringify({ name: ['array_not_string'] }),
    });
    assert.equal(badHabitRes.status, 400);

    // 3. Valid task creation followed by PUT with injected Mongo operator keys strips them
    const createRes = await fetch(`${baseUrl}/api/tasks`, {
      method: 'POST',
      headers,
      body: JSON.stringify({
        id: 'task_audit_sanitize',
        title: 'Sanitization Test Task',
        category: 'Quant',
      }),
    });
    assert.equal(createRes.status, 201);

    const putRes = await fetch(`${baseUrl}/api/tasks/task_audit_sanitize`, {
      method: 'PUT',
      headers,
      body: JSON.stringify({
        title: 'Updated Safe Title',
        $set: { role: 'admin' },
        _id: 'malicious_id',
        userId: 'other_user',
      }),
    });
    assert.equal(putRes.status, 200);
    const putData: any = await putRes.json();
    assert.equal(putData.task.title, 'Updated Safe Title');
    assert.equal(putData.task.userId, 'audit_route_user');
    assert.equal('$set' in putData.task, false);
    assert.equal(putData.task._id, undefined);
  } finally {
    await new Promise<void>((resolve) => server.close(() => resolve()));
    if (prevSecret === undefined) delete process.env.JWT_SECRET;
    else process.env.JWT_SECRET = prevSecret;
  }
});
