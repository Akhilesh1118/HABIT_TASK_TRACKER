import { describe, it, beforeEach } from 'node:test';
import assert from 'node:assert/strict';
import express from 'express';
import http from 'node:http';
import React from 'react';
import { renderToStaticMarkup } from 'react-dom/server';
import {
  FOCUS_SESSION_PRESET_TAGS,
  sanitizeFocusTags,
  sanitizeFocusNotes,
} from '../src/utils/focusSessionTags';
import {
  BACKUP_SCHEMA_VERSION,
  buildJsonBackupPayload,
  buildFocusSessionsCsv,
  buildTasksCsv,
  parseAndValidateBackupJson,
  computeBackupMergePreview,
  mergeBackupIntoLocalStorage,
} from '../src/utils/dataBackup';
import { storageService } from '../src/services/storageService';
import { DataBackupPanel } from '../src/components/DataBackupPanel';
import { AccountSettingsModal } from '../src/components/AccountSettingsModal';
import { ZenFocusMode } from '../src/components/ZenFocusMode';
import { TodayFocusSessionsPanel } from '../src/components/today/TodayFocusSessionsPanel';
import { focusRouter } from '../server/routes/focusRoutes';
import { authService } from '../server/services/authService';
import { dbService } from '../server/services/dbService';
import type { ActiveFocusTimerState, FocusSession, Task } from '../src/types';

const realFetch = globalThis.fetch;

function createMemoryStorage() {
  const store = new Map<string, string>();
  return {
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
    key: (index: number) => Array.from(store.keys())[index] ?? null,
    get length() {
      return store.size;
    },
  };
}

function setupBrowserGlobals() {
  const localStorage = createMemoryStorage();
  const listeners = new Map<string, Function[]>();
  const mockWindow: any = {
    localStorage,
    location: { origin: 'http://localhost:3000', pathname: '/', search: '', hash: '' },
    addEventListener: (event: string, fn: Function) => {
      const list = listeners.get(event) || [];
      list.push(fn);
      listeners.set(event, list);
    },
    removeEventListener: (event: string, fn: Function) => {
      const list = (listeners.get(event) || []).filter((f) => f !== fn);
      listeners.set(event, list);
    },
    dispatchEvent: (evt: any) => {
      const list = listeners.get(evt?.type) || [];
      for (const fn of list) fn(evt);
      return true;
    },
    setTimeout: globalThis.setTimeout.bind(globalThis),
    clearTimeout: globalThis.clearTimeout.bind(globalThis),
  };
  Object.defineProperty(globalThis, 'navigator', {
    configurable: true,
    value: { onLine: true, userAgent: 'node-test' },
  });
  (globalThis as any).window = mockWindow;
  (globalThis as any).localStorage = localStorage;
  (globalThis as any).CustomEvent = class CustomEvent {
    type: string;
    detail: any;
    constructor(type: string, opts?: any) {
      this.type = type;
      this.detail = opts?.detail;
    }
  };
  (globalThis as any).fetch = async () => ({
    ok: true,
    status: 200,
    json: async () => ({ success: true, dailyNotesPersisted: true }),
  });
  return { localStorage };
}

async function withFocusServer(
  run: (baseUrl: string, token: string, userId: string) => Promise<void>
) {
  const app = express();
  app.use(express.json());
  app.use('/api/focus', focusRouter);
  const server = http.createServer(app);
  await new Promise<void>((resolve) => server.listen(0, '127.0.0.1', resolve));
  const address = server.address() as { port: number };
  const baseUrl = `http://127.0.0.1:${address.port}`;
  const userId = `usr_tag_test_${Date.now()}`;
  const token = authService.issueToken({
    userId,
    email: `${userId}@test.local`,
    name: 'Tag Tester',
    role: 'user',
  });
  try {
    await run(baseUrl, token, userId);
  } finally {
    for (const s of dbService.getFocusSessions(userId)) {
      dbService.deleteFocusSession(s.id, userId);
    }
    await new Promise<void>((resolve) => server.close(() => resolve()));
  }
}

