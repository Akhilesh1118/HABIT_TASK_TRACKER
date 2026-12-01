/**
 * Browser CacheStorage cleanup for legacy/private API caches.
 * Private authenticated endpoints (such as /api/sync) must never be served from
 * Service Worker CacheStorage across logouts or shared-browser user switches.
 */

export const LEGACY_PRIVATE_API_CACHE_NAMES = ['api-sync-cache'] as const;

export function isPrivateApiCacheName(cacheName: string): boolean {
  if (!cacheName || typeof cacheName !== 'string') return false;
  const lower = cacheName.toLowerCase();
  return (
    LEGACY_PRIVATE_API_CACHE_NAMES.includes(lower as (typeof LEGACY_PRIVATE_API_CACHE_NAMES)[number]) ||
    lower.includes('api-sync') ||
    lower.includes('private-api') ||
    lower.includes('user-sync')
  );
}

export interface CacheStorageLike {
  keys(): Promise<string[]>;
  delete(cacheName: string): Promise<boolean>;
}

/**
 * Deletes any legacy or private API CacheStorage entries safely.
 * Returns the list of cache names that were deleted.
 */
export async function clearPrivateApiCaches(
  cacheStorage?: CacheStorageLike | null
): Promise<string[]> {
  const storage =
    cacheStorage !== undefined
      ? cacheStorage
      : typeof globalThis !== 'undefined' && 'caches' in globalThis
      ? (globalThis.caches as CacheStorageLike)
      : null;

  if (!storage || typeof storage.keys !== 'function' || typeof storage.delete !== 'function') {
    return [];
  }

  try {
    const keys = await storage.keys();
    const targets = keys.filter((key) => isPrivateApiCacheName(key));
    if (targets.length === 0) return [];

    const deleted: string[] = [];
    await Promise.all(
      targets.map(async (key) => {
        try {
          const ok = await storage.delete(key);
          if (ok) deleted.push(key);
        } catch {
          // Ignore individual cache deletion failures
        }
      })
    );
    return deleted;
  } catch {
    return [];
  }
}
