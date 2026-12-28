import type {
  DailySummaryItem,
  FocusSession,
  MockTestRecord,
  SyllabusPlan,
  TaskCategory,
} from '../types';
import {
  analyzeMockTestSections,
  calculateExamCountdownAndPace,
  type ExamCountdownPaceMetrics,
  type MockSectionInsight,
} from './studyLoopAnalytics';
import {
  normalizeHabitId,
  parseRevisionTaskId,
  resolveFocusSessionEntityType,
} from './focusSessionAggregation';

export interface DailyStudyGoalProgress {
  loggedSeconds: number;
  activeRunningSeconds: number;
  effectiveSeconds: number;
  loggedMinutes: number;
  targetHours: number;
  targetMinutes: number;
  remainingMinutes: number;
  percent: number;
  isMet: boolean;
  isOverGoal: boolean;
}

export interface SubjectWeakAreaInsight extends MockSectionInsight {
  trendDelta: number | null;
  status: 'weak' | 'focus' | 'developing' | 'strong';
  statusLabel: 'Weak Area' | 'Needs Work' | 'Developing' | 'Strong';
}

export interface ManualFocusSessionInput {
  title: string;
  date: string;
  durationMinutes: number;
  startTime?: string; // HH:MM
  category?: TaskCategory;
  notes?: string;
  linkedItem?: DailySummaryItem | null;
}

export interface ManualFocusSessionResult {
  session?: FocusSession;
  error?: string;
}

export interface TodayExamPaceOverview extends ExamCountdownPaceMetrics {
  planId: string | null;
  planTitle: string;
  targetExam: string;
  estimatedMinutesPerDay: number | null;
  goalGapMinutes: number | null;
}

const DATE_KEY_REGEX = /^\d{4}-\d{2}-\d{2}$/;
const TIME_HHMM_REGEX = /^([01]\d|2[0-3]):([0-5]\d)$/;

export const DEFAULT_MINUTES_PER_SYLLABUS_TOPIC = 45;

/**
 * Formats minutes into a crisp human readout ("0m", "45m", "2h", "2h 15m").
 */
export function formatHoursMinutes(totalMinutes: number): string {
  if (!Number.isFinite(totalMinutes) || totalMinutes <= 0) return '0m';
  const rounded = Math.round(totalMinutes);
  const hours = Math.floor(rounded / 60);
  const mins = rounded % 60;
  if (hours > 0 && mins > 0) return `${hours}h ${mins}m`;
  if (hours > 0) return `${hours}h`;
  return `${mins}m`;
}

/**
 * Formats a target hour value concisely ("5h", "5.5h").
 */
export function formatTargetHours(hours: number): string {
  const safe = Number.isFinite(hours) && hours > 0 ? Math.round(hours * 2) / 2 : 5;
  return Number.isInteger(safe) ? `${safe}h` : `${safe.toFixed(1)}h`;
}

/**
 * Computes live progress toward the user's daily study hour goal.
 */
export function calculateDailyStudyGoalProgress(params: {
  loggedSeconds: number;
  activeRunningSeconds?: number;
  targetHours: number;
}): DailyStudyGoalProgress {
  const loggedSeconds = Math.max(
    0,
    Number.isFinite(params.loggedSeconds) ? Math.round(params.loggedSeconds) : 0
  );
  const activeRunningSeconds = Math.max(
    0,
    Number.isFinite(params.activeRunningSeconds) ? Math.round(params.activeRunningSeconds || 0) : 0
  );
  const effectiveSeconds = loggedSeconds + activeRunningSeconds;
  const targetHours =
    Number.isFinite(params.targetHours) && params.targetHours >= 1
      ? Math.min(16, Math.round(params.targetHours * 2) / 2)
      : 5;
  const targetSeconds = targetHours * 3600;
  const targetMinutes = Math.round(targetHours * 60);
  const loggedMinutes = Math.round(effectiveSeconds / 60);
  const remainingMinutes = Math.max(0, targetMinutes - loggedMinutes);
  const percent = targetSeconds > 0 ? Math.min(100, Math.round((effectiveSeconds / targetSeconds) * 100)) : 0;

  return {
    loggedSeconds,
    activeRunningSeconds,
    effectiveSeconds,
    loggedMinutes,
    targetHours,
    targetMinutes,
    remainingMinutes,
    percent,
    isMet: effectiveSeconds >= targetSeconds,
    isOverGoal: effectiveSeconds > targetSeconds,
  };
}

