import React from 'react';
import {
  Search,
  X,
  RotateCcw,
  CheckCircle2,
  Clock,
  AlertCircle,
  Circle,
} from 'lucide-react';
import type { SyllabusSubject, TopicStatus, TopicDifficulty } from '../../types';
import {
  hasActiveSyllabusFilters,
  type RevisionDueFilter,
  type SyllabusFilterState,
  type TopicSortOption,
} from './syllabusViewHelpers';

interface SyllabusFilterBarProps {
  subjects: SyllabusSubject[];
  filters: SyllabusFilterState;
  onChangeFilters: (patch: Partial<SyllabusFilterState>) => void;
  onResetFilters: () => void;
  matchedTopicCount: number;
  selectedTopicIds: string[];
  onClearSelection: () => void;
  onBulkUpdateStatus: (status: TopicStatus) => void;
}

export const SyllabusFilterBar: React.FC<SyllabusFilterBarProps> = ({
  subjects,
  filters,
  onChangeFilters,
  onResetFilters,
  matchedTopicCount,
  selectedTopicIds,
  onClearSelection,
  onBulkUpdateStatus,
}) => {
  const isFiltered = hasActiveSyllabusFilters(filters);

  const chapterOptions = React.useMemo(() => {
    const sourceSubjects =
      filters.subjectId === 'all'
        ? subjects
        : subjects.filter((s) => s.id === filters.subjectId);
    const list: Array<{ id: string; name: string; subjectName: string }> = [];
    for (const sub of sourceSubjects) {
      for (const chap of sub.chapters || []) {
        list.push({ id: chap.id, name: chap.name, subjectName: sub.name });
      }
    }
    return list;
  }, [subjects, filters.subjectId]);

  const selectClass =
    'min-h-[36px] px-2.5 py-1.5 rounded-lg text-xs font-medium bg-stone-50 dark:bg-stone-800 border border-stone-200 dark:border-stone-700 text-stone-700 dark:text-stone-200 focus:outline-none focus-visible:ring-2 focus-visible:ring-emerald-500/40 cursor-pointer max-w-full';

  return (
    <div className="space-y-2.5">
      <div className="rounded-xl bg-white dark:bg-stone-900 border border-stone-200/80 dark:border-stone-800 p-3">
        <div className="flex flex-col gap-2.5">
          {/* Search Row */}
          <div className="flex flex-col sm:flex-row sm:items-center gap-2">
            <div className="relative flex-1 min-w-0">
              <Search className="w-3.5 h-3.5 text-stone-400 absolute left-3 top-1/2 -translate-y-1/2 pointer-events-none" />
              <input
                type="text"
                value={filters.searchQuery}
                onChange={(e) => onChangeFilters({ searchQuery: e.target.value })}
                placeholder="Search subjects, chapters, topics, or notes..."
                aria-label="Search syllabus topics"
                className="w-full min-h-[38px] pl-9 pr-8 py-1.5 rounded-lg text-xs bg-stone-50 dark:bg-stone-800 border border-stone-200 dark:border-stone-700 text-stone-900 dark:text-stone-100 placeholder:text-stone-400 focus:outline-none focus-visible:ring-2 focus-visible:ring-emerald-500/40"
              />
              {filters.searchQuery && (
                <button
                  type="button"
                  onClick={() => onChangeFilters({ searchQuery: '' })}
                  aria-label="Clear search"
                  className="absolute right-2 top-1/2 -translate-y-1/2 p-1 text-stone-400 hover:text-stone-600 dark:hover:text-stone-200 cursor-pointer"
                >
                  <X className="w-3.5 h-3.5" />
                </button>
              )}
            </div>

            <div className="flex items-center justify-between sm:justify-end gap-2 shrink-0 text-xs">
              <span className="text-stone-500 dark:text-stone-400 tabular-nums whitespace-nowrap">
                {matchedTopicCount} {matchedTopicCount === 1 ? 'topic' : 'topics'}
              </span>
              {isFiltered && (
                <button
                  type="button"
                  onClick={onResetFilters}
                  className="min-h-[36px] px-2.5 py-1 rounded-lg text-xs font-medium text-stone-600 dark:text-stone-300 hover:bg-stone-100 dark:hover:bg-stone-800 transition-colors inline-flex items-center gap-1 whitespace-nowrap shrink-0 cursor-pointer"
                >
                  <RotateCcw className="w-3 h-3" />
                  <span>Reset</span>
                </button>
              )}
            </div>
          </div>

          {/* Filter & Sort Row */}
          <div className="grid grid-cols-2 sm:flex sm:flex-wrap items-center gap-2">
            <select
              value={filters.subjectId}
              onChange={(e) =>
                onChangeFilters({ subjectId: e.target.value, chapterId: 'all' })
              }
              aria-label="Filter by subject"
              className={`${selectClass} sm:max-w-[160px]`}
            >
              <option value="all">All Subjects</option>
              {subjects.map((sub) => (
                <option key={sub.id} value={sub.id}>
                  {sub.name}
                </option>
              ))}
            </select>

            <select
              value={filters.chapterId}
              onChange={(e) => onChangeFilters({ chapterId: e.target.value })}
              aria-label="Filter by chapter"
              className={`${selectClass} sm:max-w-[170px]`}
            >
              <option value="all">All Chapters</option>
              {chapterOptions.map((ch) => (
                <option key={ch.id} value={ch.id}>
                  {filters.subjectId === 'all' ? `${ch.subjectName} — ${ch.name}` : ch.name}
                </option>
              ))}
            </select>

            <select
              value={filters.status}
              onChange={(e) =>
                onChangeFilters({ status: e.target.value as 'all' | TopicStatus })
              }
              aria-label="Filter by status"
              className={selectClass}
            >
              <option value="all">All Status</option>
              <option value="not_started">Not Started</option>
              <option value="in_progress">In Progress</option>
              <option value="completed">Completed</option>
              <option value="needs_revision">Needs Revision</option>
            </select>

            <select
              value={filters.difficulty}
              onChange={(e) =>
                onChangeFilters({ difficulty: e.target.value as 'all' | TopicDifficulty })
              }
              aria-label="Filter by difficulty"
              className={selectClass}
            >
              <option value="all">All Difficulty</option>
              <option value="easy">Easy</option>
              <option value="medium">Medium</option>
              <option value="hard">Hard</option>
            </select>

            <select
              value={filters.revisionDue}
              onChange={(e) =>
                onChangeFilters({ revisionDue: e.target.value as RevisionDueFilter })
              }
              aria-label="Filter by revision due state"
              className={selectClass}
            >
              <option value="all">All Revisions</option>
              <option value="overdue">Overdue Rev</option>
              <option value="due_today">Due Today</option>
              <option value="upcoming">Upcoming Rev</option>
              <option value="completed">Rev Completed</option>
            </select>

            <select
              value={filters.sortBy}
              onChange={(e) =>
                onChangeFilters({ sortBy: e.target.value as TopicSortOption })
              }
              aria-label="Sort topics"
              className={`${selectClass} sm:ml-auto`}
            >
              <option value="order">Sort: Default Order</option>
              <option value="target_date">Sort: Target Date</option>
              <option value="created_at">Sort: Date Added</option>
            </select>
          </div>
        </div>
      </div>

      {/* Bulk Action Bar */}
      {selectedTopicIds.length > 0 && (
        <div
          role="region"
          aria-label="Bulk topic actions"
          className="rounded-xl bg-emerald-50 dark:bg-emerald-950/40 border border-emerald-200 dark:border-emerald-800/70 px-3.5 py-2.5 flex flex-wrap items-center justify-between gap-2"
        >
          <div className="flex items-center gap-2 text-xs font-semibold text-emerald-900 dark:text-emerald-200 tabular-nums">
            <span>{selectedTopicIds.length} selected</span>
            <button
              type="button"
              onClick={onClearSelection}
              className="text-emerald-700 dark:text-emerald-400 hover:underline font-medium cursor-pointer"
            >
              Clear
            </button>
          </div>

          <div className="flex flex-wrap items-center gap-1.5">
            <button
              type="button"
              onClick={() => onBulkUpdateStatus('completed')}
              className="min-h-[34px] px-2.5 py-1 rounded-lg text-xs font-medium bg-white dark:bg-stone-900 border border-emerald-200 dark:border-emerald-800 text-emerald-700 dark:text-emerald-300 hover:bg-emerald-100/70 dark:hover:bg-emerald-900/50 transition-colors inline-flex items-center gap-1 whitespace-nowrap cursor-pointer"
            >
              <CheckCircle2 className="w-3.5 h-3.5" />
              <span>Completed</span>
            </button>
            <button
              type="button"
              onClick={() => onBulkUpdateStatus('in_progress')}
              className="min-h-[34px] px-2.5 py-1 rounded-lg text-xs font-medium bg-white dark:bg-stone-900 border border-stone-200 dark:border-stone-700 text-sky-700 dark:text-sky-300 hover:bg-sky-50 dark:hover:bg-sky-950/50 transition-colors inline-flex items-center gap-1 whitespace-nowrap cursor-pointer"
            >
              <Clock className="w-3.5 h-3.5" />
              <span>In Progress</span>
            </button>
            <button
              type="button"
              onClick={() => onBulkUpdateStatus('needs_revision')}
              className="min-h-[34px] px-2.5 py-1 rounded-lg text-xs font-medium bg-white dark:bg-stone-900 border border-stone-200 dark:border-stone-700 text-amber-700 dark:text-amber-300 hover:bg-amber-50 dark:hover:bg-amber-950/50 transition-colors inline-flex items-center gap-1 whitespace-nowrap cursor-pointer"
            >
              <AlertCircle className="w-3.5 h-3.5" />
              <span>Needs Rev</span>
            </button>
            <button
              type="button"
              onClick={() => onBulkUpdateStatus('not_started')}
              className="min-h-[34px] px-2.5 py-1 rounded-lg text-xs font-medium bg-white dark:bg-stone-900 border border-stone-200 dark:border-stone-700 text-stone-600 dark:text-stone-300 hover:bg-stone-100 dark:hover:bg-stone-800 transition-colors inline-flex items-center gap-1 whitespace-nowrap cursor-pointer"
            >
              <Circle className="w-3.5 h-3.5" />
              <span>Not Started</span>
            </button>
          </div>
        </div>
      )}
    </div>
  );
};
