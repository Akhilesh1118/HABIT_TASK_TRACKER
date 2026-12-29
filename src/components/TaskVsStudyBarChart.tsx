import React, { useState, useMemo } from 'react';
import {
  ResponsiveContainer,
  BarChart,
  Bar,
  XAxis,
  YAxis,
  Tooltip,
  Legend,
  CartesianGrid,
} from 'recharts';
import {
  Clock,
  GraduationCap,
  CheckCircle2,
  BarChart2,
  Layers,
} from 'lucide-react';
import { DailySummaryItem } from '../types';
import { storageService, parseDateKey, formatDateKey } from '../services/storageService';
import { getCurrentIST } from '../utils/timeUtils';

/**
 * Robust duration string parser into integer minutes.
 * Handles inputs like:
 * - "2 HOURS", "2 hours", "1.5h", "1h 20m", "80 min", "25 minutes", "45m"
 */
export function parseDurationToMinutes(durationStr?: string): number {
  if (!durationStr) return 0;
  const str = durationStr.trim().toLowerCase();
  if (!str) return 0;

  let totalMinutes = 0;
  let matched = false;

  // Pattern: hours like "2 hours", "2 hrs", "2h", "1.5h"
  const hourMatch = str.match(/(\d+(?:\.\d+)?)\s*(?:hours?|hrs?|h)\b/);
  // Pattern: minutes like "20 minutes", "20 mins", "20m"
  const minMatch = str.match(/(\d+(?:\.\d+)?)\s*(?:minutes?|mins?|m)\b/);

  if (hourMatch) {
    totalMinutes += parseFloat(hourMatch[1]) * 60;
    matched = true;
  }
  if (minMatch) {
    totalMinutes += parseFloat(minMatch[1]);
    matched = true;
  }

  // Fallback for bare numbers or single integer
  if (!matched) {
    const num = parseFloat(str);
    if (!isNaN(num) && num > 0) {
      if (num <= 12) {
        totalMinutes = num * 60; // likely hours
      } else {
        totalMinutes = num; // likely minutes
      }
    }
  }

  return Math.round(totalMinutes);
}

/**
 * Determines whether a daily item represents an academic/exam study session
 * rather than a routine daily task or habit.
 */
export function isStudyItem(item: DailySummaryItem): boolean {
  if (item.isStudySession) return true;
  if (item.studySubject && item.studySubject.trim().length > 0) return true;
  if (item.studyDurationMinutes && item.studyDurationMinutes > 0) return true;
  if (item.isRevisionTask) return true;

  const categoryLower = (item.category || '').toLowerCase();
  if (categoryLower.includes('cgl') || categoryLower.includes('exam') || categoryLower.includes('academic')) {
    return true;
  }

  const titleLower = (item.title || '').toLowerCase();
  if (
    titleLower.includes('lecture') ||
    titleLower.includes('study') ||
    titleLower.includes('polity') ||
    titleLower.includes('quant') ||
    titleLower.includes('reasoning') ||
    titleLower.includes('mock test') ||
    titleLower.includes('revision') ||
    titleLower.includes('syllabus') ||
    titleLower.includes('formula')
  ) {
    return true;
  }

  return false;
}

export interface DayBreakdownData {
  date: string; // YYYY-MM-DD
  dayLabel: string; // "Wed, Oct 29"
  shortDay: string; // "Wed 29"
  dayName: string; // "Wed"
  dayNumber: number; // 29
  fullDate: string;
  isToday: boolean;
  isSelected: boolean;
  // Metrics in hours (rounded to 1 decimal for charts)
  taskHours: number;
  studyHours: number;
  totalHours: number;
  // Raw minutes
  taskMinutes: number;
  studyMinutes: number;
  totalMinutes: number;
  // Item counts
  taskCount: number;
  studyCount: number;
  totalCount: number;
  // Item details for tooltips
  taskDetails: Array<{ title: string; minutes: number; category: string }>;
  studyDetails: Array<{ title: string; minutes: number; subject: string; topic?: string }>;
}

interface TaskVsStudyBarChartProps {
  selectedDate: string;
  onSelectDate?: (date: string) => void;
  refreshTrigger?: number;
  className?: string;
}

