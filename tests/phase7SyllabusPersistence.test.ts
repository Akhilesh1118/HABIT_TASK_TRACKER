import test from 'node:test';
import assert from 'node:assert/strict';
import express from 'express';
import cookieParser from 'cookie-parser';
import http from 'node:http';
import fs from 'node:fs';
import path from 'node:path';
import { execFileSync } from 'node:child_process';
import { authRouter } from '../server/routes/authRoutes.ts';
import { syllabusRouter } from '../server/routes/syllabusRoutes.ts';
import { taskRouter } from '../server/routes/taskRoutes.ts';
import { syncRouter } from '../server/routes/syncRoutes.ts';
import { dbService } from '../server/services/dbService.ts';
import { authService } from '../server/services/authService.ts';
import { calculateSyllabusStats } from '../shared/syllabusUtils.ts';
import { SYLLABUS_TEMPLATES } from '../shared/syllabusTemplates.ts';
import type { SyllabusPlan } from '../src/types.ts';

// ---------------------------------------------------------------------------
// Helpers: Ephemeral HTTP Server + Mock Browser Environment + Auth Registration
// ---------------------------------------------------------------------------

interface BrowserEnvHandle {
  storage: Map<string, string>;
  dispatchedEvents: Array<{ type: string; detail?: any }>;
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
  const dispatchedEvents: Array<{ type: string; detail?: any }> = [];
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
    dispatchedEvents,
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
  app.use('/api/tasks', taskRouter);
  app.use('/api/sync', syncRouter);

  const server = http.createServer(app);
  await new Promise<void>((resolve) => server.listen(0, '127.0.0.1', resolve));
  const address = server.address();
  const port = typeof address === 'object' && address ? address.port : 0;

  return {
    baseUrl: `http://127.0.0.1:${port}`,
    close: () => new Promise<void>((resolve, reject) => server.close((err) => (err ? reject(err) : resolve()))),
  };
}

let userSeq = 0;

async function registerTestUser(prefix: string): Promise<{ userId: string; email: string; name: string; token: string }> {
  userSeq += 1;
  const email = `${prefix}_${Date.now()}_${userSeq}@example.com`;
  const name = `Phase7 ${prefix}`;
  const reg = await authService.register(email, 'StrongPass!1234', name, `127.0.0.${(userSeq % 200) + 1}`);
  assert.equal(reg.success, true, `Failed to register test user: ${reg.error}`);
  assert.ok(reg.user?.userId && reg.token);
  return { userId: reg.user!.userId, email, name, token: reg.token! };
}

function buildSeededSscCurriculum(userId: string): SyllabusPlan {
  const now = '2026-04-01T10:00:00.000Z';
  const makeTopic = (id: string, name: string, status: 'completed' | 'not_started' = 'not_started') => ({
    id,
    name,
    status,
    difficulty: 'medium' as const,
    notes: '',
    studyTimeMinutes: status === 'completed' ? 45 : 0,
    subtopics: [],
    revision1: { completed: false },
    revision2: { completed: false },
    revision3: { completed: false },
    completedAt: status === 'completed' ? now : null,
    createdAt: now,
    updatedAt: now,
  });

  // Exactly 4 Subjects, 8 Chapters, 21 Topics, 3 Completed, 18 Pending, 14% Mastery
  return {
    id: `plan_ssc_existing_${userId}`,
    userId,
    ownerUserId: userId,
    title: 'SSC CGL 2026 Comprehensive Curriculum',
    targetExam: 'SSC CGL 2026',
    description: 'Existing production curriculum',
    isDefault: true,
    createdAt: now,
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
              makeTopic('top_01', 'Percentage', 'completed'),
              makeTopic('top_02', 'Profit & Loss', 'completed'),
              makeTopic('top_03', 'Ratio & Proportion', 'completed'),
            ],
          },
          {
            id: 'chap_adv',
            name: 'Advance Maths',
            order: 2,
            topics: [
              makeTopic('top_04', 'Geometry'),
              makeTopic('top_05', 'Trigonometry'),
              makeTopic('top_06', 'Algebra'),
            ],
          },
        ],
      },
      {
        id: 'subj_reason',
        name: 'General Intelligence & Reasoning',
        icon: '🧩',
        color: '#8b5cf6',
        order: 2,
        chapters: [
          {
            id: 'chap_verbal',
            name: 'Verbal Reasoning',
            order: 1,
            topics: [makeTopic('top_07', 'Analogy'), makeTopic('top_08', 'Number Series'), makeTopic('top_09', 'Coding-Decoding')],
          },
          {
            id: 'chap_nonverbal',
            name: 'Non-Verbal Reasoning',
            order: 2,
            topics: [makeTopic('top_10', 'Mirror Images'), makeTopic('top_11', 'Paper Folding')],
          },
        ],
      },
      {
        id: 'subj_eng',
        name: 'English Comprehension',
        icon: '📖',
        color: '#3b82f6',
        order: 3,
        chapters: [
          {
            id: 'chap_gram',
            name: 'Grammar',
            order: 1,
            topics: [makeTopic('top_12', 'Tenses'), makeTopic('top_13', 'Voice'), makeTopic('top_14', 'Narration')],
          },
          {
            id: 'chap_vocab',
            name: 'Vocabulary',
            order: 2,
            topics: [makeTopic('top_15', 'Synonyms'), makeTopic('top_16', 'Idioms')],
          },
        ],
      },
      {
        id: 'subj_ga',
        name: 'General Awareness',
        icon: '🌍',
        color: '#f59e0b',
        order: 4,
        chapters: [
          {
            id: 'chap_hist',
            name: 'History & Polity',
            order: 1,
            topics: [makeTopic('top_17', 'Ancient History'), makeTopic('top_18', 'Indian Constitution'), makeTopic('top_19', 'Modern History')],
          },
          {
            id: 'chap_sci',
            name: 'Science & Geography',
            order: 2,
            topics: [makeTopic('top_20', 'Physics Basics'), makeTopic('top_21', 'Indian Rivers')],
          },
        ],
      },
    ],
  };
}

