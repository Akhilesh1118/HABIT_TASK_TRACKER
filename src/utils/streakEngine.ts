import type { StreakProtectionState } from '../types';

export interface StreakComputationInput {
  todayStr: string;
  activeDates: Iterable<string>;
  streakState: Pick<
    StreakProtectionState,
    'activeFreezeDate' | 'frozenDates' | 'recoveredDates' | 'lastRecoveryAt' | 'recoveryCooldownDays'
  >;
  todayCompletedCount: number;
  nowMs?: number;
}

export interface StreakComputationResult {
  currentStreak: number;
  longestStreak: number;
  isTodayActive: boolean;
  isTodayFrozen: boolean;
  isYesterdayCovered: boolean;
  isDayBeforeYesterdayCovered: boolean;
  isInGracePeriod: boolean;
  isAtRisk: boolean;
  isInDanger: boolean;
  consecutiveMissedDays: number;
  isBrokenStreakDetected: boolean;
  brokenStreakDays: number;
  missedDateToRecover: string | null;
  recoveryCooldownRemainingDays: number;
  requiredCompletedCount: number;
  recoveryRequirementsMet: boolean;
  canRecover: boolean;
  reasonNotRecoverable?: string;
}

const DATE_KEY_PATTERN = /^\d{4}-\d{2}-\d{2}$/;

function parseUtcDateKey(dateStr: string): Date {
  const [y, m, d] = dateStr.split('-').map(Number);
  return new Date(Date.UTC(y, (m || 1) - 1, d || 1));
}

function formatUtcDateKey(date: Date): string {
  const y = date.getUTCFullYear();
  const m = String(date.getUTCMonth() + 1).padStart(2, '0');
  const d = String(date.getUTCDate()).padStart(2, '0');
  return `${y}-${m}-${d}`;
}

export function shiftDateKey(dateStr: string, deltaDays: number): string {
  const d = parseUtcDateKey(dateStr);
  d.setUTCDate(d.getUTCDate() + deltaDays);
  return formatUtcDateKey(d);
}

/**
 * Pure, deterministic streak calculation engine.
 *
 * Design guarantees:
 * 1. Uses pure UTC calendar arithmetic on YYYY-MM-DD (IST) keys so DST or host timezone
 *    differences can never shift a date by ±1 day.
 * 2. Deduplicates completions per day via Sets so multiple tasks/habits completed on the
 *    same day count as exactly 1 active day.
 * 3. Ignores invalid or future dates (> todayStr) so streaks can never be inflated.
 * 4. Consistent 1-day miss grace period: applies ONLY to yesterday (never silently bridging
 *    arbitrary older gaps and then dropping overnight when today transitions to tomorrow).
 * 5. Includes `activeFreezeDate` consistently alongside `frozenDates`.
 * 6. Fixes the Streak Recovery catch-22: detects a recoverable broken streak (when yesterday
 *    and day-before-yesterday were missed, or yesterday was missed after an active prior run
 *    ending 2–3 days ago) EVEN AFTER the user completes the required 2 tasks today!
 * 7. Never fabricates historical activity or streaks.
 */
