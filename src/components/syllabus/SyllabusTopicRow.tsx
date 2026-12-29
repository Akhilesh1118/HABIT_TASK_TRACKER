import React, { useState, useEffect } from 'react';
import {
  GripVertical,
  Play,
  ListTodo,
  FileText,
  Edit2,
  Trash2,
  Check,
  X,
  Clock,
  Calendar,
  RotateCcw,
} from 'lucide-react';
import type {
  SyllabusTopic,
  TopicStatus,
  TopicRevisionSchedule,
} from '../../types';
import {
  formatShortDate,
  formatStudyMinutes,
  getDifficultyMeta,
  getStatusMeta,
  getTopicRevisionState,
} from './syllabusViewHelpers';

interface SyllabusTopicRowProps {
  topic: SyllabusTopic;
  subjectName: string;
  chapterId: string;
  todayDate: string;
  linkedRevision?: TopicRevisionSchedule;
  isSelected: boolean;
  isNotesOpen: boolean;
  isDragEnabled: boolean;
  isDragging: boolean;
  isDragOver: boolean;
  onToggleSelect: (topicId: string) => void;
  onUpdateStatus: (newStatus: TopicStatus) => void;
  onInlineRename: (newName: string) => Promise<boolean>;
  onToggleRevision: (revNum: 1 | 2 | 3) => void;
  onQueueRevision: () => void;
  onStartFocus: () => void;
  onScheduleTask: () => void;
  onToggleNotes: () => void;
  onOpenEditModal: () => void;
  onDelete: () => void;
  onDragStart: (e: React.DragEvent<HTMLDivElement>) => void;
  onDragOver: (e: React.DragEvent<HTMLDivElement>) => void;
  onDragLeave: () => void;
  onDrop: (e: React.DragEvent<HTMLDivElement>) => void;
  onDragEnd: () => void;
}

