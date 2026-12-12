import React, { useEffect } from 'react';
import { createPortal } from 'react-dom';
import { Play, Pause, Maximize2, X } from 'lucide-react';
import { ActiveFocusTimerState } from '../types';

export interface FloatingZenTimerContentProps {
  timerState: ActiveFocusTimerState;
  mode: 'pip' | 'in-app-fallback';
  onStart: () => void;
  onPause: () => void;
  onResume: () => void;
  onReturnToFullZen: () => void;
  onCloseFloating: () => void;
}

export interface FloatingZenTimerProps {
  timerState: ActiveFocusTimerState;
  pipWindow: Window | null;
  pipContainer: HTMLElement | null;
  isCompactFallbackOpen: boolean;
  onStart: () => void;
  onPause: () => void;
  onResume: () => void;
  onReturnToFullZen: () => void;
  onCloseFloating: () => void;
}

export function formatFloatingTime(seconds: number): string {
  const safe = Math.max(0, Math.floor(seconds));
  const hrs = Math.floor(safe / 3600);
  const mins = Math.floor((safe % 3600) / 60);
  const secs = safe % 60;
  if (hrs > 0) {
    return `${hrs}:${String(mins).padStart(2, '0')}:${String(secs).padStart(2, '0')}`;
  }
  return `${String(mins).padStart(2, '0')}:${String(secs).padStart(2, '0')}`;
}

export function getFloatingSessionStatus(timerState: ActiveFocusTimerState): {
  label: string;
  tone: 'emerald' | 'sky' | 'amber' | 'stone';
  isLive: boolean;
} {
  if (timerState.status === 'completed') {
    return {
      label: timerState.isBreakPhase ? 'Break Done' : 'Completed',
      tone: timerState.isBreakPhase ? 'sky' : 'emerald',
      isLive: false,
    };
  }
  if (timerState.status === 'paused') {
    return {
      label: timerState.isBreakPhase ? 'Break Paused' : 'Paused',
      tone: 'amber',
      isLive: false,
    };
  }
  if (timerState.status === 'running') {
    if (timerState.isBreakPhase) {
      return { label: 'Break', tone: 'sky', isLive: true };
    }
    return { label: 'Running', tone: 'emerald', isLive: true };
  }
  return {
    label: timerState.isBreakPhase ? 'Break Ready' : 'Ready',
    tone: 'stone',
    isLive: false,
  };
}