async function waitForMicrotasks(ms = 60): Promise<void> {
  await new Promise((resolve) => setTimeout(resolve, ms));
}

// ---------------------------------------------------------------------------
// 1. Native Node 22 ESM Verification for ALL 11 Vercel Serverless Entrypoints
// ---------------------------------------------------------------------------

test('Phase 7.1: All 11 Vercel api/*.ts serverless functions load cleanly under native Node.js ESM (prevents ERR_MODULE_NOT_FOUND HTTP 500)', () => {
  const apiDir = path.resolve(process.cwd(), 'api');
  const apiFiles = fs
    .readdirSync(apiDir)
    .filter((f) => f.endsWith('.ts'))
    .sort();

  assert.equal(apiFiles.length, 11, 'Vercel Hobby function budget must remain strictly 11/12');
  assert.ok(apiFiles.includes('syllabus.ts'), 'api/syllabus.ts must be present');

  for (const file of apiFiles) {
    const out = execFileSync(
      process.execPath,
      ['-e', `import('./api/${file}').then((m) => { if (typeof m.default !== 'function') process.exit(2); console.log('OK:${file}'); })`],
      { cwd: process.cwd(), encoding: 'utf8', timeout: 15000 }
    );
    assert.ok(out.includes(`OK:${file}`), `api/${file} must import cleanly under native Node ESM`);
  }
});

// ---------------------------------------------------------------------------
// 2. Existing Syllabus Loading (4 Subjects / 8 Chapters / 21 Topics / 14% Mastery)
// ---------------------------------------------------------------------------

test('Phase 7.2: Existing SSC CGL 2026 syllabus loads intact with 4 subjects, 8 chapters, 21 topics, 3 completed, 18 pending, 14% mastery', async () => {
  const server = await startTestServer();
  const user = await registerTestUser('existing');
  const seeded = buildSeededSscCurriculum(user.userId);
  dbService.saveSyllabusPlan(user.userId, seeded);

  try {
    const res = await fetch(`${server.baseUrl}/api/syllabus`, {
      headers: { Authorization: `Bearer ${user.token}` },
    });
    assert.equal(res.status, 200);
    assert.ok(String(res.headers.get('cache-control') || '').includes('no-store'));

    const json = await res.json();
    assert.equal(json.success, true);
    assert.equal(json.plans.length, 1);

    const stats = calculateSyllabusStats(json.plans[0]);
    assert.equal(stats.totalSubjects, 4);
    assert.equal(stats.totalChapters, 8);
    assert.equal(stats.totalTopics, 21);
    assert.equal(stats.completedTopics, 3);
    assert.equal(stats.pendingTopics, 18);
    assert.equal(stats.completionPercentage, 14);
  } finally {
    dbService.deleteSyllabusPlan(user.userId, seeded.id);
    await server.close();
  }
});

// ---------------------------------------------------------------------------
// 3 & 4. Template Cloning, Read-Back & Ownership-Scoped Idempotency
// ---------------------------------------------------------------------------

