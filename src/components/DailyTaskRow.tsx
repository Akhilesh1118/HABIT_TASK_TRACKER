import React from 'react';
import {
  Check,
  Clock,
  Edit2,
  Trash2,
  Star,
  Repeat,
  Play,
  GraduationCap,
  AlertCircle,
  CheckCircle2,
  Brain,
} from 'lucide-react';
import { DailySummaryItem } from '../types';
import { CATEGORY_DETAILS } from '../utils/calendarUtils';
import { formatTime12Hour, evaluateTaskScheduleStatus } from '../utils/timeUtils';
import { getItemDisplayStudyTime } from '../utils/focusSessionAggregation';

interface DailyTaskRowProps {
  item: DailySummaryItem;
  variant: 'priority' | 'standard';
  rankNumber?: number;
  selectedDate: string;
  isToday: boolean;
  isPast: boolean;
  isFuture: boolean;
  isPriorityFull: boolean;
  currentTimeIST: string;
  currentDateIST: string;
  onToggleTask: (id: string, isHabit: boolean, habitId?: string) => void;
  onStarClick: (itemId: string, isCurrentlyPriority: boolean) => void;
  onEditTask: (id: string, targetDate?: string) => void;
  onDeleteTask: (id: string, targetDate?: string) => void;
  onStartFocus?: (item: DailySummaryItem) => void;
}

