import type { DailySummaryItem, FocusSession, FocusSessionEntityType } from '../types';

export interface ParsedRevisionTaskId {
  revisionScheduleId: string;
  revisionStepIndex: number;
}

export interface FocusSessionIndex {
  sessions: FocusSession[];
  byTaskId: Map<string, FocusSession[]>;
  byTaskIdAndDate: Map<string, FocusSession[]>;
  byHabitIdForDate: Map<string, FocusSession[]>;
  byRevisionKey: Map<string, FocusSession[]>;
  bySyllabusTopicId: Map<string, FocusSession[]>;
}

export interface ItemDisplayStudyTime {
  label: 'Time Spent' | 'Study Time';
  minutes: number;
  formatted: string;
  isTracked: boolean;
}

const REVISION_TASK_ID_PATTERN = /^rev_task_(.+)_step_(\d+)$/;

export function normalizeHabitId(rawId?: string): string | undefined {
  if (!rawId || typeof rawId !== 'string') return undefined;
  const trimmed = rawId.trim();
  if (!trimmed) return undefined;
  return trimmed.startsWith('h_item_') ? trimmed.slice('h_item_'.length) : trimmed;
}

export function parseRevisionTaskId(taskId?: string): ParsedRevisionTaskId | null {
  if (!taskId || typeof taskId !== 'string') return null;
  const match = REVISION_TASK_ID_PATTERN.exec(taskId.trim());
  if (!match) return null;
  const stepIndex = Number.parseInt(match[2], 10);
  if (!Number.isFinite(stepIndex)) return null;
  return {
    revisionScheduleId: match[1],
    revisionStepIndex: stepIndex,
  };
}

export function buildRevisionKey(scheduleId: string, stepIndex: number): string {
  return `${scheduleId}::${stepIndex}`;
}

export function resolveFocusSessionEntityType(session: Partial<FocusSession>): FocusSessionEntityType {
  if (
    session.entityType === 'task' ||
    session.entityType === 'habit' ||
    session.entityType === 'revision' ||
    session.entityType === 'syllabus' ||
    session.entityType === 'custom'
  ) {
    return session.entityType;
  }
  if (session.isHabit || session.habitId || session.taskId?.startsWith('h_item_')) {
    return 'habit';
  }
  if (
    session.revisionScheduleId ||
    typeof session.revisionStepIndex === 'number' ||
    Boolean(parseRevisionTaskId(session.taskId))
  ) {
    return 'revision';
  }
  if (session.syllabusTopicId || session.taskId?.startsWith('syl_task_')) {
    return 'syllabus';
  }
  if (session.taskId) {
    return 'task';
  }
  return 'custom';
}

export function secondsToTrackedMinutes(seconds?: number): number {
  if (typeof seconds !== 'number' || !Number.isFinite(seconds) || seconds <= 0) {
    return 0;
  }
  return Math.max(1, Math.round(seconds / 60));
}

export function formatTrackedDuration(minutes: number): string {
  if (typeof minutes !== 'number' || !Number.isFinite(minutes) || minutes <= 0) {
    return '';
  }
  const rounded = Math.max(1, Math.round(minutes));
  const hrs = Math.floor(rounded / 60);
  const rem = rounded % 60;
  if (hrs > 0 && rem > 0) return `${hrs}h ${rem}m`;
  if (hrs > 0) return `${hrs}h`;
  return `${rem}m`;
}

/**
 * Deduplicates FocusSession records strictly by unique `id` so repeated syncs,
 * replays, or duplicate storage rows can never double-count focus time.
 */
export function deduplicateFocusSessions(sessions: FocusSession[]): FocusSession[] {
  if (!Array.isArray(sessions) || sessions.length === 0) return [];
  const byId = new Map<string, FocusSession>();

  for (const session of sessions) {
    if (!session || typeof session.id !== 'string' || !session.id.trim()) continue;
    const id = session.id.trim();
    const existing = byId.get(id);
    if (!existing) {
      byId.set(id, { ...session, id });
      continue;
    }

    const existingSecs = Number.isFinite(existing.actualSecondsSpent) ? existing.actualSecondsSpent : 0;
    const incomingSecs = Number.isFinite(session.actualSecondsSpent) ? session.actualSecondsSpent : 0;
    const preferIncoming =
      incomingSecs > existingSecs ||
      (incomingSecs === existingSecs && (session.completedAt || '') >= (existing.completedAt || ''));

    const primary = preferIncoming ? session : existing;
    const secondary = preferIncoming ? existing : session;

    byId.set(id, {
      ...secondary,
      ...primary,
      id,
      entityType: primary.entityType || secondary.entityType,
      habitId: primary.habitId || secondary.habitId,
      syllabusTopicId: primary.syllabusTopicId || secondary.syllabusTopicId,
      syllabusSubject: primary.syllabusSubject || secondary.syllabusSubject,
      revisionScheduleId: primary.revisionScheduleId || secondary.revisionScheduleId,
      revisionStepIndex:
        primary.revisionStepIndex !== undefined ? primary.revisionStepIndex : secondary.revisionStepIndex,
      revisionLabel: primary.revisionLabel || secondary.revisionLabel,
      actualSecondsSpent: Math.max(existingSecs, incomingSecs),
      notes: primary.notes || secondary.notes,
      ...(primary.tags?.length || secondary.tags?.length
        ? {
            tags: Array.from(
              new Map(
                [...(primary.tags || []), ...(secondary.tags || [])]
                  .filter((t): t is string => typeof t === 'string' && t.trim().length > 0)
                  .map((t) => [t.trim().toLowerCase(), t.trim()])
              ).values()
            ),
          }
        : {}),
    });
  }

  return Array.from(byId.values());
}