test('Phase 7.3 & 7.4: SSC CGL template clones cleanly, persists to DB, and prevents duplicate creation on same clientRequestId without blocking other users or new plans', async () => {
  const server = await startTestServer();
  const userA = await registerTestUser('tpla');
  const userB = await registerTestUser('tplb');
  const createdIds: Array<{ userId: string; planId: string }> = [];

  try {
    const sharedReqId = `req_ssc_doubleclick_${Date.now()}`;

    // Concurrent double-click simulation for User A with identical clientRequestId
    const [res1, res2] = await Promise.all([
      fetch(`${server.baseUrl}/api/syllabus/templates/tpl_ssc_cgl/clone`, {
        method: 'POST',
        headers: { Authorization: `Bearer ${userA.token}`, 'Content-Type': 'application/json' },
        body: JSON.stringify({ clientRequestId: sharedReqId }),
      }),
      fetch(`${server.baseUrl}/api/syllabus/templates/tpl_ssc_cgl/clone`, {
        method: 'POST',
        headers: { Authorization: `Bearer ${userA.token}`, 'Content-Type': 'application/json' },
        body: JSON.stringify({ clientRequestId: sharedReqId }),
      }),
    ]);

    const j1 = await res1.json();
    const j2 = await res2.json();
    assert.equal(j1.success, true);
    assert.equal(j2.success, true);
    assert.equal(j1.plan.id, j2.plan.id, 'Concurrent duplicate submission must return identical plan ID');
    createdIds.push({ userId: userA.userId, planId: j1.plan.id });

    // Sequential retry after commit with same clientRequestId must also deduplicate
    const retryRes = await fetch(`${server.baseUrl}/api/syllabus/templates/tpl_ssc_cgl/clone`, {
      method: 'POST',
      headers: { Authorization: `Bearer ${userA.token}`, 'Content-Type': 'application/json' },
      body: JSON.stringify({ clientRequestId: sharedReqId }),
    });
    assert.equal(retryRes.status, 200);
    const retryJson = await retryRes.json();
    assert.equal(retryJson.deduplicated, true);
    assert.equal(retryJson.plan.id, j1.plan.id);

    // Verify User A has ONLY 1 plan in DB with zero-state topics
    const getARes = await fetch(`${server.baseUrl}/api/syllabus`, {
      headers: { Authorization: `Bearer ${userA.token}` },
    });
    const getAJson = await getARes.json();
    assert.equal(getAJson.plans.length, 1);
    const statsA = calculateSyllabusStats(getAJson.plans[0]);
    const sscTemplate = SYLLABUS_TEMPLATES.find((t) => t.id === 'tpl_ssc_cgl')!;
    assert.equal(statsA.totalSubjects, sscTemplate.subjects.length);
    assert.equal(statsA.completedTopics, 0);
    assert.equal(statsA.totalStudyMinutes, 0);
    assert.equal(statsA.totalRevisionsCompleted, 0);

    // Different user using the exact same clientRequestId MUST NOT collide (ownership-scoped, never global!)
    const userBRes = await fetch(`${server.baseUrl}/api/syllabus/templates/tpl_ssc_cgl/clone`, {
      method: 'POST',
      headers: { Authorization: `Bearer ${userB.token}`, 'Content-Type': 'application/json' },
      body: JSON.stringify({ clientRequestId: sharedReqId }),
    });
    assert.equal(userBRes.status, 201);
    const userBJson = await userBRes.json();
    assert.notEqual(userBJson.plan.id, j1.plan.id);
    assert.equal(userBJson.plan.userId, userB.userId);
    createdIds.push({ userId: userB.userId, planId: userBJson.plan.id });

    // User A with a NEW clientRequestId can legitimately create a second plan
    const secondPlanRes = await fetch(`${server.baseUrl}/api/syllabus/templates/tpl_upsc_cse/clone`, {
      method: 'POST',
      headers: { Authorization: `Bearer ${userA.token}`, 'Content-Type': 'application/json' },
      body: JSON.stringify({ clientRequestId: `req_upsc_new_${Date.now()}` }),
    });
    assert.equal(secondPlanRes.status, 201);
    const secondPlanJson = await secondPlanRes.json();
    createdIds.push({ userId: userA.userId, planId: secondPlanJson.plan.id });

    const getA2Json = await (
      await fetch(`${server.baseUrl}/api/syllabus`, { headers: { Authorization: `Bearer ${userA.token}` } })
    ).json();
    assert.equal(getA2Json.plans.length, 2, 'User must be allowed to create multiple distinct plans');
  } finally {
    for (const item of createdIds) {
      dbService.deleteSyllabusPlan(item.userId, item.planId);
    }
    await server.close();
  }
});

// ---------------------------------------------------------------------------
// 5–13. End-to-End CRUD Persistence (Plan, Subject, Chapter, Topic, Notes,
//       Difficulty, Revisions R1/R2/R3, Focus Study Minutes, Ownership Checks)
// ---------------------------------------------------------------------------

