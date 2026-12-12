import test from 'node:test';
import assert from 'node:assert/strict';
import express from 'express';
import cookieParser from 'cookie-parser';
import http from 'node:http';
import React from 'react';
import { renderToStaticMarkup } from 'react-dom/server';
import { authRouter } from '../server/routes/authRoutes.ts';
import { syllabusRouter } from '../server/routes/syllabusRoutes.ts';
import { dbService } from '../server/services/dbService.ts';
import { authService } from '../server/services/authService.ts';
import {
  applyChapterOrder,
  calculateSyllabusStats,
  getTopicsRequiringRevision,
  moveChapterToIndex,
  swapAdjacentChapters,
} from '../shared/syllabusUtils.ts';
import type { SyllabusChapter, SyllabusPlan, SyllabusTopic } from '../src/types.ts';

// ---------------------------------------------------------------------------
// Helpers: Ephemeral Express Server + Mock Browser Environment
// ---------------------------------------------------------------------------

interface BrowserEnvHandle {
  storage: Map<string, string>;
  setOnline: (online: boolean) => void;
  restore: () => void;
}

function installBrowserEnvironment(
  fetchImpl: typeof fetch,
  initialStorage: Record<string, string> = {}
): BrowserEnvHandle {
  const prevWindow = (globalThis as any).window;
  const prevLocalStorage = (globalThis as any).localStorage;
  const prevSessionStorage = (globalThis as any).sessionStorage;
  const prevFetch = globalThis.fetch;
  const prevCustomEvent = (globalThis as any).CustomEvent;
  const prevNavigatorDescriptor = Object.getOwnPropertyDescriptor(globalThis, 'navigator');

  const storage = new Map<string, string>(Object.entries(initialStorage));
  const sessionStore = new Map<string, string>();
  const listeners = new Map<string, Set<(e: any) => void>>();
  let onlineState = true;

  const makeStorage = (backing: Map<string, string>) => ({
    get length() {
      return backing.size;
    },
    clear() {
      backing.clear();
    },
    getItem(key: string) {
      return backing.has(key) ? backing.get(key)! : null;
    },
    setItem(key: string, value: string) {
      backing.set(key, String(value));
    },
    removeItem(key: string) {
      backing.delete(key);
    },
    key(index: number) {
      return Array.from(backing.keys())[index] ?? null;
    },
  });

  const mockLocalStorage = makeStorage(storage);
  const mockSessionStorage = makeStorage(sessionStore);

  class MockCustomEvent {
    type: string;
    detail: any;
    constructor(type: string, init?: { detail?: any }) {
      this.type = type;
      this.detail = init?.detail;
    }
  }

  const mockWindow: any = {
    location: { search: '', origin: 'http://127.0.0.1' },
    localStorage: mockLocalStorage,
    sessionStorage: mockSessionStorage,
    addEventListener(type: string, cb: (e: any) => void) {
      if (!listeners.has(type)) listeners.set(type, new Set());
      listeners.get(type)!.add(cb);
    },
    removeEventListener(type: string, cb: (e: any) => void) {
      listeners.get(type)?.delete(cb);
    },
    dispatchEvent(event: any) {
      const set = listeners.get(event?.type);
      if (set) {
        for (const cb of set) {
          cb(event);
        }
      }
      return true;
    },
  };

  (globalThis as any).window = mockWindow;
  (globalThis as any).localStorage = mockLocalStorage;
  (globalThis as any).sessionStorage = mockSessionStorage;
  (globalThis as any).CustomEvent = MockCustomEvent;
  Object.defineProperty(globalThis, 'navigator', {
    get: () => ({ onLine: onlineState }),
    configurable: true,
  });
  globalThis.fetch = fetchImpl;

  return {
    storage,
    setOnline(next: boolean) {
      onlineState = next;
    },
    restore() {
      (globalThis as any).window = prevWindow;
      (globalThis as any).localStorage = prevLocalStorage;
      (globalThis as any).sessionStorage = prevSessionStorage;
      (globalThis as any).CustomEvent = prevCustomEvent;
      if (prevNavigatorDescriptor) {
        Object.defineProperty(globalThis, 'navigator', prevNavigatorDescriptor);
      }
      globalThis.fetch = prevFetch;
    },
  };
}