export const TaskVsStudyBarChart: React.FC<TaskVsStudyBarChartProps> = ({
  selectedDate,
  onSelectDate,
  refreshTrigger = 0,
  className = '',
}) => {
  // Chart visual display mode: Grouped (side-by-side) vs Stacked
  const [chartMode, setChartMode] = useState<'grouped' | 'stacked'>('grouped');

  // Scope: Completed hours (actual work done) vs All planned hours
  const [scopeMode, setScopeMode] = useState<'completed' | 'all'>('completed');

  // Time window: Trailing 7 Days vs Monday–Sunday Calendar Week
  const [windowMode, setWindowMode] = useState<'trailing7' | 'calendar'>('trailing7');

  const todayStr = useMemo(() => getCurrentIST().dateStr, []);

  // Compute 7-day breakdown data reactively
  const { chartData, totals } = useMemo(() => {
    const targetObj = parseDateKey(selectedDate || todayStr);
    const dateList: string[] = [];

    if (windowMode === 'trailing7') {
      // 7 days ending at selectedDate
      for (let i = 6; i >= 0; i--) {
        const d = new Date(targetObj);
        d.setDate(targetObj.getDate() - i);
        dateList.push(formatDateKey(d));
      }
    } else {
      // Monday to Sunday calendar week
      const dayOfWeek = (targetObj.getDay() + 6) % 7; // Monday = 0
      const monday = new Date(targetObj);
      monday.setDate(targetObj.getDate() - dayOfWeek);
      for (let i = 0; i < 7; i++) {
        const d = new Date(monday);
        d.setDate(monday.getDate() + i);
        dateList.push(formatDateKey(d));
      }
    }

    const shortDayNames = ['Sun', 'Mon', 'Tue', 'Wed', 'Thu', 'Fri', 'Sat'];
    const monthNames = ['Jan', 'Feb', 'Mar', 'Apr', 'May', 'Jun', 'Jul', 'Aug', 'Sep', 'Oct', 'Nov', 'Dec'];

    let sumTaskMinutes = 0;
    let sumStudyMinutes = 0;
    let sumTaskCount = 0;
    let sumStudyCount = 0;

    const days: DayBreakdownData[] = dateList.map((dStr) => {
      const dObj = parseDateKey(dStr);
      const dayName = shortDayNames[dObj.getDay()];
      const dayNumber = dObj.getDate();
      const monthName = monthNames[dObj.getMonth()];
      const shortDay = `${dayName} ${dayNumber}`;
      const dayLabel = `${dayName}, ${monthName} ${dayNumber}`;
      const fullDate = dObj.toLocaleDateString('en-US', {
        weekday: 'long',
        month: 'short',
        day: 'numeric',
        year: 'numeric',
      });

      const isToday = dStr === todayStr;
      const isSelected = dStr === selectedDate;

      const items = storageService.getDayItems(dStr);
      const focusSessions = storageService.getFocusSessionsForDate(dStr);

      const taskDetails: Array<{ title: string; minutes: number; category: string }> = [];
      const studyDetails: Array<{ title: string; minutes: number; subject: string; topic?: string }> = [];

      let dayTaskMinutes = 0;
      let dayStudyMinutes = 0;
      let dayTaskCount = 0;
      let dayStudyCount = 0;

      // Track session IDs or task IDs that already accounted for focus
      const linkedSessionTaskIds = new Set<string>();

      // Process day items (Tasks & Habits)
      items.forEach((item) => {
        const isEligible = scopeMode === 'all' || item.completed;
        if (!isEligible) return;

        const isStudy = isStudyItem(item);

        // Calculate item duration
        let itemMinutes = 0;
        if (isStudy && item.studyDurationMinutes && item.studyDurationMinutes > 0) {
          itemMinutes = item.studyDurationMinutes;
        } else if (item.duration) {
          itemMinutes = parseDurationToMinutes(item.duration);
        }

        // Check if there was an associated focus session with logged timer seconds
        const normalizedHabitId = item.isHabit ? (item.habitId || item.id.replace(/^h_item_/, '')) : undefined;
        const matchingSessions = focusSessions.filter((s) => {
          if (item.isHabit && normalizedHabitId) {
            return (
              s.habitId === normalizedHabitId ||
              (Boolean(s.isHabit) && (s.taskId === normalizedHabitId || s.taskId === item.id)) ||
              s.taskTitle === item.title
            );
          }
          return s.taskId === item.id || s.taskTitle === item.title;
        });
        const focusMins = matchingSessions.reduce((acc, s) => {
          linkedSessionTaskIds.add(s.id);
          return acc + Math.round((s.actualSecondsSpent || 0) / 60);
        }, 0);

        // Use the larger of verified timer focus or stated task duration, fallback to 30m if completed with no duration
        const finalMinutes = Math.max(itemMinutes, focusMins) || (item.completed ? 30 : 25);

        if (isStudy) {
          dayStudyMinutes += finalMinutes;
          dayStudyCount++;
          studyDetails.push({
            title: item.title,
            minutes: finalMinutes,
            subject: item.studySubject || item.category || 'Study',
            topic: item.studyTopic,
          });
        } else {
          dayTaskMinutes += finalMinutes;
          dayTaskCount++;
          taskDetails.push({
            title: item.title,
            minutes: finalMinutes,
            category: item.category || 'Task',
          });
        }
      });

      // Process any unlinked standalone focus sessions
      focusSessions.forEach((session) => {
        if (linkedSessionTaskIds.has(session.id)) return;
        const mins = Math.round((session.actualSecondsSpent || 0) / 60);
        if (mins <= 0) return;

        const cat = session.taskCategory || '';
        const titleLower = (session.taskTitle || '').toLowerCase();
        const isStudySession =
          cat === 'SSC CGL' ||
          titleLower.includes('study') ||
          titleLower.includes('lecture') ||
          titleLower.includes('polity') ||
          titleLower.includes('quant') ||
          titleLower.includes('reasoning') ||
          titleLower.includes('revision');

        if (isStudySession) {
          dayStudyMinutes += mins;
          dayStudyCount++;
          studyDetails.push({
            title: session.taskTitle,
            minutes: mins,
            subject: session.taskCategory || 'Focus Study',
          });
        } else {
          dayTaskMinutes += mins;
          dayTaskCount++;
          taskDetails.push({
            title: session.taskTitle,
            minutes: mins,
            category: session.taskCategory || 'Focus Session',
          });
        }
      });

      const taskHours = Number((dayTaskMinutes / 60).toFixed(1));
      const studyHours = Number((dayStudyMinutes / 60).toFixed(1));
      const totalHours = Number(((dayTaskMinutes + dayStudyMinutes) / 60).toFixed(1));

      sumTaskMinutes += dayTaskMinutes;
      sumStudyMinutes += dayStudyMinutes;
      sumTaskCount += dayTaskCount;
      sumStudyCount += dayStudyCount;

      return {
        date: dStr,
        dayLabel,
        shortDay,
        dayName,
        dayNumber,
        fullDate,
        isToday,
        isSelected,
        taskHours,
        studyHours,
        totalHours,
        taskMinutes: dayTaskMinutes,
        studyMinutes: dayStudyMinutes,
        totalMinutes: dayTaskMinutes + dayStudyMinutes,
        taskCount: dayTaskCount,
        studyCount: dayStudyCount,
        totalCount: dayTaskCount + dayStudyCount,
        taskDetails,
        studyDetails,
      };
    });

    const totalMinutesCombined = sumTaskMinutes + sumStudyMinutes;
    const totalHoursCombined = Number((totalMinutesCombined / 60).toFixed(1));
    const totalTaskHours = Number((sumTaskMinutes / 60).toFixed(1));
    const totalStudyHours = Number((sumStudyMinutes / 60).toFixed(1));

    const studyRatio = totalMinutesCombined > 0 ? Math.round((sumStudyMinutes / totalMinutesCombined) * 100) : 0;
    const taskRatio = totalMinutesCombined > 0 ? 100 - studyRatio : 0;

    return {
      chartData: days,
      totals: {
        totalHoursCombined,
        totalTaskHours,
        totalStudyHours,
        sumTaskMinutes,
        sumStudyMinutes,
        sumTaskCount,
        sumStudyCount,
        studyRatio,
        taskRatio,
        startDate: dateList[0],
        endDate: dateList[dateList.length - 1],
      },
    };
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [selectedDate, todayStr, windowMode, scopeMode, refreshTrigger]);

  return (
    <div
      id="task-vs-study-bar-chart-card"
      className={`bg-white dark:bg-stone-900 rounded-2xl border border-stone-200/90 dark:border-stone-800 p-5 sm:p-6 shadow-xs space-y-5 transition-colors ${className}`}
    >
      {/* Header & Controls */}
      <div className="flex flex-col lg:flex-row lg:items-start justify-between gap-4 pb-4 border-b border-stone-100 dark:border-stone-800">
        <div className="flex items-start gap-2.5">
          <div className="w-8 h-8 rounded-xl bg-indigo-50 dark:bg-indigo-950/60 border border-indigo-200/60 dark:border-indigo-900/50 text-indigo-600 dark:text-indigo-400 flex items-center justify-center shrink-0 mt-0.5">
            <BarChart2 className="w-4 h-4" aria-hidden="true" />
          </div>
          <div>
            <div className="flex items-center flex-wrap gap-2">
              <h3 className="text-base font-semibold text-stone-900 dark:text-stone-100 tracking-tight">
                Task Hours vs. Study Session Hours
              </h3>
              <span className="text-[10px] font-semibold uppercase tracking-wider px-2 py-0.5 rounded-md bg-stone-100 dark:bg-stone-800 text-stone-600 dark:text-stone-300 border border-stone-200/80 dark:border-stone-700">
                {windowMode === 'trailing7' ? 'Last 7 Days' : 'Mon–Sun'}
              </span>
            </div>
            <p className="text-xs text-stone-500 dark:text-stone-400 mt-0.5 leading-relaxed">
              Comparing hours invested in tasks &amp; habits against academic study sessions.
            </p>
          </div>
        </div>

        {/* Interactive Controls (Scope, Mode, Window) */}
        <div className="flex flex-wrap items-center gap-2 shrink-0">
          {/* Grouped vs Stacked Toggle */}
          <div
            role="group"
            aria-label="Chart layout mode"
            className="flex items-center p-1 bg-stone-100/90 dark:bg-stone-950 border border-stone-200/70 dark:border-stone-800 rounded-xl text-xs font-semibold"
          >
            <button
              type="button"
              id="chart-mode-grouped-btn"
              aria-pressed={chartMode === 'grouped'}
              onClick={() => setChartMode('grouped')}
              className={`min-h-[34px] sm:min-h-0 px-2.5 py-1 rounded-lg transition-all duration-150 ease-out active:scale-95 cursor-pointer focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-emerald-500/60 ${
                chartMode === 'grouped'
                  ? 'bg-white dark:bg-stone-800 text-stone-900 dark:text-stone-100 shadow-2xs'
                  : 'text-stone-600 dark:text-stone-400 hover:text-stone-900 dark:hover:text-stone-200'
              }`}
              title="Compare side-by-side"
            >
              Grouped
            </button>
            <button
              type="button"
              id="chart-mode-stacked-btn"
              aria-pressed={chartMode === 'stacked'}
              onClick={() => setChartMode('stacked')}
              className={`min-h-[34px] sm:min-h-0 px-2.5 py-1 rounded-lg transition-all duration-150 ease-out active:scale-95 cursor-pointer focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-emerald-500/60 ${
                chartMode === 'stacked'
                  ? 'bg-white dark:bg-stone-800 text-stone-900 dark:text-stone-100 shadow-2xs'
                  : 'text-stone-600 dark:text-stone-400 hover:text-stone-900 dark:hover:text-stone-200'
              }`}
              title="Stacked cumulative daily hours"
            >
              Stacked
            </button>
          </div>

          {/* Scope Mode: Completed (Actual) vs All Planned */}
          <div
            role="group"
            aria-label="Chart item scope"
            className="flex items-center p-1 bg-stone-100/90 dark:bg-stone-950 border border-stone-200/70 dark:border-stone-800 rounded-xl text-xs font-semibold"
          >
            <button
              type="button"
              id="chart-scope-completed-btn"
              aria-pressed={scopeMode === 'completed'}
              onClick={() => setScopeMode('completed')}
              className={`min-h-[34px] sm:min-h-0 px-2.5 py-1 rounded-lg transition-all duration-150 ease-out active:scale-95 cursor-pointer focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-emerald-500/60 ${
                scopeMode === 'completed'
                  ? 'bg-white dark:bg-stone-800 text-stone-900 dark:text-stone-100 shadow-2xs'
                  : 'text-stone-600 dark:text-stone-400 hover:text-stone-900 dark:hover:text-stone-200'
              }`}
              title="Actual completed tasks and focus sessions"
            >
              Completed
            </button>
            <button
              type="button"
              id="chart-scope-all-btn"
              aria-pressed={scopeMode === 'all'}
              onClick={() => setScopeMode('all')}
              className={`min-h-[34px] sm:min-h-0 px-2.5 py-1 rounded-lg transition-all duration-150 ease-out active:scale-95 cursor-pointer focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-emerald-500/60 ${
                scopeMode === 'all'
                  ? 'bg-white dark:bg-stone-800 text-stone-900 dark:text-stone-100 shadow-2xs'
                  : 'text-stone-600 dark:text-stone-400 hover:text-stone-900 dark:hover:text-stone-200'
              }`}
              title="All scheduled & planned items"
            >
              All Planned
            </button>
          </div>

          {/* Time Window: Trailing 7 vs Calendar Week */}
          <div
            role="group"
            aria-label="Chart week window"
            className="flex items-center p-1 bg-stone-100/90 dark:bg-stone-950 border border-stone-200/70 dark:border-stone-800 rounded-xl text-xs font-semibold"
          >
            <button
              type="button"
              id="chart-window-trailing-btn"
              aria-pressed={windowMode === 'trailing7'}
              onClick={() => setWindowMode('trailing7')}
              className={`min-h-[34px] sm:min-h-0 px-2.5 py-1 rounded-lg transition-all duration-150 ease-out active:scale-95 cursor-pointer focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-emerald-500/60 ${
                windowMode === 'trailing7'
                  ? 'bg-white dark:bg-stone-800 text-stone-900 dark:text-stone-100 shadow-2xs'
                  : 'text-stone-600 dark:text-stone-400 hover:text-stone-900 dark:hover:text-stone-200'
              }`}
              title="Trailing 7 days ending at selected date"
            >
              Trailing 7D
            </button>
            <button
              type="button"
              id="chart-window-calendar-btn"
              aria-pressed={windowMode === 'calendar'}
              onClick={() => setWindowMode('calendar')}
              className={`min-h-[34px] sm:min-h-0 px-2.5 py-1 rounded-lg transition-all duration-150 ease-out active:scale-95 cursor-pointer focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-emerald-500/60 ${
                windowMode === 'calendar'
                  ? 'bg-white dark:bg-stone-800 text-stone-900 dark:text-stone-100 shadow-2xs'
                  : 'text-stone-600 dark:text-stone-400 hover:text-stone-900 dark:hover:text-stone-200'
              }`}
              title="Monday to Sunday calendar week"
            >
              Mon–Sun
            </button>
          </div>
        </div>
      </div>

      {/* Calm Hairline KPI Strip */}
      <div className="grid grid-cols-2 lg:grid-cols-4 border-b border-stone-100 dark:border-stone-800/80 divide-y lg:divide-y-0 lg:divide-x divide-stone-100 dark:divide-stone-800/80 pb-1 lg:pb-4">
        {/* Total Study Sessions */}
        <div className="py-3 pr-4 lg:py-0 lg:pr-5 space-y-1">
          <div className="flex items-center justify-between gap-2">
            <span className="text-[11px] font-semibold uppercase tracking-wider text-stone-500 dark:text-stone-400 flex items-center gap-1.5">
              <GraduationCap className="w-3.5 h-3.5 text-indigo-600 dark:text-indigo-400 shrink-0" aria-hidden="true" />
              <span>Study Sessions</span>
            </span>
          </div>
          <div className="flex items-baseline gap-2 flex-wrap">
            <span className="text-xl sm:text-2xl font-bold font-mono tabular-nums text-stone-900 dark:text-stone-100">
              {totals.totalStudyHours}h
            </span>
            <span className="text-xs font-medium text-indigo-600 dark:text-indigo-400 tabular-nums">
              {totals.studyRatio}% · {totals.sumStudyCount} {totals.sumStudyCount === 1 ? 'item' : 'items'}
            </span>
          </div>
        </div>

        {/* Total Tasks & Habits */}
        <div className="py-3 pl-4 lg:py-0 lg:px-5 space-y-1">
          <div className="flex items-center justify-between gap-2">
            <span className="text-[11px] font-semibold uppercase tracking-wider text-stone-500 dark:text-stone-400 flex items-center gap-1.5">
              <CheckCircle2 className="w-3.5 h-3.5 text-emerald-600 dark:text-emerald-400 shrink-0" aria-hidden="true" />
              <span>Tasks &amp; Habits</span>
            </span>
          </div>
          <div className="flex items-baseline gap-2 flex-wrap">
            <span className="text-xl sm:text-2xl font-bold font-mono tabular-nums text-stone-900 dark:text-stone-100">
              {totals.totalTaskHours}h
            </span>
            <span className="text-xs font-medium text-emerald-600 dark:text-emerald-400 tabular-nums">
              {totals.taskRatio}% · {totals.sumTaskCount} {totals.sumTaskCount === 1 ? 'item' : 'items'}
            </span>
          </div>
        </div>

        {/* Total Combined Productive Hours */}
        <div className="py-3 pr-4 lg:py-0 lg:px-5 space-y-1">
          <span className="text-[11px] font-semibold uppercase tracking-wider text-stone-500 dark:text-stone-400 flex items-center gap-1.5">
            <Clock className="w-3.5 h-3.5 text-stone-500 dark:text-stone-400 shrink-0" aria-hidden="true" />
            <span>Total Work Time</span>
          </span>
          <div className="flex items-baseline gap-2 flex-wrap">
            <span className="text-xl sm:text-2xl font-bold font-mono tabular-nums text-stone-900 dark:text-stone-100">
              {totals.totalHoursCombined}h
            </span>
            <span className="text-xs text-stone-500 dark:text-stone-400 tabular-nums">
              ~{(totals.totalHoursCombined / 7).toFixed(1)}h/day
            </span>
          </div>
        </div>

        {/* Ratio Balance Indicator */}
        <div className="py-3 pl-4 lg:py-0 lg:pl-5 flex flex-col justify-between gap-2">
          <div className="flex items-center justify-between gap-2">
            <span className="text-[11px] font-semibold uppercase tracking-wider text-stone-500 dark:text-stone-400 flex items-center gap-1.5">
              <Layers className="w-3.5 h-3.5 text-stone-500 dark:text-stone-400 shrink-0" aria-hidden="true" />
              <span>Split</span>
            </span>
            <span className="text-[11px] font-semibold text-stone-700 dark:text-stone-300 font-mono tabular-nums">
              {totals.studyRatio} : {totals.taskRatio}
            </span>
          </div>
          <div className="space-y-1.5">
            <div className="w-full bg-stone-100 dark:bg-stone-800 rounded-full h-2 overflow-hidden flex">
              {totals.studyRatio > 0 && (
                <div
                  className="h-2 bg-indigo-600 dark:bg-indigo-500 transition-all duration-300"
                  style={{ width: `${totals.studyRatio}%` }}
                  title={`Study: ${totals.studyRatio}%`}
                />
              )}
              {totals.taskRatio > 0 && (
                <div
                  className="h-2 bg-emerald-600 dark:bg-emerald-500 transition-all duration-300"
                  style={{ width: `${totals.taskRatio}%` }}
                  title={`Tasks: ${totals.taskRatio}%`}
                />
              )}
            </div>
            <div className="flex items-center justify-between text-[11px] font-medium tabular-nums">
              <span className="text-indigo-600 dark:text-indigo-400">Study {totals.studyRatio}%</span>
              <span className="text-emerald-600 dark:text-emerald-400">Tasks {totals.taskRatio}%</span>
            </div>
          </div>
        </div>
      </div>

      {/* Main Recharts Bar Chart Container */}
      <div
        className="w-full h-72 sm:h-80 pt-1"
        role="img"
        aria-label={`Comparison of study session hours (${totals.totalStudyHours}h) and task hours (${totals.totalTaskHours}h) over 7 days in ${chartMode} mode.`}
      >
        <ResponsiveContainer width="100%" height="100%">
          <BarChart
            data={chartData}
            margin={{ top: 12, right: 12, left: -16, bottom: 4 }}
          >
            <CartesianGrid
              strokeDasharray="3 3"
              vertical={false}
              stroke="#a8a29e"
              strokeOpacity={0.25}
            />
            <XAxis
              dataKey="shortDay"
              tickLine={false}
              axisLine={false}
              stroke="#78716c"
              fontSize={12}
              tick={{ fill: '#78716c', fontWeight: 500 }}
            />
            <YAxis
              unit="h"
              tickLine={false}
              axisLine={false}
              stroke="#78716c"
              fontSize={11}
              allowDecimals={true}
              domain={[0, 'dataMax + 0.5']}
            />
            <Tooltip
              cursor={{ fill: 'rgba(120, 113, 108, 0.08)' }}
              content={({ active, payload }) => {
                if (active && payload && payload.length) {
                  const data: DayBreakdownData = payload[0].payload;
                  return (
                    <div className="bg-stone-900 text-stone-100 rounded-xl p-3.5 shadow-xl border border-stone-700 text-xs space-y-2 min-w-[240px] max-w-xs">
                      {/* Date Header */}
                      <div className="flex items-center justify-between pb-1.5 border-b border-stone-800">
                        <span className="font-semibold text-stone-100">{data.dayLabel}</span>
                        {data.isToday ? (
                          <span className="text-[10px] font-semibold px-1.5 py-0.5 rounded bg-emerald-900/80 text-emerald-300">
                            Today
                          </span>
                        ) : data.isSelected ? (
                          <span className="text-[10px] font-semibold px-1.5 py-0.5 rounded bg-indigo-900/80 text-indigo-300">
                            Selected
                          </span>
                        ) : null}
                      </div>

                      {/* Total Daily Hours */}
                      <div className="flex items-center justify-between font-mono tabular-nums bg-stone-800/80 px-2.5 py-1 rounded-md">
                        <span className="text-stone-300 font-sans">Total Hours:</span>
                        <span className="font-bold text-white text-sm">
                          {data.totalHours}h
                        </span>
                      </div>

                      {/* Study Sessions Row */}
                      <div className="space-y-1">
                        <div className="flex items-center justify-between">
                          <span className="flex items-center space-x-1.5 text-indigo-400 font-semibold">
                            <span className="w-2.5 h-2.5 rounded-xs bg-indigo-500 inline-block" aria-hidden="true" />
                            <span>Study Sessions ({data.studyCount})</span>
                          </span>
                          <span className="font-mono font-bold tabular-nums text-indigo-300">
                            {data.studyHours}h
                          </span>
                        </div>
                        {data.studyDetails.length > 0 && (
                          <div className="pl-4 space-y-0.5 text-[11px] text-stone-400 max-h-20 overflow-y-auto">
                            {data.studyDetails.slice(0, 3).map((s, idx) => (
                              <div key={idx} className="flex items-center justify-between gap-2">
                                <span className="truncate max-w-[140px]">{s.title}</span>
                                <span className="font-mono tabular-nums text-stone-400 shrink-0">
                                  {s.minutes}m
                                </span>
                              </div>
                            ))}
                            {data.studyDetails.length > 3 && (
                              <div className="text-[10px] text-stone-500 italic">
                                +{data.studyDetails.length - 3} more study item(s)
                              </div>
                            )}
                          </div>
                        )}
                      </div>

                      {/* General Tasks Row */}
                      <div className="space-y-1 pt-1 border-t border-stone-800/80">
                        <div className="flex items-center justify-between">
                          <span className="flex items-center space-x-1.5 text-emerald-400 font-semibold">
                            <span className="w-2.5 h-2.5 rounded-xs bg-emerald-500 inline-block" aria-hidden="true" />
                            <span>Tasks &amp; Habits ({data.taskCount})</span>
                          </span>
                          <span className="font-mono font-bold tabular-nums text-emerald-300">
                            {data.taskHours}h
                          </span>
                        </div>
                        {data.taskDetails.length > 0 && (
                          <div className="pl-4 space-y-0.5 text-[11px] text-stone-400 max-h-20 overflow-y-auto">
                            {data.taskDetails.slice(0, 3).map((t, idx) => (
                              <div key={idx} className="flex items-center justify-between gap-2">
                                <span className="truncate max-w-[140px]">{t.title}</span>
                                <span className="font-mono tabular-nums text-stone-400 shrink-0">
                                  {t.minutes}m
                                </span>
                              </div>
                            ))}
                            {data.taskDetails.length > 3 && (
                              <div className="text-[10px] text-stone-500 italic">
                                +{data.taskDetails.length - 3} more task(s)
                              </div>
                            )}
                          </div>
                        )}
                      </div>

                      {onSelectDate && (
                        <div className="pt-1 text-[10px] text-stone-500 text-center">
                          Click bar to inspect this day
                        </div>
                      )}
                    </div>
                  );
                }
                return null;
              }}
            />
            <Legend
              wrapperStyle={{ fontSize: '12px', paddingTop: '10px' }}
              iconType="circle"
            />
            {chartMode === 'grouped' ? (
              <>
                <Bar
                  dataKey="studyHours"
                  name="Study Sessions"
                  fill="#6366f1"
                  radius={[4, 4, 0, 0]}
                  maxBarSize={36}
                  cursor={onSelectDate ? 'pointer' : 'default'}
                  onClick={(entry) => onSelectDate && entry?.date && onSelectDate(entry.date)}
                />
                <Bar
                  dataKey="taskHours"
                  name="Tasks & Habits"
                  fill="#059669"
                  radius={[4, 4, 0, 0]}
                  maxBarSize={36}
                  cursor={onSelectDate ? 'pointer' : 'default'}
                  onClick={(entry) => onSelectDate && entry?.date && onSelectDate(entry.date)}
                />
              </>
            ) : (
              <>
                <Bar
                  dataKey="studyHours"
                  name="Study Sessions"
                  stackId="hours"
                  fill="#6366f1"
                  radius={[0, 0, 0, 0]}
                  maxBarSize={44}
                  cursor={onSelectDate ? 'pointer' : 'default'}
                  onClick={(entry) => onSelectDate && entry?.date && onSelectDate(entry.date)}
                />
                <Bar
                  dataKey="taskHours"
                  name="Tasks & Habits"
                  stackId="hours"
                  fill="#059669"
                  radius={[4, 4, 0, 0]}
                  maxBarSize={44}
                  cursor={onSelectDate ? 'pointer' : 'default'}
                  onClick={(entry) => onSelectDate && entry?.date && onSelectDate(entry.date)}
                />
              </>
            )}
          </BarChart>
        </ResponsiveContainer>
      </div>

      {/* Interactive 7-Day Quick Strip (Horizontally scrollable on narrow mobile screens) */}
      <div className="pt-4 border-t border-stone-100 dark:border-stone-800">
        <div className="flex flex-wrap items-center justify-between gap-1 mb-2.5">
          <span className="text-[11px] font-semibold text-stone-500 dark:text-stone-400 uppercase tracking-wider">
            7-Day Daily Breakdown
          </span>
          <span className="text-[11px] text-stone-400 dark:text-stone-500">
            Select a day to jump to its detailed plan
          </span>
        </div>

        <div
          role="group"
          aria-label="Jump to day breakdown"
          className="flex overflow-x-auto pb-1 sm:pb-0 sm:grid sm:grid-cols-7 gap-2 scrollbar-none"
        >
          {chartData.map((day) => {
            return (
              <button
                key={day.date}
                type="button"
                id={`bar-strip-day-${day.date}`}
                aria-pressed={day.isSelected}
                aria-label={`${day.dayLabel}: ${day.totalHours} hours total, ${day.studyHours} hours study, ${day.taskHours} hours tasks`}
                onClick={() => onSelectDate && onSelectDate(day.date)}
                className={`min-w-[74px] sm:min-w-0 shrink-0 p-2 rounded-xl border text-center transition-all duration-150 ease-out active:scale-95 cursor-pointer focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-emerald-500/60 ${
                  day.isSelected
                    ? 'border-emerald-500 bg-emerald-50/70 dark:bg-emerald-950/40 ring-1 ring-emerald-500/40'
                    : day.isToday
                    ? 'border-stone-300 dark:border-stone-600 bg-stone-50 dark:bg-stone-800/60'
                    : 'border-stone-200/80 dark:border-stone-800 bg-stone-50/40 dark:bg-stone-950/30 hover:bg-stone-100/80 dark:hover:bg-stone-800/70'
                }`}
                title={`${day.dayLabel}: ${day.studyHours}h study, ${day.taskHours}h tasks`}
              >
                <div className="flex items-center justify-center gap-1">
                  <span className="text-[10px] font-semibold text-stone-500 dark:text-stone-400">
                    {day.dayName}
                  </span>
                  {day.isToday && (
                    <span className="w-1.5 h-1.5 rounded-full bg-emerald-500" aria-hidden="true" />
                  )}
                </div>

                <div className="font-mono font-bold tabular-nums text-xs sm:text-sm text-stone-900 dark:text-stone-100 mt-0.5">
                  {day.totalHours > 0 ? `${day.totalHours}h` : '0h'}
                </div>

                <div className="flex items-center justify-center gap-1 text-[10px] font-mono tabular-nums mt-1.5 pt-1 border-t border-stone-200/60 dark:border-stone-700/60">
                  <span className="text-indigo-600 dark:text-indigo-400 font-semibold" title="Study Hours">
                    {day.studyHours}h
                  </span>
                  <span className="text-stone-300 dark:text-stone-600" aria-hidden="true">·</span>
                  <span className="text-emerald-600 dark:text-emerald-400 font-semibold" title="Task Hours">
                    {day.taskHours}h
                  </span>
                </div>
              </button>
            );
          })}
        </div>
      </div>
    </div>
  );
};
