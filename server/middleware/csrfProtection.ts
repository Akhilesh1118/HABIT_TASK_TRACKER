import type { Request, Response, NextFunction } from 'express';
import { getCookieFromRequest } from './authMiddleware.ts';

const SAFE_METHODS = new Set(['GET', 'HEAD', 'OPTIONS']);
const FORM_CONTENT_TYPES = [
  'application/x-www-form-urlencoded',
  'multipart/form-data',
  'text/plain',
];

function extractOrigin(urlLike: string): string | null {
  try {
    const parsed = new URL(urlLike);
    if (parsed.protocol !== 'http:' && parsed.protocol !== 'https:') return null;
    return parsed.origin.toLowerCase();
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

function getRequestProtocol(req: Request): 'http' | 'https' {
  const forwardedProto = req.headers['x-forwarded-proto'];
  const rawProto = Array.isArray(forwardedProto) ? forwardedProto[0] : forwardedProto;
  if (typeof rawProto === 'string' && rawProto.trim()) {
    const first = rawProto.split(',')[0].trim().toLowerCase();
    if (first === 'https' || first === 'http') return first;
  }
  const reqProto = (req.protocol || '').toLowerCase();
  if (reqProto === 'https' || reqProto === 'http') return reqProto;
  if (process.env.VERCEL || process.env.NODE_ENV === 'production') return 'https';
  return 'http';
}

function getRequestOrigin(req: Request): string | null {
  const host = getRequestHost(req);
  if (!host) return null;
  return extractOrigin(`${getRequestProtocol(req)}://${host}`);
}

function getAllowedOrigins(): Set<string> {
  const configured = (process.env.ALLOWED_ORIGINS || '')
    .split(',')
    .map((s) => s.trim())
    .filter(Boolean);

  const origins = new Set<string>();
  for (const item of configured) {
    const origin = extractOrigin(item);
    if (origin) origins.add(origin);
  }
  const appUrlOrigin = process.env.APP_URL ? extractOrigin(process.env.APP_URL.trim()) : null;
  if (appUrlOrigin) {
    origins.add(appUrlOrigin);
  }
  const proxyHosts = (process.env.NG_ALLOWED_HOSTS || '')
    .split(',')
    .map((s) => s.trim().toLowerCase())
    .filter((s) => /^[a-z0-9.-]+(?::\d+)?$/i.test(s));
  for (const host of proxyHosts) {
    const httpsOrigin = extractOrigin(`https://${host}`);
    if (httpsOrigin) origins.add(httpsOrigin);
    if (host.startsWith('ais-dev-')) {
      const preOrigin = extractOrigin(`https://${host.replace(/^ais-dev-/, 'ais-pre-')}`);
      if (preOrigin) origins.add(preOrigin);
    }
  }
  return origins;
}

function isOriginAllowed(
  candidateOrigin: string | null,
  requestOrigin: string | null,
  requestHost: string | null,
  allowedOrigins: Set<string>
): boolean {
  if (!candidateOrigin) return false;
  if (requestOrigin && candidateOrigin === requestOrigin) return true;
  if (allowedOrigins.has(candidateOrigin)) return true;
  // Local dev convenience: allow matching hostname+port across http when x-forwarded-proto is absent
  if (!process.env.VERCEL && process.env.NODE_ENV !== 'production' && requestHost) {
    const httpLocal = extractOrigin(`http://${requestHost}`);
    if (httpLocal && candidateOrigin === httpLocal) return true;
  }
  return false;
}

/**
 * Validates that state-changing API requests originate from the same origin (protocol + host + port)
 * or an explicitly configured allowlist, and blocks cross-site CSRF submissions against
 * cookie-authenticated routes.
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
  const requestOrigin = getRequestOrigin(req);
  const allowedOrigins = getAllowedOrigins();

  // 2. Validate full Origin header (protocol + host + port) when present
  const rawOrigin = req.headers.origin;
  if (typeof rawOrigin === 'string' && rawOrigin.trim().length > 0) {
    const trimmedOrigin = rawOrigin.trim();
    if (trimmedOrigin.toLowerCase() === 'null') {
      return { ok: false, error: 'CSRF protection: null origin rejected.' };
    }
    const originValue = extractOrigin(trimmedOrigin);
    if (!originValue) {
      return { ok: false, error: 'CSRF protection: malformed Origin header.' };
    }
    if (!isOriginAllowed(originValue, requestOrigin, requestHost, allowedOrigins)) {
      return { ok: false, error: 'CSRF protection: cross-origin request rejected.' };
    }
  } else {
    // 3. Fallback to full Referer origin check when Origin is omitted
    const rawReferer = req.headers.referer;
    if (typeof rawReferer === 'string' && rawReferer.trim().length > 0) {
      const refererOrigin = extractOrigin(rawReferer.trim());
      if (!isOriginAllowed(refererOrigin, requestOrigin, requestHost, allowedOrigins)) {
        return { ok: false, error: 'CSRF protection: cross-origin referer rejected.' };
      }
    }
  }

  // 4. For cookie-authenticated requests without an explicit Authorization: Bearer header,
  // reject HTML <form> simple content types and require a custom X-Requested-With header.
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
    if (!hasCustomHeader) {
      return {
        ok: false,
        error: 'CSRF protection: missing required X-Requested-With header.',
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