async function startTestServer(): Promise<{
  baseUrl: string;
  close: () => Promise<void>;
}> {
  const app = express();
  app.use(express.json({ limit: '2mb' }));
  app.use(cookieParser());
  app.use('/api/auth', authRouter);
  app.use('/api/syllabus', syllabusRouter);

  const server = http.createServer(app);
  await new Promise<void>((resolve) => server.listen(0, '127.0.0.1', resolve));
  const address = server.address();
  const port = typeof address === 'object' && address ? address.port : 0;

  return {
    baseUrl: `http://127.0.0.1:${port}`,
    close: () => new Promise<void>((resolve, reject) => server.close((err) => (err ? reject(err) : resolve()))),
  };
}

let testUserSeq = 0;

async function registerUser(prefix: string): Promise<{ userId: string; email: string; token: string }> {
  testUserSeq += 1;
  const email = `chap_reorder_${prefix}_${Date.now()}_${testUserSeq}@example.com`;
  const reg = await authService.register(email, 'StrongPass!9876', `Chapter Reorder ${prefix}`, `127.0.0.${(testUserSeq % 200) + 10}`);
  assert.equal(reg.success, true, `Failed to register test user: ${reg.error}`);
  assert.ok(reg.user?.userId && reg.token);
  return { userId: reg.user.userId, email, token: reg.token };
}

function makeTopic(
  id: string,
  name: string,
  opts: Partial<SyllabusTopic> = {}
): SyllabusTopic {
  const now = '2026-04-01T10:00:00.000Z';
  return {
    id,
    name,
    status: 'not_started',
    difficulty: 'medium',
    notes: '',
    studyTimeMinutes: 0,
    subtopics: [],
    revision1: { completed: false },
    revision2: { completed: false },
    revision3: { completed: false },
    completedAt: null,
    createdAt: now,
    updatedAt: now,
    ...opts,
  };
}

function buildGeneralAwarenessPlan(userId: string): SyllabusPlan {
  const now = '2026-04-01T10:00:00.000Z';
  const chapters: SyllabusChapter[] = [
    {
      id: 'chap_ancient',
      name: 'Ancient History',
      order: 1,
      topics: [
        makeTopic('top_ancient_1', 'Indus Valley Civilization', {
          status: 'completed',
          studyTimeMinutes: 45,
          completedAt: '2026-04-01T12:00:00.000Z',
          revision1: { completed: true, date: '2026-04-02' },
          revision2: { completed: false, date: '2026-04-05' },
          revision3: { completed: false, date: '2026-04-12' },
        }),
        makeTopic('top_ancient_2', 'Vedic Age', {
          status: 'in_progress',
          studyTimeMinutes: 25,
        }),
      ],
    },
    {
      id: 'chap_current',
      name: 'Current Affairs',
      order: 2,
      topics: [
        makeTopic('top_current_1', 'National Summits', {
          status: 'completed',
          studyTimeMinutes: 30,
          completedAt: '2026-04-02T09:00:00.000Z',
          revision1: { completed: false, date: '2026-04-04' },
          revision2: { completed: false, date: '2026-04-08' },
          revision3: { completed: false, date: '2026-04-15' },
        }),
      ],
    },
    {
      id: 'chap_neighbours',
      name: 'India and Neighbouring Countries',
      order: 3,
      topics: [
        makeTopic('top_neigh_1', 'SAARC & Borders'),
      ],
    },
    {
      id: 'chap_culture',
      name: 'Indian Culture',
      order: 4,
      topics: [
        makeTopic('top_culture_1', 'Classical Dances', {
          status: 'needs_revision',
          revision1: { completed: true, date: '2026-04-01' },
          revision2: { completed: false, date: '2026-04-03' },
          revision3: { completed: false },
        }),
      ],
    },
    {
      id: 'chap_india_geo',
      name: 'Indian Geography',
      order: 5,
      topics: [
        makeTopic('top_igeo_1', 'Himalayan Rivers', {
          status: 'completed',
          studyTimeMinutes: 50,
          completedAt: '2026-04-03T10:00:00.000Z',
          revision1: { completed: true, date: '2026-04-04' },
          revision2: { completed: true, date: '2026-04-07' },
          revision3: { completed: false, date: '2026-04-14' },
        }),
        makeTopic('top_igeo_2', 'Monsoon System'),
      ],
    },
    {
      id: 'chap_world_geo',
      name: 'World Geography',
      order: 6,
      topics: [
        makeTopic('top_wgeo_1', 'Ocean Currents'),
      ],
    },
    {
      id: 'chap_econ',
      name: 'Economic Scene',
      order: 7,
      topics: [
        makeTopic('top_econ_1', 'Union Budget & Fiscal Policy', {
          status: 'in_progress',
          studyTimeMinutes: 20,
        }),
      ],
    },
  ];

  return {
    id: `plan_ga_${userId}`,
    userId,
    ownerUserId: userId,
    title: 'SSC CGL 2026',
    targetExam: 'SSC CGL Tier 1',
    examDate: '2026-09-15',
    isDefault: true,
    createdAt: now,
    updatedAt: now,
    subjects: [
      {
        id: 'subj_ga',
        name: 'General Awareness',
        icon: '🌍',
        color: '#f59e0b',
        order: 1,
        chapters,
      },
    ],
  };
}

