import React, { useState, useEffect, useMemo, useRef } from 'react';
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
  X,
} from 'lucide-react';
import { DailySummaryItem, SyllabusPlan, TopicRevisionSchedule } from '../types';

export interface CommandPaletteAction {
  id: string;
  section: 'Quick Add' | 'Actions' | 'Navigate' | 'Today Tasks' | 'Syllabus Topics' | 'Revisions';
  title: string;
  subtitle?: string;
  keywords?: string;
  icon: React.ReactNode;
  run: () => void;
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
  const [activeIndex, setActiveIndex] = useState(0);
  const inputRef = useRef<HTMLInputElement>(null);
  const listRef = useRef<HTMLDivElement>(null);

  useEffect(() => {
    if (isOpen) {
      setQuery('');
      setActiveIndex(0);
      setTimeout(() => inputRef.current?.focus(), 10);
    }
  }, [isOpen]);

  const cleanedQuickAddTitle = useMemo(() => {
    const trimmed = query.trim();
    if (!trimmed) return '';
    return trimmed.replace(/^(add|new|task|\+)\s+/i, '').trim();
  }, [query]);

  const actions = useMemo<CommandPaletteAction[]>(() => {
    const q = query.trim().toLowerCase();
    const list: CommandPaletteAction[] = [];

    // 1. Instant Quick-Add Task whenever user types a query
    if (cleanedQuickAddTitle.length >= 2) {
      list.push({
        id: 'quick-add-today',
        section: 'Quick Add',
        title: `Add "${cleanedQuickAddTitle}" to Today`,
        subtitle: `Creates task on ${todayDate}`,
        icon: <Plus className="w-4 h-4 text-emerald-600 dark:text-emerald-400" />,
        run: () => onQuickAddTask(cleanedQuickAddTitle, todayDate),
      });
      list.push({
        id: 'quick-add-tomorrow',
        section: 'Quick Add',
        title: `Add "${cleanedQuickAddTitle}" to Tomorrow`,
        subtitle: `Schedules task on ${tomorrowDate}`,
        icon: <Calendar className="w-4 h-4 text-sky-600 dark:text-sky-400" />,
        run: () => onQuickAddTask(cleanedQuickAddTitle, tomorrowDate),
      });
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

    const matchesQuery = (action: CommandPaletteAction) => {
      if (!q) return true;
      const haystack = `${action.title} ${action.subtitle || ''} ${action.keywords || ''}`.toLowerCase();
      return q.split(/\s+/).every((part) => haystack.includes(part));
    };

    list.push(...coreActions.filter(matchesQuery));
    list.push(...navActions.filter(matchesQuery));

    // 4. Today's Tasks (always show pending ones when searching, or top 4 when empty)
    const matchingTasks = todayItems.filter((item) => {
      if (!q) return !item.completed;
      const haystack = `${item.title} ${item.category} ${item.studySubject || ''} ${item.studyTopic || ''}`.toLowerCase();
      return q.split(/\s+/).every((part) => haystack.includes(part));
    });

    for (const item of matchingTasks.slice(0, q ? 6 : 4)) {
      list.push({
        id: `task-toggle-${item.id}`,
        section: 'Today Tasks',
        title: item.completed ? `Unmark "${item.title}"` : `Complete "${item.title}"`,
        subtitle: `${item.category}${item.isHabit ? ' · Daily Habit' : ''}${item.duration ? ` · ${item.duration}` : ''}`,
        icon: <CheckCircle2 className={`w-4 h-4 ${item.completed ? 'text-emerald-500' : 'text-stone-400'}`} />,
        run: () => onToggleTaskItem(item),
      });
      if (!item.completed && q) {
        list.push({
          id: `task-focus-${item.id}`,
          section: 'Today Tasks',
          title: `Focus on "${item.title}"`,
          subtitle: `Launch Zen Focus Timer · ${item.category}`,
          icon: <Play className="w-4 h-4 text-emerald-600 dark:text-emerald-400" />,
          run: () => onStartFocusForItem(item),
        });
      }
    }

    // 5. Syllabus Topics Search (when user types a query)
    if (q && activeSyllabusPlan) {
      const topicMatches: CommandPaletteAction[] = [];
      for (const sub of activeSyllabusPlan.subjects || []) {
        for (const chap of sub.chapters || []) {
          for (const top of chap.topics || []) {
            const hay = `${sub.name} ${chap.name} ${top.name}`.toLowerCase();
            if (q.split(/\s+/).every((part) => hay.includes(part))) {
              topicMatches.push({
                id: `syllabus-topic-${top.id}`,
                section: 'Syllabus Topics',
                title: `Focus: ${top.name}`,
                subtitle: `${sub.name} · ${chap.name} · ${top.status.replace('_', ' ')}`,
                icon: <BookOpen className="w-4 h-4 text-indigo-600 dark:text-indigo-400" />,
                run: () => onStartFocusForTopic({ id: top.id, name: top.name }, sub.name),
              });
            }
            if (topicMatches.length >= 6) break;
          }
          if (topicMatches.length >= 6) break;
        }
        if (topicMatches.length >= 6) break;
      }
      list.push(...topicMatches);
    }

    // 6. Spaced Revision Schedules Search (when user types a query)
    if (q && revisionSchedules.length > 0) {
      const revMatches = revisionSchedules
        .filter((r) => {
          const hay = `${r.subject} ${r.topic}`.toLowerCase();
          return q.split(/\s+/).every((part) => hay.includes(part));
        })
        .slice(0, 4)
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
    query,
    cleanedQuickAddTitle,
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
  }, [query]);

  useEffect(() => {
    if (!isOpen) return;
    const handleKeyDown = (e: KeyboardEvent) => {
      if (e.key === 'Escape') {
        e.preventDefault();
        onClose();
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
          onClose();
          selected.run();
        }
      }
    };
    window.addEventListener('keydown', handleKeyDown);
    return () => window.removeEventListener('keydown', handleKeyDown);
  }, [isOpen, actions, activeIndex, onClose]);

  useEffect(() => {
    if (!listRef.current) return;
    const activeEl = listRef.current.querySelector(`[data-cmd-idx="${activeIndex}"]`);
    if (activeEl && typeof (activeEl as HTMLElement).scrollIntoView === 'function') {
      (activeEl as HTMLElement).scrollIntoView({ block: 'nearest' });
    }
  }, [activeIndex]);

  if (!isOpen) return null;

  // Group actions preserving order for clean section headers
  const groupedSections: Array<{ section: string; items: Array<{ action: CommandPaletteAction; flatIndex: number }> }> =
    [];
  actions.forEach((action, flatIndex) => {
    const last = groupedSections[groupedSections.length - 1];
    if (last && last.section === action.section) {
      last.items.push({ action, flatIndex });
    } else {
      groupedSections.push({ section: action.section, items: [{ action, flatIndex }] });
    }
  });

  return (
    <div
      id="command-palette-backdrop"
      className="fixed inset-0 z-[85] flex items-start justify-center pt-[10vh] px-4 bg-stone-950/60 backdrop-blur-xs animate-in fade-in duration-150"
      role="dialog"
      aria-modal="true"
      aria-label="Quick Command Bar"
      onClick={(e) => {
        if (e.target === e.currentTarget) onClose();
      }}
    >
      <div className="w-full max-w-xl rounded-2xl bg-white dark:bg-stone-900 border border-stone-200 dark:border-stone-800 shadow-2xl overflow-hidden flex flex-col max-h-[75vh] animate-in zoom-in-95 duration-150">
        {/* Search & Quick-Add Input */}
        <div className="flex items-center gap-3 px-4 py-3.5 border-b border-stone-200 dark:border-stone-800">
          <Search className="w-4 h-4 text-stone-400 shrink-0" aria-hidden="true" />
          <input
            ref={inputRef}
            id="command-palette-input"
            type="text"
            value={query}
            onChange={(e) => setQuery(e.target.value)}
            placeholder="Search tasks, syllabus, tools — or type a task to quick-add..."
            className="w-full bg-transparent text-sm text-stone-900 dark:text-stone-100 placeholder:text-stone-400 dark:placeholder:text-stone-500 focus:outline-none"
            autoComplete="off"
          />
          {query && (
            <button
              type="button"
              onClick={() => setQuery('')}
              className="p-1 rounded-lg text-stone-400 hover:text-stone-600 dark:hover:text-stone-200 cursor-pointer"
              aria-label="Clear search"
            >
              <X className="w-3.5 h-3.5" />
            </button>
          )}
          <button
            type="button"
            onClick={onClose}
            className="text-[11px] font-mono text-stone-400 hover:text-stone-700 dark:hover:text-stone-200 px-1.5 py-0.5 rounded border border-stone-200 dark:border-stone-700 cursor-pointer shrink-0"
          >
            Esc
          </button>
        </div>

        {/* Results List */}
        <div ref={listRef} className="overflow-y-auto flex-1 py-2 px-2">
          {groupedSections.length === 0 ? (
            <div className="py-10 text-center text-xs text-stone-500 dark:text-stone-400">
              No matching commands found. Keep typing to create a new task.
            </div>
          ) : (
            groupedSections.map((group) => (
              <div key={group.section} className="mb-2 last:mb-0">
                <div className="px-3 py-1.5 text-[11px] font-semibold text-stone-400 dark:text-stone-500">
                  {group.section}
                </div>
                <div className="space-y-0.5">
                  {group.items.map(({ action, flatIndex }) => {
                    const isSelected = flatIndex === activeIndex;
                    return (
                      <button
                        key={action.id}
                        type="button"
                        data-cmd-idx={flatIndex}
                        onMouseEnter={() => setActiveIndex(flatIndex)}
                        onClick={() => {
                          onClose();
                          action.run();
                        }}
                        className={`w-full px-3 py-2.5 rounded-xl flex items-center justify-between gap-3 text-left transition-colors cursor-pointer ${
                          isSelected
                            ? 'bg-stone-100 dark:bg-stone-800 text-stone-900 dark:text-stone-100'
                            : 'text-stone-700 dark:text-stone-300 hover:bg-stone-50 dark:hover:bg-stone-800/50'
                        }`}
                      >
                        <div className="flex items-center gap-3 min-w-0">
                          <span className="shrink-0" aria-hidden="true">
                            {action.icon}
                          </span>
                          <div className="min-w-0">
                            <div className="text-xs font-semibold truncate">{action.title}</div>
                            {action.subtitle && (
                              <div className="text-[11px] text-stone-500 dark:text-stone-400 truncate mt-0.5">
                                {action.subtitle}
                              </div>
                            )}
                          </div>
                        </div>
                        {isSelected ? (
                          <CornerDownLeft className="w-3.5 h-3.5 text-stone-400 shrink-0" aria-hidden="true" />
                        ) : (
                          <ArrowRight className="w-3.5 h-3.5 text-stone-300 dark:text-stone-700 shrink-0" aria-hidden="true" />
                        )}
                      </button>
                    );
                  })}
                </div>
              </div>
            ))
          )}
        </div>

        {/* Footer Hints */}
        <div className="px-4 py-2.5 border-t border-stone-200 dark:border-stone-800 bg-stone-50 dark:bg-stone-950/60 flex items-center justify-between text-[11px] text-stone-500 dark:text-stone-400">
          <span>↑↓ Navigate · Enter Run · Esc Close</span>
          <span className="tabular-nums">{actions.length} commands</span>
        </div>
      </div>
    </div>
  );
};
