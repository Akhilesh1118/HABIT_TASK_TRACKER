import { FocusSession, Task, TaskCompletion } from '../types';
import { getCurrentIST } from './timeUtils';

function shiftDateKey(dateKey: string, deltaDays: number): string {
  const [y, m, d] = dateKey.split('-').map(Number);
  const dt = new Date(Date.UTC(y, (m || 1) - 1, d || 1));
  dt.setUTCDate(dt.getUTCDate() + deltaDays);
  const yyyy = dt.getUTCFullYear();
  const mm = String(dt.getUTCMonth() + 1).padStart(2, '0');
  const dd = String(dt.getUTCDate()).padStart(2, '0');
  return `${yyyy}-${mm}-${dd}`;
}

export type PeakHourRangeDays = 7 | 14 | 30;
export type TimeOfDayPeriodKey = 'morning' | 'afternoon' | 'evening' | 'night';

export interface PeakHourBucket {
  index: number; // 0..11 (2-hour blocks)
  startHour: number; // 0, 2, 4, ..., 22
  endHour: number; // 2, 4, 6, ..., 24
  shortLabel: string; // e.g., "6a"
  rangeLabel: string; // e.g., "6 AM – 8 AM"
  focusMinutes: number;
  focusSessions: number;
  tasksCompleted: number;
  activityScore: number;
  isPeak: boolean;
}

export interface TimeOfDayPeriodSummary {
  key: TimeOfDayPeriodKey;
  label: string;
  hoursLabel: string;
  focusMinutes: number;
  tasksCompleted: number;
  sharePercent: number;
  isBest: boolean;
}

export interface PeakHourAnalysis {
  rangeDays: PeakHourRangeDays;
  startDate: string;
  endDate: string;
  buckets: PeakHourBucket[];
  periods: TimeOfDayPeriodSummary[];
  peakWindow: PeakHourBucket | null;
  bestPeriod: TimeOfDayPeriodSummary | null;
  totalFocusMinutes: number;
  totalFocusSessions: number;
  totalTasksCompleted: number;
  activeDaysCount: number;
  hasData: boolean;
  recommendation: string;
}

export interface AnalyzePeakHoursInput {
  focusSessions: FocusSession[];
  tasks: Task[];
  taskCompletions: TaskCompletion[];
  referenceDate?: string;
  rangeDays?: PeakHourRangeDays;
}

const IST_PARTS_FORMATTER = new Intl.DateTimeFormat('en-GB', {
  timeZone: 'Asia/Kolkata',
  year: 'numeric',
  month: '2-digit',
  day: '2-digit',
  hour: '2-digit',
  hourCycle: 'h23',
});

export function formatHourShort(hour24: number): string {
  const normalized = ((hour24 % 24) + 24) % 24;
  if (normalized === 0) return '12a';
  if (normalized < 12) return `${normalized}a`;
  if (normalized === 12) return '12p';
  return `${normalized - 12}p`;
}

export function formatHourLong(hour24: number): string {
  const normalized = ((hour24 % 24) + 24) % 24;
  if (normalized === 0) return '12 AM';
  if (normalized < 12) return `${normalized} AM`;
  if (normalized === 12) return '12 PM';
  return `${normalized - 12} PM`;
}

export function extractISTDateAndHour(
  isoTimestamp?: string | null
): { dateStr: string; hour: number } | null {
  if (!isoTimestamp || typeof isoTimestamp !== 'string') return null;
  const parsed = new Date(isoTimestamp);
  if (Number.isNaN(parsed.getTime())) return null;

  const parts = IST_PARTS_FORMATTER.formatToParts(parsed);
  let year = '';
  let month = '';
  let day = '';
  let hourStr = '';

  for (const part of parts) {
    if (part.type === 'year') year = part.value;
    else if (part.type === 'month') month = part.value;
    else if (part.type === 'day') day = part.value;
    else if (part.type === 'hour') hourStr = part.value;
  }

  if (!year || !month || !day || !hourStr) return null;
  const parsedHour = Number.parseInt(hourStr, 10);
  if (Number.isNaN(parsedHour)) return null;

  return {
    dateStr: `${year}-${month}-${day}`,
    hour: ((parsedHour % 24) + 24) % 24,
  };
}

export function getPeriodKeyForHour(hour24: number): TimeOfDayPeriodKey {
  const h = ((hour24 % 24) + 24) % 24;
  if (h >= 5 && h < 12) return 'morning';
  if (h >= 12 && h < 17) return 'afternoon';
  if (h >= 17 && h < 21) return 'evening';
  return 'night';
}

