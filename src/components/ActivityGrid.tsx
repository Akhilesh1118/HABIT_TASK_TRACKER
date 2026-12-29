import React, { useMemo, useState } from 'react';
import {
  ChevronLeft,
  ChevronRight,
  Calendar as CalendarIcon,
  Flame,
  Snowflake,
  RotateCcw,
} from 'lucide-react';
import { DayActivity } from '../types';
import { WEEKDAY_NAMES } from '../utils/calendarUtils';

export interface ActivityGridProps {
  monthName: string;
  year: number;
  days: DayActivity[];
  selectedDate: string;
  todayDate: string;
  onSelectDate: (date: string) => void;
  onPrevMonth: () => void;
  onNextMonth: () => void;
  onCurrentMonth: () => void;
  isLoading?: boolean;
}

type LegendFilter = 'all' | 'high' | 'medium' | 'low' | 'empty' | 'streak' | 'frozen' | 'recovered';

/**
 * Content Skeleton for ActivityGrid (Calendar).
 * Replicates exact calendar geometry with valid Tailwind v4 stone palette tokens.
 */
export const ActivityGridSkeleton: React.FC = () => {
  return (
    <div
      id="activity-grid-skeleton"
      aria-label="Loading activity calendar"
      aria-busy="true"
      className="bg-white dark:bg-stone-900 rounded-2xl border border-stone-200/80 dark:border-stone-800 shadow-2xs p-4 sm:p-6 transition-colors animate-skeleton-shimmer"
    >
      <div className="flex items-center justify-between mb-4 sm:mb-5">
        <div className="flex items-center gap-2.5">
          <div className="w-4 h-4 rounded bg-stone-200/80 dark:bg-stone-800 shrink-0" />
          <div className="h-5 w-32 sm:w-40 rounded-md bg-stone-200/80 dark:bg-stone-800" />
        </div>

        <div className="flex items-center gap-1.5 shrink-0">
          <div className="w-8 h-8 rounded-lg bg-stone-200/70 dark:bg-stone-800/80" />
          <div className="h-8 w-14 rounded-lg bg-stone-200/70 dark:bg-stone-800/80" />
          <div className="w-8 h-8 rounded-lg bg-stone-200/70 dark:bg-stone-800/80" />
        </div>
      </div>

      <div className="grid grid-cols-7 gap-1 sm:gap-2 mb-2">
        {WEEKDAY_NAMES.map((w) => (
          <div
            key={w}
            className="text-center text-[10px] sm:text-[11px] font-semibold uppercase tracking-wider text-stone-300 dark:text-stone-600 py-0.5 truncate select-none"
          >
            {w}
          </div>
        ))}
      </div>

      <div className="grid grid-cols-7 gap-1 sm:gap-2">
        {Array.from({ length: 35 }).map((_, idx) => (
          <div
            key={`skel-cell-${idx}`}
            className="h-12 sm:h-16 lg:h-18 p-1.5 sm:p-2 rounded-xl border border-stone-100 dark:border-stone-800/80 bg-stone-50/80 dark:bg-stone-800/35 flex flex-col justify-between select-none"
          >
            <div className="flex items-center justify-between">
              <div className="h-3 w-3.5 rounded bg-stone-200/70 dark:bg-stone-700/70" />
              {idx === 14 && (
                <div className="w-1.5 h-1.5 rounded-full bg-stone-200/80 dark:bg-stone-700" />
              )}
            </div>
            <div className="flex items-center justify-end">
              <div className="h-2 w-4 sm:w-6 rounded bg-stone-200/50 dark:bg-stone-800" />
            </div>
          </div>
        ))}
      </div>

      <div className="mt-4 pt-3.5 border-t border-stone-100 dark:border-stone-800 flex flex-wrap items-center justify-between gap-2 text-xs">
        <div className="h-3 w-16 rounded bg-stone-200/80 dark:bg-stone-800" />
        <div className="flex flex-wrap items-center gap-2 sm:gap-3">
          {Array.from({ length: 5 }).map((_, i) => (
            <div key={`skel-legend-${i}`} className="flex items-center gap-1.5">
              <div className="w-2.5 h-2.5 rounded bg-stone-200/70 dark:bg-stone-800" />
              <div className="h-2.5 w-7 rounded bg-stone-200/60 dark:bg-stone-800/60" />
            </div>
          ))}
        </div>
      </div>
    </div>
  );
};

