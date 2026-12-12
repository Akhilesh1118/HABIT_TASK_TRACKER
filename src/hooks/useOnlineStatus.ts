import { useEffect, useState } from 'react';
import { offlineSyncService, SyncStatusInfo } from '../services/offlineSyncService';

export function useOnlineStatus(): SyncStatusInfo & {
  triggerSync: () => Promise<boolean>;
} {
  const [status, setStatus] = useState<SyncStatusInfo>(() => offlineSyncService.getStatus());

  useEffect(() => {
    const unsubscribe = offlineSyncService.subscribe((newStatus) => {
      setStatus(newStatus);
    });
    return unsubscribe;
  }, []);

  return {
    ...status,
    triggerSync: () => offlineSyncService.triggerSync(),
  };
}
