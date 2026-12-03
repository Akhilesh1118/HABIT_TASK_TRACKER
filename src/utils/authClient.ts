/**
 * Client-side authentication and session manager.
 *
 * Security model (Phase 3):
 * - Primary browser session persistence uses the server-issued HttpOnly auth_token cookie
 *   sent automatically via credentials: 'include' across page refreshes.
 * - JWTs are NEVER written to localStorage or sessionStorage (eliminating XSS Web Storage theft).
 * - An optional in-memory token cache supports backward-compatible Bearer requests within the
 *   active JS runtime and automatically scrubs any legacy Web Storage tokens left from older builds.
 * - All requests attach X-Requested-With: XMLHttpRequest as defense-in-depth alongside server-side
 *   SameSite + Origin/Fetch-Metadata CSRF protection.
 */

const LEGACY_TOKEN_STORAGE_KEY = 'habits_app_jwt_token';
const SESSION_ACTIVE_KEY = 'auth_session_active';

let inMemoryAuthToken: string | null = null;

function scrubLegacyWebStorageTokens(): string | null {
  if (typeof window === 'undefined') return null;
  let migrated: string | null = null;
  try {
    if (typeof localStorage !== 'undefined') {
      const legacyLocal = localStorage.getItem(LEGACY_TOKEN_STORAGE_KEY);
      if (legacyLocal) {
        migrated = legacyLocal;
        localStorage.removeItem(LEGACY_TOKEN_STORAGE_KEY);
      }
    }
  } catch {
    // Non-blocking storage error
  }
  try {
    if (typeof sessionStorage !== 'undefined') {
      const legacySession = sessionStorage.getItem(LEGACY_TOKEN_STORAGE_KEY);
      if (legacySession) {
        if (!migrated) migrated = legacySession;
        sessionStorage.removeItem(LEGACY_TOKEN_STORAGE_KEY);
      }
    }
  } catch {
    // Non-blocking storage error
  }
  return migrated;
}

export function getAuthToken(): string | null {
  if (inMemoryAuthToken) {
    return inMemoryAuthToken;
  }
  // One-time migration: lift any legacy Web Storage token into memory and scrub it from storage
  const legacy = scrubLegacyWebStorageTokens();
  if (legacy) {
    inMemoryAuthToken = legacy;
    return inMemoryAuthToken;
  }
  return null;
}

export function setAuthToken(token: string): void {
  inMemoryAuthToken = token && typeof token === 'string' ? token : null;
  // Never store JWTs in localStorage/sessionStorage; scrub any legacy keys immediately
  scrubLegacyWebStorageTokens();
  markSessionActive();
}

export function markSessionActive(): void {
  if (typeof window === 'undefined') return;
  try {
    if (typeof sessionStorage !== 'undefined') {
      sessionStorage.setItem(SESSION_ACTIVE_KEY, 'true');
    }
    if (typeof localStorage !== 'undefined') {
      localStorage.setItem(SESSION_ACTIVE_KEY, 'true');
    }
  } catch {
    // Non-blocking storage error
  }
}

export function hasActiveSessionMarker(): boolean {
  if (inMemoryAuthToken) return true;
  if (typeof window === 'undefined') return false;
  try {
    return (
      (typeof sessionStorage !== 'undefined' && sessionStorage.getItem(SESSION_ACTIVE_KEY) === 'true') ||
      (typeof localStorage !== 'undefined' && localStorage.getItem(SESSION_ACTIVE_KEY) === 'true')
    );
  } catch {
    return false;
  }
}

export function clearAuthToken(): void {
  inMemoryAuthToken = null;
  if (typeof window === 'undefined') return;
  try {
    if (typeof localStorage !== 'undefined') {
      localStorage.removeItem(LEGACY_TOKEN_STORAGE_KEY);
      localStorage.removeItem(SESSION_ACTIVE_KEY);
    }
  } catch {
    // Non-blocking storage error
  }
  try {
    if (typeof sessionStorage !== 'undefined') {
      sessionStorage.removeItem(LEGACY_TOKEN_STORAGE_KEY);
      sessionStorage.removeItem(SESSION_ACTIVE_KEY);
    }
  } catch {
    // Non-blocking storage error
  }
}

let isVerifyingSession = false;

/**
 * Standard authenticated fetch helper that relies on HttpOnly session cookies
 * (credentials: 'include'), attaches any in-memory Bearer token for backward compatibility,
 * and adds X-Requested-With for CSRF defense-in-depth.
 */
export async function authenticatedFetch(
  input: RequestInfo | URL,
  init: RequestInit = {}
): Promise<Response> {
  const token = getAuthToken();
  const headers = new Headers(init.headers || {});

  if (token && !headers.has('Authorization')) {
    headers.set('Authorization', `Bearer ${token}`);
  }
  if (!headers.has('X-Requested-With')) {
    headers.set('X-Requested-With', 'XMLHttpRequest');
  }

  const response = await fetch(input, {
    ...init,
    credentials: init.credentials || 'include',
    headers,
  });

  const urlStr = typeof input === 'string' ? input : (input as any)?.url || '';
  const isAuthEndpoint =
    urlStr.includes('/api/auth/login') ||
    urlStr.includes('/api/auth/register') ||
    urlStr.includes('/api/auth/google');

  if (response.status === 401 && !isAuthEndpoint && typeof window !== 'undefined') {
    if (!isVerifyingSession) {
      isVerifyingSession = true;
      // Confirm with /api/auth/me before tearing down user session
      setTimeout(async () => {
        const controller = typeof AbortController !== 'undefined' ? new AbortController() : null;
        const timeoutId = controller ? setTimeout(() => controller.abort(), 6000) : null;
        try {
          const freshToken = getAuthToken();
          const checkHeaders: Record<string, string> = { 'X-Requested-With': 'XMLHttpRequest' };
          if (freshToken) {
            checkHeaders.Authorization = `Bearer ${freshToken}`;
          }
          const checkRes = await fetch('/api/auth/me', {
            credentials: 'include',
            headers: checkHeaders,
            ...(controller ? { signal: controller.signal } : {}),
          });
          // Never tear down a valid session or wipe cached data on transient server/DB outages (503/5xx/429)
          if (checkRes.status === 503 || checkRes.status >= 500 || checkRes.status === 429) {
            return;
          }
          const checkData = await checkRes.json().catch(() => null);
          if (checkRes.status === 401 || (checkRes.ok && checkData && checkData.authenticated === false)) {
            clearAuthToken();
            window.dispatchEvent(new CustomEvent('auth:session_expired'));
          }
        } catch {
          // Network fluctuation or timeout: preserve session
        } finally {
          if (timeoutId) clearTimeout(timeoutId);
          isVerifyingSession = false;
        }
      }, 500);
    }
  }

  return response;
}
