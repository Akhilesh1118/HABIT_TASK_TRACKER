import { useState, useEffect, useCallback, useRef } from 'react';
import {
  ActiveFocusTimerState,
  FocusPresetMode,
  FocusSession,
  FocusSessionEntityType,
  TaskCategory,
} from '../types';
import { storageService } from '../services/storageService';
import { playFocusChime } from '../utils/focusSound';
import { getCurrentIST } from '../utils/timeUtils';
import { resolveFocusSessionEntityType } from '../utils/focusSessionAggregation';
import {
  buildSplitFocusSessions,
  getStartOfISTDayMs,
  type FocusInterval,
} from '../utils/focusMidnightSplit';
import { sanitizeFocusNotes, sanitizeFocusTags } from '../utils/focusSessionTags';

export interface FocusSessionCompletionMeta {
  notes?: string;
  tags?: string[];
}

// Mode duration constants in minutes: [focusMinutes, breakMinutes]
export const PRESET_MODES: Record<'25/5' | '50/10' | '90/15', { focus: number; break: number; label: string }> = {
  '25/5': { focus: 25, break: 5, label: '25 / 5 (Standard Pomodoro)' },
  '50/10': { focus: 50, break: 10, label: '50 / 10 (Deep Focus)' },
  '90/15': { focus: 90, break: 15, label: '90 / 15 (Ultradian Cycle)' },
};

export interface StartSessionOptions {
  entityType?: FocusSessionEntityType;
  taskId?: string;
  habitId?: string;
  taskTitle: string;
  taskCategory?: TaskCategory;
  isHabit?: boolean;
  syllabusTopicId?: string;
  syllabusSubject?: string;
  revisionScheduleId?: string;
  revisionStepIndex?: number;
  revisionLabel?: string;
  autoMarkTaskComplete?: boolean;
  mode?: FocusPresetMode;
  customFocusMinutes?: number;
  customBreakMinutes?: number;
  date?: string;
}

// Module-level interval to strictly prevent multiple concurrent timers across re-renders
let globalTimerInterval: any = null;

function clearGlobalTimer(): void {
  if (globalTimerInterval) {
    clearInterval(globalTimerInterval);
    globalTimerInterval = null;
  }
}

export type FocusTaskCompleteResult = { ok: boolean; changed?: boolean; reverted?: boolean; error?: string };

function buildSessionMetadata(
  state: ActiveFocusTimerState,
  wasCompletedNaturally: boolean,
  actualBreakSeconds?: number,
  extraMeta?: FocusSessionCompletionMeta
) {
  const cleanNotes = sanitizeFocusNotes(extraMeta?.notes);
  const cleanTags = sanitizeFocusTags(extraMeta?.tags);
  return {
    entityType: resolveFocusSessionEntityType(state),
    taskId: state.taskId,
    habitId: state.habitId || (state.isHabit ? state.taskId : undefined),
    taskTitle: state.taskTitle,
    taskCategory: state.taskCategory,
    isHabit: state.isHabit,
    syllabusTopicId: state.syllabusTopicId,
    syllabusSubject: state.syllabusSubject,
    revisionScheduleId: state.revisionScheduleId,
    revisionStepIndex: state.revisionStepIndex,
    revisionLabel: state.revisionLabel,
    mode: state.mode,
    targetFocusMinutes: state.focusMinutes,
    wasCompletedNaturally,
    actualBreakSeconds,
    scheduledBreakSeconds: state.scheduledBreakSeconds,
    ...(cleanNotes ? { notes: cleanNotes } : {}),
    ...(cleanTags.length > 0 ? { tags: cleanTags } : {}),
  };
}

/**
 * Computes the complete list of real wall-clock focus intervals for the active session
 * up to `nowMs`. Strictly excludes break intervals and paused intervals.
 */
function collectFocusIntervals(state: ActiveFocusTimerState, nowMs: number, clampToTargetEnd = false): FocusInterval[] {
  const intervals: FocusInterval[] = Array.isArray(state.focusIntervals)
    ? state.focusIntervals.filter((iv) => Number.isFinite(iv.startMs) && Number.isFinite(iv.endMs) && iv.endMs > iv.startMs)
    : [];

  if (!state.isBreakPhase && state.status === 'running' && state.activeFocusIntervalStartMs) {
    const rawEnd = clampToTargetEnd && state.targetEndTime ? Math.min(nowMs, state.targetEndTime) : nowMs;
    if (rawEnd > state.activeFocusIntervalStartMs) {
      intervals.push({ startMs: state.activeFocusIntervalStartMs, endMs: rawEnd });
    }
  }
  return intervals;
}

/**
 * Computes exact elapsed break seconds for the current break phase from wall-clock timestamps.
 */
function getCurrentBreakElapsedSeconds(state: ActiveFocusTimerState, nowMs: number): number {
  if (!state.isBreakPhase) return 0;
  if (state.status === 'running' && state.breakStartedAtMs) {
    const wallElapsed = Math.max(0, Math.round((nowMs - state.breakStartedAtMs) / 1000));
    return Math.min(state.totalSeconds, Math.max(state.elapsedSeconds, wallElapsed));
  }
  return Math.max(0, Math.min(state.totalSeconds, state.elapsedSeconds));
}