export function formatFocusMinutesCompact(minutes: number): string {
  if (minutes <= 0) return '0m';
  const rounded = Math.round(minutes);
  if (rounded < 60) return `${rounded}m`;
  const hrs = Math.floor(rounded / 60);
  const rem = rounded % 60;
  return rem === 0 ? `${hrs}h` : `${hrs}h ${rem}m`;
}

const PERIOD_METADATA: Array<{
  key: TimeOfDayPeriodKey;
  label: string;
  hoursLabel: string;
}> = [
  { key: 'morning', label: 'Morning', hoursLabel: '5 AM – 12 PM' },
  { key: 'afternoon', label: 'Afternoon', hoursLabel: '12 PM – 5 PM' },
  { key: 'evening', label: 'Evening', hoursLabel: '5 PM – 9 PM' },
  { key: 'night', label: 'Night', hoursLabel: '9 PM – 5 AM' },
];

export function analyzePeakHours(input: AnalyzePeakHoursInput): PeakHourAnalysis {
  const rangeDays: PeakHourRangeDays = input.rangeDays ?? 14;
  const endDate = input.referenceDate || getCurrentIST().dateStr;
  const startDate = shiftDateKey(endDate, -(rangeDays - 1));

  const bucketFocusSeconds = new Array<number>(12).fill(0);
  const bucketFocusSessions = new Array<number>(12).fill(0);
  const bucketTasksCompleted = new Array<number>(12).fill(0);

  const periodStats: Record<
    TimeOfDayPeriodKey,
    { focusSeconds: number; tasksCompleted: number }
  > = {
    morning: { focusSeconds: 0, tasksCompleted: 0 },
    afternoon: { focusSeconds: 0, tasksCompleted: 0 },
    evening: { focusSeconds: 0, tasksCompleted: 0 },
    night: { focusSeconds: 0, tasksCompleted: 0 },
  };

  const activeDays = new Set<string>();
  let totalFocusSeconds = 0;
  let totalFocusSessions = 0;
  let totalTasksCompleted = 0;

  // 1. Ingest Focus Sessions
  for (const session of input.focusSessions || []) {
    if (!session || typeof session.actualSecondsSpent !== 'number' || session.actualSecondsSpent <= 0) {
      continue;
    }

    const ist = extractISTDateAndHour(session.startedAt || session.completedAt);
    if (!ist) continue;

    const effectiveDate = ist.dateStr;
    if (effectiveDate < startDate || effectiveDate > endDate) continue;

    const bucketIndex = Math.floor(ist.hour / 2);
    const periodKey = getPeriodKeyForHour(ist.hour);

    bucketFocusSeconds[bucketIndex] += session.actualSecondsSpent;
    bucketFocusSessions[bucketIndex] += 1;
    periodStats[periodKey].focusSeconds += session.actualSecondsSpent;

    totalFocusSeconds += session.actualSecondsSpent;
    totalFocusSessions += 1;
    activeDays.add(effectiveDate);
  }

  // 2. Ingest Task Completions (deduplicated across TaskCompletion[] and Task[])
  const seenCompletionKeys = new Set<string>();

  for (const completion of input.taskCompletions || []) {
    if (!completion || !completion.completed || !completion.completedAt) continue;
    const ist = extractISTDateAndHour(completion.completedAt);
    if (!ist) continue;

    const effectiveDate = ist.dateStr;
    if (effectiveDate < startDate || effectiveDate > endDate) continue;

    const dedupeKey = `${completion.taskId}::${completion.date || effectiveDate}`;
    if (seenCompletionKeys.has(dedupeKey)) continue;
    seenCompletionKeys.add(dedupeKey);

    const bucketIndex = Math.floor(ist.hour / 2);
    const periodKey = getPeriodKeyForHour(ist.hour);

    bucketTasksCompleted[bucketIndex] += 1;
    periodStats[periodKey].tasksCompleted += 1;
    totalTasksCompleted += 1;
    activeDays.add(effectiveDate);
  }

  for (const task of input.tasks || []) {
    if (!task || !task.completed || !task.completedAt) continue;
    const ist = extractISTDateAndHour(task.completedAt);
    if (!ist) continue;

    const effectiveDate = ist.dateStr;
    if (effectiveDate < startDate || effectiveDate > endDate) continue;

    const taskDateKey = task.scheduledDate || task.date || effectiveDate;
    const dedupeKey = `${task.id}::${taskDateKey}`;
    const altDedupeKey = `${task.id}::${effectiveDate}`;
    if (seenCompletionKeys.has(dedupeKey) || seenCompletionKeys.has(altDedupeKey)) {
      continue;
    }
    seenCompletionKeys.add(dedupeKey);

    const bucketIndex = Math.floor(ist.hour / 2);
    const periodKey = getPeriodKeyForHour(ist.hour);

    bucketTasksCompleted[bucketIndex] += 1;
    periodStats[periodKey].tasksCompleted += 1;
    totalTasksCompleted += 1;
    activeDays.add(effectiveDate);
  }

  // 3. Build 12 two-hour buckets and identify peak window
  let peakIndex = -1;
  let peakScore = 0;
  let peakSeconds = 0;
  let peakTasks = 0;

  const rawBuckets: PeakHourBucket[] = Array.from({ length: 12 }, (_, index) => {
    const startHour = index * 2;
    const endHour = startHour + 2;
    const focusSeconds = bucketFocusSeconds[index];
    const focusMinutes = Math.round(focusSeconds / 60);
    const tasksCompleted = bucketTasksCompleted[index];
    // Weight 1 completed task as ~15 min of productive output for ranking when combined with focus minutes
    const activityScore = focusSeconds / 60 + tasksCompleted * 15;

    if (
      activityScore > peakScore ||
      (activityScore > 0 &&
        activityScore === peakScore &&
        (focusSeconds > peakSeconds ||
          (focusSeconds === peakSeconds && tasksCompleted > peakTasks)))
    ) {
      peakIndex = index;
      peakScore = activityScore;
      peakSeconds = focusSeconds;
      peakTasks = tasksCompleted;
    }

    return {
      index,
      startHour,
      endHour,
      shortLabel: formatHourShort(startHour),
      rangeLabel: `${formatHourLong(startHour)} – ${formatHourLong(endHour)}`,
      focusMinutes,
      focusSessions: bucketFocusSessions[index],
      tasksCompleted,
      activityScore: Number(activityScore.toFixed(1)),
      isPeak: false,
    };
  });

  if (peakIndex >= 0) {
    rawBuckets[peakIndex].isPeak = true;
  }

  // 4. Build 4 time-of-day periods
  const rawPeriodScores = PERIOD_METADATA.map((meta) => {
    const stat = periodStats[meta.key];
    return {
      meta,
      focusSeconds: stat.focusSeconds,
      focusMinutes: Math.round(stat.focusSeconds / 60),
      tasksCompleted: stat.tasksCompleted,
      score: stat.focusSeconds / 60 + stat.tasksCompleted * 15,
    };
  });

  const totalPeriodScore = rawPeriodScores.reduce((sum, item) => sum + item.score, 0);

  let bestPeriodKey: TimeOfDayPeriodKey | null = null;
  let bestPeriodScore = 0;
  for (const item of rawPeriodScores) {
    if (item.score > bestPeriodScore) {
      bestPeriodScore = item.score;
      bestPeriodKey = item.meta.key;
    }
  }

  const periods: TimeOfDayPeriodSummary[] = rawPeriodScores.map((item) => ({
    key: item.meta.key,
    label: item.meta.label,
    hoursLabel: item.meta.hoursLabel,
    focusMinutes: item.focusMinutes,
    tasksCompleted: item.tasksCompleted,
    sharePercent:
      totalPeriodScore > 0 ? Math.round((item.score / totalPeriodScore) * 100) : 0,
    isBest: bestPeriodKey !== null && item.meta.key === bestPeriodKey,
  }));

  const peakWindow = peakIndex >= 0 ? rawBuckets[peakIndex] : null;
  const bestPeriod = periods.find((p) => p.isBest) ?? null;
  const totalFocusMinutes = Math.round(totalFocusSeconds / 60);
  const hasData = totalFocusSessions > 0 || totalTasksCompleted > 0;

  let recommendation: string;
  if (!hasData || !peakWindow || !bestPeriod) {
    recommendation =
      'Complete a Focus session or check off tasks to reveal your highest-energy study window.';
  } else if (totalFocusMinutes > 0) {
    recommendation = `Your deepest output peaks between ${peakWindow.rangeLabel} (${bestPeriod.label}, ${bestPeriod.sharePercent}% of output). Protect this block for your toughest syllabus chapters or timed mock tests.`;
  } else {
    recommendation = `Most completed tasks land between ${peakWindow.rangeLabel} (${bestPeriod.label}). Run a timed Focus session in this slot to track deep study minutes alongside completions.`;
  }

  return {
    rangeDays,
    startDate,
    endDate,
    buckets: rawBuckets,
    periods,
    peakWindow,
    bestPeriod,
    totalFocusMinutes,
    totalFocusSessions,
    totalTasksCompleted,
    activeDaysCount: activeDays.size,
    hasData,
    recommendation,
  };
}
