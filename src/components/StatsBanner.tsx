import React, { useState, useCallback } from 'react';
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
import { getNextStreakMilestone } from './habitHelpers';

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
 * Content Skeleton for StatsBanner.
 * Mirrors the exact 7-metric grid layout with valid Tailwind v4 stone tokens.
 */
export const StatsBannerSkeleton: React.FC = () => {
  return (
    <section
      id="stats-banner-skeleton"
      aria-label="Loading productivity statistics"
      aria-busy="true"
      className="grid grid-cols-2 sm:grid-cols-4 lg:grid-cols-7 gap-3 sm:gap-4 mb-6 sm:mb-8"
    >
      <div className="bg-white dark:bg-stone-900 rounded-2xl p-4 border border-stone-200/80 dark:border-stone-800 shadow-2xs flex flex-col justify-between min-h-[102px] sm:min-h-[116px] animate-skeleton-shimmer">
        <div className="flex items-center justify-between">
          <div className="h-3 w-20 rounded bg-stone-200/80 dark:bg-stone-800" />
          <div className="w-3.5 h-3.5 rounded bg-stone-200/70 dark:bg-stone-800 shrink-0" />
        </div>
        <div className="flex items-baseline gap-1.5 mt-1">
          <div className="h-7 sm:h-8 w-14 rounded-md bg-stone-200/90 dark:bg-stone-800" />
          <div className="h-4 w-5 rounded bg-stone-200/60 dark:bg-stone-800" />
        </div>
        <div className="h-2.5 w-24 rounded bg-stone-100 dark:bg-stone-800/60" />
      </div>

      <div className="bg-white dark:bg-stone-900 rounded-2xl p-4 border border-stone-200/80 dark:border-stone-800 shadow-2xs flex flex-col justify-between min-h-[102px] sm:min-h-[116px] animate-skeleton-shimmer">
        <div className="flex items-center justify-between">
          <div className="h-3 w-18 rounded bg-stone-200/80 dark:bg-stone-800" />
          <div className="w-3.5 h-3.5 rounded bg-stone-200/70 dark:bg-stone-800 shrink-0" />
        </div>
        <div className="flex items-baseline gap-1.5 mt-1">
          <div className="h-7 sm:h-8 w-16 rounded-md bg-stone-200/90 dark:bg-stone-800" />
        </div>
        <div className="h-2.5 w-20 rounded bg-stone-100 dark:bg-stone-800/60" />
      </div>

      <div className="bg-white dark:bg-stone-900 rounded-2xl p-4 border border-stone-200/80 dark:border-stone-800 shadow-2xs flex flex-col justify-between min-h-[102px] sm:min-h-[116px] animate-skeleton-shimmer">
        <div className="flex items-center justify-between">
          <div className="h-3 w-14 rounded bg-stone-200/80 dark:bg-stone-800" />
          <div className="w-4 h-3.5 rounded bg-stone-200/70 dark:bg-stone-800 shrink-0" />
        </div>
        <div className="flex items-baseline gap-1.5 mt-1">
          <div className="h-7 sm:h-8 w-10 rounded-md bg-stone-200/90 dark:bg-stone-800" />
          <div className="h-3 w-7 rounded bg-stone-200/60 dark:bg-stone-800" />
        </div>
        <div className="flex items-center justify-between">
          <div className="h-2.5 w-16 rounded bg-stone-100 dark:bg-stone-800/60" />
          <div className="h-2.5 w-6 rounded bg-stone-100 dark:bg-stone-800/60" />
        </div>
      </div>

      <div className="bg-white dark:bg-stone-900 rounded-2xl p-4 border border-stone-200/80 dark:border-stone-800 shadow-2xs flex flex-col justify-between min-h-[102px] sm:min-h-[116px] animate-skeleton-shimmer">
        <div className="flex items-center justify-between">
          <div className="h-3 w-16 rounded bg-stone-200/80 dark:bg-stone-800" />
          <div className="w-3.5 h-3.5 rounded bg-stone-200/70 dark:bg-stone-800 shrink-0" />
        </div>
        <div className="flex items-baseline gap-1.5 mt-1">
          <div className="h-7 sm:h-8 w-9 rounded-md bg-stone-200/90 dark:bg-stone-800" />
          <div className="h-3 w-7 rounded bg-stone-200/60 dark:bg-stone-800" />
        </div>
        <div className="h-2.5 w-24 rounded bg-stone-100 dark:bg-stone-800/60" />
      </div>

      <div className="bg-white dark:bg-stone-900 rounded-2xl p-4 border border-stone-200/80 dark:border-stone-800 shadow-2xs flex flex-col justify-between min-h-[102px] sm:min-h-[116px] animate-skeleton-shimmer">
        <div className="flex items-center justify-between">
          <div className="h-3 w-16 rounded bg-stone-200/80 dark:bg-stone-800" />
          <div className="w-3.5 h-3.5 rounded bg-stone-200/70 dark:bg-stone-800 shrink-0" />
        </div>
        <div className="flex items-baseline gap-1.5 mt-1">
          <div className="h-7 sm:h-8 w-11 rounded-md bg-stone-200/90 dark:bg-stone-800" />
          <div className="h-3 w-7 rounded bg-stone-200/60 dark:bg-stone-800" />
        </div>
        <div className="h-2.5 w-22 rounded bg-stone-100 dark:bg-stone-800/60" />
      </div>

      <div className="bg-white dark:bg-stone-900 rounded-2xl p-4 border border-stone-200/80 dark:border-stone-800 shadow-2xs flex flex-col justify-between min-h-[102px] sm:min-h-[116px] animate-skeleton-shimmer">
        <div className="flex items-center justify-between">
          <div className="h-3 w-20 rounded bg-stone-200/80 dark:bg-stone-800" />
          <div className="w-3.5 h-3.5 rounded bg-stone-200/70 dark:bg-stone-800 shrink-0" />
        </div>
        <div className="flex items-baseline gap-1.5 mt-1">
          <div className="h-7 sm:h-8 w-10 rounded-md bg-stone-200/90 dark:bg-stone-800" />
          <div className="h-3 w-7 rounded bg-stone-200/60 dark:bg-stone-800" />
        </div>
        <div className="h-2.5 w-18 rounded bg-stone-100 dark:bg-stone-800/60" />
      </div>

      <div className="bg-white dark:bg-stone-900 rounded-2xl p-4 border border-stone-200/80 dark:border-stone-800 shadow-2xs flex flex-col justify-between col-span-2 sm:col-span-2 lg:col-span-1 min-h-[102px] sm:min-h-[116px] animate-skeleton-shimmer">
        <div className="flex items-center justify-between">
          <div className="h-3 w-16 rounded bg-stone-200/80 dark:bg-stone-800" />
          <div className="w-3.5 h-3.5 rounded bg-stone-200/70 dark:bg-stone-800 shrink-0" />
        </div>
        <div className="mt-1 space-y-1">
          <div className="h-3.5 w-24 rounded bg-stone-200/80 dark:bg-stone-800" />
          <div className="h-2.5 w-14 rounded bg-stone-200/60 dark:bg-stone-800" />
        </div>
        <div className="h-2.5 w-20 rounded bg-stone-100 dark:bg-stone-800/60" />
      </div>
    </section>
  );
};

