import React from 'react';
import {
  Flame,
  Trophy,
  CheckCircle2,
  Calendar,
  Award,
  Timer,
  TrendingUp,
  AlertTriangle,
  Snowflake,
} from 'lucide-react';
import { ProductivityStats } from '../types';

export interface StatsBannerProps {
  stats: ProductivityStats;
  focusMinutesToday?: number;
  productivityScore?: number;
  productivityGrade?: string;
  onOpenFocus?: () => void;
  onOpenAnalytics?: () => void;
  onOpenStreakModal?: () => void;
  onOpenWeeklyReview?: () => void;
  isLoading?: boolean;
}

/**
 * Premium Content Skeleton for StatsBanner.
 * Mirrors the exact 7-metric grid layout, card heights, and element placement
 * to eliminate layout shift while data is being loaded.
 */
export const StatsBannerSkeleton: React.FC = () => {
  return (
    <section
      id="stats-banner-skeleton"
      aria-label="Loading productivity statistics"
      aria-busy="true"
      className="grid grid-cols-2 sm:grid-cols-3 lg:grid-cols-7 gap-2.5 sm:gap-3.5 mb-6 sm:mb-8"
    >
      {/* 1. Productivity Score Skeleton */}
      <div className="bg-white dark:bg-stone-900 rounded-2xl p-3 sm:p-4 border border-stone-200/80 dark:border-stone-800 shadow-2xs flex flex-col justify-between min-h-[102px] sm:min-h-[112px] animate-skeleton-shimmer">
        <div className="flex items-center justify-between">
          <div className="h-3 w-20 rounded bg-stone-200/80 dark:bg-stone-800" />
          <div className="w-3.5 h-3.5 rounded bg-stone-200/70 dark:bg-stone-800 shrink-0" />
        </div>
        <div className="flex items-baseline space-x-1.5 mt-1">
          <div className="h-7 sm:h-8 w-14 rounded-md bg-stone-200/90 dark:bg-stone-750" />
          <div className="h-4 w-5 rounded bg-stone-200/60 dark:bg-stone-800" />
        </div>
        <div className="h-2.5 w-24 rounded bg-stone-150 dark:bg-stone-800/60" />
      </div>

      {/* 2. Focus Time Today Skeleton */}
      <div className="bg-white dark:bg-stone-900 rounded-2xl p-3 sm:p-4 border border-stone-200/80 dark:border-stone-800 shadow-2xs flex flex-col justify-between min-h-[102px] sm:min-h-[112px] animate-skeleton-shimmer">
        <div className="flex items-center justify-between">
          <div className="h-3 w-18 rounded bg-stone-200/80 dark:bg-stone-800" />
          <div className="w-3.5 h-3.5 rounded bg-stone-200/70 dark:bg-stone-800 shrink-0" />
        </div>
        <div className="flex items-baseline space-x-1.5 mt-1">
          <div className="h-7 sm:h-8 w-16 rounded-md bg-stone-200/90 dark:bg-stone-750" />
        </div>
        <div className="h-2.5 w-20 rounded bg-stone-150 dark:bg-stone-800/60" />
      </div>

      {/* 3. Current Streak Skeleton */}
      <div className="bg-white dark:bg-stone-900 rounded-2xl p-3 sm:p-4 border border-stone-200/80 dark:border-stone-800 shadow-2xs flex flex-col justify-between min-h-[102px] sm:min-h-[112px] animate-skeleton-shimmer">
        <div className="flex items-center justify-between">
          <div className="h-3 w-14 rounded bg-stone-200/80 dark:bg-stone-800" />
          <div className="w-4 h-3.5 rounded bg-stone-200/70 dark:bg-stone-800 shrink-0" />
        </div>
        <div className="flex items-baseline space-x-1.5 mt-1">
          <div className="h-7 sm:h-8 w-10 rounded-md bg-stone-200/90 dark:bg-stone-750" />
          <div className="h-3 w-7 rounded bg-stone-200/60 dark:bg-stone-800" />
        </div>
        <div className="flex items-center justify-between">
          <div className="h-2.5 w-16 rounded bg-stone-150 dark:bg-stone-800/60" />
          <div className="h-2.5 w-6 rounded bg-stone-150 dark:bg-stone-800/60" />
        </div>
      </div>

      {/* 4. Completed Today Skeleton */}
      <div className="bg-white dark:bg-stone-900 rounded-2xl p-3 sm:p-4 border border-stone-200/80 dark:border-stone-800 shadow-2xs flex flex-col justify-between min-h-[102px] sm:min-h-[112px] animate-skeleton-shimmer">
        <div className="flex items-center justify-between">
          <div className="h-3 w-16 rounded bg-stone-200/80 dark:bg-stone-800" />
          <div className="w-3.5 h-3.5 rounded bg-stone-200/70 dark:bg-stone-800 shrink-0" />
        </div>
        <div className="flex items-baseline space-x-1.5 mt-1">
          <div className="h-7 sm:h-8 w-9 rounded-md bg-stone-200/90 dark:bg-stone-750" />
          <div className="h-3 w-7 rounded bg-stone-200/60 dark:bg-stone-800" />
        </div>
        <div className="h-2.5 w-24 rounded bg-stone-150 dark:bg-stone-800/60" />
      </div>

      {/* 5. Completed This Week Skeleton */}
      <div className="bg-white dark:bg-stone-900 rounded-2xl p-3 sm:p-4 border border-stone-200/80 dark:border-stone-800 shadow-2xs flex flex-col justify-between min-h-[102px] sm:min-h-[112px] animate-skeleton-shimmer">
        <div className="flex items-center justify-between">
          <div className="h-3 w-16 rounded bg-stone-200/80 dark:bg-stone-800" />
          <div className="w-3.5 h-3.5 rounded bg-stone-200/70 dark:bg-stone-800 shrink-0" />
        </div>
        <div className="flex items-baseline space-x-1.5 mt-1">
          <div className="h-7 sm:h-8 w-11 rounded-md bg-stone-200/90 dark:bg-stone-750" />
          <div className="h-3 w-7 rounded bg-stone-200/60 dark:bg-stone-800" />
        </div>
        <div className="h-2.5 w-22 rounded bg-stone-150 dark:bg-stone-800/60" />
      </div>

      {/* 6. Longest Streak Skeleton */}
      <div className="bg-white dark:bg-stone-900 rounded-2xl p-3 sm:p-4 border border-stone-200/80 dark:border-stone-800 shadow-2xs flex flex-col justify-between min-h-[102px] sm:min-h-[112px] animate-skeleton-shimmer">
        <div className="flex items-center justify-between">
          <div className="h-3 w-20 rounded bg-stone-200/80 dark:bg-stone-800" />
          <div className="w-3.5 h-3.5 rounded bg-stone-200/70 dark:bg-stone-800 shrink-0" />
        </div>
        <div className="flex items-baseline space-x-1.5 mt-1">
          <div className="h-7 sm:h-8 w-10 rounded-md bg-stone-200/90 dark:bg-stone-750" />
          <div className="h-3 w-7 rounded bg-stone-200/60 dark:bg-stone-800" />
        </div>
        <div className="h-2.5 w-18 rounded bg-stone-150 dark:bg-stone-800/60" />
      </div>

      {/* 7. Most Consistent Habit Skeleton */}
      <div className="bg-white dark:bg-stone-900 rounded-2xl p-3 sm:p-4 border border-stone-200/80 dark:border-stone-800 shadow-2xs flex flex-col justify-between col-span-2 sm:col-span-1 lg:col-span-1 min-h-[102px] sm:min-h-[112px] animate-skeleton-shimmer">
        <div className="flex items-center justify-between">
          <div className="h-3 w-16 rounded bg-stone-200/80 dark:bg-stone-800" />
          <div className="w-3.5 h-3.5 rounded bg-stone-200/70 dark:bg-stone-800 shrink-0" />
        </div>
        <div className="mt-1 space-y-1">
          <div className="h-3.5 w-24 rounded bg-stone-200/80 dark:bg-stone-800" />
          <div className="h-2.5 w-14 rounded bg-stone-200/60 dark:bg-stone-800" />
        </div>
        <div className="h-2.5 w-20 rounded bg-stone-150 dark:bg-stone-800/60" />
      </div>
    </section>
  );
};

