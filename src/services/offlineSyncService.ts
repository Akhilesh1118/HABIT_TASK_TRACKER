/**
 * Offline Sync Service
 * Manages client connectivity detection, offline state persistence,
 * and automatic two-way data synchronization upon internet reconnection.
 */

import { storageService } from './storageService';

export type SyncState = 'online' | 'offline' | 'syncing' | 'synced' | 'error';

export interface SyncStatusInfo {
  state: SyncState;
  isOnline: boolean;
  hasPendingChanges: boolean;
  lastSyncedAt: string | null;
  pendingCount: number;
  message?: string;
}

const PENDING_CHANGES_KEY = 'tracker_offline_pending_changes';
const LAST_SYNC_KEY = 'tracker_last_successful_sync';

class OfflineSyncService {
  private isOnline: boolean = typeof navigator !== 'undefined' ? navigator.onLine : true;
  private state: SyncState = typeof navigator !== 'undefined' && navigator.onLine ? 'online' : 'offline';
  private listeners: Set<(status: SyncStatusInfo) => void> = new Set();
  private syncTimer: any = null;
  private initialized: boolean = false;

  constructor() {
    this.init();
  }

  public init(): void {
    if (this.initialized || typeof window === 'undefined') return;
    this.initialized = true;

    this.isOnline = navigator.onLine;
    this.state = this.isOnline ? 'online' : 'offline';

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

    // Preserve pending state when a save to /api/sync fails (e.g., MongoDB 503)
    window.addEventListener('tracker:sync_failed', () => {
      this.markPendingChanges();
      this.state = this.isOnline ? 'error' : 'offline';
      this.notify();
    });

    // Clear pending state once background retry or direct sync succeeds
    window.addEventListener('tracker:sync_succeeded', () => {
      this.clearPendingChanges();
      this.recordSyncTimestamp();
      this.state = 'synced';
      this.notify();
      if (this.syncTimer) clearTimeout(this.syncTimer);
      this.syncTimer = setTimeout(() => {
        if (this.isOnline && this.state === 'synced') {
          this.state = 'online';
          this.notify();
        }
      }, 3500);
    });

    // Reset pending state on logout / shared-browser user switch
    window.addEventListener('habits:user_changed', (event: Event) => {
      const detail = (event as CustomEvent)?.detail;
      if (!detail?.userId) {
        this.clearPendingChanges();
      }
    });

    // Check if there are un-synced changes from a previous offline session
    if (this.hasPendingChanges() && this.isOnline) {
      setTimeout(() => this.triggerSync(), 1200);
    }
  }

  private handleOnlineEvent = (): void => {
    console.info('[OfflineSync] Device returned online. Initiating automatic synchronization...');
    this.isOnline = true;
    this.state = 'syncing';
    this.notify();

    // Trigger full background sync with server
    this.triggerSync();
  };

  private handleOfflineEvent = (): void => {
    console.warn('[OfflineSync] Device lost internet connection. Operating in offline cache mode.');
    this.isOnline = false;
    this.state = 'offline';
    this.notify();
  };

  private handleServiceWorkerMessage = (event: MessageEvent): void => {
    if (!event.data) return;

    if (event.data.type === 'WORKBOX_SYNC_COMPLETED') {
      console.info(`[OfflineSync] Workbox Background Sync replayed ${event.data.count} queued request(s).`);
      this.clearPendingChanges();
      this.state = 'synced';
      this.recordSyncTimestamp();
      this.notify();
      setTimeout(() => {
        if (this.isOnline && this.state === 'synced') {
          this.state = 'online';
          this.notify();
        }
      }, 3500);
    } else if (event.data.type === 'WORKBOX_MUTATION_QUEUED_OFFLINE') {
      this.markPendingChanges();
    }
  };

  private inMemoryPendingCount: number = 0;

  public markPendingChanges(): void {
    this.inMemoryPendingCount++;
    if (typeof localStorage !== 'undefined') {
      try {
        const current = parseInt(localStorage.getItem(PENDING_CHANGES_KEY) || '0', 10);
        localStorage.setItem(PENDING_CHANGES_KEY, String(current + 1));
      } catch {
        // ignore
      }
    }
    this.notify();
  }