function assertValidChapterInvariants(chapters: SyllabusChapter[]): void {
  const ids = chapters.map((c) => c.id);
  const orders = chapters.map((c) => c.order);
  assert.equal(new Set(ids).size, ids.length, 'Chapter IDs must remain strictly unique');
  assert.deepEqual(
    orders,
    chapters.map((_, i) => i + 1),
    'Chapter order values must be strictly sequential 1..N without duplicates'
  );
}

async function waitForMs(ms = 60): Promise<void> {
  await new Promise((resolve) => setTimeout(resolve, ms));
}

// ---------------------------------------------------------------------------
// 1. Pure Reordering Logic Tests (Prompt Scenarios 1–5 & 9–12)
// ---------------------------------------------------------------------------

test('Chapter reorder helpers: move first down, second up, middle up, last up, boundaries disabled, no duplicate IDs/orders', () => {
  const plan = buildGeneralAwarenessPlan('unit_user');
  const initialChapters = plan.subjects[0].chapters;
  const initialStats = calculateSyllabusStats(plan);
  const initialRevisions = getTopicsRequiringRevision(plan).map((r) => ({
    topicId: r.topic.id,
    chapterId: r.chapter.id,
    r1: r.topic.revision1,
    r2: r.topic.revision2,
    r3: r.topic.revision3,
  }));

  // 1. Move first chapter (Ancient History) down -> swaps with Current Affairs
  const moveFirstDown = swapAdjacentChapters(initialChapters, 'chap_ancient', 'down');
  assert.equal(moveFirstDown.changed, true);
  assert.deepEqual(
    moveFirstDown.chapters.map((c) => c.name),
    [
      'Current Affairs',
      'Ancient History',
      'India and Neighbouring Countries',
      'Indian Culture',
      'Indian Geography',
      'World Geography',
      'Economic Scene',
    ]
  );
  assertValidChapterInvariants(moveFirstDown.chapters);

  // 2. Move second chapter (Ancient History now at index 1) up -> returns to first
  const moveSecondUp = swapAdjacentChapters(moveFirstDown.chapters, 'chap_ancient', 'up');
  assert.equal(moveSecondUp.changed, true);
  assert.deepEqual(
    moveSecondUp.chapters.map((c) => c.id),
    initialChapters.map((c) => c.id)
  );
  assertValidChapterInvariants(moveSecondUp.chapters);

  // 3. Move Indian Geography up -> swaps with Indian Culture (exact prompt example)
  const moveGeoUp = swapAdjacentChapters(initialChapters, 'chap_india_geo', 'up');
  assert.equal(moveGeoUp.changed, true);
  assert.deepEqual(
    moveGeoUp.chapters.map((c) => c.name),
    [
      'Ancient History',
      'Current Affairs',
      'India and Neighbouring Countries',
      'Indian Geography',
      'Indian Culture',
      'World Geography',
      'Economic Scene',
    ]
  );
  assertValidChapterInvariants(moveGeoUp.chapters);

  // 4. Move last chapter (Economic Scene) up -> swaps with World Geography
  const moveLastUp = swapAdjacentChapters(initialChapters, 'chap_econ', 'up');
  assert.equal(moveLastUp.changed, true);
  assert.deepEqual(
    moveLastUp.chapters.map((c) => c.id),
    [
      'chap_ancient',
      'chap_current',
      'chap_neighbours',
      'chap_culture',
      'chap_india_geo',
      'chap_econ',
      'chap_world_geo',
    ]
  );
  assertValidChapterInvariants(moveLastUp.chapters);

  // 5. Boundaries: Move Up on first chapter and Move Down on last chapter are no-ops
  const firstUpNoop = swapAdjacentChapters(initialChapters, 'chap_ancient', 'up');
  assert.equal(firstUpNoop.changed, false);
  const lastDownNoop = swapAdjacentChapters(initialChapters, 'chap_econ', 'down');
  assert.equal(lastDownNoop.changed, false);

  // 6. Drag-and-drop moveChapterToIndex preserves all chapter IDs and unique 1..N ordering
  const dragged = moveChapterToIndex(initialChapters, 'chap_econ', 1);
  assert.equal(dragged.changed, true);
  assert.deepEqual(dragged.chapterIds, [
    'chap_ancient',
    'chap_econ',
    'chap_current',
    'chap_neighbours',
    'chap_culture',
    'chap_india_geo',
    'chap_world_geo',
  ]);
  assertValidChapterInvariants(dragged.chapters);

  // 7. Duplicate or unknown IDs passed to applyChapterOrder never duplicate or drop chapters
  const sanitized = applyChapterOrder(initialChapters, [
    'chap_econ',
    'chap_econ',
    'non_existent_id',
    'chap_ancient',
  ]);
  assert.equal(sanitized.length, initialChapters.length);
  assert.equal(sanitized[0].id, 'chap_econ');
  assert.equal(sanitized[1].id, 'chap_ancient');
  assertValidChapterInvariants(sanitized);

  // 8. Topics stay attached, completion percentages unchanged, revision schedules unchanged
  const reorderedPlan: SyllabusPlan = {
    ...plan,
    subjects: [
      {
        ...plan.subjects[0],
        chapters: moveGeoUp.chapters,
      },
    ],
  };

  const reorderedStats = calculateSyllabusStats(reorderedPlan);
  assert.equal(reorderedStats.totalTopics, initialStats.totalTopics);
  assert.equal(reorderedStats.completedTopics, initialStats.completedTopics);
  assert.equal(reorderedStats.completionPercentage, initialStats.completionPercentage);
  assert.deepEqual(reorderedStats.subjectStats, initialStats.subjectStats);

  const geoChapter = reorderedPlan.subjects[0].chapters.find((c) => c.id === 'chap_india_geo')!;
  assert.deepEqual(
    geoChapter.topics.map((t) => t.id),
    ['top_igeo_1', 'top_igeo_2'],
    'Topics must remain attached to their moved chapter ID'
  );

  const reorderedRevisions = getTopicsRequiringRevision(reorderedPlan).map((r) => ({
    topicId: r.topic.id,
    chapterId: r.chapter.id,
    r1: r.topic.revision1,
    r2: r.topic.revision2,
    r3: r.topic.revision3,
  }));
  const sortByTopic = (list: typeof initialRevisions) =>
    [...list].sort((a, b) => a.topicId.localeCompare(b.topicId));
  assert.deepEqual(
    sortByTopic(reorderedRevisions),
    sortByTopic(initialRevisions),
    'R1/R2/R3 revision schedules must remain unchanged after chapter reordering'
  );
});

