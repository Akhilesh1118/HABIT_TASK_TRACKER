import type {
  MockTestRecord,
  TopicRevisionSchedule,
  RevisionStep,
  StreakProtectionState,
  GlobalStreakMilestoneUnlock,
  Task,
} from '../../src/types.ts';
import { getISTDateKeyFromTimestamp, isValidDateKey } from './dateValidation.ts';

const FORBIDDEN_KEYS = new Set(['__proto__', 'constructor', 'prototype']);

function isPlainObject(value: unknown): value is Record<string, unknown> {
  return Boolean(value) && typeof value === 'object' && !Array.isArray(value);
}

function toOptionalFiniteNumber(value: unknown, min = 0, max = 100000): number | undefined {
  if (value === undefined || value === null || value === '') return undefined;
  const num = Number(value);
  if (!Number.isFinite(num)) return undefined;
  if (num < min || num > max) return undefined;
  return num;
}

function toCleanString(value: unknown, maxLen: number): string {
  if (typeof value !== 'string') return '';
  return value.trim().slice(0, maxLen);
}

export function validateAndSanitizeMockTests(
  input: unknown,
  userId: string
): { valid: boolean; items: MockTestRecord[]; error?: string } {
  if (!Array.isArray(input)) {
    return { valid: false, items: [], error: 'mockTests must be an array.' };
  }
  if (input.length > 500) {
    return { valid: false, items: [], error: 'mockTests exceeds maximum limit of 500 records.' };
  }

  const seenIds = new Set<string>();
  const items: MockTestRecord[] = [];

  for (const raw of input) {
    if (!isPlainObject(raw)) {
      return { valid: false, items: [], error: 'Each mock test must be a JSON object.' };
    }
    const id = toCleanString(raw.id, 120);
    const title = toCleanString(raw.title, 200);
    const date = toCleanString(raw.date, 20);
    const totalScore = toOptionalFiniteNumber(raw.totalScore, -1000, 100000);
    const maxScore = toOptionalFiniteNumber(raw.maxScore, 1, 100000);

    if (!id || !title || !isValidDateKey(date) || totalScore === undefined || maxScore === undefined) {
      return {
        valid: false,
        items: [],
        error: 'Each mock test requires a valid id, title, YYYY-MM-DD date, numeric totalScore, and positive maxScore.',
      };
    }

    if (seenIds.has(id)) continue;
    seenIds.add(id);

    const accuracy = toOptionalFiniteNumber(raw.accuracy, 0, 100);
    const examType = toCleanString(raw.examType, 80) || 'General';
    const notes = toCleanString(raw.notes, 1000);
    const createdAt = toCleanString(raw.createdAt, 64) || new Date().toISOString();

    items.push({
      id,
      userId,
      date,
      title,
      examType,
      totalScore,
      maxScore,
      accuracy: accuracy ?? Math.max(0, Math.min(100, Math.round((totalScore / maxScore) * 100))),
      quantScore: toOptionalFiniteNumber(raw.quantScore, -500, 10000),
      reasoningScore: toOptionalFiniteNumber(raw.reasoningScore, -500, 10000),
      englishScore: toOptionalFiniteNumber(raw.englishScore, -500, 10000),
      generalAwarenessScore: toOptionalFiniteNumber(raw.generalAwarenessScore, -500, 10000),
      timeSpentMinutes: toOptionalFiniteNumber(raw.timeSpentMinutes, 0, 1440),
      notes: notes || undefined,
      createdAt,
    });
  }

  return { valid: true, items };
}