/**
 * Merges server-provided focus sessions with local focus sessions by unique `id`
 * so refreshing before an in-flight POST /api/focus completes never drops local sessions.
 */
export function mergeFocusSessions(
  serverSessions: FocusSession[],
  localSessions: FocusSession[]
): FocusSession[] {
  const validLocal = (Array.isArray(localSessions) ? localSessions : []).filter(
    (s) => s && typeof s.id === 'string' && !s.id.startsWith('foc_seed_') && !s.id.startsWith('foc_yest_')
  );
  const validServer = (Array.isArray(serverSessions) ? serverSessions : []).filter(
    (s) => s && typeof s.id === 'string' && !s.id.startsWith('foc_seed_') && !s.id.startsWith('foc_yest_')
  );

  const merged = deduplicateFocusSessions([...validServer, ...validLocal]);
  merged.sort((a, b) => {
    const aTime = a.completedAt || a.startedAt || '';
    const bTime = b.completedAt || b.startedAt || '';
    return bTime.localeCompare(aTime);
  });
  return merged;
}

function pushToMap<K, V>(map: Map<K, V[]>, key: K, value: V): void {
  const list = map.get(key);
  if (list) {
    list.push(value);
  } else {
    map.set(key, [value]);
  }
}

/**
 * Builds an O(S) lookup index over deduplicated FocusSession records for a given date.
 */
export function buildFocusSessionIndex(sessions: FocusSession[], dateStr: string): FocusSessionIndex {
  const deduped = deduplicateFocusSessions(sessions);
  const byTaskId = new Map<string, FocusSession[]>();
  const byTaskIdAndDate = new Map<string, FocusSession[]>();
  const byHabitIdForDate = new Map<string, FocusSession[]>();
  const byRevisionKey = new Map<string, FocusSession[]>();
  const bySyllabusTopicId = new Map<string, FocusSession[]>();

  for (const session of deduped) {
    const secs = Number.isFinite(session.actualSecondsSpent) ? session.actualSecondsSpent : 0;
    if (secs <= 0) continue;

    const entityType = resolveFocusSessionEntityType(session);

    if (entityType === 'habit' || session.isHabit || session.habitId) {
      if (session.date === dateStr) {
        const habitId = normalizeHabitId(session.habitId || session.taskId);
        if (habitId) {
          pushToMap(byHabitIdForDate, habitId, session);
        }
      }
      continue;
    }

    if (session.taskId) {
      pushToMap(byTaskId, session.taskId, session);
      if (session.date === dateStr) {
        pushToMap(byTaskIdAndDate, `${session.taskId}::${dateStr}`, session);
      }
    }

    const parsedRevision = parseRevisionTaskId(session.taskId);
    const revScheduleId = session.revisionScheduleId || parsedRevision?.revisionScheduleId;
    const revStepIndex =
      typeof session.revisionStepIndex === 'number'
        ? session.revisionStepIndex
        : parsedRevision?.revisionStepIndex;

    if (revScheduleId && typeof revStepIndex === 'number') {
      pushToMap(byRevisionKey, buildRevisionKey(revScheduleId, revStepIndex), session);
      continue;
    }

    const syllabusTopicId =
      session.syllabusTopicId ||
      (session.taskId?.startsWith('syl_task_') ? session.taskId.slice('syl_task_'.length) : undefined);
    if (syllabusTopicId) {
      pushToMap(bySyllabusTopicId, syllabusTopicId, session);
    }
  }

  return {
    sessions: deduped,
    byTaskId,
    byTaskIdAndDate,
    byHabitIdForDate,
    byRevisionKey,
    bySyllabusTopicId,
  };
}

function sumUniqueSessions(lists: Array<FocusSession[] | undefined>): number {
  const seen = new Set<string>();
  let totalSeconds = 0;
  for (const list of lists) {
    if (!list) continue;
    for (const session of list) {
      if (!session?.id || seen.has(session.id)) continue;
      seen.add(session.id);
      if (Number.isFinite(session.actualSecondsSpent) && session.actualSecondsSpent > 0) {
        totalSeconds += session.actualSecondsSpent;
      }
    }
  }
  return totalSeconds;
}

