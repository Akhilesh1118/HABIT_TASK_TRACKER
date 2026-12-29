import React, { useState, useMemo, useEffect, useCallback } from 'react';
import {
  Check,
  Plus,
  Play,
  Star,
  Trash2,
  Edit2,
  Clock,
  Sparkles,
  Calendar,
  ArrowRight,
  Filter,
  CheckCircle2,
  Circle,
  Repeat,
  Flame,
  Award,
  Search,
  ArrowUpDown,
  BookOpen,
  X,
} from 'lucide-react';
import {
  DailySummaryItem,
  FocusSession,
  MockTestRecord,
  SyllabusPlan,
  Task,
  TaskCategory,
  StreakStatusInfo,
  TopicRevisionSchedule,
} from '../types';
import { CATEGORY_DETAILS, formatFriendlyDate } from '../utils/calendarUtils';
import { formatTime12Hour } from '../utils/timeUtils';
import { storageService } from '../services/storageService';
import { deduplicateCategories } from '../../shared/categoryUtils';
import { MorningCarryForwardBanner } from './MorningCarryForwardBanner';
import { getItemDisplayStudyTime } from '../utils/focusSessionAggregation';
import { TodayQuickCaptureBar } from './today/TodayQuickCaptureBar';
import { TodayStudyGoalCard } from './today/TodayStudyGoalCard';
import { TodayExamCountdownCard } from './today/TodayExamCountdownCard';
import { TodayFocusSessionsPanel } from './today/TodayFocusSessionsPanel';
import { TodayWeakAreasCard } from './today/TodayWeakAreasCard';
import { TodayStudyQueueCard } from './today/TodayStudyQueueCard';

export interface TodayTasksPageProps {
  todayDate: string;
  items: DailySummaryItem[];
  userId?: string;
  userName?: string;
  streakStatus?: StreakStatusInfo;
  focusMinutesToday?: number;
  activeFocusSeconds?: number;
  isFocusRunning?: boolean;
  refreshTrigger?: number;
  onDataChanged?: () => void;
  onToggleTask: (id: string, isHabit: boolean, habitId?: string) => void;
  onTogglePriority?: (itemId: string) => { success: boolean; error?: string } | void;
  onAddTask: () => void;
  onEditTask: (id: string, targetDate?: string) => void;
  onDeleteTask: (id: string, targetDate?: string) => void;
  onStartFocus?: (item: DailySummaryItem) => void;
  onAutoPickTop3?: () => void;
  onOpenFocusModal?: () => void;
  onOpenMockTests?: () => void;
  onOpenSyllabus?: () => void;
  onOpenRevisions?: () => void;
  onSwitchToCalendar: () => void;
  yesterdayDate?: string;
  yesterdayUnfinishedTasks?: Task[];
  onMoveYesterdayTasksToToday?: (taskIds: string[]) => void;
  onDismissCarryForward?: () => void;
}

