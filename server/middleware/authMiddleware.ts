import type { Request, Response, NextFunction } from 'express';
import { timingSafeEqual } from 'node:crypto';
import { authService, type AuthSessionUser } from '../services/authService.ts';
import { dbService } from '../services/dbService.ts';

// Extend Express Request to include user
declare global {
  namespace Express {
    interface Request {
      user?: AuthSessionUser;
    }
  }
}

/**
 * Parses cookies from raw Header string if req.cookies is undefined (useful in serverless environments)
 */
export function getCookieFromRequest(req: Request, name: string): string | null {
  if (req.cookies && req.cookies[name]) {
    return req.cookies[name];
  }
  const cookieHeader = req.headers.cookie;
  if (!cookieHeader) return null;

  const escapedName = name.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
  const match = cookieHeader.match(new RegExp(`(?:^|;\\s*)${escapedName}=([^;]*)`));
  if (!match) return null;
  try {
    return decodeURIComponent(match[1]);
  } catch {
    return null;
  }
}

/**
 * Extracts raw Bearer and/or cookie JWT strings from a request (used for logout/revocation).
 */
export function extractRawAuthTokens(req: Request): string[] {
  const tokens: string[] = [];
  const rawAuthHeader =
    req.headers?.authorization ||
    (req.headers as any)?.Authorization ||
    (req.headers as any)?.['authorization'];
  if (typeof rawAuthHeader === 'string' && rawAuthHeader.startsWith('Bearer ')) {
    const bearer = rawAuthHeader.slice(7).trim();
    if (bearer) tokens.push(bearer);
  }
  const cookieToken = getCookieFromRequest(req, 'auth_token') || (req.cookies?.auth_token as string);
  if (cookieToken && !tokens.includes(cookieToken)) {
    tokens.push(cookieToken);
  }
  return tokens;
}

/**
 * Extracts and verifies auth token from request (Authorization header or cookies).
 * Evaluates both header and cookie without one blocking the other.
 */
export function verifyRequestAuth(req: Request): AuthSessionUser | null {
  // 1. Try bearer token in Authorization header
  const rawAuthHeader = req.headers?.authorization || (req.headers as any)?.Authorization || (req.headers as any)?.['authorization'];
  const bearerToken =
    typeof rawAuthHeader === 'string' && rawAuthHeader.startsWith('Bearer ')
      ? rawAuthHeader.slice(7).trim()
      : null;

  if (bearerToken) {
    const userFromBearer = authService.verifyToken(bearerToken);
    if (userFromBearer) {
      return userFromBearer;
    }
  }

  // 2. Try cookie token
  const cookieToken = getCookieFromRequest(req, 'auth_token') || (req.cookies?.auth_token as string);
  if (cookieToken) {
    const userFromCookie = authService.verifyToken(cookieToken);
    if (userFromCookie) {
      return userFromCookie;
    }
  }

  return null;
}

/**
 * Verifies auth token signature AND validates distributed revocation, tokenVersion,
 * deactivation, and deletion. Distinguishes fail-closed DB unavailability from invalid tokens.
 */
export async function verifyRequestAuthWithStatus(
  req: Request,
  options: { bypassCache?: boolean } = {}
): Promise<{ user: AuthSessionUser | null; unavailable?: boolean }> {
  const user = verifyRequestAuth(req);
  if (!user) return { user: null };
  const state = await authService.verifySessionStateWithStatus(user, options);
  if (state.unavailable) {
    return { user: null, unavailable: true };
  }
  if (!state.active) {
    return { user: null };
  }
  // Authoritative database role always supersedes any stale role claim in the JWT
  if (state.role) {
    user.role = state.role;
  }
  if (state.authProvider) {
    user.authProvider = state.authProvider;
  }
  return { user };
}

/**
 * Verifies auth token signature AND validates distributed revocation, tokenVersion,
 * deactivation, and deletion against authoritative user state (strictly fail-closed).
 */
export async function verifyRequestAuthAsync(req: Request): Promise<AuthSessionUser | null> {
  const result = await verifyRequestAuthWithStatus(req);
  return result.user;
}

/**
 * Evaluates whether the verified session user holds the administrator role.
 * Never grants administrator privileges based on hardcoded personal emails or email prefixes.
 */
export function isAdminUser(user: AuthSessionUser | null | undefined): boolean {
  if (!user) return false;

  // In local non-Mongo mode where dbService holds the user record, honor live role changes immediately
  try {
    const dbUser = dbService.findUserById(user.userId);
    if (dbUser && (dbUser.role === 'admin' || dbUser.role === 'user')) {
      user.role = dbUser.role;
      return dbUser.role === 'admin';
    }
  } catch {
    // Non-blocking
  }

  return user.role === 'admin';
}

const VERIFIED_ADMIN_SYMBOL = Symbol('verifiedAdminRequest');

/**
 * @deprecated Synchronous check only — does NOT verify distributed revocation or current tokenVersion.
 * Use `authorizeAdminRequestAsync` or `requireAdmin` middleware for all endpoints.
 */
