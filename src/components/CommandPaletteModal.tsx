import React, { useState, useEffect, useMemo, useRef, useCallback } from 'react';
import {
  Search,
  Plus,
  Calendar,
  CheckCircle2,
  BookOpen,
  BarChart3,
  Timer,
  Brain,
  Award,
  ListPlus,
  Flame,
  CalendarDays,
  Settings,
  Sun,
  Moon,
  History,
  Play,
  ArrowRight,
  CornerDownLeft,
  Clock,
  SlidersHorizontal,
  X,
} from 'lucide-react';
import { DailySummaryItem, SyllabusPlan, TopicRevisionSchedule } from '../types';
import {
  COMMAND_SCOPES,
  CommandScope,
  filterMatchesAllTerms,
  loadRecentCommandIds,
  parseCommandQuery,
  saveRecentCommandId,
} from './commandPaletteHelpers';

export interface CommandPaletteAction {
  id: string;
  section:
    | 'Recent'
    | 'Quick Add'
    | 'Actions'
    | 'Navigate'
    | 'Today Tasks'
    | 'Syllabus Topics'
    | 'Revisions';
  title: string;
  subtitle?: string;
  keywords?: string;
  icon: React.ReactNode;
  run: () => void;
  /** Optional secondary one-click action (e.g. launch Zen Focus directly on a pending task) */
  secondaryAction?: {
    label: string;
    ariaLabel: string;
    icon: React.ReactNode;
    run: () => void;
  };
}

export interface CommandPaletteModalProps {
  isOpen: boolean;
  onClose: () => void;
  todayDate: string;
  tomorrowDate: string;
  theme: 'light' | 'dark';
  revisionsDueCount: number;
  yesterdayUnfinishedCount: number;
  todayItems: DailySummaryItem[];
  activeSyllabusPlan: SyllabusPlan | null;
  revisionSchedules: TopicRevisionSchedule[];
  onQuickAddTask: (title: string, date: string) => void;
  onOpenDetailedTaskModal: () => void;
  onMoveYesterdayTasks: () => void;
  onNavigateTab: (tab: 'today' | 'schedule' | 'analytics' | 'syllabus') => void;
  onOpenFocusMode: () => void;
  onOpenRevisions: () => void;
  onOpenMockTests: () => void;
  onOpenHabits: () => void;
  onOpenAICoach: () => void;
  onOpenWeeklyReview: () => void;
  onOpenStreakModal: () => void;
  onOpenAccountSettings: () => void;
  onToggleTheme: () => void;
  onToggleTaskItem: (item: DailySummaryItem) => void;
  onStartFocusForItem: (item: DailySummaryItem) => void;
  onStartFocusForTopic: (topic: { id: string; name: string }, subjectName: string) => void;
}

const SCOPE_LABELS: Record<CommandScope, string> = {
  all: 'All',
  actions: 'Actions',
  tasks: 'Tasks',
  syllabus: 'Syllabus',
  revisions: 'Revisions',
};