export function validateAndSanitizeRevisionSchedules(
  input: unknown,
  userId: string
): { valid: boolean; items: TopicRevisionSchedule[]; error?: string } {
  if (!Array.isArray(input)) {
    return { valid: false, items: [], error: 'revisionSchedules must be an array.' };
  }
  if (input.length > 1000) {
    return { valid: false, items: [], error: 'revisionSchedules exceeds maximum limit of 1000 records.' };
  }

  const seenIds = new Set<string>();
  const items: TopicRevisionSchedule[] = [];

  for (const raw of input) {
    if (!isPlainObject(raw)) {
      return { valid: false, items: [], error: 'Each revision schedule must be a JSON object.' };
    }
    const id = toCleanString(raw.id, 120);
    const subject = toCleanString(raw.subject, 100);
    const topic = toCleanString(raw.topic, 240);
    const learnedDate = toCleanString(raw.learnedDate, 20);

    if (!id || !subject || !topic || !isValidDateKey(learnedDate) || !Array.isArray(raw.steps)) {
      return {
        valid: false,
        items: [],
        error: 'Each revision schedule requires valid id, subject, topic, YYYY-MM-DD learnedDate, and steps array.',
      };
    }

    if (seenIds.has(id)) continue;
    seenIds.add(id);

    const steps: RevisionStep[] = [];
    for (let idx = 0; idx < Math.min(raw.steps.length, 30); idx++) {
      const rawStep = raw.steps[idx];
      if (!isPlainObject(rawStep)) continue;
      const scheduledDate = toCleanString(rawStep.scheduledDate, 20);
      if (!isValidDateKey(scheduledDate)) continue;
      const originalScheduledDateRaw = toCleanString(rawStep.originalScheduledDate, 20);
      const dayOffset = toOptionalFiniteNumber(rawStep.dayOffset, 0, 3650) ?? idx;
      const stepIndex = toOptionalFiniteNumber(rawStep.stepIndex, 0, 100) ?? idx;
      steps.push({
        stepIndex,
        dayOffset,
        label: toCleanString(rawStep.label, 40) || `Day ${dayOffset}`,
        scheduledDate,
        ...(originalScheduledDateRaw && isValidDateKey(originalScheduledDateRaw)
          ? { originalScheduledDate: originalScheduledDateRaw }
          : {}),
        completed: Boolean(rawStep.completed),
        completedAt: toCleanString(rawStep.completedAt, 64) || undefined,
        taskId: toCleanString(rawStep.taskId, 120) || undefined,
        notes: toCleanString(rawStep.notes, 1000) || undefined,
        accuracy: toOptionalFiniteNumber(rawStep.accuracy, 0, 100),
        questionsAttempted: toOptionalFiniteNumber(rawStep.questionsAttempted, 0, 10000),
        questionsCorrect: toOptionalFiniteNumber(rawStep.questionsCorrect, 0, 10000),
      });
    }

    const customIntervals = Array.isArray(raw.customIntervals)
      ? raw.customIntervals
          .map((n) => Number(n))
          .filter((n) => Number.isFinite(n) && n >= 0 && n <= 3650)
          .slice(0, 30)
      : [0, 1, 3, 7, 14, 30];

    const status = raw.status === 'completed' || raw.status === 'paused' ? raw.status : 'active';
    const nextRevisionDate = toCleanString(raw.nextRevisionDate, 20);
    const nowIso = new Date().toISOString();

    const candidate: TopicRevisionSchedule = {
      id,
      userId,
      subject,
      topic,
      learnedDate,
      customIntervals: customIntervals.length > 0 ? customIntervals : [0, 1, 3, 7, 14, 30],
      steps,
      currentStepIndex: toOptionalFiniteNumber(raw.currentStepIndex, 0, 100) ?? 0,
      nextRevisionDate: nextRevisionDate && isValidDateKey(nextRevisionDate) ? nextRevisionDate : undefined,
      status,
      totalRevisionsCompleted: steps.filter((s) => s.completed).length,
      syllabusPlanId: toCleanString(raw.syllabusPlanId, 120) || undefined,
      syllabusTopicId: toCleanString(raw.syllabusTopicId, 120) || undefined,
      createdAt: toCleanString(raw.createdAt, 64) || nowIso,
      updatedAt: toCleanString(raw.updatedAt, 64) || nowIso,
    };

    // Deduplicate concurrent syllabus-linked schedules sharing the same syllabusTopicId
    if (candidate.syllabusTopicId) {
      const existingIdx = items.findIndex((item) => item.syllabusTopicId === candidate.syllabusTopicId);
      if (existingIdx !== -1) {
        const existingItem = items[existingIdx];
        const mergedSteps = existingItem.steps.map((step) => {
          const matching = candidate.steps.find((s) => s.stepIndex === step.stepIndex);
          if (!matching) return step;
          if (matching.completed && !step.completed) {
            return { ...step, ...matching, taskId: step.taskId || matching.taskId };
          }
          return { ...step, taskId: step.taskId || matching.taskId };
        });
        const nextIncomplete = mergedSteps.find((s) => !s.completed);
        const preferredId = candidate.id.startsWith('rev_topic_') ? candidate.id : existingItem.id;
        items[existingIdx] = {
          ...existingItem,
          id: preferredId,
          steps: mergedSteps,
          totalRevisionsCompleted: mergedSteps.filter((s) => s.completed).length,
          currentStepIndex: nextIncomplete ? nextIncomplete.stepIndex : Math.max(0, mergedSteps.length - 1),
          nextRevisionDate: nextIncomplete ? nextIncomplete.scheduledDate : undefined,
          status: nextIncomplete ? 'active' : 'completed',
          updatedAt: candidate.updatedAt > existingItem.updatedAt ? candidate.updatedAt : existingItem.updatedAt,
        };
        continue;
      }
    }

    items.push(candidate);
  }

  return { valid: true, items };
}

/**
 * Returns the canonical deterministic revision schedule ID for a syllabus-linked topic.
 * Manual standalone revision schedules (without syllabusTopicId) return null and retain their own ID.
 */
export function getCanonicalRevisionScheduleId(syllabusTopicId?: string | null): string | null {
  if (typeof syllabusTopicId !== 'string') return null;
  const trimmed = syllabusTopicId.trim();
  return trimmed ? `rev_topic_${trimmed}` : null;
}

function mergeStepCompletionMetadata(
  existingStep: RevisionStep | undefined,
  incomingStep: RevisionStep | undefined
): Pick<RevisionStep, 'taskId' | 'notes' | 'accuracy' | 'questionsAttempted' | 'questionsCorrect'> {
  return {
    taskId: existingStep?.taskId || incomingStep?.taskId,
    notes: existingStep?.notes || incomingStep?.notes,
    accuracy: existingStep?.accuracy ?? incomingStep?.accuracy,
    questionsAttempted: existingStep?.questionsAttempted ?? incomingStep?.questionsAttempted,
    questionsCorrect: existingStep?.questionsCorrect ?? incomingStep?.questionsCorrect,
  };
}

/**
 * Safely merges an existing persisted TopicRevisionSchedule with an incoming sync schedule:
 * - Enforces canonical `rev_topic_<syllabusTopicId>` ID for syllabus-linked topics.
 * - Preserves R1/R2/R3 completion progress and `completedAt` against stale offline syncs.
 * - Permits an explicit same-day uncheck ONLY when an up-to-date client on the same schedule ID
 *   sends a strictly newer `updatedAt` timestamp than both the existing schedule and step completion.
 * - Never loses historical completion records or existing step `taskId` links.
 */
