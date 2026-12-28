import type { DailySummaryItem, FocusSession } from '../types';
import { formatHoursMinutes } from './todayExecution';

export interface StudyTrendDayPoint {
  date: string;
  dayNumber: number;
  shortLabel: string;
  fullLabel: string;
  actualMinutes: number;
  goalMinutes: number;
  actualHours: number;
  goalHours: number;
  goalMet: boolean;
  isFuture: boolean;
  isToday: boolean;
  tasksCompleted: number;
  tasksTotal: number;
  sessionCount: number;
}

export interface StudyTrendWeekBucket {
  label: string;
  startDate: string;
  endDate: string;
  actualHours: number;
  goalHours: number;
  goalDaysHit: number;
  elapsedDays: number;
}

export interface SubjectShareItem {
  subject: string;
  minutes: number;
  hours: number;
  formattedDuration: string;
  percentage: number;
  sessionCount: number;
  color: string;
}

export interface StudyTrendReport {
  period: 'weekly' | 'monthly';
  label: string;
  rangeStart: string;
  rangeEnd: string;
  days: StudyTrendDayPoint[];
  weekBuckets: StudyTrendWeekBucket[];
  subjectShare: SubjectShareItem[];
  totalActualMinutes: number;
  totalGoalMinutes: number;
  avgDailyMinutes: number;
  elapsedDays: number;
  activeDays: number;
  goalDaysHit: number;
  goalHitRate: number;
  currentGoalStreak: number;
  bestGoalStreak: number;
  tasksCompleted: number;
  tasksTotal: number;
  completionRate: number;
  totalSessions: number;
  deltas: {
    actualMinutes: number;
    goalHitRate: number;
    completionRate: number;
    activeDays: number;
  };
}

export interface StudyTrendDataSource {
  getDayItems: (date: string) => DailySummaryItem[];
  getFocusSessionsForDate: (date: string) => FocusSession[];
  getTotalFocusSecondsForDate: (date: string) => number;
  getDailyStudyTargetHours: (date: string) => number;
}

const SUBJECT_PALETTE = [
  '#059669', // emerald-600
  '#0284c7', // sky-600
  '#d97706', // amber-600
  '#4f46e5', // indigo-600
  '#e11d48', // rose-600
  '#0d9488', // teal-600
  '#7c3aed', // violet-600
  '#57534e', // stone-600
];

function parseYMD(dateKey: string): Date {
  const [y, m, d] = dateKey.split('-').map(Number);
  return new Date(y, (m || 1) - 1, d || 1);
}

function formatYMD(date: Date): string {
  const y = date.getFullYear();
  const m = String(date.getMonth() + 1).padStart(2, '0');
  const d = String(date.getDate()).padStart(2, '0');
  return `${y}-${m}-${d}`;
}

function getDateRange(period: 'weekly' | 'monthly', referenceDate: string): {
  dates: string[];
  prevDates: string[];
  label: string;
} {
  const ref = parseYMD(referenceDate);

  if (period === 'weekly') {
    const dayOfWeek = ref.getDay(); // 0=Sun..6=Sat
    const mondayOffset = dayOfWeek === 0 ? -6 : 1 - dayOfWeek;
    const start = new Date(ref);
    start.setDate(ref.getDate() + mondayOffset);
    const dates: string[] = [];
    for (let i = 0; i < 7; i++) {
      const d = new Date(start);
      d.setDate(start.getDate() + i);
      dates.push(formatYMD(d));
    }
    const prevDates: string[] = [];
    for (let i = 7; i >= 1; i--) {
      const d = new Date(start);
      d.setDate(start.getDate() - i);
      prevDates.push(formatYMD(d));
    }
    const end = parseYMD(dates[6]);
    const label = `${start.toLocaleDateString('en-US', { month: 'short', day: 'numeric' })} – ${end.toLocaleDateString('en-US', { month: 'short', day: 'numeric', year: 'numeric' })}`;
    return { dates, prevDates, label };
  }

  // Monthly calendar view
  const year = ref.getFullYear();
  const month = ref.getMonth();
  const daysInMonth = new Date(year, month + 1, 0).getDate();
  const dates: string[] = [];
  for (let day = 1; day <= daysInMonth; day++) {
    dates.push(formatYMD(new Date(year, month, day)));
  }

  const prevMonthDate = new Date(year, month - 1, 1);
  const prevYear = prevMonthDate.getFullYear();
  const prevMonth = prevMonthDate.getMonth();
  const daysInPrev = new Date(prevYear, prevMonth + 1, 0).getDate();
  const prevDates: string[] = [];
  for (let day = 1; day <= daysInPrev; day++) {
    prevDates.push(formatYMD(new Date(prevYear, prevMonth, day)));
  }

  const label = ref.toLocaleDateString('en-US', { month: 'long', year: 'numeric' });
  return { dates, prevDates, label };
}

