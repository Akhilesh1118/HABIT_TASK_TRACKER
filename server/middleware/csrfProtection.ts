import type { Request, Response, NextFunction } from 'express';
import { getCookieFromRequest } from './authMiddleware.ts';

const SAFE_METHODS = new Set(['GET', 'HEAD', 'OPTIONS']);
const FORM_CONTENT_TYPES = [
  'application/x-www-form-urlencoded',
  'multipart/form-data',
  'text/plain',
];

function extractHost(urlLike: string): string | null {
  try {
    const parsed = new URL(urlLike);
    return parsed.host.toLowerCase();
  } catch {
    return null;
  }
}

function getRequestHost(req: Request): string | null {
  const forwardedHost = req.headers['x-forwarded-host'];
  const rawHost = Array.isArray(forwardedHost)
    ? forwardedHost[0]
    : forwardedHost || req.headers.host;

  if (!rawHost || typeof rawHost !== 'string') return null;
  return rawHost.split(',')[0].trim().toLowerCase();
}

function getAllowedOriginHosts(): Set<string> {
  const configured = (process.env.ALLOWED_ORIGINS || '')
    .split(',')
    .map((s) => s.trim())
    .filter(Boolean);

  const hosts = new Set<string>();
  for (const item of configured) {
    const host = extractHost(item);
    if (host) hosts.add(host);
  }
  const appUrlHost = process.env.APP_URL ? extractHost(process.env.APP_URL.trim()) : null;
  if (appUrlHost) {
    hosts.add(appUrlHost);
  }
  const proxyHosts = (process.env.NG_ALLOWED_HOSTS || '')
    .split(',')
    .map((s) => s.trim().toLowerCase())
    .filter((s) => /^[a-z0-9.-]+(?::\d+)?$/i.test(s));
  for (const host of proxyHosts) {
    hosts.add(host);
    if (host.startsWith('ais-dev-')) {
      hosts.add(host.replace(/^ais-dev-/, 'ais-pre-'));
    }
  }
  return hosts;
}

/**
 * Validates that state-changing API requests originate from the same origin (or an explicitly
 * configured allowlist) and blocks cross-site CSRF submissions against cookie-authenticated routes.
 */
export function verifyCsrfRequest(req: Request): { ok: boolean; error?: string } {
  const method = (req.method || 'GET').toUpperCase();
  if (SAFE_METHODS.has(method)) {
    return { ok: true };
  }

  // 1. Block Fetch Metadata cross-site state-changing requests
  const secFetchSite = String(req.headers['sec-fetch-site'] || '').trim().toLowerCase();
  if (secFetchSite === 'cross-site') {
    return { ok: false, error: 'CSRF protection: cross-site request rejected.' };
  }

  const requestHost = getRequestHost(req);
  const allowedHosts = getAllowedOriginHosts();

  // 2. Validate Origin header when present (always sent by browsers on cross-site mutations)
  const rawOrigin = req.headers.origin;
  if (typeof rawOrigin === 'string' && rawOrigin.trim().length > 0) {
    const trimmedOrigin = rawOrigin.trim();
    if (trimmedOrigin.toLowerCase() === 'null') {
      return { ok: false, error: 'CSRF protection: null origin rejected.' };
    }
    const originHost = extractHost(trimmedOrigin);
    if (!originHost) {
      return { ok: false, error: 'CSRF protection: malformed Origin header.' };
    }
    const isSameHost = Boolean(requestHost && originHost === requestHost);
    const isExplicitlyAllowed = allowedHosts.has(originHost);
    if (!isSameHost && !isExplicitlyAllowed) {
      return { ok: false, error: 'CSRF protection: cross-origin request rejected.' };
    }
  } else {
    // 3. Fallback to Referer check when Origin is omitted
    const rawReferer = req.headers.referer;
    if (typeof rawReferer === 'string' && rawReferer.trim().length > 0) {
      const refererHost = extractHost(rawReferer.trim());
      const isSameHost = Boolean(requestHost && refererHost && refererHost === requestHost);
      const isExplicitlyAllowed = Boolean(refererHost && allowedHosts.has(refererHost));
      if (!isSameHost && !isExplicitlyAllowed) {
        return { ok: false, error: 'CSRF protection: cross-origin referer rejected.' };
      }
    }
  }

  // 4. For cookie-authenticated requests without an explicit Authorization: Bearer header,
  // reject HTML <form> simple content types unless accompanied by a custom X-Requested-With header.
  const hasBearer =
    typeof req.headers.authorization === 'string' &&
    req.headers.authorization.startsWith('Bearer ');
  const hasAuthCookie = Boolean(getCookieFromRequest(req, 'auth_token'));
  if (hasAuthCookie && !hasBearer) {
    const contentType = String(req.headers['content-type'] || '').toLowerCase();
    const isSimpleFormPost = FORM_CONTENT_TYPES.some((ct) => contentType.includes(ct));
    const hasCustomHeader = Boolean(req.headers['x-requested-with']);
    if (isSimpleFormPost && !hasCustomHeader) {
      return {
        ok: false,
        error: 'CSRF protection: form-encoded cross-site mutations are not permitted.',
      };
    }
  }

  return { ok: true };
}

export function csrfProtectionMiddleware(req: Request, res: Response, next: NextFunction): void {
  const check = verifyCsrfRequest(req);
  if (!check.ok) {
    res.status(403).json({
      success: false,
      error: check.error,
    });
    return;
  }
  next();
}