describe('Focus Session Tags & Notes Helpers', () => {
  it('exposes preset tags, deduplicates case-insensitively, trims whitespace, and enforces caps', () => {
    assert.ok(FOCUS_SESSION_PRESET_TAGS.includes('Deep Work'));
    const cleaned = sanitizeFocusTags([
      '  Deep   Work ',
      'deep work',
      '',
      'Revision',
      'Tag3',
      'Tag4',
      'Tag5',
      'Tag6',
      'Tag7',
      'Tag8',
      'Tag9_overflow',
      'x'.repeat(60),
    ]);
    assert.equal(cleaned.length, 8);
    assert.equal(cleaned[0], 'Deep Work');
    assert.equal(cleaned[1], 'Revision');
    assert.ok(!cleaned.includes('Tag9_overflow'));

    assert.equal(sanitizeFocusNotes('   '), undefined);
    assert.equal(sanitizeFocusNotes('  Solved 25 MCQs  '), 'Solved 25 MCQs');
    assert.equal(sanitizeFocusNotes('a'.repeat(1500))?.length, 1000);
  });
});

describe('Data Backup Export & Non-Destructive Safe Merge Restore', () => {
  beforeEach(() => {
    setupBrowserGlobals();
    storageService.setCurrentUser({
      id: 'usr_backup_1',
      email: 'backup@test.local',
      name: 'Backup Tester',
      role: 'user',
    });
  });

  it('exports valid JSON backup and RFC-4180 formula-safe CSVs with tags and notes', () => {
    const task: Task = {
      id: 'tsk_b_1',
      userId: 'usr_backup_1',
      title: '=SUM(A1:A2), Revise Polity',
      category: 'General Studies',
      completed: false,
      date: '2026-12-27',
      scheduledDate: '2026-12-27',
      recurringSchedule: 'none',
      createdAt: '2026-12-27T08:00:00.000Z',
      updatedAt: '2026-12-27T08:00:00.000Z',
    };
    const session: FocusSession = {
      id: 'foc_b_1',
      userId: 'usr_backup_1',
      taskId: 'tsk_b_1',
      taskTitle: 'Polity "Articles", Ch 1',
      taskCategory: 'General Studies',
      mode: '50/10',
      targetFocusMinutes: 50,
      actualSecondsSpent: 3000,
      date: '2026-12-27',
      startedAt: '2026-12-27T09:00:00.000Z',
      completedAt: '2026-12-27T09:50:00.000Z',
      wasCompletedNaturally: true,
      tags: ['Deep Work', 'Revision'],
      notes: 'Reviewed Articles 12-35',
    };

    localStorage.setItem('habits_app_tasks', JSON.stringify([task]));
    localStorage.setItem('habits_app_focus_sessions', JSON.stringify([session]));
    storageService.saveDailyNotes('2026-12-27', 'Keep pushing!', 'usr_backup_1');

    const payload = buildJsonBackupPayload({
      id: 'usr_backup_1',
      email: 'backup@test.local',
      name: 'Backup Tester',
    });
    assert.equal(payload.schemaVersion, BACKUP_SCHEMA_VERSION);
    assert.equal(payload.counts.tasks, 1);
    assert.equal(payload.counts.focusSessions, 1);
    assert.equal(payload.counts.dailyNotes, 1);

    const focusCsv = buildFocusSessionsCsv([session]);
    assert.ok(focusCsv.includes('"Polity ""Articles"", Ch 1"'));
    assert.ok(focusCsv.includes('Deep Work; Revision'));
    assert.ok(focusCsv.includes('Reviewed Articles 12-35'));

    const tasksCsv = buildTasksCsv([task]);
    // Leading '=' must be neutralized against spreadsheet formula injection
    assert.ok(tasksCsv.includes('"\'=SUM(A1:A2), Revise Polity"'));
  });

  it('rejects malformed or unsupported backups and merges valid backups without overwriting existing local records', () => {
    assert.equal(parseAndValidateBackupJson('not json').ok, false);
    assert.equal(parseAndValidateBackupJson('[]').ok, false);
    assert.equal(parseAndValidateBackupJson(JSON.stringify({ schemaVersion: 99, data: {} })).ok, false);
    assert.equal(parseAndValidateBackupJson(JSON.stringify({ schemaVersion: 1 })).ok, false);

    // Existing local data that MUST NOT be overwritten
    const localTask: Task = {
      id: 'tsk_existing',
      userId: 'usr_backup_1',
      title: 'Keep Local Title',
      category: 'Personal Learning',
      completed: true,
      date: '2026-12-27',
      scheduledDate: '2026-12-27',
      recurringSchedule: 'none',
      createdAt: '2026-12-27T08:00:00.000Z',
      updatedAt: '2026-12-27T08:00:00.000Z',
    };
    localStorage.setItem('habits_app_tasks', JSON.stringify([localTask]));
    storageService.saveDailyNotes('2026-12-27', 'Local Note Must Win', 'usr_backup_1');

    const incomingRaw = JSON.stringify({
      schemaVersion: 1,
      app: 'Habit & Task Tracker',
      exportedAt: '2026-12-27T10:00:00.000Z',
      data: {
        tasks: [
          { ...localTask, title: 'OVERWRITE ATTEMPT' },
          {
            id: 'tsk_new_from_backup',
            title: 'Restored Task',
            category: 'General Studies',
            completed: false,
            scheduledDate: '2026-12-26',
            recurringSchedule: 'none',
            createdAt: '2026-12-26T08:00:00.000Z',
          },
        ],
        habits: [],
        habitCompletions: [],
        taskCompletions: [],
        focusSessions: [
          {
            id: 'foc_restored_1',
            taskTitle: 'Restored Deep Work',
            mode: '25/5',
            targetFocusMinutes: 25,
            actualSecondsSpent: 1500,
            date: '2026-12-26',
            startedAt: '2026-12-26T09:00:00.000Z',
            completedAt: '2026-12-26T09:25:00.000Z',
            wasCompletedNaturally: true,
            tags: ['Practice'],
          },
        ],
        dailyNotes: {
          '2026-12-27': 'Stale Backup Note',
          '2026-12-25': 'Restored Old Note',
        },
        revisionSubjects: ['Ethics'],
      },
    });

    const parsed = parseAndValidateBackupJson(incomingRaw);
    assert.equal(parsed.ok, true);
    if (!parsed.ok) return;

    const preview = computeBackupMergePreview(parsed.payload, 'usr_backup_1');
    assert.equal(preview.added.tasks, 1);
    assert.equal(preview.skipped.tasks, 1);
    assert.equal(preview.added.focusSessions, 1);
    assert.equal(preview.added.dailyNotes, 1);
    assert.equal(preview.skipped.dailyNotes, 1);

    // Preview must not have mutated storage
    assert.equal(storageService.getTasks().length, 1);

    const applied = mergeBackupIntoLocalStorage(parsed.payload, 'usr_backup_1');
    assert.equal(applied.totalAdded, 3);
    assert.equal(applied.totalSkipped, 2);

    const afterTasks = storageService.getTasks();
    assert.equal(afterTasks.length, 2);
    assert.equal(afterTasks.find((t) => t.id === 'tsk_existing')?.title, 'Keep Local Title');
    assert.equal(afterTasks.find((t) => t.id === 'tsk_new_from_backup')?.title, 'Restored Task');

    assert.equal(storageService.getDailyNotes('2026-12-27', 'usr_backup_1'), 'Local Note Must Win');
    assert.equal(storageService.getDailyNotes('2026-12-25', 'usr_backup_1'), 'Restored Old Note');
    assert.equal(storageService.getFocusSessions().find((s) => s.id === 'foc_restored_1')?.tags?.[0], 'Practice');
  });
});

