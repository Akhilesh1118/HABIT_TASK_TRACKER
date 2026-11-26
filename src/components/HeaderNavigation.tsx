import React from 'react';
import {
  Award,
  BarChart3,
  BookOpen,
  Brain,
  CalendarDays,
  CheckCircle2,
  Lightbulb,
  ListPlus,
  ListTodo,
  Trophy,
} from 'lucide-react';

export type HeaderTabId = 'today' | 'schedule' | 'analytics' | 'syllabus';

export type HeaderNavGroup = 'primary' | 'study' | 'insights';

export interface HeaderNavItem {
  key: string;
  group: HeaderNavGroup;
  desktopId?: string;
  stripId?: string;
  drawerId?: string;
  toolsMenuId?: string;
  label: string;
  stripLabel: string;
  drawerLabel: string;
  drawerDescription: string;
  title: string;
  isActive?: boolean;
  badgeText?: string;
  badgeVariant?: 'emerald' | 'purple';
  tone?: 'default' | 'emerald' | 'purple' | 'amber' | 'indigo';
  renderIcon: (context: 'desktop' | 'strip' | 'drawer' | 'tools') => React.ReactNode;
  onSelect: () => void;
}

export interface BuildHeaderNavItemsParams {
  activeTab: HeaderTabId;
  productivityScore: number;
  revisionsDueCount?: number;
  onSelectTab?: (tab: HeaderTabId) => void;
  onGoToToday: () => void;
  onNavigateHome?: () => void;
  onOpenHabitManager: () => void;
  onOpenRevisionModal?: () => void;
  onOpenMockTests?: () => void;
  onOpenAICoach?: () => void;
  onOpenWeeklyReview?: () => void;
  onOpenMilestones?: () => void;
  onOpenSuggestModal?: () => void;
}

/**
 * Single source of truth for all Header navigation items across:
 * - Desktop / Tablet top segmented bar + Tools dropdown (>= 768px)
 * - Medium / Wide horizontal navigation strip (640px - 767px)
 * - Mobile portrait hamburger navigation menu (< 640px)
 */