// ---------------------------------------------------------------------------
// 2. UI Rendering Verification (Buttons, Boundary Disabling, Mobile Classes)
// ---------------------------------------------------------------------------

test('SyllabusDashboard UI: renders chapter Move Up/Down buttons with correct boundary disabled states, ARIA labels, drag handles, and mobile layout classes', async () => {
  const realFetch = globalThis.fetch;
  const userId = 'ui_ssr_chapter_user';
  const plan = buildGeneralAwarenessPlan(userId);
  const env = installBrowserEnvironment(
    async () =>
      new Response(JSON.stringify({ success: true, plans: [plan] }), {
        status: 200,
        headers: { 'Content-Type': 'application/json' },
      })
  );

  try {
    const { storageService } = await import('../src/services/storageService.ts');
    const { SyllabusDashboard } = await import('../src/components/syllabus/SyllabusDashboard.tsx');

    storageService.setCurrentUser({ id: userId, name: 'UI Tester', email: 'ui@example.com' });
    await storageService.syncSyllabusFromServer({ force: true });

    const html = renderToStaticMarkup(
      React.createElement(SyllabusDashboard, {
        todayDate: '2026-04-10',
        onStartFocusForTopic: () => {},
        onScheduleTopicAsTask: () => {},
        theme: 'light',
      })
    );

    // Every chapter has Move Up and Move Down controls
    for (const ch of plan.subjects[0].chapters) {
      assert.ok(html.includes(`id="chapter-move-up-${ch.id}"`), `Missing Move Up button for ${ch.name}`);
      assert.ok(html.includes(`id="chapter-move-down-${ch.id}"`), `Missing Move Down button for ${ch.name}`);
      assert.ok(html.includes(`data-chapter-id="${ch.id}"`), `Missing chapter row attribute for ${ch.name}`);
    }

    // First chapter Move Up is disabled; Move Down is enabled
    const firstUpMatch = html.match(/<button[^>]*id="chapter-move-up-chap_ancient"[^>]*>/);
    const firstDownMatch = html.match(/<button[^>]*id="chapter-move-down-chap_ancient"[^>]*>/);
    assert.ok(firstUpMatch && firstUpMatch[0].includes('disabled=""'), 'First chapter Move Up must be disabled');
    assert.ok(firstDownMatch && !firstDownMatch[0].includes('disabled=""'), 'First chapter Move Down must be enabled');

    // Middle chapter (Indian Geography) has both Move Up and Move Down enabled
    const midUpMatch = html.match(/<button[^>]*id="chapter-move-up-chap_india_geo"[^>]*>/);
    const midDownMatch = html.match(/<button[^>]*id="chapter-move-down-chap_india_geo"[^>]*>/);
    assert.ok(midUpMatch && !midUpMatch[0].includes('disabled=""'), 'Middle chapter Move Up must be enabled');
    assert.ok(midDownMatch && !midDownMatch[0].includes('disabled=""'), 'Middle chapter Move Down must be enabled');

    // Last chapter (Economic Scene) has Move Up enabled and Move Down disabled
    const lastUpMatch = html.match(/<button[^>]*id="chapter-move-up-chap_econ"[^>]*>/);
    const lastDownMatch = html.match(/<button[^>]*id="chapter-move-down-chap_econ"[^>]*>/);
    assert.ok(lastUpMatch && !lastUpMatch[0].includes('disabled=""'), 'Last chapter Move Up must be enabled');
    assert.ok(lastDownMatch && lastDownMatch[0].includes('disabled=""'), 'Last chapter Move Down must be disabled');

    // Accessibility, drag-and-drop, progress bars, and responsive mobile controls present
    assert.ok(html.includes('aria-label="Move chapter Indian Geography up"'));
    assert.ok(html.includes('aria-label="Move chapter Ancient History down"'));
    assert.ok(html.includes('draggable="true"'));
    assert.ok(html.includes('role="progressbar"'));
    assert.ok(html.includes('min-w-[34px] min-h-[34px]'), 'Touch-friendly mobile button sizing must be present');
    assert.ok(html.includes('flex-wrap'), 'Responsive wrapping must prevent mobile overflow');
  } finally {
    env.restore();
    globalThis.fetch = realFetch;
  }
});

