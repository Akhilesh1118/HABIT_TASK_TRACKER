import React, { useState, useMemo, useEffect, useCallback, useRef } from 'react';
import {
  Check,
  Plus,
  Edit2,
  Clock,
  Filter,
  Sparkles,
  Repeat,
  CheckCircle2,
  Star,
  AlertCircle,
  Play,
  Target,
  History,
  Trophy,
  Search,
  X,
  EyeOff,
  Eye,
} from 'lucide-react';
import { DailySummaryItem, Task, TaskCategory, StreakStatusInfo } from '../types';
import { CATEGORY_DETAILS, formatFriendlyDate } from '../utils/calendarUtils';
import { storageService } from '../services/storageService';
import { deduplicateCategories } from '../../shared/categoryUtils';
import {
  formatTime12Hour,
  getCurrentIST,
  evaluateTaskScheduleStatus,
} from '../utils/timeUtils';
import { QuoteCard } from './QuoteCard';
import { MorningCarryForwardBanner } from './MorningCarryForwardBanner';
import { triggerConfetti, playCelebrationFanfare } from '../utils/celebration';
import { getItemDisplayStudyTime } from '../utils/focusSessionAggregation';
import { DailyTaskRow } from './DailyTaskRow';
import {
  TaskStatusFilter,
  TaskSortMode,
  parseDurationToMinutes,
  filterAndSortDayItems,
} from './dailyTaskHelpers';

interface DailyTaskPanelProps {
  selectedDate: string;
  todayDate: string;
  items: DailySummaryItem[];
  userName?: string;
  revisionsDueTodayCount?: number;
  streakStatus?: StreakStatusInfo;
  focusMinutesToday?: number;
  focusMinutesSelectedDate?: number;
  onOpenStreakModal?: () => void;
  onOpenRevisionModal?: () => void;
  onOpenFocusModal?: () => void;
  onOpenMilestones?: () => void;
  onToggleTask: (id: string, isHabit: boolean, habitId?: string) => void;
  onTogglePriority?: (itemId: string) => { success: boolean; error?: string } | void;
  onAddTask: () => void;
  onEditTask: (id: string, targetDate?: string) => void;
  onDeleteTask: (id: string, targetDate?: string) => void;
  onStartFocus?: (item: DailySummaryItem) => void;
  onAutoPickTop3?: () => void;
  yesterdayDate?: string;
  yesterdayUnfinishedTasks?: Task[];
  onMoveYesterdayTasksToToday?: (taskIds: string[]) => void;
  onDismissCarryForward?: () => void;
}