test('Phase 7.5–7.13: Full CRUD persistence (subjects, chapters, topics, status, notes, difficulty, R1/R2/R3, focus minutes, plan rename, concurrent topic updates, ownership isolation)', async () => {
  const server = await startTestServer();
  const userA = await registerTestUser('cruda');
  const userB = await registerTestUser('crudb');
  let planId = '';

  try {
    // 1. Create plan (attempting to spoof userId in body MUST be ignored)
    const createRes = await fetch(`${server.baseUrl}/api/syllabus`, {
      method: 'POST',
      headers: { Authorization: `Bearer ${userA.token}`, 'Content-Type': 'application/json' },
      body: JSON.stringify({
        id: `plan_custom_${Date.now()}`,
        userId: userB.userId,
        ownerUserId: userB.userId,
        title: 'My Custom Study Plan',
        targetExam: 'SSC CGL',
        isDefault: true,
      }),
    });
    assert.equal(createRes.status, 201);
    const createJson = await createRes.json();
    planId = createJson.plan.id;
    assert.equal(createJson.plan.userId, userA.userId, 'Server must derive ownership strictly from JWT');

    // 2. Plan rename via PUT /api/syllabus/:id must NOT create a duplicate plan
    const renameRes = await fetch(`${server.baseUrl}/api/syllabus/${planId}`, {
      method: 'PUT',
      headers: { Authorization: `Bearer ${userA.token}`, 'Content-Type': 'application/json' },
      body: JSON.stringify({ title: 'SSC CGL 2026 Master Plan', examDate: '2026-09-15' }),
    });
    assert.equal(renameRes.status, 200);
    const renameJson = await renameRes.json();
    assert.equal(renameJson.plan.title, 'SSC CGL 2026 Master Plan');
    assert.equal(renameJson.plan.examDate, '2026-09-15');

    // 3. Add two subjects with client-provided IDs -> IDs preserved exactly
    const sub1Id = `subj_math_${Date.now()}`;
    const sub2Id = `subj_eng_${Date.now()}`;
    const addSub1 = await fetch(`${server.baseUrl}/api/syllabus/${planId}/subjects`, {
      method: 'POST',
      headers: { Authorization: `Bearer ${userA.token}`, 'Content-Type': 'application/json' },
      body: JSON.stringify({ id: sub1Id, name: 'Mathematics', icon: '📐', color: '#10b981' }),
    });
    assert.equal(addSub1.status, 201);
    assert.equal((await addSub1.json()).subject.id, sub1Id);

    const addSub2 = await fetch(`${server.baseUrl}/api/syllabus/${planId}/subjects`, {
      method: 'POST',
      headers: { Authorization: `Bearer ${userA.token}`, 'Content-Type': 'application/json' },
      body: JSON.stringify({ id: sub2Id, name: 'English', icon: '📖', color: '#3b82f6' }),
    });
    assert.equal(addSub2.status, 201);

    // Edit subject name + reorder subjects
    const editSub1 = await fetch(`${server.baseUrl}/api/syllabus/${planId}/subjects/${sub1Id}`, {
      method: 'PUT',
      headers: { Authorization: `Bearer ${userA.token}`, 'Content-Type': 'application/json' },
      body: JSON.stringify({ name: 'Quantitative Maths' }),
    });
    assert.equal(editSub1.status, 200);
    assert.equal((await editSub1.json()).subject.name, 'Quantitative Maths');

    const reorderRes = await fetch(`${server.baseUrl}/api/syllabus/${planId}`, {
      method: 'PUT',
      headers: { Authorization: `Bearer ${userA.token}`, 'Content-Type': 'application/json' },
      body: JSON.stringify({ subjectIds: [sub2Id, sub1Id] }),
    });
    assert.equal(reorderRes.status, 200);
    const reorderJson = await reorderRes.json();
    assert.deepEqual(
      reorderJson.plan.subjects.map((s: any) => s.id),
      [sub2Id, sub1Id]
    );

    // 4. Add & edit chapter
    const chapId = `chap_num_${Date.now()}`;
    const addChapRes = await fetch(`${server.baseUrl}/api/syllabus/${planId}/subjects/${sub1Id}/chapters`, {
      method: 'POST',
      headers: { Authorization: `Bearer ${userA.token}`, 'Content-Type': 'application/json' },
      body: JSON.stringify({ id: chapId, name: 'Number System' }),
    });
    assert.equal(addChapRes.status, 201);

    const editChapRes = await fetch(`${server.baseUrl}/api/syllabus/${planId}/subjects/${sub1Id}/chapters/${chapId}`, {
      method: 'PUT',
      headers: { Authorization: `Bearer ${userA.token}`, 'Content-Type': 'application/json' },
      body: JSON.stringify({ name: 'Number System & Divisibility' }),
    });
    assert.equal(editChapRes.status, 200);

    // 5. Add topics + validate invalid status rejection
    const top1Id = `top_rem_${Date.now()}`;
    const top2Id = `top_hcf_${Date.now()}`;
    await fetch(`${server.baseUrl}/api/syllabus/${planId}/subjects/${sub1Id}/chapters/${chapId}/topics`, {
      method: 'POST',
      headers: { Authorization: `Bearer ${userA.token}`, 'Content-Type': 'application/json' },
      body: JSON.stringify({ id: top1Id, name: 'Remainder Theorem', difficulty: 'medium' }),
    });
    await fetch(`${server.baseUrl}/api/syllabus/${planId}/subjects/${sub1Id}/chapters/${chapId}/topics`, {
      method: 'POST',
      headers: { Authorization: `Bearer ${userA.token}`, 'Content-Type': 'application/json' },
      body: JSON.stringify({ id: top2Id, name: 'HCF & LCM', difficulty: 'easy' }),
    });

    // Invalid status MUST be rejected with HTTP 400
    const badStatusRes = await fetch(
      `${server.baseUrl}/api/syllabus/${planId}/subjects/${sub1Id}/chapters/${chapId}/topics/${top1Id}`,
      {
        method: 'PUT',
        headers: { Authorization: `Bearer ${userA.token}`, 'Content-Type': 'application/json' },
        body: JSON.stringify({ status: 'hacked_status' }),
      }
    );
    assert.equal(badStatusRes.status, 400);

    // Concurrent updates to Topic 1 and Topic 2 must both persist without clobbering each other
    const [updateTop1Res, updateTop2Res] = await Promise.all([
      fetch(
        `${server.baseUrl}/api/syllabus/${planId}/subjects/${sub1Id}/chapters/${chapId}/topics/${top1Id}`,
        {
          method: 'PUT',
          headers: { Authorization: `Bearer ${userA.token}`, 'Content-Type': 'application/json' },
          body: JSON.stringify({
            status: 'completed',
            difficulty: 'hard',
            notes: 'Euler & Fermat shortcuts practiced.',
            targetDate: '2026-08-20',
            revision1: { completed: true, date: '2026-08-21' },
            revision2: { completed: true, date: '2026-08-24' },
            revision3: { completed: true, date: '2026-08-30' },
            lastRevisionDate: '2026-08-30',
          }),
        }
      ),
      fetch(
        `${server.baseUrl}/api/syllabus/${planId}/subjects/${sub1Id}/chapters/${chapId}/topics/${top2Id}`,
        {
          method: 'PUT',
          headers: { Authorization: `Bearer ${userA.token}`, 'Content-Type': 'application/json' },
          body: JSON.stringify({ status: 'in_progress', notes: 'Practicing Euclidean algorithm' }),
        }
      ),
    ]);
    assert.equal(updateTop1Res.status, 200);
    assert.equal(updateTop2Res.status, 200);

    const studyRes = await fetch(`${server.baseUrl}/api/syllabus/topics/${top2Id}/study-time`, {
      method: 'POST',
      headers: { Authorization: `Bearer ${userA.token}`, 'Content-Type': 'application/json' },
      body: JSON.stringify({ minutes: 35 }),
    });
    assert.equal(studyRes.status, 200);

    // 6. Cross-user isolation: User B MUST NOT read, modify, or delete User A's plan/topics
    const bList = await (
      await fetch(`${server.baseUrl}/api/syllabus`, { headers: { Authorization: `Bearer ${userB.token}` } })
    ).json();
    assert.equal(bList.plans.length, 0, 'User B must see 0 plans owned by User A');

    const bUpdate = await fetch(`${server.baseUrl}/api/syllabus/${planId}`, {
      method: 'PUT',
      headers: { Authorization: `Bearer ${userB.token}`, 'Content-Type': 'application/json' },
      body: JSON.stringify({ title: 'Stolen Plan' }),
    });
    assert.equal(bUpdate.status, 404);

    const bDelete = await fetch(`${server.baseUrl}/api/syllabus/${planId}`, {
      method: 'DELETE',
      headers: { Authorization: `Bearer ${userB.token}` },
    });
    assert.equal(bDelete.status, 404);

    // 7. Reload via GET /api/syllabus and verify every persisted field
    const reloadJson = await (
      await fetch(`${server.baseUrl}/api/syllabus`, { headers: { Authorization: `Bearer ${userA.token}` } })
    ).json();
    assert.equal(reloadJson.plans.length, 1, 'Renaming plan must not create duplicates');

    const persistedPlan = reloadJson.plans[0];
    assert.equal(persistedPlan.title, 'SSC CGL 2026 Master Plan');
    const mathSub = persistedPlan.subjects.find((s: any) => s.id === sub1Id);
    assert.equal(mathSub.name, 'Quantitative Maths');
    const numChap = mathSub.chapters.find((c: any) => c.id === chapId);
    assert.equal(numChap.name, 'Number System & Divisibility');

    const pTop1 = numChap.topics.find((t: any) => t.id === top1Id);
    assert.equal(pTop1.status, 'completed');
    assert.equal(pTop1.difficulty, 'hard');
    assert.equal(pTop1.notes, 'Euler & Fermat shortcuts practiced.');
    assert.equal(pTop1.targetDate, '2026-08-20');
    assert.equal(pTop1.revision1.completed, true);
    assert.equal(pTop1.revision2.completed, true);
    assert.equal(pTop1.revision3.completed, true);
    assert.ok(pTop1.completedAt, 'completedAt timestamp must be persisted');

    const pTop2 = numChap.topics.find((t: any) => t.id === top2Id);
    assert.equal(pTop2.status, 'in_progress');
    assert.equal(pTop2.notes, 'Practicing Euclidean algorithm');
    assert.equal(pTop2.studyTimeMinutes, 35);

    // 8. Delete topic & plan cleanly
    const delTopRes = await fetch(
      `${server.baseUrl}/api/syllabus/${planId}/subjects/${sub1Id}/chapters/${chapId}/topics/${top2Id}`,
      { method: 'DELETE', headers: { Authorization: `Bearer ${userA.token}` } }
    );
    assert.equal(delTopRes.status, 200);

    const delPlanRes = await fetch(`${server.baseUrl}/api/syllabus/${planId}`, {
      method: 'DELETE',
      headers: { Authorization: `Bearer ${userA.token}` },
    });
    assert.equal(delPlanRes.status, 200);

    const afterDeleteJson = await (
      await fetch(`${server.baseUrl}/api/syllabus`, { headers: { Authorization: `Bearer ${userA.token}` } })
    ).json();
    assert.equal(afterDeleteJson.plans.length, 0);
  } finally {
    if (planId) dbService.deleteSyllabusPlan(userA.userId, planId);
    await server.close();
  }
});

