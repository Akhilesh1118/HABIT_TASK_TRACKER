import React, { useState } from 'react';
import { WifiOff, RefreshCw, CheckCircle2, Download, AlertTriangle } from 'lucide-react';
import { useOnlineStatus } from '../hooks/useOnlineStatus';
import { usePWAInstall } from '../hooks/usePWAInstall';

export const OfflineIndicator: React.FC = React.memo(() => {
  const {
    state,
    isOnline,
    hasPendingChanges,
    pendingCount,
    isAuthError,
    isReconnecting,
    errorMessage,
    triggerSync,
  } = useOnlineStatus();
  const { isInstallable, isInstalled, isIOS, install } = usePWAInstall();
  const [showIOSGuide, setShowIOSGuide] = useState(false);

  return (
    <>
      {/* Floating Status Notification for Connectivity & Sync */}
      <div className="fixed bottom-4 left-4 z-50 flex flex-col gap-2 max-w-sm pointer-events-auto">
        {!isOnline && (
          <div
            role="status"
            aria-live="polite"
            className="flex items-center justify-between gap-3 px-3.5 py-2.5 rounded-xl bg-stone-900/95 border border-amber-500/40 text-stone-100 shadow-2xl backdrop-blur-md transition-all animate-in fade-in slide-in-from-bottom-2 duration-300"
          >
            <div className="flex items-center gap-2.5 min-w-0">
              <span className="relative flex h-2.5 w-2.5 shrink-0">
                <span className="animate-ping absolute inline-flex h-full w-full rounded-full bg-amber-400 opacity-75"></span>
                <span className="relative inline-flex rounded-full h-2.5 w-2.5 bg-amber-500"></span>
              </span>
              <div className="min-w-0">
                <div className="flex items-center gap-1.5 text-xs font-semibold text-amber-300">
                  <WifiOff className="w-3.5 h-3.5 shrink-0" />
                  <span>Offline Mode</span>
                </div>
                <p className="text-[11px] text-stone-400 leading-tight truncate">
                  {hasPendingChanges
                    ? `${pendingCount} change${pendingCount > 1 ? 's' : ''} saved locally. Will sync online.`
                    : 'Working from Workbox cache. Full functionality active.'}
                </p>
              </div>
            </div>
            <span className="shrink-0 text-[10px] uppercase font-mono px-1.5 py-0.5 rounded bg-amber-500/20 text-amber-300 border border-amber-500/30">
              Cached
            </span>
          </div>
        )}

        {isOnline && state === 'syncing' && (
          <div
            role="status"
            aria-live="polite"
            className="flex items-center gap-2.5 px-3.5 py-2.5 rounded-xl bg-stone-900/95 border border-teal-500/40 text-stone-100 shadow-2xl backdrop-blur-md transition-all animate-in fade-in slide-in-from-bottom-2 duration-300"
          >
            <RefreshCw className="w-4 h-4 text-teal-400 animate-spin shrink-0" />
            <div className="min-w-0">
              <p className="text-xs font-medium text-teal-300">
                {isReconnecting ? 'Reconnecting...' : 'Syncing...'}
              </p>
              <p className="text-[11px] text-stone-400">
                {isReconnecting
                  ? 'Syncing offline modifications with cloud database.'
                  : 'Saving recent changes to cloud database.'}
              </p>
            </div>
          </div>
        )}

        {isOnline && state === 'pending' && hasPendingChanges && pendingCount > 0 && (
          <div
            role="status"
            aria-live="polite"
            className="flex items-center justify-between gap-3 px-3.5 py-2.5 rounded-xl bg-stone-900/95 border border-amber-500/40 text-stone-100 shadow-2xl backdrop-blur-md transition-all animate-in fade-in slide-in-from-bottom-2 duration-300"
          >
            <div className="flex items-center gap-2.5 min-w-0">
              <RefreshCw className="w-4 h-4 text-amber-400 shrink-0" />
              <div className="min-w-0">
                <p className="text-xs font-semibold text-amber-300">Pending Sync</p>
                <p className="text-[11px] text-stone-400 leading-tight">
                  {`${pendingCount} change${pendingCount > 1 ? 's' : ''} queued locally.`}
                </p>
              </div>
            </div>
            <button
              type="button"
              onClick={() => void triggerSync()}
              className="shrink-0 px-2.5 py-1 text-[11px] font-semibold rounded-lg bg-amber-600 hover:bg-amber-500 text-white transition-colors cursor-pointer"
            >
              Sync
            </button>
          </div>
        )}

        {isOnline && state === 'synced' && !hasPendingChanges && pendingCount === 0 && (
          <div
            role="status"
            aria-live="polite"
            className="flex items-center gap-2.5 px-3.5 py-2.5 rounded-xl bg-stone-900/95 border border-emerald-500/40 text-stone-100 shadow-2xl backdrop-blur-md transition-all animate-in fade-in slide-in-from-bottom-2 duration-300"
          >
            <CheckCircle2 className="w-4 h-4 text-emerald-400 shrink-0" />
            <div className="min-w-0">
              <p className="text-xs font-semibold text-emerald-300">All Changes Synced</p>
              <p className="text-[11px] text-stone-400">All updates successfully persisted to cloud database.</p>
            </div>
          </div>
        )}

        {isOnline && state === 'error' && (
          <div
            role="alert"
            aria-live="assertive"
            className="flex items-center justify-between gap-3 px-3.5 py-2.5 rounded-xl bg-stone-900/95 border border-rose-500/50 text-stone-100 shadow-2xl backdrop-blur-md transition-all animate-in fade-in slide-in-from-bottom-2 duration-300"
          >
            <div className="flex items-center gap-2.5 min-w-0">
              <AlertTriangle className="w-4 h-4 text-rose-400 shrink-0" />
              <div className="min-w-0">
                <p className="text-xs font-semibold text-rose-300">
                  {isAuthError ? 'Session Expired' : 'Sync Failed'}
                </p>
                <p className="text-[11px] text-stone-400 leading-tight">
                  {isAuthError
                    ? errorMessage || 'Pending changes saved locally. Sign in again to sync.'
                    : hasPendingChanges && pendingCount > 0
                      ? `${pendingCount} pending change${pendingCount > 1 ? 's' : ''} saved locally. Retry to save.`
                      : errorMessage || 'Could not persist recent changes to server.'}
                </p>
              </div>
            </div>
            <button
              type="button"
              onClick={() => void triggerSync()}
              className="shrink-0 px-2.5 py-1 text-[11px] font-semibold rounded-lg bg-rose-600 hover:bg-rose-500 text-white transition-colors cursor-pointer"
            >
              Retry
            </button>
          </div>
        )}

        {/* In-App PWA Install Banner (When Installable) */}
        {!isInstalled && isInstallable && (
          <div className="flex items-center justify-between gap-3 px-3.5 py-2 rounded-xl bg-stone-900/95 border border-emerald-500/30 text-stone-100 shadow-xl backdrop-blur-md">
            <div className="flex items-center gap-2 min-w-0">
              <Download className="w-4 h-4 text-emerald-400 shrink-0" />
              <span className="text-xs text-stone-300 truncate">Install Habit Tracker App</span>
            </div>
            <button
              type="button"
              onClick={install}
              className="shrink-0 px-2.5 py-1 text-xs font-medium rounded-lg bg-emerald-600 hover:bg-emerald-500 text-white transition-colors cursor-pointer"
            >
              Install
            </button>
          </div>
        )}

        {/* iOS Install Prompt Guide */}
        {!isInstalled && isIOS && !isInstallable && (
          <div className="flex items-center justify-between gap-2 px-3 py-1.5 rounded-xl bg-stone-900/90 border border-stone-800 text-stone-300 text-xs shadow-md">
            <span>Install on iOS</span>
            <button
              type="button"
              onClick={() => setShowIOSGuide(true)}
              className="text-[11px] text-emerald-400 hover:text-emerald-300 font-medium underline cursor-pointer"
            >
              How to add
            </button>
          </div>
        )}
      </div>

      {/* iOS Safari Installation Guide Modal */}
      {showIOSGuide && (
        <div className="fixed inset-0 z-50 flex items-center justify-center bg-black/70 p-4 backdrop-blur-sm">
          <div className="w-full max-w-sm rounded-2xl bg-stone-900 border border-stone-800 p-6 shadow-2xl text-stone-200">
            <h3 className="text-base font-bold text-white flex items-center gap-2">
              <Download className="w-5 h-5 text-emerald-400" />
              Install on iPhone or iPad
            </h3>
            <p className="mt-3 text-xs text-stone-400 leading-relaxed">
              To install this tracker as a standalone offline PWA on iOS Safari:
            </p>
            <ol className="mt-3 space-y-2 text-xs text-stone-300 list-decimal list-inside bg-stone-950/60 p-3 rounded-xl border border-stone-800/80">
              <li>Tap the <strong className="text-white">Share</strong> icon in the Safari toolbar.</li>
              <li>Scroll down and select <strong className="text-white">Add to Home Screen</strong>.</li>
              <li>Tap <strong className="text-emerald-400">Add</strong> in the top-right corner.</li>
            </ol>
            <button
              type="button"
              onClick={() => setShowIOSGuide(false)}
              className="mt-5 w-full rounded-xl bg-emerald-600 py-2.5 text-xs font-semibold text-white hover:bg-emerald-500 transition cursor-pointer"
            >
              Got It
            </button>
          </div>
        </div>
      )}
    </>
  );
});