describe('Focus API tags persistence', () => {
  it('saves and preserves sanitized tags on POST and PATCH /api/focus', async () => {
    await withFocusServer(async (baseUrl, token, userId) => {
      const headers = {
        'Content-Type': 'application/json',
        Authorization: `Bearer ${token}`,
      };
      const postRes = await realFetch(`${baseUrl}/api/focus`, {
        method: 'POST',
        headers,
        body: JSON.stringify({
          id: 'foc_api_tags_1',
          taskTitle: 'API Tag Test',
          date: '2026-12-27',
          actualSecondsSpent: 1500,
          targetFocusMinutes: 25,
          tags: ['  Deep Work ', 'deep work', 'Mock Test'],
          notes: 'Checked timer accuracy',
        }),
      });
      assert.equal(postRes.status, 200);
      const postJson = (await postRes.json()) as { focusSession: FocusSession };
      assert.deepEqual(postJson.focusSession.tags, ['Deep Work', 'Mock Test']);
      assert.equal(postJson.focusSession.notes, 'Checked timer accuracy');

      // PATCH without tags must preserve existing tags
      const patchRes = await realFetch(`${baseUrl}/api/focus/foc_api_tags_1`, {
        method: 'PATCH',
        headers,
        body: JSON.stringify({ actualSecondsSpent: 1800 }),
      });
      assert.equal(patchRes.status, 200);
      const patchJson = (await patchRes.json()) as { focusSession: FocusSession };
      assert.equal(patchJson.focusSession.actualSecondsSpent, 1800);
      assert.deepEqual(patchJson.focusSession.tags, ['Deep Work', 'Mock Test']);
      assert.equal(patchJson.focusSession.userId, userId);
    });
  });
});