export function buildHeaderNavItems({
  activeTab,
  productivityScore,
  revisionsDueCount,
  onSelectTab,
  onGoToToday,
  onNavigateHome,
  onOpenHabitManager,
  onOpenRevisionModal,
  onOpenMockTests,
  onOpenAICoach,
  onOpenWeeklyReview,
  onOpenMilestones,
  onOpenSuggestModal,
}: BuildHeaderNavItemsParams): HeaderNavItem[] {
  const items: HeaderNavItem[] = [];

  if (onSelectTab) {
    items.push(
      {
        key: 'today',
        group: 'primary',
        desktopId: 'nav-tab-today',
        stripId: 'mobile-nav-today',
        drawerId: 'mobile-drawer-today',
        label: 'Today',
        stripLabel: 'Today',
        drawerLabel: "Today's Tasks",
        drawerDescription: 'Clean focus view',
        title: "Today's Focused Execution View",
        isActive: activeTab === 'today',
        tone: 'emerald',
        renderIcon: (ctx) => (
          <CheckCircle2
            className={
              ctx === 'desktop'
                ? 'w-3.5 h-3.5 text-emerald-500 shrink-0'
                : ctx === 'strip'
                ? `w-4 h-4 shrink-0 ${activeTab === 'today' ? 'text-white' : 'text-emerald-500'}`
                : 'w-4 h-4 text-emerald-600 dark:text-emerald-400 shrink-0'
            }
          />
        ),
        onSelect: () => {
          onSelectTab('today');
          onGoToToday();
        },
      },
      {
        key: 'schedule',
        group: 'primary',
        desktopId: 'nav-tab-schedule',
        stripId: 'mobile-nav-schedule',
        drawerId: 'mobile-drawer-schedule',
        label: 'Schedule',
        stripLabel: 'Schedule',
        drawerLabel: 'Full Schedule',
        drawerDescription: 'Monthly calendar grid',
        title: 'Full Monthly Calendar & Schedule',
        isActive: activeTab === 'schedule',
        tone: 'default',
        renderIcon: (ctx) => (
          <ListTodo
            className={
              ctx === 'desktop'
                ? 'w-3.5 h-3.5 shrink-0'
                : ctx === 'strip'
                ? 'w-4 h-4 shrink-0'
                : 'w-4 h-4 text-emerald-600 dark:text-emerald-400 shrink-0'
            }
          />
        ),
        onSelect: () => {
          if (onNavigateHome) {
            onNavigateHome();
          } else {
            onSelectTab('schedule');
          }
        },
      },
      {
        key: 'analytics',
        group: 'primary',
        desktopId: 'nav-tab-analytics',
        stripId: 'mobile-nav-analytics',
        drawerId: 'mobile-drawer-analytics',
        label: 'Analytics',
        stripLabel: 'Analytics',
        drawerLabel: 'Productivity',
        drawerDescription: 'Analytics & trends',
        title: 'Analytics & Productivity Score',
        isActive: activeTab === 'analytics',
        badgeText: `${productivityScore}%`,
        badgeVariant: 'emerald',
        tone: 'default',
        renderIcon: (ctx) => (
          <BarChart3
            className={
              ctx === 'desktop'
                ? 'w-3.5 h-3.5 text-emerald-500 shrink-0'
                : ctx === 'strip'
                ? 'w-4 h-4 text-emerald-500 shrink-0'
                : 'w-4 h-4 text-emerald-600 dark:text-emerald-400 shrink-0'
            }
          />
        ),
        onSelect: () => onSelectTab('analytics'),
      },
      {
        key: 'syllabus',
        group: 'primary',
        desktopId: 'nav-tab-syllabus',
        stripId: 'mobile-nav-syllabus',
        drawerId: 'mobile-drawer-syllabus',
        label: 'Syllabus',
        stripLabel: 'Syllabus',
        drawerLabel: 'Syllabus',
        drawerDescription: 'Curriculum & revision',
        title: 'Syllabus Manager — Track subjects, chapters, topics and revisions',
        isActive: activeTab === 'syllabus',
        tone: 'indigo',
        renderIcon: (ctx) => (
          <BookOpen
            className={
              ctx === 'desktop'
                ? 'w-3.5 h-3.5 text-indigo-500 shrink-0'
                : 'w-4 h-4 text-indigo-500 shrink-0'
            }
          />
        ),
        onSelect: () => onSelectTab('syllabus'),
      }
    );
  }

  if (onOpenRevisionModal) {
    items.push({
      key: 'revisions',
      group: 'study',
      stripId: 'mobile-nav-revisions',
      drawerId: 'mobile-drawer-revisions',
      toolsMenuId: 'spaced-revision-nav-btn',
      label: 'Spaced Revisions',
      stripLabel: 'Revision',
      drawerLabel: 'Spaced Revisions',
      drawerDescription: 'Ebbinghaus retention',
      title: 'Spaced Revision System',
      badgeText:
        revisionsDueCount !== undefined && revisionsDueCount > 0
          ? String(revisionsDueCount)
          : undefined,
      badgeVariant: 'purple',
      tone: 'purple',
      renderIcon: (ctx) =>
        ctx === 'tools' ? (
          <Brain className="w-4 h-4 text-purple-500 shrink-0" />
        ) : (
          <span className="text-sm leading-none" aria-hidden="true">
            🧠
          </span>
        ),
      onSelect: onOpenRevisionModal,
    });
  }

  if (onOpenMockTests) {
    items.push({
      key: 'mocks',
      group: 'study',
      stripId: 'mobile-nav-mocks',
      drawerId: 'mobile-drawer-mocks',
      toolsMenuId: 'header-mock-tests-btn',
      label: 'Mock Tests',
      stripLabel: 'Mocks',
      drawerLabel: 'Mock Tests',
      drawerDescription: 'Exam prep & scores',
      title: 'Mock Tests Tracker',
      tone: 'amber',
      renderIcon: (ctx) => (
        <Award
          className={
            ctx === 'strip'
              ? 'w-3.5 h-3.5 text-amber-500 shrink-0'
              : ctx === 'drawer'
              ? 'w-4 h-4 text-amber-600 dark:text-amber-400 shrink-0'
              : 'w-4 h-4 text-amber-500 shrink-0'
          }
        />
      ),
      onSelect: onOpenMockTests,
    });
  }

  items.push({
    key: 'habits',
    group: 'study',
    stripId: 'mobile-nav-habits',
    drawerId: 'mobile-drawer-habits',
    toolsMenuId: 'manage-habits-btn',
    label: 'Manage Habits',
    stripLabel: 'Habits',
    drawerLabel: 'Habit Manager',
    drawerDescription: 'Recurring consistency',
    title: 'Manage Habits',
    tone: 'default',
    renderIcon: (ctx) => (
      <ListPlus
        className={
          ctx === 'strip'
            ? 'w-3.5 h-3.5 text-emerald-500 shrink-0'
            : 'w-4 h-4 text-emerald-500 shrink-0'
        }
      />
    ),
    onSelect: onOpenHabitManager,
  });

  if (onOpenAICoach) {
    items.push({
      key: 'ai-coach',
      group: 'insights',
      stripId: 'mobile-nav-ai-coach',
      drawerId: 'mobile-drawer-ai-coach',
      toolsMenuId: 'header-ai-coach-btn',
      label: 'AI Coach',
      stripLabel: 'AI Coach',
      drawerLabel: 'AI Coach',
      drawerDescription: 'Adaptive guidance',
      title: 'AI Coach',
      tone: 'indigo',
      renderIcon: (ctx) => (
        <Brain
          className={
            ctx === 'strip'
              ? 'w-3.5 h-3.5 text-indigo-500 shrink-0'
              : 'w-4 h-4 text-indigo-500 shrink-0'
          }
        />
      ),
      onSelect: onOpenAICoach,
    });
  }

  if (onOpenWeeklyReview) {
    items.push({
      key: 'weekly-review',
      group: 'insights',
      stripId: 'mobile-nav-weekly-review',
      drawerId: 'mobile-drawer-weekly-review',
      label: 'Weekly Review',
      stripLabel: 'Review',
      drawerLabel: 'Weekly Review',
      drawerDescription: 'Weekly retrospectives',
      title: 'Weekly Review',
      tone: 'default',
      renderIcon: (ctx) => (
        <CalendarDays
          className={
            ctx === 'strip'
              ? 'w-3.5 h-3.5 text-stone-500 shrink-0'
              : 'w-4 h-4 text-stone-500 shrink-0'
          }
        />
      ),
      onSelect: onOpenWeeklyReview,
    });
  }

  if (onOpenMilestones) {
    items.push({
      key: 'milestones',
      group: 'insights',
      stripId: 'mobile-nav-milestones',
      drawerId: 'mobile-drawer-milestones',
      label: 'Badges & Milestones',
      stripLabel: 'Badges',
      drawerLabel: 'Badges',
      drawerDescription: 'Milestones & streaks',
      title: 'Badges & Milestones',
      tone: 'default',
      renderIcon: (ctx) => (
        <Trophy
          className={
            ctx === 'strip'
              ? 'w-3.5 h-3.5 text-amber-500 shrink-0'
              : 'w-4 h-4 text-amber-500 shrink-0'
          }
        />
      ),
      onSelect: onOpenMilestones,
    });
  }

  if (onOpenSuggestModal) {
    items.push({
      key: 'suggest',
      group: 'insights',
      stripId: 'mobile-nav-suggest',
      drawerId: 'mobile-drawer-suggest-feature-btn',
      toolsMenuId: 'header-suggest-feature-btn',
      label: 'Suggest Feature',
      stripLabel: 'Suggest',
      drawerLabel: 'Suggest',
      drawerDescription: 'Share ideas & feedback',
      title: 'Suggest Feature / Feedback',
      tone: 'amber',
      renderIcon: (ctx) => (
        <Lightbulb
          className={
            ctx === 'strip'
              ? 'w-3.5 h-3.5 text-amber-500 shrink-0'
              : 'w-4 h-4 text-amber-500 shrink-0'
          }
        />
      ),
      onSelect: onOpenSuggestModal,
    });
  }

  return items;
}