const handleCardKeyDown = (handler?: () => void) => (e: React.KeyboardEvent) => {
  if (!handler) return;
  if (e.key === 'Enter' || e.key === ' ') {
    e.preventDefault();
    handler();
  }
};

export const StatsBanner: React.FC<StatsBannerProps> = React.memo(({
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
  const [poppedCard, setPoppedCard] = useState<'current' | 'longest' | null>(null);

  const triggerCardPop = useCallback((card: 'current' | 'longest') => {
    setPoppedCard(null);
    if (typeof window !== 'undefined' && typeof window.requestAnimationFrame === 'function') {
      window.requestAnimationFrame(() => setPoppedCard(card));
    } else {
      setPoppedCard(card);
    }
  }, []);

  if (isLoading) {
    return <StatsBannerSkeleton />;
  }

  const isInGrace = Boolean(stats.streakStatus?.isInGracePeriod);
  const isAtRisk = Boolean(stats.streakStatus?.isAtRisk || stats.streakStatus?.isInDanger);
  const isFrozen = stats.streakStatus?.isTodayFrozen;
  const availableFreezes = stats.streakStatus?.availableFreezes ?? 1;
  const milestone = getNextStreakMilestone(stats.currentStreak);

  return (
    <div className="mb-6 sm:mb-8">
      {/* Critical Streak Danger Alert Banner */}
      {isInGrace && (
        <div
          id="banner-streak-danger-alert"
          role="button"
          tabIndex={0}
          onClick={onOpenStreakModal}
          onKeyDown={handleCardKeyDown(onOpenStreakModal)}
          className="mb-4 p-4 sm:p-5 rounded-2xl bg-rose-950 text-white border border-rose-500/75 shadow-sm flex flex-col sm:flex-row sm:items-center justify-between gap-3 cursor-pointer hover:border-rose-400 transition-colors focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-rose-400"
        >
          <div className="flex items-center gap-3.5">
            <div className="w-9 h-9 rounded-xl bg-rose-500/20 border border-rose-400/40 flex items-center justify-center shrink-0">
              <AlertTriangle className="w-4 h-4 text-rose-300" aria-hidden="true" />
            </div>
            <div>
              <div className="flex items-center gap-2 flex-wrap">
                <span className="text-xs font-bold uppercase tracking-wider text-rose-200">
                  Streak in Danger
                </span>
                <span className="text-[11px] text-rose-300 font-medium">
                  · Ends tomorrow
                </span>
              </div>
              <p className="text-xs sm:text-[13px] text-rose-100/90 mt-0.5 leading-relaxed">
                You missed yesterday. Complete at least 1 task today or your {stats.currentStreak}-day streak resets to 0 tomorrow.
              </p>
            </div>
          </div>
          <button
            type="button"
            onClick={(e) => {
              e.stopPropagation();
              onOpenStreakModal?.();
            }}
            className="px-4 py-2 rounded-xl text-xs font-semibold bg-white text-rose-950 shrink-0 self-start sm:self-auto hover:bg-rose-50 transition-colors cursor-pointer focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-white"
          >
            Save Streak Now
          </button>
        </div>
      )}

      <section
        aria-label="Productivity Statistics Overview"
        className="grid grid-cols-2 sm:grid-cols-4 lg:grid-cols-7 gap-3 sm:gap-4"
      >
        {/* 1. Productivity Score */}
        <div
          id="stat-productivity-score"
          role={onOpenAnalytics ? 'button' : undefined}
          tabIndex={onOpenAnalytics ? 0 : undefined}
          aria-label={`Productivity score ${productivityScore}% grade ${productivityGrade}. Open Analytics.`}
          onClick={onOpenAnalytics}
          onKeyDown={handleCardKeyDown(onOpenAnalytics)}
          className={`group bg-white dark:bg-stone-900 rounded-2xl p-4 border shadow-2xs flex flex-col justify-between transition-colors duration-150 min-h-[108px] sm:min-h-[116px] focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-emerald-500 ${
            onOpenAnalytics
              ? 'border-stone-200/80 dark:border-stone-800 hover:border-emerald-500/60 dark:hover:border-emerald-500/50 hover:bg-emerald-50/20 dark:hover:bg-emerald-950/15 cursor-pointer'
              : 'border-stone-200/80 dark:border-stone-800'
          }`}
          title="View Productivity Score & Analytics Dashboard"
        >
          <div className="flex items-center justify-between text-stone-500 dark:text-stone-400">
            <span className="text-xs font-medium group-hover:text-emerald-700 dark:group-hover:text-emerald-400 transition-colors truncate">
              Productivity
            </span>
            <TrendingUp className="w-3.5 h-3.5 text-emerald-500 shrink-0" aria-hidden="true" />
          </div>
          <div className="flex items-baseline gap-2 mt-1.5">
            <span className="text-2xl sm:text-3xl font-bold font-mono text-stone-900 dark:text-stone-100 tracking-tight tabular-nums">
              {productivityScore}%
            </span>
            <span className="text-xs font-semibold text-emerald-700 dark:text-emerald-400">
              {productivityGrade}
            </span>
          </div>
          <span className="text-[11px] text-stone-500 dark:text-stone-400 truncate mt-1">
            Daily performance
          </span>
        </div>

        {/* 2. Focus Time Today */}
        <div
          id="stat-focus-time"
          role={onOpenFocus ? 'button' : undefined}
          tabIndex={onOpenFocus ? 0 : undefined}
          aria-label={`Focus time today ${focusMinutesToday} minutes. Open Zen Focus Mode.`}
          onClick={onOpenFocus}
          onKeyDown={handleCardKeyDown(onOpenFocus)}
          className={`group bg-white dark:bg-stone-900 rounded-2xl p-4 border shadow-2xs flex flex-col justify-between transition-colors duration-150 min-h-[108px] sm:min-h-[116px] focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-emerald-500 ${
            onOpenFocus
              ? 'border-stone-200/80 dark:border-stone-800 hover:border-emerald-500/60 dark:hover:border-emerald-500/50 hover:bg-emerald-50/20 dark:hover:bg-emerald-950/15 cursor-pointer'
              : 'border-stone-200/80 dark:border-stone-800'
          }`}
          title="Launch Unified Zen Focus Mode"
        >
          <div className="flex items-center justify-between text-stone-500 dark:text-stone-400">
            <span className="text-xs font-medium group-hover:text-emerald-700 dark:group-hover:text-emerald-400 transition-colors truncate">
              Focus Today
            </span>
            <Timer className="w-3.5 h-3.5 text-emerald-500 shrink-0" aria-hidden="true" />
          </div>
          <div className="flex items-baseline gap-1.5 mt-1.5">
            <span className="text-2xl sm:text-3xl font-bold font-mono text-stone-900 dark:text-stone-100 tracking-tight tabular-nums">
              {focusMinutesToday >= 60
                ? `${Math.floor(focusMinutesToday / 60)}h ${focusMinutesToday % 60}m`
                : `${focusMinutesToday}m`}
            </span>
          </div>
          <span className="text-[11px] text-stone-500 dark:text-stone-400 truncate mt-1">
            Deep work logged
          </span>
        </div>

        {/* 3. Current Streak */}
        <div
          id="stat-current-streak"
          role={onOpenStreakModal ? 'button' : undefined}
          tabIndex={onOpenStreakModal ? 0 : undefined}
          aria-label={`Current streak ${stats.currentStreak} days. Manage streak and freezes.`}
          onClick={() => {
            triggerCardPop('current');
            onOpenStreakModal?.();
          }}
          onKeyDown={handleCardKeyDown(() => {
            triggerCardPop('current');
            onOpenStreakModal?.();
          })}
          onAnimationEnd={(e) => {
            if (e.animationName === 'streak-badge-pop') {
              setPoppedCard((prev) => (prev === 'current' ? null : prev));
            }
          }}
          className={`streak-badge-interactive-subtle group rounded-2xl p-4 border shadow-2xs flex flex-col justify-between min-h-[108px] sm:min-h-[116px] cursor-pointer focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-orange-500 ${
            poppedCard === 'current' ? 'streak-badge-pop' : ''
          } ${
            isInGrace
              ? 'bg-rose-50/90 dark:bg-rose-950/45 border-rose-400 dark:border-rose-600'
              : isAtRisk
              ? 'bg-amber-50/80 dark:bg-amber-950/40 border-amber-300 dark:border-amber-700/80'
              : isFrozen
              ? 'bg-sky-50/80 dark:bg-sky-950/40 border-sky-300 dark:border-sky-700/80'
              : 'bg-white dark:bg-stone-900 border-stone-200/80 dark:border-stone-800 hover:border-orange-500/50 hover:bg-orange-50/15 dark:hover:bg-orange-950/15'
          }`}
          title="Streak & Protection — Click to view and manage"
        >
          <div className="flex items-center justify-between text-stone-500 dark:text-stone-400">
            <span className="text-xs font-medium group-hover:text-orange-600 dark:group-hover:text-orange-400 transition-colors truncate">
              Streak
            </span>
            <div className="flex items-center gap-1 shrink-0">
              {isInGrace && <AlertTriangle className="streak-badge-icon w-3.5 h-3.5 text-rose-500" aria-hidden="true" />}
              {!isInGrace && isAtRisk && <AlertTriangle className="streak-badge-icon w-3.5 h-3.5 text-amber-500" aria-hidden="true" />}
              {isFrozen && <Snowflake className="streak-badge-icon w-3.5 h-3.5 text-sky-500" aria-hidden="true" />}
              <Flame className="streak-badge-icon w-3.5 h-3.5 text-orange-500 fill-orange-500" aria-hidden="true" />
            </div>
          </div>
          <div className="flex items-baseline gap-1.5 mt-1.5">
            <span
              className={`text-2xl sm:text-3xl font-bold font-mono tracking-tight tabular-nums ${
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
            <span className="text-xs text-stone-500 dark:text-stone-400 font-medium">days</span>
          </div>
          <div className="space-y-1.5 mt-1">
            <div className="h-1 w-full rounded-full bg-stone-200/70 dark:bg-stone-800 overflow-hidden">
              <div
                className={`h-full rounded-full transition-all duration-200 ${
                  isInGrace ? 'bg-rose-500' : isFrozen ? 'bg-sky-500' : 'bg-orange-500'
                } ${milestone.progressPercent === 0 ? 'w-0' : ''}`}
                style={
                  milestone.progressPercent > 0
                    ? { width: `${milestone.progressPercent}%` }
                    : undefined
                }
              />
            </div>
            <div className="flex items-center justify-between text-[11px] text-stone-500 dark:text-stone-400">
              <span className={isInGrace ? 'text-rose-600 dark:text-rose-400 font-semibold' : ''}>
                {isInGrace ? 'Ends tomorrow' : isAtRisk ? 'At risk' : isFrozen ? 'Frozen' : stats.currentStreak > 0 ? 'Active' : 'No streak'}
              </span>
              <span className="font-mono tabular-nums" title={`${availableFreezes} streak freeze(s) available`}>
                {availableFreezes} freeze
              </span>
            </div>
          </div>
        </div>

        {/* 4. Completed Today */}
        <div
          id="stat-completed-today"
          className="bg-white dark:bg-stone-900 rounded-2xl p-4 border border-stone-200/80 dark:border-stone-800 shadow-2xs flex flex-col justify-between min-h-[108px] sm:min-h-[116px] transition-colors"
        >
          <div className="flex items-center justify-between text-stone-500 dark:text-stone-400">
            <span className="text-xs font-medium truncate">Done Today</span>
            <CheckCircle2 className="w-3.5 h-3.5 text-emerald-500 shrink-0" aria-hidden="true" />
          </div>
          <div className="flex items-baseline gap-1.5 mt-1.5">
            <span className="text-2xl sm:text-3xl font-bold font-mono text-stone-900 dark:text-stone-100 tracking-tight tabular-nums">
              {stats.completedToday}
            </span>
            <span className="text-xs text-stone-500 dark:text-stone-400 font-medium">items</span>
          </div>
          <span className="text-[11px] text-stone-500 dark:text-stone-400 truncate mt-1">
            Tasks &amp; habits done
          </span>
        </div>

        {/* 5. Completed This Week / Weekly Review */}
        <div
          id="stat-completed-week"
          role={onOpenWeeklyReview ? 'button' : undefined}
          tabIndex={onOpenWeeklyReview ? 0 : undefined}
          aria-label={`Completed this week ${stats.completedThisWeek} items. Open weekly review.`}
          onClick={onOpenWeeklyReview}
          onKeyDown={handleCardKeyDown(onOpenWeeklyReview)}
          className={`group bg-white dark:bg-stone-900 rounded-2xl p-4 border shadow-2xs flex flex-col justify-between transition-colors duration-150 min-h-[108px] sm:min-h-[116px] focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-emerald-500 ${
            onOpenWeeklyReview
              ? 'border-stone-200/80 dark:border-stone-800 hover:border-indigo-500/50 dark:hover:border-indigo-500/40 hover:bg-indigo-50/15 dark:hover:bg-indigo-950/15 cursor-pointer'
              : 'border-stone-200/80 dark:border-stone-800'
          }`}
          title="Open Weekly Productivity Review"
        >
          <div className="flex items-center justify-between text-stone-500 dark:text-stone-400">
            <span className="text-xs font-medium group-hover:text-indigo-600 dark:group-hover:text-indigo-400 transition-colors truncate">
              This Week
            </span>
            <Calendar className="w-3.5 h-3.5 text-indigo-500 shrink-0" aria-hidden="true" />
          </div>
          <div className="flex items-baseline gap-1.5 mt-1.5">
            <span className="text-2xl sm:text-3xl font-bold font-mono text-stone-900 dark:text-stone-100 tracking-tight tabular-nums">
              {stats.completedThisWeek}
            </span>
            <span className="text-xs text-stone-500 dark:text-stone-400 font-medium">items</span>
          </div>
          <span className="text-[11px] text-stone-500 dark:text-stone-400 truncate mt-1">
            Trailing 7 days
          </span>
        </div>

        {/* 6. Longest Streak */}
        <div
          id="stat-longest-streak"
          onClick={() => triggerCardPop('longest')}
          onAnimationEnd={(e) => {
            if (e.animationName === 'streak-badge-pop') {
              setPoppedCard((prev) => (prev === 'longest' ? null : prev));
            }
          }}
          className={`streak-badge-interactive-subtle group bg-white dark:bg-stone-900 rounded-2xl p-4 border border-stone-200/80 dark:border-stone-800 hover:border-amber-400/50 hover:bg-amber-50/15 dark:hover:bg-amber-950/15 shadow-2xs flex flex-col justify-between min-h-[108px] sm:min-h-[116px] cursor-default ${
            poppedCard === 'longest' ? 'streak-badge-pop' : ''
          }`}
        >
          <div className="flex items-center justify-between text-stone-500 dark:text-stone-400">
            <span className="text-xs font-medium group-hover:text-amber-600 dark:group-hover:text-amber-400 transition-colors truncate">
              All-Time Best
            </span>
            <Trophy className="streak-badge-icon w-3.5 h-3.5 text-amber-500 shrink-0" aria-hidden="true" />
          </div>
          <div className="flex items-baseline gap-1.5 mt-1.5">
            <span className="text-2xl sm:text-3xl font-bold font-mono text-stone-900 dark:text-stone-100 tracking-tight tabular-nums">
              {stats.longestStreak}
            </span>
            <span className="text-xs text-stone-500 dark:text-stone-400 font-medium">days</span>
          </div>
          <span className="text-[11px] text-stone-500 dark:text-stone-400 truncate mt-1">
            Personal record
          </span>
        </div>

        {/* 7. Most Consistent Habit */}
        <div
          id="stat-top-habit"
          className="bg-white dark:bg-stone-900 rounded-2xl p-4 border border-stone-200/80 dark:border-stone-800 shadow-2xs flex flex-col justify-between col-span-2 sm:col-span-2 lg:col-span-1 min-h-[108px] sm:min-h-[116px] transition-colors"
        >
          <div className="flex items-center justify-between text-stone-500 dark:text-stone-400">
            <span className="text-xs font-medium truncate">Top Habit</span>
            <Award className="w-3.5 h-3.5 text-violet-500 shrink-0" aria-hidden="true" />
          </div>
          {stats.mostConsistentHabit ? (
            <div className="truncate mt-1.5">
              <p
                className="text-xs sm:text-sm font-semibold text-stone-900 dark:text-stone-100 truncate"
                title={stats.mostConsistentHabit.name}
              >
                {stats.mostConsistentHabit.name}
              </p>
              <p className="text-[11px] font-mono text-emerald-700 dark:text-emerald-400 font-medium mt-0.5 truncate tabular-nums">
                {stats.mostConsistentHabit.completionCount} checks
              </p>
            </div>
          ) : (
            <span className="text-xs text-stone-500 dark:text-stone-400 mt-1.5">Tracking started</span>
          )}
          <span className="text-[11px] text-stone-500 dark:text-stone-400 truncate mt-1">
            Highest frequency
          </span>
        </div>
      </section>
    </div>
  );
});

StatsBanner.displayName = 'StatsBanner';
