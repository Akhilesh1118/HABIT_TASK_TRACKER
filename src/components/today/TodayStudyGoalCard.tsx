import React, { useState, useEffect } from 'react';
import { Target, Check, Minus, Plus } from 'lucide-react';
import { storageService } from '../../services/storageService';
import {
  calculateDailyStudyGoalProgress,
  formatHoursMinutes,
  formatTargetHours,
} from '../../utils/todayExecution';

export interface TodayStudyGoalCardProps {
  todayDate: string;
  userId?: string;
  loggedSeconds: number;
  activeRunningSeconds?: number;
  isFocusRunning?: boolean;
  targetHours: number;
  onTargetChanged: (nextHours: number) => void;
}

const GOAL_PRESETS = [2, 4, 6, 8];

export const TodayStudyGoalCard: React.FC<TodayStudyGoalCardProps> = React.memo(({
  todayDate,
  userId,
  loggedSeconds,
  activeRunningSeconds = 0,
  isFocusRunning = false,
  targetHours,
  onTargetChanged,
}) => {
  const [isEditing, setIsEditing] = useState(false);
  const [draftHours, setDraftHours] = useState<string>(String(targetHours));

  useEffect(() => {
    if (!isEditing) {
      setDraftHours(String(targetHours));
    }
  }, [targetHours, isEditing]);

  const progress = calculateDailyStudyGoalProgress({
    loggedSeconds,
    activeRunningSeconds,
    targetHours,
  });

  const activeMins = activeRunningSeconds > 0 ? Math.max(1, Math.round(activeRunningSeconds / 60)) : 0;

  const applyGoal = (nextValue: number) => {
    if (!Number.isFinite(nextValue)) return;
    const saved = storageService.setDailyStudyTargetHours(nextValue, todayDate, userId);
    setDraftHours(String(saved));
    onTargetChanged(saved);
    setIsEditing(false);
  };

  const handleStep = (delta: number) => {
    const base = parseFloat(draftHours);
    const current = Number.isFinite(base) ? base : targetHours;
    const clamped = Math.max(1, Math.min(16, Math.round((current + delta) * 2) / 2));
    setDraftHours(String(clamped));
  };

  const handleSubmit = (e: React.FormEvent) => {
    e.preventDefault();
    const parsed = parseFloat(draftHours);
    if (!Number.isFinite(parsed)) return;
    applyGoal(parsed);
  };

  return (
    <section
      id="today-study-goal-card"
      aria-label="Daily study goal"
      className="bg-white dark:bg-stone-900 border border-stone-200/80 dark:border-stone-800 rounded-2xl p-4 sm:p-5 shadow-2xs space-y-3"
    >
      <div className="flex items-start justify-between gap-3">
        <div className="min-w-0">
          <div className="flex items-center gap-1.5 text-xs font-semibold text-stone-500 dark:text-stone-400">
            <Target className="w-3.5 h-3.5 text-emerald-600 dark:text-emerald-400 shrink-0" aria-hidden="true" />
            <span>Daily Study Goal</span>
          </div>
          <div className="mt-1 flex items-baseline gap-2 flex-wrap">
            <span
              data-testid="today-study-goal-logged"
              className="text-2xl font-bold tracking-tight font-mono tabular-nums text-stone-900 dark:text-stone-100"
            >
              {formatHoursMinutes(progress.loggedMinutes)}
            </span>
            <span className="text-xs font-medium font-mono tabular-nums text-stone-500 dark:text-stone-400">
              / {formatTargetHours(progress.targetHours)}
            </span>
          </div>
        </div>

        <button
          type="button"
          id="today-study-goal-edit-btn"
          onClick={() => setIsEditing((prev) => !prev)}
          className="min-h-[38px] sm:min-h-[34px] px-3 rounded-xl text-xs font-semibold text-stone-700 dark:text-stone-300 bg-stone-100 hover:bg-stone-200 dark:bg-stone-800 dark:hover:bg-stone-700 transition-colors cursor-pointer whitespace-nowrap shrink-0"
        >
          {isEditing ? 'Close' : 'Edit Goal'}
        </button>
      </div>

      {/* Live Progress Track */}
      <div className="space-y-1.5">
        <div
          role="progressbar"
          aria-valuenow={progress.percent}
          aria-valuemin={0}
          aria-valuemax={100}
          aria-label="Daily study hour progress"
          className="w-full h-2.5 bg-stone-100 dark:bg-stone-800 rounded-full overflow-hidden"
        >
          <div
            className={`h-full rounded-full transition-all duration-300 ${
              progress.isMet
                ? 'bg-emerald-600 dark:bg-emerald-400'
                : 'bg-sky-600 dark:bg-sky-400'
            }`}
            style={{ width: `${progress.percent}%` }}
          />
        </div>

        <div className="flex items-center justify-between gap-2 text-xs text-stone-600 dark:text-stone-400 tabular-nums flex-wrap">
          <span className="font-semibold">
            {progress.isMet ? (
              <span className="inline-flex items-center gap-1 text-emerald-700 dark:text-emerald-400">
                <Check className="w-3.5 h-3.5" aria-hidden="true" />
                Goal reached ({progress.percent}%)
              </span>
            ) : (
              <span>{formatHoursMinutes(progress.remainingMinutes)} left · {progress.percent}%</span>
            )}
          </span>
          {isFocusRunning && activeMins > 0 && (
            <span className="font-mono text-[11px] font-semibold text-emerald-700 dark:text-emerald-400">
              Live timer +{activeMins}m
            </span>
          )}
        </div>
      </div>

      {/* Inline Goal Editor */}
      {isEditing && (
        <form
          onSubmit={handleSubmit}
          className="pt-3 border-t border-stone-100 dark:border-stone-800 space-y-2.5"
        >
          <div className="flex items-center gap-2">
            <button
              type="button"
              onClick={() => handleStep(-0.5)}
              aria-label="Decrease daily goal by 30 minutes"
              className="min-w-[44px] min-h-[44px] sm:min-w-[38px] sm:min-h-[38px] rounded-xl border border-stone-200 dark:border-stone-700 bg-stone-50 dark:bg-stone-800 flex items-center justify-center text-stone-700 dark:text-stone-200 hover:bg-stone-100 dark:hover:bg-stone-700 cursor-pointer shrink-0"
            >
              <Minus className="w-4 h-4" />
            </button>
            <input
              type="number"
              min={1}
              max={16}
              step={0.5}
              value={draftHours}
              onChange={(e) => setDraftHours(e.target.value)}
              aria-label="Daily study target in hours"
              className="flex-1 min-w-0 min-h-[44px] sm:min-h-[38px] px-3 text-center text-sm font-mono font-bold tabular-nums bg-stone-50 dark:bg-stone-800 border border-stone-200 dark:border-stone-700 rounded-xl text-stone-900 dark:text-stone-100 focus:outline-none focus:ring-2 focus:ring-emerald-500/40"
            />
            <button
              type="button"
              onClick={() => handleStep(0.5)}
              aria-label="Increase daily goal by 30 minutes"
              className="min-w-[44px] min-h-[44px] sm:min-w-[38px] sm:min-h-[38px] rounded-xl border border-stone-200 dark:border-stone-700 bg-stone-50 dark:bg-stone-800 flex items-center justify-center text-stone-700 dark:text-stone-200 hover:bg-stone-100 dark:hover:bg-stone-700 cursor-pointer shrink-0"
            >
              <Plus className="w-4 h-4" />
            </button>
            <button
              type="submit"
              className="min-h-[44px] sm:min-h-[38px] px-4 rounded-xl text-xs font-bold bg-emerald-600 hover:bg-emerald-700 text-white cursor-pointer whitespace-nowrap shrink-0"
            >
              Save
            </button>
          </div>

          <div className="grid grid-cols-4 gap-1.5">
            {GOAL_PRESETS.map((preset) => (
              <button
                key={preset}
                type="button"
                onClick={() => applyGoal(preset)}
                className={`min-h-[38px] sm:min-h-[32px] rounded-lg text-xs font-mono font-semibold tabular-nums border transition-colors cursor-pointer ${
                  targetHours === preset
                    ? 'bg-stone-900 dark:bg-stone-100 text-white dark:text-stone-950 border-stone-900 dark:border-stone-100'
                    : 'bg-white dark:bg-stone-900 text-stone-600 dark:text-stone-300 border-stone-200 dark:border-stone-700 hover:bg-stone-50 dark:hover:bg-stone-800'
                }`}
              >
                {preset}h
              </button>
            ))}
          </div>
        </form>
      )}
    </section>
  );
});

TodayStudyGoalCard.displayName = 'TodayStudyGoalCard';
