import React, { useState } from 'react';
import {
  Flame,
  X,
  AlertTriangle,
  Snowflake,
  ShieldCheck,
  RotateCcw,
  CheckCircle2,
  Lock,
  HelpCircle,
  Calendar,
  Trophy,
  Target,
  Sparkles,
  Award,
  Clock,
  ArrowRight,
  ShieldAlert,
} from 'lucide-react';
import { StreakStatusInfo, StreakProtectionState, StreakTargetMilestone } from '../types';
import { storageService } from '../services/storageService';
import { triggerConfetti, playCelebrationFanfare } from '../utils/celebration';

interface StreakProtectionModalProps {
  isOpen: boolean;
  onClose: () => void;
  todayDate: string;
  onStreakUpdated?: () => void;
  onGoToTasks?: () => void;
}

export const StreakProtectionModal: React.FC<StreakProtectionModalProps> = ({
  isOpen,
  onClose,
  todayDate,
  onStreakUpdated,
  onGoToTasks,
}) => {
  const [activeTab, setActiveTab] = useState<'targets' | 'status' | 'freeze' | 'recovery' | 'rules'>('targets');
  const [actionMessage, setActionMessage] = useState<{ type: 'success' | 'error' | 'celebration'; text: string } | null>(null);
  const [celebratedTargetId, setCelebratedTargetId] = useState<string | null>(null);

  if (!isOpen) return null;

  const streakState: StreakProtectionState = storageService.getStreakProtectionState();
  const streakStatus: StreakStatusInfo = storageService.getStreakStatus(todayDate);

  const handleCelebrateTarget = (target: StreakTargetMilestone) => {
    setCelebratedTargetId(target.id);
    triggerConfetti(160, 3600);
    playCelebrationFanfare();
    setActionMessage({
      type: 'celebration',
      text: `🎉 Milestone Achieved! You conquered the ${target.title} (${target.targetDays}-day streak)! ${target.rewardText}`,
    });
  };

  const handleEquipFreeze = () => {
    const res = storageService.equipStreakFreeze(todayDate);
    if (res.success) {
      setActionMessage({
        type: 'success',
        text: `❄️ Streak Freeze equipped for today (${todayDate})! Your streak is protected from breaking at midnight.`,
      });
      if (onStreakUpdated) onStreakUpdated();
    } else {
      setActionMessage({
        type: 'error',
        text: res.error || 'Failed to equip streak freeze.',
      });
    }
  };

  const handleUnequipFreeze = () => {
    const res = storageService.unequipStreakFreeze(todayDate);
    if (res.success) {
      setActionMessage({
        type: 'success',
        text: 'Streak freeze removed and refunded to your inventory.',
      });
      if (onStreakUpdated) onStreakUpdated();
    } else {
      setActionMessage({
        type: 'error',
        text: res.error || 'Failed to unequip streak freeze.',
      });
    }
  };

  const handleRecoverStreak = () => {
    const res = storageService.recoverBrokenStreak(todayDate);
    if (res.success) {
      triggerConfetti(140, 3000);
      playCelebrationFanfare();
      setActionMessage({
        type: 'success',
        text: `🎉 Streak recovered! Your ${res.newStreak}-day streak is now officially restored.`,
      });
      if (onStreakUpdated) onStreakUpdated();
    } else {
      setActionMessage({
        type: 'error',
        text: res.error || 'Cannot recover streak at this time.',
      });
    }
  };

  const handleSaveStreakClick = () => {
    onClose();
    if (onGoToTasks) {
      onGoToTasks();
    }
  };

  return (
    <div className="fixed inset-0 z-50 flex items-center justify-center p-3 sm:p-4 bg-stone-950/75 backdrop-blur-xs overflow-y-auto">
      <div
        id="streak-protection-modal"
        className="bg-white dark:bg-stone-900 rounded-3xl border border-stone-200 dark:border-stone-800 shadow-2xl max-w-2xl w-full overflow-hidden flex flex-col my-auto max-h-[92vh] animate-in fade-in zoom-in-95 duration-150"
      >
        {/* Header */}
        <div className="flex items-center justify-between p-4 sm:p-5 border-b border-stone-100 dark:border-stone-800 bg-gradient-to-r from-orange-50/70 via-white to-amber-50/40 dark:from-stone-900 dark:via-stone-850 dark:to-stone-900">
          <div className="flex items-center space-x-3">
            <div className="w-10 h-10 rounded-2xl bg-gradient-to-br from-orange-500 to-amber-600 flex items-center justify-center text-white shadow-md shadow-orange-500/20">
              <Flame className="w-6 h-6 fill-white" />
            </div>
            <div>
              <div className="flex items-center gap-2">
                <h2 className="text-lg sm:text-xl font-black text-stone-900 dark:text-stone-100 leading-tight tracking-tight">
                  Streak Engine & Targets
                </h2>
                {streakStatus.isInGracePeriod && (
                  <span className="px-2 py-0.5 rounded text-[10px] font-black uppercase tracking-wider bg-rose-600 text-white animate-pulse">
                    Danger Alert
                  </span>
                )}
              </div>
              <p className="text-xs text-stone-500 dark:text-stone-400 mt-0.5">
                7/15/30-day targets, 1-day grace safeguards & consistency milestones
              </p>
            </div>
          </div>
          <button
            onClick={onClose}
            className="p-2 text-stone-400 hover:text-stone-700 dark:hover:text-stone-200 hover:bg-stone-100 dark:hover:bg-stone-800 rounded-xl transition-colors cursor-pointer"
            aria-label="Close modal"
          >
            <X className="w-5 h-5" />
          </button>
        </div>

        {/* ===================================================================== */}
        {/* CRITICAL DANGER ALERT BANNER (1-DAY GRACE ACTIVE)                      */}
        {/* ===================================================================== */}
        {streakStatus.isInGracePeriod && (
          <div
            id="streak-danger-popup"
            className="mx-4 sm:mx-6 mt-4 p-4 rounded-2xl bg-gradient-to-r from-rose-950/90 via-red-900/90 to-rose-950/90 text-white border-2 border-rose-500/80 shadow-lg shadow-rose-950/40 animate-pulse"
          >
            <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-3">
              <div className="flex items-start space-x-3">
                <div className="w-9 h-9 rounded-xl bg-rose-500/30 border border-rose-400/50 flex items-center justify-center shrink-0 mt-0.5">
                  <ShieldAlert className="w-5 h-5 text-rose-300" />
                </div>
                <div>
                  <div className="flex items-center gap-2">
                    <span className="text-xs font-black uppercase tracking-wider text-rose-300">
                      ⚠️ Critical Warning
                    </span>
                    <span className="text-[10px] bg-rose-500 text-white font-extrabold px-1.5 py-0.2 rounded">
                      Ends Tomorrow
                    </span>
                  </div>
                  <h3 className="text-sm sm:text-base font-bold text-white mt-0.5">
                    Your {streakStatus.currentStreak}-Day Streak Will End Tomorrow!
                  </h3>
                  <p className="text-xs text-rose-100/90 mt-1 leading-relaxed">
                    You missed completing tasks yesterday. Our 1-Day Grace Rule protected your streak today, but if you do not complete at least 1 task before 23:59 IST, your streak breaks and restarts from 0!
                  </p>
                </div>
              </div>
              <button
                type="button"
                onClick={handleSaveStreakClick}
                className="px-4 py-2.5 rounded-xl text-xs font-bold bg-white hover:bg-rose-50 text-rose-900 shadow-md transition-all shrink-0 flex items-center justify-center space-x-1.5 cursor-pointer self-start sm:self-auto"
              >
                <span>Complete Task Now</span>
                <ArrowRight className="w-3.5 h-3.5" />
              </button>
            </div>
          </div>
        )}

        {/* Navigation Tabs */}
        <div className="flex border-b border-stone-100 dark:border-stone-800 px-4 pt-2 bg-stone-50/70 dark:bg-stone-850 text-xs font-semibold overflow-x-auto gap-2">
          <button
            id="tab-streak-targets"
            onClick={() => setActiveTab('targets')}
            className={`pb-2.5 px-3 border-b-2 transition-colors whitespace-nowrap flex items-center space-x-1.5 cursor-pointer ${
              activeTab === 'targets'
                ? 'border-orange-600 text-orange-700 dark:text-orange-400 font-bold'
                : 'border-transparent text-stone-500 dark:text-stone-400 hover:text-stone-800 dark:hover:text-stone-200'
            }`}
          >
            <Target className="w-3.5 h-3.5 text-orange-500" />
            <span>Targets (7, 15, 30 Days)</span>
          </button>
          <button
            id="tab-streak-status"
            onClick={() => setActiveTab('status')}
            className={`pb-2.5 px-3 border-b-2 transition-colors whitespace-nowrap flex items-center space-x-1.5 cursor-pointer ${
              activeTab === 'status'
                ? 'border-orange-600 text-orange-700 dark:text-orange-400 font-bold'
                : 'border-transparent text-stone-500 dark:text-stone-400 hover:text-stone-800 dark:hover:text-stone-200'
            }`}
          >
            <Flame className="w-3.5 h-3.5 text-orange-500" />
            <span>Current Status</span>
          </button>
          <button
            id="tab-streak-freeze"
            onClick={() => setActiveTab('freeze')}
            className={`pb-2.5 px-3 border-b-2 transition-colors whitespace-nowrap flex items-center space-x-1.5 cursor-pointer ${
              activeTab === 'freeze'
                ? 'border-sky-600 text-sky-700 dark:text-sky-400 font-bold'
                : 'border-transparent text-stone-500 dark:text-stone-400 hover:text-stone-800 dark:hover:text-stone-200'
            }`}
          >
            <Snowflake className="w-3.5 h-3.5 text-sky-500" />
            <span>Streak Freeze ({streakStatus.availableFreezes})</span>
          </button>
          <button
            id="tab-streak-recovery"
            onClick={() => setActiveTab('recovery')}
            className={`pb-2.5 px-3 border-b-2 transition-colors whitespace-nowrap flex items-center space-x-1.5 cursor-pointer ${
              activeTab === 'recovery'
                ? 'border-purple-600 text-purple-700 dark:text-purple-400 font-bold'
                : 'border-transparent text-stone-500 dark:text-stone-400 hover:text-stone-800 dark:hover:text-stone-200'
            }`}
          >
            <RotateCcw className="w-3.5 h-3.5 text-purple-500" />
            <span>Recovery {streakStatus.isBrokenStreakDetected && '⚠️'}</span>
          </button>
          <button
            id="tab-streak-rules"
            onClick={() => setActiveTab('rules')}
            className={`pb-2.5 px-3 border-b-2 transition-colors whitespace-nowrap flex items-center space-x-1.5 cursor-pointer ${
              activeTab === 'rules'
                ? 'border-stone-800 dark:border-stone-200 text-stone-900 dark:text-stone-100 font-bold'
                : 'border-transparent text-stone-500 dark:text-stone-400 hover:text-stone-800 dark:hover:text-stone-200'
            }`}
          >
            <HelpCircle className="w-3.5 h-3.5 text-stone-500 dark:text-stone-400" />
            <span>Grace & Break Rules</span>
          </button>
        </div>

        {/* Action Message Alert */}
        {actionMessage && (
          <div
            className={`mx-4 sm:mx-6 mt-4 p-3.5 rounded-2xl text-xs border flex items-start justify-between ${
              actionMessage.type === 'celebration'
                ? 'bg-amber-50 dark:bg-amber-950/40 text-amber-900 dark:text-amber-200 border-amber-300 dark:border-amber-700 shadow-sm'
                : actionMessage.type === 'success'
                ? 'bg-emerald-50 dark:bg-emerald-950/40 text-emerald-900 dark:text-emerald-200 border-emerald-200 dark:border-emerald-800'
                : 'bg-rose-50 dark:bg-rose-950/40 text-rose-900 dark:text-rose-200 border-rose-200 dark:border-rose-800'
            }`}
          >
            <div className="flex items-center space-x-2">
              <Sparkles className="w-4 h-4 text-amber-500 shrink-0" />
              <span className="font-medium leading-relaxed">{actionMessage.text}</span>
            </div>
            <button
              onClick={() => setActionMessage(null)}
              className="text-stone-400 hover:text-stone-600 dark:hover:text-stone-200 ml-2 cursor-pointer"
            >
              ✕
            </button>
          </div>
        )}

        {/* Modal Body */}
        <div className="p-4 sm:p-6 overflow-y-auto space-y-5">
          {/* ===================================================================== */}
          {/* HERO STREAK CARD                                                      */}
          {/* ===================================================================== */}
          <div
            className={`p-4 sm:p-5 rounded-2xl border transition-all ${
              streakStatus.isInGracePeriod
                ? 'bg-gradient-to-br from-rose-950 via-red-900 to-rose-950 text-white border-rose-500 shadow-lg shadow-rose-950/30'
                : streakStatus.isAtRisk
                ? 'bg-amber-50/70 dark:bg-amber-950/30 border-amber-300 dark:border-amber-800 ring-2 ring-amber-400/20'
                : streakStatus.isTodayFrozen
                ? 'bg-sky-50/70 dark:bg-sky-950/30 border-sky-300 dark:border-sky-800 ring-2 ring-sky-400/20'
                : 'bg-gradient-to-br from-stone-900 to-stone-850 text-white border-stone-800 shadow-md'
            }`}
          >
            <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-3">
              <div className="space-y-1">
                <div className="flex items-center space-x-2">
                  <span className="text-2xl sm:text-3xl font-extrabold tracking-tight flex items-center space-x-2">
                    <span className="text-orange-500 animate-pulse text-3xl">🔥</span>
                    <span
                      className={
                        streakStatus.isInGracePeriod
                          ? 'text-white font-mono'
                          : streakStatus.isAtRisk || streakStatus.isTodayFrozen
                          ? 'text-stone-900 dark:text-stone-100 font-mono'
                          : 'text-white font-mono'
                      }
                    >
                      {streakStatus.currentStreak} DAY STREAK
                    </span>
                  </span>
                </div>

                {/* Status indicator badges */}
                <div className="flex items-center space-x-2 pt-0.5 flex-wrap gap-y-1">
                  {streakStatus.isInGracePeriod ? (
                    <span className="inline-flex items-center space-x-1.5 px-2.5 py-1 rounded-full text-xs font-black bg-rose-500 text-white border border-rose-400 shadow-xs animate-pulse">
                      <AlertTriangle className="w-3.5 h-3.5" />
                      <span>Danger: 1-Day Grace Active</span>
                    </span>
                  ) : streakStatus.isAtRisk ? (
                    <span className="inline-flex items-center space-x-1.5 px-2.5 py-1 rounded-full text-xs font-bold bg-amber-200/90 dark:bg-amber-900/60 text-amber-950 dark:text-amber-200 border border-amber-400/80 dark:border-amber-700 shadow-2xs">
                      <AlertTriangle className="w-3.5 h-3.5 text-amber-700 dark:text-amber-300" />
                      <span>Today pending — complete a task!</span>
                    </span>
                  ) : streakStatus.isTodayFrozen ? (
                    <span className="inline-flex items-center space-x-1.5 px-2.5 py-1 rounded-full text-xs font-bold bg-sky-200/90 dark:bg-sky-900/60 text-sky-950 dark:text-sky-200 border border-sky-400/80 dark:border-sky-700 shadow-2xs">
                      <Snowflake className="w-3.5 h-3.5 text-sky-700 dark:text-sky-300" />
                      <span>Today is protected by Streak Freeze.</span>
                    </span>
                  ) : streakStatus.isTodayActive ? (
                    <span className="inline-flex items-center space-x-1.5 px-2.5 py-1 rounded-full text-xs font-bold bg-emerald-100 dark:bg-emerald-950/60 text-emerald-900 dark:text-emerald-300 border border-emerald-300 dark:border-emerald-800 shadow-2xs">
                      <CheckCircle2 className="w-3.5 h-3.5 text-emerald-600 dark:text-emerald-400" />
                      <span>Safe & extended for today!</span>
                    </span>
                  ) : (
                    <span className="inline-flex items-center space-x-1 px-2.5 py-1 rounded-full text-xs font-semibold bg-stone-200 dark:bg-stone-800 text-stone-800 dark:text-stone-200">
                      <span>No active streak yet</span>
                    </span>
                  )}

                  {/* Target completed count tag */}
                  <span className="text-[11px] font-semibold text-stone-400 dark:text-stone-400 flex items-center gap-1">
                    <Trophy className="w-3 h-3 text-amber-400" />
                    <span>{streakStatus.completedTargetsCount} of 3 Targets Achieved</span>
                  </span>
                </div>
              </div>

              {/* Quick stats box */}
              <div
                className={`p-3 rounded-2xl border flex flex-col justify-center min-w-[140px] ${
                  streakStatus.isInGracePeriod
                    ? 'bg-rose-900/60 border-rose-700 text-white'
                    : streakStatus.isAtRisk || streakStatus.isTodayFrozen
                    ? 'bg-white/80 dark:bg-stone-850 border-stone-200/80 dark:border-stone-700'
                    : 'bg-stone-800/80 border-stone-700'
                }`}
              >
                <span className="text-[10px] font-bold uppercase tracking-wider text-stone-400">
                  Freeze Bank
                </span>
                <div className="flex items-center space-x-1.5 mt-0.5">
                  <Snowflake className="w-4 h-4 text-sky-400" />
                  <span className="text-sm font-bold font-mono">
                    {streakStatus.availableFreezes} / {streakStatus.maxFreezes} available
                  </span>
                </div>
              </div>
            </div>

            {/* Subtext */}
            <p
              className={`mt-3 text-xs leading-relaxed pt-2.5 border-t ${
                streakStatus.isInGracePeriod
                  ? 'text-rose-100 border-rose-800/60'
                  : streakStatus.isAtRisk
                  ? 'text-amber-900 dark:text-amber-300 border-amber-200 dark:border-amber-800'
                  : streakStatus.isTodayFrozen
                  ? 'text-sky-900 dark:text-sky-300 border-sky-200 dark:border-sky-800'
                  : 'text-stone-300 border-stone-700/60'
              }`}
            >
              {streakStatus.riskMessage}
            </p>
          </div>

          {/* ===================================================================== */}
          {/* TAB 1: STREAK TARGET MILESTONES (7, 15, 30 DAYS)                      */}
          {/* ===================================================================== */}
          {activeTab === 'targets' && (
            <div className="space-y-4">
              <div className="flex items-center justify-between">
                <div>
                  <h3 className="text-sm font-bold text-stone-900 dark:text-stone-100 flex items-center gap-1.5">
                    <Target className="w-4 h-4 text-orange-500" />
                    <span>Streak Milestone Targets</span>
                  </h3>
                  <p className="text-xs text-stone-500 dark:text-stone-400 mt-0.5">
                    Hit 7, 15, and 30-day targets to unlock celebrations, streak freezes & elite status
                  </p>
                </div>
              </div>

              {/* 3 Milestone Cards */}
              <div className="space-y-3">
                {streakStatus.targets.map((target) => {
                  const isAchieved = target.isCompleted;

                  return (
                    <div
                      key={target.id}
                      id={`streak-target-card-${target.targetDays}`}
                      className={`p-4 rounded-2xl border transition-all ${
                        isAchieved
                          ? 'bg-gradient-to-r from-amber-50/70 via-white to-orange-50/40 dark:from-stone-900 dark:via-stone-850 dark:to-stone-900 border-amber-300 dark:border-amber-700/80 shadow-xs'
                          : 'bg-white dark:bg-stone-850 border-stone-200 dark:border-stone-800'
                      }`}
                    >
                      <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-3">
                        <div className="flex items-start space-x-3.5">
                          <div
                            className={`w-12 h-12 rounded-2xl flex items-center justify-center text-2xl shadow-sm shrink-0 ${
                              isAchieved
                                ? 'bg-gradient-to-br from-amber-400 to-orange-500 text-white shadow-amber-500/20'
                                : 'bg-stone-100 dark:bg-stone-800 text-stone-400 border border-stone-200 dark:border-stone-700'
                            }`}
                          >
                            <span>{target.badgeIcon}</span>
                          </div>

                          <div className="space-y-1">
                            <div className="flex items-center gap-2 flex-wrap">
                              <h4 className="text-sm font-bold text-stone-900 dark:text-stone-100">
                                {target.title} ({target.targetDays} Days)
                              </h4>
                              {isAchieved ? (
                                <span className="inline-flex items-center gap-1 px-2 py-0.5 rounded-full text-[10px] font-black uppercase tracking-wider bg-emerald-100 dark:bg-emerald-950/60 text-emerald-800 dark:text-emerald-300 border border-emerald-300 dark:border-emerald-800">
                                  <CheckCircle2 className="w-3 h-3" />
                                  <span>Achieved</span>
                                </span>
                              ) : (
                                <span className="inline-flex items-center gap-1 px-2 py-0.5 rounded-full text-[10px] font-bold uppercase tracking-wider bg-stone-100 dark:bg-stone-800 text-stone-600 dark:text-stone-300">
                                  <span>{target.daysRemaining} days left</span>
                                </span>
                              )}
                            </div>

                            <p className="text-xs text-stone-500 dark:text-stone-400 leading-relaxed">
                              {target.description}
                            </p>

                            <div className="flex items-center gap-1.5 text-[11px] font-semibold text-amber-700 dark:text-amber-400 pt-0.5">
                              <Award className="w-3.5 h-3.5 text-amber-500 shrink-0" />
                              <span>Perk: {target.rewardText}</span>
                            </div>
                          </div>
                        </div>

                        {/* Right Action / Celebration Button */}
                        <div className="shrink-0 flex items-center sm:flex-col sm:items-end justify-between sm:justify-center gap-2 pt-2 sm:pt-0 border-t border-stone-100 dark:border-stone-800 sm:border-0">
                          {isAchieved ? (
                            <button
                              type="button"
                              onClick={() => handleCelebrateTarget(target)}
                              className="px-3.5 py-2 rounded-xl text-xs font-bold text-white bg-gradient-to-r from-amber-500 to-orange-500 hover:from-amber-600 hover:to-orange-600 shadow-sm shadow-orange-500/20 transition-all flex items-center space-x-1.5 cursor-pointer"
                              title="Celebrate milestone achievement"
                            >
                              <Sparkles className="w-3.5 h-3.5" />
                              <span>Celebrate 🎉</span>
                            </button>
                          ) : (
                            <span className="text-xs font-mono font-bold text-stone-700 dark:text-stone-300">
                              {target.progressDays} / {target.targetDays} Days ({target.progressPercent}%)
                            </span>
                          )}
                        </div>
                      </div>

                      {/* Progress Bar */}
                      <div className="mt-3 w-full bg-stone-100 dark:bg-stone-800 rounded-full h-2 overflow-hidden">
                        <div
                          className={`h-full transition-all duration-500 rounded-full ${
                            isAchieved
                              ? 'bg-gradient-to-r from-amber-400 to-orange-500'
                              : 'bg-orange-500'
                          }`}
                          style={{ width: `${target.progressPercent}%` }}
                        />
                      </div>
                    </div>
                  );
                })}
              </div>

              {/* Informative footer card */}
              <div className="p-3.5 rounded-2xl bg-stone-50 dark:bg-stone-850/60 border border-stone-200 dark:border-stone-800 text-xs text-stone-600 dark:text-stone-300 leading-relaxed flex items-center gap-2.5">
                <Flame className="w-4 h-4 text-orange-500 shrink-0" />
                <span>
                  Every active day increments your target progress. Reaching 7 days automatically rewards you with an extra banked streak freeze!
                </span>
              </div>
            </div>
          )}

          {/* ===================================================================== */}
          {/* TAB 2: CURRENT STATUS                                                 */}
          {/* ===================================================================== */}
          {activeTab === 'status' && (
            <div className="space-y-4">
              <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
                <div className="p-4 rounded-2xl bg-stone-50 dark:bg-stone-850 border border-stone-200 dark:border-stone-800 flex items-start space-x-3">
                  <div className="p-2 rounded-xl bg-orange-100 dark:bg-orange-950/60 text-orange-600 dark:text-orange-400 shrink-0">
                    <Flame className="w-4 h-4 fill-orange-500 text-orange-500" />
                  </div>
                  <div>
                    <h4 className="text-xs font-bold text-stone-900 dark:text-stone-100">Streak Metric</h4>
                    <p className="text-xs text-stone-600 dark:text-stone-300 mt-0.5">
                      Current: <strong className="text-stone-900 dark:text-stone-100 font-mono">{streakStatus.currentStreak} days</strong> • Longest: <strong className="text-stone-900 dark:text-stone-100 font-mono">{streakStatus.longestStreak} days</strong>
                    </p>
                    <p className="text-[11px] text-stone-500 dark:text-stone-400 mt-1">
                      Active days require at least 1 completed task or habit before 23:59 IST.
                    </p>
                  </div>
                </div>

                <div className="p-4 rounded-2xl bg-stone-50 dark:bg-stone-850 border border-stone-200 dark:border-stone-800 flex items-start space-x-3">
                  <div className="p-2 rounded-xl bg-sky-100 dark:bg-sky-950/60 text-sky-600 dark:text-sky-400 shrink-0">
                    <Snowflake className="w-4 h-4" />
                  </div>
                  <div>
                    <h4 className="text-xs font-bold text-stone-900 dark:text-stone-100">Freeze Inventory</h4>
                    <p className="text-xs text-stone-600 dark:text-stone-300 mt-0.5">
                      <strong className="text-stone-900 dark:text-stone-100 font-mono">{streakStatus.availableFreezes} of {streakStatus.maxFreezes}</strong> freezes banked
                    </p>
                    <p className="text-[11px] text-stone-500 dark:text-stone-400 mt-1">
                      Freezes pause your streak without artificially inflating it.
                    </p>
                  </div>
                </div>
              </div>

              {/* Grace rule reminder card */}
              <div className="p-4 rounded-2xl bg-amber-50/60 dark:bg-amber-950/20 border border-amber-200 dark:border-amber-850 space-y-2">
                <div className="flex items-center gap-2">
                  <ShieldCheck className="w-4 h-4 text-amber-600 dark:text-amber-400" />
                  <span className="text-xs font-bold uppercase tracking-wider text-amber-900 dark:text-amber-200">
                    Built-in Grace Protection Active
                  </span>
                </div>
                <p className="text-xs text-stone-600 dark:text-stone-300 leading-relaxed">
                  If you forget to complete a task for 1 day, your streak is safely protected and you will see a danger alert. Only if 2 consecutive days pass with no activity does your streak break.
                </p>
              </div>

              {/* Action Needed button if pending */}
              {streakStatus.isAtRisk && (
                <div className="p-4 rounded-2xl bg-amber-50 dark:bg-amber-950/30 border border-amber-200 dark:border-amber-800 flex flex-col sm:flex-row sm:items-center justify-between gap-3">
                  <div className="flex items-start space-x-2.5">
                    <AlertTriangle className="w-5 h-5 text-amber-600 dark:text-amber-400 shrink-0 mt-0.5" />
                    <div>
                      <h4 className="text-xs font-bold text-amber-950 dark:text-amber-200">Action Needed Today</h4>
                      <p className="text-xs text-amber-800 dark:text-amber-300 mt-0.5">
                        Complete any task or habit today, or equip your available Streak Freeze to protect your {streakStatus.currentStreak}-day streak.
                      </p>
                    </div>
                  </div>
                  {streakStatus.availableFreezes > 0 && !streakStatus.isTodayFrozen && (
                    <button
                      onClick={handleEquipFreeze}
                      className="px-3.5 py-2 rounded-xl text-xs font-bold text-white bg-sky-600 hover:bg-sky-700 shadow-xs transition-colors shrink-0 flex items-center space-x-1.5 self-start sm:self-auto cursor-pointer"
                    >
                      <Snowflake className="w-3.5 h-3.5" />
                      <span>Equip Streak Freeze</span>
                    </button>
                  )}
                </div>
              )}
            </div>
          )}

          {/* ===================================================================== */}
          {/* TAB 3: STREAK FREEZE                                                  */}
          {/* ===================================================================== */}
          {activeTab === 'freeze' && (
            <div className="space-y-4">
              <div className="p-4 rounded-2xl bg-sky-50/50 dark:bg-sky-950/20 border border-sky-200 dark:border-sky-800">
                <div className="flex items-center justify-between mb-3">
                  <div className="flex items-center space-x-2">
                    <Snowflake className="w-5 h-5 text-sky-600 dark:text-sky-400" />
                    <h3 className="text-sm font-bold text-stone-900 dark:text-stone-100">Optional Streak Freeze</h3>
                  </div>
                  <span className="text-xs font-bold text-sky-900 dark:text-sky-300 bg-sky-100 dark:bg-sky-900/60 px-2.5 py-1 rounded-full border border-sky-200 dark:border-sky-700">
                    {streakStatus.availableFreezes} / {streakStatus.maxFreezes} Banked
                  </span>
                </div>

                <p className="text-xs text-stone-600 dark:text-stone-300 leading-relaxed">
                  A Streak Freeze shields your streak for 1 day if you are unable to complete tasks due to rest, travel, or illness. When active, your streak does not reset to 0 at midnight.
                </p>

                <div className="mt-4 pt-3 border-t border-sky-200/60 dark:border-sky-800/60 flex flex-col sm:flex-row sm:items-center justify-between gap-3">
                  <div>
                    <span className="text-xs font-semibold text-stone-700 dark:text-stone-200 block">
                      Today's Freeze Status:
                    </span>
                    <span className="text-xs text-stone-500 dark:text-stone-400">
                      {streakStatus.isTodayFrozen ? 'Active for today' : 'Not equipped'}
                    </span>
                  </div>

                  {streakStatus.isTodayFrozen ? (
                    <button
                      onClick={handleUnequipFreeze}
                      className="px-4 py-2 bg-stone-200 hover:bg-stone-300 dark:bg-stone-800 dark:hover:bg-stone-700 text-stone-800 dark:text-stone-200 rounded-xl text-xs font-bold transition-colors cursor-pointer"
                    >
                      Unequip Freeze
                    </button>
                  ) : (
                    <button
                      onClick={handleEquipFreeze}
                      disabled={streakStatus.availableFreezes <= 0}
                      className="px-4 py-2 bg-sky-600 hover:bg-sky-700 disabled:opacity-50 text-white rounded-xl text-xs font-bold transition-colors shadow-xs cursor-pointer"
                    >
                      Equip Freeze for Today
                    </button>
                  )}
                </div>
              </div>
            </div>
          )}

          {/* ===================================================================== */}
          {/* TAB 4: RECOVERY ENGINE                                                */}
          {/* ===================================================================== */}
          {activeTab === 'recovery' && (
            <div className="space-y-4">
              <div className="p-4 rounded-2xl bg-purple-50/50 dark:bg-purple-950/20 border border-purple-200 dark:border-purple-800">
                <div className="flex items-center space-x-2 mb-2">
                  <RotateCcw className="w-5 h-5 text-purple-600 dark:text-purple-400" />
                  <h3 className="text-sm font-bold text-stone-900 dark:text-stone-100">Streak Recovery Challenge</h3>
                </div>
                <p className="text-xs text-stone-600 dark:text-stone-300 leading-relaxed">
                  If an accidental 2-day gap broke your streak, you can earn your streak back by completing a real-world recovery challenge: finish 2 tasks today.
                </p>

                <div className="mt-4 pt-3 border-t border-purple-200/60 dark:border-purple-800/60 space-y-3">
                  <div className="flex items-center justify-between text-xs">
                    <span className="text-stone-600 dark:text-stone-400">Progress Today:</span>
                    <span className="font-bold font-mono text-purple-700 dark:text-purple-300">
                      {streakStatus.todayCompletedCount} / {streakStatus.requiredCompletedCount} tasks completed
                    </span>
                  </div>

                  {streakStatus.canRecover ? (
                    <button
                      onClick={handleRecoverStreak}
                      className="w-full py-2.5 bg-purple-600 hover:bg-purple-700 text-white rounded-xl text-xs font-bold transition-colors shadow-xs cursor-pointer"
                    >
                      Recover {streakStatus.brokenStreakDays}-Day Streak Now 🎉
                    </button>
                  ) : (
                    <p className="text-[11px] text-stone-500 dark:text-stone-400 italic">
                      {streakStatus.reasonNotRecoverable}
                    </p>
                  )}
                </div>
              </div>
            </div>
          )}

          {/* ===================================================================== */}
          {/* TAB 5: HOW STREAKS WORK & RULES                                       */}
          {/* ===================================================================== */}
          {activeTab === 'rules' && (
            <div className="space-y-4 text-xs text-stone-600 dark:text-stone-300 leading-relaxed">
              <div className="p-4 rounded-2xl bg-stone-50 dark:bg-stone-850 border border-stone-200 dark:border-stone-800 space-y-3">
                <h4 className="text-sm font-bold text-stone-900 dark:text-stone-100">
                  How Streaks, Grace Periods & Breaks Work
                </h4>

                <div className="space-y-2">
                  <div className="flex items-start space-x-2">
                    <span className="text-emerald-500 font-bold shrink-0">1.</span>
                    <p>
                      <strong>Active Day:</strong> Complete at least 1 task or habit before 23:59 IST to extend your streak by +1 day.
                    </p>
                  </div>

                  <div className="flex items-start space-x-2">
                    <span className="text-amber-500 font-bold shrink-0">2.</span>
                    <p>
                      <strong>1-Day Miss Grace Period:</strong> If you forget to complete any tasks for 1 day, your streak does <em>not</em> break immediately. You will receive a high-visibility danger warning giving you today to complete a task and save your streak!
                    </p>
                  </div>

                  <div className="flex items-start space-x-2">
                    <span className="text-rose-500 font-bold shrink-0">3.</span>
                    <p>
                      <strong>2-Day Break Rule:</strong> If 2 consecutive days pass with 0 tasks completed, your streak permanently breaks and starts again from 0.
                    </p>
                  </div>

                  <div className="flex items-start space-x-2">
                    <span className="text-sky-500 font-bold shrink-0">4.</span>
                    <p>
                      <strong>Milestone Targets:</strong> Reach 7 days, 15 days, and 30 days to claim milestone celebrations, streak freezes, and legend badges!
                    </p>
                  </div>
                </div>
              </div>
            </div>
          )}
        </div>

        {/* Footer */}
        <div className="p-4 border-t border-stone-100 dark:border-stone-800 flex items-center justify-between bg-stone-50/50 dark:bg-stone-900">
          <span className="text-[11px] text-stone-400">
            Streak system operates in your local timezone ({todayDate})
          </span>
          <button
            onClick={onClose}
            className="px-5 py-2 text-xs font-bold text-white dark:text-stone-950 bg-stone-900 dark:bg-stone-100 hover:bg-stone-800 dark:hover:bg-white rounded-xl transition-colors cursor-pointer"
          >
            Close
          </button>
        </div>
      </div>
    </div>
  );
};