interface HeaderNavigationProps {
  items: HeaderNavItem[];
  variant: 'desktop-tabs' | 'tools-menu' | 'horizontal-strip' | 'mobile-drawer';
  onItemExecuted?: () => void;
}

/**
 * Shared HeaderNavigation renderer backed by the single HeaderNavItem[] source of truth.
 */
export const HeaderNavigation: React.FC<HeaderNavigationProps> = React.memo(
  ({ items, variant, onItemExecuted }) => {
    const handlePress = (item: HeaderNavItem) => {
      onItemExecuted?.();
      item.onSelect();
    };

    if (variant === 'desktop-tabs') {
      const primaryItems = items.filter((item) => item.group === 'primary');
      if (primaryItems.length === 0) return null;

      return (
        <nav
          aria-label="Primary Navigation"
          className="hidden md:flex items-center p-1 bg-stone-100 dark:bg-stone-900 border border-stone-200/60 dark:border-stone-800 rounded-xl text-xs font-semibold shrink-0"
        >
          {primaryItems.map((item) => {
            const activeClass =
              item.key === 'today'
                ? 'bg-white dark:bg-stone-800 text-emerald-700 dark:text-emerald-400 shadow-xs font-bold'
                : 'bg-white dark:bg-stone-800 text-stone-900 dark:text-white shadow-xs font-bold';

            return (
              <button
                key={item.key}
                id={item.desktopId}
                type="button"
                onClick={() => handlePress(item)}
                aria-current={item.isActive ? 'page' : undefined}
                className={`flex items-center space-x-1.5 px-2.5 lg:px-3 py-1.5 rounded-lg transition-all duration-150 ease-out active:scale-95 cursor-pointer whitespace-nowrap shrink-0 ${
                  item.isActive
                    ? activeClass
                    : 'text-stone-600 dark:text-stone-400 hover:text-stone-900 dark:hover:text-white'
                }`}
                title={item.title}
              >
                {item.renderIcon('desktop')}
                <span>{item.label}</span>
                {item.badgeText && (
                  <span className="font-mono text-[11px] font-bold tabular-nums text-emerald-700 dark:text-emerald-400">
                    {item.badgeText}
                  </span>
                )}
              </button>
            );
          })}
        </nav>
      );
    }

    if (variant === 'tools-menu') {
      const studyItems = items.filter((item) => item.group === 'study');
      const insightItems = items.filter((item) => item.group === 'insights');

      return (
        <>
          <div className="px-2.5 pt-1 pb-0.5 text-[10px] font-bold uppercase tracking-wider text-stone-400 dark:text-stone-500">
            Study &amp; Habits
          </div>

          {studyItems.map((item) => (
            <button
              key={item.key}
              id={item.toolsMenuId}
              role="menuitem"
              type="button"
              onClick={() => handlePress(item)}
              className="w-full text-left px-3 py-2 rounded-xl text-xs font-medium text-stone-700 dark:text-stone-200 hover:bg-stone-100 dark:hover:bg-stone-800 flex items-center justify-between cursor-pointer transition-all duration-150 ease-out active:scale-95"
            >
              <div className="flex items-center space-x-2.5">
                {item.renderIcon('tools')}
                <span>{item.label}</span>
              </div>
              {item.badgeText && (
                <span className="font-mono text-[11px] font-bold tabular-nums text-purple-700 dark:text-purple-300">
                  {item.badgeText} due
                </span>
              )}
            </button>
          ))}

          {insightItems.length > 0 && (
            <>
              <div className="my-1 border-t border-stone-100 dark:border-stone-800" />
              <div className="px-2.5 pt-1 pb-0.5 text-[10px] font-bold uppercase tracking-wider text-stone-400 dark:text-stone-500">
                Insights &amp; Feedback
              </div>
              {insightItems.map((item) => (
                <button
                  key={item.key}
                  id={item.toolsMenuId}
                  role="menuitem"
                  type="button"
                  onClick={() => handlePress(item)}
                  className="w-full text-left px-3 py-2 rounded-xl text-xs font-medium text-stone-700 dark:text-stone-200 hover:bg-stone-100 dark:hover:bg-stone-800 flex items-center space-x-2.5 cursor-pointer transition-all duration-150 ease-out active:scale-95"
                >
                  {item.renderIcon('tools')}
                  <span>{item.label}</span>
                </button>
              ))}
            </>
          )}
        </>
      );
    }

    if (variant === 'horizontal-strip') {
      return (
        <nav
          id="mobile-navigation-strip"
          aria-label="Horizontal Navigation Bar"
          className="flex items-center gap-2 px-3 pr-8 py-1.5 overflow-x-auto whitespace-nowrap scrollbar-none select-none touch-pan-x overscroll-x-contain motion-safe:scroll-smooth text-xs font-semibold [-ms-overflow-style:none] [scrollbar-width:none] [&::-webkit-scrollbar]:hidden"
        >
          {items.map((item) => {
            const isPrimary = item.group === 'primary';
            let pillClasses =
              'bg-white dark:bg-stone-800 text-stone-700 dark:text-stone-300 border border-stone-200/80 dark:border-stone-700 hover:bg-stone-100 dark:hover:bg-stone-750';

            if (item.isActive && item.key === 'today') {
              pillClasses =
                'bg-emerald-600 text-white shadow-xs border border-emerald-500 ring-2 ring-emerald-500/20';
            } else if (item.isActive) {
              pillClasses =
                'bg-stone-900 dark:bg-stone-100 text-white dark:text-stone-950 shadow-xs ring-2 ring-stone-900/20 dark:ring-stone-100/20';
            } else if (item.key === 'revisions') {
              pillClasses =
                'bg-purple-50 dark:bg-purple-950/40 text-purple-900 dark:text-purple-200 border border-purple-200/90 dark:border-purple-800/80 hover:bg-purple-100 dark:hover:bg-purple-900/60';
            } else if (item.key === 'ai-coach') {
              pillClasses =
                'bg-indigo-50 dark:bg-indigo-950/40 text-indigo-900 dark:text-indigo-300 border border-indigo-200/80 dark:border-indigo-800/70 hover:bg-indigo-100 dark:hover:bg-indigo-900/50';
            }

            return (
              <button
                key={item.key}
                id={item.stripId}
                type="button"
                onClick={() => handlePress(item)}
                aria-current={item.isActive ? 'page' : undefined}
                className={`min-h-[40px] ${
                  isPrimary || item.key === 'revisions' ? 'px-3.5 font-bold' : 'px-3 font-medium'
                } py-2 rounded-xl shrink-0 transition-all duration-150 ease-out flex items-center space-x-1.5 cursor-pointer text-xs active:scale-95 ${pillClasses}`}
                title={item.title}
              >
                {item.renderIcon('strip')}
                <span>{item.stripLabel}</span>
                {item.badgeText && item.badgeVariant === 'emerald' && (
                  <span
                    className={`font-mono text-[10.5px] px-1.5 py-0.5 rounded-md font-bold ${
                      item.isActive
                        ? 'bg-emerald-500/20 text-emerald-300 dark:text-emerald-700'
                        : 'bg-emerald-100 dark:bg-emerald-950/80 text-emerald-700 dark:text-emerald-300'
                    }`}
                  >
                    {item.badgeText}
                  </span>
                )}
                {item.badgeText && item.badgeVariant === 'purple' && (
                  <span className="px-1.5 py-0.5 rounded-full text-[10px] bg-purple-200 dark:bg-purple-900 text-purple-900 dark:text-purple-200 font-extrabold">
                    {item.badgeText}
                  </span>
                )}
              </button>
            );
          })}
        </nav>
      );
    }

    // variant === 'mobile-drawer' (Single mobile navigation menu for < 640px)
    const drawerGridItems = items.filter(
      (item) => item.key !== 'milestones' && item.key !== 'suggest'
    );

    return (
      <nav aria-label="Mobile Navigation Menu" className="grid grid-cols-2 gap-2 text-xs font-semibold">
        {drawerGridItems.map((item) => {
          let cardClasses =
            'bg-stone-50 dark:bg-stone-900 border-stone-200 dark:border-stone-800 text-stone-800 dark:text-stone-200';
          let subtitleClasses = 'text-stone-500 dark:text-stone-400';

          if (item.isActive) {
            cardClasses =
              'bg-emerald-50 dark:bg-emerald-950/40 border-emerald-300 dark:border-emerald-800 text-emerald-950 dark:text-emerald-200 shadow-xs';
          } else if (item.tone === 'purple') {
            cardClasses =
              'border-purple-200 dark:border-purple-900/60 bg-purple-50/60 dark:bg-purple-950/30 text-purple-950 dark:text-purple-200';
            subtitleClasses = 'text-purple-700 dark:text-purple-400';
          } else if (item.tone === 'amber') {
            cardClasses =
              'border-amber-200 dark:border-amber-900/60 bg-amber-50/60 dark:bg-amber-950/30 text-amber-950 dark:text-amber-200';
            subtitleClasses = 'text-amber-700 dark:text-amber-400';
          } else if (item.tone === 'indigo') {
            cardClasses =
              'border-indigo-200 dark:border-indigo-900/60 bg-indigo-50/60 dark:bg-indigo-950/30 text-indigo-950 dark:text-indigo-200';
            subtitleClasses = 'text-indigo-700 dark:text-indigo-400';
          }

          return (
            <button
              key={item.key}
              id={item.drawerId}
              type="button"
              onClick={() => handlePress(item)}
              aria-current={item.isActive ? 'page' : undefined}
              className={`p-3 rounded-xl border text-left flex flex-col justify-between space-y-1 transition-all duration-150 ease-out cursor-pointer active:scale-95 ${cardClasses}`}
            >
              <div className="flex items-center justify-between">
                {item.renderIcon('drawer')}
                {item.isActive && <span className="w-2 h-2 rounded-full bg-emerald-500" />}
                {!item.isActive && item.badgeText && item.badgeVariant === 'emerald' && (
                  <span className="text-[10px] font-mono font-bold bg-emerald-100 dark:bg-emerald-950 text-emerald-800 dark:text-emerald-300 px-1.5 py-0.2 rounded">
                    {item.badgeText}
                  </span>
                )}
                {!item.isActive && item.badgeText && item.badgeVariant === 'purple' && (
                  <span className="text-[10px] font-mono font-bold bg-purple-200 dark:bg-purple-900 text-purple-900 dark:text-purple-200 px-1.5 py-0.2 rounded-full">
                    {item.badgeText}
                  </span>
                )}
              </div>
              <span className="font-bold">{item.drawerLabel}</span>
              <span className={`text-[10px] font-normal ${subtitleClasses}`}>
                {item.drawerDescription}
              </span>
            </button>
          );
        })}
      </nav>
    );
  }
);

HeaderNavigation.displayName = 'HeaderNavigation';