describe('SSR Rendering of Backup, Account Tab, and Focus Mode Tags UI', () => {
  beforeEach(() => {
    setupBrowserGlobals();
  });

  it('renders DataBackupPanel with JSON/CSV export actions and safe-merge restore input', () => {
    const html = renderToStaticMarkup(
      React.createElement(DataBackupPanel, { user: { id: 'usr_ssr', email: 'ssr@test.local', name: 'SSR' } })
    );
    assert.ok(html.includes('id="backup-download-json-btn"'));
    assert.ok(html.includes('id="backup-download-focus-csv-btn"'));
    assert.ok(html.includes('id="backup-download-tasks-csv-btn"'));
    assert.ok(html.includes('id="backup-select-file-btn"'));
    assert.ok(html.includes('Safe Merge Enabled'));
  });

  it('renders AccountSettingsModal with Data & Backup tab', () => {
    const html = renderToStaticMarkup(
      React.createElement(AccountSettingsModal, {
        isOpen: true,
        onClose: () => {},
        user: { id: 'usr_ssr', email: 'ssr@test.local', name: 'SSR' },
      })
    );
    assert.ok(html.includes('id="tab-data-backup"'));
    assert.ok(html.includes('Data &amp; Backup'));
  });

  it('renders ZenFocusMode with quiet session tags/notes toggle', () => {
    const timerState: ActiveFocusTimerState = {
      sessionId: 'foc_ssr_1',
      taskTitle: 'Physics Revision',
      mode: '50/10',
      focusMinutes: 50,
      breakMinutes: 10,
      totalSeconds: 3000,
      remainingSeconds: 2400,
      elapsedSeconds: 600,
      status: 'running',
      isBreakPhase: false,
      targetEndTime: null,
      startedAt: '2026-12-27T09:00:00.000Z',
      lastTickAt: Date.now(),
    };
    const html = renderToStaticMarkup(
      React.createElement(ZenFocusMode, {
        isOpen: true,
        onClose: () => {},
        timerState,
        onStart: () => {},
        onPause: () => {},
        onResume: () => {},
        onStop: () => {},
        onComplete: () => {},
        onStartBreak: () => {},
        soundEnabled: false,
        onToggleSound: () => {},
        todayDate: '2026-12-27',
      })
    );
    assert.ok(html.includes('id="zen-session-notes-toggle-btn"'));
    assert.ok(html.includes('Add tag or note before finishing'));
  });

  it('renders saved session tags and notes inside TodayFocusSessionsPanel', () => {
    const session: FocusSession = {
      id: 'foc_panel_1',
      taskTitle: 'History Notes',
      mode: '25/5',
      targetFocusMinutes: 25,
      actualSecondsSpent: 1500,
      date: '2026-12-27',
      startedAt: '2026-12-27T09:00:00.000Z',
      completedAt: '2026-12-27T09:25:00.000Z',
      wasCompletedNaturally: true,
      tags: ['Deep Work', 'Reading'],
      notes: 'Finished chapter 4',
    };
    const html = renderToStaticMarkup(
      React.createElement(TodayFocusSessionsPanel, {
        todayDate: '2026-12-27',
        sessions: [session],
        todayItems: [],
        userCategories: [
          { id: 'cat_pl', name: 'Personal Learning', icon: '📖', color: '#7c3aed', isDefault: true },
        ],
        onSessionsChanged: () => {},
      })
    );
    assert.ok(html.includes('#Deep Work · #Reading'));
    assert.ok(html.includes('Finished chapter 4'));
  });
});