export const FloatingZenTimerContent: React.FC<FloatingZenTimerContentProps> = React.memo(({
  timerState,
  mode,
  onStart,
  onPause,
  onResume,
  onReturnToFullZen,
  onCloseFloating,
}) => {
  const isBreak = timerState.isBreakPhase;
  const isRunning = timerState.status === 'running';
  const isPaused = timerState.status === 'paused';
  const isCompleted = timerState.status === 'completed';

  const statusInfo = getFloatingSessionStatus(timerState);
  const formattedTime = formatFloatingTime(timerState.remainingSeconds);
  const hasHours = timerState.remainingSeconds >= 3600;
  const upNextBreakLabel =
    !isBreak && !isCompleted && timerState.breakMinutes > 0
      ? `Up next: ${timerState.breakMinutes}m break`
      : null;

  const statusDotClass =
    statusInfo.tone === 'emerald'
      ? 'bg-emerald-400'
      : statusInfo.tone === 'sky'
      ? 'bg-sky-400'
      : statusInfo.tone === 'amber'
      ? 'bg-amber-400'
      : 'bg-stone-500';

  const statusTextClass =
    statusInfo.tone === 'emerald'
      ? 'text-emerald-400'
      : statusInfo.tone === 'sky'
      ? 'text-sky-300'
      : statusInfo.tone === 'amber'
      ? 'text-amber-300'
      : 'text-stone-400';

  const handlePrimaryToggle = () => {
    if (isRunning) {
      onPause();
    } else if (isPaused) {
      onResume();
    } else {
      onStart();
    }
  };

  const toggleActionLabel = isRunning
    ? 'Pause session'
    : isPaused
    ? 'Resume session'
    : 'Start session';

  const toggleButtonText = isRunning ? 'Pause' : isPaused ? 'Resume' : 'Start';

  return (
    <div
      id={mode === 'pip' ? 'zen-floating-pip-surface' : 'zen-floating-fallback-surface'}
      data-floating-mode={mode}
      className={`relative flex flex-col justify-between bg-[#0e1012] text-stone-100 select-none overflow-hidden ${
        mode === 'pip'
          ? 'h-full w-full px-2.5 py-1.5'
          : 'w-[176px] max-w-[calc(100vw-1.5rem)] rounded-xl border border-white/[0.10] px-2.5 py-1.5 shadow-[0_14px_34px_-12px_rgba(0,0,0,0.88)]'
      }`}
    >
      {/* Top Bar: Expand (top-left) | Compact Status (center) | Close X (top-right) */}
      <div className="flex items-center justify-between gap-1">
        <button
          id="floating-timer-return-btn"
          type="button"
          onClick={onReturnToFullZen}
          className="w-6 h-6 rounded-md bg-transparent hover:bg-white/[0.09] border border-transparent hover:border-white/[0.08] text-stone-400 hover:text-emerald-300 transition-colors duration-150 active:scale-95 flex items-center justify-center shrink-0 cursor-pointer focus-visible:outline-none focus-visible:ring-1 focus-visible:ring-emerald-400/80"
          title="Expand to Full Zen Mode"
          aria-label="Expand to Full Zen Mode"
        >
          <Maximize2 className="w-3 h-3" aria-hidden="true" />
        </button>

        <div className="flex items-center justify-center gap-1 min-w-0">
          <span
            id="floating-timer-status-dot"
            aria-hidden="true"
            className={`w-1.5 h-1.5 rounded-full shrink-0 ${statusDotClass}`}
          />
          <span
            id="floating-timer-status"
            title={statusInfo.label}
            className={`text-[10px] font-semibold tracking-wide leading-none truncate ${statusTextClass}`}
          >
            {statusInfo.label}
          </span>
        </div>

        <button
          id="floating-timer-close-btn"
          type="button"
          onClick={onCloseFloating}
          className="w-6 h-6 rounded-md bg-transparent hover:bg-white/[0.09] border border-transparent hover:border-white/[0.08] text-stone-400 hover:text-white transition-colors duration-150 active:scale-95 flex items-center justify-center shrink-0 cursor-pointer focus-visible:outline-none focus-visible:ring-1 focus-visible:ring-emerald-400/80"
          title="Close Pop Mode (session keeps running)"
          aria-label="Close Pop Mode"
        >
          <X className="w-3 h-3" aria-hidden="true" />
        </button>
      </div>

      {/* Dominant Centered Remaining Countdown + Optional Real Up-Next Break */}
      <div className="flex-1 flex flex-col items-center justify-center text-center min-h-0">
        <div
          id="floating-timer-digits"
          className={`font-mono font-semibold tabular-nums tracking-tight leading-none transition-colors duration-150 ${
            hasHours ? 'text-[1.85rem]' : 'text-[2.25rem]'
          } ${
            isBreak
              ? 'text-sky-300'
              : isRunning
              ? 'text-emerald-400'
              : isPaused
              ? 'text-stone-100'
              : 'text-emerald-300/90'
          }`}
        >
          {formattedTime}
        </div>
        {upNextBreakLabel && (
          <div
            id="floating-timer-upnext"
            className="mt-1 text-[10px] font-medium text-stone-400 truncate max-w-full leading-none"
            title={upNextBreakLabel}
          >
            {upNextBreakLabel}
          </div>
        )}
      </div>

      {/* Prominent Bottom Pause/Resume Control */}
      <div className="mt-1 flex items-center justify-center">
        <button
          id="floating-timer-toggle-btn"
          type="button"
          onClick={handlePrimaryToggle}
          className={`w-full h-7 rounded-lg border text-[11px] font-semibold transition-colors duration-150 active:scale-[0.98] flex items-center justify-center gap-1.5 cursor-pointer focus-visible:outline-none focus-visible:ring-1 focus-visible:ring-emerald-400/80 ${
            isRunning
              ? 'bg-white/[0.08] hover:bg-white/[0.14] border-white/[0.10] text-stone-100 hover:text-white'
              : isBreak
              ? 'bg-sky-500/20 hover:bg-sky-500/30 border-sky-400/40 text-sky-300 hover:text-sky-200'
              : 'bg-emerald-500/20 hover:bg-emerald-500/30 border-emerald-400/40 text-emerald-300 hover:text-emerald-200'
          }`}
          title={toggleActionLabel}
          aria-label={toggleActionLabel}
        >
          {isRunning ? (
            <Pause className="w-3 h-3" aria-hidden="true" />
          ) : (
            <Play className="w-3 h-3 fill-current" aria-hidden="true" />
          )}
          <span>{toggleButtonText}</span>
        </button>
      </div>

      {/* Honest context note ONLY for in-app fallback (never claims above other desktop apps) */}
      {mode === 'in-app-fallback' && (
        <div
          id="floating-timer-fallback-note"
          title="In-app compact mode · Visible inside this tab only, not above other desktop apps"
          className="mt-1 pt-1 border-t border-white/[0.07] text-[9px] text-stone-500 text-center truncate leading-none"
        >
          In-app mode · This tab only
        </div>
      )}
    </div>
  );
});

export const FloatingZenTimer: React.FC<FloatingZenTimerProps> = React.memo(({
  timerState,
  pipWindow,
  pipContainer,
  isCompactFallbackOpen,
  onStart,
  onPause,
  onResume,
  onReturnToFullZen,
  onCloseFloating,
}) => {
  // Keep PiP window title live with current countdown & session status (no task title)
  useEffect(() => {
    if (!pipWindow || pipWindow.closed) return;
    try {
      const timeStr = formatFloatingTime(timerState.remainingSeconds);
      const statusStr = getFloatingSessionStatus(timerState).label;
      pipWindow.document.title = `${timeStr} · ${statusStr}`;
    } catch {
      // Ignore document title write errors on closing PiP window
    }
  }, [pipWindow, timerState]);

  // 1. Native Document Picture-in-Picture always-on-top portal
  if (pipWindow && pipContainer && !pipWindow.closed) {
    return createPortal(
      <FloatingZenTimerContent
        timerState={timerState}
        mode="pip"
        onStart={onStart}
        onPause={onPause}
        onResume={onResume}
        onReturnToFullZen={onReturnToFullZen}
        onCloseFloating={onCloseFloating}
      />,
      pipContainer
    );
  }

  // 2. Honest In-App Compact Fallback (when Document PiP is unsupported or blocked)
  if (isCompactFallbackOpen) {
    return (
      <aside
        id="zen-inapp-floating-fallback"
        aria-label="In-app compact focus timer"
        className="fixed bottom-4 right-4 z-[60] animate-in fade-in slide-in-from-bottom-3 duration-200"
      >
        <FloatingZenTimerContent
          timerState={timerState}
          mode="in-app-fallback"
          onStart={onStart}
          onPause={onPause}
          onResume={onResume}
          onReturnToFullZen={onReturnToFullZen}
          onCloseFloating={onCloseFloating}
        />
      </aside>
    );
  }

  return null;
});

export default FloatingZenTimer;
