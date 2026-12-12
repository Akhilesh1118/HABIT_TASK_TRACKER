import { describe, it } from 'node:test';
import assert from 'node:assert/strict';
import http from 'node:http';
import express from 'express';
import mongoose from 'mongoose';

import { syncRouter } from '../server/routes/syncRoutes.ts';
import { authService } from '../server/services/authService.ts';
import { dbService, getTodayISTStr } from '../server/services/dbService.ts';
import {
  RevisionScheduleModel,
  TaskModel,
  TaskCompletionModel,
  STUDY_INDEX_DEFINITIONS,
} from '../server/models/HabitData.ts';
import { UserModel } from '../server/models/User.ts';
import { RevokedTokenModel } from '../server/models/AuthSecurity.ts';
import {
  getCanonicalRevisionScheduleId,
  mergeRevisionScheduleProgress,
  reconcileRevisionSchedules,
  reconcileStaleRevisionTasks,
} from '../server/utils/studySyncValidation.ts';
import type { Task, TopicRevisionSchedule } from '../src/types.ts';

function addDays(dateStr: string, offset: number): string {
  const [y, m, d] = dateStr.split('-').map(Number);
  const dt = new Date(Date.UTC(y, m - 1, d + offset));
  return dt.toISOString().slice(0, 10);
}

function makeSchedule(
  overrides: Partial<TopicRevisionSchedule> & { id: string; userId: string }
): TopicRevisionSchedule {
  const today = getTodayISTStr();
  const baseSteps = overrides.steps || [
    {
      stepIndex: 0,
      dayOffset: 0,
      label: 'Learn',
      scheduledDate: today,
      completed: true,
      completedAt: `${today}T04:00:00.000Z`,
    },
    {
      stepIndex: 1,
      dayOffset: 1,
      label: 'R1',
      scheduledDate: addDays(today, 1),
      completed: false,
      taskId: `rev_task_${overrides.id}_step_1`,
    },
    {
      stepIndex: 2,
      dayOffset: 3,
      label: 'R2',
      scheduledDate: addDays(today, 3),
      completed: false,
      taskId: `rev_task_${overrides.id}_step_2`,
    },
    {
      stepIndex: 3,
      dayOffset: 7,
      label: 'R3',
      scheduledDate: addDays(today, 7),
      completed: false,
      taskId: `rev_task_${overrides.id}_step_3`,
    },
  ];
  return {
    id: overrides.id,
    userId: overrides.userId,
    subject: overrides.subject || 'Quant',
    topic: overrides.topic || 'Percentages',
    learnedDate: overrides.learnedDate || today,
    customIntervals: overrides.customIntervals || [0, 1, 3, 7],
    steps: baseSteps,
    currentStepIndex: overrides.currentStepIndex ?? 1,
    nextRevisionDate: overrides.nextRevisionDate ?? addDays(today, 1),
    status: overrides.status || 'active',
    totalRevisionsCompleted: overrides.totalRevisionsCompleted ?? baseSteps.filter((s) => s.completed).length,
    syllabusPlanId: overrides.syllabusPlanId,
    syllabusTopicId: overrides.syllabusTopicId,
    createdAt: overrides.createdAt || '2026-12-01T05:00:00.000Z',
    updatedAt: overrides.updatedAt || '2026-12-01T05:00:00.000Z',
  };
}

function createFakeReadyState(value: number): () => void {
  const conn: any = mongoose.connection;
  const descriptor = Object.getOwnPropertyDescriptor(conn, 'readyState');
  Object.defineProperty(conn, 'readyState', {
    configurable: true,
    get: () => value,
  });
  return () => {
    if (descriptor) {
      Object.defineProperty(conn, 'readyState', descriptor);
    } else {
      delete conn.readyState;
    }
  };
}

/**
 * In-memory MongoDB simulator that faithfully enforces:
 * - `{ id: 1, userId: 1 }` unique index on `revisionschedules`
 * - `uniq_user_syllabus_revision_schedule`: `{ userId: 1, syllabusTopicId: 1 }` partial unique index
 *   with `partialFilterExpression: { syllabusTopicId: { $type: 'string', $gt: '' } }`
 * - Strict `userId` scoping on `find`, `findOne`, `updateOne`, and `deleteMany`
 */
class UniqueIndexRevisionCollectionMock {
  public docs: Array<Record<string, any>> = [];
  public deleteManyCalls: Array<Record<string, any>> = [];
  public updateOneCalls: Array<{ filter: Record<string, any>; update: Record<string, any>; options: any }> = [];
  public failNextUpdateWith: Error | null = null;
  public injectConcurrentRaceOnce: { docToInsertBeforeThrow: Record<string, any> } | null = null;

  private matchesFilter(doc: Record<string, any>, filter: Record<string, any>): boolean {
    for (const [key, cond] of Object.entries(filter)) {
      const val = doc[key];
      if (cond && typeof cond === 'object' && !Array.isArray(cond)) {
        if ('$nin' in cond && Array.isArray(cond.$nin)) {
          if (val !== undefined && val !== null && cond.$nin.includes(val)) return false;
        } else if ('$in' in cond && Array.isArray(cond.$in)) {
          if (!cond.$in.includes(val)) return false;
        }
      } else if (val !== cond) {
        return false;
      }
    }
    return true;
  }

