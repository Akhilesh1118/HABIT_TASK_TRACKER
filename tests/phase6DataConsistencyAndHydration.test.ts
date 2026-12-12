import test from 'node:test';
import assert from 'node:assert/strict';
import express from 'express';
import cookieParser from 'cookie-parser';
import http from 'node:http';
import { authRouter } from '../server/routes/authRoutes.ts';
import { syllabusRouter } from '../server/routes/syllabusRoutes.ts';
import { syncRouter } from '../server/routes/syncRoutes.ts';
import { dbService } from '../server/services/dbService.ts';
import { authService } from '../server/services/authService.ts';
import { calculateSyllabusStats, selectActiveSyllabusPlan, sortSyllabusPlans } from '../shared/syllabusUtils.ts';
import type { SyllabusPlan } from '../src/types.ts';

// ---------------------------------------------------------------------------
// Test Helpers: Ephemeral HTTP server + deterministic mock browser environment
// ---------------------------------------------------------------------------

interface BrowserEnvHandle {
  storage: Map<string, string>;
  sessionStore: Map<string, string>;
  dispatchedEvents: Array<{ type: string; detail?: any }>;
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
  const prevNavigator = (globalThis as any).navigator;
  const prevCustomEvent = (globalThis as any).CustomEvent;

  const storage = new Map<string, string>(Object.entries(initialStorage));
  const sessionStore = new Map<string, string>();
  const dispatchedEvents: Array<{ type: string; detail?: any }> = [];
  const listeners = new Map<string, Set<(e: any) => void>>();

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
      dispatchedEvents.push({ type: event?.type, detail: event?.detail });
      const set = listeners.get(event?.type);
      if (set) {
        for (const cb of set) {
          cb(event);
        }
      }
      return true;
    },
  };

  const prevNavigatorDescriptor = Object.getOwnPropertyDescriptor(globalThis, 'navigator');
  (globalThis as any).window = mockWindow;
  (globalThis as any).localStorage = mockLocalStorage;
  (globalThis as any).sessionStorage = mockSessionStorage;
  (globalThis as any).CustomEvent = MockCustomEvent;
  try {
    Object.defineProperty(globalThis, 'navigator', {
      value: { onLine: true },
      configurable: true,
      writable: true,
    });
  } catch {
    // Fallback if runtime disallows redefining navigator
  }
  globalThis.fetch = fetchImpl;

  return {
    storage,
    sessionStore,
    dispatchedEvents,
    restore() {
      (globalThis as any).window = prevWindow;
      (globalThis as any).localStorage = prevLocalStorage;
      (globalThis as any).sessionStorage = prevSessionStorage;
      (globalThis as any).CustomEvent = prevCustomEvent;
      if (prevNavigatorDescriptor) {
        try {
          Object.defineProperty(globalThis, 'navigator', prevNavigatorDescriptor);
        } catch {
          // Ignore if read-only
        }
      } else if (prevNavigator !== undefined) {
        try {
          (globalThis as any).navigator = prevNavigator;
        } catch {
          // Node exposes read-only navigator getter
        }
      }
      globalThis.fetch = prevFetch;
    },
  };
}

/**
 * Builds an exact 4-subject, 8-chapter, 21-topic SSC CGL 2026 curriculum
 * matching the production fixture (3 completed, 18 pending, 14% overall mastery).
 */
