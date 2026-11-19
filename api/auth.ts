import type { Request, Response } from 'express';
import { authService } from '../server/services/authService.ts';
import { getAuthCookieOptions, getCookieFromRequest, verifyRequestAuth } from '../server/middleware/authMiddleware.ts';

/**
 * Serializes a cookie name/value pair with standard options into a Set-Cookie header string
 */
function serializeCookie(name: string, val: string, options: any = {}): string {
  const enc = encodeURIComponent;
  let str = `${name}=${enc(val)}`;

  if (options.maxAge != null) {
    const maxAge = Math.floor(options.maxAge / 1000); // convert ms to seconds
    str += `; Max-Age=${maxAge}`;
    const expires = new Date(Date.now() + options.maxAge);
    str += `; Expires=${expires.toUTCString()}`;
  } else if (options.expires) {
    str += `; Expires=${options.expires.toUTCString()}`;
  }

  str += `; Path=${options.path || '/'}`;

  if (options.httpOnly) {
    str += '; HttpOnly';
  }

  if (options.secure) {
    str += '; Secure';
  }

  if (options.sameSite) {
    const sameSite = String(options.sameSite).toLowerCase();
    if (sameSite === 'lax') {
      str += '; SameSite=Lax';
    } else if (sameSite === 'strict') {
      str += '; SameSite=Strict';
    } else if (sameSite === 'none') {
      str += '; SameSite=None';
    }
  }

  return str;
}

/**
 * Universal cookie setter compatible with Express (res.cookie) and Vercel Serverless (res.setHeader)
 */
function setCookieOnResponse(res: any, name: string, value: string, options: any = {}) {
  if (typeof res.cookie === 'function') {
    res.cookie(name, value, options);
    return;
  }
  const serialized = serializeCookie(name, value, options);
  const existing = res.getHeader?.('Set-Cookie') || res.getHeaders?.()['set-cookie'];
  if (!existing) {
    res.setHeader('Set-Cookie', serialized);
  } else if (Array.isArray(existing)) {
    res.setHeader('Set-Cookie', [...existing, serialized]);
  } else {
    res.setHeader('Set-Cookie', [existing, serialized]);
  }
}

/**
 * Universal cookie clearer compatible with Express (res.clearCookie) and Vercel Serverless (res.setHeader)
 */
function clearCookieOnResponse(res: any, name: string, options: any = {}) {
  if (typeof res.clearCookie === 'function') {
    res.clearCookie(name, options);
    return;
  }
  const isProduction = process.env.NODE_ENV === 'production';
  const clearSerialized = `${name}=; Path=${options.path || '/'}; Expires=Thu, 01 Jan 1970 00:00:00 GMT; Max-Age=0; HttpOnly${isProduction || options.secure ? '; Secure' : ''}${options.sameSite ? `; SameSite=${options.sameSite}` : '; SameSite=Lax'}`;
  const existing = res.getHeader?.('Set-Cookie') || res.getHeaders?.()['set-cookie'];
  if (!existing) {
    res.setHeader('Set-Cookie', clearSerialized);
  } else if (Array.isArray(existing)) {
    res.setHeader('Set-Cookie', [...existing, clearSerialized]);
  } else {
    res.setHeader('Set-Cookie', [existing, clearSerialized]);
  }
}

async function parseRequestBody(req: Request): Promise<any> {
  if (req.body) {
    if (typeof req.body === 'object' && !Buffer.isBuffer(req.body)) {
      return req.body;
    }
    if (typeof req.body === 'string') {
      try {
        return JSON.parse(req.body);
      } catch {
        return {};
      }
    }
    if (Buffer.isBuffer(req.body)) {
      try {
        return JSON.parse(req.body.toString('utf8'));
      } catch {
        return {};
      }
    }
  }

  // Fallback for unparsed readable streams
  return new Promise((resolve) => {
    let data = '';
    req.on?.('data', (chunk: any) => {
      data += chunk;
    });
    req.on?.('end', () => {
      if (!data) return resolve({});
      try {
        resolve(JSON.parse(data));
      } catch {
        resolve({});
      }
    });
    req.on?.('error', () => resolve({}));
    // If stream has already ended or not an EventEmitter
    if (!req.on) {
      resolve({});
    }
  });
}