export const CommandPaletteModal: React.FC<CommandPaletteModalProps> = ({
  isOpen,
  onClose,
  todayDate,
  tomorrowDate,
  theme,
  revisionsDueCount,
  yesterdayUnfinishedCount,
  todayItems,
  activeSyllabusPlan,
  revisionSchedules,
  onQuickAddTask,
  onOpenDetailedTaskModal,
  onMoveYesterdayTasks,
  onNavigateTab,
  onOpenFocusMode,
  onOpenRevisions,
  onOpenMockTests,
  onOpenHabits,
  onOpenAICoach,
  onOpenWeeklyReview,
  onOpenStreakModal,
  onOpenAccountSettings,
  onToggleTheme,
  onToggleTaskItem,
  onStartFocusForItem,
  onStartFocusForTopic,
}) => {
  const [query, setQuery] = useState('');
  const [selectedScope, setSelectedScope] = useState<CommandScope>('all');
  const [activeIndex, setActiveIndex] = useState(0);
  const [recentIds, setRecentIds] = useState<string[]>([]);
  const inputRef = useRef<HTMLInputElement>(null);
  const listRef = useRef<HTMLDivElement>(null);

  useEffect(() => {
    if (isOpen) {
      setQuery('');
      setSelectedScope('all');
      setActiveIndex(0);
      setRecentIds(loadRecentCommandIds());
      setTimeout(() => inputRef.current?.focus(), 10);
    }
  }, [isOpen]);

  const parsed = useMemo(() => parseCommandQuery(query), [query]);

  // Prefix shortcuts in the query override the selected scope chip cleanly
  const effectiveScope: CommandScope = parsed.prefixScope ?? selectedScope;
  const searchQuery = parsed.searchText;

  const executeAction = useCallback(
    (action: CommandPaletteAction) => {
      const updated = saveRecentCommandId(action.id);
      setRecentIds(updated);
      onClose();
      action.run();
    },
    [onClose]
  );

  const actions = useMemo<CommandPaletteAction[]>(() => {
    const q = searchQuery.trim().toLowerCase();
    const list: CommandPaletteAction[] = [];

    const includeActions = effectiveScope === 'all' || effectiveScope === 'actions';
    const includeTasks = effectiveScope === 'all' || effectiveScope === 'tasks';
    const includeSyllabus = effectiveScope === 'all' || effectiveScope === 'syllabus';
    const includeRevisions = effectiveScope === 'all' || effectiveScope === 'revisions';

    // 1. Instant Quick-Add Task whenever user types in All or Tasks scope (or uses + / t prefix)
    const shouldOfferQuickAdd =
      !parsed.prefixScope || parsed.prefixScope === 'tasks' || parsed.isQuickAddExplicit;
    if (
      shouldOfferQuickAdd &&
      (effectiveScope === 'all' || effectiveScope === 'tasks' || parsed.isQuickAddExplicit) &&
      parsed.quickAddTitle.length >= 2
    ) {
      const title = parsed.quickAddTitle;
      const addToday: CommandPaletteAction = {
        id: 'quick-add-today',
        section: 'Quick Add',
        title: `Add "${title}" to Today`,
        subtitle: `Creates task on ${todayDate}`,
        icon: <Plus className="w-4 h-4 text-emerald-600 dark:text-emerald-400" />,
        run: () => onQuickAddTask(title, todayDate),
        secondaryAction: {
          label: 'Full editor',
          ariaLabel: 'Open full task editor',
          icon: <SlidersHorizontal className="w-3 h-3" />,
          run: onOpenDetailedTaskModal,
        },
      };
      const addTomorrow: CommandPaletteAction = {
        id: 'quick-add-tomorrow',
        section: 'Quick Add',
        title: `Add "${title}" to Tomorrow`,
        subtitle: parsed.prefersTomorrow
          ? `Detected "tomorrow" · Schedules on ${tomorrowDate}`
          : `Schedules task on ${tomorrowDate}`,
        icon: <Calendar className="w-4 h-4 text-sky-600 dark:text-sky-400" />,
        run: () => onQuickAddTask(title, tomorrowDate),
      };
      if (parsed.prefersTomorrow) {
        list.push(addTomorrow, addToday);
      } else {
        list.push(addToday, addTomorrow);
      }
    }

    // 2. Core Actions & Shortcuts
    const coreActions: CommandPaletteAction[] = [
      ...(yesterdayUnfinishedCount > 0
        ? [
            {
              id: 'carry-forward-yesterday',
              section: 'Actions' as const,
              title: `Move yesterday's unfinished tasks to Today (${yesterdayUnfinishedCount})`,
              subtitle: 'Carry forward pending tasks from yesterday',
              keywords: 'carry forward yesterday unfinished move tasks morning',
              icon: <History className="w-4 h-4 text-amber-600 dark:text-amber-400" />,
              run: onMoveYesterdayTasks,
            },
          ]
        : []),
      {
        id: 'open-new-task-modal',
        section: 'Actions',
        title: 'Create Detailed Task',
        subtitle: 'Open full task editor with time, category & recurrence',
        keywords: 'new task create add schedule study',
        icon: <Plus className="w-4 h-4 text-emerald-600 dark:text-emerald-400" />,
        run: onOpenDetailedTaskModal,
      },
      {
        id: 'open-focus-mode',
        section: 'Actions',
        title: 'Start Zen Focus Timer',
        subtitle: 'Launch distraction-free deep work session',
        keywords: 'pomodoro focus timer deep work zen study',
        icon: <Timer className="w-4 h-4 text-emerald-600 dark:text-emerald-400" />,
        run: onOpenFocusMode,
      },
      {
        id: 'open-spaced-revisions',
        section: 'Actions',
        title: 'Open Spaced Revisions',
        subtitle:
          revisionsDueCount > 0
            ? `${revisionsDueCount} revision${revisionsDueCount === 1 ? '' : 's'} due today`
            : 'Review Day 1 · 3 · 7 · 14 · 30 queue',
        keywords: 'spaced revision review memory queue',
        icon: <Brain className="w-4 h-4 text-purple-600 dark:text-purple-400" />,
        run: onOpenRevisions,
      },
      {
        id: 'open-mock-tests',
        section: 'Actions',
        title: 'Open Mock Test Tracker',
        subtitle: 'Log mock scores, check trends & schedule weak-section drills',
        keywords: 'mock test exam score accuracy drill',
        icon: <Award className="w-4 h-4 text-amber-600 dark:text-amber-400" />,
        run: onOpenMockTests,
      },
      {
        id: 'open-habits',
        section: 'Actions',
        title: 'Manage Daily Habits',
        subtitle: 'Add, pause, or edit recurring daily habits',
        keywords: 'habits recurring streak routine',
        icon: <ListPlus className="w-4 h-4 text-emerald-600 dark:text-emerald-400" />,
        run: onOpenHabits,
      },
      {
        id: 'open-ai-coach',
        section: 'Actions',
        title: 'Open AI Productivity Coach',
        subtitle: 'Inspect coaching insights & recommendations',
        keywords: 'ai coach productivity insights suggestions',
        icon: <Brain className="w-4 h-4 text-indigo-600 dark:text-indigo-400" />,
        run: onOpenAICoach,
      },
      {
        id: 'open-weekly-review',
        section: 'Actions',
        title: 'Open Weekly Review',
        subtitle: 'Inspect trailing 7-day execution summary',
        keywords: 'weekly review report summary',
        icon: <CalendarDays className="w-4 h-4 text-stone-600 dark:text-stone-400" />,
        run: onOpenWeeklyReview,
      },
      {
        id: 'open-streak-modal',
        section: 'Actions',
        title: 'Streak & Consistency Targets',
        subtitle: 'Check streak status, freeze bank & recovery',
        keywords: 'streak freeze recovery consistency targets',
        icon: <Flame className="w-4 h-4 text-orange-500" />,
        run: onOpenStreakModal,
      },
      {
        id: 'toggle-theme',
        section: 'Actions',
        title: theme === 'dark' ? 'Switch to Light Mode' : 'Switch to Dark Mode',
        subtitle: 'Toggle appearance theme',
        keywords: 'theme dark light mode appearance',
        icon:
          theme === 'dark' ? (
            <Sun className="w-4 h-4 text-amber-500" />
          ) : (
            <Moon className="w-4 h-4 text-stone-600" />
          ),
        run: onToggleTheme,
      },
      {
        id: 'open-account-settings',
        section: 'Actions',
        title: 'Account & Security Settings',
        subtitle: 'Profile, password & account controls',
        keywords: 'settings account profile password security',
        icon: <Settings className="w-4 h-4 text-stone-500" />,
        run: onOpenAccountSettings,
      },
    ];

    // 3. Navigation Targets
    const navActions: CommandPaletteAction[] = [
      {
        id: 'nav-today',
        section: 'Navigate',
        title: "Go to Today's Tasks",
        subtitle: 'Focused list for today',
        keywords: 'today tasks focus list view',
        icon: <CheckCircle2 className="w-4 h-4 text-emerald-600 dark:text-emerald-400" />,
        run: () => onNavigateTab('today'),
      },
      {
        id: 'nav-schedule',
        section: 'Navigate',
        title: 'Go to Schedule & Calendar',
        subtitle: 'Monthly activity grid, quick notes & daily panel',
        keywords: 'schedule calendar grid home notes',
        icon: <Calendar className="w-4 h-4 text-stone-600 dark:text-stone-400" />,
        run: () => onNavigateTab('schedule'),
      },
      {
        id: 'nav-syllabus',
        section: 'Navigate',
        title: 'Go to Syllabus Tracker',
        subtitle: 'Exam countdown, pace & topic mastery',
        keywords: 'syllabus exam chapters topics roadmap',
        icon: <BookOpen className="w-4 h-4 text-emerald-600 dark:text-emerald-400" />,
        run: () => onNavigateTab('syllabus'),
      },
      {
        id: 'nav-analytics',
        section: 'Navigate',
        title: 'Go to Analytics Dashboard',
        subtitle: 'Productivity trends, study time & category breakdown',
        keywords: 'analytics charts metrics dashboard trends',
        icon: <BarChart3 className="w-4 h-4 text-sky-600 dark:text-sky-400" />,
        run: () => onNavigateTab('analytics'),
      },
    ];

    const matchesAction = (action: CommandPaletteAction) =>
      filterMatchesAllTerms(
        `${action.title} ${action.subtitle || ''} ${action.keywords || ''}`,
        q
      );

    // Recent Commands (only when query is empty & browsing All scope)
    const shownRecentIds = new Set<string>();
    if (!q && effectiveScope === 'all' && !parsed.isQuickAddExplicit && recentIds.length > 0) {
      const lookup = new Map<string, CommandPaletteAction>();
      for (const a of coreActions) lookup.set(a.id, a);
      for (const a of navActions) lookup.set(a.id, a);
      const recentSectionItems: CommandPaletteAction[] = [];
      for (const id of recentIds) {
        const match = lookup.get(id);
        if (match && recentSectionItems.length < 4) {
          shownRecentIds.add(id);
          recentSectionItems.push({
            ...match,
            section: 'Recent',
            icon: <Clock className="w-4 h-4 text-stone-400 dark:text-stone-500" />,
          });
        }
      }
      if (recentSectionItems.length > 0) {
        list.push(...recentSectionItems);
      }
    }

    if (includeActions && !parsed.isQuickAddExplicit) {
      list.push(
        ...coreActions.filter((a) => !shownRecentIds.has(a.id) && matchesAction(a))
      );
      list.push(
        ...navActions.filter((a) => !shownRecentIds.has(a.id) && matchesAction(a))
      );
    }

    // 4. Today's Tasks (pending tasks show inline one-click Focus even when query is empty!)
    if (includeTasks) {
      const matchingTasks = todayItems.filter((item) => {
        if (!q) return effectiveScope === 'tasks' ? true : !item.completed;
        return filterMatchesAllTerms(
          `${item.title} ${item.category} ${item.studySubject || ''} ${item.studyTopic || ''}`,
          q
        );
      });

      const limit = q || effectiveScope === 'tasks' ? 8 : 4;
      for (const item of matchingTasks.slice(0, limit)) {
        list.push({
          id: `task-toggle-${item.id}`,
          section: 'Today Tasks',
          title: item.completed ? `Unmark "${item.title}"` : `Complete "${item.title}"`,
          subtitle: `${item.category}${item.isHabit ? ' · Daily Habit' : ''}${item.duration ? ` · ${item.duration}` : ''}`,
          icon: (
            <CheckCircle2
              className={`w-4 h-4 ${item.completed ? 'text-emerald-500' : 'text-stone-400'}`}
            />
          ),
          run: () => onToggleTaskItem(item),
          secondaryAction: !item.completed
            ? {
                label: 'Focus',
                ariaLabel: `Focus on ${item.title}`,
                icon: <Play className="w-3 h-3 fill-current" />,
                run: () => onStartFocusForItem(item),
              }
            : undefined,
        });
      }
    }

    // 5. Syllabus Topics Search (when user types a query OR actively filters to Syllabus)
    if (includeSyllabus && activeSyllabusPlan && (q || effectiveScope === 'syllabus')) {
      const topicMatches: CommandPaletteAction[] = [];
      const maxTopics = effectiveScope === 'syllabus' ? 10 : 6;
      for (const sub of activeSyllabusPlan.subjects || []) {
        for (const chap of sub.chapters || []) {
          for (const top of chap.topics || []) {
            if (filterMatchesAllTerms(`${sub.name} ${chap.name} ${top.name}`, q)) {
              topicMatches.push({
                id: `syllabus-topic-${top.id}`,
                section: 'Syllabus Topics',
                title: `Focus: ${top.name}`,
                subtitle: `${sub.name} · ${chap.name} · ${top.status.replace('_', ' ')}`,
                icon: <BookOpen className="w-4 h-4 text-indigo-600 dark:text-indigo-400" />,
                run: () => onStartFocusForTopic({ id: top.id, name: top.name }, sub.name),
              });
            }
            if (topicMatches.length >= maxTopics) break;
          }
          if (topicMatches.length >= maxTopics) break;
        }
        if (topicMatches.length >= maxTopics) break;
      }
      list.push(...topicMatches);
    }

    // 6. Spaced Revision Schedules Search (when user types a query OR actively filters to Revisions)
    if (includeRevisions && revisionSchedules.length > 0 && (q || effectiveScope === 'revisions')) {
      const maxRevs = effectiveScope === 'revisions' ? 10 : 4;
      const revMatches = revisionSchedules
        .filter((r) => filterMatchesAllTerms(`${r.subject} ${r.topic}`, q))
        .slice(0, maxRevs)
        .map((r) => ({
          id: `rev-${r.id}`,
          section: 'Revisions' as const,
          title: r.topic,
          subtitle: `${r.subject} · Next rev ${r.nextRevisionDate || 'Completed'}`,
          icon: <Brain className="w-4 h-4 text-purple-600 dark:text-purple-400" />,
          run: onOpenRevisions,
        }));
      list.push(...revMatches);
    }

    return list;
  }, [
    searchQuery,
    effectiveScope,
    parsed.prefixScope,
    parsed.isQuickAddExplicit,
    parsed.quickAddTitle,
    parsed.prefersTomorrow,
    recentIds,
    todayDate,
    tomorrowDate,
    yesterdayUnfinishedCount,
    revisionsDueCount,
    theme,
    todayItems,
    activeSyllabusPlan,
    revisionSchedules,
    onQuickAddTask,
    onMoveYesterdayTasks,
    onOpenDetailedTaskModal,
    onOpenFocusMode,
    onOpenRevisions,
    onOpenMockTests,
    onOpenHabits,
    onOpenAICoach,
    onOpenWeeklyReview,
    onOpenStreakModal,
    onToggleTheme,
    onOpenAccountSettings,
    onNavigateTab,
    onToggleTaskItem,
    onStartFocusForItem,
    onStartFocusForTopic,
  ]);

  useEffect(() => {
    setActiveIndex(0);
  }, [query, selectedScope]);

  const cycleScope = useCallback((direction: 1 | -1) => {
    setSelectedScope((prev) => {
      const idx = COMMAND_SCOPES.findIndex((s) => s.id === prev);
      const nextIdx = (idx + direction + COMMAND_SCOPES.length) % COMMAND_SCOPES.length;
      return COMMAND_SCOPES[nextIdx].id;
    });
  }, []);

  useEffect(() => {
    if (!isOpen) return;
    const handleKeyDown = (e: KeyboardEvent) => {
      if (e.key === 'Escape') {
        e.preventDefault();
        onClose();
      } else if (e.key === 'Tab') {
        e.preventDefault();
        cycleScope(e.shiftKey ? -1 : 1);
      } else if (e.key === 'ArrowDown') {
        e.preventDefault();
        setActiveIndex((prev) => (actions.length > 0 ? (prev + 1) % actions.length : 0));
      } else if (e.key === 'ArrowUp') {
        e.preventDefault();
        setActiveIndex((prev) => (actions.length > 0 ? (prev - 1 + actions.length) % actions.length : 0));
      } else if (e.key === 'Enter' && actions.length > 0) {
        e.preventDefault();
        const selected = actions[activeIndex] || actions[0];
        if (selected) {
          executeAction(selected);
        }
      }
    };
    window.addEventListener('keydown', handleKeyDown);
    return () => window.removeEventListener('keydown', handleKeyDown);
  }, [isOpen, actions, activeIndex, onClose, cycleScope, executeAction]);

  useEffect(() => {
    if (!listRef.current) return;
    const activeEl = listRef.current.querySelector(`[data-cmd-idx="${activeIndex}"]`);
    if (activeEl && typeof (activeEl as HTMLElement).scrollIntoView === 'function') {
      (activeEl as HTMLElement).scrollIntoView({ block: 'nearest' });
    }
  }, [activeIndex]);

  if (!isOpen) return null;

  // Group actions preserving order for clean section headers
  const groupedSections: Array<{
    section: string;
    items: Array<{ action: CommandPaletteAction; flatIndex: number }>;
  }> = [];
  actions.forEach((action, flatIndex) => {
    const last = groupedSections[groupedSections.length - 1];
    if (last && last.section === action.section) {
      last.items.push({ action, flatIndex });
    } else {
      groupedSections.push({ section: action.section, items: [{ action, flatIndex }] });
    }
  });

  const activeOptionId = actions.length > 0 ? `cmd-opt-${activeIndex}` : undefined;

  return (
    <div
      id="command-palette-backdrop"
      className="fixed inset-0 z-[85] flex items-start justify-center pt-[6vh] sm:pt-[10vh] px-3 sm:px-4 bg-stone-950/60 backdrop-blur-xs animate-in fade-in duration-150"
      role="dialog"
      aria-modal="true"
      aria-label="Quick Command Bar"
      onClick={(e) => {
        if (e.target === e.currentTarget) onClose();
      }}
    >
      <div className="w-full max-w-xl rounded-2xl bg-white dark:bg-stone-900 border border-stone-200/90 dark:border-stone-800 shadow-2xl overflow-hidden flex flex-col max-h-[82vh] sm:max-h-[75vh] animate-in zoom-in-95 duration-150">
        {/* Search & Quick-Add Input */}
        <div className="flex items-center gap-2.5 px-4 py-3.5 border-b border-stone-200/80 dark:border-stone-800">
          <Search className="w-4 h-4 text-stone-400 shrink-0" aria-hidden="true" />
          {parsed.prefixSymbol && (
            <span className="inline-flex items-center px-1.5 py-0.5 rounded-md bg-emerald-50 dark:bg-emerald-950/70 text-emerald-700 dark:text-emerald-300 border border-emerald-200/80 dark:border-emerald-800/70 text-[10px] font-mono font-bold shrink-0">
              {parsed.isQuickAddExplicit ? 'Add' : SCOPE_LABELS[effectiveScope]}
            </span>
          )}
          <input
            ref={inputRef}
            id="command-palette-input"
            type="text"
            value={query}
            onChange={(e) => setQuery(e.target.value)}
            placeholder='Search or type a task (try "Read Polity tomorrow")...'
            aria-autocomplete="list"
            aria-controls="command-palette-listbox"
            aria-activedescendant={activeOptionId}
            className="w-full bg-transparent text-sm text-stone-900 dark:text-stone-100 placeholder:text-stone-400 dark:placeholder:text-stone-500 focus:outline-none min-w-0"
            autoComplete="off"
          />
          {query && (
            <button
              type="button"
              onClick={() => {
                setQuery('');
                inputRef.current?.focus();
              }}
              className="p-1 rounded-lg text-stone-400 hover:text-stone-700 dark:hover:text-stone-200 hover:bg-stone-100 dark:hover:bg-stone-800 cursor-pointer shrink-0 transition-colors"
              aria-label="Clear search"
            >
              <X className="w-3.5 h-3.5" />
            </button>
          )}
          <button
            type="button"
            onClick={onClose}
            className="text-[11px] font-mono text-stone-400 hover:text-stone-700 dark:hover:text-stone-200 px-1.5 py-0.5 rounded border border-stone-200 dark:border-stone-700 cursor-pointer shrink-0 transition-colors"
          >
            Esc
          </button>
        </div>

        {/* Scope Filter Chips */}
        <div
          role="tablist"
          aria-label="Filter command palette scope"
          className="flex items-center gap-1 px-3 py-2 border-b border-stone-100 dark:border-stone-800/80 bg-stone-50/70 dark:bg-stone-950/40 overflow-x-auto [scrollbar-width:none] [&::-webkit-scrollbar]:hidden"
        >
          {COMMAND_SCOPES.map((scope) => {
            const isActive = effectiveScope === scope.id;
            return (
              <button
                key={scope.id}
                id={`cmd-scope-${scope.id}`}
                type="button"
                role="tab"
                aria-selected={isActive}
                onClick={() => {
                  setSelectedScope(scope.id);
                  if (parsed.prefixScope) {
                    setQuery(parsed.searchText);
                  }
                  inputRef.current?.focus();
                }}
                className={`inline-flex items-center gap-1.5 px-2.5 py-1 rounded-lg text-[11px] font-semibold transition-all duration-150 cursor-pointer whitespace-nowrap shrink-0 ${
                  isActive
                    ? 'bg-stone-900 text-white dark:bg-emerald-500/20 dark:text-emerald-300 dark:border dark:border-emerald-500/40'
                    : 'text-stone-600 dark:text-stone-400 hover:bg-stone-200/70 dark:hover:bg-stone-800/80 hover:text-stone-900 dark:hover:text-stone-100'
                }`}
              >
                <span>{scope.label}</span>
                {scope.prefixHint && (
                  <kbd
                    className={`hidden sm:inline font-mono text-[9.5px] leading-none ${
                      isActive
                        ? 'text-stone-300 dark:text-emerald-300/80'
                        : 'text-stone-400 dark:text-stone-500'
                    }`}
                  >
                    {scope.prefixHint}
                  </kbd>
                )}
              </button>
            );
          })}
        </div>

        {/* Results List */}
        <div
          ref={listRef}
          id="command-palette-listbox"
          role="listbox"
          aria-label="Command palette results"
          className="overflow-y-auto flex-1 py-2 px-2 overscroll-contain"
        >
          {groupedSections.length === 0 ? (
            <div className="py-10 px-4 text-center space-y-2">
              <p className="text-xs font-medium text-stone-600 dark:text-stone-300">
                No matching items in {SCOPE_LABELS[effectiveScope]}.
              </p>
              <p className="text-[11px] text-stone-400 dark:text-stone-500">
                Try pressing <kbd className="font-mono px-1 py-0.5 rounded bg-stone-100 dark:bg-stone-800 border border-stone-200 dark:border-stone-700">Tab</kbd> to switch scope, or start with <kbd className="font-mono px-1 py-0.5 rounded bg-stone-100 dark:bg-stone-800 border border-stone-200 dark:border-stone-700">+</kbd> to quick-add a task.
              </p>
            </div>
          ) : (
            groupedSections.map((group) => (
              <div key={group.section} className="mb-2 last:mb-0">
                <div className="px-3 py-1.5 text-[10.5px] font-semibold uppercase tracking-wider text-stone-400 dark:text-stone-500">
                  {group.section}
                </div>
                <div className="space-y-0.5">
                  {group.items.map(({ action, flatIndex }) => {
                    const isSelected = flatIndex === activeIndex;
                    return (
                      <div
                        key={`${group.section}-${action.id}`}
                        id={`cmd-opt-${flatIndex}`}
                        role="option"
                        aria-selected={isSelected}
                        data-cmd-idx={flatIndex}
                        onMouseEnter={() => setActiveIndex(flatIndex)}
                        onClick={() => executeAction(action)}
                        className={`w-full px-3 py-2.5 rounded-xl flex items-center justify-between gap-2.5 text-left transition-colors cursor-pointer ${
                          isSelected
                            ? 'bg-emerald-50/90 dark:bg-emerald-950/40 text-stone-900 dark:text-stone-50'
                            : 'text-stone-700 dark:text-stone-300 hover:bg-stone-100/70 dark:hover:bg-stone-800/50'
                        }`}
                      >
                        <div className="flex items-center gap-3 min-w-0 flex-1">
                          <span className="shrink-0" aria-hidden="true">
                            {action.icon}
                          </span>
                          <div className="min-w-0 flex-1">
                            <div className="text-xs font-semibold truncate">{action.title}</div>
                            {action.subtitle && (
                              <div className="text-[11px] text-stone-500 dark:text-stone-400 truncate mt-0.5">
                                {action.subtitle}
                              </div>
                            )}
                          </div>
                        </div>

                        <div className="flex items-center gap-1.5 shrink-0">
                          {action.secondaryAction && (
                            <button
                              type="button"
                              aria-label={action.secondaryAction.ariaLabel}
                              onClick={(e) => {
                                e.stopPropagation();
                                onClose();
                                action.secondaryAction!.run();
                              }}
                              className="inline-flex items-center gap-1 px-2 py-1 rounded-lg text-[10.5px] font-semibold bg-white dark:bg-stone-800 text-emerald-700 dark:text-emerald-300 border border-emerald-200/80 dark:border-emerald-800/70 hover:bg-emerald-600 hover:text-white hover:border-emerald-600 transition-colors cursor-pointer"
                            >
                              {action.secondaryAction.icon}
                              <span>{action.secondaryAction.label}</span>
                            </button>
                          )}
                          {isSelected ? (
                            <CornerDownLeft
                              className="w-3.5 h-3.5 text-emerald-600 dark:text-emerald-400 shrink-0"
                              aria-hidden="true"
                            />
                          ) : (
                            !action.secondaryAction && (
                              <ArrowRight
                                className="w-3.5 h-3.5 text-stone-300 dark:text-stone-700 shrink-0"
                                aria-hidden="true"
                              />
                            )
                          )}
                        </div>
                      </div>
                    );
                  })}
                </div>
              </div>
            ))
          )}
        </div>

        {/* Footer Hints */}
        <div className="px-4 py-2.5 border-t border-stone-200/80 dark:border-stone-800 bg-stone-50/90 dark:bg-stone-950/60 flex items-center justify-between gap-2 text-[11px] text-stone-500 dark:text-stone-400">
          <span className="truncate">
            <span className="hidden sm:inline">↑↓ Navigate · Tab Filter · Enter Run · Esc Close</span>
            <span className="sm:hidden">Tap item or Focus · + quick add</span>
          </span>
          <span className="font-mono text-[10.5px] tabular-nums shrink-0">
            {actions.length} {actions.length === 1 ? 'result' : 'results'}
          </span>
        </div>
      </div>
    </div>
  );
};
