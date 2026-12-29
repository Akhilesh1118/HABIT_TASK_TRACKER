import React, { useEffect, useState } from 'react';
import {
  Flame,
  X,
  AlertTriangle,
  Snowflake,
  RotateCcw,
  Check,
  ArrowRight,
  ShieldAlert,
  CheckCircle2,
  ChevronDown,
  ChevronUp,
} from 'lucide-react';
import { StreakStatusInfo } from '../types';
import { storageService } from '../services/storageService';
import { triggerConfetti, playCelebrationFanfare } from '../utils/celebration';
import { getNextStreakMilestone } from './habitHelpers';

interface StreakProtectionModalProps {
  isOpen: boolean;
  onClose: () => void;
  todayDate: string;
  onStreakUpdated?: () => void;
  onGoToTasks?: () => void;
}

const DAY_STATUS_LABELS: Record<string, string> = {
  completed: 'Completed — kept your streak going',
  recovered: 'Recovered bridge day',
  frozen: 'Protected by Streak Freeze',
  pending: 'Pending today — finish 1 task or habit',
  missed: 'No qualifying completion recorded',
};

export const StreakProtectionModal: React.FC<StreakProtectionModalProps> = ({
  isOpen,
  onClose,
  todayDate,
  onStreakUpdated,
  onGoToTasks,
}) => {
  const [refreshNonce, setRefreshNonce] = useState(0);
  const [isFlamePopping, setIsFlamePopping] = useState(false);
  const [poppedDayDate, setPoppedDayDate] = useState<string | null>(null);
  const [selectedDayDate, setSelectedDayDate] = useState<string | null>(null);
  const [showRules, setShowRules] = useState(false);
  const [actionMessage, setActionMessage] = useState<{
    type: 'success' | 'error';
    text: string;
  } | null>(null);

  const pulseFlame = () => {
    setIsFlamePopping(false);
    if (typeof window !== 'undefined' && typeof window.requestAnimationFrame === 'function') {
      window.requestAnimationFrame(() => setIsFlamePopping(true));
    } else {
      setIsFlamePopping(true);
    }
  };

  const pulseDay = (date: string) => {
    setPoppedDayDate(null);
    if (typeof window !== 'undefined' && typeof window.requestAnimationFrame === 'function') {
      window.requestAnimationFrame(() => setPoppedDayDate(date));
    } else {
      setPoppedDayDate(date);
    }
  };

  useEffect(() => {
    if (!isOpen) {
      setActionMessage(null);
      setSelectedDayDate(null);
      return;
    }
    const handleKeyDown = (e: KeyboardEvent) => {
      if (e.key === 'Escape') {
        onClose();
      }
    };
    const handleStreakSync = () => {
      setRefreshNonce((n) => n + 1);
    };
    window.addEventListener('keydown', handleKeyDown);
    window.addEventListener('habits:streak_protection_updated', handleStreakSync);
    window.addEventListener('tracker:data_modified', handleStreakSync);
    return () => {
      window.removeEventListener('keydown', handleKeyDown);
      window.removeEventListener('habits:streak_protection_updated', handleStreakSync);
      window.removeEventListener('tracker:data_modified', handleStreakSync);
    };
  }, [isOpen, onClose]);

  if (!isOpen) return null;

  void refreshNonce;
  const streakStatus: StreakStatusInfo = storageService.getStreakStatus(todayDate);
  const recentDays = storageService.getRecentStreakDays(todayDate, 7);
  const milestoneHorizon = getNextStreakMilestone(streakStatus.currentStreak);
  const inspectedDay = selectedDayDate
    ? recentDays.find((d) => d.date === selectedDayDate)
    : recentDays[recentDays.length - 1];

  const handleEquipFreeze = () => {
    const res = storageService.equipStreakFreeze(todayDate);
    if (res.success) {
      setActionMessage({
        type: 'success',
        text: `Streak Freeze equipped for today (${todayDate}). Your streak is protected through midnight.`,
      });
      setRefreshNonce((n) => n + 1);
      onStreakUpdated?.();
    } else {
      setActionMessage({
        type: 'error',
        text: res.error || 'Could not equip streak freeze.',
      });
    }
  };

  const handleUnequipFreeze = () => {
    const res = storageService.unequipStreakFreeze(todayDate);
    if (res.success) {
      setActionMessage({
        type: 'success',
        text: 'Streak Freeze removed and returned to your bank.',
      });
      setRefreshNonce((n) => n + 1);
      onStreakUpdated?.();
    } else {
      setActionMessage({
        type: 'error',
        text: res.error || 'Could not remove streak freeze.',
      });
    }
  };

  const handleRecoverStreak = () => {
    const res = storageService.recoverBrokenStreak(todayDate);
    if (res.success) {
      triggerConfetti(120, 2800);
      playCelebrationFanfare();
      setActionMessage({
        type: 'success',
        text: `Streak restored to ${res.newStreak} ${res.newStreak === 1 ? 'day' : 'days'}.`,
      });
      setRefreshNonce((n) => n + 1);
      onStreakUpdated?.();
    } else {
      setActionMessage({
        type: 'error',
        text: res.error || 'Cannot recover streak right now.',
      });
    }
  };

  const handleGoToTasks = () => {
    onClose();
    onGoToTasks?.();
  };

  const statusMeta = streakStatus.isInGracePeriod
    ? {
        label: '1-Day Grace Active — Ends Tomorrow',
        toneClass: 'text-rose-600 dark:text-rose-400',
        surfaceClass:
          'bg-rose-50/70 dark:bg-rose-950/30 border-rose-200 dark:border-rose-900/70',
        icon: <ShieldAlert className="w-4 h-4 text-rose-600 dark:text-rose-400 shrink-0" aria-hidden="true" />,
      }
    : streakStatus.isTodayFrozen
    ? {
        label: 'Protected by Streak Freeze',
        toneClass: 'text-sky-700 dark:text-sky-400',
        surfaceClass:
          'bg-sky-50/70 dark:bg-sky-950/30 border-sky-200 dark:border-sky-900/70',
        icon: <Snowflake className="w-4 h-4 text-sky-600 dark:text-sky-400 shrink-0" aria-hidden="true" />,
      }
    : streakStatus.isAtRisk
    ? {
        label: 'Today pending — complete 1 task',
        toneClass: 'text-amber-700 dark:text-amber-400',
        surfaceClass:
          'bg-amber-50/70 dark:bg-amber-950/25 border-amber-200 dark:border-amber-900/60',
        icon: <AlertTriangle className="w-4 h-4 text-amber-600 dark:text-amber-400 shrink-0" aria-hidden="true" />,
      }
    : streakStatus.isTodayActive
    ? {
        label: 'Active & safe for today',
        toneClass: 'text-emerald-700 dark:text-emerald-400',
        surfaceClass:
          'bg-stone-50/80 dark:bg-stone-800/45 border-stone-200/80 dark:border-stone-800',
        icon: <CheckCircle2 className="w-4 h-4 text-emerald-600 dark:text-emerald-400 shrink-0" aria-hidden="true" />,
      }
    : {
        label: 'No active streak yet',
        toneClass: 'text-stone-600 dark:text-stone-400',
        surfaceClass:
          'bg-stone-50/80 dark:bg-stone-800/45 border-stone-200/80 dark:border-stone-800',
        icon: <Flame className="w-4 h-4 text-orange-500 shrink-0" aria-hidden="true" />,
      };

  return (
    <div
      className="fixed inset-0 z-50 flex items-center justify-center p-3 sm:p-6 bg-stone-950/70 backdrop-blur-xs overflow-y-auto"
      onClick={onClose}
      role="dialog"
      aria-modal="true"
      aria-labelledby="streak-modal-title"
    >
      <div
        id="streak-protection-modal"
        onClick={(e) => e.stopPropagation()}
        className="bg-white dark:bg-stone-900 text-stone-900 dark:text-stone-100 rounded-2xl border border-stone-200 dark:border-stone-800 shadow-2xl max-w-lg w-full overflow-hidden flex flex-col my-auto max-h-[92vh]"
      >
        {/* Header */}
        <div className="flex items-center justify-between px-6 sm:px-7 py-5 border-b border-stone-200/80 dark:border-stone-800">
          <div className="flex items-center gap-3.5 min-w-0">
            <button
              type="button"
              onClick={pulseFlame}
              onAnimationEnd={(e) => {
                if (e.animationName === 'streak-badge-pop') {
                  setIsFlamePopping(false);
                }
              }}
              aria-label="Daily streak badge"
              className={`streak-badge-interactive w-10 h-10 rounded-xl bg-orange-500/10 dark:bg-orange-500/15 border border-orange-500/20 flex items-center justify-center text-orange-600 dark:text-orange-400 shrink-0 cursor-pointer focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-orange-500 ${
                isFlamePopping ? 'streak-badge-pop' : ''
              }`}
            >
              <Flame className="streak-badge-icon w-5 h-5 fill-orange-500 text-orange-500" aria-hidden="true" />
            </button>
            <div className="min-w-0">
              <h2
                id="streak-modal-title"
                className="text-lg font-bold tracking-tight text-stone-900 dark:text-stone-100 leading-tight"
              >
                Daily Streak
              </h2>
              <p className="text-xs text-stone-500 dark:text-stone-400 mt-0.5 truncate">
                Consistency log and safeguards
              </p>
            </div>
          </div>

          <button
            type="button"
            onClick={onClose}
            className="p-2 text-stone-400 hover:text-stone-700 dark:hover:text-stone-200 hover:bg-stone-100 dark:hover:bg-stone-800 rounded-xl transition-colors cursor-pointer shrink-0 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-emerald-500"
            aria-label="Close streak modal"
          >
            <X className="w-5 h-5" aria-hidden="true" />
          </button>
        </div>

        {/* Body */}
        <div className="px-6 sm:px-7 py-6 overflow-y-auto space-y-7">
          {actionMessage && (
            <div
              role="status"
              aria-live="polite"
              className={`px-4 py-3 rounded-xl text-xs border flex items-center justify-between gap-3 ${
                actionMessage.type === 'success'
                  ? 'bg-emerald-50 dark:bg-emerald-950/40 text-emerald-900 dark:text-emerald-200 border-emerald-200 dark:border-emerald-800'
                  : 'bg-rose-50 dark:bg-rose-950/40 text-rose-900 dark:text-rose-200 border-rose-200 dark:border-rose-800'
              }`}
            >
              <span className="font-medium leading-relaxed">{actionMessage.text}</span>
              <button
                type="button"
                onClick={() => setActionMessage(null)}
                className="text-stone-400 hover:text-stone-700 dark:hover:text-stone-200 cursor-pointer shrink-0 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-emerald-500 rounded"
                aria-label="Dismiss message"
              >
                <X className="w-3.5 h-3.5" aria-hidden="true" />
              </button>
            </div>
          )}

          {/* 1. Primary Streak Anchor */}
          <div className={`p-5 sm:p-6 rounded-2xl border ${statusMeta.surfaceClass}`}>
            <div className="flex items-start justify-between gap-4">
              <div>
                <div className="flex items-baseline gap-2.5">
                  <span
                    id="streak-modal-current-count"
                    className="text-4xl sm:text-5xl font-extrabold font-mono tabular-nums tracking-tight text-stone-900 dark:text-stone-50 leading-none"
                  >
                    {streakStatus.currentStreak}
                  </span>
                  <span className="text-sm font-medium text-stone-500 dark:text-stone-400">
                    day streak
                  </span>
                </div>

                <div className="flex items-center gap-1.5 mt-3">
                  {statusMeta.icon}
                  <span className={`text-xs font-semibold ${statusMeta.toneClass}`}>
                    {statusMeta.label}
                  </span>
                </div>
              </div>

              {streakStatus.isInGracePeriod && onGoToTasks && (
                <button
                  type="button"
                  onClick={handleGoToTasks}
                  className="px-3.5 py-2 rounded-xl text-xs font-semibold bg-rose-600 hover:bg-rose-700 text-white transition-colors inline-flex items-center gap-1.5 whitespace-nowrap shrink-0 cursor-pointer focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-rose-500"
                >
                  <span>Complete Task</span>
                  <ArrowRight className="w-3.5 h-3.5" aria-hidden="true" />
                </button>
              )}
            </div>

            <p className="text-xs sm:text-[13px] text-stone-600 dark:text-stone-300 leading-relaxed mt-3.5">
              {streakStatus.riskMessage}
            </p>

            {/* Quiet Next Milestone Progress Line */}
            <div className="mt-5 pt-4 border-t border-stone-200/70 dark:border-stone-700/70">
              <div className="flex items-baseline justify-between text-[11px] mb-1.5">
                <span className="text-stone-600 dark:text-stone-300 font-medium">
                  {milestoneHorizon.reachedAll
                    ? 'All milestone tiers reached'
                    : `Next milestone: ${milestoneHorizon.nextTarget} days`}
                </span>
                <span className="font-mono tabular-nums text-stone-500 dark:text-stone-400">
                  {milestoneHorizon.reachedAll
                    ? '30d+'
                    : `${milestoneHorizon.daysRemaining}d remaining`}
                </span>
              </div>
              <div className="h-1.5 w-full rounded-full bg-stone-200/70 dark:bg-stone-700/60 overflow-hidden">
                <div
                  className={`h-full rounded-full bg-emerald-500 transition-all duration-200 ${
                    milestoneHorizon.progressPercent === 0 ? 'w-0' : ''
                  }`}
                  style={
                    milestoneHorizon.progressPercent > 0
                      ? { width: `${milestoneHorizon.progressPercent}%` }
                      : undefined
                  }
                />
              </div>
            </div>

            {/* Key Metrics */}
            <div className="grid grid-cols-3 gap-4 mt-5 pt-4 border-t border-stone-200/70 dark:border-stone-700/70">
              <div>
                <span className="block text-[11px] font-medium text-stone-500 dark:text-stone-400">
                  Current
                </span>
                <span className="block text-base font-bold font-mono tabular-nums text-stone-900 dark:text-stone-100 mt-0.5">
                  {streakStatus.currentStreak}d
                </span>
              </div>
              <div>
                <span className="block text-[11px] font-medium text-stone-500 dark:text-stone-400">
                  All-Time Best
                </span>
                <span className="block text-base font-bold font-mono tabular-nums text-stone-900 dark:text-stone-100 mt-0.5">
                  {streakStatus.longestStreak}d
                </span>
              </div>
              <div>
                <span className="block text-[11px] font-medium text-stone-500 dark:text-stone-400">
                  Done Today
                </span>
                <span className="block text-base font-bold font-mono tabular-nums text-stone-900 dark:text-stone-100 mt-0.5">
                  {streakStatus.todayCompletedCount}
                </span>
              </div>
            </div>
          </div>

          {/* 2. Interactive Last 7 Days Strip */}
          <div>
            <div className="flex items-center justify-between gap-2 mb-3.5">
              <h3 className="text-xs font-semibold text-stone-900 dark:text-stone-100">
                Last 7 Days
              </h3>
              <div className="flex items-center gap-1.5 text-[11px] text-stone-500 dark:text-stone-400">
                <span>Done</span>
                <span aria-hidden="true">·</span>
                <span>Frozen</span>
                {recentDays.some((d) => d.status === 'recovered') && (
                  <>
                    <span aria-hidden="true">·</span>
                    <span>Recovered</span>
                  </>
                )}
                <span aria-hidden="true">·</span>
                <span>Missed</span>
              </div>
            </div>

            <div className="grid grid-cols-7 gap-2" role="group" aria-label="Inspect last 7 streak days">
              {recentDays.map((day) => {
                const isDone = day.status === 'completed';
                const isRecovered = day.status === 'recovered';
                const isFrozen = day.status === 'frozen';
                const isPending = day.status === 'pending';
                const isSelected = inspectedDay?.date === day.date;

                return (
                  <button
                    key={day.date}
                    type="button"
                    aria-pressed={isSelected}
                    aria-label={`${day.date}: ${DAY_STATUS_LABELS[day.status] || day.status}`}
                    onClick={() => {
                      setSelectedDayDate(day.date);
                      if (isDone || isRecovered || isFrozen) {
                        pulseDay(day.date);
                      }
                    }}
                    className="flex flex-col items-center gap-1.5 cursor-pointer group focus-visible:outline-none"
                  >
                    <span
                      className={`text-[11px] font-medium ${
                        day.isToday
                          ? 'text-stone-900 dark:text-stone-100 font-semibold'
                          : 'text-stone-500 dark:text-stone-400'
                      }`}
                    >
                      {day.shortDay}
                    </span>

                    <div
                      onAnimationEnd={(e) => {
                        if (e.animationName === 'streak-badge-pop') {
                          setPoppedDayDate((prev) => (prev === day.date ? null : prev));
                        }
                      }}
                      className={`w-10 h-10 rounded-xl flex items-center justify-center transition-all border group-focus-visible:ring-2 group-focus-visible:ring-emerald-500 ${
                        isDone || isRecovered || isFrozen ? 'streak-day-badge' : ''
                      } ${poppedDayDate === day.date ? 'streak-badge-pop' : ''} ${
                        isSelected
                          ? 'ring-2 ring-emerald-500 ring-offset-2 ring-offset-white dark:ring-offset-stone-900'
                          : ''
                      } ${
                        isDone
                          ? 'bg-emerald-600 border-emerald-600 text-white'
                          : isRecovered
                          ? 'bg-teal-500/15 border-dashed border-teal-500 dark:border-teal-400 text-teal-700 dark:text-teal-300'
                          : isFrozen
                          ? 'bg-sky-500/15 border-sky-400 dark:border-sky-600 text-sky-600 dark:text-sky-400'
                          : isPending
                          ? 'bg-amber-50/70 dark:bg-amber-950/30 border-dashed border-amber-400 dark:border-amber-600 text-amber-700 dark:text-amber-300'
                          : 'bg-stone-100 dark:bg-stone-800/80 border-stone-200 dark:border-stone-700 text-stone-400 dark:text-stone-500'
                      }`}
                    >
                      {isDone ? (
                        <Check className="streak-badge-icon w-4 h-4 stroke-[2.5]" aria-hidden="true" />
                      ) : isRecovered ? (
                        <RotateCcw className="streak-badge-icon w-4 h-4" aria-hidden="true" />
                      ) : isFrozen ? (
                        <Snowflake className="streak-badge-icon w-4 h-4" aria-hidden="true" />
                      ) : (
                        <span className="text-xs font-mono tabular-nums font-medium">
                          {day.dayNum}
                        </span>
                      )}
                    </div>

                    <span className="text-[10px] font-mono tabular-nums text-stone-400 dark:text-stone-500">
                      {day.isToday ? 'Today' : day.dayNum}
                    </span>
                  </button>
                );
              })}
            </div>

            {inspectedDay && (
              <div
                id="streak-day-inspector"
                aria-live="polite"
                className="mt-4 pt-3 border-t border-stone-100 dark:border-stone-800/80 flex items-center justify-between gap-2 text-xs text-stone-600 dark:text-stone-300"
              >
                <span className="font-mono tabular-nums font-medium text-stone-900 dark:text-stone-100">
                  {inspectedDay.isToday ? `${inspectedDay.date} (Today)` : inspectedDay.date}
                </span>
                <span className="text-right truncate">
                  {DAY_STATUS_LABELS[inspectedDay.status] || inspectedDay.status}
                </span>
              </div>
            )}
          </div>

          {/* 3. Streak Safeguards */}
          <div className="border-t border-stone-200/80 dark:border-stone-800 pt-6 space-y-5">
            <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-3">
              <div className="min-w-0">
                <div className="flex items-center gap-2">
                  <Snowflake className="w-4 h-4 text-sky-600 dark:text-sky-400 shrink-0" aria-hidden="true" />
                  <h3 className="text-sm font-semibold text-stone-900 dark:text-stone-100">
                    Streak Freeze
                  </h3>
                </div>
                <p className="text-xs text-stone-500 dark:text-stone-400 mt-1 leading-relaxed">
                  <span className="font-mono tabular-nums text-stone-800 dark:text-stone-200 font-medium">
                    {streakStatus.availableFreezes} / {streakStatus.maxFreezes}
                  </span>{' '}
                  banked
                  <span aria-hidden="true" className="mx-1.5">·</span>
                  <span>
                    {streakStatus.isTodayFrozen
                      ? 'Equipped for today'
                      : 'Protects your streak for 1 missed day'}
                  </span>
                </p>
              </div>

              {streakStatus.isTodayFrozen ? (
                <button
                  type="button"
                  onClick={handleUnequipFreeze}
                  className="min-h-[40px] px-4 py-2 rounded-xl text-xs font-semibold bg-stone-200 hover:bg-stone-300 dark:bg-stone-800 dark:hover:bg-stone-700 text-stone-800 dark:text-stone-200 transition-colors whitespace-nowrap shrink-0 cursor-pointer self-start sm:self-auto focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-sky-500"
                >
                  Unequip Freeze
                </button>
              ) : (
                <button
                  type="button"
                  onClick={handleEquipFreeze}
                  disabled={streakStatus.availableFreezes <= 0}
                  className="min-h-[40px] px-4 py-2 rounded-xl text-xs font-semibold bg-sky-600 hover:bg-sky-700 disabled:opacity-50 disabled:cursor-not-allowed text-white transition-colors whitespace-nowrap shrink-0 cursor-pointer self-start sm:self-auto focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-sky-500"
                >
                  Equip for Today
                </button>
              )}
            </div>

            <div className="pt-5 border-t border-stone-200/70 dark:border-stone-800 flex flex-col sm:flex-row sm:items-center justify-between gap-3">
              <div className="min-w-0">
                <div className="flex items-center gap-2">
                  <RotateCcw className="w-4 h-4 text-stone-500 dark:text-stone-400 shrink-0" aria-hidden="true" />
                  <h3 className="text-sm font-semibold text-stone-900 dark:text-stone-100">
                    Streak Recovery
                  </h3>
                </div>
                <p className="text-xs text-stone-500 dark:text-stone-400 mt-1 leading-relaxed">
                  {streakStatus.isBrokenStreakDetected ? (
                    <>
                      Restore your{' '}
                      <span className="font-mono tabular-nums font-medium text-stone-800 dark:text-stone-200">
                        {streakStatus.brokenStreakDays}-day
                      </span>{' '}
                      streak
                      <span aria-hidden="true" className="mx-1.5">·</span>
                      <span className="font-mono tabular-nums">
                        {streakStatus.todayCompletedCount}/{streakStatus.requiredCompletedCount}
                      </span>{' '}
                      tasks completed today
                    </>
                  ) : (
                    'No broken streak to recover · Finish 2 tasks on a recovery day if a 2-day gap happens'
                  )}
                </p>
              </div>

              {streakStatus.canRecover && (
                <button
                  type="button"
                  onClick={handleRecoverStreak}
                  className="min-h-[40px] px-4 py-2 rounded-xl text-xs font-semibold bg-emerald-600 hover:bg-emerald-700 text-white transition-colors whitespace-nowrap shrink-0 cursor-pointer self-start sm:self-auto focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-emerald-500"
                >
                  Recover {streakStatus.brokenStreakDays}d Streak
                </button>
              )}
            </div>
          </div>

          {/* 4. Collapsible Rules Accordion */}
          <div className="border-t border-stone-200/80 dark:border-stone-800 pt-4">
            <button
              type="button"
              id="streak-rules-toggle-btn"
              aria-expanded={showRules}
              onClick={() => setShowRules((v) => !v)}
              className="w-full flex items-center justify-between text-xs font-medium text-stone-600 dark:text-stone-400 hover:text-stone-900 dark:hover:text-stone-200 transition-colors cursor-pointer py-1 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-emerald-500 rounded"
            >
              <span>How streak protection works</span>
              {showRules ? (
                <ChevronUp className="w-4 h-4 shrink-0" aria-hidden="true" />
              ) : (
                <ChevronDown className="w-4 h-4 shrink-0" aria-hidden="true" />
              )}
            </button>
            {showRules && (
              <p className="text-xs text-stone-500 dark:text-stone-400 leading-relaxed mt-2.5">
                Complete at least 1 task or habit daily to extend your streak. Missing 1 day activates a 1-day grace period; missing 2 consecutive days resets the streak to 0. Banked freezes shield 1 missed day without inflating your completed-day count.
              </p>
            )}
          </div>
        </div>

        {/* Footer */}
        <div className="px-6 sm:px-7 py-4 border-t border-stone-200/80 dark:border-stone-800 bg-stone-50/60 dark:bg-stone-900 flex items-center justify-between gap-2">
          <span className="text-xs font-mono tabular-nums text-stone-500 dark:text-stone-400">
            {todayDate}
          </span>
          <div className="flex items-center gap-2">
            {!streakStatus.isTodayActive && onGoToTasks && (
              <button
                type="button"
                onClick={handleGoToTasks}
                className="px-4 py-2 text-xs font-semibold text-emerald-700 dark:text-emerald-300 hover:bg-emerald-50 dark:hover:bg-emerald-950/40 rounded-xl transition-colors whitespace-nowrap cursor-pointer focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-emerald-500"
              >
                Go to Today&apos;s Tasks
              </button>
            )}
            <button
              type="button"
              onClick={onClose}
              className="px-4 py-2 text-xs font-semibold text-white dark:text-stone-950 bg-stone-900 dark:bg-stone-100 hover:bg-stone-800 dark:hover:bg-white rounded-xl transition-colors whitespace-nowrap cursor-pointer focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-emerald-500"
            >
              Close
            </button>
          </div>
        </div>
      </div>
    </div>
  );
};
