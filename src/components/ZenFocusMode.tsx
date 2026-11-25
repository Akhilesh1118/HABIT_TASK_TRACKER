import React, { useState, useEffect, useCallback } from 'react';
import {
  Play,
  Pause,
  CheckCircle2,
  X,
  Volume2,
  VolumeX,
  Maximize2,
  Minimize2,
  Coffee,
  RotateCcw,
  Wind,
  Headphones,
  Sliders,
  ChevronDown,
  Plus,
  Check,
  Star,
  ListCheck,
  History,
  Trash2,
} from 'lucide-react';
import {
  ActiveFocusTimerState,
  DailySummaryItem,
  FocusPresetMode,
  FocusSession,
  TaskCategory,
} from '../types';
import { ambientAudio, AmbientSoundType } from '../utils/ambientAudio';
import { screenWakeLock } from '../utils/screenWakeLock';
import { storageService } from '../services/storageService';
import { ConfirmDialog } from './ConfirmDialog';

export type ZenTheme = 'obsidian' | 'forest' | 'indigo' | 'candle';

export interface ZenFocusModeProps {
  isOpen: boolean;
  onClose: () => void;
  timerState: ActiveFocusTimerState;
  onStart: () => void;
  onPause: () => void;
  onResume: () => void;
  onStop: () => void;
  onComplete: (markTaskDone?: boolean) => void;
  onStartBreak: () => void;
  onResumeFocus?: () => void;
  onAddTime?: (minutes: number) => void;
  onSelectMode?: (mode: FocusPresetMode, customFocus?: number, customBreak?: number) => void;
  onSelectTask?: (task: { id?: string; title: string; category?: TaskCategory; isHabit?: boolean }) => void;
  onToggleAutoMarkTaskComplete?: (enabled: boolean) => void;
  soundEnabled: boolean;
  onToggleSound: () => void;
  todayTasks?: DailySummaryItem[];
  todayDate: string;
  initialMinimalFullscreen?: boolean;
}

const THEME_STYLES: Record<
  ZenTheme,
  {
    name: string;
    bg: string;
    glow: string;
    accent: string;
    accentText: string;
    timerColor: string;
    border: string;
    cardBg: string;
  }
> = {
  obsidian: {
    name: 'Obsidian Void',
    bg: 'bg-stone-950',
    glow: 'from-emerald-950/20 via-stone-950 to-stone-950',
    accent: 'bg-emerald-500 hover:bg-emerald-400 text-stone-950',
    accentText: 'text-emerald-400',
    timerColor: 'text-emerald-400',
    border: 'border-stone-800/80',
    cardBg: 'bg-stone-900/60',
  },
  forest: {
    name: 'Deep Forest',
    bg: 'bg-[#06140d]',
    glow: 'from-emerald-950/30 via-[#06140d] to-[#040e09]',
    accent: 'bg-emerald-400 hover:bg-emerald-300 text-emerald-950',
    accentText: 'text-emerald-300',
    timerColor: 'text-emerald-300',
    border: 'border-emerald-900/50',
    cardBg: 'bg-[#0a1e14]/60',
  },
  indigo: {
    name: 'Starlit Indigo',
    bg: 'bg-[#080b16]',
    glow: 'from-indigo-950/30 via-[#080b16] to-[#05070e]',
    accent: 'bg-indigo-400 hover:bg-indigo-300 text-indigo-950',
    accentText: 'text-indigo-300',
    timerColor: 'text-indigo-300',
    border: 'border-indigo-900/50',
    cardBg: 'bg-[#0f152b]/60',
  },
  candle: {
    name: 'Warm Hearth',
    bg: 'bg-[#120a05]',
    glow: 'from-amber-950/30 via-[#120a05] to-[#0a0502]',
    accent: 'bg-amber-500 hover:bg-amber-400 text-amber-950',
    accentText: 'text-amber-400',
    timerColor: 'text-amber-400',
    border: 'border-amber-900/50',
    cardBg: 'bg-[#1d1209]/60',
  },
};

const SOUND_OPTIONS: Array<{
  type: AmbientSoundType;
  label: string;
  subtitle: string;
}> = [
  { type: 'off', label: 'Muted', subtitle: 'Silence' },
  { type: 'flute', label: 'Bamboo Flute', subtitle: 'Bansuri & Tanpura' },
  { type: 'tibetanBowls', label: 'Singing Bowls', subtitle: 'Resonant Bronze' },
  { type: 'thetaMeditation', label: '432Hz Theta', subtitle: 'Zen Mind Wave' },
  { type: 'rain', label: 'Gentle Rain', subtitle: 'Soft Downpour' },
  { type: 'brownNoise', label: 'Brown Noise', subtitle: 'Deep Focus Masking' },
  { type: 'binaural', label: '10Hz Alpha', subtitle: 'Binaural Flow' },
];