// ---------------------------------------------------------------------------
// 3. Authoritative Persistence: Refresh, Logout/Login, API Validation
// ---------------------------------------------------------------------------

test('Chapter reorder persistence: survives refresh, logout/login, preserves topics/stats/revisions, rejects invalid chapterIds', async () => {
  const realFetch = globalThis.fetch;
  const server = await startTestServer();
  const user = await registerUser('persist');
  const seeded = buildGeneralAwarenessPlan(user.userId);
  dbService.saveSyllabusPlan(user.userId, seeded);

  const authFetch: typeof fetch = (input: RequestInfo | URL, init?: RequestInit) => {
    const rawUrl = typeof input === 'string' ? input : input instanceof URL ? input.toString() : input.url;
    const url = rawUrl.startsWith('http') ? rawUrl : `${server.baseUrl}${rawUrl}`;
    const headers = new Headers(init?.headers || {});
    headers.set('Authorization', `Bearer ${user.token}`);
    return realFetch(url, { ...init, headers });
  };

  const env = installBrowserEnvironment(authFetch);

  try {
    // API rejects malformed non-array chapterIds with HTTP 400
    const badRes = await authFetch(`/api/syllabus/${seeded.id}/subjects/subj_ga`, {
      method: 'PUT',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ chapterIds: 'not_an_array' }),
    });
    assert.equal(badRes.status, 400);

    const { storageService } = await import('../src/services/storageService.ts');
    storageService.setCurrentUser({ id: user.userId, name: 'Persist Tester', email: user.email });

    // Hydrate from server
    const hydrated = await storageService.syncSyllabusFromServer({ force: true });
    assert.equal(hydrated.success, true);
    const initialStats = calculateSyllabusStats(storageService.getActiveSyllabusPlan()!);

    // Perform chapter reorder: Move Ancient History down, then Indian Geography up
    const step1 = swapAdjacentChapters(
      storageService.getActiveSyllabusPlan()!.subjects[0].chapters,
      'chap_ancient',
      'down'
    );
    assert.equal(storageService.reorderChapters(seeded.id, 'subj_ga', step1.chapterIds), true);

    const step2 = swapAdjacentChapters(step1.chapters, 'chap_india_geo', 'up');
    assert.equal(storageService.reorderChapters(seeded.id, 'subj_ga', step2.chapterIds), true);

    // Wait for serialized online mutations to finish
    await waitForMs(200);
    assert.equal(storageService.getPendingSyllabusMutations().length, 0);

    const expectedOrder = [
      'chap_current',
      'chap_ancient',
      'chap_neighbours',
      'chap_india_geo',
      'chap_culture',
      'chap_world_geo',
      'chap_econ',
    ];

    // Simulate full page refresh: clear local cache and reload from authoritative server
    localStorage.removeItem(`habits_app_syllabus_plans_${user.userId.toLowerCase()}`);
    assert.equal(storageService.getSyllabusPlans().length, 0, 'Local cache should be cleared before refresh hydration');
    const afterRefresh = await storageService.syncSyllabusFromServer({ force: true });
    assert.equal(afterRefresh.success, true);
    const refreshedPlan = storageService.getActiveSyllabusPlan()!;
    assert.deepEqual(
      refreshedPlan.subjects[0].chapters.map((c) => c.id),
      expectedOrder,
      'Chapter order must survive page refresh'
    );
    assertValidChapterInvariants(refreshedPlan.subjects[0].chapters);

    // Simulate logout + fresh login on a clean device
    storageService.clearUserData();
    localStorage.clear();

    storageService.setCurrentUser({ id: user.userId, name: 'Persist Tester', email: user.email });
    const afterRelogin = await storageService.syncSyllabusFromServer({ force: true });
    assert.equal(afterRelogin.success, true);
    const reloginPlan = storageService.getActiveSyllabusPlan()!;
    assert.deepEqual(
      reloginPlan.subjects[0].chapters.map((c) => c.id),
      expectedOrder,
      'Chapter order must survive logout and login'
    );

    // Verify topics, completion percentages, and revision schedules remain intact
    const finalStats = calculateSyllabusStats(reloginPlan);
    assert.equal(finalStats.totalTopics, initialStats.totalTopics);
    assert.equal(finalStats.completedTopics, initialStats.completedTopics);
    assert.equal(finalStats.completionPercentage, initialStats.completionPercentage);

    const ancientAfter = reloginPlan.subjects[0].chapters.find((c) => c.id === 'chap_ancient')!;
    assert.deepEqual(
      ancientAfter.topics.map((t) => t.id),
      ['top_ancient_1', 'top_ancient_2']
    );
    assert.deepEqual(ancientAfter.topics[0].revision1, { completed: true, date: '2026-04-02' });
    assert.deepEqual(ancientAfter.topics[0].revision2, { completed: false, date: '2026-04-05' });
    assert.deepEqual(ancientAfter.topics[0].revision3, { completed: false, date: '2026-04-12' });
  } finally {
    dbService.deleteSyllabusPlan(user.userId, seeded.id);
    env.restore();
    globalThis.fetch = realFetch;
    await server.close();
  }
});