export const TodayTasksPage: React.FC<TodayTasksPageProps> = React.memo(({
  todayDate,
  items,
  userId,
  streakStatus,
  focusMinutesToday = 0,
  activeFocusSeconds = 0,
  isFocusRunning = false,
  refreshTrigger = 0,
  onDataChanged,
  onToggleTask,
  onTogglePriority,
  onAddTask,
  onEditTask,
  onDeleteTask,
  onStartFocus,
  onAutoPickTop3,
  onOpenFocusModal,
  onOpenMockTests,
  onOpenSyllabus,
  onOpenRevisions,
  onSwitchToCalendar,
  yesterdayDate,
  yesterdayUnfinishedTasks = [],
  onMoveYesterdayTasksToToday,
  onDismissCarryForward,
}) => {
  const [statusFilter, setStatusFilter] = useState<'all' | 'pending' | 'completed' | 'top3'>('all');
  const [categoryFilter, setCategoryFilter] = useState<'all' | TaskCategory>('all');
  const [searchQuery, setSearchQuery] = useState('');
  const [sortBy, setSortBy] = useState<'default' | 'priority' | 'dueTime' | 'pendingFirst'>('default');

  const safeItems = useMemo(() => {
    if (!items || !Array.isArray(items)) return [];
    return items.filter((item): item is DailySummaryItem => Boolean(item && item.id));
  }, [items]);

  const { totalItems, completedCount, pendingCount, completionPercent } = useMemo(() => {
    const total = safeItems.length;
    let completed = 0;
    for (const item of safeItems) {
      if (item.completed) completed++;
    }
    return {
      totalItems: total,
      completedCount: completed,
      pendingCount: total - completed,
      completionPercent: total > 0 ? Math.round((completed / total) * 100) : 0,
    };
  }, [safeItems]);

  // Top 3 Priorities
  const priorityItems = useMemo(() => {
    return safeItems
      .filter((item) => Boolean(item.isTopPriority))
      .sort((a, b) => (a.priorityRank || 99) - (b.priorityRank || 99))
      .slice(0, 3);
  }, [safeItems]);

  // Live execution state synced with storageService
  const [studyTargetHours, setStudyTargetHours] = useState<number>(() =>
    storageService.getDailyStudyTargetHours(todayDate, userId)
  );
  const [todaySessions, setTodaySessions] = useState<FocusSession[]>(() =>
    storageService.getFocusSessionsForDate(todayDate)
  );
  const [loggedSecondsToday, setLoggedSecondsToday] = useState<number>(() => {
    const stored = storageService.getTotalFocusSecondsForDate(todayDate);
    return stored > 0 ? stored : Math.max(0, focusMinutesToday * 60);
  });
  const [syllabusPlans, setSyllabusPlans] = useState<SyllabusPlan[]>(() =>
    storageService.getSyllabusPlans()
  );
  const [mockTests, setMockTests] = useState<MockTestRecord[]>(() =>
    storageService.getMockTests(userId)
  );
  const [revisionSchedules, setRevisionSchedules] = useState<TopicRevisionSchedule[]>(() =>
    storageService.getRevisionSchedules()
  );

  const reloadExecutionState = useCallback(() => {
    setStudyTargetHours(storageService.getDailyStudyTargetHours(todayDate, userId));
    setTodaySessions(storageService.getFocusSessionsForDate(todayDate));
    const storedSecs = storageService.getTotalFocusSecondsForDate(todayDate);
    setLoggedSecondsToday(storedSecs > 0 ? storedSecs : Math.max(0, focusMinutesToday * 60));
    setSyllabusPlans(storageService.getSyllabusPlans());
    setMockTests(storageService.getMockTests(userId));
    setRevisionSchedules(storageService.getRevisionSchedules());
  }, [todayDate, userId, focusMinutesToday]);

  useEffect(() => {
    reloadExecutionState();
  }, [reloadExecutionState, refreshTrigger]);

  useEffect(() => {
    const handleStudyTargetSync = () =>
      setStudyTargetHours(storageService.getDailyStudyTargetHours(todayDate, userId));
    const handleSessionsSync = () => {
      setTodaySessions(storageService.getFocusSessionsForDate(todayDate));
      setLoggedSecondsToday(storageService.getTotalFocusSecondsForDate(todayDate));
    };
    const handleSyllabusSync = () => setSyllabusPlans(storageService.getSyllabusPlans());
    const handleMockTestsSync = (e?: any) =>
      setMockTests(Array.isArray(e?.detail) ? e.detail : storageService.getMockTests(userId));
    const handleRevisionsSync = (e?: any) =>
      setRevisionSchedules(Array.isArray(e?.detail) ? e.detail : storageService.getRevisionSchedules());

    window.addEventListener('habits:study_target_updated', handleStudyTargetSync);
    window.addEventListener('habits:focus_sessions_updated', handleSessionsSync);
    window.addEventListener('habits:syllabus_updated', handleSyllabusSync);
    window.addEventListener('tracker:mock_tests_updated', handleMockTestsSync);
    window.addEventListener('habits:revision_schedules_updated', handleRevisionsSync);
    return () => {
      window.removeEventListener('habits:study_target_updated', handleStudyTargetSync);
      window.removeEventListener('habits:focus_sessions_updated', handleSessionsSync);
      window.removeEventListener('habits:syllabus_updated', handleSyllabusSync);
      window.removeEventListener('tracker:mock_tests_updated', handleMockTestsSync);
      window.removeEventListener('habits:revision_schedules_updated', handleRevisionsSync);
    };
  }, [todayDate, userId]);

  const handleExecutionDataChanged = useCallback(() => {
    reloadExecutionState();
    onDataChanged?.();
  }, [reloadExecutionState, onDataChanged]);

  // Deduplicated categories synced live with user category changes
  const [userCategories, setUserCategories] = useState(() =>
    deduplicateCategories(storageService.getCategories())
  );

  useEffect(() => {
    const handleCategoriesUpdated = (e?: any) => {
      setUserCategories(deduplicateCategories(e?.detail || storageService.getCategories()));
    };
    window.addEventListener('habits:categories_updated', handleCategoriesUpdated);
    return () => {
      window.removeEventListener('habits:categories_updated', handleCategoriesUpdated);
    };
  }, []);

  useEffect(() => {
    if (categoryFilter !== 'all' && !userCategories.some((c) => c.name === categoryFilter)) {
      setCategoryFilter('all');
    }
  }, [userCategories, categoryFilter]);

  // Filtered and sorted items based on status, category, search query, and sort order
  const filteredItems = useMemo(() => {
    const normalizedQuery = searchQuery.trim().toLowerCase();
    const list = safeItems.filter((item) => {
      if (categoryFilter !== 'all' && item.category !== categoryFilter) {
        return false;
      }
      if (statusFilter === 'pending' && item.completed) return false;
      if (statusFilter === 'completed' && !item.completed) return false;
      if (statusFilter === 'top3' && !item.isTopPriority) return false;
      if (normalizedQuery) {
        const haystack = `${item.title} ${item.description || ''} ${item.category} ${item.studySubject || ''} ${item.studyTopic || ''}`.toLowerCase();
        if (!haystack.includes(normalizedQuery)) return false;
      }
      return true;
    });

    if (sortBy === 'default') return list;

    return [...list].sort((a, b) => {
      if (sortBy === 'priority') {
        const aP = a.isTopPriority ? (a.priorityRank || 1) : 99;
        const bP = b.isTopPriority ? (b.priorityRank || 1) : 99;
        if (aP !== bP) return aP - bP;
        return Number(a.completed) - Number(b.completed);
      }
      if (sortBy === 'dueTime') {
        const aT = a.dueTime || '23:59';
        const bT = b.dueTime || '23:59';
        if (aT !== bT) return aT.localeCompare(bT);
        return Number(a.completed) - Number(b.completed);
      }
      // pendingFirst
      if (a.completed !== b.completed) return Number(a.completed) - Number(b.completed);
      const aP = a.isTopPriority ? (a.priorityRank || 1) : 99;
      const bP = b.isTopPriority ? (b.priorityRank || 1) : 99;
      return aP - bP;
    });
  }, [safeItems, statusFilter, categoryFilter, searchQuery, sortBy]);

  const hasActiveSearchOrFilter =
    searchQuery.trim().length > 0 || categoryFilter !== 'all' || statusFilter !== 'all';

  const formattedDate = formatFriendlyDate(todayDate, todayDate);
  const displayedFocusMinutes = Math.max(
    focusMinutesToday,
    Math.round((loggedSecondsToday + activeFocusSeconds) / 60)
  );

  return (
    <div className="w-full max-w-6xl xl:max-w-7xl mx-auto space-y-5">
      {/* Danger Grace Period Warning */}
      {streakStatus?.isInGracePeriod && (
        <div
          id="today-streak-danger-warning"
          className="p-4 rounded-2xl bg-rose-950 text-white border border-rose-500/80 shadow-sm flex flex-col sm:flex-row sm:items-center justify-between gap-3"
        >
          <div className="flex items-center space-x-3">
            <div className="w-8 h-8 rounded-xl bg-rose-500/25 border border-rose-400/40 flex items-center justify-center shrink-0">
              <Flame className="w-4 h-4 text-rose-300 fill-rose-300" aria-hidden="true" />
            </div>
            <div>
              <div className="flex items-center gap-2 flex-wrap">
                <span className="text-xs font-bold uppercase tracking-wider text-rose-200">
                  Danger: Streak Ends Tomorrow
                </span>
                <span className="text-[11px] text-rose-300 font-medium">
                  · 1-Day Grace Active
                </span>
              </div>
              <p className="text-xs text-rose-100/90 font-medium mt-0.5">
                You missed completing tasks yesterday. Complete at least 1 task on this page today to save your {streakStatus.currentStreak}-day streak from resetting to zero.
              </p>
            </div>
          </div>
        </div>
      )}

      {/* ===================================================================== */}
      {/* 1. Header Bar: Distraction-Free Today Breadcrumb & Switcher           */}
      {/* ===================================================================== */}
      <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-3 bg-white dark:bg-stone-900 border border-stone-200/80 dark:border-stone-800 rounded-2xl p-4 sm:p-5 shadow-2xs">
        <div>
          <div className="flex items-center gap-2 text-xs font-medium text-stone-500 dark:text-stone-400 mb-1 flex-wrap">
            <span className="inline-flex items-center gap-1.5 text-emerald-700 dark:text-emerald-400 font-semibold">
              <CheckCircle2 className="w-3.5 h-3.5" aria-hidden="true" />
              <span>Today&apos;s Focused Execution</span>
            </span>
            {streakStatus?.currentStreak ? (
              <>
                <span aria-hidden="true">·</span>
                <span className="inline-flex items-center gap-1 text-amber-700 dark:text-amber-400 font-semibold tabular-nums">
                  <Flame className="w-3.5 h-3.5 text-orange-500 fill-orange-500" aria-hidden="true" />
                  <span>{streakStatus.currentStreak}d Streak</span>
                </span>
              </>
            ) : null}
          </div>

          <h1 className="text-xl sm:text-2xl font-bold tracking-tight text-stone-900 dark:text-stone-100">
            Today&apos;s Tasks
          </h1>
          <p className="text-xs text-stone-500 dark:text-stone-400 mt-0.5 tabular-nums">
            {formattedDate} · {totalItems} total {totalItems === 1 ? 'item' : 'items'} scheduled
          </p>
        </div>

        {/* Switch to Full Calendar button */}
        <div className="flex items-center gap-2 w-full sm:w-auto">
          <button
            type="button"
            onClick={onSwitchToCalendar}
            className="w-full sm:w-auto min-h-[40px] inline-flex items-center justify-center gap-2 px-3.5 py-2 rounded-xl text-xs font-semibold text-stone-700 dark:text-stone-300 bg-stone-50 hover:bg-stone-100 dark:bg-stone-800/80 dark:hover:bg-stone-700 border border-stone-200/90 dark:border-stone-700/80 transition-all duration-150 ease-out active:scale-95 cursor-pointer whitespace-nowrap"
            title="Open Full Calendar Schedule"
          >
            <Calendar className="w-3.5 h-3.5 text-stone-500 dark:text-stone-400" aria-hidden="true" />
            <span>Full Calendar</span>
            <ArrowRight className="w-3.5 h-3.5 text-stone-400" aria-hidden="true" />
          </button>
        </div>
      </div>

      {/* Morning Carry-Forward Prompt for Yesterday's Unfinished Tasks */}
      {yesterdayDate &&
        yesterdayUnfinishedTasks.length > 0 &&
        onMoveYesterdayTasksToToday &&
        onDismissCarryForward && (
          <MorningCarryForwardBanner
            todayDate={todayDate}
            yesterdayDate={yesterdayDate}
            unfinishedTasks={yesterdayUnfinishedTasks}
            onMoveTasksToToday={onMoveYesterdayTasksToToday}
            onDismissForToday={onDismissCarryForward}
          />
        )}

      {/* Daily Study Hour Goal & Exam Countdown (Balanced 2-col on tablet/desktop, stacked on phone) */}
      <div className="grid grid-cols-1 sm:grid-cols-2 gap-4">
        <TodayStudyGoalCard
          todayDate={todayDate}
          userId={userId}
          loggedSeconds={loggedSecondsToday}
          activeRunningSeconds={activeFocusSeconds}
          isFocusRunning={isFocusRunning}
          targetHours={studyTargetHours}
          onTargetChanged={(next) => {
            setStudyTargetHours(next);
            onDataChanged?.();
          }}
        />
        <TodayExamCountdownCard
          todayDate={todayDate}
          plans={syllabusPlans}
          mockTests={mockTests}
          dailyGoalHours={studyTargetHours}
          onPlanUpdated={handleExecutionDataChanged}
          onOpenSyllabus={onOpenSyllabus}
        />
      </div>

      {/* Main Responsive Workspace: Single-column mobile, balanced 12-col desktop */}
      <div className="grid grid-cols-1 lg:grid-cols-12 gap-5 lg:gap-6 items-start">
        <div className="lg:col-span-7 xl:col-span-8 space-y-5 min-w-0">
          {/* Unified Quick-Capture Bar (Task / Note) */}
          <TodayQuickCaptureBar
            todayDate={todayDate}
            userId={userId}
            userCategories={userCategories}
            onTaskCreated={handleExecutionDataChanged}
          />

      {/* ===================================================================== */}
      {/* 2. Progress & Focus Bar                                               */}
      {/* ===================================================================== */}
      <div className="bg-white dark:bg-stone-900 border border-stone-200/80 dark:border-stone-800 rounded-2xl p-4 sm:p-5 shadow-2xs">
        <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-3 mb-3">
          <div className="flex items-center gap-3">
            <div className="w-11 h-11 rounded-xl bg-emerald-50 dark:bg-emerald-950/50 border border-emerald-200 dark:border-emerald-800 text-emerald-700 dark:text-emerald-400 font-bold font-mono text-sm flex items-center justify-center shrink-0 tabular-nums">
              {completionPercent}%
            </div>
            <div>
              <div className="text-sm font-bold text-stone-900 dark:text-stone-100 flex items-center gap-2 tabular-nums">
                <span>{completedCount} of {totalItems} Completed</span>
                {totalItems > 0 && completedCount === totalItems && (
                  <span className="text-xs font-semibold text-emerald-700 dark:text-emerald-400">
                    · All Done
                  </span>
                )}
              </div>
              <p className="text-xs text-stone-500 dark:text-stone-400 tabular-nums">
                {displayedFocusMinutes > 0
                  ? `${displayedFocusMinutes} minutes logged in Zen Focus today`
                  : 'Zero clutter · Laser focus on today’s priorities'}
              </p>
            </div>
          </div>

          <div className="flex items-center gap-2 w-full sm:w-auto">
            <button
              type="button"
              id="today-add-task-btn"
              onClick={onAddTask}
              className="flex-1 sm:flex-none min-h-[42px] sm:min-h-[36px] inline-flex items-center justify-center gap-1.5 px-3.5 py-2 rounded-xl text-xs font-semibold bg-emerald-50 hover:bg-emerald-100 dark:bg-emerald-950/40 dark:hover:bg-emerald-900/50 text-emerald-700 dark:text-emerald-300 border border-emerald-200/80 dark:border-emerald-800/70 transition-all duration-150 ease-out active:scale-95 cursor-pointer whitespace-nowrap"
            >
              <Plus className="w-3.5 h-3.5" />
              <span>Add Task</span>
            </button>

            {onOpenFocusModal && (
              <button
                type="button"
                id="today-zen-focus-btn"
                onClick={onOpenFocusModal}
                className="flex-1 sm:flex-none min-h-[42px] sm:min-h-[36px] inline-flex items-center justify-center gap-1.5 px-3.5 py-2 rounded-xl text-xs font-bold bg-stone-900 dark:bg-stone-100 hover:bg-stone-800 dark:hover:bg-white text-white dark:text-stone-950 shadow-xs transition-all duration-150 ease-out active:scale-95 cursor-pointer whitespace-nowrap"
              >
                <Play className="w-3 h-3 fill-current" />
                <span>Focus</span>
              </button>
            )}
          </div>
        </div>

        {/* Progress Bar */}
        <div className="w-full bg-stone-100 dark:bg-stone-800 h-2.5 rounded-full overflow-hidden">
          <div
            className="h-full bg-emerald-500 dark:bg-emerald-400 transition-all duration-300 rounded-full"
            style={{ width: `${completionPercent}%` }}
          />
        </div>
      </div>

      {/* ===================================================================== */}
      {/* 3. Top 3 Priorities for Today (Non-Negotiables)                       */}
      {/* ===================================================================== */}
      {priorityItems.length > 0 && (
        <div className="bg-amber-50/50 dark:bg-amber-950/20 border border-amber-200/80 dark:border-amber-900/40 rounded-2xl p-4 sm:p-5 shadow-2xs">
          <div className="flex items-center justify-between mb-3">
            <div className="flex items-center gap-2">
              <Star className="w-4 h-4 text-amber-500 fill-amber-500" aria-hidden="true" />
              <h2 className="text-xs font-bold uppercase tracking-wider text-amber-950 dark:text-amber-200">
                Today&apos;s Top 3 Non-Negotiable Priorities
              </h2>
            </div>
            {onAutoPickTop3 && priorityItems.length < 3 && (
              <button
                type="button"
                onClick={onAutoPickTop3}
                className="text-[11px] font-semibold text-amber-800 dark:text-amber-300 hover:underline cursor-pointer flex items-center gap-1"
              >
                <Sparkles className="w-3 h-3" />
                Auto-fill Top 3
              </button>
            )}
          </div>

          <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-3 gap-3">
            {priorityItems.map((item, idx) => {
              const catDetails = CATEGORY_DETAILS[item.category] || CATEGORY_DETAILS.Other;
              const displayStudyTime = getItemDisplayStudyTime(item);
              return (
                <div
                  key={`top3-${item.id}`}
                  className={`p-3 rounded-xl border bg-white dark:bg-stone-900 shadow-2xs transition-all ${
                    item.completed
                      ? 'border-emerald-300 dark:border-emerald-800/80 opacity-80'
                      : 'border-amber-200 dark:border-amber-800'
                  }`}
                >
                  <div className="flex items-start justify-between gap-2 mb-1.5">
                    <span className="text-[10px] font-bold font-mono px-1.5 py-0.5 rounded bg-amber-100 dark:bg-amber-950 text-amber-800 dark:text-amber-300">
                      #{idx + 1}
                    </span>
                    <span className={`text-[10px] px-1.5 py-0.5 rounded-full font-medium border ${catDetails.bg} ${catDetails.text} ${catDetails.border} ${catDetails.darkBadge}`}>
                      {catDetails.icon} {item.category}
                    </span>
                  </div>

                  <p
                    className={`text-xs font-bold text-stone-900 dark:text-stone-100 truncate ${
                      item.completed ? 'line-through text-stone-400 dark:text-stone-500' : ''
                    }`}
                    title={item.title}
                  >
                    {item.title}
                  </p>

                  {displayStudyTime && (
                    <div className="mt-1.5">
                      <span
                        data-testid={`top3-study-time-${item.id}`}
                        className="inline-flex items-center gap-1 text-[10px] font-semibold text-indigo-700 dark:text-indigo-300 bg-indigo-50/90 dark:bg-indigo-950/50 border border-indigo-200/80 dark:border-indigo-800/70 px-1.5 py-0.5 rounded-md tabular-nums"
                      >
                        <Clock className="w-2.5 h-2.5 text-indigo-500 dark:text-indigo-400" />
                        <span>
                          {displayStudyTime.label}: <strong>{displayStudyTime.formatted}</strong>
                        </span>
                      </span>
                    </div>
                  )}

                  <div className="mt-2.5 pt-2 border-t border-stone-100 dark:border-stone-800 flex items-center justify-between text-xs">
                    <button
                      type="button"
                      onClick={() => onToggleTask(item.id, Boolean(item.isHabit), item.habitId)}
                      className={`inline-flex items-center gap-1 text-[11px] font-semibold cursor-pointer ${
                        item.completed
                          ? 'text-emerald-600 dark:text-emerald-400'
                          : 'text-stone-600 dark:text-stone-400 hover:text-stone-900 dark:hover:text-white'
                      }`}
                    >
                      {item.completed ? (
                        <>
                          <CheckCircle2 className="w-3.5 h-3.5" />
                          <span>Done</span>
                        </>
                      ) : (
                        <>
                          <Circle className="w-3.5 h-3.5" />
                          <span>Mark Done</span>
                        </>
                      )}
                    </button>

                    {onStartFocus && !item.completed && (
                      <button
                        type="button"
                        onClick={() => onStartFocus(item)}
                        className="inline-flex items-center gap-1 text-[11px] font-semibold text-emerald-600 dark:text-emerald-400 hover:text-emerald-700 cursor-pointer"
                        title="Start Zen Focus on this task"
                      >
                        <Play className="w-3 h-3 fill-current" />
                        <span>Focus</span>
                      </button>
                    )}
                  </div>
                </div>
              );
            })}
          </div>
        </div>
      )}

      {/* ===================================================================== */}
      {/* 4. Filter, Search & Sort Toolbar                                      */}
      {/* ===================================================================== */}
      <div className="space-y-2.5 pt-1">
        <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-2.5">
          <div className="flex items-center gap-1 p-1 bg-stone-100 dark:bg-stone-800/80 rounded-xl text-xs font-semibold overflow-x-auto scrollbar-none whitespace-nowrap w-full sm:w-auto tabular-nums">
            <button
              type="button"
              onClick={() => setStatusFilter('all')}
              className={`min-h-[36px] sm:min-h-0 px-3 py-1.5 rounded-lg transition-colors cursor-pointer whitespace-nowrap shrink-0 ${
                statusFilter === 'all'
                  ? 'bg-white dark:bg-stone-900 text-stone-900 dark:text-white shadow-xs font-bold'
                  : 'text-stone-600 dark:text-stone-400 hover:text-stone-900 dark:hover:text-white'
              }`}
            >
              All ({totalItems})
            </button>
            <button
              type="button"
              onClick={() => setStatusFilter('pending')}
              className={`min-h-[36px] sm:min-h-0 px-3 py-1.5 rounded-lg transition-colors cursor-pointer whitespace-nowrap shrink-0 ${
                statusFilter === 'pending'
                  ? 'bg-white dark:bg-stone-900 text-stone-900 dark:text-white shadow-xs font-bold'
                  : 'text-stone-600 dark:text-stone-400 hover:text-stone-900 dark:hover:text-white'
              }`}
            >
              Pending ({pendingCount})
            </button>
            <button
              type="button"
              onClick={() => setStatusFilter('completed')}
              className={`min-h-[36px] sm:min-h-0 px-3 py-1.5 rounded-lg transition-colors cursor-pointer whitespace-nowrap shrink-0 ${
                statusFilter === 'completed'
                  ? 'bg-white dark:bg-stone-900 text-stone-900 dark:text-white shadow-xs font-bold'
                  : 'text-stone-600 dark:text-stone-400 hover:text-stone-900 dark:hover:text-white'
              }`}
            >
              Done ({completedCount})
            </button>
            {priorityItems.length > 0 && (
              <button
                type="button"
                onClick={() => setStatusFilter('top3')}
                className={`min-h-[36px] sm:min-h-0 px-3 py-1.5 rounded-lg transition-colors cursor-pointer whitespace-nowrap shrink-0 ${
                  statusFilter === 'top3'
                    ? 'bg-white dark:bg-stone-900 text-amber-600 dark:text-amber-400 shadow-xs font-bold'
                    : 'text-stone-600 dark:text-stone-400 hover:text-stone-900 dark:hover:text-white'
                }`}
              >
                Top 3 ({priorityItems.length})
              </button>
            )}
          </div>

          {/* Category & Sort Controls */}
          <div className="flex items-center gap-2 w-full sm:w-auto">
            <div className="flex items-center gap-1.5 flex-1 sm:flex-none">
              <Filter className="w-3.5 h-3.5 text-stone-400 shrink-0" aria-hidden="true" />
              <select
                aria-label="Filter by category"
                value={categoryFilter}
                onChange={(e) => setCategoryFilter(e.target.value as any)}
                className="w-full sm:w-auto min-h-[38px] sm:min-h-0 text-xs bg-white dark:bg-stone-900 border border-stone-200 dark:border-stone-800 rounded-xl px-3 py-1.5 text-stone-700 dark:text-stone-300 focus:outline-none focus:ring-1 focus:ring-emerald-500 cursor-pointer shadow-2xs"
              >
                <option value="all">All Categories</option>
                {userCategories.map((c) => (
                  <option key={c.id} value={c.name}>
                    {c.icon} {c.name}
                  </option>
                ))}
              </select>
            </div>

            <div className="flex items-center gap-1.5 flex-1 sm:flex-none">
              <ArrowUpDown className="w-3.5 h-3.5 text-stone-400 shrink-0" aria-hidden="true" />
              <select
                aria-label="Sort tasks"
                value={sortBy}
                onChange={(e) => setSortBy(e.target.value as any)}
                className="w-full sm:w-auto min-h-[38px] sm:min-h-0 text-xs bg-white dark:bg-stone-900 border border-stone-200 dark:border-stone-800 rounded-xl px-3 py-1.5 text-stone-700 dark:text-stone-300 focus:outline-none focus:ring-1 focus:ring-emerald-500 cursor-pointer shadow-2xs"
              >
                <option value="default">Sort: Default</option>
                <option value="priority">Priority First</option>
                <option value="dueTime">Due Time</option>
                <option value="pendingFirst">Pending First</option>
              </select>
            </div>
          </div>
        </div>

        {/* Live Search Input */}
        {totalItems > 0 && (
          <div className="relative">
            <Search
              className="w-3.5 h-3.5 text-stone-400 dark:text-stone-500 absolute left-3.5 top-1/2 -translate-y-1/2 pointer-events-none"
              aria-hidden="true"
            />
            <input
              id="today-tasks-search-input"
              type="text"
              value={searchQuery}
              onChange={(e) => setSearchQuery(e.target.value)}
              placeholder="Search today's tasks, habits, or study topics..."
              aria-label="Search today's tasks"
              className="w-full pl-9 pr-9 py-2 text-xs bg-white dark:bg-stone-900 border border-stone-200 dark:border-stone-800 rounded-xl text-stone-800 dark:text-stone-100 placeholder:text-stone-400 dark:placeholder:text-stone-500 focus:outline-none focus:ring-2 focus:ring-emerald-500/40 focus:border-emerald-500 transition-colors shadow-2xs"
            />
            {searchQuery && (
              <button
                type="button"
                onClick={() => setSearchQuery('')}
                aria-label="Clear search"
                className="absolute right-2.5 top-1/2 -translate-y-1/2 p-1 text-stone-400 hover:text-stone-700 dark:hover:text-stone-200 rounded-md cursor-pointer"
              >
                <X className="w-3.5 h-3.5" />
              </button>
            )}
          </div>
        )}
      </div>

      {/* ===================================================================== */}
      {/* 5. Clean Tasks & Habits List                                          */}
      {/* ===================================================================== */}
      <div className="space-y-3">
        {filteredItems.length === 0 ? (
          <div className="bg-white dark:bg-stone-900 border border-stone-200/80 dark:border-stone-800 rounded-2xl p-8 text-center shadow-2xs">
            <div className="w-12 h-12 rounded-2xl bg-stone-100 dark:bg-stone-800 text-stone-400 flex items-center justify-center mx-auto mb-3">
              <CheckCircle2 className="w-6 h-6" aria-hidden="true" />
            </div>
            <h3 className="text-sm font-bold text-stone-900 dark:text-stone-100">
              {searchQuery.trim()
                ? `No tasks matching "${searchQuery.trim()}"`
                : statusFilter === 'completed'
                ? 'No completed tasks yet for today.'
                : statusFilter === 'pending'
                ? 'No pending tasks left for today.'
                : 'No tasks scheduled for today.'}
            </h3>
            <p className="text-xs text-stone-500 dark:text-stone-400 mt-1 max-w-sm mx-auto">
              {searchQuery.trim() || categoryFilter !== 'all'
                ? 'Try clearing your search or switching back to All Categories.'
                : statusFilter === 'completed'
                ? 'Check off tasks above to record completions and preserve your streak.'
                : 'Plan your day by adding a new focused task or review habits.'}
            </p>
            <div className="mt-4 flex items-center justify-center gap-2 flex-wrap">
              {hasActiveSearchOrFilter && totalItems > 0 && (
                <button
                  type="button"
                  onClick={() => {
                    setSearchQuery('');
                    setCategoryFilter('all');
                    setStatusFilter('all');
                  }}
                  className="inline-flex items-center gap-1.5 px-4 py-2 rounded-xl text-xs font-semibold bg-stone-100 hover:bg-stone-200 dark:bg-stone-800 dark:hover:bg-stone-700 text-stone-700 dark:text-stone-200 cursor-pointer transition-all duration-150 ease-out active:scale-95"
                >
                  <span>Clear Filters</span>
                </button>
              )}
              <button
                type="button"
                onClick={onAddTask}
                className="inline-flex items-center gap-1.5 px-4 py-2 rounded-xl text-xs font-bold bg-emerald-600 hover:bg-emerald-700 text-white shadow-xs cursor-pointer transition-all duration-150 ease-out active:scale-95"
              >
                <Plus className="w-3.5 h-3.5" />
                <span>Add a Task for Today</span>
              </button>
            </div>
          </div>
        ) : (
          filteredItems.map((item) => {
            const catDetails = CATEGORY_DETAILS[item.category] || CATEGORY_DETAILS.Other;
            const displayStudyTime = getItemDisplayStudyTime(item);
            return (
              <div
                key={item.id}
                className={`group flex flex-col sm:flex-row sm:items-center justify-between gap-3.5 p-4 rounded-2xl border bg-white dark:bg-stone-900 transition-all duration-150 ease-out ${
                  item.completed
                    ? 'border-stone-200/60 dark:border-stone-800/70 opacity-75'
                    : 'border-stone-200/80 dark:border-stone-800 hover:border-stone-300 dark:hover:border-stone-700 shadow-2xs'
                }`}
              >
                {/* Left: Checkbox (40px mobile tap area) + Content */}
                <div className="flex items-start gap-2.5 sm:gap-3 min-w-0 flex-1">
                  <button
                    type="button"
                    onClick={() => onToggleTask(item.id, Boolean(item.isHabit), item.habitId)}
                    className="min-w-[40px] min-h-[40px] sm:min-w-0 sm:min-h-0 -m-2 sm:m-0 flex items-center justify-center shrink-0 cursor-pointer"
                    aria-label={item.completed ? 'Mark uncompleted' : 'Mark completed'}
                  >
                    <span
                      className={`w-5 h-5 rounded-lg border flex items-center justify-center transition-colors ${
                        item.completed
                          ? 'bg-emerald-600 border-emerald-600 text-white shadow-2xs'
                          : 'border-stone-300 dark:border-stone-600 hover:border-emerald-500 text-transparent'
                      }`}
                    >
                      <Check className="w-3.5 h-3.5 stroke-[3]" />
                    </span>
                  </button>

                  <div className="min-w-0 flex-1">
                    <div className="flex flex-wrap items-center gap-1.5 mb-1">
                      {/* Priority Star */}
                      {onTogglePriority && (
                        <button
                          type="button"
                          onClick={() => onTogglePriority(item.id)}
                          className={`p-1 -m-1 cursor-pointer transition-colors ${
                            item.isTopPriority
                              ? 'text-amber-500 fill-amber-500'
                              : 'text-stone-300 dark:text-stone-600 hover:text-amber-400'
                          }`}
                          title={item.isTopPriority ? 'Remove from Top 3' : 'Mark as Top 3 Priority'}
                        >
                          <Star className={`w-3.5 h-3.5 ${item.isTopPriority ? 'fill-current' : ''}`} />
                        </button>
                      )}

                      {/* Category Badge */}
                      <span className={`inline-flex items-center gap-1 text-[10px] font-semibold px-2 py-0.5 rounded-full border ${catDetails.bg} ${catDetails.text} ${catDetails.border} ${catDetails.darkBadge}`}>
                        <span>{catDetails.icon}</span>
                        <span>{item.category}</span>
                      </span>

                      {/* Habit / Revision / Syllabus / Overdue Indicators */}
                      {item.isHabit ? (
                        <span className="inline-flex items-center gap-0.5 text-[10px] font-medium text-emerald-700 dark:text-emerald-400 bg-emerald-50 dark:bg-emerald-950/60 px-1.5 py-0.5 rounded">
                          <Repeat className="w-2.5 h-2.5" />
                          Habit
                        </span>
                      ) : item.isRevisionTask ? (
                        <span className="inline-flex items-center gap-0.5 text-[10px] font-semibold text-purple-700 dark:text-purple-300 bg-purple-50 dark:bg-purple-950/60 px-1.5 py-0.5 rounded">
                          Revision
                        </span>
                      ) : item.syllabusTopicId ? (
                        <span className="inline-flex items-center gap-0.5 text-[10px] font-semibold text-sky-700 dark:text-sky-300 bg-sky-50 dark:bg-sky-950/60 px-1.5 py-0.5 rounded">
                          Syllabus
                        </span>
                      ) : null}

                      {item.isOverdue && !item.completed && (
                        <span className="inline-flex items-center gap-0.5 text-[10px] font-semibold text-amber-700 dark:text-amber-300 bg-amber-50 dark:bg-amber-950/60 px-1.5 py-0.5 rounded">
                          Overdue{item.dueDate ? ` · ${item.dueDate}` : ''}
                        </span>
                      )}

                      {/* Time / Duration Badges */}
                      {item.dueTime && (
                        <span className="inline-flex items-center gap-1 text-[10px] font-mono tabular-nums text-stone-500 dark:text-stone-400 bg-stone-100 dark:bg-stone-800 px-1.5 py-0.5 rounded">
                          <Clock className="w-2.5 h-2.5" aria-hidden="true" />
                          {formatTime12Hour(item.dueTime)}
                        </span>
                      )}

                      {item.duration && (
                        <span className="text-[10px] font-mono tabular-nums text-stone-400 dark:text-stone-500 font-medium">
                          {item.duration}
                        </span>
                      )}
                    </div>

                    {/* Task Title */}
                    <h3
                      className={`text-sm font-semibold text-stone-900 dark:text-stone-100 transition-colors break-words ${
                        item.completed ? 'line-through text-stone-400 dark:text-stone-500' : ''
                      }`}
                    >
                      {item.title}
                    </h3>

                    {/* Optional Description / Study Topic */}
                    {item.description && (
                      <p className="text-xs text-stone-500 dark:text-stone-400 mt-0.5 line-clamp-2 sm:line-clamp-1">
                        {item.description}
                      </p>
                    )}

                    {item.isStudySession && item.studyTopic && (
                      <p className="inline-flex items-center gap-1 text-[11px] text-indigo-600 dark:text-indigo-400 mt-1 font-medium">
                        <BookOpen className="w-3 h-3 shrink-0" aria-hidden="true" />
                        <span>{item.studySubject ? `${item.studySubject} · ` : ''}{item.studyTopic}</span>
                      </p>
                    )}

                    {/* Accumulated Focus / Study Time (preserved for completed and uncompleted items) */}
                    {displayStudyTime && (
                      <div className="mt-1.5 flex flex-wrap items-center gap-1.5">
                        <span
                          data-testid={`card-study-time-${item.id}`}
                          className="inline-flex items-center gap-1 text-[11px] font-semibold text-indigo-700 dark:text-indigo-300 bg-indigo-50/90 dark:bg-indigo-950/50 border border-indigo-200/80 dark:border-indigo-800/70 px-2 py-0.5 rounded-md tabular-nums"
                        >
                          <Clock className="w-3 h-3 text-indigo-500 dark:text-indigo-400" />
                          <span>
                            {displayStudyTime.label}: <strong>{displayStudyTime.formatted}</strong>
                          </span>
                        </span>
                      </div>
                    )}
                  </div>
                </div>

                {/* Right / Mobile Bottom Action Bar */}
                {((onStartFocus && !item.completed) || !item.isHabit) && (
                  <div className="flex items-center justify-end gap-1.5 pt-2.5 sm:pt-0 border-t sm:border-0 border-stone-100 dark:border-stone-800 shrink-0">
                    {onStartFocus && !item.completed && (
                      <button
                        type="button"
                        onClick={() => onStartFocus(item)}
                        className="min-h-[36px] sm:min-h-[30px] px-3 py-1.5 sm:px-2.5 sm:py-1 rounded-xl text-xs font-semibold bg-emerald-50 hover:bg-emerald-100 dark:bg-emerald-950/40 dark:hover:bg-emerald-900/50 text-emerald-700 dark:text-emerald-300 border border-emerald-200/70 dark:border-emerald-800/70 flex items-center gap-1.5 transition-all duration-150 ease-out active:scale-95 cursor-pointer"
                        title="Launch Zen Focus for this task"
                      >
                        <Play className="w-3 h-3 fill-current" aria-hidden="true" />
                        <span>Focus</span>
                      </button>
                    )}

                    {!item.isHabit && (
                      <>
                        <button
                          type="button"
                          onClick={() => onEditTask(item.id, todayDate)}
                          className="min-h-[36px] min-w-[36px] sm:min-h-[30px] sm:min-w-[30px] px-2.5 sm:p-1.5 rounded-xl sm:rounded-lg text-xs text-stone-500 hover:text-stone-800 dark:text-stone-400 dark:hover:text-stone-100 bg-stone-50 sm:bg-transparent hover:bg-stone-100 dark:bg-stone-800/60 sm:dark:bg-transparent dark:hover:bg-stone-800 inline-flex items-center justify-center gap-1 transition-all duration-150 ease-out active:scale-95 cursor-pointer"
                          title="Edit task"
                          aria-label="Edit task"
                        >
                          <Edit2 className="w-3.5 h-3.5" aria-hidden="true" />
                          <span className="sm:hidden text-[11px] font-medium">Edit</span>
                        </button>

                        <button
                          type="button"
                          onClick={() => onDeleteTask(item.id, todayDate)}
                          className="min-h-[36px] min-w-[36px] sm:min-h-[30px] sm:min-w-[30px] px-2.5 sm:p-1.5 rounded-xl sm:rounded-lg text-xs text-stone-500 hover:text-rose-600 dark:text-stone-400 dark:hover:text-rose-400 bg-stone-50 sm:bg-transparent hover:bg-rose-50 dark:bg-stone-800/60 sm:dark:bg-transparent dark:hover:bg-rose-950/30 inline-flex items-center justify-center gap-1 transition-all duration-150 ease-out active:scale-95 cursor-pointer"
                          title="Delete task"
                          aria-label="Delete task"
                        >
                          <Trash2 className="w-3.5 h-3.5" aria-hidden="true" />
                          <span className="sm:hidden text-[11px] font-medium">Delete</span>
                        </button>
                      </>
                    )}
                  </div>
                )}
              </div>
            );
          })
        )}
      </div>

      {/* Clean Celebration Card when all tasks are complete */}
      {totalItems > 0 && completedCount === totalItems && (
        <div className="bg-emerald-50/70 dark:bg-emerald-950/30 border border-emerald-200 dark:border-emerald-800/70 rounded-2xl p-5 text-center">
          <Award className="w-8 h-8 text-emerald-600 dark:text-emerald-400 mx-auto mb-2" aria-hidden="true" />
          <h4 className="text-sm font-bold text-stone-900 dark:text-stone-100">
            All Tasks Complete for Today
          </h4>
          <p className="text-xs text-stone-600 dark:text-stone-400 mt-1 max-w-md mx-auto">
            You&apos;ve completed every task and habit on your schedule today. Your streak is protected and your productivity score is maximized.
          </p>
        </div>
      )}
        </div>

        {/* Right Execution Column: Action-First Study Queue, Weak Areas & Focus Log */}
        <div className="lg:col-span-5 xl:col-span-4 space-y-5 min-w-0 lg:self-start">
          <TodayStudyQueueCard
            todayDate={todayDate}
            userId={userId}
            revisionSchedules={revisionSchedules}
            syllabusPlans={syllabusPlans}
            mockTests={mockTests}
            todayItems={safeItems}
            userCategories={userCategories}
            onStartFocus={onStartFocus}
            onOpenRevisions={onOpenRevisions}
            onOpenSyllabus={onOpenSyllabus}
            onOpenMockTests={onOpenMockTests}
            onQueueUpdated={handleExecutionDataChanged}
          />
          <TodayWeakAreasCard
            todayDate={todayDate}
            userId={userId}
            mockTests={mockTests}
            syllabusPlans={syllabusPlans}
            todayItems={safeItems}
            userCategories={userCategories}
            onOpenMockTests={onOpenMockTests}
            onStartFocus={onStartFocus}
            onPracticeTaskAdded={handleExecutionDataChanged}
          />
          <TodayFocusSessionsPanel
            todayDate={todayDate}
            sessions={todaySessions}
            todayItems={safeItems}
            userCategories={userCategories}
            onSessionsChanged={handleExecutionDataChanged}
          />
        </div>
      </div>
    </div>
  );
});

TodayTasksPage.displayName = 'TodayTasksPage';
