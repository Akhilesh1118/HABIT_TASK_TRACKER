import type { Request, Response, NextFunction } from 'express';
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

  const match = cookieHeader.match(new RegExp(`(?:^|;\\s*)${name}=([^;]*)`));
  return match ? decodeURIComponent(match[1]) : null;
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

export function isAdminUser(user: AuthSessionUser | null | undefined): boolean {
  if (!user) return false;
  if (user.role === 'admin') return true;

  const email = (user.email || '').toLowerCase().trim();
  const knownAdminEmails = [
    'akhileshyadav11189125198@gmail.com',
    'aky9842@gmail.com',
    (process.env.INITIAL_ADMIN_EMAIL || '').toLowerCase().trim(),
  ].filter(Boolean);

  if (knownAdminEmails.includes(email) || email.startsWith('admin@')) {
    user.role = 'admin';
    return true;
  }

  // Check database persistence in case role was updated
  try {
    const dbUser = dbService.findUserById(user.userId) || dbService.findUserByEmail(user.email);
    if (dbUser && dbUser.role === 'admin') {
      user.role = 'admin';
      return true;
    }
  } catch {
    // Non-blocking
  }

  return false;
}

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
 * Cookie options helper for consistent, secure HTTP-only cookies
 */
export function getAuthCookieOptions(rememberMe = true) {
  const isProduction = process.env.NODE_ENV === 'production';
  return {
    httpOnly: true,
    secure: isProduction,
    sameSite: (isProduction ? 'none' : 'lax') as 'none' | 'lax',
    maxAge: rememberMe ? 30 * 24 * 60 * 60 * 1000 : 24 * 60 * 60 * 1000, // 30 days or 1 day
    path: '/',
  };
}

/**
 * Middleware: Enforces that the request is made by the authenticated personal user.
 * Supports HTTP-only cookie 'auth_token' or 'Authorization: Bearer <token>' header.
 */
export function requireAuth(req: Request, res: Response, next: NextFunction) {
  const user = verifyRequestAuth(req);

  if (!user) {
    if (getCookieFromRequest(req, 'auth_token')) {
      res.clearCookie('auth_token', { path: '/' });
    }
    return res.status(401).json({
      success: false,
      error: 'Unauthorized: Personal authentication required. Please log in.',
    });
  }

  req.user = user;
  next();
}

export function requireAdmin(req: Request, res: Response, next: NextFunction) {
  const user = verifyRequestAuth(req);
  if (!user) {
    return res.status(401).json({ success: false, error: 'Unauthorized.' });
  }
  if (!isAdminUser(user)) {
    return res.status(403).json({ success: false, error: 'Administrator access required.' });
  }
  req.user = user;
  next();
}

/**
 * Middleware for cron endpoints: Allows authenticated user OR valid CRON_SECRET
 */
export function requireAuthOrCronSecret(req: Request, res: Response, next: NextFunction) {
  const configuredSecret = (process.env.CRON_SECRET || '').trim();
  const authHeader = req.headers.authorization;
  const querySecret = typeof req.query.secret === 'string' ? req.query.secret.trim() : '';

  // 1. Check CRON_SECRET if configured
  if (configuredSecret) {
    const bearerMatch = authHeader && authHeader.startsWith('Bearer ') && authHeader.slice(7).trim() === configuredSecret;
    const queryMatch = querySecret === configuredSecret;
    if (bearerMatch || queryMatch) {
      return next();
    }
  }

  // 2. Otherwise check personal account authentication
  const user = verifyRequestAuth(req);
  if (user) {
    req.user = user;
    return next();
  }

  return res.status(401).json({
    success: false,
    error: 'Unauthorized: Valid CRON_SECRET or authenticated session required.',
  });
}
