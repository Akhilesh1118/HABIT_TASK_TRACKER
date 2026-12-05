/**
 * Deduplicated Google Identity Services (GIS) loader and single-initialization manager.
 *
 * Guarantees:
 * - Loads https://accounts.google.com/gsi/client on demand and at most once (deduplicated Promise).
 * - Calls google.accounts.id.initialize() at most once per client_id across React StrictMode
 *   double-mounts, Login/Register tab switches, and component remounts.
 * - Uses a reference-checked callback handoff so cleanup from an unmounting effect (e.g.,
 *   StrictMode's first unmount) never breaks the currently active mounted callback.
 * - Avoids initializing GIS on embedded iframes or unauthorized local/ephemeral preview origins
 *   so preview environments never emit 403 / GSI_LOGGER origin errors.
 */

export const GOOGLE_GSI_SCRIPT_ID = 'google-identity-service';
export const GOOGLE_GSI_SCRIPT_SRC = 'https://accounts.google.com/gsi/client';

export interface GoogleOriginCheckEnv {
  isEmbeddedIframe?: boolean;
  hostname?: string;
  origin?: string;
  allowPreviewOrigins?: boolean;
  allowedOriginsCsv?: string;
}

type GoogleCredentialCallback = (credential: string) => void;

let scriptLoadPromise: Promise<boolean> | null = null;
let initializedClientId: string | null = null;
let activeCredentialCallback: GoogleCredentialCallback | null = null;

function parseAllowedOriginEntries(csv?: string): Set<string> {
  const entries = new Set<string>();
  if (!csv || typeof csv !== 'string') return entries;
  for (const raw of csv.split(',')) {
    const trimmed = raw.trim().toLowerCase();
    if (!trimmed) continue;
    entries.add(trimmed);
    try {
      const parsed = new URL(trimmed);
      entries.add(parsed.origin.toLowerCase());
      entries.add(parsed.hostname.toLowerCase());
      entries.add(parsed.host.toLowerCase());
    } catch {
      // Bare hostname or host:port entry already added above
    }
  }
  return entries;
}

/**
 * Determines whether Google Identity Services should be initialized on the current origin.
 * Returns false inside embedded iframes or on ephemeral preview/local origins unless
 * explicitly allowlisted via VITE_GOOGLE_ALLOWED_ORIGINS or VITE_GOOGLE_ALLOW_PREVIEW_ORIGINS.
 */
export function isGoogleSignInOriginSupported(overrides?: GoogleOriginCheckEnv): boolean {
  const isBrowser = typeof window !== 'undefined';
  if (!isBrowser && !overrides) return false;

  let isEmbeddedIframe = overrides?.isEmbeddedIframe;
  if (isEmbeddedIframe === undefined) {
    try {
      isEmbeddedIframe = window.self !== window.top;
    } catch {
      isEmbeddedIframe = true;
    }
  }
  // Google Identity Services does not support cross-origin embedded iframes
  if (isEmbeddedIframe) return false;

  const env = (import.meta as any)?.env || {};
  const allowPreview =
    overrides?.allowPreviewOrigins ??
    String(env.VITE_GOOGLE_ALLOW_PREVIEW_ORIGINS || '').toLowerCase() === 'true';
  if (allowPreview) return true;

  const hostname = (overrides?.hostname ?? (isBrowser ? window.location?.hostname : '') ?? '')
    .trim()
    .toLowerCase();
  const origin = (overrides?.origin ?? (isBrowser ? window.location?.origin : '') ?? '')
    .trim()
    .toLowerCase();
  const host = isBrowser && !overrides?.hostname ? (window.location?.host || '').trim().toLowerCase() : hostname;

  const allowlist = parseAllowedOriginEntries(
    overrides?.allowedOriginsCsv ?? env.VITE_GOOGLE_ALLOWED_ORIGINS
  );
  if (
    allowlist.size > 0 &&
    ((origin && allowlist.has(origin)) ||
      (host && allowlist.has(host)) ||
      (hostname && allowlist.has(hostname)))
  ) {
    return true;
  }

  if (
    !hostname ||
    hostname === 'localhost' ||
    hostname === '127.0.0.1' ||
    hostname === '0.0.0.0' ||
    hostname === '::1' ||
    /^ais-(?:dev|pre)-.+\.run\.app$/i.test(hostname)
  ) {
    return false;
  }

  return true;
}