export function mergeRevisionScheduleProgress(
  existing: TopicRevisionSchedule,
  incoming: TopicRevisionSchedule,
  todayIST: string,
  options: { isExplicitSameId?: boolean } = {}
): TopicRevisionSchedule {
  const effectiveSyllabusTopicId =
    (typeof incoming.syllabusTopicId === 'string' && incoming.syllabusTopicId.trim()) ||
    (typeof existing.syllabusTopicId === 'string' && existing.syllabusTopicId.trim()) ||
    undefined;
  const canonicalId = getCanonicalRevisionScheduleId(effectiveSyllabusTopicId);
  const resolvedId = canonicalId || existing.id || incoming.id;

  const existingUpdatedMs = parseValidTimestampMs(existing.updatedAt);
  const incomingUpdatedMs = parseValidTimestampMs(incoming.updatedAt);

  const existingByIdx = new Map<number, RevisionStep>();
  for (const s of Array.isArray(existing.steps) ? existing.steps : []) {
    if (s && typeof s.stepIndex === 'number') existingByIdx.set(s.stepIndex, s);
  }
  const incomingByIdx = new Map<number, RevisionStep>();
  for (const s of Array.isArray(incoming.steps) ? incoming.steps : []) {
    if (s && typeof s.stepIndex === 'number') incomingByIdx.set(s.stepIndex, s);
  }

  const allIndices = Array.from(new Set([...existingByIdx.keys(), ...incomingByIdx.keys()])).sort((a, b) => a - b);
  const mergedSteps: RevisionStep[] = [];

  for (const idx of allIndices) {
    const ex = existingByIdx.get(idx);
    const inc = incomingByIdx.get(idx);

    if (ex && !inc) {
      mergedSteps.push({ ...ex });
      continue;
    }
    if (!ex && inc) {
      mergedSteps.push({ ...inc });
      continue;
    }
    if (!ex || !inc) continue;

    if (ex.completed && !inc.completed) {
      const exCompDate = getISTDateKeyFromTimestamp(ex.completedAt);
      const exCompMs = parseValidTimestampMs(ex.completedAt);
      const serverWatermarkMs = Math.max(existingUpdatedMs ?? 0, exCompMs ?? 0);
      const isExplicitTodayUncheck =
        Boolean(options.isExplicitSameId) &&
        exCompDate === todayIST &&
        incomingUpdatedMs !== null &&
        serverWatermarkMs > 0 &&
        incomingUpdatedMs > serverWatermarkMs;

      if (isExplicitTodayUncheck) {
        mergedSteps.push({
          ...inc,
          completed: false,
          completedAt: undefined,
          taskId: ex.taskId || inc.taskId,
        });
      } else {
        // Stale offline sync or historical completion: preserve existing completed state and completedAt
        mergedSteps.push({
          ...inc,
          ...ex,
          completed: true,
          completedAt: ex.completedAt,
          ...mergeStepCompletionMetadata(ex, inc),
        });
      }
      continue;
    }

    if (!ex.completed && inc.completed) {
      mergedSteps.push({
        ...ex,
        ...inc,
        completed: true,
        completedAt: inc.completedAt || new Date().toISOString(),
        taskId: ex.taskId || inc.taskId,
        ...(inc.originalScheduledDate || ex.originalScheduledDate
          ? { originalScheduledDate: inc.originalScheduledDate || ex.originalScheduledDate }
          : {}),
      });
      continue;
    }

    if (ex.completed && inc.completed) {
      const exCompMs = parseValidTimestampMs(ex.completedAt);
      const incCompMs = parseValidTimestampMs(inc.completedAt);
      const preferExisting = exCompMs !== null && (incCompMs === null || exCompMs <= incCompMs);
      const chosenCompletedAt = preferExisting ? ex.completedAt : inc.completedAt || ex.completedAt;
      const chosenScheduledDate = preferExisting ? ex.scheduledDate : inc.scheduledDate;
      const chosenOriginalScheduledDate =
        (preferExisting ? ex.originalScheduledDate || inc.originalScheduledDate : inc.originalScheduledDate || ex.originalScheduledDate);
      mergedSteps.push({
        ...ex,
        ...inc,
        scheduledDate: chosenScheduledDate,
        ...(chosenOriginalScheduledDate ? { originalScheduledDate: chosenOriginalScheduledDate } : {}),
        completed: true,
        completedAt: chosenCompletedAt,
        ...mergeStepCompletionMetadata(ex, inc),
      });
      continue;
    }

    // Both incomplete: accept incoming schedule updates while retaining existing taskId linkage
    mergedSteps.push({
      ...ex,
      ...inc,
      completed: false,
      taskId: inc.taskId || ex.taskId,
    });
  }

  const nextIncomplete = mergedSteps.find((s) => !s.completed);
  const completedCount = mergedSteps.filter((s) => s.completed).length;
  const resolvedStatus: TopicRevisionSchedule['status'] = !nextIncomplete
    ? 'completed'
    : incoming.status === 'paused' && (incomingUpdatedMs === null || existingUpdatedMs === null || incomingUpdatedMs >= existingUpdatedMs)
      ? 'paused'
      : 'active';

  const existingCreatedMs = parseValidTimestampMs(existing.createdAt);
  const incomingCreatedMs = parseValidTimestampMs(incoming.createdAt);
  const resolvedCreatedAt =
    existingCreatedMs !== null && (incomingCreatedMs === null || existingCreatedMs <= incomingCreatedMs)
      ? existing.createdAt
      : incoming.createdAt || existing.createdAt;

  const resolvedUpdatedAt =
    existingUpdatedMs !== null && (incomingUpdatedMs === null || existingUpdatedMs >= incomingUpdatedMs)
      ? existing.updatedAt
      : incoming.updatedAt || existing.updatedAt;

  return {
    ...existing,
    ...incoming,
    id: resolvedId,
    userId: existing.userId || incoming.userId,
    syllabusPlanId: incoming.syllabusPlanId || existing.syllabusPlanId,
    syllabusTopicId: effectiveSyllabusTopicId,
    steps: mergedSteps,
    totalRevisionsCompleted: completedCount,
    currentStepIndex: nextIncomplete ? nextIncomplete.stepIndex : Math.max(0, mergedSteps.length - 1),
    nextRevisionDate: nextIncomplete ? nextIncomplete.scheduledDate : undefined,
    status: resolvedStatus,
    createdAt: resolvedCreatedAt,
    updatedAt: resolvedUpdatedAt,
  };
}