export function useFocusTimer(
  todayDate: string,
  onTaskCompleteRequested?: (taskId: string, isHabit: boolean) => void | Promise<void | FocusTaskCompleteResult>,
  onSessionSaved?: (session: FocusSession) => void
) {
  const [timerState, setTimerState] = useState<ActiveFocusTimerState>(() => {
    // 1. Attempt to restore active session from localStorage
    const saved = storageService.getActiveTimerState();
    if (saved) {
      const now = Date.now();
      const normalizedParentId = saved.parentSessionId || saved.sessionId;
      const normalizedOriginalFocusSeconds =
        saved.originalFocusSeconds || saved.focusMinutes * 60;

      // Avoid incorrect time calculations on restore:
      if (saved.status === 'running' && saved.targetEndTime) {
        if (saved.targetEndTime > now) {
          // Timer was running while tab was closed/reloaded; compute exact remaining seconds without drift
          const remaining = Math.max(0, Math.ceil((saved.targetEndTime - now) / 1000));
          const elapsed = Math.max(0, saved.totalSeconds - remaining);
          return {
            ...saved,
            parentSessionId: normalizedParentId,
            originalFocusSeconds: normalizedOriginalFocusSeconds,
            remainingSeconds: remaining,
            elapsedSeconds: elapsed,
            lastTickAt: now,
          };
        } else {
          // Timer expired while page was away — keep running briefly with targetEndTime in the past
          // so the mount tick immediately runs natural completion + midnight-split persistence once!
          return {
            ...saved,
            parentSessionId: normalizedParentId,
            originalFocusSeconds: normalizedOriginalFocusSeconds,
            remainingSeconds: 0,
            elapsedSeconds: saved.totalSeconds,
            lastTickAt: now,
          };
        }
      }
      return {
        ...saved,
        parentSessionId: normalizedParentId,
        originalFocusSeconds: normalizedOriginalFocusSeconds,
      };
    }

    // Default initial idle state
    const defaultMode: FocusPresetMode = '50/10';
    const focusMins = PRESET_MODES['50/10'].focus;
    const breakMins = PRESET_MODES['50/10'].break;
    const initialId = `foc_${Date.now()}`;
    return {
      sessionId: initialId,
      parentSessionId: initialId,
      taskTitle: '📚 CGL General Awareness',
      taskCategory: 'SSC CGL',
      isHabit: false,
      autoMarkTaskComplete: true,
      mode: defaultMode,
      focusMinutes: focusMins,
      breakMinutes: breakMins,
      isBreakPhase: false,
      totalSeconds: focusMins * 60,
      remainingSeconds: focusMins * 60,
      originalFocusSeconds: focusMins * 60,
      targetEndTime: null,
      status: 'idle',
      lastTickAt: Date.now(),
      elapsedSeconds: 0,
      startedAt: new Date().toISOString(),
      accumulatedFocusSeconds: 0,
      actualBreakSeconds: 0,
      scheduledBreakSeconds: breakMins * 60,
      breakStartedAtMs: null,
      activeFocusIntervalStartMs: null,
      focusIntervals: [],
      midnightPersistedDates: [],
    };
  });

  const [soundEnabled, setSoundEnabled] = useState<boolean>(true);
  const stateRef = useRef(timerState);
  stateRef.current = timerState;
  const isCompletingRef = useRef<boolean>(false);

  // Persist state changes to storage only when structural fields change (avoid 1/sec localStorage writes while running;
  // running sessions restore accurately from targetEndTime & interval timestamps on reload)
  const pausedRemainingToPersist = timerState.status === 'paused' ? timerState.remainingSeconds : null;
  const focusIntervalsCount = timerState.focusIntervals?.length || 0;
  const midnightDatesKey = (timerState.midnightPersistedDates || []).join(',');
  useEffect(() => {
    storageService.saveActiveTimerState(stateRef.current);
  }, [
    timerState.sessionId,
    timerState.parentSessionId,
    timerState.status,
    timerState.targetEndTime,
    timerState.isBreakPhase,
    timerState.entityType,
    timerState.taskId,
    timerState.habitId,
    timerState.taskTitle,
    timerState.taskCategory,
    timerState.isHabit,
    timerState.syllabusTopicId,
    timerState.syllabusSubject,
    timerState.revisionScheduleId,
    timerState.revisionStepIndex,
    timerState.revisionLabel,
    timerState.autoMarkTaskComplete,
    timerState.mode,
    timerState.focusMinutes,
    timerState.breakMinutes,
    timerState.totalSeconds,
    timerState.originalFocusSeconds,
    timerState.accumulatedFocusSeconds,
    timerState.savedRemainingFocusSeconds,
    timerState.actualBreakSeconds,
    timerState.scheduledBreakSeconds,
    timerState.breakStartedAtMs,
    timerState.activeFocusIntervalStartMs,
    focusIntervalsCount,
    midnightDatesKey,
    timerState.startedAt,
    pausedRemainingToPersist,
  ]);

  /**
   * Persists a list of midnight-split FocusSession records cleanly and notifies listeners.
   */
  const persistFocusSegments = useCallback(
    (segments: FocusSession[]) => {
      for (const seg of segments) {
        if (seg.actualSecondsSpent >= 1) {
          storageService.saveFocusSession(seg);
          if (onSessionSaved) {
            onSessionSaved(seg);
          }
        }
      }
    },
    [onSessionSaved]
  );

  /**
   * Checks whether an actively running focus interval has crossed IST midnight (`00:00:00 IST`).
   * If so, immediately saves the completed prior-day segment(s) with deterministic per-day IDs
   * while continuing the active session seamlessly on the new day!
   */
  const checkpointMidnightIfCrossed = useCallback(
    (curr: ActiveFocusTimerState, nowMs: number): ActiveFocusTimerState => {
      if (curr.isBreakPhase || curr.status !== 'running' || !curr.activeFocusIntervalStartMs) {
        return curr;
      }
      const startDateStr = getCurrentIST(new Date(curr.activeFocusIntervalStartMs)).dateStr;
      const nowDateStr = getCurrentIST(new Date(nowMs)).dateStr;
      if (startDateStr >= nowDateStr) {
        return curr;
      }

      const todayStartMs = getStartOfISTDayMs(nowMs);
      if (todayStartMs <= curr.activeFocusIntervalStartMs) {
        return curr;
      }

      const priorIntervals: FocusInterval[] = [
        ...(Array.isArray(curr.focusIntervals) ? curr.focusIntervals : []),
        { startMs: curr.activeFocusIntervalStartMs, endMs: todayStartMs },
      ];
      const parentSessionId = curr.parentSessionId || curr.sessionId;
      const priorDaySegments = buildSplitFocusSessions({
        parentSessionId,
        intervals: priorIntervals,
        metadata: buildSessionMetadata(curr, true, curr.actualBreakSeconds),
        forceSegmentedIds: true,
      }).filter((seg) => seg.date < nowDateStr);

      if (priorDaySegments.length === 0) {
        return curr;
      }

      persistFocusSegments(priorDaySegments);

      const persistedDates = Array.from(
        new Set([...(curr.midnightPersistedDates || []), ...priorDaySegments.map((s) => s.date)])
      );
      // Retain only intervals belonging to the current day (`>= todayStartMs`) so future saves never re-flush prior days
      const remainingIntervals = (curr.focusIntervals || []).filter((iv) => iv.endMs > todayStartMs);

      return {
        ...curr,
        parentSessionId,
        focusIntervals: remainingIntervals,
        activeFocusIntervalStartMs: todayStartMs,
        midnightPersistedDates: persistedDates,
      };
    },
    [persistFocusSegments]
  );

  /**
   * Finalizes & persists all remaining focus intervals (splitting across midnight automatically
   * if needed). Falls back cleanly to accumulated+elapsed seconds if legacy restored state
   * lacked `focusIntervals`.
   */
  const persistFinalFocusSession = useCallback(
    (
      curr: ActiveFocusTimerState,
      nowMs: number,
      options: {
        wasCompletedNaturally: boolean;
        minSecondsToSave: number;
        clampToTargetEnd?: boolean;
        overrideTotalSeconds?: number;
        meta?: FocusSessionCompletionMeta;
      }
    ): FocusSession[] => {
      const parentSessionId = curr.parentSessionId || curr.sessionId;
      const hadPriorMidnightSplit = (curr.midnightPersistedDates?.length || 0) > 0;
      const intervals = collectFocusIntervals(curr, nowMs, options.clampToTargetEnd);

      const totalBreakSecs =
        (curr.actualBreakSeconds || 0) +
        (curr.isBreakPhase ? getCurrentBreakElapsedSeconds(curr, nowMs) : 0);

      if (intervals.length > 0) {
        const segments = buildSplitFocusSessions({
          parentSessionId,
          intervals,
          metadata: buildSessionMetadata(curr, options.wasCompletedNaturally, totalBreakSecs, options.meta),
          forceSegmentedIds: hadPriorMidnightSplit,
        });
        const totalSegSeconds = segments.reduce((sum, s) => sum + s.actualSecondsSpent, 0);
        if (totalSegSeconds >= options.minSecondsToSave || hadPriorMidnightSplit) {
          persistFocusSegments(segments);
          return segments;
        }
        return [];
      }

      // Fallback for legacy persisted timer state without timestamp intervals
      const fallbackSecs =
        options.overrideTotalSeconds !== undefined
          ? options.overrideTotalSeconds
          : (curr.accumulatedFocusSeconds || 0) + (!curr.isBreakPhase ? Math.max(0, curr.elapsedSeconds) : 0);

      if (fallbackSecs < options.minSecondsToSave) return [];

      const sessionDate = curr.startedAt ? getCurrentIST(new Date(curr.startedAt)).dateStr : todayDate;
      const fallbackRecord: FocusSession = {
        id: hadPriorMidnightSplit ? `${parentSessionId}_day_${sessionDate}` : parentSessionId,
        parentSessionId: hadPriorMidnightSplit ? parentSessionId : undefined,
        entityType: resolveFocusSessionEntityType(curr),
        taskId: curr.taskId,
        habitId: curr.habitId || (curr.isHabit ? curr.taskId : undefined),
        taskTitle: curr.taskTitle,
        taskCategory: curr.taskCategory,
        isHabit: curr.isHabit,
        syllabusTopicId: curr.syllabusTopicId,
        syllabusSubject: curr.syllabusSubject,
        revisionScheduleId: curr.revisionScheduleId,
        revisionStepIndex: curr.revisionStepIndex,
        revisionLabel: curr.revisionLabel,
        mode: curr.mode,
        targetFocusMinutes: curr.focusMinutes,
        actualSecondsSpent: fallbackSecs,
        ...(totalBreakSecs > 0 ? { actualBreakSeconds: Math.round(totalBreakSecs) } : {}),
        ...(curr.scheduledBreakSeconds ? { scheduledBreakSeconds: curr.scheduledBreakSeconds } : {}),
        date: sessionDate,
        startedAt: curr.startedAt,
        completedAt: new Date(nowMs).toISOString(),
        wasCompletedNaturally: options.wasCompletedNaturally,
        ...(sanitizeFocusNotes(options.meta?.notes) ? { notes: sanitizeFocusNotes(options.meta?.notes) } : {}),
        ...(sanitizeFocusTags(options.meta?.tags).length > 0 ? { tags: sanitizeFocusTags(options.meta?.tags) } : {}),
      };
      persistFocusSegments([fallbackRecord]);
      return [fallbackRecord];
    },
    [persistFocusSegments, todayDate]
  );

  // Main timer tick engine: Accurate wall-clock calculation + automatic midnight split
  const tick = useCallback(() => {
    const rawCurr = stateRef.current;
    if (rawCurr.status !== 'running' || !rawCurr.targetEndTime) return;

    const now = Date.now();
    const curr = checkpointMidnightIfCrossed(rawCurr, now);
    const midnightChanged = curr !== rawCurr;

    const remaining = Math.max(0, Math.ceil((curr.targetEndTime! - now) / 1000));
    const elapsed = Math.max(0, curr.totalSeconds - remaining);

    if (remaining <= 0) {
      clearGlobalTimer();

      // Phase completion handling
      if (!curr.isBreakPhase) {
        // Prevent duplicate completion if manual complete() raced with natural finish
        if (isCompletingRef.current) return;
        isCompletingRef.current = true;

        if (soundEnabled) {
          playFocusChime('focus_complete');
        }

        const totalEarnedFocus = (curr.accumulatedFocusSeconds || 0) + curr.totalSeconds;
        persistFinalFocusSession(
          {
            ...curr,
            syllabusTopicId: curr.syllabusTopicId,
            syllabusSubject: curr.syllabusSubject,
          },
          now,
          {
            wasCompletedNaturally: true,
            minSecondsToSave: 1,
            clampToTargetEnd: true,
            overrideTotalSeconds: totalEarnedFocus,
          }
        );

        // Auto-complete linked task (or virtual syllabus topic task) if option is enabled (default true)
        const linkedCompletionId =
          curr.taskId || (curr.syllabusTopicId ? `syl_task_${curr.syllabusTopicId}` : undefined);
        if (curr.autoMarkTaskComplete !== false && linkedCompletionId && onTaskCompleteRequested) {
          onTaskCompleteRequested(linkedCompletionId, Boolean(curr.isHabit));
        }

        setTimerState((prev) => ({
          ...prev,
          remainingSeconds: 0,
          elapsedSeconds: prev.totalSeconds,
          targetEndTime: null,
          status: 'completed',
          lastTickAt: now,
          accumulatedFocusSeconds: totalEarnedFocus,
          savedRemainingFocusSeconds: undefined,
          activeFocusIntervalStartMs: null,
          focusIntervals: [],
          midnightPersistedDates: curr.midnightPersistedDates,
        }));
      } else {
        // Break phase finished naturally — record full actual break duration & preserve remaining focus time!
        if (soundEnabled) {
          playFocusChime('break_complete');
        }
        const breakAdded = getCurrentBreakElapsedSeconds(
          { ...curr, elapsedSeconds: curr.totalSeconds },
          now
        );
        setTimerState((prev) => ({
          ...prev,
          remainingSeconds: 0,
          elapsedSeconds: prev.totalSeconds,
          actualBreakSeconds: (prev.actualBreakSeconds || 0) + breakAdded,
          breakStartedAtMs: null,
          targetEndTime: null,
          status: 'completed',
          lastTickAt: now,
        }));
      }
    } else {
      setTimerState((prev) => {
        if (!midnightChanged && prev.remainingSeconds === remaining && prev.elapsedSeconds === elapsed) {
          return prev;
        }
        return {
          ...prev,
          ...(midnightChanged
            ? {
                parentSessionId: curr.parentSessionId,
                focusIntervals: curr.focusIntervals,
                activeFocusIntervalStartMs: curr.activeFocusIntervalStartMs,
                midnightPersistedDates: curr.midnightPersistedDates,
              }
            : {}),
          remainingSeconds: remaining,
          elapsedSeconds: elapsed,
          lastTickAt: now,
        };
      });
    }
  }, [soundEnabled, checkpointMidnightIfCrossed, persistFinalFocusSession, onTaskCompleteRequested]);

  // Setup interval when running, guarantee only 1 interval exists
  useEffect(() => {
    if (timerState.status === 'running') {
      clearGlobalTimer();
      // Run an immediate wall-clock check on mount/resume (handles reload after expiration or midnight crossing)
      tick();
      // Tick every 250ms for responsive display and smooth accuracy without CPU overhead
      globalTimerInterval = setInterval(tick, 250);
    } else {
      clearGlobalTimer();
    }

    const handleVisibilityOrFocus = () => {
      if (stateRef.current.status === 'running') {
        tick();
      }
    };

    if (typeof document !== 'undefined') {
      document.addEventListener('visibilitychange', handleVisibilityOrFocus);
    }
    if (typeof window !== 'undefined') {
      window.addEventListener('focus', handleVisibilityOrFocus);
    }

    return () => {
      clearGlobalTimer();
      if (typeof document !== 'undefined') {
        document.removeEventListener('visibilitychange', handleVisibilityOrFocus);
      }
      if (typeof window !== 'undefined') {
        window.removeEventListener('focus', handleVisibilityOrFocus);
      }
    };
  }, [timerState.status, tick]);

  // Actions: Start
  const start = useCallback((options?: StartSessionOptions) => {
    if (stateRef.current.status === 'running' && !options) {
      return;
    }
    isCompletingRef.current = false;
    clearGlobalTimer();

    setTimerState((prev) => {
      if (prev.status === 'running' && !options) return prev;
      const mode = options?.mode || prev.mode;
      let focusMins = prev.focusMinutes;
      let breakMins = prev.breakMinutes;

      if (mode === 'custom') {
        focusMins = options?.customFocusMinutes || prev.focusMinutes || 50;
        breakMins = options?.customBreakMinutes || prev.breakMinutes || 10;
      } else if (mode in PRESET_MODES) {
        focusMins = PRESET_MODES[mode as keyof typeof PRESET_MODES].focus;
        breakMins = PRESET_MODES[mode as keyof typeof PRESET_MODES].break;
      }

      const totalSecs = focusMins * 60;
      const now = Date.now();
      const targetEnd = now + totalSecs * 1000;
      const newSessionId = `foc_${now}`;

      if (soundEnabled) {
        playFocusChime('start');
      }

      return {
        sessionId: newSessionId,
        parentSessionId: newSessionId,
        entityType: options?.entityType !== undefined ? options.entityType : prev.entityType,
        taskId: options?.taskId !== undefined ? options.taskId : prev.taskId,
        habitId: options?.habitId !== undefined ? options.habitId : prev.habitId,
        taskTitle: options?.taskTitle || prev.taskTitle || '📚 CGL General Awareness',
        taskCategory: options?.taskCategory || prev.taskCategory || 'SSC CGL',
        isHabit: options?.isHabit !== undefined ? options.isHabit : prev.isHabit,
        syllabusTopicId: options?.syllabusTopicId !== undefined ? options.syllabusTopicId : prev.syllabusTopicId,
        syllabusSubject: options?.syllabusSubject !== undefined ? options.syllabusSubject : prev.syllabusSubject,
        revisionScheduleId:
          options?.revisionScheduleId !== undefined ? options.revisionScheduleId : prev.revisionScheduleId,
        revisionStepIndex:
          options?.revisionStepIndex !== undefined ? options.revisionStepIndex : prev.revisionStepIndex,
        revisionLabel: options?.revisionLabel !== undefined ? options.revisionLabel : prev.revisionLabel,
        autoMarkTaskComplete:
          options?.autoMarkTaskComplete !== undefined
            ? options.autoMarkTaskComplete
            : prev.autoMarkTaskComplete !== undefined
              ? prev.autoMarkTaskComplete
              : true,
        mode,
        focusMinutes: focusMins,
        breakMinutes: breakMins,
        isBreakPhase: false,
        totalSeconds: totalSecs,
        remainingSeconds: totalSecs,
        originalFocusSeconds: totalSecs,
        targetEndTime: targetEnd,
        status: 'running',
        lastTickAt: now,
        elapsedSeconds: 0,
        startedAt: new Date(now).toISOString(),
        accumulatedFocusSeconds: 0,
        savedRemainingFocusSeconds: undefined,
        actualBreakSeconds: 0,
        scheduledBreakSeconds: breakMins * 60,
        breakStartedAtMs: null,
        activeFocusIntervalStartMs: now,
        focusIntervals: [],
        midnightPersistedDates: [],
      };
    });
  }, [soundEnabled]);

  // Actions: Pause (closes running wall-clock focus or break interval cleanly)
  const pause = useCallback(() => {
    clearGlobalTimer();
    const now = Date.now();
    const rawCurr = stateRef.current;
    if (rawCurr.status !== 'running') return;
    const curr = checkpointMidnightIfCrossed(rawCurr, now);

    setTimerState((prev) => {
      if (prev.status !== 'running') return prev;
      const remaining = prev.targetEndTime
        ? Math.max(0, Math.ceil((prev.targetEndTime - now) / 1000))
        : prev.remainingSeconds;
      const elapsed = Math.max(0, prev.totalSeconds - remaining);

      if (!prev.isBreakPhase) {
        const nextIntervals = Array.isArray(curr.focusIntervals) ? [...curr.focusIntervals] : [];
        if (curr.activeFocusIntervalStartMs && now > curr.activeFocusIntervalStartMs) {
          nextIntervals.push({ startMs: curr.activeFocusIntervalStartMs, endMs: now });
        }
        return {
          ...prev,
          status: 'paused',
          remainingSeconds: remaining,
          elapsedSeconds: elapsed,
          targetEndTime: null,
          lastTickAt: now,
          activeFocusIntervalStartMs: null,
          focusIntervals: nextIntervals,
          midnightPersistedDates: curr.midnightPersistedDates,
        };
      }

      // Pausing a break: freeze breakStartedAtMs and preserve exact elapsed break seconds
      return {
        ...prev,
        status: 'paused',
        remainingSeconds: remaining,
        elapsedSeconds: elapsed,
        targetEndTime: null,
        breakStartedAtMs: null,
        lastTickAt: now,
      };
    });
  }, [checkpointMidnightIfCrossed]);

  // Actions: Resume (restarts running wall-clock interval for current phase)
  const resume = useCallback(() => {
    clearGlobalTimer();
    setTimerState((prev) => {
      if (prev.status !== 'paused') return prev;
      const now = Date.now();
      const targetEnd = now + prev.remainingSeconds * 1000;
      return {
        ...prev,
        status: 'running',
        targetEndTime: targetEnd,
        lastTickAt: now,
        activeFocusIntervalStartMs: !prev.isBreakPhase ? now : prev.activeFocusIntervalStartMs,
        breakStartedAtMs: prev.isBreakPhase ? now - prev.elapsedSeconds * 1000 : prev.breakStartedAtMs,
      };
    });
  }, []);

  // Actions: Stop (in-app confirmation handled by ZenFocusMode ConfirmDialog)
  const stop = useCallback((_confirmPrompt: boolean = false, meta?: FocusSessionCompletionMeta) => {
    const rawCurr = stateRef.current;
    const now = Date.now();
    const curr = checkpointMidnightIfCrossed(rawCurr, now);
    isCompletingRef.current = false;

    clearGlobalTimer();

    // If session had meaningful elapsed focus time spent (>= 10 seconds), save the focus session(s)!
    // Break time is strictly never counted as focus time.
    const currentFocusSegment = !curr.isBreakPhase ? curr.elapsedSeconds : 0;
    const totalFocusSecs = (curr.accumulatedFocusSeconds || 0) + currentFocusSegment;

    persistFinalFocusSession(curr, now, {
      wasCompletedNaturally: false,
      minSecondsToSave: 10,
      overrideTotalSeconds: totalFocusSecs,
      meta,
    });

    setTimerState((prev) => {
      const defaultSecs = prev.focusMinutes * 60;
      const nextId = `foc_${now}`;
      return {
        ...prev,
        sessionId: nextId,
        parentSessionId: nextId,
        status: 'idle',
        isBreakPhase: false,
        totalSeconds: defaultSecs,
        remainingSeconds: defaultSecs,
        originalFocusSeconds: defaultSecs,
        elapsedSeconds: 0,
        targetEndTime: null,
        lastTickAt: now,
        accumulatedFocusSeconds: 0,
        savedRemainingFocusSeconds: undefined,
        actualBreakSeconds: 0,
        scheduledBreakSeconds: prev.breakMinutes * 60,
        breakStartedAtMs: null,
        activeFocusIntervalStartMs: null,
        focusIntervals: [],
        midnightPersistedDates: [],
      };
    });
    storageService.clearActiveTimerState();
  }, [checkpointMidnightIfCrossed, persistFinalFocusSession]);

  // Actions: Complete session early or finalize
  const complete = useCallback(async (
    markTaskDone: boolean = true,
    meta?: FocusSessionCompletionMeta
  ): Promise<{
    completed: boolean;
    taskSyncOk: boolean;
    taskSyncError?: string;
  }> => {
    clearGlobalTimer();
    const rawCurr = stateRef.current;
    if (isCompletingRef.current || (rawCurr.status === 'completed' && !rawCurr.isBreakPhase)) {
      return { completed: false, taskSyncOk: true }; // Prevent duplicate submissions!
    }
    isCompletingRef.current = true;
    const now = Date.now();
    const curr = checkpointMidnightIfCrossed(rawCurr, now);

    // Actual focus seconds: accumulated focus time across prior intervals + current focus segment
    // Break time is strictly NEVER counted as focus/study time!
    const currentFocusSegment = curr.isBreakPhase ? 0 : Math.max(0, curr.elapsedSeconds);
    const totalFocusSecs = (curr.accumulatedFocusSeconds || 0) + currentFocusSegment;

    persistFinalFocusSession(curr, now, {
      wasCompletedNaturally: !curr.isBreakPhase && curr.remainingSeconds === 0,
      minSecondsToSave: 1,
      overrideTotalSeconds: totalFocusSecs,
      meta,
    });

    if (soundEnabled) {
      playFocusChime('focus_complete');
    }

    const finalBreakSecs =
      (curr.actualBreakSeconds || 0) + (curr.isBreakPhase ? getCurrentBreakElapsedSeconds(curr, now) : 0);

    setTimerState((prev) => ({
      ...prev,
      status: 'completed',
      isBreakPhase: false,
      remainingSeconds: 0,
      targetEndTime: null,
      lastTickAt: now,
      accumulatedFocusSeconds: totalFocusSecs,
      actualBreakSeconds: finalBreakSecs,
      savedRemainingFocusSeconds: undefined,
      breakStartedAtMs: null,
      activeFocusIntervalStartMs: null,
      focusIntervals: [],
      midnightPersistedDates: curr.midnightPersistedDates,
    }));
    storageService.clearActiveTimerState();

    // If requested, mark associated task / habit / syllabus topic completed in parent and await verification
    let taskSyncOk = true;
    let taskSyncError: string | undefined;
    const linkedCompletionId =
      curr.taskId || (curr.syllabusTopicId ? `syl_task_${curr.syllabusTopicId}` : undefined);
    if (markTaskDone && linkedCompletionId && onTaskCompleteRequested) {
      try {
        const res = await onTaskCompleteRequested(linkedCompletionId, Boolean(curr.isHabit));
        if (res && typeof res === 'object' && res.ok === false) {
          taskSyncOk = false;
          taskSyncError = res.error;
        }
      } catch (err: any) {
        taskSyncOk = false;
        taskSyncError = err?.message || 'Failed to update linked task completion.';
      }
    }

    return { completed: true, taskSyncOk, taskSyncError };
  }, [soundEnabled, checkpointMidnightIfCrossed, persistFinalFocusSession, onTaskCompleteRequested]);

  // Start break phase (preserves exact remaining focus time and closes current focus interval cleanly)
  const startBreak = useCallback(() => {
    clearGlobalTimer();
    const now = Date.now();
    const rawCurr = stateRef.current;
    const curr = checkpointMidnightIfCrossed(rawCurr, now);

    setTimerState((prev) => {
      let currentSegmentElapsed = 0;
      let remainingFocus = prev.savedRemainingFocusSeconds || 0;
      const nextIntervals = Array.isArray(curr.focusIntervals) ? [...curr.focusIntervals] : [];

      if (!prev.isBreakPhase) {
        const liveRemaining =
          prev.status === 'running' && prev.targetEndTime
            ? Math.max(0, Math.ceil((prev.targetEndTime - now) / 1000))
            : prev.remainingSeconds;
        currentSegmentElapsed = Math.max(0, prev.totalSeconds - liveRemaining);
        remainingFocus = liveRemaining;

        if (prev.status === 'running' && curr.activeFocusIntervalStartMs && now > curr.activeFocusIntervalStartMs) {
          nextIntervals.push({ startMs: curr.activeFocusIntervalStartMs, endMs: now });
        }
      }

      const totalAccumulatedFocus = (prev.accumulatedFocusSeconds || 0) + currentSegmentElapsed;
      const breakSecs = (prev.breakMinutes || 5) * 60;
      const targetEnd = now + breakSecs * 1000;

      return {
        ...prev,
        isBreakPhase: true,
        accumulatedFocusSeconds: totalAccumulatedFocus,
        savedRemainingFocusSeconds: remainingFocus,
        originalFocusSeconds: prev.originalFocusSeconds || prev.focusMinutes * 60,
        scheduledBreakSeconds: breakSecs,
        breakStartedAtMs: now,
        activeFocusIntervalStartMs: null,
        focusIntervals: nextIntervals,
        midnightPersistedDates: curr.midnightPersistedDates,
        totalSeconds: breakSecs,
        remainingSeconds: breakSecs,
        elapsedSeconds: 0,
        targetEndTime: targetEnd,
        status: 'running',
        lastTickAt: now,
      };
    });
  }, [checkpointMidnightIfCrossed]);

  /**
   * Skip Break & Resume Focus:
   * - Immediately ends the break phase and records actual elapsed break seconds.
   * - Preserves the original focus session (sessionId/parentSessionId, accumulatedFocusSeconds, focusIntervals).
   * - Resumes the EXACT remaining focus duration (e.g. 30m of 50m after 20m focus + 5m break).
   * - NEVER restarts the full planned timer when remaining focus time exists.
   * - NEVER counts break time as focus time and NEVER creates duplicate sessions.
   */
  const skipBreakAndResumeFocus = useCallback(() => {
    isCompletingRef.current = false;
    clearGlobalTimer();
    const now = Date.now();

    setTimerState((prev) => {
      if (!prev.isBreakPhase) return prev;

      // Record exact actual break seconds elapsed before skipping (only if break wasn't already finished & tallied)
      const currentBreakElapsed =
        prev.status === 'completed' ? 0 : getCurrentBreakElapsedSeconds(prev, now);
      const nextActualBreakSeconds = (prev.actualBreakSeconds || 0) + currentBreakElapsed;

      const hasRemainingFocus =
        typeof prev.savedRemainingFocusSeconds === 'number' && prev.savedRemainingFocusSeconds > 0;
      const remainingFocusSecs = hasRemainingFocus
        ? prev.savedRemainingFocusSeconds!
        : prev.focusMinutes * 60;

      const targetEnd = now + remainingFocusSecs * 1000;

      if (soundEnabled) {
        playFocusChime('start');
      }

      // If focus had already reached 0 before break started, begin a clean new focus cycle;
      // otherwise seamlessly continue the exact original session with remaining focus time!
      if (!hasRemainingFocus) {
        const freshId = `foc_${now}`;
        return {
          ...prev,
          sessionId: freshId,
          parentSessionId: freshId,
          startedAt: new Date(now).toISOString(),
          isBreakPhase: false,
          totalSeconds: remainingFocusSecs,
          remainingSeconds: remainingFocusSecs,
          originalFocusSeconds: remainingFocusSecs,
          elapsedSeconds: 0,
          accumulatedFocusSeconds: 0,
          actualBreakSeconds: 0,
          scheduledBreakSeconds: prev.breakMinutes * 60,
          breakStartedAtMs: null,
          activeFocusIntervalStartMs: now,
          focusIntervals: [],
          midnightPersistedDates: [],
          targetEndTime: targetEnd,
          status: 'running',
          lastTickAt: now,
          savedRemainingFocusSeconds: undefined,
        };
      }

      return {
        ...prev,
        isBreakPhase: false,
        totalSeconds: remainingFocusSecs,
        remainingSeconds: remainingFocusSecs,
        elapsedSeconds: 0,
        actualBreakSeconds: nextActualBreakSeconds,
        breakStartedAtMs: null,
        activeFocusIntervalStartMs: now,
        targetEndTime: targetEnd,
        status: 'running',
        lastTickAt: now,
        savedRemainingFocusSeconds: undefined,
      };
    });
  }, [soundEnabled]);

  // Backward-compatible alias for existing callers
  const resumeFocus = skipBreakAndResumeFocus;

  // Mode Selection
  const setMode = useCallback((mode: FocusPresetMode, customFocus?: number, customBreak?: number) => {
    setTimerState((prev) => {
      let focusMins = prev.focusMinutes;
      let breakMins = prev.breakMinutes;

      if (mode === 'custom') {
        focusMins = customFocus || prev.focusMinutes || 50;
        breakMins = customBreak || prev.breakMinutes || 10;
      } else if (mode in PRESET_MODES) {
        focusMins = PRESET_MODES[mode as keyof typeof PRESET_MODES].focus;
        breakMins = PRESET_MODES[mode as keyof typeof PRESET_MODES].break;
      }

      const totalSecs = focusMins * 60;

      // If idle or completed, update duration directly
      if (prev.status === 'idle' || prev.status === 'completed') {
        isCompletingRef.current = false;
        return {
          ...prev,
          mode,
          focusMinutes: focusMins,
          breakMinutes: breakMins,
          isBreakPhase: false,
          totalSeconds: totalSecs,
          remainingSeconds: totalSecs,
          originalFocusSeconds: totalSecs,
          elapsedSeconds: 0,
          status: 'idle',
          targetEndTime: null,
          accumulatedFocusSeconds: 0,
          actualBreakSeconds: 0,
          scheduledBreakSeconds: breakMins * 60,
          breakStartedAtMs: null,
          activeFocusIntervalStartMs: null,
          focusIntervals: [],
          midnightPersistedDates: [],
          savedRemainingFocusSeconds: undefined,
        };
      }

      // If paused or running, update config mode
      return {
        ...prev,
        mode,
        focusMinutes: focusMins,
        breakMinutes: breakMins,
      };
    });
  }, []);

  // Associate task with session
  const setTask = useCallback((task: {
    id?: string;
    entityType?: FocusSessionEntityType;
    habitId?: string;
    title: string;
    category?: TaskCategory;
    isHabit?: boolean;
    syllabusTopicId?: string;
    syllabusSubject?: string;
    revisionScheduleId?: string;
    revisionStepIndex?: number;
    revisionLabel?: string;
  }) => {
    isCompletingRef.current = false;
    const normalizedId =
      task.id && task.isHabit && task.id.startsWith('h_item_')
        ? task.id.slice('h_item_'.length)
        : task.id;
    const resolvedHabitId = task.isHabit ? task.habitId || normalizedId : undefined;
    const resolvedEntityType =
      task.entityType ||
      resolveFocusSessionEntityType({
        taskId: normalizedId,
        habitId: resolvedHabitId,
        isHabit: Boolean(task.isHabit),
        syllabusTopicId: task.syllabusTopicId,
        revisionScheduleId: task.revisionScheduleId,
        revisionStepIndex: task.revisionStepIndex,
      });
    setTimerState((prev) => {
      const resetAfterCompletion = prev.status === 'completed';
      const defaultSecs = prev.focusMinutes * 60;
      const now = Date.now();
      const freshId = `foc_${now}`;
      return {
        ...prev,
        ...(resetAfterCompletion
          ? {
              sessionId: freshId,
              parentSessionId: freshId,
              status: 'idle' as const,
              isBreakPhase: false,
              totalSeconds: defaultSecs,
              remainingSeconds: defaultSecs,
              originalFocusSeconds: defaultSecs,
              elapsedSeconds: 0,
              accumulatedFocusSeconds: 0,
              actualBreakSeconds: 0,
              scheduledBreakSeconds: prev.breakMinutes * 60,
              breakStartedAtMs: null,
              activeFocusIntervalStartMs: null,
              focusIntervals: [],
              midnightPersistedDates: [],
              savedRemainingFocusSeconds: undefined,
              targetEndTime: null,
              lastTickAt: now,
              startedAt: new Date(now).toISOString(),
            }
          : {}),
        entityType: resolvedEntityType,
        taskId: normalizedId,
        habitId: resolvedHabitId,
        taskTitle: task.title,
        taskCategory: task.category || prev.taskCategory,
        isHabit: Boolean(task.isHabit),
        syllabusTopicId: task.syllabusTopicId,
        syllabusSubject: task.syllabusSubject,
        revisionScheduleId: task.revisionScheduleId,
        revisionStepIndex: task.revisionStepIndex,
        revisionLabel: task.revisionLabel,
        autoMarkTaskComplete: true,
      };
    });
  }, []);

  // Update auto-mark complete preference
  const setAutoMarkTaskComplete = useCallback((enabled: boolean) => {
    setTimerState((prev) => ({
      ...prev,
      autoMarkTaskComplete: enabled,
    }));
  }, []);

  // Extend active session duration by given minutes (safely preserves savedRemainingFocusSeconds during break!)
  const addMinutes = useCallback((mins: number) => {
    if (mins <= 0) return;
    setTimerState((prev) => {
      const extraSecs = mins * 60;
      const newTotal = prev.totalSeconds + extraSecs;
      const newRemaining = prev.remainingSeconds + extraSecs;
      const now = Date.now();
      const newTarget =
        prev.status === 'running'
          ? prev.targetEndTime
            ? prev.targetEndTime + extraSecs * 1000
            : now + newRemaining * 1000
          : prev.targetEndTime;

      if (prev.isBreakPhase) {
        return {
          ...prev,
          totalSeconds: newTotal,
          remainingSeconds: newRemaining,
          scheduledBreakSeconds: (prev.scheduledBreakSeconds || prev.totalSeconds) + extraSecs,
          targetEndTime: newTarget,
          // Strictly preserve savedRemainingFocusSeconds and accumulatedFocusSeconds unchanged!
        };
      }

      return {
        ...prev,
        totalSeconds: newTotal,
        remainingSeconds: newRemaining,
        originalFocusSeconds: (prev.originalFocusSeconds || prev.focusMinutes * 60) + extraSecs,
        targetEndTime: newTarget,
      };
    });
  }, []);

  return {
    timerState,
    soundEnabled,
    setSoundEnabled,
    start,
    pause,
    resume,
    stop,
    complete,
    startBreak,
    resumeFocus,
    skipBreakAndResumeFocus,
    setMode,
    setTask,
    setAutoMarkTaskComplete,
    addMinutes,
  };
}
