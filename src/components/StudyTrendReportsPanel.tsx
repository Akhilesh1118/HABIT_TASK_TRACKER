import React, { useState } from 'react';
import {
  ResponsiveContainer,
  ComposedChart,
  BarChart,
  Bar,
  Line,
  XAxis,
  YAxis,
  Tooltip,
  CartesianGrid,
  Cell,
} from 'recharts';
import { Target, Flame, Copy, Check, TrendingUp, TrendingDown } from 'lucide-react';
import type { StudyTrendReport } from '../utils/studyTrendReports';
import { formatStudyTrendSummaryText } from '../utils/studyTrendReports';
import { formatHoursMinutes } from '../utils/todayExecution';

export interface StudyTrendReportsPanelProps {
  report: StudyTrendReport;
  onSelectDate?: (date: string) => void;
}

function DeltaReadout({ value, suffix = '', isMinutes = false }: { value: number; suffix?: string; isMinutes?: boolean }) {
  if (!Number.isFinite(value) || value === 0) {
    return <span className="text-[11px] text-stone-500 dark:text-stone-400 font-mono tabular-nums">No change</span>;
  }
  const positive = value > 0;
  const formatted = isMinutes ? formatHoursMinutes(Math.abs(value)) : `${Math.abs(value)}${suffix}`;
  return (
    <span
      className={`inline-flex items-center gap-0.5 text-[11px] font-semibold font-mono tabular-nums ${
        positive ? 'text-emerald-700 dark:text-emerald-400' : 'text-rose-700 dark:text-rose-400'
      }`}
    >
      {positive ? (
        <TrendingUp className="w-3 h-3" aria-hidden="true" />
      ) : (
        <TrendingDown className="w-3 h-3" aria-hidden="true" />
      )}
      <span>{positive ? `+${formatted}` : `-${formatted}`}</span>
    </span>
  );
}