export default async function handler(req: Request, res: Response) {
  try {
    const rawUrl = req.url || '';
    const urlPath = rawUrl.split('?')[0];
    const pathParts = urlPath.split('/').filter(Boolean);
    const lastPart = pathParts.pop() || '';

    let action = (req.query?.action as string) || (lastPart !== 'auth' ? lastPart : '');
    if (!action) {
      if (rawUrl.includes('change-password')) action = 'change-password';
      else if (rawUrl.includes('login')) action = 'login';
      else if (rawUrl.includes('register')) action = 'register';
      else if (rawUrl.includes('logout')) action = 'logout';
      else if (rawUrl.includes('me')) action = 'me';
    }

    const body = await parseRequestBody(req);

    if (action === 'register' && req.method === 'POST') {
      const { email, password, name = 'User' } = body;
      const clientIp = (req.headers['x-forwarded-for'] as string)?.split(',')[0].trim() || req.ip || 'unknown_ip';

      const result = await authService.register(email, password, name, clientIp);

      if (!result.success || !result.token) {
        return res.status(400).json({
          success: false,
          error: result.error || 'Registration failed',
          lockoutRemainingSeconds: result.lockoutRemainingSeconds,
        });
      }

      const cookieOptions = getAuthCookieOptions(true);
      setCookieOnResponse(res, 'auth_token', result.token, cookieOptions);

      return res.status(201).json({
        success: true,
        user: result.user,
        token: result.token,
      });
    }

    if (action === 'login' && req.method === 'POST') {
      const { email, password, rememberMe = true } = body;
      const clientIp = (req.headers['x-forwarded-for'] as string)?.split(',')[0].trim() || req.ip || 'unknown_ip';

      const result = await authService.login(email, password, clientIp);

      if (!result.success || !result.token) {
        return res.status(401).json({
          success: false,
          error: result.error || 'Authentication failed',
          lockoutRemainingSeconds: result.lockoutRemainingSeconds,
        });
      }

      const cookieOptions = getAuthCookieOptions(Boolean(rememberMe));
      setCookieOnResponse(res, 'auth_token', result.token, cookieOptions);

      return res.status(200).json({
        success: true,
        user: result.user,
        token: result.token,
      });
    }

    if (action === 'google' && req.method === 'POST') {
      const result = await authService.loginWithGoogle(body.credential);
      if (!result.success || !result.token) {
        return res.status(401).json({ success: false, error: result.error || 'Google sign-in failed.' });
      }
      setCookieOnResponse(res, 'auth_token', result.token, getAuthCookieOptions(true));
      return res.status(200).json({ success: true, user: result.user, token: result.token });
    }

    if (action === 'logout' && req.method === 'POST') {
      const isProduction = process.env.NODE_ENV === 'production';
      clearCookieOnResponse(res, 'auth_token', {
        path: '/',
        httpOnly: true,
        secure: isProduction,
        sameSite: isProduction ? 'none' : 'lax',
      });
      return res.status(200).json({ success: true, message: 'Logged out successfully' });
    }

    if (action === 'change-password' && req.method === 'POST') {
      const user = verifyRequestAuth(req);
      if (!user) {
        return res.status(401).json({
          success: false,
          error: 'Unauthorized: Personal authentication required. Please log in.',
        });
      }

      const { currentPassword, newPassword, confirmPassword } = body;
      if (
        typeof currentPassword !== 'string' ||
        !currentPassword ||
        typeof newPassword !== 'string' ||
        !newPassword
      ) {
        return res.status(400).json({
          success: false,
          error: 'Current password and new password are required.',
        });
      }

      const result = await authService.changePassword(
        user.userId,
        currentPassword,
        newPassword,
        user.email,
        typeof confirmPassword === 'string' ? confirmPassword : undefined
      );
      if (!result.success) {
        return res.status(400).json(result);
      }

      if (result.token) {
        setCookieOnResponse(res, 'auth_token', result.token, getAuthCookieOptions(true));
      }

      return res.status(200).json({
        success: true,
        message: 'Password updated successfully.',
        token: result.token,
        user: result.user,
      });
    }

    if (action === 'me' && req.method === 'GET') {
      const token =
        getCookieFromRequest(req, 'auth_token') ||
        (req.cookies?.auth_token as string) ||
        (req.headers.authorization?.startsWith('Bearer ')
          ? req.headers.authorization.slice(7).trim()
          : null);

      if (!token) {
        return res.status(200).json({ authenticated: false, user: null });
      }

      const user = authService.verifyToken(token);
      if (!user) {
        return res.status(200).json({ authenticated: false, user: null });
      }

      return res.status(200).json({
        authenticated: true,
        user: {
          email: user.email,
          userId: user.userId,
          name: user.name,
          role: user.role,
        },
      });
    }

    return res.status(404).json({ error: 'Endpoint not found' });
  } catch (err: any) {
    console.error('[Auth API Server Error]', err);
    return res.status(500).json({
      success: false,
      error: 'Internal server error',
    });
  }
}
