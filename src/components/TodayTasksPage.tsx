import React, { useState, useMemo } from 'react';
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
} from 'lucide-react';
import { DailySummaryItem, Task, TaskCategory, StreakStatusInfo } from '../types';
import { CATEGORY_DETAILS, formatFriendlyDate } from '../utils/calendarUtils';
import { formatTime12Hour } from '../utils/timeUtils';
import { storageService } from '../services/storageService';
import { MorningCarryForwardBanner } from './MorningCarryForwardBanner';

export interface TodayTasksPageProps {
  todayDate: string;
  items: DailySummaryItem[];
  userName?: string;
  streakStatus?: StreakStatusInfo;
  focusMinutesToday?: number;
  onToggleTask: (id: string, isHabit: boolean, habitId?: string) => void;
  onTogglePriority?: (itemId: string) => { success: boolean; error?: string } | void;
  onAddTask: () => void;
  onEditTask: (id: string, targetDate?: string) => void;
  onDeleteTask: (id: string, targetDate?: string) => void;
  onStartFocus?: (item: DailySummaryItem) => void;
  onAutoPickTop3?: () => void;
  onOpenFocusModal?: () => void;
  onSwitchToCalendar: () => void;
  yesterdayDate?: string;
  yesterdayUnfinishedTasks?: Task[];
  onMoveYesterdayTasksToToday?: (taskIds: string[]) => void;
  onDismissCarryForward?: () => void;
}