export function authorizeAdminRequest(req: Request, res: Response): boolean {
  const user = verifyRequestAuth(req);
  if (!user) {
    res.status(401).json({ status: 'error', error: 'Unauthorized.' });
    return false;
  }
  if (!isAdminUser(user)) {
    res.status(403).json({ status: 'error', error: 'Administrator access required.' });
    return false;
  }
  return true;
}

/**
 * Asynchronous admin authorization for standalone/serverless endpoints (e.g., `/api/diagnostics/*`).
 * Verifies JWT signature, distributed `revoked_tokens`, current `tokenVersion`, deactivation/deletion,
 * and admin role via `verifyRequestAuthWithStatus()`.
 * - Returns 503 without clearing cookies when the distributed security store is unavailable.
 * - Returns 401 (and clears stale `auth_token` cookie if present) for invalid/revoked sessions.
 * - Returns 403 for authenticated non-admin users.
 */
export async function authorizeAdminRequestAsync(req: Request, res: Response): Promise<boolean> {
  if (typeof (res as any).setHeader === 'function') {
    res.setHeader('Cache-Control', 'no-store');
  }

  // If `requireAdmin` middleware already completed distributed verification on this exact request
  // (e.g., local Express server.ts), avoid a redundant database round-trip.
  if ((req as any)[VERIFIED_ADMIN_SYMBOL] === true && req.user) {
    return true;
  }

  // Always bypass short-lived session cache for admin authorization so role demotions,
  // suspensions, and password resets take effect immediately across serverless instances.
  const { user, unavailable } = await verifyRequestAuthWithStatus(req, { bypassCache: true });
  if (unavailable) {
    res.status(503).json({
      status: 'error',
      error: 'Authentication security service is temporarily unavailable. Please try again shortly.',
    });
    return false;
  }

  if (!user) {
    if (getCookieFromRequest(req, 'auth_token') && typeof (res as any).clearCookie === 'function') {
      res.clearCookie('auth_token', getClearAuthCookieOptions(req));
    }
    res.status(401).json({ status: 'error', error: 'Unauthorized.' });
    return false;
  }

  if (!isAdminUser(user)) {
    res.status(403).json({ status: 'error', error: 'Administrator access required.' });
    return false;
  }

  req.user = user;
  (req as any)[VERIFIED_ADMIN_SYMBOL] = true;
  return true;
}

/**
 * Resolves the SameSite policy for auth cookies.
 * Defaults to 'lax' for strong first-party CSRF protection (Vercel & local dev).
 * Set AUTH_COOKIE_SAMESITE=none only when explicitly embedding inside a cross-site HTTPS iframe.
 */
function resolveAuthCookieSameSite(isSecure: boolean): 'lax' | 'strict' | 'none' {
  const configured = (process.env.AUTH_COOKIE_SAMESITE || '').trim().toLowerCase();
  if (configured === 'strict') return 'strict';
  if (configured === 'none' && isSecure) return 'none';
  return 'lax';
}

function getTrustedPreviewHosts(): Set<string> {
  const hosts = new Set<string>();
  const addHost = (raw: string) => {
    const host = raw.trim().toLowerCase().replace(/:\d+$/, '');
    if (!host) return;
    hosts.add(host);
    if (/^ais-dev-/i.test(host)) {
      hosts.add(host.replace(/^ais-dev-/i, 'ais-pre-'));
    } else if (/^ais-pre-/i.test(host)) {
      hosts.add(host.replace(/^ais-pre-/i, 'ais-dev-'));
    }
  };
  if (process.env.NG_ALLOWED_HOSTS) {
    for (const entry of process.env.NG_ALLOWED_HOSTS.split(',')) {
      addHost(entry);
    }
  }
  if (process.env.APP_URL) {
    try {
      addHost(new URL(process.env.APP_URL).hostname);
    } catch {
      // Ignore invalid APP_URL
    }
  }
  return hosts;
}

function isHttpsEmbeddedPreviewRequest(req?: Request): boolean {
  if (!req) return false;
  const isProduction = process.env.NODE_ENV === 'production' || Boolean(process.env.VERCEL);
  if (isProduction || !process.env.CSP_HEADER_VALUE) return false;
  const forwardedProto = String(req.headers?.['x-forwarded-proto'] || '')
    .split(',')[0]
    .trim()
    .toLowerCase();
  if (!(req.secure || forwardedProto === 'https')) return false;

  const trustedHosts = getTrustedPreviewHosts();
  if (trustedHosts.size === 0) return false;

  const rawHost = String(req.headers?.['x-forwarded-host'] || req.headers?.host || '')
    .split(',')[0]
    .trim()
    .toLowerCase()
    .replace(/:\d+$/, '');
  if (!rawHost) return false;
  return trustedHosts.has(rawHost);
}

/**
 * Cookie options helper for consistent, secure HTTP-only cookies
 */