// ---------------------------------------------------------------------------
// 4. Offline Queueing, FIFO Causality & Rapid Consecutive Click Serialization
// ---------------------------------------------------------------------------

test('Chapter reorder sync: works offline via SYLLABUS_PENDING_OPS, preserves FIFO across add+reorder, and serializes rapid online clicks', async () => {
  const realFetch = globalThis.fetch;
  const server = await startTestServer();
  const user = await registerUser('offline_race');
  const seeded = buildGeneralAwarenessPlan(user.userId);
  dbService.saveSyllabusPlan(user.userId, seeded);

  let putCallIndex = 0;
  const authFetch: typeof fetch = async (input: RequestInfo | URL, init?: RequestInit) => {
    const rawUrl = typeof input === 'string' ? input : input instanceof URL ? input.toString() : input.url;
    const url = rawUrl.startsWith('http') ? rawUrl : `${server.baseUrl}${rawUrl}`;
    const method = (init?.method || 'GET').toUpperCase();

    // Introduce reverse latency on online PUTs to verify client serialization prevents out-of-order overwrites
    if (method === 'PUT' && url.includes('/subjects/subj_ga')) {
      putCallIndex += 1;
      const delayMs = putCallIndex === 1 ? 80 : 10;
      await waitForMs(delayMs);
    }

    const headers = new Headers(init?.headers || {});
    headers.set('Authorization', `Bearer ${user.token}`);
    return realFetch(url, { ...init, headers });
  };

  const env = installBrowserEnvironment(authFetch);

  try {
    const { storageService } = await import('../src/services/storageService.ts');
    storageService.setCurrentUser({ id: user.userId, name: 'Offline Tester', email: user.email });
    await storageService.syncSyllabusFromServer({ force: true });

    // A) Rapid consecutive online clicks (first request slower than second)
    const firstMove = swapAdjacentChapters(
      storageService.getActiveSyllabusPlan()!.subjects[0].chapters,
      'chap_ancient',
      'down'
    );
    const secondMove = swapAdjacentChapters(firstMove.chapters, 'chap_ancient', 'down');

    assert.equal(storageService.reorderChapters(seeded.id, 'subj_ga', firstMove.chapterIds), true);
    assert.equal(storageService.reorderChapters(seeded.id, 'subj_ga', secondMove.chapterIds), true);

    await waitForMs(250);

    // Server MUST reflect the second (newer) order, never overwritten by the slower first request
    const afterRapid = await storageService.syncSyllabusFromServer({ force: true });
    assert.equal(afterRapid.success, true);
    assert.deepEqual(
      storageService.getActiveSyllabusPlan()!.subjects[0].chapters.map((c) => c.id),
      secondMove.chapterIds,
      'Serialized online mutations must prevent older delayed responses from overwriting newer order'
    );

    // B) Offline queueing: reorder -> addChapter -> reorder while offline, then reconnect and flush
    env.setOnline(false);

    const offlineMove1 = swapAdjacentChapters(
      storageService.getActiveSyllabusPlan()!.subjects[0].chapters,
      'chap_econ',
      'up'
    );
    assert.equal(storageService.reorderChapters(seeded.id, 'subj_ga', offlineMove1.chapterIds), true);

    const addedChap = storageService.addChapterToSubject(seeded.id, 'subj_ga', { name: 'Polity & Governance' });
    assert.ok(addedChap, 'Offline chapter creation must succeed locally');

    const offlineMove2 = swapAdjacentChapters(
      storageService.getActiveSyllabusPlan()!.subjects[0].chapters,
      addedChap!.id,
      'up'
    );
    assert.equal(storageService.reorderChapters(seeded.id, 'subj_ga', offlineMove2.chapterIds), true);

    const pendingOps = storageService.getPendingSyllabusMutations();
    assert.equal(pendingOps.length, 2, 'Coalesced offline reorder should keep create + final reorder');
    assert.equal(pendingOps[0].method, 'POST', 'Chapter creation POST must run before final reorder');
    assert.equal(pendingOps[1].method, 'PUT', 'Final reorder PUT must execute after chapter creation');
    assert.ok(
      pendingOps[1].opKey.includes('reorder_chapters'),
      'Tail operation must be the coalesced chapter reorder'
    );

    // Reconnect and flush outbox
    env.setOnline(true);
    await storageService.flushPendingSyllabusMutations();
    assert.equal(
      storageService.getPendingSyllabusMutations().length,
      0,
      'Offline outbox must flush completely on reconnect'
    );

    // Reload directly from authoritative server
    localStorage.removeItem(`habits_app_syllabus_plans_${user.userId.toLowerCase()}`);
    assert.equal(storageService.getSyllabusPlans().length, 0);
    await storageService.syncSyllabusFromServer({ force: true });
    const syncedChapters = storageService.getActiveSyllabusPlan()!.subjects[0].chapters;

    assert.deepEqual(
      syncedChapters.map((c) => c.id),
      offlineMove2.chapterIds,
      'Offline reorder + newly created chapter order must match server after reconnect sync'
    );
    assertValidChapterInvariants(syncedChapters);
  } finally {
    dbService.deleteSyllabusPlan(user.userId, seeded.id);
    env.restore();
    globalThis.fetch = realFetch;
    await server.close();
  }
});
