import React, { useState, useRef, useEffect, useMemo, useCallback } from 'react';
import {
  Flame,
  Calendar as CalendarIcon,
  Timer,
  AlertTriangle,
  Snowflake,
  LogOut,
  Sun,
  Moon,
  Trophy,
  ChevronDown,
  Menu,
  X,
  Settings,
  ShieldCheck,
  Lightbulb,
  WifiOff,
  RefreshCw,
  Search,
  LayoutGrid,
} from 'lucide-react';
import { useOnlineStatus } from '../hooks/useOnlineStatus';
import { User, StreakStatusInfo } from '../types';
import { AppLogo } from './AppLogo';
import { buildHeaderNavItems, HeaderNavigation } from './HeaderNavigation';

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

export const Header: React.FC<HeaderProps> = React.memo<HeaderProps>(({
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
}: HeaderProps) => {
  const { isOnline, state: syncState, pendingCount, isAuthError, triggerSync } = useOnlineStatus();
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

  // Close dropdowns on outside click/escape, auto-close mobile drawer when viewport widens (>=640px), and track scroll
  useEffect(() => {
    function handleScroll() {
      setIsScrolled(window.scrollY > 8);
    }
    handleScroll();
    window.addEventListener('scroll', handleScroll, { passive: true });

    // Auto-close mobile drawer when rotating or resizing to >= 640px where horizontal navigation is displayed
    const wideMediaQuery =
      typeof window !== 'undefined' && typeof window.matchMedia === 'function'
        ? window.matchMedia('(min-width: 640px)')
        : null;

    function handleViewportChange(e: MediaQueryListEvent | MediaQueryList) {
      if (e.matches) {
        setIsMobileMenuOpen(false);
      }
    }

    if (wideMediaQuery) {
      if (wideMediaQuery.matches) {
        setIsMobileMenuOpen(false);
      }
      if (typeof wideMediaQuery.addEventListener === 'function') {
        wideMediaQuery.addEventListener('change', handleViewportChange);
      }
    }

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
      if (wideMediaQuery && typeof wideMediaQuery.removeEventListener === 'function') {
        wideMediaQuery.removeEventListener('change', handleViewportChange);
      }
    };
  }, []);

  const [isStreakBadgePopping, setIsStreakBadgePopping] = useState(false);

  const handleStreakBadgeClick = useCallback(() => {
    if (!onOpenStreakProtection) return;
    setIsStreakBadgePopping(false);
    if (typeof window !== 'undefined' && typeof window.requestAnimationFrame === 'function') {
      window.requestAnimationFrame(() => setIsStreakBadgePopping(true));
    } else {
      setIsStreakBadgePopping(true);
    }
    onOpenStreakProtection();
  }, [onOpenStreakProtection]);

  // Single source of truth for all navigation routes & tools across Desktop, Wide-Mobile Strip, and Mobile Drawer
  const navItems = useMemo(
    () =>
      buildHeaderNavItems({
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
      }),
    [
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
    ]
  );

  const closeMobileMenu = useCallback(() => setIsMobileMenuOpen(false), []);
  const closeToolsMenu = useCallback(() => setIsToolsMenuOpen(false), []);

  // Guard hamburger click handler so wide screens (>=640px) can never open a duplicate navigation menu
  const handleToggleMobileMenu = useCallback(() => {
    if (
      typeof window !== 'undefined' &&
      typeof window.matchMedia === 'function' &&
      window.matchMedia('(min-width: 640px)').matches
    ) {
      setIsMobileMenuOpen(false);
      return;
    }
    setIsMobileMenuOpen((prev) => !prev);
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
          ? 'bg-white/95 dark:bg-stone-950/95 backdrop-blur-md shadow-sm border-stone-200/90 dark:border-stone-800'
          : 'bg-white/98 dark:bg-stone-950/98 backdrop-blur-sm border-stone-200/70 dark:border-stone-800/80'
      } pt-[env(safe-area-inset-top,0px)]`}
    >
      <div className="max-w-7xl 2xl:max-w-[1536px] mx-auto px-2.5 sm:px-4 lg:px-8">
        <div className="flex items-center justify-between gap-1.5 sm:gap-2.5 lg:gap-4 h-14 sm:h-[72px]">
          {/* ================================================================= */}
          {/* Left Zone: Clickable Brand Logo & Desktop Segmented Navigation     */}
          {/* ================================================================= */}
          <div className="flex items-center gap-2 md:gap-2.5 lg:gap-5 min-w-0 shrink">
            {/* Clickable Brand Wordmark - Home Navigation */}
            <button
              id="brand-home-link"
              type="button"
              onClick={handleBrandClick}
              className="flex items-center space-x-2 lg:space-x-2.5 text-left group cursor-pointer focus:outline-none focus-visible:ring-2 focus-visible:ring-emerald-500 focus-visible:ring-offset-2 dark:focus-visible:ring-offset-stone-950 rounded-xl p-1 -ml-1 transition-all duration-150 ease-out hover:opacity-95 active:scale-95 select-none min-w-0 shrink"
              title="Habit & Task Tracker — Return to Home Dashboard"
              aria-label="TaskTracker — Return to Home Dashboard"
              data-brand="TaskTracker"
            >
              <AppLogo size={34} className="w-8 h-8 sm:w-9 sm:h-9 shrink-0" />

              {/* Show brand wordmark on mobile (<768px) and desktop (>=1024px); compact logo mark on tablet (768px-1023px) to prevent nav crowding */}
              <div className="flex md:hidden lg:flex flex-col text-left leading-none min-w-0 select-none">
                <span className="text-[12.5px] sm:text-[14.5px] font-black tracking-tight text-stone-950 dark:text-stone-50 group-hover:text-emerald-600 dark:group-hover:text-emerald-400 transition-colors whitespace-nowrap leading-[1.08]">
                  Habit &amp;
                </span>
                <span className="text-[12.5px] sm:text-[14.5px] font-black tracking-tight text-stone-950 dark:text-stone-50 group-hover:text-emerald-600 dark:group-hover:text-emerald-400 transition-colors whitespace-nowrap leading-[1.08]">
                  Task Tracker
                </span>
                <span className="hidden sm:block text-[8px] lg:text-[8.5px] font-semibold tracking-[0.14em] text-stone-400 dark:text-stone-500 uppercase mt-1 leading-none select-none whitespace-nowrap">
                  PLAN • FOCUS • GROW
                </span>
                <span className="sr-only">TaskTracker</span>
              </div>
            </button>

            {/* Desktop & Tablet Segmented View Switcher (>= 768px) — shared single source of truth */}
            <HeaderNavigation items={navItems} variant="desktop-tabs" />
          </div>

          {/* ================================================================= */}
          {/* Right Zone: Controls, Zen CTA, Tools & Profile (Adaptive Responsive) */}
          {/* ================================================================= */}
          <div className="flex items-center gap-1 sm:gap-1.5 shrink-0">
            {/* Streak Badge (Visible on all screen sizes) */}
            <button
              id="streak-badge"
              type="button"
              onClick={handleStreakBadgeClick}
              onAnimationEnd={(e) => {
                if (e.animationName === 'streak-badge-pop') {
                  setIsStreakBadgePopping(false);
                }
              }}
              className={`h-9 flex items-center space-x-1 px-2 sm:px-2.5 rounded-xl text-xs font-bold border transition-all duration-150 ease-out shrink-0 ${
                onOpenStreakProtection ? 'streak-badge-interactive cursor-pointer active:scale-95' : 'cursor-default'
              } ${isStreakBadgePopping ? 'streak-badge-pop' : ''} ${
                streakStatus?.isInGracePeriod
                  ? 'bg-rose-100/80 dark:bg-rose-950/60 text-rose-900 dark:text-rose-200 border-rose-300 dark:border-rose-700'
                  : streakStatus?.isAtRisk
                  ? 'bg-amber-50 dark:bg-amber-950/60 text-amber-900 dark:text-amber-200 border-amber-300 dark:border-amber-700'
                  : streakStatus?.isTodayFrozen
                  ? 'bg-sky-50 dark:bg-sky-950/60 text-sky-900 dark:text-sky-200 border-sky-200 dark:border-sky-800'
                  : 'bg-orange-50/70 dark:bg-orange-950/30 border-orange-200/70 dark:border-orange-900/40 text-orange-800 dark:text-orange-300 hover:bg-orange-100/80 dark:hover:bg-orange-900/40'
              }`}
              title={
                streakStatus?.isInGracePeriod
                  ? 'Streak in danger — 1-day grace active! Click to save your streak'
                  : 'Streak Protection & Recovery — Click to inspect and manage'
              }
            >
              {streakStatus?.isInGracePeriod ? (
                <AlertTriangle className="streak-badge-icon w-3.5 h-3.5 text-rose-600 dark:text-rose-400 shrink-0" />
              ) : streakStatus?.isAtRisk ? (
                <AlertTriangle className="streak-badge-icon w-3.5 h-3.5 text-amber-600 dark:text-amber-400 shrink-0" />
              ) : streakStatus?.isTodayFrozen ? (
                <Snowflake className="streak-badge-icon w-3.5 h-3.5 text-sky-600 dark:text-sky-400 shrink-0" />
              ) : (
                <Flame className="streak-badge-icon w-3.5 h-3.5 text-orange-500 fill-orange-500 shrink-0" />
              )}
              <span className="font-mono text-xs tabular-nums">{currentStreak}d</span>
            </button>

            {/* Jump to Today fallback button — ONLY rendered when segmented/horizontal nav tabs are absent */}
            {!onSelectTab && (
              <button
                id="jump-today-btn"
                type="button"
                onClick={onGoToToday}
                className={`hidden sm:flex items-center space-x-1.5 h-9 px-2.5 rounded-xl text-xs font-semibold transition-all duration-150 ease-out active:scale-95 cursor-pointer shrink-0 whitespace-nowrap ${
                  activeTab === 'today'
                    ? 'bg-emerald-600 text-white shadow-xs font-bold border border-emerald-500'
                    : 'text-stone-700 dark:text-stone-300 hover:bg-stone-100 dark:hover:bg-stone-800/80 border border-transparent hover:border-stone-200/70 dark:hover:border-stone-700/70'
                }`}
                title="View Today's tasks"
                aria-label="View Today's tasks"
              >
                <CalendarIcon className={`w-3.5 h-3.5 ${activeTab === 'today' ? 'text-white' : 'text-emerald-500'}`} />
                <span>Today</span>
              </button>
            )}

            {/* Unified Grouped "Tools" Dropdown (Tablet & Desktop: >= 768px) — calm ghost surface */}
            <div className="relative hidden md:block" ref={toolsMenuRef}>
              <button
                id="tablet-tools-menu-btn"
                type="button"
                onClick={() => setIsToolsMenuOpen(!isToolsMenuOpen)}
                aria-haspopup="menu"
                aria-expanded={isToolsMenuOpen}
                className={`h-8 sm:h-9 px-2.5 rounded-xl border text-xs font-semibold flex items-center gap-1.5 cursor-pointer transition-all duration-150 ease-out active:scale-95 whitespace-nowrap shrink-0 ${
                  isToolsMenuOpen
                    ? 'bg-stone-100 dark:bg-stone-800 border-stone-200 dark:border-stone-700 text-stone-900 dark:text-stone-100'
                    : 'bg-transparent hover:bg-stone-100 dark:hover:bg-stone-800/80 border-transparent hover:border-stone-200/70 dark:hover:border-stone-700/70 text-stone-600 dark:text-stone-300 hover:text-stone-900 dark:hover:text-stone-100'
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
                  className={`w-3.5 h-3.5 text-stone-400 transition-transform duration-150 shrink-0 ${
                    isToolsMenuOpen ? 'rotate-180' : ''
                  }`}
                />
              </button>

              {isToolsMenuOpen && (
                <div
                  id="header-tools-dropdown"
                  role="menu"
                  aria-label="Study Tools and Modules"
                  className="absolute right-0 mt-2 w-60 bg-white dark:bg-stone-900 border border-stone-200 dark:border-stone-800 rounded-2xl shadow-xl p-2 z-50 space-y-0.5 animate-in fade-in slide-in-from-top-2 duration-150"
                >
                  <HeaderNavigation
                    items={navItems}
                    variant="tools-menu"
                    onItemExecuted={closeToolsMenu}
                  />
                </div>
              )}
            </div>

            {/* Quick Command Bar Trigger (Ctrl/Cmd+K) — calm ghost trigger, hidden on narrow phones */}
            {onOpenCommandPalette && (
              <button
                id="open-command-palette-btn"
                type="button"
                onClick={onOpenCommandPalette}
                aria-label="Open Quick Command Bar (Ctrl+K)"
                title="Quick Command Bar (Ctrl+K / ⌘K)"
                className="hidden sm:flex items-center gap-1.5 h-9 px-2.5 rounded-xl bg-transparent hover:bg-stone-100 dark:hover:bg-stone-800/80 text-stone-600 dark:text-stone-300 hover:text-stone-900 dark:hover:text-stone-100 border border-transparent hover:border-stone-200/70 dark:hover:border-stone-700/70 transition-all duration-150 ease-out active:scale-95 cursor-pointer shrink-0 whitespace-nowrap"
              >
                <Search className="w-3.5 h-3.5 shrink-0 text-stone-500 dark:text-stone-400" />
                <span className="hidden xl:inline text-xs font-medium">Search</span>
                <kbd className="hidden lg:inline font-mono text-[10px] px-1 py-0.5 rounded bg-stone-100/90 dark:bg-stone-800/90 border border-stone-200/80 dark:border-stone-700/80 text-stone-500 dark:text-stone-400">
                  ⌘K
                </kbd>
              </button>
            )}

            {/* Theme Toggle Button — calm ghost icon control, hidden on <640px */}
            {onToggleTheme && (
              <button
                id="theme-toggle-btn"
                type="button"
                onClick={onToggleTheme}
                aria-label={`Switch to ${theme === 'dark' ? 'light' : 'dark'} mode`}
                title={`Switch to ${theme === 'dark' ? 'light' : 'dark'} mode`}
                className="hidden sm:flex items-center justify-center w-9 h-9 rounded-xl bg-transparent hover:bg-stone-100 dark:hover:bg-stone-800/80 text-stone-600 dark:text-amber-400 border border-transparent hover:border-stone-200/70 dark:hover:border-stone-700/70 transition-all duration-150 ease-out active:scale-95 cursor-pointer focus:outline-none shrink-0"
              >
                {theme === 'dark' ? (
                  <Sun className="w-4 h-4 text-amber-400 transition-transform duration-200 hover:rotate-45" />
                ) : (
                  <Moon className="w-4 h-4 text-stone-500 hover:text-stone-800 transition-transform duration-200 hover:-rotate-12" />
                )}
              </button>
            )}

            {/* Prominent Unified Zen Focus CTA */}
            <button
              id="focus-mode-nav-btn"
              type="button"
              onClick={handleLaunchFocus}
              className={`h-9 flex items-center space-x-1 sm:space-x-1.5 px-2.5 sm:px-3.5 rounded-xl text-xs sm:text-sm font-bold transition-all duration-150 ease-out active:scale-95 shadow-xs cursor-pointer shrink-0 whitespace-nowrap ml-0.5 ${
                isFocusActive
                  ? 'bg-emerald-600 hover:bg-emerald-500 text-white ring-2 ring-emerald-400/40'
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
                className="flex items-center gap-1 px-2 py-1 rounded-lg bg-amber-50 dark:bg-amber-500/15 text-amber-700 dark:text-amber-300 border border-amber-200 dark:border-amber-500/30 text-[11px] font-semibold shrink-0"
                title="Offline Mode active. Working from Workbox local cache."
              >
                <WifiOff className="w-3.5 h-3.5 text-amber-600 dark:text-amber-400" />
                <span className="hidden sm:inline">Offline</span>
              </div>
            )}
            {isOnline && syncState === 'syncing' && (
              <button
                type="button"
                onClick={() => triggerSync()}
                className="flex items-center gap-1 px-2 py-1 rounded-lg bg-teal-50 dark:bg-teal-500/15 text-teal-700 dark:text-teal-300 border border-teal-200 dark:border-teal-500/30 text-[11px] font-semibold shrink-0 cursor-pointer transition-transform duration-150 ease-out active:scale-95"
                title="Syncing modifications with cloud database..."
              >
                <RefreshCw className="w-3.5 h-3.5 text-teal-600 dark:text-teal-400 animate-spin" />
                <span className="hidden sm:inline">Syncing</span>
              </button>
            )}
            {isOnline && syncState === 'pending' && pendingCount > 0 && (
              <button
                type="button"
                onClick={() => triggerSync()}
                className="flex items-center gap-1 px-2 py-1 rounded-lg bg-amber-50 dark:bg-amber-500/15 text-amber-700 dark:text-amber-300 border border-amber-200 dark:border-amber-500/30 text-[11px] font-semibold shrink-0 cursor-pointer transition-transform duration-150 ease-out active:scale-95"
                title={`${pendingCount} pending change${pendingCount > 1 ? 's' : ''} saved locally. Click to sync now.`}
              >
                <RefreshCw className="w-3.5 h-3.5 text-amber-600 dark:text-amber-400" />
                <span className="hidden sm:inline tabular-nums">Pending ({pendingCount})</span>
              </button>
            )}
            {isOnline && syncState === 'error' && (
              <button
                type="button"
                onClick={() => triggerSync()}
                className="flex items-center gap-1 px-2 py-1 rounded-lg bg-rose-50 dark:bg-rose-500/15 text-rose-700 dark:text-rose-300 border border-rose-200 dark:border-rose-500/40 text-[11px] font-semibold shrink-0 cursor-pointer transition-transform duration-150 ease-out active:scale-95"
                title={
                  isAuthError
                    ? 'Session expired — pending changes are saved locally. Sign in again to sync.'
                    : 'Sync failed — changes saved locally. Click to retry.'
                }
              >
                <AlertTriangle className="w-3.5 h-3.5 text-rose-600 dark:text-rose-400" />
                <span className="hidden sm:inline">{isAuthError ? 'Session Expired' : 'Sync Error'}</span>
              </button>
            )}

            {/* Admin Command Center Quick Button (hidden on <640px mobile where App renders the top Admin notice strip) */}
            {(authUser?.role === 'admin' || isAdmin) && onOpenAdminPortal && (
              <button
                id="admin-portal-header-btn"
                type="button"
                onClick={onOpenAdminPortal}
                className="hidden sm:flex items-center space-x-1.5 h-9 px-2.5 rounded-xl text-xs font-bold bg-amber-500/15 hover:bg-amber-500/25 text-amber-800 dark:text-amber-300 transition-all duration-150 ease-out active:scale-95 cursor-pointer border border-amber-400/40 shrink-0 whitespace-nowrap"
                title="Launch Admin Command Center"
              >
                <ShieldCheck className="w-3.5 h-3.5 text-amber-600 dark:text-amber-400 shrink-0" />
                <span className="hidden lg:inline">Admin</span>
              </button>
            )}

            {/* Mobile Menu Toggle Button (< 640px ONLY — hidden at >= 640px where horizontal navigation is already displayed) */}
            <button
              id="mobile-menu-toggle-btn"
              type="button"
              onClick={handleToggleMobileMenu}
              aria-label={isMobileMenuOpen ? 'Close navigation menu' : 'Open navigation menu'}
              aria-expanded={isMobileMenuOpen}
              aria-controls="mobile-nav-drawer"
              className={`sm:hidden flex items-center justify-center w-9 h-9 rounded-xl border transition-all duration-150 ease-out active:scale-95 cursor-pointer shrink-0 relative ${
                isMobileMenuOpen
                  ? 'bg-stone-100 dark:bg-stone-800 text-stone-900 dark:text-stone-100 border-stone-200 dark:border-stone-700'
                  : 'bg-transparent hover:bg-stone-100 dark:hover:bg-stone-800/80 text-stone-700 dark:text-stone-300 border-transparent'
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
              <div className="relative pl-1.5 sm:pl-2 ml-0.5 border-l border-stone-200/80 dark:border-stone-800 shrink-0" ref={dropdownRef}>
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
                  className="w-9 h-9 rounded-full bg-stone-900 hover:bg-stone-800 dark:bg-stone-800 dark:hover:bg-stone-700 text-white font-bold text-xs flex items-center justify-center ring-1 ring-stone-900/10 dark:ring-stone-700 hover:ring-2 hover:ring-emerald-500/40 transition-all duration-150 ease-out active:scale-95 cursor-pointer shrink-0"
                >
                  {initials}
                </button>

                {/* Profile Popover */}
                {isProfileOpen && (
                  <div
                    id="user-profile-popover"
                    role="dialog"
                    aria-label="User Profile Details"
                    className="absolute right-0 mt-2 w-64 bg-white dark:bg-stone-900 border border-stone-200 dark:border-stone-800 shadow-2xl rounded-2xl p-2.5 z-50 animate-in fade-in slide-in-from-top-2 duration-150"
                  >
                    <div className="flex items-center gap-2.5 px-1.5 pb-2.5 border-b border-stone-100 dark:border-stone-800">
                      <div className="w-8 h-8 rounded-full bg-stone-900 dark:bg-stone-800 text-white font-bold text-xs flex items-center justify-center shrink-0">
                        {initials}
                      </div>
                      <div className="min-w-0 flex-1">
                        <div className="flex items-center gap-1.5">
                          <h3 className="text-xs font-bold text-stone-900 dark:text-stone-100 truncate" title={displayName}>
                            {displayName}
                          </h3>
                          {(authUser?.role === 'admin' || isAdmin) && (
                            <span className="px-1.5 py-0.5 rounded-full text-[9px] font-mono font-bold bg-amber-500/15 text-amber-700 dark:text-amber-400">
                              Admin
                            </span>
                          )}
                        </div>
                        <p className="text-[11px] text-stone-500 dark:text-stone-400 truncate" title={displayEmail}>
                          {displayEmail}
                        </p>
                      </div>
                    </div>

                    <div className="pt-1.5 space-y-0.5">
                      {/* Admin Portal entry */}
                      {(authUser?.role === 'admin' || isAdmin) && onOpenAdminPortal && (
                        <button
                          id="popover-admin-portal-btn"
                          type="button"
                          onClick={() => {
                            setIsProfileOpen(false);
                            onOpenAdminPortal();
                          }}
                          className="w-full flex items-center space-x-2.5 px-2.5 py-2 rounded-xl text-xs font-medium text-amber-800 dark:text-amber-300 hover:bg-amber-50 dark:hover:bg-amber-950/40 transition-all duration-150 ease-out active:scale-95 cursor-pointer"
                        >
                          <ShieldCheck className="w-3.5 h-3.5 text-amber-500 shrink-0" />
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
                          className="w-full flex items-center space-x-2.5 px-2.5 py-1.5 rounded-xl text-[11px] font-medium text-stone-500 hover:text-stone-800 dark:hover:text-stone-200 hover:bg-stone-100 dark:hover:bg-stone-800/70 transition-all duration-150 ease-out active:scale-95 cursor-pointer"
                        >
                          <ShieldCheck className="w-3.5 h-3.5 text-stone-400 shrink-0" />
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
                          className="w-full flex items-center space-x-2.5 px-2.5 py-2 rounded-xl text-xs font-medium text-stone-700 dark:text-stone-200 hover:bg-stone-100 dark:hover:bg-stone-800 transition-all duration-150 ease-out active:scale-95 cursor-pointer"
                        >
                          <Settings className="w-3.5 h-3.5 text-emerald-600 dark:text-emerald-400 shrink-0" />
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
                          className="w-full flex items-center space-x-2.5 px-2.5 py-2 rounded-xl text-xs font-medium text-stone-700 dark:text-stone-200 hover:bg-stone-100 dark:hover:bg-stone-800 transition-all duration-150 ease-out active:scale-95 cursor-pointer"
                        >
                          <Lightbulb className="w-3.5 h-3.5 text-amber-500 shrink-0" />
                          <span>Suggest Feature / Feedback</span>
                        </button>
                      )}

                      {onLogout && (
                        <>
                          <div className="my-1 border-t border-stone-100 dark:border-stone-800" />
                          <button
                            id="logout-btn"
                            type="button"
                            onClick={() => {
                              setIsProfileOpen(false);
                              onLogout();
                            }}
                            className="w-full flex items-center space-x-2.5 px-2.5 py-2 rounded-xl text-xs font-medium text-rose-600 dark:text-rose-400 hover:bg-rose-50 dark:hover:bg-rose-950/40 transition-all duration-150 ease-out active:scale-95 cursor-pointer"
                          >
                            <LogOut className="w-3.5 h-3.5 shrink-0" />
                            <span>Sign Out</span>
                          </button>
                        </>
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
      {/* Horizontal Navigation Strip (640px–767px ONLY — mutually exclusive    */}
      {/* with both the <640px hamburger drawer and >=768px top segmented bar)  */}
      {/* ===================================================================== */}
      <div className="hidden sm:block md:hidden relative border-t border-stone-200/70 dark:border-stone-800/80 bg-stone-50/95 dark:bg-stone-900/95">
        <HeaderNavigation items={navItems} variant="horizontal-strip" />
        {/* Subtle right-edge scroll cue */}
        <div
          aria-hidden="true"
          className="pointer-events-none absolute inset-y-0 right-0 w-7 bg-gradient-to-l from-stone-50 dark:from-stone-900 to-transparent"
        />
      </div>

      {/* ===================================================================== */}
      {/* Mobile Slide-Down Menu Drawer (< 640px ONLY — single navigation menu  */}
      {/* powered by shared HeaderNavigation source of truth)                   */}
      {/* ===================================================================== */}
      {isMobileMenuOpen && (
        <div
          id="mobile-nav-drawer"
          ref={mobileMenuRef}
          role="dialog"
          aria-label="Mobile Navigation Menu"
          className="sm:hidden border-b border-stone-200 dark:border-stone-800 bg-white/98 dark:bg-stone-950/98 backdrop-blur-md px-4 py-4 pb-[max(1.25rem,env(safe-area-inset-bottom,0px))] space-y-4 shadow-2xl max-h-[calc(100dvh-4.25rem)] overflow-y-auto overscroll-contain animate-in slide-in-from-top-2 duration-150"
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
                  className="flex-1 min-h-[42px] px-3.5 rounded-xl bg-stone-100/90 dark:bg-stone-900 border border-stone-200/80 dark:border-stone-800 text-stone-600 dark:text-stone-300 text-xs font-medium flex items-center gap-2 cursor-pointer transition-all duration-150 ease-out active:scale-95"
                >
                  <Search className="w-4 h-4 text-stone-400 shrink-0" />
                  <span className="truncate">Quick add, search syllabus or jump...</span>
                </button>
              )}
              {onToggleTheme && (
                <button
                  id="mobile-drawer-theme-btn"
                  type="button"
                  onClick={onToggleTheme}
                  className="min-h-[42px] px-3 rounded-xl bg-stone-100/90 dark:bg-stone-900 border border-stone-200/80 dark:border-stone-800 text-stone-700 dark:text-amber-400 text-xs font-semibold flex items-center gap-1.5 cursor-pointer shrink-0 whitespace-nowrap transition-all duration-150 ease-out active:scale-95"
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

          {/* User Status Bar (single Account Settings entry inside drawer — no duplicate Streak pill) */}
          <div className="flex items-center justify-between gap-2 pb-3 border-b border-stone-100 dark:border-stone-800">
            <div className="flex items-center space-x-2.5 min-w-0">
              <div className="w-8 h-8 rounded-full bg-stone-900 dark:bg-stone-800 text-white font-bold text-xs flex items-center justify-center shrink-0">
                {initials}
              </div>
              <div className="min-w-0">
                <p className="text-xs font-bold text-stone-900 dark:text-stone-100 truncate">{displayName}</p>
                <p className="text-[11px] text-stone-500 dark:text-stone-400 truncate">{displayEmail}</p>
              </div>
            </div>

            {onOpenAccountSettings && (
              <button
                type="button"
                id="mobile-drawer-account-btn"
                onClick={() => {
                  setIsMobileMenuOpen(false);
                  onOpenAccountSettings();
                }}
                className="min-h-[36px] inline-flex items-center gap-1.5 px-2.5 py-1.5 rounded-xl text-xs font-semibold text-stone-700 dark:text-stone-200 bg-stone-100 hover:bg-stone-200 dark:bg-stone-900 dark:hover:bg-stone-800 border border-stone-200/80 dark:border-stone-800 transition-all duration-150 ease-out active:scale-95 cursor-pointer shrink-0"
                aria-label="Open Account and Security Settings"
              >
                <Settings className="w-3.5 h-3.5 text-emerald-600 dark:text-emerald-400 shrink-0" />
                <span>Settings</span>
              </button>
            )}
          </div>

          {/* Core Modules Grid — rendered from single HeaderNavigation source of truth */}
          <HeaderNavigation
            items={navItems}
            variant="mobile-drawer"
            onItemExecuted={closeMobileMenu}
          />

          {/* Quick Actions Footer — wraps cleanly on narrow screens with 40px touch height */}
          <div className="pt-2 border-t border-stone-100 dark:border-stone-800 flex flex-wrap items-center justify-between text-xs gap-2">
            {onOpenMilestones && (
              <button
                type="button"
                onClick={() => {
                  setIsMobileMenuOpen(false);
                  onOpenMilestones();
                }}
                className="min-h-[40px] inline-flex items-center space-x-1.5 px-3 py-2 rounded-xl text-stone-700 dark:text-stone-300 hover:bg-stone-100 dark:hover:bg-stone-800 cursor-pointer font-medium transition-all duration-150 ease-out active:scale-95"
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
                className="min-h-[40px] inline-flex items-center space-x-1.5 px-3 py-2 rounded-xl text-stone-700 dark:text-stone-300 hover:bg-stone-100 dark:hover:bg-stone-800 cursor-pointer font-medium transition-all duration-150 ease-out active:scale-95"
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
                className="min-h-[40px] inline-flex items-center space-x-1.5 px-3 py-2 rounded-xl text-rose-600 dark:text-rose-400 hover:bg-rose-50 dark:hover:bg-rose-950/40 cursor-pointer font-semibold ml-auto transition-all duration-150 ease-out active:scale-95"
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
});

Header.displayName = 'Header';