export const StatsBanner: React.FC<StatsBannerProps> = ({
  stats,
  focusMinutesToday = 0,
  productivityScore = 87,
  productivityGrade = 'A',
  onOpenFocus,
  onOpenAnalytics,
  onOpenStreakModal,
  onOpenWeeklyReview,
  isLoading = false,
}) => {
  if (isLoading) {
    return <StatsBannerSkeleton />;
  }

  const isInGrace = Boolean(stats.streakStatus?.isInGracePeriod);
  const isAtRisk = Boolean(stats.streakStatus?.isAtRisk || stats.streakStatus?.isInDanger);
  const isFrozen = stats.streakStatus?.isTodayFrozen;
  const availableFreezes = stats.streakStatus?.availableFreezes ?? 1;

  return (
    <div className="mb-6 sm:mb-8">
      {/* Critical Streak Danger Alert Banner */}
      {isInGrace && (
        <div
          id="banner-streak-danger-alert"
          onClick={onOpenStreakModal}
          className="mb-3.5 p-3.5 sm:p-4 rounded-2xl bg-gradient-to-r from-rose-950 via-red-900 to-rose-950 text-white border-2 border-rose-500 shadow-md flex flex-col sm:flex-row sm:items-center justify-between gap-3 cursor-pointer hover:border-rose-400 transition-all animate-pulse"
        >
          <div className="flex items-center space-x-3">
            <div className="w-8 h-8 rounded-xl bg-rose-500/30 border border-rose-400/50 flex items-center justify-center shrink-0">
              <AlertTriangle className="w-4 h-4 text-rose-300" />
            </div>
            <div>
              <div className="flex items-center gap-2">
                <span className="text-xs font-black uppercase tracking-wider text-rose-300">
                  ⚠️ Streak in Danger
                </span>
                <span className="text-[10px] bg-rose-500 text-white font-bold px-1.5 py-0.2 rounded">
                  Ends Tomorrow
                </span>
              </div>
              <p className="text-xs text-rose-100 font-medium mt-0.5">
                You missed yesterday! Complete at least 1 task today or your {stats.currentStreak}-day streak permanently resets to 0 tomorrow.
              </p>
            </div>
          </div>
          <button
            type="button"
            className="px-3.5 py-1.5 rounded-xl text-xs font-bold bg-white text-rose-900 shrink-0 self-start sm:self-auto hover:bg-rose-50 transition-colors cursor-pointer"
          >
            Save Streak Now →
          </button>
        </div>
      )}

      <section
        aria-label="Productivity Statistics Overview"
        className="grid grid-cols-2 sm:grid-cols-3 lg:grid-cols-7 gap-2.5 sm:gap-3.5"
      >
        {/* 1. Productivity Score */}
        <div
          id="stat-productivity-score"
          onClick={onOpenAnalytics}
          className={`group bg-white dark:bg-stone-900 rounded-2xl p-3 sm:p-4 border shadow-2xs flex flex-col justify-between transition-all duration-150 min-h-[102px] sm:min-h-[112px] ${
            onOpenAnalytics
              ? 'border-stone-200/80 dark:border-stone-800 hover:border-emerald-500/50 dark:hover:border-emerald-500/40 hover:bg-emerald-50/10 dark:hover:bg-emerald-950/10 cursor-pointer hover:shadow-xs'
              : 'border-stone-200/80 dark:border-stone-800'
          }`}
          title="View Productivity Score & Analytics Dashboard"
        >
          <div className="flex items-center justify-between text-stone-500 dark:text-stone-400">
            <span className="text-[11px] font-bold uppercase tracking-wider text-stone-500 dark:text-stone-400 group-hover:text-emerald-600 dark:group-hover:text-emerald-400 transition-colors truncate">
              Productivity
            </span>
            <TrendingUp className="w-3.5 h-3.5 text-emerald-500 shrink-0" />
          </div>
          <div className="flex items-baseline space-x-1.5 mt-1">
            <span className="text-2xl sm:text-3xl font-extrabold font-mono text-stone-900 dark:text-stone-100 tracking-tight tabular-nums">
              {productivityScore}%
            </span>
            <span className="text-[10px] font-bold text-emerald-700 dark:text-emerald-300 bg-emerald-100/80 dark:bg-emerald-950/80 px-1.5 py-0.5 rounded">
              {productivityGrade}
            </span>
          </div>
          <span className="text-[10px] text-stone-400 dark:text-stone-500 font-medium truncate">
            Daily performance rating
          </span>
        </div>

        {/* 2. Focus Time Today */}
        <div
          id="stat-focus-time"
          onClick={onOpenFocus}
          className={`group bg-white dark:bg-stone-900 rounded-2xl p-3 sm:p-4 border shadow-2xs flex flex-col justify-between transition-all duration-150 min-h-[102px] sm:min-h-[112px] ${
            onOpenFocus
              ? 'border-stone-200/80 dark:border-stone-800 hover:border-emerald-500/50 dark:hover:border-emerald-500/40 hover:bg-emerald-50/10 dark:hover:bg-emerald-950/10 cursor-pointer hover:shadow-xs'
              : 'border-stone-200/80 dark:border-stone-800'
          }`}
          title="Launch Unified Zen Focus Mode"
        >
          <div className="flex items-center justify-between text-stone-500 dark:text-stone-400">
            <span className="text-[11px] font-bold uppercase tracking-wider text-stone-500 dark:text-stone-400 group-hover:text-emerald-600 dark:group-hover:text-emerald-400 transition-colors truncate">
              Focus Today
            </span>
            <Timer className="w-3.5 h-3.5 text-emerald-500 shrink-0" />
          </div>
          <div className="flex items-baseline space-x-1.5 mt-1">
            <span className="text-2xl sm:text-3xl font-extrabold font-mono text-stone-900 dark:text-stone-100 tracking-tight tabular-nums">
              {focusMinutesToday >= 60
                ? `${Math.floor(focusMinutesToday / 60)}h ${focusMinutesToday % 60}m`
                : `${focusMinutesToday}m`}
            </span>
          </div>
          <span className="text-[10px] text-stone-400 dark:text-stone-500 font-medium truncate">
            Deep work logged
          </span>
        </div>

        {/* 3. Current Streak */}
        <div
          id="stat-current-streak"
          onClick={onOpenStreakModal}
          className={`group rounded-2xl p-3 sm:p-4 border shadow-2xs flex flex-col justify-between transition-all duration-150 min-h-[102px] sm:min-h-[112px] cursor-pointer hover:shadow-xs ${
            isInGrace
              ? 'bg-rose-50/90 dark:bg-rose-950/50 border-rose-400 dark:border-rose-600 ring-2 ring-rose-500/30'
              : isAtRisk
              ? 'bg-amber-50/80 dark:bg-amber-950/40 border-amber-300 dark:border-amber-700/80 ring-1 ring-amber-400/30'
              : isFrozen
              ? 'bg-sky-50/80 dark:bg-sky-950/40 border-sky-300 dark:border-sky-700/80 ring-1 ring-sky-400/30'
              : 'bg-white dark:bg-stone-900 border-stone-200/80 dark:border-stone-800 hover:border-orange-500/40 hover:bg-orange-50/10 dark:hover:bg-orange-950/10'
          }`}
          title="Streak Protection & Targets — Click to inspect and manage"
        >
          <div className="flex items-center justify-between text-stone-500 dark:text-stone-400">
            <span className="text-[11px] font-bold uppercase tracking-wider group-hover:text-orange-600 dark:group-hover:text-orange-400 transition-colors truncate">
              Streak
            </span>
            <div className="flex items-center space-x-1 shrink-0">
              {isInGrace && <AlertTriangle className="w-3.5 h-3.5 text-rose-500 animate-pulse" />}
              {!isInGrace && isAtRisk && <AlertTriangle className="w-3.5 h-3.5 text-amber-500 animate-pulse" />}
              {isFrozen && <Snowflake className="w-3.5 h-3.5 text-sky-500" />}
              <Flame className="w-3.5 h-3.5 text-orange-500 fill-orange-500" />
            </div>
          </div>
          <div className="flex items-baseline space-x-1.5 mt-1">
            <span
              className={`text-2xl sm:text-3xl font-extrabold font-mono tracking-tight tabular-nums ${
                isInGrace
                  ? 'text-rose-950 dark:text-rose-200'
                  : isAtRisk
                  ? 'text-amber-950 dark:text-amber-200'
                  : isFrozen
                  ? 'text-sky-950 dark:text-sky-200'
                  : 'text-stone-900 dark:text-stone-100'
              }`}
            >
              {stats.currentStreak}
            </span>
            <span className="text-xs text-stone-400 dark:text-stone-500 font-medium">days</span>
          </div>
          <div className="flex items-center justify-between text-[10px] text-stone-400 dark:text-stone-500 font-medium">
            <span className={isInGrace ? 'text-rose-600 dark:text-rose-400 font-bold' : ''}>
              {isInGrace ? '⚠️ Ends tomorrow' : isAtRisk ? '⚠️ At Risk' : isFrozen ? '❄️ Frozen' : 'Active consistency'}
            </span>
            <span className="font-mono text-stone-400">🛡️ {availableFreezes}</span>
          </div>
        </div>

      {/* 4. Completed Today */}
      <div
        id="stat-completed-today"
        className="bg-white dark:bg-stone-900 rounded-2xl p-3 sm:p-4 border border-stone-200/80 dark:border-stone-800 shadow-2xs flex flex-col justify-between min-h-[102px] sm:min-h-[112px] transition-colors"
      >
        <div className="flex items-center justify-between text-stone-500 dark:text-stone-400">
          <span className="text-[11px] font-bold uppercase tracking-wider truncate">Done Today</span>
          <CheckCircle2 className="w-3.5 h-3.5 text-emerald-500 shrink-0" />
        </div>
        <div className="flex items-baseline space-x-1.5 mt-1">
          <span className="text-2xl sm:text-3xl font-extrabold font-mono text-stone-900 dark:text-stone-100 tracking-tight tabular-nums">
            {stats.completedToday}
          </span>
          <span className="text-xs text-stone-400 dark:text-stone-500 font-medium">items</span>
        </div>
        <span className="text-[10px] text-stone-400 dark:text-stone-500 font-medium truncate">
          Tasks & habits checked
        </span>
      </div>

      {/* 5. Completed This Week / Weekly Review */}
      <div
        id="stat-completed-week"
        onClick={onOpenWeeklyReview}
        className={`group bg-white dark:bg-stone-900 rounded-2xl p-3 sm:p-4 border shadow-2xs flex flex-col justify-between transition-all duration-150 min-h-[102px] sm:min-h-[112px] ${
          onOpenWeeklyReview
            ? 'border-stone-200/80 dark:border-stone-800 hover:border-indigo-500/50 dark:hover:border-indigo-500/40 hover:bg-indigo-50/10 dark:hover:bg-indigo-950/10 cursor-pointer hover:shadow-xs'
            : 'border-stone-200/80 dark:border-stone-800'
        }`}
        title="Open Weekly Productivity Review"
      >
        <div className="flex items-center justify-between text-stone-500 dark:text-stone-400">
          <span className="text-[11px] font-bold uppercase tracking-wider group-hover:text-indigo-600 dark:group-hover:text-indigo-400 transition-colors truncate">
            This Week
          </span>
          <Calendar className="w-3.5 h-3.5 text-indigo-500 shrink-0" />
        </div>
        <div className="flex items-baseline space-x-1.5 mt-1">
          <span className="text-2xl sm:text-3xl font-extrabold font-mono text-stone-900 dark:text-stone-100 tracking-tight tabular-nums">
            {stats.completedThisWeek}
          </span>
          <span className="text-xs text-stone-400 dark:text-stone-500 font-medium">items</span>
        </div>
        <span className="text-[10px] text-stone-400 dark:text-stone-500 font-medium truncate">
          Trailing 7 days progress
        </span>
      </div>

      {/* 6. Longest Streak */}
      <div
        id="stat-longest-streak"
        className="bg-white dark:bg-stone-900 rounded-2xl p-3 sm:p-4 border border-stone-200/80 dark:border-stone-800 shadow-2xs flex flex-col justify-between min-h-[102px] sm:min-h-[112px] transition-colors"
      >
        <div className="flex items-center justify-between text-stone-500 dark:text-stone-400">
          <span className="text-[11px] font-bold uppercase tracking-wider truncate">All-Time Best</span>
          <Trophy className="w-3.5 h-3.5 text-amber-500 shrink-0" />
        </div>
        <div className="flex items-baseline space-x-1.5 mt-1">
          <span className="text-2xl sm:text-3xl font-extrabold font-mono text-stone-900 dark:text-stone-100 tracking-tight tabular-nums">
            {stats.longestStreak}
          </span>
          <span className="text-xs text-stone-400 dark:text-stone-500 font-medium">days</span>
        </div>
        <span className="text-[10px] text-stone-400 dark:text-stone-500 font-medium truncate">
          Personal record
        </span>
      </div>

      {/* 7. Most Consistent Habit */}
      <div
        id="stat-top-habit"
        className="bg-white dark:bg-stone-900 rounded-2xl p-3 sm:p-4 border border-stone-200/80 dark:border-stone-800 shadow-2xs flex flex-col justify-between col-span-2 sm:col-span-1 lg:col-span-1 min-h-[102px] sm:min-h-[112px] transition-colors"
      >
        <div className="flex items-center justify-between text-stone-500 dark:text-stone-400">
          <span className="text-[11px] font-bold uppercase tracking-wider truncate">Top Habit</span>
          <Award className="w-3.5 h-3.5 text-purple-500 shrink-0" />
        </div>
        {stats.mostConsistentHabit ? (
          <div className="truncate mt-1">
            <p
              className="text-xs sm:text-sm font-bold text-stone-800 dark:text-stone-200 truncate"
              title={stats.mostConsistentHabit.name}
            >
              {stats.mostConsistentHabit.name}
            </p>
            <p className="text-[10px] font-mono text-emerald-600 dark:text-emerald-400 font-semibold mt-0.5 truncate">
              {stats.mostConsistentHabit.completionCount} checks
            </p>
          </div>
        ) : (
          <span className="text-xs text-stone-400 mt-1">Tracking started</span>
        )}
        <span className="text-[10px] text-stone-400 dark:text-stone-500 font-medium truncate">
          Highest frequency
        </span>
      </div>
    </section>
  </div>
);
};
