/**
 * Offline Sync Service
 * Manages client connectivity detection, offline state persistence,
 * and automatic two-way data synchronization upon internet reconnection.
 */

import { storageService } from './storageService';

export type SyncState = 'online' | 'offline' | 'syncing' | 'pending' | 'synced' | 'error';

export interface SyncQueueBreakdown {
  tasks: number;
  syllabus: number;
  focus: number;
  notes: number;
  snapshot: number;
  total: number;
}

export interface SyncStatusInfo {
  state: SyncState;
  isOnline: boolean;
  hasPendingChanges: boolean;
  lastSyncedAt: string | null;
  pendingCount: number;
  queueBreakdown: SyncQueueBreakdown;
  lastDurationMs?: number | null;
  message?: string;
  statusCode?: number | null;
  isAuthError?: boolean;
  isReconnecting?: boolean;
  errorMessage?: string | null;
}

interface SyncFailedEventDetail {
  error?: string;
  statusCode?: number;
  authRequired?: boolean;
  permanent?: boolean;
  source?: string;
}

const PENDING_CHANGES_KEY = 'tracker_offline_pending_changes';
const LAST_SYNC_KEY = 'tracker_last_successful_sync';

class OfflineSyncService {
  private isOnline: boolean =
    typeof navigator !== 'undefined' && typeof navigator.onLine === 'boolean' ? navigator.onLine : true;
  private state: SyncState =
    typeof navigator !== 'undefined' && typeof navigator.onLine === 'boolean'
      ? navigator.onLine
        ? 'online'
        : 'offline'
      : 'online';
  private listeners: Set<(status: SyncStatusInfo) => void> = new Set();
  private syncTimer: ReturnType<typeof setTimeout> | null = null;
  private initialized: boolean = false;
  private inMemoryPendingCount: number = 0;
  private activeSyncPromise: Promise<boolean> | null = null;
  private syncGeneration: number = 0;
  private lastStatusCode: number | null = null;
  private isAuthError: boolean = false;
  private isReconnecting: boolean = false;
  private lastErrorMessage: string | null = null;
  private lastDurationMs: number | null = null;

  constructor() {
    this.init();
  }

  public init(): void {
    if (this.initialized || typeof window === 'undefined') return;
    this.initialized = true;

    this.isOnline =
      typeof navigator !== 'undefined' && typeof navigator.onLine === 'boolean' ? navigator.onLine : true;
    this.state = this.isOnline ? (this.getDurablePendingCount() > 0 ? 'pending' : 'online') : 'offline';

    // Window connectivity listeners
    window.addEventListener('online', this.handleOnlineEvent);
    window.addEventListener('offline', this.handleOfflineEvent);

    // Listen to messages from the Workbox Service Worker
    if ('serviceWorker' in navigator) {
      navigator.serviceWorker.addEventListener('message', this.handleServiceWorkerMessage);
    }

    // Storage update listener (detects if user made changes while offline)
    window.addEventListener('tracker:data_modified', () => {
      if (!this.isOnline) {
        this.markPendingChanges();
      }
    });

    // Keep sync state aligned with all durable outbox queues (tasks, syllabus, focus, notes)
    window.addEventListener('habits:task_pending_changed', this.handleDurableQueueChanged);
    window.addEventListener('habits:syllabus_pending_changed', this.handleDurableQueueChanged);
    window.addEventListener('habits:focus_pending_changed', this.handleDurableQueueChanged);
    window.addEventListener('habits:notes_pending_changed', this.handleDurableQueueChanged);

    // Preserve pending state when a save/outbox flush fails (distinguish 401 vs 4xx validation vs transient network/5xx)
    window.addEventListener('tracker:sync_failed', this.handleSyncFailedEvent);

    // Clear pending state ONLY when durable queues are genuinely empty
    window.addEventListener('tracker:sync_succeeded', this.handleSyncSucceededEvent);

    // Reset pending state on logout / shared-browser user switch
    window.addEventListener('habits:user_changed', (event: Event) => {
      const detail = (event as CustomEvent)?.detail;
      if (!detail?.userId) {
        this.clearPendingChanges();
        this.state = this.isOnline ? 'online' : 'offline';
        this.notify();
      } else {
        this.lastErrorMessage = null;
        this.lastStatusCode = null;
        this.isAuthError = false;
        this.isReconnecting = false;
        this.state = this.isOnline
          ? this.getDurablePendingCount() > 0
            ? 'pending'
            : 'online'
          : 'offline';
        this.notify();
      }
    });

    // Check if there are un-synced changes from a previous offline session
    if (this.hasPendingChanges() && this.isOnline) {
      setTimeout(() => {
        if (this.isOnline && this.hasPendingChanges() && !this.activeSyncPromise && !this.isAuthError) {
          void this.triggerSync();
        }
      }, 1200);
    }
  }

