import React, { useEffect, useState, useCallback } from 'react';
import { Trophy, Flame, Sparkles, Award, X, CheckCircle2 } from 'lucide-react';
import { fireHabitTargetConfetti, playCelebrationFanfare } from '../utils/celebration';

export interface HabitCelebrationData {
  habitId?: string;
  habitName?: string;
  milestoneTitle?: string;
  targetDays: 7 | 15 | 30;
  streakCount: number;
}

interface HabitTargetCelebrationModalProps {
  celebration: HabitCelebrationData | null;
  isOpen: boolean;
  onClose: () => void;
}

export const HabitTargetCelebrationModal: React.FC<HabitTargetCelebrationModalProps> = ({
  celebration,
  isOpen,
  onClose,
}) => {
  const [emblemPulseKey, setEmblemPulseKey] = useState(0);
  const [isEmblemPulsing, setIsEmblemPulsing] = useState(false);

  const triggerBadgeCelebrate = useCallback(
    (targetDays: 7 | 15 | 30) => {
      setIsEmblemPulsing(false);
      setEmblemPulseKey((k) => k + 1);
      // Force next frame re-trigger for consecutive clicks
      if (typeof window !== 'undefined' && typeof window.requestAnimationFrame === 'function') {
        window.requestAnimationFrame(() => setIsEmblemPulsing(true));
      } else {
        setIsEmblemPulsing(true);
      }
      fireHabitTargetConfetti(targetDays);
    },
    []
  );

  useEffect(() => {
    if (isOpen && celebration) {
      fireHabitTargetConfetti(celebration.targetDays);
      playCelebrationFanfare();
    } else {
      setIsEmblemPulsing(false);
    }
  }, [isOpen, celebration]);

  if (!isOpen || !celebration) return null;

  const targetConfig = {
    7: {
      badge: '🔥 Week Warrior',
      title: 'Week Warrior Unlocked!',
      subtitle: '7 Consecutive Active Days',
      description:
        'Incredible consistency! You reached a 7-day global streak across your daily tasks, habits, and syllabus study progress.',
      reward: '+1 Bonus Streak Freeze banked!',
      gradient: 'from-amber-500 via-orange-500 to-rose-500',
      badgeBorder: 'border-orange-400/80 shadow-orange-500/20',
      textColor: 'text-amber-400',
    },
    15: {
      badge: '⚡ Consistency Champion',
      title: 'Consistency Champion Unlocked!',
      subtitle: '15 Consecutive Active Days',
      description:
        'Outstanding discipline! You sustained 15 consecutive active days through steady daily execution across your workspace.',
      reward: 'Silver Flame Honor & Consistency Shield!',
      gradient: 'from-emerald-400 via-teal-500 to-cyan-600',
      badgeBorder: 'border-emerald-400/80 shadow-emerald-500/20',
      textColor: 'text-emerald-400',
    },
    30: {
      badge: '👑 Monthly Legend',
      title: 'Monthly Legend Unlocked!',
      subtitle: '30 Consecutive Active Days',
      description:
        'A triumphant 30-day global streak! A complete month of unbroken daily momentum and consistency. Unstoppable!',
      reward: 'Gold Trophy & Hall of Fame Honor!',
      gradient: 'from-amber-400 via-yellow-500 to-amber-600',
      badgeBorder: 'border-amber-300 shadow-amber-400/30',
      textColor: 'text-yellow-400',
    },
  }[celebration.targetDays];

  const handleReplayConfetti = () => {
    triggerBadgeCelebrate(celebration.targetDays);
    playCelebrationFanfare();
  };

  return (
    <div
      id="habit-target-celebration-modal"
      className="fixed inset-0 z-50 flex items-center justify-center p-4 bg-stone-950/85 backdrop-blur-md animate-in fade-in duration-200 select-none"
      onClick={onClose}
      role="dialog"
      aria-label={`${celebration.targetDays}-Day Global Streak Milestone Reached`}
    >
      <div
        id="habit-celebration-card"
        onClick={(e) => e.stopPropagation()}
        className="relative bg-gradient-to-b from-stone-900 via-stone-900 to-stone-950 text-white rounded-3xl border border-stone-800 shadow-2xl max-w-md w-full p-6 sm:p-8 text-center space-y-6 animate-in zoom-in-95 duration-200 overflow-hidden"
      >
        {/* Ambient Top Glow */}
        <div className="absolute -top-24 left-1/2 -translate-x-1/2 w-80 h-80 bg-emerald-500/15 rounded-full blur-3xl pointer-events-none" />

        {/* Close Button */}
        <button
          id="close-habit-celebration-btn"
          type="button"
          onClick={onClose}
          className="absolute top-4 right-4 p-2 rounded-full bg-stone-800/80 hover:bg-stone-700 text-stone-400 hover:text-white transition-colors cursor-pointer"
          title="Close celebration"
        >
          <X className="w-4 h-4" />
        </button>

        {/* Top Kicker */}
        <div className="flex items-center justify-center space-x-2 text-xs font-bold uppercase tracking-widest text-emerald-400">
          <Sparkles className="w-4 h-4 animate-spin text-emerald-400" />
          <span>Global Streak Milestone</span>
          <Sparkles className="w-4 h-4 animate-spin text-emerald-400" />
        </div>

        {/* Emblem Showcase */}
        <div className="relative flex justify-center my-3">
          <div className="relative rounded-3xl">
            {isEmblemPulsing && (
              <span
                key={`ring-${emblemPulseKey}`}
                aria-hidden="true"
                className={`streak-sparkle-ring ${targetConfig.textColor}`}
              />
            )}
            <button
              type="button"
              onClick={() => triggerBadgeCelebrate(celebration.targetDays)}
              onAnimationEnd={(e) => {
                if (e.animationName === 'streak-badge-pop') {
                  setIsEmblemPulsing(false);
                }
              }}
              aria-label={`Celebrate ${targetConfig.title} badge`}
              title="Click to celebrate this achievement badge"
              className={`streak-emblem-interactive cursor-pointer w-28 h-28 sm:w-32 sm:h-32 rounded-3xl bg-gradient-to-br ${targetConfig.gradient} ${targetConfig.badgeBorder} border-2 flex flex-col items-center justify-center shadow-2xl ${
                isEmblemPulsing ? 'streak-badge-pop' : ''
              }`}
            >
              {celebration.targetDays === 30 ? (
                <Trophy className="streak-badge-icon w-14 h-14 text-white drop-shadow-md animate-bounce" />
              ) : celebration.targetDays === 15 ? (
                <Award className="streak-badge-icon w-14 h-14 text-white drop-shadow-md" />
              ) : (
                <Flame className="streak-badge-icon w-14 h-14 text-white drop-shadow-md fill-white" />
              )}
              <span className="text-xs font-black uppercase tracking-wider text-white/95 mt-1">
                {celebration.targetDays} Days
              </span>
            </button>
          </div>

          <button
            type="button"
            onClick={() => triggerBadgeCelebrate(celebration.targetDays)}
            aria-label={`Celebrate ${targetConfig.badge} badge`}
            className={`streak-badge-interactive cursor-pointer absolute -bottom-3 px-3 py-1 rounded-full bg-stone-950 border border-stone-800 hover:border-amber-400/60 text-[11px] font-extrabold uppercase tracking-wider text-amber-400 shadow-md ${
              isEmblemPulsing ? 'streak-badge-pop' : ''
            }`}
          >
            {targetConfig.badge}
          </button>
        </div>

        {/* Text Content */}
        <div className="space-y-2 pt-1">
          <h3 className="text-xl sm:text-2xl font-black tracking-tight text-white">
            {targetConfig.title}
          </h3>
          <p className="text-sm font-semibold text-emerald-400">
            {celebration.streakCount}-Day Active Streak · {targetConfig.subtitle}
          </p>
          <p className="text-xs sm:text-sm text-stone-300 leading-relaxed max-w-sm mx-auto">
            {targetConfig.description}
          </p>
        </div>

        {/* Reward Card */}
        <div className="bg-stone-850/90 rounded-2xl p-3.5 border border-stone-800 flex items-center justify-center space-x-2.5 text-xs font-semibold text-stone-200">
          <CheckCircle2 className="w-4 h-4 text-emerald-400 shrink-0" />
          <span>{targetConfig.reward}</span>
        </div>

        {/* Actions */}
        <div className="flex flex-col sm:flex-row items-center gap-2 pt-2">
          <button
            id="celebrate-confetti-replay-btn"
            type="button"
            onClick={handleReplayConfetti}
            className="w-full sm:flex-1 py-3 px-4 rounded-xl bg-stone-800 hover:bg-stone-750 text-white font-bold text-xs flex items-center justify-center space-x-1.5 border border-stone-700 transition-all active:scale-[0.98] cursor-pointer"
          >
            <Sparkles className="w-3.5 h-3.5 text-amber-400" />
            <span>Replay Confetti 🎊</span>
          </button>
          <button
            id="dismiss-habit-celebration-btn"
            type="button"
            onClick={onClose}
            className="w-full sm:flex-1 py-3 px-4 rounded-xl bg-emerald-600 hover:bg-emerald-500 text-white font-bold text-xs flex items-center justify-center space-x-1.5 shadow-lg shadow-emerald-600/30 transition-all active:scale-[0.98] cursor-pointer"
          >
            <span>Keep Momentum 🚀</span>
          </button>
        </div>
      </div>
    </div>
  );
};
