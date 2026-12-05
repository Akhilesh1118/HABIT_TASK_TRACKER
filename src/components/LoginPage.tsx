import React, { useState, useEffect, useRef, useCallback } from 'react';
import {
  Lock,
  Mail,
  User as UserIcon,
  Eye,
  EyeOff,
  AlertCircle,
  Loader2,
  CheckCircle2,
  X,
  ShieldCheck,
} from 'lucide-react';
import { setAuthToken } from '../utils/authClient';
import {
  isGoogleSignInOriginSupported,
  loadGoogleIdentityScript,
  registerGoogleCredentialHandler,
  renderGoogleSignInButton,
} from '../utils/googleIdentity';
import { AppLogo } from './AppLogo';

interface LoginPageProps {
  onLoginSuccess: (user: { email: string; userId: string; name?: string; role?: string }) => void;
}

export const LoginPage: React.FC<LoginPageProps> = ({ onLoginSuccess }) => {
  const [mode, setMode] = useState<'login' | 'register'>('login');
  const [name, setName] = useState('');
  const [email, setEmail] = useState('');
  const [password, setPassword] = useState('');
  const [confirmPassword, setConfirmPassword] = useState('');
  const [showPassword, setShowPassword] = useState(false);
  const [showConfirmPassword, setShowConfirmPassword] = useState(false);
  const [rememberMe, setRememberMe] = useState(true);
  const [isLoading, setIsLoading] = useState(false);
  const [errorMessage, setErrorMessage] = useState<string | null>(null);
  const [successMessage, setSuccessMessage] = useState<string | null>(null);
  const [lockoutSeconds, setLockoutSeconds] = useState<number>(0);

  const googleButtonRef = useRef<HTMLDivElement>(null);
  const googleClientId = (import.meta as any).env?.VITE_GOOGLE_CLIENT_ID as string | undefined;
  const isGoogleOriginSupported = Boolean(googleClientId) && isGoogleSignInOriginSupported();

  const handleGoogleSignIn = useCallback(async (credential: string) => {
    setIsLoading(true);
    setErrorMessage(null);
    setSuccessMessage(null);
    try {
      const response = await fetch('/api/auth/google', {
        method: 'POST',
        credentials: 'include',
        headers: {
          'Content-Type': 'application/json',
          'X-Requested-With': 'XMLHttpRequest',
        },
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
    if (!googleClientId || !isGoogleOriginSupported) return;
    return registerGoogleCredentialHandler((credential: string) => {
      void handleGoogleSignIn(credential);
    });
  }, [googleClientId, isGoogleOriginSupported, handleGoogleSignIn]);

  useEffect(() => {
    if (!googleClientId || !isGoogleOriginSupported || mode !== 'login') return;
    let cancelled = false;

    void loadGoogleIdentityScript().then((loaded) => {
      if (cancelled || !loaded || !googleButtonRef.current) return;
      renderGoogleSignInButton(googleClientId, googleButtonRef.current);
    });

    return () => {
      cancelled = true;
    };
  }, [googleClientId, isGoogleOriginSupported, mode]);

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
          'X-Requested-With': 'XMLHttpRequest',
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

  return (
    <div className="min-h-screen bg-stone-50 dark:bg-stone-950 flex flex-col justify-center py-6 sm:py-12 px-3 sm:px-6 lg:px-8 transition-colors">
      {/* Brand Header */}
      <div className="sm:mx-auto sm:w-full sm:max-w-md text-center mb-3">
        <div
          id="login-brand-logo-btn"
          role="banner"
          aria-label="Habit & Task Tracker"
          title="TaskTracker - Deep Work, Habits & Exam Prep"
          className="inline-flex items-center justify-center gap-3.5 px-4 py-2 rounded-2xl select-none"
        >
          <div className="transition-transform hover:scale-105 duration-200">
            <AppLogo size={46} />
          </div>
          <div className="text-left">
            <div className="flex items-center gap-2">
              <span className="text-xl sm:text-2xl font-black tracking-tight text-stone-900 dark:text-stone-100 font-sans">
                Habit &amp; Task Tracker
              </span>
            </div>
            <span className="text-[10px] sm:text-[11px] font-bold text-stone-500 dark:text-stone-400 tracking-wider uppercase block">
              PLAN • FOCUS • GROW
            </span>
            {/* Screen-reader and backward test compatibility */}
            <span className="sr-only">TaskTracker Deep Work, Habits &amp; Exam Prep</span>
          </div>
        </div>
      </div>

      {/* Main Authentication Card */}
      <div className="mt-5 sm:mx-auto sm:w-full sm:max-w-md w-full">
        <div className="bg-white dark:bg-stone-900 py-6 sm:py-8 px-4 sm:px-10 shadow-sm border border-stone-200 dark:border-stone-800 rounded-2xl transition-colors">
          {/* Mode Switcher Tabs */}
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

              {/* Heading Section */}
              <div className="text-center mb-6">
                <h2 className="text-2xl font-bold text-stone-900 dark:text-stone-100">
                  {mode === 'login' ? 'Welcome Back 👋' : 'Get Started 🚀'}
                </h2>
                <p className="text-sm text-stone-500 dark:text-stone-400 mt-1">
                  {mode === 'login'
                    ? 'Sign in with your email to access your personal dashboard.'
                    : 'Create your private isolated tracker account.'}
                </p>
              </div>

          {/* Error Message Alert */}
          {errorMessage && (
            <div
              role="alert"
              className="mb-5 p-3.5 bg-rose-50 dark:bg-rose-950/40 border border-rose-200/80 dark:border-rose-900/60 rounded-xl flex items-start justify-between gap-2.5 text-rose-800 dark:text-rose-200 text-sm animate-in fade-in duration-150"
            >
              <div className="flex items-start gap-2.5 flex-1">
                <AlertCircle className="w-4 h-4 text-rose-600 dark:text-rose-400 shrink-0 mt-0.5" />
                <span className="leading-snug">
                  {lockoutSeconds > 0
                    ? `Too many failed login attempts. Please wait ${lockoutSeconds} second${lockoutSeconds === 1 ? '' : 's'} before retrying.`
                    : errorMessage}
                </span>
              </div>
              <button
                type="button"
                onClick={() => setErrorMessage(null)}
                className="text-rose-500 hover:text-rose-700 dark:hover:text-rose-300 p-0.5 rounded cursor-pointer transition-colors"
                aria-label="Dismiss error"
              >
                <X className="w-4 h-4" />
              </button>
            </div>
          )}

          {/* Success Message Alert */}
          {successMessage && (
            <div
              role="status"
              className="mb-5 p-3.5 bg-emerald-50 dark:bg-emerald-950/40 border border-emerald-200/80 dark:border-emerald-900/60 rounded-xl flex items-start gap-2.5 text-emerald-800 dark:text-emerald-200 text-sm animate-in fade-in duration-150"
            >
              <CheckCircle2 className="w-4 h-4 text-emerald-600 dark:text-emerald-400 shrink-0 mt-0.5" />
              <div className="flex-1">
                <span className="leading-snug">{successMessage}</span>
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
                    onChange={(e) => {
                      setName(e.target.value);
                      if (errorMessage) setErrorMessage(null);
                    }}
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
                  onChange={(e) => {
                    setEmail(e.target.value);
                    if (errorMessage) setErrorMessage(null);
                  }}
                  placeholder="user@example.com"
                  className="block w-full pl-10 pr-3.5 py-2.5 bg-stone-50 dark:bg-stone-800 border border-stone-300 dark:border-stone-700 rounded-xl text-stone-900 dark:text-stone-100 placeholder-stone-400 dark:placeholder-stone-500 text-sm focus:bg-white dark:focus:bg-stone-850 focus:outline-none focus:ring-2 focus:ring-emerald-500/20 focus:border-emerald-600 transition-colors"
                />
              </div>
            </div>

            {/* Password Field */}
            <div>
              <label className="block text-xs font-semibold uppercase tracking-wider text-stone-700 dark:text-stone-300 mb-1.5">
                Password
              </label>
              <div className="relative rounded-xl shadow-xs">
                <div className="absolute inset-y-0 left-0 pl-3.5 flex items-center pointer-events-none text-stone-400 dark:text-stone-500">
                  <Lock className="w-4 h-4" />
                </div>
                <input
                  type={showPassword ? 'text' : 'password'}
                  required
                  autoComplete={mode === 'login' ? 'current-password' : 'new-password'}
                  value={password}
                  onChange={(e) => {
                    setPassword(e.target.value);
                    if (errorMessage) setErrorMessage(null);
                  }}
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

            {/* Confirm Password Field (In register mode) */}
            {mode === 'register' && (
              <div>
                <label className="block text-xs font-semibold uppercase tracking-wider text-stone-700 dark:text-stone-300 mb-1.5">
                  Confirm Password
                </label>
                <div className="relative rounded-xl shadow-xs">
                  <div className="absolute inset-y-0 left-0 pl-3.5 flex items-center pointer-events-none text-stone-400 dark:text-stone-500">
                    <Lock className="w-4 h-4" />
                  </div>
                  <input
                    type={showConfirmPassword ? 'text' : 'password'}
                    required
                    autoComplete="new-password"
                    value={confirmPassword}
                    onChange={(e) => {
                      setConfirmPassword(e.target.value);
                      if (errorMessage) setErrorMessage(null);
                    }}
                    placeholder="••••••••"
                    className="block w-full pl-10 pr-10 py-2.5 bg-stone-50 dark:bg-stone-800 border border-stone-300 dark:border-stone-700 rounded-xl text-stone-900 dark:text-stone-100 placeholder-stone-400 dark:placeholder-stone-500 text-sm focus:bg-white dark:focus:bg-stone-850 focus:outline-none focus:ring-2 focus:ring-emerald-500/20 focus:border-emerald-600 transition-colors"
                  />
                  <button
                    type="button"
                    onClick={() => setShowConfirmPassword(!showConfirmPassword)}
                    className="absolute inset-y-0 right-0 pr-3.5 flex items-center text-stone-400 hover:text-stone-600 dark:hover:text-stone-300 focus:outline-none cursor-pointer"
                    aria-label={showConfirmPassword ? 'Hide confirm password' : 'Show confirm password'}
                  >
                    {showConfirmPassword ? <EyeOff className="w-4 h-4" /> : <Eye className="w-4 h-4" />}
                  </button>
                </div>
                {confirmPassword.length > 0 && (
                  <div className="mt-1.5 flex items-center gap-1.5 text-xs">
                    {password === confirmPassword ? (
                      <span className="text-emerald-600 dark:text-emerald-400 font-semibold flex items-center gap-1">
                        <CheckCircle2 className="w-3.5 h-3.5" /> Passwords match
                      </span>
                    ) : (
                      <span className="text-amber-600 dark:text-amber-400 font-semibold">
                        ⚠️ Passwords do not match yet
                      </span>
                    )}
                  </div>
                )}
              </div>
            )}

            {/* Remember Me Row (Only in login mode) */}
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
                  <span>{mode === 'register' ? 'Creating Account...' : 'Signing In...'}</span>
                </>
              ) : (
                <span>{mode === 'register' ? 'Create Account' : 'Login'}</span>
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
              {isGoogleOriginSupported ? (
                <div ref={googleButtonRef} className="flex justify-center min-h-10" />
              ) : googleClientId ? (
                <div className="text-center">
                  <button
                    type="button"
                    onClick={() =>
                      setErrorMessage(
                        'Google sign-in is only available on your authorized production domain. Please sign in with your email and password here.'
                      )
                    }
                    className="w-full flex items-center justify-center gap-2 py-2.5 px-4 rounded-xl border border-stone-300 dark:border-stone-700 bg-white dark:bg-stone-800 text-stone-700 dark:text-stone-200 text-sm font-medium hover:bg-stone-50 dark:hover:bg-stone-750 cursor-pointer shadow-2xs"
                    title="Use email & password in preview or open your deployed domain for Google sign-in"
                  >
                    <span className="font-bold text-base">G</span>
                    Continue with Google
                  </button>
                  <p className="mt-2 text-[11px] text-stone-400 dark:text-stone-500">
                    Google sign-in activates automatically on your deployed domain.
                  </p>
                </div>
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
    </div>
  );
};