  private getQueueBreakdown(): SyncQueueBreakdown {
    try {
      if (typeof storageService?.getPendingSyncBreakdown === 'function') {
        return storageService.getPendingSyncBreakdown();
      }
      if (typeof storageService?.getTotalPendingSyncCount === 'function') {
        const total = Math.max(0, storageService.getTotalPendingSyncCount());
        return { tasks: total, syllabus: 0, focus: 0, notes: 0, snapshot: 0, total };
      }
    } catch {
      // ignore
    }
    return { tasks: 0, syllabus: 0, focus: 0, notes: 0, snapshot: 0, total: 0 };
  }

  private getDurablePendingCount(): number {
    return this.getQueueBreakdown().total;
  }

  private getManualPendingCount(): number {
    if (typeof localStorage !== 'undefined') {
      try {
        const val = localStorage.getItem(PENDING_CHANGES_KEY);
        if (val) {
          const parsed = parseInt(val, 10);
          return Number.isFinite(parsed) && parsed > 0 ? parsed : 0;
        }
        return 0;
      } catch {
        // fallback to in-memory counter
      }
    }
    return this.inMemoryPendingCount;
  }

  private setManualPendingCount(count: number): void {
    const normalized = Math.max(0, Math.floor(count));
    this.inMemoryPendingCount = normalized;
    if (typeof localStorage !== 'undefined') {
      try {
        if (normalized <= 0) {
          localStorage.removeItem(PENDING_CHANGES_KEY);
        } else {
          localStorage.setItem(PENDING_CHANGES_KEY, String(normalized));
        }
      } catch {
        // ignore
      }
    }
  }

  private clearSyncedRevertTimer(): void {
    if (this.syncTimer) {
      clearTimeout(this.syncTimer);
      this.syncTimer = null;
    }
  }

  private scheduleSyncedToOnlineRevert(): void {
    this.clearSyncedRevertTimer();
    this.syncTimer = setTimeout(() => {
      if (this.isOnline && this.state === 'synced' && this.getDurablePendingCount() === 0) {
        this.state = 'online';
        this.notify();
      }
    }, 3500);
  }

  private handleDurableQueueChanged = (): void => {
    const durable = this.getDurablePendingCount();
    if (!this.isOnline) {
      this.state = 'offline';
      this.notify();
      return;
    }

    if (durable > 0) {
      // Durable outbox is authoritative; clear stale manual inflation so pendingCount matches real queued ops
      if (this.getManualPendingCount() > 0) {
        this.setManualPendingCount(0);
      }
      if (this.state === 'online' || this.state === 'synced') {
        this.clearSyncedRevertTimer();
        this.state = 'pending';
      }
    } else if (this.state === 'pending' && this.getManualPendingCount() === 0) {
      this.state = 'online';
    }
    this.notify();
  };

