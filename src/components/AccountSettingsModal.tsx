import React, { useState, useEffect } from 'react';
import {
  User as UserIcon,
  Lock,
  ShieldAlert,
  Eye,
  EyeOff,
  CheckCircle2,
  AlertCircle,
  LogOut,
  X,
  Trash2,
  PowerOff,
  Sparkles,
  KeyRound,
  Check,
  AlertTriangle,
  Loader2,
  Calendar,
  Flame,
  CheckSquare,
  Database,
} from 'lucide-react';
import { authenticatedFetch, setAuthToken } from '../utils/authClient';
import { User } from '../types';
import { DataBackupPanel } from './DataBackupPanel';
import {
  isGoogleSignInOriginSupported,
  loadGoogleIdentityScript,
  renderGoogleSignInButton,
  registerGoogleCredentialHandler,
} from '../utils/googleIdentity';

interface AccountSettingsModalProps {
  isOpen: boolean;
  onClose: () => void;
  user: User;
  authUser?: { email: string; userId: string; name?: string; role?: string; authProvider?: 'password' | 'google' } | null;
  onUpdateUserName?: (newName: string) => void;
  onLogout?: () => void;
  currentStreak?: number;
  totalCompletedCount?: number;
  activeHabitsCount?: number;
  onDataRestored?: () => void;
}

type TabType = 'profile' | 'password' | 'data' | 'danger';