// ---------------------------------------------------------------------------
// 14. Cross-Session / Incognito / Logout-Login Consistency via storageService
// ---------------------------------------------------------------------------

test('Phase 7.14: Frontend storageService template clone + edits persist to backend and restore identically in a fresh incognito session after logout/login', async () => {
  const server = await startTestServer();
  const user = await registerTestUser('cross');
  const realFetch = globalThis.fetch;

  const sessionFetch: typeof fetch = (input, init?: RequestInit) => {
    const url = typeof input === 'string' ? input : input instanceof URL ? input.toString() : input.url;
    const fullUrl = url.startsWith('http') ? url : `${server.baseUrl}${url}`;
    const headers = new Headers(init?.headers || {});
    headers.set('Authorization', `Bearer ${user.token}`);
    return realFetch(fullUrl, { ...(init || {}), headers });
  };

  const env = installBrowserEnvironment(sessionFetch);
  let createdPlanId = '';

  try {
    const { storageService } = await import('../src/services/storageService.ts');

    // Browser Session 1: log in, clone SSC CGL template via DB-confirmed async API
    storageService.setCurrentUser({ id: user.userId, name: user.name, email: user.email });
    const cloneResult = await storageService.cloneTemplateIntoPlanAsync('tpl_ssc_cgl', 'My Persistent SSC Plan');
    assert.equal(cloneResult.success, true);
    assert.ok(cloneResult.plan);
    createdPlanId = cloneResult.plan!.id;

    // Make real edits in Browser Session 1 (rename plan, complete topic, add notes, R1 revision, focus minutes)
    const firstSub = cloneResult.plan!.subjects[0];
    const firstChap = firstSub.chapters[0];
    const firstTopic = firstChap.topics[0];

    storageService.saveSyllabusPlan({ ...cloneResult.plan!, title: 'My Persistent SSC Plan (Renamed)' });
    storageService.updateTopic(createdPlanId, firstSub.id, firstChap.id, firstTopic.id, {
      status: 'completed',
      difficulty: 'hard',
      notes: 'Persisted across incognito sessions!',
    });
    storageService.toggleTopicRevision(createdPlanId, firstTopic.id, 1);
    storageService.addStudyTimeToTopic(firstTopic.id, 40);

    // Wait deterministically for async API writes to complete before simulating logout
    const deadline = Date.now() + 2000;
    while (
      Date.now() < deadline &&
      (storageService.hasPendingTaskMutations(user.userId) ||
        storageService.hasPendingSyllabusMutations(user.userId))
    ) {
      await waitForMicrotasks(50);
    }
    await waitForMicrotasks(250);

    // Simulate Logout (clears all local storage cache) + fresh Incognito login
    storageService.clearUserData();
    assert.equal(storageService.getSyllabusPlans().length, 0, 'Logout must clear cached syllabus');

    storageService.setCurrentUser({ id: user.userId, name: user.name, email: user.email });
    const hydrateRes = await storageService.syncSyllabusFromServer({ force: true });
    assert.equal(hydrateRes.success, true);
    assert.equal(hydrateRes.plans.length, 1, 'Plan rename must NOT have created a duplicate plan');

    const restoredPlan = hydrateRes.plans[0];
    assert.equal(restoredPlan.id, createdPlanId);
    assert.equal(restoredPlan.title, 'My Persistent SSC Plan (Renamed)');
    const restoredTopic = restoredPlan.subjects[0].chapters[0].topics[0];
    assert.equal(restoredTopic.status, 'completed');
    assert.equal(restoredTopic.difficulty, 'hard');
    assert.equal(restoredTopic.notes, 'Persisted across incognito sessions!');
    assert.equal(restoredTopic.revision1.completed, true);
    assert.equal(restoredTopic.studyTimeMinutes, 40);
  } finally {
    env.restore();
    if (createdPlanId) dbService.deleteSyllabusPlan(user.userId, createdPlanId);
    await server.close();
  }
});