/**
 * Converts a YYYY-MM-DD date and optional HH:MM time into UTC ISO start/end timestamps
 * keeping the session cleanly anchored to Asia/Kolkata (+05:30).
 */
function buildSessionTimestamps(
  dateKey: string,
  durationMinutes: number,
  startTime?: string
): { startedAt: string; completedAt: string } {
  const safeDurationMs = Math.max(1, Math.round(durationMinutes)) * 60 * 1000;
  if (startTime && TIME_HHMM_REGEX.test(startTime.trim())) {
    const startDate = new Date(`${dateKey}T${startTime.trim()}:00+05:30`);
    if (!Number.isNaN(startDate.getTime())) {
      const endDate = new Date(startDate.getTime() + safeDurationMs);
      return {
        startedAt: startDate.toISOString(),
        completedAt: endDate.toISOString(),
      };
    }
  }
  const now = new Date();
  const completedAt = now.toISOString();
  const startedAt = new Date(now.getTime() - safeDurationMs).toISOString();
  return { startedAt, completedAt };
}

/**
 * Extracts HH:MM in Asia/Kolkata timezone from an ISO timestamp for editing forms.
 */
export function extractISTTimeHHMM(isoString?: string): string {
  if (!isoString) return '';
  const date = new Date(isoString);
  if (Number.isNaN(date.getTime())) return '';
  try {
    const parts = new Intl.DateTimeFormat('en-GB', {
      timeZone: 'Asia/Kolkata',
      hour: '2-digit',
      minute: '2-digit',
      hour12: false,
    }).formatToParts(date);
    const hour = parts.find((p) => p.type === 'hour')?.value || '';
    const minute = parts.find((p) => p.type === 'minute')?.value || '';
    if (hour && minute) {
      const normalizedHour = hour === '24' ? '00' : hour;
      return `${normalizedHour}:${minute}`;
    }
  } catch {
    // Fallback below
  }
  return '';
}

/**
 * Validates and constructs a FocusSession record for manual logging or editing.
 * Stores directly into the existing FocusSession system so Today, Schedule,
 * and Analytics stay 100% consistent with zero duplicate tracking.
 */
