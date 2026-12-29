import React, { useState, useEffect } from 'react';
import { Plus, StickyNote, Check, ChevronDown, ChevronUp, Trash2, Edit2 } from 'lucide-react';
import type { TaskCategory } from '../../types';
import { storageService } from '../../services/storageService';
import { getCurrentIST } from '../../utils/timeUtils';
import { countDailyNoteLines } from '../../utils/todayExecution';

export interface TodayQuickCaptureBarProps {
  todayDate: string;
  userId?: string;
  userCategories: Array<{ id: string; name: string; icon?: string }>;
  onTaskCreated: () => void;
}

const DURATION_OPTIONS = ['', '25 min', '45 min', '60 min', '90 min'];

export const TodayQuickCaptureBar: React.FC<TodayQuickCaptureBarProps> = React.memo(({
  todayDate,
  userId,
  userCategories,
  onTaskCreated,
}) => {
  const [mode, setMode] = useState<'task' | 'note'>('task');
  const [taskTitle, setTaskTitle] = useState('');
  const [taskCategory, setTaskCategory] = useState<TaskCategory>(() =>
    (userCategories[0]?.name || 'Personal Learning') as TaskCategory
  );
  const [taskDuration, setTaskDuration] = useState('');

  const [noteInput, setNoteInput] = useState('');
  const [savedNotes, setSavedNotes] = useState<string>(() =>
    storageService.getDailyNotes(todayDate, userId)
  );
  const [isNotesOpen, setIsNotesOpen] = useState(false);
  const [isEditingFullNote, setIsEditingFullNote] = useState(false);
  const [fullNoteDraft, setFullNoteDraft] = useState('');
  const [confirmClear, setConfirmClear] = useState(false);
  const [feedback, setFeedback] = useState<string | null>(null);
  const [error, setError] = useState<string | null>(null);

  useEffect(() => {
    if (userCategories.length > 0 && !userCategories.some((c) => c.name === taskCategory)) {
      setTaskCategory(userCategories[0].name as TaskCategory);
    }
  }, [userCategories, taskCategory]);

  useEffect(() => {
    setSavedNotes(storageService.getDailyNotes(todayDate, userId));
  }, [todayDate, userId]);

  useEffect(() => {
    const handleNotesUpdated = (e: any) => {
      if (!e?.detail?.date || e.detail.date === todayDate) {
        setSavedNotes(storageService.getDailyNotes(todayDate, userId));
      }
    };
    window.addEventListener('habits:daily_notes_updated', handleNotesUpdated);
    return () => window.removeEventListener('habits:daily_notes_updated', handleNotesUpdated);
  }, [todayDate, userId]);

  useEffect(() => {
    if (!feedback) return;
    const timer = setTimeout(() => setFeedback(null), 2600);
    return () => clearTimeout(timer);
  }, [feedback]);

  const noteLineCount = countDailyNoteLines(savedNotes);

  const handleTaskSubmit = (e: React.FormEvent) => {
    e.preventDefault();
    setError(null);
    const trimmed = taskTitle.trim();
    if (!trimmed) {
      setError('Enter a task title first.');
      return;
    }

    storageService.saveTask({
      userId,
      title: trimmed,
      category: taskCategory,
      date: todayDate,
      ...(taskDuration ? { duration: taskDuration } : {}),
      completed: false,
    });

    setTaskTitle('');
    setTaskDuration('');
    setFeedback('Task added to Today');
    onTaskCreated();
  };

  const handleNoteSubmit = (e: React.FormEvent) => {
    e.preventDefault();
    setError(null);
    const trimmed = noteInput.trim();
    if (!trimmed) {
      setError('Write a note line before saving.');
      return;
    }

    const timeLabel = getCurrentIST().timeStr;
    const nextNotes = storageService.appendDailyNote(todayDate, trimmed, userId, timeLabel);
    setSavedNotes(nextNotes);
    setNoteInput('');
    setFeedback('Note saved for today');
  };

  const handleStartEditFullNote = () => {
    setFullNoteDraft(savedNotes);
    setIsEditingFullNote(true);
    setIsNotesOpen(true);
  };

  const handleSaveFullNote = () => {
    storageService.saveDailyNotes(todayDate, fullNoteDraft, userId);
    const effectiveUserId = userId || storageService.getAuthenticatedUserId();
    if (effectiveUserId && effectiveUserId !== 'usr_default') {
      void storageService.syncDailyNotesToServer(effectiveUserId, todayDate, fullNoteDraft);
    }
    setSavedNotes(fullNoteDraft);
    setIsEditingFullNote(false);
    setFeedback('Notes updated');
  };

  const handleClearNotes = () => {
    storageService.saveDailyNotes(todayDate, '', userId);
    const effectiveUserId = userId || storageService.getAuthenticatedUserId();
    if (effectiveUserId && effectiveUserId !== 'usr_default') {
      void storageService.syncDailyNotesToServer(effectiveUserId, todayDate, '');
    }
    setSavedNotes('');
    setFullNoteDraft('');
    setConfirmClear(false);
    setIsEditingFullNote(false);
    setIsNotesOpen(false);
    setFeedback('Notes cleared');
  };

  return (
    <section
      id="today-quick-capture"
      aria-label="Quick capture bar"
      className="bg-white dark:bg-stone-900 border border-stone-200/80 dark:border-stone-800 rounded-2xl p-4 sm:p-4.5 shadow-2xs space-y-3"
    >
      <div className="flex items-center justify-between gap-2 flex-wrap">
        {/* Functional segmented mode toggle */}
        <div
          role="tablist"
          aria-label="Quick capture type"
          className="inline-flex items-center p-1 bg-stone-100 dark:bg-stone-800/80 rounded-xl text-xs font-semibold shrink-0"
        >
          <button
            type="button"
            role="tab"
            id="quick-capture-tab-task"
            aria-selected={mode === 'task'}
            onClick={() => {
              setMode('task');
              setError(null);
            }}
            className={`min-h-[36px] sm:min-h-[32px] px-3 py-1 rounded-lg inline-flex items-center gap-1.5 transition-colors cursor-pointer whitespace-nowrap ${
              mode === 'task'
                ? 'bg-white dark:bg-stone-900 text-stone-900 dark:text-stone-100 shadow-2xs'
                : 'text-stone-600 dark:text-stone-400 hover:text-stone-900 dark:hover:text-stone-100'
            }`}
          >
            <Plus className="w-3.5 h-3.5" aria-hidden="true" />
            <span>Task</span>
          </button>
          <button
            type="button"
            role="tab"
            id="quick-capture-tab-note"
            aria-selected={mode === 'note'}
            onClick={() => {
              setMode('note');
              setError(null);
            }}
            className={`min-h-[36px] sm:min-h-[32px] px-3 py-1 rounded-lg inline-flex items-center gap-1.5 transition-colors cursor-pointer whitespace-nowrap ${
              mode === 'note'
                ? 'bg-white dark:bg-stone-900 text-stone-900 dark:text-stone-100 shadow-2xs'
                : 'text-stone-600 dark:text-stone-400 hover:text-stone-900 dark:hover:text-stone-100'
            }`}
          >
            <StickyNote className="w-3.5 h-3.5" aria-hidden="true" />
            <span>Note</span>
          </button>
        </div>

        {/* Status feedback or saved note toggle */}
        <div className="flex items-center gap-3 text-xs">
          {feedback && (
            <span className="inline-flex items-center gap-1 font-semibold text-emerald-700 dark:text-emerald-400 whitespace-nowrap">
              <Check className="w-3.5 h-3.5" aria-hidden="true" />
              <span>{feedback}</span>
            </span>
          )}
          {mode === 'note' && noteLineCount > 0 && (
            <button
              type="button"
              onClick={() => setIsNotesOpen((prev) => !prev)}
              className="min-h-[36px] sm:min-h-0 inline-flex items-center gap-1 font-semibold text-stone-600 dark:text-stone-400 hover:text-stone-900 dark:hover:text-stone-100 cursor-pointer whitespace-nowrap tabular-nums"
            >
              <span>{noteLineCount} {noteLineCount === 1 ? 'line' : 'lines'} saved</span>
              {isNotesOpen ? (
                <ChevronUp className="w-3.5 h-3.5" aria-hidden="true" />
              ) : (
                <ChevronDown className="w-3.5 h-3.5" aria-hidden="true" />
              )}
            </button>
          )}
        </div>
      </div>

      {mode === 'task' ? (
        <form onSubmit={handleTaskSubmit} className="flex flex-col sm:flex-row gap-2">
          <input
            id="quick-capture-task-input"
            type="text"
            value={taskTitle}
            onChange={(e) => {
              setTaskTitle(e.target.value);
              if (error) setError(null);
            }}
            placeholder="Quick-add a task for today..."
            aria-label="Quick add task title"
            className="flex-1 min-w-0 min-h-[44px] sm:min-h-[40px] px-3.5 text-sm sm:text-xs bg-stone-50 dark:bg-stone-800/70 border border-stone-200 dark:border-stone-700 rounded-xl text-stone-900 dark:text-stone-100 placeholder:text-stone-400 dark:placeholder:text-stone-500 focus:outline-none focus:ring-2 focus:ring-emerald-500/40 focus:border-emerald-500"
          />

          <div className="flex items-center gap-2">
            <select
              aria-label="Quick task category"
              value={taskCategory}
              onChange={(e) => setTaskCategory(e.target.value as TaskCategory)}
              className="flex-1 sm:flex-none sm:max-w-[160px] min-h-[44px] sm:min-h-[40px] px-2.5 text-xs bg-stone-50 dark:bg-stone-800/70 border border-stone-200 dark:border-stone-700 rounded-xl text-stone-700 dark:text-stone-200 focus:outline-none focus:ring-2 focus:ring-emerald-500/40 cursor-pointer"
            >
              {userCategories.map((c) => (
                <option key={c.id} value={c.name}>
                  {c.name}
                </option>
              ))}
            </select>

            <select
              aria-label="Quick task duration"
              value={taskDuration}
              onChange={(e) => setTaskDuration(e.target.value)}
              className="w-[88px] shrink-0 min-h-[44px] sm:min-h-[40px] px-2 text-xs bg-stone-50 dark:bg-stone-800/70 border border-stone-200 dark:border-stone-700 rounded-xl text-stone-700 dark:text-stone-200 focus:outline-none focus:ring-2 focus:ring-emerald-500/40 cursor-pointer"
            >
              {DURATION_OPTIONS.map((opt) => (
                <option key={opt || 'none'} value={opt}>
                  {opt || 'No time'}
                </option>
              ))}
            </select>

            <button
              type="submit"
              id="quick-capture-task-submit"
              className="min-h-[44px] sm:min-h-[40px] px-4 rounded-xl text-xs font-bold bg-emerald-600 hover:bg-emerald-700 text-white transition-all duration-150 ease-out active:scale-95 cursor-pointer whitespace-nowrap shrink-0"
            >
              Add Task
            </button>
          </div>
        </form>
      ) : (
        <div className="space-y-2.5">
          <form onSubmit={handleNoteSubmit} className="flex flex-col sm:flex-row gap-2">
            <input
              id="quick-capture-note-input"
              type="text"
              value={noteInput}
              onChange={(e) => {
                setNoteInput(e.target.value);
                if (error) setError(null);
              }}
              placeholder="Capture a quick note, formula, or reminder for today..."
              aria-label="Quick capture note"
              className="flex-1 min-w-0 min-h-[44px] sm:min-h-[40px] px-3.5 text-sm sm:text-xs bg-stone-50 dark:bg-stone-800/70 border border-stone-200 dark:border-stone-700 rounded-xl text-stone-900 dark:text-stone-100 placeholder:text-stone-400 dark:placeholder:text-stone-500 focus:outline-none focus:ring-2 focus:ring-emerald-500/40 focus:border-emerald-500"
            />
            <button
              type="submit"
              id="quick-capture-note-submit"
              className="min-h-[44px] sm:min-h-[40px] px-4 rounded-xl text-xs font-bold bg-stone-900 dark:bg-stone-100 hover:bg-stone-800 dark:hover:bg-white text-white dark:text-stone-950 transition-all duration-150 ease-out active:scale-95 cursor-pointer whitespace-nowrap shrink-0"
            >
              Save Note
            </button>
          </form>

          {isNotesOpen && (
            <div className="pt-2.5 border-t border-stone-100 dark:border-stone-800 space-y-2">
              {isEditingFullNote ? (
                <div className="space-y-2">
                  <textarea
                    aria-label="Edit today's notes"
                    value={fullNoteDraft}
                    onChange={(e) => setFullNoteDraft(e.target.value)}
                    rows={4}
                    className="w-full p-3 text-xs bg-stone-50 dark:bg-stone-800/70 border border-stone-200 dark:border-stone-700 rounded-xl text-stone-800 dark:text-stone-100 focus:outline-none focus:ring-2 focus:ring-emerald-500/40 resize-y font-mono leading-relaxed"
                  />
                  <div className="flex items-center justify-end gap-2">
                    <button
                      type="button"
                      onClick={() => setIsEditingFullNote(false)}
                      className="min-h-[38px] px-3 rounded-lg text-xs font-semibold text-stone-600 dark:text-stone-300 hover:bg-stone-100 dark:hover:bg-stone-800 cursor-pointer"
                    >
                      Cancel
                    </button>
                    <button
                      type="button"
                      onClick={handleSaveFullNote}
                      className="min-h-[38px] px-3.5 rounded-lg text-xs font-bold bg-emerald-600 hover:bg-emerald-700 text-white cursor-pointer"
                    >
                      Save Changes
                    </button>
                  </div>
                </div>
              ) : (
                <>
                  <pre className="whitespace-pre-wrap break-words text-xs text-stone-700 dark:text-stone-300 font-sans leading-relaxed max-h-40 overflow-y-auto">
                    {savedNotes}
                  </pre>
                  <div className="flex items-center justify-end gap-2 pt-1">
                    <button
                      type="button"
                      onClick={handleStartEditFullNote}
                      className="min-h-[34px] px-2.5 rounded-lg text-xs font-semibold text-stone-600 dark:text-stone-400 hover:text-stone-900 dark:hover:text-stone-100 hover:bg-stone-100 dark:hover:bg-stone-800 inline-flex items-center gap-1 cursor-pointer"
                    >
                      <Edit2 className="w-3 h-3" aria-hidden="true" />
                      <span>Edit</span>
                    </button>
                    {confirmClear ? (
                      <div className="inline-flex items-center gap-1.5 text-xs">
                        <span className="text-rose-600 dark:text-rose-400 font-semibold">Clear all?</span>
                        <button
                          type="button"
                          onClick={handleClearNotes}
                          className="min-h-[34px] px-2.5 rounded-lg bg-rose-600 text-white font-bold hover:bg-rose-700 cursor-pointer"
                        >
                          Clear
                        </button>
                        <button
                          type="button"
                          onClick={() => setConfirmClear(false)}
                          className="min-h-[34px] px-2.5 rounded-lg bg-stone-100 dark:bg-stone-800 text-stone-700 dark:text-stone-300 font-semibold cursor-pointer"
                        >
                          Keep
                        </button>
                      </div>
                    ) : (
                      <button
                        type="button"
                        onClick={() => setConfirmClear(true)}
                        className="min-h-[34px] px-2.5 rounded-lg text-xs font-semibold text-stone-500 hover:text-rose-600 dark:text-stone-400 dark:hover:text-rose-400 hover:bg-rose-50 dark:hover:bg-rose-950/30 inline-flex items-center gap-1 cursor-pointer"
                      >
                        <Trash2 className="w-3 h-3" aria-hidden="true" />
                        <span>Clear</span>
                      </button>
                    )}
                  </div>
                </>
              )}
            </div>
          )}
        </div>
      )}

      {error && (
        <p role="alert" className="text-xs font-medium text-rose-600 dark:text-rose-400">
          {error}
        </p>
      )}
    </section>
  );
});

TodayQuickCaptureBar.displayName = 'TodayQuickCaptureBar';