export const TodayTasksPage: React.FC<TodayTasksPageProps> = ({
  todayDate,
  items,
  userName,
  streakStatus,
  focusMinutesToday = 0,
  onToggleTask,
  onTogglePriority,
  onAddTask,
  onEditTask,
  onDeleteTask,
  onStartFocus,
  onAutoPickTop3,
  onOpenFocusModal,
  onSwitchToCalendar,
  yesterdayDate,
  yesterdayUnfinishedTasks = [],
  onMoveYesterdayTasksToToday,
  onDismissCarryForward,
}) => {
  const [statusFilter, setStatusFilter] = useState<'all' | 'pending' | 'completed' | 'top3'>('all');
  const [categoryFilter, setCategoryFilter] = useState<'all' | TaskCategory>('all');

  const safeItems = useMemo(() => {
    if (!items || !Array.isArray(items)) return [];
    return items.filter((item): item is DailySummaryItem => Boolean(item && item.id));
  }, [items]);

  const totalItems = safeItems.length;
  const completedItems = safeItems.filter((i) => i.completed);
  const pendingItems = safeItems.filter((i) => !i.completed);
  const completionPercent = totalItems > 0 ? Math.round((completedItems.length / totalItems) * 100) : 0;

  // Top 3 Priorities
  const priorityItems = useMemo(() => {
    return safeItems
      .filter((item) => Boolean(item.isTopPriority))
      .sort((a, b) => (a.priorityRank || 99) - (b.priorityRank || 99))
      .slice(0, 3);
  }, [safeItems]);

  // Categories present in today's items
  const userCategories = useMemo(() => {
    return storageService.getCategories();
  }, [safeItems]);

  // Filtered items based on status and category
  const filteredItems = useMemo(() => {
    return safeItems.filter((item) => {
      // Category filter
      if (categoryFilter !== 'all' && item.category !== categoryFilter) {
        return false;
      }
      // Status filter
      if (statusFilter === 'pending') return !item.completed;
      if (statusFilter === 'completed') return item.completed;
      if (statusFilter === 'top3') return Boolean(item.isTopPriority);
      return true;
    });
  }, [safeItems, statusFilter, categoryFilter]);

  const formattedDate = formatFriendlyDate(todayDate, todayDate);

  return (
    <div className="w-full max-w-4xl mx-auto space-y-5 animate-in fade-in duration-200">
      {/* Danger Grace Period Warning */}
      {streakStatus?.isInGracePeriod && (
        <div
          id="today-streak-danger-warning"
          className="p-4 rounded-2xl bg-gradient-to-r from-rose-950 via-red-900 to-rose-950 text-white border-2 border-rose-500 shadow-lg flex flex-col sm:flex-row sm:items-center justify-between gap-3 animate-pulse"
        >
          <div className="flex items-center space-x-3">
            <div className="w-8 h-8 rounded-xl bg-rose-500/30 border border-rose-400/50 flex items-center justify-center shrink-0">
              <Flame className="w-4 h-4 text-rose-300 fill-rose-300" />
            </div>
            <div>
              <div className="flex items-center gap-2">
                <span className="text-xs font-black uppercase tracking-wider text-rose-300">
                  ⚠️ Danger: Streak Ends Tomorrow!
                </span>
                <span className="text-[10px] bg-rose-500 text-white font-bold px-1.5 py-0.2 rounded">
                  1-Day Grace Active
                </span>
              </div>
              <p className="text-xs text-rose-100 font-medium mt-0.5">
                You missed completing tasks yesterday. Complete at least 1 task on this page today to save your {streakStatus.currentStreak}-day streak from resetting to zero!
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
          <div className="flex items-center gap-2 mb-1">
            <span className="inline-flex items-center gap-1.5 px-2.5 py-0.5 rounded-full text-[11px] font-bold uppercase tracking-wider bg-emerald-100/70 dark:bg-emerald-950/70 text-emerald-800 dark:text-emerald-300 border border-emerald-300/60 dark:border-emerald-850">
              <CheckCircle2 className="w-3.5 h-3.5" />
              Today's Focused Execution
            </span>
            {streakStatus?.currentStreak ? (
              <span className="inline-flex items-center gap-1 px-2 py-0.5 rounded-full text-[11px] font-bold bg-amber-50 dark:bg-amber-950/40 text-amber-800 dark:text-amber-300 border border-amber-200 dark:border-amber-800">
                <Flame className="w-3 h-3 text-orange-500 fill-orange-500" />
                {streakStatus.currentStreak}d Streak
              </span>
            ) : null}
          </div>

          <h1 className="text-xl sm:text-2xl font-black tracking-tight text-stone-900 dark:text-stone-100">
            Today's Tasks
          </h1>
          <p className="text-xs text-stone-500 dark:text-stone-400 mt-0.5">
            {formattedDate} • {totalItems} total {totalItems === 1 ? 'item' : 'items'} scheduled
          </p>
        </div>

        {/* Switch to Full Calendar button */}
        <div className="flex items-center gap-2 w-full sm:w-auto">
          <button
            type="button"
            onClick={onSwitchToCalendar}
            className="w-full sm:w-auto min-h-[40px] inline-flex items-center justify-center gap-2 px-3.5 py-2 rounded-xl text-xs font-semibold text-stone-700 dark:text-stone-300 bg-stone-100 hover:bg-stone-200 dark:bg-stone-800 dark:hover:bg-stone-750 border border-stone-200 dark:border-stone-700 transition-colors cursor-pointer shadow-2xs whitespace-nowrap"
            title="Open Full Calendar Schedule"
          >
            <Calendar className="w-3.5 h-3.5 text-stone-500" />
            <span>Full Calendar</span>
            <ArrowRight className="w-3.5 h-3.5" />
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

      {/* ===================================================================== */}
      {/* 2. Progress & Focus Bar                                               */}
      {/* ===================================================================== */}
      <div className="bg-white dark:bg-stone-900 border border-stone-200/80 dark:border-stone-800 rounded-2xl p-4 sm:p-5 shadow-2xs">
        <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-3 mb-3">
          <div className="flex items-center gap-3">
            <div className="w-10 h-10 rounded-xl bg-emerald-50 dark:bg-emerald-950/50 border border-emerald-200 dark:border-emerald-800 text-emerald-600 dark:text-emerald-400 font-black text-sm flex items-center justify-center shrink-0">
              {completionPercent}%
            </div>
            <div>
              <div className="text-sm font-bold text-stone-900 dark:text-stone-100 flex items-center gap-2">
                <span>{completedItems.length} of {totalItems} Completed</span>
                {totalItems > 0 && completedItems.length === totalItems && (
                  <span className="text-[10px] font-bold px-2 py-0.5 rounded-full bg-emerald-500 text-white">
                    All Done! 🎉
                  </span>
                )}
              </div>
              <p className="text-xs text-stone-500 dark:text-stone-400">
                {focusMinutesToday > 0
                  ? `${focusMinutesToday} minutes logged in Zen Focus today`
                  : 'Zero clutter • Laser focus on today’s priorities'}
              </p>
            </div>
          </div>

          <div className="flex items-center gap-2 w-full sm:w-auto">
            <button
              type="button"
              id="today-add-task-btn"
              onClick={onAddTask}
              className="flex-1 sm:flex-none min-h-[42px] sm:min-h-0 inline-flex items-center justify-center gap-1.5 px-3.5 py-2 rounded-xl text-xs font-bold bg-emerald-600 hover:bg-emerald-700 text-white shadow-xs transition-colors cursor-pointer whitespace-nowrap"
            >
              <Plus className="w-3.5 h-3.5" />
              <span>Add Task</span>
            </button>

            {onOpenFocusModal && (
              <button
                type="button"
                id="today-zen-focus-btn"
                onClick={onOpenFocusModal}
                className="flex-1 sm:flex-none min-h-[42px] sm:min-h-0 inline-flex items-center justify-center gap-1.5 px-3.5 py-2 rounded-xl text-xs font-bold bg-stone-900 dark:bg-stone-100 hover:bg-stone-800 dark:hover:bg-white text-white dark:text-stone-950 shadow-xs transition-colors cursor-pointer whitespace-nowrap"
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
              <Star className="w-4 h-4 text-amber-500 fill-amber-500" />
              <h2 className="text-xs font-black uppercase tracking-wider text-amber-950 dark:text-amber-200">
                Today's Top 3 Non-Negotiable Priorities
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
                    <span className={`text-[10px] px-1.5 py-0.5 rounded-full font-medium ${catDetails.bg} ${catDetails.text} dark:${catDetails.darkBadge}`}>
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
      {/* 4. Filter Strip (horizontally scrollable on narrow mobile screens)    */}
      {/* ===================================================================== */}
      <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-2.5 pt-1">
        <div className="flex items-center gap-1 p-1 bg-stone-100 dark:bg-stone-800/80 rounded-xl text-xs font-semibold overflow-x-auto scrollbar-none whitespace-nowrap w-full sm:w-auto">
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
            Pending ({pendingItems.length})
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
            Done ({completedItems.length})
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

        {/* Category Filter Select */}
        <div className="flex items-center gap-1.5 w-full sm:w-auto">
          <Filter className="w-3.5 h-3.5 text-stone-400 shrink-0" />
          <select
            value={categoryFilter}
            onChange={(e) => setCategoryFilter(e.target.value as any)}
            className="w-full sm:w-auto min-h-[40px] sm:min-h-0 text-xs bg-white dark:bg-stone-900 border border-stone-200 dark:border-stone-800 rounded-xl px-3 py-2 sm:py-1.5 text-stone-700 dark:text-stone-300 focus:outline-none focus:ring-1 focus:ring-emerald-500 cursor-pointer shadow-2xs"
          >
            <option value="all">All Categories</option>
            {userCategories.map((c) => (
              <option key={c.id} value={c.name}>
                {c.icon} {c.name}
              </option>
            ))}
          </select>
        </div>
      </div>

      {/* ===================================================================== */}
      {/* 5. Clean Tasks & Habits List                                          */}
      {/* ===================================================================== */}
      <div className="space-y-2.5">
        {filteredItems.length === 0 ? (
          <div className="bg-white dark:bg-stone-900 border border-stone-200/80 dark:border-stone-800 rounded-2xl p-8 text-center shadow-2xs">
            <div className="w-12 h-12 rounded-2xl bg-stone-100 dark:bg-stone-800 text-stone-400 flex items-center justify-center mx-auto mb-3">
              <CheckCircle2 className="w-6 h-6" />
            </div>
            <h3 className="text-sm font-bold text-stone-900 dark:text-stone-100">
              {statusFilter === 'completed'
                ? 'No completed tasks yet for today.'
                : statusFilter === 'pending'
                ? 'No pending tasks left for today! 🎉'
                : 'No tasks scheduled for today.'}
            </h3>
            <p className="text-xs text-stone-500 dark:text-stone-400 mt-1 max-w-sm mx-auto">
              {statusFilter === 'completed'
                ? 'Check off tasks above to record completions and preserve your streak.'
                : 'Plan your day by adding a new focused task or review habits.'}
            </p>
            <button
              type="button"
              onClick={onAddTask}
              className="mt-4 inline-flex items-center gap-1.5 px-4 py-2 rounded-xl text-xs font-bold bg-emerald-600 hover:bg-emerald-700 text-white shadow-xs cursor-pointer transition-colors"
            >
              <Plus className="w-3.5 h-3.5" />
              <span>Add a Task for Today</span>
            </button>
          </div>
        ) : (
          filteredItems.map((item) => {
            const catDetails = CATEGORY_DETAILS[item.category] || CATEGORY_DETAILS.Other;
            return (
              <div
                key={item.id}
                className={`group flex flex-col sm:flex-row sm:items-center justify-between gap-3 p-3.5 sm:p-4 rounded-2xl border bg-white dark:bg-stone-900 transition-all shadow-2xs hover:shadow-xs ${
                  item.completed
                    ? 'border-emerald-200/60 dark:border-emerald-900/40 bg-emerald-50/20 dark:bg-emerald-950/10'
                    : 'border-stone-200/80 dark:border-stone-800 hover:border-stone-300 dark:hover:border-stone-700'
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
                      <span className={`inline-flex items-center gap-1 text-[10px] font-semibold px-2 py-0.5 rounded-full ${catDetails.bg} ${catDetails.text} dark:${catDetails.darkBadge}`}>
                        <span>{catDetails.icon}</span>
                        <span>{item.category}</span>
                      </span>

                      {/* Habit or Recurring Indicator */}
                      {item.isHabit ? (
                        <span className="inline-flex items-center gap-0.5 text-[10px] font-medium text-emerald-700 dark:text-emerald-400 bg-emerald-50 dark:bg-emerald-950/60 px-1.5 py-0.5 rounded">
                          <Repeat className="w-2.5 h-2.5" />
                          Habit
                        </span>
                      ) : null}

                      {/* Time / Duration Badges */}
                      {item.dueTime && (
                        <span className="inline-flex items-center gap-1 text-[10px] text-stone-500 dark:text-stone-400 bg-stone-100 dark:bg-stone-800 px-1.5 py-0.5 rounded">
                          <Clock className="w-2.5 h-2.5" />
                          {formatTime12Hour(item.dueTime)}
                        </span>
                      )}

                      {item.duration && (
                        <span className="text-[10px] text-stone-400 dark:text-stone-500 font-medium">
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
                      <p className="text-[11px] text-indigo-600 dark:text-indigo-400 mt-0.5 font-medium">
                        📖 {item.studySubject ? `${item.studySubject} • ` : ''}{item.studyTopic}
                      </p>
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
                        className="min-h-[36px] sm:min-h-0 px-3 py-1.5 sm:px-2.5 sm:py-1 rounded-xl text-xs font-semibold bg-emerald-50 hover:bg-emerald-100 dark:bg-emerald-950/40 dark:hover:bg-emerald-900/50 text-emerald-700 dark:text-emerald-300 border border-emerald-200/70 dark:border-emerald-850 flex items-center gap-1.5 transition-colors cursor-pointer"
                        title="Launch Zen Focus for this task"
                      >
                        <Play className="w-3 h-3 fill-current" />
                        <span>Focus</span>
                      </button>
                    )}

                    {!item.isHabit && (
                      <>
                        <button
                          type="button"
                          onClick={() => onEditTask(item.id, todayDate)}
                          className="min-h-[36px] min-w-[36px] sm:min-h-0 sm:min-w-0 px-2.5 sm:p-1.5 rounded-xl sm:rounded-lg text-xs text-stone-500 hover:text-stone-700 dark:text-stone-400 dark:hover:text-stone-200 bg-stone-50 sm:bg-transparent hover:bg-stone-100 dark:bg-stone-800/60 sm:dark:bg-transparent dark:hover:bg-stone-800 inline-flex items-center justify-center gap-1 transition-colors cursor-pointer"
                          title="Edit task"
                          aria-label="Edit task"
                        >
                          <Edit2 className="w-3.5 h-3.5" />
                          <span className="sm:hidden text-[11px] font-medium">Edit</span>
                        </button>

                        <button
                          type="button"
                          onClick={() => onDeleteTask(item.id, todayDate)}
                          className="min-h-[36px] min-w-[36px] sm:min-h-0 sm:min-w-0 px-2.5 sm:p-1.5 rounded-xl sm:rounded-lg text-xs text-stone-500 hover:text-rose-600 dark:text-stone-400 dark:hover:text-rose-400 bg-stone-50 sm:bg-transparent hover:bg-rose-50 dark:bg-stone-800/60 sm:dark:bg-transparent dark:hover:bg-rose-950/30 inline-flex items-center justify-center gap-1 transition-colors cursor-pointer"
                          title="Delete task"
                          aria-label="Delete task"
                        >
                          <Trash2 className="w-3.5 h-3.5" />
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
      {totalItems > 0 && completedItems.length === totalItems && (
        <div className="bg-gradient-to-r from-emerald-500/10 via-teal-500/10 to-emerald-500/10 border border-emerald-500/30 rounded-2xl p-5 text-center">
          <Award className="w-8 h-8 text-emerald-600 dark:text-emerald-400 mx-auto mb-2" />
          <h4 className="text-sm font-bold text-stone-900 dark:text-stone-100">
            All Tasks Complete for Today!
          </h4>
          <p className="text-xs text-stone-600 dark:text-stone-400 mt-1 max-w-md mx-auto">
            You've completed every task and habit on your schedule today. Your streak is protected and your productivity score is maximized.
          </p>
        </div>
      )}
    </div>
  );
};