// ---------------------------------------------------------------------------
// 16 & 17. Failed Template Creation Never Fakes Success + Preserves Existing Data
// ---------------------------------------------------------------------------

test('Phase 7.16 & 7.17: Failed template creation (HTTP 500/503) returns error without creating fake local plan or overwriting existing syllabus', async () => {
  const userId = `usr_p7_fail_tpl_${Date.now()}`;
  const existingPlan = buildSeededSscCurriculum(userId);

  const failingFetch: typeof fetch = async () =>
    new Response(
      JSON.stringify({
        success: false,
        code: 'DATABASE_UNAVAILABLE',
        retryable: true,
        error: 'Database connection is temporarily unavailable.',
      }),
      { status: 503, headers: { 'Content-Type': 'application/json' } }
    );

  const env = installBrowserEnvironment(failingFetch);

  try {
    const { storageService } = await import('../src/services/storageService.ts');
    storageService.setCurrentUser({ id: userId, name: 'Resilient User', email: `${userId}@example.com` });
    storageService.saveSyllabusPlans([existingPlan]);

    const res = await storageService.cloneTemplateIntoPlanAsync('tpl_ssc_cgl');
    assert.equal(res.success, false, 'Must report failure when database returns 503');
    assert.equal(res.plan, null);
    assert.equal(res.statusCode, 503);
    assert.ok(res.error && res.error.length > 0);

    // Existing syllabus MUST remain intact and NO fake duplicate plan created locally
    const plansAfter = storageService.getSyllabusPlans();
    assert.equal(plansAfter.length, 1);
    assert.equal(plansAfter[0].id, existingPlan.id);
    assert.equal(calculateSyllabusStats(plansAfter[0]).totalTopics, 21);
  } finally {
    env.restore();
  }
});