function summarizePeriodTotals(
  dates: string[],
  todayDate: string,
  source: StudyTrendDataSource
) {
  let totalActualMinutes = 0;
  let activeDays = 0;
  let goalDaysHit = 0;
  let elapsedDays = 0;
  let tasksCompleted = 0;
  let tasksTotal = 0;

  for (const date of dates) {
    if (date > todayDate) continue;
    elapsedDays++;
    const actualMins = Math.round(Math.max(0, source.getTotalFocusSecondsForDate(date)) / 60);
    const goalMins = Math.round(Math.max(1, source.getDailyStudyTargetHours(date)) * 60);
    totalActualMinutes += actualMins;
    if (actualMins > 0) activeDays++;
    if (actualMins >= goalMins) goalDaysHit++;

    const items = source.getDayItems(date) || [];
    tasksTotal += items.length;
    tasksCompleted += items.filter((i) => i.completed).length;
  }

  const goalHitRate = elapsedDays > 0 ? Math.round((goalDaysHit / elapsedDays) * 100) : 0;
  const completionRate = tasksTotal > 0 ? Math.round((tasksCompleted / tasksTotal) * 100) : 0;
  return {
    totalActualMinutes,
    activeDays,
    goalDaysHit,
    elapsedDays,
    goalHitRate,
    tasksCompleted,
    tasksTotal,
    completionRate,
  };
}

/**
 * Builds a complete Weekly or Monthly study trend report with goal-vs-actual
 * daily tracking, goal-hit streak metrics, subject share distribution, and
 * prior-period comparison deltas.
 */