  public clearPendingChanges(): void {
    this.inMemoryPendingCount = 0;
    if (typeof localStorage !== 'undefined') {
      try {
        localStorage.removeItem(PENDING_CHANGES_KEY);
      } catch {
        // ignore
      }
    }
    this.notify();
  }

  public hasPendingChanges(): boolean {
    if (this.inMemoryPendingCount > 0) return true;
    if (typeof localStorage === 'undefined') return false;
    try {
      const val = localStorage.getItem(PENDING_CHANGES_KEY);
      return Boolean(val && parseInt(val, 10) > 0);
    } catch {
      return false;
    }
  }

  public getPendingCount(): number {
    if (typeof localStorage !== 'undefined') {
      try {
        const val = localStorage.getItem(PENDING_CHANGES_KEY);
        if (val) return parseInt(val, 10);
      } catch {
        // fallback
      }
    }
    return this.inMemoryPendingCount;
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
   * Triggers two-way synchronization:
   * 1. Pushes local offline state to `/api/sync`
   * 2. Pulls authoritative latest data from MongoDB via `storageService.loadFromServer()`
   * 3. Signals Service Worker to flush any queued Workbox background sync items
   */
  public async triggerSync(): Promise<boolean> {
    if (!this.isOnline) {
      this.state = 'offline';
      this.notify();
      return false;
    }

    this.state = 'syncing';
    this.notify();

    try {
      // Notify Service Worker to flush Workbox background sync queue
      if (typeof navigator !== 'undefined' && 'serviceWorker' in navigator && navigator.serviceWorker.controller) {
        navigator.serviceWorker.controller.postMessage({ type: 'TRIGGER_OFFLINE_SYNC' });
      }

      // Step 1: Push current local state & queued syllabus mutations to server and verify durable persistence
      const [pushed, syllabusFlushed] = await Promise.all([
        storageService.flushSyncToServer(),
        storageService.flushPendingSyllabusMutations(),
      ]);
      if (!pushed || !syllabusFlushed) {
        if (!this.hasPendingChanges()) {
          this.markPendingChanges();
        }
        this.state = this.isOnline ? 'error' : 'offline';
        this.notify();
        return false;
      }

      // Step 2: Only pull authoritative data from server after local pushes succeeded
      // so unsaved offline edits are never overwritten by stale server state.
      const loaded = await storageService.loadFromServer({ timeoutMs: 15000, force: true });
      if (!loaded) {
        this.state = this.isOnline ? 'error' : 'offline';
        this.notify();
        return false;
      }

      // Refresh authoritative syllabus state after pending syllabus edits have flushed cleanly
      await storageService.syncSyllabusFromServer({ force: true, timeoutMs: 15000 }).catch(() => {});

      this.clearPendingChanges();
      this.recordSyncTimestamp();
      this.state = 'synced';
      this.notify();

      // Dispatch custom window event so UI views refresh smoothly
      if (typeof window !== 'undefined') {
        window.dispatchEvent(new CustomEvent('tracker:offline_sync_completed', {
          detail: { timestamp: new Date().toISOString() }
        }));
      }

      // Revert from "synced" toast to standard "online" status after 3.5s
      if (this.syncTimer) clearTimeout(this.syncTimer);
      this.syncTimer = setTimeout(() => {
        if (this.state === 'synced') {
          this.state = 'online';
          this.notify();
        }
      }, 3500);

      return true;
    } catch (err: any) {
      console.warn('[OfflineSync] Sync failed with error:', err?.message || err);
      if (!this.hasPendingChanges()) {
        this.markPendingChanges();
      }
      this.state = this.isOnline ? 'error' : 'offline';
      this.notify();
      return false;
    }
  }

  public getStatus(): SyncStatusInfo {
    return {
      state: this.state,
      isOnline: this.isOnline,
      hasPendingChanges: this.hasPendingChanges(),
      pendingCount: this.getPendingCount(),
      lastSyncedAt: this.getLastSyncedAt(),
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
