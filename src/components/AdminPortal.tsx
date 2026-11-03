import React, { useState, useEffect, useCallback } from 'react';
import {
  ShieldCheck,
  Users,
  Settings,
  Bell,
  BookOpen,
  History,
  Activity,
  CheckCircle2,
  AlertTriangle,
  Search,
  UserCheck,
  UserX,
  Trash2,
  KeyRound,
  Pin,
  Plus,
  Sparkles,
  ToggleLeft,
  ToggleRight,
  Database,
  ArrowLeft,
  Flame,
  Brain,
  Timer,
  Layers,
  Send,
  RefreshCw,
  Sliders,
  Check,
  Lightbulb,
  BarChart3,
  MessageSquare,
  ChevronRight,
  Filter,
} from 'lucide-react';
import {
  ResponsiveContainer,
  ComposedChart,
  BarChart,
  Bar,
  Line,
  AreaChart,
  Area,
  XAxis,
  YAxis,
  Tooltip,
  Legend,
  CartesianGrid,
} from 'recharts';
import {
  SystemMetrics,
  AdminUserListItem,
  SystemFlowSettings,
  AdminAnnouncement,
  StudyTemplate,
  SystemAuditLog,
  AdminSmartSuggestion,
  PlatformSuggestionItem,
  AdminAnalyticsReport,
} from '../types';
import { authenticatedFetch } from '../utils/authClient';

interface AdminPortalProps {
  currentUser: { email: string; userId: string; name?: string; role?: string };
  onBackToStudentView: () => void;
  onRefreshSession?: () => void;
  theme?: 'light' | 'dark';
}

