import React, { useState, useEffect, useCallback } from 'react';
import { Bell, AlertTriangle, CheckCircle2, Info, X } from 'lucide-react';
import { AdminAnnouncement } from '../types';

interface AnnouncementBannerProps {
  onOpenAdminPortal?: () => void;
  isAdmin?: boolean;
}

const ANNOUNCEMENTS_CACHE_TTL_MS = 60_000;
let cachedAnnouncements: AdminAnnouncement[] | null = null;
let cachedAnnouncementsAt = 0;
let inflightAnnouncementsPromise: Promise<AdminAnnouncement[]> | null = null;

async function fetchActiveAnnouncementsCached(): Promise<AdminAnnouncement[]> {
  const now = Date.now();
  if (cachedAnnouncements !== null && now - cachedAnnouncementsAt < ANNOUNCEMENTS_CACHE_TTL_MS) {
    return cachedAnnouncements;
  }

  if (inflightAnnouncementsPromise) {
    return inflightAnnouncementsPromise;
  }

  inflightAnnouncementsPromise = (async () => {
    try {
      const res = await fetch('/api/announcements/active');
      if (!res.ok) return cachedAnnouncements || [];
      const data = await res.json();
      if (data.success && Array.isArray(data.announcements)) {
        cachedAnnouncements = data.announcements;
        cachedAnnouncementsAt = Date.now();
        return cachedAnnouncements;
      }
      return cachedAnnouncements || [];
    } catch {
      return cachedAnnouncements || [];
    } finally {
      inflightAnnouncementsPromise = null;
    }
  })();

  return inflightAnnouncementsPromise;
}

export const AnnouncementBanner: React.FC<AnnouncementBannerProps> = React.memo(({
  onOpenAdminPortal,
  isAdmin = false,
}) => {
  const [announcements, setAnnouncements] = useState<AdminAnnouncement[]>(
    () => (cachedAnnouncements && Date.now() - cachedAnnouncementsAt < ANNOUNCEMENTS_CACHE_TTL_MS ? cachedAnnouncements : [])
  );
  const [dismissedIds, setDismissedIds] = useState<string[]>(() => {
    try {
      const stored = sessionStorage.getItem('dismissed_announcements');
      return stored ? JSON.parse(stored) : [];
    } catch {
      return [];
    }
  });

  useEffect(() => {
    let isMounted = true;
    fetchActiveAnnouncementsCached().then((items) => {
      if (isMounted) {
        setAnnouncements(items);
      }
    });
    return () => {
      isMounted = false;
    };
  }, []);

  const handleDismiss = useCallback((id: string) => {
    setDismissedIds((prev) => {
      if (prev.includes(id)) return prev;
      const updated = [...prev, id];
      try {
        sessionStorage.setItem('dismissed_announcements', JSON.stringify(updated));
      } catch {
        // Ignore storage quota errors
      }
      return updated;
    });
  }, []);

  const visibleAnnouncements = announcements.filter((a) => !dismissedIds.includes(a.id));

  if (visibleAnnouncements.length === 0) return null;

  return (
    <div className="w-full space-y-2 mb-4" role="region" aria-label="System Announcements">
      {visibleAnnouncements.map((ann) => {
        const isAlert = ann.type === 'alert';
        const isWarning = ann.type === 'warning';
        const isSuccess = ann.type === 'success';

        const bgClass = isAlert
          ? 'bg-rose-500/10 border-rose-500/30 text-rose-900 dark:text-rose-200'
          : isWarning
          ? 'bg-amber-500/10 border-amber-500/30 text-amber-900 dark:text-amber-200'
          : isSuccess
          ? 'bg-emerald-500/10 border-emerald-500/30 text-emerald-900 dark:text-emerald-200'
          : 'bg-blue-500/10 border-blue-500/30 text-blue-900 dark:text-blue-200';

        const icon = isAlert ? (
          <AlertTriangle className="w-4 h-4 text-rose-500 shrink-0" aria-hidden="true" />
        ) : isWarning ? (
          <Bell className="w-4 h-4 text-amber-500 shrink-0" aria-hidden="true" />
        ) : isSuccess ? (
          <CheckCircle2 className="w-4 h-4 text-emerald-500 shrink-0" aria-hidden="true" />
        ) : (
          <Info className="w-4 h-4 text-blue-500 shrink-0" aria-hidden="true" />
        );

        return (
          <div
            key={ann.id}
            className={`flex items-center justify-between gap-3 px-4 py-2.5 rounded-xl border text-xs shadow-2xs transition-colors ${bgClass}`}
          >
            <div className="flex items-center space-x-2.5 min-w-0">
              {icon}
              <div className="min-w-0">
                <span className="font-semibold mr-2">{ann.title}:</span>
                <span className="text-stone-700 dark:text-stone-300">{ann.message}</span>
              </div>
            </div>

            <div className="flex items-center space-x-2 shrink-0">
              {isAdmin && onOpenAdminPortal && (
                <button
                  type="button"
                  onClick={onOpenAdminPortal}
                  className="px-2.5 py-1 rounded-md text-xs font-semibold bg-stone-900/10 dark:bg-stone-100/10 hover:bg-stone-900/20 text-current transition-colors cursor-pointer"
                >
                  Manage
                </button>
              )}
              <button
                type="button"
                onClick={() => handleDismiss(ann.id)}
                className="text-stone-500 hover:text-stone-700 dark:text-stone-400 dark:hover:text-stone-200 p-1.5 rounded-md cursor-pointer transition-colors"
                title="Dismiss announcement"
                aria-label={`Dismiss announcement: ${ann.title}`}
              >
                <X className="w-3.5 h-3.5" />
              </button>
            </div>
          </div>
        );
      })}
    </div>
  );
});

AnnouncementBanner.displayName = 'AnnouncementBanner';