export const ZenFocusMode: React.FC<ZenFocusModeProps> = ({
  isOpen,
  onClose,
  timerState,
  onStart,
  onPause,
  onResume,
  onStop,
  onComplete,
  onStartBreak,
  onResumeFocus,
  onAddTime,
  onSelectMode,
  onSelectTask,
  onToggleAutoMarkTaskComplete,
  soundEnabled,
  onToggleSound,
  todayTasks = [],
  todayDate,
  initialMinimalFullscreen = false,
}) => {
  // Theme state
  const [theme, setTheme] = useState<ZenTheme>(() => {
    if (typeof localStorage !== 'undefined') {
      return (localStorage.getItem('zen_focus_theme') as ZenTheme) || 'obsidian';
    }
    return 'obsidian';
  });

  const handleSelectTheme = (tKey: ZenTheme) => {
    setTheme(tKey);
    if (typeof localStorage !== 'undefined') {
      localStorage.setItem('zen_focus_theme', tKey);
    }
    setShowThemeMenu(false);
  };

  // Soundscape state
  const [ambientSound, setAmbientSound] = useState<AmbientSoundType>(() => ambientAudio.getSoundType());
  const [ambientVolume, setAmbientVolume] = useState<number>(() => ambientAudio.getVolume());
  const [showSoundMenu, setShowSoundMenu] = useState<boolean>(false);
  const [showThemeMenu, setShowThemeMenu] = useState<boolean>(false);
  const [showTaskMenu, setShowTaskMenu] = useState<boolean>(false);
  const [showPresetsMenu, setShowPresetsMenu] = useState<boolean>(false);

  // Custom duration modal state
  const [showCustomModal, setShowCustomModal] = useState<boolean>(false);
  const [customFocusInput, setCustomFocusInput] = useState<string>('45');
  const [customBreakInput, setCustomBreakInput] = useState<string>('10');

  // Custom task input
  const [customTaskInput, setCustomTaskInput] = useState<string>('');
  const [showStopConfirm, setShowStopConfirm] = useState<boolean>(false);

  const handleRequestStop = useCallback(() => {
    if (timerState.status === 'running') {
      setShowStopConfirm(true);
    } else {
      onStop();
    }
  }, [timerState.status, onStop]);

  // Drawer / Side Panel States (Checklist & History)
  const [showChecklist, setShowChecklist] = useState<boolean>(false);
  const [checklistItems, setChecklistItems] = useState<Array<{ id: string; text: string; done: boolean }>>([]);
  const [newChecklistText, setNewChecklistText] = useState<string>('');

  const [showHistory, setShowHistory] = useState<boolean>(false);
  const [todaySessions, setTodaySessions] = useState<FocusSession[]>([]);

  // Breathing guide state (Box Breathing: 4s inhale, 4s hold, 4s exhale, 4s hold)
  const [showBreathingGuide, setShowBreathingGuide] = useState<boolean>(false);
  const [breathPhase, setBreathPhase] = useState<'inhale' | 'hold-in' | 'exhale' | 'hold-out'>('inhale');
  const [breathSeconds, setBreathSeconds] = useState<number>(4);

  // Auto-mark task complete state
  const [markTaskCompleteCheckbox, setMarkTaskCompleteCheckbox] = useState<boolean>(
    () => timerState.autoMarkTaskComplete ?? true
  );

  // Fullscreen state
  const [isBrowserFullscreen, setIsBrowserFullscreen] = useState<boolean>(() =>
    typeof document !== 'undefined' ? !!document.fullscreenElement : false
  );
  const [isMinimalFullscreen, setIsMinimalFullscreen] = useState<boolean>(initialMinimalFullscreen);

  // Minimal distraction-free fullscreen timer handlers
  const handleEnterMinimalFullscreen = () => {
    setIsMinimalFullscreen(true);
    if (typeof document !== 'undefined' && !document.fullscreenElement) {
      document.documentElement.requestFullscreen().catch(() => {});
    }
  };

  const handleExitMinimalFullscreen = () => {
    setIsMinimalFullscreen(false);
    if (typeof document !== 'undefined' && document.fullscreenElement) {
      document.exitFullscreen().catch(() => {});
    }
  };

  // Browser Fullscreen toggle
  const toggleBrowserFullscreen = () => {
    if (!document.fullscreenElement) {
      document.documentElement.requestFullscreen().then(() => setIsBrowserFullscreen(true)).catch(() => {});
    } else {
      if (document.exitFullscreen) {
        document.exitFullscreen().then(() => setIsBrowserFullscreen(false)).catch(() => {});
      }
    }
  };

  useEffect(() => {
    if (typeof document === 'undefined') return;
    const handleFullscreenChange = () => {
      const hasFs = !!document.fullscreenElement;
      setIsBrowserFullscreen(hasFs);
      if (!hasFs && isMinimalFullscreen) {
        setIsMinimalFullscreen(false);
      }
    };
    document.addEventListener('fullscreenchange', handleFullscreenChange);
    return () => {
      document.removeEventListener('fullscreenchange', handleFullscreenChange);
    };
  }, [isMinimalFullscreen]);

  // Screen Wake Lock
  useEffect(() => {
    if (isOpen) {
      screenWakeLock.acquire();
    } else {
      screenWakeLock.release();
    }
    return () => {
      screenWakeLock.release();
    };
  }, [isOpen]);

  // Sync ambient audio with timer state
  useEffect(() => {
    if (!isOpen) return;

    if (timerState.status === 'running' && ambientSound !== 'off') {
      ambientAudio.play(ambientSound);
    }
  }, [isOpen, timerState.status, ambientSound]);

  const handleSelectAmbient = (type: AmbientSoundType) => {
    setAmbientSound(type);
    if (type === 'off') {
      ambientAudio.stop();
    } else {
      ambientAudio.play(type);
    }
    setShowSoundMenu(false);
  };

  const handleVolumeChange = (e: React.ChangeEvent<HTMLInputElement>) => {
    const val = parseFloat(e.target.value);
    setAmbientVolume(val);
    ambientAudio.setVolume(val);
  };

  // Checklist handlers
  const handleAddChecklistItem = () => {
    if (!newChecklistText.trim()) return;
    setChecklistItems((prev) => [
      ...prev,
      { id: `chk_${Date.now()}_${Math.random().toString(36).substring(2, 6)}`, text: newChecklistText.trim(), done: false },
    ]);
    setNewChecklistText('');
  };

  const handleToggleChecklistItem = (id: string) => {
    setChecklistItems((prev) =>
      prev.map((item) => (item.id === id ? { ...item, done: !item.done } : item))
    );
  };

  const handleDeleteChecklistItem = (id: string) => {
    setChecklistItems((prev) => prev.filter((item) => item.id !== id));
  };

  // Box Breathing cycle runner
  useEffect(() => {
    if (!isOpen || !showBreathingGuide) return;

    let currentPhase: 'inhale' | 'hold-in' | 'exhale' | 'hold-out' = 'inhale';
    let timeLeft = 4;
    setBreathPhase('inhale');
    setBreathSeconds(4);

    const interval = setInterval(() => {
      timeLeft -= 1;
      if (timeLeft <= 0) {
        if (currentPhase === 'inhale') {
          currentPhase = 'hold-in';
        } else if (currentPhase === 'hold-in') {
          currentPhase = 'exhale';
        } else if (currentPhase === 'exhale') {
          currentPhase = 'hold-out';
        } else {
          currentPhase = 'inhale';
        }
        timeLeft = 4;
      }
      setBreathPhase(currentPhase);
      setBreathSeconds(timeLeft);
    }, 1000);

    return () => clearInterval(interval);
  }, [isOpen, showBreathingGuide]);

  // Keyboard shortcut listener
  useEffect(() => {
    if (!isOpen) return;

    const handleKeyDown = (e: KeyboardEvent) => {
      // Don't trigger if typing in inputs
      if (e.target instanceof HTMLInputElement || e.target instanceof HTMLTextAreaElement) {
        return;
      }

      if (e.code === 'Space') {
        e.preventDefault();
        if (timerState.status === 'running') {
          onPause();
        } else if (timerState.status === 'paused') {
          onResume();
        } else if (timerState.status === 'idle') {
          onStart();
        }
      } else if (e.key === 'Escape') {
        e.preventDefault();
        if (isMinimalFullscreen) {
          handleExitMinimalFullscreen();
        } else {
          onClose();
        }
      } else if (e.key === 'b' || e.key === 'B') {
        e.preventDefault();
        setShowBreathingGuide((prev) => !prev);
      } else if (e.key === 'm' || e.key === 'M') {
        e.preventDefault();
        if (ambientSound !== 'off') {
          handleSelectAmbient('off');
        } else {
          handleSelectAmbient('flute');
        }
      } else if (e.key === 'f' || e.key === 'F') {
        e.preventDefault();
        if (isMinimalFullscreen) {
          handleExitMinimalFullscreen();
        } else {
          handleEnterMinimalFullscreen();
        }
      } else if (e.key === 'c' || e.key === 'C') {
        e.preventDefault();
        setShowChecklist((prev) => !prev);
      }
    };

    window.addEventListener('keydown', handleKeyDown);
    return () => window.removeEventListener('keydown', handleKeyDown);
  }, [isOpen, timerState.status, onPause, onResume, onStart, onClose, ambientSound, isMinimalFullscreen]);

  if (!isOpen) return null;

  // Format timer
  const formatTime = (totalSeconds: number) => {
    const hrs = Math.floor(totalSeconds / 3600);
    const mins = Math.floor((totalSeconds % 3600) / 60);
    const secs = totalSeconds % 60;

    if (hrs > 0) {
      return `${hrs}:${String(mins).padStart(2, '0')}:${String(secs).padStart(2, '0')}`;
    }
    return `${String(mins).padStart(2, '0')}:${String(secs).padStart(2, '0')}`;
  };

  // Progress percentage
  const progressPercent =
    timerState.totalSeconds > 0
      ? Math.min(100, Math.round((timerState.elapsedSeconds / timerState.totalSeconds) * 100))
      : 0;

  const currentTheme = THEME_STYLES[theme];
  const isRunning = timerState.status === 'running';
  const isBreak = timerState.isBreakPhase;

  // Breathing guide label
  const breathLabels: Record<typeof breathPhase, { text: string; scale: string }> = {
    inhale: { text: 'Breathe In Slowly', scale: 'scale-125' },
    'hold-in': { text: 'Hold Gently', scale: 'scale-125' },
    exhale: { text: 'Exhale Smoothly', scale: 'scale-90' },
    'hold-out': { text: 'Rest & Empty', scale: 'scale-90' },
  };

  const handleApplyCustomMinutes = () => {
    const focusMins = Math.max(1, Math.min(180, parseInt(customFocusInput, 10) || 50));
    const breakMins = Math.max(1, Math.min(60, parseInt(customBreakInput, 10) || 10));
    if (onSelectMode) {
      onSelectMode('custom', focusMins, breakMins);
    }
    setShowCustomModal(false);
  };

  const handleAddCustomTask = () => {
    if (!customTaskInput.trim()) return;
    if (onSelectTask) {
      onSelectTask({
        title: customTaskInput.trim(),
        category: 'Other',
        isHabit: false,
      });
    }
    setCustomTaskInput('');
    setShowTaskMenu(false);
  };

  // Dedicated Minimal Distraction-Free Fullscreen View (Countdown + [Pause/Resume] [Take Break/Resume Focus] [Complete] + Exit X)
  if (isMinimalFullscreen) {
    return (
      <div
        id="zen-minimal-fullscreen-timer"
        onClick={handleExitMinimalFullscreen}
        className="fixed inset-0 z-50 flex flex-col items-center justify-center bg-black select-none cursor-pointer p-6 overflow-hidden"
        title="Tap background or press Esc to exit fullscreen"
        role="region"
        aria-label="Distraction-free fullscreen timer"
      >
        {/* Top-Right Exit Fullscreen X Button (Fixed, 44-48px touch target, safe-area insets) */}
        <button
          id="fullscreen-exit-btn"
          type="button"
          onClick={(e) => {
            e.stopPropagation();
            handleExitMinimalFullscreen();
          }}
          className="fixed z-50 w-11 h-11 sm:w-12 sm:h-12 rounded-full bg-stone-900/80 hover:bg-stone-800 text-stone-400 hover:text-white border border-stone-800 transition-all duration-150 flex items-center justify-center cursor-pointer shadow-lg active:scale-95"
          style={{
            top: 'max(1rem, env(safe-area-inset-top, 1rem))',
            right: 'max(1rem, env(safe-area-inset-right, 1rem))',
          }}
          title="Exit Fullscreen (Esc)"
          aria-label="Exit Fullscreen"
        >
          <X className="w-5 h-5" />
        </button>

        <div className="flex flex-col items-center justify-center space-y-6 sm:space-y-8 max-w-full">
          {/* Centered Large Countdown */}
          <div
            className={`font-mono font-extralight tracking-tighter tabular-nums text-[clamp(4.5rem,22vw,14rem)] leading-none text-center select-none ${
              isBreak ? 'text-sky-300' : 'text-emerald-400'
            }`}
          >
            {formatTime(timerState.remainingSeconds)}
          </div>

          {/* Action Buttons Row directly below countdown: [ Pause / Resume ] [ Take Break / Resume Focus ] [ Complete ] */}
          <div
            className="flex items-center justify-center gap-2.5 sm:gap-4 w-full max-w-lg px-3 sm:px-4"
            onClick={(e) => e.stopPropagation()}
          >
            {/* Button 1: Pause / Resume */}
            <button
              id="fullscreen-pause-toggle-btn"
              type="button"
              onClick={(e) => {
                e.stopPropagation();
                if (isRunning) {
                  onPause();
                } else if (timerState.status === 'paused') {
                  onResume();
                } else {
                  onStart();
                }
              }}
              className="flex-1 min-h-[48px] py-3 px-3 sm:px-4 rounded-2xl font-semibold text-xs sm:text-base bg-stone-900/90 hover:bg-stone-850 text-stone-200 border border-stone-700/80 hover:border-stone-600 transition-all duration-150 active:scale-95 cursor-pointer flex items-center justify-center shadow-lg shadow-stone-950/40"
              aria-label={isRunning ? 'Pause' : 'Resume'}
            >
              {isRunning ? (
                <>
                  <Pause className="w-4 h-4 sm:w-5 sm:h-5 mr-1.5 shrink-0" />
                  <span>Pause</span>
                </>
              ) : (
                <>
                  <Play className="w-4 h-4 sm:w-5 sm:h-5 mr-1.5 fill-current shrink-0" />
                  <span>Resume</span>
                </>
              )}
            </button>

            {/* Button 2: Take Break / Resume Focus */}
            <button
              id="fullscreen-break-toggle-btn"
              type="button"
              onClick={(e) => {
                e.stopPropagation();
                if (isBreak) {
                  if (onResumeFocus) {
                    onResumeFocus();
                  } else {
                    onResume();
                  }
                } else {
                  onStartBreak();
                }
              }}
              className={`flex-1 min-h-[48px] py-3 px-3 sm:px-4 rounded-2xl font-semibold text-xs sm:text-base transition-all duration-150 active:scale-95 cursor-pointer flex items-center justify-center shadow-lg ${
                isBreak
                  ? 'bg-sky-500/20 hover:bg-sky-500/30 text-sky-200 border border-sky-400/40 shadow-sky-950/40'
                  : 'bg-amber-500/15 hover:bg-amber-500/25 text-amber-300 border border-amber-500/30 shadow-amber-950/40'
              }`}
              aria-label={isBreak ? 'Resume Focus' : 'Take Break'}
            >
              {isBreak ? 'Resume Focus' : 'Take Break'}
            </button>

            {/* Button 3: Complete */}
            <button
              id="fullscreen-complete-btn"
              type="button"
              onClick={(e) => {
                e.stopPropagation();
                handleExitMinimalFullscreen();
                onComplete(markTaskCompleteCheckbox);
              }}
              className="flex-1 min-h-[48px] py-3 px-3 sm:px-4 rounded-2xl font-bold text-xs sm:text-base bg-emerald-500 hover:bg-emerald-400 text-stone-950 border border-emerald-400/80 transition-all duration-150 active:scale-95 cursor-pointer flex items-center justify-center shadow-lg shadow-emerald-950/50"
              aria-label="Complete Session"
            >
              Complete
            </button>
          </div>
        </div>
      </div>
    );
  }

  return (
    <div
      id="zen-focus-fullscreen-overlay"
      className={`fixed inset-0 z-50 flex flex-col justify-between p-3 sm:p-6 select-none transition-colors duration-700 bg-gradient-to-b ${currentTheme.glow} ${currentTheme.bg} text-stone-100 overflow-hidden md:overflow-y-auto h-[100dvh] max-h-[100dvh] landscape-compact-container`}
    >
      {/* ========================================================
          MOBILE COMPACT HEADER (< 768px)
         ======================================================== */}
      <header className="w-full mx-auto md:hidden flex flex-col space-y-2 shrink-0 pt-1 landscape-header-bar">
        {/* Row 1: Brand Status & Primary Actions (Audio, Fullscreen, Bell, Close) */}
        <div className="flex items-center justify-between gap-2 px-1">
          {/* Compact Logo & Status Title */}
          <div className="flex items-center space-x-2">
            <span
              className={`inline-block w-2.5 h-2.5 rounded-full ${
                isRunning ? (isBreak ? 'bg-sky-400 animate-pulse' : 'bg-emerald-400 animate-pulse') : 'bg-stone-500'
              }`}
            />
            <span className="text-xs font-bold tracking-wider uppercase text-stone-200">
              {isBreak ? 'Restorative Break' : 'Zen Focus'}
            </span>
          </div>

          {/* Quick Icon Group (min 40-44px touch bounding box) */}
          <div className="flex items-center space-x-1.5">
            {/* Ambient Soundscape Audio Trigger */}
            <button
              onClick={() => {
                setShowSoundMenu(!showSoundMenu);
                setShowThemeMenu(false);
                setShowTaskMenu(false);
                setShowPresetsMenu(false);
              }}
              className={`p-2 rounded-xl border transition-colors flex items-center justify-center min-w-[38px] min-h-[38px] ${
                ambientSound !== 'off'
                  ? 'bg-sky-950/60 border-sky-800 text-sky-300'
                  : 'bg-stone-900/80 hover:bg-stone-850 border-stone-800 text-stone-400 hover:text-stone-200'
              }`}
              title="Ambient Soundscape (M)"
              aria-label="Ambient soundscapes"
            >
              <Headphones className="w-4 h-4" />
            </button>

            {/* Dedicated Minimal Fullscreen Timer Button */}
            <button
              onClick={handleEnterMinimalFullscreen}
              className="p-2 rounded-xl bg-stone-900/80 hover:bg-stone-850 border border-stone-800 text-stone-400 hover:text-emerald-400 transition-colors min-w-[38px] min-h-[38px] flex items-center justify-center active:scale-95 cursor-pointer"
              title="Fullscreen Timer"
              aria-label="Fullscreen Timer"
            >
              <Maximize2 className="w-4 h-4" />
            </button>

            {/* Chime Bell Toggle */}
            <button
              onClick={onToggleSound}
              className="p-2 rounded-xl bg-stone-900/80 hover:bg-stone-850 border border-stone-800 text-stone-400 hover:text-stone-200 transition-colors min-w-[38px] min-h-[38px] flex items-center justify-center"
              title={soundEnabled ? 'Bell chime enabled' : 'Bell chime muted'}
              aria-label={soundEnabled ? 'Bell chime enabled' : 'Bell chime muted'}
            >
              {soundEnabled ? <Volume2 className="w-4 h-4 text-emerald-400" /> : <VolumeX className="w-4 h-4" />}
            </button>

            {/* Close / Minimize Button */}
            <button
              onClick={onClose}
              className="p-2 rounded-xl bg-stone-900/80 hover:bg-stone-800 border border-stone-800 text-stone-300 hover:text-white transition-colors min-w-[38px] min-h-[38px] flex items-center justify-center"
              title="Minimize Focus Mode (Esc)"
              aria-label="Close Focus Mode"
            >
              <X className="w-4 h-4" />
            </button>
          </div>
        </div>

        {/* Row 2: Horizontally Scrollable Utility Toolbar (Zero Scrollbar Overflow) */}
        <div className="flex items-center space-x-1.5 overflow-x-auto whitespace-nowrap py-1 px-1 scrollbar-none [scrollbar-width:none] [-ms-overflow-style:none]">
          {/* Theme Selector */}
          <button
            onClick={() => {
              setShowThemeMenu(!showThemeMenu);
              setShowSoundMenu(false);
              setShowTaskMenu(false);
              setShowPresetsMenu(false);
            }}
            className="px-2.5 py-1 text-xs font-medium rounded-lg bg-stone-900/80 hover:bg-stone-850 border border-stone-800 text-stone-300 flex items-center space-x-1.5 shrink-0 active:scale-95 transition-all min-h-[34px]"
            title="Select Zen Theme"
          >
            <span className="w-2 h-2 rounded-full bg-emerald-400 inline-block shrink-0" />
            <span>{currentTheme.name.split(' ')[0]}</span>
            <ChevronDown className="w-3 h-3 text-stone-500" />
          </button>

          {/* Mode Selector (50/10, 25/5, 90/15, Custom) */}
          {onSelectMode && (
            <button
              onClick={() => {
                if (timerState.status !== 'running') {
                  setShowPresetsMenu(!showPresetsMenu);
                  setShowThemeMenu(false);
                  setShowSoundMenu(false);
                  setShowTaskMenu(false);
                }
              }}
              disabled={timerState.status === 'running'}
              className={`px-2.5 py-1 text-xs font-mono rounded-lg border transition-all flex items-center space-x-1 shrink-0 min-h-[34px] ${
                timerState.status === 'running'
                  ? 'bg-stone-900/40 border-stone-800/40 text-stone-500 cursor-default'
                  : 'bg-stone-900/80 hover:bg-stone-850 border-stone-800 text-stone-300 active:scale-95'
              }`}
              title={timerState.status === 'running' ? 'Preset locked during session' : 'Select Focus Preset'}
            >
              <span>{timerState.mode === 'custom' ? `${timerState.focusMinutes}/${timerState.breakMinutes}` : timerState.mode}</span>
              {timerState.status !== 'running' && <ChevronDown className="w-3 h-3 text-stone-500" />}
            </button>
          )}

          {/* Goal / Task Selector */}
          {onSelectTask && (
            <button
              onClick={() => {
                if (timerState.status !== 'running') {
                  setShowTaskMenu(!showTaskMenu);
                  setShowThemeMenu(false);
                  setShowSoundMenu(false);
                  setShowPresetsMenu(false);
                }
              }}
              disabled={timerState.status === 'running'}
              className="px-2.5 py-1 text-xs rounded-lg bg-stone-900/80 hover:bg-stone-850 border border-stone-800 text-stone-300 flex items-center space-x-1 shrink-0 active:scale-95 transition-all min-h-[34px]"
              title="Select Study Goal / Task"
            >
              <span>🎯 Goal</span>
              {timerState.status !== 'running' && <ChevronDown className="w-3 h-3 text-stone-500" />}
            </button>
          )}

          {/* Breathing Guide Toggle */}
          <button
            onClick={() => setShowBreathingGuide(!showBreathingGuide)}
            className={`px-2.5 py-1 text-xs rounded-lg border transition-all flex items-center space-x-1 shrink-0 min-h-[34px] ${
              showBreathingGuide
                ? 'bg-emerald-950/60 border-emerald-800 text-emerald-300'
                : 'bg-stone-900/80 hover:bg-stone-850 border-stone-800 text-stone-300'
            }`}
            title="Box Breathing (Pranayama) visual guide"
          >
            <Wind className="w-3.5 h-3.5 text-emerald-400" />
            <span>Breathe</span>
          </button>

          {/* Micro-Checklist Drawer Toggle */}
          <button
            onClick={() => {
              setShowChecklist(!showChecklist);
              setShowHistory(false);
            }}
            className={`px-2.5 py-1 text-xs rounded-lg border transition-all flex items-center space-x-1 shrink-0 min-h-[34px] ${
              showChecklist
                ? 'bg-emerald-950/60 border-emerald-800 text-emerald-300'
                : 'bg-stone-900/80 hover:bg-stone-850 border-stone-800 text-stone-300'
            }`}
            title="Session Micro-Tasks"
          >
            <ListCheck className="w-3.5 h-3.5 text-emerald-400" />
            <span>Tasks</span>
            {checklistItems.length > 0 && (
              <span className="text-[10px] px-1 bg-stone-800 text-emerald-400 rounded-full font-bold">
                {checklistItems.filter((c) => c.done).length}/{checklistItems.length}
              </span>
            )}
          </button>

          {/* Today's Focus Log History */}
          <button
            onClick={() => {
              setShowHistory(!showHistory);
              setShowChecklist(false);
            }}
            className={`px-2.5 py-1 text-xs rounded-lg border transition-all flex items-center space-x-1 shrink-0 min-h-[34px] ${
              showHistory
                ? 'bg-stone-800 border-stone-700 text-white'
                : 'bg-stone-900/80 hover:bg-stone-850 border-stone-800 text-stone-300'
            }`}
            title="Today's Focus Log"
          >
            <History className="w-3.5 h-3.5 text-stone-400" />
            <span>Log</span>
          </button>
        </div>
      </header>

      {/* ========================================================
          DESKTOP HEADER (≥ 768px, UNCHANGED)
         ======================================================== */}
      <header className="w-full max-w-6xl mx-auto hidden md:flex items-center justify-between gap-3 shrink-0">
        {/* Left: Mode Title, Theme & Presets */}
        <div className="flex items-center space-x-2 sm:space-x-3">
          <div className="flex items-center space-x-2">
            <span
              className={`inline-block w-2.5 h-2.5 rounded-full ${
                isRunning ? (isBreak ? 'bg-sky-400 animate-pulse' : 'bg-emerald-400 animate-pulse') : 'bg-stone-500'
              }`}
            />
            <span className="text-xs sm:text-sm font-semibold tracking-wider uppercase text-stone-300">
              {isBreak ? 'Restorative Break' : 'Zen Deep Work'}
            </span>
          </div>

          {/* Theme Dropdown */}
          <div className="relative">
            <button
              onClick={() => {
                setShowThemeMenu(!showThemeMenu);
                setShowSoundMenu(false);
                setShowTaskMenu(false);
                setShowPresetsMenu(false);
              }}
              className="px-2.5 py-1 text-xs font-medium rounded-lg bg-stone-900/60 hover:bg-stone-850 border border-stone-800 text-stone-300 hover:text-white transition-colors flex items-center space-x-1"
              title="Change Zen Ambiance Theme"
            >
              <span>{currentTheme.name}</span>
              <ChevronDown className="w-3 h-3 text-stone-400" />
            </button>
          </div>

          {/* Presets Mode Selector (25/5, 50/10, 90/15, Custom) */}
          {onSelectMode && (
            <div className="relative">
              <button
                onClick={() => {
                  if (timerState.status !== 'running') {
                    setShowPresetsMenu(!showPresetsMenu);
                    setShowThemeMenu(false);
                    setShowSoundMenu(false);
                    setShowTaskMenu(false);
                  }
                }}
                disabled={timerState.status === 'running'}
                className={`px-2.5 py-1 text-xs font-mono rounded-lg border transition-colors flex items-center space-x-1 ${
                  timerState.status === 'running'
                    ? 'bg-stone-900/40 border-stone-800/40 text-stone-500 cursor-default'
                    : 'bg-stone-900/60 hover:bg-stone-850 border-stone-800 text-stone-300 hover:text-white cursor-pointer'
                }`}
                title={timerState.status === 'running' ? 'Mode locked during session' : 'Select Pomodoro / Focus Preset'}
              >
                <span>{timerState.mode === 'custom' ? `${timerState.focusMinutes}/${timerState.breakMinutes}` : timerState.mode}</span>
                {timerState.status !== 'running' && <ChevronDown className="w-3 h-3 text-stone-400" />}
              </button>
            </div>
          )}
        </div>

        {/* Center: Current Task Dropdown / Title */}
        <div className="relative max-w-xs sm:max-w-md text-center">
          <button
            onClick={() => {
              if (timerState.status !== 'running') {
                setShowTaskMenu(!showTaskMenu);
                setShowSoundMenu(false);
                setShowThemeMenu(false);
                setShowPresetsMenu(false);
              }
            }}
            disabled={timerState.status === 'running'}
            className={`px-3 py-1.5 rounded-xl border text-xs max-w-full truncate transition-all flex items-center space-x-2 mx-auto ${
              timerState.status === 'running'
                ? 'bg-stone-900/40 border-stone-800/40 cursor-default text-stone-300'
                : 'bg-stone-900/70 hover:bg-stone-850 border-stone-800 text-stone-200 hover:border-stone-700 cursor-pointer'
            }`}
            title={timerState.status === 'running' ? 'Task locked during active session' : 'Click to select task'}
          >
            {timerState.isHabit ? (
              <span className="text-[10px] px-1.5 py-0.5 rounded bg-emerald-950/80 text-emerald-400 border border-emerald-800/40 font-mono">
                Habit
              </span>
            ) : timerState.taskCategory ? (
              <span className="text-[10px] px-1.5 py-0.5 rounded bg-stone-800 text-stone-300 font-mono">
                {timerState.taskCategory}
              </span>
            ) : null}
            <span className="truncate font-medium">{timerState.taskTitle}</span>
            {timerState.status !== 'running' && <ChevronDown className="w-3 h-3 text-stone-500 shrink-0" />}
          </button>
        </div>

        {/* Right Controls: Ambient Music, Checklist, Breathing, Fullscreen, Close */}
        <div className="flex items-center space-x-2">
          {/* Ambient Music Toggle & Menu */}
          <div className="relative">
            <button
              onClick={() => {
                setShowSoundMenu(!showSoundMenu);
                setShowThemeMenu(false);
                setShowTaskMenu(false);
                setShowPresetsMenu(false);
              }}
              className={`p-2 rounded-xl border transition-colors flex items-center space-x-1.5 ${
                ambientSound !== 'off'
                  ? 'bg-sky-950/50 border-sky-800 text-sky-300'
                  : 'bg-stone-900/60 hover:bg-stone-850 border-stone-800 text-stone-400 hover:text-stone-200'
              }`}
              title="Meditation & Focus Ambient Soundscape (M)"
            >
              <Headphones className={`w-4 h-4 ${ambientSound !== 'off' ? 'text-sky-300' : ''}`} />
              <span className="text-xs font-medium">
                {ambientSound === 'off' ? 'Audio' : SOUND_OPTIONS.find((s) => s.type === ambientSound)?.label}
              </span>
            </button>
          </div>

          {/* Micro-Checklist Drawer Toggle */}
          <button
            onClick={() => {
              setShowChecklist(!showChecklist);
              setShowHistory(false);
            }}
            className={`p-2 rounded-xl border transition-colors flex items-center space-x-1.5 ${
              showChecklist
                ? 'bg-emerald-950/50 border-emerald-800 text-emerald-300'
                : 'bg-stone-900/60 hover:bg-stone-850 border-stone-800 text-stone-400 hover:text-stone-200'
            }`}
            title="Toggle Step-by-Step Micro-Checklist (C)"
          >
            <ListCheck className="w-4 h-4" />
            {checklistItems.length > 0 && (
              <span className="text-[10px] px-1 bg-stone-800 text-emerald-400 rounded-full font-bold">
                {checklistItems.filter((c) => c.done).length}/{checklistItems.length}
              </span>
            )}
          </button>

          {/* History Drawer Toggle */}
          <button
            onClick={() => {
              setShowHistory(!showHistory);
              setShowChecklist(false);
            }}
            className={`p-2 rounded-xl border transition-colors flex items-center space-x-1 ${
              showHistory
                ? 'bg-stone-800 border-stone-700 text-white'
                : 'bg-stone-900/60 hover:bg-stone-850 border-stone-800 text-stone-400 hover:text-stone-200'
            }`}
            title="View Today's Logged Focus Sessions"
          >
            <History className="w-4 h-4" />
          </button>

          {/* Breathing Guide Button */}
          <button
            onClick={() => setShowBreathingGuide(!showBreathingGuide)}
            className={`p-2 rounded-xl border transition-colors flex items-center space-x-1.5 ${
              showBreathingGuide
                ? 'bg-emerald-950/50 border-emerald-800 text-emerald-300'
                : 'bg-stone-900/60 hover:bg-stone-850 border-stone-800 text-stone-400 hover:text-stone-200'
            }`}
            title="Toggle Box Breathing (Pranayama) visual guide (B)"
          >
            <Wind className="w-4 h-4" />
            <span className="text-xs font-medium">Breathe</span>
          </button>

          {/* Chime Sound Toggle */}
          <button
            onClick={onToggleSound}
            className="p-2 rounded-xl bg-stone-900/60 hover:bg-stone-850 border border-stone-800 text-stone-400 hover:text-stone-200 transition-colors"
            title={soundEnabled ? 'Bell chime enabled' : 'Bell chime muted'}
          >
            {soundEnabled ? <Volume2 className="w-4 h-4 text-emerald-400" /> : <VolumeX className="w-4 h-4" />}
          </button>

          {/* Fullscreen Timer Button */}
          <button
            onClick={handleEnterMinimalFullscreen}
            className="p-2 rounded-xl bg-stone-900/60 hover:bg-stone-850 border border-stone-800 text-stone-400 hover:text-emerald-400 transition-colors cursor-pointer"
            title="Fullscreen Timer"
            aria-label="Fullscreen Timer"
          >
            <Maximize2 className="w-4 h-4" />
          </button>

          {/* Close / Minimize Button */}
          <button
            onClick={onClose}
            className="p-2 rounded-xl bg-stone-900/60 hover:bg-stone-800 border border-stone-800 text-stone-400 hover:text-white transition-colors"
            title="Minimize Focus Mode (Esc)"
          >
            <X className="w-4 h-4" />
          </button>
        </div>
      </header>

      {/* ========================================================
          RESPONSIVE DROPDOWNS & OVERLAYS (SHARED)
         ======================================================== */}
      {/* Theme Picker Dropdown */}
      {showThemeMenu && (
        <div className="fixed inset-x-3 top-20 md:absolute md:inset-x-auto md:left-6 md:top-14 w-auto md:w-52 max-w-sm mx-auto bg-stone-900/95 backdrop-blur-md border border-stone-800 rounded-2xl shadow-2xl z-50 p-2 space-y-1 animate-in fade-in zoom-in-95 duration-150">
          <div className="flex items-center justify-between pb-1.5 px-2 border-b border-stone-800/80 mb-1">
            <span className="text-[11px] font-bold text-stone-400 uppercase tracking-wider">Zen Theme</span>
            <button onClick={() => setShowThemeMenu(false)} className="text-stone-500 hover:text-stone-300 text-xs p-1">✕</button>
          </div>
          {(Object.keys(THEME_STYLES) as ZenTheme[]).map((tKey) => {
            const t = THEME_STYLES[tKey];
            return (
              <button
                key={tKey}
                onClick={() => handleSelectTheme(tKey)}
                className={`w-full text-left px-3 py-2 rounded-xl text-xs flex items-center justify-between transition-colors ${
                  theme === tKey ? 'bg-stone-800 text-white font-semibold' : 'text-stone-400 hover:bg-stone-850 hover:text-stone-200'
                }`}
              >
                <span>{t.name}</span>
                {theme === tKey && <Check className="w-3.5 h-3.5 text-emerald-400" />}
              </button>
            );
          })}
        </div>
      )}

      {/* Presets Mode Selector (25/5, 50/10, 90/15, Custom) */}
      {showPresetsMenu && onSelectMode && (
        <div className="fixed inset-x-3 top-20 md:absolute md:inset-x-auto md:left-28 md:top-14 w-auto md:w-56 max-w-sm mx-auto bg-stone-900/95 backdrop-blur-md border border-stone-800 rounded-2xl shadow-2xl z-50 p-2 space-y-1 animate-in fade-in zoom-in-95 duration-150">
          <div className="flex items-center justify-between pb-1.5 px-2 border-b border-stone-800/80 mb-1">
            <span className="text-[11px] font-bold text-stone-400 uppercase tracking-wider">Session Interval</span>
            <button onClick={() => setShowPresetsMenu(false)} className="text-stone-500 hover:text-stone-300 text-xs p-1">✕</button>
          </div>
          {[
            { mode: '25/5' as FocusPresetMode, label: '25 / 5', desc: 'Standard Pomodoro' },
            { mode: '50/10' as FocusPresetMode, label: '50 / 10', desc: 'Deep Focus' },
            { mode: '90/15' as FocusPresetMode, label: '90 / 15', desc: 'Ultradian Cycle' },
          ].map((p) => (
            <button
              key={p.mode}
              onClick={() => {
                onSelectMode(p.mode);
                setShowPresetsMenu(false);
              }}
              className={`w-full text-left px-3 py-2 rounded-xl text-xs flex items-center justify-between transition-colors ${
                timerState.mode === p.mode
                  ? 'bg-stone-800 text-white font-semibold'
                  : 'text-stone-300 hover:bg-stone-850 hover:text-stone-100'
              }`}
            >
              <div>
                <div className="font-mono font-medium">{p.label}</div>
                <div className="text-[10px] text-stone-500">{p.desc}</div>
              </div>
              {timerState.mode === p.mode && <Check className="w-3.5 h-3.5 text-emerald-400" />}
            </button>
          ))}

          <button
            onClick={() => {
              setShowPresetsMenu(false);
              setShowCustomModal(true);
            }}
            className={`w-full text-left px-3 py-2 rounded-xl text-xs flex items-center justify-between transition-colors border-t border-stone-800/80 pt-2 ${
              timerState.mode === 'custom'
                ? 'bg-stone-800 text-white font-semibold'
                : 'text-stone-300 hover:bg-stone-850 hover:text-white'
            }`}
          >
            <div>
              <div className="font-mono font-medium">
                {timerState.mode === 'custom'
                  ? `Custom (${timerState.focusMinutes} / ${timerState.breakMinutes})`
                  : 'Custom Interval...'}
              </div>
              <div className="text-[10px] text-stone-500">Configure focus &amp; break</div>
            </div>
            <div className="flex items-center space-x-1.5">
              {timerState.mode === 'custom' && <Check className="w-3.5 h-3.5 text-emerald-400" />}
              <Sliders className="w-3.5 h-3.5 text-stone-400" />
            </div>
          </button>
        </div>
      )}

      {/* Task Picker Menu */}
      {showTaskMenu && onSelectTask && (
        <div className="fixed inset-x-3 top-20 md:absolute md:inset-x-auto md:left-1/2 md:-translate-x-1/2 md:top-14 w-auto md:w-80 max-w-sm mx-auto max-h-[70vh] overflow-y-auto bg-stone-900/95 backdrop-blur-md border border-stone-800 rounded-2xl shadow-2xl z-50 p-3 text-left space-y-2 animate-in fade-in zoom-in-95 duration-150">
          <div className="px-1 py-1 text-[11px] font-bold text-stone-400 uppercase tracking-wider flex items-center justify-between border-b border-stone-800/80 pb-2">
            <span>Select Focus Goal</span>
            <button onClick={() => setShowTaskMenu(false)} className="text-stone-500 hover:text-stone-300 text-xs p-1">✕</button>
          </div>

          {/* Custom one-off task input */}
          <div className="flex items-center space-x-1.5 px-0.5">
            <input
              type="text"
              placeholder="Or type custom study focus..."
              value={customTaskInput}
              onChange={(e) => setCustomTaskInput(e.target.value)}
              onKeyDown={(e) => {
                if (e.key === 'Enter') handleAddCustomTask();
              }}
              className="flex-1 bg-stone-950 border border-stone-800 rounded-xl px-3 py-1.5 text-xs text-white placeholder-stone-600 focus:outline-none focus:border-emerald-500"
            />
            <button
              onClick={handleAddCustomTask}
              className="p-2 rounded-xl bg-emerald-600 hover:bg-emerald-500 text-stone-950 font-bold transition-colors"
              title="Apply custom focus task"
            >
              <Plus className="w-3.5 h-3.5" />
            </button>
          </div>

          {/* Today's Tasks List */}
          <div className="space-y-1 max-h-52 overflow-y-auto pr-0.5">
            {todayTasks.length === 0 ? (
              <div className="px-3 py-2 text-xs text-stone-500">No tasks created for today yet.</div>
            ) : (
              todayTasks.map((item) => (
                <button
                  key={item.id}
                  onClick={() => {
                    onSelectTask({
                      id: item.id,
                      title: item.title,
                      category: item.category,
                      isHabit: item.isHabit,
                    });
                    setShowTaskMenu(false);
                  }}
                  className={`w-full text-left px-2.5 py-2 rounded-xl text-xs flex items-center justify-between transition-colors ${
                    timerState.taskId === item.id
                      ? 'bg-stone-800 text-white font-medium'
                      : 'text-stone-300 hover:bg-stone-850'
                  }`}
                >
                  <div className="truncate pr-2">
                    <div className="truncate flex items-center space-x-1.5">
                      {item.isTopPriority && <Star className="w-3 h-3 text-amber-400 fill-amber-400 shrink-0" />}
                      <span className="truncate">{item.title}</span>
                    </div>
                    <div className="text-[10px] text-stone-500 mt-0.5">{item.category}</div>
                  </div>
                  {timerState.taskId === item.id && <Check className="w-3.5 h-3.5 text-emerald-400 shrink-0" />}
                </button>
              ))
            )}
          </div>
        </div>
      )}

      {/* Sound Menu */}
      {showSoundMenu && (
        <div className="fixed inset-x-3 top-20 md:absolute md:inset-x-auto md:right-4 md:top-14 w-auto md:w-72 max-w-sm mx-auto bg-stone-900/95 backdrop-blur-md border border-stone-800 rounded-2xl shadow-2xl z-50 p-3 space-y-3 animate-in fade-in zoom-in-95 duration-150">
          <div className="flex items-center justify-between pb-2 border-b border-stone-800">
            <span className="text-xs font-bold text-stone-300 uppercase tracking-wide">
              Ambient Meditation Audio
            </span>
            <button
              onClick={() => setShowSoundMenu(false)}
              className="text-stone-500 hover:text-stone-300 text-xs p-1"
            >
              ✕
            </button>
          </div>

          {/* Volume Slider */}
          <div className="space-y-1.5 px-1">
            <div className="flex justify-between text-[11px] text-stone-400">
              <span>Master Volume</span>
              <span className="font-mono">{Math.round(ambientVolume * 100)}%</span>
            </div>
            <input
              type="range"
              min="0"
              max="1"
              step="0.05"
              value={ambientVolume}
              onChange={handleVolumeChange}
              className="w-full accent-sky-400 cursor-pointer h-1.5 bg-stone-800 rounded-lg"
            />
          </div>

          {/* Sound Types */}
          <div className="space-y-1 max-h-56 overflow-y-auto pr-0.5">
            {SOUND_OPTIONS.map((s) => (
              <button
                key={s.type}
                onClick={() => handleSelectAmbient(s.type)}
                className={`w-full text-left px-2.5 py-2 rounded-xl text-xs transition-colors flex items-center justify-between ${
                  ambientSound === s.type
                    ? 'bg-sky-950/60 border border-sky-800 text-sky-200'
                    : 'text-stone-400 hover:bg-stone-850 hover:text-stone-200'
                }`}
              >
                <div>
                  <div className="font-medium">{s.label}</div>
                  <div className="text-[10px] text-stone-500">{s.subtitle}</div>
                </div>
                {ambientSound === s.type && <Check className="w-3.5 h-3.5 text-sky-400" />}
              </button>
            ))}
          </div>
        </div>
      )}

      {/* Main Center Stage with Slide-Over Drawers */}
      <div className="relative flex-1 flex my-auto items-center justify-center min-h-0 landscape-split-grid">
        {/* Slide-Over Checklist Drawer */}
        {showChecklist && (
          <div className="absolute right-0 top-0 bottom-0 w-80 max-w-[calc(100vw-1rem)] bg-stone-900/95 backdrop-blur-md border-l border-stone-800 p-4 shadow-2xl z-40 flex flex-col justify-between animate-in slide-in-from-right duration-200">
            <div>
              <div className="flex items-center justify-between pb-3 border-b border-stone-800 mb-3">
                <div className="flex items-center space-x-2">
                  <ListCheck className="w-4 h-4 text-emerald-400" />
                  <span className="text-xs font-bold text-stone-200 uppercase tracking-wide">
                    Session Sub-Tasks
                  </span>
                </div>
                <button
                  onClick={() => setShowChecklist(false)}
                  className="text-stone-500 hover:text-stone-300 text-xs"
                >
                  ✕
                </button>
              </div>

              {/* Add Checklist Input */}
              <div className="flex items-center space-x-1 mb-3">
                <input
                  type="text"
                  placeholder="Add step or milestone..."
                  value={newChecklistText}
                  onChange={(e) => setNewChecklistText(e.target.value)}
                  onKeyDown={(e) => {
                    if (e.key === 'Enter') handleAddChecklistItem();
                  }}
                  className="flex-1 bg-stone-950 border border-stone-800 rounded-lg px-2.5 py-1.5 text-xs text-white placeholder-stone-600 focus:outline-none focus:border-emerald-500"
                />
                <button
                  onClick={handleAddChecklistItem}
                  className="p-1.5 rounded-lg bg-emerald-600 hover:bg-emerald-500 text-stone-950 font-bold transition-colors"
                >
                  <Plus className="w-4 h-4" />
                </button>
              </div>

              {/* Items List */}
              <div className="space-y-1.5 max-h-[48vh] overflow-y-auto pr-1">
                {checklistItems.length === 0 ? (
                  <p className="text-xs text-stone-500 py-3 text-center">
                    Break your session into micro-steps to stay accountable.
                  </p>
                ) : (
                  checklistItems.map((item) => (
                    <div
                      key={item.id}
                      className="flex items-center justify-between p-2 rounded-lg bg-stone-950/70 border border-stone-850 group"
                    >
                      <button
                        onClick={() => handleToggleChecklistItem(item.id)}
                        className="flex items-center space-x-2 flex-1 text-left min-w-0"
                      >
                        <span
                          className={`w-4 h-4 rounded flex items-center justify-center border shrink-0 ${
                            item.done
                              ? 'bg-emerald-500 border-emerald-500 text-stone-950'
                              : 'border-stone-700 bg-stone-900'
                          }`}
                        >
                          {item.done && <Check className="w-3 h-3 stroke-[3]" />}
                        </span>
                        <span
                          className={`text-xs truncate ${
                            item.done ? 'line-through text-stone-500' : 'text-stone-200'
                          }`}
                        >
                          {item.text}
                        </span>
                      </button>
                      <button
                        onClick={() => handleDeleteChecklistItem(item.id)}
                        className="opacity-0 group-hover:opacity-100 text-stone-600 hover:text-red-400 transition-opacity p-1"
                      >
                        <Trash2 className="w-3.5 h-3.5" />
                      </button>
                    </div>
                  ))
                )}
              </div>
            </div>

            <div className="text-[11px] text-stone-500 pt-2 border-t border-stone-800">
              Press <kbd className="px-1 py-0.5 rounded bg-stone-800 text-stone-400">C</kbd> to toggle
            </div>
          </div>
        )}

        {/* Slide-Over History Drawer */}
        {showHistory && (
          <div className="absolute left-0 top-0 bottom-0 w-80 max-w-[calc(100vw-1rem)] bg-stone-900/95 backdrop-blur-md border-r border-stone-800 p-4 shadow-2xl z-40 flex flex-col justify-between animate-in slide-in-from-left duration-200">
            <div>
              <div className="flex items-center justify-between pb-3 border-b border-stone-800 mb-3">
                <div className="flex items-center space-x-2">
                  <History className="w-4 h-4 text-emerald-400" />
                  <span className="text-xs font-bold text-stone-200 uppercase tracking-wide">
                    Today's Focus Log
                  </span>
                </div>
                <button
                  onClick={() => setShowHistory(false)}
                  className="text-stone-500 hover:text-stone-300 text-xs"
                >
                  ✕
                </button>
              </div>

              {/* Sessions List */}
              <div className="space-y-2 max-h-[50vh] overflow-y-auto pr-1">
                {todaySessions.length === 0 ? (
                  <p className="text-xs text-stone-500 py-3 text-center">
                    No completed focus intervals yet today. Start your first session!
                  </p>
                ) : (
                  todaySessions.map((s) => (
                    <div
                      key={s.id}
                      className="p-2.5 rounded-xl bg-stone-950/70 border border-stone-850 space-y-1"
                    >
                      <div className="flex items-center justify-between text-xs">
                        <span className="font-semibold text-stone-200 truncate pr-2">
                          {s.taskTitle}
                        </span>
                        <span className="font-mono text-emerald-400 font-bold shrink-0">
                          {Math.round(s.actualSecondsSpent / 60)} min
                        </span>
                      </div>
                      <div className="flex items-center justify-between text-[10px] text-stone-500">
                        <span>{s.taskCategory || 'General'}</span>
                        <span>{s.mode}</span>
                      </div>
                    </div>
                  ))
                )}
              </div>
            </div>

            <div className="text-[11px] text-stone-400 pt-2 border-t border-stone-800 flex justify-between font-mono">
              <span>Total Focused:</span>
              <span className="text-emerald-400 font-bold">
                {Math.round(todaySessions.reduce((acc, curr) => acc + curr.actualSecondsSpent, 0) / 60)} mins
              </span>
            </div>
          </div>
        )}

        {/* Center Stage: Timer & Breathing Circle */}
        <main className="flex flex-col items-center justify-center text-center py-2 px-3 w-full my-auto">
          {/* Current Goal Label above timer (with tap to change) */}
          <div className="mb-2 sm:mb-4 max-w-[280px] sm:max-w-md truncate">
            <button
              onClick={() => {
                if (timerState.status !== 'running') {
                  setShowTaskMenu(!showTaskMenu);
                  setShowSoundMenu(false);
                  setShowThemeMenu(false);
                  setShowPresetsMenu(false);
                }
              }}
              disabled={timerState.status === 'running'}
              className={`px-3.5 py-1.5 rounded-full border text-xs max-w-full truncate transition-all flex items-center space-x-2 mx-auto ${
                timerState.status === 'running'
                  ? 'bg-stone-900/50 border-stone-800/50 cursor-default text-stone-300'
                  : 'bg-stone-900/80 hover:bg-stone-850 border-stone-800 text-stone-200 hover:border-stone-700 cursor-pointer active:scale-95'
              }`}
              title={timerState.status === 'running' ? 'Active Goal' : 'Tap to change Goal / Task'}
            >
              <span className="text-emerald-400 text-xs">🎯</span>
              <span className="truncate font-medium">{timerState.taskTitle || (isBreak ? 'Restorative Break' : 'Deep Work Session')}</span>
              {timerState.status !== 'running' && <ChevronDown className="w-3 h-3 text-stone-500 shrink-0" />}
            </button>
          </div>

          {/* Breathing Guide (if active) */}
          {showBreathingGuide ? (
            <div className="flex flex-col items-center justify-center mb-3 sm:mb-4">
              <div className="relative flex items-center justify-center w-36 h-36 sm:w-60 sm:h-60 my-1 sm:my-2">
                {/* Outer pulsing ring */}
                <div
                  className={`absolute inset-0 rounded-full border border-emerald-500/20 transition-transform duration-1000 ${
                    breathPhase === 'inhale' || breathPhase === 'hold-in' ? 'scale-110 opacity-70' : 'scale-75 opacity-20'
                  }`}
                />

                {/* Core breathing orb */}
                <div
                  className={`rounded-full flex flex-col items-center justify-center transition-all duration-1000 shadow-2xl backdrop-blur-md ${
                    breathPhase === 'inhale' || breathPhase === 'hold-in'
                      ? 'w-32 h-32 sm:w-52 sm:h-52 bg-emerald-500/15 border-2 border-emerald-400/60 shadow-emerald-500/20'
                      : 'w-20 h-20 sm:w-32 sm:h-32 bg-emerald-500/5 border border-emerald-500/30 shadow-none'
                  }`}
                >
                  <span className="text-2xl sm:text-4xl font-mono font-light text-emerald-300 tabular-nums">
                    {breathSeconds}
                  </span>
                  <span className="text-[10px] sm:text-sm font-medium tracking-wide text-stone-200 mt-0.5 sm:mt-1 uppercase">
                    {breathPhase === 'inhale'
                      ? 'Inhale'
                      : breathPhase === 'hold-in'
                      ? 'Hold'
                      : breathPhase === 'exhale'
                      ? 'Exhale'
                      : 'Hold & Rest'}
                  </span>
                </div>
              </div>

              <p className="text-[11px] sm:text-sm text-stone-400 max-w-sm text-center">
                {breathLabels[breathPhase].text} — Box Breathing for focus
              </p>
            </div>
          ) : null}

          {/* Centered Large Responsive Countdown Timer */}
          <div className="relative flex flex-col items-center justify-center my-1 sm:my-4">
            <div
              className={`font-mono font-extralight tracking-tighter tabular-nums text-[clamp(3.8rem,16vw,7rem)] md:text-[11rem] leading-none transition-colors duration-500 landscape-timer-digits ${
                isBreak ? 'text-sky-300' : currentTheme.timerColor
              }`}
            >
              {formatTime(timerState.remainingSeconds)}
            </div>

            {/* Progress Bar */}
            <div className="w-56 xs:w-64 sm:w-80 h-1.5 bg-stone-850 rounded-full overflow-hidden mt-3 sm:mt-6 border border-stone-800/80 landscape-progress-bar">
              <div
                className={`h-full transition-all duration-1000 rounded-full ${
                  isBreak ? 'bg-sky-400' : 'bg-emerald-400'
                }`}
                style={{ width: `${progressPercent}%` }}
              />
            </div>

            {/* Metrics */}
            <div className="flex items-center space-x-2 sm:space-x-3 text-[11px] sm:text-xs text-stone-400 mt-2 font-mono tabular-nums landscape-metrics-text">
              <span>{progressPercent}% Complete</span>
              <span>·</span>
              <span>{Math.floor(timerState.elapsedSeconds / 60)}m Elapsed</span>
            </div>

            {/* Quick Session Extenders (+5 min, +10 min) */}
            {onAddTime && (
              <div className="flex items-center space-x-2.5 mt-3 sm:mt-4 landscape-extenders-row">
                <button
                  onClick={() => onAddTime(5)}
                  className="min-h-[38px] px-3.5 py-1.5 rounded-full text-xs font-mono bg-stone-900/80 hover:bg-stone-800 border border-stone-800/90 text-stone-300 hover:text-white transition-all flex items-center space-x-1 cursor-pointer active:scale-95 shadow-xs"
                  title="Add 5 minutes to this focus session"
                >
                  <Plus className="w-3.5 h-3.5 text-emerald-400" />
                  <span>+5 min</span>
                </button>
                <button
                  onClick={() => onAddTime(10)}
                  className="min-h-[38px] px-3.5 py-1.5 rounded-full text-xs font-mono bg-stone-900/80 hover:bg-stone-800 border border-stone-800/90 text-stone-300 hover:text-white transition-all flex items-center space-x-1 cursor-pointer active:scale-95 shadow-xs"
                  title="Add 10 minutes to this focus session"
                >
                  <Plus className="w-3.5 h-3.5 text-emerald-400" />
                  <span>+10 min</span>
                </button>
              </div>
            )}
          </div>
        </main>

        {/* Landscape Actions Panel: Rendered side-by-side in low-height mobile landscape mode */}
        <div className="hidden landscape:flex md:landscape:hidden landscape-actions-panel">
          <div className="landscape-actions-dock">
            {/* Reset / Stop Button */}
            <button
              onClick={handleRequestStop}
              className="w-11 h-11 landscape-icon-btn rounded-xl bg-stone-900/90 hover:bg-stone-850 border border-stone-800 text-stone-400 hover:text-stone-200 transition-colors flex items-center justify-center shrink-0 active:scale-90 cursor-pointer shadow-xs"
              title="Reset timer"
              aria-label="Reset timer"
            >
              <RotateCcw className="w-4 h-4" />
            </button>

            {/* Primary Action Button */}
            {isRunning ? (
              <button
                onClick={onPause}
                className="h-11 landscape-primary-btn px-4 rounded-xl bg-stone-800 hover:bg-stone-750 border border-stone-700 text-stone-100 font-semibold text-xs shadow-xl transition-all active:scale-95 flex items-center justify-center space-x-2 cursor-pointer"
                title="Pause session (Space)"
              >
                <Pause className="w-4 h-4" />
                <span>Pause</span>
              </button>
            ) : (
              <button
                onClick={timerState.status === 'paused' ? onResume : onStart}
                className={`h-11 landscape-primary-btn px-4 rounded-xl font-semibold text-xs shadow-xl transition-all active:scale-95 flex items-center justify-center space-x-2 cursor-pointer ${currentTheme.accent}`}
                title="Resume session (Space)"
              >
                <Play className="w-4 h-4 fill-current" />
                <span>{timerState.status === 'paused' ? 'Resume' : 'Begin Work'}</span>
              </button>
            )}

            {/* Complete Session Button */}
            <button
              onClick={() => onComplete(markTaskCompleteCheckbox)}
              className="w-11 h-11 landscape-icon-btn rounded-xl bg-stone-900/90 hover:bg-emerald-950/80 border border-stone-800 hover:border-emerald-700 text-stone-400 hover:text-emerald-400 transition-colors flex items-center justify-center shrink-0 active:scale-90 cursor-pointer shadow-xs"
              title="Complete Session & Log Time"
              aria-label="Complete Session"
            >
              <CheckCircle2 className="w-4 h-4" />
            </button>

            {/* Break Button (if not already on break) */}
            {!isBreak && (
              <button
                onClick={onStartBreak}
                className="w-11 h-11 landscape-icon-btn rounded-xl bg-stone-900/90 hover:bg-sky-950/80 border border-stone-800 hover:border-sky-700 text-stone-400 hover:text-sky-300 transition-colors flex items-center justify-center shrink-0 active:scale-90 cursor-pointer shadow-xs"
                title="Switch to Restorative Break"
                aria-label="Switch to Restorative Break"
              >
                <Coffee className="w-4 h-4" />
              </button>
            )}
          </div>

          {/* Auto mark complete preference in landscape */}
          {timerState.taskId && onToggleAutoMarkTaskComplete && (
            <label className="flex items-center space-x-2 text-[10px] text-stone-400 hover:text-stone-300 cursor-pointer select-none px-2 pt-0.5">
              <input
                type="checkbox"
                checked={markTaskCompleteCheckbox}
                onChange={(e) => {
                  const checked = e.target.checked;
                  setMarkTaskCompleteCheckbox(checked);
                  onToggleAutoMarkTaskComplete(checked);
                }}
                className="rounded bg-stone-900 border-stone-700 text-emerald-500 focus:ring-0 focus:ring-offset-0 cursor-pointer w-3 h-3"
              />
              <span className="truncate">Auto-mark task completed on finish</span>
            </label>
          )}
        </div>
      </div>

      {/* ========================================================
          MOBILE BOTTOM ACTION AREA (< 768px)
         ======================================================== */}
      <footer className="w-full max-w-sm mx-auto flex flex-col items-center space-y-2 shrink-0 md:hidden pb-[max(0.75rem,env(safe-area-inset-bottom,12px))] pt-1 landscape:hidden">
        {/* Main Action Buttons Row (Touch targets 44-48px) */}
        <div className="w-full flex items-center justify-center space-x-2.5 px-1">
          {/* Reset / Stop Button */}
          <button
            onClick={handleRequestStop}
            className="w-12 h-12 rounded-2xl bg-stone-900/90 hover:bg-stone-800 border border-stone-800 text-stone-400 hover:text-stone-200 transition-colors flex items-center justify-center shrink-0 active:scale-90 cursor-pointer shadow-xs"
            title="Reset timer"
            aria-label="Reset timer"
          >
            <RotateCcw className="w-5 h-5" />
          </button>

          {/* Primary Action Button (Wide, prominent emerald CTA) */}
          {isRunning ? (
            <button
              onClick={onPause}
              className="flex-1 h-12 px-5 rounded-2xl bg-stone-800 hover:bg-stone-750 border border-stone-700 text-stone-100 font-semibold text-sm shadow-xl transition-all active:scale-95 flex items-center justify-center space-x-2 cursor-pointer"
              title="Pause session (Space)"
            >
              <Pause className="w-5 h-5" />
              <span>Pause Focus</span>
            </button>
          ) : (
            <button
              onClick={timerState.status === 'paused' ? onResume : onStart}
              className={`flex-1 h-12 px-5 rounded-2xl font-semibold text-sm shadow-xl transition-all active:scale-95 flex items-center justify-center space-x-2 cursor-pointer ${currentTheme.accent}`}
              title="Resume session (Space)"
            >
              <Play className="w-5 h-5 fill-current" />
              <span>{timerState.status === 'paused' ? 'Resume Focus' : 'Begin Deep Work'}</span>
            </button>
          )}

          {/* Complete Session Button */}
          <button
            onClick={() => onComplete(markTaskCompleteCheckbox)}
            className="w-12 h-12 rounded-2xl bg-stone-900/90 hover:bg-emerald-950/80 border border-stone-800 hover:border-emerald-700 text-stone-400 hover:text-emerald-400 transition-colors flex items-center justify-center shrink-0 active:scale-90 cursor-pointer shadow-xs"
            title="Complete Session & Log Time"
            aria-label="Complete Session"
          >
            <CheckCircle2 className="w-5 h-5" />
          </button>

          {/* Break Button (if not already on break) */}
          {!isBreak && (
            <button
              onClick={onStartBreak}
              className="w-12 h-12 rounded-2xl bg-stone-900/90 hover:bg-sky-950/80 border border-stone-800 hover:border-sky-700 text-stone-400 hover:text-sky-300 transition-colors flex items-center justify-center shrink-0 active:scale-90 cursor-pointer shadow-xs"
              title="Switch to Restorative Break"
              aria-label="Switch to Restorative Break"
            >
              <Coffee className="w-5 h-5" />
            </button>
          )}
        </div>

        {/* Auto mark complete preference */}
        {timerState.taskId && onToggleAutoMarkTaskComplete && (
          <label className="flex items-center space-x-2 text-[11px] text-stone-400 hover:text-stone-300 cursor-pointer select-none px-2 pt-0.5">
            <input
              type="checkbox"
              checked={markTaskCompleteCheckbox}
              onChange={(e) => {
                const checked = e.target.checked;
                setMarkTaskCompleteCheckbox(checked);
                onToggleAutoMarkTaskComplete(checked);
              }}
              className="rounded bg-stone-900 border-stone-700 text-emerald-500 focus:ring-0 focus:ring-offset-0 cursor-pointer w-3.5 h-3.5"
            />
            <span className="truncate">Auto-mark task completed on finish</span>
          </label>
        )}
      </footer>

      {/* ========================================================
          DESKTOP BOTTOM CONTROLS BAR (≥ 768px, UNCHANGED)
         ======================================================== */}
      <footer className="w-full max-w-xl mx-auto hidden md:flex flex-col items-center space-y-3 shrink-0 pb-1">
        {/* Main Action Buttons */}
        <div className="flex items-center space-x-4">
          {/* Reset / Stop Button */}
          <button
            onClick={handleRequestStop}
            className="p-3 sm:p-3.5 rounded-2xl bg-stone-900/80 hover:bg-stone-800 border border-stone-800 text-stone-400 hover:text-stone-200 transition-colors cursor-pointer"
            title="Reset timer"
          >
            <RotateCcw className="w-5 h-5" />
          </button>

          {/* Giant Primary Play/Pause Button */}
          {isRunning ? (
            <button
              onClick={onPause}
              className="px-8 py-4 sm:px-10 sm:py-5 rounded-3xl bg-stone-800 hover:bg-stone-750 border border-stone-700 text-stone-100 font-semibold text-base sm:text-lg shadow-2xl transition-all active:scale-95 flex items-center space-x-3 cursor-pointer"
              title="Pause session (Space)"
            >
              <Pause className="w-6 h-6" />
              <span>Pause Focus</span>
            </button>
          ) : (
            <button
              onClick={timerState.status === 'paused' ? onResume : onStart}
              className={`px-8 py-4 sm:px-10 sm:py-5 rounded-3xl font-semibold text-base sm:text-lg shadow-2xl transition-all active:scale-95 flex items-center space-x-3 cursor-pointer ${currentTheme.accent}`}
              title="Resume session (Space)"
            >
              <Play className="w-6 h-6 fill-current" />
              <span>{timerState.status === 'paused' ? 'Resume Deep Focus' : 'Begin Deep Work'}</span>
            </button>
          )}

          {/* Complete Session Button */}
          <button
            onClick={() => onComplete(markTaskCompleteCheckbox)}
            className="p-3 sm:p-3.5 rounded-2xl bg-stone-900/80 hover:bg-emerald-950/80 border border-stone-800 hover:border-emerald-700 text-stone-400 hover:text-emerald-400 transition-colors cursor-pointer"
            title="Complete Session & Log Time"
          >
            <CheckCircle2 className="w-5 h-5" />
          </button>

          {/* Take Restorative Break */}
          {!isBreak && (
            <button
              onClick={onStartBreak}
              className="p-3 sm:p-3.5 rounded-2xl bg-stone-900/80 hover:bg-sky-950/80 border border-stone-800 hover:border-sky-700 text-stone-400 hover:text-sky-300 transition-colors cursor-pointer"
              title="Switch to Restorative Break"
            >
              <Coffee className="w-5 h-5" />
            </button>
          )}
        </div>

        {/* Auto mark complete checkbox preference */}
        {timerState.taskId && onToggleAutoMarkTaskComplete && (
          <label className="flex items-center space-x-2 text-xs text-stone-400 hover:text-stone-300 cursor-pointer select-none">
            <input
              type="checkbox"
              checked={markTaskCompleteCheckbox}
              onChange={(e) => {
                const checked = e.target.checked;
                setMarkTaskCompleteCheckbox(checked);
                onToggleAutoMarkTaskComplete(checked);
              }}
              className="rounded bg-stone-900 border-stone-700 text-emerald-500 focus:ring-0 focus:ring-offset-0 cursor-pointer"
            />
            <span>Mark task as completed when finishing session</span>
          </label>
        )}

        {/* Keyboard Hints */}
        <div className="text-[11px] text-stone-500 font-mono text-center flex items-center space-x-2.5">
          <span>
            <kbd className="px-1.5 py-0.5 rounded bg-stone-900 border border-stone-800 text-stone-400">Space</kbd>{' '}
            Play/Pause
          </span>
          <span>·</span>
          <span>
            <kbd className="px-1.5 py-0.5 rounded bg-stone-900 border border-stone-800 text-stone-400">C</kbd> Tasks
          </span>
          <span>·</span>
          <span>
            <kbd className="px-1.5 py-0.5 rounded bg-stone-900 border border-stone-800 text-stone-400">B</kbd> Breathe
          </span>
          <span>·</span>
          <span>
            <kbd className="px-1.5 py-0.5 rounded bg-stone-900 border border-stone-800 text-stone-400">M</kbd> Music
          </span>
          <span>·</span>
          <span>
            <kbd className="px-1.5 py-0.5 rounded bg-stone-900 border border-stone-800 text-stone-400">Esc</kbd> Exit
          </span>
        </div>
      </footer>

      {/* Custom Duration Modal */}
      {showCustomModal && (
        <div className="fixed inset-0 z-60 bg-black/80 backdrop-blur-xs flex items-center justify-center p-4 animate-in fade-in duration-150">
          <div className="bg-stone-900 border border-stone-800 rounded-2xl max-w-sm w-full p-6 text-stone-100 space-y-4 shadow-2xl">
            <div className="flex items-center justify-between pb-2 border-b border-stone-800">
              <h3 className="font-bold text-base flex items-center space-x-2">
                <Sliders className="w-4 h-4 text-emerald-400" />
                <span>Custom Interval Duration</span>
              </h3>
              <button
                onClick={() => setShowCustomModal(false)}
                className="text-stone-400 hover:text-white"
              >
                ✕
              </button>
            </div>

            <div className="space-y-3">
              <div>
                <label className="block text-xs font-medium text-stone-400 mb-1">
                  Focus Duration (Minutes)
                </label>
                <input
                  type="number"
                  min="1"
                  max="180"
                  value={customFocusInput}
                  onChange={(e) => setCustomFocusInput(e.target.value)}
                  className="w-full bg-stone-950 border border-stone-800 rounded-xl px-3 py-2 text-sm text-white focus:outline-none focus:border-emerald-500 font-mono"
                />
              </div>

              <div>
                <label className="block text-xs font-medium text-stone-400 mb-1">
                  Restorative Break (Minutes)
                </label>
                <input
                  type="number"
                  min="1"
                  max="60"
                  value={customBreakInput}
                  onChange={(e) => setCustomBreakInput(e.target.value)}
                  className="w-full bg-stone-950 border border-stone-800 rounded-xl px-3 py-2 text-sm text-white focus:outline-none focus:border-emerald-500 font-mono"
                />
              </div>
            </div>

            <div className="flex items-center justify-end space-x-2 pt-2">
              <button
                onClick={() => setShowCustomModal(false)}
                className="px-3 py-1.5 rounded-xl text-xs text-stone-400 hover:text-white"
              >
                Cancel
              </button>
              <button
                onClick={handleApplyCustomMinutes}
                className="px-4 py-2 rounded-xl text-xs font-bold bg-emerald-500 hover:bg-emerald-400 text-stone-950 transition-colors"
              >
                Apply Duration
              </button>
            </div>
          </div>
        </div>
      )}

      <ConfirmDialog
        isOpen={showStopConfirm}
        title="Stop active focus session?"
        description="Your elapsed focus time (if 10 seconds or more) will still be saved before resetting the timer."
        confirmLabel="Stop & Save Time"
        cancelLabel="Keep Focusing"
        tone="warning"
        onConfirm={() => {
          setShowStopConfirm(false);
          onStop();
        }}
        onCancel={() => setShowStopConfirm(false)}
      />
    </div>
  );
};

export default ZenFocusMode;
