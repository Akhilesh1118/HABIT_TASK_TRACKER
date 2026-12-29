import React, { useState, useEffect, useCallback, useRef } from 'react';
import {
  Play,
  Pause,
  CheckCircle2,
  X,
  Volume2,
  VolumeX,
  Maximize2,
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
  PictureInPicture2,
  SkipForward,
  Tag,
  FileText,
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
import { FOCUS_SESSION_PRESET_TAGS, MAX_FOCUS_NOTES_LENGTH } from '../utils/focusSessionTags';
import { ConfirmDialog } from './ConfirmDialog';

export type ZenTheme = 'obsidian' | 'forest' | 'indigo' | 'candle';

export interface ZenFocusModeProps {
  isOpen: boolean;
  onClose: () => void;
  timerState: ActiveFocusTimerState;
  onStart: () => void;
  onPause: () => void;
  onResume: () => void;
  onStop: (meta?: { notes?: string; tags?: string[] }) => void;
  onComplete: (markTaskDone?: boolean, meta?: { notes?: string; tags?: string[] }) => void | Promise<void>;
  onStartBreak: () => void;
  onResumeFocus?: () => void;
  onAddTime?: (minutes: number) => void;
  onSelectMode?: (mode: FocusPresetMode, customFocus?: number, customBreak?: number) => void;
  onSelectTask?: (task: {
    id?: string;
    entityType?: 'task' | 'habit' | 'revision' | 'syllabus' | 'custom';
    habitId?: string;
    title: string;
    category?: TaskCategory;
    isHabit?: boolean;
    syllabusTopicId?: string;
    syllabusSubject?: string;
    revisionScheduleId?: string;
    revisionStepIndex?: number;
    revisionLabel?: string;
  }) => void;
  onToggleAutoMarkTaskComplete?: (enabled: boolean) => void;
  soundEnabled: boolean;
  onToggleSound: () => void;
  todayTasks?: DailySummaryItem[];
  todayDate: string;
  initialMinimalFullscreen?: boolean;
  onOpenFloatingTimer?: () => void | Promise<unknown>;
  isFloatingTimerOpen?: boolean;
  floatingFallbackNotice?: string | null;
  onDismissFloatingNotice?: () => void;
  onOpenCompactFallback?: () => void;
}

const THEME_STYLES: Record<
  ZenTheme,
  {
    name: string;
    bg: string;
    glow: string;
    ambientHalo: string;
    swatch: string;
    progressBar: string;
    accent: string;
    accentText: string;
    timerColor: string;
    border: string;
    cardBg: string;
  }
> = {
  obsidian: {
    name: 'Obsidian Void',
    bg: 'bg-[#070809]',
    glow: 'from-[#0a1310] via-[#08090b] to-[#050607]',
    ambientHalo: 'bg-emerald-500/[0.08]',
    swatch: 'bg-emerald-400',
    progressBar: 'bg-emerald-400',
    accent: 'bg-emerald-500 hover:bg-emerald-400 text-stone-950 shadow-[0_12px_32px_-12px_rgba(16,185,129,0.5)]',
    accentText: 'text-emerald-400',
    timerColor: 'text-emerald-400',
    border: 'border-white/[0.08]',
    cardBg: 'bg-white/[0.03]',
  },
  forest: {
    name: 'Deep Forest',
    bg: 'bg-[#05100a]',
    glow: 'from-emerald-950/35 via-[#06120c] to-[#040a07]',
    ambientHalo: 'bg-emerald-400/[0.09]',
    swatch: 'bg-emerald-300',
    progressBar: 'bg-emerald-300',
    accent: 'bg-emerald-400 hover:bg-emerald-300 text-emerald-950 shadow-[0_12px_32px_-12px_rgba(52,211,153,0.45)]',
    accentText: 'text-emerald-300',
    timerColor: 'text-emerald-300',
    border: 'border-emerald-900/50',
    cardBg: 'bg-[#0a1c13]/65',
  },
  indigo: {
    name: 'Starlit Indigo',
    bg: 'bg-[#070913]',
    glow: 'from-indigo-950/35 via-[#080b16] to-[#05070e]',
    ambientHalo: 'bg-indigo-400/[0.09]',
    swatch: 'bg-indigo-400',
    progressBar: 'bg-indigo-400',
    accent: 'bg-indigo-400 hover:bg-indigo-300 text-indigo-950 shadow-[0_12px_32px_-12px_rgba(129,140,248,0.45)]',
    accentText: 'text-indigo-300',
    timerColor: 'text-indigo-300',
    border: 'border-indigo-900/50',
    cardBg: 'bg-[#0f152b]/65',
  },
  candle: {
    name: 'Warm Hearth',
    bg: 'bg-[#100904]',
    glow: 'from-amber-950/35 via-[#120a05] to-[#090502]',
    ambientHalo: 'bg-amber-400/[0.08]',
    swatch: 'bg-amber-400',
    progressBar: 'bg-amber-400',
    accent: 'bg-amber-500 hover:bg-amber-400 text-amber-950 shadow-[0_12px_32px_-12px_rgba(245,158,11,0.45)]',
    accentText: 'text-amber-400',
    timerColor: 'text-amber-400',
    border: 'border-amber-900/50',
    cardBg: 'bg-[#1d1209]/65',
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
  onOpenFloatingTimer,
  isFloatingTimerOpen = false,
  floatingFallbackNotice = null,
  onDismissFloatingNotice,
  onOpenCompactFallback,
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

  // Hydrate today's focus session log whenever Focus Mode or History drawer opens or session status changes
  useEffect(() => {
    if (!isOpen) return;
    const sessions = storageService
      .getFocusSessions()
      .filter((s) => s.date === todayDate);
    setTodaySessions(sessions);
  }, [isOpen, showHistory, timerState.status, todayDate]);

  // Auto-mark task complete state (synced when selected task or preference changes)
  const [markTaskCompleteCheckbox, setMarkTaskCompleteCheckbox] = useState<boolean>(
    () => timerState.autoMarkTaskComplete ?? true
  );
  useEffect(() => {
    setMarkTaskCompleteCheckbox(timerState.autoMarkTaskComplete ?? true);
  }, [timerState.autoMarkTaskComplete, timerState.taskId]);

  // Duplicate submission guard for Complete action
  const [isCompleting, setIsCompleting] = useState<boolean>(false);
  const isCompletingRef = useRef<boolean>(false);

  // Session quick tags & optional note (persisted on Complete or Stop & Save)
  const [showSessionNotes, setShowSessionNotes] = useState<boolean>(false);
  const [sessionNotes, setSessionNotes] = useState<string>('');
  const [selectedTags, setSelectedTags] = useState<string[]>([]);

  useEffect(() => {
    isCompletingRef.current = false;
    setIsCompleting(false);
    setSessionNotes('');
    setSelectedTags([]);
    setShowSessionNotes(false);
  }, [isOpen, timerState.sessionId, timerState.taskId]);

  const toggleSessionTag = useCallback((tag: string) => {
    setSelectedTags((prev) =>
      prev.includes(tag) ? prev.filter((item) => item !== tag) : prev.length < 8 ? [...prev, tag] : prev
    );
  }, []);

  // Minimal distraction-free fullscreen state
  const [isMinimalFullscreen, setIsMinimalFullscreen] = useState<boolean>(initialMinimalFullscreen);
  const [fullscreenFallbackNotice, setFullscreenFallbackNotice] = useState<string | null>(null);
  const isMinimalFullscreenRef = useRef<boolean>(initialMinimalFullscreen);
  const nativeFullscreenActiveRef = useRef<boolean>(false);

  useEffect(() => {
    isMinimalFullscreenRef.current = isMinimalFullscreen;
  }, [isMinimalFullscreen]);

  // Minimal distraction-free fullscreen timer handlers (never resets timer state)
  const handleEnterMinimalFullscreen = useCallback(() => {
    setIsMinimalFullscreen(true);
    setFullscreenFallbackNotice(null);
    if (typeof document === 'undefined') return;
    const doc = document as Document & {
      webkitFullscreenElement?: Element | null;
      webkitExitFullscreen?: () => Promise<void> | void;
    };
    const rootEl = document.documentElement as HTMLElement & {
      webkitRequestFullscreen?: () => Promise<void> | void;
    };
    const existingFs = doc.fullscreenElement || doc.webkitFullscreenElement;
    if (existingFs) {
      nativeFullscreenActiveRef.current = true;
      return;
    }

    const requestFn = rootEl.requestFullscreen || rootEl.webkitRequestFullscreen;
    if (typeof requestFn !== 'function') {
      nativeFullscreenActiveRef.current = false;
      setFullscreenFallbackNotice('Browser fullscreen is unavailable here — using distraction-free viewport mode.');
      return;
    }

    try {
      const maybePromise = requestFn.call(rootEl);
      if (maybePromise && typeof (maybePromise as Promise<void>).then === 'function') {
        (maybePromise as Promise<void>)
          .then(() => {
            nativeFullscreenActiveRef.current = true;
            setFullscreenFallbackNotice(null);
          })
          .catch(() => {
            nativeFullscreenActiveRef.current = false;
            setFullscreenFallbackNotice('Browser fullscreen was blocked — using distraction-free viewport mode.');
          });
      } else {
        nativeFullscreenActiveRef.current = true;
      }
    } catch {
      nativeFullscreenActiveRef.current = false;
      setFullscreenFallbackNotice('Browser fullscreen was blocked — using distraction-free viewport mode.');
    }
  }, []);

  const handleExitMinimalFullscreen = useCallback(() => {
    setIsMinimalFullscreen(false);
    setFullscreenFallbackNotice(null);
    nativeFullscreenActiveRef.current = false;
    if (typeof document === 'undefined') return;
    const doc = document as Document & {
      webkitFullscreenElement?: Element | null;
      webkitExitFullscreen?: () => Promise<void> | void;
    };
    const existingFs = doc.fullscreenElement || doc.webkitFullscreenElement;
    if (existingFs) {
      const exitFn = doc.exitFullscreen || doc.webkitExitFullscreen;
      if (typeof exitFn === 'function') {
        try {
          const maybePromise = exitFn.call(doc);
          if (maybePromise && typeof (maybePromise as Promise<void>).catch === 'function') {
            (maybePromise as Promise<void>).catch(() => {});
          }
        } catch {
          // Ignore exit errors
        }
      }
    }
  }, []);

  const handleCompleteAction = useCallback(
    async (exitMinimalFirst: boolean = false) => {
      if (isCompletingRef.current || timerState.status === 'completed') return;
      isCompletingRef.current = true;
      setIsCompleting(true);
      if (exitMinimalFirst) {
        handleExitMinimalFullscreen();
      }
      try {
        const cleanNote = sessionNotes.trim();
        const hasMeta = Boolean(cleanNote) || selectedTags.length > 0;
        await onComplete(
          markTaskCompleteCheckbox,
          hasMeta ? { notes: cleanNote || undefined, tags: selectedTags } : undefined
        );
      } finally {
        isCompletingRef.current = false;
        setIsCompleting(false);
      }
    },
    [timerState.status, handleExitMinimalFullscreen, onComplete, markTaskCompleteCheckbox, sessionNotes, selectedTags]
  );

  // Single deduplicated fullscreenchange listener (uses refs to avoid re-subscribing)
  useEffect(() => {
    if (typeof document === 'undefined') return;
    const doc = document as Document & { webkitFullscreenElement?: Element | null };
    const handleFullscreenChange = () => {
      const hasFs = Boolean(doc.fullscreenElement || doc.webkitFullscreenElement);
      if (hasFs) {
        nativeFullscreenActiveRef.current = true;
        setFullscreenFallbackNotice(null);
      } else if (nativeFullscreenActiveRef.current && isMinimalFullscreenRef.current) {
        nativeFullscreenActiveRef.current = false;
        setIsMinimalFullscreen(false);
      }
    };
    document.addEventListener('fullscreenchange', handleFullscreenChange);
    document.addEventListener('webkitfullscreenchange', handleFullscreenChange);
    return () => {
      document.removeEventListener('fullscreenchange', handleFullscreenChange);
      document.removeEventListener('webkitfullscreenchange', handleFullscreenChange);
    };
  }, []);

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

  const handleSelectAmbient = useCallback((type: AmbientSoundType) => {
    setAmbientSound(type);
    if (type === 'off') {
      ambientAudio.stop();
    } else {
      ambientAudio.play(type);
    }
    setShowSoundMenu(false);
  }, []);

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

  // Single deduplicated keyboard shortcut listener
  useEffect(() => {
    if (!isOpen) return;

    const handleKeyDown = (e: KeyboardEvent) => {
      // Ignore keyboard shortcuts when typing in inputs, textareas, selects, or contentEditable
      const target = e.target as HTMLElement | null;
      if (
        target instanceof HTMLInputElement ||
        target instanceof HTMLTextAreaElement ||
        target instanceof HTMLSelectElement ||
        target?.isContentEditable
      ) {
        return;
      }

      if (e.metaKey || e.ctrlKey || e.altKey) {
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
        if (showStopConfirm) {
          setShowStopConfirm(false);
        } else if (showCustomModal) {
          setShowCustomModal(false);
        } else if (isMinimalFullscreen) {
          handleExitMinimalFullscreen();
        } else {
          onClose();
        }
      } else if ((e.key === 's' || e.key === 'S') && timerState.isBreakPhase && onResumeFocus) {
        e.preventDefault();
        onResumeFocus();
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
  }, [
    isOpen,
    timerState.status,
    timerState.isBreakPhase,
    onPause,
    onResume,
    onStart,
    onResumeFocus,
    onClose,
    ambientSound,
    isMinimalFullscreen,
    showStopConfirm,
    showCustomModal,
    handleSelectAmbient,
    handleEnterMinimalFullscreen,
    handleExitMinimalFullscreen,
  ]);

  if (!isOpen) return null;

  // Format timer (HH:MM:SS or MM:SS)
  const formatTime = (totalSeconds: number) => {
    const safeSeconds = Math.max(0, Math.floor(totalSeconds));
    const hrs = Math.floor(safeSeconds / 3600);
    const mins = Math.floor((safeSeconds % 3600) / 60);
    const secs = safeSeconds % 60;

    if (hrs > 0) {
      return `${hrs}:${String(mins).padStart(2, '0')}:${String(secs).padStart(2, '0')}`;
    }
    return `${String(mins).padStart(2, '0')}:${String(secs).padStart(2, '0')}`;
  };

  // Format compact human-readable duration (e.g. "50m", "20m 15s", "45s")
  const formatCompactDuration = (totalSeconds: number) => {
    const safe = Math.max(0, Math.floor(totalSeconds));
    const hrs = Math.floor(safe / 3600);
    const mins = Math.floor((safe % 3600) / 60);
    const secs = safe % 60;
    if (hrs > 0) {
      return mins > 0 ? `${hrs}h ${mins}m` : `${hrs}h`;
    }
    if (mins > 0) {
      return secs > 0 && mins < 10 ? `${mins}m ${secs}s` : `${mins}m`;
    }
    return `${secs}s`;
  };

  // Progress percentage
  const progressPercent =
    timerState.totalSeconds > 0
      ? Math.min(100, Math.round((timerState.elapsedSeconds / timerState.totalSeconds) * 100))
      : 0;

  const currentTheme = THEME_STYLES[theme];
  const isRunning = timerState.status === 'running';
  const isBreak = timerState.isBreakPhase;

  // Accurate session breakdown metrics (break duration is NEVER counted as focus time)
  const originalFocusSeconds = Math.max(
    60,
    timerState.originalFocusSeconds ?? timerState.focusMinutes * 60
  );
  const completedFocusSeconds = Math.max(
    0,
    (timerState.accumulatedFocusSeconds || 0) + (!isBreak ? timerState.elapsedSeconds : 0)
  );
  const remainingFocusSeconds = isBreak
    ? Math.max(0, timerState.savedRemainingFocusSeconds ?? Math.max(0, originalFocusSeconds - completedFocusSeconds))
    : Math.max(0, timerState.remainingSeconds);
  const scheduledBreakSeconds = Math.max(
    60,
    timerState.scheduledBreakSeconds ?? (isBreak ? timerState.totalSeconds : timerState.breakMinutes * 60)
  );
  const actualBreakSeconds = Math.max(
    0,
    (timerState.actualBreakSeconds || 0) +
      (isBreak && timerState.status !== 'completed' ? timerState.elapsedSeconds : 0)
  );

  const sessionStatusLabel = isBreak
    ? timerState.status === 'running'
      ? 'On Break'
      : timerState.status === 'paused'
      ? 'Break Paused'
      : timerState.status === 'completed'
      ? 'Break Complete'
      : 'Break Ready'
    : timerState.status === 'running'
    ? 'Focusing'
    : timerState.status === 'paused'
    ? 'Focus Paused'
    : timerState.status === 'completed'
    ? 'Completed'
    : 'Ready';

  const handleSkipBreakAndResume = () => {
    if (onResumeFocus) {
      onResumeFocus();
    } else {
      onResume();
    }
  };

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

  // Dedicated Minimal Distraction-Free Fullscreen View
  if (isMinimalFullscreen) {
    const hasHours = timerState.remainingSeconds >= 3600;
    return (
      <div
        id="zen-minimal-fullscreen-timer"
        className="fixed inset-0 z-50 flex flex-col items-center justify-center bg-black select-none p-4 sm:p-8 lg:p-12 overflow-hidden h-[100dvh] w-screen"
        role="region"
        aria-label="Distraction-free fullscreen timer"
      >
        {/* Top-Left Audio Controls (remain accessible inside fullscreen) */}
        <div
          className="fixed z-50 flex items-center gap-2"
          style={{
            top: 'max(1rem, env(safe-area-inset-top, 1rem))',
            left: 'max(1rem, env(safe-area-inset-left, 1rem))',
          }}
        >
          <button
            id="fullscreen-ambient-toggle-btn"
            type="button"
            onClick={() => handleSelectAmbient(ambientSound === 'off' ? 'flute' : 'off')}
            className={`w-11 h-11 sm:w-12 sm:h-12 rounded-full border transition-all duration-150 ease-out flex items-center justify-center cursor-pointer shadow-lg active:scale-95 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-emerald-400/70 ${
              ambientSound !== 'off'
                ? 'bg-emerald-500/20 border-emerald-400/40 text-emerald-300'
                : 'bg-stone-900/80 hover:bg-stone-800 border-stone-800 text-stone-400 hover:text-white'
            }`}
            title={ambientSound !== 'off' ? 'Mute Ambient Sound (M)' : 'Play Ambient Sound (M)'}
            aria-label={ambientSound !== 'off' ? 'Mute Ambient Sound' : 'Play Ambient Sound'}
          >
            <Headphones className="w-5 h-5" />
          </button>
          <button
            id="fullscreen-sound-toggle-btn"
            type="button"
            onClick={onToggleSound}
            className={`w-11 h-11 sm:w-12 sm:h-12 rounded-full border transition-all duration-150 ease-out flex items-center justify-center cursor-pointer shadow-lg active:scale-95 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-emerald-400/70 ${
              soundEnabled
                ? 'bg-stone-900/80 hover:bg-stone-800 border-stone-800 text-stone-200'
                : 'bg-stone-900/60 border-stone-800/70 text-stone-500 hover:text-stone-300'
            }`}
            title={soundEnabled ? 'Mute Timer Chime' : 'Enable Timer Chime'}
            aria-label={soundEnabled ? 'Mute Timer Chime' : 'Enable Timer Chime'}
          >
            {soundEnabled ? <Volume2 className="w-5 h-5" /> : <VolumeX className="w-5 h-5" />}
          </button>
        </div>

        {/* Top-Right Exit Fullscreen X Button (Fixed, 44-56px touch target, safe-area insets) */}
        <button
          id="fullscreen-exit-btn"
          type="button"
          onClick={handleExitMinimalFullscreen}
          className="fixed z-50 w-11 h-11 sm:w-12 sm:h-12 rounded-full lg:w-14 lg:h-14 bg-stone-900/80 hover:bg-stone-800 text-stone-400 hover:text-white border border-stone-800 transition-all duration-150 ease-out flex items-center justify-center cursor-pointer shadow-lg active:scale-95 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-emerald-400/70"
          style={{
            top: 'max(1rem, env(safe-area-inset-top, 1rem))',
            right: 'max(1rem, env(safe-area-inset-right, 1rem))',
          }}
          title="Exit Fullscreen (Esc)"
          aria-label="Exit Fullscreen"
        >
          <X className="w-5 h-5 lg:w-6 lg:h-6" />
        </button>

        {/* Browser fullscreen restriction fallback notice */}
        {fullscreenFallbackNotice && (
          <div
            role="status"
            aria-live="polite"
            className="fixed z-50 left-1/2 -translate-x-1/2 px-3.5 py-1.5 rounded-xl bg-stone-900/95 border border-stone-700/80 text-stone-300 text-xs flex items-center gap-2 shadow-xl max-w-[90vw]"
            style={{ top: 'max(4.5rem, calc(env(safe-area-inset-top, 1rem) + 3.5rem))' }}
          >
            <span className="truncate">{fullscreenFallbackNotice}</span>
            <button
              type="button"
              onClick={() => setFullscreenFallbackNotice(null)}
              className="text-stone-400 hover:text-white cursor-pointer shrink-0"
              aria-label="Dismiss fullscreen notice"
            >
              <X className="w-3.5 h-3.5" />
            </button>
          </div>
        )}

        <div className="w-full max-w-5xl max-h-full flex flex-col items-center justify-center gap-4 sm:gap-7 lg:gap-10">
          {/* Task Title & Phase Status */}
          <div className="flex flex-col items-center gap-1.5 text-center px-14 sm:px-20">
            <span
              className={`text-[11px] sm:text-xs font-semibold uppercase tracking-[0.18em] ${
                isBreak ? 'text-sky-300' : 'text-emerald-400'
              }`}
            >
              {sessionStatusLabel}
            </span>
            <p className="text-sm sm:text-base lg:text-lg font-medium text-stone-300 truncate max-w-[80vw] sm:max-w-xl">
              {timerState.taskTitle || 'Deep Focus Session'}
            </p>
          </div>

          {/* Centered Viewport-Responsive Countdown */}
          <div
            id="fullscreen-timer-digits"
            className={`font-mono font-extralight tracking-tighter tabular-nums leading-none text-center select-none ${
              hasHours
                ? 'text-[clamp(3.25rem,min(16vw,32dvh),17rem)]'
                : 'text-[clamp(4.25rem,min(22vw,36dvh),21rem)]'
            } ${isBreak ? 'text-sky-300' : 'text-emerald-400'}`}
          >
            {formatTime(timerState.remainingSeconds)}
          </div>

          {/* Compact Focus / Break Preservation Readout */}
          <div className="flex flex-wrap items-stretch justify-center divide-x divide-stone-800/90 tabular-nums px-2">
            <div className="px-3 sm:px-4 text-center">
              <div className="text-[10px] uppercase tracking-wider text-stone-500">Original</div>
              <div className="mt-0.5 text-xs sm:text-sm font-mono font-medium text-stone-200">
                {formatCompactDuration(originalFocusSeconds)}
              </div>
            </div>
            <div className="px-3 sm:px-4 text-center">
              <div className="text-[10px] uppercase tracking-wider text-stone-500">Focused</div>
              <div className="mt-0.5 text-xs sm:text-sm font-mono font-medium text-emerald-300">
                {formatCompactDuration(completedFocusSeconds)}
              </div>
            </div>
            <div className="px-3 sm:px-4 text-center">
              <div className="text-[10px] uppercase tracking-wider text-stone-500">Remaining</div>
              <div className={`mt-0.5 text-xs sm:text-sm font-mono font-medium ${isBreak ? 'text-amber-300' : 'text-stone-200'}`}>
                {formatTime(remainingFocusSeconds)}
              </div>
            </div>
            {(isBreak || actualBreakSeconds > 0) && (
              <div className="px-3 sm:px-4 text-center">
                <div className="text-[10px] uppercase tracking-wider text-stone-500">Break</div>
                <div className="mt-0.5 text-xs sm:text-sm font-mono font-medium text-sky-300">
                  {formatCompactDuration(actualBreakSeconds)} / {formatCompactDuration(scheduledBreakSeconds)}
                </div>
              </div>
            )}
          </div>

          {/* Action Buttons Row directly below countdown: [ Pause/Resume ] [ Take Break / Resume Focus (Skip Break) ] [ Complete ] */}
          <div
            id="fullscreen-timer-controls"
            className="grid grid-cols-3 items-stretch gap-2.5 sm:gap-4 lg:gap-6 w-full max-w-md sm:max-w-xl lg:max-w-3xl px-1 sm:px-4"
          >
            {/* Button 1: Pause / Resume */}
            <button
              id="fullscreen-pause-toggle-btn"
              type="button"
              onClick={() => {
                if (isRunning) {
                  onPause();
                } else if (timerState.status === 'paused') {
                  onResume();
                } else {
                  onStart();
                }
              }}
              className="min-h-[48px] sm:min-h-[56px] lg:min-h-[64px] xl:min-h-[72px] py-3 sm:py-3.5 lg:py-4 xl:py-5 px-2.5 sm:px-5 lg:px-7 rounded-2xl lg:rounded-3xl font-semibold text-xs sm:text-base lg:text-lg xl:text-xl whitespace-nowrap bg-stone-900/90 hover:bg-stone-800 text-stone-200 border border-stone-700/80 hover:border-stone-600 transition-all duration-150 ease-out active:scale-95 cursor-pointer flex items-center justify-center shadow-lg shadow-stone-950/40 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-emerald-400/70"
              aria-label={isRunning ? 'Pause' : 'Resume'}
              title={
                isRunning
                  ? isBreak
                    ? 'Pause Break (Space)'
                    : 'Pause Focus (Space)'
                  : isBreak
                  ? 'Resume Break (Space)'
                  : 'Resume Focus (Space)'
              }
            >
              {isRunning ? (
                <>
                  <Pause className="w-4 h-4 sm:w-5 sm:h-5 lg:w-6 lg:h-6 mr-1.5 sm:mr-2 shrink-0" />
                  <span>Pause</span>
                </>
              ) : (
                <>
                  <Play className="w-4 h-4 sm:w-5 sm:h-5 lg:w-6 lg:h-6 mr-1.5 sm:mr-2 fill-current shrink-0" />
                  <span>Resume</span>
                </>
              )}
            </button>

            {/* Button 2: Take Break / Skip Break & Resume Focus */}
            <button
              id="fullscreen-break-toggle-btn"
              type="button"
              onClick={() => {
                if (isBreak) {
                  handleSkipBreakAndResume();
                } else {
                  onStartBreak();
                }
              }}
              className={`min-h-[48px] sm:min-h-[56px] lg:min-h-[64px] xl:min-h-[72px] py-3 sm:py-3.5 lg:py-4 xl:py-5 px-2.5 sm:px-5 lg:px-7 rounded-2xl lg:rounded-3xl font-semibold text-xs sm:text-base lg:text-lg xl:text-xl whitespace-nowrap transition-all duration-150 ease-out active:scale-95 cursor-pointer flex items-center justify-center shadow-lg focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-emerald-400/70 ${
                isBreak
                  ? 'bg-emerald-500 hover:bg-emerald-400 text-stone-950 border border-emerald-300 shadow-emerald-950/50'
                  : 'bg-amber-500/15 hover:bg-amber-500/25 text-amber-300 border border-amber-500/30 shadow-amber-950/40'
              }`}
              aria-label={isBreak ? 'Resume Focus' : 'Take Break'}
              title={isBreak ? 'Skip Break & Resume Focus (S)' : 'Take a Restorative Break'}
            >
              {isBreak ? 'Resume Focus' : 'Take Break'}
            </button>

            {/* Button 3: Complete */}
            <button
              id="fullscreen-complete-btn"
              type="button"
              disabled={isCompleting}
              onClick={() => {
                void handleCompleteAction(true);
              }}
              className="min-h-[48px] sm:min-h-[56px] lg:min-h-[64px] xl:min-h-[72px] py-3 sm:py-3.5 lg:py-4 xl:py-5 px-2.5 sm:px-5 lg:px-7 rounded-2xl lg:rounded-3xl font-bold text-xs sm:text-base lg:text-lg xl:text-xl whitespace-nowrap bg-emerald-500 hover:bg-emerald-400 disabled:opacity-60 disabled:cursor-not-allowed text-stone-950 border border-emerald-400/80 transition-all duration-150 ease-out active:scale-95 cursor-pointer flex items-center justify-center shadow-lg shadow-emerald-950/50 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-emerald-400/70"
              aria-label="Complete Session"
            >
              {isCompleting ? 'Saving...' : 'Complete'}
            </button>
          </div>

          {isBreak && (
            <p className="text-xs font-mono text-emerald-300/90">
              Press <kbd className="px-1.5 py-0.5 rounded bg-emerald-500/15 border border-emerald-500/30">S</kbd> or click Resume Focus to skip break &amp; continue remaining {formatTime(remainingFocusSeconds)}
            </p>
          )}
        </div>
      </div>
    );
  }

  return (
    <div
      id="zen-focus-fullscreen-overlay"
      className={`fixed inset-0 z-50 flex flex-col justify-between p-3 sm:p-6 select-none transition-colors duration-700 bg-gradient-to-b ${currentTheme.glow} ${currentTheme.bg} text-stone-100 overflow-hidden md:overflow-y-auto h-[100dvh] max-h-[100dvh] landscape-compact-container`}
    >
      {/* Subtle ambient focus halo behind the countdown stage */}
      <div
        aria-hidden="true"
        className={`pointer-events-none fixed left-1/2 top-1/2 -translate-x-1/2 -translate-y-1/2 w-[min(78vw,640px)] h-[min(56vh,460px)] rounded-full blur-[120px] transition-opacity duration-700 ${
          isBreak ? 'bg-sky-500/[0.09]' : currentTheme.ambientHalo
        } ${isRunning ? 'opacity-100' : 'opacity-60'}`}
      />

      {/* ========================================================
          UNIFIED RESPONSIVE HEADER (Single instance across Mobile,
          Landscape, Tablet & Desktop — zero duplicated buttons)
         ======================================================== */}
      <header className="relative z-20 w-full max-w-6xl mx-auto flex flex-wrap md:flex-nowrap items-center justify-between gap-2 shrink-0 px-2.5 py-2 sm:px-3.5 rounded-2xl bg-white/[0.02] backdrop-blur-md border border-white/[0.06] landscape-header-bar">
        {/* Left: Mode Indicator & Title (never wraps onto multiple lines) */}
        <div className="order-1 flex items-center space-x-2 shrink-0 whitespace-nowrap pl-1.5">
          <span
            className={`inline-block w-2 h-2 rounded-full shrink-0 transition-colors duration-300 ${
              isRunning
                ? isBreak
                  ? 'bg-sky-400 shadow-[0_0_8px_rgba(56,189,248,0.65)]'
                  : `${currentTheme.swatch} shadow-[0_0_8px_rgba(52,211,153,0.55)]`
                : 'bg-stone-600'
            }`}
          />
          <span className="text-xs sm:text-[13px] font-semibold tracking-[0.12em] uppercase text-stone-200 whitespace-nowrap">
            {isBreak ? 'Restorative Break' : 'Zen Deep Work'}
          </span>
        </div>

        {/* Center/Utility Toolbar: Calm borderless-at-rest controls */}
        <div className="order-3 md:order-2 w-full md:w-auto md:flex-1 min-w-0 flex items-center md:justify-center gap-1 overflow-x-auto whitespace-nowrap py-0.5 md:py-0 scrollbar-none [scrollbar-width:none] [-ms-overflow-style:none]">
          {/* Theme Dropdown Trigger */}
          <button
            id="zen-theme-selector-btn"
            type="button"
            onClick={() => {
              setShowThemeMenu(!showThemeMenu);
              setShowSoundMenu(false);
              setShowTaskMenu(false);
              setShowPresetsMenu(false);
            }}
            className="min-h-[34px] px-2.5 py-1 text-xs font-medium rounded-lg hover:bg-white/[0.07] text-stone-300 hover:text-white transition-all duration-150 ease-out flex items-center space-x-1.5 shrink-0 whitespace-nowrap cursor-pointer active:scale-95 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-emerald-400/70"
            title="Select Zen Theme"
          >
            <span className={`w-2 h-2 rounded-full inline-block shrink-0 ${currentTheme.swatch}`} />
            <span>{currentTheme.name}</span>
            <ChevronDown className="w-3 h-3 text-stone-500 shrink-0" />
          </button>

          {/* Presets Mode Selector (25/5, 50/10, 90/15, Custom) */}
          {onSelectMode && (
            <button
              id="zen-preset-selector-btn"
              type="button"
              onClick={() => {
                if (timerState.status !== 'running') {
                  setShowPresetsMenu(!showPresetsMenu);
                  setShowThemeMenu(false);
                  setShowSoundMenu(false);
                  setShowTaskMenu(false);
                }
              }}
              disabled={timerState.status === 'running'}
              className={`min-h-[34px] px-2.5 py-1 text-xs font-mono tabular-nums rounded-lg transition-all duration-150 ease-out flex items-center space-x-1 shrink-0 whitespace-nowrap focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-emerald-400/70 ${
                timerState.status === 'running'
                  ? 'text-stone-500 cursor-default'
                  : 'hover:bg-white/[0.07] text-stone-300 hover:text-white cursor-pointer active:scale-95'
              }`}
              title={timerState.status === 'running' ? 'Mode locked during session' : 'Select Focus Preset'}
            >
              <span>{timerState.mode === 'custom' ? `${timerState.focusMinutes}/${timerState.breakMinutes}` : timerState.mode}</span>
              {timerState.status !== 'running' && <ChevronDown className="w-3 h-3 text-stone-500 shrink-0" />}
            </button>
          )}

          {/* SINGLE Subject / Goal Selector */}
          <button
            id="zen-subject-selector-btn"
            type="button"
            onClick={() => {
              if (timerState.status !== 'running') {
                setShowTaskMenu(!showTaskMenu);
                setShowSoundMenu(false);
                setShowThemeMenu(false);
                setShowPresetsMenu(false);
              }
            }}
            disabled={timerState.status === 'running'}
            className={`min-h-[34px] px-3 py-1 rounded-lg border text-xs max-w-[210px] sm:max-w-[260px] lg:max-w-sm truncate transition-all duration-150 ease-out flex items-center space-x-1.5 shrink-0 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-emerald-400/70 ${
              timerState.status === 'running'
                ? 'bg-white/[0.02] border-white/[0.05] cursor-default text-stone-300'
                : 'bg-white/[0.04] hover:bg-white/[0.08] border-white/[0.08] text-stone-100 hover:border-white/[0.14] cursor-pointer active:scale-95'
            }`}
            title={timerState.status === 'running' ? 'Goal locked during active session' : 'Select Focus Goal / Subject'}
            aria-label="Select Focus Goal"
          >
            {timerState.isHabit ? (
              <span className="hidden lg:inline-flex text-[10px] text-emerald-300 font-medium shrink-0">
                Habit ·
              </span>
            ) : timerState.taskCategory ? (
              <span className="hidden lg:inline-flex text-[10px] text-stone-400 font-medium shrink-0">
                {timerState.taskCategory} ·
              </span>
            ) : null}
            <span className="truncate font-medium">
              {timerState.taskTitle || (isBreak ? 'Restorative Break' : 'Deep Work Session')}
            </span>
            {timerState.status !== 'running' && <ChevronDown className="w-3 h-3 text-stone-400 shrink-0" />}
          </button>

          <span className="hidden md:inline-block h-4 w-px bg-white/[0.08] mx-1 shrink-0" aria-hidden="true" />

          {/* Micro-Checklist Drawer Toggle */}
          <button
            id="zen-checklist-toggle-btn"
            type="button"
            onClick={() => {
              setShowChecklist(!showChecklist);
              setShowHistory(false);
            }}
            className={`min-h-[34px] px-2.5 py-1 rounded-lg transition-all duration-150 ease-out active:scale-95 flex items-center space-x-1 shrink-0 cursor-pointer focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-emerald-400/70 ${
              showChecklist
                ? 'bg-emerald-500/15 text-emerald-200'
                : 'hover:bg-white/[0.07] text-stone-300 hover:text-white'
            }`}
            title="Toggle Step-by-Step Micro-Checklist (C)"
            aria-label="Toggle Micro-Checklist"
          >
            <ListCheck className="w-3.5 h-3.5 text-emerald-400 shrink-0" />
            <span className="text-xs font-medium sm:hidden xl:inline">Tasks</span>
            {checklistItems.length > 0 && (
              <span className="text-[10px] text-emerald-300 font-mono tabular-nums font-semibold">
                {checklistItems.filter((c) => c.done).length}/{checklistItems.length}
              </span>
            )}
          </button>

          {/* History Drawer Toggle */}
          <button
            id="zen-history-toggle-btn"
            type="button"
            onClick={() => {
              setShowHistory(!showHistory);
              setShowChecklist(false);
            }}
            className={`min-h-[34px] px-2.5 py-1 rounded-lg transition-all duration-150 ease-out active:scale-95 flex items-center space-x-1 shrink-0 cursor-pointer focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-emerald-400/70 ${
              showHistory
                ? 'bg-white/[0.1] text-white'
                : 'hover:bg-white/[0.07] text-stone-300 hover:text-white'
            }`}
            title="Today's Focus Log"
            aria-label="Today's Focus Log"
          >
            <History className="w-3.5 h-3.5 text-stone-400 shrink-0" />
            <span className="text-xs font-medium sm:hidden xl:inline">Log</span>
          </button>

          {/* Breathing Guide Button */}
          <button
            id="zen-breathe-toggle-btn"
            type="button"
            onClick={() => setShowBreathingGuide(!showBreathingGuide)}
            className={`min-h-[34px] px-2.5 py-1 rounded-lg transition-all duration-150 ease-out active:scale-95 flex items-center space-x-1 shrink-0 cursor-pointer focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-emerald-400/70 ${
              showBreathingGuide
                ? 'bg-emerald-500/15 text-emerald-200'
                : 'hover:bg-white/[0.07] text-stone-300 hover:text-white'
            }`}
            title="Toggle Box Breathing (Pranayama) visual guide (B)"
            aria-label="Toggle Box Breathing guide"
          >
            <Wind className="w-3.5 h-3.5 text-emerald-400 shrink-0" />
            <span className="text-xs font-medium sm:hidden lg:inline">Breathe</span>
          </button>
        </div>

        {/* Right Critical Controls: Always visible & never clipped on any screen size */}
        <div className="order-2 md:order-3 flex items-center gap-0.5 shrink-0">
          {/* Ambient Music Toggle & Menu */}
          <button
            id="zen-audio-toggle-btn"
            type="button"
            onClick={() => {
              setShowSoundMenu(!showSoundMenu);
              setShowThemeMenu(false);
              setShowTaskMenu(false);
              setShowPresetsMenu(false);
            }}
            className={`min-w-[36px] min-h-[36px] px-2 py-1.5 rounded-lg transition-all duration-150 ease-out active:scale-95 flex items-center justify-center space-x-1.5 shrink-0 cursor-pointer focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-emerald-400/70 ${
              ambientSound !== 'off'
                ? 'bg-sky-500/15 text-sky-200'
                : 'hover:bg-white/[0.07] text-stone-400 hover:text-stone-100'
            }`}
            title="Meditation & Focus Ambient Soundscape (M)"
            aria-label="Ambient soundscapes"
          >
            <Headphones className={`w-4 h-4 shrink-0 ${ambientSound !== 'off' ? 'text-sky-300' : ''}`} />
            <span className="hidden xl:inline text-xs font-medium whitespace-nowrap">
              {ambientSound === 'off' ? 'Audio' : SOUND_OPTIONS.find((s) => s.type === ambientSound)?.label}
            </span>
          </button>

          {/* Chime Sound Toggle */}
          <button
            id="zen-chime-toggle-btn"
            type="button"
            onClick={onToggleSound}
            className="min-w-[36px] min-h-[36px] p-2 rounded-lg hover:bg-white/[0.07] text-stone-400 hover:text-stone-100 transition-all duration-150 ease-out active:scale-95 flex items-center justify-center shrink-0 cursor-pointer focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-emerald-400/70"
            title={soundEnabled ? 'Bell chime enabled' : 'Bell chime muted'}
            aria-label={soundEnabled ? 'Bell chime enabled' : 'Bell chime muted'}
          >
            {soundEnabled ? <Volume2 className="w-4 h-4 text-emerald-400" /> : <VolumeX className="w-4 h-4" />}
          </button>

          {/* Open Always-On-Top Floating Mini Timer (Document Picture-in-Picture) */}
          <button
            id="zen-floating-timer-btn"
            type="button"
            onClick={() => {
              if (onOpenFloatingTimer) {
                void onOpenFloatingTimer();
              }
            }}
            className={`min-w-[36px] min-h-[36px] p-2 rounded-lg transition-all duration-150 ease-out active:scale-95 flex items-center justify-center shrink-0 cursor-pointer focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-emerald-400/70 ${
              isFloatingTimerOpen
                ? 'bg-emerald-500/15 text-emerald-300'
                : 'hover:bg-white/[0.07] text-stone-400 hover:text-emerald-300'
            }`}
            title="Open Floating Timer"
            aria-label="Open Floating Timer"
          >
            <PictureInPicture2 className="w-4 h-4" />
          </button>

          {/* Fullscreen Timer Button */}
          <button
            id="zen-fullscreen-toggle-btn"
            type="button"
            onClick={handleEnterMinimalFullscreen}
            className="min-w-[36px] min-h-[36px] p-2 rounded-lg hover:bg-white/[0.07] text-stone-400 hover:text-emerald-400 transition-all duration-150 ease-out flex items-center justify-center shrink-0 cursor-pointer active:scale-95 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-emerald-400/70"
            title="Fullscreen Timer"
            aria-label="Fullscreen Timer"
          >
            <Maximize2 className="w-4 h-4" />
          </button>

          <span className="h-4 w-px bg-white/[0.08] mx-0.5 shrink-0" aria-hidden="true" />

          {/* Close / Minimize Button */}
          <button
            id="zen-close-btn"
            type="button"
            onClick={onClose}
            className="min-w-[36px] min-h-[36px] p-2 rounded-lg hover:bg-white/[0.09] text-stone-300 hover:text-white transition-all duration-150 ease-out active:scale-95 flex items-center justify-center shrink-0 cursor-pointer focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-emerald-400/70"
            title="Minimize Focus Mode (Esc)"
            aria-label="Close Focus Mode"
          >
            <X className="w-4 h-4" />
          </button>
        </div>
      </header>

      {/* Friendly Floating Timer Fallback Notice (only when Document PiP is unsupported or blocked) */}
      {floatingFallbackNotice && (
        <div
          id="zen-floating-fallback-notice"
          role="status"
          className="relative z-20 w-full max-w-2xl mx-auto mt-2.5 px-3.5 py-2.5 rounded-xl bg-stone-900/90 backdrop-blur-md border border-white/[0.1] text-xs text-stone-200 flex flex-col sm:flex-row sm:items-center justify-between gap-2.5 shadow-xl animate-in fade-in duration-150"
        >
          <p className="leading-relaxed text-stone-300">{floatingFallbackNotice}</p>
          <div className="flex items-center gap-2 shrink-0">
            {onOpenCompactFallback && (
              <button
                id="zen-open-compact-fallback-btn"
                type="button"
                onClick={() => {
                  onOpenCompactFallback();
                  onClose();
                }}
                className="min-h-[32px] px-3 py-1 rounded-lg bg-emerald-500/15 hover:bg-emerald-500/25 border border-emerald-400/40 text-emerald-300 font-semibold text-xs whitespace-nowrap transition-all duration-150 active:scale-95 cursor-pointer focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-emerald-400/70"
              >
                Use In-App Compact Mode
              </button>
            )}
            {onDismissFloatingNotice && (
              <button
                id="zen-dismiss-fallback-notice-btn"
                type="button"
                onClick={onDismissFloatingNotice}
                className="min-h-[32px] px-2.5 py-1 rounded-lg bg-white/[0.05] hover:bg-white/[0.1] border border-white/[0.08] text-stone-400 hover:text-stone-200 text-xs transition-all duration-150 active:scale-95 cursor-pointer focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-emerald-400/70"
              >
                Dismiss
              </button>
            )}
          </div>
        </div>
      )}

      {/* ========================================================
          RESPONSIVE DROPDOWNS & OVERLAYS (SHARED)
         ======================================================== */}
      {/* Theme Picker Dropdown */}
      {showThemeMenu && (
        <div className="fixed inset-x-3 top-14 md:absolute md:inset-x-auto md:left-6 md:top-16 w-auto md:w-56 max-w-sm mx-auto max-h-[calc(100dvh-4.5rem)] overflow-y-auto bg-stone-950/95 backdrop-blur-xl border border-white/[0.1] rounded-2xl shadow-2xl z-50 p-2 space-y-1 animate-in fade-in zoom-in-95 duration-150">
          <div className="flex items-center justify-between pb-1.5 px-2 border-b border-white/[0.07] mb-1">
            <span className="text-[11px] font-semibold text-stone-400 uppercase tracking-wider">Zen Theme</span>
            <button
              type="button"
              onClick={() => setShowThemeMenu(false)}
              aria-label="Close theme menu"
              className="text-stone-500 hover:text-stone-200 p-1 rounded-md hover:bg-white/[0.06] transition-colors cursor-pointer"
            >
              <X className="w-3.5 h-3.5" />
            </button>
          </div>
          {(Object.keys(THEME_STYLES) as ZenTheme[]).map((tKey) => {
            const t = THEME_STYLES[tKey];
            return (
              <button
                key={tKey}
                type="button"
                onClick={() => handleSelectTheme(tKey)}
                className={`w-full text-left px-3 py-2 rounded-xl text-xs flex items-center justify-between transition-colors cursor-pointer ${
                  theme === tKey
                    ? 'bg-white/[0.08] text-white font-semibold'
                    : 'text-stone-400 hover:bg-white/[0.05] hover:text-stone-200'
                }`}
              >
                <span className="flex items-center gap-2">
                  <span className={`w-2.5 h-2.5 rounded-full shrink-0 ${t.swatch}`} />
                  <span>{t.name}</span>
                </span>
                {theme === tKey && <Check className="w-3.5 h-3.5 text-emerald-400" />}
              </button>
            );
          })}
        </div>
      )}

      {/* Presets Mode Selector (25/5, 50/10, 90/15, Custom) */}
      {showPresetsMenu && onSelectMode && (
        <div className="fixed inset-x-3 top-14 md:absolute md:inset-x-auto md:left-28 md:top-16 w-auto md:w-56 max-w-sm mx-auto max-h-[calc(100dvh-4.5rem)] overflow-y-auto bg-stone-950/95 backdrop-blur-xl border border-white/[0.1] rounded-2xl shadow-2xl z-50 p-2 space-y-1 animate-in fade-in zoom-in-95 duration-150">
          <div className="flex items-center justify-between pb-1.5 px-2 border-b border-white/[0.07] mb-1">
            <span className="text-[11px] font-semibold text-stone-400 uppercase tracking-wider">Session Interval</span>
            <button
              type="button"
              onClick={() => setShowPresetsMenu(false)}
              aria-label="Close preset menu"
              className="text-stone-500 hover:text-stone-200 p-1 rounded-md hover:bg-white/[0.06] transition-colors cursor-pointer"
            >
              <X className="w-3.5 h-3.5" />
            </button>
          </div>
          {[
            { mode: '25/5' as FocusPresetMode, label: '25 / 5', desc: 'Standard Pomodoro' },
            { mode: '50/10' as FocusPresetMode, label: '50 / 10', desc: 'Deep Focus' },
            { mode: '90/15' as FocusPresetMode, label: '90 / 15', desc: 'Ultradian Cycle' },
          ].map((p) => (
            <button
              key={p.mode}
              type="button"
              onClick={() => {
                onSelectMode(p.mode);
                setShowPresetsMenu(false);
              }}
              className={`w-full text-left px-3 py-2 rounded-xl text-xs flex items-center justify-between transition-colors cursor-pointer ${
                timerState.mode === p.mode
                  ? 'bg-white/[0.08] text-white font-semibold'
                  : 'text-stone-300 hover:bg-white/[0.05] hover:text-stone-100'
              }`}
            >
              <div>
                <div className="font-mono font-medium tabular-nums">{p.label}</div>
                <div className="text-[10px] text-stone-500">{p.desc}</div>
              </div>
              {timerState.mode === p.mode && <Check className="w-3.5 h-3.5 text-emerald-400" />}
            </button>
          ))}

          <button
            type="button"
            onClick={() => {
              setShowPresetsMenu(false);
              setShowCustomModal(true);
            }}
            className={`w-full text-left px-3 py-2 rounded-xl text-xs flex items-center justify-between transition-colors cursor-pointer border-t border-white/[0.07] mt-1 pt-2 ${
              timerState.mode === 'custom'
                ? 'bg-white/[0.08] text-white font-semibold'
                : 'text-stone-300 hover:bg-white/[0.05] hover:text-white'
            }`}
          >
            <div>
              <div className="font-mono font-medium tabular-nums">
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
        <div className="fixed inset-x-3 top-14 md:absolute md:inset-x-auto md:left-1/2 md:-translate-x-1/2 md:top-16 w-auto md:w-80 max-w-sm mx-auto max-h-[calc(100dvh-4.5rem)] overflow-y-auto bg-stone-950/95 backdrop-blur-xl border border-white/[0.1] rounded-2xl shadow-2xl z-50 p-3 text-left space-y-2 animate-in fade-in zoom-in-95 duration-150">
          <div className="px-1 py-1 text-[11px] font-semibold text-stone-400 uppercase tracking-wider flex items-center justify-between border-b border-white/[0.07] pb-2">
            <span>Select Focus Goal</span>
            <button
              type="button"
              onClick={() => setShowTaskMenu(false)}
              aria-label="Close goal menu"
              className="text-stone-500 hover:text-stone-200 p-1 rounded-md hover:bg-white/[0.06] transition-colors cursor-pointer"
            >
              <X className="w-3.5 h-3.5" />
            </button>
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
              className="flex-1 bg-white/[0.04] border border-white/[0.09] rounded-xl px-3 py-1.5 text-xs text-white placeholder-stone-500 focus:outline-none focus:border-emerald-500/70"
            />
            <button
              type="button"
              onClick={handleAddCustomTask}
              aria-label="Apply custom focus task"
              className="p-2 rounded-xl bg-emerald-500 hover:bg-emerald-400 text-stone-950 font-bold transition-colors active:scale-95 cursor-pointer"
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
              todayTasks.map((item) => {
                const resolvedItemId = item.isHabit
                  ? item.habitId || item.id.replace(/^h_item_/, '')
                  : item.id;
                const isSelected = timerState.taskId === resolvedItemId;
                return (
                  <button
                    key={item.id}
                    type="button"
                    onClick={() => {
                      const entityType = item.isHabit
                        ? 'habit'
                        : item.isRevisionTask
                        ? 'revision'
                        : item.isSyllabusBacked || item.syllabusTopicId
                        ? 'syllabus'
                        : 'task';
                      const revisionLabel =
                        item.isRevisionTask && typeof item.revisionStepIndex === 'number' && item.revisionStepIndex >= 1
                          ? `R${item.revisionStepIndex}`
                          : undefined;
                      onSelectTask({
                        id: resolvedItemId,
                        entityType,
                        habitId: item.isHabit ? resolvedItemId : undefined,
                        title: item.title,
                        category: item.category,
                        isHabit: item.isHabit,
                        syllabusTopicId: item.syllabusTopicId,
                        syllabusSubject: item.studySubject || item.revisionSubject,
                        revisionScheduleId: item.revisionScheduleId,
                        revisionStepIndex: item.revisionStepIndex,
                        revisionLabel,
                      });
                      setShowTaskMenu(false);
                    }}
                    className={`w-full text-left px-2.5 py-2 rounded-xl text-xs flex items-center justify-between transition-colors cursor-pointer ${
                      isSelected
                        ? 'bg-white/[0.08] text-white font-medium'
                        : 'text-stone-300 hover:bg-white/[0.05]'
                    }`}
                  >
                    <div className="truncate pr-2">
                      <div className="truncate flex items-center space-x-1.5">
                        {item.isTopPriority && <Star className="w-3 h-3 text-amber-400 fill-amber-400 shrink-0" />}
                        <span className="truncate">{item.title}</span>
                      </div>
                      <div className="text-[10px] text-stone-500 mt-0.5">{item.category}</div>
                    </div>
                    {isSelected && <Check className="w-3.5 h-3.5 text-emerald-400 shrink-0" />}
                  </button>
                );
              })
            )}
          </div>
        </div>
      )}

      {/* Sound Menu */}
      {showSoundMenu && (
        <div className="fixed inset-x-3 top-14 md:absolute md:inset-x-auto md:right-4 md:top-16 w-auto md:w-72 max-w-sm mx-auto max-h-[calc(100dvh-4.5rem)] overflow-y-auto bg-stone-950/95 backdrop-blur-xl border border-white/[0.1] rounded-2xl shadow-2xl z-50 p-3 space-y-3 animate-in fade-in zoom-in-95 duration-150">
          <div className="flex items-center justify-between pb-2 border-b border-white/[0.07]">
            <span className="text-[11px] font-semibold text-stone-300 uppercase tracking-wider">
              Ambient Audio
            </span>
            <button
              type="button"
              onClick={() => setShowSoundMenu(false)}
              aria-label="Close audio menu"
              className="text-stone-500 hover:text-stone-200 p-1 rounded-md hover:bg-white/[0.06] transition-colors cursor-pointer"
            >
              <X className="w-3.5 h-3.5" />
            </button>
          </div>

          {/* Volume Slider */}
          <div className="space-y-1.5 px-1">
            <div className="flex justify-between text-[11px] text-stone-400">
              <span>Master Volume</span>
              <span className="font-mono tabular-nums">{Math.round(ambientVolume * 100)}%</span>
            </div>
            <input
              type="range"
              min="0"
              max="1"
              step="0.05"
              value={ambientVolume}
              onChange={handleVolumeChange}
              aria-label="Ambient audio volume"
              className="w-full accent-sky-400 cursor-pointer h-1.5 bg-white/[0.08] rounded-lg"
            />
          </div>

          {/* Sound Types */}
          <div className="space-y-1 max-h-56 overflow-y-auto pr-0.5">
            {SOUND_OPTIONS.map((s) => (
              <button
                key={s.type}
                type="button"
                onClick={() => handleSelectAmbient(s.type)}
                className={`w-full text-left px-2.5 py-2 rounded-xl text-xs transition-colors cursor-pointer flex items-center justify-between ${
                  ambientSound === s.type
                    ? 'bg-sky-500/15 border border-sky-400/30 text-sky-200'
                    : 'text-stone-400 hover:bg-white/[0.05] hover:text-stone-200'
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

      {/* Main Stage Container: Vertical stack on Portrait/Desktop, 2-column split on compact Landscape */}
      <div className="relative flex-1 flex flex-col items-center justify-between gap-4 min-h-0 w-full max-w-5xl mx-auto landscape-split-grid">
        {/* Slide-Over Checklist Drawer */}
        {showChecklist && (
          <div className="absolute right-0 top-0 bottom-0 w-80 max-w-[calc(100vw-1rem)] bg-stone-950/95 backdrop-blur-xl border-l border-white/[0.08] p-4 shadow-2xl z-40 flex flex-col justify-between animate-in slide-in-from-right duration-200">
            <div>
              <div className="flex items-center justify-between pb-3 border-b border-white/[0.07] mb-3">
                <div className="flex items-center space-x-2">
                  <ListCheck className="w-4 h-4 text-emerald-400" />
                  <span className="text-xs font-semibold text-stone-200 uppercase tracking-wider">
                    Session Sub-Tasks
                  </span>
                </div>
                <button
                  type="button"
                  onClick={() => setShowChecklist(false)}
                  aria-label="Close session sub-tasks"
                  className="text-stone-500 hover:text-stone-200 p-1 rounded-md hover:bg-white/[0.06] transition-colors cursor-pointer"
                >
                  <X className="w-3.5 h-3.5" />
                </button>
              </div>

              {/* Add Checklist Input */}
              <div className="flex items-center space-x-1.5 mb-3">
                <input
                  type="text"
                  placeholder="Add step or milestone..."
                  value={newChecklistText}
                  onChange={(e) => setNewChecklistText(e.target.value)}
                  onKeyDown={(e) => {
                    if (e.key === 'Enter') handleAddChecklistItem();
                  }}
                  className="flex-1 bg-white/[0.04] border border-white/[0.09] rounded-lg px-2.5 py-1.5 text-xs text-white placeholder-stone-500 focus:outline-none focus:border-emerald-500/70"
                />
                <button
                  type="button"
                  onClick={handleAddChecklistItem}
                  aria-label="Add sub-task"
                  className="p-1.5 rounded-lg bg-emerald-500 hover:bg-emerald-400 text-stone-950 font-bold transition-colors active:scale-95 cursor-pointer"
                >
                  <Plus className="w-4 h-4" />
                </button>
              </div>

              {/* Items List */}
              <div className="space-y-1.5 max-h-[48vh] overflow-y-auto pr-1">
                {checklistItems.length === 0 ? (
                  <p className="text-xs text-stone-500 py-4 text-center">
                    Break your session into micro-steps to stay accountable.
                  </p>
                ) : (
                  checklistItems.map((item) => (
                    <div
                      key={item.id}
                      className="flex items-center justify-between p-2 rounded-lg bg-white/[0.03] hover:bg-white/[0.05] transition-colors group"
                    >
                      <button
                        type="button"
                        onClick={() => handleToggleChecklistItem(item.id)}
                        className="flex items-center space-x-2 flex-1 text-left min-w-0 cursor-pointer"
                      >
                        <span
                          className={`w-4 h-4 rounded flex items-center justify-center border shrink-0 transition-colors ${
                            item.done
                              ? 'bg-emerald-500 border-emerald-500 text-stone-950'
                              : 'border-stone-600 bg-transparent'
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
                        type="button"
                        onClick={() => handleDeleteChecklistItem(item.id)}
                        aria-label={`Remove sub-task ${item.text}`}
                        className="opacity-100 sm:opacity-0 sm:group-hover:opacity-100 focus:opacity-100 text-stone-500 hover:text-rose-400 transition-opacity cursor-pointer p-1"
                      >
                        <Trash2 className="w-3.5 h-3.5" />
                      </button>
                    </div>
                  ))
                )}
              </div>
            </div>

            <div className="text-[11px] text-stone-500 pt-2 border-t border-white/[0.07]">
              Press <kbd className="px-1 py-0.5 rounded bg-white/[0.06] text-stone-400">C</kbd> to toggle
            </div>
          </div>
        )}

        {/* Slide-Over History Drawer */}
        {showHistory && (
          <div className="absolute left-0 top-0 bottom-0 w-80 max-w-[calc(100vw-1rem)] bg-stone-950/95 backdrop-blur-xl border-r border-white/[0.08] p-4 shadow-2xl z-40 flex flex-col justify-between animate-in slide-in-from-left duration-200">
            <div>
              <div className="flex items-center justify-between pb-3 border-b border-white/[0.07] mb-3">
                <div className="flex items-center space-x-2">
                  <History className="w-4 h-4 text-emerald-400" />
                  <span className="text-xs font-semibold text-stone-200 uppercase tracking-wider">
                    Today's Focus Log
                  </span>
                </div>
                <button
                  type="button"
                  onClick={() => setShowHistory(false)}
                  aria-label="Close focus log"
                  className="text-stone-500 hover:text-stone-200 p-1 rounded-md hover:bg-white/[0.06] transition-colors cursor-pointer"
                >
                  <X className="w-3.5 h-3.5" />
                </button>
              </div>

              {/* Sessions List */}
              <div className="space-y-2 max-h-[50vh] overflow-y-auto pr-1">
                {todaySessions.length === 0 ? (
                  <p className="text-xs text-stone-500 py-4 text-center">
                    No completed focus intervals yet today. Start your first session.
                  </p>
                ) : (
                  todaySessions.map((s) => (
                    <div
                      key={s.id}
                      className="p-2.5 rounded-xl bg-white/[0.03] border border-white/[0.06] space-y-1"
                    >
                      <div className="flex items-center justify-between text-xs gap-2">
                        <span className="font-medium text-stone-200 truncate">
                          {s.taskTitle}
                        </span>
                        <span className="font-mono tabular-nums text-emerald-400 font-semibold shrink-0">
                          {Math.round(s.actualSecondsSpent / 60)} min
                        </span>
                      </div>
                      <div className="flex items-center justify-between text-[10px] text-stone-500">
                        <span>{s.taskCategory || 'General'}</span>
                        <span className="font-mono tabular-nums">{s.mode}</span>
                      </div>
                      {Array.isArray(s.tags) && s.tags.length > 0 && (
                        <div className="text-[10px] text-emerald-400/90 font-medium truncate">
                          {s.tags.map((tag) => `#${tag}`).join(' · ')}
                        </div>
                      )}
                      {s.notes && (
                        <p className="text-[10px] text-stone-400 italic line-clamp-2 leading-relaxed">
                          {s.notes}
                        </p>
                      )}
                    </div>
                  ))
                )}
              </div>
            </div>

            <div className="text-[11px] text-stone-400 pt-2 border-t border-white/[0.07] flex justify-between font-mono tabular-nums">
              <span>Total Focused</span>
              <span className="text-emerald-400 font-semibold">
                {Math.round(todaySessions.reduce((acc, curr) => acc + curr.actualSecondsSpent, 0) / 60)} mins
              </span>
            </div>
          </div>
        )}

        {/* Center Stage: Timer & Breathing Circle (Single Goal Selector lives cleanly in the top toolbar) */}
        <main className="flex flex-col items-center justify-center text-center py-2 px-3 w-full my-auto min-w-0">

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
              className={`font-mono font-extralight tracking-tighter tabular-nums text-[clamp(3.8rem,16vw,7rem)] md:text-[10.5rem] leading-none transition-colors duration-500 landscape-timer-digits ${
                isBreak ? 'text-sky-300' : currentTheme.timerColor
              }`}
            >
              {formatTime(timerState.remainingSeconds)}
            </div>

            {/* Smooth Hairline Progress Bar */}
            <div
              role="progressbar"
              aria-valuenow={progressPercent}
              aria-valuemin={0}
              aria-valuemax={100}
              aria-label="Focus session progress"
              className="w-56 xs:w-64 sm:w-80 md:w-96 h-1 bg-white/[0.08] rounded-full overflow-hidden mt-4 sm:mt-6 landscape-progress-bar"
            >
              <div
                className={`h-full transition-[width] duration-700 ease-out rounded-full ${
                  isBreak ? 'bg-sky-400' : currentTheme.progressBar
                }`}
                style={{ width: `${progressPercent}%` }}
              />
            </div>

            {/* Metrics line */}
            <div className="flex items-center space-x-2 sm:space-x-3 text-[11px] sm:text-xs text-stone-400 mt-3 font-mono tabular-nums landscape-metrics-text">
              <span className={isBreak ? 'text-sky-300 font-semibold' : `${currentTheme.accentText} font-semibold`}>
                {sessionStatusLabel}
              </span>
              <span className="text-stone-700">·</span>
              <span className="text-stone-300">{progressPercent}% Complete</span>
              <span className="text-stone-700">·</span>
              <span>{Math.floor(timerState.elapsedSeconds / 60)}m Elapsed</span>
            </div>

            {/* Clean Hairline Session Duration Breakdown Strip */}
            <div
              id="zen-session-breakdown"
              className="mt-4 flex flex-wrap items-stretch justify-center divide-x divide-white/[0.08] rounded-xl bg-white/[0.025] py-2 px-1 tabular-nums max-w-xl"
            >
              <div className="px-3.5 text-center">
                <div className="text-[10px] uppercase tracking-wider text-stone-500">Original</div>
                <div className="mt-0.5 text-xs font-mono font-medium text-stone-200">
                  {formatCompactDuration(originalFocusSeconds)}
                </div>
              </div>
              <div className="px-3.5 text-center">
                <div className="text-[10px] uppercase tracking-wider text-stone-500">Focused</div>
                <div className="mt-0.5 text-xs font-mono font-medium text-emerald-300">
                  {formatCompactDuration(completedFocusSeconds)}
                </div>
              </div>
              <div className="px-3.5 text-center">
                <div className="text-[10px] uppercase tracking-wider text-stone-500">Remaining</div>
                <div className={`mt-0.5 text-xs font-mono font-medium ${isBreak ? 'text-amber-300' : 'text-stone-200'}`}>
                  {formatTime(remainingFocusSeconds)}
                </div>
              </div>
              {(isBreak || actualBreakSeconds > 0) && (
                <div className="px-3.5 text-center">
                  <div className="text-[10px] uppercase tracking-wider text-stone-500">Break</div>
                  <div className="mt-0.5 text-xs font-mono font-medium text-sky-300">
                    {formatCompactDuration(actualBreakSeconds)} / {formatCompactDuration(scheduledBreakSeconds)}
                  </div>
                </div>
              )}
            </div>

            {/* Prominent Skip Break & Resume Focus Banner during Break Phase */}
            {isBreak && (
              <div className="mt-4 flex flex-col items-center gap-1.5">
                <button
                  id="zen-skip-break-resume-btn"
                  type="button"
                  onClick={handleSkipBreakAndResume}
                  className="min-h-[44px] px-5 sm:px-7 py-2.5 rounded-2xl bg-emerald-500 hover:bg-emerald-400 text-stone-950 font-semibold text-xs sm:text-sm shadow-[0_12px_32px_-12px_rgba(16,185,129,0.5)] transition-colors active:scale-95 flex items-center gap-2 cursor-pointer focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-emerald-300"
                  title="End break early and resume remaining focus time (S)"
                >
                  <SkipForward className="w-4 h-4 shrink-0" />
                  <span>Skip Break &amp; Resume Focus ({formatTime(remainingFocusSeconds)} left)</span>
                </button>
              </div>
            )}

            {/* Quick Session Extenders (+5 min, +10 min) */}
            {onAddTime && (
              <div className="flex items-center space-x-2 mt-3.5 sm:mt-4 landscape-extenders-row">
                <button
                  type="button"
                  onClick={() => onAddTime(5)}
                  className="min-h-[34px] px-3.5 py-1 rounded-xl text-xs font-mono tabular-nums bg-white/[0.03] hover:bg-white/[0.08] border border-white/[0.07] hover:border-white/[0.14] text-stone-300 hover:text-white transition-colors flex items-center space-x-1 cursor-pointer active:scale-95 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-emerald-400/70"
                  title={isBreak ? 'Extend break by 5 minutes (focus time remains preserved)' : 'Add 5 minutes to this focus session'}
                >
                  <Plus className="w-3 h-3 text-emerald-400" />
                  <span>+5 min</span>
                </button>
                <button
                  type="button"
                  onClick={() => onAddTime(10)}
                  className="min-h-[34px] px-3.5 py-1 rounded-xl text-xs font-mono tabular-nums bg-white/[0.03] hover:bg-white/[0.08] border border-white/[0.07] hover:border-white/[0.14] text-stone-300 hover:text-white transition-colors flex items-center space-x-1 cursor-pointer active:scale-95 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-emerald-400/70"
                  title={isBreak ? 'Extend break by 10 minutes (focus time remains preserved)' : 'Add 10 minutes to this focus session'}
                >
                  <Plus className="w-3 h-3 text-emerald-400" />
                  <span>+10 min</span>
                </button>
              </div>
            )}
          </div>
        </main>

        {/* ========================================================
            UNIFIED TIMER ACTION CONTROLS (Rendered ONCE in DOM —
            bottom-centered on Portrait/Desktop, side-by-side right
            column in low-height Mobile Landscape via CSS Grid)
           ======================================================== */}
        <footer
          id="zen-timer-controls"
          className="relative z-10 w-full max-w-sm md:max-w-xl mx-auto flex flex-col items-center space-y-2.5 md:space-y-3 shrink-0 pb-[max(0.75rem,env(safe-area-inset-bottom,12px))] md:pb-1 pt-1 landscape-actions-panel"
        >
          {/* Single Action Buttons Row */}
          <div className="w-full md:w-auto flex items-center justify-center gap-2.5 md:gap-3 px-2 py-1.5 rounded-3xl bg-white/[0.025] border border-white/[0.06] landscape-actions-dock">
            {/* Reset / Stop Button */}
            <button
              id="zen-reset-btn"
              type="button"
              onClick={handleRequestStop}
              className="w-12 h-12 rounded-2xl md:w-auto md:h-auto md:p-3.5 landscape-icon-btn hover:bg-white/[0.08] text-stone-400 hover:text-stone-100 transition-all duration-150 ease-out flex items-center justify-center shrink-0 active:scale-95 cursor-pointer focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-emerald-400/70"
              title="Reset timer"
              aria-label="Reset timer"
            >
              <RotateCcw className="w-5 h-5" />
            </button>

            {/* Single Primary Play / Pause / Resume CTA */}
            {isRunning ? (
              <button
                id="zen-primary-action-btn"
                type="button"
                onClick={onPause}
                className="flex-1 md:flex-none h-12 md:h-auto px-5 md:px-10 md:py-4 landscape-primary-btn rounded-2xl md:rounded-3xl bg-white/[0.1] hover:bg-white/[0.15] border border-white/[0.14] text-stone-100 font-semibold text-sm md:text-lg transition-all duration-150 ease-out active:scale-95 flex items-center justify-center space-x-2 md:space-x-3 cursor-pointer whitespace-nowrap focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-emerald-400/70"
                title={isBreak ? 'Pause break (Space)' : 'Pause focus session (Space)'}
              >
                <Pause className="w-5 h-5 md:w-6 md:h-6 shrink-0" />
                <span>{isBreak ? 'Pause Break' : 'Pause Focus'}</span>
              </button>
            ) : (
              <button
                id="zen-primary-action-btn"
                type="button"
                onClick={timerState.status === 'paused' ? onResume : onStart}
                className={`flex-1 md:flex-none h-12 md:h-auto px-5 md:px-10 md:py-4 landscape-primary-btn rounded-2xl md:rounded-3xl font-semibold text-sm md:text-lg transition-all duration-150 ease-out active:scale-95 flex items-center justify-center space-x-2 md:space-x-3 cursor-pointer whitespace-nowrap focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-emerald-300 ${
                  isBreak
                    ? 'bg-sky-500/25 hover:bg-sky-500/35 border border-sky-400/40 text-sky-100'
                    : currentTheme.accent
                }`}
                title="Start or resume session (Space)"
              >
                <Play className="w-5 h-5 md:w-6 md:h-6 fill-current shrink-0" />
                <span>
                  {isBreak
                    ? timerState.status === 'paused'
                      ? 'Resume Break'
                      : 'Start Break'
                    : timerState.status === 'paused'
                    ? 'Resume Focus'
                    : 'Begin Deep Work'}
                </span>
              </button>
            )}

            {/* Complete Session Button */}
            <button
              id="zen-complete-btn"
              type="button"
              disabled={isCompleting}
              onClick={() => {
                void handleCompleteAction(false);
              }}
              className="w-12 h-12 rounded-2xl md:w-auto md:h-auto md:p-3.5 landscape-icon-btn hover:bg-emerald-500/15 disabled:opacity-60 disabled:cursor-not-allowed text-stone-400 hover:text-emerald-300 transition-all duration-150 ease-out flex items-center justify-center shrink-0 active:scale-95 cursor-pointer focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-emerald-400/70"
              title="Complete Session & Log Time"
              aria-label="Complete Session"
            >
              <CheckCircle2 className="w-5 h-5" />
            </button>

            {/* Break Button (when focusing) OR Quick Skip Break Icon Button (when on break) */}
            {!isBreak ? (
              <button
                id="zen-break-btn"
                type="button"
                onClick={onStartBreak}
                className="w-12 h-12 rounded-2xl md:w-auto md:h-auto md:p-3.5 landscape-icon-btn hover:bg-sky-500/15 text-stone-400 hover:text-sky-300 transition-all duration-150 ease-out flex items-center justify-center shrink-0 active:scale-95 cursor-pointer focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-sky-400/70"
                title="Switch to Restorative Break"
                aria-label="Switch to Restorative Break"
              >
                <Coffee className="w-5 h-5" />
              </button>
            ) : (
              <button
                id="zen-skip-break-icon-btn"
                type="button"
                onClick={handleSkipBreakAndResume}
                className="w-12 h-12 rounded-2xl md:w-auto md:h-auto md:p-3.5 landscape-icon-btn bg-emerald-500/15 hover:bg-emerald-500/25 text-emerald-300 hover:text-emerald-200 transition-all duration-150 ease-out flex items-center justify-center shrink-0 active:scale-95 cursor-pointer focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-emerald-400/70"
                title="Skip Break & Resume Focus (S)"
                aria-label="Skip Break & Resume Focus"
              >
                <SkipForward className="w-5 h-5" />
              </button>
            )}
          </div>

          {/* Collapsible Quick Tags & Session Note */}
          <div className="w-full max-w-md flex flex-col items-center gap-2">
            <button
              id="zen-session-notes-toggle-btn"
              type="button"
              onClick={() => setShowSessionNotes((prev) => !prev)}
              aria-expanded={showSessionNotes}
              className="min-h-[34px] sm:min-h-[30px] inline-flex items-center gap-1.5 px-3 rounded-lg text-[11px] font-medium hover:bg-white/[0.06] text-stone-400 hover:text-stone-200 transition-colors cursor-pointer"
            >
              <Tag className="w-3.5 h-3.5 text-emerald-400" aria-hidden="true" />
              <span>
                {selectedTags.length > 0 || sessionNotes.trim()
                  ? `Session tags & note (${selectedTags.length}${sessionNotes.trim() ? ' + note' : ''})`
                  : isBreak
                    ? 'Break check-in: tag or jot a takeaway'
                    : 'Add tag or note before finishing'}
              </span>
            </button>

            {showSessionNotes && (
              <div
                id="zen-session-notes-panel"
                className="w-full rounded-2xl bg-stone-950/95 backdrop-blur-xl border border-white/[0.09] p-3 text-left space-y-2.5 shadow-xl"
              >
                <div className="flex flex-wrap gap-1.5">
                  {FOCUS_SESSION_PRESET_TAGS.map((tag) => {
                    const active = selectedTags.includes(tag);
                    return (
                      <button
                        key={tag}
                        type="button"
                        onClick={() => toggleSessionTag(tag)}
                        aria-pressed={active}
                        className={`min-h-[34px] sm:min-h-[28px] px-2.5 rounded-lg text-[11px] font-semibold border transition-colors cursor-pointer ${
                          active
                            ? 'bg-emerald-500/20 border-emerald-400/60 text-emerald-200'
                            : 'bg-white/[0.03] border-white/[0.08] text-stone-400 hover:text-stone-200 hover:bg-white/[0.07]'
                        }`}
                      >
                        {tag}
                      </button>
                    );
                  })}
                </div>
                <div className="relative">
                  <FileText className="w-3.5 h-3.5 text-stone-500 absolute left-2.5 top-2.5 pointer-events-none" aria-hidden="true" />
                  <textarea
                    id="zen-session-notes-input"
                    value={sessionNotes}
                    onChange={(e) => setSessionNotes(e.target.value.slice(0, MAX_FOCUS_NOTES_LENGTH))}
                    rows={2}
                    placeholder={
                      isBreak
                        ? 'Jot what clicked or your next step after the break...'
                        : 'Optional note: pages read, problem solved, next step...'
                    }
                    className="w-full pl-8 pr-3 py-2 text-xs bg-white/[0.04] border border-white/[0.1] rounded-xl text-stone-100 placeholder:text-stone-500 focus:outline-none focus:border-emerald-400/60 resize-none"
                  />
                </div>
              </div>
            )}
          </div>

          {/* Auto mark complete preference */}
          {timerState.taskId && onToggleAutoMarkTaskComplete && (
            <label className="flex items-center space-x-2 text-[11px] md:text-xs text-stone-400 hover:text-stone-200 cursor-pointer select-none px-2 py-0.5 rounded-lg transition-colors">
              <input
                type="checkbox"
                checked={markTaskCompleteCheckbox}
                onChange={(e) => {
                  const checked = e.target.checked;
                  setMarkTaskCompleteCheckbox(checked);
                  onToggleAutoMarkTaskComplete(checked);
                }}
                className="rounded bg-stone-900 border-stone-700 accent-emerald-500 text-emerald-500 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-emerald-400/70 cursor-pointer w-3.5 h-3.5"
              />
              <span className="truncate">Auto-mark task completed on finish</span>
            </label>
          )}

          {/* Keyboard Hints (Desktop only; automatically hidden on touch phones & low-height landscape) */}
          <div className="hidden md:flex zen-keyboard-hints text-[11px] text-stone-500 font-mono text-center items-center space-x-2.5">
            <span>
              <kbd className="px-1.5 py-0.5 rounded-md bg-white/[0.04] border border-white/[0.09] text-stone-400">Space</kbd>{' '}
              Play/Pause
            </span>
            {isBreak && (
              <>
                <span className="text-stone-700">·</span>
                <span className="text-emerald-400/90">
                  <kbd className="px-1.5 py-0.5 rounded-md bg-emerald-500/10 border border-emerald-500/30 text-emerald-300">S</kbd>{' '}
                  Skip Break
                </span>
              </>
            )}
            <span className="text-stone-700">·</span>
            <span>
              <kbd className="px-1.5 py-0.5 rounded-md bg-white/[0.04] border border-white/[0.09] text-stone-400">F</kbd> Fullscreen
            </span>
            <span className="text-stone-700">·</span>
            <span>
              <kbd className="px-1.5 py-0.5 rounded-md bg-white/[0.04] border border-white/[0.09] text-stone-400">C</kbd> Tasks
            </span>
            <span className="text-stone-700">·</span>
            <span>
              <kbd className="px-1.5 py-0.5 rounded-md bg-white/[0.04] border border-white/[0.09] text-stone-400">B</kbd> Breathe
            </span>
            <span className="text-stone-700">·</span>
            <span>
              <kbd className="px-1.5 py-0.5 rounded-md bg-white/[0.04] border border-white/[0.09] text-stone-400">M</kbd> Music
            </span>
            <span className="text-stone-700">·</span>
            <span>
              <kbd className="px-1.5 py-0.5 rounded-md bg-white/[0.04] border border-white/[0.09] text-stone-400">Esc</kbd> Exit
            </span>
          </div>
        </footer>
      </div>

      {/* Custom Duration Modal */}
      {showCustomModal && (
        <div className="fixed inset-0 z-60 bg-black/80 backdrop-blur-xs flex items-center justify-center p-4 animate-in fade-in duration-150">
          <div className="bg-stone-950 border border-white/[0.1] rounded-2xl max-w-sm w-full p-6 text-stone-100 space-y-4 shadow-2xl">
            <div className="flex items-center justify-between pb-2.5 border-b border-white/[0.08]">
              <h3 className="font-semibold text-sm flex items-center space-x-2">
                <Sliders className="w-4 h-4 text-emerald-400" />
                <span>Custom Interval Duration</span>
              </h3>
              <button
                type="button"
                onClick={() => setShowCustomModal(false)}
                aria-label="Close custom duration dialog"
                className="text-stone-400 hover:text-white p-1 rounded-md hover:bg-white/[0.06] transition-colors cursor-pointer"
              >
                <X className="w-4 h-4" />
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
                className="px-3 py-1.5 rounded-xl text-xs text-stone-400 hover:text-white transition-all duration-150 ease-out active:scale-95 cursor-pointer"
              >
                Cancel
              </button>
              <button
                onClick={handleApplyCustomMinutes}
                className="px-4 py-2 rounded-xl text-xs font-bold bg-emerald-500 hover:bg-emerald-400 text-stone-950 transition-all duration-150 ease-out active:scale-95 cursor-pointer"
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
          const cleanNote = sessionNotes.trim();
          const hasMeta = Boolean(cleanNote) || selectedTags.length > 0;
          onStop(hasMeta ? { notes: cleanNote || undefined, tags: selectedTags } : undefined);
        }}
        onCancel={() => setShowStopConfirm(false)}
      />
    </div>
  );
};

export default ZenFocusMode;