export function buildManualFocusSession(
  input: ManualFocusSessionInput,
  todayDate: string,
  existing?: FocusSession | null
): ManualFocusSessionResult {
  const title = (input.title || '').trim();
  if (!title) {
    return { error: 'Enter a session title or pick a task.' };
  }

  const dateKey = (input.date || '').trim();
  if (!DATE_KEY_REGEX.test(dateKey)) {
    return { error: 'Choose a valid date (YYYY-MM-DD).' };
  }
  if (dateKey > todayDate) {
    return { error: 'Focus sessions cannot be logged for a future date.' };
  }

  const durationMinutes = Number(input.durationMinutes);
  if (!Number.isFinite(durationMinutes) || durationMinutes < 1 || durationMinutes > 720) {
    return { error: 'Enter a duration between 1 and 720 minutes.' };
  }

  const roundedMinutes = Math.round(durationMinutes);
  const actualSecondsSpent = roundedMinutes * 60;
  const trimmedStart = (input.startTime || '').trim();
  if (trimmedStart && !TIME_HHMM_REGEX.test(trimmedStart)) {
    return { error: 'Start time must use HH:MM format.' };
  }

  const { startedAt, completedAt } = buildSessionTimestamps(
    dateKey,
    roundedMinutes,
    trimmedStart || undefined
  );

  const linked = input.linkedItem;
  let linkedMetadata: Partial<FocusSession> = {};

  if (linked) {
    const parsedRev = parseRevisionTaskId(linked.id);
    const habitId = linked.isHabit ? normalizeHabitId(linked.habitId || linked.id) : undefined;
    linkedMetadata = {
      taskId: linked.id,
      ...(habitId ? { habitId } : {}),
      isHabit: Boolean(linked.isHabit),
      taskCategory: input.category || linked.category,
      ...(linked.syllabusTopicId ? { syllabusTopicId: linked.syllabusTopicId } : {}),
      ...(linked.studySubject ? { syllabusSubject: linked.studySubject } : {}),
      ...(parsedRev
        ? {
            revisionScheduleId: parsedRev.revisionScheduleId,
            revisionStepIndex: parsedRev.revisionStepIndex,
            revisionLabel: linked.title,
          }
        : linked.isRevisionTask && linked.revisionScheduleId
        ? {
            revisionScheduleId: linked.revisionScheduleId,
            ...(typeof linked.revisionStepIndex === 'number'
              ? { revisionStepIndex: linked.revisionStepIndex }
              : {}),
            revisionLabel: linked.title,
          }
        : {}),
    };
  } else if (existing) {
    linkedMetadata = {
      ...(existing.taskId ? { taskId: existing.taskId } : {}),
      ...(existing.habitId ? { habitId: existing.habitId } : {}),
      isHabit: Boolean(existing.isHabit),
      ...(existing.syllabusTopicId ? { syllabusTopicId: existing.syllabusTopicId } : {}),
      ...(existing.syllabusSubject ? { syllabusSubject: existing.syllabusSubject } : {}),
      ...(existing.revisionScheduleId ? { revisionScheduleId: existing.revisionScheduleId } : {}),
      ...(existing.revisionStepIndex !== undefined
        ? { revisionStepIndex: existing.revisionStepIndex }
        : {}),
      ...(existing.revisionLabel ? { revisionLabel: existing.revisionLabel } : {}),
      taskCategory: input.category || existing.taskCategory,
    };
  } else {
    linkedMetadata = {
      isHabit: false,
      ...(input.category ? { taskCategory: input.category } : {}),
    };
  }

  const baseSession: FocusSession = {
    id: existing?.id || `foc_man_${Date.now()}_${Math.random().toString(36).slice(2, 8)}`,
    ...(existing?.userId ? { userId: existing.userId } : {}),
    ...linkedMetadata,
    taskTitle: title.slice(0, 200),
    mode: existing?.mode || 'custom',
    targetFocusMinutes: roundedMinutes,
    actualSecondsSpent,
    date: dateKey,
    startedAt:
      trimmedStart || !existing
        ? startedAt
        : existing.startedAt || startedAt,
    completedAt:
      trimmedStart || !existing
        ? completedAt
        : new Date(new Date(existing.startedAt || startedAt).getTime() + actualSecondsSpent * 1000).toISOString(),
    wasCompletedNaturally: existing ? existing.wasCompletedNaturally : true,
    ...(input.notes !== undefined
      ? input.notes.trim()
        ? { notes: input.notes.trim() }
        : {}
      : existing?.notes
      ? { notes: existing.notes }
      : {}),
  };

  baseSession.entityType = resolveFocusSessionEntityType(baseSession);

  return { session: baseSession };
}

/**
 * Picks the most relevant syllabus plan for the Today Exam Countdown card.
 */
export function resolveActiveExamPlan(
  plans: SyllabusPlan[],
  activePlanId?: string | null
): SyllabusPlan | null {
  if (!Array.isArray(plans) || plans.length === 0) return null;
  if (activePlanId) {
    const exact = plans.find((p) => p.id === activePlanId);
    if (exact) return exact;
  }
  const withFutureOrAnyDate = plans.find(
    (p) => typeof p.examDate === 'string' && DATE_KEY_REGEX.test(p.examDate.trim())
  );
  if (withFutureOrAnyDate) return withFutureOrAnyDate;
  return plans.find((p) => p.isDefault) || plans[0];
}