export const AccountSettingsModal: React.FC<AccountSettingsModalProps> = ({
  isOpen,
  onClose,
  user,
  authUser,
  onUpdateUserName,
  onLogout,
  currentStreak = 0,
  totalCompletedCount = 0,
  activeHabitsCount = 0,
  onDataRestored,
}) => {
  const [activeTab, setActiveTab] = useState<TabType>('profile');

  // Profile update state
  const initialName = authUser?.name || user.name || 'User';
  const displayEmail = authUser?.email || user.email || 'user@example.com';
  const [displayName, setDisplayName] = useState(initialName);
  const [isUpdatingName, setIsUpdatingName] = useState(false);
  const [nameMessage, setNameMessage] = useState<{ type: 'success' | 'error'; text: string } | null>(null);

  // Password update state
  const [currentPassword, setCurrentPassword] = useState('');
  const [newPassword, setNewPassword] = useState('');
  const [confirmPassword, setConfirmPassword] = useState('');
  const [showCurrentPassword, setShowCurrentPassword] = useState(false);
  const [showNewPassword, setShowNewPassword] = useState(false);
  const [showConfirmPassword, setShowConfirmPassword] = useState(false);
  const [isUpdatingPassword, setIsUpdatingPassword] = useState(false);
  const [passwordMessage, setPasswordMessage] = useState<{ type: 'success' | 'error'; text: string } | null>(null);

  // Deactivate state
  const [isDeactivating, setIsDeactivating] = useState(false);
  const [showDeactivateConfirm, setShowDeactivateConfirm] = useState(false);
  const [deactivateError, setDeactivateError] = useState<string | null>(null);

  // Delete state
  const [deleteConfirmText, setDeleteConfirmText] = useState('');
  const [deletePassword, setDeletePassword] = useState('');
  const [deleteGoogleCredential, setDeleteGoogleCredential] = useState<string | null>(null);
  const [isDeleting, setIsDeleting] = useState(false);
  const [deleteError, setDeleteError] = useState<string | null>(null);
  const [showDeleteConfirm, setShowDeleteConfirm] = useState(false);
  const googleDeleteBtnRef = React.useRef<HTMLDivElement | null>(null);
  const isGoogleOnlyAccount = authUser?.authProvider === 'google';
  const googleClientId = (import.meta as any).env?.VITE_GOOGLE_CLIENT_ID as string | undefined;

  // Sync profile name and clear sensitive/transient form state on modal close or tab change
  useEffect(() => {
    if (isOpen) {
      setDisplayName(initialName);
    } else {
      setCurrentPassword('');
      setNewPassword('');
      setConfirmPassword('');
      setShowCurrentPassword(false);
      setShowNewPassword(false);
      setShowConfirmPassword(false);
      setPasswordMessage(null);
      setNameMessage(null);
      setDeleteError(null);
      setDeleteConfirmText('');
      setDeletePassword('');
      setDeleteGoogleCredential(null);
      setShowDeleteConfirm(false);
      setShowDeactivateConfirm(false);
      setDeactivateError(null);
    }
  }, [isOpen, initialName]);

  useEffect(() => {
    if (!showDeleteConfirm || !isGoogleOnlyAccount || !googleClientId || !googleDeleteBtnRef.current) {
      return;
    }
    if (!isGoogleSignInOriginSupported()) return;
    let cancelled = false;
    const unregister = registerGoogleCredentialHandler((credential: string) => {
      if (!cancelled) {
        setDeleteGoogleCredential(credential);
        setDeleteError(null);
      }
    });
    loadGoogleIdentityScript()
      .then(() => {
        if (!cancelled && googleDeleteBtnRef.current) {
          renderGoogleSignInButton(googleClientId, googleDeleteBtnRef.current, {
            text: 'continue_with',
            width: 260,
          });
        }
      })
      .catch(() => {
        if (!cancelled) {
          setDeleteError('Unable to load Google verification. Please try again.');
        }
      });
    return () => {
      cancelled = true;
      unregister();
    };
  }, [showDeleteConfirm, isGoogleOnlyAccount, googleClientId]);

  useEffect(() => {
    if (activeTab !== 'password') {
      setCurrentPassword('');
      setNewPassword('');
      setConfirmPassword('');
      setShowCurrentPassword(false);
      setShowNewPassword(false);
      setShowConfirmPassword(false);
      setPasswordMessage(null);
    }
  }, [activeTab]);

  if (!isOpen) return null;

  const newPasswordByteLength = new TextEncoder().encode(newPassword).length;
  const isNewPasswordMinLength = newPassword.length >= 6 && newPassword.trim().length > 0;
  const isNewPasswordWithinMax = newPasswordByteLength <= 72;
  const isSameAsCurrent = Boolean(currentPassword && newPassword && newPassword === currentPassword);
  const doPasswordsMatch = Boolean(newPassword && confirmPassword && newPassword === confirmPassword);
  const hasConfirmMismatch = Boolean(confirmPassword.length > 0 && newPassword !== confirmPassword);
  const isPasswordFormValid = Boolean(
    currentPassword && isNewPasswordMinLength && isNewPasswordWithinMax && !isSameAsCurrent && doPasswordsMatch
  );

  const initials = displayName
    .trim()
    .split(/\s+/)
    .slice(0, 2)
    .map((p) => p[0]?.toUpperCase() || '')
    .join('') || 'U';

  // Handle Display Name Update
  const handleUpdateName = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!displayName.trim()) {
      setNameMessage({ type: 'error', text: 'Name cannot be empty.' });
      return;
    }

    setIsUpdatingName(true);
    setNameMessage(null);

    try {
      const res = await authenticatedFetch('/api/auth/profile', {
        method: 'PUT',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ name: displayName.trim() }),
      });
      const data = await res.json();

      if (!res.ok || !data.success) {
        setNameMessage({ type: 'error', text: data.error || 'Failed to update name.' });
      } else {
        setNameMessage({ type: 'success', text: 'Display name updated successfully!' });
        if (data.token) {
          setAuthToken(data.token);
        }
        if (onUpdateUserName) {
          onUpdateUserName(displayName.trim());
        }
      }
    } catch {
      setNameMessage({ type: 'error', text: 'Network error. Please try again.' });
    } finally {
      setIsUpdatingName(false);
    }
  };

  // Handle Password Update
  const handleUpdatePassword = async (e: React.FormEvent) => {
    e.preventDefault();
    setPasswordMessage(null);

    if (!currentPassword) {
      setPasswordMessage({ type: 'error', text: 'Please enter your current password.' });
      return;
    }
    if (newPassword.length < 6) {
      setPasswordMessage({ type: 'error', text: 'New password must be at least 6 characters long.' });
      return;
    }
    if (newPassword.trim().length === 0) {
      setPasswordMessage({ type: 'error', text: 'New password cannot consist of spaces only.' });
      return;
    }
    if (newPasswordByteLength > 72) {
      setPasswordMessage({ type: 'error', text: 'New password must be 72 characters or fewer.' });
      return;
    }
    if (newPassword === currentPassword) {
      setPasswordMessage({
        type: 'error',
        text: 'New password must be different from your current password.',
      });
      return;
    }
    if (!confirmPassword) {
      setPasswordMessage({ type: 'error', text: 'Please confirm your new password.' });
      return;
    }
    if (newPassword !== confirmPassword) {
      setPasswordMessage({ type: 'error', text: 'New password and confirmation do not match.' });
      return;
    }

    setIsUpdatingPassword(true);

    try {
      const res = await authenticatedFetch('/api/auth/change-password', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ currentPassword, newPassword, confirmPassword }),
      });
      const data = await res.json().catch(() => ({}));

      if (!res.ok || !data.success) {
        setPasswordMessage({ type: 'error', text: data.error || 'Failed to update password.' });
      } else {
        if (data.token) {
          setAuthToken(data.token);
        }
        setPasswordMessage({
          type: 'success',
          text: 'Password updated successfully! Your account is now secured with the new password.',
        });
        setCurrentPassword('');
        setNewPassword('');
        setConfirmPassword('');
        setShowCurrentPassword(false);
        setShowNewPassword(false);
        setShowConfirmPassword(false);
      }
    } catch {
      setPasswordMessage({ type: 'error', text: 'Network error while updating password.' });
    } finally {
      setIsUpdatingPassword(false);
    }
  };

  // Handle Account Deactivation
  const handleDeactivate = async () => {
    setIsDeactivating(true);
    setDeactivateError(null);
    try {
      const res = await authenticatedFetch('/api/auth/deactivate', {
        method: 'POST',
      });
      const data = await res.json();
      if (res.ok && data.success) {
        if (onLogout) {
          onLogout();
        } else {
          window.location.reload();
        }
      } else {
        setDeactivateError(data.error || 'Could not deactivate account.');
      }
    } catch {
      setDeactivateError('Network error during account deactivation.');
    } finally {
      setIsDeactivating(false);
    }
  };

  // Handle Permanent Account Deletion
  const handleDeleteAccount = async () => {
    if (deleteConfirmText.trim().toUpperCase() !== 'DELETE') {
      setDeleteError('Please type DELETE to confirm permanent deletion.');
      return;
    }
    if (isGoogleOnlyAccount) {
      if (!deleteGoogleCredential) {
        setDeleteError('Please complete fresh Google verification before deleting your account.');
        return;
      }
    } else if (!deletePassword) {
      setDeleteError('Please enter your current password to confirm permanent deletion.');
      return;
    }

    setIsDeleting(true);
    setDeleteError(null);

    try {
      const payload = isGoogleOnlyAccount
        ? { googleCredential: deleteGoogleCredential }
        : { password: deletePassword };
      const res = await authenticatedFetch('/api/auth/account', {
        method: 'DELETE',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify(payload),
      });
      const data = await res.json();

      if (!res.ok || !data.success) {
        setDeleteError(data.error || 'Failed to delete account.');
      } else {
        localStorage.clear();
        if (onLogout) {
          onLogout();
        } else {
          window.location.reload();
        }
      }
    } catch {
      setDeleteError('Network error while deleting account.');
    } finally {
      setIsDeleting(false);
    }
  };

  return (
    <div
      id="account-settings-modal"
      className="fixed inset-0 z-50 flex items-center justify-center p-3 sm:p-4 bg-stone-950/80 backdrop-blur-md animate-in fade-in duration-200"
      onClick={onClose}
      role="dialog"
      aria-label="Account & Profile Settings"
    >
      <div
        id="account-settings-card"
        onClick={(e) => e.stopPropagation()}
        className="relative bg-white dark:bg-stone-900 text-stone-900 dark:text-stone-100 rounded-3xl border border-stone-200 dark:border-stone-800 shadow-2xl max-w-xl w-full flex flex-col max-h-[92vh] overflow-hidden animate-in zoom-in-95 duration-200"
      >
        {/* Top Header */}
        <div className="flex items-center justify-between px-5 sm:px-6 py-4 border-b border-stone-200/80 dark:border-stone-800 shrink-0 bg-stone-50/60 dark:bg-stone-900/60">
          <div className="flex items-center space-x-3">
            <div className="w-10 h-10 rounded-2xl bg-emerald-100 dark:bg-emerald-950/60 text-emerald-800 dark:text-emerald-300 flex items-center justify-center border border-emerald-300 dark:border-emerald-800 font-bold text-sm">
              {initials}
            </div>
            <div>
              <h2 className="text-base sm:text-lg font-black tracking-tight text-stone-900 dark:text-stone-100 leading-none">
                Account &amp; Security Settings
              </h2>
              <p className="text-xs text-stone-500 dark:text-stone-400 mt-1">
                Manage profile, credentials &amp; account status
              </p>
            </div>
          </div>

          <button
            id="close-account-settings-btn"
            type="button"
            onClick={onClose}
            className="p-2 text-stone-400 hover:text-stone-700 dark:hover:text-stone-200 hover:bg-stone-200/60 dark:hover:bg-stone-800 rounded-xl transition-colors cursor-pointer"
            title="Close"
          >
            <X className="w-5 h-5" />
          </button>
        </div>

        {/* Tab Navigation */}
        <div className="flex items-center overflow-x-auto no-scrollbar border-b border-stone-200 dark:border-stone-800 px-3 sm:px-6 bg-stone-50/30 dark:bg-stone-900/30 shrink-0 text-xs font-semibold gap-1">
          <button
            id="tab-profile-overview"
            type="button"
            onClick={() => setActiveTab('profile')}
            className={`py-3 px-3 sm:px-3.5 border-b-2 flex items-center space-x-1.5 transition-all cursor-pointer whitespace-nowrap shrink-0 ${
              activeTab === 'profile'
                ? 'border-emerald-500 text-emerald-600 dark:text-emerald-400 font-bold'
                : 'border-transparent text-stone-600 dark:text-stone-400 hover:text-stone-900 dark:hover:text-white'
            }`}
          >
            <UserIcon className="w-3.5 h-3.5" />
            <span>Profile &amp; Info</span>
          </button>

          <button
            id="tab-password-security"
            type="button"
            onClick={() => setActiveTab('password')}
            className={`py-3 px-3 sm:px-3.5 border-b-2 flex items-center space-x-1.5 transition-all cursor-pointer whitespace-nowrap shrink-0 ${
              activeTab === 'password'
                ? 'border-emerald-500 text-emerald-600 dark:text-emerald-400 font-bold'
                : 'border-transparent text-stone-600 dark:text-stone-400 hover:text-stone-900 dark:hover:text-white'
            }`}
          >
            <Lock className="w-3.5 h-3.5" />
            <span>Update Password</span>
          </button>

          <button
            id="tab-data-backup"
            type="button"
            onClick={() => setActiveTab('data')}
            className={`py-3 px-3 sm:px-3.5 border-b-2 flex items-center space-x-1.5 transition-all cursor-pointer whitespace-nowrap shrink-0 ${
              activeTab === 'data'
                ? 'border-emerald-500 text-emerald-600 dark:text-emerald-400 font-bold'
                : 'border-transparent text-stone-600 dark:text-stone-400 hover:text-stone-900 dark:hover:text-white'
            }`}
          >
            <Database className="w-3.5 h-3.5" />
            <span>Data &amp; Backup</span>
          </button>

          <button
            id="tab-account-management"
            type="button"
            onClick={() => setActiveTab('danger')}
            className={`py-3 px-3 sm:px-3.5 border-b-2 flex items-center space-x-1.5 transition-all cursor-pointer whitespace-nowrap shrink-0 ${
              activeTab === 'danger'
                ? 'border-rose-500 text-rose-600 dark:text-rose-400 font-bold'
                : 'border-transparent text-stone-600 dark:text-stone-400 hover:text-rose-600 dark:hover:text-rose-400'
            }`}
          >
            <ShieldAlert className="w-3.5 h-3.5" />
            <span>Account Management</span>
          </button>
        </div>

        {/* Modal Scrollable Body */}
        <div className="flex-1 overflow-y-auto p-5 sm:p-6 space-y-5">
          {/* ============================================================= */}
          {/* TAB 1: Profile & Identity Overview                            */}
          {/* ============================================================= */}
          {activeTab === 'profile' && (
            <div className="space-y-5">
              {/* Profile Card Banner */}
              <div className="p-4 rounded-2xl bg-stone-100/70 dark:bg-stone-850 border border-stone-200/80 dark:border-stone-800 flex items-center gap-4">
                <div className="w-16 h-16 rounded-2xl bg-gradient-to-tr from-stone-900 to-stone-700 dark:from-emerald-900 dark:to-teal-800 text-white flex items-center justify-center font-black text-2xl shadow-md border-2 border-emerald-500/30 shrink-0">
                  {initials}
                </div>
                <div className="min-w-0 flex-1">
                  <div className="flex items-center space-x-2 flex-wrap gap-y-1">
                    <h3 className="text-base font-extrabold text-stone-900 dark:text-stone-100 truncate">
                      {displayName}
                    </h3>
                    <span className="px-2 py-0.5 rounded-full text-[10px] font-bold bg-emerald-100 dark:bg-emerald-950/80 text-emerald-800 dark:text-emerald-300 border border-emerald-300 dark:border-emerald-800 flex items-center space-x-1">
                      <span className="w-1.5 h-1.5 rounded-full bg-emerald-500 animate-pulse" />
                      <span>Active Account</span>
                    </span>
                  </div>
                  <p className="text-xs text-stone-500 dark:text-stone-400 truncate mt-0.5">
                    {displayEmail}
                  </p>
                  <div className="flex items-center space-x-3 text-[11px] text-stone-400 dark:text-stone-500 mt-2">
                    <span className="flex items-center space-x-1">
                      <Calendar className="w-3 h-3 text-stone-400" />
                      <span>Member since {user.createdAt ? user.createdAt.split('T')[0] : '2026'}</span>
                    </span>
                  </div>
                </div>
              </div>

              {/* Quick Workspace Stats */}
              <div className="grid grid-cols-3 gap-2 sm:gap-3 text-center">
                <div className="p-3 rounded-2xl bg-stone-50 dark:bg-stone-850/60 border border-stone-200/60 dark:border-stone-800">
                  <div className="flex items-center justify-center space-x-1 text-orange-500">
                    <Flame className="w-3.5 h-3.5 fill-orange-500" />
                    <span className="text-base font-black font-mono">{currentStreak}d</span>
                  </div>
                  <p className="text-[10px] text-stone-500 dark:text-stone-400 mt-0.5 font-medium">Current Streak</p>
                </div>

                <div className="p-3 rounded-2xl bg-stone-50 dark:bg-stone-850/60 border border-stone-200/60 dark:border-stone-800">
                  <div className="flex items-center justify-center space-x-1 text-emerald-500">
                    <CheckSquare className="w-3.5 h-3.5" />
                    <span className="text-base font-black font-mono">{totalCompletedCount}</span>
                  </div>
                  <p className="text-[10px] text-stone-500 dark:text-stone-400 mt-0.5 font-medium">Tasks Logged</p>
                </div>

                <div className="p-3 rounded-2xl bg-stone-50 dark:bg-stone-850/60 border border-stone-200/60 dark:border-stone-800">
                  <div className="flex items-center justify-center space-x-1 text-indigo-500">
                    <Sparkles className="w-3.5 h-3.5" />
                    <span className="text-base font-black font-mono">{activeHabitsCount}</span>
                  </div>
                  <p className="text-[10px] text-stone-500 dark:text-stone-400 mt-0.5 font-medium">Active Habits</p>
                </div>
              </div>

              {/* Update Name Form */}
              <form onSubmit={handleUpdateName} className="space-y-3 pt-1">
                <label className="block text-xs font-bold text-stone-700 dark:text-stone-300">
                  Display Name
                </label>
                <div className="flex gap-2">
                  <input
                    id="update-name-input"
                    type="text"
                    required
                    value={displayName}
                    onChange={(e) => setDisplayName(e.target.value)}
                    placeholder="Enter your name"
                    className="flex-1 px-3.5 py-2.5 rounded-xl border border-stone-300 dark:border-stone-700 bg-white dark:bg-stone-800 text-stone-900 dark:text-stone-100 text-sm focus:outline-none focus:ring-2 focus:ring-emerald-500"
                  />
                  <button
                    id="save-profile-name-btn"
                    type="submit"
                    disabled={isUpdatingName || !displayName.trim() || displayName === initialName}
                    className="px-4 py-2.5 rounded-xl bg-stone-900 hover:bg-stone-800 dark:bg-stone-100 dark:hover:bg-white dark:text-stone-900 text-white font-bold text-xs flex items-center space-x-1.5 transition-all disabled:opacity-50 cursor-pointer shrink-0 shadow-xs"
                  >
                    {isUpdatingName ? (
                      <Loader2 className="w-3.5 h-3.5 animate-spin" />
                    ) : (
                      <Check className="w-3.5 h-3.5" />
                    )}
                    <span>Save Name</span>
                  </button>
                </div>

                {nameMessage && (
                  <div
                    className={`p-3 rounded-xl text-xs flex items-center space-x-2 ${
                      nameMessage.type === 'success'
                        ? 'bg-emerald-50 dark:bg-emerald-950/40 text-emerald-800 dark:text-emerald-300 border border-emerald-300 dark:border-emerald-800'
                        : 'bg-rose-50 dark:bg-rose-950/40 text-rose-800 dark:text-rose-300 border border-rose-300 dark:border-rose-800'
                    }`}
                  >
                    {nameMessage.type === 'success' ? (
                      <CheckCircle2 className="w-4 h-4 text-emerald-500 shrink-0" />
                    ) : (
                      <AlertCircle className="w-4 h-4 text-rose-500 shrink-0" />
                    )}
                    <span>{nameMessage.text}</span>
                  </div>
                )}
              </form>
            </div>
          )}

          {/* ============================================================= */}
          {/* TAB 2: Update Current Password                                */}
          {/* ============================================================= */}
          {activeTab === 'password' && (
            <form onSubmit={handleUpdatePassword} noValidate className="space-y-4">
              {/* Hidden username hint so browser password managers associate autofill/updates with this account */}
              <input
                type="email"
                name="username"
                autoComplete="username"
                value={displayEmail}
                readOnly
                tabIndex={-1}
                aria-hidden="true"
                className="sr-only"
              />

              <div className="bg-stone-50 dark:bg-stone-850 p-3.5 rounded-2xl border border-stone-200/80 dark:border-stone-800 text-xs text-stone-600 dark:text-stone-400 flex items-start space-x-2.5">
                <KeyRound className="w-4 h-4 text-emerald-500 shrink-0 mt-0.5" />
                <p>
                  To change your password, enter your current password followed by your desired new password (minimum 6 characters).
                </p>
              </div>

              {passwordMessage && (
                <div
                  role="alert"
                  className={`p-3 rounded-xl text-xs flex items-center space-x-2 ${
                    passwordMessage.type === 'success'
                      ? 'bg-emerald-50 dark:bg-emerald-950/40 text-emerald-800 dark:text-emerald-300 border border-emerald-300 dark:border-emerald-800'
                      : 'bg-rose-50 dark:bg-rose-950/40 text-rose-800 dark:text-rose-300 border border-rose-300 dark:border-rose-800'
                  }`}
                >
                  {passwordMessage.type === 'success' ? (
                    <CheckCircle2 className="w-4 h-4 text-emerald-500 shrink-0" />
                  ) : (
                    <AlertCircle className="w-4 h-4 text-rose-500 shrink-0" />
                  )}
                  <span>{passwordMessage.text}</span>
                </div>
              )}

              {/* 1. Current Password */}
              <div className="space-y-1.5">
                <label
                  htmlFor="current-password-input"
                  className="block text-xs font-bold text-stone-700 dark:text-stone-300"
                >
                  Current Password <span className="text-rose-500">*</span>
                </label>
                <div className="relative">
                  <input
                    id="current-password-input"
                    name="currentPassword"
                    type={showCurrentPassword ? 'text' : 'password'}
                    autoComplete="current-password"
                    required
                    value={currentPassword}
                    onChange={(e) => {
                      setCurrentPassword(e.target.value);
                      if (passwordMessage) setPasswordMessage(null);
                    }}
                    placeholder="Enter current password"
                    className="w-full pl-3.5 pr-10 py-2.5 rounded-xl border border-stone-300 dark:border-stone-700 bg-white dark:bg-stone-800 text-stone-900 dark:text-stone-100 text-sm focus:outline-none focus:ring-2 focus:ring-emerald-500"
                  />
                  <button
                    type="button"
                    tabIndex={-1}
                    aria-label={showCurrentPassword ? 'Hide current password' : 'Show current password'}
                    onClick={() => setShowCurrentPassword(!showCurrentPassword)}
                    className="absolute right-3 top-1/2 -translate-y-1/2 text-stone-400 hover:text-stone-600 dark:hover:text-stone-300 p-1 cursor-pointer"
                    title={showCurrentPassword ? 'Hide password' : 'Show password'}
                  >
                    {showCurrentPassword ? <EyeOff className="w-4 h-4" /> : <Eye className="w-4 h-4" />}
                  </button>
                </div>
              </div>

              {/* 2. New Password */}
              <div className="space-y-1.5">
                <label
                  htmlFor="new-password-input"
                  className="block text-xs font-bold text-stone-700 dark:text-stone-300"
                >
                  New Password <span className="text-rose-500">*</span>
                </label>
                <div className="relative">
                  <input
                    id="new-password-input"
                    name="newPassword"
                    type={showNewPassword ? 'text' : 'password'}
                    autoComplete="new-password"
                    required
                    minLength={6}
                    maxLength={72}
                    value={newPassword}
                    onChange={(e) => {
                      setNewPassword(e.target.value);
                      if (passwordMessage) setPasswordMessage(null);
                    }}
                    placeholder="Create new password (min. 6 characters)"
                    className={`w-full pl-3.5 pr-10 py-2.5 rounded-xl border bg-white dark:bg-stone-800 text-stone-900 dark:text-stone-100 text-sm focus:outline-none focus:ring-2 ${
                      isSameAsCurrent || !isNewPasswordWithinMax
                        ? 'border-rose-400 dark:border-rose-600 focus:ring-rose-500'
                        : 'border-stone-300 dark:border-stone-700 focus:ring-emerald-500'
                    }`}
                  />
                  <button
                    type="button"
                    tabIndex={-1}
                    aria-label={showNewPassword ? 'Hide new password' : 'Show new password'}
                    onClick={() => setShowNewPassword(!showNewPassword)}
                    className="absolute right-3 top-1/2 -translate-y-1/2 text-stone-400 hover:text-stone-600 dark:hover:text-stone-300 p-1 cursor-pointer"
                    title={showNewPassword ? 'Hide password' : 'Show password'}
                  >
                    {showNewPassword ? <EyeOff className="w-4 h-4" /> : <Eye className="w-4 h-4" />}
                  </button>
                </div>
                {isSameAsCurrent && (
                  <p className="text-[11px] font-medium text-rose-600 dark:text-rose-400">
                    New password must be different from your current password.
                  </p>
                )}
                {!isNewPasswordWithinMax && (
                  <p className="text-[11px] font-medium text-rose-600 dark:text-rose-400">
                    New password must be 72 characters or fewer.
                  </p>
                )}
              </div>

              {/* 3. Confirm New Password */}
              <div className="space-y-1.5">
                <label
                  htmlFor="confirm-new-password-input"
                  className="block text-xs font-bold text-stone-700 dark:text-stone-300"
                >
                  Confirm New Password <span className="text-rose-500">*</span>
                </label>
                <div className="relative">
                  <input
                    id="confirm-new-password-input"
                    name="confirmNewPassword"
                    type={showConfirmPassword ? 'text' : 'password'}
                    autoComplete="new-password"
                    required
                    minLength={6}
                    maxLength={72}
                    value={confirmPassword}
                    onChange={(e) => {
                      setConfirmPassword(e.target.value);
                      if (passwordMessage) setPasswordMessage(null);
                    }}
                    placeholder="Repeat new password"
                    aria-invalid={hasConfirmMismatch}
                    className={`w-full pl-3.5 pr-10 py-2.5 rounded-xl border bg-white dark:bg-stone-800 text-stone-900 dark:text-stone-100 text-sm focus:outline-none focus:ring-2 ${
                      hasConfirmMismatch
                        ? 'border-rose-400 dark:border-rose-600 focus:ring-rose-500'
                        : doPasswordsMatch
                        ? 'border-emerald-400 dark:border-emerald-600 focus:ring-emerald-500'
                        : 'border-stone-300 dark:border-stone-700 focus:ring-emerald-500'
                    }`}
                  />
                  <button
                    type="button"
                    tabIndex={-1}
                    aria-label={showConfirmPassword ? 'Hide confirm password' : 'Show confirm password'}
                    onClick={() => setShowConfirmPassword(!showConfirmPassword)}
                    className="absolute right-3 top-1/2 -translate-y-1/2 text-stone-400 hover:text-stone-600 dark:hover:text-stone-300 p-1 cursor-pointer"
                    title={showConfirmPassword ? 'Hide password' : 'Show password'}
                  >
                    {showConfirmPassword ? <EyeOff className="w-4 h-4" /> : <Eye className="w-4 h-4" />}
                  </button>
                </div>
                {hasConfirmMismatch && (
                  <p className="text-[11px] font-medium text-rose-600 dark:text-rose-400">
                    Passwords do not match.
                  </p>
                )}
              </div>

              {/* Validation helper checklist */}
              <div className="text-[11px] space-y-1 text-stone-500 dark:text-stone-400 pt-1">
                <div className="flex items-center space-x-1.5">
                  <span
                    className={
                      isNewPasswordMinLength && isNewPasswordWithinMax
                        ? 'text-emerald-500 font-bold'
                        : newPassword.length > 0 && !isNewPasswordWithinMax
                        ? 'text-rose-500 font-bold'
                        : 'text-stone-400'
                    }
                  >
                    {isNewPasswordMinLength && isNewPasswordWithinMax
                      ? '✓'
                      : newPassword.length > 0 && !isNewPasswordWithinMax
                      ? '✗'
                      : '•'}
                  </span>
                  <span className={isNewPasswordMinLength && isNewPasswordWithinMax ? 'text-emerald-600 dark:text-emerald-400' : ''}>
                    Minimum 6 characters (not spaces only)
                  </span>
                </div>
                <div className="flex items-center space-x-1.5">
                  <span
                    className={
                      isSameAsCurrent
                        ? 'text-rose-500 font-bold'
                        : newPassword.length > 0 && currentPassword.length > 0
                        ? 'text-emerald-500 font-bold'
                        : 'text-stone-400'
                    }
                  >
                    {isSameAsCurrent ? '✗' : newPassword.length > 0 && currentPassword.length > 0 ? '✓' : '•'}
                  </span>
                  <span
                    className={
                      isSameAsCurrent
                        ? 'text-rose-600 dark:text-rose-400 font-medium'
                        : newPassword.length > 0 && currentPassword.length > 0
                        ? 'text-emerald-600 dark:text-emerald-400'
                        : ''
                    }
                  >
                    Different from current password
                  </span>
                </div>
                <div className="flex items-center space-x-1.5">
                  <span
                    className={
                      doPasswordsMatch
                        ? 'text-emerald-500 font-bold'
                        : hasConfirmMismatch
                        ? 'text-rose-500 font-bold'
                        : 'text-stone-400'
                    }
                  >
                    {doPasswordsMatch ? '✓' : hasConfirmMismatch ? '✗' : '•'}
                  </span>
                  <span
                    className={
                      doPasswordsMatch
                        ? 'text-emerald-600 dark:text-emerald-400'
                        : hasConfirmMismatch
                        ? 'text-rose-600 dark:text-rose-400 font-medium'
                        : ''
                    }
                  >
                    {hasConfirmMismatch ? 'Passwords do not match' : 'Passwords must match'}
                  </span>
                </div>
              </div>

              <button
                id="submit-change-password-btn"
                type="submit"
                disabled={isUpdatingPassword}
                className={`w-full py-3 px-4 rounded-xl font-bold text-xs flex items-center justify-center space-x-2 transition-all disabled:opacity-60 disabled:cursor-not-allowed cursor-pointer ${
                  isPasswordFormValid
                    ? 'bg-emerald-600 hover:bg-emerald-500 text-white shadow-md shadow-emerald-600/20'
                    : 'bg-emerald-600/60 hover:bg-emerald-600/75 text-white'
                }`}
              >
                {isUpdatingPassword ? (
                  <>
                    <Loader2 className="w-4 h-4 animate-spin" />
                    <span>Verifying &amp; Updating...</span>
                  </>
                ) : (
                  <>
                    <Lock className="w-4 h-4" />
                    <span>Update Password</span>
                  </>
                )}
              </button>
            </form>
          )}

          {/* ============================================================= */}
          {/* TAB 3: Account Management (Deactivate & Delete)               */}
          {/* ============================================================= */}
          {/* ============================================================= */}
          {/* TAB 3: Data Export & Safe Merge Backup Restore                */}
          {/* ============================================================= */}
          {activeTab === 'data' && (
            <DataBackupPanel
              user={{
                id: authUser?.userId || user.id,
                email: displayEmail,
                name: displayName,
              }}
              onRestoreComplete={onDataRestored}
            />
          )}

          {activeTab === 'danger' && (
            <div className="space-y-6">
              {/* Option 1: Deactivate Account */}
              <div className="p-4 rounded-2xl bg-amber-50/70 dark:bg-amber-950/20 border border-amber-200 dark:border-amber-800/60 space-y-3">
                <div className="flex items-start space-x-3">
                  <div className="p-2 rounded-xl bg-amber-100 dark:bg-amber-900/40 text-amber-800 dark:text-amber-300 shrink-0">
                    <PowerOff className="w-4 h-4" />
                  </div>
                  <div className="space-y-1">
                    <h4 className="text-sm font-bold text-amber-950 dark:text-amber-200">
                      Deactivate Account (Temporary)
                    </h4>
                    <p className="text-xs text-amber-900/80 dark:text-amber-300/80 leading-relaxed">
                      Temporarily freeze your account. Your streaks, completed habits, and history are preserved. You will be signed out, and you can reactivate anytime simply by logging back in.
                    </p>
                  </div>
                </div>

                {!showDeactivateConfirm ? (
                  <button
                    id="prompt-deactivate-btn"
                    type="button"
                    onClick={() => setShowDeactivateConfirm(true)}
                    className="py-2 px-3.5 rounded-xl bg-white dark:bg-stone-850 text-amber-800 dark:text-amber-300 font-bold text-xs border border-amber-300 dark:border-amber-700 hover:bg-amber-100 dark:hover:bg-amber-900/40 transition-colors cursor-pointer"
                  >
                    Deactivate My Account
                  </button>
                ) : (
                  <div className="p-3 bg-amber-100/70 dark:bg-amber-900/40 rounded-xl space-y-2 border border-amber-300 dark:border-amber-700">
                    <p className="text-xs font-bold text-amber-950 dark:text-amber-200">
                      Are you sure you want to deactivate your account now?
                    </p>
                    {deactivateError && (
                      <div className="p-2.5 rounded-lg bg-rose-50 dark:bg-rose-950/40 border border-rose-200 dark:border-rose-800/70 text-xs font-medium text-rose-700 dark:text-rose-300">
                        {deactivateError}
                      </div>
                    )}
                    <div className="flex items-center space-x-2">
                      <button
                        id="confirm-deactivate-btn"
                        type="button"
                        onClick={handleDeactivate}
                        disabled={isDeactivating}
                        className="py-1.5 px-3 rounded-lg bg-amber-600 hover:bg-amber-700 text-white font-bold text-xs transition-colors cursor-pointer flex items-center space-x-1"
                      >
                        {isDeactivating && <Loader2 className="w-3 h-3 animate-spin" />}
                        <span>Yes, Deactivate</span>
                      </button>
                      <button
                        type="button"
                        onClick={() => setShowDeactivateConfirm(false)}
                        className="py-1.5 px-3 rounded-lg bg-stone-200 dark:bg-stone-800 text-stone-800 dark:text-stone-200 font-semibold text-xs cursor-pointer"
                      >
                        Cancel
                      </button>
                    </div>
                  </div>
                )}
              </div>

              {/* Option 2: Delete Account Permanently */}
              <div className="p-4 rounded-2xl bg-rose-50/70 dark:bg-rose-950/20 border border-rose-200 dark:border-rose-900/60 space-y-3">
                <div className="flex items-start space-x-3">
                  <div className="p-2 rounded-xl bg-rose-100 dark:bg-rose-900/40 text-rose-700 dark:text-rose-300 shrink-0">
                    <Trash2 className="w-4 h-4" />
                  </div>
                  <div className="space-y-1">
                    <h4 className="text-sm font-bold text-rose-950 dark:text-rose-200">
                      Delete Account Permanently
                    </h4>
                    <p className="text-xs text-rose-900/80 dark:text-rose-300/80 leading-relaxed">
                      Permanently erase your account, all task records, habit histories, revision schedules, and custom settings. This action is <strong>irreversible</strong>.
                    </p>
                  </div>
                </div>

                {deleteError && (
                  <div className="p-2.5 rounded-xl text-xs bg-rose-100 dark:bg-rose-900/50 text-rose-900 dark:text-rose-200 border border-rose-300 dark:border-rose-800 flex items-center space-x-1.5">
                    <AlertTriangle className="w-4 h-4 shrink-0 text-rose-600" />
                    <span>{deleteError}</span>
                  </div>
                )}

                {!showDeleteConfirm ? (
                  <button
                    id="prompt-delete-account-btn"
                    type="button"
                    onClick={() => setShowDeleteConfirm(true)}
                    className="py-2 px-3.5 rounded-xl bg-white dark:bg-stone-850 text-rose-700 dark:text-rose-300 font-bold text-xs border border-rose-300 dark:border-rose-800 hover:bg-rose-100 dark:hover:bg-rose-950/50 transition-colors cursor-pointer"
                  >
                    Delete Account Permanently...
                  </button>
                ) : (
                  <div className="p-3.5 bg-rose-100/70 dark:bg-rose-950/50 rounded-xl space-y-3 border border-rose-300 dark:border-rose-800">
                    <p className="text-xs font-bold text-rose-950 dark:text-rose-200">
                      To confirm permanent deletion, type <code className="px-1.5 py-0.5 rounded bg-white dark:bg-stone-900 text-rose-600 font-mono font-bold">DELETE</code> below:
                    </p>
                    <input
                      id="confirm-delete-phrase-input"
                      type="text"
                      value={deleteConfirmText}
                      onChange={(e) => setDeleteConfirmText(e.target.value)}
                      placeholder="Type DELETE"
                      className="w-full px-3 py-2 bg-white dark:bg-stone-900 border border-rose-300 dark:border-rose-800 rounded-lg text-sm text-stone-900 dark:text-stone-100 font-mono focus:outline-none focus:ring-2 focus:ring-rose-500"
                    />

                    {isGoogleOnlyAccount ? (
                      <div className="space-y-2">
                        <p className="text-xs font-bold text-rose-950 dark:text-rose-200">
                          Re-verify your identity with Google to confirm deletion:
                        </p>
                        {deleteGoogleCredential ? (
                          <div className="flex items-center space-x-1.5 text-xs font-semibold text-emerald-700 dark:text-emerald-400">
                            <CheckCircle2 className="w-4 h-4" />
                            <span>Google identity freshly verified.</span>
                          </div>
                        ) : (
                          <div ref={googleDeleteBtnRef} className="min-h-[40px]" />
                        )}
                      </div>
                    ) : (
                      <div className="space-y-1.5">
                        <label
                          htmlFor="confirm-delete-password-input"
                          className="block text-xs font-bold text-rose-950 dark:text-rose-200"
                        >
                          Enter your current password:
                        </label>
                        <input
                          id="confirm-delete-password-input"
                          type="password"
                          value={deletePassword}
                          onChange={(e) => setDeletePassword(e.target.value)}
                          placeholder="Current password"
                          autoComplete="current-password"
                          className="w-full px-3 py-2 bg-white dark:bg-stone-900 border border-rose-300 dark:border-rose-800 rounded-lg text-sm text-stone-900 dark:text-stone-100 focus:outline-none focus:ring-2 focus:ring-rose-500"
                        />
                      </div>
                    )}

                    <div className="flex items-center space-x-2 pt-1">
                      <button
                        id="confirm-delete-account-btn"
                        type="button"
                        onClick={handleDeleteAccount}
                        disabled={
                          isDeleting ||
                          deleteConfirmText.trim().toUpperCase() !== 'DELETE' ||
                          (isGoogleOnlyAccount ? !deleteGoogleCredential : !deletePassword)
                        }
                        className="py-2 px-4 rounded-xl bg-rose-600 hover:bg-rose-700 text-white font-bold text-xs transition-colors disabled:opacity-50 cursor-pointer flex items-center space-x-1.5 shadow-sm"
                      >
                        {isDeleting && <Loader2 className="w-3.5 h-3.5 animate-spin" />}
                        <span>Permanently Delete My Account</span>
                      </button>
                      <button
                        type="button"
                        onClick={() => {
                          setShowDeleteConfirm(false);
                          setDeleteConfirmText('');
                          setDeletePassword('');
                          setDeleteGoogleCredential(null);
                          setDeleteError(null);
                        }}
                        className="py-2 px-3 rounded-xl bg-stone-200 dark:bg-stone-800 text-stone-800 dark:text-stone-200 font-semibold text-xs cursor-pointer"
                      >
                        Cancel
                      </button>
                    </div>
                  </div>
                )}
              </div>
            </div>
          )}
        </div>

        {/* Bottom Actions Footer */}
        <div className="px-5 sm:px-6 py-3.5 border-t border-stone-200 dark:border-stone-800 bg-stone-50/80 dark:bg-stone-900/80 flex items-center justify-between shrink-0">
          {onLogout ? (
            <button
              id="account-modal-logout-btn"
              type="button"
              onClick={() => {
                onClose();
                onLogout();
              }}
              className="flex items-center space-x-1.5 px-3 py-2 rounded-xl text-xs font-bold text-rose-700 dark:text-rose-300 hover:bg-rose-50 dark:hover:bg-rose-950/40 border border-rose-200/60 dark:border-rose-900/40 transition-colors cursor-pointer"
            >
              <LogOut className="w-3.5 h-3.5" />
              <span>Sign Out</span>
            </button>
          ) : (
            <div />
          )}

          <button
            type="button"
            onClick={onClose}
            className="px-4 py-2 rounded-xl bg-stone-200 hover:bg-stone-300 dark:bg-stone-800 dark:hover:bg-stone-700 text-stone-800 dark:text-stone-200 font-bold text-xs transition-colors cursor-pointer"
          >
            Close
          </button>
        </div>
      </div>
    </div>
  );
};
