import type { MockTestRecord, TopicRevisionSchedule, RevisionStep, StreakProtectionState } from '../../src/types.ts';
import { isValidDateKey } from './dateValidation.ts';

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
      const dayOffset = toOptionalFiniteNumber(rawStep.dayOffset, 0, 3650) ?? idx;
      const stepIndex = toOptionalFiniteNumber(rawStep.stepIndex, 0, 100) ?? idx;
      steps.push({
        stepIndex,
        dayOffset,
        label: toCleanString(rawStep.label, 40) || `Day ${dayOffset}`,
        scheduledDate,
        completed: Boolean(rawStep.completed),
        completedAt: toCleanString(rawStep.completedAt, 64) || undefined,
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

    items.push({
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
    });
  }

  return { valid: true, items };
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
    },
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
