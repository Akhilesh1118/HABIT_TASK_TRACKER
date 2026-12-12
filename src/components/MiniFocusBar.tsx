import React from 'react';
import { Play, Pause, Maximize2, CheckCircle2 } from 'lucide-react';
import { ActiveFocusTimerState } from '../types';

interface MiniFocusBarProps {
  timerState: ActiveFocusTimerState;
  onOpenFocusModal: () => void;
  onOpenZenMode?: () => void;
  onPause: () => void;
  onResume: () => void;
  onComplete: () => void;
}

export const MiniFocusBar: React.FC<MiniFocusBarProps> = React.memo(({
  timerState,
  onOpenFocusModal,
  onOpenZenMode,
  onPause,
  onResume,
  onComplete,
}) => {
  // Only show if session is running or paused
  if (timerState.status !== 'running' && timerState.status !== 'paused') {
    return null;
  }

  const formatTime = (totalSeconds: number) => {
    const mins = Math.floor(totalSeconds / 60);
    const secs = totalSeconds % 60;
    return `${String(mins).padStart(2, '0')}:${String(secs).padStart(2, '0')}`;
  };

  const isRunning = timerState.status === 'running';
  const handleOpen = onOpenFocusModal || onOpenZenMode;

  return (
    <aside
      id="mini-focus-bar"
      aria-label="Active Focus Session Widget"
      className="fixed bottom-[max(0.75rem,env(safe-area-inset-bottom,0px))] sm:bottom-5 left-3 right-3 sm:left-auto sm:right-6 z-40 bg-stone-950/95 backdrop-blur-xl text-stone-100 rounded-2xl shadow-2xl border border-stone-800/90 p-2.5 sm:px-4 sm:py-3 flex items-center justify-between sm:justify-start gap-2.5 sm:gap-4 animate-in slide-in-from-bottom-4 duration-200 ring-1 ring-white/5"
    >
      {/* Status Beacon & Task Title */}
      <div className="flex items-center space-x-2.5 min-w-0 flex-1 sm:flex-initial">
        <span
          className={`w-2.5 h-2.5 rounded-full shrink-0 ${
            isRunning ? 'bg-emerald-400 animate-pulse' : 'bg-amber-400'
          }`}
        />
        <div className="min-w-0 flex-1 sm:max-w-[220px]">
          <span className="text-[10px] text-stone-400 block leading-tight uppercase font-mono tracking-wider truncate">
            {timerState.isBreakPhase ? 'Restorative Break' : 'Zen Deep Work'}
          </span>
          <span className="text-xs font-semibold text-stone-100 truncate block">
            {timerState.taskTitle}
          </span>
        </div>
      </div>

      {/* Countdown Timer */}
      <div className="font-mono font-bold text-xs sm:text-base text-emerald-400 px-2.5 py-1 rounded-xl bg-stone-900 border border-stone-800 shrink-0 tabular-nums">
        {formatTime(timerState.remainingSeconds)}
      </div>

      {/* Quick Controls */}
      <div className="flex items-center gap-1.5 shrink-0">
        {isRunning ? (
          <button
            type="button"
            onClick={onPause}
            className="min-w-[40px] min-h-[40px] sm:min-w-0 sm:min-h-0 flex items-center justify-center p-2 rounded-xl bg-stone-900 hover:bg-stone-850 text-stone-300 hover:text-white transition-all duration-150 ease-out active:scale-95 cursor-pointer border border-stone-800"
            title="Pause Focus Session"
            aria-label="Pause Focus Session"
          >
            <Pause className="w-4 h-4 sm:w-3.5 sm:h-3.5" />
          </button>
        ) : (
          <button
            type="button"
            onClick={onResume}
            className="min-w-[40px] min-h-[40px] sm:min-w-0 sm:min-h-0 flex items-center justify-center p-2 rounded-xl bg-emerald-500 hover:bg-emerald-400 text-stone-950 font-bold transition-all duration-150 ease-out active:scale-95 cursor-pointer"
            title="Resume Focus Session"
            aria-label="Resume Focus Session"
          >
            <Play className="w-4 h-4 sm:w-3.5 sm:h-3.5 fill-current" />
          </button>
        )}

        <button
          type="button"
          onClick={() => onComplete()}
          className="min-w-[40px] min-h-[40px] sm:min-w-0 sm:min-h-0 items-center justify-center p-2 rounded-xl bg-stone-900 hover:bg-emerald-950/80 text-stone-400 hover:text-emerald-400 transition-all duration-150 ease-out active:scale-95 hidden sm:inline-flex border border-stone-800 cursor-pointer"
          title="Complete Session & Log Time"
          aria-label="Complete Session and Log Time"
        >
          <CheckCircle2 className="w-3.5 h-3.5" />
        </button>

        <button
          type="button"
          onClick={handleOpen}
          className="min-h-[40px] min-w-[40px] sm:min-h-0 sm:min-w-0 px-2.5 py-2 sm:py-1.5 rounded-xl bg-stone-800 hover:bg-stone-750 text-stone-200 hover:text-white transition-all duration-150 ease-out active:scale-95 flex items-center justify-center space-x-1 text-xs font-semibold cursor-pointer border border-stone-700"
          title="Expand Unified Zen Focus Mode"
          aria-label="Expand Unified Zen Focus Mode"
        >
          <Maximize2 className="w-4 h-4 sm:w-3.5 sm:h-3.5" />
          <span className="hidden sm:inline">Open</span>
        </button>
      </div>
    </aside>
  );
});