export interface RevisionScheduleUpsertOperation {
  filter: { userId: string; syllabusTopicId: string } | { userId: string; id: string };
  schedule: TopicRevisionSchedule;
  migratedFromLegacyId?: string;
}

export interface RevisionScheduleReconciliationConflict {
  reason: 'duplicate_existing_topic_schedules' | 'canonical_id_collision';
  syllabusTopicId: string;
  existingCount: number;
}

export interface RevisionScheduleReconciliationResult {
  ok: boolean;
  items: TopicRevisionSchedule[];
  operations: RevisionScheduleUpsertOperation[];
  preservedIds: string[];
  preservedTopicIds: string[];
  conflicts: RevisionScheduleReconciliationConflict[];
  error?: string;
}

/**
 * Reconciles incoming revision schedules against existing user-scoped persisted schedules
 * without ever deleting an existing schedule merely to satisfy a unique index.
 *
 * - Syllabus-linked schedules normalize to canonical `rev_topic_<syllabusTopicId>` and target
 *   `{ userId, syllabusTopicId }` in-place so legacy IDs migrate atomically without `E11000`.
 * - Manual standalone schedules (without `syllabusTopicId`) target `{ userId, id }` unchanged.
 * - Pre-existing unresolvable DB duplicates fail safely with `ok: false` and zero destructive writes.
 */
export function reconcileRevisionSchedules(
  existingSchedules: TopicRevisionSchedule[],
  incomingSchedules: TopicRevisionSchedule[],
  userId: string,
  todayIST: string
): RevisionScheduleReconciliationResult {
  const userExisting = (Array.isArray(existingSchedules) ? existingSchedules : []).filter(
    (s) => s && (!s.userId || s.userId === userId)
  );

  const existingById = new Map<string, TopicRevisionSchedule>();
  const existingByTopic = new Map<string, TopicRevisionSchedule[]>();

  for (const ex of userExisting) {
    if (ex.id) existingById.set(ex.id, ex);
    const topicId = typeof ex.syllabusTopicId === 'string' ? ex.syllabusTopicId.trim() : '';
    if (topicId) {
      const list = existingByTopic.get(topicId) || [];
      list.push(ex);
      existingByTopic.set(topicId, list);
    }
  }

  const conflicts: RevisionScheduleReconciliationConflict[] = [];
  const operations: RevisionScheduleUpsertOperation[] = [];
  const reconciledItems: TopicRevisionSchedule[] = [];
  const seenLogicalKeys = new Set<string>();

  for (const rawIncoming of incomingSchedules) {
    const incoming: TopicRevisionSchedule = { ...rawIncoming, userId };
    const topicId = typeof incoming.syllabusTopicId === 'string' ? incoming.syllabusTopicId.trim() : '';

    if (topicId) {
      const logicalKey = `topic:${topicId}`;
      if (seenLogicalKeys.has(logicalKey)) continue;
      seenLogicalKeys.add(logicalKey);

      const canonicalId = getCanonicalRevisionScheduleId(topicId)!;
      const topicMatches = existingByTopic.get(topicId) || [];

      if (topicMatches.length > 1) {
        conflicts.push({
          reason: 'duplicate_existing_topic_schedules',
          syllabusTopicId: topicId,
          existingCount: topicMatches.length,
        });
        continue;
      }

      const existingByCanonical = existingById.get(canonicalId);
      const existingMatch = topicMatches[0] || existingByCanonical || existingById.get(incoming.id);

      // Guard against an unrelated document already occupying the canonical ID
      if (
        existingMatch &&
        existingByCanonical &&
        existingByCanonical.id !== existingMatch.id
      ) {
        conflicts.push({
          reason: 'canonical_id_collision',
          syllabusTopicId: topicId,
          existingCount: 2,
        });
        continue;
      }
      if (
        existingByCanonical &&
        existingByCanonical.syllabusTopicId &&
        existingByCanonical.syllabusTopicId.trim() !== topicId
      ) {
        conflicts.push({
          reason: 'canonical_id_collision',
          syllabusTopicId: topicId,
          existingCount: 2,
        });
        continue;
      }

      const isExplicitSameId = Boolean(existingMatch && existingMatch.id === incoming.id);
      const merged: TopicRevisionSchedule = existingMatch
        ? mergeRevisionScheduleProgress(
            existingMatch,
            { ...incoming, id: canonicalId, syllabusTopicId: topicId, userId },
            todayIST,
            { isExplicitSameId }
          )
        : {
            ...incoming,
            id: canonicalId,
            syllabusTopicId: topicId,
            userId,
          };

      merged.id = canonicalId;
      merged.syllabusTopicId = topicId;
      merged.userId = userId;

      reconciledItems.push(merged);
      operations.push({
        filter: { userId, syllabusTopicId: topicId },
        schedule: merged,
        ...(existingMatch && existingMatch.id !== canonicalId
          ? { migratedFromLegacyId: existingMatch.id }
          : {}),
      });
    } else {
      const logicalKey = `id:${incoming.id}`;
      if (seenLogicalKeys.has(logicalKey)) continue;
      seenLogicalKeys.add(logicalKey);

      const existingMatch = existingById.get(incoming.id);
      const merged: TopicRevisionSchedule = existingMatch
        ? mergeRevisionScheduleProgress(existingMatch, incoming, todayIST, { isExplicitSameId: true })
        : incoming;

      merged.userId = userId;
      reconciledItems.push(merged);
      operations.push({
        filter: { userId, id: merged.id },
        schedule: merged,
      });
    }
  }

  if (conflicts.length > 0) {
    return {
      ok: false,
      items: [],
      operations: [],
      preservedIds: [],
      preservedTopicIds: [],
      conflicts,
      error:
        'Duplicate or conflicting revision schedule records already exist in the database. Sync aborted safely without deleting data; run the duplicate audit before retrying.',
    };
  }

  return {
    ok: true,
    items: reconciledItems,
    operations,
    preservedIds: reconciledItems.map((r) => r.id),
    preservedTopicIds: reconciledItems
      .map((r) => (typeof r.syllabusTopicId === 'string' ? r.syllabusTopicId.trim() : ''))
      .filter(Boolean),
    conflicts: [],
  };
}

