import React, { useState, useEffect } from 'react';
import { X, Plus, Trash2, Clock, Power, Repeat } from 'lucide-react';
import { Habit, TaskCategory } from '../types';
import { CATEGORY_DETAILS } from '../utils/calendarUtils';
import { formatTime12Hour } from '../utils/timeUtils';
import { storageService } from '../services/storageService';
import { CategorySelector } from './CategorySelector';

interface HabitManagerModalProps {
  isOpen: boolean;
  onClose: () => void;
  habits: Habit[];
  onSaveHabit: (habit: Omit<Habit, 'id' | 'createdAt'> & { id?: string }) => void;
  onToggleActive: (id: string) => void;
  onDeleteHabit: (id: string) => void;
  todayDate: string;
}

export const HabitManagerModal: React.FC<HabitManagerModalProps> = ({
  isOpen,
  onClose,
  habits,
  onSaveHabit,
  onToggleActive,
  onDeleteHabit,
  todayDate,
}) => {
  const [isCreating, setIsCreating] = useState(false);
  const [name, setName] = useState('');
  const [description, setDescription] = useState('');
  const [category, setCategory] = useState<TaskCategory>(
    () => storageService.getCategories()[0]?.name || 'Personal Learning'
  );
  const [frequency, setFrequency] = useState<'daily' | 'weekly'>('daily');
  const [target, setTarget] = useState('');
  const [startDate] = useState(todayDate);
  const [dueTime, setDueTime] = useState('20:00');

  useEffect(() => {
    if (!isOpen) return;
    const handleKeyDown = (e: KeyboardEvent) => {
      if (e.key === 'Escape') {
        onClose();
      }
    };
    window.addEventListener('keydown', handleKeyDown);
    return () => window.removeEventListener('keydown', handleKeyDown);
  }, [isOpen, onClose]);

  if (!isOpen) return null;

  const handleCreateSubmit = (e: React.FormEvent) => {
    e.preventDefault();
    if (!name.trim()) return;

    const currentUserId = storageService.getUser().id;
    onSaveHabit({
      userId: currentUserId,
      name: name.trim(),
      description: description.trim() || undefined,
      category,
      frequency,
      target: target.trim() || undefined,
      startDate,
      dueTime,
      active: true,
    });

    setName('');
    setDescription('');
    setTarget('');
    setDueTime('20:00');
    setIsCreating(false);
  };

  return (
    <div
      className="fixed inset-0 z-50 flex items-center justify-center p-3 sm:p-4 bg-stone-950/75 backdrop-blur-xs"
      onClick={(e) => {
        if (e.target === e.currentTarget) onClose();
      }}
    >
      <div
        id="habits-manager-modal"
        role="dialog"
        aria-modal="true"
        aria-labelledby="habits-manager-modal-title"
        className="bg-white dark:bg-stone-900 rounded-2xl max-w-2xl w-full p-4 sm:p-6 shadow-2xl border border-stone-200 dark:border-stone-800 animate-in fade-in zoom-in-95 duration-150 flex flex-col max-h-[88vh]"
      >
        {/* Header */}
        <div className="flex items-center justify-between pb-3 sm:pb-4 border-b border-stone-100 dark:border-stone-800">
          <div>
            <h3
              id="habits-manager-modal-title"
              className="text-lg sm:text-xl font-bold text-stone-900 dark:text-stone-100 tracking-tight"
            >
              Habit System
            </h3>
            <p className="text-xs text-stone-500 dark:text-stone-400 mt-0.5">
              Recurring daily and weekly habits that build your routine and activity grid
            </p>
          </div>
          <button
            type="button"
            onClick={onClose}
            aria-label="Close Habit System modal"
            className="p-2 text-stone-400 hover:text-stone-700 dark:hover:text-stone-200 hover:bg-stone-100 dark:hover:bg-stone-800 rounded-lg transition-colors cursor-pointer"
          >
            <X className="w-5 h-5" />
          </button>
        </div>

        {/* Content Area */}
        <div className="flex-1 overflow-y-auto py-4 space-y-4 pr-1">
          {/* Create Button or Form */}
          {!isCreating ? (
            <button
              id="new-habit-prompt-btn"
              onClick={() => setIsCreating(true)}
              className="w-full py-3 px-4 border-2 border-dashed border-stone-300 dark:border-stone-700 hover:border-stone-400 dark:hover:border-stone-600 rounded-xl text-stone-700 dark:text-stone-300 font-semibold text-sm flex items-center justify-center space-x-2 bg-stone-50/50 dark:bg-stone-850/50 hover:bg-stone-50 dark:hover:bg-stone-850 transition-colors cursor-pointer"
            >
              <Plus className="w-4 h-4 text-emerald-600 dark:text-emerald-400" />
              <span>Create New Recurring Habit</span>
            </button>
          ) : (
            <form
              onSubmit={handleCreateSubmit}
              className="bg-stone-50 dark:bg-stone-850 rounded-xl p-4 border border-stone-200 dark:border-stone-750 space-y-3"
            >
              <div className="flex items-center justify-between pb-2 border-b border-stone-200/60 dark:border-stone-700">
                <span className="text-xs font-bold uppercase tracking-wider text-stone-700 dark:text-stone-300">
                  New Habit Definition
                </span>
                <button
                  type="button"
                  onClick={() => setIsCreating(false)}
                  className="text-xs text-stone-400 hover:text-stone-700 dark:hover:text-stone-200 font-medium cursor-pointer"
                >
                  Cancel
                </button>
              </div>

              <div>
                <label className="block text-xs font-semibold text-stone-600 dark:text-stone-400 mb-1">
                  Habit Name (with emoji) <span className="text-red-500">*</span>
                </label>
                <input
                  id="habit-name-input"
                  type="text"
                  required
                  placeholder="e.g. 📚 CGL Study, 💻 Coding, 🗣️ English Speaking"
                  value={name}
                  onChange={(e) => setName(e.target.value)}
                  className="w-full px-3 py-2 bg-white dark:bg-stone-800 rounded-lg border border-stone-300 dark:border-stone-700 text-stone-900 dark:text-stone-100 text-sm focus:outline-none focus:ring-2 focus:ring-stone-900 dark:focus:ring-stone-100"
                  autoFocus
                />
              </div>

              <div className="grid grid-cols-1 sm:grid-cols-3 gap-3">
                <div>
                  <label className="block text-xs font-semibold text-stone-600 dark:text-stone-400 mb-1">
                    Category
                  </label>
                  <CategorySelector
                    id="habit-category-selector"
                    value={category}
                    onChange={(newCat) => setCategory(newCat)}
                  />
                </div>

                <div>
                  <label className="block text-xs font-semibold text-stone-600 dark:text-stone-400 mb-1">
                    Frequency
                  </label>
                  <select
                    id="habit-frequency-select"
                    value={frequency}
                    onChange={(e) => setFrequency(e.target.value as 'daily' | 'weekly')}
                    className="w-full px-2.5 py-1.5 bg-white dark:bg-stone-800 rounded-lg border border-stone-300 dark:border-stone-700 text-stone-900 dark:text-stone-100 text-sm focus:outline-none focus:ring-2 focus:ring-stone-900 dark:focus:ring-stone-100"
                  >
                    <option value="daily">Daily</option>
                    <option value="weekly">Weekly</option>
                  </select>
                </div>

                <div>
                  <label className="block text-xs font-semibold text-stone-600 dark:text-stone-400 mb-1">
                    Target Duration
                  </label>
                  <input
                    id="habit-target-input"
                    type="text"
                    placeholder="e.g. 1 hour, 30 min"
                    value={target}
                    onChange={(e) => setTarget(e.target.value)}
                    className="w-full px-2.5 py-1.5 bg-white dark:bg-stone-800 rounded-lg border border-stone-300 dark:border-stone-700 text-stone-900 dark:text-stone-100 text-sm focus:outline-none focus:ring-2 focus:ring-stone-900 dark:focus:ring-stone-100"
                  />
                </div>
              </div>

              <div>
                <label className="block text-xs font-semibold text-stone-600 dark:text-stone-400 mb-1">
                  Description / Method
                </label>
                <input
                  id="habit-desc-input"
                  type="text"
                  placeholder="e.g. Solve 20 quantitative problems, or 1 mock section"
                  value={description}
                  onChange={(e) => setDescription(e.target.value)}
                  className="w-full px-3 py-1.5 bg-white dark:bg-stone-800 rounded-lg border border-stone-300 dark:border-stone-700 text-stone-900 dark:text-stone-100 text-sm focus:outline-none focus:ring-2 focus:ring-stone-900 dark:focus:ring-stone-100"
                />
              </div>

              {/* Deadline */}
              <div className="p-3 bg-stone-50 dark:bg-stone-900 rounded-xl border border-stone-200/80 dark:border-stone-800 space-y-2">
                <div className="flex items-center justify-between">
                  <label className="text-xs font-bold uppercase tracking-wider text-stone-700 dark:text-stone-300 flex items-center">
                    <Clock className="w-3.5 h-3.5 mr-1 text-stone-500" />
                    Deadline Time ({formatTime12Hour(dueTime)})
                  </label>
                  <span className="text-[10px] font-semibold text-stone-600 dark:text-stone-400 bg-stone-200/70 dark:bg-stone-800 px-1.5 py-0.5 rounded">
                    Asia/Kolkata
                  </span>
                </div>

                <div className="flex items-center gap-3">
                  <input
                    id="habit-due-time-input"
                    type="time"
                    value={dueTime}
                    onChange={(e) => setDueTime(e.target.value)}
                    className="px-2.5 py-1.5 bg-white dark:bg-stone-800 rounded-lg border border-stone-300 dark:border-stone-700 text-stone-900 dark:text-stone-100 text-sm focus:outline-none focus:ring-2 focus:ring-stone-900 dark:focus:ring-stone-100"
                  />
                </div>
              </div>

              <div className="flex justify-end pt-2">
                <button
                  id="save-habit-submit-btn"
                  type="submit"
                  className="px-4 py-2 bg-stone-900 dark:bg-stone-100 text-white dark:text-stone-900 rounded-lg text-xs font-bold uppercase tracking-wider hover:bg-stone-800 dark:hover:bg-white transition-colors shadow-xs cursor-pointer"
                >
                  Save Habit
                </button>
              </div>
            </form>
          )}

          {/* List of Habits */}
          <div className="space-y-2.5">
            <span className="text-xs font-semibold uppercase tracking-wider text-stone-500 dark:text-stone-400 block tabular-nums">
              Configured Habits ({habits.length})
            </span>

            {habits.length === 0 ? (
              <div className="text-center py-8 px-4 rounded-xl border border-dashed border-stone-200 dark:border-stone-800 bg-stone-50/50 dark:bg-stone-850/40">
                <div className="w-10 h-10 rounded-xl bg-stone-100 dark:bg-stone-800 text-stone-400 flex items-center justify-center mx-auto mb-2.5">
                  <Repeat className="w-5 h-5" aria-hidden="true" />
                </div>
                <p className="text-sm font-semibold text-stone-800 dark:text-stone-200">
                  No recurring habits yet
                </p>
                <p className="text-xs text-stone-500 dark:text-stone-400 mt-1 max-w-xs mx-auto">
                  Create your first daily or weekly habit above to automatically populate your schedule and track consistency.
                </p>
              </div>
            ) : (
              habits.map((habit) => {
                const catMeta = CATEGORY_DETAILS[habit.category] || CATEGORY_DETAILS.Other;

                return (
                  <div
                    key={habit.id}
                    id={`habit-card-${habit.id}`}
                    className={`p-3.5 rounded-xl border flex flex-col sm:flex-row sm:items-center justify-between gap-2.5 transition-colors ${
                      habit.active
                        ? 'bg-white dark:bg-stone-850 border-stone-200 dark:border-stone-800 shadow-2xs'
                        : 'bg-stone-50 dark:bg-stone-900 border-stone-200/60 dark:border-stone-800/60 opacity-65'
                    }`}
                  >
                    <div className="flex items-start space-x-3 flex-1 min-w-0">
                      <div className="pt-0.5 shrink-0">
                        <span className="text-xl leading-none">{catMeta.icon}</span>
                      </div>

                      <div className="flex-1 min-w-0">
                        <h4 className="text-sm font-semibold text-stone-900 dark:text-stone-100 tracking-tight truncate">
                          {habit.name}
                        </h4>

                        <div className="flex items-center flex-wrap gap-x-1.5 gap-y-0.5 text-[11px] text-stone-500 dark:text-stone-400 mt-0.5">
                          <span className="capitalize font-medium text-stone-700 dark:text-stone-300">
                            {habit.frequency}
                          </span>
                          <span aria-hidden="true">·</span>
                          <span>{habit.category}</span>
                          {habit.dueTime && (
                            <>
                              <span aria-hidden="true">·</span>
                              <span className="inline-flex items-center gap-1 tabular-nums">
                                <Clock className="w-3 h-3 text-stone-400" aria-hidden="true" />
                                {formatTime12Hour(habit.dueTime)}
                              </span>
                            </>
                          )}
                          {habit.target && (
                            <>
                              <span aria-hidden="true">·</span>
                              <span>Target: {habit.target}</span>
                            </>
                          )}
                          {!habit.active && (
                            <>
                              <span aria-hidden="true">·</span>
                              <span className="text-amber-700 dark:text-amber-400 font-medium">
                                Stopped{habit.endDate ? ` (${habit.endDate})` : ''} · History intact
                              </span>
                            </>
                          )}
                        </div>

                        {habit.description && (
                          <p className="text-xs text-stone-500 dark:text-stone-400 mt-1 truncate">
                            {habit.description}
                          </p>
                        )}
                      </div>
                    </div>

                    {/* Actions */}
                    <div className="flex items-center justify-between sm:justify-end space-x-2 w-full sm:w-auto pt-2 border-t border-stone-100 dark:border-stone-800 sm:pt-0 sm:border-0 shrink-0">
                      <button
                        type="button"
                        id={`toggle-habit-active-${habit.id}`}
                        onClick={() => onToggleActive(habit.id)}
                        className={`px-2.5 py-1.5 rounded-lg text-xs font-semibold flex items-center space-x-1.5 transition-colors cursor-pointer ${
                          habit.active
                            ? 'bg-emerald-50 dark:bg-emerald-950/40 text-emerald-700 dark:text-emerald-300 hover:bg-emerald-100 dark:hover:bg-emerald-900/60'
                            : 'bg-stone-200 dark:bg-stone-800 text-stone-700 dark:text-stone-300 hover:bg-stone-300 dark:hover:bg-stone-700'
                        }`}
                        title={
                          habit.active
                            ? 'Stop habit: keeps past history and done tasks intact, stops future tasks'
                            : 'Resume habit: activates habit for today and future days'
                        }
                      >
                        <Power className="w-3.5 h-3.5" aria-hidden="true" />
                        <span>{habit.active ? 'Active' : 'Stopped'}</span>
                      </button>

                      <button
                        type="button"
                        id={`delete-habit-${habit.id}`}
                        onClick={() => onDeleteHabit(habit.id)}
                        aria-label={`Delete habit ${habit.name}`}
                        className="p-2 text-stone-400 hover:text-red-600 dark:hover:text-red-400 hover:bg-red-50 dark:hover:bg-red-950/40 rounded-lg transition-colors cursor-pointer"
                        title="Delete habit"
                      >
                        <Trash2 className="w-3.5 h-3.5" />
                      </button>
                    </div>
                  </div>
                );
              })
            )}
          </div>
        </div>

        {/* Footer */}
        <div className="pt-3 border-t border-stone-100 dark:border-stone-800 flex items-center justify-end">
          <button
            onClick={onClose}
            className="px-5 py-2 text-sm font-semibold text-white dark:text-stone-900 bg-stone-900 dark:bg-stone-100 hover:bg-stone-800 dark:hover:bg-white rounded-xl transition-colors shadow-xs cursor-pointer"
          >
            Done
          </button>
        </div>
      </div>
    </div>
  );
};
