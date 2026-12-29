import React, { useState, useEffect, useCallback, useMemo, useRef, lazy, Suspense } from 'react';
import { storageService, parseDateKey, addDaysToDateKey, type TaskMutationErrorInfo } from './services/storageService';
import { buildMonthGrid } from './utils/calendarUtils';
import { Header } from './components/Header';
import { StatsBanner } from './components/StatsBanner';
import { MiniFocusBar } from './components/MiniFocusBar';
import { FloatingZenTimer } from './components/FloatingZenTimer';
import { FeatureErrorBoundary } from './components/FeatureErrorBoundary';
import { Loader2, AlertCircle, RefreshCw } from 'lucide-react';
import { useFocusTimer } from './hooks/useFocusTimer';
import { useFloatingFocusWindow } from './hooks/useFloatingFocusWindow';
import { useTheme } from './hooks/useTheme';
import { Task, Habit, ProductivityStats, DailySummaryItem } from './types';
import { authenticatedFetch, clearAuthToken, hasActiveSessionMarker, markSessionActive } from './utils/authClient';
import { clearPrivateApiCaches } from './utils/cacheCleanup';
import { getCurrentIST } from './utils/timeUtils';
import { fireHabitTargetConfetti, playCelebrationFanfare } from './utils/celebration';
import type { HabitCelebrationData } from './components/HabitTargetCelebrationModal';
import { AnnouncementBanner } from './components/AnnouncementBanner';
import { OfflineIndicator } from './components/OfflineIndicator';
import { ActionToast, ToastNotificationState } from './components/ActionToast';
import {
  isValidDateKey,
  scheduleSyllabusTopicTask,
  type ScheduleTopicTaskPayload,
  type ScheduleTopicResult,
} from './utils/scheduleTopicTask';

// Lazy-loaded LoginPage & secondary views/modals (reduces initial JS bundle)
const LoginPage = lazy(() =>
  import('./components/LoginPage').then((m) => ({ default: m.LoginPage }))
);
const ProductivityDashboard = lazy(() =>
  import('./components/ProductivityDashboard').then((m) => ({ default: m.ProductivityDashboard }))
);
const SyllabusDashboard = lazy(() =>
  import('./components/syllabus/SyllabusDashboard').then((m) => ({ default: m.SyllabusDashboard }))
);
const TodayTasksPage = lazy(() =>
  import('./components/TodayTasksPage').then((m) => ({ default: m.TodayTasksPage }))
);
const ActivityGrid = lazy(() =>
  import('./components/ActivityGrid').then((m) => ({ default: m.ActivityGrid }))
);
const DailyTaskPanel = lazy(() =>
  import('./components/DailyTaskPanel').then((m) => ({ default: m.DailyTaskPanel }))
);
const QuickNotesCard = lazy(() =>
  import('./components/QuickNotesCard').then((m) => ({ default: m.QuickNotesCard }))
);
const AdminPortal = lazy(() =>
  import('./components/AdminPortal').then((m) => ({ default: m.AdminPortal }))
);
const ZenFocusMode = lazy(() =>
  import('./components/ZenFocusMode').then((m) => ({ default: m.ZenFocusMode }))
);
const TaskModal = lazy(() =>
  import('./components/TaskModal').then((m) => ({ default: m.TaskModal }))
);
const HabitManagerModal = lazy(() =>
  import('./components/HabitManagerModal').then((m) => ({ default: m.HabitManagerModal }))
);
const SpacedRevisionModal = lazy(() =>
  import('./components/SpacedRevisionModal').then((m) => ({ default: m.SpacedRevisionModal }))
);
const StreakProtectionModal = lazy(() =>
  import('./components/StreakProtectionModal').then((m) => ({ default: m.StreakProtectionModal }))
);
const WeeklyReviewModal = lazy(() =>
  import('./components/WeeklyReviewModal').then((m) => ({ default: m.WeeklyReviewModal }))
);
const AICoachModal = lazy(() =>
  import('./components/AICoachModal').then((m) => ({ default: m.AICoachModal }))
);
const MockTestTrackerModal = lazy(() =>
  import('./components/MockTestTrackerModal').then((m) => ({ default: m.MockTestTrackerModal }))
);
const HabitTargetCelebrationModal = lazy(() =>
  import('./components/HabitTargetCelebrationModal').then((m) => ({ default: m.HabitTargetCelebrationModal }))
);
const AccountSettingsModal = lazy(() =>
  import('./components/AccountSettingsModal').then((m) => ({ default: m.AccountSettingsModal }))
);
const SuggestFeatureModal = lazy(() =>
  import('./components/SuggestFeatureModal').then((m) => ({ default: m.SuggestFeatureModal }))
);
const CommandPaletteModal = lazy(() =>
  import('./components/CommandPaletteModal').then((m) => ({ default: m.CommandPaletteModal }))
);

const LazyViewFallback: React.FC = () => (
  <div className="w-full py-16 flex flex-col items-center justify-center gap-2.5 text-stone-500 dark:text-stone-400">
    <Loader2 className="w-6 h-6 animate-spin text-emerald-600 dark:text-emerald-400" />
    <span className="text-xs font-medium">Loading view...</span>
  </div>
);

const EMPTY_TASKS: Task[] = [];
const EMPTY_REVISION_SCHEDULES: ReturnType<typeof storageService.getRevisionSchedules> = [];

interface SessionMeResponse {
  status: number;
  ok: boolean;
  data: any;
}

// Deduplicates the startup /api/auth/me check across React StrictMode double-mounts
// so the first mount's cleanup does not abort the request with net::ERR_ABORTED.
let inFlightSessionCheck: { nonce: number; promise: Promise<SessionMeResponse> } | null = null;

function fetchSessionMeDeduped(nonce: number, timeoutMs = 15000): Promise<SessionMeResponse> {
  if (inFlightSessionCheck && inFlightSessionCheck.nonce === nonce) {
    return inFlightSessionCheck.promise;
  }

  const controller = typeof AbortController !== 'undefined' ? new AbortController() : null;
  const timeoutId = controller ? setTimeout(() => controller.abort(), timeoutMs) : null;

  const promise = authenticatedFetch(
    '/api/auth/me',
    controller ? { signal: controller.signal } : {}
  )
    .then(async (res) => {
      const data = res.ok ? await res.json().catch(() => null) : null;
      return { status: res.status, ok: res.ok, data };
    })
    .finally(() => {
      if (timeoutId) clearTimeout(timeoutId);
      if (inFlightSessionCheck?.promise === promise) {
        inFlightSessionCheck = null;
      }
    });

  inFlightSessionCheck = { nonce, promise };
  return promise;
}