function buildSscCgl2026Curriculum(userId: string, planId = 'plan_ssc_cgl_2026'): SyllabusPlan {
  const now = '2026-11-28T10:00:00.000Z';
  const makeTopic = (id: string, name: string, completed: boolean, rev1 = false) => ({
    id,
    name,
    status: completed ? ('completed' as const) : ('not_started' as const),
    difficulty: 'medium' as const,
    notes: '',
    studyTimeMinutes: completed ? 45 : 0,
    targetDate: null,
    subtopics: [],
    revision1: { completed: rev1 },
    revision2: { completed: false },
    revision3: { completed: false },
    completedAt: completed ? now : null,
    createdAt: now,
    updatedAt: now,
  });

  return {
    id: planId,
    userId,
    ownerUserId: userId,
    title: 'SSC CGL 2026 Comprehensive Curriculum',
    description: 'Tier 1 & Tier 2 structured roadmap',
    targetExam: 'SSC CGL 2026',
    examDate: '2026-09-15',
    isDefault: true,
    createdAt: '2026-05-01T08:00:00.000Z',
    updatedAt: now,
    subjects: [
      {
        id: 'subj_quant',
        name: 'Quantitative Aptitude',
        icon: '📐',
        color: '#10b981',
        order: 1,
        chapters: [
          {
            id: 'chap_arith',
            name: 'Arithmetic',
            order: 1,
            topics: [
              makeTopic('top_1', 'Percentage', true, true),
              makeTopic('top_2', 'Ratio & Proportion', true, false),
              makeTopic('top_3', 'Profit & Loss', false),
            ],
          },
          {
            id: 'chap_adv',
            name: 'Advanced Maths',
            order: 2,
            topics: [
              makeTopic('top_4', 'Algebra', false),
              makeTopic('top_5', 'Trigonometry', false),
              makeTopic('top_6', 'Geometry', false),
            ],
          },
        ],
      },
      {
        id: 'subj_reasoning',
        name: 'General Intelligence & Reasoning',
        icon: '🧠',
        color: '#6366f1',
        order: 2,
        chapters: [
          {
            id: 'chap_verbal',
            name: 'Verbal Reasoning',
            order: 1,
            topics: [
              makeTopic('top_7', 'Analogy', true, false),
              makeTopic('top_8', 'Syllogism', false),
              makeTopic('top_9', 'Coding-Decoding', false),
            ],
          },
          {
            id: 'chap_nonverbal',
            name: 'Non-Verbal Reasoning',
            order: 2,
            topics: [
              makeTopic('top_10', 'Mirror & Water Images', false),
              makeTopic('top_11', 'Paper Folding', false),
            ],
          },
        ],
      },
      {
        id: 'subj_english',
        name: 'English Comprehension',
        icon: '📝',
        color: '#f59e0b',
        order: 3,
        chapters: [
          {
            id: 'chap_grammar',
            name: 'Grammar',
            order: 1,
            topics: [
              makeTopic('top_12', 'Tenses', false),
              makeTopic('top_13', 'Active & Passive Voice', false),
              makeTopic('top_14', 'Direct & Indirect Speech', false),
            ],
          },
          {
            id: 'chap_vocab',
            name: 'Vocabulary',
            order: 2,
            topics: [
              makeTopic('top_15', 'Synonyms & Antonyms', false),
              makeTopic('top_16', 'Idioms & Phrases', false),
            ],
          },
        ],
      },
      {
        id: 'subj_ga',
        name: 'General Awareness',
        icon: '🌍',
        color: '#ef4444',
        order: 4,
        chapters: [
          {
            id: 'chap_polity',
            name: 'Polity & History',
            order: 1,
            topics: [
              makeTopic('top_17', 'Indian Constitution', false),
              makeTopic('top_18', 'Modern History', false),
              makeTopic('top_19', 'Ancient History', false),
            ],
          },
          {
            id: 'chap_science',
            name: 'General Science & Economy',
            order: 2,
            topics: [
              makeTopic('top_20', 'Physics & Chemistry Basics', false),
              makeTopic('top_21', 'Indian Economy', false),
            ],
          },
        ],
      },
    ],
  };
}

async function startTestApiServer(): Promise<{
  baseUrl: string;
  close: () => Promise<void>;
}> {
  const app = express();
  app.use(express.json());
  app.use(cookieParser());
  app.use('/api/auth', authRouter);
  app.use('/api/syllabus', syllabusRouter);
  app.use('/api/sync', syncRouter);

  const server = http.createServer(app);
  await new Promise<void>((resolve) => server.listen(0, '127.0.0.1', () => resolve()));
  const addr = server.address() as any;
  const baseUrl = `http://127.0.0.1:${addr.port}`;

  return {
    baseUrl,
    close: () =>
      new Promise<void>((resolve, reject) =>
        server.close((err) => (err ? reject(err) : resolve()))
      ),
  };
}

// ---------------------------------------------------------------------------
// 1 & 2 & 3 & 12: Login + Session Restoration + Empty Incognito Cache + Multi-Session Consistency
// ---------------------------------------------------------------------------

