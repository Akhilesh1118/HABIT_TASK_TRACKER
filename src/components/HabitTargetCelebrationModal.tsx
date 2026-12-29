import React, { useEffect, useState, useCallback } from 'react';
import { Trophy, Flame, Sparkles, Award, X, CheckCircle2, Copy, Check } from 'lucide-react';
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
  const [copied, setCopied] = useState(false);

  const triggerBadgeCelebrate = useCallback(
    (targetDays: 7 | 15 | 30) => {
      setIsEmblemPulsing(false);
      setEmblemPulseKey((k) => k + 1);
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
      setCopied(false);
    }
  }, [isOpen, celebration]);

  useEffect(() => {
    if (!isOpen) return;
    const handleKeyDown = (e: KeyboardEvent) => {
      if (e.key === 'Escape') {
        onClose();
      }
    };
    window.addEventListener('keydown', handleKeyDown);
    return () => window.removeEventListener('keydown', handleKeyDown);
  }, [isOpen, onClose]);

  if (!isOpen || !celebration) return null;

  const targetConfig = {
    7: {
      badge: 'Week Warrior',
      title: 'Week Warrior Unlocked!',
      subtitle: '7 Consecutive Active Days',
      description:
        'Steady consistency across a full week of daily tasks, habits, and focused study sessions.',
      reward: '+1 Bonus Streak Freeze banked',
      gradient: 'from-amber-500 via-orange-500 to-rose-500',
      badgeBorder: 'border-orange-300/80 shadow-orange-500/20',
      textColor: 'text-amber-400',
    },
    15: {
      badge: 'Consistency Champion',
      title: 'Consistency Champion Unlocked!',
      subtitle: '15 Consecutive Active Days',
      description:
        'Sustained discipline over 15 consecutive active days through steady daily execution across your workspace.',
      reward: 'Silver Flame Honor & Consistency Shield',
      gradient: 'from-emerald-400 via-teal-500 to-cyan-600',
      badgeBorder: 'border-emerald-300/80 shadow-emerald-500/20',
      textColor: 'text-emerald-400',
    },
    30: {
      badge: 'Monthly Legend',
      title: 'Monthly Legend Unlocked!',
      subtitle: '30 Consecutive Active Days',
      description:
        'A complete month of unbroken daily momentum and calm consistency across your habits and study goals.',
      reward: 'Gold Trophy & Hall of Fame Honor',
      gradient: 'from-amber-400 via-yellow-500 to-amber-600',
      badgeBorder: 'border-amber-200 shadow-amber-400/25',
      textColor: 'text-yellow-400',
    },
  }[celebration.targetDays];

  const handleReplayConfetti = () => {
    triggerBadgeCelebrate(celebration.targetDays);
    playCelebrationFanfare();
  };

  const handleCopyAchievement = async () => {
    const shareText = `${targetConfig.title} — ${celebration.streakCount}-Day Active Streak (${targetConfig.subtitle}).`;
    try {
      if (typeof navigator !== 'undefined' && navigator.clipboard?.writeText) {
        await navigator.clipboard.writeText(shareText);
        setCopied(true);
        setTimeout(() => setCopied(false), 2000);
      }
    } catch {
      // Clipboard may be restricted in sandboxed iframes
    }
  };

  return (
    <div
      id="habit-target-celebration-modal"
      className="fixed inset-0 z-50 flex items-center justify-center p-4 bg-stone-950/85 backdrop-blur-md select-none"
      onClick={onClose}
      role="dialog"
      aria-modal="true"
      aria-labelledby="habit-celebration-title"
      aria-label={`${celebration.targetDays}-Day Global Streak Milestone Reached`}
    >
      <div
        id="habit-celebration-card"
        onClick={(e) => e.stopPropagation()}
        className="relative bg-gradient-to-b from-stone-900 via-stone-900 to-stone-950 text-white rounded-3xl border border-stone-800 shadow-2xl max-w-md w-full p-7 sm:p-9 text-center space-y-6 overflow-hidden"
      >
        <div
          aria-hidden="true"
          className="absolute -top-24 left-1/2 -translate-x-1/2 w-80 h-80 bg-emerald-500/12 rounded-full blur-3xl pointer-events-none"
        />

        <button
          id="close-habit-celebration-btn"
          type="button"
          onClick={onClose}
          aria-label="Close milestone celebration"
          className="absolute top-4 right-4 p-2 rounded-xl bg-stone-800/80 hover:bg-stone-700 text-stone-400 hover:text-white transition-colors cursor-pointer focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-emerald-400"
          title="Close celebration"
        >
          <X className="w-4 h-4" aria-hidden="true" />
        </button>

        <div className="flex items-center justify-center gap-2 text-xs font-semibold uppercase tracking-widest text-emerald-400">
          <Sparkles className="w-3.5 h-3.5 text-emerald-400" aria-hidden="true" />
          <span>Global Streak Milestone</span>
          <Sparkles className="w-3.5 h-3.5 text-emerald-400" aria-hidden="true" />
        </div>

        <div className="relative flex justify-center py-2">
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
              title="Click to replay badge burst"
              className={`streak-emblem-interactive cursor-pointer w-28 h-28 sm:w-32 sm:h-32 rounded-3xl bg-gradient-to-br ${targetConfig.gradient} ${targetConfig.badgeBorder} border-2 flex flex-col items-center justify-center shadow-2xl focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-white ${
                isEmblemPulsing ? 'streak-badge-pop' : ''
              }`}
            >
              {celebration.targetDays === 30 ? (
                <Trophy className="streak-badge-icon w-13 h-13 text-white drop-shadow-md motion-safe:animate-bounce" aria-hidden="true" />
              ) : celebration.targetDays === 15 ? (
                <Award className="streak-badge-icon w-13 h-13 text-white drop-shadow-md" aria-hidden="true" />
              ) : (
                <Flame className="streak-badge-icon w-13 h-13 text-white drop-shadow-md fill-white" aria-hidden="true" />
              )}
              <span className="text-xs font-bold uppercase tracking-wider text-white/95 mt-1 font-mono tabular-nums">
                {celebration.targetDays} Days
              </span>
            </button>
          </div>

          <button
            type="button"
            onClick={() => triggerBadgeCelebrate(celebration.targetDays)}
            aria-label={`Celebrate ${targetConfig.badge} badge`}
            className={`streak-badge-interactive cursor-pointer absolute -bottom-2.5 px-3.5 py-1 rounded-full bg-stone-950 border border-stone-700/90 hover:border-amber-400/60 text-[11px] font-bold uppercase tracking-wider text-amber-300 shadow-md focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-amber-400 ${
              isEmblemPulsing ? 'streak-badge-pop' : ''
            }`}
          >
            {targetConfig.badge}
          </button>
        </div>

        <div className="space-y-2 pt-2">
          <h3
            id="habit-celebration-title"
            className="text-xl sm:text-2xl font-bold tracking-tight text-white"
          >
            {targetConfig.title}
          </h3>
          <p className="text-sm font-medium text-emerald-400 tabular-nums">
            {celebration.streakCount}-Day Active Streak · {targetConfig.subtitle}
          </p>
          <p className="text-xs sm:text-sm text-stone-300 leading-relaxed max-w-sm mx-auto">
            {targetConfig.description}
          </p>
        </div>

        <div className="bg-stone-800/80 rounded-2xl px-4 py-3.5 border border-stone-700/80 flex items-center justify-center gap-2.5 text-xs font-medium text-stone-100">
          <CheckCircle2 className="w-4 h-4 text-emerald-400 shrink-0" aria-hidden="true" />
          <span>{targetConfig.reward}</span>
        </div>

        <div className="flex flex-col gap-2.5 pt-1">
          <div className="flex flex-col sm:flex-row items-center gap-2.5">
            <button
              id="celebrate-confetti-replay-btn"
              type="button"
              onClick={handleReplayConfetti}
              className="w-full sm:flex-1 py-2.5 px-4 rounded-xl bg-stone-800 hover:bg-stone-700 text-white font-semibold text-xs inline-flex items-center justify-center gap-1.5 border border-stone-700 transition-colors cursor-pointer focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-emerald-400"
            >
              <Sparkles className="w-3.5 h-3.5 text-amber-300" aria-hidden="true" />
              <span>Replay Confetti</span>
            </button>
            <button
              id="dismiss-habit-celebration-btn"
              type="button"
              onClick={onClose}
              className="w-full sm:flex-1 py-2.5 px-4 rounded-xl bg-emerald-600 hover:bg-emerald-500 text-white font-semibold text-xs inline-flex items-center justify-center shadow-lg shadow-emerald-600/25 transition-colors cursor-pointer focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-emerald-300"
            >
              Keep Momentum
            </button>
          </div>

          <button
            id="copy-milestone-btn"
            type="button"
            onClick={handleCopyAchievement}
            aria-live="polite"
            className="mx-auto inline-flex items-center gap-1.5 text-xs font-medium text-stone-400 hover:text-stone-200 transition-colors cursor-pointer py-1 px-2 rounded-lg focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-emerald-400"
          >
            {copied ? (
              <>
                <Check className="w-3.5 h-3.5 text-emerald-400" aria-hidden="true" />
                <span className="text-emerald-400">Achievement copied</span>
              </>
            ) : (
              <>
                <Copy className="w-3.5 h-3.5" aria-hidden="true" />
                <span>Copy achievement</span>
              </>
            )}
          </button>
        </div>
      </div>
    </div>
  );
};
