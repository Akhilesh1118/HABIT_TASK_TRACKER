/**
 * Client-side authentication and session token manager.
 * Ensures session resilience across page reloads, iframe environments, and network conditions.
 */

const TOKEN_STORAGE_KEY = 'habits_app_jwt_token';
const SESSION_ACTIVE_KEY = 'auth_session_active';

export function getAuthToken(): string | null {
  if (typeof window === 'undefined') return null;
  try {
    return localStorage.getItem(TOKEN_STORAGE_KEY) || sessionStorage.getItem(TOKEN_STORAGE_KEY) || null;
  } catch {
    return null;
  }
}

export function setAuthToken(token: string): void {
  if (typeof window === 'undefined') return;
  try {
    localStorage.setItem(TOKEN_STORAGE_KEY, token);
    sessionStorage.setItem(TOKEN_STORAGE_KEY, token);
    sessionStorage.setItem(SESSION_ACTIVE_KEY, 'true');
  } catch {
    // Non-blocking storage error
  }
}

export function clearAuthToken(): void {
  if (typeof window === 'undefined') return;
  try {
    localStorage.removeItem(TOKEN_STORAGE_KEY);
    sessionStorage.removeItem(TOKEN_STORAGE_KEY);
    sessionStorage.removeItem(SESSION_ACTIVE_KEY);
  } catch {
    // Non-blocking storage error
  }
}

let isVerifyingSession = false;

/**
 * Standard authenticated fetch helper that attaches credentials and Bearer token automatically.
 * Includes resilience against transient errors to prevent session drop / reload loops.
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
        try {
          const freshToken = getAuthToken();
          const checkRes = await fetch('/api/auth/me', {
            credentials: 'include',
            headers: freshToken ? { Authorization: `Bearer ${freshToken}` } : {},
          });
          const checkData = await checkRes.json().catch(() => null);
          if (!checkRes.ok || !checkData?.authenticated) {
            clearAuthToken();
            window.dispatchEvent(new CustomEvent('auth:session_expired'));
          }
        } catch {
          // Network fluctuation: preserve session
        } finally {
          isVerifyingSession = false;
        }
      }, 500);
    }
  }

  return response;
}
