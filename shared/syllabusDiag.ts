/**
 * Production-safe diagnostic logging gate and payload sanitizer for Syllabus modules.
 *
 * Behavior:
 * - Development environments: enabled by default.
 * - Production environments: disabled by default.
 * - Optional override: enabled when `debug_syllabus=1` (URL query param, localStorage key,
 *   or server `DEBUG_SYLLABUS=1` env var / `?debug_syllabus=1` query param).
 * - Sensitive data protection: strips/redacts JWT tokens, passwords, emails, cookies,
 *   authorization headers, and secrets before any diagnostic output.
 */

export interface SyllabusDebugOptions {
  /** Explicitly indicates Vite/browser dev mode (e.g. import.meta.env.DEV) */
  isDev?: boolean;
  /** Explicitly indicates Vite/browser production mode (e.g. import.meta.env.PROD) */
  isProd?: boolean;
  /** Optional server request query value (e.g. req.query.debug_syllabus) */
  queryDebug?: unknown;
  /** Optional search string override for testing (e.g. "?debug_syllabus=1") */
  search?: string;
  /** Optional localStorage override for testing */
  storageFlag?: string | null;
  /** Optional process.env override for testing */
  env?: Record<string, string | undefined>;
}

const SENSITIVE_KEY_PATTERN =
  /token|password|passwd|secret|email|cookie|authorization|authheader|jwt|credential|apikey|api_key|sessionid|session_id/i;

const JWT_VALUE_PATTERN = /\beyJ[A-Za-z0-9_-]{8,}\.[A-Za-z0-9_-]{8,}\.[A-Za-z0-9_-]{8,}\b/g;
const EMAIL_VALUE_PATTERN = /\b[A-Za-z0-9._%+-]+@[A-Za-z0-9.-]+\.[A-Za-z]{2,}\b/g;

function isTruthyDebugFlag(value: unknown): boolean {
  if (value === true || value === 1) return true;
  if (typeof value === 'string') {
    const normalized = value.trim().toLowerCase();
    return normalized === '1' || normalized === 'true';
  }
  return false;
}

function readBrowserDebugFlag(options?: SyllabusDebugOptions): boolean {
  if (options?.search !== undefined) {
    try {
      const params = new URLSearchParams(options.search);
      if (isTruthyDebugFlag(params.get('debug_syllabus'))) return true;
    } catch {
      // Ignore malformed search string
    }
  } else if (typeof window !== 'undefined' && window.location?.search) {
    try {
      const params = new URLSearchParams(window.location.search);
      if (isTruthyDebugFlag(params.get('debug_syllabus'))) return true;
    } catch {
      // Ignore URL parsing issues
    }
  }

  if (options?.storageFlag !== undefined) {
    if (isTruthyDebugFlag(options.storageFlag)) return true;
  } else if (typeof window !== 'undefined' && typeof localStorage !== 'undefined') {
    try {
      if (isTruthyDebugFlag(localStorage.getItem('debug_syllabus'))) return true;
    } catch {
      // Ignore storage access restrictions (private mode, sandboxed iframe, etc.)
    }
  }

  return false;
}

/**
 * Determines whether syllabus diagnostic / performance logs should be emitted.
 */
export function isSyllabusDebugEnabled(options?: SyllabusDebugOptions): boolean {
  // 1. Explicit runtime debug opt-in always takes precedence (safe in production when needed)
  if (isTruthyDebugFlag(options?.queryDebug)) {
    return true;
  }

  if (readBrowserDebugFlag(options)) {
    return true;
  }

  const runtimeEnv =
    options?.env ??
    (typeof process !== 'undefined' && process.env ? process.env : undefined);

  if (runtimeEnv && isTruthyDebugFlag(runtimeEnv.DEBUG_SYLLABUS)) {
    return true;
  }

  // 2. Explicit build-mode flags (preferred for browser bundles where Vite defines import.meta.env)
  if (typeof options?.isProd === 'boolean') {
    return !options.isProd;
  }
  if (typeof options?.isDev === 'boolean') {
    return options.isDev;
  }

  // 3. Fallback to Vite import.meta.env if present
  try {
    const metaEnv = (import.meta as unknown as { env?: { DEV?: boolean; PROD?: boolean } })?.env;
    if (metaEnv && typeof metaEnv.PROD === 'boolean') {
      return !metaEnv.PROD;
    }
    if (metaEnv && typeof metaEnv.DEV === 'boolean') {
      return metaEnv.DEV;
    }
  } catch {
    // Not in an ESM import.meta.env runtime
  }

  // 4. Server / Node.js fallback: enabled in non-production, disabled when NODE_ENV === 'production'
  if (runtimeEnv && typeof runtimeEnv.NODE_ENV === 'string') {
    return runtimeEnv.NODE_ENV.toLowerCase() !== 'production';
  }

  // Default to enabled only in non-production local environments
  return true;
}

function sanitizeStringValue(value: string): string {
  return value
    .replace(JWT_VALUE_PATTERN, '[REDACTED_TOKEN]')
    .replace(EMAIL_VALUE_PATTERN, '[REDACTED_EMAIL]');
}

/**
 * Recursively removes/redacts sensitive keys and credential-like values from diagnostic payloads.
 */
export function sanitizeDiagPayload<T>(payload: T, depth = 0): T {
  if (payload === null || payload === undefined) return payload;
  if (depth > 6) return '[MAX_DEPTH]' as unknown as T;

  if (typeof payload === 'string') {
    return sanitizeStringValue(payload) as unknown as T;
  }

  if (typeof payload !== 'object') {
    return payload;
  }

  if (Array.isArray(payload)) {
    return payload.map((item) => sanitizeDiagPayload(item, depth + 1)) as unknown as T;
  }

  const cleaned: Record<string, unknown> = {};
  for (const [key, val] of Object.entries(payload as Record<string, unknown>)) {
    if (SENSITIVE_KEY_PATTERN.test(key)) {
      cleaned[key] = '[REDACTED]';
      continue;
    }
    cleaned[key] = sanitizeDiagPayload(val, depth + 1);
  }
  return cleaned as T;
}

/**
 * Emits a gated, sanitized diagnostic info log.
 */
export function emitSyllabusDiagLog(
  tag: string,
  payload: Record<string, unknown>,
  options?: SyllabusDebugOptions
): boolean {
  if (!isSyllabusDebugEnabled(options)) {
    return false;
  }
  try {
    console.info(tag, sanitizeDiagPayload(payload));
    return true;
  } catch {
    return false;
  }
}