export default function App() {
  const { theme, toggleTheme } = useTheme();

  // Use today's date from environment or client (Asia/Kolkata timezone)
  const [todayDate, setTodayDate] = useState<string>(() => {
    return getCurrentIST().dateStr;
  });

  const [selectedDate, setSelectedDate] = useState<string>(todayDate);
  const [activeTab, setActiveTab] = useState<'today' | 'schedule' | 'analytics' | 'syllabus'>('today');

  // Month and Year state for the calendar navigation
  const [calendarYear, setCalendarYear] = useState<number>(() => {
    return parseDateKey(todayDate).getFullYear();
  });
  const [calendarMonth, setCalendarMonth] = useState<number>(() => {
    return parseDateKey(todayDate).getMonth();
  });

  // Synchronized refs to track live dates for reliable midnight rollover
  const todayDateRef = useRef(todayDate);
  const selectedDateRef = useRef(selectedDate);

  useEffect(() => {
    todayDateRef.current = todayDate;
  }, [todayDate]);

  useEffect(() => {
    selectedDateRef.current = selectedDate;
  }, [selectedDate]);

  // Midnight rollover & active day synchronization (Asia/Kolkata)
  useEffect(() => {
    const checkRollover = () => {
      const currentToday = getCurrentIST().dateStr;
      const prevToday = todayDateRef.current;

      if (currentToday !== prevToday) {
        // Date has rolled over in Asia/Kolkata
        todayDateRef.current = currentToday;
        setTodayDate(currentToday);

        // If the user was viewing the previous "Today", automatically roll selectedDate over to the new Today
        if (selectedDateRef.current === prevToday) {
          selectedDateRef.current = currentToday;
          setSelectedDate(currentToday);
          const d = parseDateKey(currentToday);
          setCalendarYear(d.getFullYear());
          setCalendarMonth(d.getMonth());
        }
      }
    };

    // Run immediately on mount
    checkRollover();

    // Check periodically so rollover happens smoothly when midnight arrives (every 15s + on focus/visibility)
    const intervalId = setInterval(checkRollover, 15000);

    // Also check on window focus and visibility change (e.g. laptop wake or tab switch after midnight)
    window.addEventListener('focus', checkRollover);
    document.addEventListener('visibilitychange', checkRollover);

    return () => {
      clearInterval(intervalId);
      window.removeEventListener('focus', checkRollover);
      document.removeEventListener('visibilitychange', checkRollover);
    };
  }, []);

  // Data state
  const [user, setUser] = useState(() => storageService.getUser());
  const [habits, setHabits] = useState<Habit[]>(() => storageService.getHabits());
  const [refreshTrigger, setRefreshTrigger] = useState(0);

  // Modals state
  const [isTaskModalOpen, setIsTaskModalOpen] = useState(false);
  const [editingTask, setEditingTask] = useState<Task | null>(null);
  const [editingTaskDate, setEditingTaskDate] = useState<string>(todayDate);
  const [isHabitModalOpen, setIsHabitModalOpen] = useState(false);
  const [isFocusModalOpen, setIsFocusModalOpen] = useState(false);
  const [isRevisionModalOpen, setIsRevisionModalOpen] = useState(false);
  const [isStreakProtectionOpen, setIsStreakProtectionOpen] = useState(false);
  const [isWeeklyReviewModalOpen, setIsWeeklyReviewModalOpen] = useState(false);
  const [isAICoachModalOpen, setIsAICoachModalOpen] = useState(false);
  const [isMockTestModalOpen, setIsMockTestModalOpen] = useState(false);
  const [habitCelebration, setHabitCelebration] = useState<HabitCelebrationData | null>(null);
  const [isAccountSettingsOpen, setIsAccountSettingsOpen] = useState(false);
  const [isAdminPortalOpen, setIsAdminPortalOpen] = useState(false);
  const [isSuggestModalOpen, setIsSuggestModalOpen] = useState(false);
  const [isCommandPaletteOpen, setIsCommandPaletteOpen] = useState(false);
  const [actionToast, setActionToast] = useState<ToastNotificationState | null>(null);
  const toastTimerRef = useRef<ReturnType<typeof setTimeout> | null>(null);
  const [carryForwardDismissed, setCarryForwardDismissed] = useState<boolean>(() =>
    storageService.isCarryForwardDismissed(todayDate)
  );

  const dismissToast = useCallback(() => {
    if (toastTimerRef.current) {
      clearTimeout(toastTimerRef.current);
      toastTimerRef.current = null;
    }
    setActionToast(null);
  }, []);

  const showToast = useCallback(
    (opts: Omit<ToastNotificationState, 'id'>) => {
      if (toastTimerRef.current) {
        clearTimeout(toastTimerRef.current);
      }
      const nextToast: ToastNotificationState = {
        ...opts,
        id: Date.now(),
      };
      setActionToast(nextToast);
      const durationMs = opts.onUndo ? 6500 : 4000;
      toastTimerRef.current = setTimeout(() => {
        setActionToast((curr) => (curr && curr.id === nextToast.id ? null : curr));
        toastTimerRef.current = null;
      }, durationMs);
    },
    []
  );

  const showFocusToast = useCallback(
    (msg: string) => {
      showToast({
        title: 'Focus Session Recorded',
        message: msg,
        tone: 'success',
      });
    },
    [showToast]
  );

  useEffect(() => {
    setCarryForwardDismissed(storageService.isCarryForwardDismissed(todayDate));
  }, [todayDate, refreshTrigger]);

  useEffect(() => {
    return () => {
      if (toastTimerRef.current) clearTimeout(toastTimerRef.current);
    };
  }, []);

  // Expose global streak milestone celebration trigger ONLY in development builds
  useEffect(() => {
    if (import.meta.env.DEV && typeof window !== 'undefined') {
      (window as any).triggerHabitTargetCelebration = (
        targetDays: 7 | 15 | 30,
        streakCount: number = targetDays
      ) => {
        fireHabitTargetConfetti(targetDays);
        playCelebrationFanfare();
        setHabitCelebration({
          targetDays,
          streakCount: typeof streakCount === 'number' ? streakCount : targetDays,
        });
      };
    }
    return () => {
      if (typeof window !== 'undefined' && 'triggerHabitTargetCelebration' in window) {
        delete (window as any).triggerHabitTargetCelebration;
      }
    };
  }, []);

  // Listen for global streak milestone unlocks triggered from Syllabus Dashboard completions
  useEffect(() => {
    if (typeof window === 'undefined') return;
    const handleGlobalMilestoneUnlocked = (e: Event) => {
      const unlocked = (e as CustomEvent)?.detail;
      if (!unlocked || (unlocked.targetDays !== 7 && unlocked.targetDays !== 15 && unlocked.targetDays !== 30)) {
        return;
      }
      fireHabitTargetConfetti(unlocked.targetDays);
      playCelebrationFanfare();
      setHabitCelebration({
        targetDays: unlocked.targetDays,
        streakCount: typeof unlocked.streakAtUnlock === 'number' ? unlocked.streakAtUnlock : unlocked.targetDays,
        milestoneTitle: unlocked.title,
      });
    };
    window.addEventListener('habits:global_milestone_unlocked', handleGlobalMilestoneUnlocked);
    return () => {
      window.removeEventListener('habits:global_milestone_unlocked', handleGlobalMilestoneUnlocked);
    };
  }, []);

  // Surface durable task outbox persistence failures clearly so sync issues are never silent
  useEffect(() => {
    if (typeof window === 'undefined') return;
    const handleTaskMutationError = (e: Event) => {
      const detail = (e as CustomEvent<TaskMutationErrorInfo>)?.detail;
      if (!detail?.error) return;
      showToast({
        title: detail.retryable ? 'Task Saved Locally (Sync Pending)' : 'Task Not Saved to Server',
        message: detail.error,
        tone: 'warning',
      });
    };
    window.addEventListener('habits:task_mutation_error', handleTaskMutationError);
    return () => {
      window.removeEventListener('habits:task_mutation_error', handleTaskMutationError);
    };
  }, [showToast]);

  // Authentication state for multi-user personal access
  const [authState, setAuthState] = useState<'checking' | 'unauthenticated' | 'authenticated'>('checking');
  const [authUser, setAuthUser] = useState<{ email: string; userId: string; name?: string; role?: string } | null>(null);
  const [sessionCheckError, setSessionCheckError] = useState<string | null>(null);
  const [sessionRetryNonce, setSessionRetryNonce] = useState(0);

  // Spaced revision due count for today (skip computation while unauthenticated)
  const revisionsDueTodayCount = useMemo(() => {
    if (authState !== 'authenticated') return 0;
    return storageService.getRevisionsDueOnDate(todayDate).length;
  }, [authState, todayDate, refreshTrigger]);

  // Compute Weekly Productivity Review only when the modal is actually open
  const weeklyReview = useMemo(() => {
    if (authState !== 'authenticated' || !isWeeklyReviewModalOpen) return null;
    return storageService.getWeeklyProductivityReview(selectedDate, 'trailing7');
  }, [authState, isWeeklyReviewModalOpen, selectedDate, refreshTrigger]);

  // Global Ctrl+K / Cmd+K Quick Command Bar shortcut
  useEffect(() => {
    if (authState !== 'authenticated' || isAdminPortalOpen) return;
    const handleGlobalKeyDown = (e: KeyboardEvent) => {
      if ((e.metaKey || e.ctrlKey) && e.key.toLowerCase() === 'k') {
        e.preventDefault();
        setIsCommandPaletteOpen((prev) => !prev);
      }
    };
    window.addEventListener('keydown', handleGlobalKeyDown);
    return () => window.removeEventListener('keydown', handleGlobalKeyDown);
  }, [authState, isAdminPortalOpen]);

  // Independent content skeleton loading states for dashboard widgets
  const [isStatsLoading, setIsStatsLoading] = useState<boolean>(() => storageService.isCurrentlyLoading());
  const [isGridLoading, setIsGridLoading] = useState<boolean>(() => storageService.isCurrentlyLoading());

  // Subscribe to storage load completion events so dashboard hydrates seamlessly
  useEffect(() => {
    const unsub = storageService.addLoadListener(() => {
      setUser(storageService.getUser());
      setHabits(storageService.getHabits());
      setRefreshTrigger((prev) => prev + 1);
      setIsStatsLoading(false);
      setIsGridLoading(false);
    });
    return unsub;
  }, []);

  // Check personal session on startup (timeout-bounded hydration + transient 503/offline recovery)
  useEffect(() => {
    let isMounted = true;
    const SESSION_CHECK_TIMEOUT_MS = 15000;

    const enterOfflineOrCachedDashboard = (): boolean => {
      const hasSession = hasActiveSessionMarker();
      const cachedUser = storageService.getUser();
      if (hasSession && cachedUser && cachedUser.id && cachedUser.id !== 'usr_default') {
        setSessionCheckError(null);
        setAuthUser({
          userId: cachedUser.id,
          email: cachedUser.email,
          name: cachedUser.name,
        });
        setUser(cachedUser);
        setHabits(storageService.getHabits());
        setIsStatsLoading(false);
        setIsGridLoading(false);
        setAuthState('authenticated');
        return true;
      }
      return false;
    };

    async function checkSession() {
      setSessionCheckError(null);
      try {
        const res = await fetchSessionMeDeduped(sessionRetryNonce, SESSION_CHECK_TIMEOUT_MS);

        if (!isMounted) return;

        // Transient server/database outage (503/5xx/429): never wipe valid tokens or hang forever
        if (res.status === 503 || res.status >= 500 || res.status === 429) {
          if (enterOfflineOrCachedDashboard()) {
            void storageService.loadFromServer().finally(() => {
              if (isMounted) {
                setIsStatsLoading(false);
                setIsGridLoading(false);
              }
            });
            void storageService.syncSyllabusFromServer();
          } else {
            setSessionCheckError(
              res.status === 503
                ? 'The server database is temporarily unavailable. Please retry in a moment.'
                : 'The server is temporarily unavailable. Please retry or sign in.'
            );
          }
          return;
        }

        if (res.status === 401 || !res.ok) {
          clearAuthToken();
          storageService.clearUserData({ preserveOutboxes: true });
          void clearPrivateApiCaches();
          setAuthState('unauthenticated');
          return;
        }

        const data = res.data;
        if (!isMounted) return;

        if (data?.authenticated && data?.user) {
          markSessionActive();
          setSessionCheckError(null);
          const cachedUser = storageService.getUser();
          const hasWarmCache =
            cachedUser.id === data.user.userId &&
            (storageService.getTasks().length > 0 || storageService.getHabits().length > 0);

          setAuthUser(data.user);
          if (data.user.role === 'admin' && sessionStorage.getItem('preferred_view') !== 'student') {
            setIsAdminPortalOpen(true);
          }
          storageService.setCurrentUser({
            id: data.user.userId,
            email: data.user.email,
            name: data.user.name || 'User',
            role: data.user.role,
          });
          setUser(storageService.getUser());
          setHabits(storageService.getHabits());
          if (!hasWarmCache) {
            setIsStatsLoading(true);
            setIsGridLoading(true);
          }
          // Show dashboard immediately while authoritative sync and syllabus hydrate in parallel
          setAuthState('authenticated');
          void storageService.loadFromServer().finally(() => {
            if (isMounted) {
              setIsStatsLoading(false);
              setIsGridLoading(false);
            }
          });
          void storageService.syncSyllabusFromServer();
        } else {
          clearAuthToken();
          storageService.clearUserData({ preserveOutboxes: true });
          void clearPrivateApiCaches();
          setAuthState('unauthenticated');
        }
      } catch (err: any) {
        if (!isMounted) return;
        if (!enterOfflineOrCachedDashboard()) {
          const isAbort = err?.name === 'AbortError' || String(err?.message || '').includes('aborted');
          setSessionCheckError(
            isAbort
              ? 'Connection timed out while loading your workspace. Please retry or sign in.'
              : 'Unable to reach the server right now. Check your connection and retry.'
          );
        }
      }
    }
    void checkSession();

    const handleSessionExpired = () => {
      clearAuthToken();
      storageService.clearUserData({ preserveOutboxes: true });
      void clearPrivateApiCaches();
      setAuthUser(null);
      setSessionCheckError(null);
      setAuthState('unauthenticated');
    };
    window.addEventListener('auth:session_expired', handleSessionExpired);

    return () => {
      isMounted = false;
      window.removeEventListener('auth:session_expired', handleSessionExpired);
    };
  }, [sessionRetryNonce]);

  const handleLoginSuccess = useCallback((loggedInUser: { email: string; userId: string; name?: string; role?: string }) => {
    const prevUser = storageService.getUser();
    const expiredOutboxOwner = storageService.getPreservedOutboxOwnerId();
    const isSwitchingUser = Boolean(
      (prevUser.id && prevUser.id !== 'usr_default' && prevUser.id !== loggedInUser.userId) ||
        (expiredOutboxOwner && expiredOutboxOwner !== loggedInUser.userId)
    );
    if (isSwitchingUser) {
      // Prevent shared-browser data leakage when switching accounts without an explicit logout
      storageService.clearUserData();
      void clearPrivateApiCaches();
    }
    const isSameUserWithWarmCache =
      !isSwitchingUser &&
      prevUser.id === loggedInUser.userId &&
      (storageService.getTasks().length > 0 || storageService.getHabits().length > 0);

    setSessionCheckError(null);
    setAuthUser(loggedInUser);
    if (loggedInUser.role === 'admin') {
      setIsAdminPortalOpen(true);
    }
    storageService.setCurrentUser({
      id: loggedInUser.userId,
      email: loggedInUser.email,
      name: loggedInUser.name || 'User',
      role: loggedInUser.role,
    });
    setUser(storageService.getUser());
    setHabits(storageService.getHabits());
    if (!isSameUserWithWarmCache) {
      setIsStatsLoading(true);
      setIsGridLoading(true);
    }
    // Transition into the dashboard immediately while server sync and syllabus hydrate in parallel
    setAuthState('authenticated');
    void storageService.loadFromServer({ force: true }).finally(() => {
      setIsStatsLoading(false);
      setIsGridLoading(false);
    });
    void storageService.syncSyllabusFromServer({ force: true });
  }, []);

  const handleUpdateUserName = useCallback((newName: string) => {
    setUser((prev) => ({ ...prev, name: newName }));
    setAuthUser((prev) => (prev ? { ...prev, name: newName } : null));
    storageService.updateUser({ name: newName });
  }, []);

  const handleElevateToAdmin = useCallback(async () => {
    try {
      const res = await authenticatedFetch('/api/auth/elevate-admin', { method: 'POST' });
      if (res.ok) {
        const data = await res.json();
        if (data.user) {
          setAuthUser(data.user);
          storageService.setCurrentUser({
            id: data.user.userId,
            email: data.user.email,
            name: data.user.name || 'Admin',
            role: 'admin',
          });
          setIsAdminPortalOpen(true);
        }
      }
    } catch (e) {
      console.error('Failed to elevate user to admin', e);
    }
  }, []);

  const handleLogout = useCallback(async () => {
    try {
      // 1. Flush active Quick Notes to local storage & server while still authenticated
      if (authUser?.userId) {
        window.dispatchEvent(new CustomEvent('app:flush_notes'));
        await storageService.syncAllDailyNotesToServer(authUser.userId).catch(() => {});
      }
      await authenticatedFetch('/api/auth/logout', { method: 'POST' });
    } catch {
      // Ignore network errors on logout
    }
    clearAuthToken();
    storageService.clearUserData();
    await clearPrivateApiCaches();
    setAuthUser(null);
    setAuthState('unauthenticated');
    if (typeof window !== 'undefined') {
      window.history.replaceState(null, '', window.location.pathname);
    }
  }, [authUser?.userId]);

  // Trigger state refresh
  const triggerRefresh = useCallback(() => {
    setRefreshTrigger((prev) => prev + 1);
  }, []);

  // Completion callback when focus session completes (optimistic update + backend confirmation + rollback on error)
  const handleFocusTaskComplete = useCallback(
    async (taskId: string, isHabit: boolean) => {
      const currentToday = getCurrentIST().dateStr;
      const prevGlobalStreak = storageService.calculateStats(currentToday).currentStreak;
      const result = await storageService.completeLinkedItemWithVerification(
        taskId,
        isHabit,
        todayDate,
        () => triggerRefresh()
      );
      if (result.ok && result.changed) {
        const newGlobalStreak = storageService.calculateStats(currentToday).currentStreak;
        const unlockedMilestone = storageService.evaluateAndPersistGlobalStreakMilestone(
          prevGlobalStreak,
          newGlobalStreak
        );
        if (unlockedMilestone) {
          fireHabitTargetConfetti(unlockedMilestone.targetDays);
          playCelebrationFanfare();
          setHabitCelebration({
            targetDays: unlockedMilestone.targetDays,
            streakCount: unlockedMilestone.streakAtUnlock,
            milestoneTitle: unlockedMilestone.title,
          });
        }
      }
      triggerRefresh();
      if (!result.ok) {
        showToast({
          title: 'Task Completion Not Saved',
          message: result.error || 'Server update failed. The previous task status has been restored.',
          tone: 'warning',
        });
      }
      return result;
    },
    [todayDate, triggerRefresh, showToast]
  );

  // Focus Timer Hook
  const focusTimer = useFocusTimer(todayDate, handleFocusTaskComplete, triggerRefresh);

  // Floating Mini Zen Mode Window Controller (Document PiP + In-App Compact Fallback)
  const handleReturnToFullZen = useCallback(() => {
    setIsFocusModalOpen(true);
  }, []);
  const floatingFocusWindow = useFloatingFocusWindow({
    onReturnToFullZen: handleReturnToFullZen,
  });

  // Total Focus Minutes Today
  const focusMinutesToday = useMemo(() => {
    const secs = storageService.getTotalFocusSecondsForDate(todayDate);
    return Math.round(secs / 60);
  }, [todayDate, refreshTrigger, focusTimer.timerState.status]);

  // Total Focus Minutes for the currently selected date (e.g. yesterday or past archive)
  const focusMinutesSelectedDate = useMemo(() => {
    const secs = storageService.getTotalFocusSecondsForDate(selectedDate);
    return Math.round(secs / 60);
  }, [selectedDate, refreshTrigger, focusTimer.timerState.status]);

  // Compute stats based on current database state
  const stats: ProductivityStats = useMemo(() => {
    return storageService.calculateStats(todayDate);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [todayDate, refreshTrigger]);

  // Calculate today's multi-factor productivity score
  const todayProductivityScore = useMemo(() => {
    return storageService.calculateDailyProductivityScore(todayDate);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [todayDate, refreshTrigger, focusMinutesToday]);

  // Compute month grid data only when the Schedule calendar view is active
  const gridData = useMemo(() => {
    if (activeTab !== 'schedule') {
      return { year: calendarYear, month: calendarMonth, monthName: '', days: [] };
    }
    return buildMonthGrid(calendarYear, calendarMonth, selectedDate, todayDate);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [activeTab, calendarYear, calendarMonth, selectedDate, todayDate, refreshTrigger]);

  // Items for today (for focus mode quick picker, Today tab, and when selectedDate === todayDate)
  const todayItems = useMemo(() => {
    return storageService.getDayItems(todayDate);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [todayDate, refreshTrigger]);

  // Compute items for the selected day (reuse todayItems when viewing today to avoid duplicate work)
  const dayItems = useMemo(() => {
    if (selectedDate === todayDate) return todayItems;
    return storageService.getDayItems(selectedDate);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [selectedDate, todayDate, todayItems, refreshTrigger]);

  // Yesterday's unfinished non-recurring tasks for Morning Carry-Forward
  const yesterdayCarryForward = useMemo(() => {
    return storageService.getYesterdayUnfinishedTasks(todayDate);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [todayDate, refreshTrigger]);

  const activeCarryForwardTasks = carryForwardDismissed ? EMPTY_TASKS : yesterdayCarryForward.tasks;
  const tomorrowDate = useMemo(() => addDaysToDateKey(todayDate, 1), [todayDate]);

  // Compute CommandPalette-only datasets only while the Command Palette is open
  const activeSyllabusPlan = useMemo(() => {
    if (!isCommandPaletteOpen) return null;
    return storageService.getActiveSyllabusPlan();
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [isCommandPaletteOpen, refreshTrigger]);

  const revisionSchedules = useMemo(() => {
    if (!isCommandPaletteOpen) return EMPTY_REVISION_SCHEDULES;
    return storageService.getRevisionSchedules();
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [isCommandPaletteOpen, refreshTrigger]);

  // Event handlers (memoized for React.memo dashboard panels)
  const handleSelectDate = useCallback((date: string) => {
    setSelectedDate(date);
    const d = parseDateKey(date);
    setCalendarYear(d.getFullYear());
    setCalendarMonth(d.getMonth());
  }, []);

  const smoothScrollToTop = useCallback(() => {
    if (typeof window === 'undefined' || typeof window.scrollTo !== 'function') return;
    const prefersReducedMotion =
      typeof window.matchMedia === 'function' &&
      window.matchMedia('(prefers-reduced-motion: reduce)').matches;
    if (window.scrollY > 4) {
      window.scrollTo({
        top: 0,
        behavior: prefersReducedMotion ? 'auto' : 'smooth',
      });
    }
  }, []);

  const handleSelectTab = useCallback(
    (tab: 'today' | 'schedule' | 'analytics' | 'syllabus') => {
      setActiveTab(tab);
      smoothScrollToTop();
    },
    [smoothScrollToTop]
  );

  const handleGoToToday = useCallback(() => {
    setActiveTab('today');
    const currentToday = getCurrentIST().dateStr;
    setTodayDate(currentToday);
    setSelectedDate(currentToday);
    const d = parseDateKey(currentToday);
    setCalendarYear(d.getFullYear());
    setCalendarMonth(d.getMonth());
    smoothScrollToTop();
  }, [smoothScrollToTop]);

  // Stable modal openers for memoized Header (prevents button re-renders on unrelated App updates)
  const handleOpenAdminPortal = useCallback(() => setIsAdminPortalOpen(true), []);
  const handleOpenSuggestModal = useCallback(() => setIsSuggestModalOpen(true), []);
  const handleOpenStreakProtection = useCallback(() => setIsStreakProtectionOpen(true), []);
  const handleOpenWeeklyReview = useCallback(() => setIsWeeklyReviewModalOpen(true), []);
  const handleOpenAICoach = useCallback(() => setIsAICoachModalOpen(true), []);
  const handleOpenMockTests = useCallback(() => setIsMockTestModalOpen(true), []);
  const handleSwitchToSyllabusTab = useCallback(() => handleSelectTab('syllabus'), [handleSelectTab]);
  const handleOpenHabitManager = useCallback(() => setIsHabitModalOpen(true), []);
  const handleOpenFocusMode = useCallback(() => setIsFocusModalOpen(true), []);
  const handleOpenRevisionModal = useCallback(() => setIsRevisionModalOpen(true), []);
  const handleOpenAccountSettings = useCallback(() => setIsAccountSettingsOpen(true), []);
  const handleOpenCommandPalette = useCallback(() => setIsCommandPaletteOpen(true), []);

  // Navigates directly back to Home (Daily Schedule) from any module or modal
  const handleNavigateHome = useCallback(() => {
    setActiveTab('schedule');
    const currentToday = getCurrentIST().dateStr;
    setTodayDate(currentToday);
    setSelectedDate(currentToday);
    const d = parseDateKey(currentToday);
    setCalendarYear(d.getFullYear());
    setCalendarMonth(d.getMonth());
    // Close any active modal
    setIsTaskModalOpen(false);
    setIsHabitModalOpen(false);
    setIsRevisionModalOpen(false);
    setIsStreakProtectionOpen(false);
    setIsWeeklyReviewModalOpen(false);
    setIsAICoachModalOpen(false);
    setIsMockTestModalOpen(false);
    smoothScrollToTop();
  }, [smoothScrollToTop]);

  const handleOpenAnalyticsTab = useCallback(() => setActiveTab('analytics'), []);
  const handleSwitchToScheduleTab = useCallback(() => setActiveTab('schedule'), []);
  const handleCompleteMiniFocus = useCallback(() => {
    void focusTimer.complete(true);
  }, [focusTimer.complete]);
  const handleOpenNewTaskModal = useCallback(() => {
    setEditingTask(null);
    setIsTaskModalOpen(true);
  }, []);

  const handlePrevMonth = useCallback(() => {
    setCalendarMonth((m) => {
      if (m === 0) {
        setCalendarYear((y) => y - 1);
        return 11;
      }
      return m - 1;
    });
  }, []);

  const handleNextMonth = useCallback(() => {
    setCalendarMonth((m) => {
      if (m === 11) {
        setCalendarYear((y) => y + 1);
        return 0;
      }
      return m + 1;
    });
  }, []);

  const handleCurrentMonth = useCallback(() => {
    const currentToday = getCurrentIST().dateStr;
    setTodayDate(currentToday);
    setSelectedDate(currentToday);
    const d = parseDateKey(currentToday);
    setCalendarYear(d.getFullYear());
    setCalendarMonth(d.getMonth());
  }, []);

  // Toggle task or habit completion (evaluates Global Streak Milestones across all qualifying completions)
  const handleToggleTask = useCallback((id: string, isHabit: boolean, habitId?: string, explicitDate?: string) => {
    const targetDate = explicitDate || selectedDate;
    const currentToday = getCurrentIST().dateStr;
    if (targetDate > currentToday) {
      console.warn('Cannot complete occurrences on future dates');
      return;
    }
    if (targetDate < currentToday) {
      console.warn('Cannot complete occurrences on previous dates (historical record is read-only)');
      return;
    }

    const prevGlobalStreak = storageService.calculateStats(currentToday).currentStreak;
    let didComplete = false;

    if (isHabit && habitId) {
      didComplete = storageService.toggleHabitCompletion(habitId, targetDate);
    } else {
      const updatedTask = storageService.toggleTaskCompletion(id, targetDate);
      didComplete = Boolean(updatedTask && (updatedTask.completed || updatedTask.status === 'completed'));
    }

    if (didComplete) {
      const newGlobalStreak = storageService.calculateStats(currentToday).currentStreak;
      const unlockedMilestone = storageService.evaluateAndPersistGlobalStreakMilestone(
        prevGlobalStreak,
        newGlobalStreak
      );

      if (unlockedMilestone) {
        fireHabitTargetConfetti(unlockedMilestone.targetDays);
        playCelebrationFanfare();
        setHabitCelebration({
          targetDays: unlockedMilestone.targetDays,
          streakCount: unlockedMilestone.streakAtUnlock,
          milestoneTitle: unlockedMilestone.title,
        });
      }
    }

    triggerRefresh();
  }, [selectedDate, triggerRefresh]);

  // Add or edit task with deadline and recurring schedule
  const handleSaveTask = useCallback((taskData: {
    id?: string;
    title: string;
    category: any;
    date: string;
    duration?: string;
    description?: string;
    dueTime?: string;
    recurringSchedule?: any;
    isTopPriority?: boolean;
    completed: boolean;
    isStudySession?: boolean;
    studySubject?: string;
    studyTopic?: string;
    syllabusTopicId?: string;
    syllabusPlanId?: string;
    studyDurationMinutes?: number;
    questionsAttempted?: number;
    questionsCorrect?: number;
    accuracy?: number;
    enableSpacedRevision?: boolean;
    recurringEditScope?: 'this_only' | 'all';
    targetOccurrenceDate?: string;
  }) => {
    const currentUserId = authUser?.userId || user.id || storageService.getUser().id;
    const savedTask = storageService.saveTask({
      id: taskData.id,
      userId: currentUserId,
      title: taskData.title,
      category: taskData.category,
      date: taskData.date,
      duration: taskData.duration,
      description: taskData.description,
      dueTime: taskData.dueTime,
      recurringSchedule: taskData.recurringSchedule,
      isTopPriority: taskData.isTopPriority,
      completed: taskData.completed,
      isStudySession: taskData.isStudySession,
      studySubject: taskData.studySubject,
      studyTopic: taskData.studyTopic,
      syllabusTopicId: taskData.syllabusTopicId,
      syllabusPlanId: taskData.syllabusPlanId,
      studyDurationMinutes: taskData.studyDurationMinutes,
      questionsAttempted: taskData.questionsAttempted,
      questionsCorrect: taskData.questionsCorrect,
      accuracy: taskData.accuracy,
      enableSpacedRevision: taskData.enableSpacedRevision,
      recurringEditScope: taskData.recurringEditScope,
      targetOccurrenceDate: taskData.targetOccurrenceDate || editingTaskDate,
    });
    // Phase 8 Bug 2: If a syllabus-linked non-revision task is rescheduled, keep SyllabusTopic.targetDate in sync
    if (savedTask?.syllabusTopicId && !savedTask.isRevisionTask && taskData.date) {
      const ctx = storageService.findSyllabusTopicContext(savedTask.syllabusTopicId);
      if (ctx && ctx.topic.targetDate !== taskData.date) {
        storageService.updateTopic(ctx.plan.id, ctx.subject.id, ctx.chapter.id, ctx.topic.id, {
          targetDate: taskData.date,
        });
      }
    }
    // Ensure selected date focuses on a valid date being viewed/saved without crashing on malformed input
    const targetFocusDate =
      taskData.targetOccurrenceDate ||
      taskData.date ||
      savedTask?.scheduledDate ||
      savedTask?.date ||
      todayDate;
    if (isValidDateKey(targetFocusDate)) {
      setSelectedDate(targetFocusDate);
      const d = parseDateKey(targetFocusDate);
      setCalendarYear(d.getFullYear());
      setCalendarMonth(d.getMonth());
    }
    triggerRefresh();
    return savedTask;
  }, [authUser?.userId, user.id, editingTaskDate, todayDate, triggerRefresh]);

  // Toggle Top 3 Priority handler
  const handleTogglePriority = useCallback((itemId: string) => {
    const res = storageService.toggleDailyPriority(selectedDate, itemId);
    triggerRefresh();
    return res;
  }, [selectedDate, triggerRefresh]);

  // Auto-pick Top 3 handler
  const handleAutoPickTop3 = useCallback(() => {
    storageService.autoSelectTop3(selectedDate);
    triggerRefresh();
  }, [selectedDate, triggerRefresh]);

  const handleEditTask = useCallback((id: string, targetDate?: string) => {
    const allTasks = storageService.getTasks();
    const task = allTasks.find((t) => t.id === id);
    if (task) {
      setEditingTask(task);
      setEditingTaskDate(targetDate || selectedDate);
      setIsTaskModalOpen(true);
      return;
    }
    // Phase 8 Bug 2: Allow editing/rescheduling a scheduled syllabus topic materialized in Today's Tasks
    if (id.startsWith('syl_task_')) {
      const topicId = id.slice('syl_task_'.length);
      const ctx = storageService.findSyllabusTopicContext(topicId);
      if (ctx) {
        const scheduledDate = ctx.topic.targetDate || targetDate || selectedDate;
        setEditingTask({
          id,
          userId: authUser?.userId || user.id || storageService.getUser().id,
          title: `Study: ${ctx.topic.name}`,
          category: (ctx.subject.name as any) || 'SSC CGL',
          date: scheduledDate,
          dueDate: scheduledDate,
          completed: ctx.topic.status === 'completed',
          isStudySession: true,
          studySubject: ctx.subject.name,
          studyTopic: ctx.topic.name,
          syllabusTopicId: ctx.topic.id,
          syllabusPlanId: ctx.plan.id,
          description: ctx.topic.notes || `${ctx.subject.name} · ${ctx.chapter.name}`,
        });
        setEditingTaskDate(scheduledDate);
        setIsTaskModalOpen(true);
      }
    }
  }, [selectedDate, authUser, user.id]);

  const handleDeleteTask = useCallback((id: string, targetDate?: string) => {
    const effectiveDate = targetDate || selectedDate;
    const snapshot = storageService.captureTaskSnapshot(id);
    const deleted = storageService.deleteTask(id, effectiveDate);
    if (!deleted) return;
    triggerRefresh();
    if (snapshot) {
      showToast({
        title: 'Task removed',
        message: `"${snapshot.task.title}" was deleted.`,
        tone: 'info',
        undoLabel: 'Undo',
        onUndo: () => {
          storageService.restoreTaskSnapshot(snapshot);
          triggerRefresh();
        },
      });
    }
  }, [selectedDate, triggerRefresh, showToast]);

  // Morning Carry-Forward handlers
  const handleMoveYesterdayTasksToToday = useCallback(
    (taskIds: string[]) => {
      const result = storageService.carryForwardTasksToDate(
        taskIds,
        yesterdayCarryForward.yesterdayDate,
        todayDate
      );
      if (result.movedCount === 0) return;
      triggerRefresh();
      showToast({
        title: 'Tasks moved to Today',
        message: `Carried forward ${result.movedCount} unfinished ${result.movedCount === 1 ? 'task' : 'tasks'} from yesterday.`,
        tone: 'success',
        undoLabel: 'Undo',
        onUndo: () => {
          storageService.restoreCarriedForwardTasks(result.previousDates, todayDate);
          storageService.clearCarryForwardDismissal(todayDate);
          setCarryForwardDismissed(false);
          triggerRefresh();
        },
      });
    },
    [yesterdayCarryForward.yesterdayDate, todayDate, triggerRefresh, showToast]
  );

  const handleDismissCarryForward = useCallback(() => {
    storageService.dismissCarryForwardForDate(todayDate);
    setCarryForwardDismissed(true);
  }, [todayDate]);

  // Instant Quick-Add Task from Ctrl/Cmd+K Command Bar
  const handleQuickAddTask = useCallback(
    (title: string, date: string) => {
      const currentUserId = authUser?.userId || user.id || storageService.getUser().id;
      const defaultCategory = storageService.getCategories()[0]?.name || 'Personal Learning';
      const created = storageService.saveTask({
        userId: currentUserId,
        title,
        category: defaultCategory,
        date,
        completed: false,
      });
      setSelectedDate(date);
      const d = parseDateKey(date);
      setCalendarYear(d.getFullYear());
      setCalendarMonth(d.getMonth());
      triggerRefresh();
      showToast({
        title: 'Task added',
        message: `"${created.title}" scheduled for ${date === todayDate ? 'Today' : date}.`,
        tone: 'success',
        undoLabel: 'Undo',
        onUndo: () => {
          storageService.deleteTask(created.id, date);
          triggerRefresh();
        },
      });
    },
    [authUser?.userId, user.id, todayDate, triggerRefresh, showToast]
  );

  // Habit management handlers
  const handleSaveHabit = (habitData: Omit<Habit, 'id' | 'createdAt'> & { id?: string }) => {
    storageService.saveHabit(habitData);
    setHabits(storageService.getHabits());
    triggerRefresh();
  };

  const handleToggleHabitActive = (habitId: string) => {
    storageService.toggleHabitActive(habitId, todayDate);
    setHabits(storageService.getHabits());
    triggerRefresh();
  };

  const handleDeleteHabit = (habitId: string) => {
    const snapshot = storageService.captureHabitSnapshot(habitId);
    const deleted = storageService.deleteHabit(habitId);
    if (!deleted) return;
    setHabits(storageService.getHabits());
    triggerRefresh();
    if (snapshot) {
      showToast({
        title: 'Habit removed',
        message: `"${snapshot.habit.name}" was deleted.`,
        tone: 'info',
        undoLabel: 'Undo',
        onUndo: () => {
          storageService.restoreHabitSnapshot(snapshot);
          setHabits(storageService.getHabits());
          triggerRefresh();
        },
      });
    }
  };

  // Launch focus mode directly from a task, habit, revision, or syllabus item
  const handleStartFocusForTask = useCallback((item: DailySummaryItem) => {
    const resolvedId = item.isHabit
      ? item.habitId || item.id.replace(/^h_item_/, '')
      : item.id;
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
    focusTimer.setTask({
      id: resolvedId,
      entityType,
      habitId: item.isHabit ? resolvedId : undefined,
      title: item.title,
      category: item.category,
      isHabit: item.isHabit,
      syllabusTopicId: item.syllabusTopicId,
      syllabusSubject: item.studySubject || item.revisionSubject,
      revisionScheduleId: item.revisionScheduleId,
      revisionStepIndex: item.revisionStepIndex,
      revisionLabel,
    });
    setIsFocusModalOpen(true);
  }, [focusTimer.setTask]);

  // Launch focus mode directly from a syllabus topic (memoized for React.memo SyllabusDashboard)
  const handleStartFocusForTopic = useCallback((topic: { id: string; name: string }, subjectName: string) => {
    focusTimer.setTask({
      entityType: 'syllabus',
      title: `${subjectName}: ${topic.name}`,
      category: 'SSC CGL',
      isHabit: false,
      syllabusTopicId: topic.id,
      syllabusSubject: subjectName,
    });
    setIsFocusModalOpen(true);
  }, [focusTimer.setTask]);

  // Schedule a syllabus topic as a daily task (memoized for React.memo SyllabusDashboard)
  const handleScheduleTopicAsTask = useCallback(
    (payload: ScheduleTopicTaskPayload): ScheduleTopicResult => {
      const result = scheduleSyllabusTopicTask(payload, {
        getTasks: () => storageService.getTasks(),
        saveTask: (input) => handleSaveTask(input),
      });
      if (result.ok && result.task) {
        const scheduledDate = result.task.scheduledDate || result.task.date;
        showToast({
          title: result.deduplicated ? 'Scheduled task updated' : 'Added to Daily Schedule',
          message: `"${result.task.title}" scheduled for ${scheduledDate === todayDate ? 'Today' : scheduledDate}${result.task.studyDurationMinutes ? ` (${result.task.studyDurationMinutes} min)` : ''}.`,
          tone: 'success',
        });
      }
      return result;
    },
    [handleSaveTask, showToast, todayDate]
  );

  // Format short remaining time for header badge
  const focusTimeRemainingStr = useMemo(() => {
    const mins = Math.floor(focusTimer.timerState.remainingSeconds / 60);
    const secs = focusTimer.timerState.remainingSeconds % 60;
    return `${String(mins).padStart(2, '0')}:${String(secs).padStart(2, '0')}`;
  }, [focusTimer.timerState.remainingSeconds]);

  const isFocusActive =
    focusTimer.timerState.status === 'running' || focusTimer.timerState.status === 'paused';

  if (authState === 'checking') {
    return (
      <div
        className="min-h-screen bg-stone-100/60 dark:bg-stone-950 text-stone-700 dark:text-stone-300 flex flex-col transition-colors"
        aria-busy={!sessionCheckError}
        aria-label={sessionCheckError ? 'Connection issue while loading workspace' : 'Loading workspace'}
      >
        {/* Top bar skeleton matching sticky Header */}
        <div className="h-16 border-b border-stone-200/80 dark:border-stone-800 bg-white/95 dark:bg-stone-950/90 px-4 sm:px-6 lg:px-8 flex items-center justify-between">
          <div className="flex items-center gap-3">
            <div className="w-8 h-8 rounded-lg bg-stone-200 dark:bg-stone-800 animate-pulse" />
            <div className="h-4 w-32 rounded bg-stone-200 dark:bg-stone-800 animate-pulse" />
          </div>
          <div className="hidden sm:flex items-center gap-2">
            <div className="h-8 w-20 rounded-lg bg-stone-200 dark:bg-stone-800 animate-pulse" />
            <div className="h-8 w-24 rounded-lg bg-stone-200 dark:bg-stone-800 animate-pulse" />
            <div className="h-8 w-20 rounded-lg bg-stone-200 dark:bg-stone-800 animate-pulse" />
          </div>
          <div className="w-8 h-8 rounded-full bg-stone-200 dark:bg-stone-800 animate-pulse" />
        </div>
        {/* Centered status or retryable recovery card */}
        <div className="flex-1 max-w-7xl w-full mx-auto px-4 sm:px-6 lg:px-8 pt-8 pb-12 flex flex-col gap-6">
          {sessionCheckError ? (
            <div
              role="alert"
              className="max-w-md mx-auto w-full mt-8 p-6 rounded-2xl bg-white dark:bg-stone-900 border border-amber-200 dark:border-amber-800/80 shadow-sm text-center space-y-4"
            >
              <div className="mx-auto w-12 h-12 rounded-2xl bg-amber-500/10 text-amber-600 dark:text-amber-400 flex items-center justify-center">
                <AlertCircle className="w-6 h-6" />
              </div>
              <div className="space-y-1.5">
                <h2 className="text-base font-bold text-stone-900 dark:text-stone-100">
                  Workspace could not load yet
                </h2>
                <p className="text-xs sm:text-sm text-stone-500 dark:text-stone-400">
                  {sessionCheckError}
                </p>
              </div>
              <div className="flex items-center justify-center gap-2.5 pt-1">
                <button
                  type="button"
                  onClick={() => setSessionRetryNonce((n) => n + 1)}
                  className="inline-flex items-center gap-1.5 px-4 py-2 rounded-xl bg-emerald-600 hover:bg-emerald-500 text-white text-xs font-bold transition-colors cursor-pointer"
                >
                  <RefreshCw className="w-3.5 h-3.5" />
                  <span>Retry</span>
                </button>
                <button
                  type="button"
                  onClick={() => {
                    setSessionCheckError(null);
                    setAuthState('unauthenticated');
                  }}
                  className="inline-flex items-center gap-1.5 px-4 py-2 rounded-xl bg-stone-100 hover:bg-stone-200 dark:bg-stone-800 dark:hover:bg-stone-700 text-stone-700 dark:text-stone-200 text-xs font-bold transition-colors cursor-pointer"
                >
                  <span>Go to Sign In</span>
                </button>
              </div>
            </div>
          ) : (
            <>
              <div className="grid grid-cols-2 md:grid-cols-4 gap-3">
                {[0, 1, 2, 3].map((i) => (
                  <div
                    key={i}
                    className="h-24 rounded-xl bg-white dark:bg-stone-900 border border-stone-200/80 dark:border-stone-800 p-4 flex flex-col justify-between"
                  >
                    <div className="h-3 w-20 rounded bg-stone-200 dark:bg-stone-800 animate-pulse" />
                    <div className="h-6 w-16 rounded bg-stone-200 dark:bg-stone-800 animate-pulse" />
                  </div>
                ))}
              </div>
              <div className="flex items-center justify-center gap-2.5 py-6 text-stone-500 dark:text-stone-400">
                <Loader2 className="w-4 h-4 animate-spin text-emerald-600 dark:text-emerald-400" />
                <p className="text-sm font-medium">Loading your personal tasks and priorities...</p>
              </div>
            </>
          )}
        </div>
      </div>
    );
  }

  if (authState === 'unauthenticated') {
    return (
      <FeatureErrorBoundary featureName="Sign In">
        <Suspense fallback={<LazyViewFallback />}>
          <LoginPage onLoginSuccess={handleLoginSuccess} />
        </Suspense>
      </FeatureErrorBoundary>
    );
  }

  // Master Admin Command Center View (lazy-loaded only for admin users)
  if (isAdminPortalOpen && authState === 'authenticated' && (authUser?.role === 'admin' || (user as any).role === 'admin')) {
    return (
      <FeatureErrorBoundary featureName="Admin Portal">
        <Suspense fallback={<LazyViewFallback />}>
          <AdminPortal
            currentUser={{
              email: authUser?.email || user.email,
              userId: authUser?.userId || user.id,
              name: authUser?.name || user.name,
              role: authUser?.role || 'admin',
            }}
            onBackToStudentView={() => {
              setIsAdminPortalOpen(false);
              try { sessionStorage.setItem('preferred_view', 'student'); } catch {}
            }}
            onRefreshSession={triggerRefresh}
            theme={theme}
            onToggleTheme={toggleTheme}
          />
        </Suspense>
      </FeatureErrorBoundary>
    );
  }

  return (
    <div className="min-h-screen bg-stone-100/60 dark:bg-stone-950 text-stone-900 dark:text-stone-100 flex flex-col font-sans antialiased selection:bg-emerald-500/20 selection:text-emerald-300 transition-colors duration-200">
      {/* Top Navigation */}
      <Header
        user={user}
        authUser={authUser}
        isAdmin={authUser?.role === 'admin'}
        onOpenAdminPortal={handleOpenAdminPortal}
        onElevateToAdmin={handleElevateToAdmin}
        onOpenSuggestModal={handleOpenSuggestModal}
        currentStreak={stats.currentStreak}
        streakStatus={stats.streakStatus}
        onOpenStreakProtection={handleOpenStreakProtection}
        onOpenWeeklyReview={handleOpenWeeklyReview}
        onOpenAICoach={handleOpenAICoach}
        onOpenMockTests={handleOpenMockTests}
        activeTab={activeTab}
        onSelectTab={handleSelectTab}
        productivityScore={todayProductivityScore.totalScore}
        onGoToToday={handleGoToToday}
        onNavigateHome={handleNavigateHome}
        onOpenHabitManager={handleOpenHabitManager}
        onOpenFocusMode={handleOpenFocusMode}
        isFocusActive={isFocusActive}
        focusTimeRemaining={isFocusActive ? focusTimeRemainingStr : undefined}
        onOpenRevisionModal={handleOpenRevisionModal}
        revisionsDueCount={revisionsDueTodayCount}
        onLogout={handleLogout}
        onOpenAccountSettings={handleOpenAccountSettings}
        userEmail={authUser?.email}
        theme={theme}
        onToggleTheme={toggleTheme}
        onOpenCommandPalette={handleOpenCommandPalette}
      />

      {/* Admin Mode Notice Bar (scrolls cleanly beneath the sticky header without overlapping content) */}
      {authUser?.role === 'admin' && (
        <div
          id="admin-workspace-notice-banner"
          className="w-full bg-amber-500/10 border-b border-amber-500/20 shadow-2xs"
        >
          <div className="max-w-7xl 2xl:max-w-[1536px] mx-auto px-2.5 sm:px-4 lg:px-8 py-2 text-xs font-semibold text-amber-800 dark:text-amber-300 flex flex-wrap items-center justify-between gap-2">
            <div className="flex items-center space-x-2 min-w-0">
              <span className="truncate">Viewing Student Workspace · Master Administrator Active</span>
            </div>
            <button
              id="launch-admin-center-top-strip-btn"
              type="button"
              onClick={handleOpenAdminPortal}
              className="flex items-center space-x-1.5 px-3 py-1.5 rounded-lg text-xs font-bold bg-amber-500 hover:bg-amber-400 text-stone-950 transition-all cursor-pointer shadow-xs whitespace-nowrap shrink-0"
            >
              <span>Admin Center</span>
              <span>→</span>
            </button>
          </div>
        </div>
      )}

      {/* Main Workspace */}
      <main className="flex-1 max-w-7xl 2xl:max-w-[1536px] w-full mx-auto px-3 sm:px-5 lg:px-8 pt-4 sm:pt-6 lg:pt-8 pb-24 sm:pb-14">
        {/* Real-time System Announcements Broadcasted by Admin */}
        <AnnouncementBanner
          isAdmin={authUser?.role === 'admin'}
          onOpenAdminPortal={handleOpenAdminPortal}
        />

        {/* Statistics & Streaks Overview Banner (shown on schedule & analytics, omitted on clean Today Tasks and Syllabus views) */}
        {activeTab !== 'today' && activeTab !== 'syllabus' && (
          <StatsBanner
            stats={stats}
            focusMinutesToday={focusMinutesToday}
            productivityScore={todayProductivityScore.totalScore}
            productivityGrade={todayProductivityScore.grade}
            onOpenFocus={handleOpenFocusMode}
            onOpenAnalytics={handleOpenAnalyticsTab}
            onOpenStreakModal={handleOpenStreakProtection}
            onOpenWeeklyReview={handleOpenWeeklyReview}
            isLoading={isStatsLoading}
          />
        )}

        {/* View Switcher: Today's Focused Tasks vs Full Schedule & Habits vs Syllabus vs Productivity Dashboard */}
        {activeTab === 'today' ? (
          <FeatureErrorBoundary featureName="Today Tasks">
            <Suspense fallback={<LazyViewFallback />}>
              <TodayTasksPage
                todayDate={todayDate}
                items={todayItems}
                userId={authUser?.userId || user?.id}
                userName={authUser?.name || user?.name}
                streakStatus={stats.streakStatus}
                focusMinutesToday={focusMinutesToday}
                activeFocusSeconds={
                  focusTimer.timerState.status === 'running' && !focusTimer.timerState.isBreakPhase
                    ? (focusTimer.timerState.accumulatedFocusSeconds || 0) +
                      (focusTimer.timerState.elapsedSeconds || 0)
                    : 0
                }
                isFocusRunning={
                  focusTimer.timerState.status === 'running' && !focusTimer.timerState.isBreakPhase
                }
                refreshTrigger={refreshTrigger}
                onDataChanged={triggerRefresh}
                onToggleTask={handleToggleTask}
                onTogglePriority={handleTogglePriority}
                onAddTask={handleOpenNewTaskModal}
                onEditTask={handleEditTask}
                onDeleteTask={handleDeleteTask}
                onStartFocus={handleStartFocusForTask}
                onAutoPickTop3={handleAutoPickTop3}
                onOpenFocusModal={handleOpenFocusMode}
                onOpenMockTests={handleOpenMockTests}
                onOpenSyllabus={handleSwitchToSyllabusTab}
                onOpenRevisions={handleOpenRevisionModal}
                onSwitchToCalendar={handleSwitchToScheduleTab}
                yesterdayDate={yesterdayCarryForward.yesterdayDate}
                yesterdayUnfinishedTasks={activeCarryForwardTasks}
                onMoveYesterdayTasksToToday={handleMoveYesterdayTasksToToday}
                onDismissCarryForward={handleDismissCarryForward}
              />
            </Suspense>
          </FeatureErrorBoundary>
        ) : activeTab === 'schedule' ? (
          <FeatureErrorBoundary featureName="Schedule">
            <Suspense fallback={<LazyViewFallback />}>
              <div className="grid grid-cols-1 lg:grid-cols-12 gap-5 lg:gap-6 items-start">
                {/* Calendar / Activity Grid & Notes: side-by-side 7/5 on Tablet (md), stacked 5-col sidebar on Desktop (lg) */}
                <div className="lg:col-span-5 grid grid-cols-1 md:grid-cols-12 lg:grid-cols-1 gap-4 items-start">
              <div className="md:col-span-7 lg:col-span-1">
                <ActivityGrid
                  monthName={gridData.monthName}
                  year={gridData.year}
                  days={gridData.days}
                  selectedDate={selectedDate}
                  todayDate={todayDate}
                  onSelectDate={handleSelectDate}
                  onPrevMonth={handlePrevMonth}
                  onNextMonth={handleNextMonth}
                  onCurrentMonth={handleCurrentMonth}
                  isLoading={isGridLoading}
                />
              </div>

              <div className="md:col-span-5 lg:col-span-1 space-y-4">
                {/* Student Context & Consistency Advice (compact on mobile, full on md+) */}
                <div className="hidden sm:block bg-white dark:bg-stone-900 rounded-xl p-4 border border-stone-200/80 dark:border-stone-800 text-xs text-stone-500 dark:text-stone-400 shadow-xs transition-colors">
                  <div className="flex items-center space-x-2 font-semibold text-stone-800 dark:text-stone-200 mb-1">
                    <span>Consistency Rule</span>
                  </div>
                  <p className="leading-relaxed">
                    Completing at least 1 task or habit keeps your streak alive. The activity cell
                    intensity changes from neutral (no tasks) to empty (0%), low (1-49%), medium (50-99%),
                    and deep green (100% complete).
                  </p>
                </div>

                {/* Quick Notes for the selected date */}
                <QuickNotesCard
                  key={authUser?.userId || user.id}
                  selectedDate={selectedDate}
                  todayDate={todayDate}
                  userId={authUser?.userId || user.id}
                />
              </div>
            </div>

            {/* Daily Tasks and Habit Panel: 7 columns on desktop */}
            <div className="lg:col-span-7">
              <DailyTaskPanel
                selectedDate={selectedDate}
                todayDate={todayDate}
                items={dayItems}
                userName={authUser?.name || user?.name}
                streakStatus={stats.streakStatus}
                focusMinutesToday={focusMinutesToday}
                focusMinutesSelectedDate={focusMinutesSelectedDate}
                onOpenStreakModal={handleOpenStreakProtection}
                onOpenFocusModal={handleOpenFocusMode}
                onToggleTask={handleToggleTask}
                onTogglePriority={handleTogglePriority}
                onAddTask={handleOpenNewTaskModal}
                onEditTask={handleEditTask}
                onDeleteTask={handleDeleteTask}
                onStartFocus={handleStartFocusForTask}
                revisionsDueTodayCount={revisionsDueTodayCount}
                onOpenRevisionModal={handleOpenRevisionModal}
                onAutoPickTop3={handleAutoPickTop3}
                yesterdayDate={yesterdayCarryForward.yesterdayDate}
                yesterdayUnfinishedTasks={activeCarryForwardTasks}
                onMoveYesterdayTasksToToday={handleMoveYesterdayTasksToToday}
                onDismissCarryForward={handleDismissCarryForward}
              />
            </div>
          </div>
            </Suspense>
          </FeatureErrorBoundary>
        ) : activeTab === 'syllabus' ? (
          <FeatureErrorBoundary featureName="Syllabus Management">
            <Suspense fallback={<LazyViewFallback />}>
              <SyllabusDashboard
                todayDate={todayDate}
                onStartFocusForTopic={handleStartFocusForTopic}
                onScheduleTopicAsTask={handleScheduleTopicAsTask}
                onSwitchToScheduleView={handleSwitchToScheduleTab}
                refreshTrigger={refreshTrigger}
                onDataChanged={triggerRefresh}
                onOpenRevisionModal={handleOpenRevisionModal}
                onOpenMockTestModal={handleOpenMockTests}
              />
            </Suspense>
          </FeatureErrorBoundary>
        ) : (
          <FeatureErrorBoundary featureName="Analytics">
            <Suspense fallback={<LazyViewFallback />}>
              <ProductivityDashboard
                selectedDate={selectedDate}
                todayDate={todayDate}
                onSelectDate={handleSelectDate}
                onStartFocusSession={handleOpenFocusMode}
                onSwitchToTasksView={handleSwitchToScheduleTab}
                refreshTrigger={refreshTrigger}
              />
            </Suspense>
          </FeatureErrorBoundary>
        )}
      </main>

      {/* Mini Focus Bar (when minimized while running or paused, and floating timer is not open) */}
      {!isFocusModalOpen && !floatingFocusWindow.isFloatingOpen && (
        <MiniFocusBar
          timerState={focusTimer.timerState}
          onOpenFocusModal={handleOpenFocusMode}
          onOpenZenMode={handleOpenFocusMode}
          onPause={focusTimer.pause}
          onResume={focusTimer.resume}
          onComplete={handleCompleteMiniFocus}
        />
      )}

      {/* Always-On-Top Floating Mini Zen Timer (Document PiP Portal or Honest In-App Compact Fallback) */}
      <FloatingZenTimer
        timerState={focusTimer.timerState}
        pipWindow={floatingFocusWindow.pipWindow}
        pipContainer={floatingFocusWindow.pipContainer}
        isCompactFallbackOpen={floatingFocusWindow.isCompactFallbackOpen}
        onStart={focusTimer.start}
        onPause={focusTimer.pause}
        onResume={focusTimer.resume}
        onReturnToFullZen={floatingFocusWindow.returnToFullZen}
        onCloseFloating={floatingFocusWindow.closeFloatingWindow}
      />

      {/* Lazy-loaded Modals (chunks download & mount only when opened) */}
      <FeatureErrorBoundary featureName="Modal">
        <Suspense fallback={null}>
        {/* Unified Zen Focus Deep Work Mode (Combined Focus & Zen Mode) */}
        {isFocusModalOpen && (
          <ZenFocusMode
            isOpen={isFocusModalOpen}
            onClose={() => setIsFocusModalOpen(false)}
            timerState={focusTimer.timerState}
            onStart={focusTimer.start}
            onPause={focusTimer.pause}
            onResume={focusTimer.resume}
            onStop={(meta) => focusTimer.stop(false, meta)}
            onComplete={async (markDone, meta) => {
              const currentElapsed = !focusTimer.timerState.isBreakPhase ? focusTimer.timerState.elapsedSeconds : 0;
              const totalSecs = (focusTimer.timerState.accumulatedFocusSeconds || 0) + currentElapsed;
              const mins = Math.max(1, Math.round(totalSecs / 60));
              const hadLinkedTask = Boolean(markDone && focusTimer.timerState.taskId);
              const result = await focusTimer.complete(markDone, meta);
              if (!result.completed) return;
              setIsFocusModalOpen(false);
              if (!result.taskSyncOk) {
                return;
              }
              showFocusToast(
                hadLinkedTask
                  ? `Focus session saved (${mins}m) & task marked completed!`
                  : `Focus session saved! Logged ${mins}m of productive deep work.`
              );
            }}
            onStartBreak={focusTimer.startBreak}
            onResumeFocus={focusTimer.skipBreakAndResumeFocus}
            onAddTime={focusTimer.addMinutes}
            onSelectMode={focusTimer.setMode}
            onSelectTask={focusTimer.setTask}
            onToggleAutoMarkTaskComplete={focusTimer.setAutoMarkTaskComplete}
            soundEnabled={focusTimer.soundEnabled}
            onToggleSound={() => focusTimer.setSoundEnabled(!focusTimer.soundEnabled)}
            todayTasks={todayItems}
            todayDate={todayDate}
            onOpenFloatingTimer={floatingFocusWindow.openFloatingWindow}
            isFloatingTimerOpen={floatingFocusWindow.isFloatingOpen}
            floatingFallbackNotice={floatingFocusWindow.fallbackNotice}
            onDismissFloatingNotice={floatingFocusWindow.dismissFallbackNotice}
            onOpenCompactFallback={floatingFocusWindow.openCompactFallback}
          />
        )}

        {/* Task Add/Edit Modal */}
        {isTaskModalOpen && (
          <TaskModal
            isOpen={isTaskModalOpen}
            onClose={() => {
              setIsTaskModalOpen(false);
              setEditingTask(null);
            }}
            onSave={handleSaveTask}
            initialTask={editingTask}
            defaultDate={selectedDate}
            targetOccurrenceDate={editingTaskDate}
          />
        )}

        {/* Habit Manager Modal */}
        {isHabitModalOpen && (
          <HabitManagerModal
            isOpen={isHabitModalOpen}
            onClose={() => setIsHabitModalOpen(false)}
            habits={habits}
            onSaveHabit={handleSaveHabit}
            onToggleActive={handleToggleHabitActive}
            onDeleteHabit={handleDeleteHabit}
            todayDate={todayDate}
            onHabitsChanged={triggerRefresh}
          />
        )}

        {/* Spaced Revision System Modal */}
        {isRevisionModalOpen && (
          <SpacedRevisionModal
            isOpen={isRevisionModalOpen}
            onClose={() => setIsRevisionModalOpen(false)}
            todayDate={todayDate}
            onScheduleUpdated={triggerRefresh}
          />
        )}

        {/* Streak Protection & Recovery Modal */}
        {isStreakProtectionOpen && (
          <StreakProtectionModal
            isOpen={isStreakProtectionOpen}
            onClose={() => setIsStreakProtectionOpen(false)}
            todayDate={todayDate}
            onStreakUpdated={triggerRefresh}
            onGoToTasks={() => setActiveTab('today')}
          />
        )}

        {/* Weekly Productivity Review Modal */}
        {isWeeklyReviewModalOpen && weeklyReview && (
          <WeeklyReviewModal
            isOpen={isWeeklyReviewModalOpen}
            onClose={() => setIsWeeklyReviewModalOpen(false)}
            review={weeklyReview}
          />
        )}

        {/* AI Productivity Coach Modal */}
        {isAICoachModalOpen && (
          <AICoachModal
            isOpen={isAICoachModalOpen}
            onClose={() => setIsAICoachModalOpen(false)}
            targetDateStr={selectedDate}
          />
        )}

        {/* Mock Test & Exam Performance Tracker Modal */}
        {isMockTestModalOpen && (
          <MockTestTrackerModal
            isOpen={isMockTestModalOpen}
            onClose={() => setIsMockTestModalOpen(false)}
            todayDate={todayDate}
            userId={authUser?.userId || user.id}
            onTaskScheduled={triggerRefresh}
          />
        )}

        {/* Habit Target (7, 15, 30 Days) Reached Celebration Modal */}
        {habitCelebration && (
          <HabitTargetCelebrationModal
            isOpen={Boolean(habitCelebration)}
            celebration={habitCelebration}
            onClose={() => setHabitCelebration(null)}
          />
        )}

        {/* Dedicated Account & Security Settings Modal */}
        {isAccountSettingsOpen && (
          <AccountSettingsModal
            isOpen={isAccountSettingsOpen}
            onClose={() => setIsAccountSettingsOpen(false)}
            user={user}
            authUser={authUser}
            onUpdateUserName={handleUpdateUserName}
            onLogout={handleLogout}
            currentStreak={stats.currentStreak}
            totalCompletedCount={stats.completedToday + stats.completedThisWeek}
            activeHabitsCount={habits.filter((h) => h.active).length}
            onDataRestored={() => setRefreshTrigger((prev) => prev + 1)}
          />
        )}

        {/* Suggest Feature & Feedback Modal */}
        {isSuggestModalOpen && (
          <SuggestFeatureModal
            isOpen={isSuggestModalOpen}
            onClose={() => setIsSuggestModalOpen(false)}
            currentUser={authUser || user}
          />
        )}

        {/* Ctrl/Cmd+K Quick Command Bar */}
        {isCommandPaletteOpen && (
          <CommandPaletteModal
            isOpen={isCommandPaletteOpen}
            onClose={() => setIsCommandPaletteOpen(false)}
            todayDate={todayDate}
            tomorrowDate={tomorrowDate}
            theme={theme}
            revisionsDueCount={revisionsDueTodayCount}
            yesterdayUnfinishedCount={yesterdayCarryForward.tasks.length}
            todayItems={todayItems}
            activeSyllabusPlan={activeSyllabusPlan}
            revisionSchedules={revisionSchedules}
            onQuickAddTask={handleQuickAddTask}
            onOpenDetailedTaskModal={() => {
              setEditingTask(null);
              setEditingTaskDate(selectedDate);
              setIsTaskModalOpen(true);
            }}
            onMoveYesterdayTasks={() =>
              handleMoveYesterdayTasksToToday(yesterdayCarryForward.tasks.map((t) => t.id))
            }
            onNavigateTab={(tab) => {
              setActiveTab(tab);
              if (tab === 'today') {
                setSelectedDate(todayDate);
              }
            }}
            onOpenFocusMode={() => setIsFocusModalOpen(true)}
            onOpenRevisions={() => setIsRevisionModalOpen(true)}
            onOpenMockTests={() => setIsMockTestModalOpen(true)}
            onOpenHabits={() => setIsHabitModalOpen(true)}
            onOpenAICoach={() => setIsAICoachModalOpen(true)}
            onOpenWeeklyReview={() => setIsWeeklyReviewModalOpen(true)}
            onOpenStreakModal={() => setIsStreakProtectionOpen(true)}
            onOpenAccountSettings={() => setIsAccountSettingsOpen(true)}
            onToggleTheme={toggleTheme}
            onToggleTaskItem={(item) => {
              setSelectedDate(todayDate);
              handleToggleTask(item.id, Boolean(item.isHabit), item.habitId, todayDate);
            }}
            onStartFocusForItem={handleStartFocusForTask}
            onStartFocusForTopic={handleStartFocusForTopic}
          />
        )}
        </Suspense>
      </FeatureErrorBoundary>

      {/* Floating Offline & Workbox Sync Indicator */}
      <OfflineIndicator />

      {/* Unified Action & Undo Toast Notification */}
      <ActionToast toast={actionToast} onDismiss={dismissToast} />
    </div>
  );
}
