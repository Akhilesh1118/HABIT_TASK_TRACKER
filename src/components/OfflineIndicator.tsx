import React, { useState, useMemo } from 'react';
import {
  WifiOff,
  RefreshCw,
  CheckCircle2,
  Download,
  AlertTriangle,
  Cloud,
  X,
  ChevronUp,
} from 'lucide-react';
import { useOnlineStatus } from '../hooks/useOnlineStatus';
import { usePWAInstall } from '../hooks/usePWAInstall';

function formatRelativeSyncTime(iso: string | null): string {
  if (!iso) return 'Not synced yet';
  const parsed = new Date(iso);
  if (Number.isNaN(parsed.getTime())) return 'Not synced yet';
  const diffSecs = Math.max(0, Math.round((Date.now() - parsed.getTime()) / 1000));
  if (diffSecs < 15) return 'Just now';
  if (diffSecs < 60) return `${diffSecs}s ago`;
  const diffMins = Math.round(diffSecs / 60);
  if (diffMins < 60) return `${diffMins}m ago`;
  const diffHrs = Math.round(diffMins / 60);
  if (diffHrs < 24) return `${diffHrs}h ago`;
  return parsed.toLocaleDateString('en-US', { month: 'short', day: 'numeric' });
}

export const OfflineIndicator: React.FC = React.memo(() => {
  const {
    state,
    isOnline,
    hasPendingChanges,
    pendingCount,
    queueBreakdown,
    lastSyncedAt,
    lastDurationMs,
    isAuthError,
    isReconnecting,
    errorMessage,
    triggerSync,
  } = useOnlineStatus();
  const { isInstallable, isInstalled, isIOS, install } = usePWAInstall();
  const [isDrawerOpen, setIsDrawerOpen] = useState(false);
  const [showIOSGuide, setShowIOSGuide] = useState(false);

  const safeBreakdown = useMemo(
    () =>
      queueBreakdown || {
        tasks: 0,
        syllabus: 0,
        focus: 0,
        notes: 0,
        snapshot: 0,
        total: pendingCount || 0,
      },
    [queueBreakdown, pendingCount]
  );

  const statusMeta = useMemo(() => {
    if (!isOnline) {
      return {
        label: hasPendingChanges ? `Offline · ${pendingCount}` : 'Offline',
        tone: 'text-amber-700 dark:text-amber-300 border-amber-300/80 dark:border-amber-700/80 bg-white/95 dark:bg-stone-900/95',
        icon: <WifiOff className="w-3.5 h-3.5 text-amber-600 dark:text-amber-400 shrink-0" aria-hidden="true" />,
      };
    }
    if (state === 'syncing') {
      return {
        label: isReconnecting ? 'Reconnecting...' : 'Syncing...',
        tone: 'text-sky-700 dark:text-sky-300 border-sky-300/80 dark:border-sky-700/80 bg-white/95 dark:bg-stone-900/95',
        icon: <RefreshCw className="w-3.5 h-3.5 text-sky-600 dark:text-sky-400 animate-spin shrink-0" aria-hidden="true" />,
      };
    }
    if (state === 'error') {
      return {
        label: isAuthError ? 'Session expired' : 'Sync error',
        tone: 'text-rose-700 dark:text-rose-300 border-rose-300/80 dark:border-rose-700/80 bg-white/95 dark:bg-stone-900/95',
        icon: <AlertTriangle className="w-3.5 h-3.5 text-rose-600 dark:text-rose-400 shrink-0" aria-hidden="true" />,
      };
    }
    if (state === 'pending' && hasPendingChanges && pendingCount > 0) {
      return {
        label: `${pendingCount} pending`,
        tone: 'text-amber-700 dark:text-amber-300 border-amber-300/80 dark:border-amber-700/80 bg-white/95 dark:bg-stone-900/95',
        icon: <Cloud className="w-3.5 h-3.5 text-amber-600 dark:text-amber-400 shrink-0" aria-hidden="true" />,
      };
    }
    return {
      label: state === 'synced' ? 'Synced' : 'Up to date',
      tone: 'text-stone-700 dark:text-stone-300 border-stone-200 dark:border-stone-800 bg-white/90 dark:bg-stone-900/90',
      icon: <CheckCircle2 className="w-3.5 h-3.5 text-emerald-600 dark:text-emerald-400 shrink-0" aria-hidden="true" />,
    };
  }, [isOnline, state, hasPendingChanges, pendingCount, isAuthError, isReconnecting]);

  const queueRows = [
    { key: 'tasks', label: 'Tasks & revisions', count: safeBreakdown.tasks },
    { key: 'syllabus', label: 'Syllabus updates', count: safeBreakdown.syllabus },
    { key: 'focus', label: 'Focus sessions', count: safeBreakdown.focus },
    { key: 'notes', label: 'Daily notes', count: safeBreakdown.notes },
  ];

  if (safeBreakdown.snapshot > 0) {
    queueRows.push({ key: 'snapshot', label: 'App settings & targets', count: safeBreakdown.snapshot });
  }

  return (
    <>
      {/* Quiet Inline Sync Status Trigger & Expandable Sync Center */}
      <div className="fixed bottom-[calc(env(safe-area-inset-bottom,0px)+14px)] left-3 sm:left-4 z-40 flex flex-col items-start gap-2 pointer-events-none max-w-[calc(100vw-24px)]">
        {/* Expandable Sync Center Drawer / Panel */}
        {isDrawerOpen && (
          <div
            id="sync-center-drawer"
            role="dialog"
            aria-label="Sync Center"
            className="pointer-events-auto w-[min(320px,calc(100vw-24px))] rounded-2xl bg-white dark:bg-stone-900 border border-stone-200 dark:border-stone-800 shadow-xl p-4 space-y-3 text-stone-900 dark:text-stone-100"
          >
            <div className="flex items-center justify-between gap-2 pb-2.5 border-b border-stone-100 dark:border-stone-800">
              <div className="min-w-0">
                <h2 className="text-sm font-bold tracking-tight">Sync Center</h2>
                <p className="text-[11px] text-stone-500 dark:text-stone-400 tabular-nums mt-0.5">
                  {isOnline ? 'Connected' : 'Offline mode'} · {formatRelativeSyncTime(lastSyncedAt)}
                  {typeof lastDurationMs === 'number' && lastDurationMs > 0
                    ? ` (${lastDurationMs}ms)`
                    : ''}
                </p>
              </div>
              <button
                type="button"
                onClick={() => setIsDrawerOpen(false)}
                aria-label="Close Sync Center"
                className="min-w-[40px] min-h-[40px] sm:min-w-[32px] sm:min-h-[32px] rounded-lg flex items-center justify-center text-stone-500 hover:text-stone-900 dark:text-stone-400 dark:hover:text-stone-100 hover:bg-stone-100 dark:hover:bg-stone-800 cursor-pointer shrink-0"
              >
                <X className="w-4 h-4" />
              </button>
            </div>

            {/* Live Queue Breakdown across all 4 durable outboxes */}
            <div className="space-y-1">
              <div className="flex items-center justify-between text-[11px] font-semibold text-stone-500 dark:text-stone-400 pb-1">
                <span>Offline queue</span>
                <span className="font-mono tabular-nums">{pendingCount} pending</span>
              </div>
              <ul className="divide-y divide-stone-100 dark:divide-stone-800/80 text-xs">
                {queueRows.map((row) => (
                  <li key={row.key} className="py-1.5 flex items-center justify-between gap-2">
                    <span className="text-stone-700 dark:text-stone-300">{row.label}</span>
                    <span
                      className={`font-mono font-semibold tabular-nums ${
                        row.count > 0
                          ? 'text-amber-700 dark:text-amber-400'
                          : 'text-stone-400 dark:text-stone-500'
                      }`}
                    >
                      {row.count}
                    </span>
                  </li>
                ))}
              </ul>
            </div>

            {/* Error Details */}
            {state === 'error' && (
              <div
                role="alert"
                className="p-2.5 rounded-xl bg-rose-50 dark:bg-rose-950/40 border border-rose-200 dark:border-rose-900/60 text-xs text-rose-800 dark:text-rose-200 leading-relaxed"
              >
                {isAuthError
                  ? errorMessage || 'Your session expired. Sign in again to upload queued offline changes.'
                  : errorMessage || 'Recent changes are safely stored on this device and will retry syncing.'}
              </div>
            )}

            {/* Primary Actions */}
            <div className="flex items-center gap-2 pt-1">
              <button
                type="button"
                id="sync-center-sync-now-btn"
                disabled={!isOnline || state === 'syncing'}
                onClick={() => void triggerSync()}
                className="flex-1 min-h-[44px] sm:min-h-[38px] px-3.5 rounded-xl text-xs font-bold bg-stone-900 dark:bg-stone-100 hover:bg-stone-800 dark:hover:bg-white disabled:opacity-50 disabled:cursor-not-allowed text-white dark:text-stone-950 inline-flex items-center justify-center gap-1.5 transition-colors cursor-pointer"
              >
                <RefreshCw
                  className={`w-3.5 h-3.5 ${state === 'syncing' ? 'animate-spin' : ''}`}
                  aria-hidden="true"
                />
                <span>{state === 'error' ? 'Retry' : state === 'syncing' ? 'Syncing...' : 'Sync Now'}</span>
              </button>
            </div>

            {/* Install App Affordance (tucked neatly inside drawer to keep canvas quiet) */}
            {!isInstalled && (isInstallable || isIOS) && (
              <div className="pt-2.5 border-t border-stone-100 dark:border-stone-800 flex items-center justify-between gap-2 text-xs">
                <span className="inline-flex items-center gap-1.5 text-stone-600 dark:text-stone-400">
                  <Download className="w-3.5 h-3.5 text-emerald-600 dark:text-emerald-400" aria-hidden="true" />
                  <span>{isIOS && !isInstallable ? 'Install on iOS' : 'Install app'}</span>
                </span>
                <button
                  type="button"
                  onClick={() => {
                    if (isInstallable) {
                      void install();
                    } else {
                      setShowIOSGuide(true);
                    }
                  }}
                  className="min-h-[36px] sm:min-h-[30px] px-2.5 rounded-lg text-xs font-semibold text-emerald-700 dark:text-emerald-400 hover:bg-emerald-50 dark:hover:bg-emerald-950/40 cursor-pointer"
                >
                  {isIOS && !isInstallable ? 'Steps' : 'Install'}
                </button>
              </div>
            )}
          </div>
        )}

        {/* Compact Status Pill + Inline Retry (for immediate error recovery without opening drawer) */}
        <div className="pointer-events-auto flex items-center gap-1.5">
          <button
            type="button"
            id="sync-status-trigger-btn"
            aria-expanded={isDrawerOpen}
            aria-controls="sync-center-drawer"
            onClick={() => setIsDrawerOpen((prev) => !prev)}
            className={`min-h-[40px] sm:min-h-[34px] inline-flex items-center gap-2 px-3 rounded-xl border text-xs font-semibold shadow-sm backdrop-blur-md transition-colors cursor-pointer whitespace-nowrap tabular-nums ${statusMeta.tone}`}
          >
            {statusMeta.icon}
            <span>{statusMeta.label}</span>
            <ChevronUp
              className={`w-3.5 h-3.5 opacity-60 transition-transform ${isDrawerOpen ? 'rotate-180' : ''}`}
              aria-hidden="true"
            />
          </button>

          {isOnline && state === 'error' && !isDrawerOpen && (
            <button
              type="button"
              onClick={() => void triggerSync()}
              className="min-h-[40px] sm:min-h-[34px] px-3 rounded-xl bg-rose-600 hover:bg-rose-700 text-white text-xs font-bold shadow-sm transition-colors cursor-pointer whitespace-nowrap"
            >
              Retry
            </button>
          )}
        </div>
      </div>

      {/* iOS Safari Installation Guide Modal */}
      {showIOSGuide && (
        <div className="fixed inset-0 z-50 flex items-center justify-center bg-black/60 p-4 backdrop-blur-sm">
          <div className="w-full max-w-sm rounded-2xl bg-white dark:bg-stone-900 border border-stone-200 dark:border-stone-800 p-6 shadow-2xl text-stone-800 dark:text-stone-200">
            <h3 className="text-base font-bold text-stone-900 dark:text-white flex items-center gap-2">
              <Download className="w-5 h-5 text-emerald-600 dark:text-emerald-400" />
              Install on iPhone or iPad
            </h3>
            <p className="mt-3 text-xs text-stone-600 dark:text-stone-400 leading-relaxed">
              To install this tracker for full offline support on iOS Safari:
            </p>
            <ol className="mt-3 space-y-2 text-xs text-stone-700 dark:text-stone-300 list-decimal list-inside bg-stone-50 dark:bg-stone-950/60 p-3 rounded-xl border border-stone-200 dark:border-stone-800">
              <li>Tap the <strong>Share</strong> icon in the Safari toolbar.</li>
              <li>Scroll down and select <strong>Add to Home Screen</strong>.</li>
              <li>Tap <strong className="text-emerald-600 dark:text-emerald-400">Add</strong> in the top-right corner.</li>
            </ol>
            <button
              type="button"
              onClick={() => setShowIOSGuide(false)}
              className="mt-5 w-full min-h-[44px] rounded-xl bg-emerald-600 py-2.5 text-xs font-semibold text-white hover:bg-emerald-700 transition cursor-pointer"
            >
              Got It
            </button>
          </div>
        </div>
      )}
    </>
  );
});

OfflineIndicator.displayName = 'OfflineIndicator';