  private assertUniqueIndexes(candidate: Record<string, any>, ignoreIndex: number): void {
    for (let i = 0; i < this.docs.length; i++) {
      if (i === ignoreIndex) continue;
      const other = this.docs[i];
      if (other.userId === candidate.userId && other.id === candidate.id) {
        const err: any = new Error('E11000 duplicate key error collection: revisionschedules index: id_1_userId_1');
        err.code = 11000;
        throw err;
      }
      const candTopic = typeof candidate.syllabusTopicId === 'string' && candidate.syllabusTopicId > '' ? candidate.syllabusTopicId : null;
      const otherTopic = typeof other.syllabusTopicId === 'string' && other.syllabusTopicId > '' ? other.syllabusTopicId : null;
      if (candTopic && otherTopic && other.userId === candidate.userId && otherTopic === candTopic) {
        const err: any = new Error(
          `E11000 duplicate key error collection: revisionschedules index: ${STUDY_INDEX_DEFINITIONS.revisionScheduleSyllabusTopicUnique.options.name}`
        );
        err.code = 11000;
        throw err;
      }
    }
  }

  public find(filter: Record<string, any>) {
    const matched = this.docs.filter((d) => this.matchesFilter(d, filter)).map((d) => structuredClone(d));
    const chain: any = {
      select: () => chain,
      sort: () => chain,
      lean: async () => matched,
    };
    return chain;
  }

  public findOne(filter: Record<string, any>) {
    const matched = this.docs.find((d) => this.matchesFilter(d, filter));
    const result = matched ? structuredClone(matched) : null;
    const chain: any = {
      select: () => chain,
      lean: async () => result,
    };
    return chain;
  }

  public async updateOne(filter: Record<string, any>, update: Record<string, any>, options: any = {}) {
    this.updateOneCalls.push({ filter: structuredClone(filter), update: structuredClone(update), options });

    if (this.failNextUpdateWith) {
      const err = this.failNextUpdateWith;
      this.failNextUpdateWith = null;
      throw err;
    }

    if (this.injectConcurrentRaceOnce && options?.upsert) {
      const raceDoc = structuredClone(this.injectConcurrentRaceOnce.docToInsertBeforeThrow);
      this.injectConcurrentRaceOnce = null;
      this.docs.push(raceDoc);
      const err: any = new Error(
        `E11000 duplicate key error collection: revisionschedules index: ${STUDY_INDEX_DEFINITIONS.revisionScheduleSyllabusTopicUnique.options.name}`
      );
      err.code = 11000;
      throw err;
    }

    const idx = this.docs.findIndex((d) => this.matchesFilter(d, filter));
    const setPayload = update.$set || {};

    if (idx !== -1) {
      const nextDoc = { ...this.docs[idx], ...structuredClone(setPayload) };
      this.assertUniqueIndexes(nextDoc, idx);
      this.docs[idx] = nextDoc;
      return { matchedCount: 1, modifiedCount: 1, upsertedCount: 0 };
    }

    if (options?.upsert) {
      const newDoc = { ...structuredClone(filter), ...structuredClone(setPayload) };
      this.assertUniqueIndexes(newDoc, -1);
      this.docs.push(newDoc);
      return { matchedCount: 0, modifiedCount: 0, upsertedCount: 1 };
    }

    return { matchedCount: 0, modifiedCount: 0, upsertedCount: 0 };
  }

  public async deleteMany(filter: Record<string, any>) {
    this.deleteManyCalls.push(structuredClone(filter));
    const before = this.docs.length;
    this.docs = this.docs.filter((d) => !this.matchesFilter(d, filter));
    return { deletedCount: before - this.docs.length };
  }
}

