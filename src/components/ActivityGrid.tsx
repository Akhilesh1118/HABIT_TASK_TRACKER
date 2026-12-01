import React from 'react';
import { ChevronLeft, ChevronRight, Calendar as CalendarIcon } from 'lucide-react';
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

/**
 * Premium Content Skeleton for ActivityGrid (Calendar).
 * Replicates the exact calendar geometry: month header, navigation buttons,
 * 7 weekday column headers, 35 day cells, and activity intensity legend.
 */
export const ActivityGridSkeleton: React.FC = () => {
  return (
    <div
      id="activity-grid-skeleton"
      aria-label="Loading activity calendar"
      aria-busy="true"
      className="bg-white dark:bg-stone-900 rounded-2xl border border-stone-200/80 dark:border-stone-800 shadow-2xs p-3 sm:p-5 transition-colors animate-skeleton-shimmer"
    >
      {/* Month Navigation Header Skeleton */}
      <div className="flex items-center justify-between mb-3.5 sm:mb-4">
        <div className="flex items-center space-x-2">
          <div className="w-4 h-4 rounded bg-stone-200/80 dark:bg-stone-800 shrink-0" />
          <div className="h-5 w-32 sm:w-40 rounded-md bg-stone-200/80 dark:bg-stone-800" />
        </div>

        <div className="flex items-center space-x-1 shrink-0">
          <div className="w-7 h-7 rounded-lg bg-stone-150 dark:bg-stone-800/80" />
          <div className="h-6 w-14 rounded-lg bg-stone-150 dark:bg-stone-800/80" />
          <div className="w-7 h-7 rounded-lg bg-stone-150 dark:bg-stone-800/80" />
        </div>
      </div>

      {/* Weekday Column Headers (Mon to Sun) Skeleton */}
      <div className="grid grid-cols-7 gap-1 sm:gap-1.5 mb-1.5">
        {WEEKDAY_NAMES.map((w) => (
          <div
            key={w}
            className="text-center text-[10px] sm:text-[11px] font-bold uppercase tracking-wider text-stone-300 dark:text-stone-600 py-0.5 truncate select-none"
          >
            {w}
          </div>
        ))}
      </div>

      {/* Calendar / Activity Cells Skeleton (35 cells for 5 weeks) */}
      <div className="grid grid-cols-7 gap-1 sm:gap-1.5">
        {Array.from({ length: 35 }).map((_, idx) => (
          <div
            key={`skel-cell-${idx}`}
            className="h-12 sm:h-16 lg:h-18 p-1 sm:p-2 rounded-xl border border-stone-100 dark:border-stone-800/80 bg-stone-50/70 dark:bg-stone-850/50 flex flex-col justify-between select-none"
          >
            {/* Day Number placeholder */}
            <div className="flex items-center justify-between">
              <div className="h-3 w-3.5 rounded bg-stone-200/70 dark:bg-stone-800" />
              {/* Optional random simulated today dot on one cell */}
              {idx === 14 && (
                <div className="w-1.5 h-1.5 rounded-full bg-stone-200/80 dark:bg-stone-800" />
              )}
            </div>

            {/* Progress summary placeholder */}
            <div className="flex items-center justify-end">
              <div className="h-2 w-4 sm:w-6 rounded bg-stone-200/50 dark:bg-stone-800/50" />
            </div>
          </div>
        ))}
      </div>

      {/* Activity Intensity Legend Skeleton */}
      <div className="mt-3.5 pt-3 border-t border-stone-100 dark:border-stone-800 flex flex-wrap items-center justify-between gap-2 text-xs">
        <div className="h-3 w-16 rounded bg-stone-200/80 dark:bg-stone-800" />
        <div className="flex flex-wrap items-center gap-2 sm:gap-2.5">
          {Array.from({ length: 5 }).map((_, i) => (
            <div key={`skel-legend-${i}`} className="flex items-center space-x-1">
              <div className="w-2.5 h-2.5 rounded bg-stone-200/70 dark:bg-stone-800" />
              <div className="h-2.5 w-7 rounded bg-stone-150 dark:bg-stone-800/60" />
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
  if (isLoading) {
    return <ActivityGridSkeleton />;
  }

  // Map level to styling with high contrast and dark mode support
  const getCellClasses = (day: DayActivity) => {
    const isSel = day.date === selectedDate;

    let base =
      'relative flex flex-col items-center justify-between rounded-xl transition-all cursor-pointer select-none text-xs ';

    // Selection ring
    if (isSel) {
      base +=
        'ring-2 ring-emerald-500 dark:ring-emerald-400 ring-offset-2 ring-offset-white dark:ring-offset-stone-900 z-10 shadow-sm ';
    } else {
      base += 'hover:ring-1 hover:ring-stone-400/80 dark:hover:ring-stone-600 ';
    }

    // Faded if not current month
    if (!day.isCurrentMonth) {
      base += 'opacity-35 hover:opacity-70 ';
    }

    // Level colors
    switch (day.level) {
      case 'high': // 100%
        base +=
          'bg-emerald-600 dark:bg-emerald-500 text-white font-semibold shadow-2xs';
        break;
      case 'medium': // 50-99%
        base +=
          'bg-emerald-400 dark:bg-emerald-600 text-emerald-950 dark:text-emerald-50 font-medium';
        break;
      case 'low': // 1-49%
        base +=
          'bg-emerald-100/90 dark:bg-emerald-950/60 text-emerald-900 dark:text-emerald-300 border border-emerald-300/80 dark:border-emerald-800/70';
        break;
      case 'empty': // 0% completed of scheduled tasks
        base +=
          'bg-stone-100 dark:bg-stone-850 text-stone-700 dark:text-stone-300 border border-dashed border-stone-300 dark:border-stone-700';
        break;
      case 'none': // no tasks scheduled
      default:
        base +=
          'bg-stone-50 dark:bg-stone-850/60 text-stone-600 dark:text-stone-400 border border-stone-200/70 dark:border-stone-800 hover:bg-stone-100/80 dark:hover:bg-stone-800';
        break;
    }

    return base;
  };

  return (
    <div className="bg-white dark:bg-stone-900 rounded-2xl border border-stone-200/80 dark:border-stone-800 shadow-2xs p-2.5 min-[380px]:p-3.5 sm:p-5 transition-colors">
      {/* Month Navigation Header */}
      <div className="flex items-center justify-between gap-1.5 sm:gap-2 mb-2.5 min-[380px]:mb-3.5 sm:mb-4">
        <div className="flex items-center space-x-1.5 min-[380px]:space-x-2 min-w-0">
          <CalendarIcon className="w-3.5 h-3.5 min-[380px]:w-4 min-[380px]:h-4 text-stone-700 dark:text-stone-300 shrink-0" />
          <h2 className="text-xs min-[380px]:text-sm sm:text-base font-bold text-stone-900 dark:text-stone-100 tracking-tight truncate">
            {monthName} {year}
          </h2>
        </div>

        <div className="flex items-center space-x-1 shrink-0">
          <button
            id="prev-month-btn"
            onClick={onPrevMonth}
            aria-label="Previous Month"
            className="min-w-[36px] min-h-[36px] sm:min-w-0 sm:min-h-0 flex items-center justify-center p-1.5 rounded-lg text-stone-600 dark:text-stone-300 hover:text-stone-900 dark:hover:text-white hover:bg-stone-100 dark:hover:bg-stone-800 transition-colors cursor-pointer"
          >
            <ChevronLeft className="w-4 h-4" />
          </button>
          <button
            id="today-month-btn"
            onClick={onCurrentMonth}
            className="min-h-[36px] sm:min-h-0 text-xs font-semibold px-2.5 py-1 rounded-lg text-stone-700 dark:text-stone-300 hover:bg-stone-100 dark:hover:bg-stone-800 border border-stone-200/60 dark:border-stone-800 transition-colors cursor-pointer whitespace-nowrap"
          >
            Today
          </button>
          <button
            id="next-month-btn"
            onClick={onNextMonth}
            aria-label="Next Month"
            className="min-w-[36px] min-h-[36px] sm:min-w-0 sm:min-h-0 flex items-center justify-center p-1.5 rounded-lg text-stone-600 dark:text-stone-300 hover:text-stone-900 dark:hover:text-white hover:bg-stone-100 dark:hover:bg-stone-800 transition-colors cursor-pointer"
          >
            <ChevronRight className="w-4 h-4" />
          </button>
        </div>
      </div>

      {/* Weekday Column Headers (Mon to Sun) */}
      <div className="grid grid-cols-7 gap-0.5 min-[360px]:gap-1 sm:gap-1.5 mb-1 sm:mb-1.5">
        {WEEKDAY_NAMES.map((w) => (
          <div
            key={w}
            className="text-center text-[9px] min-[380px]:text-[10px] sm:text-[11px] font-bold uppercase tracking-wider text-stone-400 dark:text-stone-500 py-0.5 truncate select-none"
          >
            {w}
          </div>
        ))}
      </div>

      {/* Calendar / Activity Cells */}
      <div className="grid grid-cols-7 gap-0.5 min-[360px]:gap-1 sm:gap-1.5">
        {days.map((day) => {
          const isTod = day.date === todayDate;
          const tooltipText =
            day.totalItems > 0
              ? `${day.date}: ${day.completedItems}/${day.totalItems} tasks completed (${day.percentage}%)`
              : `${day.date}: No tasks scheduled`;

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
              className={`${getCellClasses(
                day
              )} min-h-[46px] sm:h-16 lg:h-18 p-1 min-[380px]:p-1.5 sm:p-2 rounded-lg min-[380px]:rounded-xl`}
            >
              {/* Day Number and Today Marker */}
              <div className="w-full flex items-center justify-between">
                <span
                  className={`text-[10px] min-[380px]:text-[11px] sm:text-xs leading-none font-mono ${
                    isTod ? 'font-black underline decoration-orange-500 decoration-2' : 'font-medium'
                  }`}
                >
                  {day.dayOfMonth}
                </span>

                {isTod && (
                  <span
                    className="w-1.5 h-1.5 rounded-full bg-orange-500 ring-1 ring-white dark:ring-stone-900 shrink-0"
                    title="Today"
                  />
                )}
              </div>

              {/* Progress summary */}
              <div className="w-full flex items-center justify-end text-[8px] min-[380px]:text-[9px] sm:text-[10px] font-mono mt-auto">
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

      {/* Activity Intensity Legend */}
      <div className="mt-3 sm:mt-3.5 pt-2.5 sm:pt-3 border-t border-stone-100 dark:border-stone-800 flex flex-col min-[420px]:flex-row min-[420px]:items-center justify-between gap-2 text-xs text-stone-500 dark:text-stone-400">
        <span className="font-semibold text-stone-600 dark:text-stone-400 text-[10px] min-[380px]:text-[11px]">
          Intensity:
        </span>
        <div className="flex flex-wrap items-center justify-between min-[420px]:justify-start gap-1.5 min-[380px]:gap-2 sm:gap-2.5">
          <div className="flex items-center space-x-1">
            <span className="w-2.5 h-2.5 rounded bg-stone-50 dark:bg-stone-850 border border-stone-200 dark:border-stone-700 shrink-0" />
            <span className="text-[9px] min-[380px]:text-[10px]">None</span>
          </div>
          <div className="flex items-center space-x-1">
            <span className="w-2.5 h-2.5 rounded bg-stone-100 dark:bg-stone-800 border border-dashed border-stone-300 dark:border-stone-700 shrink-0" />
            <span className="text-[9px] min-[380px]:text-[10px]">0%</span>
          </div>
          <div className="flex items-center space-x-1">
            <span className="w-2.5 h-2.5 rounded bg-emerald-100 dark:bg-emerald-950 border border-emerald-300 dark:border-emerald-800 shrink-0" />
            <span className="text-[9px] min-[380px]:text-[10px]">1–49%</span>
          </div>
          <div className="flex items-center space-x-1">
            <span className="w-2.5 h-2.5 rounded bg-emerald-400 dark:bg-emerald-600 shrink-0" />
            <span className="text-[9px] min-[380px]:text-[10px]">50–99%</span>
          </div>
          <div className="flex items-center space-x-1">
            <span className="w-2.5 h-2.5 rounded bg-emerald-600 dark:bg-emerald-500 shrink-0" />
            <span className="text-[9px] min-[380px]:text-[10px]">100%</span>
          </div>
        </div>
      </div>
    </div>
  );
});

ActivityGrid.displayName = 'ActivityGrid';