test('Phase 6.1/6.2/6.3/6.12: Login, /api/auth/me restoration, empty-cache incognito hydration, and multi-session consistency preserve 4/8/21 (3 completed, 18 pending, 14% mastery)', async () => {
  const prevMongoUri = process.env.MONGODB_URI;
  const prevMongoUriAlt = process.env.MONGO_URI;
  const prevVercel = process.env.VERCEL;
  delete process.env.MONGODB_URI;
  delete process.env.MONGO_URI;
  delete process.env.VERCEL;

  const { storageService } = await import('../src/services/storageService.ts');
  const { setAuthToken, clearAuthToken } = await import('../src/utils/authClient.ts');

  const email = `phase6_ssc_${Date.now()}@example.com`;
  const password = 'Password#2026!';
  const regResult = await authService.register(email, password, 'Aspirant', '127.0.0.1');
  assert.equal(regResult.success, true);
  assert.ok(regResult.user?.userId);

  const userId = regResult.user!.userId;
  const curriculum = buildSscCgl2026Curriculum(userId);
  dbService.saveSyllabusPlan(userId, curriculum);

  const server = await startTestApiServer();

  try {
    // Verify Login + Cookie + Session restoration via /api/auth/me
    const loginRes = await fetch(`${server.baseUrl}/api/auth/login`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ email, password, rememberMe: true }),
    });
    assert.equal(loginRes.status, 200);
    const loginJson = (await loginRes.json()) as any;
    assert.equal(loginJson.success, true);
    assert.equal(loginJson.user.userId, userId);
    const setCookieHeader = loginRes.headers.get('set-cookie') || '';
    const cookiePair = setCookieHeader.split(';')[0];
    assert.ok(cookiePair.startsWith('auth_token='), 'Login must issue HttpOnly auth_token cookie');

    // Session restoration with HttpOnly cookie only (incognito reload path)
    const meRes = await fetch(`${server.baseUrl}/api/auth/me`, {
      headers: { Cookie: cookiePair },
    });
    assert.equal(meRes.status, 200);
    assert.match(meRes.headers.get('cache-control') || '', /no-store/i);
    const meJson = (await meRes.json()) as any;
    assert.equal(meJson.authenticated, true);
    assert.equal(meJson.user.userId, userId);

    // Verify GET /api/syllabus returns Cache-Control: no-store and exact curriculum
    const sylApiRes = await fetch(`${server.baseUrl}/api/syllabus`, {
      headers: { Cookie: cookiePair },
    });
    assert.equal(sylApiRes.status, 200);
    assert.match(sylApiRes.headers.get('cache-control') || '', /no-store/i);
    const sylApiJson = (await sylApiRes.json()) as any;
    assert.equal(sylApiJson.success, true);
    assert.equal(sylApiJson.plans.length, 1);
    assert.equal(sylApiJson.activePlanId, curriculum.id);

    // Session A (Incognito — completely empty localStorage)
    const realFetch = globalThis.fetch;
    const browserA = installBrowserEnvironment((input, init) => {
      const url = typeof input === 'string' && input.startsWith('/') ? `${server.baseUrl}${input}` : input;
      const headers = new Headers(init?.headers || {});
      headers.set('Cookie', cookiePair);
      return realFetch(url, { ...init, headers });
    });

    try {
      setAuthToken(loginJson.token);
      storageService.setCurrentUser({ id: userId, email, name: 'Aspirant' });
      assert.equal(storageService.getSyllabusPlans().length, 0, 'Fresh incognito cache starts empty');
      assert.equal(storageService.needsSyllabusHydration(), true);

      const syncResultA = await storageService.syncSyllabusFromServer({ force: true });
      assert.equal(syncResultA.success, true);
      assert.equal(syncResultA.plans.length, 1);
      assert.equal(storageService.getSyllabusLoadState().status, 'loaded');
      assert.equal(storageService.needsSyllabusHydration(), false);

      const activePlanA = storageService.getActiveSyllabusPlan();
      assert.ok(activePlanA);
      assert.equal(activePlanA!.title, 'SSC CGL 2026 Comprehensive Curriculum');

      const statsA = calculateSyllabusStats(activePlanA);
      assert.equal(statsA.totalSubjects, 4);
      assert.equal(statsA.totalChapters, 8);
      assert.equal(statsA.totalTopics, 21);
      assert.equal(statsA.completedTopics, 3);
      assert.equal(statsA.pendingTopics, 18);
      assert.equal(statsA.completionPercentage, 14);
    } finally {
      clearAuthToken();
      browserA.restore();
    }

    // Session B (Second completely separate browser localStorage for the SAME user)
    const browserB = installBrowserEnvironment((input, init) => {
      const url = typeof input === 'string' && input.startsWith('/') ? `${server.baseUrl}${input}` : input;
      const headers = new Headers(init?.headers || {});
      headers.set('Cookie', cookiePair);
      return realFetch(url, { ...init, headers });
    });

    try {
      setAuthToken(loginJson.token);
      storageService.setCurrentUser({ id: userId, email, name: 'Aspirant' });
      const syncResultB = await storageService.syncSyllabusFromServer({ force: true });
      assert.equal(syncResultB.success, true);

      const activePlanB = storageService.getActiveSyllabusPlan();
      assert.ok(activePlanB);
      assert.equal(activePlanB!.id, curriculum.id);
      const statsB = calculateSyllabusStats(activePlanB);
      assert.deepEqual(
        {
          subjects: statsB.totalSubjects,
          chapters: statsB.totalChapters,
          topics: statsB.totalTopics,
          completed: statsB.completedTopics,
          pending: statsB.pendingTopics,
          mastery: statsB.completionPercentage,
        },
        { subjects: 4, chapters: 8, topics: 21, completed: 3, pending: 18, mastery: 14 }
      );
    } finally {
      clearAuthToken();
      browserB.restore();
    }
  } finally {
    await server.close();
    if (prevMongoUri !== undefined) process.env.MONGODB_URI = prevMongoUri;
    if (prevMongoUriAlt !== undefined) process.env.MONGO_URI = prevMongoUriAlt;
    if (prevVercel !== undefined) process.env.VERCEL = prevVercel;
  }
});

