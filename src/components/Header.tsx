import React, { useState, useRef, useEffect } from 'react';
import {
  Flame,
  Calendar as CalendarIcon,
  ListPlus,
  Timer,
  BarChart3,
  ListTodo,
  AlertTriangle,
  Snowflake,
  CalendarDays,
  Brain,
  LogOut,
  Award,
  Sun,
  Moon,
  Trophy,
  ChevronDown,
  Menu,
  X,
  CheckCircle2,
  Settings,
  ShieldCheck,
  Lightbulb,
  WifiOff,
  RefreshCw,
  BookOpen,
  Search,
  LayoutGrid,
} from 'lucide-react';
import { useOnlineStatus } from '../hooks/useOnlineStatus';
import { User, StreakStatusInfo } from '../types';
import { AppLogo } from './AppLogo';

export interface HeaderProps {
  user: User;
  authUser?: { email: string; userId: string; name?: string; role?: string } | null;
  isAdmin?: boolean;
  onOpenAdminPortal?: () => void;
  onElevateToAdmin?: () => void;
  onOpenSuggestModal?: () => void;
  currentStreak: number;
  streakStatus?: StreakStatusInfo;
  onOpenStreakProtection?: () => void;
  onOpenWeeklyReview?: () => void;
  onOpenAICoach?: () => void;
  onOpenMockTests?: () => void;
  onOpenMilestones?: () => void;
  onOpenAccountSettings?: () => void;
  unlockedBadgesCount?: number;
  activeTab?: 'today' | 'schedule' | 'analytics' | 'syllabus';
  onSelectTab?: (tab: 'today' | 'schedule' | 'analytics' | 'syllabus') => void;
  productivityScore?: number;
  onGoToToday: () => void;
  onNavigateHome?: () => void;
  onOpenHabitManager: () => void;
  onOpenFocusMode?: () => void;
  onOpenZenMode?: () => void;
  isFocusActive?: boolean;
  focusTimeRemaining?: string;
  onOpenRevisionModal?: () => void;
  revisionsDueCount?: number;
  onLogout?: () => void;
  userEmail?: string;
  theme?: 'light' | 'dark';
  onToggleTheme?: () => void;
  onOpenCommandPalette?: () => void;
}

function getInitials(name?: string, email?: string): string {
  if (name && name.trim()) {
    const parts = name.trim().split(/\s+/).filter(Boolean);
    if (parts.length >= 2) {
      return (parts[0][0] + parts[parts.length - 1][0]).toUpperCase();
    }
    if (parts.length === 1 && parts[0].length > 0) {
      return parts[0][0].toUpperCase();
    }
  }
  if (email && email.trim()) {
    return email.trim()[0].toUpperCase();
  }
  return 'U';
}