async function withMongoSimulatedSyncApp(
  fn: (ctx: {
    baseUrl: string;
    revCol: UniqueIndexRevisionCollectionMock;
    tasksCol: Array<Record<string, any>>;
    taskCompsCol: Array<Record<string, any>>;
    tokenFor: (userId: string) => string;
  }) => Promise<void>
): Promise<void> {
  const prevMongoUri = process.env.MONGODB_URI;
  const restoreReadyState = createFakeReadyState(1);
  process.env.MONGODB_URI = 'mongodb+srv://staging_user:staging_pass@staging.example.net/habit_tracker_staging';

  const revCol = new UniqueIndexRevisionCollectionMock();
  const tasksCol: Array<Record<string, any>> = [];
  const taskCompsCol: Array<Record<string, any>> = [];

  const origRevFind = RevisionScheduleModel.find;
  const origRevFindOne = RevisionScheduleModel.findOne;
  const origRevUpdateOne = RevisionScheduleModel.updateOne;
  const origRevDeleteMany = RevisionScheduleModel.deleteMany;
  const origTaskFind = TaskModel.find;
  const origTaskBulkWrite = TaskModel.bulkWrite;
  const origTaskCompFind = TaskCompletionModel.find;
  const origTaskCompBulkWrite = TaskCompletionModel.bulkWrite;
  const origTaskCompDeleteMany = TaskCompletionModel.deleteMany;
  const origUserUpdateOne = UserModel.updateOne;
  const origUserFindOne = UserModel.findOne;
  const origRevokedFindOne = RevokedTokenModel.findOne;
  const origVerifySession = authService.verifySessionStateWithStatus.bind(authService);

  (authService as any).verifySessionStateWithStatus = async () => ({ active: true });
  (RevokedTokenModel as any).findOne = () => ({ select: () => ({ lean: async () => null }) });
  (UserModel as any).findOne = () => ({
    select: () => ({ lean: async () => ({ studyModulesPersisted: true, role: 'user', isDeactivated: false, tokenVersion: 0 }) }),
  });
  (UserModel as any).updateOne = async () => ({ acknowledged: true });

  (RevisionScheduleModel as any).find = (filter: any) => revCol.find(filter);
  (RevisionScheduleModel as any).findOne = (filter: any) => revCol.findOne(filter);
  (RevisionScheduleModel as any).updateOne = (filter: any, update: any, opts: any) => revCol.updateOne(filter, update, opts);
  (RevisionScheduleModel as any).deleteMany = (filter: any) => revCol.deleteMany(filter);

  (TaskModel as any).find = (filter: any) => {
    const matched = tasksCol
      .filter((t) => !filter?.userId || t.userId === filter.userId)
      .map((t) => structuredClone(t));
    const chain: any = {
      select: () => chain,
      sort: () => chain,
      lean: async () => matched,
    };
    return chain;
  };
  (TaskModel as any).bulkWrite = async (ops: any[]) => {
    for (const op of ops) {
      if (op.updateOne) {
        const { filter, update, upsert } = op.updateOne;
        const idx = tasksCol.findIndex((t) => t.id === filter.id && t.userId === filter.userId);
        if (idx !== -1) {
          tasksCol[idx] = { ...tasksCol[idx], ...structuredClone(update.$set) };
        } else if (upsert) {
          tasksCol.push(structuredClone(update.$set));
        }
      }
    }
    return { ok: 1 };
  };

  (TaskCompletionModel as any).find = (filter: any) => {
    const matched = taskCompsCol
      .filter((c) => !filter?.userId || c.userId === filter.userId)
      .map((c) => structuredClone(c));
    const chain: any = {
      select: () => chain,
      lean: async () => matched,
    };
    return chain;
  };
  (TaskCompletionModel as any).bulkWrite = async (ops: any[]) => {
    for (const op of ops) {
      if (op.updateOne) {
        const { filter, update, upsert } = op.updateOne;
        const idx = taskCompsCol.findIndex(
          (c) => c.taskId === filter.taskId && c.date === filter.date && c.userId === filter.userId
        );
        if (idx !== -1) {
          taskCompsCol[idx] = { ...taskCompsCol[idx], ...structuredClone(update.$set) };
        } else if (upsert) {
          taskCompsCol.push(structuredClone(update.$set));
        }
      }
    }
    return { ok: 1 };
  };
  (TaskCompletionModel as any).deleteMany = async (filter: any) => {
    const ids: string[] = filter?.taskId?.$in || [];
    for (let i = taskCompsCol.length - 1; i >= 0; i--) {
      const c = taskCompsCol[i];
      if (c.userId === filter.userId && c.date === filter.date && ids.includes(c.taskId)) {
        taskCompsCol.splice(i, 1);
      }
    }
    return { deletedCount: ids.length };
  };

  const app = express();
  app.use(express.json());
  app.use('/api/sync', syncRouter);

  const server = http.createServer(app);
  await new Promise<void>((resolve) => server.listen(0, '127.0.0.1', () => resolve()));
  const addr = server.address();
  const baseUrl = `http://127.0.0.1:${typeof addr === 'object' && addr ? addr.port : 0}`;

  const tokenFor = (userId: string) =>
    authService.issueToken({
      userId,
      email: `${userId}@staging.test`,
      name: userId,
      role: 'user',
    });

  try {
    await fn({ baseUrl, revCol, tasksCol, taskCompsCol, tokenFor });
  } finally {
    await new Promise<void>((resolve) => server.close(() => resolve()));
    (RevisionScheduleModel as any).find = origRevFind;
    (RevisionScheduleModel as any).findOne = origRevFindOne;
    (RevisionScheduleModel as any).updateOne = origRevUpdateOne;
    (RevisionScheduleModel as any).deleteMany = origRevDeleteMany;
    (TaskModel as any).find = origTaskFind;
    (TaskModel as any).bulkWrite = origTaskBulkWrite;
    (TaskCompletionModel as any).find = origTaskCompFind;
    (TaskCompletionModel as any).bulkWrite = origTaskCompBulkWrite;
    (TaskCompletionModel as any).deleteMany = origTaskCompDeleteMany;
    (UserModel as any).updateOne = origUserUpdateOne;
    (UserModel as any).findOne = origUserFindOne;
    (RevokedTokenModel as any).findOne = origRevokedFindOne;
    (authService as any).verifySessionStateWithStatus = origVerifySession;
    restoreReadyState();
    if (prevMongoUri === undefined) delete process.env.MONGODB_URI;
    else process.env.MONGODB_URI = prevMongoUri;
  }
}