// ---------------------------------------------------------------------------
// 4. Active plan selection determinism (preferred plan, default plan, re-sync)
// ---------------------------------------------------------------------------

test('Phase 6.4: Active plan selection deterministically honors preferredPlanId, default flag, and freshness', async () => {
  const { storageService } = await import('../src/services/storageService.ts');
  const userId = 'usr_plan_select_test';
  const emptySecondary: SyllabusPlan = {
    id: 'plan_empty_draft',
    userId,
    ownerUserId: userId,
    title: 'Draft Plan',
    isDefault: false,
    subjects: [],
    createdAt: '2026-11-29T00:00:00.000Z',
    updatedAt: '2026-11-29T00:00:00.000Z',
  };
  const sscPopulated = buildSscCgl2026Curriculum(userId, 'plan_ssc_main');

  // Even when empty plan appears first in raw array, default SSC plan wins
  const sorted = sortSyllabusPlans([emptySecondary, sscPopulated]);
  assert.equal(sorted[0].id, 'plan_ssc_main');
  assert.equal(selectActiveSyllabusPlan([emptySecondary, sscPopulated])?.id, 'plan_ssc_main');

  const env = installBrowserEnvironment(async () => new Response(JSON.stringify({ success: true, plans: [] }), { status: 200 }));
  try {
    storageService.setCurrentUser({ id: userId, email: 'select@example.com', name: 'Selector' });
    storageService.saveSyllabusPlans([emptySecondary, sscPopulated]);
    // Without preferred ID, default populated SSC plan is chosen
    assert.equal(storageService.getActiveSyllabusPlan()?.id, 'plan_ssc_main');

    // Explicit per-user preference persists and overrides default
    storageService.setActiveSyllabusPlanId('plan_empty_draft');
    assert.equal(storageService.getActiveSyllabusPlan()?.id, 'plan_empty_draft');

    // Invalid/stale preferred ID cleanly falls back to default populated plan
    storageService.setActiveSyllabusPlanId('plan_nonexistent_id');
    assert.equal(storageService.getActiveSyllabusPlan()?.id, 'plan_ssc_main');
  } finally {
    storageService.clearUserData();
    env.restore();
  }
});

// ---------------------------------------------------------------------------
// 5 & 7: User switching, cache isolation, slow & out-of-order response guards
// ---------------------------------------------------------------------------

test('Phase 6.5 & 6.7: User switching clears syllabus caches and blocks late/out-of-order responses from contaminating newer state', async () => {
  const { storageService } = await import('../src/services/storageService.ts');

  const userA = 'usr_alpha_isolation';
  const userB = 'usr_beta_isolation';
  const planA = buildSscCgl2026Curriculum(userA, 'plan_alpha_ssc');
  const planB: SyllabusPlan = {
    id: 'plan_beta_upsc',
    userId: userB,
    ownerUserId: userB,
    title: 'UPSC 2026 Plan',
    isDefault: true,
    subjects: [],
    createdAt: '2026-11-28T12:00:00.000Z',
    updatedAt: '2026-11-28T12:00:00.000Z',
  };

  let resolveSlowReq1!: (res: Response) => void;
  let callIndex = 0;

  const env = installBrowserEnvironment((input) => {
    const url = String(input);
    if (url.includes('/api/syllabus')) {
      callIndex += 1;
      if (callIndex === 1) {
        // Request 1 (User A): intentionally slow
        return new Promise<Response>((resolve) => {
          resolveSlowReq1 = resolve;
        });
      }
      // Request 2 (User B): fast
      return Promise.resolve(
        new Response(JSON.stringify({ success: true, plans: [planB], activePlanId: planB.id }), {
          status: 200,
          headers: { 'Content-Type': 'application/json' },
        })
      );
    }
    return Promise.resolve(new Response(JSON.stringify({ success: true }), { status: 200 }));
  });

  try {
    // Start User A session and kick off slow syllabus request
    storageService.setCurrentUser({ id: userA, email: 'alpha@example.com', name: 'Alpha' });
    storageService.saveSyllabusPlans([planA]);
    storageService.setActiveSyllabusPlanId(planA.id);
    const req1Promise = storageService.syncSyllabusFromServer({ force: true });

    // Switch to User B BEFORE User A's request resolves (matching App.tsx handleLoginSuccess flow)
    storageService.clearUserData();
    storageService.setCurrentUser({ id: userB, email: 'beta@example.com', name: 'Beta' });

    // User A's cached syllabus & active plan key must be purged on logout/account switch
    assert.equal(env.storage.get(`habits_app_syllabus_plans_${userA}`), undefined);
    assert.equal(env.storage.get(`habits_app_active_syllabus_plan_${userA}`), undefined);
    assert.equal(storageService.getSyllabusPlans().length, 0);

    // User B fetches their own plan quickly
    const req2Result = await storageService.syncSyllabusFromServer({ force: true });
    assert.equal(req2Result.success, true);
    assert.equal(storageService.getActiveSyllabusPlan()?.id, planB.id);

    // Now User A's slow Request 1 resolves late!
    resolveSlowReq1(
      new Response(JSON.stringify({ success: true, plans: [planA], activePlanId: planA.id }), {
        status: 200,
        headers: { 'Content-Type': 'application/json' },
      })
    );
    const req1Result = await req1Promise;
    assert.equal(req1Result.stale, true, 'Late User A response must be marked stale and discarded');

    // User B's state MUST remain untouched (zero cross-user leakage!)
    const finalPlans = storageService.getSyllabusPlans();
    assert.equal(finalPlans.length, 1);
    assert.equal(finalPlans[0].id, planB.id);
    assert.equal(storageService.getActiveSyllabusPlan()?.id, planB.id);
  } finally {
    storageService.clearUserData();
    env.restore();
  }
});

