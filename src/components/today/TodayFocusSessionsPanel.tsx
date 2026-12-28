import React, { useState } from 'react';
import { Clock, Plus, Edit2, Trash2, X } from 'lucide-react';
import type { DailySummaryItem, FocusSession, TaskCategory } from '../../types';
import { storageService } from '../../services/storageService';
import {
  buildManualFocusSession,
  extractISTTimeHHMM,
  formatHoursMinutes,
} from '../../utils/todayExecution';

export interface TodayFocusSessionsPanelProps {
  todayDate: string;
  sessions: FocusSession[];
  todayItems: DailySummaryItem[];
  userCategories: Array<{ id: string; name: string; icon?: string }>;
  onSessionsChanged: () => void;
}

const DURATION_PRESETS = [25, 45, 60, 90];

export const TodayFocusSessionsPanel: React.FC<TodayFocusSessionsPanelProps> = React.memo(({
  todayDate,
  sessions,
  todayItems,
  userCategories,
  onSessionsChanged,
}) => {
  const [isFormOpen, setIsFormOpen] = useState(false);
  const [editingSession, setEditingSession] = useState<FocusSession | null>(null);
  const [confirmDeleteId, setConfirmDeleteId] = useState<string | null>(null);

  const [linkedItemId, setLinkedItemId] = useState('');
  const [title, setTitle] = useState('');
  const [date, setDate] = useState(todayDate);
  const [durationMinutes, setDurationMinutes] = useState('45');
  const [startTime, setStartTime] = useState('');
  const [category, setCategory] = useState<TaskCategory>(
    () => (userCategories[0]?.name || 'Personal Learning') as TaskCategory
  );
  const [notes, setNotes] = useState('');
  const [formError, setFormError] = useState<string | null>(null);

  const sortedSessions = [...sessions].sort((a, b) => {
    const aTime = a.completedAt || a.startedAt || '';
    const bTime = b.completedAt || b.startedAt || '';
    return bTime.localeCompare(aTime);
  });

  const resetForm = () => {
    setEditingSession(null);
    setLinkedItemId('');
    setTitle('');
    setDate(todayDate);
    setDurationMinutes('45');
    setStartTime('');
    setCategory((userCategories[0]?.name || 'Personal Learning') as TaskCategory);
    setNotes('');
    setFormError(null);
  };

  const openAddForm = () => {
    resetForm();
    setIsFormOpen(true);
  };

  const openEditForm = (session: FocusSession) => {
    setEditingSession(session);
    setLinkedItemId(session.taskId || '');
    setTitle(session.taskTitle || '');
    setDate(session.date || todayDate);
    setDurationMinutes(String(Math.max(1, Math.round((session.actualSecondsSpent || 60) / 60))));
    setStartTime(extractISTTimeHHMM(session.startedAt));
    setCategory((session.taskCategory || userCategories[0]?.name || 'Personal Learning') as TaskCategory);
    setNotes(session.notes || '');
    setFormError(null);
    setIsFormOpen(true);
    setConfirmDeleteId(null);
  };

  const handleLinkedItemChange = (nextId: string) => {
    setLinkedItemId(nextId);
    const matched = todayItems.find((item) => item.id === nextId);
    if (matched) {
      setTitle(matched.title);
      setCategory(matched.category);
    }
  };

  const handleSubmit = (e: React.FormEvent) => {
    e.preventDefault();
    setFormError(null);

    const linkedItem = linkedItemId
      ? todayItems.find((item) => item.id === linkedItemId) || null
      : null;

    const result = buildManualFocusSession(
      {
        title,
        date,
        durationMinutes: parseFloat(durationMinutes),
        startTime: startTime || undefined,
        category,
        notes,
        linkedItem: editingSession && linkedItemId === editingSession.taskId ? null : linkedItem,
      },
      todayDate,
      editingSession
    );

    if (result.error || !result.session) {
      setFormError(result.error || 'Unable to save session.');
      return;
    }

    if (editingSession) {
      storageService.updateFocusSession(editingSession.id, result.session);
    } else {
      storageService.saveFocusSession(result.session);
    }

    setIsFormOpen(false);
    resetForm();
    onSessionsChanged();
  };

  const handleConfirmDelete = (id: string) => {
    storageService.deleteFocusSession(id);
    setConfirmDeleteId(null);
    if (editingSession?.id === id) {
      setIsFormOpen(false);
      resetForm();
    }
    onSessionsChanged();
  };

  const totalMinutes = Math.round(
    sessions.reduce((sum, s) => sum + (s.actualSecondsSpent || 0), 0) / 60
  );

  return (
    <section
      id="today-focus-sessions-panel"
      aria-label="Focus sessions logged today"
      className="bg-white dark:bg-stone-900 border border-stone-200/80 dark:border-stone-800 rounded-2xl p-4 sm:p-5 shadow-2xs space-y-3"
    >
      <div className="flex items-center justify-between gap-3">
        <div className="min-w-0">
          <h2 className="text-sm font-bold text-stone-900 dark:text-stone-100 flex items-center gap-1.5">
            <Clock className="w-4 h-4 text-stone-500 dark:text-stone-400 shrink-0" aria-hidden="true" />
            <span>Today&apos;s Focus Sessions</span>
          </h2>
          <p className="text-xs text-stone-500 dark:text-stone-400 tabular-nums mt-0.5">
            {sessions.length} {sessions.length === 1 ? 'session' : 'sessions'} · {formatHoursMinutes(totalMinutes)} logged
          </p>
        </div>

        <button
          type="button"
          id="today-add-manual-session-btn"
          onClick={() => (isFormOpen && !editingSession ? setIsFormOpen(false) : openAddForm())}
          className="min-h-[40px] sm:min-h-[34px] inline-flex items-center gap-1.5 px-3 rounded-xl text-xs font-bold bg-stone-900 dark:bg-stone-100 hover:bg-stone-800 dark:hover:bg-white text-white dark:text-stone-950 transition-colors cursor-pointer whitespace-nowrap shrink-0"
        >
          {isFormOpen && !editingSession ? (
            <>
              <X className="w-3.5 h-3.5" aria-hidden="true" />
              <span>Close</span>
            </>
          ) : (
            <>
              <Plus className="w-3.5 h-3.5" aria-hidden="true" />
              <span>Log Session</span>
            </>
          )}
        </button>
      </div>

      {/* Add / Edit Manual Session Form */}
      {isFormOpen && (
        <form
          onSubmit={handleSubmit}
          id="today-manual-session-form"
          className="pt-3 border-t border-stone-100 dark:border-stone-800 space-y-3"
        >
          <div className="flex items-center justify-between">
            <span className="text-xs font-bold text-stone-800 dark:text-stone-200">
              {editingSession ? 'Edit Focus Session' : 'Log Manual Session'}
            </span>
            <button
              type="button"
              onClick={() => {
                setIsFormOpen(false);
                resetForm();
              }}
              className="text-xs font-semibold text-stone-500 hover:text-stone-800 dark:hover:text-stone-200 cursor-pointer"
            >
              Cancel
            </button>
          </div>

          {!editingSession && todayItems.length > 0 && (
            <div className="space-y-1">
              <label
                htmlFor="manual-session-link"
                className="block text-[11px] font-semibold text-stone-600 dark:text-stone-400"
              >
                Link to today&apos;s task or habit (optional)
              </label>
              <select
                id="manual-session-link"
                value={linkedItemId}
                onChange={(e) => handleLinkedItemChange(e.target.value)}
                className="w-full min-h-[44px] sm:min-h-[38px] px-3 text-xs bg-stone-50 dark:bg-stone-800 border border-stone-200 dark:border-stone-700 rounded-xl text-stone-800 dark:text-stone-100 cursor-pointer"
              >
                <option value="">Standalone study session</option>
                {todayItems.map((item) => (
                  <option key={item.id} value={item.id}>
                    {item.title} ({item.category})
                  </option>
                ))}
              </select>
            </div>
          )}

          <div className="space-y-1">
            <label
              htmlFor="manual-session-title"
              className="block text-[11px] font-semibold text-stone-600 dark:text-stone-400"
            >
              Session title
            </label>
            <input
              id="manual-session-title"
              type="text"
              value={title}
              onChange={(e) => setTitle(e.target.value)}
              placeholder="e.g. Algebra practice set"
              required
              className="w-full min-h-[44px] sm:min-h-[38px] px-3 text-sm sm:text-xs bg-stone-50 dark:bg-stone-800 border border-stone-200 dark:border-stone-700 rounded-xl text-stone-900 dark:text-stone-100 placeholder:text-stone-400 focus:outline-none focus:ring-2 focus:ring-emerald-500/40"
            />
          </div>

          <div className="grid grid-cols-2 sm:grid-cols-3 gap-2">
            <div className="space-y-1">
              <label
                htmlFor="manual-session-duration"
                className="block text-[11px] font-semibold text-stone-600 dark:text-stone-400"
              >
                Minutes
              </label>
              <input
                id="manual-session-duration"
                type="number"
                min={1}
                max={720}
                step={1}
                value={durationMinutes}
                onChange={(e) => setDurationMinutes(e.target.value)}
                required
                className="w-full min-h-[44px] sm:min-h-[38px] px-3 text-sm sm:text-xs font-mono tabular-nums bg-stone-50 dark:bg-stone-800 border border-stone-200 dark:border-stone-700 rounded-xl text-stone-900 dark:text-stone-100 focus:outline-none focus:ring-2 focus:ring-emerald-500/40"
              />
            </div>
            <div className="space-y-1">
              <label
                htmlFor="manual-session-start"
                className="block text-[11px] font-semibold text-stone-600 dark:text-stone-400"
              >
                Start time
              </label>
              <input
                id="manual-session-start"
                type="time"
                value={startTime}
                onChange={(e) => setStartTime(e.target.value)}
                className="w-full min-h-[44px] sm:min-h-[38px] px-3 text-xs font-mono bg-stone-50 dark:bg-stone-800 border border-stone-200 dark:border-stone-700 rounded-xl text-stone-900 dark:text-stone-100 focus:outline-none focus:ring-2 focus:ring-emerald-500/40"
              />
            </div>
            <div className="col-span-2 sm:col-span-1 space-y-1">
              <label
                htmlFor="manual-session-date"
                className="block text-[11px] font-semibold text-stone-600 dark:text-stone-400"
              >
                Date
              </label>
              <input
                id="manual-session-date"
                type="date"
                max={todayDate}
                value={date}
                onChange={(e) => setDate(e.target.value)}
                className="w-full min-h-[44px] sm:min-h-[38px] px-3 text-xs font-mono bg-stone-50 dark:bg-stone-800 border border-stone-200 dark:border-stone-700 rounded-xl text-stone-900 dark:text-stone-100 focus:outline-none focus:ring-2 focus:ring-emerald-500/40"
              />
            </div>
          </div>

          <div className="flex items-center gap-1.5">
            {DURATION_PRESETS.map((mins) => (
              <button
                key={mins}
                type="button"
                onClick={() => setDurationMinutes(String(mins))}
                className={`flex-1 min-h-[36px] sm:min-h-[30px] rounded-lg text-xs font-mono font-semibold tabular-nums border cursor-pointer transition-colors ${
                  Number(durationMinutes) === mins
                    ? 'bg-emerald-600 text-white border-emerald-600'
                    : 'bg-white dark:bg-stone-900 text-stone-600 dark:text-stone-300 border-stone-200 dark:border-stone-700 hover:bg-stone-50 dark:hover:bg-stone-800'
                }`}
              >
                {mins}m
              </button>
            ))}
          </div>

          <div className="grid grid-cols-1 sm:grid-cols-2 gap-2">
            <select
              aria-label="Session category"
              value={category}
              onChange={(e) => setCategory(e.target.value as TaskCategory)}
              className="min-h-[44px] sm:min-h-[38px] px-3 text-xs bg-stone-50 dark:bg-stone-800 border border-stone-200 dark:border-stone-700 rounded-xl text-stone-800 dark:text-stone-100 cursor-pointer"
            >
              {userCategories.map((c) => (
                <option key={c.id} value={c.name}>
                  {c.name}
                </option>
              ))}
            </select>
            <input
              type="text"
              value={notes}
              onChange={(e) => setNotes(e.target.value)}
              placeholder="Notes (optional)"
              aria-label="Session notes"
              className="min-h-[44px] sm:min-h-[38px] px-3 text-xs bg-stone-50 dark:bg-stone-800 border border-stone-200 dark:border-stone-700 rounded-xl text-stone-900 dark:text-stone-100 placeholder:text-stone-400 focus:outline-none focus:ring-2 focus:ring-emerald-500/40"
            />
          </div>

          {formError && (
            <p role="alert" className="text-xs font-medium text-rose-600 dark:text-rose-400">
              {formError}
            </p>
          )}

          <button
            type="submit"
            id="manual-session-submit-btn"
            className="w-full min-h-[44px] sm:min-h-[38px] rounded-xl text-xs font-bold bg-emerald-600 hover:bg-emerald-700 text-white transition-colors cursor-pointer"
          >
            {editingSession ? 'Update Session' : 'Save Session'}
          </button>
        </form>
      )}

      {/* Logged Sessions List */}
      {sortedSessions.length === 0 ? (
        <div className="pt-2 border-t border-stone-100 dark:border-stone-800 text-center py-4">
          <p className="text-xs text-stone-500 dark:text-stone-400">
            No focus sessions logged today yet. Start Zen Focus or log a completed session manually.
          </p>
        </div>
      ) : (
        <ul className="divide-y divide-stone-100 dark:divide-stone-800 border-t border-stone-100 dark:border-stone-800">
          {sortedSessions.map((session) => {
            const mins = Math.max(1, Math.round((session.actualSecondsSpent || 0) / 60));
            const startLabel = extractISTTimeHHMM(session.startedAt);
            const isManual = session.id.startsWith('foc_man_');
            return (
              <li
                key={session.id}
                data-testid={`today-focus-session-row-${session.id}`}
                className="py-2.5 flex items-center justify-between gap-2"
              >
                <div className="min-w-0 flex-1">
                  <p className="text-xs font-semibold text-stone-900 dark:text-stone-100 truncate">
                    {session.taskTitle || 'Focus Session'}
                  </p>
                  <p className="text-[11px] text-stone-500 dark:text-stone-400 truncate mt-0.5 tabular-nums">
                    {[
                      session.taskCategory,
                      startLabel || null,
                      isManual ? 'Manual' : 'Timer',
                    ]
                      .filter(Boolean)
                      .join(' · ')}
                  </p>
                  {Array.isArray(session.tags) && session.tags.length > 0 && (
                    <p className="text-[11px] font-medium text-emerald-700 dark:text-emerald-400 truncate mt-0.5">
                      {session.tags.map((tag) => `#${tag}`).join(' · ')}
                    </p>
                  )}
                  {session.notes && (
                    <p className="text-[11px] text-stone-500 dark:text-stone-400 italic truncate mt-0.5">
                      {session.notes}
                    </p>
                  )}
                </div>

                <div className="flex items-center gap-1 shrink-0">
                  <span className="text-xs font-mono font-bold tabular-nums text-stone-900 dark:text-stone-100 mr-1">
                    {formatHoursMinutes(mins)}
                  </span>

                  {confirmDeleteId === session.id ? (
                    <div className="inline-flex items-center gap-1">
                      <button
                        type="button"
                        onClick={() => handleConfirmDelete(session.id)}
                        className="min-h-[36px] sm:min-h-[30px] px-2.5 rounded-lg bg-rose-600 text-white text-[11px] font-bold hover:bg-rose-700 cursor-pointer"
                      >
                        Delete
                      </button>
                      <button
                        type="button"
                        onClick={() => setConfirmDeleteId(null)}
                        className="min-h-[36px] sm:min-h-[30px] px-2 rounded-lg bg-stone-100 dark:bg-stone-800 text-stone-600 dark:text-stone-300 text-[11px] font-semibold cursor-pointer"
                      >
                        Cancel
                      </button>
                    </div>
                  ) : (
                    <>
                      <button
                        type="button"
                        onClick={() => openEditForm(session)}
                        aria-label={`Edit session ${session.taskTitle}`}
                        className="min-w-[38px] min-h-[38px] sm:min-w-[32px] sm:min-h-[32px] rounded-lg flex items-center justify-center text-stone-500 hover:text-stone-900 dark:text-stone-400 dark:hover:text-stone-100 hover:bg-stone-100 dark:hover:bg-stone-800 cursor-pointer"
                      >
                        <Edit2 className="w-3.5 h-3.5" />
                      </button>
                      <button
                        type="button"
                        onClick={() => setConfirmDeleteId(session.id)}
                        aria-label={`Delete session ${session.taskTitle}`}
                        className="min-w-[38px] min-h-[38px] sm:min-w-[32px] sm:min-h-[32px] rounded-lg flex items-center justify-center text-stone-500 hover:text-rose-600 dark:text-stone-400 dark:hover:text-rose-400 hover:bg-rose-50 dark:hover:bg-rose-950/30 cursor-pointer"
                      >
                        <Trash2 className="w-3.5 h-3.5" />
                      </button>
                    </>
                  )}
                </div>
              </li>
            );
          })}
        </ul>
      )}
    </section>
  );
});

TodayFocusSessionsPanel.displayName = 'TodayFocusSessionsPanel';