export const AdminPortal: React.FC<AdminPortalProps> = ({
  currentUser,
  onBackToStudentView,
  onRefreshSession,
  theme = 'light',
}) => {
  const [activeTab, setActiveTab] = useState<
    'flow' | 'charts' | 'suggestions' | 'users' | 'announcements' | 'templates' | 'audit'
  >('flow');

  // Core Data States
  const [metrics, setMetrics] = useState<SystemMetrics | null>(null);
  const [users, setUsers] = useState<AdminUserListItem[]>([]);
  const [flowSettings, setFlowSettings] = useState<SystemFlowSettings | null>(null);
  const [announcements, setAnnouncements] = useState<AdminAnnouncement[]>([]);
  const [templates, setTemplates] = useState<StudyTemplate[]>([]);
  const [auditLogs, setAuditLogs] = useState<SystemAuditLog[]>([]);
  const [analytics, setAnalytics] = useState<AdminAnalyticsReport | null>(null);
  const [smartSuggestions, setSmartSuggestions] = useState<AdminSmartSuggestion[]>([]);
  const [studentSuggestions, setStudentSuggestions] = useState<PlatformSuggestionItem[]>([]);

  // Timeframe selector for charts
  const [analyticsDays, setAnalyticsDays] = useState<7 | 14 | 30>(7);

  // Loading & Action states
  const [isLoading, setIsLoading] = useState(true);
  const [statusMessage, setStatusMessage] = useState<{ text: string; type: 'success' | 'error' } | null>(null);
  const [userSearchQuery, setUserSearchQuery] = useState('');
  const [userRoleFilter, setUserRoleFilter] = useState<'all' | 'admin' | 'user'>('all');
  const [suggestionStatusFilter, setSuggestionStatusFilter] = useState<string>('all');

  // Password reset modal state
  const [resetPasswordModalUser, setResetPasswordModalUser] = useState<AdminUserListItem | null>(null);
  const [newPasswordInput, setNewPasswordInput] = useState('');
  const [isResettingPassword, setIsResettingPassword] = useState(false);

  // New Announcement form state
  const [newAnnTitle, setNewAnnTitle] = useState('');
  const [newAnnMessage, setNewAnnMessage] = useState('');
  const [newAnnType, setNewAnnType] = useState<'info' | 'warning' | 'alert' | 'success'>('info');
  const [newAnnPinned, setNewAnnPinned] = useState(false);

  // New Template form state
  const [isAddingTemplate, setIsAddingTemplate] = useState(false);
  const [newTplTitle, setNewTplTitle] = useState('');
  const [newTplDescription, setNewTplDescription] = useState('');
  const [newTplHours, setNewTplHours] = useState(4);
  const [newTplTags, setNewTplTags] = useState('SSC CGL, Daily Study');

  // Student suggestion response state
  const [respondingSugId, setRespondingSugId] = useState<string | null>(null);
  const [responseText, setResponseText] = useState('');

  const showNotification = (text: string, type: 'success' | 'error' = 'success') => {
    setStatusMessage({ text, type });
    setTimeout(() => setStatusMessage(null), 4000);
  };

  // Fetch all admin data
  const fetchAllData = useCallback(async () => {
    setIsLoading(true);
    try {
      const [
        metricsRes,
        usersRes,
        flowRes,
        annRes,
        tplRes,
        auditRes,
        analyticsRes,
        smartSugRes,
        studentSugRes,
      ] = await Promise.all([
        authenticatedFetch('/api/admin/metrics'),
        authenticatedFetch('/api/admin/users'),
        authenticatedFetch('/api/admin/flow-settings'),
        authenticatedFetch('/api/admin/announcements'),
        authenticatedFetch('/api/admin/templates'),
        authenticatedFetch('/api/admin/audit-logs'),
        authenticatedFetch(`/api/admin/analytics?days=${analyticsDays}`),
        authenticatedFetch('/api/admin/smart-suggestions'),
        authenticatedFetch('/api/admin/student-suggestions'),
      ]);

      if (metricsRes.ok) {
        const d = await metricsRes.json();
        if (d.success) setMetrics(d.metrics);
      }
      if (usersRes.ok) {
        const d = await usersRes.json();
        if (d.success) setUsers(d.users);
      }
      if (flowRes.ok) {
        const d = await flowRes.json();
        if (d.success) setFlowSettings(d.flowSettings);
      }
      if (annRes.ok) {
        const d = await annRes.json();
        if (d.success) setAnnouncements(d.announcements);
      }
      if (tplRes.ok) {
        const d = await tplRes.json();
        if (d.success) setTemplates(d.templates);
      }
      if (auditRes.ok) {
        const d = await auditRes.json();
        if (d.success) setAuditLogs(d.auditLogs);
      }
      if (analyticsRes.ok) {
        const d = await analyticsRes.json();
        if (d.success) setAnalytics(d.analytics);
      }
      if (smartSugRes.ok) {
        const d = await smartSugRes.json();
        if (d.success) setSmartSuggestions(d.suggestions);
      }
      if (studentSugRes.ok) {
        const d = await studentSugRes.json();
        if (d.success) setStudentSuggestions(d.suggestions);
      }
    } catch (err: any) {
      showNotification('Failed to synchronize admin data: ' + err.message, 'error');
    } finally {
      setIsLoading(false);
    }
  }, [analyticsDays]);

  useEffect(() => {
    fetchAllData();
  }, [fetchAllData]);

  // Toggle Feature Switch
  const handleToggleFeature = async (featureKey: keyof SystemFlowSettings['featureToggles']) => {
    if (!flowSettings) return;
    const currentVal = flowSettings.featureToggles[featureKey];
    const newToggles = {
      ...flowSettings.featureToggles,
      [featureKey]: !currentVal,
    };

    setFlowSettings({
      ...flowSettings,
      featureToggles: newToggles,
    });

    try {
      const res = await authenticatedFetch('/api/admin/flow-settings', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ featureToggles: newToggles }),
      });
      if (!res.ok) throw new Error('Save failed');
      showNotification(`Feature "${String(featureKey)}" is now ${!currentVal ? 'ENABLED' : 'DISABLED'}`);
      fetchAllData();
    } catch {
      showNotification('Could not update feature toggle', 'error');
      fetchAllData();
    }
  };

  // Save Flow Settings parameters
  const handleSaveFlowParameters = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!flowSettings) return;

    try {
      const res = await authenticatedFetch('/api/admin/flow-settings', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          defaultStudyTargetHours: flowSettings.defaultStudyTargetHours,
          activeAcademicCycle: flowSettings.activeAcademicCycle,
          maintenanceNotice: flowSettings.maintenanceNotice,
        }),
      });
      if (!res.ok) throw new Error('Save failed');
      showNotification('Project flow parameters updated successfully!');
      fetchAllData();
    } catch {
      showNotification('Failed to update flow parameters', 'error');
    }
  };

  // Apply Action on Smart Suggestion
  const handleApplySmartSuggestion = async (sug: AdminSmartSuggestion) => {
    if (sug.actionType === 'broadcast' && sug.actionPayload?.announcementTitle) {
      // Pre-fill and switch to announcements tab
      setNewAnnTitle(sug.actionPayload.announcementTitle);
      setNewAnnMessage(sug.actionPayload.announcementMessage || '');
      setNewAnnType('warning');
      setNewAnnPinned(true);
      setActiveTab('announcements');
      showNotification('Announcement pre-filled from AI Suggestion. Review & publish!');
    } else if (sug.actionType === 'adjust_target' && flowSettings) {
      const target = sug.actionPayload?.suggestedTargetHours || 3.5;
      await authenticatedFetch('/api/admin/flow-settings', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ defaultStudyTargetHours: target }),
      });
      showNotification(`Default study target adjusted to ${target} hours`);
      fetchAllData();
    } else if (sug.actionType === 'curriculum_push') {
      setActiveTab('templates');
      showNotification('Review pre-built curriculums to broadcast or pin');
    }
  };

  const handleDismissSmartSuggestion = async (id: string) => {
    try {
      await authenticatedFetch(`/api/admin/smart-suggestions/${id}/dismiss`, { method: 'POST' });
      setSmartSuggestions((prev) => prev.filter((s) => s.id !== id));
      showNotification('Suggestion dismissed');
    } catch {
      // Ignore
    }
  };

  // Update Student Suggestion Status
  const handleUpdateStudentSuggestionStatus = async (
    id: string,
    status: PlatformSuggestionItem['status'],
    adminResponse?: string
  ) => {
    try {
      const res = await authenticatedFetch(`/api/admin/student-suggestions/${id}`, {
        method: 'PATCH',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ status, adminResponse }),
      });
      if (!res.ok) throw new Error('Update failed');
      showNotification(`Suggestion marked as ${status.toUpperCase()}`);
      setRespondingSugId(null);
      setResponseText('');
      fetchAllData();
    } catch (err: any) {
      showNotification(err.message, 'error');
    }
  };

  // Change User Role (Admin / Student)
  const handleChangeUserRole = async (targetUserId: string, newRole: 'user' | 'admin') => {
    try {
      const res = await authenticatedFetch(`/api/admin/users/${targetUserId}/role`, {
        method: 'PATCH',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ role: newRole }),
      });
      if (!res.ok) throw new Error('Role update failed');
      showNotification(`User role transitioned to ${newRole.toUpperCase()}`);
      fetchAllData();
      if (onRefreshSession && targetUserId === currentUser.userId) {
        onRefreshSession();
      }
    } catch (err: any) {
      showNotification(err.message, 'error');
    }
  };

  // Toggle User Suspension
  const handleToggleUserSuspension = async (targetUserId: string, currentDeactivated: boolean) => {
    try {
      const res = await authenticatedFetch(`/api/admin/users/${targetUserId}/status`, {
        method: 'PATCH',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ isDeactivated: !currentDeactivated }),
      });
      if (!res.ok) throw new Error('Status update failed');
      showNotification(`User account ${!currentDeactivated ? 'SUSPENDED' : 'REACTIVATED'}`);
      fetchAllData();
    } catch (err: any) {
      showNotification(err.message, 'error');
    }
  };

  // Admin Direct Password Reset
  const handleAdminResetPassword = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!resetPasswordModalUser || !newPasswordInput) return;
    setIsResettingPassword(true);
    try {
      const res = await authenticatedFetch(`/api/admin/users/${resetPasswordModalUser.id}/reset-password`, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ newPassword: newPasswordInput }),
      });
      const data = await res.json();
      if (!res.ok || !data.success) throw new Error(data.error || 'Password reset failed');
      showNotification(`Password for ${resetPasswordModalUser.email} has been updated.`);
      setResetPasswordModalUser(null);
      setNewPasswordInput('');
      fetchAllData();
    } catch (err: any) {
      showNotification(err.message, 'error');
    } finally {
      setIsResettingPassword(false);
    }
  };

  // Delete User
  const handleDeleteUser = async (targetUser: AdminUserListItem) => {
    if (!confirm(`Are you sure you want to permanently delete account ${targetUser.email}? This will erase all their tasks, habits, and focus logs.`)) {
      return;
    }
    try {
      const res = await authenticatedFetch(`/api/admin/users/${targetUser.id}`, {
        method: 'DELETE',
      });
      if (!res.ok) throw new Error('Deletion failed');
      showNotification(`Account ${targetUser.email} removed from platform.`);
      fetchAllData();
    } catch (err: any) {
      showNotification(err.message, 'error');
    }
  };

  // Create Announcement
  const handleCreateAnnouncement = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!newAnnTitle.trim() || !newAnnMessage.trim()) return;

    try {
      const res = await authenticatedFetch('/api/admin/announcements', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          title: newAnnTitle.trim(),
          message: newAnnMessage.trim(),
          type: newAnnType,
          pinned: newAnnPinned,
          active: true,
        }),
      });
      if (!res.ok) throw new Error('Creation failed');
      showNotification('Announcement broadcasted to all users!');
      setNewAnnTitle('');
      setNewAnnMessage('');
      setNewAnnPinned(false);
      fetchAllData();
    } catch (err: any) {
      showNotification(err.message, 'error');
    }
  };

  // Toggle Announcement Pin / Active
  const handleToggleAnnouncementPin = async (ann: AdminAnnouncement) => {
    try {
      const res = await authenticatedFetch(`/api/admin/announcements/${ann.id}`, {
        method: 'PATCH',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ pinned: !ann.pinned }),
      });
      if (!res.ok) throw new Error('Update failed');
      fetchAllData();
    } catch (err: any) {
      showNotification(err.message, 'error');
    }
  };

  const handleDeleteAnnouncement = async (id: string) => {
    try {
      const res = await authenticatedFetch(`/api/admin/announcements/${id}`, {
        method: 'DELETE',
      });
      if (!res.ok) throw new Error('Delete failed');
      showNotification('Announcement deleted.');
      fetchAllData();
    } catch (err: any) {
      showNotification(err.message, 'error');
    }
  };

  // Filtered Users List
  const filteredUsers = users.filter((u) => {
    const matchesSearch =
      u.email.toLowerCase().includes(userSearchQuery.toLowerCase()) ||
      (u.name && u.name.toLowerCase().includes(userSearchQuery.toLowerCase())) ||
      u.id.includes(userSearchQuery);
    const matchesRole =
      userRoleFilter === 'all'
        ? true
        : userRoleFilter === 'admin'
        ? u.role === 'admin'
        : u.role !== 'admin';
    return matchesSearch && matchesRole;
  });

  // Filtered Student Suggestions
  const filteredStudentSuggestions = studentSuggestions.filter((s) => {
    if (suggestionStatusFilter === 'all') return true;
    return s.status === suggestionStatusFilter;
  });

  return (
    <div className="w-full min-h-screen bg-stone-900 text-stone-100 flex flex-col font-sans pb-16 selection:bg-emerald-500/30 selection:text-emerald-200">
      {/* Top Admin Command Header Bar */}
      <header className="bg-stone-950 border-b border-stone-800 sticky top-0 z-40 shadow-xl">
        <div className="max-w-7xl mx-auto px-4 sm:px-6 lg:px-8 py-3.5 flex flex-wrap items-center justify-between gap-4">
          <div className="flex items-center space-x-3.5">
            <div className="w-10 h-10 rounded-xl bg-gradient-to-tr from-amber-500 via-emerald-500 to-indigo-600 flex items-center justify-center shadow-lg shadow-emerald-900/30 text-white font-extrabold shrink-0">
              <ShieldCheck className="w-6 h-6" />
            </div>
            <div>
              <div className="flex items-center space-x-2">
                <span className="text-base sm:text-lg font-bold tracking-tight text-white flex items-center gap-1.5">
                  Platform Admin Command Center
                </span>
                <span className="inline-flex items-center gap-1 px-2 py-0.5 rounded-full text-[10px] font-mono font-bold bg-amber-500/20 text-amber-300 border border-amber-500/30">
                  <Sparkles className="w-3 h-3 text-amber-400" />
                  MASTER CONTROL
                </span>
              </div>
              <p className="text-xs text-stone-400">
                Logged in as <strong className="text-stone-200">{currentUser.email}</strong> • Full Flow &amp; Governance Powers
              </p>
            </div>
          </div>

          {/* Quick Action Buttons & Primary Mode Switcher */}
          <div className="flex items-center space-x-2.5">
            <button
              type="button"
              onClick={fetchAllData}
              disabled={isLoading}
              className="flex items-center space-x-1.5 px-3 py-2 rounded-xl text-xs font-semibold bg-stone-800 hover:bg-stone-700 text-stone-300 border border-stone-700 transition-colors cursor-pointer"
              title="Refresh telemetry & records"
            >
              <RefreshCw className={`w-3.5 h-3.5 ${isLoading ? 'animate-spin' : ''}`} />
              <span className="hidden sm:inline">Sync</span>
            </button>

            {/* UNMISTAKABLE BUTTON: SWITCH TO USER INTERFACE */}
            <button
              id="admin-switch-to-user-interface-btn"
              type="button"
              onClick={onBackToStudentView}
              className="flex items-center space-x-2 px-4 py-2 rounded-xl text-xs sm:text-sm font-extrabold bg-gradient-to-r from-emerald-500 via-teal-500 to-emerald-600 hover:from-emerald-400 hover:to-teal-400 text-stone-950 shadow-lg shadow-emerald-950/60 border border-emerald-300/50 transition-all cursor-pointer transform hover:scale-[1.02] active:scale-[0.98]"
              title="Switch to User Interface (Student Workspace)"
            >
              <ArrowLeft className="w-4 h-4 text-stone-950" />
              <span>Switch to User Interface</span>
            </button>
          </div>
        </div>

        {/* Global Toast Notification */}
        {statusMessage && (
          <div
            className={`px-4 py-2 text-xs font-medium text-center border-t transition-all ${
              statusMessage.type === 'success'
                ? 'bg-emerald-950/80 text-emerald-200 border-emerald-800'
                : 'bg-rose-950/80 text-rose-200 border-rose-800'
            }`}
          >
            {statusMessage.text}
          </div>
        )}
      </header>

      {/* Main Container */}
      <main className="max-w-7xl w-full mx-auto px-4 sm:px-6 lg:px-8 py-6 space-y-6">
        {/* Executive Telemetry Grid */}
        <section aria-label="System Metrics" className="grid grid-cols-2 md:grid-cols-4 gap-3.5">
          {/* Card 1: Users */}
          <div className="bg-stone-950/80 border border-stone-800 rounded-2xl p-4 shadow-sm relative overflow-hidden">
            <div className="flex items-center justify-between text-stone-400 mb-2">
              <span className="text-xs font-medium uppercase tracking-wider">Registered Users</span>
              <Users className="w-4 h-4 text-emerald-400" />
            </div>
            <div className="text-2xl font-black text-white font-mono">
              {metrics ? metrics.totalUsers : users.length}
            </div>
            <div className="text-[11px] text-stone-400 mt-1 flex items-center justify-between">
              <span>{metrics ? metrics.adminUsers : 1} Admins</span>
              <span className="text-emerald-400 font-semibold">
                ● {metrics ? metrics.activeUsersToday : 1} Active Today
              </span>
            </div>
          </div>

          {/* Card 2: Deep Work */}
          <div className="bg-stone-950/80 border border-stone-800 rounded-2xl p-4 shadow-sm relative overflow-hidden">
            <div className="flex items-center justify-between text-stone-400 mb-2">
              <span className="text-xs font-medium uppercase tracking-wider">Platform Study Time</span>
              <Timer className="w-4 h-4 text-amber-400" />
            </div>
            <div className="text-2xl font-black text-amber-300 font-mono">
              {metrics ? `${metrics.totalFocusHoursLogged}h` : '0h'}
            </div>
            <div className="text-[11px] text-stone-400 mt-1">
              Logged across all students in Zen Focus
            </div>
          </div>

          {/* Card 3: Items Tracked */}
          <div className="bg-stone-950/80 border border-stone-800 rounded-2xl p-4 shadow-sm relative overflow-hidden">
            <div className="flex items-center justify-between text-stone-400 mb-2">
              <span className="text-xs font-medium uppercase tracking-wider">Tasks &amp; Mocks</span>
              <Layers className="w-4 h-4 text-indigo-400" />
            </div>
            <div className="text-2xl font-black text-indigo-300 font-mono">
              {metrics ? metrics.totalTasksTracked : 0}
            </div>
            <div className="text-[11px] text-stone-400 mt-1 flex items-center gap-2">
              <span>{metrics?.totalHabitsActive || 0} Habits</span>
              <span>•</span>
              <span>{metrics?.totalMockTestsCompleted || 0} Mocks</span>
            </div>
          </div>

          {/* Card 4: Platform Status */}
          <div className="bg-stone-950/80 border border-stone-800 rounded-2xl p-4 shadow-sm relative overflow-hidden">
            <div className="flex items-center justify-between text-stone-400 mb-2">
              <span className="text-xs font-medium uppercase tracking-wider">Engine &amp; Flow</span>
              <Database className="w-4 h-4 text-teal-400" />
            </div>
            <div className="text-sm font-bold text-teal-300 flex items-center gap-1.5">
              <span className="w-2 h-2 rounded-full bg-emerald-400 animate-pulse" />
              <span>
                {flowSettings?.featureToggles.maintenanceMode ? 'Maintenance Mode' : 'System Live'}
              </span>
            </div>
            <div className="text-[11px] text-stone-400 mt-1 truncate" title={metrics?.storageMode}>
              {metrics?.storageMode || 'Atomic Data Storage'}
            </div>
          </div>
        </section>

        {/* Navigation Tabs */}
        <div className="border-b border-stone-800 flex items-center space-x-2 overflow-x-auto pb-1 scrollbar-none">
          <button
            type="button"
            onClick={() => setActiveTab('flow')}
            className={`flex items-center space-x-2 px-4 py-2.5 rounded-xl text-xs font-bold transition-all shrink-0 cursor-pointer ${
              activeTab === 'flow'
                ? 'bg-emerald-600 text-white shadow-md shadow-emerald-950'
                : 'text-stone-400 hover:text-stone-200 hover:bg-stone-800/60'
            }`}
          >
            <Sliders className="w-4 h-4" />
            <span>Project Flow &amp; Switches</span>
          </button>

          <button
            type="button"
            onClick={() => setActiveTab('charts')}
            className={`flex items-center space-x-2 px-4 py-2.5 rounded-xl text-xs font-bold transition-all shrink-0 cursor-pointer ${
              activeTab === 'charts'
                ? 'bg-emerald-600 text-white shadow-md shadow-emerald-950'
                : 'text-stone-400 hover:text-stone-200 hover:bg-stone-800/60'
            }`}
          >
            <BarChart3 className="w-4 h-4" />
            <span>Analytics &amp; Charts</span>
          </button>

          <button
            type="button"
            onClick={() => setActiveTab('suggestions')}
            className={`flex items-center space-x-2 px-4 py-2.5 rounded-xl text-xs font-bold transition-all shrink-0 cursor-pointer ${
              activeTab === 'suggestions'
                ? 'bg-emerald-600 text-white shadow-md shadow-emerald-950'
                : 'text-stone-400 hover:text-stone-200 hover:bg-stone-800/60'
            }`}
          >
            <Lightbulb className="w-4 h-4 text-amber-400" />
            <span>Smart Suggestions &amp; Feedback</span>
            {smartSuggestions.length > 0 && (
              <span className="px-1.5 py-0.5 rounded-full text-[10px] bg-amber-500 text-stone-950 font-bold">
                {smartSuggestions.length}
              </span>
            )}
          </button>

          <button
            type="button"
            onClick={() => setActiveTab('users')}
            className={`flex items-center space-x-2 px-4 py-2.5 rounded-xl text-xs font-bold transition-all shrink-0 cursor-pointer ${
              activeTab === 'users'
                ? 'bg-emerald-600 text-white shadow-md shadow-emerald-950'
                : 'text-stone-400 hover:text-stone-200 hover:bg-stone-800/60'
            }`}
          >
            <Users className="w-4 h-4" />
            <span>User Directory &amp; RBAC</span>
            <span className="px-1.5 py-0.5 rounded-full text-[10px] bg-stone-800 text-stone-300">
              {users.length}
            </span>
          </button>

          <button
            type="button"
            onClick={() => setActiveTab('announcements')}
            className={`flex items-center space-x-2 px-4 py-2.5 rounded-xl text-xs font-bold transition-all shrink-0 cursor-pointer ${
              activeTab === 'announcements'
                ? 'bg-emerald-600 text-white shadow-md shadow-emerald-950'
                : 'text-stone-400 hover:text-stone-200 hover:bg-stone-800/60'
            }`}
          >
            <Bell className="w-4 h-4" />
            <span>Global Broadcasts</span>
            {announcements.filter((a) => a.active).length > 0 && (
              <span className="px-1.5 py-0.5 rounded-full text-[10px] bg-amber-500 text-stone-950 font-bold">
                {announcements.filter((a) => a.active).length}
              </span>
            )}
          </button>

          <button
            type="button"
            onClick={() => setActiveTab('templates')}
            className={`flex items-center space-x-2 px-4 py-2.5 rounded-xl text-xs font-bold transition-all shrink-0 cursor-pointer ${
              activeTab === 'templates'
                ? 'bg-emerald-600 text-white shadow-md shadow-emerald-950'
                : 'text-stone-400 hover:text-stone-200 hover:bg-stone-800/60'
            }`}
          >
            <BookOpen className="w-4 h-4" />
            <span>Curated Curriculum Plans</span>
          </button>

          <button
            type="button"
            onClick={() => setActiveTab('audit')}
            className={`flex items-center space-x-2 px-4 py-2.5 rounded-xl text-xs font-bold transition-all shrink-0 cursor-pointer ${
              activeTab === 'audit'
                ? 'bg-emerald-600 text-white shadow-md shadow-emerald-950'
                : 'text-stone-400 hover:text-stone-200 hover:bg-stone-800/60'
            }`}
          >
            <History className="w-4 h-4" />
            <span>System Audit Trail</span>
          </button>
        </div>

        {/* TAB: CHARTS & ANALYTICS */}
        {activeTab === 'charts' && (
          <div className="space-y-6 animate-in fade-in duration-200">
            {/* Filter bar */}
            <div className="flex items-center justify-between bg-stone-950 border border-stone-800 rounded-2xl p-4">
              <div>
                <h3 className="text-sm font-bold text-white flex items-center gap-2">
                  <BarChart3 className="w-4 h-4 text-emerald-400" />
                  Platform Study &amp; Engagement Analytics
                </h3>
                <p className="text-xs text-stone-400">
                  Aggregated time-series data of study hours, task execution, and subject distribution.
                </p>
              </div>

              <div className="flex items-center space-x-1.5 bg-stone-900 border border-stone-800 p-1 rounded-xl">
                {([7, 14, 30] as const).map((days) => (
                  <button
                    key={days}
                    type="button"
                    onClick={() => setAnalyticsDays(days)}
                    className={`px-3 py-1 rounded-lg text-xs font-bold transition-all cursor-pointer ${
                      analyticsDays === days
                        ? 'bg-emerald-600 text-white shadow-xs'
                        : 'text-stone-400 hover:text-stone-200'
                    }`}
                  >
                    {days} Days
                  </button>
                ))}
              </div>
            </div>

            {/* KPI Summary strip */}
            {analytics?.summary && (
              <div className="grid grid-cols-2 sm:grid-cols-4 gap-3.5">
                <div className="bg-stone-950/80 border border-stone-800 p-3.5 rounded-xl">
                  <div className="text-[11px] text-stone-400">Avg Daily Study Hours</div>
                  <div className="text-xl font-black text-amber-300 font-mono mt-1">
                    {analytics.summary.avgDailyFocusHours}h
                  </div>
                </div>
                <div className="bg-stone-950/80 border border-stone-800 p-3.5 rounded-xl">
                  <div className="text-[11px] text-stone-400">Avg Completion Rate</div>
                  <div className="text-xl font-black text-emerald-300 font-mono mt-1">
                    {analytics.summary.completionRate}%
                  </div>
                </div>
                <div className="bg-stone-950/80 border border-stone-800 p-3.5 rounded-xl">
                  <div className="text-[11px] text-stone-400">Active Students (Peak)</div>
                  <div className="text-xl font-black text-indigo-300 font-mono mt-1">
                    {analytics.summary.activeUsersTrailing7}
                  </div>
                </div>
                <div className="bg-stone-950/80 border border-stone-800 p-3.5 rounded-xl">
                  <div className="text-[11px] text-stone-400">Top Focus Subject</div>
                  <div className="text-sm font-bold text-teal-300 truncate mt-1">
                    {analytics.summary.topSubject}
                  </div>
                </div>
              </div>
            )}

            {/* Main Charts Grid */}
            <div className="grid grid-cols-1 lg:grid-cols-2 gap-5">
              {/* Chart 1: Focus Hours & Sessions */}
              <div className="bg-stone-950 border border-stone-800 rounded-2xl p-5 shadow-sm space-y-3">
                <div className="flex items-center justify-between">
                  <h4 className="text-xs font-bold text-stone-200 flex items-center gap-2">
                    <Timer className="w-4 h-4 text-amber-400" />
                    Deep Work Hours &amp; Sessions Volume
                  </h4>
                  <span className="text-[11px] text-stone-500 font-mono">Focus Mode</span>
                </div>

                <div className="h-64 w-full">
                  <ResponsiveContainer width="100%" height="100%">
                    <ComposedChart data={analytics?.trend || []}>
                      <CartesianGrid strokeDasharray="3 3" stroke="#292524" vertical={false} />
                      <XAxis dataKey="dayLabel" stroke="#78716c" fontSize={11} tickLine={false} />
                      <YAxis yAxisId="left" stroke="#78716c" fontSize={11} tickLine={false} unit="h" />
                      <YAxis yAxisId="right" orientation="right" stroke="#78716c" fontSize={11} tickLine={false} />
                      <Tooltip
                        contentStyle={{
                          backgroundColor: '#1c1917',
                          border: '1px solid #44403c',
                          borderRadius: '0.75rem',
                          fontSize: '12px',
                          color: '#f5f5f4',
                        }}
                      />
                      <Legend wrapperStyle={{ fontSize: '11px' }} />
                      <Bar yAxisId="left" dataKey="focusHours" name="Study Hours" fill="#f59e0b" radius={[4, 4, 0, 0]} />
                      <Line yAxisId="right" type="monotone" dataKey="focusSessions" name="Sessions Count" stroke="#10b981" strokeWidth={2} dot={{ r: 3 }} />
                    </ComposedChart>
                  </ResponsiveContainer>
                </div>
              </div>

              {/* Chart 2: Student Execution (Tasks vs Habits) */}
              <div className="bg-stone-950 border border-stone-800 rounded-2xl p-5 shadow-sm space-y-3">
                <div className="flex items-center justify-between">
                  <h4 className="text-xs font-bold text-stone-200 flex items-center gap-2">
                    <CheckCircle2 className="w-4 h-4 text-emerald-400" />
                    Daily Execution (Tasks vs Habits Checked)
                  </h4>
                  <span className="text-[11px] text-stone-500 font-mono">Completions</span>
                </div>

                <div className="h-64 w-full">
                  <ResponsiveContainer width="100%" height="100%">
                    <BarChart data={analytics?.trend || []}>
                      <CartesianGrid strokeDasharray="3 3" stroke="#292524" vertical={false} />
                      <XAxis dataKey="dayLabel" stroke="#78716c" fontSize={11} tickLine={false} />
                      <YAxis stroke="#78716c" fontSize={11} tickLine={false} />
                      <Tooltip
                        contentStyle={{
                          backgroundColor: '#1c1917',
                          border: '1px solid #44403c',
                          borderRadius: '0.75rem',
                          fontSize: '12px',
                          color: '#f5f5f4',
                        }}
                      />
                      <Legend wrapperStyle={{ fontSize: '11px' }} />
                      <Bar dataKey="tasksCompleted" name="Tasks Done" fill="#3b82f6" stackId="a" radius={[0, 0, 0, 0]} />
                      <Bar dataKey="habitsCompleted" name="Habits Checked" fill="#10b981" stackId="a" radius={[4, 4, 0, 0]} />
                    </BarChart>
                  </ResponsiveContainer>
                </div>
              </div>

              {/* Chart 3: Subject & Category Breakdown */}
              <div className="bg-stone-950 border border-stone-800 rounded-2xl p-5 shadow-sm space-y-3">
                <div className="flex items-center justify-between">
                  <h4 className="text-xs font-bold text-stone-200 flex items-center gap-2">
                    <BookOpen className="w-4 h-4 text-purple-400" />
                    Subject Engagement Breakdown (Hours)
                  </h4>
                  <span className="text-[11px] text-stone-500 font-mono">Curriculum</span>
                </div>

                <div className="h-64 w-full">
                  <ResponsiveContainer width="100%" height="100%">
                    <BarChart layout="vertical" data={analytics?.subjectDistribution || []} margin={{ left: 20 }}>
                      <CartesianGrid strokeDasharray="3 3" stroke="#292524" horizontal={false} />
                      <XAxis type="number" stroke="#78716c" fontSize={11} tickLine={false} unit="h" />
                      <YAxis type="category" dataKey="subject" stroke="#a8a29e" fontSize={10} tickLine={false} width={120} />
                      <Tooltip
                        contentStyle={{
                          backgroundColor: '#1c1917',
                          border: '1px solid #44403c',
                          borderRadius: '0.75rem',
                          fontSize: '12px',
                          color: '#f5f5f4',
                        }}
                      />
                      <Bar dataKey="hours" name="Study Hours" fill="#8b5cf6" radius={[0, 4, 4, 0]} />
                    </BarChart>
                  </ResponsiveContainer>
                </div>
              </div>

              {/* Chart 4: Daily Active Users (DAU) */}
              <div className="bg-stone-950 border border-stone-800 rounded-2xl p-5 shadow-sm space-y-3">
                <div className="flex items-center justify-between">
                  <h4 className="text-xs font-bold text-stone-200 flex items-center gap-2">
                    <Users className="w-4 h-4 text-teal-400" />
                    Daily Active Students (DAU Trend)
                  </h4>
                  <span className="text-[11px] text-stone-500 font-mono">Engagement</span>
                </div>

                <div className="h-64 w-full">
                  <ResponsiveContainer width="100%" height="100%">
                    <AreaChart data={analytics?.trend || []}>
                      <defs>
                        <linearGradient id="dauGradient" x1="0" y1="0" x2="0" y2="1">
                          <stop offset="5%" stopColor="#06b6d4" stopOpacity={0.6} />
                          <stop offset="95%" stopColor="#06b6d4" stopOpacity={0} />
                        </linearGradient>
                      </defs>
                      <CartesianGrid strokeDasharray="3 3" stroke="#292524" vertical={false} />
                      <XAxis dataKey="dayLabel" stroke="#78716c" fontSize={11} tickLine={false} />
                      <YAxis stroke="#78716c" fontSize={11} tickLine={false} allowDecimals={false} />
                      <Tooltip
                        contentStyle={{
                          backgroundColor: '#1c1917',
                          border: '1px solid #44403c',
                          borderRadius: '0.75rem',
                          fontSize: '12px',
                          color: '#f5f5f4',
                        }}
                      />
                      <Area type="monotone" dataKey="activeUsers" name="Active Students" stroke="#06b6d4" strokeWidth={2} fillOpacity={1} fill="url(#dauGradient)" />
                    </AreaChart>
                  </ResponsiveContainer>
                </div>
              </div>
            </div>
          </div>
        )}

        {/* TAB: SMART SUGGESTIONS & STUDENT FEEDBACK */}
        {activeTab === 'suggestions' && (
          <div className="space-y-6 animate-in fade-in duration-200">
            {/* 1. Smart Heuristic Suggestions for Admin */}
            <div className="bg-stone-950 border border-stone-800 rounded-2xl p-5 shadow-sm space-y-4">
              <div className="flex items-center justify-between">
                <div>
                  <h3 className="text-sm font-bold text-white flex items-center gap-2">
                    <Sparkles className="w-4 h-4 text-amber-400" />
                    Intelligent Platform Flow Suggestions
                  </h3>
                  <p className="text-xs text-stone-400 mt-0.5">
                    Proactive recommendations computed from student study behavior, mock test accuracy, and target achievement rates.
                  </p>
                </div>
              </div>

              {smartSuggestions.length === 0 ? (
                <div className="p-6 text-center text-xs text-stone-500 bg-stone-900/40 rounded-xl">
                  All automated platform flow suggestions reviewed. Everything is running optimally.
                </div>
              ) : (
                <div className="grid grid-cols-1 md:grid-cols-2 gap-4">
                  {smartSuggestions.map((sug) => (
                    <div
                      key={sug.id}
                      className="bg-stone-900/70 border border-stone-800 rounded-xl p-4 flex flex-col justify-between space-y-3"
                    >
                      <div className="space-y-1.5">
                        <div className="flex items-center justify-between">
                          <span
                            className={`px-2 py-0.5 rounded-full text-[10px] font-bold uppercase tracking-wider ${
                              sug.priority === 'high'
                                ? 'bg-rose-500/20 text-rose-300 border border-rose-500/30'
                                : sug.priority === 'medium'
                                ? 'bg-amber-500/20 text-amber-300 border border-amber-500/30'
                                : 'bg-blue-500/20 text-blue-300 border border-blue-500/30'
                            }`}
                          >
                            {sug.priority} Priority
                          </span>
                          {sug.metricHighlight && (
                            <span className="text-[10px] font-mono text-stone-400 bg-stone-800 px-2 py-0.5 rounded">
                              {sug.metricHighlight}
                            </span>
                          )}
                        </div>

                        <h4 className="text-xs font-bold text-stone-100">{sug.title}</h4>
                        <p className="text-xs text-stone-300">{sug.insight}</p>
                        <p className="text-[11px] text-emerald-400 font-medium">
                          💡 <strong>Action:</strong> {sug.recommendation}
                        </p>
                      </div>

                      <div className="border-t border-stone-800/80 pt-2 flex items-center justify-between">
                        <button
                          type="button"
                          onClick={() => handleDismissSmartSuggestion(sug.id)}
                          className="text-[11px] text-stone-500 hover:text-stone-300 cursor-pointer"
                        >
                          Dismiss
                        </button>

                        <button
                          type="button"
                          onClick={() => handleApplySmartSuggestion(sug)}
                          className="flex items-center space-x-1 px-3 py-1.5 rounded-lg text-xs font-bold bg-amber-500 hover:bg-amber-400 text-stone-950 transition-colors cursor-pointer"
                        >
                          <span>Apply Recommendation</span>
                          <ChevronRight className="w-3.5 h-3.5" />
                        </button>
                      </div>
                    </div>
                  ))}
                </div>
              )}
            </div>

            {/* 2. Student Suggestions & Feedback Inbox */}
            <div className="bg-stone-950 border border-stone-800 rounded-2xl p-5 shadow-sm space-y-4">
              <div className="flex flex-col sm:flex-row items-start sm:items-center justify-between gap-3">
                <div>
                  <h3 className="text-sm font-bold text-white flex items-center gap-2">
                    <MessageSquare className="w-4 h-4 text-emerald-400" />
                    Student Suggestions &amp; Feedback Hub
                  </h3>
                  <p className="text-xs text-stone-400 mt-0.5">
                    Ideas, curriculum requests, and UI/UX feedback submitted directly by students.
                  </p>
                </div>

                <div className="flex items-center space-x-2">
                  <Filter className="w-3.5 h-3.5 text-stone-500" />
                  <select
                    value={suggestionStatusFilter}
                    onChange={(e) => setSuggestionStatusFilter(e.target.value)}
                    className="px-2.5 py-1.5 rounded-xl bg-stone-900 border border-stone-800 text-xs text-stone-300 focus:outline-none"
                  >
                    <option value="all">All Feedback</option>
                    <option value="pending">Pending</option>
                    <option value="reviewing">Reviewing</option>
                    <option value="planned">Planned</option>
                    <option value="implemented">Implemented</option>
                  </select>
                </div>
              </div>

              {filteredStudentSuggestions.length === 0 ? (
                <div className="p-8 text-center text-xs text-stone-500">
                  No student suggestions found for this filter.
                </div>
              ) : (
                <div className="space-y-3">
                  {filteredStudentSuggestions.map((sug) => (
                    <div
                      key={sug.id}
                      className="bg-stone-900/60 border border-stone-800 rounded-xl p-4 space-y-3"
                    >
                      <div className="flex items-start justify-between gap-3">
                        <div>
                          <div className="flex items-center space-x-2">
                            <span className="text-xs font-bold text-stone-100">{sug.title}</span>
                            <span
                              className={`px-2 py-0.5 rounded-full text-[10px] font-bold uppercase ${
                                sug.status === 'implemented'
                                  ? 'bg-emerald-500/20 text-emerald-300 border border-emerald-500/30'
                                  : sug.status === 'planned'
                                  ? 'bg-blue-500/20 text-blue-300 border border-blue-500/30'
                                  : sug.status === 'reviewing'
                                  ? 'bg-purple-500/20 text-purple-300 border border-purple-500/30'
                                  : 'bg-stone-800 text-stone-400'
                              }`}
                            >
                              {sug.status}
                            </span>
                          </div>
                          <p className="text-xs text-stone-300 mt-1">{sug.description}</p>
                          <div className="text-[10px] text-stone-500 mt-1">
                            Submitted by <strong>{sug.userName || 'Student'}</strong> ({sug.userEmail || 'anonymous'}) •{' '}
                            {new Date(sug.createdAt).toLocaleDateString()} • {sug.upvotes} upvotes
                          </div>
                        </div>

                        {/* Status dropdown */}
                        <div className="flex items-center space-x-2 shrink-0">
                          <select
                            value={sug.status}
                            onChange={(e: any) =>
                              handleUpdateStudentSuggestionStatus(sug.id, e.target.value, sug.adminResponse)
                            }
                            className="px-2 py-1 rounded-lg bg-stone-950 border border-stone-800 text-[11px] text-stone-300 focus:outline-none"
                          >
                            <option value="pending">Pending</option>
                            <option value="reviewing">Reviewing</option>
                            <option value="planned">Planned</option>
                            <option value="implemented">Implemented</option>
                            <option value="rejected">Rejected</option>
                          </select>
                        </div>
                      </div>

                      {/* Admin Response Section */}
                      {sug.adminResponse && (
                        <div className="p-2.5 rounded-lg bg-emerald-950/20 border border-emerald-800/40 text-xs text-emerald-200">
                          <strong className="text-emerald-400">Admin Response:</strong> {sug.adminResponse}
                        </div>
                      )}

                      {/* Action buttons */}
                      <div className="flex items-center justify-end space-x-2 pt-1 border-t border-stone-800/60">
                        {respondingSugId === sug.id ? (
                          <div className="w-full flex items-center gap-2">
                            <input
                              type="text"
                              placeholder="Write admin reply visible to student..."
                              value={responseText}
                              onChange={(e) => setResponseText(e.target.value)}
                              className="flex-1 px-3 py-1.5 rounded-lg bg-stone-950 border border-stone-800 text-xs text-stone-100"
                            />
                            <button
                              type="button"
                              onClick={() => {
                                handleUpdateStudentSuggestionStatus(sug.id, sug.status, responseText);
                              }}
                              className="px-3 py-1.5 rounded-lg bg-emerald-600 hover:bg-emerald-500 text-white text-xs font-bold"
                            >
                              Post Reply
                            </button>
                            <button
                              type="button"
                              onClick={() => setRespondingSugId(null)}
                              className="px-2 py-1.5 text-xs text-stone-500"
                            >
                              Cancel
                            </button>
                          </div>
                        ) : (
                          <button
                            type="button"
                            onClick={() => {
                              setRespondingSugId(sug.id);
                              setResponseText(sug.adminResponse || '');
                            }}
                            className="text-[11px] text-stone-400 hover:text-stone-200 flex items-center gap-1 cursor-pointer"
                          >
                            <MessageSquare className="w-3.5 h-3.5" />
                            <span>{sug.adminResponse ? 'Edit Reply' : 'Reply to Student'}</span>
                          </button>
                        )}
                      </div>
                    </div>
                  ))}
                </div>
              )}
            </div>
          </div>
        )}

        {/* TAB 1: PROJECT FLOW & FEATURE SWITCHES */}
        {activeTab === 'flow' && (
          <div className="space-y-6 animate-in fade-in duration-200">
            {/* Feature Toggles Grid */}
            <div className="bg-stone-950 border border-stone-800 rounded-2xl p-5 shadow-sm">
              <div className="flex items-center justify-between mb-4">
                <div>
                  <h3 className="text-sm font-bold text-white flex items-center gap-2">
                    <Sliders className="w-4 h-4 text-emerald-400" />
                    Project Flow Switches (Live Feature Control)
                  </h3>
                  <p className="text-xs text-stone-400 mt-0.5">
                    Toggle system modules on and off instantly for all students and users across the application.
                  </p>
                </div>
              </div>

              {flowSettings && (
                <div className="grid grid-cols-1 md:grid-cols-2 lg:grid-cols-4 gap-3.5">
                  {/* Focus Mode */}
                  <div className="bg-stone-900/90 border border-stone-800 p-3.5 rounded-xl flex items-center justify-between">
                    <div>
                      <div className="text-xs font-bold text-stone-200 flex items-center gap-1.5">
                        <Timer className="w-3.5 h-3.5 text-emerald-400" />
                        Zen Focus Mode
                      </div>
                      <p className="text-[11px] text-stone-400">Deep work timer &amp; audio</p>
                    </div>
                    <button
                      type="button"
                      onClick={() => handleToggleFeature('focusMode')}
                      className={`text-2xl transition-colors cursor-pointer ${
                        flowSettings.featureToggles.focusMode ? 'text-emerald-400' : 'text-stone-600'
                      }`}
                      title="Toggle Focus Mode"
                    >
                      {flowSettings.featureToggles.focusMode ? (
                        <ToggleRight className="w-8 h-8" />
                      ) : (
                        <ToggleLeft className="w-8 h-8" />
                      )}
                    </button>
                  </div>

                  {/* Spaced Revision */}
                  <div className="bg-stone-900/90 border border-stone-800 p-3.5 rounded-xl flex items-center justify-between">
                    <div>
                      <div className="text-xs font-bold text-stone-200 flex items-center gap-1.5">
                        <Brain className="w-3.5 h-3.5 text-purple-400" />
                        Spaced Revision
                      </div>
                      <p className="text-[11px] text-stone-400">Ebbinghaus retention system</p>
                    </div>
                    <button
                      type="button"
                      onClick={() => handleToggleFeature('spacedRevision')}
                      className={`text-2xl transition-colors cursor-pointer ${
                        flowSettings.featureToggles.spacedRevision ? 'text-emerald-400' : 'text-stone-600'
                      }`}
                    >
                      {flowSettings.featureToggles.spacedRevision ? (
                        <ToggleRight className="w-8 h-8" />
                      ) : (
                        <ToggleLeft className="w-8 h-8" />
                      )}
                    </button>
                  </div>

                  {/* Mock Tests */}
                  <div className="bg-stone-900/90 border border-stone-800 p-3.5 rounded-xl flex items-center justify-between">
                    <div>
                      <div className="text-xs font-bold text-stone-200 flex items-center gap-1.5">
                        <CheckCircle2 className="w-3.5 h-3.5 text-amber-400" />
                        Mock Test Tracker
                      </div>
                      <p className="text-[11px] text-stone-400">Scores, accuracy &amp; percentiles</p>
                    </div>
                    <button
                      type="button"
                      onClick={() => handleToggleFeature('mockTests')}
                      className={`text-2xl transition-colors cursor-pointer ${
                        flowSettings.featureToggles.mockTests ? 'text-emerald-400' : 'text-stone-600'
                      }`}
                    >
                      {flowSettings.featureToggles.mockTests ? (
                        <ToggleRight className="w-8 h-8" />
                      ) : (
                        <ToggleLeft className="w-8 h-8" />
                      )}
                    </button>
                  </div>

                  {/* AI Coach */}
                  <div className="bg-stone-900/90 border border-stone-800 p-3.5 rounded-xl flex items-center justify-between">
                    <div>
                      <div className="text-xs font-bold text-stone-200 flex items-center gap-1.5">
                        <Sparkles className="w-3.5 h-3.5 text-indigo-400" />
                        AI Productivity Coach
                      </div>
                      <p className="text-[11px] text-stone-400">Weekly insight generation</p>
                    </div>
                    <button
                      type="button"
                      onClick={() => handleToggleFeature('aiCoach')}
                      className={`text-2xl transition-colors cursor-pointer ${
                        flowSettings.featureToggles.aiCoach ? 'text-emerald-400' : 'text-stone-600'
                      }`}
                    >
                      {flowSettings.featureToggles.aiCoach ? (
                        <ToggleRight className="w-8 h-8" />
                      ) : (
                        <ToggleLeft className="w-8 h-8" />
                      )}
                    </button>
                  </div>

                  {/* Streak Protection */}
                  <div className="bg-stone-900/90 border border-stone-800 p-3.5 rounded-xl flex items-center justify-between">
                    <div>
                      <div className="text-xs font-bold text-stone-200 flex items-center gap-1.5">
                        <Flame className="w-3.5 h-3.5 text-orange-400" />
                        Streak Freezes
                      </div>
                      <p className="text-[11px] text-stone-400">Consistency shield preservation</p>
                    </div>
                    <button
                      type="button"
                      onClick={() => handleToggleFeature('streakProtection')}
                      className={`text-2xl transition-colors cursor-pointer ${
                        flowSettings.featureToggles.streakProtection ? 'text-emerald-400' : 'text-stone-600'
                      }`}
                    >
                      {flowSettings.featureToggles.streakProtection ? (
                        <ToggleRight className="w-8 h-8" />
                      ) : (
                        <ToggleLeft className="w-8 h-8" />
                      )}
                    </button>
                  </div>

                  {/* Quick Notes */}
                  <div className="bg-stone-900/90 border border-stone-800 p-3.5 rounded-xl flex items-center justify-between">
                    <div>
                      <div className="text-xs font-bold text-stone-200 flex items-center gap-1.5">
                        <Layers className="w-3.5 h-3.5 text-teal-400" />
                        Quick Notes Board
                      </div>
                      <p className="text-[11px] text-stone-400">Daily scratchpad &amp; takeaways</p>
                    </div>
                    <button
                      type="button"
                      onClick={() => handleToggleFeature('quickNotes')}
                      className={`text-2xl transition-colors cursor-pointer ${
                        flowSettings.featureToggles.quickNotes ? 'text-emerald-400' : 'text-stone-600'
                      }`}
                    >
                      {flowSettings.featureToggles.quickNotes ? (
                        <ToggleRight className="w-8 h-8" />
                      ) : (
                        <ToggleLeft className="w-8 h-8" />
                      )}
                    </button>
                  </div>

                  {/* Public Registration */}
                  <div className="bg-stone-900/90 border border-stone-800 p-3.5 rounded-xl flex items-center justify-between">
                    <div>
                      <div className="text-xs font-bold text-stone-200 flex items-center gap-1.5">
                        <Users className="w-3.5 h-3.5 text-blue-400" />
                        Public Registration
                      </div>
                      <p className="text-[11px] text-stone-400">Allow new students to sign up</p>
                    </div>
                    <button
                      type="button"
                      onClick={() => handleToggleFeature('publicRegistration')}
                      className={`text-2xl transition-colors cursor-pointer ${
                        flowSettings.featureToggles.publicRegistration ? 'text-emerald-400' : 'text-stone-600'
                      }`}
                    >
                      {flowSettings.featureToggles.publicRegistration ? (
                        <ToggleRight className="w-8 h-8" />
                      ) : (
                        <ToggleLeft className="w-8 h-8" />
                      )}
                    </button>
                  </div>

                  {/* Maintenance Mode */}
                  <div className="bg-stone-900/90 border border-rose-900/40 p-3.5 rounded-xl flex items-center justify-between">
                    <div>
                      <div className="text-xs font-bold text-rose-300 flex items-center gap-1.5">
                        <AlertTriangle className="w-3.5 h-3.5 text-rose-400" />
                        Maintenance Mode
                      </div>
                      <p className="text-[11px] text-stone-400">Limit platform access to Admins</p>
                    </div>
                    <button
                      type="button"
                      onClick={() => handleToggleFeature('maintenanceMode')}
                      className={`text-2xl transition-colors cursor-pointer ${
                        flowSettings.featureToggles.maintenanceMode ? 'text-rose-400' : 'text-stone-600'
                      }`}
                    >
                      {flowSettings.featureToggles.maintenanceMode ? (
                        <ToggleRight className="w-8 h-8" />
                      ) : (
                        <ToggleLeft className="w-8 h-8" />
                      )}
                    </button>
                  </div>
                </div>
              )}
            </div>

            {/* Academic Flow Parameters & Defaults */}
            {flowSettings && (
              <form onSubmit={handleSaveFlowParameters} className="bg-stone-950 border border-stone-800 rounded-2xl p-5 shadow-sm space-y-4">
                <h3 className="text-sm font-bold text-white flex items-center gap-2">
                  <Settings className="w-4 h-4 text-emerald-400" />
                  Academic Standards &amp; Defaults
                </h3>

                <div className="grid grid-cols-1 md:grid-cols-2 gap-4">
                  {/* Default Daily Study Target */}
                  <div>
                    <label className="block text-xs font-semibold text-stone-300 mb-1.5">
                      Default Daily Study Target (Hours)
                    </label>
                    <div className="flex items-center space-x-3">
                      <input
                        type="range"
                        min="1"
                        max="12"
                        step="0.5"
                        value={flowSettings.defaultStudyTargetHours}
                        onChange={(e) =>
                          setFlowSettings({
                            ...flowSettings,
                            defaultStudyTargetHours: Number(e.target.value),
                          })
                        }
                        className="flex-1 accent-emerald-500"
                      />
                      <span className="w-16 px-2 py-1 rounded-lg bg-stone-900 border border-stone-800 text-center font-mono text-xs font-bold text-emerald-400">
                        {flowSettings.defaultStudyTargetHours}h / day
                      </span>
                    </div>
                    <p className="text-[11px] text-stone-500 mt-1">
                      Applied to new students as their daily baseline goal.
                    </p>
                  </div>

                  {/* Active Academic Cycle */}
                  <div>
                    <label className="block text-xs font-semibold text-stone-300 mb-1.5">
                      Active Academic Season / Focus Track
                    </label>
                    <input
                      type="text"
                      value={flowSettings.activeAcademicCycle}
                      onChange={(e) =>
                        setFlowSettings({
                          ...flowSettings,
                          activeAcademicCycle: e.target.value,
                        })
                      }
                      placeholder="e.g. SSC CGL 2026 Tier 1 Prep"
                      className="w-full px-3 py-2 rounded-xl bg-stone-900 border border-stone-800 text-xs text-stone-100 focus:outline-none focus:ring-1 focus:ring-emerald-500"
                    />
                    <p className="text-[11px] text-stone-500 mt-1">
                      Displayed on student onboarding and default plans.
                    </p>
                  </div>
                </div>

                {/* Maintenance Notice Message */}
                <div>
                  <label className="block text-xs font-semibold text-stone-300 mb-1.5">
                    Maintenance Banner Message
                  </label>
                  <input
                    type="text"
                    value={flowSettings.maintenanceNotice || ''}
                    onChange={(e) =>
                      setFlowSettings({
                        ...flowSettings,
                        maintenanceNotice: e.target.value,
                      })
                    }
                    placeholder="Message shown to normal students when maintenance mode is active"
                    className="w-full px-3 py-2 rounded-xl bg-stone-900 border border-stone-800 text-xs text-stone-100 focus:outline-none focus:ring-1 focus:ring-emerald-500"
                  />
                </div>

                <div className="flex justify-end pt-2">
                  <button
                    type="submit"
                    className="flex items-center space-x-1.5 px-4 py-2 rounded-xl text-xs font-bold bg-emerald-600 hover:bg-emerald-500 text-white shadow-md shadow-emerald-950 transition-colors cursor-pointer"
                  >
                    <Check className="w-4 h-4" />
                    <span>Save Flow Parameters</span>
                  </button>
                </div>
              </form>
            )}
          </div>
        )}

        {/* TAB 2: USER DIRECTORY & ACCESS CONTROL */}
        {activeTab === 'users' && (
          <div className="space-y-4 animate-in fade-in duration-200">
            <div className="bg-stone-950 border border-stone-800 rounded-2xl p-5 shadow-sm space-y-4">
              <div className="flex flex-col sm:flex-row items-start sm:items-center justify-between gap-3">
                <div>
                  <h3 className="text-sm font-bold text-white flex items-center gap-2">
                    <Users className="w-4 h-4 text-emerald-400" />
                    User Directory &amp; RBAC Control
                  </h3>
                  <p className="text-xs text-stone-400 mt-0.5">
                    Promote or demote users, directly reset passwords, or suspend problematic accounts.
                  </p>
                </div>

                {/* Filters */}
                <div className="flex items-center space-x-2 w-full sm:w-auto">
                  <div className="relative flex-1 sm:w-60">
                    <Search className="w-3.5 h-3.5 text-stone-500 absolute left-3 top-2.5" />
                    <input
                      type="text"
                      placeholder="Search email or name..."
                      value={userSearchQuery}
                      onChange={(e) => setUserSearchQuery(e.target.value)}
                      className="w-full pl-9 pr-3 py-1.5 rounded-xl bg-stone-900 border border-stone-800 text-xs text-stone-100 focus:outline-none focus:ring-1 focus:ring-emerald-500"
                    />
                  </div>
                  <select
                    value={userRoleFilter}
                    onChange={(e: any) => setUserRoleFilter(e.target.value)}
                    className="px-3 py-1.5 rounded-xl bg-stone-900 border border-stone-800 text-xs text-stone-300 focus:outline-none"
                  >
                    <option value="all">All Roles</option>
                    <option value="admin">Admins Only</option>
                    <option value="user">Students Only</option>
                  </select>
                </div>
              </div>

              {/* Users Table */}
              <div className="overflow-x-auto rounded-xl border border-stone-800">
                <table className="w-full text-left text-xs">
                  <thead className="bg-stone-900/80 text-stone-400 font-semibold uppercase tracking-wider border-b border-stone-800 text-[10px]">
                    <tr>
                      <th className="py-3 px-4">User</th>
                      <th className="py-3 px-4">Role</th>
                      <th className="py-3 px-4">Activity</th>
                      <th className="py-3 px-4">Status</th>
                      <th className="py-3 px-4 text-right">Actions</th>
                    </tr>
                  </thead>
                  <tbody className="divide-y divide-stone-800/60 font-mono">
                    {filteredUsers.length === 0 ? (
                      <tr>
                        <td colSpan={5} className="py-8 text-center text-stone-500 font-sans">
                          No users matched your query.
                        </td>
                      </tr>
                    ) : (
                      filteredUsers.map((u) => {
                        const isSelf = u.id === currentUser.userId || u.email === currentUser.email;
                        return (
                          <tr key={u.id} className="hover:bg-stone-900/40 transition-colors font-sans">
                            <td className="py-3 px-4">
                              <div className="font-bold text-stone-200">{u.name || 'User'}</div>
                              <div className="text-xs text-stone-400 font-mono">{u.email}</div>
                              <div className="text-[10px] text-stone-500">ID: {u.id}</div>
                            </td>

                            <td className="py-3 px-4">
                              <span
                                className={`inline-flex items-center gap-1 px-2.5 py-0.5 rounded-full text-xs font-bold ${
                                  u.role === 'admin'
                                    ? 'bg-amber-500/20 text-amber-300 border border-amber-500/30'
                                    : 'bg-emerald-500/10 text-emerald-300 border border-emerald-500/20'
                                }`}
                              >
                                {u.role === 'admin' ? '👑 Master Admin' : '🎓 Student'}
                              </span>
                            </td>

                            <td className="py-3 px-4 text-xs text-stone-400">
                              <div>{u.tasksCount || 0} tasks • {u.habitsCount || 0} habits</div>
                              <div className="text-[11px] text-stone-500">
                                {u.focusMinutesTotal || 0}m focus logged
                              </div>
                            </td>

                            <td className="py-3 px-4">
                              {u.isDeactivated ? (
                                <span className="inline-flex items-center gap-1 text-xs text-rose-400 font-semibold">
                                  <UserX className="w-3.5 h-3.5" /> Suspended
                                </span>
                              ) : (
                                <span className="inline-flex items-center gap-1 text-xs text-emerald-400 font-semibold">
                                  <UserCheck className="w-3.5 h-3.5" /> Active
                                </span>
                              )}
                            </td>

                            <td className="py-3 px-4 text-right">
                              <div className="flex items-center justify-end space-x-1.5">
                                {/* Role toggle */}
                                <button
                                  type="button"
                                  onClick={() =>
                                    handleChangeUserRole(u.id, u.role === 'admin' ? 'user' : 'admin')
                                  }
                                  disabled={isSelf}
                                  title={
                                    isSelf
                                      ? 'You cannot demote yourself'
                                      : u.role === 'admin'
                                      ? 'Demote to Student'
                                      : 'Promote to Master Admin'
                                  }
                                  className={`p-1.5 rounded-lg border text-xs transition-colors cursor-pointer ${
                                    isSelf
                                      ? 'opacity-40 cursor-not-allowed border-stone-800 text-stone-600'
                                      : u.role === 'admin'
                                      ? 'bg-stone-800 hover:bg-stone-700 text-amber-300 border-stone-700'
                                      : 'bg-stone-800 hover:bg-stone-700 text-stone-300 border-stone-700'
                                  }`}
                                >
                                  {u.role === 'admin' ? 'Demote' : 'Make Admin'}
                                </button>

                                {/* Direct Password Reset */}
                                <button
                                  type="button"
                                  onClick={() => {
                                    setResetPasswordModalUser(u);
                                    setNewPasswordInput('');
                                  }}
                                  title="Reset User Password Directly"
                                  className="p-1.5 rounded-lg bg-stone-800 hover:bg-stone-700 text-stone-300 border border-stone-700 transition-colors cursor-pointer"
                                >
                                  <KeyRound className="w-3.5 h-3.5" />
                                </button>

                                {/* Suspend / Reactivate */}
                                <button
                                  type="button"
                                  onClick={() => handleToggleUserSuspension(u.id, Boolean(u.isDeactivated))}
                                  disabled={isSelf}
                                  title={u.isDeactivated ? 'Reactivate Account' : 'Suspend Account'}
                                  className={`p-1.5 rounded-lg border text-xs transition-colors cursor-pointer ${
                                    isSelf
                                      ? 'opacity-40 cursor-not-allowed border-stone-800 text-stone-600'
                                      : u.isDeactivated
                                      ? 'bg-emerald-950/60 hover:bg-emerald-900/60 text-emerald-300 border-emerald-800'
                                      : 'bg-amber-950/60 hover:bg-amber-900/60 text-amber-300 border-amber-800'
                                  }`}
                                >
                                  {u.isDeactivated ? <UserCheck className="w-3.5 h-3.5" /> : <UserX className="w-3.5 h-3.5" />}
                                </button>

                                {/* Delete User */}
                                <button
                                  type="button"
                                  onClick={() => handleDeleteUser(u)}
                                  disabled={isSelf}
                                  title="Permanently Delete User"
                                  className={`p-1.5 rounded-lg border transition-colors cursor-pointer ${
                                    isSelf
                                      ? 'opacity-40 cursor-not-allowed border-stone-800 text-stone-600'
                                      : 'bg-rose-950/60 hover:bg-rose-900/60 text-rose-300 border-rose-800'
                                  }`}
                                >
                                  <Trash2 className="w-3.5 h-3.5" />
                                </button>
                              </div>
                            </td>
                          </tr>
                        );
                      })
                    )}
                  </tbody>
                </table>
              </div>
            </div>
          </div>
        )}

        {/* TAB 3: GLOBAL BROADCAST ANNOUNCEMENTS */}
        {activeTab === 'announcements' && (
          <div className="space-y-6 animate-in fade-in duration-200">
            {/* Create Announcement Form */}
            <form onSubmit={handleCreateAnnouncement} className="bg-stone-950 border border-stone-800 rounded-2xl p-5 shadow-sm space-y-4">
              <h3 className="text-sm font-bold text-white flex items-center gap-2">
                <Bell className="w-4 h-4 text-amber-400" />
                Dispatch Global Announcement
              </h3>
              <p className="text-xs text-stone-400">
                Broadcast messages directly to all students. Pinned announcements appear in an alert banner at the top of every student's dashboard.
              </p>

              <div className="grid grid-cols-1 sm:grid-cols-3 gap-3.5">
                <div className="sm:col-span-2">
                  <label className="block text-xs font-semibold text-stone-300 mb-1">
                    Announcement Title
                  </label>
                  <input
                    type="text"
                    required
                    placeholder="e.g. SSC CGL 2026 Notification Out • Update Your Study Schedule"
                    value={newAnnTitle}
                    onChange={(e) => setNewAnnTitle(e.target.value)}
                    className="w-full px-3 py-2 rounded-xl bg-stone-900 border border-stone-800 text-xs text-stone-100 focus:outline-none focus:ring-1 focus:ring-emerald-500"
                  />
                </div>

                <div>
                  <label className="block text-xs font-semibold text-stone-300 mb-1">
                    Category Type
                  </label>
                  <select
                    value={newAnnType}
                    onChange={(e: any) => setNewAnnType(e.target.value)}
                    className="w-full px-3 py-2 rounded-xl bg-stone-900 border border-stone-800 text-xs text-stone-300 focus:outline-none"
                  >
                    <option value="info">Information (Blue/Neutral)</option>
                    <option value="warning">Important Alert (Amber)</option>
                    <option value="alert">Critical Notice (Red)</option>
                    <option value="success">Feature Release (Green)</option>
                  </select>
                </div>
              </div>

              <div>
                <label className="block text-xs font-semibold text-stone-300 mb-1">
                  Message Content
                </label>
                <textarea
                  rows={2}
                  required
                  placeholder="Detail text to guide students on actions, syllabus changes, or scheduled maintenance..."
                  value={newAnnMessage}
                  onChange={(e) => setNewAnnMessage(e.target.value)}
                  className="w-full px-3 py-2 rounded-xl bg-stone-900 border border-stone-800 text-xs text-stone-100 focus:outline-none focus:ring-1 focus:ring-emerald-500"
                />
              </div>

              <div className="flex flex-wrap items-center justify-between gap-3 pt-1">
                <label className="flex items-center space-x-2 text-xs text-stone-300 cursor-pointer">
                  <input
                    type="checkbox"
                    checked={newAnnPinned}
                    onChange={(e) => setNewAnnPinned(e.target.checked)}
                    className="rounded bg-stone-900 border-stone-700 text-emerald-500"
                  />
                  <span>Pin to top of student workspace as primary alert banner</span>
                </label>

                <button
                  type="submit"
                  className="flex items-center space-x-1.5 px-4 py-2 rounded-xl text-xs font-bold bg-amber-500 hover:bg-amber-400 text-stone-950 shadow-md transition-colors cursor-pointer"
                >
                  <Send className="w-3.5 h-3.5" />
                  <span>Publish to Platform</span>
                </button>
              </div>
            </form>

            {/* Active Announcements List */}
            <div className="bg-stone-950 border border-stone-800 rounded-2xl p-5 shadow-sm space-y-3">
              <h3 className="text-sm font-bold text-white flex items-center justify-between">
                <span>Active Broadcasts ({announcements.length})</span>
              </h3>

              {announcements.length === 0 ? (
                <p className="text-xs text-stone-500 py-4 text-center">
                  No announcements currently broadcasted.
                </p>
              ) : (
                <div className="space-y-2.5">
                  {announcements.map((ann) => (
                    <div
                      key={ann.id}
                      className={`p-3.5 rounded-xl border flex flex-col sm:flex-row items-start sm:items-center justify-between gap-3 transition-colors ${
                        ann.pinned
                          ? 'bg-amber-950/20 border-amber-800/60'
                          : 'bg-stone-900/60 border-stone-800'
                      }`}
                    >
                      <div className="space-y-1 min-w-0">
                        <div className="flex items-center gap-2 flex-wrap">
                          <span
                            className={`px-2 py-0.5 rounded-full text-[10px] font-bold uppercase tracking-wider ${
                              ann.type === 'alert'
                                ? 'bg-rose-500/20 text-rose-300 border border-rose-500/30'
                                : ann.type === 'warning'
                                ? 'bg-amber-500/20 text-amber-300 border border-amber-500/30'
                                : ann.type === 'success'
                                ? 'bg-emerald-500/20 text-emerald-300 border border-emerald-500/30'
                                : 'bg-blue-500/20 text-blue-300 border border-blue-500/30'
                            }`}
                          >
                            {ann.type}
                          </span>
                          <span className="text-xs font-bold text-stone-100">{ann.title}</span>
                          {ann.pinned && (
                            <span className="text-[10px] text-amber-400 font-semibold flex items-center gap-0.5">
                              <Pin className="w-3 h-3 fill-amber-400" /> Pinned
                            </span>
                          )}
                        </div>
                        <p className="text-xs text-stone-300">{ann.message}</p>
                        <div className="text-[10px] text-stone-500">
                          Published by {ann.authorName || 'Master Admin'} • {new Date(ann.createdAt).toLocaleString()}
                        </div>
                      </div>

                      <div className="flex items-center space-x-2 shrink-0">
                        <button
                          type="button"
                          onClick={() => handleToggleAnnouncementPin(ann)}
                          title={ann.pinned ? 'Unpin' : 'Pin to Top'}
                          className={`p-1.5 rounded-lg border text-xs cursor-pointer ${
                            ann.pinned
                              ? 'bg-amber-500/20 text-amber-300 border-amber-500/40'
                              : 'bg-stone-800 text-stone-400 border-stone-700 hover:text-stone-200'
                          }`}
                        >
                          <Pin className="w-3.5 h-3.5" />
                        </button>
                        <button
                          type="button"
                          onClick={() => handleDeleteAnnouncement(ann.id)}
                          title="Delete Announcement"
                          className="p-1.5 rounded-lg bg-rose-950/40 hover:bg-rose-900/50 text-rose-300 border border-rose-800/60 cursor-pointer"
                        >
                          <Trash2 className="w-3.5 h-3.5" />
                        </button>
                      </div>
                    </div>
                  ))}
                </div>
              )}
            </div>
          </div>
        )}

        {/* TAB 4: CURATED CURRICULUM FLOW & STUDY TEMPLATES */}
        {activeTab === 'templates' && (
          <div className="space-y-6 animate-in fade-in duration-200">
            <div className="bg-stone-950 border border-stone-800 rounded-2xl p-5 shadow-sm space-y-4">
              <div className="flex items-center justify-between">
                <div>
                  <h3 className="text-sm font-bold text-white flex items-center gap-2">
                    <BookOpen className="w-4 h-4 text-emerald-400" />
                    Curated Curriculum Templates Flow
                  </h3>
                  <p className="text-xs text-stone-400 mt-0.5">
                    Pre-configured curriculum packs that students can load directly into their habit streaks and study schedule.
                  </p>
                </div>

                <button
                  type="button"
                  onClick={() => setIsAddingTemplate(!isAddingTemplate)}
                  className="flex items-center space-x-1.5 px-3 py-1.5 rounded-xl text-xs font-bold bg-emerald-600 hover:bg-emerald-500 text-white cursor-pointer"
                >
                  <Plus className="w-3.5 h-3.5" />
                  <span>{isAddingTemplate ? 'Cancel' : 'Create Template'}</span>
                </button>
              </div>

              {/* Add Template Form */}
              {isAddingTemplate && (
                <form
                  onSubmit={async (e) => {
                    e.preventDefault();
                    if (!newTplTitle.trim() || !newTplDescription.trim()) return;
                    try {
                      const res = await authenticatedFetch('/api/admin/templates', {
                        method: 'POST',
                        headers: { 'Content-Type': 'application/json' },
                        body: JSON.stringify({
                          title: newTplTitle.trim(),
                          description: newTplDescription.trim(),
                          targetDailyHours: newTplHours,
                          tags: newTplTags.split(',').map((t) => t.trim()).filter(Boolean),
                          recommendedHabits: [
                            { name: 'Daily Concept Deep Work', frequency: 'daily', targetDays: 30 },
                            { name: 'Problem Solving & Mocks', frequency: 'daily', targetDays: 30 },
                          ],
                          recommendedTopics: [
                            { subject: 'Core', topic: 'Foundation Review' },
                          ],
                          isActive: true,
                        }),
                      });
                      if (!res.ok) throw new Error('Failed to create template');
                      showNotification('Curriculum plan added successfully!');
                      setNewTplTitle('');
                      setNewTplDescription('');
                      setIsAddingTemplate(false);
                      fetchAllData();
                    } catch (err: any) {
                      showNotification(err.message, 'error');
                    }
                  }}
                  className="bg-stone-900/80 border border-stone-800 rounded-xl p-4 space-y-3"
                >
                  <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
                    <div>
                      <label className="block text-xs font-semibold text-stone-300 mb-1">
                        Curriculum Title
                      </label>
                      <input
                        type="text"
                        required
                        placeholder="e.g. UPSC CSE General Studies 60-Day Sprint"
                        value={newTplTitle}
                        onChange={(e) => setNewTplTitle(e.target.value)}
                        className="w-full px-3 py-2 rounded-xl bg-stone-950 border border-stone-800 text-xs text-stone-100 focus:outline-none"
                      />
                    </div>
                    <div>
                      <label className="block text-xs font-semibold text-stone-300 mb-1">
                        Tags (comma separated)
                      </label>
                      <input
                        type="text"
                        placeholder="e.g. UPSC, Civil Services, High Rank"
                        value={newTplTags}
                        onChange={(e) => setNewTplTags(e.target.value)}
                        className="w-full px-3 py-2 rounded-xl bg-stone-950 border border-stone-800 text-xs text-stone-100 focus:outline-none"
                      />
                    </div>
                  </div>

                  <div>
                    <label className="block text-xs font-semibold text-stone-300 mb-1">
                      Description &amp; Strategy
                    </label>
                    <textarea
                      rows={2}
                      required
                      placeholder="Explain the strategy, study rhythm, and daily targets for this plan..."
                      value={newTplDescription}
                      onChange={(e) => setNewTplDescription(e.target.value)}
                      className="w-full px-3 py-2 rounded-xl bg-stone-950 border border-stone-800 text-xs text-stone-100 focus:outline-none"
                    />
                  </div>

                  <div className="flex justify-end space-x-2">
                    <button
                      type="submit"
                      className="px-4 py-1.5 rounded-xl text-xs font-bold bg-emerald-600 hover:bg-emerald-500 text-white cursor-pointer"
                    >
                      Save Template
                    </button>
                  </div>
                </form>
              )}

              {/* Template Cards Grid */}
              <div className="grid grid-cols-1 md:grid-cols-2 gap-4">
                {templates.map((tpl) => (
                  <div
                    key={tpl.id}
                    className="bg-stone-900/60 border border-stone-800 rounded-xl p-4 flex flex-col justify-between space-y-3"
                  >
                    <div>
                      <div className="flex items-center justify-between">
                        <h4 className="text-sm font-bold text-stone-100">{tpl.title}</h4>
                        <span className="text-[10px] font-mono font-bold px-2 py-0.5 rounded-full bg-emerald-500/20 text-emerald-300">
                          {tpl.targetDailyHours}h / day
                        </span>
                      </div>
                      <p className="text-xs text-stone-400 mt-1">{tpl.description}</p>
                      <div className="flex flex-wrap gap-1 mt-2.5">
                        {tpl.tags.map((tag, idx) => (
                          <span
                            key={idx}
                            className="text-[10px] font-medium px-2 py-0.5 rounded-full bg-stone-800 text-stone-300"
                          >
                            #{tag}
                          </span>
                        ))}
                      </div>
                    </div>

                    <div className="border-t border-stone-800/80 pt-2 flex items-center justify-between text-xs text-stone-500">
                      <span>{tpl.recommendedHabits?.length || 0} Core Habits bundled</span>
                      <button
                        type="button"
                        onClick={async () => {
                          if (confirm(`Delete curriculum template "${tpl.title}"?`)) {
                            await authenticatedFetch(`/api/admin/templates/${tpl.id}`, {
                              method: 'DELETE',
                            });
                            showNotification('Template removed');
                            fetchAllData();
                          }
                        }}
                        className="text-rose-400 hover:text-rose-300 cursor-pointer"
                      >
                        <Trash2 className="w-3.5 h-3.5" />
                      </button>
                    </div>
                  </div>
                ))}
              </div>
            </div>
          </div>
        )}

        {/* TAB 5: SYSTEM AUDIT TRAIL */}
        {activeTab === 'audit' && (
          <div className="space-y-4 animate-in fade-in duration-200">
            <div className="bg-stone-950 border border-stone-800 rounded-2xl p-5 shadow-sm space-y-4">
              <div>
                <h3 className="text-sm font-bold text-white flex items-center gap-2">
                  <History className="w-4 h-4 text-emerald-400" />
                  Administrative Audit Trail
                </h3>
                <p className="text-xs text-stone-400 mt-0.5">
                  Immutable chronological log of all administrator operations, permissions modifications, and system flow updates.
                </p>
              </div>

              <div className="overflow-x-auto rounded-xl border border-stone-800">
                <table className="w-full text-left text-xs">
                  <thead className="bg-stone-900/80 text-stone-400 font-semibold uppercase tracking-wider border-b border-stone-800 text-[10px]">
                    <tr>
                      <th className="py-2.5 px-3">Timestamp (IST)</th>
                      <th className="py-2.5 px-3">Admin</th>
                      <th className="py-2.5 px-3">Action</th>
                      <th className="py-2.5 px-3">Details</th>
                    </tr>
                  </thead>
                  <tbody className="divide-y divide-stone-800/60 font-mono text-[11px]">
                    {auditLogs.length === 0 ? (
                      <tr>
                        <td colSpan={4} className="py-8 text-center text-stone-500 font-sans">
                          No audit entries recorded yet.
                        </td>
                      </tr>
                    ) : (
                      auditLogs.map((log) => (
                        <tr key={log.id} className="hover:bg-stone-900/40">
                          <td className="py-2.5 px-3 text-stone-400 whitespace-nowrap">
                            {new Date(log.timestamp).toLocaleString()}
                          </td>
                          <td className="py-2.5 px-3 text-stone-300 font-semibold">{log.adminEmail}</td>
                          <td className="py-2.5 px-3">
                            <span className="px-1.5 py-0.5 rounded text-[10px] font-bold bg-stone-800 text-emerald-300">
                              {log.action}
                            </span>
                          </td>
                          <td className="py-2.5 px-3 text-stone-300 font-sans">{log.details}</td>
                        </tr>
                      ))
                    )}
                  </tbody>
                </table>
              </div>
            </div>
          </div>
        )}
      </main>

      {/* Password Reset Modal */}
      {resetPasswordModalUser && (
        <div className="fixed inset-0 z-50 flex items-center justify-center p-4 bg-black/75 backdrop-blur-xs animate-in fade-in duration-150">
          <div className="w-full max-w-md bg-stone-950 border border-stone-800 rounded-2xl p-5 shadow-2xl space-y-4">
            <div className="flex items-center justify-between border-b border-stone-800 pb-3">
              <h3 className="text-sm font-bold text-white flex items-center gap-2">
                <KeyRound className="w-4 h-4 text-amber-400" />
                Reset Password for User
              </h3>
              <button
                type="button"
                onClick={() => setResetPasswordModalUser(null)}
                className="text-stone-400 hover:text-stone-200 cursor-pointer"
              >
                ✕
              </button>
            </div>

            <p className="text-xs text-stone-400">
              As an administrator, you are updating the password directly for{' '}
              <strong className="text-stone-200">{resetPasswordModalUser.email}</strong>.
            </p>

            <form onSubmit={handleAdminResetPassword} className="space-y-3">
              <div>
                <label className="block text-xs font-semibold text-stone-300 mb-1">
                  New Password (min 6 characters)
                </label>
                <input
                  type="password"
                  required
                  minLength={6}
                  value={newPasswordInput}
                  onChange={(e) => setNewPasswordInput(e.target.value)}
                  placeholder="Enter new secure password"
                  className="w-full px-3 py-2 rounded-xl bg-stone-900 border border-stone-800 text-xs text-stone-100 focus:outline-none focus:ring-1 focus:ring-emerald-500"
                />
              </div>

              <div className="flex justify-end space-x-2 pt-2">
                <button
                  type="button"
                  onClick={() => setResetPasswordModalUser(null)}
                  className="px-3 py-1.5 rounded-xl text-xs text-stone-400 hover:text-stone-200 bg-stone-900 cursor-pointer"
                >
                  Cancel
                </button>
                <button
                  type="submit"
                  disabled={isResettingPassword}
                  className="px-4 py-1.5 rounded-xl text-xs font-bold bg-amber-500 hover:bg-amber-400 text-stone-950 transition-colors cursor-pointer"
                >
                  {isResettingPassword ? 'Updating...' : 'Set Password'}
                </button>
              </div>
            </form>
          </div>
        </div>
      )}
    </div>
  );
};