test('Phase 6.7 (same-user out-of-order): Slower earlier sync response cannot overwrite fresher later response', async () => {
  const { storageService } = await import('../src/services/storageService.ts');
  const userId = 'usr_out_of_order';
  const staleEmptyPlans: SyllabusPlan[] = [];
  const freshPopulatedPlan = buildSscCgl2026Curriculum(userId, 'plan_fresh_ssc');

  let resolveReq1!: (res: Response) => void;
  let seq = 0;

  const env = installBrowserEnvironment((input) => {
    if (String(input).includes('/api/syllabus')) {
      seq += 1;
      if (seq === 1) {
        return new Promise<Response>((resolve) => {
          resolveReq1 = resolve;
        });
      }
      return Promise.resolve(
        new Response(
          JSON.stringify({ success: true, plans: [freshPopulatedPlan], activePlanId: freshPopulatedPlan.id }),
          { status: 200, headers: { 'Content-Type': 'application/json' } }
        )
      );
    }
    return Promise.resolve(new Response(JSON.stringify({ success: true }), { status: 200 }));
  });

  try {
    storageService.setCurrentUser({ id: userId, email: 'order@example.com', name: 'Order' });
    const firstPromise = storageService.syncSyllabusFromServer({ force: true });
    const secondResult = await storageService.syncSyllabusFromServer({ force: true });

    assert.equal(secondResult.success, true);
    assert.equal(storageService.getSyllabusPlans().length, 1);
    assert.equal(storageService.getActiveSyllabusPlan()?.id, freshPopulatedPlan.id);

    // Now the older, slower first response arrives with empty plans
    resolveReq1(
      new Response(JSON.stringify({ success: true, plans: staleEmptyPlans }), {
        status: 200,
        headers: { 'Content-Type': 'application/json' },
      })
    );
    const firstResult = await firstPromise;
    assert.equal(firstResult.stale, true);

    // Populated plan MUST remain intact
    assert.equal(storageService.getSyllabusPlans().length, 1);
    assert.equal(storageService.getActiveSyllabusPlan()?.id, freshPopulatedPlan.id);
  } finally {
    storageService.clearUserData();
    env.restore();
  }
});

// ---------------------------------------------------------------------------
// 6. API failure (503/network) vs legitimate empty syllabus
// ---------------------------------------------------------------------------