export function getAuthCookieOptions(rememberMe = true, req?: Request) {
  if (isHttpsEmbeddedPreviewRequest(req)) {
    return {
      httpOnly: true,
      secure: true,
      sameSite: 'none' as const,
      partitioned: true,
      maxAge: rememberMe ? 7 * 24 * 60 * 60 * 1000 : 24 * 60 * 60 * 1000, // 7 days or 24 hours
      path: '/',
    };
  }
  const isSecure = process.env.NODE_ENV === 'production' || Boolean(process.env.VERCEL);
  const sameSite = resolveAuthCookieSameSite(isSecure);
  return {
    httpOnly: true,
    secure: isSecure,
    sameSite,
    maxAge: rememberMe ? 7 * 24 * 60 * 60 * 1000 : 24 * 60 * 60 * 1000, // 7 days or 24 hours
    path: '/',
  };
}

/**
 * Matching cookie options for reliably clearing auth_token across all browsers
 */
export function getClearAuthCookieOptions(req?: Request) {
  if (isHttpsEmbeddedPreviewRequest(req)) {
    return {
      path: '/',
      httpOnly: true,
      secure: true,
      sameSite: 'none' as const,
      partitioned: true,
    };
  }
  const isSecure = process.env.NODE_ENV === 'production' || Boolean(process.env.VERCEL);
  const sameSite = resolveAuthCookieSameSite(isSecure);
  return {
    path: '/',
    httpOnly: true,
    secure: isSecure,
    sameSite,
  };
}

/**
 * Middleware: Enforces that the request is made by the authenticated personal user.
 * Supports HTTP-only cookie 'auth_token' or 'Authorization: Bearer <token>' header.
 */
export async function requireAuth(req: Request, res: Response, next: NextFunction) {
  if (typeof (res as any).setHeader === 'function') {
    res.setHeader('Cache-Control', 'no-store, no-cache, must-revalidate, private');
    res.setHeader('Pragma', 'no-cache');
  }
  const { user, unavailable } = await verifyRequestAuthWithStatus(req);

  if (unavailable) {
    return res.status(503).json({
      success: false,
      error: 'Authentication security service is temporarily unavailable. Please try again shortly.',
    });
  }

  if (!user) {
    if (getCookieFromRequest(req, 'auth_token')) {
      res.clearCookie('auth_token', getClearAuthCookieOptions(req));
    }
    return res.status(401).json({
      success: false,
      error: 'Unauthorized: Personal authentication required. Please log in.',
    });
  }

  req.user = user;
  next();
}

export async function requireAdmin(req: Request, res: Response, next: NextFunction) {
  if (typeof (res as any).setHeader === 'function') {
    res.setHeader('Cache-Control', 'no-store');
  }
  const { user, unavailable } = await verifyRequestAuthWithStatus(req, { bypassCache: true });
  if (unavailable) {
    return res.status(503).json({
      success: false,
      error: 'Authentication security service is temporarily unavailable. Please try again shortly.',
    });
  }
  if (!user) {
    if (getCookieFromRequest(req, 'auth_token')) {
      res.clearCookie('auth_token', getClearAuthCookieOptions(req));
    }
    return res.status(401).json({ success: false, error: 'Unauthorized.' });
  }
  if (!isAdminUser(user)) {
    return res.status(403).json({ success: false, error: 'Administrator access required.' });
  }
  req.user = user;
  (req as any)[VERIFIED_ADMIN_SYMBOL] = true;
  next();
}

/**
 * Middleware for cron endpoints: Allows authenticated user OR valid CRON_SECRET
 */
export async function requireAuthOrCronSecret(req: Request, res: Response, next: NextFunction) {
  const configuredSecret = (process.env.CRON_SECRET || '').trim();
  const authHeader = req.headers.authorization;
  const querySecret = typeof req.query.secret === 'string' ? req.query.secret.trim() : '';

  // 1. Check CRON_SECRET if configured (constant-time comparison)
  if (configuredSecret) {
    const safeEqual = (candidate: string): boolean => {
      if (!candidate) return false;
      const a = Buffer.from(candidate, 'utf8');
      const b = Buffer.from(configuredSecret, 'utf8');
      return a.length === b.length && timingSafeEqual(a, b);
    };
    const bearerToken = authHeader && authHeader.startsWith('Bearer ') ? authHeader.slice(7).trim() : '';
    const bearerMatch = safeEqual(bearerToken);
    const queryMatch = safeEqual(querySecret);
    if (bearerMatch || queryMatch) {
      return next();
    }
  }

  // 2. Otherwise check personal account authentication (including distributed revocation)
  const { user, unavailable } = await verifyRequestAuthWithStatus(req);
  if (unavailable) {
    return res.status(503).json({
      success: false,
      error: 'Authentication security service is temporarily unavailable. Please try again shortly.',
    });
  }
  if (user) {
    req.user = user;
    return next();
  }

  return res.status(401).json({
    success: false,
    error: 'Unauthorized: Valid CRON_SECRET or authenticated session required.',
  });
}
