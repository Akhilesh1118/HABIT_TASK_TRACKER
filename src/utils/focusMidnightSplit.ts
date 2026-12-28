import type { FocusSession } from '../types';
import { getCurrentIST } from './timeUtils';
import { resolveFocusSessionEntityType } from './focusSessionAggregation';

const IST_OFFSET_MS = 330 * 60 * 1000; // UTC+05:30 (fixed offset, DST-free)
const DAY_MS = 24 * 60 * 60 * 1000;

export interface FocusInterval {
  startMs: number;
  endMs: number;
}

export interface DailyFocusSlice {
  date: string; // YYYY-MM-DD in IST
  startedAt: string; // ISO string
  completedAt: string; // ISO string
  startMs: number;
  endMs: number;
  durationSeconds: number;
}

/**
 * Returns the exact Unix timestamp (ms) of the next IST midnight (00:00:00.000 IST)
 * strictly after `timestampMs`.
 *
 * Uses pure UTC+05:30 integer arithmetic so results are 100% deterministic across
 * host machine timezones, browser locales, and DST transitions.
 */
export function getNextISTMidnightMs(timestampMs: number): number {
  const shifted = timestampMs + IST_OFFSET_MS;
  const currentIstDayIndex = Math.floor(shifted / DAY_MS);
  const nextIstMidnightShifted = (currentIstDayIndex + 1) * DAY_MS;
  return nextIstMidnightShifted - IST_OFFSET_MS;
}

/**
 * Returns the exact Unix timestamp (ms) of the start of the IST day (`00:00:00.000 IST`)
 * containing `timestampMs`.
 */
export function getStartOfISTDayMs(timestampMs: number): number {
  const shifted = timestampMs + IST_OFFSET_MS;
  const currentIstDayIndex = Math.floor(shifted / DAY_MS);
  return currentIstDayIndex * DAY_MS - IST_OFFSET_MS;
}

/**
 * Splits a continuous wall-clock focus interval `[startMs, endMs]` across any IST midnight
 * (`00:00:00.000 IST`) boundaries into exact per-day slices.
 *
 * Guarantees:
 * - Sum of slice durations equals the exact total elapsed seconds (zero rounding drift across days).
 * - Works for single-day sessions, midnight crossings (e.g., 23:00 -> 01:00 => 3600s + 3600s),
 *   and multi-day intervals (e.g., browser sleep / tab suspension).
 * - Never includes negative or zero-duration slices.
 */
export function splitFocusIntervalAcrossMidnight(
  startMs: number,
  endMs: number
): DailyFocusSlice[] {
  if (!Number.isFinite(startMs) || !Number.isFinite(endMs) || endMs <= startMs) {
    return [];
  }

  const rawSlices: Array<{ date: string; startMs: number; endMs: number; exactMs: number }> = [];
  let cursor = startMs;

  // Guard against pathological multi-year clock jumps (cap at 31 days max)
  let safetyCounter = 0;
  while (cursor < endMs && safetyCounter < 31) {
    safetyCounter += 1;
    const nextMidnight = getNextISTMidnightMs(cursor);
    const sliceEnd = Math.min(endMs, nextMidnight);
    const exactMs = sliceEnd - cursor;

    if (exactMs > 0) {
      const dateStr = getCurrentIST(new Date(cursor)).dateStr;
      // For segments ending exactly on midnight, represent completedAt as 23:59:59.999 of that day
      // so date extraction from completedAt also resolves to the same IST day.
      const displayEndMs = sliceEnd === nextMidnight && sliceEnd > cursor + 1 ? sliceEnd - 1 : sliceEnd;
      rawSlices.push({
        date: dateStr,
        startMs: cursor,
        endMs: displayEndMs,
        exactMs,
      });
    }

    cursor = sliceEnd;
  }

  if (rawSlices.length === 0) return [];

  // Allocate integer seconds while preserving exact total seconds across slices (largest remainder method)
  const totalSeconds = Math.round((endMs - startMs) / 1000);
  if (totalSeconds <= 0) return [];

  const floors = rawSlices.map((s) => Math.floor(s.exactMs / 1000));
  const remainders = rawSlices.map((s, idx) => ({
    idx,
    frac: s.exactMs / 1000 - floors[idx],
  }));

  let allocated = floors.reduce((sum, v) => sum + v, 0);
  let deficit = totalSeconds - allocated;

  if (deficit > 0) {
    remainders.sort((a, b) => b.frac - a.frac);
    for (let i = 0; i < remainders.length && deficit > 0; i++) {
      floors[remainders[i].idx] += 1;
      deficit -= 1;
    }
  } else if (deficit < 0) {
    remainders.sort((a, b) => a.frac - b.frac);
    for (let i = 0; i < remainders.length && deficit < 0; i++) {
      if (floors[remainders[i].idx] > 0) {
        floors[remainders[i].idx] -= 1;
        deficit += 1;
      }
    }
  }

  return rawSlices
    .map((slice, idx) => ({
      date: slice.date,
      startedAt: new Date(slice.startMs).toISOString(),
      completedAt: new Date(slice.endMs).toISOString(),
      startMs: slice.startMs,
      endMs: slice.endMs,
      durationSeconds: floors[idx],
    }))
    .filter((s) => s.durationSeconds > 0);
}

/**
 * Splits a list of non-overlapping focus intervals (breaks and pauses already excluded!)
 * across IST midnight boundaries and aggregates slices per calendar date.
 */