  private handleSyncFailedEvent = (event: Event): void => {
    const detail = ((event as CustomEvent)?.detail || {}) as SyncFailedEventDetail;
    this.clearSyncedRevertTimer();
    this.isReconnecting = false;

    if (!this.isOnline) {
      this.state = 'offline';
      this.notify();
      return;
    }

    const statusCode = typeof detail.statusCode === 'number' ? detail.statusCode : null;
    const authRequired = detail.authRequired === true || statusCode === 401;
    const isPermanent = detail.permanent === true;

    this.lastStatusCode = statusCode;

    if (authRequired) {
      this.isAuthError = true;
      this.lastErrorMessage =
        detail.error || 'Session expired — sign in again to sync locally saved changes.';
      // Keep durable queue intact; ensure pending indicator stays visible even if snapshot-only
      if (this.getDurablePendingCount() === 0 && this.getManualPendingCount() === 0) {
        this.setManualPendingCount(1);
      }
      this.state = 'error';
      this.notify();
      return;
    }

    this.isAuthError = false;

    if (isPermanent) {
      // Non-retryable 4xx validation error: surface clearly without inflating retryable pending counts
      this.lastErrorMessage =
        detail.error || 'Recent change was rejected by the server. Please review and try again.';
      this.state = 'error';
      this.notify();
      return;
    }

    this.lastErrorMessage = detail.error || null;
    const durableCount = this.getDurablePendingCount();
    if (durableCount > 0) {
      // Rely on authoritative durable queue count instead of blindly incrementing on duplicate events
      this.setManualPendingCount(0);
    } else {
      // Snapshot/generic sync failure without outbox entry: ensure at least 1 pending change is tracked
      this.setManualPendingCount(Math.max(1, this.getManualPendingCount()));
    }

    this.state = 'error';
    this.notify();
  };

  private handleSyncSucceededEvent = (): void => {
    // If triggerSync() is coordinating a multi-step flush + pull, let triggerSync() own the final transition
    if (this.activeSyncPromise) {
      return;
    }

    const remainingDurable = this.getDurablePendingCount();
    if (remainingDurable > 0) {
      // Never falsely announce "All Changes Synced" while durable queues still hold unacknowledged ops
      this.isAuthError = false;
      this.isReconnecting = false;
      if (this.state !== 'error' && this.state !== 'syncing') {
        this.state = this.isOnline ? 'pending' : 'offline';
      }
      this.notify();
      return;
    }

    this.syncGeneration++;
    this.setManualPendingCount(0);
    this.lastErrorMessage = null;
    this.lastStatusCode = null;
    this.isAuthError = false;
    this.isReconnecting = false;
    this.recordSyncTimestamp();
    this.state = 'synced';
    this.notify();
    this.scheduleSyncedToOnlineRevert();
  };

  private handleOnlineEvent = (): void => {
    console.info('[OfflineSync] Device returned online. Initiating automatic synchronization...');
    this.isOnline = true;
    this.isReconnecting = true;
    this.state = 'syncing';
    this.notify();

    // Trigger deduplicated full background sync with server
    void this.triggerSync();
  };

  private handleOfflineEvent = (): void => {
    console.warn('[OfflineSync] Device lost internet connection. Operating in offline cache mode.');
    this.clearSyncedRevertTimer();
    this.isOnline = false;
    this.isReconnecting = false;
    this.state = 'offline';
    this.notify();
  };

  private handleServiceWorkerMessage = (event: MessageEvent): void => {
    if (!event.data) return;

    if (event.data.type === 'WORKBOX_SYNC_COMPLETED') {
      console.info(`[OfflineSync] Workbox Background Sync replayed ${event.data.count} queued request(s).`);
      const remainingDurable = this.getDurablePendingCount();
      if (remainingDurable > 0) {
        if (!this.activeSyncPromise && this.isOnline && !this.isAuthError) {
          void this.triggerSync();
        } else {
          if (this.state !== 'error' && this.state !== 'syncing') {
            this.state = this.isOnline ? 'pending' : 'offline';
          }
          this.notify();
        }
        return;
      }

      this.syncGeneration++;
      this.setManualPendingCount(0);
      this.lastErrorMessage = null;
      this.lastStatusCode = null;
      this.isAuthError = false;
      this.isReconnecting = false;
      this.state = 'synced';
      this.recordSyncTimestamp();
      this.notify();
      this.scheduleSyncedToOnlineRevert();
    } else if (event.data.type === 'WORKBOX_MUTATION_QUEUED_OFFLINE') {
      this.markPendingChanges();
    }
  };

  public markPendingChanges(): void {
    const next = this.getManualPendingCount() + 1;
    this.setManualPendingCount(next);
    if (this.isOnline && (this.state === 'online' || this.state === 'synced')) {
      this.clearSyncedRevertTimer();
      this.state = 'pending';
    }
    this.notify();
  }

