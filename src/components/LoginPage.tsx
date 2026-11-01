import React, { useState, useEffect, useRef, useCallback } from 'react';
import {
  Lock,
  Mail,
  User as UserIcon,
  Eye,
  EyeOff,
  AlertCircle,
  Loader2,
  KeyRound,
  ArrowLeft,
  CheckCircle2,
  X,
  Sparkles,
  Brain,
  Timer,
  Target,
  ShieldCheck,
  CalendarDays,
  Info,
} from 'lucide-react';
import { setAuthToken } from '../utils/authClient';
import { AppLogo } from './AppLogo';

interface LoginPageProps {
  onLoginSuccess: (user: { email: string; userId: string; name?: string; role?: string }) => void;
}

type AuthMode = 'login' | 'register' | 'forgot_password';
type ResetStep = 'request' | 'verify';

export const LoginPage: React.FC<LoginPageProps> = ({ onLoginSuccess }) => {
  const [mode, setMode] = useState<AuthMode>('login');
  const [resetStep, setResetStep] = useState<ResetStep>('request');
  const [name, setName] = useState('');
  const [email, setEmail] = useState('');
  const [password, setPassword] = useState('');
  const [confirmPassword, setConfirmPassword] = useState('');
  const [resetCode, setResetCode] = useState('');
  const [resetCodePreview, setResetCodePreview] = useState<string | null>(null);
  const [showPassword, setShowPassword] = useState(false);
  const [rememberMe, setRememberMe] = useState(true);
  const [isLoading, setIsLoading] = useState(false);
  const [errorMessage, setErrorMessage] = useState<string | null>(null);
  const [successMessage, setSuccessMessage] = useState<string | null>(null);
  const [lockoutSeconds, setLockoutSeconds] = useState<number>(0);
  const [showBrandModal, setShowBrandModal] = useState(false);

  const googleButtonRef = useRef<HTMLDivElement>(null);
  const googleClientId = (import.meta as any).env?.VITE_GOOGLE_CLIENT_ID as string | undefined;

  const handleGoogleSignIn = useCallback(async (credential: string) => {
    setIsLoading(true);
    setErrorMessage(null);
    setSuccessMessage(null);
    try {
      const response = await fetch('/api/auth/google', {
        method: 'POST',
        credentials: 'include',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ credential }),
      });
      const data = await response.json().catch(() => null);
      if (!response.ok || !data?.success || !data?.token || !data?.user) {
        setErrorMessage(data?.error || 'Google sign-in could not be completed. Please try again.');
        setIsLoading(false);
        return;
      }
      setAuthToken(data.token);
      onLoginSuccess(data.user);
    } catch {
      setErrorMessage('Network error. Please check your connection and try again.');
      setIsLoading(false);
    }
  }, [onLoginSuccess]);

  useEffect(() => {
    if (!googleClientId || mode !== 'login') return;
    const initializeGoogleButton = () => {
      const googleIdentity = (window as any).google?.accounts?.id;
      if (!googleIdentity || !googleButtonRef.current) return;
      googleIdentity.initialize({
        client_id: googleClientId,
        callback: (response: { credential?: string }) => {
          if (response.credential) void handleGoogleSignIn(response.credential);
        },
      });
      googleIdentity.renderButton(googleButtonRef.current, {
        theme: 'outline',
        size: 'large',
        shape: 'rectangular',
        text: 'continue_with',
        width: 320,
      });
    };

    const googleScript = document.getElementById('google-identity-service');
    if ((window as any).google?.accounts?.id) {
      initializeGoogleButton();
      return;
    }
    googleScript?.addEventListener('load', initializeGoogleButton);
    return () => googleScript?.removeEventListener('load', initializeGoogleButton);
  }, [googleClientId, handleGoogleSignIn, mode]);

  // Active countdown timer when rate limit cooldown is active
  useEffect(() => {
    if (lockoutSeconds <= 0) return;
    const timer = setInterval(() => {
      setLockoutSeconds((prev) => {
        if (prev <= 1) {
          setErrorMessage(null);
          return 0;
        }
        return prev - 1;
      });
    }, 1000);
    return () => clearInterval(timer);
  }, [lockoutSeconds]);

  // Close brand modal on Escape key
  useEffect(() => {
    const handleKeyDown = (e: KeyboardEvent) => {
      if (e.key === 'Escape' && showBrandModal) {
        setShowBrandModal(false);
      }
    };
    window.addEventListener('keydown', handleKeyDown);
    return () => window.removeEventListener('keydown', handleKeyDown);
  }, [showBrandModal]);

  const handleSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    if (lockoutSeconds > 0) return;
    setErrorMessage(null);
    setSuccessMessage(null);

    const trimmedEmail = email.trim();
    if (!trimmedEmail) {
      setErrorMessage('Please enter your email address.');
      return;
    }

    // --- FORGOT PASSWORD FLOW ---
    if (mode === 'forgot_password') {
      if (resetStep === 'request') {
        setIsLoading(true);
        try {
          const res = await fetch('/api/auth/forgot-password', {
            method: 'POST',
            headers: { 'Content-Type': 'application/json' },
            body: JSON.stringify({ email: trimmedEmail }),
          });
          const data = await res.json().catch(() => null);
          setIsLoading(false);

          if (!res.ok || !data?.success) {
            setErrorMessage(data?.error || 'Unable to request password reset code. Please check your email.');
            return;
          }

          if (data.resetCodePreview) {
            setResetCodePreview(data.resetCodePreview);
            setResetCode(data.resetCodePreview);
          }
          setResetStep('verify');
          setSuccessMessage(
            `A 6-digit verification code has been generated for ${trimmedEmail}. It remains valid for 15 minutes.`
          );
        } catch {
          setIsLoading(false);
          setErrorMessage('Network error while requesting reset code. Please try again.');
        }
        return;
      }

      // resetStep === 'verify'
      const cleanCode = resetCode.trim();
      if (!cleanCode) {
        setErrorMessage('Please enter the 6-digit verification code.');
        return;
      }
      if (!password) {
        setErrorMessage('Please enter a new password.');
        return;
      }
      if (password.length < 6) {
        setErrorMessage('Password must be at least 6 characters long.');
        return;
      }
      if (password !== confirmPassword) {
        setErrorMessage('Passwords do not match.');
        return;
      }

      setIsLoading(true);
      try {
        const res = await fetch('/api/auth/reset-password', {
          method: 'POST',
          headers: { 'Content-Type': 'application/json' },
          body: JSON.stringify({
            email: trimmedEmail,
            code: cleanCode,
            newPassword: password,
          }),
        });
        const data = await res.json().catch(() => null);
        setIsLoading(false);

        if (!res.ok || !data?.success) {
          setErrorMessage(data?.error || 'Failed to reset password. Please verify the code.');
          return;
        }

        // Reset successful -> switch to login mode with notification
        setMode('login');
        setResetStep('request');
        setPassword('');
        setConfirmPassword('');
        setResetCode('');
        setResetCodePreview(null);
        setSuccessMessage('Password has been successfully updated! You can now sign in with your new password.');
      } catch {
        setIsLoading(false);
        setErrorMessage('Network error while resetting password. Please try again.');
      }
      return;
    }

    // --- STANDARD LOGIN / REGISTER FLOW ---
    if (!password) {
      setErrorMessage('Please enter your password.');
      return;
    }

    if (mode === 'register') {
      if (password.length < 6) {
        setErrorMessage('Password must be at least 6 characters.');
        return;
      }
      if (password !== confirmPassword) {
        setErrorMessage('Passwords do not match.');
        return;
      }
    }

    setIsLoading(true);

    try {
      const endpoint = mode === 'register' ? '/api/auth/register' : '/api/auth/login';
      const payload = mode === 'register'
        ? { email: trimmedEmail, password, name: name.trim() || 'User' }
        : { email: trimmedEmail, password, rememberMe };

      const response = await fetch(endpoint, {
        method: 'POST',
        credentials: 'include',
        headers: {
          'Content-Type': 'application/json',
        },
        body: JSON.stringify(payload),
      });

      let data: any = null;
      const contentType = response.headers.get('content-type') || '';
      if (contentType.includes('application/json')) {
        try {
          data = await response.json();
        } catch {
          data = null;
        }
      } else {
        try {
          const rawText = await response.text();
          data = JSON.parse(rawText);
        } catch {
          data = null;
        }
      }

      if (!response.ok || !data?.success) {
        if (data?.lockoutRemainingSeconds && data.lockoutRemainingSeconds > 0) {
          setLockoutSeconds(data.lockoutRemainingSeconds);
        }
        const fallbackMsg =
          response.status >= 500
            ? 'A server error occurred. Please try again later.'
            : mode === 'register'
            ? 'Failed to create account. Please check your information.'
            : 'Incorrect email or password. Please try again.';
        const credentialError = mode === 'login' && response.status === 401
          ? 'Incorrect email or password. Please try again.'
          : null;
        setErrorMessage(credentialError || data?.error || fallbackMsg);
        setIsLoading(false);
        return;
      }

      // Store the JWT token securely for persistent Bearer authentication across reloads
      if (data.token) {
        setAuthToken(data.token);
      }

      onLoginSuccess(data.user);
    } catch (err: any) {
      setErrorMessage(err?.message || 'Network error. Please check your connection.');
      setIsLoading(false);
    }
  };

  const handleOpenForgotPassword = () => {
    setMode('forgot_password');
    setResetStep('request');
    setErrorMessage(null);
    setSuccessMessage(null);
    setShowBrandModal(false);
  };

  return (
    <div className="min-h-screen bg-stone-50 dark:bg-stone-950 flex flex-col justify-center py-6 sm:py-12 px-3 sm:px-6 lg:px-8 transition-colors">
      {/* Brand Header with Interactive Logo Button */}
      <div className="sm:mx-auto sm:w-full sm:max-w-md text-center">
        <button
          type="button"
          id="login-brand-logo-btn"
          onClick={() => setShowBrandModal(true)}
          aria-label="View TaskTracker Overview & Password Recovery Options"
          title="Click to explore TaskTracker & account options"
          className="group inline-flex items-center justify-center gap-3 p-2.5 rounded-2xl hover:bg-stone-200/50 dark:hover:bg-stone-850/60 border border-transparent hover:border-stone-200 dark:hover:border-stone-750 transition-all cursor-pointer focus:outline-none focus:ring-2 focus:ring-emerald-500/30"
        >
          <div className="transition-transform group-hover:scale-105 duration-200">
            <AppLogo size={42} />
          </div>
          <div className="text-left">
            <div className="flex items-center gap-2">
              <span className="text-xl font-bold tracking-tight text-stone-900 dark:text-stone-100">
                TaskTracker
              </span>
              <span className="text-[10px] font-semibold text-emerald-700 dark:text-emerald-300 bg-emerald-100/70 dark:bg-emerald-950/70 border border-emerald-300/60 dark:border-emerald-800 px-1.5 py-0.5 rounded-full">
                OS
              </span>
            </div>
            <span className="text-[11px] text-stone-500 dark:text-stone-400 font-medium block">
              Deep Work, Habits &amp; Exam Prep
            </span>
          </div>
        </button>

        <div className="flex items-center justify-center gap-2 mt-1">
          <button
            type="button"
            onClick={() => setShowBrandModal(true)}
            className="text-[11px] text-stone-500 dark:text-stone-400 hover:text-emerald-600 dark:hover:text-emerald-400 font-medium underline-offset-2 hover:underline cursor-pointer transition-colors"
          >
            Click logo for OS details &amp; quick actions
          </button>
        </div>
      </div>

      {/* Main Authentication Card */}
      <div className="mt-5 sm:mx-auto sm:w-full sm:max-w-md w-full">
        <div className="bg-white dark:bg-stone-900 py-6 sm:py-8 px-4 sm:px-10 shadow-sm border border-stone-200 dark:border-stone-800 rounded-2xl transition-colors">
          {/* Mode Switcher Tabs */}
          {mode !== 'forgot_password' ? (
            <div className="flex items-center p-1 bg-stone-100 dark:bg-stone-800 rounded-xl mb-6">
              <button
                type="button"
                onClick={() => {
                  setMode('login');
                  setErrorMessage(null);
                  setSuccessMessage(null);
                }}
                className={`flex-1 py-1.5 text-xs font-semibold rounded-lg transition-colors cursor-pointer ${
                  mode === 'login'
                    ? 'bg-white dark:bg-stone-900 text-stone-900 dark:text-stone-100 shadow-xs'
                    : 'text-stone-500 dark:text-stone-400 hover:text-stone-800 dark:hover:text-stone-200'
                }`}
              >
                Sign In
              </button>
              <button
                type="button"
                onClick={() => {
                  setMode('register');
                  setErrorMessage(null);
                  setSuccessMessage(null);
                }}
                className={`flex-1 py-1.5 text-xs font-semibold rounded-lg transition-colors cursor-pointer ${
                  mode === 'register'
                    ? 'bg-white dark:bg-stone-900 text-stone-900 dark:text-stone-100 shadow-xs'
                    : 'text-stone-500 dark:text-stone-400 hover:text-stone-800 dark:hover:text-stone-200'
                }`}
              >
                Create Account
              </button>
            </div>
          ) : (
            <div className="flex items-center justify-between pb-3 mb-5 border-b border-stone-100 dark:border-stone-800">
              <button
                type="button"
                onClick={() => {
                  setMode('login');
                  setResetStep('request');
                  setErrorMessage(null);
                  setSuccessMessage(null);
                }}
                className="inline-flex items-center gap-1.5 text-xs font-semibold text-stone-600 dark:text-stone-300 hover:text-stone-900 dark:hover:text-white transition-colors cursor-pointer"
              >
                <ArrowLeft className="w-3.5 h-3.5" />
                <span>Back to Sign In</span>
              </button>
              <span className="text-xs font-bold text-amber-600 dark:text-amber-400 bg-amber-50 dark:bg-amber-950/50 border border-amber-200 dark:border-amber-900/60 px-2 py-0.5 rounded-full">
                Password Recovery
              </span>
            </div>
          )}

          {/* Heading Section */}
          <div className="text-center mb-6">
            <h2 className="text-2xl font-bold text-stone-900 dark:text-stone-100">
              {mode === 'login' && 'Welcome Back 👋'}
              {mode === 'register' && 'Get Started 🚀'}
              {mode === 'forgot_password' && (resetStep === 'request' ? 'Forgot Password? 🔑' : 'Reset Password 🛡️')}
            </h2>
            <p className="text-sm text-stone-500 dark:text-stone-400 mt-1">
              {mode === 'login' && 'Sign in with your email to access your personal dashboard.'}
              {mode === 'register' && 'Create your private isolated tracker account.'}
              {mode === 'forgot_password' &&
                (resetStep === 'request'
                  ? 'Enter your registered email to receive a 6-digit reset code.'
                  : 'Enter your verification code and choose a new password.')}
            </p>
          </div>

          {/* Error Message Alert */}
          {errorMessage && (
            <div
              role="alert"
              className="mb-5 p-3.5 bg-rose-50 dark:bg-rose-950/40 border border-rose-200/70 dark:border-rose-900/60 rounded-xl flex items-start gap-2.5 text-rose-800 dark:text-rose-200 text-sm"
            >
              <AlertCircle className="w-4 h-4 text-rose-600 dark:text-rose-400 shrink-0 mt-0.5" />
              <span>
                {lockoutSeconds > 0
                  ? `Too many failed login attempts. Please wait ${lockoutSeconds} second${lockoutSeconds === 1 ? '' : 's'} before retrying.`
                  : errorMessage}
              </span>
            </div>
          )}

          {/* Success Message Alert */}
          {successMessage && (
            <div
              role="status"
              className="mb-5 p-3.5 bg-emerald-50 dark:bg-emerald-950/40 border border-emerald-200/70 dark:border-emerald-900/60 rounded-xl flex items-start gap-2.5 text-emerald-800 dark:text-emerald-200 text-sm"
            >
              <CheckCircle2 className="w-4 h-4 text-emerald-600 dark:text-emerald-400 shrink-0 mt-0.5" />
              <div className="flex-1">
                <span>{successMessage}</span>
                {resetCodePreview && mode === 'forgot_password' && (
                  <div className="mt-2 pt-2 border-t border-emerald-200/60 dark:border-emerald-800/60 flex items-center justify-between text-xs">
                    <span className="font-mono font-bold text-sm tracking-widest text-emerald-900 dark:text-emerald-100">
                      Code: {resetCodePreview}
                    </span>
                    <button
                      type="button"
                      onClick={() => setResetCode(resetCodePreview)}
                      className="px-2 py-1 rounded bg-emerald-600 hover:bg-emerald-700 text-white font-semibold text-[11px] cursor-pointer"
                    >
                      Auto-fill Code
                    </button>
                  </div>
                )}
              </div>
            </div>
          )}

          {/* Form */}
          <form onSubmit={handleSubmit} className="space-y-4">
            {mode === 'register' && (
              <div>
                <label className="block text-xs font-semibold uppercase tracking-wider text-stone-700 dark:text-stone-300 mb-1.5">
                  Full Name
                </label>
                <div className="relative rounded-xl shadow-xs">
                  <div className="absolute inset-y-0 left-0 pl-3.5 flex items-center pointer-events-none text-stone-400 dark:text-stone-500">
                    <UserIcon className="w-4 h-4" />
                  </div>
                  <input
                    type="text"
                    required
                    value={name}
                    onChange={(e) => setName(e.target.value)}
                    placeholder="John Doe"
                    className="block w-full pl-10 pr-3.5 py-2.5 bg-stone-50 dark:bg-stone-800 border border-stone-300 dark:border-stone-700 rounded-xl text-stone-900 dark:text-stone-100 placeholder-stone-400 dark:placeholder-stone-500 text-sm focus:bg-white dark:focus:bg-stone-850 focus:outline-none focus:ring-2 focus:ring-emerald-500/20 focus:border-emerald-600 transition-colors"
                  />
                </div>
              </div>
            )}

            {/* Email Field */}
            <div>
              <label className="block text-xs font-semibold uppercase tracking-wider text-stone-700 dark:text-stone-300 mb-1.5">
                Email
              </label>
              <div className="relative rounded-xl shadow-xs">
                <div className="absolute inset-y-0 left-0 pl-3.5 flex items-center pointer-events-none text-stone-400 dark:text-stone-500">
                  <Mail className="w-4 h-4" />
                </div>
                <input
                  type="email"
                  required
                  autoComplete="email"
                  value={email}
                  onChange={(e) => setEmail(e.target.value)}
                  placeholder="user@example.com"
                  disabled={mode === 'forgot_password' && resetStep === 'verify'}
                  className="block w-full pl-10 pr-3.5 py-2.5 bg-stone-50 dark:bg-stone-800 border border-stone-300 dark:border-stone-700 rounded-xl text-stone-900 dark:text-stone-100 placeholder-stone-400 dark:placeholder-stone-500 text-sm focus:bg-white dark:focus:bg-stone-850 focus:outline-none focus:ring-2 focus:ring-emerald-500/20 focus:border-emerald-600 transition-colors disabled:opacity-60"
                />
              </div>
            </div>

            {/* Verification Code Field (Only in forgot_password mode step 'verify') */}
            {mode === 'forgot_password' && resetStep === 'verify' && (
              <div>
                <div className="flex items-center justify-between mb-1.5">
                  <label className="text-xs font-semibold uppercase tracking-wider text-stone-700 dark:text-stone-300">
                    6-Digit Verification Code
                  </label>
                  <button
                    type="button"
                    onClick={() => {
                      setResetStep('request');
                      setErrorMessage(null);
                    }}
                    className="text-xs text-emerald-600 dark:text-emerald-400 hover:underline cursor-pointer"
                  >
                    Resend Code
                  </button>
                </div>
                <div className="relative rounded-xl shadow-xs">
                  <div className="absolute inset-y-0 left-0 pl-3.5 flex items-center pointer-events-none text-stone-400 dark:text-stone-500">
                    <KeyRound className="w-4 h-4 text-amber-500" />
                  </div>
                  <input
                    type="text"
                    required
                    maxLength={6}
                    value={resetCode}
                    onChange={(e) => setResetCode(e.target.value.replace(/\D/g, ''))}
                    placeholder="123456"
                    className="block w-full pl-10 pr-3.5 py-2.5 font-mono text-center tracking-widest text-base font-bold bg-stone-50 dark:bg-stone-800 border border-stone-300 dark:border-stone-700 rounded-xl text-stone-900 dark:text-stone-100 placeholder-stone-400 dark:placeholder-stone-500 focus:bg-white dark:focus:bg-stone-850 focus:outline-none focus:ring-2 focus:ring-emerald-500/20 focus:border-emerald-600 transition-colors"
                  />
                </div>
              </div>
            )}

            {/* Password Field (Shown in login, register, and verify step of forgot_password) */}
            {(mode !== 'forgot_password' || resetStep === 'verify') && (
              <div>
                <div className="flex items-center justify-between mb-1.5">
                  <label className="text-xs font-semibold uppercase tracking-wider text-stone-700 dark:text-stone-300">
                    {mode === 'forgot_password' ? 'New Password' : 'Password'}
                  </label>
                  {mode === 'login' && (
                    <button
                      type="button"
                      id="forgot-password-link"
                      onClick={handleOpenForgotPassword}
                      className="text-xs font-medium text-emerald-600 dark:text-emerald-400 hover:text-emerald-700 dark:hover:text-emerald-300 hover:underline cursor-pointer transition-colors"
                    >
                      Forgot password?
                    </button>
                  )}
                </div>
                <div className="relative rounded-xl shadow-xs">
                  <div className="absolute inset-y-0 left-0 pl-3.5 flex items-center pointer-events-none text-stone-400 dark:text-stone-500">
                    <Lock className="w-4 h-4" />
                  </div>
                  <input
                    type={showPassword ? 'text' : 'password'}
                    required
                    autoComplete={mode === 'login' ? 'current-password' : 'new-password'}
                    value={password}
                    onChange={(e) => setPassword(e.target.value)}
                    placeholder="••••••••"
                    className="block w-full pl-10 pr-10 py-2.5 bg-stone-50 dark:bg-stone-800 border border-stone-300 dark:border-stone-700 rounded-xl text-stone-900 dark:text-stone-100 placeholder-stone-400 dark:placeholder-stone-500 text-sm focus:bg-white dark:focus:bg-stone-850 focus:outline-none focus:ring-2 focus:ring-emerald-500/20 focus:border-emerald-600 transition-colors"
                  />
                  <button
                    type="button"
                    onClick={() => setShowPassword(!showPassword)}
                    className="absolute inset-y-0 right-0 pr-3.5 flex items-center text-stone-400 hover:text-stone-600 dark:hover:text-stone-300 focus:outline-none cursor-pointer"
                    aria-label={showPassword ? 'Hide password' : 'Show password'}
                  >
                    {showPassword ? <EyeOff className="w-4 h-4" /> : <Eye className="w-4 h-4" />}
                  </button>
                </div>
              </div>
            )}

            {/* Confirm Password Field (In register or verify step of forgot_password) */}
            {(mode === 'register' || (mode === 'forgot_password' && resetStep === 'verify')) && (
              <div>
                <label className="block text-xs font-semibold uppercase tracking-wider text-stone-700 dark:text-stone-300 mb-1.5">
                  Confirm {mode === 'forgot_password' ? 'New ' : ''}Password
                </label>
                <div className="relative rounded-xl shadow-xs">
                  <div className="absolute inset-y-0 left-0 pl-3.5 flex items-center pointer-events-none text-stone-400 dark:text-stone-500">
                    <Lock className="w-4 h-4" />
                  </div>
                  <input
                    type={showPassword ? 'text' : 'password'}
                    required
                    autoComplete="new-password"
                    value={confirmPassword}
                    onChange={(e) => setConfirmPassword(e.target.value)}
                    placeholder="••••••••"
                    className="block w-full pl-10 pr-3.5 py-2.5 bg-stone-50 dark:bg-stone-800 border border-stone-300 dark:border-stone-700 rounded-xl text-stone-900 dark:text-stone-100 placeholder-stone-400 dark:placeholder-stone-500 text-sm focus:bg-white dark:focus:bg-stone-850 focus:outline-none focus:ring-2 focus:ring-emerald-500/20 focus:border-emerald-600 transition-colors"
                  />
                </div>
              </div>
            )}

            {/* Remember Me Checkbox (Only in login mode) */}
            {mode === 'login' && (
              <div className="flex items-center justify-between pt-1">
                <label className="flex items-center gap-2 cursor-pointer select-none">
                  <input
                    type="checkbox"
                    checked={rememberMe}
                    onChange={(e) => setRememberMe(e.target.checked)}
                    className="w-4 h-4 rounded border-stone-300 dark:border-stone-600 text-emerald-600 focus:ring-emerald-500"
                  />
                  <span className="text-xs text-stone-600 dark:text-stone-400 font-medium">Remember this session</span>
                </label>
              </div>
            )}

            {/* Submit Button */}
            <button
              type="submit"
              disabled={isLoading}
              className="w-full mt-3 flex items-center justify-center gap-2 py-2.5 px-4 rounded-xl bg-emerald-600 hover:bg-emerald-700 active:bg-emerald-800 text-white font-medium text-sm shadow-xs transition-all disabled:opacity-70 disabled:cursor-not-allowed cursor-pointer"
            >
              {isLoading ? (
                <>
                  <Loader2 className="w-4 h-4 animate-spin" />
                  <span>
                    {mode === 'register' && 'Creating Account...'}
                    {mode === 'login' && 'Signing In...'}
                    {mode === 'forgot_password' &&
                      (resetStep === 'request' ? 'Sending Code...' : 'Updating Password...')}
                  </span>
                </>
              ) : (
                <span>
                  {mode === 'register' && 'Create Account'}
                  {mode === 'login' && 'Login'}
                  {mode === 'forgot_password' &&
                    (resetStep === 'request' ? 'Send Reset Code' : 'Update Password & Sign In')}
                </span>
              )}
            </button>
          </form>

          {/* Alternative Google Sign In (Only in login mode) */}
          {mode === 'login' && (
            <div className="mt-5">
              <div className="flex items-center gap-3 mb-4 text-[11px] text-stone-400 dark:text-stone-500">
                <span className="h-px flex-1 bg-stone-200 dark:bg-stone-800" />
                <span>OR CONTINUE WITH</span>
                <span className="h-px flex-1 bg-stone-200 dark:bg-stone-800" />
              </div>
              {googleClientId ? (
                <div ref={googleButtonRef} className="flex justify-center min-h-10" />
              ) : (
                <div className="text-center">
                  <button
                    type="button"
                    onClick={() => setErrorMessage('Google sign-in is not configured yet. Add your Google Web Client ID as GOOGLE_CLIENT_ID and VITE_GOOGLE_CLIENT_ID, then restart the app.')}
                    className="w-full flex items-center justify-center gap-2 py-2.5 px-4 rounded-xl border border-stone-300 dark:border-stone-700 bg-white dark:bg-stone-800 text-stone-700 dark:text-stone-200 text-sm font-medium hover:bg-stone-50 dark:hover:bg-stone-750 cursor-pointer shadow-2xs"
                    title="Configure Google OAuth to enable sign-in"
                  >
                    <span className="font-bold text-base">G</span>
                    Continue with Google
                  </button>
                  <p className="mt-2 text-[11px] text-stone-400 dark:text-stone-500">
                    Configure a Google Web Client ID to enable sign-in.
                  </p>
                </div>
              )}
            </div>
          )}

          {/* Footer Security Badge */}
          <div className="mt-6 pt-4 border-t border-stone-100 dark:border-stone-800 text-center">
            <p className="text-xs text-stone-400 dark:text-stone-500 flex items-center justify-center gap-1.5">
              <ShieldCheck className="w-3.5 h-3.5 text-emerald-600 dark:text-emerald-400" />
              <span>Isolated multi-user workspace • Secured with bcrypt &amp; HTTP-only cookies</span>
            </p>
          </div>
        </div>
      </div>

      {/* ===================================================================== */}
      {/* Brand Overview & Account Options Modal (Triggered by Logo Click)      */}
      {/* ===================================================================== */}
      {showBrandModal && (
        <div
          role="dialog"
          aria-modal="true"
          aria-labelledby="brand-modal-title"
          className="fixed inset-0 z-50 flex items-center justify-center p-3 sm:p-4 bg-stone-950/60 backdrop-blur-sm animate-in fade-in duration-200"
          onClick={() => setShowBrandModal(false)}
        >
          <div
            className="relative w-full max-w-lg bg-white dark:bg-stone-900 border border-stone-200 dark:border-stone-800 rounded-3xl p-5 sm:p-7 shadow-2xl overflow-hidden animate-in zoom-in-95 duration-200"
            onClick={(e) => e.stopPropagation()}
          >
            {/* Modal Header */}
            <div className="flex items-start justify-between pb-4 border-b border-stone-100 dark:border-stone-800">
              <div className="flex items-center gap-3">
                <AppLogo size={36} />
                <div>
                  <h3
                    id="brand-modal-title"
                    className="text-base sm:text-lg font-bold text-stone-900 dark:text-stone-100"
                  >
                    TaskTracker — Deep Work &amp; Habits OS
                  </h3>
                  <p className="text-xs text-stone-500 dark:text-stone-400 font-medium">
                    Engineered for high performers, B.Tech CSE &amp; SSC CGL aspirants
                  </p>
                </div>
              </div>
              <button
                type="button"
                onClick={() => setShowBrandModal(false)}
                className="p-1.5 rounded-xl text-stone-400 hover:text-stone-600 dark:hover:text-stone-200 hover:bg-stone-100 dark:hover:bg-stone-800 cursor-pointer transition-colors"
                aria-label="Close modal"
              >
                <X className="w-5 h-5" />
              </button>
            </div>

            {/* Quick Actions Card with direct option to Forgot Password */}
            <div className="my-5 p-4 rounded-2xl bg-gradient-to-br from-emerald-50/60 to-amber-50/40 dark:from-emerald-950/20 dark:to-amber-950/20 border border-emerald-200/60 dark:border-emerald-900/40 space-y-3">
              <div className="flex items-center gap-2">
                <Sparkles className="w-4 h-4 text-emerald-600 dark:text-emerald-400" />
                <span className="text-xs font-bold uppercase tracking-wider text-stone-800 dark:text-stone-200">
                  Account Access &amp; Recovery Options
                </span>
              </div>

              <div className="grid grid-cols-1 sm:grid-cols-2 gap-2.5">
                <button
                  type="button"
                  id="brand-forgot-password-btn"
                  onClick={handleOpenForgotPassword}
                  className="flex items-center gap-2.5 p-3 rounded-xl bg-white dark:bg-stone-850 border border-amber-300 dark:border-amber-800/80 hover:border-amber-500 dark:hover:border-amber-600 text-stone-900 dark:text-stone-100 shadow-2xs hover:shadow-xs transition-all cursor-pointer text-left group"
                >
                  <div className="w-8 h-8 rounded-lg bg-amber-100 dark:bg-amber-900/40 text-amber-700 dark:text-amber-300 flex items-center justify-center shrink-0 group-hover:scale-105 transition-transform">
                    <KeyRound className="w-4 h-4" />
                  </div>
                  <div>
                    <div className="text-xs font-bold text-amber-900 dark:text-amber-200">
                      Forgot Password?
                    </div>
                    <div className="text-[10px] text-stone-500 dark:text-stone-400">
                      Reset access via 6-digit code
                    </div>
                  </div>
                </button>

                <button
                  type="button"
                  onClick={() => {
                    setMode('login');
                    setErrorMessage(null);
                    setSuccessMessage(null);
                    setShowBrandModal(false);
                  }}
                  className="flex items-center gap-2.5 p-3 rounded-xl bg-white dark:bg-stone-850 border border-emerald-300 dark:border-emerald-800/80 hover:border-emerald-500 dark:hover:border-emerald-600 text-stone-900 dark:text-stone-100 shadow-2xs hover:shadow-xs transition-all cursor-pointer text-left group"
                >
                  <div className="w-8 h-8 rounded-lg bg-emerald-100 dark:bg-emerald-900/40 text-emerald-700 dark:text-emerald-300 flex items-center justify-center shrink-0 group-hover:scale-105 transition-transform">
                    <ShieldCheck className="w-4 h-4" />
                  </div>
                  <div>
                    <div className="text-xs font-bold text-emerald-900 dark:text-emerald-200">
                      Sign In to Account
                    </div>
                    <div className="text-[10px] text-stone-500 dark:text-stone-400">
                      Access personal dashboard
                    </div>
                  </div>
                </button>
              </div>
            </div>

            {/* Platform Feature Highlights */}
            <div className="space-y-2">
              <h4 className="text-xs font-bold text-stone-700 dark:text-stone-300 uppercase tracking-wider mb-1">
                Integrated Productivity Engine:
              </h4>

              <div className="grid grid-cols-1 sm:grid-cols-2 gap-2 text-xs">
                <div className="flex items-start gap-2 p-2.5 rounded-xl bg-stone-50 dark:bg-stone-850 border border-stone-200 dark:border-stone-800">
                  <Timer className="w-4 h-4 text-emerald-600 dark:text-emerald-400 shrink-0 mt-0.5" />
                  <div>
                    <div className="font-semibold text-stone-900 dark:text-stone-100">Unified Zen Focus</div>
                    <div className="text-[11px] text-stone-500 dark:text-stone-400">
                      Deep work timer with ambient sounds &amp; binaural beats
                    </div>
                  </div>
                </div>

                <div className="flex items-start gap-2 p-2.5 rounded-xl bg-stone-50 dark:bg-stone-850 border border-stone-200 dark:border-stone-800">
                  <Target className="w-4 h-4 text-amber-600 dark:text-amber-400 shrink-0 mt-0.5" />
                  <div>
                    <div className="font-semibold text-stone-900 dark:text-stone-100">Dual Streaks &amp; Freezes</div>
                    <div className="text-[11px] text-stone-500 dark:text-stone-400">
                      Streak preservation with freeze shield protection
                    </div>
                  </div>
                </div>

                <div className="flex items-start gap-2 p-2.5 rounded-xl bg-stone-50 dark:bg-stone-850 border border-stone-200 dark:border-stone-800">
                  <Brain className="w-4 h-4 text-purple-600 dark:text-purple-400 shrink-0 mt-0.5" />
                  <div>
                    <div className="font-semibold text-stone-900 dark:text-stone-100">Spaced Repetition</div>
                    <div className="text-[11px] text-stone-500 dark:text-stone-400">
                      Ebbinghaus retention curve &amp; mock exams
                    </div>
                  </div>
                </div>

                <div className="flex items-start gap-2 p-2.5 rounded-xl bg-stone-50 dark:bg-stone-850 border border-stone-200 dark:border-stone-800">
                  <CalendarDays className="w-4 h-4 text-indigo-600 dark:text-indigo-400 shrink-0 mt-0.5" />
                  <div>
                    <div className="font-semibold text-stone-900 dark:text-stone-100">Personal Data Isolation</div>
                    <div className="text-[11px] text-stone-500 dark:text-stone-400">
                      Strict user scoping with zero cross-tenant data leakage
                    </div>
                  </div>
                </div>
              </div>
            </div>

            {/* Modal Footer */}
            <div className="mt-5 pt-4 border-t border-stone-100 dark:border-stone-800 flex items-center justify-between">
              <span className="text-[11px] text-stone-400 dark:text-stone-500 flex items-center gap-1">
                <Info className="w-3.5 h-3.5" />
                TaskTracker Platform v2.5
              </span>
              <button
                type="button"
                onClick={() => setShowBrandModal(false)}
                className="px-4 py-1.5 rounded-xl bg-stone-100 dark:bg-stone-800 hover:bg-stone-200 dark:hover:bg-stone-700 text-stone-700 dark:text-stone-300 text-xs font-semibold cursor-pointer transition-colors"
              >
                Close
              </button>
            </div>
          </div>
        </div>
      )}
    </div>
  );
};
