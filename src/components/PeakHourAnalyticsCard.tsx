import React, { useMemo, useState } from 'react';
import {
  ResponsiveContainer,
  ComposedChart,
  Bar,
  Line,
  Cell,
  XAxis,
  YAxis,
  Tooltip,
  CartesianGrid,
} from 'recharts';
import { Clock, Play, Sparkles, Sun, Sunset, Moon, Sunrise } from 'lucide-react';
import { storageService } from '../services/storageService';
import {
  analyzePeakHours,
  formatFocusMinutesCompact,
  PeakHourRangeDays,
  TimeOfDayPeriodKey,
} from '../utils/peakHourAnalytics';

interface PeakHourAnalyticsCardProps {
  referenceDate: string;
  refreshTrigger: number;
  onStartFocusSession?: () => void;
}

const RANGE_OPTIONS: Array<{ value: PeakHourRangeDays; label: string }> = [
  { value: 7, label: '7d' },
  { value: 14, label: '14d' },
  { value: 30, label: '30d' },
];

const PERIOD_ICONS: Record<TimeOfDayPeriodKey, React.ReactNode> = {
  morning: <Sunrise className="w-3.5 h-3.5 text-amber-500 shrink-0" />,
  afternoon: <Sun className="w-3.5 h-3.5 text-orange-500 shrink-0" />,
  evening: <Sunset className="w-3.5 h-3.5 text-indigo-500 shrink-0" />,
  night: <Moon className="w-3.5 h-3.5 text-sky-500 shrink-0" />,
};