/**
 * Protects already-completed revision tasks from being downgraded to incomplete by a stale offline
 * `POST /api/sync` snapshot. Explicit same-day unchecks with a strictly newer `updatedAt` timestamp
 * (or direct `PATCH /api/tasks/:id/complete` calls) continue to work normally.
 */
export function reconcileStaleRevisionTasks(
  incomingTasks: Task[],
  existingTasks: Array<{
    id?: string;
    completed?: boolean;
    status?: string;
    completedAt?: string | null;
    updatedAt?: string;
    scheduledDate?: string;
    date?: string;
    isRevisionTask?: boolean;
    revisionScheduleId?: string;
    revisionStepIndex?: number;
  }>,
  todayIST: string
): Task[] {
  const existingById = new Map<string, (typeof existingTasks)[number]>();
  const existingByRevKey = new Map<string, (typeof existingTasks)[number]>();

  for (const ex of existingTasks) {
    if (ex?.id) existingById.set(ex.id, ex);
    if (ex?.isRevisionTask && ex.revisionScheduleId && typeof ex.revisionStepIndex === 'number') {
      existingByRevKey.set(`${ex.revisionScheduleId}::${ex.revisionStepIndex}`, ex);
    }
  }

  return incomingTasks.map((task) => {
    const revKey =
      task?.isRevisionTask && task.revisionScheduleId && typeof task.revisionStepIndex === 'number'
        ? `${task.revisionScheduleId}::${task.revisionStepIndex}`
        : null;
    const existing = existingById.get(task.id) || (revKey ? existingByRevKey.get(revKey) : undefined);

    if (!existing || !existing.isRevisionTask) {
      return task;
    }

    const existingCompleted = Boolean(existing.completed || existing.status === 'completed');
    const incomingCompleted = Boolean(task.completed || task.status === 'completed');

    if (existingCompleted && !incomingCompleted) {
      const existingCompDate =
        getISTDateKeyFromTimestamp(existing.completedAt) || existing.scheduledDate || existing.date;
      const serverWatermarkMs = Math.max(
        parseValidTimestampMs(existing.completedAt) ?? 0,
        parseValidTimestampMs(existing.updatedAt) ?? 0
      );
      const incomingUpdatedMs = parseValidTimestampMs(task.updatedAt);

      const isExplicitNewerTodayUncheck =
        existingCompDate === todayIST &&
        incomingUpdatedMs !== null &&
        serverWatermarkMs > 0 &&
        incomingUpdatedMs > serverWatermarkMs;

      if (!isExplicitNewerTodayUncheck) {
        return {
          ...task,
          completed: true,
          status: 'completed',
          completedAt: existing.completedAt || new Date().toISOString(),
          updatedAt: existing.updatedAt || task.updatedAt,
        };
      }
    }

    return task;
  });
}

export function validateAndSanitizeRevisionSubjects(
  input: unknown
): { valid: boolean; items: string[]; error?: string } {
  if (!Array.isArray(input)) {
    return { valid: false, items: [], error: 'revisionSubjects must be an array of strings.' };
  }
  const seen = new Set<string>();
  const items: string[] = [];
  for (const entry of input.slice(0, 100)) {
    if (typeof entry !== 'string') continue;
    const trimmed = entry.trim().slice(0, 80);
    if (!trimmed) continue;
    const key = trimmed.toLowerCase();
    if (!seen.has(key)) {
      seen.add(key);
      items.push(trimmed);
    }
  }
  return { valid: true, items };
}