/**
 * Combines syllabus exam countdown/pace metrics with the user's daily study hour goal.
 */
export function computeExamPaceWithStudyGoal(
  plan: SyllabusPlan | null | undefined,
  todayDate: string,
  mockTests: MockTestRecord[],
  dailyGoalHours: number
): TodayExamPaceOverview {
  const base = calculateExamCountdownAndPace(plan, todayDate, mockTests);
  const estimatedMinutesPerDay =
    base.hasExamDate && !base.isExamPast && base.pendingTopics > 0
      ? Math.round(base.requiredTopicsPerDay * DEFAULT_MINUTES_PER_SYLLABUS_TOPIC)
      : base.hasExamDate && base.pendingTopics === 0
      ? 0
      : null;
  const goalMinutes = Math.round(Math.max(1, dailyGoalHours || 5) * 60);
  const goalGapMinutes =
    estimatedMinutesPerDay !== null ? estimatedMinutesPerDay - goalMinutes : null;

  return {
    ...base,
    planId: plan?.id || null,
    planTitle: plan?.title || 'No Syllabus Plan',
    targetExam: plan?.targetExam || '',
    estimatedMinutesPerDay,
    goalGapMinutes,
  };
}

/**
 * Ranks mock test subjects from weakest to strongest with explicit text status
 * and trend delta comparing earliest vs latest test containing that section.
 */
export function buildSubjectWeakAreas(mockTests: MockTestRecord[]): SubjectWeakAreaInsight[] {
  const analysis = analyzeMockTestSections(mockTests);
  if (analysis.sections.length === 0) return [];

  const chronological = [...mockTests].sort((a, b) => {
    const dateCmp = (a.date || '').localeCompare(b.date || '');
    if (dateCmp !== 0) return dateCmp;
    return (a.createdAt || '').localeCompare(b.createdAt || '');
  });

  return analysis.sections.map((section) => {
    const samples: number[] = [];
    for (const mock of chronological) {
      const val = mock[section.key];
      if (typeof val === 'number' && Number.isFinite(val)) {
        samples.push(val);
      }
    }
    const trendDelta =
      samples.length >= 2
        ? Math.round((samples[samples.length - 1] - samples[0]) * 10) / 10
        : null;

    let status: SubjectWeakAreaInsight['status'];
    let statusLabel: SubjectWeakAreaInsight['statusLabel'];

    if (section.percentage < 50) {
      status = 'weak';
      statusLabel = 'Weak Area';
    } else if (section.percentage < 65) {
      status = 'focus';
      statusLabel = 'Needs Work';
    } else if (section.percentage < 80) {
      status = 'developing';
      statusLabel = 'Developing';
    } else {
      status = 'strong';
      statusLabel = 'Strong';
    }

    return {
      ...section,
      trendDelta,
      status,
      statusLabel,
    };
  });
}

/**
 * Safely appends a quick note line to an existing daily note without overwriting it.
 */
export function appendQuickDailyNote(
  existingNotes: string,
  entry: string,
  timestampLabel?: string
): string {
  const cleanedEntry = (entry || '').trim();
  if (!cleanedEntry) return existingNotes || '';
  const line = timestampLabel ? `[${timestampLabel}] ${cleanedEntry}` : cleanedEntry;
  const trimmedExisting = (existingNotes || '').trimEnd();
  return trimmedExisting ? `${trimmedExisting}\n${line}` : line;
}

/**
 * Counts non-empty lines inside a daily note string.
 */
export function countDailyNoteLines(notes: string): number {
  if (!notes || !notes.trim()) return 0;
  return notes
    .split(/\r?\n/)
    .map((line) => line.trim())
    .filter(Boolean).length;
}