test('Phase 6.6: HTTP 503 and network errors never wipe cached populated syllabus or fake empty onboarding; legitimate 200 [] marks loaded empty', async () => {
  const { storageService } = await import('../src/services/storageService.ts');
  const userId = 'usr_error_vs_empty';
  const populated = buildSscCgl2026Curriculum(userId);

  let mode: '503' | 'network_error' | 'empty_200' = '503';
  const env = installBrowserEnvironment((input) => {
    if (String(input).includes('/api/syllabus')) {
      if (mode === '503') {
        return Promise.resolve(
          new Response(
            JSON.stringify({
              success: false,
              code: 'DATABASE_UNAVAILABLE',
              retryable: true,
              error: 'Database connection is temporarily unavailable.',
            }),
            { status: 503, headers: { 'Content-Type': 'application/json' } }
          )
        );
      }
      if (mode === 'network_error') {
        return Promise.reject(new Error('Failed to fetch'));
      }
      return Promise.resolve(
        new Response(JSON.stringify({ success: true, plans: [], activePlanId: null }), {
          status: 200,
          headers: { 'Content-Type': 'application/json' },
        })
      );
    }
    return Promise.resolve(new Response(JSON.stringify({ success: true }), { status: 200 }));
  });

  try {
    storageService.setCurrentUser({ id: userId, email: 'err@example.com', name: 'Err' });
    storageService.saveSyllabusPlans([populated]);

    // Case 1: HTTP 503 -> error state, populated cached syllabus MUST remain intact!
    mode = '503';
    const res503 = await storageService.syncSyllabusFromServer({ force: true });
    assert.equal(res503.success, false);
    assert.equal(res503.statusCode, 503);
    assert.equal(storageService.getSyllabusLoadState().status, 'error');
    assert.equal(storageService.getSyllabusPlans().length, 1);
    assert.equal(storageService.getActiveSyllabusPlan()?.id, populated.id);

    // Case 2: Network failure -> error state, populated cached syllabus MUST remain intact!
    mode = 'network_error';
    const resNet = await storageService.syncSyllabusFromServer({ force: true });
    assert.equal(resNet.success, false);
    assert.equal(storageService.getSyllabusLoadState().status, 'error');
    assert.equal(storageService.getSyllabusPlans().length, 1);

    // Case 3: Legitimate empty response from authoritative server (200 { success: true, plans: [] })
    mode = 'empty_200';
    const resEmpty = await storageService.syncSyllabusFromServer({ force: true });
    assert.equal(resEmpty.success, true);
    assert.equal(storageService.getSyllabusLoadState().status, 'loaded');
    assert.equal(storageService.getSyllabusPlans().length, 0);
  } finally {
    storageService.clearUserData();
    env.restore();
  }
});

// ---------------------------------------------------------------------------
// 8 & 9: Dashboard loading settles cleanly + failed optional/parallel requests do not block each other
// ---------------------------------------------------------------------------

test('Phase 6.8 & 6.9: Dashboard load settles reliably (including timeouts) and /api/sync failure does not block /api/syllabus hydration (and vice versa)', async () => {
  const { storageService } = await import('../src/services/storageService.ts');
  const userId = 'usr_parallel_isolation';
  const populated = buildSscCgl2026Curriculum(userId);

  let syncStatus: 'ok' | '503' | 'hang' = '503';
  let syllabusStatus: 'ok' | '503' = 'ok';

  const env = installBrowserEnvironment((input, init) => {
    const url = String(input);
    if (url.includes('/api/sync')) {
      if (syncStatus === 'hang') {
        return new Promise<Response>((_resolve, reject) => {
          init?.signal?.addEventListener('abort', () => {
            const err = new Error('The operation was aborted');
            err.name = 'AbortError';
            reject(err);
          });
        });
      }
      if (syncStatus === '503') {
        return Promise.resolve(new Response(JSON.stringify({ success: false, error: 'DB unavailable' }), { status: 503 }));
      }
      return Promise.resolve(
        new Response(
          JSON.stringify({
            success: true,
            tasks: [{ id: 'task_1', userId, title: 'Revise Geometry', date: '2026-11-28', scheduledDate: '2026-11-28', completed: false }],
            habits: [],
            habitCompletions: [],
            taskCompletions: [],
            focusSessions: [],
          }),
          { status: 200, headers: { 'Content-Type': 'application/json' } }
        )
      );
    }
    if (url.includes('/api/syllabus')) {
      if (syllabusStatus === '503') {
        return Promise.resolve(new Response(JSON.stringify({ success: false, error: 'DB unavailable' }), { status: 503 }));
      }
      return Promise.resolve(
        new Response(JSON.stringify({ success: true, plans: [populated], activePlanId: populated.id }), {
          status: 200,
          headers: { 'Content-Type': 'application/json' },
        })
      );
    }
    return Promise.resolve(new Response(JSON.stringify({ success: true }), { status: 200 }));
  });

  try {
    storageService.setCurrentUser({ id: userId, email: 'parallel@example.com', name: 'Parallel' });

    // Scenario A: /api/sync fails with 503, /api/syllabus succeeds -> syllabus MUST still hydrate!
    syncStatus = '503';
    syllabusStatus = 'ok';
    const [syncOkA, sylResA] = await Promise.all([
      storageService.loadFromServer({ force: true }),
      storageService.syncSyllabusFromServer({ force: true }),
    ]);
    assert.equal(syncOkA, false);
    assert.equal(storageService.isCurrentlyLoading(), false, 'isCurrentlyLoading must settle on error');
    assert.equal(sylResA.success, true);
    assert.equal(storageService.getActiveSyllabusPlan()?.id, populated.id);

    // Scenario B: /api/sync hangs -> timeout aborts cleanly and settles loading state (never stuck!)
    syncStatus = 'hang';
    let listenerNotified = false;
    const unsub = storageService.addLoadListener((res) => {
      listenerNotified = true;
      assert.equal(res.timedOut, true);
    });
    const timedOutResult = await storageService.loadFromServer({ force: true, timeoutMs: 40 });
    unsub();
    assert.equal(timedOutResult, false);
    assert.equal(listenerNotified, true);
    assert.equal(storageService.isCurrentlyLoading(), false, 'isCurrentlyLoading must settle on timeout');

    // Scenario C: /api/sync succeeds while /api/syllabus fails with 503 -> dashboard tasks hydrate cleanly!
    syncStatus = 'ok';
    syllabusStatus = '503';
    const [syncOkC, sylResC] = await Promise.all([
      storageService.loadFromServer({ force: true }),
      storageService.syncSyllabusFromServer({ force: true }),
    ]);
    assert.equal(syncOkC, true);
    assert.equal(storageService.getTasks().length, 1);
    assert.equal(storageService.getTasks()[0].title, 'Revise Geometry');
    assert.equal(sylResC.success, false);
    // Previously loaded syllabus must still be preserved
    assert.equal(storageService.getActiveSyllabusPlan()?.id, populated.id);
  } finally {
    storageService.clearUserData();
    env.restore();
  }
});

