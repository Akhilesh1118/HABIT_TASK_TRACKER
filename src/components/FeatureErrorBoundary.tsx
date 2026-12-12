import React, { type ErrorInfo, type ReactNode } from 'react';

interface Props {
  children: ReactNode;
  featureName?: string;
}

interface State {
  hasError: boolean;
  isReloading: boolean;
}

const STALE_RELOAD_STORAGE_KEY = 'tracker_stale_chunk_reload_at';
const STALE_RELOAD_COOLDOWN_MS = 15_000;

function isStaleChunkOrHookMismatchError(error: Error | null | undefined): boolean {
  const message = String(error?.message || '');
  const stack = String(error?.stack || '');
  const combined = `${message}\n${stack}`;
  return (
    /Cannot read properties of null \(reading 'use(?:State|Effect|Memo|Ref|Callback|Context|Reducer|LayoutEffect)'\)/i.test(
      combined
    ) ||
    /Invalid hook call/i.test(combined) ||
    /Failed to fetch dynamically imported module/i.test(combined) ||
    /Importing a module script failed/i.test(combined) ||
    /Outdated Optimize Dep/i.test(combined) ||
    /ChunkLoadError/i.test(combined)
  );
}

function canTriggerGuardedReload(): boolean {
  if (typeof window === 'undefined') return false;
  try {
    const now = Date.now();
    const lastReloadRaw = window.sessionStorage?.getItem(STALE_RELOAD_STORAGE_KEY);
    const lastReloadAt = lastReloadRaw ? Number(lastReloadRaw) : 0;
    return !(Number.isFinite(lastReloadAt) && now - lastReloadAt < STALE_RELOAD_COOLDOWN_MS);
  } catch {
    return false;
  }
}

function tryGuardedReload(): boolean {
  if (!canTriggerGuardedReload()) return false;
  try {
    window.sessionStorage?.setItem(STALE_RELOAD_STORAGE_KEY, String(Date.now()));
    window.location.reload();
    return true;
  } catch {
    return false;
  }
}

export class FeatureErrorBoundary extends React.Component<Props, State> {
  declare readonly props: Readonly<Props>;
  state: State = { hasError: false, isReloading: false };

  static getDerivedStateFromError(error: Error): State {
    return {
      hasError: true,
      isReloading: isStaleChunkOrHookMismatchError(error) && canTriggerGuardedReload(),
    };
  }

  componentDidCatch(error: Error, _info: ErrorInfo) {
    if (isStaleChunkOrHookMismatchError(error) && tryGuardedReload()) {
      return;
    }
    const label = this.props.featureName || 'Feature';
    console.error(`${label} failed to load:`, error);
  }

  render() {
    if (this.state.hasError) {
      if (this.state.isReloading) {
        return (
          <div className="flex min-h-64 flex-col items-center justify-center gap-3 text-center text-stone-600 dark:text-stone-300">
            <p className="text-sm font-medium">Refreshing updated application modules...</p>
          </div>
        );
      }

      const label = this.props.featureName || 'This view';
      return (
        <div className="flex min-h-64 flex-col items-center justify-center gap-3 text-center text-stone-600 dark:text-stone-300">
          <p>{label} could not be loaded.</p>
          <button
            type="button"
            className="rounded-lg bg-emerald-600 hover:bg-emerald-500 px-4 py-2 text-sm font-semibold text-white transition-colors cursor-pointer"
            onClick={() => window.location.reload()}
          >
            Reload app
          </button>
        </div>
      );
    }
    return this.props.children;
  }
}