/**
 * Computes total tracked focus seconds for a DailySummaryItem from the FocusSession index.
 * Strictly deduplicates by session.id so no session is ever double-counted.
 */
export function getTrackedFocusSecondsForItem(
  item: Pick<
    DailySummaryItem,
    | 'id'
    | 'isHabit'
    | 'habitId'
    | 'isRevisionTask'
    | 'revisionScheduleId'
    | 'revisionStepIndex'
    | 'isSyllabusBacked'
    | 'syllabusTopicId'
    | 'recurringSchedule'
  >,
  index: FocusSessionIndex,
  dateStr: string
): number {
  if (item.isHabit) {
    const habitId = normalizeHabitId(item.habitId || item.id);
    if (!habitId) return 0;
    return sumUniqueSessions([index.byHabitIdForDate.get(habitId)]);
  }

  if (item.isRevisionTask || item.id.startsWith('rev_task_')) {
    const parsed = parseRevisionTaskId(item.id);
    const revScheduleId = item.revisionScheduleId || parsed?.revisionScheduleId;
    const revStepIndex =
      typeof item.revisionStepIndex === 'number' ? item.revisionStepIndex : parsed?.revisionStepIndex;
    const revList =
      revScheduleId && typeof revStepIndex === 'number'
        ? index.byRevisionKey.get(buildRevisionKey(revScheduleId, revStepIndex))
        : undefined;
    return sumUniqueSessions([index.byTaskId.get(item.id), revList]);
  }

  if (item.isSyllabusBacked || item.id.startsWith('syl_task_')) {
    const topicId =
      item.syllabusTopicId ||
      (item.id.startsWith('syl_task_') ? item.id.slice('syl_task_'.length) : undefined);
    const topicSessions = topicId ? index.bySyllabusTopicId.get(topicId) : undefined;
    return sumUniqueSessions([index.byTaskId.get(item.id), topicSessions]);
  }

  const isRecurring = Boolean(item.recurringSchedule && item.recurringSchedule !== 'none');
  if (isRecurring) {
    return sumUniqueSessions([index.byTaskIdAndDate.get(`${item.id}::${dateStr}`)]);
  }

  // Standard one-time task (or syllabus-linked study task):
  // Match all sessions directly bound to this taskId, plus any unattached topic sessions if linked to a syllabus topic.
  const directSessions = index.byTaskId.get(item.id);
  const unattachedTopicSessions = item.syllabusTopicId
    ? (index.bySyllabusTopicId.get(item.syllabusTopicId) || []).filter(
        (s) => !s.taskId || s.taskId === `syl_task_${item.syllabusTopicId}`
      )
    : undefined;

  return sumUniqueSessions([directSessions, unattachedTopicSessions]);
}

/**
 * Resolves the single consistent Study Time / Time Spent badge metadata for Today and Schedule cards.
 */
export function getItemDisplayStudyTime(
  item: Pick<
    DailySummaryItem,
    'isHabit' | 'isRevisionTask' | 'isStudySession' | 'isSyllabusBacked' | 'trackedFocusMinutes' | 'studyDurationMinutes'
  >
): ItemDisplayStudyTime | null {
  const trackedMins =
    typeof item.trackedFocusMinutes === 'number' && Number.isFinite(item.trackedFocusMinutes)
      ? Math.max(0, Math.round(item.trackedFocusMinutes))
      : 0;
  const legacyStudyMins =
    typeof item.studyDurationMinutes === 'number' && Number.isFinite(item.studyDurationMinutes)
      ? Math.max(0, Math.round(item.studyDurationMinutes))
      : 0;

  if (item.isHabit) {
    if (trackedMins <= 0) return null;
    return {
      label: 'Time Spent',
      minutes: trackedMins,
      formatted: formatTrackedDuration(trackedMins),
      isTracked: true,
    };
  }

  if (item.isRevisionTask) {
    if (trackedMins <= 0) return null;
    return {
      label: 'Study Time',
      minutes: trackedMins,
      formatted: formatTrackedDuration(trackedMins),
      isTracked: true,
    };
  }

  if (item.isSyllabusBacked) {
    // Syllabus topics already persist historical topic.studyTimeMinutes; never double-count tracked + stored.
    const mins = Math.max(trackedMins, legacyStudyMins);
    if (mins <= 0) return null;
    return {
      label: 'Study Time',
      minutes: mins,
      formatted: formatTrackedDuration(mins),
      isTracked: trackedMins > 0,
    };
  }

  if (trackedMins > 0) {
    return {
      label: 'Study Time',
      minutes: trackedMins,
      formatted: formatTrackedDuration(trackedMins),
      isTracked: true,
    };
  }

  if (item.isStudySession && legacyStudyMins > 0) {
    return {
      label: 'Study Time',
      minutes: legacyStudyMins,
      formatted: formatTrackedDuration(legacyStudyMins),
      isTracked: false,
    };
  }

  return null;
}