export function validateAndSanitizeStreakProtection(
  input: unknown
): { valid: boolean; state?: StreakProtectionState; error?: string } {
  if (!isPlainObject(input)) {
    return { valid: false, error: 'streakProtection must be a JSON object.' };
  }

  const maxFreezes = 2;
  const availableFreezes = Math.max(
    0,
    Math.min(maxFreezes, Math.floor(Number.isFinite(Number(input.availableFreezes)) ? Number(input.availableFreezes) : 1))
  );

  const activeFreezeDate =
    typeof input.activeFreezeDate === 'string' && isValidDateKey(input.activeFreezeDate)
      ? input.activeFreezeDate
      : null;

  const frozenDates = Array.isArray(input.frozenDates)
    ? Array.from(
        new Set(
          input.frozenDates.filter((d): d is string => typeof d === 'string' && isValidDateKey(d))
        )
      ).slice(-400)
    : [];

  const recoveredDates = Array.isArray(input.recoveredDates)
    ? Array.from(
        new Set(
          input.recoveredDates.filter((d): d is string => typeof d === 'string' && isValidDateKey(d))
        )
      ).slice(-100)
    : [];

  const recoveredHistory = Array.isArray(input.recoveredHistory)
    ? input.recoveredHistory
        .filter((h): h is Record<string, unknown> => isPlainObject(h))
        .slice(-50)
        .map((h, idx) => ({
          id: toCleanString(h.id, 120) || `rec_${idx}`,
          recoveredDate: toCleanString(h.recoveredDate, 20),
          recoveredAt: toCleanString(h.recoveredAt, 64) || new Date().toISOString(),
          previousStreak: Math.max(0, Math.min(10000, Math.floor(Number(h.previousStreak) || 0))),
          newStreak: Math.max(0, Math.min(10000, Math.floor(Number(h.newStreak) || 0))),
          tasksCompletedCount: Math.max(0, Math.min(100, Math.floor(Number(h.tasksCompletedCount) || 0))),
        }))
        .filter((h) => isValidDateKey(h.recoveredDate))
    : [];

  const recoveryCooldownDays = Math.max(1, Math.min(90, Math.floor(Number(input.recoveryCooldownDays) || 14)));
  const lastMilestoneAwardedStreak = Math.max(
    0,
    Math.min(10000, Math.floor(Number(input.lastMilestoneAwardedStreak) || 0))
  );

  const allowedMilestoneMeta: Record<7 | 15 | 30, { id: 'streak_7' | 'streak_15' | 'streak_30'; title: string; badgeName: string }> = {
    7: { id: 'streak_7', title: 'Week Warrior', badgeName: 'Week Warrior' },
    15: { id: 'streak_15', title: 'Consistency Champion', badgeName: 'Consistency Champion' },
    30: { id: 'streak_30', title: 'Monthly Legend', badgeName: 'Monthly Legend' },
  };
  const seenMilestoneDays = new Set<number>();
  const unlockedMilestones: GlobalStreakMilestoneUnlock[] = Array.isArray(input.unlockedMilestones)
    ? input.unlockedMilestones
        .filter((m): m is Record<string, unknown> => isPlainObject(m))
        .slice(0, 10)
        .reduce<GlobalStreakMilestoneUnlock[]>((acc, rawM) => {
          const daysNum = Number(rawM.targetDays);
          if (daysNum !== 7 && daysNum !== 15 && daysNum !== 30) return acc;
          if (seenMilestoneDays.has(daysNum)) return acc;
          seenMilestoneDays.add(daysNum);
          const meta = allowedMilestoneMeta[daysNum];
          acc.push({
            id: meta.id,
            targetDays: daysNum,
            title: meta.title,
            badgeName: meta.badgeName,
            unlockedAt: toCleanString(rawM.unlockedAt, 64) || new Date().toISOString(),
            streakAtUnlock: Math.max(daysNum, Math.min(10000, Math.floor(Number(rawM.streakAtUnlock) || daysNum))),
          });
          return acc;
        }, [])
    : [];

  return {
    valid: true,
    state: {
      availableFreezes,
      maxFreezes,
      activeFreezeDate,
      frozenDates,
      lastFreezeUsedAt: toCleanString(input.lastFreezeUsedAt, 64) || null,
      lastRecoveryAt: toCleanString(input.lastRecoveryAt, 64) || null,
      recoveryCooldownDays,
      recoveredDates,
      recoveredHistory,
      lastMilestoneAwardedStreak,
      unlockedMilestones,
    },
  };
}

function parseValidTimestampMs(iso: unknown): number | null {
  if (typeof iso !== 'string' || !iso.trim()) return null;
  const ms = Date.parse(iso);
  return Number.isFinite(ms) ? ms : null;
}

/**
 * Monotonic multi-device merge for Global Streak Milestones (7, 15, 30 days).
 * Unions milestones keyed by targetDays and always preserves the earliest valid unlockedAt timestamp
 * so concurrent tabs or stale devices can never erase or overwrite unlocked achievements.
 */