// ---------------------------------------------------------------------------
// 18. Optimistic Rollback on Non-Retryable 4xx Server Rejection
// ---------------------------------------------------------------------------

test('Phase 7.18: Non-retryable 404/403 server rejection rolls back optimistic topic edit and dispatches mutation error event', async () => {
  const userId = `usr_p7_rollback_${Date.now()}`;
  const existingPlan = buildSeededSscCurriculum(userId);
  const firstSub = existingPlan.subjects[0];
  const pendingTopic = existingPlan.subjects[0].chapters[1].topics[0]; // not_started

  const rejectFetch: typeof fetch = async () =>
    new Response(JSON.stringify({ success: false, error: 'Topic not found or unauthorized' }), {
      status: 404,
      headers: { 'Content-Type': 'application/json' },
    });

  const env = installBrowserEnvironment(rejectFetch);

  try {
    const { storageService } = await import('../src/services/storageService.ts');
    storageService.setCurrentUser({ id: userId, name: 'Rollback User', email: `${userId}@example.com` });
    storageService.saveSyllabusPlans([existingPlan]);

    storageService.updateTopic(existingPlan.id, firstSub.id, existingPlan.subjects[0].chapters[1].id, pendingTopic.id, {
      status: 'completed',
    });

    await waitForMicrotasks(80);

    // Rolled back to original not_started state
    const restoredPlan = storageService.getSyllabusPlans()[0];
    const restoredTopic = restoredPlan.subjects[0].chapters[1].topics[0];
    assert.equal(restoredTopic.status, 'not_started', '404 rejection must roll back optimistic topic edit');

    const errorEvent = env.dispatchedEvents.find((e) => e.type === 'habits:syllabus_mutation_error');
    assert.ok(errorEvent, 'Must emit habits:syllabus_mutation_error on rejection');
    assert.equal(errorEvent.detail.rolledBack, true);
    assert.equal(errorEvent.detail.retryable, false);
  } finally {
    env.restore();
  }
});

// ---------------------------------------------------------------------------
// 19. Offline Edit Preservation + FIFO Queue Replay on Reconnect
// ---------------------------------------------------------------------------

