import express, { type Request, type Response } from 'express';
import { authService } from '../services/authService.ts';
import { AuthSecurityUnavailableError } from '../services/authSecurityStore.ts';
import {
  DatabasePersistenceError,
  sendMongoPersistenceError,
} from '../utils/mongoPersistence.ts';
import {
  extractRawAuthTokens,
  getAuthCookieOptions,
  getClearAuthCookieOptions,
  getCookieFromRequest,
  requireAuth,
  verifyRequestAuthWithStatus,
} from '../middleware/authMiddleware.ts';

export const authRouter = express.Router();

// Enforce strict no-store caching on all auth responses (cookies, tokens, session state)
authRouter.use((_req, res, next) => {
  res.setHeader('Cache-Control', 'no-store, no-cache, must-revalidate, private');
  res.setHeader('Pragma', 'no-cache');
  next();
});

function getClientIp(req: Request): string {
  const forwarded = req.headers['x-forwarded-for'];
  if (typeof forwarded === 'string' && forwarded.trim()) {
    return forwarded.split(',')[0].trim();
  }
  return req.ip || 'unknown_ip';
}

// POST /api/auth/register - Register a new user
authRouter.post('/register', async (req: Request, res: Response) => {
  try {
    const { email, password, name = 'User' } = req.body || {};
    const clientIp = getClientIp(req);

    const result = await authService.register(email, password, name, clientIp);

    if (!result.success || !result.token) {
      const status =
        result.statusCode || (result.lockoutRemainingSeconds ? 429 : 400);
      return res.status(status).json({
        success: false,
        error: result.error || 'Registration failed',
        lockoutRemainingSeconds: result.lockoutRemainingSeconds,
      });
    }

    const cookieOptions = getAuthCookieOptions(true, req);
    res.cookie('auth_token', result.token, cookieOptions);

    return res.status(201).json({
      success: true,
      user: result.user,
      token: result.token,
    });
  } catch {
    return res.status(500).json({
      success: false,
      error: 'An internal error occurred during registration. Please try again.',
    });
  }
});

// POST /api/auth/login
authRouter.post('/login', async (req: Request, res: Response) => {
  try {
    const { email, password, rememberMe = true } = req.body || {};
    const clientIp = getClientIp(req);

    const result = await authService.login(email, password, clientIp, Boolean(rememberMe));

    if (!result.success || !result.token) {
      const status =
        result.statusCode || (result.lockoutRemainingSeconds ? 429 : 401);
      return res.status(status).json({
        success: false,
        error: result.error || 'Authentication failed',
        lockoutRemainingSeconds: result.lockoutRemainingSeconds,
      });
    }

    const cookieOptions = getAuthCookieOptions(Boolean(rememberMe), req);
    res.cookie('auth_token', result.token, cookieOptions);

    return res.json({
      success: true,
      user: result.user,
      token: result.token,
    });
  } catch {
    return res.status(500).json({
      success: false,
      error: 'An internal error occurred during login. Please try again.',
    });
  }
});

// POST /api/auth/google - verify a Google credential and issue this app's session
authRouter.post('/google', async (req: Request, res: Response) => {
  try {
    const clientIp = getClientIp(req);
    const result = await authService.loginWithGoogle(req.body?.credential, clientIp);
    if (!result.success || !result.token) {
      return res
        .status(result.statusCode || 401)
        .json({ success: false, error: result.error || 'Google sign-in failed.' });
    }
    res.cookie('auth_token', result.token, getAuthCookieOptions(true, req));
    return res.json({ success: true, user: result.user, token: result.token });
  } catch (err: any) {
    console.error('[Auth API] Google sign-in error:', err?.message);
    return res.status(500).json({
      success: false,
      error: 'Google sign-in could not be completed. Please try again.',
    });
  }
});

// POST /api/auth/logout - clears browser cookie AND persists distributed revocation
authRouter.post('/logout', async (req: Request, res: Response) => {
  // Always clear browser auth_token cookie immediately
  res.clearCookie('auth_token', getClearAuthCookieOptions(req));

  const tokens = extractRawAuthTokens(req);
  try {
    for (const rawToken of tokens) {
      await authService.revokeToken(rawToken);
    }
  } catch (err: any) {
    if (err instanceof AuthSecurityUnavailableError) {
      return res.status(503).json({
        success: false,
        error: err.message,
      });
    }
    return res.status(503).json({
      success: false,
      error: 'Authentication security service is temporarily unavailable. Please try again shortly.',
    });
  }

  return res.json({
    success: true,
    message: 'Logged out successfully',
  });
});