export function buildStudyTrendReport(params: {
  period: 'weekly' | 'monthly';
  referenceDate: string;
  todayDate: string;
  source: StudyTrendDataSource;
}): StudyTrendReport {
  const { period, referenceDate, todayDate, source } = params;
  const { dates, prevDates, label } = getDateRange(period, referenceDate);

  const days: StudyTrendDayPoint[] = [];
  const subjectMap = new Map<string, { minutes: number; sessionCount: number }>();

  let totalActualMinutes = 0;
  let totalGoalMinutes = 0;
  let elapsedDays = 0;
  let activeDays = 0;
  let goalDaysHit = 0;
  let tasksCompleted = 0;
  let tasksTotal = 0;
  let totalSessions = 0;
  let runningBestStreak = 0;
  let bestGoalStreak = 0;

  for (const date of dates) {
    const parsed = parseYMD(date);
    const isFuture = date > todayDate;
    const isToday = date === todayDate;
    const dayNumber = parsed.getDate();
    const shortLabel =
      period === 'weekly'
        ? parsed.toLocaleDateString('en-US', { weekday: 'short' })
        : String(dayNumber);
    const fullLabel = parsed.toLocaleDateString('en-US', {
      weekday: 'short',
      month: 'short',
      day: 'numeric',
    });

    const goalHours = Math.max(1, source.getDailyStudyTargetHours(date));
    const goalMinutes = Math.round(goalHours * 60);
    const rawSeconds = isFuture ? 0 : Math.max(0, source.getTotalFocusSecondsForDate(date));
    const actualMinutes = Math.round(rawSeconds / 60);
    const sessions = isFuture ? [] : source.getFocusSessionsForDate(date) || [];
    const items = source.getDayItems(date) || [];
    const dayCompleted = items.filter((i) => i.completed).length;
    const goalMet = !isFuture && actualMinutes >= goalMinutes;

    if (!isFuture) {
      elapsedDays++;
      totalActualMinutes += actualMinutes;
      totalGoalMinutes += goalMinutes;
      if (actualMinutes > 0) activeDays++;
      if (goalMet) {
        goalDaysHit++;
        runningBestStreak++;
        if (runningBestStreak > bestGoalStreak) bestGoalStreak = runningBestStreak;
      } else {
        runningBestStreak = 0;
      }
      tasksTotal += items.length;
      tasksCompleted += dayCompleted;
      totalSessions += sessions.length;

      for (const s of sessions) {
        const secs = Number.isFinite(s.actualSecondsSpent) ? s.actualSecondsSpent : 0;
        if (secs <= 0) continue;
        const subject = (s.syllabusSubject || s.taskCategory || 'General Study').trim() || 'General Study';
        const prev = subjectMap.get(subject) || { minutes: 0, sessionCount: 0 };
        subjectMap.set(subject, {
          minutes: prev.minutes + secs / 60,
          sessionCount: prev.sessionCount + 1,
        });
      }
    }

    days.push({
      date,
      dayNumber,
      shortLabel,
      fullLabel,
      actualMinutes,
      goalMinutes,
      actualHours: Math.round((actualMinutes / 60) * 10) / 10,
      goalHours: Math.round(goalHours * 10) / 10,
      goalMet,
      isFuture,
      isToday,
      tasksCompleted: dayCompleted,
      tasksTotal: items.length,
      sessionCount: sessions.length,
    });
  }

  // Trailing consecutive goal-hit streak inside elapsed period days
  let currentGoalStreak = 0;
  for (let i = days.length - 1; i >= 0; i--) {
    const d = days[i];
    if (d.isFuture) continue;
    if (d.goalMet) {
      currentGoalStreak++;
    } else if (d.isToday && currentGoalStreak === 0) {
      // Allow today still in progress to not instantly zero out yesterday's live streak
      continue;
    } else {
      break;
    }
  }

  // Weekly rollups for Monthly view readability
  const weekBuckets: StudyTrendWeekBucket[] = [];
  if (period === 'monthly') {
    for (let idx = 0; idx < days.length; idx += 7) {
      const slice = days.slice(idx, idx + 7);
      const elapsedSlice = slice.filter((d) => !d.isFuture);
      const sumActual = slice.reduce((acc, d) => acc + d.actualMinutes, 0);
      const sumGoal = elapsedSlice.reduce((acc, d) => acc + d.goalMinutes, 0);
      weekBuckets.push({
        label: `Wk ${Math.floor(idx / 7) + 1}`,
        startDate: slice[0].date,
        endDate: slice[slice.length - 1].date,
        actualHours: Math.round((sumActual / 60) * 10) / 10,
        goalHours: Math.round((sumGoal / 60) * 10) / 10,
        goalDaysHit: elapsedSlice.filter((d) => d.goalMet).length,
        elapsedDays: elapsedSlice.length,
      });
    }
  }

  // Subject share distribution ranked descending
  const totalSubjectMins =
    Array.from(subjectMap.values()).reduce((sum, item) => sum + item.minutes, 0) || 0;
  const subjectShare: SubjectShareItem[] = Array.from(subjectMap.entries())
    .map(([subject, data]) => {
      const mins = Math.round(data.minutes);
      return {
        subject,
        minutes: mins,
        hours: Math.round((data.minutes / 60) * 10) / 10,
        formattedDuration: formatHoursMinutes(mins),
        percentage: totalSubjectMins > 0 ? Math.round((data.minutes / totalSubjectMins) * 100) : 0,
        sessionCount: data.sessionCount,
        color: '#059669',
      };
    })
    .sort((a, b) => b.minutes - a.minutes)
    .map((item, idx) => ({
      ...item,
      color: SUBJECT_PALETTE[idx % SUBJECT_PALETTE.length],
    }));

  const prevTotals = summarizePeriodTotals(prevDates, todayDate, source);
  const goalHitRate = elapsedDays > 0 ? Math.round((goalDaysHit / elapsedDays) * 100) : 0;
  const completionRate = tasksTotal > 0 ? Math.round((tasksCompleted / tasksTotal) * 100) : 0;
  const avgDailyMinutes = elapsedDays > 0 ? Math.round(totalActualMinutes / elapsedDays) : 0;

  return {
    period,
    label,
    rangeStart: dates[0],
    rangeEnd: dates[dates.length - 1],
    days,
    weekBuckets,
    subjectShare,
    totalActualMinutes,
    totalGoalMinutes,
    avgDailyMinutes,
    elapsedDays,
    activeDays,
    goalDaysHit,
    goalHitRate,
    currentGoalStreak,
    bestGoalStreak,
    tasksCompleted,
    tasksTotal,
    completionRate,
    totalSessions,
    deltas: {
      actualMinutes: totalActualMinutes - prevTotals.totalActualMinutes,
      goalHitRate: goalHitRate - prevTotals.goalHitRate,
      completionRate: completionRate - prevTotals.completionRate,
      activeDays: activeDays - prevTotals.activeDays,
    },
  };
}

/**
 * Formats a clean plain-text report for quick clipboard sharing.
 */
export function formatStudyTrendSummaryText(report: StudyTrendReport): string {
  const heading = report.period === 'monthly' ? 'MONTHLY STUDY REPORT' : 'WEEKLY STUDY REPORT';
  const topSubjects = report.subjectShare
    .slice(0, 5)
    .map((s) => `- ${s.subject}: ${s.formattedDuration} (${s.percentage}%)`)
    .join('\n');

  return [
    `${heading} (${report.label})`,
    `Total Focus: ${formatHoursMinutes(report.totalActualMinutes)} (avg ${formatHoursMinutes(report.avgDailyMinutes)}/day)`,
    `Goal Hit Rate: ${report.goalDaysHit}/${report.elapsedDays} days (${report.goalHitRate}%)`,
    `Goal Streak: ${report.currentGoalStreak}d current · ${report.bestGoalStreak}d best`,
    `Tasks Completed: ${report.tasksCompleted}/${report.tasksTotal} (${report.completionRate}%)`,
    topSubjects ? `\nSubject Share:\n${topSubjects}` : '',
  ]
    .filter(Boolean)
    .join('\n');
}