export const Header: React.FC<HeaderProps> = ({
  user,
  authUser,
  isAdmin = false,
  onOpenAdminPortal,
  onElevateToAdmin,
  onOpenSuggestModal,
  currentStreak,
  streakStatus,
  onOpenStreakProtection,
  onOpenWeeklyReview,
  onOpenAICoach,
  onOpenMockTests,
  onOpenMilestones,
  unlockedBadgesCount = 0,
  activeTab = 'schedule',
  onSelectTab,
  productivityScore = 87,
  onGoToToday,
  onNavigateHome,
  onOpenHabitManager,
  onOpenFocusMode,
  onOpenZenMode,
  isFocusActive,
  focusTimeRemaining,
  onOpenRevisionModal,
  revisionsDueCount,
  onLogout,
  onOpenAccountSettings,
  userEmail,
  theme = 'light',
  onToggleTheme,
  onOpenCommandPalette,
}) => {
  const { isOnline, state: syncState, triggerSync } = useOnlineStatus();
  const [isProfileOpen, setIsProfileOpen] = useState(false);
  const [isToolsMenuOpen, setIsToolsMenuOpen] = useState(false);
  const [isMobileMenuOpen, setIsMobileMenuOpen] = useState(false);
  const [isScrolled, setIsScrolled] = useState(false);
  const dropdownRef = useRef<HTMLDivElement>(null);
  const toolsMenuRef = useRef<HTMLDivElement>(null);
  const mobileMenuRef = useRef<HTMLDivElement>(null);

  const displayEmail = authUser?.email || userEmail || user.email || 'user@example.com';
  const displayName = authUser?.name || user.name || displayEmail.split('@')[0] || 'User';
  const initials = getInitials(displayName, displayEmail);

  // Close dropdowns on outside click or escape, and track scroll for sticky header transition
  useEffect(() => {
    function handleScroll() {
      setIsScrolled(window.scrollY > 8);
    }
    handleScroll();
    window.addEventListener('scroll', handleScroll, { passive: true });

    function handleClickOutside(event: MouseEvent) {
      if (dropdownRef.current && !dropdownRef.current.contains(event.target as Node)) {
        setIsProfileOpen(false);
      }
      if (toolsMenuRef.current && !toolsMenuRef.current.contains(event.target as Node)) {
        setIsToolsMenuOpen(false);
      }
      if (mobileMenuRef.current && !mobileMenuRef.current.contains(event.target as Node)) {
        // Only close if click wasn't on the toggle button
        const target = event.target as HTMLElement;
        if (!target.closest('#mobile-menu-toggle-btn')) {
          setIsMobileMenuOpen(false);
        }
      }
    }

    function handleKeyDown(event: KeyboardEvent) {
      if (event.key === 'Escape') {
        setIsProfileOpen(false);
        setIsToolsMenuOpen(false);
        setIsMobileMenuOpen(false);
      }
    }

    document.addEventListener('mousedown', handleClickOutside);
    document.addEventListener('keydown', handleKeyDown);
    return () => {
      window.removeEventListener('scroll', handleScroll);
      document.removeEventListener('mousedown', handleClickOutside);
      document.removeEventListener('keydown', handleKeyDown);
    };
  }, []);

  const handleLaunchFocus = () => {
    setIsMobileMenuOpen(false);
    if (onOpenFocusMode) {
      onOpenFocusMode();
    } else if (onOpenZenMode) {
      onOpenZenMode();
    }
  };

  const handleBrandClick = (e: React.MouseEvent) => {
    e.preventDefault();
    setIsMobileMenuOpen(false);
    setIsProfileOpen(false);
    setIsToolsMenuOpen(false);
    if (onNavigateHome) {
      onNavigateHome();
    } else {
      if (onSelectTab) onSelectTab('schedule');
      onGoToToday();
    }
  };

  return (
    <header
      id="app-header"
      className={`sticky top-0 z-40 w-full transition-all duration-300 ease-in-out border-b ${
        isScrolled
          ? 'bg-white/95 dark:bg-stone-950/95 backdrop-blur-md shadow-md border-stone-250/90 dark:border-stone-800'
          : 'bg-white/98 dark:bg-stone-950/98 backdrop-blur-sm shadow-2xs border-stone-200/80 dark:border-stone-850'
      } pt-[env(safe-area-inset-top,0px)]`}
    >
      <div className="max-w-7xl 2xl:max-w-[1536px] mx-auto px-3 sm:px-4 lg:px-8">
        <div
          className={`flex items-center justify-between gap-2 md:gap-2.5 lg:gap-4 transition-all duration-300 ease-in-out ${
            isScrolled ? 'h-14 sm:h-[72px]' : 'h-14 sm:h-[72px] lg:h-[76px]'
          }`}
        >
          {/* ================================================================= */}
          {/* Left Zone: Clickable Brand Logo & Desktop Segmented Navigation     */}
          {/* ================================================================= */}
          <div className="flex items-center gap-2 md:gap-2.5 lg:gap-4 min-w-0 shrink-0">
            {/* Clickable Brand Wordmark - Home Navigation */}
            <button
              id="brand-home-link"
              type="button"
              onClick={handleBrandClick}
              className="flex items-center space-x-2 lg:space-x-3 text-left group cursor-pointer focus:outline-none focus-visible:ring-2 focus-visible:ring-emerald-500 focus-visible:ring-offset-2 dark:focus-visible:ring-offset-stone-950 rounded-xl p-1 -ml-1 transition-all hover:opacity-95 active:scale-[0.98] select-none shrink-0"
              title="Habit & Task Tracker — Return to Home Dashboard"
              aria-label="TaskTracker — Return to Home Dashboard"
              data-brand="TaskTracker"
            >
              <div className="relative flex items-center justify-center shrink-0 transition-transform duration-200 group-hover:scale-105">
                <AppLogo size={38} className="w-8 h-8 sm:w-9 sm:h-9 lg:w-10 lg:h-10" />
              </div>

              {/* Show brand wordmark on mobile (<768px) and desktop (>=1024px); compact logo mark on tablet (768px-1023px) to prevent nav crowding */}
              <div className="flex md:hidden lg:flex flex-col text-left leading-none min-w-0 select-none">
                <div className="flex flex-col">
                  <span className="text-[13px] sm:text-[15px] lg:text-[16px] font-black tracking-tight text-stone-950 dark:text-stone-50 group-hover:text-emerald-600 dark:group-hover:text-emerald-400 transition-colors whitespace-nowrap leading-[1.08]">
                    Habit &amp;
                  </span>
                  <span className="text-[13px] sm:text-[15px] lg:text-[16px] font-black tracking-tight text-stone-950 dark:text-stone-50 group-hover:text-emerald-600 dark:group-hover:text-emerald-400 transition-colors whitespace-nowrap leading-[1.08]">
                    Task Tracker
                  </span>
                </div>
                <span className="text-[7px] sm:text-[8.5px] lg:text-[9px] font-bold tracking-[0.14em] lg:tracking-[0.2em] text-stone-400 dark:text-stone-500 uppercase mt-0.5 leading-none select-none">
                  PLAN • FOCUS • GROW
                </span>
                <span className="sr-only">TaskTracker</span>
              </div>
            </button>

            {/* Desktop & Tablet Segmented View Switcher (Today vs Schedule vs Analytics vs Syllabus) */}
            {onSelectTab && (
              <div className="hidden md:flex items-center p-1 bg-stone-100 dark:bg-stone-900 border border-stone-200/60 dark:border-stone-800 rounded-xl text-xs font-semibold shrink-0">
                <button
                  id="nav-tab-today"
                  type="button"
                  onClick={() => {
                    onSelectTab('today');
                    onGoToToday();
                  }}
                  className={`flex items-center space-x-1.5 px-2.5 lg:px-3 py-1.5 rounded-lg transition-all cursor-pointer whitespace-nowrap shrink-0 ${
                    activeTab === 'today'
                      ? 'bg-white dark:bg-stone-800 text-emerald-700 dark:text-emerald-400 shadow-xs font-bold'
                      : 'text-stone-600 dark:text-stone-400 hover:text-stone-900 dark:hover:text-white'
                  }`}
                  title="View Today's tasks"
                >
                  <CheckCircle2 className="w-3.5 h-3.5 text-emerald-500 shrink-0" />
                  <span>Today</span>
                </button>
                <button
                  id="nav-tab-schedule"
                  type="button"
                  onClick={() => onSelectTab('schedule')}
                  className={`flex items-center space-x-1.5 px-2.5 lg:px-3 py-1.5 rounded-lg transition-all cursor-pointer whitespace-nowrap shrink-0 ${
                    activeTab === 'schedule'
                      ? 'bg-white dark:bg-stone-800 text-stone-900 dark:text-white shadow-xs font-bold'
                      : 'text-stone-600 dark:text-stone-400 hover:text-stone-900 dark:hover:text-white'
                  }`}
                  title="Full Monthly Calendar & Schedule"
                >
                  <ListTodo className="w-3.5 h-3.5 shrink-0" />
                  <span>Schedule</span>
                </button>
                <button
                  id="nav-tab-analytics"
                  type="button"
                  onClick={() => onSelectTab('analytics')}
                  className={`flex items-center space-x-1.5 px-2.5 lg:px-3 py-1.5 rounded-lg transition-all cursor-pointer whitespace-nowrap shrink-0 ${
                    activeTab === 'analytics'
                      ? 'bg-white dark:bg-stone-800 text-stone-900 dark:text-white shadow-xs font-bold'
                      : 'text-stone-600 dark:text-stone-400 hover:text-stone-900 dark:hover:text-white'
                  }`}
                >
                  <BarChart3 className="w-3.5 h-3.5 text-emerald-500 shrink-0" />
                  <span>Analytics</span>
                  <span className="font-mono text-[11px] font-bold tabular-nums text-emerald-700 dark:text-emerald-400">
                    {productivityScore}%
                  </span>
                </button>
                <button
                  id="nav-tab-syllabus"
                  type="button"
                  onClick={() => onSelectTab('syllabus')}
                  className={`flex items-center space-x-1.5 px-2.5 lg:px-3 py-1.5 rounded-lg transition-all cursor-pointer whitespace-nowrap shrink-0 ${
                    activeTab === 'syllabus'
                      ? 'bg-white dark:bg-stone-800 text-stone-900 dark:text-white shadow-xs font-bold'
                      : 'text-stone-600 dark:text-stone-400 hover:text-stone-900 dark:hover:text-white'
                  }`}
                  title="Syllabus Manager — Track subjects, chapters, topics and revisions"
                >
                  <BookOpen className="w-3.5 h-3.5 text-indigo-500 shrink-0" />
                  <span>Syllabus</span>
                </button>
              </div>
            )}
          </div>

          {/* ================================================================= */}
          {/* Right Zone: Controls, Zen CTA, Tools & Profile (Adaptive Responsive) */}
          {/* ================================================================= */}
          <div className="flex items-center space-x-1 sm:space-x-2 shrink-0">
            {/* Streak Badge (Visible on all screen sizes) */}
            <button
              id="streak-badge"
              type="button"
              onClick={onOpenStreakProtection}
              className={`flex items-center space-x-1 px-1.5 sm:px-2.5 py-1.5 rounded-xl text-xs font-bold shadow-2xs border transition-all cursor-pointer shrink-0 ${
                streakStatus?.isAtRisk
                  ? 'bg-amber-100 dark:bg-amber-950/60 text-amber-950 dark:text-amber-200 border-amber-300 dark:border-amber-700 ring-2 ring-amber-400/30 animate-pulse'
                  : streakStatus?.isTodayFrozen
                  ? 'bg-sky-100 dark:bg-sky-950/60 text-sky-950 dark:text-sky-200 border-sky-300 dark:border-sky-700 ring-1 ring-sky-400/30'
                  : 'bg-orange-50/80 dark:bg-orange-950/30 border-orange-200/80 dark:border-orange-900/40 text-orange-800 dark:text-orange-300 hover:bg-orange-100 dark:hover:bg-orange-900/50'
              }`}
              title="Streak Protection & Recovery — Click to inspect and manage"
            >
              {streakStatus?.isAtRisk ? (
                <AlertTriangle className="w-3.5 h-3.5 text-amber-600 dark:text-amber-400 shrink-0" />
              ) : streakStatus?.isTodayFrozen ? (
                <Snowflake className="w-3.5 h-3.5 text-sky-600 dark:text-sky-400 shrink-0" />
              ) : (
                <Flame className="w-3.5 h-3.5 text-orange-500 fill-orange-500 shrink-0" />
              )}
              <span className="font-mono text-xs">{currentStreak}d</span>
            </button>

            {/* Jump to Today Button (hidden on mobile < 640px and hidden on md+ when primary Today tab is visible) */}
            <button
              id="jump-today-btn"
              type="button"
              onClick={() => {
                if (onSelectTab) onSelectTab('today');
                onGoToToday();
              }}
              className={`hidden sm:flex ${onSelectTab ? 'md:hidden' : ''} items-center space-x-1.5 px-2.5 py-1.5 rounded-xl text-xs font-semibold transition-all cursor-pointer shrink-0 whitespace-nowrap ${
                activeTab === 'today'
                  ? 'bg-emerald-600 text-white shadow-xs font-bold border border-emerald-500 ring-2 ring-emerald-400/30'
                  : 'text-stone-700 dark:text-stone-300 bg-stone-100 hover:bg-stone-200 dark:bg-stone-900 dark:hover:bg-stone-800 border border-stone-200/70 dark:border-stone-800'
              }`}
              title="View Today's tasks"
              aria-label="View Today's tasks"
            >
              <CalendarIcon className={`w-3.5 h-3.5 ${activeTab === 'today' ? 'text-white' : 'text-emerald-500'}`} />
              <span>Today</span>
            </button>

            {/* Unified Grouped "Tools" Dropdown (Tablet & Desktop: >= 768px) */}
            <div className="relative hidden md:block" ref={toolsMenuRef}>
              <button
                id="tablet-tools-menu-btn"
                type="button"
                onClick={() => setIsToolsMenuOpen(!isToolsMenuOpen)}
                aria-haspopup="menu"
                aria-expanded={isToolsMenuOpen}
                className={`h-8 sm:h-9 px-2.5 rounded-xl border text-xs font-semibold flex items-center gap-1.5 cursor-pointer transition-colors whitespace-nowrap shrink-0 ${
                  isToolsMenuOpen
                    ? 'bg-stone-200 dark:bg-stone-800 border-stone-300 dark:border-stone-700 text-stone-900 dark:text-stone-100'
                    : 'bg-stone-100 hover:bg-stone-200 dark:bg-stone-900 dark:hover:bg-stone-800 border-stone-200/70 dark:border-stone-800 text-stone-700 dark:text-stone-300'
                }`}
                title="Open Study Tools & Modules"
              >
                <LayoutGrid className="w-3.5 h-3.5 text-stone-500 dark:text-stone-400 shrink-0" />
                <span>Tools</span>
                {revisionsDueCount !== undefined && revisionsDueCount > 0 && (
                  <span className="font-mono text-[11px] font-bold tabular-nums text-purple-700 dark:text-purple-300">
                    · {revisionsDueCount}
                  </span>
                )}
                <ChevronDown
                  className={`w-3.5 h-3.5 text-stone-500 transition-transform duration-150 shrink-0 ${
                    isToolsMenuOpen ? 'rotate-180' : ''
                  }`}
                />
              </button>

              {isToolsMenuOpen && (
                <div
                  id="header-tools-dropdown"
                  role="menu"
                  aria-label="Study Tools and Modules"
                  className="absolute right-0 mt-2 w-60 bg-white dark:bg-stone-900 border border-stone-200 dark:border-stone-800 rounded-2xl shadow-xl p-2 z-50 space-y-1 animate-in fade-in slide-in-from-top-2 duration-150"
                >
                  <div className="px-2.5 pt-1 pb-0.5 text-[10px] font-bold uppercase tracking-wider text-stone-400 dark:text-stone-500">
                    Study &amp; Habits
                  </div>

                  {onOpenRevisionModal && (
                    <button
                      id="spaced-revision-nav-btn"
                      role="menuitem"
                      type="button"
                      onClick={() => {
                        setIsToolsMenuOpen(false);
                        onOpenRevisionModal();
                      }}
                      className="w-full text-left px-3 py-2 rounded-xl text-xs font-medium text-stone-700 dark:text-stone-200 hover:bg-stone-100 dark:hover:bg-stone-800 flex items-center justify-between cursor-pointer transition-colors"
                    >
                      <div className="flex items-center space-x-2.5">
                        <Brain className="w-4 h-4 text-purple-500 shrink-0" />
                        <span>Spaced Revisions</span>
                      </div>
                      {revisionsDueCount !== undefined && revisionsDueCount > 0 && (
                        <span className="font-mono text-[11px] font-bold tabular-nums text-purple-700 dark:text-purple-300">
                          {revisionsDueCount} due
                        </span>
                      )}
                    </button>
                  )}

                  {onOpenMockTests && (
                    <button
                      id="header-mock-tests-btn"
                      role="menuitem"
                      type="button"
                      onClick={() => {
                        setIsToolsMenuOpen(false);
                        onOpenMockTests();
                      }}
                      className="w-full text-left px-3 py-2 rounded-xl text-xs font-medium text-stone-700 dark:text-stone-200 hover:bg-stone-100 dark:hover:bg-stone-800 flex items-center space-x-2.5 cursor-pointer transition-colors"
                    >
                      <Award className="w-4 h-4 text-amber-500 shrink-0" />
                      <span>Mock Tests</span>
                    </button>
                  )}

                  <button
                    id="manage-habits-btn"
                    role="menuitem"
                    type="button"
                    onClick={() => {
                      setIsToolsMenuOpen(false);
                      onOpenHabitManager();
                    }}
                    className="w-full text-left px-3 py-2 rounded-xl text-xs font-medium text-stone-700 dark:text-stone-200 hover:bg-stone-100 dark:hover:bg-stone-800 flex items-center space-x-2.5 cursor-pointer transition-colors"
                  >
                    <ListPlus className="w-4 h-4 text-emerald-500 shrink-0" />
                    <span>Manage Habits</span>
                  </button>

                  {(onOpenAICoach || onOpenWeeklyReview || onOpenMilestones || onOpenSuggestModal) && (
                    <>
                      <div className="my-1 border-t border-stone-100 dark:border-stone-800" />
                      <div className="px-2.5 pt-1 pb-0.5 text-[10px] font-bold uppercase tracking-wider text-stone-400 dark:text-stone-500">
                        Insights &amp; Feedback
                      </div>
                    </>
                  )}

                  {onOpenAICoach && (
                    <button
                      id="header-ai-coach-btn"
                      role="menuitem"
                      type="button"
                      onClick={() => {
                        setIsToolsMenuOpen(false);
                        onOpenAICoach();
                      }}
                      className="w-full text-left px-3 py-2 rounded-xl text-xs font-medium text-stone-700 dark:text-stone-200 hover:bg-stone-100 dark:hover:bg-stone-800 flex items-center space-x-2.5 cursor-pointer transition-colors"
                    >
                      <Brain className="w-4 h-4 text-indigo-500 shrink-0" />
                      <span>AI Coach</span>
                    </button>
                  )}

                  {onOpenWeeklyReview && (
                    <button
                      role="menuitem"
                      type="button"
                      onClick={() => {
                        setIsToolsMenuOpen(false);
                        onOpenWeeklyReview();
                      }}
                      className="w-full text-left px-3 py-2 rounded-xl text-xs font-medium text-stone-700 dark:text-stone-200 hover:bg-stone-100 dark:hover:bg-stone-800 flex items-center space-x-2.5 cursor-pointer transition-colors"
                    >
                      <CalendarDays className="w-4 h-4 text-stone-500 shrink-0" />
                      <span>Weekly Review</span>
                    </button>
                  )}

                  {onOpenMilestones && (
                    <button
                      role="menuitem"
                      type="button"
                      onClick={() => {
                        setIsToolsMenuOpen(false);
                        onOpenMilestones();
                      }}
                      className="w-full text-left px-3 py-2 rounded-xl text-xs font-medium text-stone-700 dark:text-stone-200 hover:bg-stone-100 dark:hover:bg-stone-800 flex items-center space-x-2.5 cursor-pointer transition-colors"
                    >
                      <Trophy className="w-4 h-4 text-amber-500 shrink-0" />
                      <span>Badges &amp; Milestones</span>
                    </button>
                  )}

                  {onOpenSuggestModal && (
                    <button
                      id="header-suggest-feature-btn"
                      role="menuitem"
                      type="button"
                      onClick={() => {
                        setIsToolsMenuOpen(false);
                        onOpenSuggestModal();
                      }}
                      className="w-full text-left px-3 py-2 rounded-xl text-xs font-medium text-stone-700 dark:text-stone-200 hover:bg-stone-100 dark:hover:bg-stone-800 flex items-center space-x-2.5 cursor-pointer transition-colors"
                    >
                      <Lightbulb className="w-4 h-4 text-amber-500 shrink-0" />
                      <span>Suggest Feature</span>
                    </button>
                  )}
                </div>
              )}
            </div>

            {/* Prominent Unified Zen Focus CTA */}
            <button
              id="focus-mode-nav-btn"
              type="button"
              onClick={handleLaunchFocus}
              className={`flex items-center space-x-1 sm:space-x-1.5 px-2.5 sm:px-3 py-1.5 sm:py-2 rounded-xl text-xs sm:text-sm font-bold transition-all shadow-xs cursor-pointer shrink-0 whitespace-nowrap ${
                isFocusActive
                  ? 'bg-emerald-600 hover:bg-emerald-500 text-stone-950 ring-2 ring-emerald-400/40'
                  : 'bg-stone-900 hover:bg-stone-800 dark:bg-stone-100 dark:hover:bg-white text-white dark:text-stone-950'
              }`}
              title="Launch Unified Zen Focus Mode"
              aria-label="Launch Unified Zen Focus Mode"
            >
              <Timer className={`w-3.5 h-3.5 shrink-0 ${isFocusActive ? 'animate-spin' : ''}`} />
              <span className="font-mono text-xs sm:text-sm tabular-nums whitespace-nowrap">
                {isFocusActive && focusTimeRemaining ? (
                  focusTimeRemaining
                ) : (
                  <>
                    <span className="sr-only">Zen Focus</span>
                    <span>Focus</span>
                  </>
                )}
              </span>
            </button>

            {/* Offline / Background Sync Indicator Badge */}
            {!isOnline && (
              <div
                className="flex items-center gap-1 px-2 py-1 rounded-lg bg-amber-500/20 text-amber-400 border border-amber-500/30 text-[11px] font-semibold shrink-0"
                title="Offline Mode active. Working from Workbox local cache."
              >
                <WifiOff className="w-3.5 h-3.5 text-amber-400 animate-pulse" />
                <span className="hidden sm:inline">Offline</span>
              </div>
            )}
            {isOnline && syncState === 'syncing' && (
              <button
                type="button"
                onClick={() => triggerSync()}
                className="flex items-center gap-1 px-2 py-1 rounded-lg bg-teal-500/20 text-teal-300 border border-teal-500/30 text-[11px] font-semibold shrink-0 cursor-pointer"
                title="Syncing offline modifications with MongoDB..."
              >
                <RefreshCw className="w-3.5 h-3.5 text-teal-400 animate-spin" />
                <span className="hidden sm:inline">Syncing</span>
              </button>
            )}

            {/* Quick Command Bar Trigger (Ctrl/Cmd+K) — hidden on narrow phones where it lives inside the mobile drawer */}
            {onOpenCommandPalette && (
              <button
                id="open-command-palette-btn"
                type="button"
                onClick={onOpenCommandPalette}
                aria-label="Open Quick Command Bar (Ctrl+K)"
                title="Quick Command Bar (Ctrl+K / ⌘K)"
                className="hidden sm:flex items-center gap-1.5 h-9 px-2.5 rounded-xl bg-stone-100 hover:bg-stone-200 dark:bg-stone-900 dark:hover:bg-stone-800 text-stone-600 dark:text-stone-300 border border-stone-200/70 dark:border-stone-800 transition-colors cursor-pointer shrink-0 whitespace-nowrap"
              >
                <Search className="w-3.5 h-3.5 shrink-0" />
                <span className="hidden xl:inline text-xs font-medium">Quick</span>
                <kbd className="hidden lg:inline font-mono text-[10px] text-stone-500 dark:text-stone-400">
                  ⌘K
                </kbd>
              </button>
            )}

            {/* Theme Toggle Button — hidden on <640px mobile top bar (available in mobile drawer) to prevent right-edge crowding */}
            {onToggleTheme && (
              <button
                id="theme-toggle-btn"
                type="button"
                onClick={onToggleTheme}
                aria-label={`Switch to ${theme === 'dark' ? 'light' : 'dark'} mode`}
                title={`Switch to ${theme === 'dark' ? 'light' : 'dark'} mode`}
                className="hidden sm:flex items-center justify-center w-9 h-9 rounded-xl bg-stone-100 hover:bg-stone-200 dark:bg-stone-900 dark:hover:bg-stone-800 text-stone-700 dark:text-amber-400 border border-stone-200/70 dark:border-stone-800 transition-all cursor-pointer shadow-2xs focus:outline-none shrink-0"
              >
                {theme === 'dark' ? (
                  <Sun className="w-4 h-4 text-amber-400 transition-transform duration-200 hover:rotate-45" />
                ) : (
                  <Moon className="w-4 h-4 text-stone-600 transition-transform duration-200 hover:-rotate-12" />
                )}
              </button>
            )}

            {/* Admin Command Center Quick Button */}
            {(authUser?.role === 'admin' || isAdmin) && onOpenAdminPortal && (
              <button
                id="admin-portal-header-btn"
                type="button"
                onClick={onOpenAdminPortal}
                className="flex items-center space-x-1.5 h-9 px-2.5 lg:px-3 rounded-xl text-xs font-extrabold bg-gradient-to-r from-amber-500 to-amber-600 hover:from-amber-400 hover:to-amber-500 text-stone-950 shadow-sm shadow-amber-950/20 transition-all cursor-pointer border border-amber-400/40 shrink-0 whitespace-nowrap"
                title="Launch Admin Command Center"
              >
                <ShieldCheck className="w-3.5 h-3.5 text-stone-950 shrink-0" />
                <span className="hidden lg:inline">Admin</span>
              </button>
            )}

            {/* Mobile Menu Hamburger Button (< 768px) — 40px touch target */}
            <button
              id="mobile-menu-toggle-btn"
              type="button"
              onClick={() => setIsMobileMenuOpen(!isMobileMenuOpen)}
              aria-label={isMobileMenuOpen ? 'Close navigation menu' : 'Open navigation menu'}
              aria-expanded={isMobileMenuOpen}
              className={`md:hidden flex items-center justify-center w-10 h-10 rounded-xl border transition-all cursor-pointer shrink-0 relative ${
                isMobileMenuOpen
                  ? 'bg-stone-900 text-white dark:bg-stone-100 dark:text-stone-900 border-stone-900 dark:border-stone-100 shadow-xs'
                  : 'bg-stone-100 hover:bg-stone-200 dark:bg-stone-900 dark:hover:bg-stone-800 text-stone-700 dark:text-stone-300 border-stone-200/70 dark:border-stone-800'
              }`}
            >
              {isMobileMenuOpen ? (
                <X className="w-4 h-4" />
              ) : (
                <>
                  <Menu className="w-4 h-4" />
                  {revisionsDueCount !== undefined && revisionsDueCount > 0 && (
                    <span className="absolute top-1.5 right-1.5 w-2 h-2 rounded-full bg-purple-500 ring-2 ring-white dark:ring-stone-950" />
                  )}
                </>
              )}
            </button>

            {/* User Profile Avatar & Dropdown */}
            {(onLogout || onOpenAccountSettings) && (
              <div className="relative pl-0.5 sm:pl-1 border-l border-stone-200 dark:border-stone-800" ref={dropdownRef}>
                <button
                  id="user-profile-menu-btn"
                  type="button"
                  onClick={() => {
                    if (onOpenAccountSettings) {
                      setIsProfileOpen(false);
                      onOpenAccountSettings();
                    } else {
                      setIsProfileOpen((prev) => !prev);
                    }
                  }}
                  aria-label={`User profile and account settings for ${displayName}`}
                  aria-haspopup="dialog"
                  aria-expanded={isProfileOpen}
                  title={`Account & Settings: ${displayName}`}
                  className="w-8 h-8 sm:w-9 sm:h-9 rounded-full bg-stone-900 hover:bg-stone-800 dark:bg-stone-800 dark:hover:bg-stone-700 text-white font-bold text-xs flex items-center justify-center shadow-xs ring-1 ring-stone-900/10 dark:ring-stone-700 hover:ring-2 hover:ring-emerald-500/40 transition-all cursor-pointer shrink-0"
                >
                  {initials}
                </button>

                {/* Profile Popover */}
                {isProfileOpen && (
                  <div
                    id="user-profile-popover"
                    role="dialog"
                    aria-label="User Profile Details"
                    className="absolute right-0 mt-2 w-68 bg-white dark:bg-stone-900 border border-stone-200 dark:border-stone-800 shadow-2xl rounded-2xl p-3.5 z-50 animate-in fade-in slide-in-from-top-2 duration-150"
                  >
                    <div className="flex items-center gap-3 pb-3 border-b border-stone-100 dark:border-stone-800">
                      <div className="w-9 h-9 rounded-full bg-stone-900 dark:bg-stone-800 text-white font-bold text-xs flex items-center justify-center shrink-0">
                        {initials}
                      </div>
                      <div className="min-w-0 flex-1">
                        <div className="flex items-center gap-1.5">
                          <h3 className="text-xs font-bold text-stone-900 dark:text-stone-100 truncate" title={displayName}>
                            {displayName}
                          </h3>
                          {(authUser?.role === 'admin' || isAdmin) && (
                            <span className="px-1.5 py-0.2 rounded-full text-[9px] font-mono font-bold bg-amber-500/20 text-amber-500 border border-amber-500/30">
                              Admin
                            </span>
                          )}
                        </div>
                        <p className="text-[11px] text-stone-500 dark:text-stone-400 truncate" title={displayEmail}>
                          {displayEmail}
                        </p>
                      </div>
                    </div>

                    <div className="pt-2 space-y-1.5">
                      {/* Admin Portal entry */}
                      {(authUser?.role === 'admin' || isAdmin) && onOpenAdminPortal && (
                        <button
                          id="popover-admin-portal-btn"
                          type="button"
                          onClick={() => {
                            setIsProfileOpen(false);
                            onOpenAdminPortal();
                          }}
                          className="w-full flex items-center justify-center space-x-2 px-3 py-2 rounded-xl text-xs font-bold bg-amber-500/10 hover:bg-amber-500/20 text-amber-800 dark:text-amber-300 border border-amber-500/30 transition-colors cursor-pointer"
                        >
                          <ShieldCheck className="w-3.5 h-3.5 text-amber-500" />
                          <span>Admin Command Center</span>
                        </button>
                      )}

                      {/* Elevate to Admin entry (if not admin yet) */}
                      {!(authUser?.role === 'admin' || isAdmin) && onElevateToAdmin && (
                        <button
                          id="popover-elevate-admin-btn"
                          type="button"
                          onClick={() => {
                            setIsProfileOpen(false);
                            onElevateToAdmin();
                          }}
                          className="w-full flex items-center justify-center space-x-2 px-3 py-1.5 rounded-xl text-[11px] font-semibold text-stone-500 hover:text-stone-800 dark:hover:text-stone-200 transition-colors cursor-pointer"
                        >
                          <ShieldCheck className="w-3 h-3 text-stone-400" />
                          <span>Enable Admin Powers</span>
                        </button>
                      )}

                      {onOpenAccountSettings && (
                        <button
                          id="open-account-settings-btn"
                          type="button"
                          onClick={() => {
                            setIsProfileOpen(false);
                            onOpenAccountSettings();
                          }}
                          className="w-full flex items-center justify-center space-x-2 px-3 py-2 rounded-xl text-xs font-semibold bg-emerald-50 dark:bg-emerald-950/40 hover:bg-emerald-100 dark:hover:bg-emerald-900/50 text-emerald-800 dark:text-emerald-200 border border-emerald-200 dark:border-emerald-800 transition-colors cursor-pointer"
                        >
                          <Settings className="w-3.5 h-3.5" />
                          <span>Account &amp; Security Settings</span>
                        </button>
                      )}

                      {onOpenSuggestModal && (
                        <button
                          id="popover-suggest-feature-btn"
                          type="button"
                          onClick={() => {
                            setIsProfileOpen(false);
                            onOpenSuggestModal();
                          }}
                          className="w-full flex items-center justify-center space-x-2 px-3 py-2 rounded-xl text-xs font-semibold bg-amber-50 dark:bg-amber-950/40 hover:bg-amber-100 dark:hover:bg-amber-900/50 text-amber-800 dark:text-amber-200 border border-amber-200/80 dark:border-amber-800/60 transition-colors cursor-pointer"
                        >
                          <Lightbulb className="w-3.5 h-3.5 text-amber-500" />
                          <span>💡 Suggest Feature / Feedback</span>
                        </button>
                      )}

                      {onLogout && (
                        <button
                          id="logout-btn"
                          type="button"
                          onClick={() => {
                            setIsProfileOpen(false);
                            onLogout();
                          }}
                          className="w-full flex items-center justify-center space-x-2 px-3 py-2 rounded-xl text-xs font-semibold bg-rose-50 dark:bg-rose-950/30 hover:bg-rose-100 dark:hover:bg-rose-900/40 text-rose-700 dark:text-rose-300 border border-rose-200/80 dark:border-rose-900/50 transition-colors cursor-pointer"
                        >
                          <LogOut className="w-3.5 h-3.5" />
                          <span>Sign Out</span>
                        </button>
                      )}
                    </div>
                  </div>
                )}
              </div>
            )}
          </div>
        </div>
      </div>

      {/* ===================================================================== */}
      {/* Mobile Sub-Navigation Action Strip (Single row, horizontally scrollable) */}
      {/* ===================================================================== */}
      <div className="md:hidden relative border-t border-stone-200/80 dark:border-stone-850 bg-stone-50/98 dark:bg-stone-900/98 shadow-xs">
        <nav
          id="mobile-navigation-strip"
          aria-label="Mobile Navigation Strip"
          className="flex items-center gap-2 px-3 pr-7 py-1.5 overflow-x-auto whitespace-nowrap scrollbar-none select-none touch-pan-x overscroll-x-contain motion-safe:scroll-smooth text-xs font-semibold [-ms-overflow-style:none] [scrollbar-width:none] [&::-webkit-scrollbar]:hidden"
        >
          {onSelectTab && (
            <>
              {/* 1. Today Tab */}
              <button
                id="mobile-nav-today"
                type="button"
                onClick={() => {
                  onSelectTab('today');
                  onGoToToday();
                }}
                className={`min-h-[40px] px-3.5 py-2 rounded-xl shrink-0 transition-all duration-150 flex items-center space-x-1.5 cursor-pointer text-xs font-bold active:scale-[0.98] ${
                  activeTab === 'today'
                    ? 'bg-emerald-600 text-white shadow-xs border border-emerald-500 ring-2 ring-emerald-500/20'
                    : 'bg-white dark:bg-stone-800 text-stone-700 dark:text-stone-300 border border-stone-200/80 dark:border-stone-700 hover:bg-stone-100 dark:hover:bg-stone-750'
                }`}
                title="Today's Focused Execution View"
              >
                <CheckCircle2 className={`w-4 h-4 shrink-0 ${activeTab === 'today' ? 'text-white' : 'text-emerald-500'}`} />
                <span>Today</span>
              </button>

              {/* 2. Schedule Tab */}
              <button
                id="mobile-nav-schedule"
                type="button"
                onClick={() => onSelectTab('schedule')}
                className={`min-h-[40px] px-3.5 py-2 rounded-xl shrink-0 transition-all duration-150 flex items-center space-x-1.5 cursor-pointer text-xs font-bold active:scale-[0.98] ${
                  activeTab === 'schedule'
                    ? 'bg-stone-900 dark:bg-stone-100 text-white dark:text-stone-950 shadow-xs ring-2 ring-stone-900/20 dark:ring-stone-100/20'
                    : 'bg-white dark:bg-stone-800 text-stone-700 dark:text-stone-300 border border-stone-200/80 dark:border-stone-700 hover:bg-stone-100 dark:hover:bg-stone-750'
                }`}
                title="Full Calendar & Schedule"
              >
                <ListTodo className="w-4 h-4 shrink-0" />
                <span>Schedule</span>
              </button>

              {/* 3. Analytics Tab */}
              <button
                id="mobile-nav-analytics"
                type="button"
                onClick={() => onSelectTab('analytics')}
                className={`min-h-[40px] px-3.5 py-2 rounded-xl shrink-0 transition-all duration-150 flex items-center space-x-1.5 cursor-pointer text-xs font-bold active:scale-[0.98] ${
                  activeTab === 'analytics'
                    ? 'bg-stone-900 dark:bg-stone-100 text-white dark:text-stone-950 shadow-xs ring-2 ring-stone-900/20 dark:ring-stone-100/20'
                    : 'bg-white dark:bg-stone-800 text-stone-700 dark:text-stone-300 border border-stone-200/80 dark:border-stone-700 hover:bg-stone-100 dark:hover:bg-stone-750'
                }`}
                title="Analytics & Productivity Score"
              >
                <BarChart3 className="w-4 h-4 text-emerald-500 shrink-0" />
                <span>Analytics</span>
                <span className={`font-mono text-[10.5px] px-1.5 py-0.5 rounded-md font-bold ${
                  activeTab === 'analytics'
                    ? 'bg-emerald-500/20 text-emerald-300 dark:text-emerald-700'
                    : 'bg-emerald-100 dark:bg-emerald-950/80 text-emerald-700 dark:text-emerald-300'
                }`}>
                  {productivityScore}%
                </span>
              </button>

              <button
                id="mobile-nav-syllabus"
                type="button"
                onClick={() => onSelectTab('syllabus')}
                className={`min-h-[40px] px-3.5 py-2 rounded-xl shrink-0 transition-all duration-150 flex items-center space-x-1.5 cursor-pointer text-xs font-bold active:scale-[0.98] ${
                  activeTab === 'syllabus'
                    ? 'bg-stone-900 dark:bg-stone-100 text-white dark:text-stone-950 shadow-xs ring-2 ring-stone-900/20 dark:ring-stone-100/20'
                    : 'bg-white dark:bg-stone-800 text-stone-700 dark:text-stone-300 border border-stone-200/80 dark:border-stone-700 hover:bg-stone-100 dark:hover:bg-stone-750'
                }`}
                title="Syllabus Manager"
              >
                <BookOpen className="w-4 h-4 text-indigo-500 shrink-0" />
                <span>Syllabus</span>
              </button>
            </>
          )}

          {/* 4. Revision Tab */}
          {onOpenRevisionModal && (
            <button
              id="mobile-nav-revisions"
              type="button"
              onClick={onOpenRevisionModal}
              className="min-h-[40px] px-3.5 py-2 rounded-xl shrink-0 bg-purple-50 dark:bg-purple-950/40 text-purple-900 dark:text-purple-200 border border-purple-200/90 dark:border-purple-800/80 hover:bg-purple-100 dark:hover:bg-purple-900/60 flex items-center space-x-1.5 cursor-pointer text-xs font-bold transition-all duration-150 active:scale-[0.98]"
              title="Spaced Revision System"
            >
              <span className="text-sm leading-none">🧠</span>
              <span>Revision</span>
              {revisionsDueCount !== undefined && revisionsDueCount > 0 && (
                <span className="px-1.5 py-0.5 rounded-full text-[10px] bg-purple-200 dark:bg-purple-900 text-purple-900 dark:text-purple-200 font-extrabold">
                  {revisionsDueCount}
                </span>
              )}
            </button>
          )}

          {/* Secondary Quick Access Chips */}
          {onOpenMockTests && (
            <button
              id="mobile-nav-mocks"
              type="button"
              onClick={onOpenMockTests}
              className="min-h-[40px] px-3 py-2 rounded-xl shrink-0 bg-white dark:bg-stone-800 text-stone-700 dark:text-stone-300 border border-stone-200/80 dark:border-stone-700 hover:bg-stone-100 dark:hover:bg-stone-750 flex items-center space-x-1.5 cursor-pointer text-xs font-medium transition-all duration-150 active:scale-[0.98]"
              title="Mock Tests Tracker"
            >
              <Award className="w-3.5 h-3.5 text-amber-500 shrink-0" />
              <span>Mocks</span>
            </button>
          )}

          <button
            id="mobile-nav-habits"
            type="button"
            onClick={onOpenHabitManager}
            className="min-h-[40px] px-3 py-2 rounded-xl shrink-0 bg-white dark:bg-stone-800 text-stone-700 dark:text-stone-300 border border-stone-200/80 dark:border-stone-700 hover:bg-stone-100 dark:hover:bg-stone-750 flex items-center space-x-1.5 cursor-pointer text-xs font-medium transition-all duration-150 active:scale-[0.98]"
            title="Manage Habits"
          >
            <ListPlus className="w-3.5 h-3.5 text-emerald-500 shrink-0" />
            <span>Habits</span>
          </button>

          {onOpenAICoach && (
            <button
              id="mobile-nav-ai-coach"
              type="button"
              onClick={onOpenAICoach}
              className="min-h-[40px] px-3 py-2 rounded-xl shrink-0 bg-indigo-50 dark:bg-indigo-950/40 text-indigo-900 dark:text-indigo-300 border border-indigo-200/80 dark:border-indigo-800/70 hover:bg-indigo-100 dark:hover:bg-indigo-900/50 flex items-center space-x-1.5 cursor-pointer text-xs font-medium transition-all duration-150 active:scale-[0.98]"
              title="AI Coach"
            >
              <Brain className="w-3.5 h-3.5 text-indigo-500 shrink-0" />
              <span>AI Coach</span>
            </button>
          )}

          {onOpenWeeklyReview && (
            <button
              id="mobile-nav-weekly-review"
              type="button"
              onClick={onOpenWeeklyReview}
              className="min-h-[40px] px-3 py-2 rounded-xl shrink-0 bg-white dark:bg-stone-800 text-stone-700 dark:text-stone-300 border border-stone-200/80 dark:border-stone-700 hover:bg-stone-100 dark:hover:bg-stone-750 flex items-center space-x-1.5 cursor-pointer text-xs font-medium transition-all duration-150 active:scale-[0.98]"
              title="Weekly Review"
            >
              <CalendarDays className="w-3.5 h-3.5 text-stone-500 shrink-0" />
              <span>Review</span>
            </button>
          )}

          {onOpenMilestones && (
            <button
              id="mobile-nav-milestones"
              type="button"
              onClick={onOpenMilestones}
              className="min-h-[40px] px-3 py-2 rounded-xl shrink-0 bg-white dark:bg-stone-800 text-stone-700 dark:text-stone-300 border border-stone-200/80 dark:border-stone-700 hover:bg-stone-100 dark:hover:bg-stone-750 flex items-center space-x-1.5 cursor-pointer text-xs font-medium transition-all duration-150 active:scale-[0.98]"
              title="Badges & Milestones"
            >
              <Trophy className="w-3.5 h-3.5 text-amber-500 shrink-0" />
              <span>Badges</span>
            </button>
          )}
        </nav>
        {/* Subtle right-edge scroll cue */}
        <div
          aria-hidden="true"
          className="pointer-events-none absolute inset-y-0 right-0 w-7 bg-gradient-to-l from-stone-50 dark:from-stone-900 to-transparent"
        />
      </div>

      {/* ===================================================================== */}
      {/* Mobile Slide-Down Menu Drawer (Accessible scrollable sheet)           */}
      {/* ===================================================================== */}
      {isMobileMenuOpen && (
        <div
          id="mobile-nav-drawer"
          ref={mobileMenuRef}
          role="dialog"
          aria-label="Mobile Navigation Menu"
          className="md:hidden border-b border-stone-200 dark:border-stone-800 bg-white/98 dark:bg-stone-950/98 backdrop-blur-md px-4 py-4 pb-[max(1.25rem,env(safe-area-inset-bottom,0px))] space-y-4 shadow-2xl max-h-[calc(100dvh-4.25rem)] overflow-y-auto overscroll-contain animate-in slide-in-from-top-2 duration-150"
        >
          {/* Quick Search & Theme Row inside Mobile Drawer */}
          {(onOpenCommandPalette || onToggleTheme) && (
            <div className="flex items-center gap-2">
              {onOpenCommandPalette && (
                <button
                  id="mobile-drawer-quick-search-btn"
                  type="button"
                  onClick={() => {
                    setIsMobileMenuOpen(false);
                    onOpenCommandPalette();
                  }}
                  className="flex-1 min-h-[42px] px-3.5 rounded-xl bg-stone-100 dark:bg-stone-900 border border-stone-200 dark:border-stone-800 text-stone-600 dark:text-stone-300 text-xs font-medium flex items-center gap-2 cursor-pointer active:scale-[0.99] transition-all"
                >
                  <Search className="w-4 h-4 text-stone-400 shrink-0" />
                  <span className="truncate">Quick add task, search syllabus or jump...</span>
                </button>
              )}
              {onToggleTheme && (
                <button
                  id="mobile-drawer-theme-btn"
                  type="button"
                  onClick={onToggleTheme}
                  className="min-h-[42px] px-3 rounded-xl bg-stone-100 dark:bg-stone-900 border border-stone-200 dark:border-stone-800 text-stone-700 dark:text-amber-400 text-xs font-semibold flex items-center gap-1.5 cursor-pointer shrink-0 whitespace-nowrap"
                  aria-label={`Switch to ${theme === 'dark' ? 'light' : 'dark'} mode`}
                >
                  {theme === 'dark' ? (
                    <>
                      <Sun className="w-4 h-4 text-amber-400" />
                      <span>Light</span>
                    </>
                  ) : (
                    <>
                      <Moon className="w-4 h-4 text-stone-600" />
                      <span>Dark</span>
                    </>
                  )}
                </button>
              )}
            </div>
          )}

          {/* User Status Bar */}
          <div className="flex items-center justify-between pb-3 border-b border-stone-100 dark:border-stone-850">
            {onOpenAccountSettings ? (
              <button
                type="button"
                id="mobile-drawer-account-btn"
                onClick={() => {
                  setIsMobileMenuOpen(false);
                  onOpenAccountSettings();
                }}
                className="flex items-center space-x-2.5 min-w-0 text-left hover:opacity-85 transition-opacity cursor-pointer group"
                aria-label="Open Account and Security Settings"
              >
                <div className="w-8 h-8 rounded-full bg-stone-900 dark:bg-stone-800 text-white font-bold text-xs flex items-center justify-center shrink-0 group-hover:ring-2 group-hover:ring-emerald-500 transition-all">
                  {initials}
                </div>
                <div className="min-w-0">
                  <div className="flex items-center gap-1.5">
                    <p className="text-xs font-bold text-stone-900 dark:text-stone-100 truncate">{displayName}</p>
                    <Settings className="w-3 h-3 text-stone-400 group-hover:text-emerald-500" />
                  </div>
                  <p className="text-[11px] text-stone-500 dark:text-stone-400 truncate">{displayEmail}</p>
                </div>
              </button>
            ) : (
              <div className="flex items-center space-x-2.5 min-w-0">
                <div className="w-8 h-8 rounded-full bg-stone-900 dark:bg-stone-800 text-white font-bold text-xs flex items-center justify-center shrink-0">
                  {initials}
                </div>
                <div className="min-w-0">
                  <p className="text-xs font-bold text-stone-900 dark:text-stone-100 truncate">{displayName}</p>
                  <p className="text-[11px] text-stone-500 dark:text-stone-400 truncate">{displayEmail}</p>
                </div>
              </div>
            )}

            <div className="flex items-center space-x-1.5 shrink-0">
              <span className="text-xs font-bold font-mono tabular-nums px-2 py-0.5 rounded-full bg-orange-100 dark:bg-orange-950/50 text-orange-800 dark:text-orange-300">
                🔥 {currentStreak}d Streak
              </span>
            </div>
          </div>

          {/* Core Modules Grid */}
          <div className="grid grid-cols-2 gap-2 text-xs font-semibold">
            {/* 0. Today (Clean Focus) */}
            <button
              id="mobile-drawer-today"
              type="button"
              onClick={() => {
                setIsMobileMenuOpen(false);
                if (onSelectTab) onSelectTab('today');
                onGoToToday();
              }}
              className={`p-3 rounded-xl border text-left flex flex-col justify-between space-y-1 transition-all cursor-pointer ${
                activeTab === 'today'
                  ? 'bg-emerald-50 dark:bg-emerald-950/40 border-emerald-300 dark:border-emerald-800 text-emerald-950 dark:text-emerald-200 shadow-xs'
                  : 'bg-stone-50 dark:bg-stone-900 border-stone-200 dark:border-stone-800 text-stone-800 dark:text-stone-200'
              }`}
            >
              <div className="flex items-center justify-between">
                <CheckCircle2 className="w-4 h-4 text-emerald-600 dark:text-emerald-400" />
                {activeTab === 'today' && (
                  <span className="w-2 h-2 rounded-full bg-emerald-500" />
                )}
              </div>
              <span className="font-bold">Today's Tasks</span>
              <span className="text-[10px] text-stone-500 dark:text-stone-400 font-normal">Clean focus view</span>
            </button>

            {/* 1. Schedule (Home) */}
            <button
              type="button"
              onClick={() => {
                setIsMobileMenuOpen(false);
                if (onSelectTab) onSelectTab('schedule');
                onGoToToday();
              }}
              className={`p-3 rounded-xl border text-left flex flex-col justify-between space-y-1 transition-all cursor-pointer ${
                activeTab === 'schedule'
                  ? 'bg-emerald-50 dark:bg-emerald-950/40 border-emerald-300 dark:border-emerald-800 text-emerald-950 dark:text-emerald-200'
                  : 'bg-stone-50 dark:bg-stone-900 border-stone-200 dark:border-stone-800 text-stone-800 dark:text-stone-200'
              }`}
            >
              <div className="flex items-center justify-between">
                <ListTodo className="w-4 h-4 text-emerald-600 dark:text-emerald-400" />
                {activeTab === 'schedule' && (
                  <span className="w-2 h-2 rounded-full bg-emerald-500" />
                )}
              </div>
              <span className="font-bold">Full Schedule</span>
              <span className="text-[10px] text-stone-500 dark:text-stone-400 font-normal">Monthly calendar grid</span>
            </button>

            {/* 2. Analytics */}
            <button
              type="button"
              onClick={() => {
                setIsMobileMenuOpen(false);
                if (onSelectTab) onSelectTab('analytics');
              }}
              className={`p-3 rounded-xl border text-left flex flex-col justify-between space-y-1 transition-all cursor-pointer ${
                activeTab === 'analytics'
                  ? 'bg-emerald-50 dark:bg-emerald-950/40 border-emerald-300 dark:border-emerald-800 text-emerald-950 dark:text-emerald-200'
                  : 'bg-stone-50 dark:bg-stone-900 border-stone-200 dark:border-stone-800 text-stone-800 dark:text-stone-200'
              }`}
            >
              <div className="flex items-center justify-between">
                <BarChart3 className="w-4 h-4 text-emerald-600 dark:text-emerald-400" />
                <span className="text-[10px] font-mono font-bold bg-emerald-100 dark:bg-emerald-950 text-emerald-800 dark:text-emerald-300 px-1.5 py-0.2 rounded">
                  {productivityScore}%
                </span>
              </div>
              <span className="font-bold">Productivity</span>
              <span className="text-[10px] text-stone-500 dark:text-stone-400 font-normal">Analytics & trends</span>
            </button>

            {/* 3. Unified Zen Focus */}
            <button
              type="button"
              onClick={handleLaunchFocus}
              className="p-3 rounded-xl border border-stone-200 dark:border-stone-800 bg-stone-50 dark:bg-stone-900 text-stone-800 dark:text-stone-200 text-left flex flex-col justify-between space-y-1 transition-all cursor-pointer"
            >
              <Timer className="w-4 h-4 text-stone-900 dark:text-stone-100" />
              <span className="font-bold">Unified Zen Focus</span>
              <span className="text-[10px] text-stone-500 dark:text-stone-400 font-normal">
                {isFocusActive ? `Running (${focusTimeRemaining})` : 'Deep work timer'}
              </span>
            </button>

            {/* 4. Spaced Revisions */}
            {onOpenRevisionModal && (
              <button
                type="button"
                onClick={() => {
                  setIsMobileMenuOpen(false);
                  onOpenRevisionModal();
                }}
                className="p-3 rounded-xl border border-purple-200 dark:border-purple-900/60 bg-purple-50/60 dark:bg-purple-950/30 text-purple-950 dark:text-purple-200 text-left flex flex-col justify-between space-y-1 transition-all cursor-pointer"
              >
                <div className="flex items-center justify-between">
                  <span>🧠</span>
                  {revisionsDueCount !== undefined && revisionsDueCount > 0 && (
                    <span className="text-[10px] font-mono font-bold bg-purple-200 dark:bg-purple-900 text-purple-900 dark:text-purple-200 px-1.5 py-0.2 rounded-full">
                      {revisionsDueCount}
                    </span>
                  )}
                </div>
                <span className="font-bold">Spaced Revisions</span>
                <span className="text-[10px] text-purple-700 dark:text-purple-400 font-normal">Ebbinghaus retention</span>
              </button>
            )}

            {/* 5. Mock Tests */}
            {onOpenMockTests && (
              <button
                type="button"
                onClick={() => {
                  setIsMobileMenuOpen(false);
                  onOpenMockTests();
                }}
                className="p-3 rounded-xl border border-amber-200 dark:border-amber-900/60 bg-amber-50/60 dark:bg-amber-950/30 text-amber-950 dark:text-amber-200 text-left flex flex-col justify-between space-y-1 transition-all cursor-pointer"
              >
                <Award className="w-4 h-4 text-amber-600 dark:text-amber-400" />
                <span className="font-bold">Mock Tests</span>
                <span className="text-[10px] text-amber-700 dark:text-amber-400 font-normal">Exam prep & scores</span>
              </button>
            )}

            {/* Syllabus Manager */}
            <button
              type="button"
              onClick={() => {
                setIsMobileMenuOpen(false);
                onSelectTab('syllabus');
              }}
              className="p-3 rounded-xl border border-indigo-200 dark:border-indigo-900/60 bg-indigo-50/60 dark:bg-indigo-950/30 text-indigo-950 dark:text-indigo-200 text-left flex flex-col justify-between space-y-1 transition-all cursor-pointer"
            >
              <BookOpen className="w-4 h-4 text-indigo-500" />
              <span className="font-bold">Syllabus</span>
              <span className="text-[10px] text-indigo-700 dark:text-indigo-400 font-normal">Curriculum & revision</span>
            </button>

            {/* 6. Habits */}
            <button
              type="button"
              onClick={() => {
                setIsMobileMenuOpen(false);
                onOpenHabitManager();
              }}
              className="p-3 rounded-xl border border-stone-200 dark:border-stone-800 bg-stone-50 dark:bg-stone-900 text-stone-800 dark:text-stone-200 text-left flex flex-col justify-between space-y-1 transition-all cursor-pointer"
            >
              <ListPlus className="w-4 h-4 text-emerald-500" />
              <span className="font-bold">Habit Manager</span>
              <span className="text-[10px] text-stone-500 dark:text-stone-400 font-normal">Recurring consistency</span>
            </button>

            {/* 7. AI Coach */}
            {onOpenAICoach && (
              <button
                type="button"
                onClick={() => {
                  setIsMobileMenuOpen(false);
                  onOpenAICoach();
                }}
                className="p-3 rounded-xl border border-indigo-200 dark:border-indigo-900/60 bg-indigo-50/60 dark:bg-indigo-950/30 text-indigo-950 dark:text-indigo-200 text-left flex flex-col justify-between space-y-1 transition-all cursor-pointer"
              >
                <Brain className="w-4 h-4 text-indigo-500" />
                <span className="font-bold">AI Coach</span>
                <span className="text-[10px] text-indigo-700 dark:text-indigo-400 font-normal">Adaptive guidance</span>
              </button>
            )}

            {/* 8. Weekly Review */}
            {onOpenWeeklyReview && (
              <button
                type="button"
                onClick={() => {
                  setIsMobileMenuOpen(false);
                  onOpenWeeklyReview();
                }}
                className="p-3 rounded-xl border border-stone-200 dark:border-stone-800 bg-stone-50 dark:bg-stone-900 text-stone-800 dark:text-stone-200 text-left flex flex-col justify-between space-y-1 transition-all cursor-pointer"
              >
                <CalendarDays className="w-4 h-4 text-stone-500" />
                <span className="font-bold">Weekly Review</span>
                <span className="text-[10px] text-stone-500 dark:text-stone-400 font-normal">Weekly retrospectives</span>
              </button>
            )}
          </div>

          {/* Quick Actions Footer — wraps cleanly on narrow screens with 40px touch height */}
          <div className="pt-2 border-t border-stone-100 dark:border-stone-850 flex flex-wrap items-center justify-between text-xs gap-2">
            {onOpenAccountSettings && (
              <button
                type="button"
                id="mobile-drawer-settings-footer-btn"
                onClick={() => {
                  setIsMobileMenuOpen(false);
                  onOpenAccountSettings();
                }}
                className="min-h-[40px] inline-flex items-center space-x-1.5 px-3 py-2 rounded-xl text-stone-700 dark:text-stone-300 hover:bg-stone-100 dark:hover:bg-stone-800 cursor-pointer font-medium"
              >
                <Settings className="w-3.5 h-3.5 text-emerald-600 dark:text-emerald-400" />
                <span>Settings</span>
              </button>
            )}

            {onOpenMilestones && (
              <button
                type="button"
                onClick={() => {
                  setIsMobileMenuOpen(false);
                  onOpenMilestones();
                }}
                className="min-h-[40px] inline-flex items-center space-x-1.5 px-3 py-2 rounded-xl text-stone-700 dark:text-stone-300 hover:bg-stone-100 dark:hover:bg-stone-800 cursor-pointer font-medium"
              >
                <Trophy className="w-3.5 h-3.5 text-amber-500" />
                <span>Badges</span>
              </button>
            )}

            {onOpenSuggestModal && (
              <button
                type="button"
                id="mobile-drawer-suggest-feature-btn"
                onClick={() => {
                  setIsMobileMenuOpen(false);
                  onOpenSuggestModal();
                }}
                className="min-h-[40px] inline-flex items-center space-x-1.5 px-3 py-2 rounded-xl text-amber-700 dark:text-amber-300 hover:bg-amber-50 dark:hover:bg-amber-950/40 cursor-pointer font-medium"
              >
                <Lightbulb className="w-3.5 h-3.5 text-amber-500" />
                <span>Suggest</span>
              </button>
            )}

            {onLogout && (
              <button
                type="button"
                onClick={() => {
                  setIsMobileMenuOpen(false);
                  onLogout();
                }}
                className="min-h-[40px] inline-flex items-center space-x-1.5 px-3 py-2 rounded-xl text-rose-600 dark:text-rose-400 hover:bg-rose-50 dark:hover:bg-rose-950/40 cursor-pointer font-semibold ml-auto"
              >
                <LogOut className="w-3.5 h-3.5" />
                <span>Sign Out</span>
              </button>
            )}
          </div>
        </div>
      )}
    </header>
  );
};