  public clearPendingChanges(): void {
    this.setManualPendingCount(0);
    this.lastErrorMessage = null;
    this.lastStatusCode = null;
    this.isAuthError = false;
    this.isReconnecting = false;
    this.notify();
  }

  public hasPendingChanges(): boolean {
    return this.getPendingCount() > 0;
  }

  public getPendingCount(): number {
    return Math.max(this.getDurablePendingCount(), this.getManualPendingCount());
  }

  private recordSyncTimestamp(): void {
    if (typeof localStorage === 'undefined') return;
    try {
      localStorage.setItem(LAST_SYNC_KEY, new Date().toISOString());
    } catch {
      // ignore
    }
  }

  public getLastSyncedAt(): string | null {
    if (typeof localStorage === 'undefined') return null;
    try {
      return localStorage.getItem(LAST_SYNC_KEY);
    } catch {
      return null;
    }
  }

  /**
   * Triggers deduplicated, ordered two-way synchronization:
   * 1. Flushes queued task/revision outbox operations (FIFO)
   * 2. Flushes queued syllabus outbox operations (FIFO, strictly after task outbox)
   * 3. Pushes any remaining local snapshot state to `/api/sync`
   * 4. Pulls authoritative latest data from MongoDB via `storageService.loadFromServer()` + `syncSyllabusFromServer()`
   * 5. Verifies all durable queues are empty before transitioning to `synced`
   */
  public async triggerSync(): Promise<boolean> {
    if (!this.isOnline) {
      this.isReconnecting = false;
      this.state = 'offline';
      this.notify();
      return false;
    }

    if (this.activeSyncPromise) {
      return this.activeSyncPromise;
    }

    const wasDisconnectedOrFailed =
      this.isReconnecting || this.state === 'offline' || this.state === 'error';
    this.clearSyncedRevertTimer();
    this.syncGeneration++;
    this.lastErrorMessage = null;
    this.lastStatusCode = null;
    this.isAuthError = false;
    this.isReconnecting = wasDisconnectedOrFailed;
    this.state = 'syncing';
    this.notify();

    const runSync = async (): Promise<boolean> => {
      const startedAt = typeof performance !== 'undefined' ? performance.now() : Date.now();
      try {
        // Notify Service Worker to flush any non-outbox Workbox background sync items
        if (typeof navigator !== 'undefined' && 'serviceWorker' in navigator && navigator.serviceWorker.controller) {
          navigator.serviceWorker.controller.postMessage({ type: 'TRIGGER_OFFLINE_SYNC' });
        }

        // Step 1: Replay queued task/revision mutations first; never flush dependent updates if task outbox fails
        const taskOutboxFlushed = await storageService.flushPendingTaskMutations();
        if (!taskOutboxFlushed) {
          if (!this.hasPendingChanges()) {
            this.setManualPendingCount(1);
          }
          this.isReconnecting = false;
          this.state = this.isOnline ? 'error' : 'offline';
          this.notify();
          return false;
        }

        // Step 2: Replay queued syllabus mutations strictly sequentially after task outbox completes
        const syllabusFlushed = await storageService.flushPendingSyllabusMutations();
        if (!syllabusFlushed) {
          if (!this.hasPendingChanges()) {
            this.setManualPendingCount(1);
          }
          this.isReconnecting = false;
          this.state = this.isOnline ? 'error' : 'offline';
          this.notify();
          return false;
        }

        // Step 3: Replay queued focus session mutations (POST / PATCH / DELETE)
        if (typeof storageService.flushPendingFocusMutations === 'function') {
          const focusFlushed = await storageService.flushPendingFocusMutations();
          if (!focusFlushed) {
            if (!this.hasPendingChanges()) {
              this.setManualPendingCount(1);
            }
            this.isReconnecting = false;
            this.state = this.isOnline ? 'error' : 'offline';
            this.notify();
            return false;
          }
        }

        // Step 4: Replay queued daily notes mutations (date-scoped, never overwriting other dates)
        if (typeof storageService.flushPendingNoteMutations === 'function') {
          const notesFlushed = await storageService.flushPendingNoteMutations();
          if (!notesFlushed) {
            if (!this.hasPendingChanges()) {
              this.setManualPendingCount(1);
            }
            this.isReconnecting = false;
            this.state = this.isOnline ? 'error' : 'offline';
            this.notify();
            return false;
          }
        }

        // Step 5: Push snapshot state to /api/sync after all outbox queues are cleanly drained
        const pushed = await storageService.flushSyncToServer();
        if (!pushed) {
          if (!this.hasPendingChanges()) {
            this.setManualPendingCount(1);
          }
          this.isReconnecting = false;
          this.state = this.isOnline ? 'error' : 'offline';
          this.notify();
          return false;
        }

        // Step 6: Only pull authoritative data from server after all local pushes succeeded
        // so unsaved offline edits are never overwritten by stale server state.
        const loaded = await storageService.loadFromServer({ timeoutMs: 15000, force: true });
        if (!loaded) {
          this.isReconnecting = false;
          this.state = this.isOnline ? 'error' : 'offline';
          this.notify();
          return false;
        }

        // Refresh authoritative syllabus state after pending syllabus edits have flushed cleanly
        await storageService.syncSyllabusFromServer({ force: true, timeoutMs: 15000 }).catch(() => {});

        // Step 7: Never announce "All Changes Synced" if new local mutations were enqueued mid-sync
        if (this.getDurablePendingCount() > 0) {
          this.isReconnecting = false;
          this.state = this.isOnline ? 'pending' : 'offline';
          this.notify();
          return false;
        }

        const finishedAt = typeof performance !== 'undefined' ? performance.now() : Date.now();
        this.lastDurationMs = Math.max(0, Math.round(finishedAt - startedAt));
        this.setManualPendingCount(0);
        this.lastErrorMessage = null;
        this.lastStatusCode = null;
        this.isAuthError = false;
        this.isReconnecting = false;
        this.recordSyncTimestamp();
        this.state = 'synced';
        this.notify();

        // Dispatch custom window event so UI views refresh smoothly
        if (typeof window !== 'undefined') {
          window.dispatchEvent(
            new CustomEvent('tracker:offline_sync_completed', {
              detail: { timestamp: new Date().toISOString() },
            })
          );
        }

        // Revert from "synced" toast to standard "online" status after 3.5s
        this.scheduleSyncedToOnlineRevert();
        return true;
      } catch (err: any) {
        console.warn('[OfflineSync] Sync failed with error:', err?.message || err);
        if (!this.hasPendingChanges()) {
          this.setManualPendingCount(1);
        }
        this.lastErrorMessage = err?.message || this.lastErrorMessage;
        this.isReconnecting = false;
        this.state = this.isOnline ? 'error' : 'offline';
        this.notify();
        return false;
      } finally {
        this.activeSyncPromise = null;
      }
    };

    this.activeSyncPromise = runSync();
    return this.activeSyncPromise;
  }

  public getStatus(): SyncStatusInfo {
    const queueBreakdown = this.getQueueBreakdown();
    const pendingCount = Math.max(queueBreakdown.total, this.getManualPendingCount());
    return {
      state: this.state,
      isOnline: this.isOnline,
      hasPendingChanges: pendingCount > 0,
      pendingCount,
      queueBreakdown,
      lastDurationMs: this.lastDurationMs,
      lastSyncedAt: this.getLastSyncedAt(),
      statusCode: this.lastStatusCode,
      isAuthError: this.isAuthError,
      isReconnecting: this.isReconnecting,
      errorMessage: this.lastErrorMessage,
    };
  }

  public subscribe(listener: (status: SyncStatusInfo) => void): () => void {
    this.listeners.add(listener);
    listener(this.getStatus());
    return () => {
      this.listeners.delete(listener);
    };
  }

  private notify(): void {
    const status = this.getStatus();
    this.listeners.forEach((cb) => {
      try {
        cb(status);
      } catch (e) {
        console.error('[OfflineSync] Listener callback error:', e);
      }
    });
  }
}

export const offlineSyncService = new OfflineSyncService();