export function aggregateFocusIntervalsByDate(intervals: FocusInterval[]): DailyFocusSlice[] {
  if (!Array.isArray(intervals) || intervals.length === 0) return [];

  const byDate = new Map<
    string,
    {
      date: string;
      startMs: number;
      endMs: number;
      durationSeconds: number;
    }
  >();

  for (const interval of intervals) {
    const slices = splitFocusIntervalAcrossMidnight(interval.startMs, interval.endMs);
    for (const slice of slices) {
      const existing = byDate.get(slice.date);
      if (!existing) {
        byDate.set(slice.date, {
          date: slice.date,
          startMs: slice.startMs,
          endMs: slice.endMs,
          durationSeconds: slice.durationSeconds,
        });
      } else {
        existing.startMs = Math.min(existing.startMs, slice.startMs);
        existing.endMs = Math.max(existing.endMs, slice.endMs);
        existing.durationSeconds += slice.durationSeconds;
      }
    }
  }

  return Array.from(byDate.values())
    .sort((a, b) => a.date.localeCompare(b.date))
    .map((entry) => ({
      date: entry.date,
      startMs: entry.startMs,
      endMs: entry.endMs,
      startedAt: new Date(entry.startMs).toISOString(),
      completedAt: new Date(entry.endMs).toISOString(),
      durationSeconds: entry.durationSeconds,
    }));
}

export interface BuildSplitFocusSessionsParams {
  parentSessionId: string;
  intervals: FocusInterval[];
  metadata: {
    entityType?: FocusSession['entityType'];
    taskId?: string;
    habitId?: string;
    taskTitle: string;
    taskCategory?: string;
    isHabit?: boolean;
    syllabusTopicId?: string;
    syllabusSubject?: string;
    revisionScheduleId?: string;
    revisionStepIndex?: number;
    revisionLabel?: string;
    mode: FocusSession['mode'];
    targetFocusMinutes: number;
    wasCompletedNaturally: boolean;
    actualBreakSeconds?: number;
    scheduledBreakSeconds?: number;
    notes?: string;
    tags?: string[];
  };
  /**
   * When true, forces per-day segment IDs (`${parentSessionId}_day_${date}`) even if
   * only a single completed day is being flushed mid-session at midnight, so the later
   * day's segment will never collide with or overwrite the earlier day's record.
   */
  forceSegmentedIds?: boolean;
}

/**
 * Converts one or more focus intervals from a single logical focus session into deterministic,
 * idempotent `FocusSession` records split cleanly at IST midnight.
 *
 * - Single-day sessions keep `id = parentSessionId` (full backward compatibility).
 * - Multi-day (midnight-crossing) sessions emit deterministic per-day segment IDs
 *   `${parentSessionId}_day_${YYYY-MM-DD}` linked via `parentSessionId`, preventing any
 *   duplicate counting on refresh, retry, or re-sync.
 */
export function buildSplitFocusSessions(params: BuildSplitFocusSessionsParams): FocusSession[] {
  const { parentSessionId, intervals, metadata, forceSegmentedIds = false } = params;
  const dailySlices = aggregateFocusIntervalsByDate(intervals);
  if (dailySlices.length === 0) return [];

  const isMultiDay = dailySlices.length > 1 || forceSegmentedIds;
  const resolvedEntityType = resolveFocusSessionEntityType({
    entityType: metadata.entityType,
    taskId: metadata.taskId,
    habitId: metadata.habitId,
    isHabit: metadata.isHabit,
    syllabusTopicId: metadata.syllabusTopicId,
    revisionScheduleId: metadata.revisionScheduleId,
    revisionStepIndex: metadata.revisionStepIndex,
  });

  const cleanBreakSecs =
    typeof metadata.actualBreakSeconds === 'number' && Number.isFinite(metadata.actualBreakSeconds) && metadata.actualBreakSeconds > 0
      ? Math.round(metadata.actualBreakSeconds)
      : undefined;
  const cleanScheduledBreakSecs =
    typeof metadata.scheduledBreakSeconds === 'number' &&
    Number.isFinite(metadata.scheduledBreakSeconds) &&
    metadata.scheduledBreakSeconds > 0
      ? Math.round(metadata.scheduledBreakSeconds)
      : undefined;

  return dailySlices.map((slice, idx) => {
    const isLastSlice = idx === dailySlices.length - 1;
    return {
      id: isMultiDay ? `${parentSessionId}_day_${slice.date}` : parentSessionId,
      parentSessionId: isMultiDay ? parentSessionId : undefined,
      segmentIndex: isMultiDay ? idx : undefined,
      entityType: resolvedEntityType,
      taskId: metadata.taskId,
      habitId: metadata.habitId || (metadata.isHabit ? metadata.taskId : undefined),
      taskTitle: metadata.taskTitle,
      taskCategory: metadata.taskCategory,
      isHabit: metadata.isHabit,
      syllabusTopicId: metadata.syllabusTopicId,
      syllabusSubject: metadata.syllabusSubject,
      revisionScheduleId: metadata.revisionScheduleId,
      revisionStepIndex: metadata.revisionStepIndex,
      revisionLabel: metadata.revisionLabel,
      mode: metadata.mode,
      targetFocusMinutes: metadata.targetFocusMinutes,
      actualSecondsSpent: slice.durationSeconds,
      // Attach break telemetry to the final segment only so summing across segments never double-counts break time
      ...(isLastSlice && cleanBreakSecs !== undefined ? { actualBreakSeconds: cleanBreakSecs } : {}),
      ...(isLastSlice && cleanScheduledBreakSecs !== undefined
        ? { scheduledBreakSeconds: cleanScheduledBreakSecs }
        : {}),
      date: slice.date,
      startedAt: slice.startedAt,
      completedAt: slice.completedAt,
      wasCompletedNaturally: isLastSlice ? metadata.wasCompletedNaturally : true,
      notes: metadata.notes,
      ...(metadata.tags && metadata.tags.length > 0 ? { tags: metadata.tags } : {}),
    };
  });
}