export const DailyTaskRow: React.FC<DailyTaskRowProps> = React.memo(({
  item,
  variant,
  rankNumber,
  selectedDate,
  isToday,
  isPast,
  isFuture,
  isPriorityFull,
  currentTimeIST,
  currentDateIST,
  onToggleTask,
  onStarClick,
  onEditTask,
  onDeleteTask,
  onStartFocus,
}) => {
  const isPriority = variant === 'priority';
  const catMeta = (item.category && CATEGORY_DETAILS[item.category]) || CATEGORY_DETAILS.Other;
  const schedule = evaluateTaskScheduleStatus({
    completed: item.completed,
    dueDate: item.dueDate || selectedDate,
    dueTime: item.dueTime,
    currentTimeIST,
    currentDateIST,
  });
  const isOverdue = schedule.isOverdue;
  const displayStudyTime = getItemDisplayStudyTime(item);
  const studyTimeTestId = isPriority
    ? `priority-study-time-${item.id}`
    : `schedule-study-time-${item.id}`;

  return (
    <div
      id={isPriority ? `top-priority-row-${item.id}` : `task-row-${item.id}`}
      className={`group flex flex-col sm:flex-row sm:items-center justify-between px-3 sm:px-3.5 py-2.5 sm:py-3 rounded-xl border transition-colors gap-2.5 ${
        item.completed
          ? 'bg-emerald-50/35 dark:bg-emerald-950/15 border-emerald-200/75 dark:border-emerald-900/45 text-stone-500 dark:text-stone-400'
          : isOverdue
          ? 'bg-rose-50/25 dark:bg-rose-950/15 border-rose-200/80 dark:border-rose-900/50 text-stone-900 dark:text-stone-100'
          : isPriority
          ? 'bg-white dark:bg-stone-900 border-amber-200/90 dark:border-amber-800/55 hover:border-amber-300 dark:hover:border-amber-600/70 text-stone-900 dark:text-stone-100'
          : 'bg-white dark:bg-stone-900 border-stone-200/80 dark:border-stone-800 hover:border-stone-300 dark:hover:border-stone-700 text-stone-900 dark:text-stone-100'
      }`}
    >
      {/* Left Cluster */}
      <div className="flex items-start gap-2.5 flex-1 min-w-0">
        {/* Star + Optional Rank */}
        <div className="flex items-center gap-1 shrink-0 mt-0.5">
          <button
            type="button"
            id={isPriority ? `unstar-priority-${item.id}` : `star-promote-${item.id}`}
            onClick={() => onStarClick(item.id, isPriority)}
            className={`p-1 rounded-md transition-colors cursor-pointer focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-amber-500 ${
              isPriority
                ? 'text-amber-500 hover:text-amber-600'
                : isPriorityFull
                ? 'text-stone-300 dark:text-stone-700 opacity-50 hover:text-stone-400'
                : 'text-stone-300 dark:text-stone-600 hover:text-amber-500 dark:hover:text-amber-400'
            }`}
            title={
              isPriority
                ? 'Remove from Top 3 Priority'
                : isPriorityFull
                ? 'Top 3 already full (remove one first)'
                : 'Mark as Top 3 Priority'
            }
            aria-label={isPriority ? `Remove ${item.title} from Top 3 Priority` : `Mark ${item.title} as Top 3 Priority`}
          >
            <Star
              className={`w-4 h-4 ${isPriority ? 'fill-amber-400 text-amber-500' : ''}`}
              aria-hidden="true"
            />
          </button>

          {isPriority && rankNumber !== undefined && (
            <span
              className="w-5 h-5 rounded-md bg-amber-100 dark:bg-amber-950/70 text-amber-900 dark:text-amber-300 text-[11px] font-mono font-bold flex items-center justify-center shrink-0 tabular-nums"
              title={`Priority #${rankNumber}`}
            >
              {rankNumber}
            </span>
          )}
        </div>

        {/* Completion Checkbox */}
        <button
          type="button"
          id={isPriority ? `checkbox-priority-${item.id}` : `checkbox-${item.id}`}
          onClick={() => !isFuture && !isPast && onToggleTask(item.id, item.isHabit, item.habitId)}
          disabled={isFuture || isPast}
          aria-pressed={item.completed}
          aria-label={
            isPast
              ? item.completed
                ? `${item.title} completed on this day`
                : `${item.title} uncompleted on this day`
              : item.completed
              ? `Mark ${item.title} uncompleted`
              : `Mark ${item.title} completed`
          }
          title={
            isPast
              ? 'Past dates are read-only'
              : isFuture
              ? 'Future tasks cannot be completed early'
              : item.completed
              ? 'Mark uncompleted'
              : 'Mark completed'
          }
          className="min-w-[36px] min-h-[36px] sm:min-w-[28px] sm:min-h-[28px] -m-1.5 sm:m-0 mt-0 flex items-center justify-center shrink-0 rounded-lg focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-emerald-500"
        >
          <span
            className={`w-[18px] h-[18px] rounded-md flex items-center justify-center transition-colors border ${
              isPast
                ? item.completed
                  ? 'bg-emerald-600/80 border-emerald-600/80 text-white cursor-default'
                  : 'border-stone-300 dark:border-stone-700 bg-stone-100 dark:bg-stone-800 cursor-not-allowed opacity-70'
                : isFuture
                ? 'border-stone-200 dark:border-stone-700 bg-stone-50 dark:bg-stone-800 cursor-not-allowed opacity-60'
                : item.completed
                ? 'bg-emerald-600 border-emerald-600 text-white cursor-pointer'
                : 'border-stone-300 dark:border-stone-600 hover:border-emerald-500 dark:hover:border-emerald-400 bg-white dark:bg-stone-900 cursor-pointer'
            }`}
          >
            {item.completed && <Check className="w-3 h-3 stroke-[3]" aria-hidden="true" />}
          </span>
        </button>

        {/* Title & Scannable Unboxed Metadata */}
        <div className="flex-1 min-w-0">
          <div className="flex items-baseline gap-2 flex-wrap">
            <span
              className={`text-sm tracking-tight break-words leading-snug ${
                item.completed
                  ? 'line-through text-stone-400 dark:text-stone-500 font-normal'
                  : isPriority
                  ? 'font-semibold text-stone-900 dark:text-stone-100'
                  : 'font-medium text-stone-900 dark:text-stone-100'
              }`}
            >
              {item.title}
            </span>
          </div>

          <div className="flex items-center flex-wrap gap-x-1.5 gap-y-0.5 mt-0.5 text-[11px] text-stone-500 dark:text-stone-400 leading-relaxed">
            <span className="inline-flex items-center gap-1 font-medium text-stone-600 dark:text-stone-300">
              <span aria-hidden="true" className="text-xs leading-none">{catMeta?.icon}</span>
              <span>{item.category}</span>
            </span>

            {item.isHabit && (
              <>
                <span aria-hidden="true">·</span>
                <span className="inline-flex items-center gap-0.5">
                  <Repeat className="w-3 h-3 text-stone-400" aria-hidden="true" />
                  <span>Habit</span>
                </span>
              </>
            )}

            {item.recurringSchedule && item.recurringSchedule !== 'none' && (
              <>
                <span aria-hidden="true">·</span>
                <span className="capitalize text-sky-700 dark:text-sky-400">
                  {item.recurringSchedule}
                </span>
              </>
            )}

            {item.dueTime && (
              <>
                <span aria-hidden="true">·</span>
                <span
                  className={`tabular-nums inline-flex items-center gap-0.5 ${
                    !item.completed && isOverdue
                      ? 'text-rose-700 dark:text-rose-400 font-semibold'
                      : ''
                  }`}
                  title={`Deadline: ${formatTime12Hour(item.dueTime)} IST`}
                >
                  <Clock className="w-3 h-3" aria-hidden="true" />
                  <span>{formatTime12Hour(item.dueTime)}</span>
                </span>
              </>
            )}

            {item.duration && (
              <>
                <span aria-hidden="true">·</span>
                <span className="tabular-nums font-mono">{item.duration}</span>
              </>
            )}

            {displayStudyTime && (
              <>
                <span aria-hidden="true">·</span>
                <span
                  data-testid={studyTimeTestId}
                  className="tabular-nums font-medium text-indigo-700 dark:text-indigo-400"
                >
                  {displayStudyTime.label}: <strong className="font-mono">{displayStudyTime.formatted}</strong>
                </span>
              </>
            )}
          </div>

          {item.description && (
            <p className="text-[11px] text-stone-500 dark:text-stone-400 mt-0.5 line-clamp-1">
              {item.description}
            </p>
          )}

          {/* Compact Inline Study Metadata (no heavy nested card) */}
          {item.isStudySession && !item.isRevisionTask && (item.studySubject || item.studyTopic || item.questionsAttempted !== undefined || item.accuracy !== undefined) && (
            <div className="mt-1.5 flex items-center flex-wrap gap-x-2 gap-y-0.5 text-[11px] text-indigo-700 dark:text-indigo-300 tabular-nums">
              <span className="inline-flex items-center gap-1 font-medium">
                <GraduationCap className="w-3.5 h-3.5 shrink-0" aria-hidden="true" />
                <span>{item.studySubject || 'Study'}{item.studyTopic ? `: ${item.studyTopic}` : ''}</span>
              </span>
              {item.questionsAttempted !== undefined && (
                <span className="text-stone-600 dark:text-stone-400">
                  · {item.questionsAttempted} Qs{item.questionsCorrect !== undefined ? ` (${item.questionsCorrect} right)` : ''}
                </span>
              )}
              {item.accuracy !== undefined && (
                <span
                  className={`font-semibold ${
                    item.accuracy >= 80
                      ? 'text-emerald-700 dark:text-emerald-400'
                      : item.accuracy >= 60
                      ? 'text-amber-700 dark:text-amber-400'
                      : 'text-rose-700 dark:text-rose-400'
                  }`}
                >
                  · {item.accuracy}% accuracy
                </span>
              )}
            </div>
          )}

          {/* Compact Inline Spaced Revision Metadata */}
          {item.isRevisionTask && (
            <div className="mt-1.5 flex items-center flex-wrap gap-x-2 gap-y-0.5 text-[11px] text-purple-700 dark:text-purple-300">
              <span className="inline-flex items-center gap-1 font-medium">
                <Brain className="w-3.5 h-3.5 shrink-0" aria-hidden="true" />
                <span>
                  Revision{item.revisionDayOffset !== undefined ? ` Day ${item.revisionDayOffset}` : ''}
                  {item.revisionTopic || item.studyTopic ? ` · ${item.revisionTopic || item.studyTopic}` : ''}
                </span>
              </span>
              {(item.revisionSubject || item.studySubject) && (
                <span className="text-stone-500 dark:text-stone-400">
                  ({item.revisionSubject || item.studySubject})
                </span>
              )}
            </div>
          )}
        </div>
      </div>

      {/* Right Cluster: Focus, Status & Actions */}
      <div className="flex items-center justify-between sm:justify-end gap-2 pt-2 border-t border-stone-100 dark:border-stone-800/80 sm:border-0 sm:pt-0 shrink-0 pl-10 sm:pl-0">
        {isToday && onStartFocus && !item.completed && (
          <button
            type="button"
            id={isPriority ? `focus-priority-task-${item.id}` : `focus-other-task-${item.id}`}
            onClick={() => onStartFocus(item)}
            className="min-h-[34px] sm:min-h-0 inline-flex items-center gap-1 px-2.5 py-1 rounded-lg text-[11px] font-semibold bg-stone-100 hover:bg-emerald-600 dark:bg-stone-800 dark:hover:bg-emerald-600 text-stone-700 hover:text-white dark:text-stone-200 dark:hover:text-white transition-colors cursor-pointer whitespace-nowrap focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-emerald-500"
            title={`Launch Focus Mode for ${item.title}`}
          >
            <Play className="w-2.5 h-2.5 fill-current" aria-hidden="true" />
            <span>Focus</span>
          </button>
        )}

        {/* Quiet Semantic Status Indicator (icon + text, never hue-only) */}
        {schedule.status === 'completed' ? (
          <span
            id={`status-badge-completed-${item.id}`}
            className="inline-flex items-center gap-1 text-[11px] font-medium text-emerald-700 dark:text-emerald-400 shrink-0"
          >
            <CheckCircle2 className="w-3.5 h-3.5" aria-hidden="true" />
            <span>Done</span>
          </span>
        ) : schedule.status === 'overdue' ? (
          <span
            id={`status-badge-overdue-${item.id}`}
            className={`inline-flex items-center gap-1 text-[11px] font-semibold shrink-0 ${
              isPast ? 'text-stone-500 dark:text-stone-400' : 'text-rose-700 dark:text-rose-400'
            }`}
          >
            <AlertCircle className="w-3.5 h-3.5" aria-hidden="true" />
            <span>{isPast ? 'Uncompleted' : 'Overdue'}</span>
          </span>
        ) : (
          <span
            id={`status-badge-pending-${item.id}`}
            className="inline-flex items-center gap-1 text-[11px] font-medium text-stone-500 dark:text-stone-400 shrink-0"
          >
            <Clock className="w-3.5 h-3.5" aria-hidden="true" />
            <span>Pending</span>
          </span>
        )}

        {!item.isHabit && !isPast && (
          <div className="flex items-center gap-0.5 opacity-100 sm:opacity-65 sm:group-hover:opacity-100 transition-opacity">
            <button
              type="button"
              id={isPriority ? `edit-priority-task-${item.id}` : `edit-task-${item.id}`}
              onClick={() => onEditTask(item.id, selectedDate)}
              aria-label={`Edit task ${item.title}`}
              className="min-w-[34px] min-h-[34px] sm:min-w-0 sm:min-h-0 p-1.5 flex items-center justify-center text-stone-400 hover:text-stone-900 dark:hover:text-stone-100 hover:bg-stone-100 dark:hover:bg-stone-800 rounded-lg transition-colors cursor-pointer focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-emerald-500"
              title="Edit task"
            >
              <Edit2 className="w-3.5 h-3.5" aria-hidden="true" />
            </button>
            <button
              type="button"
              id={isPriority ? `delete-priority-task-${item.id}` : `delete-task-${item.id}`}
              onClick={() => onDeleteTask(item.id, selectedDate)}
              aria-label={`Delete task ${item.title}`}
              className="min-w-[34px] min-h-[34px] sm:min-w-0 sm:min-h-0 p-1.5 flex items-center justify-center text-stone-400 hover:text-rose-600 dark:hover:text-rose-400 hover:bg-rose-50 dark:hover:bg-rose-950/40 rounded-lg transition-colors cursor-pointer focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-rose-500"
              title="Delete task"
            >
              <Trash2 className="w-3.5 h-3.5" aria-hidden="true" />
            </button>
          </div>
        )}
      </div>
    </div>
  );
});

DailyTaskRow.displayName = 'DailyTaskRow';
