import React, { useState, useEffect, useMemo } from 'react';
import {
  X,
  Plus,
  Trash2,
  Clock,
  Power,
  Repeat,
  Search,
  Check,
  Pencil,
  Flame,
  Sparkles,
} from 'lucide-react';
import { Habit, TaskCategory } from '../types';
import { CATEGORY_DETAILS } from '../utils/calendarUtils';
import { formatTime12Hour } from '../utils/timeUtils';
import { storageService } from '../services/storageService';
import { CategorySelector } from './CategorySelector';
import {
  ROUTINE_TEMPLATES,
  TIME_PRESETS,
  HabitFilterTab,
  HabitSortMode,
  RoutineTemplate,
  getLastNDates,
  getShortWeekdayLabel,
  buildHabitCompletionMap,
  computeHabitStreakFromSet,
  filterAndSortHabits,
} from './habitHelpers';

interface HabitManagerModalProps {
  isOpen: boolean;
  onClose: () => void;
  habits: Habit[];
  onSaveHabit: (habit: Omit<Habit, 'id' | 'createdAt'> & { id?: string }) => void;
  onToggleActive: (id: string) => void;
  onDeleteHabit: (id: string) => void;
  todayDate: string;
  onHabitsChanged?: () => void;
}

export const HabitManagerModal: React.FC<HabitManagerModalProps> = ({
  isOpen,
  onClose,
  habits,
  onSaveHabit,
  onToggleActive,
  onDeleteHabit,
  todayDate,
  onHabitsChanged,
}) => {
  const [isFormOpen, setIsFormOpen] = useState(false);
  const [editingHabitId, setEditingHabitId] = useState<string | null>(null);
  const [name, setName] = useState('');
  const [description, setDescription] = useState('');
  const [category, setCategory] = useState<TaskCategory>(
    () => storageService.getCategories()[0]?.name || 'Personal Learning'
  );
  const [frequency, setFrequency] = useState<'daily' | 'weekly'>('daily');
  const [target, setTarget] = useState('');
  const [dueTime, setDueTime] = useState('20:00');
  const [filterTab, setFilterTab] = useState<HabitFilterTab>('all');
  const [searchQuery, setSearchQuery] = useState('');
  const [sortBy, setSortBy] = useState<HabitSortMode>('time');
  const [refreshNonce, setRefreshNonce] = useState(0);

  useEffect(() => {
    if (!isOpen) return;
    const handleKeyDown = (e: KeyboardEvent) => {
      if (e.key === 'Escape') {
        if (isFormOpen) {
          setIsFormOpen(false);
          setEditingHabitId(null);
        } else {
          onClose();
        }
      }
    };
    window.addEventListener('keydown', handleKeyDown);
    return () => window.removeEventListener('keydown', handleKeyDown);
  }, [isOpen, isFormOpen, onClose]);

  const last7Dates = useMemo(() => getLastNDates(todayDate, 7), [todayDate]);

  const completionMap = useMemo(() => {
    void refreshNonce;
    return buildHabitCompletionMap(storageService.getHabitCompletions());
  }, [refreshNonce, habits, todayDate]);

  const statsByHabitId = useMemo(() => {
    const out: Record<
      string,
      { currentStreak: number; totalCompletedDays: number; doneToday: boolean }
    > = {};
    for (const h of habits) {
      const set = completionMap.get(h.id);
      const streak = computeHabitStreakFromSet(set, todayDate);
      out[h.id] = {
        ...streak,
        doneToday: Boolean(set?.has(todayDate)),
      };
    }
    return out;
  }, [habits, completionMap, todayDate]);

  const streaksById = useMemo(() => {
    const map: Record<string, number> = {};
    for (const h of habits) {
      map[h.id] = statsByHabitId[h.id]?.currentStreak || 0;
    }
    return map;
  }, [habits, statsByHabitId]);

  const summary = useMemo(() => {
    const activeHabits = habits.filter((h) => h.active);
    const completedToday = activeHabits.filter((h) => statsByHabitId[h.id]?.doneToday).length;
    const pausedCount = habits.length - activeHabits.length;
    const bestStreak = habits.reduce(
      (max, h) => Math.max(max, statsByHabitId[h.id]?.currentStreak || 0),
      0
    );
    const totalCheckIns = habits.reduce(
      (sum, h) => sum + (statsByHabitId[h.id]?.totalCompletedDays || 0),
      0
    );
    const dailyPct =
      activeHabits.length > 0 ? Math.round((completedToday / activeHabits.length) * 100) : 0;

    return {
      activeCount: activeHabits.length,
      completedToday,
      pausedCount,
      dailyCount: habits.filter((h) => h.frequency === 'daily').length,
      weeklyCount: habits.filter((h) => h.frequency === 'weekly').length,
      bestStreak,
      totalCheckIns,
      dailyPct,
    };
  }, [habits, statsByHabitId]);

  const visibleHabits = useMemo(
    () =>
      filterAndSortHabits(habits, {
        filter: filterTab,
        query: searchQuery,
        sortBy,
        streaksById,
      }),
    [habits, filterTab, searchQuery, sortBy, streaksById]
  );

  if (!isOpen) return null;

  const resetForm = () => {
    setEditingHabitId(null);
    setName('');
    setDescription('');
    setCategory(storageService.getCategories()[0]?.name || 'Personal Learning');
    setFrequency('daily');
    setTarget('');
    setDueTime('20:00');
  };

  const openCreateForm = () => {
    resetForm();
    setIsFormOpen(true);
  };

  const openEditForm = (habit: Habit) => {
    setEditingHabitId(habit.id);
    setName(habit.name);
    setDescription(habit.description || '');
    setCategory(habit.category);
    setFrequency(habit.frequency);
    setTarget(habit.target || '');
    setDueTime(habit.dueTime || '20:00');
    setIsFormOpen(true);
  };

  const applyTemplate = (tpl: RoutineTemplate) => {
    setEditingHabitId(null);
    setName(tpl.name);
    setDescription(tpl.description);
    setCategory(tpl.category);
    setFrequency(tpl.frequency);
    setTarget(tpl.target);
    setDueTime(tpl.dueTime);
    setIsFormOpen(true);
  };

  const handleSubmit = (e: React.FormEvent) => {
    e.preventDefault();
    if (!name.trim()) return;

    const currentUserId = storageService.getUser().id;
    const existing = editingHabitId ? habits.find((h) => h.id === editingHabitId) : undefined;

    onSaveHabit({
      ...(editingHabitId ? { id: editingHabitId } : {}),
      userId: existing?.userId || currentUserId,
      name: name.trim(),
      description: description.trim() || undefined,
      category,
      frequency,
      target: target.trim() || undefined,
      startDate: existing?.startDate || todayDate,
      dueTime,
      active: existing ? existing.active : true,
    });

    resetForm();
    setIsFormOpen(false);
    setRefreshNonce((n) => n + 1);
  };

  const handleToggleTodayCheckIn = (habit: Habit) => {
    storageService.toggleHabitCompletion(habit.id, todayDate);
    setRefreshNonce((n) => n + 1);
    onHabitsChanged?.();
  };

  const filterTabs: Array<{ key: HabitFilterTab; label: string; count: number }> = [
    { key: 'all', label: 'All', count: habits.length },
    { key: 'active', label: 'Active', count: summary.activeCount },
    { key: 'paused', label: 'Paused', count: summary.pausedCount },
    { key: 'daily', label: 'Daily', count: summary.dailyCount },
    { key: 'weekly', label: 'Weekly', count: summary.weeklyCount },
  ];

  return (
    <div
      className="fixed inset-0 z-50 flex items-center justify-center p-3 sm:p-6 bg-stone-950/70 backdrop-blur-xs"
      onClick={(e) => {
        if (e.target === e.currentTarget) onClose();
      }}
    >
      <div
        id="habits-manager-modal"
        role="dialog"
        aria-modal="true"
        aria-labelledby="habits-manager-modal-title"
        className="bg-white dark:bg-stone-900 rounded-2xl max-w-3xl w-full shadow-2xl border border-stone-200 dark:border-stone-800 flex flex-col max-h-[90vh] overflow-hidden"
      >
        {/* Spacious Header */}
        <div className="px-5 sm:px-7 pt-5 sm:pt-6 pb-4 sm:pb-5 border-b border-stone-200/80 dark:border-stone-800">
          <div className="flex items-start justify-between gap-4">
            <div className="min-w-0">
              <h3
                id="habits-manager-modal-title"
                className="text-xl sm:text-2xl font-bold text-stone-900 dark:text-stone-100 tracking-tight"
              >
                Habits &amp; Routines
              </h3>
              <p className="text-xs sm:text-sm text-stone-500 dark:text-stone-400 mt-1 tabular-nums">
                {summary.activeCount} active
                <span aria-hidden="true" className="mx-1.5">·</span>
                {summary.completedToday} done today
                <span aria-hidden="true" className="mx-1.5">·</span>
                {summary.pausedCount} paused
              </p>
            </div>
            <button
              type="button"
              onClick={onClose}
              aria-label="Close Habits & Routines modal"
              className="p-2 text-stone-400 hover:text-stone-700 dark:hover:text-stone-200 hover:bg-stone-100 dark:hover:bg-stone-800 rounded-xl transition-colors cursor-pointer shrink-0 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-emerald-500"
            >
              <X className="w-5 h-5" aria-hidden="true" />
            </button>
          </div>

          {/* Quiet Unboxed Progress Strip */}
          {habits.length > 0 && (
            <div className="mt-5 pt-4 border-t border-stone-100 dark:border-stone-800/80 grid grid-cols-1 sm:grid-cols-3 gap-4 sm:gap-6 items-center">
              <div className="sm:col-span-2">
                <div className="flex items-baseline justify-between text-xs mb-1.5">
                  <span className="font-medium text-stone-600 dark:text-stone-300">
                    Today&apos;s routine progress
                  </span>
                  <span className="font-mono tabular-nums font-semibold text-stone-900 dark:text-stone-100">
                    {summary.completedToday}/{summary.activeCount} ({summary.dailyPct}%)
                  </span>
                </div>
                <div
                  className="h-1.5 w-full rounded-full bg-stone-100 dark:bg-stone-800 overflow-hidden"
                  role="progressbar"
                  aria-valuenow={summary.dailyPct}
                  aria-valuemin={0}
                  aria-valuemax={100}
                  aria-label="Today's routine completion progress"
                >
                  <div
                    className={`h-full rounded-full bg-emerald-500 transition-all duration-200 ${
                      summary.dailyPct === 0 ? 'w-0' : ''
                    }`}
                    style={summary.dailyPct > 0 ? { width: `${summary.dailyPct}%` } : undefined}
                  />
                </div>
              </div>

              <div className="flex items-center sm:justify-end gap-5 text-xs tabular-nums">
                <div>
                  <span className="block text-[11px] text-stone-500 dark:text-stone-400">
                    Best run
                  </span>
                  <span className="font-mono font-semibold text-stone-900 dark:text-stone-100">
                    {summary.bestStreak}d
                  </span>
                </div>
                <div className="h-6 w-px bg-stone-200 dark:bg-stone-800" aria-hidden="true" />
                <div>
                  <span className="block text-[11px] text-stone-500 dark:text-stone-400">
                    Check-ins
                  </span>
                  <span className="font-mono font-semibold text-stone-900 dark:text-stone-100">
                    {summary.totalCheckIns}
                  </span>
                </div>
              </div>
            </div>
          )}
        </div>

        {/* Scrollable Body */}
        <div className="flex-1 overflow-y-auto px-5 sm:px-7 py-5 sm:py-6 space-y-6">
          {/* Primary Create Trigger or Inline Create/Edit Form */}
          {!isFormOpen ? (
            <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-3">
              <button
                id="new-habit-prompt-btn"
                type="button"
                onClick={openCreateForm}
                className="px-4 py-2.5 rounded-xl bg-emerald-600 hover:bg-emerald-700 text-white text-sm font-semibold inline-flex items-center justify-center gap-2 transition-colors cursor-pointer whitespace-nowrap shrink-0 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-emerald-500 focus-visible:ring-offset-2 dark:focus-visible:ring-offset-stone-900"
              >
                <Plus className="w-4 h-4" aria-hidden="true" />
                <span>New Recurring Habit</span>
              </button>

              <div className="flex items-center gap-2 overflow-x-auto pb-1 sm:pb-0">
                <span className="text-[11px] font-medium text-stone-500 dark:text-stone-400 whitespace-nowrap shrink-0 inline-flex items-center gap-1">
                  <Sparkles className="w-3 h-3 text-emerald-500" aria-hidden="true" />
                  Quick start:
                </span>
                {ROUTINE_TEMPLATES.slice(0, 3).map((tpl) => (
                  <button
                    key={tpl.id}
                    type="button"
                    onClick={() => applyTemplate(tpl)}
                    className="px-2.5 py-1.5 rounded-lg bg-stone-100 hover:bg-stone-200/80 dark:bg-stone-800 dark:hover:bg-stone-700 text-stone-700 dark:text-stone-300 text-xs font-medium whitespace-nowrap shrink-0 transition-colors cursor-pointer focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-emerald-500"
                  >
                    {tpl.label}
                  </button>
                ))}
              </div>
            </div>
          ) : (
            <form
              onSubmit={handleSubmit}
              className="bg-stone-50/90 dark:bg-stone-800/45 rounded-2xl p-5 border border-stone-200/80 dark:border-stone-800 space-y-4"
            >
              <div className="flex items-center justify-between pb-3 border-b border-stone-200/70 dark:border-stone-700/70">
                <span className="text-sm font-semibold text-stone-900 dark:text-stone-100">
                  {editingHabitId ? 'Edit Habit' : 'New Recurring Habit'}
                </span>
                <button
                  type="button"
                  onClick={() => {
                    setIsFormOpen(false);
                    resetForm();
                  }}
                  className="text-xs text-stone-500 hover:text-stone-800 dark:text-stone-400 dark:hover:text-stone-200 font-medium cursor-pointer focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-emerald-500 rounded px-2 py-1"
                >
                  Cancel
                </button>
              </div>

              {!editingHabitId && (
                <div className="flex flex-wrap items-center gap-1.5">
                  <span className="text-[11px] font-medium text-stone-500 dark:text-stone-400 mr-1">
                    Templates:
                  </span>
                  {ROUTINE_TEMPLATES.map((tpl) => (
                    <button
                      key={tpl.id}
                      type="button"
                      onClick={() => applyTemplate(tpl)}
                      className="px-2.5 py-1 rounded-lg bg-white dark:bg-stone-900 border border-stone-200 dark:border-stone-700 hover:border-emerald-400 dark:hover:border-emerald-600 text-xs text-stone-700 dark:text-stone-300 transition-colors cursor-pointer whitespace-nowrap"
                    >
                      {tpl.label}
                    </button>
                  ))}
                </div>
              )}

              <div>
                <label
                  htmlFor="habit-name-input"
                  className="block text-xs font-medium text-stone-700 dark:text-stone-300 mb-1.5"
                >
                  Habit Name <span className="text-rose-500">*</span>
                </label>
                <input
                  id="habit-name-input"
                  type="text"
                  required
                  placeholder="e.g. Morning Quantitative Practice, Evening Walk"
                  value={name}
                  onChange={(e) => setName(e.target.value)}
                  className="w-full px-3.5 py-2.5 bg-white dark:bg-stone-900 rounded-xl border border-stone-300 dark:border-stone-700 text-stone-900 dark:text-stone-100 text-sm focus:outline-none focus:ring-2 focus:ring-emerald-500"
                  autoFocus
                />
              </div>

              <div className="grid grid-cols-1 sm:grid-cols-3 gap-3.5">
                <div>
                  <label
                    htmlFor="habit-category-selector"
                    className="block text-xs font-medium text-stone-700 dark:text-stone-300 mb-1.5"
                  >
                    Category
                  </label>
                  <CategorySelector
                    id="habit-category-selector"
                    value={category}
                    onChange={(newCat) => setCategory(newCat)}
                  />
                </div>

                <div>
                  <label
                    htmlFor="habit-frequency-select"
                    className="block text-xs font-medium text-stone-700 dark:text-stone-300 mb-1.5"
                  >
                    Frequency
                  </label>
                  <select
                    id="habit-frequency-select"
                    value={frequency}
                    onChange={(e) => setFrequency(e.target.value as 'daily' | 'weekly')}
                    className="w-full px-3 py-2 bg-white dark:bg-stone-900 rounded-xl border border-stone-300 dark:border-stone-700 text-stone-900 dark:text-stone-100 text-sm focus:outline-none focus:ring-2 focus:ring-emerald-500"
                  >
                    <option value="daily">Daily</option>
                    <option value="weekly">Weekly</option>
                  </select>
                </div>

                <div>
                  <label
                    htmlFor="habit-target-input"
                    className="block text-xs font-medium text-stone-700 dark:text-stone-300 mb-1.5"
                  >
                    Target Duration
                  </label>
                  <input
                    id="habit-target-input"
                    type="text"
                    placeholder="e.g. 45 min, 1 hour"
                    value={target}
                    onChange={(e) => setTarget(e.target.value)}
                    className="w-full px-3 py-2 bg-white dark:bg-stone-900 rounded-xl border border-stone-300 dark:border-stone-700 text-stone-900 dark:text-stone-100 text-sm focus:outline-none focus:ring-2 focus:ring-emerald-500"
                  />
                </div>
              </div>

              <div>
                <label
                  htmlFor="habit-desc-input"
                  className="block text-xs font-medium text-stone-700 dark:text-stone-300 mb-1.5"
                >
                  Routine Note (optional)
                </label>
                <input
                  id="habit-desc-input"
                  type="text"
                  placeholder="e.g. Solve 20 problems before breakfast"
                  value={description}
                  onChange={(e) => setDescription(e.target.value)}
                  className="w-full px-3.5 py-2 bg-white dark:bg-stone-900 rounded-xl border border-stone-300 dark:border-stone-700 text-stone-900 dark:text-stone-100 text-sm focus:outline-none focus:ring-2 focus:ring-emerald-500"
                />
              </div>

              <div className="pt-1 space-y-2.5">
                <div className="flex items-center justify-between">
                  <label
                    htmlFor="habit-due-time-input"
                    className="text-xs font-medium text-stone-700 dark:text-stone-300 inline-flex items-center gap-1.5"
                  >
                    <Clock className="w-3.5 h-3.5 text-stone-400" aria-hidden="true" />
                    Preferred Time ({formatTime12Hour(dueTime)})
                  </label>
                  <span className="text-[11px] text-stone-500 dark:text-stone-400">
                    IST (Asia/Kolkata)
                  </span>
                </div>

                <div className="flex flex-wrap items-center gap-2">
                  <input
                    id="habit-due-time-input"
                    type="time"
                    value={dueTime}
                    onChange={(e) => setDueTime(e.target.value)}
                    className="px-3 py-2 bg-white dark:bg-stone-900 rounded-xl border border-stone-300 dark:border-stone-700 text-stone-900 dark:text-stone-100 text-sm font-mono tabular-nums focus:outline-none focus:ring-2 focus:ring-emerald-500"
                  />
                  <div className="flex flex-wrap items-center gap-1.5" role="group" aria-label="Quick time presets">
                    {TIME_PRESETS.map((preset) => {
                      const active = dueTime === preset.value;
                      return (
                        <button
                          key={preset.value}
                          type="button"
                          aria-pressed={active}
                          onClick={() => setDueTime(preset.value)}
                          className={`px-2.5 py-1.5 rounded-lg text-xs font-medium transition-colors cursor-pointer whitespace-nowrap tabular-nums focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-emerald-500 ${
                            active
                              ? 'bg-emerald-600 text-white'
                              : 'bg-white dark:bg-stone-900 border border-stone-200 dark:border-stone-700 text-stone-600 dark:text-stone-300 hover:border-stone-400 dark:hover:border-stone-500'
                          }`}
                        >
                          {preset.label}
                        </button>
                      );
                    })}
                  </div>
                </div>
              </div>

              <div className="flex items-center justify-end gap-2 pt-3 border-t border-stone-200/70 dark:border-stone-700/70">
                <button
                  type="button"
                  onClick={() => {
                    setIsFormOpen(false);
                    resetForm();
                  }}
                  className="px-4 py-2 rounded-xl text-xs font-semibold text-stone-600 dark:text-stone-300 hover:bg-stone-200/70 dark:hover:bg-stone-700/60 transition-colors cursor-pointer"
                >
                  Cancel
                </button>
                <button
                  id="save-habit-submit-btn"
                  type="submit"
                  className="px-5 py-2 bg-stone-900 dark:bg-stone-100 text-white dark:text-stone-900 rounded-xl text-xs font-semibold hover:bg-stone-800 dark:hover:bg-white transition-colors cursor-pointer focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-emerald-500"
                >
                  {editingHabitId ? 'Save Changes' : 'Save Habit'}
                </button>
              </div>
            </form>
          )}

          {/* Filter, Search & Sort Toolbar */}
          {habits.length > 0 && (
            <div className="space-y-3">
              <div className="flex flex-col sm:flex-row sm:items-center gap-2.5">
                <div className="relative flex-1 min-w-0">
                  <Search
                    className="w-4 h-4 text-stone-400 absolute left-3 top-1/2 -translate-y-1/2 pointer-events-none"
                    aria-hidden="true"
                  />
                  <input
                    id="habit-search-input"
                    type="search"
                    value={searchQuery}
                    onChange={(e) => setSearchQuery(e.target.value)}
                    placeholder="Filter habits by name or category..."
                    aria-label="Filter habits by name or category"
                    className="w-full pl-9 pr-3 py-2 rounded-xl bg-stone-50 dark:bg-stone-800/70 border border-stone-200 dark:border-stone-700/80 text-sm text-stone-900 dark:text-stone-100 placeholder:text-stone-400 focus:outline-none focus:ring-2 focus:ring-emerald-500"
                  />
                </div>

                <div className="flex items-center gap-2 shrink-0">
                  <label htmlFor="habit-sort-select" className="text-xs text-stone-500 dark:text-stone-400 whitespace-nowrap">
                    Sort
                  </label>
                  <select
                    id="habit-sort-select"
                    value={sortBy}
                    onChange={(e) => setSortBy(e.target.value as HabitSortMode)}
                    className="px-3 py-2 rounded-xl bg-stone-50 dark:bg-stone-800/70 border border-stone-200 dark:border-stone-700/80 text-xs font-medium text-stone-800 dark:text-stone-200 focus:outline-none focus:ring-2 focus:ring-emerald-500"
                  >
                    <option value="time">By Time</option>
                    <option value="streak">By Streak</option>
                    <option value="name">By Name</option>
                  </select>
                </div>
              </div>

              <div
                role="tablist"
                aria-label="Filter habits"
                className="flex items-center gap-1 p-1 rounded-xl bg-stone-100 dark:bg-stone-800/80 overflow-x-auto"
              >
                {filterTabs.map((tab) => {
                  const selected = filterTab === tab.key;
                  return (
                    <button
                      key={tab.key}
                      type="button"
                      role="tab"
                      aria-selected={selected}
                      onClick={() => setFilterTab(tab.key)}
                      className={`px-3 py-1.5 rounded-lg text-xs font-medium transition-colors whitespace-nowrap shrink-0 cursor-pointer tabular-nums focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-emerald-500 ${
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
            </div>
          )}

          {/* Configured Habits List — Airy Hairline Rows */}
          <div>
            {habits.length === 0 ? (
              <div className="text-center py-12 px-6 rounded-2xl border border-dashed border-stone-200 dark:border-stone-800 bg-stone-50/50 dark:bg-stone-800/25">
                <div className="w-11 h-11 rounded-2xl bg-emerald-50 dark:bg-emerald-950/50 text-emerald-600 dark:text-emerald-400 flex items-center justify-center mx-auto mb-3">
                  <Repeat className="w-5 h-5" aria-hidden="true" />
                </div>
                <p className="text-base font-semibold text-stone-900 dark:text-stone-100">
                  Build your calm daily rhythm
                </p>
                <p className="text-sm text-stone-500 dark:text-stone-400 mt-1.5 max-w-sm mx-auto leading-relaxed">
                  Add recurring daily or weekly habits to automatically populate your schedule and track 7-day consistency.
                </p>
              </div>
            ) : visibleHabits.length === 0 ? (
              <div className="text-center py-10 px-4">
                <p className="text-sm font-medium text-stone-700 dark:text-stone-300">
                  No habits match your current filter.
                </p>
                <button
                  type="button"
                  onClick={() => {
                    setFilterTab('all');
                    setSearchQuery('');
                  }}
                  className="mt-2.5 text-xs font-semibold text-emerald-700 dark:text-emerald-400 hover:underline cursor-pointer"
                >
                  Clear filters
                </button>
              </div>
            ) : (
              <div className="divide-y divide-stone-200/80 dark:divide-stone-800 border-t border-b border-stone-200/80 dark:border-stone-800">
                {visibleHabits.map((habit) => {
                  const catMeta = CATEGORY_DETAILS[habit.category] || CATEGORY_DETAILS.Other;
                  const hStats = statsByHabitId[habit.id] || {
                    currentStreak: 0,
                    totalCompletedDays: 0,
                    doneToday: false,
                  };
                  const doneSet = completionMap.get(habit.id);

                  return (
                    <div
                      key={habit.id}
                      id={`habit-card-${habit.id}`}
                      className={`py-4 sm:py-5 flex flex-col gap-3.5 transition-opacity ${
                        habit.active ? '' : 'opacity-65'
                      }`}
                    >
                      <div className="flex flex-col sm:flex-row sm:items-start justify-between gap-3">
                        <div className="flex items-start gap-3.5 flex-1 min-w-0">
                          {/* Today Check-in Control */}
                          <button
                            type="button"
                            id={`checkin-habit-${habit.id}`}
                            disabled={!habit.active}
                            onClick={() => handleToggleTodayCheckIn(habit)}
                            aria-pressed={hStats.doneToday}
                            aria-label={
                              habit.active
                                ? hStats.doneToday
                                  ? `Undo today's completion for ${habit.name}`
                                  : `Mark ${habit.name} done for today`
                                : `${habit.name} is paused`
                            }
                            title={
                              habit.active
                                ? hStats.doneToday
                                  ? 'Completed today — click to undo'
                                  : 'Mark done today'
                                : 'Resume habit to check in today'
                            }
                            className={`mt-0.5 w-9 h-9 min-w-[36px] min-h-[36px] rounded-xl flex items-center justify-center border transition-colors shrink-0 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-emerald-500 ${
                              !habit.active
                                ? 'bg-stone-100 dark:bg-stone-800 border-stone-200 dark:border-stone-700 text-stone-400 cursor-not-allowed'
                                : hStats.doneToday
                                ? 'bg-emerald-600 border-emerald-600 text-white hover:bg-emerald-700 cursor-pointer'
                                : 'bg-white dark:bg-stone-900 border-stone-300 dark:border-stone-600 text-stone-400 hover:border-emerald-500 hover:text-emerald-600 cursor-pointer'
                            }`}
                          >
                            {hStats.doneToday ? (
                              <Check className="w-4 h-4 stroke-[2.5]" aria-hidden="true" />
                            ) : (
                              <span className="text-base leading-none" aria-hidden="true">
                                {catMeta.icon}
                              </span>
                            )}
                          </button>

                          <div className="flex-1 min-w-0">
                            <div className="flex items-center gap-2 flex-wrap">
                              <h4
                                className={`text-sm sm:text-[15px] font-semibold tracking-tight truncate ${
                                  hStats.doneToday
                                    ? 'text-stone-500 dark:text-stone-400 line-through decoration-emerald-500/70'
                                    : 'text-stone-900 dark:text-stone-100'
                                }`}
                              >
                                {habit.name}
                              </h4>
                              {hStats.currentStreak > 0 && (
                                <span className="inline-flex items-center gap-1 text-xs font-mono tabular-nums font-medium text-orange-600 dark:text-orange-400">
                                  <Flame className="w-3 h-3 fill-orange-500 text-orange-500" aria-hidden="true" />
                                  {hStats.currentStreak}d
                                </span>
                              )}
                            </div>

                            <div className="flex items-center flex-wrap gap-x-1.5 gap-y-0.5 text-xs text-stone-500 dark:text-stone-400 mt-1">
                              <span className="capitalize font-medium text-stone-700 dark:text-stone-300">
                                {habit.frequency}
                              </span>
                              <span aria-hidden="true">·</span>
                              <span>{habit.category}</span>
                              {habit.dueTime && (
                                <>
                                  <span aria-hidden="true">·</span>
                                  <span className="tabular-nums">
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
                              {hStats.totalCompletedDays > 0 && (
                                <>
                                  <span aria-hidden="true">·</span>
                                  <span className="tabular-nums">
                                    {hStats.totalCompletedDays} total
                                  </span>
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
                              <p className="text-xs text-stone-500 dark:text-stone-400 mt-1.5 leading-relaxed">
                                {habit.description}
                              </p>
                            )}
                          </div>
                        </div>

                        {/* Actions */}
                        <div className="flex items-center justify-between sm:justify-end gap-1.5 shrink-0 pl-12 sm:pl-0">
                          <button
                            type="button"
                            id={`edit-habit-${habit.id}`}
                            onClick={() => openEditForm(habit)}
                            aria-label={`Edit habit ${habit.name}`}
                            title="Edit habit details"
                            className="min-w-[36px] min-h-[36px] p-2 text-stone-400 hover:text-stone-800 dark:hover:text-stone-100 hover:bg-stone-100 dark:hover:bg-stone-800 rounded-lg transition-colors cursor-pointer flex items-center justify-center focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-emerald-500"
                          >
                            <Pencil className="w-3.5 h-3.5" aria-hidden="true" />
                          </button>

                          <button
                            type="button"
                            id={`toggle-habit-active-${habit.id}`}
                            onClick={() => onToggleActive(habit.id)}
                            aria-label={habit.active ? `Pause habit ${habit.name}` : `Resume habit ${habit.name}`}
                            className={`min-h-[36px] px-3 py-1.5 rounded-lg text-xs font-medium inline-flex items-center gap-1.5 transition-colors cursor-pointer whitespace-nowrap focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-emerald-500 ${
                              habit.active
                                ? 'bg-emerald-50 dark:bg-emerald-950/40 text-emerald-700 dark:text-emerald-300 hover:bg-emerald-100 dark:hover:bg-emerald-900/50'
                                : 'bg-stone-100 dark:bg-stone-800 text-stone-700 dark:text-stone-300 hover:bg-stone-200 dark:hover:bg-stone-700'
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
                            className="min-w-[36px] min-h-[36px] p-2 text-stone-400 hover:text-rose-600 dark:hover:text-rose-400 hover:bg-rose-50 dark:hover:bg-rose-950/40 rounded-lg transition-colors cursor-pointer flex items-center justify-center focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-rose-500"
                            title="Delete habit"
                          >
                            <Trash2 className="w-3.5 h-3.5" aria-hidden="true" />
                          </button>
                        </div>
                      </div>

                      {/* Quiet 7-Day Consistency Strip */}
                      <div className="flex items-center gap-2 pl-12 sm:pl-[50px]">
                        <span className="text-[11px] text-stone-400 dark:text-stone-500 whitespace-nowrap shrink-0">
                          7-day log
                        </span>
                        <div
                          className="flex items-center gap-1.5"
                          aria-label={`Last 7 days for ${habit.name}`}
                        >
                          {last7Dates.map((d) => {
                            const done = Boolean(doneSet?.has(d));
                            const isToday = d === todayDate;
                            const label = `${d}${isToday ? ' (Today)' : ''}: ${done ? 'Completed' : 'Not completed'}`;

                            if (isToday && habit.active) {
                              return (
                                <button
                                  key={d}
                                  type="button"
                                  onClick={() => handleToggleTodayCheckIn(habit)}
                                  title={`${label} — click to toggle`}
                                  aria-label={label}
                                  aria-pressed={done}
                                  className={`h-6 px-2 rounded-md text-[10px] font-mono tabular-nums font-medium border transition-colors cursor-pointer focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-emerald-500 ${
                                    done
                                      ? 'bg-emerald-600 border-emerald-600 text-white'
                                      : 'bg-white dark:bg-stone-900 border-dashed border-stone-400 dark:border-stone-500 text-stone-600 dark:text-stone-300 hover:border-emerald-500'
                                  }`}
                                >
                                  Today
                                </button>
                              );
                            }

                            return (
                              <span
                                key={d}
                                title={label}
                                aria-label={label}
                                className={`w-6 h-6 rounded-md text-[10px] font-mono flex items-center justify-center border ${
                                  done
                                    ? 'bg-emerald-500/20 dark:bg-emerald-500/25 border-emerald-400/70 dark:border-emerald-600/70 text-emerald-800 dark:text-emerald-200 font-semibold'
                                    : 'bg-stone-50 dark:bg-stone-800/50 border-stone-200/80 dark:border-stone-800 text-stone-400 dark:text-stone-500'
                                }`}
                              >
                                {getShortWeekdayLabel(d)}
                              </span>
                            );
                          })}
                        </div>
                      </div>
                    </div>
                  );
                })}
              </div>
            )}
          </div>
        </div>

        {/* Footer */}
        <div className="px-5 sm:px-7 py-4 border-t border-stone-200/80 dark:border-stone-800 bg-stone-50/60 dark:bg-stone-900 flex items-center justify-between gap-3">
          <span className="text-xs text-stone-500 dark:text-stone-400 truncate">
            Stopping a habit preserves all past history
          </span>
          <button
            type="button"
            onClick={onClose}
            className="px-5 py-2 text-sm font-semibold text-white dark:text-stone-900 bg-stone-900 dark:bg-stone-100 hover:bg-stone-800 dark:hover:bg-white rounded-xl transition-colors cursor-pointer whitespace-nowrap shrink-0 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-emerald-500"
          >
            Done
          </button>
        </div>
      </div>
    </div>
  );
};