/**
 * Loads the Google Identity Services script once and deduplicates concurrent callers.
 */
export function loadGoogleIdentityScript(): Promise<boolean> {
  if (typeof window === 'undefined' || typeof document === 'undefined') {
    return Promise.resolve(false);
  }
  if ((window as any).google?.accounts?.id) {
    return Promise.resolve(true);
  }
  if (scriptLoadPromise) {
    return scriptLoadPromise;
  }

  scriptLoadPromise = new Promise<boolean>((resolve) => {
    const existing = document.getElementById(GOOGLE_GSI_SCRIPT_ID) as HTMLScriptElement | null;
    if (existing) {
      if ((window as any).google?.accounts?.id) {
        resolve(true);
        return;
      }
      const onLoad = () => {
        existing.removeEventListener('load', onLoad);
        existing.removeEventListener('error', onError);
        const ok = Boolean((window as any).google?.accounts?.id);
        if (!ok) scriptLoadPromise = null;
        resolve(ok);
      };
      const onError = () => {
        existing.removeEventListener('load', onLoad);
        existing.removeEventListener('error', onError);
        scriptLoadPromise = null;
        resolve(false);
      };
      existing.addEventListener('load', onLoad);
      existing.addEventListener('error', onError);
      return;
    }

    const script = document.createElement('script');
    script.id = GOOGLE_GSI_SCRIPT_ID;
    script.src = GOOGLE_GSI_SCRIPT_SRC;
    script.async = true;
    script.defer = true;
    script.onload = () => {
      const ok = Boolean((window as any).google?.accounts?.id);
      if (!ok) scriptLoadPromise = null;
      resolve(ok);
    };
    script.onerror = () => {
      scriptLoadPromise = null;
      resolve(false);
    };
    document.head.appendChild(script);
  });

  return scriptLoadPromise;
}

/**
 * Registers the active credential handler using reference-safe cleanup so React StrictMode's
 * first unmount cleanup cannot clear the callback registered by the subsequent mount.
 */
export function registerGoogleCredentialHandler(handler: GoogleCredentialCallback): () => void {
  activeCredentialCallback = handler;
  return () => {
    if (activeCredentialCallback === handler) {
      activeCredentialCallback = null;
    }
  };
}

/**
 * Initializes Google Identity Services at most once per clientId and renders the sign-in button
 * into the given container element.
 */
export function renderGoogleSignInButton(
  clientId: string,
  container: HTMLElement,
  options: Record<string, unknown> = {}
): boolean {
  const googleIdentity = typeof window !== 'undefined' ? (window as any).google?.accounts?.id : null;
  if (!googleIdentity || !clientId || !container) {
    return false;
  }

  if (initializedClientId !== clientId) {
    googleIdentity.initialize({
      client_id: clientId,
      callback: (response: { credential?: string }) => {
        if (response?.credential && activeCredentialCallback) {
          activeCredentialCallback(response.credential);
        }
      },
    });
    initializedClientId = clientId;
  }

  container.innerHTML = '';
  googleIdentity.renderButton(container, {
    theme: 'outline',
    size: 'large',
    shape: 'rectangular',
    text: 'continue_with',
    width: 320,
    ...options,
  });
  return true;
}

/**
 * Resets internal module state (used exclusively in automated tests).
 */
export function resetGoogleIdentityStateForTests(): void {
  scriptLoadPromise = null;
  initializedClientId = null;
  activeCredentialCallback = null;
}