export const SyllabusTopicRow: React.FC<SyllabusTopicRowProps> = React.memo(({
  topic,
  chapterId,
  todayDate,
  linkedRevision,
  isSelected,
  isNotesOpen,
  isDragEnabled,
  isDragging,
  isDragOver,
  onToggleSelect,
  onUpdateStatus,
  onInlineRename,
  onToggleRevision,
  onQueueRevision,
  onStartFocus,
  onScheduleTask,
  onToggleNotes,
  onOpenEditModal,
  onDelete,
  onDragStart,
  onDragOver,
  onDragLeave,
  onDrop,
  onDragEnd,
}) => {
  const [isRenaming, setIsRenaming] = useState(false);
  const [draftName, setDraftName] = useState(topic.name);
  const [isSavingRename, setIsSavingRename] = useState(false);

  useEffect(() => {
    setDraftName(topic.name);
  }, [topic.name]);

  const statusMeta = getStatusMeta(topic.status);
  const diffMeta = getDifficultyMeta(topic.difficulty);
  const revState = getTopicRevisionState(topic, linkedRevision, todayDate);
  const nextRevDate = linkedRevision?.nextRevisionDate || topic.nextRevisionDate;
  const isTargetOverdue =
    Boolean(topic.targetDate) &&
    topic.status !== 'completed' &&
    (topic.targetDate as string) < todayDate;
  const hasNotes = Boolean(topic.notes && topic.notes.trim().length > 0);
  const isCompleted = topic.status === 'completed';

  const commitRename = async () => {
    const trimmed = draftName.trim();
    if (!trimmed || trimmed === topic.name) {
      setDraftName(topic.name);
      setIsRenaming(false);
      return;
    }
    setIsSavingRename(true);
    try {
      const ok = await onInlineRename(trimmed);
      if (ok) {
        setIsRenaming(false);
      }
    } finally {
      setIsSavingRename(false);
    }
  };

  const revisionLabelColor =
    revState === 'overdue'
      ? 'text-rose-600 dark:text-rose-400'
      : revState === 'due_today'
      ? 'text-amber-700 dark:text-amber-400'
      : revState === 'completed'
      ? 'text-emerald-700 dark:text-emerald-400'
      : 'text-purple-700 dark:text-purple-400';

  return (
    <div
      draggable={isDragEnabled && !isRenaming}
      onDragStart={isDragEnabled && !isRenaming ? onDragStart : undefined}
      onDragOver={isDragEnabled ? onDragOver : undefined}
      onDragLeave={isDragEnabled ? onDragLeave : undefined}
      onDrop={isDragEnabled ? onDrop : undefined}
      onDragEnd={isDragEnabled ? onDragEnd : undefined}
      data-topic-id={topic.id}
      data-chapter-id={chapterId}
      className={`group transition-colors ${
        isSelected ? 'bg-emerald-50/50 dark:bg-emerald-950/25' : 'bg-white dark:bg-stone-900 hover:bg-stone-50/80 dark:hover:bg-stone-800/40'
      } ${isDragging ? 'opacity-50' : ''} ${
        isDragOver ? 'ring-2 ring-inset ring-emerald-500/70' : ''
      }`}
    >
      <div className="px-3 py-3 sm:px-4 flex flex-col md:flex-row md:items-center gap-3">
        {/* Left & Center: Checkbox, Drag Handle, Title, Inline Metadata */}
        <div className="flex items-start gap-2.5 flex-1 min-w-0">
          <div className="flex items-center gap-1 pt-0.5 shrink-0">
            {isDragEnabled && (
              <span
                className="hidden sm:inline-flex text-stone-300 dark:text-stone-600 hover:text-stone-500 dark:hover:text-stone-400 cursor-grab active:cursor-grabbing p-0.5"
                title="Drag to reorder topic in this chapter"
                aria-hidden="true"
              >
                <GripVertical className="w-3.5 h-3.5" />
              </span>
            )}
            <input
              type="checkbox"
              checked={isSelected}
              onChange={() => onToggleSelect(topic.id)}
              aria-label={`Select topic ${topic.name}`}
              className="w-4 h-4 rounded border-stone-300 dark:border-stone-600 text-emerald-600 focus:ring-emerald-500/40 cursor-pointer accent-emerald-600"
            />
          </div>

          <div className="flex-1 min-w-0">
            {/* Title / Inline Rename */}
            {isRenaming ? (
              <div className="flex items-center gap-1.5">
                <input
                  type="text"
                  value={draftName}
                  onChange={(e) => setDraftName(e.target.value)}
                  onKeyDown={(e) => {
                    if (e.key === 'Enter') {
                      e.preventDefault();
                      void commitRename();
                    } else if (e.key === 'Escape') {
                      setDraftName(topic.name);
                      setIsRenaming(false);
                    }
                  }}
                  autoFocus
                  disabled={isSavingRename}
                  aria-label="Rename topic"
                  className="flex-1 min-w-0 min-h-[32px] px-2 py-1 rounded-md text-sm font-medium bg-white dark:bg-stone-950 border border-emerald-500 text-stone-900 dark:text-stone-100 focus:outline-none focus-visible:ring-2 focus-visible:ring-emerald-500/40"
                />
                <button
                  type="button"
                  onClick={() => void commitRename()}
                  disabled={isSavingRename}
                  aria-label="Save topic name"
                  className="p-1.5 rounded-md bg-emerald-600 text-white hover:bg-emerald-700 cursor-pointer"
                >
                  <Check className="w-3.5 h-3.5" />
                </button>
                <button
                  type="button"
                  onClick={() => {
                    setDraftName(topic.name);
                    setIsRenaming(false);
                  }}
                  aria-label="Cancel rename"
                  className="p-1.5 rounded-md text-stone-500 hover:bg-stone-100 dark:hover:bg-stone-800 cursor-pointer"
                >
                  <X className="w-3.5 h-3.5" />
                </button>
              </div>
            ) : (
              <div className="flex items-center gap-2 min-w-0">
                <button
                  type="button"
                  onClick={() =>
                    onUpdateStatus(isCompleted ? 'not_started' : 'completed')
                  }
                  title={isCompleted ? 'Mark as not started' : 'Mark as completed'}
                  aria-label={isCompleted ? `Mark ${topic.name} as not started` : `Mark ${topic.name} as completed`}
                  className={`w-4 h-4 rounded-full border flex items-center justify-center shrink-0 transition-colors cursor-pointer ${
                    isCompleted
                      ? 'bg-emerald-600 border-emerald-600 text-white'
                      : topic.status === 'in_progress'
                      ? 'border-sky-500 bg-sky-50 dark:bg-sky-950/40'
                      : topic.status === 'needs_revision'
                      ? 'border-amber-500 bg-amber-50 dark:bg-amber-950/40'
                      : 'border-stone-300 dark:border-stone-600 hover:border-emerald-500'
                  }`}
                >
                  {isCompleted && <Check className="w-2.5 h-2.5 stroke-[3]" />}
                </button>

                <span
                  onDoubleClick={() => setIsRenaming(true)}
                  title="Double-click to rename topic"
                  className={`text-sm font-medium leading-snug break-words cursor-text ${
                    isCompleted
                      ? 'text-stone-400 dark:text-stone-500 line-through'
                      : 'text-stone-900 dark:text-stone-100'
                  }`}
                >
                  {topic.name}
                </span>
              </div>
            )}

            {/* Unboxed Metadata Row */}
            <div className="mt-1.5 flex flex-wrap items-center gap-x-2.5 gap-y-1 text-[11px] tabular-nums">
              <select
                value={topic.status}
                onChange={(e) => onUpdateStatus(e.target.value as TopicStatus)}
                aria-label={`Status for ${topic.name}`}
                className={`px-2 py-0.5 rounded-md border text-[11px] font-medium cursor-pointer focus:outline-none focus-visible:ring-2 focus-visible:ring-emerald-500/40 ${statusMeta.selectClass}`}
              >
                <option value="not_started">Not Started</option>
                <option value="in_progress">In Progress</option>
                <option value="completed">Completed</option>
                <option value="needs_revision">Needs Revision</option>
              </select>

              <span className={`font-medium ${diffMeta.textClass}`}>
                {diffMeta.label}
              </span>

              {topic.targetDate && (
                <>
                  <span className="text-stone-300 dark:text-stone-700" aria-hidden="true">·</span>
                  <span
                    className={`inline-flex items-center gap-1 ${
                      isTargetOverdue
                        ? 'text-rose-600 dark:text-rose-400 font-medium'
                        : 'text-stone-500 dark:text-stone-400'
                    }`}
                    title={isTargetOverdue ? 'Target date overdue' : `Target date: ${topic.targetDate}`}
                  >
                    <Calendar className="w-3 h-3" />
                    <span>{formatShortDate(topic.targetDate)}</span>
                  </span>
                </>
              )}

              {topic.studyTimeMinutes > 0 && (
                <>
                  <span className="text-stone-300 dark:text-stone-700" aria-hidden="true">·</span>
                  <span
                    className="inline-flex items-center gap-1 text-stone-500 dark:text-stone-400"
                    title="Logged focus study time"
                  >
                    <Clock className="w-3 h-3" />
                    <span>{formatStudyMinutes(topic.studyTimeMinutes)}</span>
                  </span>
                </>
              )}

              {(linkedRevision || nextRevDate) && (
                <>
                  <span className="text-stone-300 dark:text-stone-700" aria-hidden="true">·</span>
                  <span
                    className={`inline-flex items-center gap-1 font-medium ${revisionLabelColor}`}
                    title={
                      revState === 'overdue'
                        ? 'Spaced revision overdue'
                        : revState === 'due_today'
                        ? 'Revision due today'
                        : revState === 'completed'
                        ? 'Revisions completed'
                        : 'Next scheduled revision'
                    }
                  >
                    <RotateCcw className="w-3 h-3" />
                    <span>
                      {revState === 'overdue' && nextRevDate
                        ? `Overdue ${formatShortDate(nextRevDate)}`
                        : revState === 'due_today'
                        ? 'Rev Today'
                        : revState === 'upcoming' && nextRevDate
                        ? `Rev ${formatShortDate(nextRevDate)}`
                        : 'Rev Done'}
                    </span>
                  </span>
                </>
              )}
            </div>

            {/* Subtopics preview */}
            {topic.subtopics && topic.subtopics.length > 0 && (
              <p className="mt-1 text-[11px] text-stone-500 dark:text-stone-400 line-clamp-1">
                {topic.subtopics.slice(0, 3).join(' · ')}
                {topic.subtopics.length > 3 ? ` +${topic.subtopics.length - 3} more` : ''}
              </p>
            )}
          </div>
        </div>

        {/* Right: Revision Sync Toggles + Compact Actions */}
        <div className="flex flex-wrap items-center justify-between md:justify-end gap-2 shrink-0 pl-6 md:pl-0 pt-2 md:pt-0 border-t md:border-t-0 border-stone-100 dark:border-stone-800/70">
          {/* R1 / R2 / R3 toggles */}
          <div className="flex items-center gap-1 font-mono text-[10px]">
            {([1, 2, 3] as const).map((revNum) => {
              const revKey = `revision${revNum}` as 'revision1' | 'revision2' | 'revision3';
              const rev = topic[revKey];
              const isDone = Boolean(rev?.completed);
              return (
                <button
                  key={revNum}
                  type="button"
                  onClick={() => onToggleRevision(revNum)}
                  title={`Revision ${revNum}: ${isDone ? `Completed${rev?.date ? ` (${rev.date})` : ''}` : 'Click to mark complete'}`}
                  aria-label={`Toggle revision ${revNum} for ${topic.name}`}
                  aria-pressed={isDone}
                  className={`min-h-[30px] min-w-[30px] sm:min-h-[26px] sm:min-w-[28px] px-1.5 rounded-md font-semibold transition-colors cursor-pointer ${
                    isDone
                      ? 'bg-purple-600 text-white'
                      : 'bg-stone-100 dark:bg-stone-800 text-stone-500 dark:text-stone-400 hover:bg-purple-100 dark:hover:bg-purple-950/50 hover:text-purple-700 dark:hover:text-purple-300'
                  }`}
                >
                  R{revNum}
                </button>
              );
            })}

            {!linkedRevision &&
              (topic.status === 'completed' || topic.status === 'needs_revision') && (
                <button
                  type="button"
                  onClick={onQueueRevision}
                  title="Add to Spaced Revision Queue (Day 1, 3, 7, 14, 30)"
                  className="min-h-[30px] sm:min-h-[26px] px-2 rounded-md font-sans text-[10px] font-semibold bg-purple-50 dark:bg-purple-950/40 text-purple-700 dark:text-purple-300 hover:bg-purple-100 dark:hover:bg-purple-900/50 transition-colors whitespace-nowrap cursor-pointer"
                >
                  + Queue
                </button>
              )}
          </div>

          {/* Action Buttons */}
          <div className="flex items-center gap-0.5">
            <button
              type="button"
              onClick={onStartFocus}
              title="Start Focus session for this topic"
              aria-label={`Start Focus session for ${topic.name}`}
              className="min-h-[34px] sm:min-h-[30px] px-2.5 rounded-lg bg-emerald-50 hover:bg-emerald-100 dark:bg-emerald-950/50 dark:hover:bg-emerald-900/60 text-emerald-700 dark:text-emerald-300 text-xs font-semibold transition-colors inline-flex items-center gap-1 whitespace-nowrap shrink-0 cursor-pointer"
            >
              <Play className="w-3 h-3 fill-current" />
              <span>Focus</span>
            </button>

            <button
              type="button"
              onClick={onScheduleTask}
              title="Schedule as daily task"
              aria-label={`Schedule ${topic.name} as daily task`}
              className="min-w-[34px] min-h-[34px] sm:min-w-[30px] sm:min-h-[30px] rounded-lg flex items-center justify-center text-stone-400 hover:text-stone-700 dark:hover:text-stone-200 hover:bg-stone-100 dark:hover:bg-stone-800 transition-colors cursor-pointer"
            >
              <ListTodo className="w-3.5 h-3.5" />
            </button>

            {hasNotes && (
              <button
                type="button"
                onClick={onToggleNotes}
                title={isNotesOpen ? 'Hide topic notes' : 'View topic notes'}
                aria-label={isNotesOpen ? `Hide notes for ${topic.name}` : `View notes for ${topic.name}`}
                aria-expanded={isNotesOpen}
                className={`min-w-[34px] min-h-[34px] sm:min-w-[30px] sm:min-h-[30px] rounded-lg flex items-center justify-center transition-colors cursor-pointer ${
                  isNotesOpen
                    ? 'bg-amber-100 dark:bg-amber-950/50 text-amber-700 dark:text-amber-300'
                    : 'text-stone-400 hover:text-amber-700 dark:hover:text-amber-300 hover:bg-stone-100 dark:hover:bg-stone-800'
                }`}
              >
                <FileText className="w-3.5 h-3.5" />
              </button>
            )}

            <button
              type="button"
              onClick={onOpenEditModal}
              title="Edit topic details"
              aria-label={`Edit ${topic.name}`}
              className="min-w-[34px] min-h-[34px] sm:min-w-[30px] sm:min-h-[30px] rounded-lg flex items-center justify-center text-stone-400 hover:text-stone-700 dark:hover:text-stone-200 hover:bg-stone-100 dark:hover:bg-stone-800 transition-colors cursor-pointer"
            >
              <Edit2 className="w-3.5 h-3.5" />
            </button>

            <button
              type="button"
              onClick={onDelete}
              title="Delete topic"
              aria-label={`Delete ${topic.name}`}
              className="min-w-[34px] min-h-[34px] sm:min-w-[30px] sm:min-h-[30px] rounded-lg flex items-center justify-center text-stone-400 hover:text-rose-600 dark:hover:text-rose-400 hover:bg-rose-50 dark:hover:bg-rose-950/40 transition-colors cursor-pointer"
            >
              <Trash2 className="w-3.5 h-3.5" />
            </button>
          </div>
        </div>
      </div>

      {/* Expandable Notes Drawer */}
      {hasNotes && isNotesOpen && (
        <div className="px-4 py-2.5 sm:pl-11 bg-amber-50/50 dark:bg-amber-950/20 border-t border-amber-200/60 dark:border-amber-900/40 text-xs text-stone-700 dark:text-stone-300 leading-relaxed flex items-start gap-2">
          <FileText className="w-3.5 h-3.5 text-amber-600 dark:text-amber-400 shrink-0 mt-0.5" />
          <div className="min-w-0">
            <span className="font-semibold text-amber-800 dark:text-amber-300 mr-1.5">
              Notes:
            </span>
            <span className="whitespace-pre-wrap break-words">{topic.notes}</span>
          </div>
        </div>
      )}
    </div>
  );
});