describe('Phase 8.3.1 — Revision Schedule ID Replacement & Safe Reconciliation Suite', () => {
  it('A. Existing schedule with canonical ID receives another sync -> one schedule; R1/R2/R3 progress preserved', async () => {
    const today = getTodayISTStr();
    const userId = `usr_p831_a_${Date.now()}`;
    const topicId = 'topic_algebra_01';
    const canonicalId = getCanonicalRevisionScheduleId(topicId)!;
    assert.equal(canonicalId, `rev_topic_${topicId}`);

    await withMongoSimulatedSyncApp(async ({ baseUrl, revCol, tokenFor }) => {
      const r1CompletedAt = `${today}T06:00:00.000Z`;
      const r2CompletedAt = `${today}T07:00:00.000Z`;
      revCol.docs.push(
        makeSchedule({
          id: canonicalId,
          userId,
          syllabusTopicId: topicId,
          steps: [
            { stepIndex: 0, dayOffset: 0, label: 'Learn', scheduledDate: addDays(today, -3), completed: true, completedAt: `${addDays(today, -3)}T05:00:00.000Z` },
            { stepIndex: 1, dayOffset: 1, label: 'R1', scheduledDate: addDays(today, -2), completed: true, completedAt: r1CompletedAt, taskId: `rev_task_${canonicalId}_step_1`, accuracy: 88 },
            { stepIndex: 2, dayOffset: 3, label: 'R2', scheduledDate: today, completed: false, taskId: `rev_task_${canonicalId}_step_2` },
            { stepIndex: 3, dayOffset: 7, label: 'R3', scheduledDate: addDays(today, 4), completed: false, taskId: `rev_task_${canonicalId}_step_3` },
          ],
          updatedAt: r1CompletedAt,
        })
      );

      // Client completes R2 and syncs again with canonical ID
      const incoming = makeSchedule({
        id: canonicalId,
        userId,
        syllabusTopicId: topicId,
        steps: [
          { stepIndex: 0, dayOffset: 0, label: 'Learn', scheduledDate: addDays(today, -3), completed: true, completedAt: `${addDays(today, -3)}T05:00:00.000Z` },
          { stepIndex: 1, dayOffset: 1, label: 'R1', scheduledDate: addDays(today, -2), completed: true, completedAt: r1CompletedAt, taskId: `rev_task_${canonicalId}_step_1`, accuracy: 88 },
          { stepIndex: 2, dayOffset: 3, label: 'R2', scheduledDate: today, completed: true, completedAt: r2CompletedAt, taskId: `rev_task_${canonicalId}_step_2`, accuracy: 94 },
          { stepIndex: 3, dayOffset: 7, label: 'R3', scheduledDate: addDays(today, 4), completed: false, taskId: `rev_task_${canonicalId}_step_3` },
        ],
        updatedAt: r2CompletedAt,
      });

      const res = await fetch(`${baseUrl}/api/sync`, {
        method: 'POST',
        headers: { Authorization: `Bearer ${tokenFor(userId)}`, 'Content-Type': 'application/json' },
        body: JSON.stringify({ revisionSchedules: [incoming] }),
      });
      assert.equal(res.status, 200);

      const userDocs = revCol.docs.filter((d) => d.userId === userId);
      assert.equal(userDocs.length, 1, 'Exactly one canonical revision schedule must exist');
      assert.equal(userDocs[0].id, canonicalId);
      assert.equal(userDocs[0].steps[1].completed, true);
      assert.equal(userDocs[0].steps[1].completedAt, r1CompletedAt);
      assert.equal(userDocs[0].steps[2].completed, true);
      assert.equal(userDocs[0].steps[2].completedAt, r2CompletedAt);
      assert.equal(userDocs[0].totalRevisionsCompleted, 3);
    });
  });

  it('B. Existing schedule has legacy ID, incoming client sends canonical ID -> in-place reconciliation preserves history without E11000', async () => {
    const today = getTodayISTStr();
    const userId = `usr_p831_b_${Date.now()}`;
    const topicId = 'topic_polity_fr';
    const legacyId = 'rev_1709000000_ab12';
    const canonicalId = `rev_topic_${topicId}`;
    const r1DoneAt = `${addDays(today, -1)}T08:30:00.000Z`;

    await withMongoSimulatedSyncApp(async ({ baseUrl, revCol, tokenFor }) => {
      // Pre-Phase-8.1 legacy schedule stored in MongoDB with completed R1 progress
      revCol.docs.push(
        makeSchedule({
          id: legacyId,
          userId,
          syllabusTopicId: topicId,
          steps: [
            { stepIndex: 0, dayOffset: 0, label: 'Learn', scheduledDate: addDays(today, -2), completed: true, completedAt: `${addDays(today, -2)}T05:00:00.000Z` },
            { stepIndex: 1, dayOffset: 1, label: 'R1', scheduledDate: addDays(today, -1), completed: true, completedAt: r1DoneAt, taskId: `rev_task_${legacyId}_step_1`, notes: 'Revised Articles 12-35', accuracy: 92 },
            { stepIndex: 2, dayOffset: 3, label: 'R2', scheduledDate: addDays(today, 1), completed: false, taskId: `rev_task_${legacyId}_step_2` },
            { stepIndex: 3, dayOffset: 7, label: 'R3', scheduledDate: addDays(today, 5), completed: false, taskId: `rev_task_${legacyId}_step_3` },
          ],
          updatedAt: r1DoneAt,
        })
      );

      // New/fresh client sends canonical ID with uncompleted R1 (would previously trigger E11000 on {userId, syllabusTopicId}!)
      const incomingCanonical = makeSchedule({
        id: canonicalId,
        userId,
        syllabusTopicId: topicId,
        steps: [
          { stepIndex: 0, dayOffset: 0, label: 'Learn', scheduledDate: addDays(today, -2), completed: true },
          { stepIndex: 1, dayOffset: 1, label: 'R1', scheduledDate: addDays(today, -1), completed: false, taskId: `rev_task_${canonicalId}_step_1` },
          { stepIndex: 2, dayOffset: 3, label: 'R2', scheduledDate: addDays(today, 1), completed: false, taskId: `rev_task_${canonicalId}_step_2` },
          { stepIndex: 3, dayOffset: 7, label: 'R3', scheduledDate: addDays(today, 5), completed: false, taskId: `rev_task_${canonicalId}_step_3` },
        ],
        updatedAt: new Date().toISOString(),
      });

      const res = await fetch(`${baseUrl}/api/sync`, {
        method: 'POST',
        headers: { Authorization: `Bearer ${tokenFor(userId)}`, 'Content-Type': 'application/json' },
        body: JSON.stringify({ revisionSchedules: [incomingCanonical] }),
      });
      assert.equal(res.status, 200, 'Legacy -> canonical reconciliation must succeed without E11000');
      const body: any = await res.json();
      assert.equal(body.success, true);

      // Verify in-place update filtered by { userId, syllabusTopicId } (never delete-before-insert)
      assert.equal(revCol.updateOneCalls.length, 1);
      assert.deepEqual(revCol.updateOneCalls[0].filter, { userId, syllabusTopicId: topicId });

      // Verify exactly 1 schedule with canonical ID AND preserved R1 progress, notes, accuracy, and taskId
      const userDocs = revCol.docs.filter((d) => d.userId === userId);
      assert.equal(userDocs.length, 1);
      assert.equal(userDocs[0].id, canonicalId);
      assert.equal(userDocs[0].syllabusTopicId, topicId);
      assert.equal(userDocs[0].steps[1].completed, true, 'Existing R1 completion must never be lost during ID migration');
      assert.equal(userDocs[0].steps[1].completedAt, r1DoneAt);
      assert.equal(userDocs[0].steps[1].notes, 'Revised Articles 12-35');
      assert.equal(userDocs[0].steps[1].accuracy, 92);
      assert.equal(userDocs[0].steps[1].taskId, `rev_task_${legacyId}_step_1`);
    });
  });

  it('C. Two concurrent sync requests submit the same syllabus topic (including E11000 race) -> no duplicate schedules or steps', async () => {
    const today = getTodayISTStr();
    const userId = `usr_p831_c_${Date.now()}`;
    const topicId = 'topic_geometry_09';
    const canonicalId = `rev_topic_${topicId}`;
    const winnerR1CompletedAt = `${today}T09:15:00.000Z`;

    await withMongoSimulatedSyncApp(async ({ baseUrl, revCol, tokenFor }) => {
      // Simulate concurrent Request A inserting the winning document with R1 completed right as Request B upserts
      const winnerDoc = makeSchedule({
        id: canonicalId,
        userId,
        syllabusTopicId: topicId,
        steps: [
          { stepIndex: 0, dayOffset: 0, label: 'Learn', scheduledDate: today, completed: true, completedAt: `${today}T04:00:00.000Z` },
          { stepIndex: 1, dayOffset: 1, label: 'R1', scheduledDate: today, completed: true, completedAt: winnerR1CompletedAt, taskId: `rev_task_${canonicalId}_step_1` },
          { stepIndex: 2, dayOffset: 3, label: 'R2', scheduledDate: addDays(today, 3), completed: false, taskId: `rev_task_${canonicalId}_step_2` },
        ],
        updatedAt: winnerR1CompletedAt,
      });

      revCol.injectConcurrentRaceOnce = { docToInsertBeforeThrow: winnerDoc };

      const reqA = fetch(`${baseUrl}/api/sync`, {
        method: 'POST',
        headers: { Authorization: `Bearer ${tokenFor(userId)}`, 'Content-Type': 'application/json' },
        body: JSON.stringify({
          revisionSchedules: [
            makeSchedule({
              id: 'rev_legacy_race_1',
              userId,
              syllabusTopicId: topicId,
              steps: [
                { stepIndex: 0, dayOffset: 0, label: 'Learn', scheduledDate: today, completed: true },
                { stepIndex: 1, dayOffset: 1, label: 'R1', scheduledDate: today, completed: false },
                { stepIndex: 2, dayOffset: 3, label: 'R2', scheduledDate: addDays(today, 3), completed: false },
              ],
              updatedAt: `${today}T08:00:00.000Z`,
            }),
          ],
        }),
      });

      const reqB = fetch(`${baseUrl}/api/sync`, {
        method: 'POST',
        headers: { Authorization: `Bearer ${tokenFor(userId)}`, 'Content-Type': 'application/json' },
        body: JSON.stringify({
          revisionSchedules: [
            makeSchedule({
              id: canonicalId,
              userId,
              syllabusTopicId: topicId,
              steps: [
                { stepIndex: 0, dayOffset: 0, label: 'Learn', scheduledDate: today, completed: true },
                { stepIndex: 1, dayOffset: 1, label: 'R1', scheduledDate: today, completed: true, completedAt: winnerR1CompletedAt },
                { stepIndex: 2, dayOffset: 3, label: 'R2', scheduledDate: addDays(today, 3), completed: false },
              ],
              updatedAt: winnerR1CompletedAt,
            }),
          ],
        }),
      });

      const [resA, resB] = await Promise.all([reqA, reqB]);
      assert.equal(resA.status, 200, 'Racer A must recover cleanly from E11000');
      assert.equal(resB.status, 200, 'Racer B must succeed cleanly');

      const userDocs = revCol.docs.filter((d) => d.userId === userId);
      assert.equal(userDocs.length, 1, 'Concurrent syncs must produce strictly 1 schedule document');
      assert.equal(userDocs[0].id, canonicalId);
      assert.equal(userDocs[0].steps.length, 3, 'No duplicate revision steps');
      assert.equal(userDocs[0].steps[1].completed, true, 'Winning R1 completion must survive race recovery');
      assert.equal(userDocs[0].steps[1].completedAt, winnerR1CompletedAt);
    });
  });

  it('D. Stale offline sync arrives after R1 is completed -> schedule step, revision task, and completedAt stay completed', async () => {
    const today = getTodayISTStr();
    const userId = `usr_p831_d_${Date.now()}`;
    const topicId = 'topic_history_modern';
    const canonicalId = `rev_topic_${topicId}`;
    const r1TaskId = `rev_task_${canonicalId}_step_1`;
    const r1CompletedAt = `${today}T10:30:00.000Z`;
    const staleOfflineAt = `${today}T06:00:00.000Z`;

    await withMongoSimulatedSyncApp(async ({ baseUrl, revCol, tasksCol, taskCompsCol, tokenFor }) => {
      // Device A completed R1 at 10:30 UTC
      revCol.docs.push(
        makeSchedule({
          id: canonicalId,
          userId,
          syllabusTopicId: topicId,
          steps: [
            { stepIndex: 0, dayOffset: 0, label: 'Learn', scheduledDate: addDays(today, -1), completed: true, completedAt: `${addDays(today, -1)}T05:00:00.000Z` },
            { stepIndex: 1, dayOffset: 1, label: 'R1', scheduledDate: today, completed: true, completedAt: r1CompletedAt, taskId: r1TaskId },
            { stepIndex: 2, dayOffset: 3, label: 'R2', scheduledDate: addDays(today, 2), completed: false, taskId: `rev_task_${canonicalId}_step_2` },
          ],
          updatedAt: r1CompletedAt,
        })
      );
      tasksCol.push({
        id: r1TaskId,
        userId,
        title: 'Revise: Modern History (R1)',
        category: 'GK',
        date: today,
        scheduledDate: today,
        dueDate: today,
        completed: true,
        status: 'completed',
        completedAt: r1CompletedAt,
        isRevisionTask: true,
        revisionScheduleId: canonicalId,
        revisionStepIndex: 1,
        createdAt: `${addDays(today, -1)}T05:00:00.000Z`,
        updatedAt: r1CompletedAt,
      });
      taskCompsCol.push({
        id: `tc_${r1TaskId}_${today}`,
        taskId: r1TaskId,
        userId,
        date: today,
        completed: true,
        completedAt: r1CompletedAt,
      });

      // Stale Device B (last updated at 06:00 UTC) comes back online and sends stale incomplete state
      const staleSchedule = makeSchedule({
        id: canonicalId,
        userId,
        syllabusTopicId: topicId,
        steps: [
          { stepIndex: 0, dayOffset: 0, label: 'Learn', scheduledDate: addDays(today, -1), completed: true, completedAt: `${addDays(today, -1)}T05:00:00.000Z` },
          { stepIndex: 1, dayOffset: 1, label: 'R1', scheduledDate: today, completed: false, taskId: r1TaskId },
          { stepIndex: 2, dayOffset: 3, label: 'R2', scheduledDate: addDays(today, 2), completed: false, taskId: `rev_task_${canonicalId}_step_2` },
        ],
        updatedAt: staleOfflineAt,
      });
      const staleTask: Task = {
        id: r1TaskId,
        userId,
        title: 'Revise: Modern History (R1)',
        category: 'GK',
        date: today,
        scheduledDate: today,
        dueDate: today,
        completed: false,
        status: 'pending',
        completedAt: null,
        isRevisionTask: true,
        revisionScheduleId: canonicalId,
        revisionStepIndex: 1,
        createdAt: `${addDays(today, -1)}T05:00:00.000Z`,
        updatedAt: staleOfflineAt,
      };

      const res = await fetch(`${baseUrl}/api/sync`, {
        method: 'POST',
        headers: { Authorization: `Bearer ${tokenFor(userId)}`, 'Content-Type': 'application/json' },
        body: JSON.stringify({
          revisionSchedules: [staleSchedule],
          tasks: [staleTask],
          taskCompletions: [],
        }),
      });
      assert.equal(res.status, 200);

      // 1. RevisionSchedule R1 stays completed with exact completedAt
      assert.equal(revCol.docs[0].steps[1].completed, true);
      assert.equal(revCol.docs[0].steps[1].completedAt, r1CompletedAt);

      // 2. Linked revision Task stays completed with exact completedAt
      assert.equal(tasksCol[0].completed, true);
      assert.equal(tasksCol[0].status, 'completed');
      assert.equal(tasksCol[0].completedAt, r1CompletedAt);

      // 3. TaskCompletion record is NOT pruned by stale empty taskCompletions
      assert.equal(taskCompsCol.length, 1);
      assert.equal(taskCompsCol[0].completedAt, r1CompletedAt);
    });

    // Direct unit check on reconcileStaleRevisionTasks for explicit newer same-day uncheck vs stale sync
    const existingTask = {
      id: r1TaskId,
      completed: true,
      status: 'completed',
      completedAt: r1CompletedAt,
      updatedAt: r1CompletedAt,
      scheduledDate: today,
      date: today,
      isRevisionTask: true,
      revisionScheduleId: canonicalId,
      revisionStepIndex: 1,
    };
    const explicitNewerUncheck = reconcileStaleRevisionTasks(
      [
        {
          id: r1TaskId,
          userId,
          title: 'R1',
          category: 'GK',
          date: today,
          scheduledDate: today,
          completed: false,
          status: 'pending',
          completedAt: null,
          isRevisionTask: true,
          revisionScheduleId: canonicalId,
          revisionStepIndex: 1,
          createdAt: staleOfflineAt,
          updatedAt: `${today}T11:00:00.000Z`,
        },
      ],
      [existingTask],
      today
    );
    assert.equal(explicitNewerUncheck[0].completed, false, 'Explicit strictly newer same-day uncheck remains allowed');
  });

  it('E. Different users have the same syllabusTopicId -> strict user isolation across sync and delete', async () => {
    const today = getTodayISTStr();
    const userA = `usr_p831_iso_a_${Date.now()}`;
    const userB = `usr_p831_iso_b_${Date.now()}`;
    const sharedTopicId = 'topic_shared_ssc_quant_1';
    const canonicalId = `rev_topic_${sharedTopicId}`;
    const userAR1At = `${today}T07:00:00.000Z`;

    await withMongoSimulatedSyncApp(async ({ baseUrl, revCol, tokenFor }) => {
      // User A syncs schedule with R1 completed
      const resA = await fetch(`${baseUrl}/api/sync`, {
        method: 'POST',
        headers: { Authorization: `Bearer ${tokenFor(userA)}`, 'Content-Type': 'application/json' },
        body: JSON.stringify({
          revisionSchedules: [
            makeSchedule({
              id: canonicalId,
              userId: userA,
              syllabusTopicId: sharedTopicId,
              steps: [
                { stepIndex: 0, dayOffset: 0, label: 'Learn', scheduledDate: today, completed: true },
                { stepIndex: 1, dayOffset: 1, label: 'R1', scheduledDate: today, completed: true, completedAt: userAR1At },
              ],
              updatedAt: userAR1At,
            }),
          ],
        }),
      });
      assert.equal(resA.status, 200);

      // User B syncs same syllabusTopicId with R1 pending (must NOT collide with User A!)
      const resB = await fetch(`${baseUrl}/api/sync`, {
        method: 'POST',
        headers: { Authorization: `Bearer ${tokenFor(userB)}`, 'Content-Type': 'application/json' },
        body: JSON.stringify({
          revisionSchedules: [
            makeSchedule({
              id: 'rev_legacy_user_b',
              userId: userB,
              syllabusTopicId: sharedTopicId,
              steps: [
                { stepIndex: 0, dayOffset: 0, label: 'Learn', scheduledDate: today, completed: true },
                { stepIndex: 1, dayOffset: 1, label: 'R1', scheduledDate: addDays(today, 1), completed: false },
              ],
            }),
          ],
        }),
      });
      assert.equal(resB.status, 200);

      assert.equal(revCol.docs.length, 2, 'Each user owns their own isolated schedule for the same syllabusTopicId');
      const docA = revCol.docs.find((d) => d.userId === userA)!;
      const docB = revCol.docs.find((d) => d.userId === userB)!;
      assert.equal(docA.id, canonicalId);
      assert.equal(docB.id, canonicalId);
      assert.equal(docA.steps[1].completed, true);
      assert.equal(docB.steps[1].completed, false);

      // User B deletes all their schedules -> User A's schedule must remain 100% untouched
      const resBDelete = await fetch(`${baseUrl}/api/sync`, {
        method: 'POST',
        headers: { Authorization: `Bearer ${tokenFor(userB)}`, 'Content-Type': 'application/json' },
        body: JSON.stringify({ revisionSchedules: [] }),
      });
      assert.equal(resBDelete.status, 200);

      assert.equal(revCol.docs.filter((d) => d.userId === userB).length, 0);
      assert.equal(revCol.docs.filter((d) => d.userId === userA).length, 1);
      assert.equal(revCol.docs.find((d) => d.userId === userA)!.steps[1].completedAt, userAR1At);
    });
  });

  it('F. Manual revision schedule without syllabusTopicId -> existing behaviour remains unchanged', async () => {
    const today = getTodayISTStr();
    const userId = `usr_p831_f_${Date.now()}`;
    const manualId1 = 'rev_manual_vocab_01';
    const manualId2 = 'rev_manual_idioms_02';

    await withMongoSimulatedSyncApp(async ({ baseUrl, revCol, tokenFor }) => {
      const m1 = makeSchedule({
        id: manualId1,
        userId,
        subject: 'English',
        topic: 'Vocab Root Words',
        syllabusTopicId: undefined,
      });
      const m2 = makeSchedule({
        id: manualId2,
        userId,
        subject: 'English',
        topic: 'Idioms & Phrases',
        syllabusTopicId: undefined,
      });

      const res1 = await fetch(`${baseUrl}/api/sync`, {
        method: 'POST',
        headers: { Authorization: `Bearer ${tokenFor(userId)}`, 'Content-Type': 'application/json' },
        body: JSON.stringify({ revisionSchedules: [m1, m2] }),
      });
      assert.equal(res1.status, 200);
      assert.equal(revCol.docs.length, 2);
      assert.deepEqual(
        revCol.docs.map((d) => d.id).sort(),
        [manualId1, manualId2].sort(),
        'Manual schedules must keep their own IDs without syllabusTopicId canonicalization'
      );

      // Delete manualId2 while updating manualId1
      const m1Updated = {
        ...m1,
        steps: m1.steps.map((s) => (s.stepIndex === 1 ? { ...s, completed: true, completedAt: `${today}T09:00:00.000Z` } : s)),
        updatedAt: `${today}T09:00:00.000Z`,
      };
      const res2 = await fetch(`${baseUrl}/api/sync`, {
        method: 'POST',
        headers: { Authorization: `Bearer ${tokenFor(userId)}`, 'Content-Type': 'application/json' },
        body: JSON.stringify({ revisionSchedules: [m1Updated] }),
      });
      assert.equal(res2.status, 200);
      assert.equal(revCol.docs.length, 1);
      assert.equal(revCol.docs[0].id, manualId1);
      assert.equal(revCol.docs[0].steps[1].completed, true);
    });
  });

  it('G. Database failure or unresolvable pre-existing conflict during reconciliation -> zero destructive data loss and safe retry', async () => {
    const today = getTodayISTStr();
    const userId = `usr_p831_g_${Date.now()}`;
    const topicId = 'topic_econ_monetary';
    const legacyId = 'rev_legacy_econ_1';
    const canonicalId = `rev_topic_${topicId}`;
    const r1At = `${addDays(today, -1)}T09:00:00.000Z`;

    await withMongoSimulatedSyncApp(async ({ baseUrl, revCol, tokenFor }) => {
      const existingLegacy = makeSchedule({
        id: legacyId,
        userId,
        syllabusTopicId: topicId,
        steps: [
          { stepIndex: 0, dayOffset: 0, label: 'Learn', scheduledDate: addDays(today, -2), completed: true },
          { stepIndex: 1, dayOffset: 1, label: 'R1', scheduledDate: addDays(today, -1), completed: true, completedAt: r1At },
        ],
        updatedAt: r1At,
      });
      revCol.docs.push(existingLegacy);
      dbService.syncUserRevisionSchedules(userId, [existingLegacy]);

      // 1. Inject transient MongoDB write failure during upsert
      revCol.failNextUpdateWith = new Error('WriteConcernError: NotWritablePrimary');

      const incoming = makeSchedule({
        id: canonicalId,
        userId,
        syllabusTopicId: topicId,
        steps: [
          { stepIndex: 0, dayOffset: 0, label: 'Learn', scheduledDate: addDays(today, -2), completed: true },
          { stepIndex: 1, dayOffset: 1, label: 'R1', scheduledDate: addDays(today, -1), completed: false },
          { stepIndex: 2, dayOffset: 3, label: 'R2', scheduledDate: addDays(today, 1), completed: false },
        ],
        updatedAt: `${today}T08:00:00.000Z`,
      });

      const failRes = await fetch(`${baseUrl}/api/sync`, {
        method: 'POST',
        headers: { Authorization: `Bearer ${tokenFor(userId)}`, 'Content-Type': 'application/json' },
        body: JSON.stringify({ revisionSchedules: [incoming] }),
      });
      assert.equal(failRes.status, 503);
      const failBody: any = await failRes.json();
      assert.equal(failBody.code, 'DATABASE_WRITE_FAILED');
      assert.equal(failBody.retryable, true);

      // CRITICAL: deleteMany must NEVER have executed and existing legacy schedule must remain completely intact!
      assert.equal(revCol.deleteManyCalls.length, 0, 'deleteMany must not execute when upsert fails');
      assert.equal(revCol.docs.length, 1);
      assert.equal(revCol.docs[0].id, legacyId);
      assert.equal(revCol.docs[0].steps[1].completed, true);
      assert.equal(revCol.docs[0].steps[1].completedAt, r1At);
      // Local dbService mirror must not be mutated on failed MongoDB write
      assert.equal(dbService.getRevisionSchedules(userId)[0].id, legacyId);

      // 2. Retry the exact same sync after DB recovers -> succeeds cleanly with zero data loss
      const retryRes = await fetch(`${baseUrl}/api/sync`, {
        method: 'POST',
        headers: { Authorization: `Bearer ${tokenFor(userId)}`, 'Content-Type': 'application/json' },
        body: JSON.stringify({ revisionSchedules: [incoming] }),
      });
      assert.equal(retryRes.status, 200);
      assert.equal(revCol.docs.length, 1);
      assert.equal(revCol.docs[0].id, canonicalId);
      assert.equal(revCol.docs[0].steps[1].completed, true);
      assert.equal(revCol.docs[0].steps[1].completedAt, r1At);

      // 3. Pre-existing corrupted duplicate records in DB -> abort safely with HTTP 409 without deleting either record
      revCol.docs.push(
        makeSchedule({
          id: 'rev_corrupt_dup_2',
          userId,
          syllabusTopicId: topicId,
          updatedAt: r1At,
        })
      );
      const deleteCountBeforeConflict = revCol.deleteManyCalls.length;
      const conflictRes = await fetch(`${baseUrl}/api/sync`, {
        method: 'POST',
        headers: { Authorization: `Bearer ${tokenFor(userId)}`, 'Content-Type': 'application/json' },
        body: JSON.stringify({ revisionSchedules: [incoming] }),
      });
      assert.equal(conflictRes.status, 409, 'Pre-existing duplicate schedules must fail safely with HTTP 409');
      const conflictBody: any = await conflictRes.json();
      assert.equal(conflictBody.code, 'REVISION_SCHEDULE_CONFLICT');
      assert.equal(revCol.deleteManyCalls.length, deleteCountBeforeConflict, 'Conflict abort must never run deleteMany');
      assert.equal(revCol.docs.length, 2, 'Both pre-existing records must remain untouched for manual audit/recovery');
    });

    // Pure helper check for mergeRevisionScheduleProgress idempotency & conflict detection
    const dupCheck = reconcileRevisionSchedules(
      [
        makeSchedule({ id: 'rev_a', userId, syllabusTopicId: topicId }),
        makeSchedule({ id: 'rev_b', userId, syllabusTopicId: topicId }),
      ],
      [makeSchedule({ id: canonicalId, userId, syllabusTopicId: topicId })],
      userId,
      today
    );
    assert.equal(dupCheck.ok, false);
    assert.equal(dupCheck.conflicts[0].reason, 'duplicate_existing_topic_schedules');

    const ex = makeSchedule({
      id: canonicalId,
      userId,
      syllabusTopicId: topicId,
      steps: [{ stepIndex: 1, dayOffset: 1, label: 'R1', scheduledDate: today, completed: true, completedAt: r1At }],
      updatedAt: r1At,
    });
    const merged = mergeRevisionScheduleProgress(
      ex,
      makeSchedule({
        id: canonicalId,
        userId,
        syllabusTopicId: topicId,
        steps: [{ stepIndex: 1, dayOffset: 1, label: 'R1', scheduledDate: today, completed: false }],
        updatedAt: r1At,
      }),
      today,
      { isExplicitSameId: true }
    );
    assert.equal(merged.steps[0].completed, true);
    assert.equal(merged.steps[0].completedAt, r1At);
  });
});