// GET /api/auth/me - validates JWT signature + distributed revocation + live DB state
authRouter.get('/me', async (req: Request, res: Response) => {
  const hasCookie = Boolean(getCookieFromRequest(req, 'auth_token'));
  const hasBearer = Boolean(
    typeof req.headers.authorization === 'string' &&
      req.headers.authorization.startsWith('Bearer ')
  );

  if (!hasCookie && !hasBearer) {
    return res.json({
      authenticated: false,
      user: null,
    });
  }

  const { user, unavailable } = await verifyRequestAuthWithStatus(req);
  if (unavailable) {
    // Do NOT clear potentially valid browser cookie on transient DB outage
    return res.status(503).json({
      success: false,
      authenticated: false,
      user: null,
      error: 'Authentication security service is temporarily unavailable. Please try again shortly.',
    });
  }

  if (!user) {
    if (hasCookie) {
      res.clearCookie('auth_token', getClearAuthCookieOptions(req));
    }
    return res.json({
      authenticated: false,
      user: null,
    });
  }

  return res.json({
    authenticated: true,
    user: {
      email: user.email,
      userId: user.userId,
      name: user.name,
      role: user.role,
      ...(user.authProvider ? { authProvider: user.authProvider } : {}),
    },
  });
});

// POST /api/auth/change-password - Account & Security -> Update Password
authRouter.post('/change-password', requireAuth, async (req: Request, res: Response) => {
  try {
    const userId = (req as any).user.userId;
    const userEmail = (req as any).user.email;
    const { currentPassword, newPassword, confirmPassword } = req.body || {};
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
      userId,
      currentPassword,
      newPassword,
      userEmail,
      typeof confirmPassword === 'string' ? confirmPassword : undefined
    );
    if (!result.success) {
      return res.status(result.statusCode || 400).json(result);
    }

    if (result.token) {
      res.cookie('auth_token', result.token, getAuthCookieOptions(true, req));
    }

    return res.json({
      success: true,
      message: 'Password updated successfully.',
      token: result.token,
      user: result.user,
    });
  } catch {
    return res.status(500).json({
      success: false,
      error: 'Failed to update password.',
    });
  }
});

// PUT /api/auth/profile - Update user profile display name
authRouter.put('/profile', requireAuth, async (req: Request, res: Response) => {
  try {
    const userId = (req as any).user.userId;
    const { name } = req.body || {};
    if (!name || typeof name !== 'string' || !name.trim()) {
      return res.status(400).json({
        success: false,
        error: 'Please provide a valid display name.',
      });
    }
    if (name.trim().length > 120) {
      return res.status(400).json({
        success: false,
        error: 'Display name must be 120 characters or fewer.',
      });
    }

    const result = await authService.updateProfile(userId, { name: name.trim() });
    if (!result.success || !result.token) {
      return res.status(result.statusCode || 400).json({
        success: false,
        error: result.error || 'Failed to update profile.',
      });
    }

    res.cookie('auth_token', result.token, getAuthCookieOptions(true, req));

    return res.json({
      success: true,
      message: 'Profile updated successfully.',
      user: result.user,
      token: result.token,
    });
  } catch (err: any) {
    if (err instanceof DatabasePersistenceError) {
      return sendMongoPersistenceError(res, err);
    }
    return res.status(500).json({
      success: false,
      error: 'Failed to update profile. Please try again.',
    });
  }
});

// POST /api/auth/deactivate - Deactivate current account, revoke sessions, and log out
authRouter.post('/deactivate', requireAuth, async (req: Request, res: Response) => {
  try {
    const userId = (req as any).user.userId;
    const rawTokens = extractRawAuthTokens(req);
    const result = await authService.deactivateAccount(userId, rawTokens);
    if (!result.success) {
      return res.status(result.statusCode || 400).json({
        success: false,
        error: result.error || 'Failed to deactivate account.',
      });
    }

    res.clearCookie('auth_token', getClearAuthCookieOptions(req));

    return res.json({
      success: true,
      message: 'Your account has been deactivated. You can reactivate anytime by logging back in.',
    });
  } catch (err: any) {
    if (err instanceof DatabasePersistenceError) {
      return sendMongoPersistenceError(res, err);
    }
    return res.status(500).json({
      success: false,
      error: 'Failed to deactivate account. Please try again.',
    });
  }
});

// DELETE /api/auth/account - Permanently delete account, revoke sessions, and remove all data
authRouter.delete('/account', requireAuth, async (req: Request, res: Response) => {
  try {
    const userId = (req as any).user.userId;
    const { password, googleCredential } = req.body || {};
    const rawTokens = extractRawAuthTokens(req);

    const result = await authService.deleteAccount(userId, password, rawTokens, googleCredential);
    if (!result.success) {
      return res.status(result.statusCode || 400).json({
        success: false,
        error: result.error || 'Failed to delete account.',
      });
    }

    res.clearCookie('auth_token', getClearAuthCookieOptions(req));

    return res.json({
      success: true,
      message: 'Your account and all associated data have been permanently deleted.',
    });
  } catch (err: any) {
    if (err instanceof DatabasePersistenceError) {
      return sendMongoPersistenceError(res, err);
    }
    return res.status(500).json({
      success: false,
      error: 'Failed to delete account. Please try again.',
    });
  }
});