export const ActivityGrid: React.FC<ActivityGridProps> = React.memo(({
  monthName,
  year,
  days,
  selectedDate,
  todayDate,
  onSelectDate,
  onPrevMonth,
  onNextMonth,
  onCurrentMonth,
  isLoading = false,
}) => {
  const [legendFilter, setLegendFilter] = useState<LegendFilter>('all');

  const monthSummary = useMemo(() => {
    let activeDays = 0;
    let totalCompleted = 0;
    let totalScheduled = 0;

    for (const d of days) {
      if (!d.isCurrentMonth || d.date > todayDate) continue;
      if (d.completedItems > 0) activeDays += 1;
      totalCompleted += d.completedItems;
      totalScheduled += d.totalItems;
    }

    const rate = totalScheduled > 0 ? Math.round((totalCompleted / totalScheduled) * 100) : 0;
    return { activeDays, totalCompleted, totalScheduled, rate };
  }, [days, todayDate]);

  if (isLoading) {
    return <ActivityGridSkeleton />;
  }

  const hasRecoveredDays = days.some((d) =>
    Boolean(d.isRecovered && d.date <= todayDate && d.completedItems === 0)
  );

  const toggleLegendFilter = (key: LegendFilter) => {
    setLegendFilter((prev) => (prev === key ? 'all' : key));
  };

  const matchesLegendFilter = (day: DayActivity): boolean => {
    if (legendFilter === 'all') return true;
    const isFuture = Boolean(day.isFuture || day.date > todayDate);
    const isInStreak = Boolean(!isFuture && day.isInCurrentStreak);
    const isFrozen = Boolean(!isFuture && day.isFrozen);
    const isRecovered = Boolean(!isFuture && day.isRecovered && day.completedItems === 0 && !isFrozen);

    if (legendFilter === 'streak') return isInStreak;
    if (legendFilter === 'frozen') return isFrozen;
    if (legendFilter === 'recovered') return isRecovered;
    return day.level === legendFilter;
  };

  const getCellClasses = (day: DayActivity) => {
    const isSel = day.date === selectedDate;
    const isFuture = Boolean(day.isFuture || day.date > todayDate);
    const isInStreak = Boolean(!isFuture && day.isInCurrentStreak);
    const isFrozenOnly = Boolean(!isFuture && day.isFrozen && day.completedItems === 0);
    const isRecoveredOnly = Boolean(!isFuture && day.isRecovered && day.completedItems === 0 && !day.isFrozen);
    const dimmedByLegend = legendFilter !== 'all' && !matchesLegendFilter(day);

    let base =
      'relative flex flex-col items-center justify-between rounded-xl transition-all cursor-pointer select-none text-xs focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-emerald-500 ';

    if (isSel) {
      base +=
        'ring-2 ring-emerald-500 dark:ring-emerald-400 ring-offset-2 ring-offset-white dark:ring-offset-stone-900 z-10 shadow-sm ';
    } else if (isInStreak) {
      base +=
        'ring-2 ring-orange-400/85 dark:ring-orange-400/80 hover:ring-orange-500 dark:hover:ring-orange-300 z-[1] ';
    } else {
      base += 'hover:ring-1 hover:ring-stone-400/80 dark:hover:ring-stone-600 ';
    }

    if (dimmedByLegend) {
      base += 'opacity-20 ';
    } else if (!day.isCurrentMonth) {
      base += 'opacity-35 hover:opacity-75 ';
    } else if (isFuture && day.level === 'none') {
      base += 'opacity-75 ';
    }

    if (isFrozenOnly) {
      base +=
        'bg-sky-50 dark:bg-sky-950/45 text-sky-800 dark:text-sky-200 border border-sky-300 dark:border-sky-700';
      return base;
    }

    if (isRecoveredOnly) {
      base +=
        'bg-teal-50/70 dark:bg-teal-950/35 text-teal-800 dark:text-teal-200 border border-dashed border-teal-400/80 dark:border-teal-600/80';
      return base;
    }

    switch (day.level) {
      case 'high':
        base += 'bg-emerald-600 dark:bg-emerald-500 text-white font-semibold shadow-2xs';
        break;
      case 'medium':
        base += 'bg-emerald-400 dark:bg-emerald-600 text-emerald-950 dark:text-emerald-50 font-medium';
        break;
      case 'low':
        base +=
          'bg-emerald-100/90 dark:bg-emerald-950/60 text-emerald-900 dark:text-emerald-300 border border-emerald-300/80 dark:border-emerald-800/70';
        break;
      case 'empty':
        base +=
          'bg-stone-100 dark:bg-stone-800/75 text-stone-700 dark:text-stone-300 border border-dashed border-stone-300 dark:border-stone-700';
        break;
      case 'none':
      default:
        base +=
          'bg-stone-50 dark:bg-stone-800/35 text-stone-600 dark:text-stone-400 border border-stone-200/70 dark:border-stone-800 hover:bg-stone-100/80 dark:hover:bg-stone-800/70';
        break;
    }

    return base;
  };

  return (
    <div className="bg-white dark:bg-stone-900 rounded-2xl border border-stone-200/80 dark:border-stone-800 shadow-2xs p-3.5 min-[380px]:p-4 sm:p-6 transition-colors">
      {/* Month Navigation Header + Quiet Summary */}
      <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-2.5 mb-4 sm:mb-5">
        <div className="min-w-0">
          <div className="flex items-center gap-2 min-w-0">
            <CalendarIcon className="w-4 h-4 text-emerald-600 dark:text-emerald-400 shrink-0" aria-hidden="true" />
            <h2 className="text-sm sm:text-base font-bold text-stone-900 dark:text-stone-100 tracking-tight truncate">
              {monthName} {year}
            </h2>
          </div>
          {monthSummary.totalScheduled > 0 && (
            <p className="text-[11px] sm:text-xs text-stone-500 dark:text-stone-400 mt-1 tabular-nums">
              {monthSummary.activeDays} active {monthSummary.activeDays === 1 ? 'day' : 'days'}
              <span aria-hidden="true" className="mx-1.5">·</span>
              {monthSummary.totalCompleted}/{monthSummary.totalScheduled} done
              <span aria-hidden="true" className="mx-1.5">·</span>
              {monthSummary.rate}% rate
            </p>
          )}
        </div>

        <div className="flex items-center gap-1 shrink-0 self-end sm:self-auto">
          <button
            id="prev-month-btn"
            type="button"
            onClick={onPrevMonth}
            aria-label="Previous Month"
            className="min-w-[36px] min-h-[36px] flex items-center justify-center p-1.5 rounded-lg text-stone-600 dark:text-stone-300 hover:text-stone-900 dark:hover:text-white hover:bg-stone-100 dark:hover:bg-stone-800 transition-colors cursor-pointer focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-emerald-500"
          >
            <ChevronLeft className="w-4 h-4" aria-hidden="true" />
          </button>
          <button
            id="today-month-btn"
            type="button"
            onClick={onCurrentMonth}
            className="min-h-[36px] text-xs font-semibold px-3 py-1 rounded-lg text-stone-700 dark:text-stone-300 hover:bg-stone-100 dark:hover:bg-stone-800 border border-stone-200/80 dark:border-stone-800 transition-colors cursor-pointer whitespace-nowrap focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-emerald-500"
          >
            Today
          </button>
          <button
            id="next-month-btn"
            type="button"
            onClick={onNextMonth}
            aria-label="Next Month"
            className="min-w-[36px] min-h-[36px] flex items-center justify-center p-1.5 rounded-lg text-stone-600 dark:text-stone-300 hover:text-stone-900 dark:hover:text-white hover:bg-stone-100 dark:hover:bg-stone-800 transition-colors cursor-pointer focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-emerald-500"
          >
            <ChevronRight className="w-4 h-4" aria-hidden="true" />
          </button>
        </div>
      </div>

      {/* Weekday Column Headers */}
      <div className="grid grid-cols-7 gap-1 sm:gap-2 mb-1.5 sm:mb-2">
        {WEEKDAY_NAMES.map((w) => (
          <div
            key={w}
            className="text-center text-[10px] sm:text-[11px] font-semibold uppercase tracking-wider text-stone-400 dark:text-stone-500 py-0.5 truncate select-none"
          >
            {w}
          </div>
        ))}
      </div>

      {/* Calendar Cells */}
      <div className="grid grid-cols-7 gap-1 sm:gap-2">
        {days.map((day) => {
          const isTod = day.date === todayDate;
          const isFuture = Boolean(day.isFuture || day.date > todayDate);
          const isInStreak = Boolean(!isFuture && day.isInCurrentStreak);
          const isFrozen = Boolean(!isFuture && day.isFrozen);
          const isRecovered = Boolean(!isFuture && day.isRecovered && day.completedItems === 0 && !isFrozen);

          const statusTags: string[] = [];
          if (isInStreak) statusTags.push('Current streak');
          if (isFrozen) statusTags.push('Streak frozen');
          if (isRecovered) statusTags.push('Recovered bridge');
          if (isFuture) statusTags.push('Future');

          const baseTooltip =
            day.totalItems > 0
              ? `${day.date}: ${day.completedItems}/${day.totalItems} tasks completed (${day.percentage}%)`
              : `${day.date}: No tasks scheduled`;
          const tooltipText = statusTags.length > 0 ? `${baseTooltip} · ${statusTags.join(', ')}` : baseTooltip;

          const isSel = day.date === selectedDate;
          return (
            <button
              key={day.date}
              id={`cell-${day.date}`}
              type="button"
              onClick={() => onSelectDate(day.date)}
              title={tooltipText}
              aria-label={tooltipText}
              aria-pressed={isSel}
              aria-current={isTod ? 'date' : undefined}
              data-in-streak={isInStreak ? 'true' : undefined}
              data-frozen={isFrozen ? 'true' : undefined}
              data-recovered={isRecovered ? 'true' : undefined}
              data-future={isFuture ? 'true' : undefined}
              className={`${getCellClasses(
                day
              )} min-h-[46px] sm:h-16 lg:h-18 p-1.5 sm:p-2 rounded-lg min-[380px]:rounded-xl`}
            >
              <div className="w-full flex items-center justify-between gap-0.5">
                <span
                  className={`text-[10px] min-[380px]:text-[11px] sm:text-xs leading-none font-mono tabular-nums ${
                    isTod ? 'font-bold underline decoration-orange-500 decoration-2 underline-offset-2' : 'font-medium'
                  }`}
                >
                  {day.dayOfMonth}
                </span>

                <span className="flex items-center gap-0.5 shrink-0">
                  {isInStreak && (
                    <Flame
                      className={`w-2.5 h-2.5 sm:w-3 sm:h-3 shrink-0 ${
                        day.level === 'high'
                          ? 'text-orange-200 fill-orange-300'
                          : 'text-orange-500 fill-orange-500'
                      }`}
                      aria-hidden="true"
                    />
                  )}
                  {isFrozen && (
                    <Snowflake
                      className={`w-2.5 h-2.5 sm:w-3 sm:h-3 shrink-0 ${
                        day.level === 'high' ? 'text-sky-100' : 'text-sky-600 dark:text-sky-400'
                      }`}
                      aria-hidden="true"
                    />
                  )}
                  {isRecovered && (
                    <RotateCcw
                      className="w-2.5 h-2.5 sm:w-3 sm:h-3 text-teal-600 dark:text-teal-400 shrink-0"
                      aria-hidden="true"
                    />
                  )}
                  {isTod && !isInStreak && !isFrozen && (
                    <span
                      className="w-1.5 h-1.5 rounded-full bg-orange-500 ring-1 ring-white dark:ring-stone-900 shrink-0"
                      title="Today"
                    />
                  )}
                </span>
              </div>

              <div className="w-full flex items-center justify-end text-[9px] sm:text-[10px] font-mono mt-auto">
                {day.totalItems > 0 ? (
                  <span className="leading-none opacity-90 tabular-nums">
                    {day.completedItems}/{day.totalItems}
                  </span>
                ) : (
                  <span className="text-stone-300 dark:text-stone-600 leading-none">·</span>
                )}
              </div>
            </button>
          );
        })}
      </div>

      {/* Interactive Filterable Legend */}
      <div className="mt-4 pt-3.5 border-t border-stone-100 dark:border-stone-800 flex flex-col sm:flex-row sm:items-center justify-between gap-2 text-xs text-stone-500 dark:text-stone-400">
        <div className="flex items-center gap-2">
          <span className="font-medium text-stone-600 dark:text-stone-400 text-[11px]">
            Highlight:
          </span>
          {legendFilter !== 'all' && (
            <button
              type="button"
              onClick={() => setLegendFilter('all')}
              className="text-[11px] font-medium text-emerald-700 dark:text-emerald-400 hover:underline cursor-pointer"
            >
              Reset
            </button>
          )}
        </div>
        <div
          className="flex flex-wrap items-center gap-1.5 sm:gap-2"
          role="group"
          aria-label="Highlight calendar cells by activity level"
        >
          <span className="inline-flex items-center gap-1 px-1.5 py-0.5 text-[10px]">
            <span className="w-2.5 h-2.5 rounded bg-stone-50 dark:bg-stone-800/60 border border-stone-200 dark:border-stone-700 shrink-0" />
            <span>None</span>
          </span>
          <button
            type="button"
            aria-pressed={legendFilter === 'empty'}
            onClick={() => toggleLegendFilter('empty')}
            className={`inline-flex items-center gap-1 px-1.5 py-0.5 rounded-md text-[10px] transition-colors cursor-pointer ${
              legendFilter === 'empty'
                ? 'bg-stone-200/80 dark:bg-stone-700 text-stone-900 dark:text-stone-100 font-semibold'
                : 'hover:bg-stone-100 dark:hover:bg-stone-800'
            }`}
          >
            <span className="w-2.5 h-2.5 rounded bg-stone-100 dark:bg-stone-800 border border-dashed border-stone-300 dark:border-stone-600 shrink-0" />
            <span>0%</span>
          </button>
          <button
            type="button"
            aria-pressed={legendFilter === 'low'}
            onClick={() => toggleLegendFilter('low')}
            className={`inline-flex items-center gap-1 px-1.5 py-0.5 rounded-md text-[10px] transition-colors cursor-pointer ${
              legendFilter === 'low'
                ? 'bg-stone-200/80 dark:bg-stone-700 text-stone-900 dark:text-stone-100 font-semibold'
                : 'hover:bg-stone-100 dark:hover:bg-stone-800'
            }`}
          >
            <span className="w-2.5 h-2.5 rounded bg-emerald-100 dark:bg-emerald-950 border border-emerald-300 dark:border-emerald-800 shrink-0" />
            <span>1–49%</span>
          </button>
          <button
            type="button"
            aria-pressed={legendFilter === 'medium'}
            onClick={() => toggleLegendFilter('medium')}
            className={`inline-flex items-center gap-1 px-1.5 py-0.5 rounded-md text-[10px] transition-colors cursor-pointer ${
              legendFilter === 'medium'
                ? 'bg-stone-200/80 dark:bg-stone-700 text-stone-900 dark:text-stone-100 font-semibold'
                : 'hover:bg-stone-100 dark:hover:bg-stone-800'
            }`}
          >
            <span className="w-2.5 h-2.5 rounded bg-emerald-400 dark:bg-emerald-600 shrink-0" />
            <span>50–99%</span>
          </button>
          <button
            type="button"
            aria-pressed={legendFilter === 'high'}
            onClick={() => toggleLegendFilter('high')}
            className={`inline-flex items-center gap-1 px-1.5 py-0.5 rounded-md text-[10px] transition-colors cursor-pointer ${
              legendFilter === 'high'
                ? 'bg-stone-200/80 dark:bg-stone-700 text-stone-900 dark:text-stone-100 font-semibold'
                : 'hover:bg-stone-100 dark:hover:bg-stone-800'
            }`}
          >
            <span className="w-2.5 h-2.5 rounded bg-emerald-600 dark:bg-emerald-500 shrink-0" />
            <span>100%</span>
          </button>
          <button
            type="button"
            aria-pressed={legendFilter === 'streak'}
            onClick={() => toggleLegendFilter('streak')}
            className={`inline-flex items-center gap-1 px-1.5 py-0.5 rounded-md text-[10px] transition-colors cursor-pointer ${
              legendFilter === 'streak'
                ? 'bg-orange-100 dark:bg-orange-950/60 text-orange-900 dark:text-orange-200 font-semibold'
                : 'hover:bg-stone-100 dark:hover:bg-stone-800'
            }`}
          >
            <span className="w-2.5 h-2.5 rounded bg-emerald-500/20 ring-1 ring-orange-400 flex items-center justify-center shrink-0">
              <Flame className="w-2 h-2 text-orange-500 fill-orange-500" aria-hidden="true" />
            </span>
            <span>Streak</span>
          </button>
          <button
            type="button"
            aria-pressed={legendFilter === 'frozen'}
            onClick={() => toggleLegendFilter('frozen')}
            className={`inline-flex items-center gap-1 px-1.5 py-0.5 rounded-md text-[10px] transition-colors cursor-pointer ${
              legendFilter === 'frozen'
                ? 'bg-sky-100 dark:bg-sky-950/60 text-sky-900 dark:text-sky-200 font-semibold'
                : 'hover:bg-stone-100 dark:hover:bg-stone-800'
            }`}
          >
            <span className="w-2.5 h-2.5 rounded bg-sky-50 dark:bg-sky-950/60 border border-sky-300 dark:border-sky-700 flex items-center justify-center shrink-0">
              <Snowflake className="w-2 h-2 text-sky-600 dark:text-sky-400" aria-hidden="true" />
            </span>
            <span>Frozen</span>
          </button>
          {hasRecoveredDays && (
            <button
              type="button"
              aria-pressed={legendFilter === 'recovered'}
              onClick={() => toggleLegendFilter('recovered')}
              className={`inline-flex items-center gap-1 px-1.5 py-0.5 rounded-md text-[10px] transition-colors cursor-pointer ${
                legendFilter === 'recovered'
                  ? 'bg-teal-100 dark:bg-teal-950/60 text-teal-900 dark:text-teal-200 font-semibold'
                  : 'hover:bg-stone-100 dark:hover:bg-stone-800'
              }`}
            >
              <span className="w-2.5 h-2.5 rounded bg-teal-50 dark:bg-teal-950/40 border border-dashed border-teal-400 flex items-center justify-center shrink-0">
                <RotateCcw className="w-2 h-2 text-teal-600 dark:text-teal-400" aria-hidden="true" />
              </span>
              <span>Recovered</span>
            </button>
          )}
        </div>
      </div>
    </div>
  );
});

ActivityGrid.displayName = 'ActivityGrid';