test('Phase 7.19: Offline syllabus edits queue locally without being overwritten by stale sync and replay cleanly on reconnect', async () => {
  const server = await startTestServer();
  const user = await registerTestUser('offline');
  const existingPlan = buildSeededSscCurriculum(user.userId);
  dbService.saveSyllabusPlan(user.userId, existingPlan);
  const realFetch = globalThis.fetch;

  let simulateOffline503 = true;
  const toggleFetch: typeof fetch = (input, init?: RequestInit) => {
    if (simulateOffline503) {
      return Promise.resolve(
        new Response(
          JSON.stringify({ success: false, code: 'DATABASE_UNAVAILABLE', retryable: true, error: 'DB unavailable' }),
          { status: 503, headers: { 'Content-Type': 'application/json' } }
        )
      );
    }
    const url = typeof input === 'string' ? input : input instanceof URL ? input.toString() : input.url;
    const fullUrl = url.startsWith('http') ? url : `${server.baseUrl}${url}`;
    const headers = new Headers(init?.headers || {});
    headers.set('Authorization', `Bearer ${user.token}`);
    return realFetch(fullUrl, { ...(init || {}), headers });
  };

  const env = installBrowserEnvironment(toggleFetch);

  try {
    const { storageService } = await import('../src/services/storageService.ts');
    storageService.setCurrentUser({ id: user.userId, name: user.name, email: user.email });
    storageService.saveSyllabusPlans([existingPlan]);

    const sub = existingPlan.subjects[0];
    const chap = sub.chapters[1];
    const topic = chap.topics[0]; // top_04 Geometry

    // Edit while server returns 503 -> must preserve locally AND queue operation
    storageService.updateTopic(existingPlan.id, sub.id, chap.id, topic.id, {
      status: 'completed',
      notes: 'Completed offline on train',
    });
    await waitForMicrotasks(80);

    assert.equal(storageService.hasPendingSyllabusMutations(), true, 'Failed 503 edit must be queued for retry');
    const localAfterOffline = storageService.getSyllabusPlans()[0].subjects[0].chapters[1].topics[0];
    assert.equal(localAfterOffline.status, 'completed', 'Local optimistic edit must be preserved while offline');

    // Attempting syncSyllabusFromServer while still 503 must NOT clobber local edit
    const blockedSync = await storageService.syncSyllabusFromServer({ force: true });
    assert.equal(blockedSync.success, false);
    assert.equal(
      storageService.getSyllabusPlans()[0].subjects[0].chapters[1].topics[0].notes,
      'Completed offline on train'
    );

    // Reconnect: syncSyllabusFromServer flushes pending queue BEFORE pulling latest server state!
    simulateOffline503 = false;
    const reconnectSync = await storageService.syncSyllabusFromServer({ force: true });
    assert.equal(reconnectSync.success, true);
    assert.equal(storageService.hasPendingSyllabusMutations(), false, 'Pending syllabus queue must be empty after flush');

    // Verify server persisted the offline edit
    const serverRes = await realFetch(`${server.baseUrl}/api/syllabus`, {
      headers: { Authorization: `Bearer ${user.token}` },
    });
    const serverJson = await serverRes.json();
    const serverTopic = serverJson.plans[0].subjects[0].chapters[1].topics[0];
    assert.equal(serverTopic.status, 'completed');
    assert.equal(serverTopic.notes, 'Completed offline on train');
  } finally {
    env.restore();
    dbService.deleteSyllabusPlan(user.userId, existingPlan.id);
    await server.close();
  }
});

// ---------------------------------------------------------------------------
// 20. Fail-Closed 503 on Template Clone + No Secret/URI Leakage in Diagnostics
// ---------------------------------------------------------------------------

test('Phase 7.20: Template clone fails closed with HTTP 503 when authoritative MongoDB is unavailable and never leaks secrets or URIs', async () => {
  const prevVercel = process.env.VERCEL;
  const prevMongoUri = process.env.MONGODB_URI;
  const prevMongoUriAlt = process.env.MONGO_URI;
  const prevJwtSecret = process.env.JWT_SECRET;
  const origVerify = authService.verifySessionStateWithStatus.bind(authService);

  delete process.env.MONGODB_URI;
  delete process.env.MONGO_URI;
  delete process.env.VERCEL;
  process.env.JWT_SECRET = 'phase7-test-signing-secret-at-least-32-chars-2026';

  const server = await startTestServer();
  const user = await registerTestUser('failclosed');

  const capturedWarns: string[] = [];
  const origWarn = console.warn;
  console.warn = (...args: any[]) => {
    capturedWarns.push(args.map((a) => String(a)).join(' '));
  };

  try {
    process.env.VERCEL = '1';
    (authService as any).verifySessionStateWithStatus = async () => ({
      active: true,
      unavailable: false,
      role: 'user',
    });

    const res = await fetch(`${server.baseUrl}/api/syllabus/templates/tpl_ssc_cgl/clone`, {
      method: 'POST',
      headers: { Authorization: `Bearer ${user.token}`, 'Content-Type': 'application/json' },
      body: JSON.stringify({ clientRequestId: `req_fc_${Date.now()}` }),
    });
    assert.equal(res.status, 503);
    const json = await res.json();
    assert.equal(json.success, false);
    assert.equal(json.code, 'DATABASE_UNAVAILABLE');
    assert.equal(json.retryable, true);

    const combinedLogs = capturedWarns.join('\n');
    assert.ok(combinedLogs.includes('DATABASE_UNAVAILABLE'), 'Safe diagnostic error category should be logged');
    assert.equal(combinedLogs.includes(user.token), false, 'JWT must NEVER appear in diagnostic logs');
    assert.equal(combinedLogs.includes('mongodb+srv://'), false, 'Database URI must NEVER appear in logs');
  } finally {
    (authService as any).verifySessionStateWithStatus = origVerify;
    console.warn = origWarn;
    if (prevVercel === undefined) delete process.env.VERCEL;
    else process.env.VERCEL = prevVercel;
    if (prevMongoUri === undefined) delete process.env.MONGODB_URI;
    else process.env.MONGODB_URI = prevMongoUri;
    if (prevMongoUriAlt === undefined) delete process.env.MONGO_URI;
    else process.env.MONGO_URI = prevMongoUriAlt;
    if (prevJwtSecret === undefined) delete process.env.JWT_SECRET;
    else process.env.JWT_SECRET = prevJwtSecret;
    await server.close();
  }
});