export function mergeUnlockedMilestones(
  existing?: GlobalStreakMilestoneUnlock[] | null,
  incoming?: GlobalStreakMilestoneUnlock[] | null
): GlobalStreakMilestoneUnlock[] {
  const allowedMeta: Record<7 | 15 | 30, { id: 'streak_7' | 'streak_15' | 'streak_30'; title: string; badgeName: string }> = {
    7: { id: 'streak_7', title: 'Week Warrior', badgeName: 'Week Warrior' },
    15: { id: 'streak_15', title: 'Consistency Champion', badgeName: 'Consistency Champion' },
    30: { id: 'streak_30', title: 'Monthly Legend', badgeName: 'Monthly Legend' },
  };
  const byDays = new Map<7 | 15 | 30, GlobalStreakMilestoneUnlock>();

  const ingest = (list?: GlobalStreakMilestoneUnlock[] | null) => {
    if (!Array.isArray(list)) return;
    for (const raw of list) {
      if (!raw || typeof raw !== 'object') continue;
      const days = Number(raw.targetDays);
      if (days !== 7 && days !== 15 && days !== 30) continue;
      const meta = allowedMeta[days];
      const normalized: GlobalStreakMilestoneUnlock = {
        id: meta.id,
        targetDays: days,
        title: meta.title,
        badgeName: meta.badgeName,
        unlockedAt: typeof raw.unlockedAt === 'string' && raw.unlockedAt.trim() ? raw.unlockedAt.trim() : new Date().toISOString(),
        streakAtUnlock: Math.max(days, Math.min(10000, Math.floor(Number(raw.streakAtUnlock) || days))),
      };
      const prev = byDays.get(days);
      if (!prev) {
        byDays.set(days, normalized);
        continue;
      }
      const prevMs = parseValidTimestampMs(prev.unlockedAt);
      const nextMs = parseValidTimestampMs(normalized.unlockedAt);
      if (nextMs !== null && (prevMs === null || nextMs < prevMs)) {
        byDays.set(days, {
          ...prev,
          unlockedAt: normalized.unlockedAt,
          streakAtUnlock: Math.min(prev.streakAtUnlock, normalized.streakAtUnlock),
        });
      }
    }
  };

  ingest(existing);
  ingest(incoming);

  return ([7, 15, 30] as const)
    .map((d) => byDays.get(d))
    .filter((item): item is GlobalStreakMilestoneUnlock => Boolean(item));
}

/**
 * Safely merges persisted StreakProtectionState with an incoming sync update so:
 * - Server/MongoDB remains authoritative for freeze consumption (stale clients cannot restore spent freezes).
 * - Legitimate earned freeze rewards (7-day milestone advances) are preserved and converged commutatively.
 * - Explicit unequip from an up-to-date client is honored while stale clients cannot clear activeFreezeDate.
 * - Monotonically unlocked milestones and historical recovery logs are never overwritten.
 */