export const DailyTaskPanel: React.FC<DailyTaskPanelProps> = React.memo(({
  selectedDate,
  todayDate,
  items,
  userName,
  focusMinutesToday = 0,
  focusMinutesSelectedDate,
  onOpenFocusModal,
  onOpenMilestones,
  onToggleTask,
  onTogglePriority,
  onAddTask,
  onEditTask,
  onDeleteTask,
  onStartFocus,
  onAutoPickTop3,
  yesterdayDate,
  yesterdayUnfinishedTasks = [],
  onMoveYesterdayTasksToToday,
  onDismissCarryForward,
}) => {
  const [categoryFilter, setCategoryFilter] = useState<'all' | TaskCategory>('all');
  const [statusFilter, setStatusFilter] = useState<TaskStatusFilter>('all');
  const [sortBy, setSortBy] = useState<TaskSortMode>('default');
  const [hideCompleted, setHideCompleted] = useState(false);
  const [searchQuery, setSearchQuery] = useState('');
  const [priorityAlert, setPriorityAlert] = useState<string | null>(null);
  const [isAdjustTargetModalOpen, setIsAdjustTargetModalOpen] = useState(false);
  const priorityAlertTimerRef = useRef<number | null>(null);

  useEffect(() => {
    return () => {
      if (priorityAlertTimerRef.current !== null) {
        window.clearTimeout(priorityAlertTimerRef.current);
      }
    };
  }, []);

  useEffect(() => {
    if (!isAdjustTargetModalOpen) return;
    const onKeyDown = (e: KeyboardEvent) => {
      if (e.key === 'Escape') setIsAdjustTargetModalOpen(false);
    };
    window.addEventListener('keydown', onKeyDown);
    return () => window.removeEventListener('keydown', onKeyDown);
  }, [isAdjustTargetModalOpen]);

  const [userCategories, setUserCategories] = useState(() =>
    deduplicateCategories(storageService.getCategories())
  );

  useEffect(() => {
    const handleCategoriesUpdated = (e?: any) => {
      const updated = deduplicateCategories(e?.detail || storageService.getCategories());
      setUserCategories(updated);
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

  const categoriesList = useMemo(() => {
    return [
      { key: 'all' as const, label: 'All' },
      ...userCategories.map((c) => ({ key: c.name, label: c.name, icon: c.icon || '' })),
    ];
  }, [userCategories]);

  const getSavedTargetHours = useCallback((dateKey: string) => {
    return storageService.getDailyStudyTargetHours(dateKey);
  }, []);

  const [targetHours, setTargetHours] = useState<number>(() => getSavedTargetHours(selectedDate));

  useEffect(() => {
    setTargetHours(getSavedTargetHours(selectedDate));
  }, [selectedDate, getSavedTargetHours]);

  useEffect(() => {
    const handleStudyTargetSync = () => {
      setTargetHours(storageService.getDailyStudyTargetHours(selectedDate));
    };
    window.addEventListener('habits:study_target_updated', handleStudyTargetSync);
    return () => window.removeEventListener('habits:study_target_updated', handleStudyTargetSync);
  }, [selectedDate]);

  const handleSetTargetHours = (hours: number) => {
    const sanitized = storageService.setDailyStudyTargetHours(hours, selectedDate);
    setTargetHours(sanitized);
  };

  const safeItems = useMemo(() => {
    if (!items || !Array.isArray(items)) return [];
    return items.filter((item): item is DailySummaryItem => Boolean(item && item.id));
  }, [items]);

  const totalItems = safeItems.length;
  const completedItems = safeItems.filter((i) => i.completed).length;
  const percentage = totalItems > 0 ? Math.round((completedItems / totalItems) * 100) : 0;
  const isToday = selectedDate === todayDate;
  const isFuture = selectedDate > todayDate;
  const isPast = selectedDate < todayDate;

  const currentIST = getCurrentIST();

  const checkIsOverdue = useCallback(
    (item: DailySummaryItem): boolean => {
      if (item.completed) return false;
      return evaluateTaskScheduleStatus({
        completed: item.completed,
        dueDate: item.dueDate || selectedDate,
        dueTime: item.dueTime,
        currentTimeIST: currentIST.timeStr,
        currentDateIST: currentIST.dateStr,
      }).isOverdue;
    },
    [selectedDate, currentIST.timeStr, currentIST.dateStr]
  );

  const statusCounts = useMemo(() => {
    let overdue = 0;
    let pending = 0;
    let done = 0;
    for (const item of safeItems) {
      if (item.completed) done += 1;
      else if (checkIsOverdue(item)) overdue += 1;
      else pending += 1;
    }
    return { all: safeItems.length, pending, overdue, completed: done };
  }, [safeItems, checkIsOverdue]);

  const priorityItems = useMemo(() => {
    return safeItems
      .filter((item) => Boolean(item.isTopPriority))
      .sort((a, b) => (a.priorityRank || 99) - (b.priorityRank || 99))
      .slice(0, 3);
  }, [safeItems]);

  const priorityItemIdSet = useMemo(() => new Set(priorityItems.map((p) => p.id)), [priorityItems]);

  const otherItems = useMemo(
    () => safeItems.filter((item) => !priorityItemIdSet.has(item.id)),
    [safeItems, priorityItemIdSet]
  );

  const filteredPriorityItems = useMemo(
    () =>
      filterAndSortDayItems(priorityItems, {
        category: categoryFilter,
        query: searchQuery,
        statusFilter,
        hideCompleted,
        sortBy,
        isOverdueFn: checkIsOverdue,
      }),
    [priorityItems, categoryFilter, searchQuery, statusFilter, hideCompleted, sortBy, checkIsOverdue]
  );

  const filteredOtherItems = useMemo(
    () =>
      filterAndSortDayItems(otherItems, {
        category: categoryFilter,
        query: searchQuery,
        statusFilter,
        hideCompleted,
        sortBy,
        isOverdueFn: checkIsOverdue,
      }),
    [otherItems, categoryFilter, searchQuery, statusFilter, hideCompleted, sortBy, checkIsOverdue]
  );

  const tasksScheduledMinutes = useMemo(
    () => safeItems.reduce((acc, it) => acc + parseDurationToMinutes(it), 0),
    [safeItems]
  );
  const scheduledHours = Math.floor(tasksScheduledMinutes / 60);
  const scheduledMins = tasksScheduledMinutes % 60;

  const targetMinutes = targetHours * 60;
  const plannedHours = Math.floor(targetMinutes / 60);
  const plannedMins = targetMinutes % 60;

  const actualStudiedMinutes =
    focusMinutesSelectedDate !== undefined ? focusMinutesSelectedDate : focusMinutesToday;
  const actualHours = Math.floor(actualStudiedMinutes / 60);
  const actualMins = actualStudiedMinutes % 60;

  const remainingMinutes = Math.max(0, targetMinutes - actualStudiedMinutes);
  const remainingHours = Math.floor(remainingMinutes / 60);
  const remainingMins = remainingMinutes % 60;
  const isTargetAchieved = targetMinutes > 0 && actualStudiedMinutes >= targetMinutes;
  const studyTargetPct =
    targetMinutes > 0 ? Math.min(100, Math.round((actualStudiedMinutes / targetMinutes) * 100)) : 0;

  const pomodorosNeeded = Math.ceil(remainingMinutes / 25);
  const deepBlocksNeeded = Math.ceil(remainingMinutes / 50);

  const suggestedTask = useMemo(() => {
    const uncompletedPriority = priorityItems.find((t) => !t.completed);
    if (uncompletedPriority) return uncompletedPriority;
    const uncompletedStudy = safeItems.find(
      (t) => !t.completed && (t.isStudySession || t.category === 'SSC CGL' || t.category === 'Technical')
    );
    if (uncompletedStudy) return uncompletedStudy;
    return safeItems.find((t) => !t.completed);
  }, [priorityItems, safeItems]);

  const handleStarClick = useCallback(
    (itemId: string, isCurrentlyPriority: boolean) => {
      const showTemporaryAlert = (msg: string) => {
        setPriorityAlert(msg);
        if (priorityAlertTimerRef.current !== null) {
          window.clearTimeout(priorityAlertTimerRef.current);
        }
        priorityAlertTimerRef.current = window.setTimeout(() => {
          setPriorityAlert(null);
          priorityAlertTimerRef.current = null;
        }, 4000);
      };

      if (!isCurrentlyPriority && priorityItems.length >= 3) {
        showTemporaryAlert('Maximum 3 Top Priorities reached. Unstar an existing priority first to replace it.');
        return;
      }
      setPriorityAlert(null);
      if (onTogglePriority) {
        const res = onTogglePriority(itemId);
        if (res && !res.success && res.error) {
          showTemporaryAlert(res.error);
        }
      }
    },
    [priorityItems.length, onTogglePriority]
  );

  const statusTabs: Array<{ key: TaskStatusFilter; label: string; count: number }> = [
    { key: 'all', label: 'All', count: statusCounts.all },
    { key: 'pending', label: 'Pending', count: statusCounts.pending },
    { key: 'overdue', label: 'Overdue', count: statusCounts.overdue },
    { key: 'completed', label: 'Done', count: statusCounts.completed },
  ];

  const hasActiveFilters =
    categoryFilter !== 'all' || statusFilter !== 'all' || searchQuery.trim().length > 0 || hideCompleted;

  return (
    <div className="bg-white dark:bg-stone-900 rounded-2xl border border-stone-200/80 dark:border-stone-800 shadow-xs p-4 sm:p-5 flex flex-col h-full transition-colors">
      {/* Daily Quote */}
      <QuoteCard selectedDate={selectedDate} userName={userName} className="mb-3.5" />

      {/* Morning Carry-Forward Banner (Today only) */}
      {isToday &&
        yesterdayDate &&
        yesterdayUnfinishedTasks.length > 0 &&
        onMoveYesterdayTasksToToday &&
        onDismissCarryForward && (
          <div className="mb-3.5">
            <MorningCarryForwardBanner
              todayDate={todayDate}
              yesterdayDate={yesterdayDate}
              unfinishedTasks={yesterdayUnfinishedTasks}
              onMoveTasksToToday={onMoveYesterdayTasksToToday}
              onDismissForToday={onDismissCarryForward}
            />
          </div>
        )}

      {/* Header Row */}
      <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-3 pb-3.5 border-b border-stone-100 dark:border-stone-800">
        <div className="min-w-0">
          <div className="flex items-center gap-2 text-xs text-stone-500 dark:text-stone-400">
            <span className="font-semibold text-emerald-700 dark:text-emerald-400">
              {isPast ? 'Archive' : isFuture ? 'Upcoming' : 'Daily Plan'}
            </span>
            {isPast && (
              <>
                <span aria-hidden="true">·</span>
                <span className="inline-flex items-center gap-1">
                  <History className="w-3 h-3" aria-hidden="true" />
                  <span>Read-only history</span>
                </span>
              </>
            )}
          </div>
          <h2 className="text-lg sm:text-xl font-bold text-stone-900 dark:text-stone-100 tracking-tight mt-0.5 truncate">
            {formatFriendlyDate(selectedDate, todayDate)}
          </h2>
        </div>

        {!isPast ? (
          <button
            id="add-task-btn"
            type="button"
            onClick={onAddTask}
            className="inline-flex items-center justify-center gap-1.5 px-4 py-2 bg-stone-900 hover:bg-stone-800 dark:bg-stone-100 dark:hover:bg-white text-white dark:text-stone-900 rounded-xl text-sm font-semibold transition-colors cursor-pointer whitespace-nowrap shrink-0 w-full sm:w-auto focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-emerald-500"
          >
            <Plus className="w-4 h-4" aria-hidden="true" />
            <span>Add Task</span>
          </button>
        ) : (
          <div className="flex items-center gap-5 text-xs tabular-nums shrink-0">
            <div>
              <span className="block text-[11px] text-stone-500 dark:text-stone-400">Actual Studied</span>
              <span className="font-mono font-bold text-base text-indigo-600 dark:text-indigo-400">
                {actualHours}h {actualMins.toString().padStart(2, '0')}m
              </span>
            </div>
            <div className="h-7 w-px bg-stone-200 dark:bg-stone-800" aria-hidden="true" />
            <div>
              <span className="block text-[11px] text-stone-500 dark:text-stone-400">Planned Study</span>
              <span className="font-mono font-bold text-base text-stone-900 dark:text-stone-100">
                {scheduledHours}h {scheduledMins.toString().padStart(2, '0')}m
              </span>
            </div>
          </div>
        )}
      </div>

      {/* Study Target Summary Strip (Today & Future) */}
      {!isPast && (
        <div
          id="today-study-target-container"
          className="py-3.5 border-b border-stone-100 dark:border-stone-800 space-y-2.5"
        >
          <div className="flex flex-wrap items-center justify-between gap-2">
            <div className="flex items-center gap-2 text-xs font-semibold text-stone-800 dark:text-stone-200">
              <Target className="w-4 h-4 text-emerald-600 dark:text-emerald-400 shrink-0" aria-hidden="true" />
              <span className="tabular-nums">Today&apos;s Study Target: {targetHours}h</span>
            </div>
            <button
              type="button"
              id="adjust-target-btn"
              onClick={() => setIsAdjustTargetModalOpen(true)}
              className="inline-flex items-center gap-1.5 px-2.5 py-1 rounded-lg bg-stone-100 hover:bg-stone-200/80 dark:bg-stone-800 dark:hover:bg-stone-700 text-stone-700 dark:text-stone-200 text-xs font-medium transition-colors cursor-pointer whitespace-nowrap focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-emerald-500"
            >
              <Edit2 className="w-3 h-3" aria-hidden="true" />
              <span>Adjust Target</span>
            </button>
          </div>

          <div className="grid grid-cols-3 gap-3 sm:gap-4 text-xs tabular-nums">
            <div className="min-w-0">
              <span className="block text-[11px] text-stone-500 dark:text-stone-400">Actual</span>
              <span className="block text-base sm:text-lg font-bold font-mono text-indigo-600 dark:text-indigo-400 tracking-tight">
                {actualHours}h {actualMins.toString().padStart(2, '0')}m
              </span>
              <span className="block text-[10px] text-stone-400 dark:text-stone-500 truncate">via Focus Mode</span>
            </div>

            <div className="min-w-0 border-l border-stone-200/70 dark:border-stone-800 pl-3 sm:pl-4">
              <span className="block text-[11px] text-stone-500 dark:text-stone-400">Planned</span>
              <span className="block text-base sm:text-lg font-bold font-mono text-stone-900 dark:text-stone-100 tracking-tight">
                {plannedHours}h {plannedMins.toString().padStart(2, '0')}m
              </span>
              <span className="block text-[10px] text-stone-400 dark:text-stone-500 truncate">
                {totalItems} {totalItems === 1 ? 'item' : 'items'} · {scheduledHours}h {scheduledMins}m
              </span>
            </div>

            <div className="min-w-0 border-l border-stone-200/70 dark:border-stone-800 pl-3 sm:pl-4">
              <span className="block text-[11px] text-stone-500 dark:text-stone-400">Remaining</span>
              <span
                className={`block text-base sm:text-lg font-bold font-mono tracking-tight ${
                  isTargetAchieved
                    ? 'text-emerald-700 dark:text-emerald-400'
                    : 'text-amber-700 dark:text-amber-400'
                }`}
              >
                {isTargetAchieved ? '0h 00m' : `${remainingHours}h ${remainingMins.toString().padStart(2, '0')}m`}
              </span>
              <span className="block text-[10px] text-stone-400 dark:text-stone-500 truncate">
                {isTargetAchieved ? 'Target reached' : `${studyTargetPct}% complete`}
              </span>
            </div>
          </div>

          <div
            className="h-1.5 w-full bg-stone-100 dark:bg-stone-800 rounded-full overflow-hidden"
            role="progressbar"
            aria-valuenow={studyTargetPct}
            aria-valuemin={0}
            aria-valuemax={100}
            aria-label="Daily study target progress"
          >
            <div
              className={`h-full rounded-full transition-all duration-300 ${
                isTargetAchieved ? 'bg-emerald-500' : 'bg-indigo-500'
              } ${studyTargetPct === 0 ? 'w-0' : ''}`}
              style={studyTargetPct > 0 ? { width: `${studyTargetPct}%` } : undefined}
            />
          </div>
        </div>
      )}

      {/* Adjust Daily Study Target Modal */}
      {isAdjustTargetModalOpen && (
        <div
          className="fixed inset-0 z-50 flex items-center justify-center p-4 bg-stone-950/65 backdrop-blur-xs"
          onClick={() => setIsAdjustTargetModalOpen(false)}
          role="dialog"
          aria-modal="true"
          aria-labelledby="adjust-study-target-title"
        >
          <div
            className="bg-white dark:bg-stone-900 rounded-2xl border border-stone-200 dark:border-stone-800 shadow-2xl max-w-md w-full p-5 sm:p-6 space-y-5 text-stone-900 dark:text-stone-100"
            onClick={(e) => e.stopPropagation()}
          >
            <div className="flex items-start justify-between gap-3 pb-3 border-b border-stone-100 dark:border-stone-800">
              <div className="flex items-center gap-2.5">
                <div className="w-9 h-9 rounded-xl bg-emerald-50 dark:bg-emerald-950/50 text-emerald-700 dark:text-emerald-400 flex items-center justify-center shrink-0">
                  <Target className="w-4.5 h-4.5" aria-hidden="true" />
                </div>
                <div>
                  <h3 id="adjust-study-target-title" className="text-base font-bold">
                    Adjust Daily Study Target
                  </h3>
                  <p className="text-xs text-stone-500 dark:text-stone-400">
                    Set your target hours for {selectedDate}
                  </p>
                </div>
              </div>
              <button
                type="button"
                onClick={() => setIsAdjustTargetModalOpen(false)}
                className="p-1.5 text-stone-400 hover:text-stone-700 dark:hover:text-stone-200 hover:bg-stone-100 dark:hover:bg-stone-800 rounded-lg transition-colors cursor-pointer"
                aria-label="Close target dialog"
              >
                <X className="w-4 h-4" aria-hidden="true" />
              </button>
            </div>

            <div className="space-y-4">
              <div className="flex items-center justify-between">
                <span className="text-xs font-medium text-stone-600 dark:text-stone-300">
                  Target Duration
                </span>
                <div className="flex items-center gap-2">
                  <button
                    type="button"
                    aria-label="Decrease target hours"
                    onClick={() => handleSetTargetHours(targetHours - 1)}
                    disabled={targetHours <= 1}
                    className="w-9 h-9 rounded-xl bg-stone-100 dark:bg-stone-800 border border-stone-200 dark:border-stone-700 text-stone-800 dark:text-stone-200 hover:bg-stone-200 dark:hover:bg-stone-700 font-bold text-base flex items-center justify-center disabled:opacity-40 cursor-pointer"
                  >
                    −
                  </button>
                  <span className="text-2xl font-bold font-mono text-emerald-700 dark:text-emerald-400 min-w-[54px] text-center tabular-nums">
                    {targetHours}h
                  </span>
                  <button
                    type="button"
                    aria-label="Increase target hours"
                    onClick={() => handleSetTargetHours(targetHours + 1)}
                    disabled={targetHours >= 16}
                    className="w-9 h-9 rounded-xl bg-stone-100 dark:bg-stone-800 border border-stone-200 dark:border-stone-700 text-stone-800 dark:text-stone-200 hover:bg-stone-200 dark:hover:bg-stone-700 font-bold text-base flex items-center justify-center disabled:opacity-40 cursor-pointer"
                  >
                    +
                  </button>
                </div>
              </div>

              <div className="flex flex-wrap gap-1.5" role="group" aria-label="Study hour presets">
                {[2, 3, 4, 5, 6, 8, 10].map((h) => (
                  <button
                    key={h}
                    type="button"
                    aria-pressed={targetHours === h}
                    onClick={() => handleSetTargetHours(h)}
                    className={`px-3 py-1.5 rounded-lg text-xs font-medium transition-colors cursor-pointer tabular-nums ${
                      targetHours === h
                        ? 'bg-emerald-600 text-white'
                        : 'bg-stone-100 dark:bg-stone-800 text-stone-700 dark:text-stone-300 hover:bg-stone-200 dark:hover:bg-stone-700'
                    }`}
                  >
                    {h}h
                  </button>
                ))}
              </div>
            </div>

            <div className="pt-4 border-t border-stone-100 dark:border-stone-800 space-y-3 text-xs">
              <div className="flex items-center justify-between">
                <span className="font-semibold text-stone-800 dark:text-stone-200">
                  Focus plan breakdown
                </span>
                <span className="font-mono tabular-nums text-stone-500 dark:text-stone-400">
                  {isTargetAchieved ? 'Target reached' : `${remainingHours}h ${remainingMins}m left`}
                </span>
              </div>

              <div className="grid grid-cols-2 gap-3 tabular-nums">
                <div className="p-3 rounded-xl bg-stone-50 dark:bg-stone-800/50 border border-stone-200/70 dark:border-stone-800">
                  <span className="text-lg font-bold font-mono text-stone-900 dark:text-stone-100">
                    {pomodorosNeeded}
                  </span>
                  <span className="block text-[11px] text-stone-500 dark:text-stone-400">
                    25-min Pomodoros
                  </span>
                </div>
                <div className="p-3 rounded-xl bg-stone-50 dark:bg-stone-800/50 border border-stone-200/70 dark:border-stone-800">
                  <span className="text-lg font-bold font-mono text-stone-900 dark:text-stone-100">
                    {deepBlocksNeeded}
                  </span>
                  <span className="block text-[11px] text-stone-500 dark:text-stone-400">
                    50-min Deep Blocks
                  </span>
                </div>
              </div>

              {suggestedTask && (
                <div className="pt-1 flex items-center justify-between gap-2">
                  <div className="min-w-0">
                    <span className="block text-[10px] font-medium text-stone-400 dark:text-stone-500">
                      Next suggested task
                    </span>
                    <p className="font-semibold text-stone-900 dark:text-stone-100 truncate">
                      {suggestedTask.title}
                    </p>
                  </div>
                  <button
                    type="button"
                    onClick={() => {
                      setIsAdjustTargetModalOpen(false);
                      if (onStartFocus) onStartFocus(suggestedTask);
                      else onOpenFocusModal?.();
                    }}
                    className="shrink-0 px-3 py-1.5 bg-emerald-600 hover:bg-emerald-700 text-white rounded-lg font-semibold text-xs inline-flex items-center gap-1 cursor-pointer"
                  >
                    <Play className="w-3 h-3 fill-current" aria-hidden="true" />
                    <span>Focus</span>
                  </button>
                </div>
              )}
            </div>

            <div className="flex justify-end pt-3 border-t border-stone-100 dark:border-stone-800">
              <button
                type="button"
                onClick={() => setIsAdjustTargetModalOpen(false)}
                className="px-4 py-2 bg-stone-900 hover:bg-stone-800 dark:bg-stone-100 dark:hover:bg-white text-white dark:text-stone-900 rounded-xl text-xs font-semibold cursor-pointer"
              >
                Done
              </button>
            </div>
          </div>
        </div>
      )}

      {isPast ? (
        /* PAST DATE READ-ONLY HISTORY VIEW */
        <div className="mt-4 flex-1 flex flex-col space-y-4 overflow-y-auto pr-0.5">
          <div className="grid grid-cols-3 gap-3 text-xs tabular-nums">
            <div className="p-3 rounded-xl bg-stone-50 dark:bg-stone-800/45 border border-stone-200/80 dark:border-stone-800">
              <span className="block text-[11px] text-stone-500 dark:text-stone-400">Total</span>
              <span className="text-xl font-bold font-mono text-stone-900 dark:text-stone-100">
                {totalItems}
              </span>
            </div>
            <div className="p-3 rounded-xl bg-emerald-50/70 dark:bg-emerald-950/30 border border-emerald-200/80 dark:border-emerald-900/50">
              <span className="block text-[11px] text-emerald-700 dark:text-emerald-400">Completed</span>
              <span className="text-xl font-bold font-mono text-emerald-800 dark:text-emerald-300">
                {completedItems}
              </span>
            </div>
            <div className="p-3 rounded-xl bg-stone-50 dark:bg-stone-800/45 border border-stone-200/80 dark:border-stone-800">
              <span className="block text-[11px] text-stone-500 dark:text-stone-400">Uncompleted</span>
              <span className="text-xl font-bold font-mono text-stone-700 dark:text-stone-300">
                {Math.max(0, totalItems - completedItems)}
              </span>
            </div>
          </div>

          <div className="space-y-1.5">
            <div className="flex items-center justify-between text-xs text-stone-600 dark:text-stone-400 tabular-nums">
              <span>{completedItems} of {totalItems} completed</span>
              <span className="font-mono font-semibold text-stone-900 dark:text-stone-100">{percentage}%</span>
            </div>
            <div className="w-full h-1.5 bg-stone-100 dark:bg-stone-800 rounded-full overflow-hidden">
              <div
                className={`h-full rounded-full bg-emerald-500 ${percentage === 0 ? 'w-0' : ''}`}
                style={percentage > 0 ? { width: `${percentage}%` } : undefined}
              />
            </div>
          </div>

          <div className="space-y-2 flex-1">
            {safeItems.length === 0 ? (
              <div className="text-center py-10 px-4 border border-dashed border-stone-200 dark:border-stone-800 rounded-xl bg-stone-50/40 dark:bg-stone-900/40">
                <History className="w-5 h-5 text-stone-400 mx-auto mb-2" aria-hidden="true" />
                <p className="text-sm font-semibold text-stone-700 dark:text-stone-200">
                  No tasks recorded on this day
                </p>
                <p className="text-xs text-stone-500 dark:text-stone-400 mt-1">
                  There were no scheduled tasks or habit entries saved for this date.
                </p>
              </div>
            ) : (
              safeItems.map((item) => {
                const catMeta = CATEGORY_DETAILS[item.category] || CATEGORY_DETAILS.Other;
                const displayStudyTime = getItemDisplayStudyTime(item);
                return (
                  <div
                    key={item.id}
                    className={`px-3.5 py-2.5 rounded-xl border flex flex-col sm:flex-row sm:items-center justify-between gap-2 ${
                      item.completed
                        ? 'bg-emerald-50/30 dark:bg-emerald-950/15 border-emerald-200/75 dark:border-emerald-900/45'
                        : 'bg-white dark:bg-stone-900 border-stone-200/80 dark:border-stone-800'
                    }`}
                  >
                    <div className="flex items-start gap-2.5 flex-1 min-w-0">
                      <div
                        className={`w-[18px] h-[18px] mt-0.5 rounded-md flex items-center justify-center shrink-0 border ${
                          item.completed
                            ? 'bg-emerald-600 border-emerald-600 text-white'
                            : 'border-stone-300 dark:border-stone-600 bg-stone-100 dark:bg-stone-800'
                        }`}
                      >
                        {item.completed && <Check className="w-3 h-3 stroke-[3]" aria-hidden="true" />}
                      </div>

                      <div className="flex-1 min-w-0">
                        <span
                          className={`text-sm font-medium break-words ${
                            item.completed
                              ? 'line-through text-stone-500 dark:text-stone-400'
                              : 'text-stone-900 dark:text-stone-100'
                          }`}
                        >
                          {item.title}
                        </span>
                        <div className="flex items-center flex-wrap gap-x-1.5 gap-y-0.5 text-[11px] text-stone-500 dark:text-stone-400 mt-0.5">
                          <span>{catMeta.icon} {item.category}</span>
                          {item.isHabit && (
                            <>
                              <span aria-hidden="true">·</span>
                              <span className="inline-flex items-center gap-0.5">
                                <Repeat className="w-3 h-3" aria-hidden="true" />
                                Habit
                              </span>
                            </>
                          )}
                          {item.dueTime && (
                            <>
                              <span aria-hidden="true">·</span>
                              <span className="tabular-nums">{formatTime12Hour(item.dueTime)}</span>
                            </>
                          )}
                          {item.duration && (
                            <>
                              <span aria-hidden="true">·</span>
                              <span className="font-mono tabular-nums">{item.duration}</span>
                            </>
                          )}
                          {displayStudyTime && (
                            <>
                              <span aria-hidden="true">·</span>
                              <span
                                data-testid={`past-study-time-${item.id}`}
                                className="tabular-nums font-medium text-indigo-700 dark:text-indigo-400"
                              >
                                {displayStudyTime.label}: <strong className="font-mono">{displayStudyTime.formatted}</strong>
                              </span>
                            </>
                          )}
                        </div>
                        {item.description && (
                          <p className="text-[11px] text-stone-500 dark:text-stone-400 mt-0.5 truncate">
                            {item.description}
                          </p>
                        )}
                      </div>
                    </div>

                    <div className="shrink-0 flex justify-end">
                      {item.completed ? (
                        <span className="inline-flex items-center gap-1 text-[11px] font-medium text-emerald-700 dark:text-emerald-400">
                          <CheckCircle2 className="w-3.5 h-3.5" aria-hidden="true" />
                          <span>Completed</span>
                        </span>
                      ) : (
                        <span className="inline-flex items-center gap-1 text-[11px] font-medium text-stone-500 dark:text-stone-400">
                          <AlertCircle className="w-3.5 h-3.5" aria-hidden="true" />
                          <span>Uncompleted</span>
                        </span>
                      )}
                    </div>
                  </div>
                );
              })
            )}
          </div>
        </div>
      ) : (
        <>
          {/* Compact Task Completion Progress Bar */}
          <div className="py-3 border-b border-stone-100 dark:border-stone-800 space-y-2">
            <div className="flex items-center justify-between text-xs tabular-nums">
              <span className="font-medium text-stone-700 dark:text-stone-300">
                {completedItems} / {totalItems} daily targets completed
              </span>
              <span
                className={`font-mono font-semibold ${
                  percentage === 100 && totalItems > 0
                    ? 'text-emerald-600 dark:text-emerald-400'
                    : 'text-stone-600 dark:text-stone-400'
                }`}
              >
                {percentage}%
              </span>
            </div>
            <div className="w-full h-2 bg-stone-100 dark:bg-stone-800 rounded-full overflow-hidden">
              <div
                className={`h-full rounded-full bg-emerald-500 transition-all duration-300 ${
                  percentage === 0 ? 'w-0' : ''
                }`}
                style={percentage > 0 ? { width: `${percentage}%` } : undefined}
              />
            </div>

            {percentage === 100 && totalItems >= 1 && (
              <div className="mt-2 px-3.5 py-2.5 rounded-xl bg-emerald-50/80 dark:bg-emerald-950/35 border border-emerald-200/80 dark:border-emerald-900/60 flex flex-col sm:flex-row sm:items-center justify-between gap-2">
                <div className="text-xs">
                  <span className="font-semibold text-emerald-900 dark:text-emerald-200">
                    All scheduled items completed
                  </span>
                  <span className="text-emerald-700 dark:text-emerald-400 ml-1.5">
                    Strong finish for the day.
                  </span>
                </div>
                <div className="flex items-center gap-2 shrink-0">
                  <button
                    type="button"
                    onClick={() => {
                      triggerConfetti(140, 3000);
                      playCelebrationFanfare();
                    }}
                    className="px-2.5 py-1 rounded-lg bg-emerald-600 hover:bg-emerald-700 text-white text-xs font-semibold inline-flex items-center gap-1 cursor-pointer"
                  >
                    <Sparkles className="w-3 h-3" aria-hidden="true" />
                    <span>Celebrate</span>
                  </button>
                  {onOpenMilestones && (
                    <button
                      type="button"
                      onClick={onOpenMilestones}
                      className="px-2.5 py-1 rounded-lg bg-white dark:bg-stone-800 border border-stone-200 dark:border-stone-700 text-stone-700 dark:text-stone-200 text-xs font-medium inline-flex items-center gap-1 cursor-pointer"
                    >
                      <Trophy className="w-3 h-3 text-amber-500" aria-hidden="true" />
                      <span>Badges</span>
                    </button>
                  )}
                </div>
              </div>
            )}
          </div>

          {/* Search, Status Tabs, Sort & Category Toolbar */}
          <div className="py-3 space-y-2.5">
            {totalItems > 0 && (
              <div className="flex flex-col sm:flex-row sm:items-center gap-2">
                <div className="relative flex-1 min-w-0">
                  <Search
                    className="w-3.5 h-3.5 text-stone-400 absolute left-3 top-1/2 -translate-y-1/2 pointer-events-none"
                    aria-hidden="true"
                  />
                  <input
                    id="daily-panel-search-input"
                    type="search"
                    value={searchQuery}
                    onChange={(e) => setSearchQuery(e.target.value)}
                    placeholder="Search tasks, habits, or topics..."
                    aria-label="Search tasks for selected date"
                    className="w-full pl-8 pr-8 py-1.5 text-xs bg-stone-50 dark:bg-stone-800/60 border border-stone-200 dark:border-stone-700/80 rounded-xl text-stone-800 dark:text-stone-100 placeholder:text-stone-400 focus:bg-white dark:focus:bg-stone-900 focus:outline-none focus:ring-2 focus:ring-emerald-500"
                  />
                  {searchQuery && (
                    <button
                      type="button"
                      onClick={() => setSearchQuery('')}
                      aria-label="Clear daily search"
                      className="absolute right-2 top-1/2 -translate-y-1/2 p-0.5 text-stone-400 hover:text-stone-700 dark:hover:text-stone-200 cursor-pointer"
                    >
                      <X className="w-3.5 h-3.5" aria-hidden="true" />
                    </button>
                  )}
                </div>

                <div className="flex items-center gap-2 shrink-0">
                  <select
                    id="daily-panel-sort-select"
                    value={sortBy}
                    onChange={(e) => setSortBy(e.target.value as TaskSortMode)}
                    aria-label="Sort tasks"
                    className="px-2.5 py-1.5 rounded-xl bg-stone-50 dark:bg-stone-800/60 border border-stone-200 dark:border-stone-700/80 text-xs font-medium text-stone-700 dark:text-stone-200 focus:outline-none focus:ring-2 focus:ring-emerald-500"
                  >
                    <option value="default">Default order</option>
                    <option value="time">Due time</option>
                    <option value="category">Category</option>
                  </select>

                  <button
                    type="button"
                    id="toggle-hide-completed-btn"
                    aria-pressed={hideCompleted}
                    onClick={() => setHideCompleted((v) => !v)}
                    className={`inline-flex items-center gap-1 px-2.5 py-1.5 rounded-xl border text-xs font-medium transition-colors cursor-pointer whitespace-nowrap focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-emerald-500 ${
                      hideCompleted
                        ? 'bg-emerald-50 dark:bg-emerald-950/40 border-emerald-300 dark:border-emerald-800 text-emerald-700 dark:text-emerald-300'
                        : 'bg-stone-50 dark:bg-stone-800/60 border-stone-200 dark:border-stone-700/80 text-stone-600 dark:text-stone-300 hover:bg-stone-100 dark:hover:bg-stone-800'
                    }`}
                  >
                    {hideCompleted ? (
                      <Eye className="w-3.5 h-3.5" aria-hidden="true" />
                    ) : (
                      <EyeOff className="w-3.5 h-3.5" aria-hidden="true" />
                    )}
                    <span className="hidden sm:inline">{hideCompleted ? 'Show done' : 'Hide done'}</span>
                  </button>
                </div>
              </div>
            )}

            {/* Status Filter Segmented Tabs */}
            {totalItems > 0 && (
              <div
                role="tablist"
                aria-label="Filter tasks by status"
                className="flex items-center gap-1 p-1 rounded-xl bg-stone-100 dark:bg-stone-800/75 overflow-x-auto"
              >
                {statusTabs.map((tab) => {
                  const selected = statusFilter === tab.key;
                  return (
                    <button
                      key={tab.key}
                      type="button"
                      role="tab"
                      aria-selected={selected}
                      onClick={() => setStatusFilter(tab.key)}
                      className={`px-2.5 py-1 rounded-lg text-xs font-medium transition-colors whitespace-nowrap shrink-0 cursor-pointer tabular-nums focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-emerald-500 ${
                        selected
                          ? 'bg-white dark:bg-stone-900 text-stone-900 dark:text-stone-100 shadow-xs'
                          : 'text-stone-600 dark:text-stone-400 hover:text-stone-900 dark:hover:text-stone-100'
                      }`}
                    >
                      {tab.label} <span className="text-stone-400 dark:text-stone-500 ml-0.5">{tab.count}</span>
                    </button>
                  );
                })}
              </div>
            )}

            {/* Category Filter Strip */}
            <div className="flex items-center gap-1.5 overflow-x-auto pb-0.5 scrollbar-none text-xs whitespace-nowrap">
              <Filter className="w-3.5 h-3.5 text-stone-400 shrink-0 mr-0.5" aria-hidden="true" />
              {categoriesList.map((cat) => {
                const isSelected = categoryFilter === cat.key;
                return (
                  <button
                    key={cat.key}
                    type="button"
                    id={`filter-${cat.key.replace(/\s+/g, '-').toLowerCase()}`}
                    aria-pressed={isSelected}
                    onClick={() => setCategoryFilter(cat.key)}
                    className={`shrink-0 px-2.5 py-1 rounded-lg font-medium transition-colors cursor-pointer whitespace-nowrap ${
                      isSelected
                        ? 'bg-stone-900 dark:bg-stone-100 text-white dark:text-stone-900'
                        : 'text-stone-600 dark:text-stone-400 hover:bg-stone-100 dark:hover:bg-stone-800 hover:text-stone-900 dark:hover:text-stone-100'
                    }`}
                  >
                    {cat.label}
                  </button>
                );
              })}
            </div>
          </div>

          {priorityAlert && (
            <div
              id="priority-limit-alert"
              role="alert"
              className="mb-3 px-3.5 py-2.5 rounded-xl bg-amber-50 dark:bg-amber-950/40 border border-amber-200 dark:border-amber-800 text-amber-900 dark:text-amber-200 text-xs flex items-center justify-between gap-2"
            >
              <div className="flex items-center gap-2">
                <AlertCircle className="w-4 h-4 text-amber-600 dark:text-amber-400 shrink-0" aria-hidden="true" />
                <span className="font-medium">{priorityAlert}</span>
              </div>
              <button
                type="button"
                onClick={() => setPriorityAlert(null)}
                className="text-amber-700 dark:text-amber-300 hover:text-amber-950 dark:hover:text-amber-100 p-0.5 cursor-pointer"
                aria-label="Dismiss alert"
              >
                <X className="w-3.5 h-3.5" aria-hidden="true" />
              </button>
            </div>
          )}

          {/* Task Lists */}
          <div className="space-y-5 flex-1 overflow-y-auto pr-0.5 min-h-[280px]">
            {/* Top 3 Priorities Section */}
            <section id="top-3-priority-section" aria-labelledby="top-3-priority-heading">
              <div className="flex items-center justify-between gap-2 pb-2 mb-2.5 border-b border-amber-200/70 dark:border-amber-900/45">
                <div className="flex items-center gap-2">
                  <Star className="w-4 h-4 text-amber-500 fill-amber-400 shrink-0" aria-hidden="true" />
                  <h3
                    id="top-3-priority-heading"
                    className="text-xs font-bold uppercase tracking-wider text-stone-900 dark:text-stone-100"
                  >
                    {isToday ? "Today's Top 3" : 'Top 3 Priorities'}
                  </h3>
                  <span
                    id="top-3-counter-badge"
                    className="text-xs font-mono tabular-nums text-amber-700 dark:text-amber-400 font-semibold"
                  >
                    {priorityItems.length}/3
                  </span>
                </div>

                {priorityItems.length < 3 && otherItems.length > 0 && onAutoPickTop3 && (
                  <button
                    type="button"
                    id="auto-pick-top-3-btn"
                    onClick={onAutoPickTop3}
                    className="inline-flex items-center gap-1 px-2.5 py-1 rounded-lg text-xs font-medium text-amber-800 dark:text-amber-300 bg-amber-50 hover:bg-amber-100 dark:bg-amber-950/50 dark:hover:bg-amber-900/60 border border-amber-200 dark:border-amber-800/70 transition-colors cursor-pointer"
                  >
                    <Sparkles className="w-3 h-3" aria-hidden="true" />
                    <span>Auto-Pick</span>
                  </button>
                )}
              </div>

              <div className="space-y-2">
                {priorityItems.length === 0 ? (
                  <div
                    id="top-3-fallback-card"
                    className="p-4 rounded-xl border border-dashed border-amber-200/90 dark:border-amber-800/60 bg-amber-50/25 dark:bg-amber-950/10 text-center space-y-1.5"
                  >
                    <p className="text-xs font-semibold text-stone-800 dark:text-stone-200">
                      No Top 3 priorities pinned yet
                    </p>
                    <p className="text-[11px] text-stone-500 dark:text-stone-400">
                      Click the star next to any task below to highlight your most important commitments.
                    </p>
                    {otherItems.length > 0 && onAutoPickTop3 && (
                      <button
                        type="button"
                        onClick={onAutoPickTop3}
                        className="mt-1 inline-flex items-center gap-1 px-3 py-1.5 bg-amber-500 hover:bg-amber-600 text-stone-950 font-semibold text-xs rounded-lg transition-colors cursor-pointer"
                      >
                        <Sparkles className="w-3 h-3" aria-hidden="true" />
                        <span>Auto-Select Top 3</span>
                      </button>
                    )}
                  </div>
                ) : filteredPriorityItems.length === 0 ? (
                  <p className="text-xs text-stone-500 dark:text-stone-400 py-2 text-center">
                    No pinned priorities match the current filter.
                  </p>
                ) : (
                  filteredPriorityItems.map((item, idx) => (
                    <DailyTaskRow
                      key={item.id}
                      item={item}
                      variant="priority"
                      rankNumber={idx + 1}
                      selectedDate={selectedDate}
                      isToday={isToday}
                      isPast={isPast}
                      isFuture={isFuture}
                      isPriorityFull={priorityItems.length >= 3}
                      currentTimeIST={currentIST.timeStr}
                      currentDateIST={currentIST.dateStr}
                      onToggleTask={onToggleTask}
                      onStarClick={handleStarClick}
                      onEditTask={onEditTask}
                      onDeleteTask={onDeleteTask}
                      onStartFocus={onStartFocus}
                    />
                  ))
                )}
              </div>
            </section>

            {/* Other Tasks & Habits Section */}
            <section id="other-tasks-section" aria-labelledby="other-tasks-heading">
              <div className="flex items-center justify-between gap-2 pb-2 mb-2.5 border-b border-stone-200/80 dark:border-stone-800">
                <div className="flex items-center gap-2">
                  <h3
                    id="other-tasks-heading"
                    className="text-xs font-bold uppercase tracking-wider text-stone-500 dark:text-stone-400"
                  >
                    Other Tasks &amp; Habits
                  </h3>
                  <span className="text-xs font-mono tabular-nums text-stone-500 dark:text-stone-400">
                    {filteredOtherItems.length}
                  </span>
                </div>
                {hasActiveFilters && (
                  <button
                    type="button"
                    onClick={() => {
                      setCategoryFilter('all');
                      setStatusFilter('all');
                      setSearchQuery('');
                      setHideCompleted(false);
                    }}
                    className="text-[11px] font-medium text-emerald-700 dark:text-emerald-400 hover:underline cursor-pointer"
                  >
                    Reset filters
                  </button>
                )}
              </div>

              <div className="space-y-2">
                {filteredOtherItems.length === 0 ? (
                  <div className="text-center py-7 px-4 border border-dashed border-stone-200 dark:border-stone-800 rounded-xl bg-stone-50/40 dark:bg-stone-900/40">
                    {totalItems === 0 ? (
                      <>
                        <p className="text-sm font-semibold text-stone-800 dark:text-stone-200">
                          No tasks for this day
                        </p>
                        <p className="text-xs text-stone-500 dark:text-stone-400 max-w-xs mt-1 mb-3 mx-auto">
                          Schedule study sessions, practice sets, or daily tasks to keep your momentum going.
                        </p>
                        <button
                          id="empty-state-add-task-btn"
                          type="button"
                          onClick={onAddTask}
                          className="inline-flex items-center gap-1.5 px-3.5 py-2 bg-stone-900 hover:bg-stone-800 dark:bg-stone-100 dark:hover:bg-white text-white dark:text-stone-900 text-xs font-semibold rounded-xl transition-colors cursor-pointer"
                        >
                          <Plus className="w-3.5 h-3.5" aria-hidden="true" />
                          <span>Add your first task</span>
                        </button>
                      </>
                    ) : priorityItems.length > 0 && !hasActiveFilters ? (
                      <p className="text-xs text-stone-500 dark:text-stone-400">
                        All tasks for this day are pinned to your Top 3 Priorities above.
                      </p>
                    ) : (
                      <p className="text-xs text-stone-500 dark:text-stone-400">
                        No tasks match your current filters.
                      </p>
                    )}
                  </div>
                ) : (
                  filteredOtherItems.map((item) => (
                    <DailyTaskRow
                      key={item.id}
                      item={item}
                      variant="standard"
                      selectedDate={selectedDate}
                      isToday={isToday}
                      isPast={isPast}
                      isFuture={isFuture}
                      isPriorityFull={priorityItems.length >= 3}
                      currentTimeIST={currentIST.timeStr}
                      currentDateIST={currentIST.dateStr}
                      onToggleTask={onToggleTask}
                      onStarClick={handleStarClick}
                      onEditTask={onEditTask}
                      onDeleteTask={onDeleteTask}
                      onStartFocus={onStartFocus}
                    />
                  ))
                )}
              </div>
            </section>
          </div>
        </>
      )}
    </div>
  );
});

DailyTaskPanel.displayName = 'DailyTaskPanel';