// ---------------------------------------------------------------------------
// 10. Offline changes preserved on 503/offline and synced on reconnect
// ---------------------------------------------------------------------------

test('Phase 6.10: Offline/503 task edits remain pending locally and sync cleanly upon reconnect', async () => {
  const { storageService } = await import('../src/services/storageService.ts');
  const userId = 'usr_offline_sync_phase6';

  let serverAcceptsWrites = false;
  let syncedPayloads: any[] = [];

  const env = installBrowserEnvironment(async (input, init) => {
    const url = String(input);
    if (url.includes('/api/sync') && init?.method === 'POST') {
      if (!serverAcceptsWrites) {
        return new Response(
          JSON.stringify({ success: false, code: 'DATABASE_UNAVAILABLE', retryable: true, error: 'DB down' }),
          { status: 503, headers: { 'Content-Type': 'application/json' } }
        );
      }
      syncedPayloads.push(JSON.parse(String(init.body || '{}')));
      return new Response(JSON.stringify({ success: true }), {
        status: 200,
        headers: { 'Content-Type': 'application/json' },
      });
    }
    return new Response(JSON.stringify({ success: true, plans: [] }), { status: 200 });
  });

  try {
    storageService.setCurrentUser({ id: userId, email: 'offline@example.com', name: 'Offline' });
    storageService.saveTask({
      title: 'Offline Mock Analysis',
      category: 'Personal Learning',
      date: '2026-11-28',
      scheduledDate: '2026-11-28',
      priority: 'high',
      completed: false,
      status: 'pending',
    } as any);

    // Attempt immediate sync while DB returns 503
    storageService.syncWithServer(true);
    await new Promise((r) => setTimeout(r, 80));

    assert.equal(
      env.dispatchedEvents.some((e) => e.type === 'tracker:sync_failed'),
      true,
      'Failed sync must emit tracker:sync_failed so offline queue preserves pending edits'
    );
    assert.equal(storageService.getTasks().length, 1, 'Local edit must be preserved');

    // Now DB recovers -> reconnect sync succeeds and persists payload
    serverAcceptsWrites = true;
    storageService.syncWithServer(true);
    await new Promise((r) => setTimeout(r, 80));

    assert.equal(
      env.dispatchedEvents.some((e) => e.type === 'tracker:sync_succeeded'),
      true,
      'Reconnect sync must emit tracker:sync_succeeded'
    );
    assert.equal(syncedPayloads.length, 1);
    assert.equal(syncedPayloads[0].tasks[0].title, 'Offline Mock Analysis');
  } finally {
    storageService.clearUserData();
    env.restore();
  }
});

// ---------------------------------------------------------------------------
// 11. MongoDB 503 fail-closed behavior on /api/syllabus AND authClient 503 session preservation
// ---------------------------------------------------------------------------