export const StudyTrendReportsPanel: React.FC<StudyTrendReportsPanelProps> = React.memo(({
  report,
  onSelectDate,
}) => {
  const [copied, setCopied] = useState(false);

  const handleCopy = async () => {
    try {
      await navigator.clipboard.writeText(formatStudyTrendSummaryText(report));
      setCopied(true);
      setTimeout(() => setCopied(false), 2000);
    } catch {
      // Clipboard API unavailable in restricted contexts
    }
  };

  const chartData = report.days.map((d) => ({
    label: d.shortLabel,
    fullLabel: d.fullLabel,
    date: d.date,
    actualHours: d.actualHours,
    goalHours: d.goalHours,
    goalMet: d.goalMet,
    isFuture: d.isFuture,
    actualFormatted: formatHoursMinutes(d.actualMinutes),
    goalFormatted: formatHoursMinutes(d.goalMinutes),
  }));

  const subjectChartData = report.subjectShare.slice(0, 7).map((s) => ({
    subject: s.subject.length > 14 ? `${s.subject.slice(0, 12)}…` : s.subject,
    fullSubject: s.subject,
    hours: s.hours,
    percentage: s.percentage,
    formatted: s.formattedDuration,
    color: s.color,
    sessionCount: s.sessionCount,
  }));

  return (
    <section
      id={`study-trend-report-${report.period}`}
      aria-label={`${report.period === 'monthly' ? 'Monthly' : 'Weekly'} study trend report`}
      className="space-y-5"
    >
      {/* Header Row + Copy Summary */}
      <div className="bg-white dark:bg-stone-900 border border-stone-200/90 dark:border-stone-800 rounded-2xl p-5 sm:p-6 shadow-xs space-y-5 transition-colors">
        <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-3 pb-4 border-b border-stone-100 dark:border-stone-800">
          <div>
            <h2 className="text-base sm:text-lg font-semibold tracking-tight text-stone-900 dark:text-stone-100">
              {report.period === 'monthly' ? 'Monthly Study Trend Report' : 'Goal-vs-Actual & Subject Share'}
            </h2>
            <p className="text-xs text-stone-500 dark:text-stone-400 mt-0.5 tabular-nums">
              {report.label} · {report.elapsedDays} elapsed {report.elapsedDays === 1 ? 'day' : 'days'} · {report.totalSessions} focus {report.totalSessions === 1 ? 'session' : 'sessions'}
            </p>
          </div>
          <button
            type="button"
            onClick={() => void handleCopy()}
            aria-live="polite"
            className="min-h-[38px] sm:min-h-[34px] inline-flex items-center justify-center gap-1.5 px-3.5 rounded-xl text-xs font-semibold bg-stone-100 hover:bg-stone-200 dark:bg-stone-800 dark:hover:bg-stone-700 text-stone-700 dark:text-stone-200 transition-all duration-150 ease-out active:scale-95 cursor-pointer whitespace-nowrap shrink-0 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-emerald-500/60"
          >
            {copied ? (
              <>
                <Check className="w-3.5 h-3.5 text-emerald-600 dark:text-emerald-400" aria-hidden="true" />
                <span>Copied</span>
              </>
            ) : (
              <>
                <Copy className="w-3.5 h-3.5" aria-hidden="true" />
                <span>Copy Report</span>
              </>
            )}
          </button>
        </div>

        {/* Clean 4-Metric Strip with Hairline Separators */}
        <div className="grid grid-cols-2 lg:grid-cols-4 divide-y lg:divide-y-0 lg:divide-x divide-stone-100 dark:divide-stone-800/80">
          <div className="space-y-1 py-2 pr-4 lg:py-0 lg:pr-5">
            <span className="text-[11px] font-semibold uppercase tracking-wider text-stone-500 dark:text-stone-400">Total Focus</span>
            <div className="text-xl sm:text-2xl font-bold font-mono tabular-nums text-stone-900 dark:text-stone-100">
              {formatHoursMinutes(report.totalActualMinutes)}
            </div>
            <div className="flex items-center gap-2 flex-wrap">
              <DeltaReadout value={report.deltas.actualMinutes} isMinutes />
              <span className="text-[11px] text-stone-500 dark:text-stone-400 tabular-nums">
                vs prev {report.period === 'monthly' ? 'mo' : 'wk'}
              </span>
            </div>
          </div>

          <div className="space-y-1 py-2 pl-4 lg:py-0 lg:px-5">
            <span className="text-[11px] font-semibold uppercase tracking-wider text-stone-500 dark:text-stone-400 inline-flex items-center gap-1">
              <Target className="w-3.5 h-3.5 text-emerald-600 dark:text-emerald-400" aria-hidden="true" />
              Goal Hit Rate
            </span>
            <div className="text-xl sm:text-2xl font-bold font-mono tabular-nums text-stone-900 dark:text-stone-100">
              {report.goalHitRate}%
            </div>
            <div className="flex items-center gap-2 flex-wrap">
              <span className="text-[11px] text-stone-500 dark:text-stone-400 font-mono tabular-nums">
                {report.goalDaysHit}/{report.elapsedDays} days
              </span>
              <DeltaReadout value={report.deltas.goalHitRate} suffix="%" />
            </div>
          </div>

          <div className="space-y-1 py-2 pr-4 lg:py-0 lg:px-5">
            <span className="text-[11px] font-semibold uppercase tracking-wider text-stone-500 dark:text-stone-400 inline-flex items-center gap-1">
              <Flame className="w-3.5 h-3.5 text-amber-600 dark:text-amber-400" aria-hidden="true" />
              Goal Streak
            </span>
            <div className="text-xl sm:text-2xl font-bold font-mono tabular-nums text-stone-900 dark:text-stone-100">
              {report.currentGoalStreak}d
            </div>
            <span className="text-[11px] text-stone-500 dark:text-stone-400 font-mono tabular-nums block">
              Best in period: {report.bestGoalStreak}d
            </span>
          </div>

          <div className="space-y-1 py-2 pl-4 lg:py-0 lg:pl-5">
            <span className="text-[11px] font-semibold uppercase tracking-wider text-stone-500 dark:text-stone-400">Task Completion</span>
            <div className="text-xl sm:text-2xl font-bold font-mono tabular-nums text-stone-900 dark:text-stone-100">
              {report.completionRate}%
            </div>
            <div className="flex items-center gap-2 flex-wrap">
              <span className="text-[11px] text-stone-500 dark:text-stone-400 font-mono tabular-nums">
                {report.tasksCompleted}/{report.tasksTotal}
              </span>
              <DeltaReadout value={report.deltas.completionRate} suffix="%" />
            </div>
          </div>
        </div>
      </div>

      {/* Charts Grid: Goal vs Actual Hours + Subject Share */}
      <div className="grid grid-cols-1 lg:grid-cols-12 gap-5">
        {/* Goal vs Actual Study Hours */}
        <div className="lg:col-span-7 bg-white dark:bg-stone-900 border border-stone-200/90 dark:border-stone-800 rounded-2xl p-5 sm:p-6 shadow-xs space-y-3.5 transition-colors">
          <div className="flex items-start justify-between gap-2 flex-wrap">
            <div>
              <h3 className="text-sm font-semibold text-stone-900 dark:text-stone-100">
                Goal vs Actual Study Hours
              </h3>
              <p className="text-xs text-stone-500 dark:text-stone-400 mt-0.5">
                Daily logged hours compared against each day&apos;s target.
              </p>
            </div>
            <span className="text-xs font-mono tabular-nums text-stone-600 dark:text-stone-400 shrink-0">
              Avg {formatHoursMinutes(report.avgDailyMinutes)}/d
            </span>
          </div>

          <div className="flex flex-wrap items-center gap-x-4 gap-y-1 text-[11px] text-stone-500 dark:text-stone-400">
            <span className="inline-flex items-center gap-1.5">
              <span className="w-2.5 h-2.5 rounded-xs bg-emerald-600 inline-block" aria-hidden="true" />
              <span>Goal met</span>
            </span>
            <span className="inline-flex items-center gap-1.5">
              <span className="w-2.5 h-2.5 rounded-xs bg-sky-600 inline-block" aria-hidden="true" />
              <span>Below goal</span>
            </span>
            <span className="inline-flex items-center gap-1.5">
              <span className="w-3 h-0 border-t-2 border-dashed border-amber-600 inline-block" aria-hidden="true" />
              <span>Daily target</span>
            </span>
          </div>

          <div
            className="w-full h-60 sm:h-64"
            role="img"
            aria-label={`Goal vs actual study hours for ${report.label}. Total focus ${formatHoursMinutes(report.totalActualMinutes)}, goal hit rate ${report.goalHitRate}%.`}
          >
            <ResponsiveContainer width="100%" height="100%">
              <ComposedChart data={chartData} margin={{ top: 8, right: 8, left: -18, bottom: 0 }}>
                <CartesianGrid strokeDasharray="3 3" vertical={false} stroke="#a8a29e" strokeOpacity={0.25} />
                <XAxis
                  dataKey="label"
                  tickLine={false}
                  axisLine={false}
                  fontSize={11}
                  stroke="#78716c"
                  interval={report.period === 'monthly' ? 2 : 0}
                />
                <YAxis
                  tickLine={false}
                  axisLine={false}
                  fontSize={11}
                  stroke="#78716c"
                  unit="h"
                />
                <Tooltip
                  cursor={{ fill: 'rgba(120, 113, 108, 0.08)' }}
                  content={({ active, payload }) => {
                    if (!active || !payload?.length) return null;
                    const d = payload[0].payload;
                    return (
                      <div className="bg-stone-900 text-white rounded-xl p-3 shadow-lg text-xs space-y-1 border border-stone-700 font-mono tabular-nums">
                        <div className="font-sans font-semibold text-stone-100">{d.fullLabel}</div>
                        <div className="text-emerald-400">Actual: {d.actualFormatted}</div>
                        <div className="text-stone-300">Goal: {d.goalFormatted}</div>
                        <div className={d.goalMet ? 'text-emerald-300 font-sans' : 'text-amber-300 font-sans'}>
                          {d.isFuture ? 'Upcoming' : d.goalMet ? 'Goal reached' : 'Below goal'}
                        </div>
                      </div>
                    );
                  }}
                />
                <Bar
                  dataKey="actualHours"
                  name="Actual (h)"
                  radius={[4, 4, 0, 0]}
                  cursor={onSelectDate ? 'pointer' : undefined}
                  onClick={(entry: any) => {
                    if (onSelectDate && entry?.date && !entry?.isFuture) {
                      onSelectDate(entry.date);
                    }
                  }}
                >
                  {chartData.map((entry, idx) => (
                    <Cell
                      key={`bar-${entry.date}-${idx}`}
                      fill={entry.isFuture ? '#a8a29e' : entry.goalMet ? '#059669' : '#0284c7'}
                      fillOpacity={entry.isFuture ? 0.25 : 0.9}
                    />
                  ))}
                </Bar>
                <Line
                  type="stepAfter"
                  dataKey="goalHours"
                  name="Goal (h)"
                  stroke="#d97706"
                  strokeWidth={2}
                  strokeDasharray="4 4"
                  dot={false}
                />
              </ComposedChart>
            </ResponsiveContainer>
          </div>

          {/* Weekly Rollup inside Monthly Report for quick scanning on mobile */}
          {report.period === 'monthly' && report.weekBuckets.length > 0 && (
            <div className="pt-4 border-t border-stone-100 dark:border-stone-800 grid grid-cols-2 sm:grid-cols-5 gap-3">
              {report.weekBuckets.map((wk) => (
                <div key={wk.label} className="text-xs font-mono tabular-nums space-y-0.5">
                  <div className="font-sans font-semibold text-stone-500 dark:text-stone-400">{wk.label}</div>
                  <div className="font-bold text-stone-900 dark:text-stone-100">{wk.actualHours}h</div>
                  <div className="text-[11px] text-stone-500 dark:text-stone-400">
                    {wk.goalDaysHit}/{wk.elapsedDays} hit
                  </div>
                </div>
              ))}
            </div>
          )}
        </div>

        {/* Subject Share Chart & Breakdown */}
        <div className="lg:col-span-5 bg-white dark:bg-stone-900 border border-stone-200/90 dark:border-stone-800 rounded-2xl p-5 sm:p-6 shadow-xs space-y-3.5 transition-colors">
          <div>
            <h3 className="text-sm font-semibold text-stone-900 dark:text-stone-100">
              Subject Share
            </h3>
            <p className="text-xs text-stone-500 dark:text-stone-400 mt-0.5">
              Share of total logged focus time across subjects and categories.
            </p>
          </div>

          {subjectChartData.length === 0 ? (
            <div className="py-12 rounded-xl border border-dashed border-stone-200 dark:border-stone-800 bg-stone-50/50 dark:bg-stone-950/30 text-center text-xs text-stone-500 dark:text-stone-400">
              No focus sessions logged in this {report.period === 'monthly' ? 'month' : 'week'} yet.
            </div>
          ) : (
            <>
              <div
                className="w-full h-44"
                role="img"
                aria-label={`Subject focus time breakdown for ${report.label}. Top subject: ${subjectChartData[0]?.fullSubject ?? 'none'}.`}
              >
                <ResponsiveContainer width="100%" height="100%">
                  <BarChart
                    data={subjectChartData}
                    layout="vertical"
                    margin={{ top: 2, right: 16, left: 4, bottom: 2 }}
                  >
                    <CartesianGrid strokeDasharray="3 3" horizontal={false} stroke="#a8a29e" strokeOpacity={0.25} />
                    <XAxis type="number" fontSize={11} stroke="#78716c" unit="h" tickLine={false} axisLine={false} />
                    <YAxis
                      type="category"
                      dataKey="subject"
                      width={92}
                      fontSize={11}
                      stroke="#78716c"
                      tickLine={false}
                      axisLine={false}
                    />
                    <Tooltip
                      content={({ active, payload }) => {
                        if (!active || !payload?.length) return null;
                        const s = payload[0].payload;
                        return (
                          <div className="bg-stone-900 text-white rounded-xl p-2.5 shadow-lg text-xs border border-stone-700 font-mono tabular-nums space-y-0.5">
                            <div className="font-sans font-bold text-stone-100">{s.fullSubject}</div>
                            <div className="text-emerald-400">{s.formatted} ({s.percentage}%)</div>
                            <div className="text-stone-400 font-sans">{s.sessionCount} sessions</div>
                          </div>
                        );
                      }}
                    />
                    <Bar dataKey="hours" radius={[0, 4, 4, 0]}>
                      {subjectChartData.map((entry, idx) => (
                        <Cell key={`subj-${entry.fullSubject}-${idx}`} fill={entry.color} />
                      ))}
                    </Bar>
                  </BarChart>
                </ResponsiveContainer>
              </div>

              <ul className="divide-y divide-stone-100 dark:divide-stone-800 border-t border-stone-100 dark:border-stone-800">
                {report.subjectShare.slice(0, 6).map((s) => (
                  <li key={s.subject} className="py-2 flex items-center justify-between gap-2 text-xs">
                    <span className="inline-flex items-center gap-2 min-w-0">
                      <span
                        className="w-2.5 h-2.5 rounded-sm shrink-0"
                        style={{ backgroundColor: s.color }}
                        aria-hidden="true"
                      />
                      <span className="font-medium text-stone-800 dark:text-stone-200 truncate">
                        {s.subject}
                      </span>
                    </span>
                    <span className="font-mono tabular-nums text-stone-600 dark:text-stone-400 shrink-0">
                      {s.formattedDuration} · <strong className="text-stone-900 dark:text-stone-100">{s.percentage}%</strong>
                    </span>
                  </li>
                ))}
              </ul>
            </>
          )}
        </div>
      </div>
    </section>
  );
});

StudyTrendReportsPanel.displayName = 'StudyTrendReportsPanel';
