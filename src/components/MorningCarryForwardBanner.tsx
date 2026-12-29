import React, { useState, useEffect } from 'react';
import { ArrowRight, ChevronDown, ChevronUp, History, X, Check } from 'lucide-react';
import { Task } from '../types';
import { formatFriendlyDate } from '../utils/calendarUtils';

export interface MorningCarryForwardBannerProps {
  todayDate: string;
  yesterdayDate: string;
  unfinishedTasks: Task[];
  onMoveTasksToToday: (taskIds: string[]) => void;
  onDismissForToday: () => void;
}

export const MorningCarryForwardBanner: React.FC<MorningCarryForwardBannerProps> = ({
  todayDate,
  yesterdayDate,
  unfinishedTasks,
  onMoveTasksToToday,
  onDismissForToday,
}) => {
  const [isExpanded, setIsExpanded] = useState(false);
  const [selectedIds, setSelectedIds] = useState<string[]>(() => unfinishedTasks.map((t) => t.id));

  // Keep selectedIds synced when unfinishedTasks list changes
  useEffect(() => {
    setSelectedIds(unfinishedTasks.map((t) => t.id));
  }, [unfinishedTasks]);

  if (!unfinishedTasks || unfinishedTasks.length === 0) return null;

  const selectedCount = selectedIds.length;
  const friendlyYesterday = formatFriendlyDate(yesterdayDate, todayDate);

  const toggleSelect = (id: string) => {
    setSelectedIds((prev) => (prev.includes(id) ? prev.filter((item) => item !== id) : [...prev, id]));
  };

  const handleMoveSelected = () => {
    if (selectedIds.length === 0) return;
    onMoveTasksToToday(selectedIds);
  };

  const previewTitles = unfinishedTasks
    .slice(0, 2)
    .map((t) => t.title)
    .join(' · ');
  const remainingPreviewCount = Math.max(0, unfinishedTasks.length - 2);

  return (
    <section
      id="morning-carry-forward-banner"
      aria-label="Yesterday's unfinished tasks"
      className="bg-white dark:bg-stone-900 border border-stone-200 dark:border-stone-800 rounded-2xl p-4 sm:p-5 transition-colors"
    >
      <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-3">
        <div className="flex items-start gap-3 min-w-0">
          <div
            className="w-9 h-9 rounded-xl bg-amber-50 dark:bg-amber-950/40 border border-amber-200/80 dark:border-amber-900/50 text-amber-700 dark:text-amber-300 flex items-center justify-center shrink-0 mt-0.5"
            aria-hidden="true"
          >
            <History className="w-4 h-4" />
          </div>

          <div className="min-w-0">
            <div className="flex flex-wrap items-center gap-x-2 gap-y-0.5">
              <h3 className="text-sm font-bold text-stone-900 dark:text-stone-100">
                Carry forward from yesterday
              </h3>
              <span className="text-xs text-stone-500 dark:text-stone-400 tabular-nums">
                {unfinishedTasks.length} unfinished {unfinishedTasks.length === 1 ? 'task' : 'tasks'} · {friendlyYesterday}
              </span>
            </div>

            {!isExpanded && (
              <p className="mt-1 text-xs text-stone-500 dark:text-stone-400 truncate max-w-xl">
                {previewTitles}
                {remainingPreviewCount > 0 ? ` · +${remainingPreviewCount} more` : ''}
              </p>
            )}
          </div>
        </div>

        <div className="flex items-center gap-2 shrink-0 flex-wrap sm:flex-nowrap">
          <button
            type="button"
            onClick={() => setIsExpanded((prev) => !prev)}
            className="min-h-[38px] sm:min-h-[34px] inline-flex items-center gap-1.5 px-3 py-2 rounded-xl text-xs font-semibold text-stone-700 dark:text-stone-300 bg-stone-100 hover:bg-stone-200 dark:bg-stone-800 dark:hover:bg-stone-700 border border-stone-200/80 dark:border-stone-700/80 transition-all duration-150 ease-out active:scale-95 cursor-pointer whitespace-nowrap shrink-0"
          >
            <span>{isExpanded ? 'Hide list' : 'Pick tasks'}</span>
            {isExpanded ? <ChevronUp className="w-3.5 h-3.5" /> : <ChevronDown className="w-3.5 h-3.5" />}
          </button>

          <button
            id="carry-forward-move-btn"
            type="button"
            disabled={selectedCount === 0}
            onClick={handleMoveSelected}
            className="min-h-[38px] sm:min-h-[34px] inline-flex items-center gap-1.5 px-3.5 py-2 rounded-xl text-xs font-semibold bg-emerald-600 hover:bg-emerald-700 disabled:opacity-50 disabled:cursor-not-allowed text-white transition-all duration-150 ease-out active:scale-95 cursor-pointer whitespace-nowrap shrink-0 tabular-nums"
          >
            <span>
              {selectedCount === unfinishedTasks.length
                ? `Move All to Today (${selectedCount})`
                : `Move Selected (${selectedCount})`}
            </span>
            <ArrowRight className="w-3.5 h-3.5" />
          </button>

          <button
            type="button"
            onClick={onDismissForToday}
            className="min-w-[38px] min-h-[38px] sm:min-w-[34px] sm:min-h-[34px] flex items-center justify-center rounded-xl text-stone-400 hover:text-stone-700 dark:hover:text-stone-200 hover:bg-stone-100 dark:hover:bg-stone-800 transition-all duration-150 ease-out active:scale-95 cursor-pointer shrink-0"
            title="Dismiss for today"
            aria-label="Dismiss carry-forward prompt for today"
          >
            <X className="w-4 h-4" />
          </button>
        </div>
      </div>

      {isExpanded && (
        <div className="mt-3.5 pt-3.5 border-t border-stone-200/80 dark:border-stone-800 space-y-1.5">
          <div className="flex items-center justify-between text-xs text-stone-500 dark:text-stone-400 pb-1">
            <span>Choose which unfinished tasks to bring into today&apos;s schedule</span>
            <button
              type="button"
              onClick={() =>
                setSelectedIds(
                  selectedCount === unfinishedTasks.length ? [] : unfinishedTasks.map((t) => t.id)
                )
              }
              className="font-semibold text-stone-700 dark:text-stone-300 hover:underline cursor-pointer"
            >
              {selectedCount === unfinishedTasks.length ? 'Clear selection' : 'Select all'}
            </button>
          </div>

          <ul className="divide-y divide-stone-100 dark:divide-stone-800/80">
            {unfinishedTasks.map((task) => {
              const checked = selectedIds.includes(task.id);
              return (
                <li key={task.id}>
                  <button
                    type="button"
                    onClick={() => toggleSelect(task.id)}
                    className="w-full py-2 px-2 rounded-lg flex items-center justify-between gap-3 text-left hover:bg-stone-50 dark:hover:bg-stone-800/60 transition-colors cursor-pointer"
                  >
                    <div className="flex items-center gap-2.5 min-w-0">
                      <span
                        className={`w-4 h-4 rounded-md border flex items-center justify-center shrink-0 transition-colors ${
                          checked
                            ? 'bg-emerald-600 border-emerald-600 text-white'
                            : 'border-stone-300 dark:border-stone-600 bg-white dark:bg-stone-900'
                        }`}
                        aria-hidden="true"
                      >
                        {checked && <Check className="w-3 h-3 stroke-[3]" />}
                      </span>
                      <span className="text-xs font-medium text-stone-800 dark:text-stone-200 truncate">
                        {task.title}
                      </span>
                    </div>
                    <div className="flex items-center gap-1.5 text-[11px] text-stone-500 dark:text-stone-400 shrink-0 tabular-nums">
                      <span>{task.category}</span>
                      {task.duration && (
                        <>
                          <span aria-hidden="true">·</span>
                          <span>{task.duration}</span>
                        </>
                      )}
                    </div>
                  </button>
                </li>
              );
            })}
          </ul>
        </div>
      )}
    </section>
  );
};