export function mergeStreakProtectionState(
  existing: Partial<StreakProtectionState> | null | undefined,
  incoming: StreakProtectionState
): StreakProtectionState {
  if (!existing || typeof existing !== 'object') {
    return {
      ...incoming,
      unlockedMilestones: mergeUnlockedMilestones([], incoming.unlockedMilestones),
    };
  }

  const maxFreezes = 2;
  const clampFreezes = (n: number) => Math.max(0, Math.min(maxFreezes, Math.floor(n)));

  const existingFreezes = clampFreezes(
    Number.isFinite(Number(existing.availableFreezes)) ? Number(existing.availableFreezes) : 1
  );
  const incomingFreezes = clampFreezes(
    Number.isFinite(Number(incoming.availableFreezes)) ? Number(incoming.availableFreezes) : 1
  );

  const existingFrozenList = Array.isArray(existing.frozenDates)
    ? existing.frozenDates.filter((d): d is string => isValidDateKey(d))
    : [];
  const incomingFrozenList = Array.isArray(incoming.frozenDates)
    ? incoming.frozenDates.filter((d): d is string => isValidDateKey(d))
    : [];
  const existingFrozenSet = new Set(existingFrozenList);
  const incomingFrozenSet = new Set(incomingFrozenList);

  const existingFreezeTs = parseValidTimestampMs(existing.lastFreezeUsedAt);
  const incomingFreezeTs = parseValidTimestampMs(incoming.lastFreezeUsedAt);
  const existingActiveFreezeDate =
    typeof existing.activeFreezeDate === 'string' && isValidDateKey(existing.activeFreezeDate)
      ? existing.activeFreezeDate
      : null;

  // Detect explicit unequip ONLY when the client has already observed the server's latest freeze usage timestamp
  const isExplicitUnequip = Boolean(
    existingActiveFreezeDate &&
      incoming.activeFreezeDate === null &&
      !incomingFrozenSet.has(existingActiveFreezeDate) &&
      (existingFreezeTs === null || (incomingFreezeTs !== null && incomingFreezeTs >= existingFreezeTs))
  );

  // Count freezes newly consumed by incoming client that the server has not recorded yet
  let newlySpentByIncoming = 0;
  for (const d of incomingFrozenSet) {
    if (!existingFrozenSet.has(d)) {
      newlySpentByIncoming += 1;
    }
  }

  // Count legitimate 7-day milestone freeze rewards newly earned by incoming client
  const existingMilestone = Math.max(0, Math.floor(Number(existing.lastMilestoneAwardedStreak) || 0));
  const incomingMilestone = Math.max(0, Math.floor(Number(incoming.lastMilestoneAwardedStreak) || 0));
  const earnedByIncoming =
    incomingMilestone > existingMilestone
      ? Math.max(1, Math.floor((incomingMilestone - existingMilestone) / 7))
      : 0;

  let mergedFrozenDates = Array.from(new Set([...existingFrozenList, ...incomingFrozenList])).sort();
  if (isExplicitUnequip && existingActiveFreezeDate) {
    mergedFrozenDates = mergedFrozenDates.filter((d) => d !== existingActiveFreezeDate);
  }
  mergedFrozenDates = mergedFrozenDates.slice(-400);

  let reconciledFreezes = existingFreezes;
  if (isExplicitUnequip) {
    reconciledFreezes = clampFreezes(reconciledFreezes + 1);
  }
  if (earnedByIncoming > 0) {
    reconciledFreezes = clampFreezes(reconciledFreezes + earnedByIncoming);
  }
  if (newlySpentByIncoming > 0) {
    reconciledFreezes = clampFreezes(reconciledFreezes - newlySpentByIncoming);
  } else if (
    !isExplicitUnequip &&
    earnedByIncoming === 0 &&
    incomingFreezes < existingFreezes &&
    incomingFreezeTs !== null &&
    (existingFreezeTs === null || incomingFreezeTs > existingFreezeTs)
  ) {
    // Allow newer explicit freeze consumption even when dates matched
    reconciledFreezes = incomingFreezes;
  }

  let mergedActiveFreezeDate: string | null = existingActiveFreezeDate;
  if (isExplicitUnequip) {
    mergedActiveFreezeDate = null;
  } else if (
    incoming.activeFreezeDate &&
    (newlySpentByIncoming > 0 ||
      existingActiveFreezeDate === null ||
      (incomingFreezeTs !== null && (existingFreezeTs === null || incomingFreezeTs >= existingFreezeTs)))
  ) {
    mergedActiveFreezeDate = incoming.activeFreezeDate;
  }

  const mergedLastFreezeUsedAt =
    existingFreezeTs !== null && (incomingFreezeTs === null || existingFreezeTs >= incomingFreezeTs)
      ? existing.lastFreezeUsedAt || null
      : incoming.lastFreezeUsedAt || null;

  const existingRecoveryTs = parseValidTimestampMs(existing.lastRecoveryAt);
  const incomingRecoveryTs = parseValidTimestampMs(incoming.lastRecoveryAt);
  const mergedLastRecoveryAt =
    existingRecoveryTs !== null && (incomingRecoveryTs === null || existingRecoveryTs >= incomingRecoveryTs)
      ? existing.lastRecoveryAt || null
      : incoming.lastRecoveryAt || null;

  const mergedRecoveredDates = Array.from(
    new Set([
      ...(Array.isArray(existing.recoveredDates) ? existing.recoveredDates.filter((d) => isValidDateKey(d)) : []),
      ...(Array.isArray(incoming.recoveredDates) ? incoming.recoveredDates.filter((d) => isValidDateKey(d)) : []),
    ])
  )
    .sort()
    .slice(-100);

  const recoveredHistoryByKey = new Map<string, StreakProtectionState['recoveredHistory'][number]>();
  const ingestRecoveryHistory = (list?: StreakProtectionState['recoveredHistory']) => {
    if (!Array.isArray(list)) return;
    for (const item of list) {
      if (!item || typeof item !== 'object' || !isValidDateKey(item.recoveredDate)) continue;
      const key = item.id || item.recoveredDate;
      if (!recoveredHistoryByKey.has(key)) {
        recoveredHistoryByKey.set(key, item);
      }
    }
  };
  ingestRecoveryHistory(existing.recoveredHistory);
  ingestRecoveryHistory(incoming.recoveredHistory);
  const mergedRecoveredHistory = Array.from(recoveredHistoryByKey.values()).slice(-50);

  return {
    ...incoming,
    availableFreezes: reconciledFreezes,
    maxFreezes,
    activeFreezeDate: mergedActiveFreezeDate,
    frozenDates: mergedFrozenDates,
    lastFreezeUsedAt: mergedLastFreezeUsedAt,
    lastRecoveryAt: mergedLastRecoveryAt,
    recoveredDates: mergedRecoveredDates,
    recoveredHistory: mergedRecoveredHistory,
    lastMilestoneAwardedStreak: Math.max(existingMilestone, incomingMilestone),
    unlockedMilestones: mergeUnlockedMilestones(existing.unlockedMilestones, incoming.unlockedMilestones),
  };
}

export function validateAndSanitizeDailyStudyTargets(
  input: unknown
): { valid: boolean; targets?: Record<string, number>; error?: string } {
  if (!isPlainObject(input)) {
    return { valid: false, error: 'dailyStudyTargets must be a JSON object.' };
  }

  const entries = Object.entries(input);
  if (entries.length > 500) {
    return { valid: false, error: 'dailyStudyTargets exceeds maximum limit of 500 entries.' };
  }

  const targets: Record<string, number> = {};
  for (const [key, rawVal] of entries) {
    if (FORBIDDEN_KEYS.has(key)) continue;
    if (key !== 'default' && !isValidDateKey(key)) {
      return { valid: false, error: 'dailyStudyTargets keys must be "default" or valid YYYY-MM-DD dates.' };
    }
    const num = Number(rawVal);
    if (!Number.isFinite(num) || num < 0.5 || num > 24) {
      return { valid: false, error: 'dailyStudyTargets values must be numbers between 0.5 and 24.' };
    }
    targets[key] = Math.round(num * 10) / 10;
  }

  return { valid: true, targets };
}