export const PeakHourAnalyticsCard: React.FC<PeakHourAnalyticsCardProps> = ({
  referenceDate,
  refreshTrigger,
  onStartFocusSession,
}) => {
  const [rangeDays, setRangeDays] = useState<PeakHourRangeDays>(14);

  const analysis = useMemo(() => {
    const focusSessions = storageService.getFocusSessions();
    const tasks = storageService.getTasks();
    const taskCompletions = storageService.getTaskCompletions();
    return analyzePeakHours({
      focusSessions,
      tasks,
      taskCompletions,
      referenceDate,
      rangeDays,
    });
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [referenceDate, rangeDays, refreshTrigger]);

  return (
    <section
      id="peak-hour-analytics-card"
      aria-label="Peak-Hour Focus and Output Analytics"
      className="bg-white dark:bg-stone-900 rounded-2xl border border-stone-200 dark:border-stone-800 p-5 sm:p-6 shadow-xs space-y-5"
    >
      {/* Header Row */}
      <div className="flex flex-col sm:flex-row sm:items-center sm:justify-between gap-3">
        <div>
          <div className="flex items-center gap-2">
            <Clock className="w-4 h-4 text-emerald-600 dark:text-emerald-400 shrink-0" />
            <h3 className="text-base font-bold text-stone-900 dark:text-stone-100 tracking-tight">
              Peak-Hour Focus &amp; Output
            </h3>
          </div>
          <p className="text-xs text-stone-500 dark:text-stone-400 mt-0.5">
            When you log your deepest focus sessions and task completions across the day (IST · Last {rangeDays} days).
          </p>
        </div>

        {/* Segmented Range Selector */}
        <div
          role="group"
          aria-label="Peak-hour time range"
          className="inline-flex items-center p-0.5 bg-stone-100 dark:bg-stone-950 border border-stone-200/80 dark:border-stone-800 rounded-xl self-start sm:self-auto shrink-0"
        >
          {RANGE_OPTIONS.map((opt) => {
            const isActive = rangeDays === opt.value;
            return (
              <button
                key={opt.value}
                id={`peak-hour-range-${opt.value}d`}
                type="button"
                onClick={() => setRangeDays(opt.value)}
                className={`px-3 py-1 rounded-lg text-xs font-semibold transition-colors cursor-pointer whitespace-nowrap shrink-0 tabular-nums ${
                  isActive
                    ? 'bg-white dark:bg-stone-800 text-stone-900 dark:text-stone-100 shadow-2xs'
                    : 'text-stone-600 dark:text-stone-400 hover:text-stone-900 dark:hover:text-stone-200'
                }`}
              >
                {opt.label}
              </button>
            );
          })}
        </div>
      </div>

      {!analysis.hasData ? (
        <div
          id="peak-hour-empty-state"
          className="rounded-xl border border-dashed border-stone-200 dark:border-stone-800 bg-stone-50/70 dark:bg-stone-950/50 px-5 py-8 text-center space-y-3"
        >
          <div className="w-10 h-10 rounded-xl bg-emerald-50 dark:bg-emerald-950/50 border border-emerald-200/70 dark:border-emerald-900/60 text-emerald-600 dark:text-emerald-400 flex items-center justify-center mx-auto">
            <Clock className="w-5 h-5" />
          </div>
          <div className="space-y-1 max-w-md mx-auto">
            <p className="text-sm font-semibold text-stone-900 dark:text-stone-100">
              No timed activity in the last {rangeDays} days
            </p>
            <p className="text-xs text-stone-500 dark:text-stone-400">
              {analysis.recommendation}
            </p>
          </div>
          {onStartFocusSession && (
            <button
              type="button"
              onClick={onStartFocusSession}
              className="inline-flex items-center gap-1.5 px-3.5 py-2 rounded-xl bg-stone-900 hover:bg-stone-800 dark:bg-stone-100 dark:hover:bg-white text-white dark:text-stone-950 text-xs font-semibold transition-colors cursor-pointer whitespace-nowrap"
            >
              <Play className="w-3.5 h-3.5" />
              <span>Start Focus Session</span>
            </button>
          )}
        </div>
      ) : (
        <>
          {/* Clean Unboxed KPI Strip */}
          <div className="grid grid-cols-2 lg:grid-cols-4 gap-4 py-3.5 border-y border-stone-100 dark:border-stone-800/80">
            <div>
              <div className="text-[11px] font-semibold uppercase tracking-wider text-stone-500 dark:text-stone-400">
                Peak Window
              </div>
              <div className="text-base sm:text-lg font-bold text-emerald-700 dark:text-emerald-400 tabular-nums mt-0.5">
                {analysis.peakWindow?.rangeLabel}
              </div>
              <div className="text-[11px] text-stone-500 dark:text-stone-400 tabular-nums">
                {formatFocusMinutesCompact(analysis.peakWindow?.focusMinutes ?? 0)} focus ·{' '}
                {analysis.peakWindow?.tasksCompleted ?? 0} tasks
              </div>
            </div>

            <div>
              <div className="text-[11px] font-semibold uppercase tracking-wider text-stone-500 dark:text-stone-400">
                Best Time of Day
              </div>
              <div className="text-base sm:text-lg font-bold text-stone-900 dark:text-stone-100 mt-0.5">
                {analysis.bestPeriod?.label}
              </div>
              <div className="text-[11px] text-stone-500 dark:text-stone-400 tabular-nums">
                {analysis.bestPeriod?.sharePercent ?? 0}% of output · {analysis.bestPeriod?.hoursLabel}
              </div>
            </div>

            <div>
              <div className="text-[11px] font-semibold uppercase tracking-wider text-stone-500 dark:text-stone-400">
                Timed Focus
              </div>
              <div className="text-base sm:text-lg font-bold text-stone-900 dark:text-stone-100 tabular-nums mt-0.5">
                {formatFocusMinutesCompact(analysis.totalFocusMinutes)}
              </div>
              <div className="text-[11px] text-stone-500 dark:text-stone-400 tabular-nums">
                {analysis.totalFocusSessions}{' '}
                {analysis.totalFocusSessions === 1 ? 'session' : 'sessions'} logged
              </div>
            </div>

            <div>
              <div className="text-[11px] font-semibold uppercase tracking-wider text-stone-500 dark:text-stone-400">
                Completed Tasks
              </div>
              <div className="text-base sm:text-lg font-bold text-stone-900 dark:text-stone-100 tabular-nums mt-0.5">
                {analysis.totalTasksCompleted}
              </div>
              <div className="text-[11px] text-stone-500 dark:text-stone-400 tabular-nums">
                Across {analysis.activeDaysCount}{' '}
                {analysis.activeDaysCount === 1 ? 'active day' : 'active days'}
              </div>
            </div>
          </div>

          {/* 2-Hour Window Distribution Chart */}
          <div className="space-y-2">
            <div className="flex flex-wrap items-center justify-between gap-2 text-[11px] text-stone-500 dark:text-stone-400">
              <span className="font-medium">2-hour activity blocks (IST)</span>
              <div className="flex items-center gap-4">
                <span className="inline-flex items-center gap-1.5">
                  <span className="w-2.5 h-2.5 rounded-xs bg-emerald-600 inline-block" />
                  <span>Peak window</span>
                </span>
                <span className="inline-flex items-center gap-1.5">
                  <span className="w-2.5 h-2.5 rounded-xs bg-stone-400 dark:bg-stone-600 inline-block" />
                  <span>Focus mins</span>
                </span>
                {analysis.totalTasksCompleted > 0 && (
                  <span className="inline-flex items-center gap-1.5">
                    <span className="w-2.5 h-0.5 bg-amber-500 inline-block" />
                    <span>Tasks done</span>
                  </span>
                )}
              </div>
            </div>

            <div className="w-full h-56">
              <ResponsiveContainer width="100%" height="100%">
                <ComposedChart
                  data={analysis.buckets}
                  margin={{ top: 8, right: 8, left: -18, bottom: 0 }}
                >
                  <CartesianGrid
                    strokeDasharray="3 3"
                    vertical={false}
                    stroke="#e7e5e4"
                    strokeOpacity={0.45}
                  />
                  <XAxis
                    dataKey="shortLabel"
                    tickLine={false}
                    axisLine={false}
                    stroke="#78716c"
                    fontSize={11}
                  />
                  <YAxis
                    yAxisId="left"
                    allowDecimals={false}
                    tickLine={false}
                    axisLine={false}
                    stroke="#78716c"
                    fontSize={11}
                    unit="m"
                  />
                  {analysis.totalTasksCompleted > 0 && (
                    <YAxis
                      yAxisId="right"
                      orientation="right"
                      allowDecimals={false}
                      tickLine={false}
                      axisLine={false}
                      stroke="#d97706"
                      fontSize={11}
                      width={26}
                    />
                  )}
                  <Tooltip
                    cursor={{ fill: 'rgba(120, 113, 108, 0.08)' }}
                    content={({ active, payload }) => {
                      if (!active || !payload || payload.length === 0) return null;
                      const bucket = payload[0].payload;
                      return (
                        <div className="bg-stone-900 text-stone-100 rounded-xl px-3 py-2.5 shadow-lg border border-stone-700 text-xs space-y-1">
                          <div className="font-bold flex items-center justify-between gap-3">
                            <span>{bucket.rangeLabel}</span>
                            {bucket.isPeak && (
                              <span className="text-emerald-400 text-[10px] font-semibold uppercase tracking-wide">
                                Peak
                              </span>
                            )}
                          </div>
                          <div className="text-emerald-300 tabular-nums">
                            Focus: {formatFocusMinutesCompact(bucket.focusMinutes)} ({bucket.focusSessions}{' '}
                            {bucket.focusSessions === 1 ? 'session' : 'sessions'})
                          </div>
                          <div className="text-amber-300 tabular-nums">
                            Tasks Completed: {bucket.tasksCompleted}
                          </div>
                        </div>
                      );
                    }}
                  />
                  <Bar
                    yAxisId="left"
                    dataKey="focusMinutes"
                    name="Focus Minutes"
                    radius={[5, 5, 0, 0]}
                    maxBarSize={32}
                  >
                    {analysis.buckets.map((bucket) => (
                      <Cell
                        key={`peak-bucket-${bucket.index}`}
                        fill={bucket.isPeak ? '#059669' : '#a8a29e'}
                      />
                    ))}
                  </Bar>
                  {analysis.totalTasksCompleted > 0 && (
                    <Line
                      yAxisId="right"
                      type="monotone"
                      dataKey="tasksCompleted"
                      name="Tasks Completed"
                      stroke="#d97706"
                      strokeWidth={2}
                      dot={{ r: 3, fill: '#d97706', strokeWidth: 0 }}
                      activeDot={{ r: 5 }}
                    />
                  )}
                </ComposedChart>
              </ResponsiveContainer>
            </div>
          </div>

          {/* 4-Period Breakdown Strip */}
          <div className="grid grid-cols-2 md:grid-cols-4 gap-3 pt-1">
            {analysis.periods.map((period) => (
              <div
                key={period.key}
                className={`rounded-xl px-3.5 py-2.5 border transition-colors ${
                  period.isBest
                    ? 'border-emerald-200 dark:border-emerald-900/70 bg-emerald-50/50 dark:bg-emerald-950/20'
                    : 'border-stone-200/80 dark:border-stone-800 bg-stone-50/60 dark:bg-stone-950/40'
                }`}
              >
                <div className="flex items-center justify-between gap-2">
                  <div className="flex items-center gap-1.5 min-w-0">
                    {PERIOD_ICONS[period.key]}
                    <span className="text-xs font-semibold text-stone-900 dark:text-stone-100 truncate">
                      {period.label}
                    </span>
                  </div>
                  <span
                    className={`text-xs font-bold tabular-nums ${
                      period.isBest
                        ? 'text-emerald-700 dark:text-emerald-400'
                        : 'text-stone-600 dark:text-stone-400'
                    }`}
                  >
                    {period.sharePercent}%
                  </span>
                </div>

                <div className="w-full h-1.5 rounded-full bg-stone-200/80 dark:bg-stone-800 overflow-hidden mt-2">
                  <div
                    className={`h-full rounded-full transition-all ${
                      period.isBest
                        ? 'bg-emerald-600 dark:bg-emerald-500'
                        : 'bg-stone-400 dark:bg-stone-600'
                    }`}
                    style={{
                      width: `${period.sharePercent > 0 ? Math.max(6, period.sharePercent) : 0}%`,
                    }}
                  />
                </div>

                <div className="flex items-center justify-between text-[11px] text-stone-500 dark:text-stone-400 tabular-nums mt-1.5">
                  <span>{formatFocusMinutesCompact(period.focusMinutes)}</span>
                  <span>
                    {period.tasksCompleted} {period.tasksCompleted === 1 ? 'task' : 'tasks'}
                  </span>
                </div>
              </div>
            ))}
          </div>

          {/* Actionable Scheduling Tip */}
          <div className="flex items-start gap-2.5 pt-3 border-t border-stone-100 dark:border-stone-800/80 text-xs text-stone-600 dark:text-stone-300">
            <Sparkles className="w-4 h-4 text-emerald-600 dark:text-emerald-400 shrink-0 mt-0.5" />
            <p className="leading-relaxed">{analysis.recommendation}</p>
          </div>
        </>
      )}
    </section>
  );
};