test('Phase 6.11a: GET/POST/PUT/DELETE /api/syllabus fail closed with HTTP 503 (never 200 plans:[]) when MongoDB is authoritative and unavailable', async () => {
  const prevVercel = process.env.VERCEL;
  const prevMongoUri = process.env.MONGODB_URI;
  const prevMongoUriAlt = process.env.MONGO_URI;
  const prevJwtSecret = process.env.JWT_SECRET;

  delete process.env.MONGODB_URI;
  delete process.env.MONGO_URI;
  delete process.env.VERCEL;
  process.env.JWT_SECRET = 'phase6-test-signing-secret-at-least-32-chars-2026';

  // Register a real test user to obtain a valid signed token from authService
  const reg = await authService.register(
    `failclosed_${Date.now()}@example.com`,
    'Password#2026!',
    'FailClosed',
    '127.0.0.1'
  );
  assert.equal(reg.success, true);
  assert.ok(reg.token);
  const token = reg.token!;

  // Now simulate Vercel serverless environment where MongoDB is authoritative but disconnected
  process.env.VERCEL = '1';

  const server = await startTestApiServer();

  // Stub auth session check so requests pass requireAuth and directly exercise syllabusRoutes fail-closed DB guards
  const origVerify = authService.verifySessionStateWithStatus.bind(authService);
  (authService as any).verifySessionStateWithStatus = async () => ({
    active: true,
    unavailable: false,
    role: 'student',
  });

  try {
    const authHeaders = {
      Authorization: `Bearer ${token}`,
      'Content-Type': 'application/json',
      'X-Requested-With': 'XMLHttpRequest',
    };

    // GET /api/syllabus MUST return 503 DATABASE_UNAVAILABLE — NEVER 200 { success: true, plans: [] }
    const getRes = await fetch(`${server.baseUrl}/api/syllabus`, { headers: authHeaders });
    assert.equal(getRes.status, 503, 'GET /api/syllabus must fail closed with 503 when MongoDB is unavailable');
    const getJson = (await getRes.json()) as any;
    assert.equal(getJson.success, false);
    assert.equal(getJson.code, 'DATABASE_UNAVAILABLE');
    assert.equal(getJson.retryable, true);
    assert.equal(getJson.plans, undefined, 'Must never return fabricated empty plans on 503');

    // POST /api/syllabus MUST fail closed with 503
    const postRes = await fetch(`${server.baseUrl}/api/syllabus`, {
      method: 'POST',
      headers: authHeaders,
      body: JSON.stringify({ title: 'Should Not Silently Succeed' }),
    });
    assert.equal(postRes.status, 503);

    // PUT /api/syllabus/:id MUST fail closed with 503
    const putRes = await fetch(`${server.baseUrl}/api/syllabus/plan_123`, {
      method: 'PUT',
      headers: authHeaders,
      body: JSON.stringify({ title: 'Updated' }),
    });
    assert.equal(putRes.status, 503);

    // DELETE /api/syllabus/:id MUST fail closed with 503
    const delRes = await fetch(`${server.baseUrl}/api/syllabus/plan_123`, {
      method: 'DELETE',
      headers: authHeaders,
    });
    assert.equal(delRes.status, 503);
  } finally {
    (authService as any).verifySessionStateWithStatus = origVerify;
    await server.close();
    if (prevVercel !== undefined) process.env.VERCEL = prevVercel;
    else delete process.env.VERCEL;
    if (prevMongoUri !== undefined) process.env.MONGODB_URI = prevMongoUri;
    if (prevMongoUriAlt !== undefined) process.env.MONGO_URI = prevMongoUriAlt;
    if (prevJwtSecret !== undefined) process.env.JWT_SECRET = prevJwtSecret;
    else delete process.env.JWT_SECRET;
  }
});

test('Phase 6.11b: authenticatedFetch 401 verification does NOT emit auth:session_expired or wipe session when /api/auth/me returns HTTP 503', async () => {
  const { authenticatedFetch, setAuthToken, getAuthToken, clearAuthToken } = await import(
    '../src/utils/authClient.ts'
  );

  const env = installBrowserEnvironment(async (input) => {
    const url = String(input);
    if (url.includes('/api/auth/me')) {
      return new Response(
        JSON.stringify({ success: false, authenticated: false, error: 'DB temporarily unavailable' }),
        { status: 503, headers: { 'Content-Type': 'application/json' } }
      );
    }
    return new Response(JSON.stringify({ success: false, error: 'Unauthorized' }), { status: 401 });
  });

  try {
    setAuthToken('valid_in_memory_jwt_token');
    const res = await authenticatedFetch('/api/tasks');
    assert.equal(res.status, 401);

    // Wait for the 500ms background verification timer to run
    await new Promise((r) => setTimeout(r, 650));

    assert.equal(
      env.dispatchedEvents.some((e) => e.type === 'auth:session_expired'),
      false,
      'Transient 503 from /api/auth/me must NEVER tear down session or emit auth:session_expired'
    );
    assert.equal(getAuthToken(), 'valid_in_memory_jwt_token', 'Auth token must be preserved during transient 503');
  } finally {
    clearAuthToken();
    env.restore();
  }
});