export function computeCanonicalStreak(input: StreakComputationInput): StreakComputationResult {
  const { todayStr, streakState, todayCompletedCount } = input;
  const nowMs = input.nowMs ?? Date.now();

  const activeSet = new Set<string>();
  for (const d of input.activeDates) {
    if (typeof d === 'string' && DATE_KEY_PATTERN.test(d) && d <= todayStr) {
      activeSet.add(d);
    }
  }

  const frozenSet = new Set<string>();
  for (const d of streakState.frozenDates || []) {
    if (typeof d === 'string' && DATE_KEY_PATTERN.test(d) && d <= todayStr) {
      frozenSet.add(d);
    }
  }
  if (
    streakState.activeFreezeDate &&
    DATE_KEY_PATTERN.test(streakState.activeFreezeDate) &&
    streakState.activeFreezeDate <= todayStr
  ) {
    frozenSet.add(streakState.activeFreezeDate);
  }

  const recoveredSet = new Set<string>();
  for (const d of streakState.recoveredDates || []) {
    if (typeof d === 'string' && DATE_KEY_PATTERN.test(d) && d <= todayStr) {
      recoveredSet.add(d);
    }
  }

  const countBackwardFrom = (startDateStr: string): number => {
    let count = 0;
    let cursor = startDateStr;
    // Bound loop to 10 years max as a defensive guard
    for (let i = 0; i < 3660; i++) {
      if (activeSet.has(cursor)) {
        count += 1;
      } else if (frozenSet.has(cursor) || recoveredSet.has(cursor)) {
        // Streak freeze / recovery bridges continuity without fabricating completed days
      } else {
        break;
      }
      cursor = shiftDateKey(cursor, -1);
    }
    return count;
  };

  const yesterdayStr = shiftDateKey(todayStr, -1);
  const dayBeforeYesterdayStr = shiftDateKey(todayStr, -2);
  const threeDaysAgoStr = shiftDateKey(todayStr, -3);

  const isTodayActive = activeSet.has(todayStr);
  const isTodayFrozen = frozenSet.has(todayStr);
  const isYesterdayCovered =
    activeSet.has(yesterdayStr) || frozenSet.has(yesterdayStr) || recoveredSet.has(yesterdayStr);
  const isDayBeforeYesterdayCovered =
    activeSet.has(dayBeforeYesterdayStr) ||
    frozenSet.has(dayBeforeYesterdayStr) ||
    recoveredSet.has(dayBeforeYesterdayStr);

  let currentStreak = 0;
  let consecutiveMissedDays = 0;
  let isInGracePeriod = false;

  if (isTodayActive) {
    if (isYesterdayCovered) {
      currentStreak = 1 + countBackwardFrom(yesterdayStr);
      consecutiveMissedDays = 0;
    } else if (isDayBeforeYesterdayCovered) {
      // Yesterday was missed (1-day grace period), and completing a task today bridged it!
      // Only yesterday's single gap is bridged — older breaks remain real breaks.
      currentStreak = 1 + countBackwardFrom(dayBeforeYesterdayStr);
      consecutiveMissedDays = 0;
    } else {
      // Missed >= 2 days before today; today starts a fresh 1-day streak unless recovered
      currentStreak = 1;
      consecutiveMissedDays = 0;
    }
  } else if (isYesterdayCovered) {
    // Today is still pending (or frozen), yesterday was active/covered -> streak stays alive
    currentStreak = countBackwardFrom(yesterdayStr);
    consecutiveMissedDays = 0;
  } else if (isDayBeforeYesterdayCovered) {
    // Missed yesterday only -> 1-day grace period active!
    currentStreak = countBackwardFrom(dayBeforeYesterdayStr);
    consecutiveMissedDays = isTodayFrozen ? 0 : 1;
    isInGracePeriod = !isTodayFrozen && currentStreak > 0;
  } else {
    // Missed yesterday AND day-before-yesterday -> streak broken (0)
    currentStreak = 0;
    consecutiveMissedDays = 2;
    isInGracePeriod = false;
  }

  // Compute all-time longest streak across all historical active/recovered/frozen dates <= todayStr
  const allKnownDates = new Set<string>([...activeSet, ...recoveredSet, ...frozenSet]);
  let longestStreak = 0;
  if (allKnownDates.size > 0) {
    const sortedDates = Array.from(allKnownDates).sort();
    let tempStreak = 0;
    let prevDate: Date | null = null;

    for (const dStr of sortedDates) {
      const dObj = parseUtcDateKey(dStr);
      const isCountedDay = activeSet.has(dStr);
      if (!prevDate) {
        tempStreak = isCountedDay ? 1 : 0;
      } else {
        const diffDays = Math.round((dObj.getTime() - prevDate.getTime()) / (1000 * 60 * 60 * 24));
        if (diffDays === 1) {
          if (isCountedDay) {
            tempStreak += 1;
          }
        } else if (diffDays > 1) {
          tempStreak = isCountedDay ? 1 : 0;
        }
      }
      prevDate = dObj;
      if (tempStreak > longestStreak) {
        longestStreak = tempStreak;
      }
    }
  }
  longestStreak = Math.max(longestStreak, currentStreak);

  // Streak is at risk if yesterday was covered (streak > 0), today has 0 items, and not frozen/grace
  const isAtRisk = !isTodayActive && !isTodayFrozen && currentStreak > 0 && !isInGracePeriod;
  const isInDanger = isInGracePeriod || isAtRisk;

  // Broken streak detection (eligible for recovery when a >= 2-day streak was broken by a 2-day gap:
  // yesterday & day-before-yesterday both missed, while 3 days ago had a >= 2-day active run).
  // Importantly, this MUST remain detectable even after the user completes 2 tasks today to unlock recovery!
  let isBrokenStreakDetected = false;
  let brokenStreakDays = 0;
  let missedDateToRecover: string | null = null;

  if (!isYesterdayCovered && !isDayBeforeYesterdayCovered) {
    const priorBeforeTwoDayGap = countBackwardFrom(threeDaysAgoStr);
    if (priorBeforeTwoDayGap >= 2) {
      isBrokenStreakDetected = true;
      brokenStreakDays = priorBeforeTwoDayGap;
      missedDateToRecover = yesterdayStr;
    }
  }

  // Anti-abuse cooldown check (14 days between recoveries)
  let recoveryCooldownRemainingDays = 0;
  const cooldownDays = streakState.recoveryCooldownDays || 14;
  if (streakState.lastRecoveryAt) {
    const lastMs = new Date(streakState.lastRecoveryAt).getTime();
    if (Number.isFinite(lastMs)) {
      const daysSinceRecovery = Math.floor((nowMs - lastMs) / (1000 * 60 * 60 * 24));
      if (daysSinceRecovery < cooldownDays) {
        recoveryCooldownRemainingDays = Math.max(0, cooldownDays - daysSinceRecovery);
      }
    }
  }

  const requiredCompletedCount = 2;
  const recoveryRequirementsMet = todayCompletedCount >= requiredCompletedCount;

  let canRecover = false;
  let reasonNotRecoverable: string | undefined;

  if (!isBrokenStreakDetected) {
    canRecover = false;
    reasonNotRecoverable = 'No recently broken streak detected. Your streak is intact!';
  } else if (recoveryCooldownRemainingDays > 0) {
    canRecover = false;
    reasonNotRecoverable = `Recovery on cooldown (${recoveryCooldownRemainingDays} day${
      recoveryCooldownRemainingDays === 1 ? '' : 's'
    } remaining). Limited to once every ${cooldownDays} days to prevent abuse.`;
  } else if (!recoveryRequirementsMet) {
    canRecover = false;
    reasonNotRecoverable = `Complete at least ${requiredCompletedCount} tasks/habits today to unlock streak recovery (${todayCompletedCount}/${requiredCompletedCount} completed).`;
  } else {
    canRecover = true;
  }

  return {
    currentStreak,
    longestStreak,
    isTodayActive,
    isTodayFrozen,
    isYesterdayCovered,
    isDayBeforeYesterdayCovered,
    isInGracePeriod,
    isAtRisk,
    isInDanger,
    consecutiveMissedDays,
    isBrokenStreakDetected,
    brokenStreakDays,
    missedDateToRecover,
    recoveryCooldownRemainingDays,
    requiredCompletedCount,
    recoveryRequirementsMet,
    canRecover,
    reasonNotRecoverable,
  };
}
