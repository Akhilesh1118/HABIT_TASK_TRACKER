import express, { type Request, type Response } from 'express';
import { authService } from '../services/authService.ts';
import { getAuthCookieOptions, requireAuth } from '../middleware/authMiddleware.ts';

export const authRouter = express.Router();

// POST /api/auth/register - Register a new user
authRouter.post('/register', async (req: Request, res: Response) => {
  try {
    const { email, password, name = 'User' } = req.body || {};
    const clientIp = (req.headers['x-forwarded-for'] as string)?.split(',')[0].trim() || req.ip || 'unknown_ip';

    const result = await authService.register(email, password, name, clientIp);

    if (!result.success || !result.token) {
      return res.status(400).json({
        success: false,
        error: result.error || 'Registration failed',
        lockoutRemainingSeconds: result.lockoutRemainingSeconds,
      });
    }

    // Set secure HTTP-only cookie
    const cookieOptions = getAuthCookieOptions(true);
    res.cookie('auth_token', result.token, cookieOptions);

    return res.status(201).json({
      success: true,
      user: result.user,
      token: result.token,
    });
  } catch (err: any) {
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
    const clientIp = (req.headers['x-forwarded-for'] as string)?.split(',')[0].trim() || req.ip || 'unknown_ip';

    const result = await authService.login(email, password, clientIp);

    if (!result.success || !result.token) {
      return res.status(401).json({
        success: false,
        error: result.error || 'Authentication failed',
        lockoutRemainingSeconds: result.lockoutRemainingSeconds,
      });
    }

    // Set secure HTTP-only cookie
    const cookieOptions = getAuthCookieOptions(Boolean(rememberMe));
    res.cookie('auth_token', result.token, cookieOptions);

    return res.json({
      success: true,
      user: result.user,
      token: result.token, // Returned so clients can also pass in Authorization header if needed
    });
  } catch (err: any) {
    return res.status(500).json({
      success: false,
      error: 'An internal error occurred during login. Please try again.',
    });
  }
});

// POST /api/auth/google - verify a Google credential and issue this app's session
authRouter.post('/google', async (req: Request, res: Response) => {
  try {
    const result = await authService.loginWithGoogle(req.body?.credential);
    if (!result.success || !result.token) {
      return res.status(401).json({ success: false, error: result.error || 'Google sign-in failed.' });
    }
    res.cookie('auth_token', result.token, getAuthCookieOptions(true));
    return res.json({ success: true, user: result.user, token: result.token });
  } catch (err: any) {
    console.error('[Auth API] Google sign-in error:', err?.message);
    return res.status(500).json({ success: false, error: 'Google sign-in could not be completed. Please try again.' });
  }
});

// POST /api/auth/logout
authRouter.post('/logout', (_req: Request, res: Response) => {
  const isProduction = process.env.NODE_ENV === 'production';
  res.clearCookie('auth_token', {
    path: '/',
    httpOnly: true,
    secure: isProduction,
    sameSite: isProduction ? 'none' : 'lax',
  });

  return res.json({
    success: true,
    message: 'Logged out successfully',
  });
});

// GET /api/auth/me
authRouter.get('/me', (req: Request, res: Response) => {
  const token =
    req.cookies?.auth_token ||
    (req.headers.authorization?.startsWith('Bearer ')
      ? req.headers.authorization.slice(7).trim()
      : null);

  if (!token) {
    return res.json({
      authenticated: false,
      user: null,
    });
  }

  const user = authService.verifyToken(token);
  if (!user) {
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
    },
  });
});

// POST /api/auth/change-password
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
      return res.status(400).json(result);
    }

    if (result.token) {
      res.cookie('auth_token', result.token, getAuthCookieOptions(true));
    }

    return res.json({
      success: true,
      message: 'Password updated successfully.',
      token: result.token,
      user: result.user,
    });
  } catch (err: any) {
    return res.status(500).json({
      success: false,
      error: 'Failed to update password.',
    });
  }
});

// POST /api/auth/forgot-password - Request verification code for password reset
authRouter.post('/forgot-password', async (req: Request, res: Response) => {
  try {
    const { email } = req.body || {};
    if (!email || typeof email !== 'string') {
      return res.status(400).json({
        success: false,
        error: 'Please provide a valid email address.',
      });
    }

    const result = await authService.requestPasswordReset(email);
    if (!result.success) {
      return res.status(400).json(result);
    }

    return res.json(result);
  } catch (err: any) {
    return res.status(500).json({
      success: false,
      error: 'Failed to process password reset request. Please try again.',
    });
  }
});

// POST /api/auth/reset-password - Verify code and reset password
authRouter.post('/reset-password', async (req: Request, res: Response) => {
  try {
    const { email, code, newPassword } = req.body || {};
    if (!email || !code || !newPassword) {
      return res.status(400).json({
        success: false,
        error: 'Email, verification code, and new password are required.',
      });
    }

    const result = await authService.resetPasswordWithCode(email, code, newPassword);
    if (!result.success) {
      return res.status(400).json(result);
    }

    if (result.token) {
      res.cookie('auth_token', result.token, getAuthCookieOptions(true));
    }

    return res.json(result);
  } catch (err: any) {
    return res.status(500).json({
      success: false,
      error: 'Failed to reset password. Please try again.',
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

    const result = await authService.updateProfile(userId, { name: name.trim() });
    if (!result.success || !result.token) {
      return res.status(400).json({
        success: false,
        error: result.error || 'Failed to update profile.',
      });
    }

    // Refresh auth cookie
    res.cookie('auth_token', result.token, getAuthCookieOptions(true));

    return res.json({
      success: true,
      message: 'Profile updated successfully.',
      user: result.user,
      token: result.token,
    });
  } catch (err: any) {
    return res.status(500).json({
      success: false,
      error: 'Failed to update profile. Please try again.',
    });
  }
});

// POST /api/auth/deactivate - Deactivate current account and log out
authRouter.post('/deactivate', requireAuth, async (req: Request, res: Response) => {
  try {
    const userId = (req as any).user.userId;
    const result = await authService.deactivateAccount(userId);

    const isProduction = process.env.NODE_ENV === 'production';
    res.clearCookie('auth_token', {
      path: '/',
      httpOnly: true,
      secure: isProduction,
      sameSite: isProduction ? 'none' : 'lax',
    });

    return res.json({
      success: true,
      message: 'Your account has been deactivated. You can reactivate anytime by logging back in.',
    });
  } catch (err: any) {
    return res.status(500).json({
      success: false,
      error: 'Failed to deactivate account. Please try again.',
    });
  }
});

// DELETE /api/auth/account - Permanently delete account and all data
authRouter.delete('/account', requireAuth, async (req: Request, res: Response) => {
  try {
    const userId = (req as any).user.userId;
    const { password } = req.body || {};

    const result = await authService.deleteAccount(userId, password);
    if (!result.success) {
      return res.status(400).json({
        success: false,
        error: result.error || 'Failed to delete account.',
      });
    }

    const isProduction = process.env.NODE_ENV === 'production';
    res.clearCookie('auth_token', {
      path: '/',
      httpOnly: true,
      secure: isProduction,
      sameSite: isProduction ? 'none' : 'lax',
    });

    return res.json({
      success: true,
      message: 'Your account and all associated data have been permanently deleted.',
    });
  } catch (err: any) {
    return res.status(500).json({
      success: false,
      error: 'Failed to delete account. Please try again.',
    });
  }
});



