import React, { useState, useEffect, useCallback, useMemo, useRef } from 'react';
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
  Send,
  RefreshCw,
  Sliders,
  Check,
  Lightbulb,
  BarChart3,
  MessageSquare,
  ChevronRight,
  Eye,
  Shield,
  TrendingUp,
  Clock,
  ArrowUpRight,
  AlertOctagon,
  X,
  Calendar,
  Award,
  ChevronLeft,
  ChevronsLeft,
  ChevronsRight,
  FileText,
  ListTodo,
  Sun,
  Moon,
} from 'lucide-react';
import {
  ResponsiveContainer,
  ComposedChart,
  Bar,
  Line,
  AreaChart,
  Area,
  XAxis,
  YAxis,
  Tooltip,
  Legend,
  CartesianGrid,
  PieChart,
  Pie,
  Cell,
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
  onToggleTheme?: () => void;
}

type AdminTab =
  | 'overview'
  | 'flow'
  | 'analytics'
  | 'users'
  | 'announcements'
  | 'curriculum'
  | 'settings'
  | 'audit'
  | 'suggestions';

interface UserDetailData {
  id: string;
  name: string;
  email: string;
  role: string;
  createdAt: string;
  lastLoginAt?: string | null;
  isDeactivated: boolean;
  deactivatedAt?: string | null;
  suspensionSource?: 'admin' | 'self' | null;
  stats: {
    totalTasks: number;
    completedTasks: number;
    pendingTasks: number;
    completionRate: number;
    totalHabits: number;
    activeHabits: number;
    habitCompletionsTotal: number;
    focusSessionsCount: number;
    focusMinutesTotal: number;
    mockTestsCount: number;
  };
  mockTestsHistory: Array<{
    id: string;
    title: string;
    date: string;
    subject: string;
    topic?: string;
    questionsAttempted: number;
    questionsCorrect: number;
    accuracy: number;
  }>;
  recentActivity: Array<{
    type: string;
    title: string;
    category?: string;
    status?: string;
    durationMinutes?: number;
    date: string;
  }>;
}

export const AdminPortal: React.FC<AdminPortalProps> = ({
  currentUser,
  onBackToStudentView,
  onRefreshSession,
  theme: propTheme,
  onToggleTheme: propToggleTheme,
}) => {
  const currentTheme = propTheme || 'dark';
  const handleToggleTheme = propToggleTheme || (() => {});

  const [activeTab, setActiveTab] = useState<AdminTab>('overview');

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

  // Loading & Notification states
  const [isLoading, setIsLoading] = useState(true);
  const [statusMessage, setStatusMessage] = useState<{ text: string; type: 'success' | 'error' | 'info' } | null>(null);
  const [deletionSuccessSummary, setDeletionSuccessSummary] = useState<any | null>(null);

  // User Directory Filters & Pagination
  const [userSearchQuery, setUserSearchQuery] = useState('');
  const [userRoleFilter, setUserRoleFilter] = useState<'all' | 'admin' | 'user'>('all');
  const [userStatusFilter, setUserStatusFilter] = useState<'all' | 'active' | 'suspended'>('all');
  const [userSortBy, setUserSortBy] = useState<'date' | 'name' | 'email' | 'tasks' | 'studyTime'>('date');
  const [userSortOrder, setUserSortOrder] = useState<'asc' | 'desc'>('desc');
  const [currentPage, setCurrentPage] = useState(1);
  const [usersTotal, setUsersTotal] = useState(0);
  const [usersTotalPages, setUsersTotalPages] = useState(1);
  const pageSize = 12;

  // Modals & Drawers
  const [selectedUserDetail, setSelectedUserDetail] = useState<UserDetailData | null>(null);
  const [isLoadingUserDetail, setIsLoadingUserDetail] = useState(false);
  const [deleteModalUser, setDeleteModalUser] = useState<AdminUserListItem | null>(null);
  const [deleteConfirmCheckbox, setDeleteConfirmCheckbox] = useState(false);
  const [isDeletingUser, setIsDeletingUser] = useState(false);
  const [deleteErrorMessage, setDeleteErrorMessage] = useState<string | null>(null);

  // Password reset modal state
  const [resetPasswordModalUser, setResetPasswordModalUser] = useState<AdminUserListItem | null>(null);
  const [newPasswordInput, setNewPasswordInput] = useState('');
  const [isResettingPassword, setIsResettingPassword] = useState(false);

  // Announcements form state
  const [newAnnTitle, setNewAnnTitle] = useState('');
  const [newAnnMessage, setNewAnnMessage] = useState('');
  const [newAnnType, setNewAnnType] = useState<'info' | 'warning' | 'alert' | 'success'>('info');
  const [newAnnPinned, setNewAnnPinned] = useState(false);

  // Curriculum Template form state
  const [isAddingTemplate, setIsAddingTemplate] = useState(false);
  const [newTplTitle, setNewTplTitle] = useState('');
  const [newTplDescription, setNewTplDescription] = useState('');
  const [newTplHours, setNewTplHours] = useState(4);
  const [newTplTags, setNewTplTags] = useState('SSC CGL, High Intensity');

  // Audit Logs filter
  const [auditSearchQuery, setAuditSearchQuery] = useState('');
  const [auditActionFilter, setAuditActionFilter] = useState('all');

  const notificationTimerRef = useRef<number | null>(null);
  const showNotification = useCallback((text: string, type: 'success' | 'error' | 'info' = 'success') => {
    setStatusMessage({ text, type });
    if (notificationTimerRef.current !== null) {
      window.clearTimeout(notificationTimerRef.current);
    }
    notificationTimerRef.current = window.setTimeout(() => {
      setStatusMessage(null);
      notificationTimerRef.current = null;
    }, 5000);
  }, []);

  useEffect(() => {
    return () => {
      if (notificationTimerRef.current !== null) {
        window.clearTimeout(notificationTimerRef.current);
      }
    };
  }, []);

  // Guard to prevent overlapping concurrent telemetry syncs
  const isFetchingRef = useRef(false);
  const analyticsDaysRef = useRef(analyticsDays);
  analyticsDaysRef.current = analyticsDays;
  const userQueryRef = useRef({
    page: currentPage,
    search: userSearchQuery,
    role: userRoleFilter,
    status: userStatusFilter,
    sortBy: userSortBy,
    sortOrder: userSortOrder,
  });
  userQueryRef.current = {
    page: currentPage,
    search: userSearchQuery,
    role: userRoleFilter,
    status: userStatusFilter,
    sortBy: userSortBy,
    sortOrder: userSortOrder,
  };
  const hasLoadedInitialRef = useRef(false);

  // Fetch all administrative telemetry & records (manual refresh & initial load)
  const fetchAllData = useCallback(async () => {
    if (isFetchingRef.current) return;
    isFetchingRef.current = true;
    setIsLoading(true);
    try {
      const q = userQueryRef.current;
      const initialUserParams = new URLSearchParams({
        page: String(q.page),
        limit: String(pageSize),
        sortBy: q.sortBy,
        sortOrder: q.sortOrder,
      });
      if (q.search.trim()) initialUserParams.set('search', q.search.trim());
      if (q.role !== 'all') initialUserParams.set('role', q.role);
      if (q.status !== 'all') initialUserParams.set('status', q.status);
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
        authenticatedFetch(`/api/admin/users?${initialUserParams.toString()}`),
        authenticatedFetch('/api/admin/flow-settings'),
        authenticatedFetch('/api/admin/announcements'),
        authenticatedFetch('/api/admin/templates'),
        authenticatedFetch('/api/admin/audit-logs'),
        authenticatedFetch(`/api/admin/analytics?days=${analyticsDaysRef.current}`),
        authenticatedFetch('/api/admin/smart-suggestions'),
        authenticatedFetch('/api/admin/student-suggestions'),
      ]);

      if (metricsRes.ok) {
        const d = await metricsRes.json();
        if (d.success) setMetrics(d.metrics);
      }
      if (usersRes.ok) {
        const d = await usersRes.json();
        if (d.success) {
          setUsers(d.users || []);
          setUsersTotal(typeof d.total === 'number' ? d.total : (d.users || []).length);
          setUsersTotalPages(typeof d.totalPages === 'number' ? Math.max(1, d.totalPages) : 1);
        }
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
      hasLoadedInitialRef.current = true;
    } catch (err: any) {
      showNotification('Failed to sync administration data: ' + err.message, 'error');
    } finally {
      setIsLoading(false);
      isFetchingRef.current = false;
    }
  }, [showNotification]);

  useEffect(() => {
    fetchAllData();
  }, [fetchAllData]);

  // Dedicated lightweight fetch when switching analytics timeframe (1 request instead of 9)
  useEffect(() => {
    if (!hasLoadedInitialRef.current) return;
    let cancelled = false;
    authenticatedFetch(`/api/admin/analytics?days=${analyticsDays}`)
      .then((res) => (res.ok ? res.json() : null))
      .then((d) => {
        if (!cancelled && d?.success) {
          setAnalytics(d.analytics);
        }
      })
      .catch(() => {
        if (!cancelled) showNotification('Failed to refresh analytics range', 'error');
      });
    return () => {
      cancelled = true;
    };
  }, [analyticsDays, showNotification]);

  // Load Individual User Details Modal
  const handleOpenUserDetails = async (user: AdminUserListItem) => {
    setIsLoadingUserDetail(true);
    setSelectedUserDetail(null);
    try {
      const res = await authenticatedFetch(`/api/admin/users/${user.id}/details`);
      const data = await res.json();
      if (res.ok && data.success && data.user) {
        setSelectedUserDetail(data.user);
      } else {
        showNotification(data.error || 'Failed to load user profile details', 'error');
      }
    } catch (err: any) {
      showNotification(err.message, 'error');
    } finally {
      setIsLoadingUserDetail(false);
    }
  };

  // Toggle Feature Switch
  const handleToggleFeature = async (featureKey: keyof SystemFlowSettings['featureToggles']) => {
    if (!flowSettings) return;
    const previousSettings = flowSettings;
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
      const data = await res.json().catch(() => null);
      if (data?.success && data.flowSettings) {
        setFlowSettings(data.flowSettings);
      }
      showNotification(`Feature "${String(featureKey)}" is now ${!currentVal ? 'ENABLED' : 'DISABLED'}`);
      // Refresh only audit logs so the audit trail stays current without triggering 9 requests
      authenticatedFetch('/api/admin/audit-logs')
        .then((r) => (r.ok ? r.json() : null))
        .then((d) => {
          if (d?.success) setAuditLogs(d.auditLogs);
        })
        .catch(() => {});
    } catch {
      setFlowSettings(previousSettings);
      showNotification('Could not update feature toggle', 'error');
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
      showNotification('Project flow parameters saved successfully!');
      fetchAllData();
    } catch {
      showNotification('Failed to update flow parameters', 'error');
    }
  };

  // Change User Role (Admin / Student)
  const handleChangeUserRole = async (targetUser: AdminUserListItem, newRole: 'user' | 'admin') => {
    if (targetUser.id === currentUser.userId && newRole === 'user') {
      showNotification('Security guard: You cannot demote your own administrator account.', 'error');
      return;
    }
    try {
      const res = await authenticatedFetch(`/api/admin/users/${targetUser.id}/role`, {
        method: 'PATCH',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ role: newRole }),
      });
      const data = await res.json();
      if (!res.ok || !data.success) {
        throw new Error(data.error || 'Role update failed');
      }
      showNotification(`User role updated to ${newRole.toUpperCase()}`);
      fetchAllData();
      if (onRefreshSession && targetUser.id === currentUser.userId) {
        onRefreshSession();
      }
    } catch (err: any) {
      showNotification(err.message, 'error');
    }
  };

  // Toggle User Suspension
  const handleToggleUserSuspension = async (targetUser: AdminUserListItem) => {
    if (targetUser.id === currentUser.userId) {
      showNotification('Security guard: You cannot suspend your own administrator account.', 'error');
      return;
    }
    try {
      const res = await authenticatedFetch(`/api/admin/users/${targetUser.id}/status`, {
        method: 'PATCH',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ isDeactivated: !targetUser.isDeactivated }),
      });
      const data = await res.json();
      if (!res.ok || !data.success) {
        throw new Error(data.error || 'Status update failed');
      }
      showNotification(`User account ${!targetUser.isDeactivated ? 'SUSPENDED' : 'REACTIVATED'}`);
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

  // Open Permanent Delete Confirmation Modal
  const handleOpenDeleteModal = (targetUser: AdminUserListItem) => {
    setDeleteModalUser(targetUser);
    setDeleteConfirmCheckbox(false);
    setDeleteErrorMessage(null);
  };

  // Execute Complete Cascade User Deletion (Highest Priority Requirement)
  const handleConfirmPermanentDelete = async () => {
    if (!deleteModalUser) return;
    setIsDeletingUser(true);
    setDeleteErrorMessage(null);

    try {
      const res = await authenticatedFetch(`/api/admin/users/${deleteModalUser.id}`, {
        method: 'DELETE',
      });
      const data = await res.json();

      if (!res.ok || !data.success) {
        const errMsg = data.error || 'User deletion failed on the backend.';
        setDeleteErrorMessage(errMsg);
        showNotification(errMsg, 'error');
        setIsDeletingUser(false);
        return;
      }

      // Success: Close modal and display rich confirmation summary
      const summary = data.deletionSummary || {
        targetUserEmail: deleteModalUser.email,
        deletedCounts: { user: 1 },
      };
      setDeletionSuccessSummary(summary);
      setDeleteModalUser(null);
      showNotification(`Account ${deleteModalUser.email} and all associated records permanently purged.`, 'success');

      // Refresh directory and dashboard metrics
      await fetchAllData();
    } catch (err: any) {
      const msg = err.message || 'Network error during user cascade deletion';
      setDeleteErrorMessage(msg);
      showNotification(msg, 'error');
    } finally {
      setIsDeletingUser(false);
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
      if (!res.ok) throw new Error('Create failed');
      showNotification('Broadcast announcement published!');
      setNewAnnTitle('');
      setNewAnnMessage('');
      fetchAllData();
    } catch (err: any) {
      showNotification(err.message, 'error');
    }
  };

  const handleDeleteAnnouncement = async (id: string) => {
    try {
      const res = await authenticatedFetch(`/api/admin/announcements/${id}`, { method: 'DELETE' });
      if (!res.ok) throw new Error('Delete failed');
      showNotification('Announcement removed');
      fetchAllData();
    } catch (err: any) {
      showNotification(err.message, 'error');
    }
  };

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

  // Create Curriculum Template
  const handleCreateTemplate = async (e: React.FormEvent) => {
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
          isActive: true,
        }),
      });
      if (!res.ok) throw new Error('Create failed');
      showNotification('Curriculum blueprint saved!');
      setIsAddingTemplate(false);
      setNewTplTitle('');
      setNewTplDescription('');
      fetchAllData();
    } catch (err: any) {
      showNotification(err.message, 'error');
    }
  };

  const handleDeleteTemplate = async (id: string) => {
    try {
      const res = await authenticatedFetch(`/api/admin/templates/${id}`, { method: 'DELETE' });
      if (!res.ok) throw new Error('Delete failed');
      showNotification('Curriculum template removed');
      fetchAllData();
    } catch (err: any) {
      showNotification(err.message, 'error');
    }
  };

  // Server-side filtered, sorted, and paginated user directory fetch
  useEffect(() => {
    if (!hasLoadedInitialRef.current) return;
    let cancelled = false;
    const timer = window.setTimeout(() => {
      const params = new URLSearchParams({
        page: String(currentPage),
        limit: String(pageSize),
        sortBy: userSortBy,
        sortOrder: userSortOrder,
      });
      if (userSearchQuery.trim()) params.set('search', userSearchQuery.trim());
      if (userRoleFilter !== 'all') params.set('role', userRoleFilter);
      if (userStatusFilter !== 'all') params.set('status', userStatusFilter);

      authenticatedFetch(`/api/admin/users?${params.toString()}`)
        .then((res) => (res.ok ? res.json() : null))
        .then((d) => {
          if (!cancelled && d?.success) {
            setUsers(d.users || []);
            setUsersTotal(typeof d.total === 'number' ? d.total : (d.users || []).length);
            setUsersTotalPages(typeof d.totalPages === 'number' ? Math.max(1, d.totalPages) : 1);
          }
        })
        .catch(() => {
          if (!cancelled) showNotification('Failed to load users page', 'error');
        });
    }, userSearchQuery.trim() ? 200 : 0);
    return () => {
      cancelled = true;
      window.clearTimeout(timer);
    };
  }, [currentPage, pageSize, userSearchQuery, userRoleFilter, userStatusFilter, userSortBy, userSortOrder, showNotification]);

  const totalPages = usersTotalPages;
  const paginatedUsers = users;

  // Filtered Audit Logs
  const filteredAuditLogs = useMemo(() => {
    let logs = [...auditLogs];
    if (auditActionFilter !== 'all') {
      logs = logs.filter((l) => l.action === auditActionFilter);
    }
    if (auditSearchQuery.trim()) {
      const q = auditSearchQuery.trim().toLowerCase();
      logs = logs.filter(
        (l) =>
          l.adminEmail.toLowerCase().includes(q) ||
          l.action.toLowerCase().includes(q) ||
          l.details.toLowerCase().includes(q) ||
          (l.targetUserEmail && l.targetUserEmail.toLowerCase().includes(q))
      );
    }
    return logs;
  }, [auditLogs, auditActionFilter, auditSearchQuery]);

  // Unique Audit Action Types for filter dropdown
  const uniqueAuditActions = useMemo(() => {
    const set = new Set<string>();
    auditLogs.forEach((l) => {
      if (l.action) set.add(l.action);
    });
    return Array.from(set);
  }, [auditLogs]);

  return (
    <div className="min-h-screen bg-stone-50 dark:bg-stone-950 text-stone-900 dark:text-stone-100 font-sans selection:bg-emerald-500 selection:text-white flex flex-col transition-colors duration-200">
      {/* 1. TOP HEADER - ENTERPRISE COMMAND CENTER BAR */}
      <header className="border-b border-stone-200 dark:border-stone-800 bg-white/95 dark:bg-stone-900/90 backdrop-blur-md sticky top-0 z-30 px-4 md:px-8 py-3.5">
        <div className="max-w-7xl mx-auto flex flex-col md:flex-row md:items-center justify-between gap-3">
          <div className="flex items-center gap-3.5">
            <div className="w-10 h-10 rounded-xl bg-emerald-500/10 border border-emerald-500/30 flex items-center justify-center text-emerald-600 dark:text-emerald-400 shadow-sm shadow-emerald-950/20 dark:shadow-emerald-950/40">
              <ShieldCheck className="w-5 h-5" />
            </div>
            <div>
              <div className="flex items-center gap-2.5">
                <h1 className="text-lg md:text-xl font-bold tracking-tight text-stone-900 dark:text-white flex items-center gap-2">
                  Platform Admin Command Center
                </h1>
                <span className="inline-flex items-center gap-1.5 px-2.5 py-0.5 rounded-md text-[11px] font-semibold bg-emerald-500/15 dark:bg-emerald-500/20 text-emerald-700 dark:text-emerald-300 border border-emerald-500/30">
                  MASTER CONTROL
                </span>
              </div>
              <p className="text-xs text-stone-500 dark:text-stone-400 mt-0.5 flex items-center gap-2">
                <span>Enterprise SaaS Administration</span>
                <span className="text-stone-400 dark:text-stone-600">•</span>
                <span className="text-stone-600 dark:text-stone-400 font-mono text-[11px]">{metrics?.serverTimeIST || 'Asia/Kolkata'}</span>
              </p>
            </div>
          </div>

          <div className="flex items-center gap-2.5 self-end md:self-auto">
            {/* MongoDB Connection Status Pill */}
            <div className="hidden sm:flex items-center gap-2 px-3 py-1.5 rounded-lg bg-stone-100 dark:bg-stone-900 border border-stone-200 dark:border-stone-800 text-xs">
              <Database className={`w-3.5 h-3.5 ${metrics?.databaseStatus?.connected !== false ? 'text-emerald-600 dark:text-emerald-400' : 'text-amber-500 dark:text-amber-400'}`} />
              <span className="text-stone-700 dark:text-stone-300">
                {metrics?.databaseStatus?.connected !== false ? 'MongoDB Atlas' : 'Local Fallback'}
              </span>
              <span className={`w-2 h-2 rounded-full ${metrics?.databaseStatus?.connected !== false ? 'bg-emerald-500' : 'bg-amber-500'}`} />
            </div>

            {/* Refresh Telemetry */}
            <button
              id="admin-refresh-telemetry-btn"
              onClick={fetchAllData}
              disabled={isLoading}
              className="p-2 rounded-lg bg-stone-100 dark:bg-stone-900 hover:bg-stone-200 dark:hover:bg-stone-800 text-stone-700 dark:text-stone-300 hover:text-stone-900 dark:hover:text-white border border-stone-200 dark:border-stone-800 transition-colors disabled:opacity-50 cursor-pointer"
              title="Refresh Platform Telemetry"
              aria-label="Refresh Platform Telemetry"
            >
              <RefreshCw className={`w-4 h-4 ${isLoading ? 'animate-spin text-emerald-600 dark:text-emerald-400' : ''}`} />
            </button>

            {/* Dark / Light Theme Toggle Button */}
            <button
              id="admin-theme-toggle-btn"
              type="button"
              onClick={handleToggleTheme}
              aria-label={`Switch to ${currentTheme === 'dark' ? 'light' : 'dark'} mode`}
              title={`Switch to ${currentTheme === 'dark' ? 'light' : 'dark'} mode`}
              className="p-2 rounded-lg bg-stone-100 dark:bg-stone-900 hover:bg-stone-200 dark:hover:bg-stone-800 text-stone-700 dark:text-amber-400 border border-stone-200 dark:border-stone-800 transition-all cursor-pointer flex items-center justify-center shrink-0"
            >
              {currentTheme === 'dark' ? (
                <Sun className="w-4 h-4 text-amber-400 transition-transform duration-200 hover:rotate-45" />
              ) : (
                <Moon className="w-4 h-4 text-stone-600 transition-transform duration-200 hover:-rotate-12" />
              )}
            </button>

            {/* Switch to User Interface Button */}
            <button
              onClick={onBackToStudentView}
              className="admin-switch-to-user-interface-btn inline-flex items-center gap-2 px-3.5 py-1.5 rounded-lg bg-emerald-600 hover:bg-emerald-500 text-white text-xs font-semibold shadow-sm shadow-emerald-950/50 transition-all hover:scale-[1.02] active:scale-[0.98] cursor-pointer"
            >
              <ArrowLeft className="w-3.5 h-3.5" />
              <span>Switch to User Interface</span>
            </button>
          </div>
        </div>
      </header>

      {/* 2. NAVIGATION BAR - 8 CLEAN ACCESSIBLE SECTIONS */}
      <nav className="border-b border-stone-200 dark:border-stone-800/80 bg-stone-100/80 dark:bg-stone-900/60 sticky top-[69px] z-20 backdrop-blur-sm">
        <div className="max-w-7xl mx-auto px-4 md:px-8">
          <div className="flex items-center gap-1.5 overflow-x-auto scrollbar-none py-2">
            {[
              { id: 'overview', label: 'Overview', icon: Activity },
              { id: 'flow', label: 'Project Flow & Switches', icon: Sliders },
              { id: 'analytics', label: 'Analytics & Charts', icon: BarChart3 },
              { id: 'users', label: 'User Directory & RBAC', icon: Users, badge: metrics?.totalUsers ?? usersTotal },
              { id: 'announcements', label: 'Global Announcements', icon: Bell, badge: announcements.filter((a) => a.active).length },
              { id: 'curriculum', label: 'Curriculum Management', icon: BookOpen },
              { id: 'settings', label: 'System Settings', icon: Settings },
              { id: 'audit', label: 'Audit Logs', icon: History },
              { id: 'suggestions', label: 'Smart Suggestions & Feedback', icon: Sparkles, badge: studentSuggestions.length },
            ].map((tab) => {
              const Icon = tab.icon;
              const isActive = activeTab === tab.id;
              return (
                <button
                  key={tab.id}
                  onClick={() => {
                    setActiveTab(tab.id as AdminTab);
                    setDeletionSuccessSummary(null);
                  }}
                  className={`flex items-center gap-2 px-3.5 py-2 rounded-lg text-xs font-medium whitespace-nowrap transition-all ${
                    isActive
                      ? 'bg-emerald-500/15 text-emerald-600 dark:text-emerald-400 border border-emerald-500/30 shadow-sm'
                      : 'text-stone-600 dark:text-stone-400 hover:text-stone-900 dark:hover:text-stone-200 hover:bg-stone-200/70 dark:hover:bg-stone-850 border border-transparent'
                  }`}
                >
                  <Icon className={`w-3.5 h-3.5 ${isActive ? 'text-emerald-600 dark:text-emerald-400' : 'text-stone-400'}`} />
                  <span>{tab.label}</span>
                  {tab.badge !== undefined && tab.badge > 0 && (
                    <span
                      className={`text-[10px] px-1.5 py-0.2 rounded-full font-mono ${
                        isActive
                          ? 'bg-emerald-500/30 text-emerald-800 dark:text-emerald-200'
                          : 'bg-stone-200 dark:bg-stone-800 text-stone-600 dark:text-stone-400'
                      }`}
                    >
                      {tab.badge}
                    </span>
                  )}
                </button>
              );
            })}
          </div>
        </div>
      </nav>

      {/* STATUS & FEEDBACK NOTIFICATION BANNER */}
      {statusMessage && (
        <div className="max-w-7xl mx-auto px-4 md:px-8 mt-4 w-full">
          <div
            className={`flex items-center justify-between gap-3 px-4 py-2.5 rounded-lg border text-xs font-medium ${
              statusMessage.type === 'error'
                ? 'bg-rose-500/10 border-rose-500/30 text-rose-300'
                : statusMessage.type === 'info'
                ? 'bg-blue-500/10 border-blue-500/30 text-blue-300'
                : 'bg-emerald-500/10 border-emerald-500/30 text-emerald-300'
            }`}
          >
            <div className="flex items-center gap-2.5">
              {statusMessage.type === 'error' ? (
                <AlertTriangle className="w-4 h-4 text-rose-400 shrink-0" />
              ) : (
                <CheckCircle2 className="w-4 h-4 text-emerald-400 shrink-0" />
              )}
              <span>{statusMessage.text}</span>
            </div>
            <button
              onClick={() => setStatusMessage(null)}
              className="text-stone-400 hover:text-white"
            >
              <X className="w-3.5 h-3.5" />
            </button>
          </div>
        </div>
      )}

      {/* CASCADE DELETION CONFIRMATION REPORT CARD */}
      {deletionSuccessSummary && (
        <div className="max-w-7xl mx-auto px-4 md:px-8 mt-4 w-full">
          <div className="p-4 rounded-xl bg-white dark:bg-stone-900/90 border border-emerald-500/40 shadow-lg text-stone-900 dark:text-stone-100">
            <div className="flex items-start justify-between gap-4">
              <div className="flex items-start gap-3">
                <div className="w-8 h-8 rounded-lg bg-emerald-500/20 text-emerald-600 dark:text-emerald-400 flex items-center justify-center shrink-0">
                  <Check className="w-4 h-4" />
                </div>
                <div>
                  <h4 className="text-sm font-semibold text-stone-900 dark:text-white flex items-center gap-2">
                    Verified Permanent Cascade Deletion Completed
                    <span className="text-[11px] px-2 py-0.5 rounded bg-emerald-500/20 text-emerald-700 dark:text-emerald-300 font-mono">
                      {deletionSuccessSummary.storageMode || 'MongoDB Atlas'}
                    </span>
                  </h4>
                  <p className="text-xs text-stone-600 dark:text-stone-300 mt-1">
                    User <span className="font-mono text-emerald-600 dark:text-emerald-300">{deletionSuccessSummary.targetUserEmail}</span> and all associated data records were permanently deleted.
                  </p>

                  {/* Record deletion counts breakdown */}
                  {deletionSuccessSummary.deletedCounts && (
                    <div className="flex flex-wrap items-center gap-2.5 mt-3 pt-3 border-t border-stone-200 dark:border-stone-800 text-[11px] text-stone-600 dark:text-stone-300 font-mono">
                      <span className="px-2 py-0.5 rounded bg-stone-100 dark:bg-stone-800">Users: {deletionSuccessSummary.deletedCounts.user ?? 1}</span>
                      <span className="px-2 py-0.5 rounded bg-stone-100 dark:bg-stone-800">Tasks: {deletionSuccessSummary.deletedCounts.tasks ?? 0}</span>
                      <span className="px-2 py-0.5 rounded bg-stone-100 dark:bg-stone-800">Habits: {deletionSuccessSummary.deletedCounts.habits ?? 0}</span>
                      <span className="px-2 py-0.5 rounded bg-stone-100 dark:bg-stone-800">Focus Sessions: {deletionSuccessSummary.deletedCounts.focusSessions ?? 0}</span>
                      <span className="px-2 py-0.5 rounded bg-stone-100 dark:bg-stone-800">Habit Logs: {deletionSuccessSummary.deletedCounts.habitCompletions ?? 0}</span>
                      <span className="px-2 py-0.5 rounded bg-stone-100 dark:bg-stone-800">Task Logs: {deletionSuccessSummary.deletedCounts.taskCompletions ?? 0}</span>
                      <span className="px-2 py-0.5 rounded bg-stone-100 dark:bg-stone-800">Categories: {deletionSuccessSummary.deletedCounts.categories ?? 0}</span>
                    </div>
                  )}
                </div>
              </div>
              <button
                onClick={() => setDeletionSuccessSummary(null)}
                className="text-stone-400 hover:text-stone-600 dark:hover:text-white p-1"
              >
                <X className="w-4 h-4" />
              </button>
            </div>
          </div>
        </div>
      )}

      {/* 3. MAIN DASHBOARD CONTENT AREA */}
      <main className="max-w-7xl mx-auto px-4 md:px-8 py-6 flex-1 w-full">
        {/* ========================================================
            TAB 1: DASHBOARD OVERVIEW
           ======================================================== */}
        {activeTab === 'overview' && (
          <div className="space-y-6">
            {/* KPI METRIC SUMMARY CARDS */}
            <div className="grid grid-cols-2 sm:grid-cols-2 lg:grid-cols-4 gap-3.5 md:gap-4">
              {/* Card 1: Total Users */}
              <div className="p-4 rounded-xl bg-white dark:bg-stone-900 border border-stone-200/80 dark:border-stone-800 hover:border-stone-300 dark:hover:border-stone-700 shadow-xs transition-all">
                <div className="flex items-center justify-between">
                  <span className="text-xs font-medium text-stone-500 dark:text-stone-400">Total Users</span>
                  <div className="w-8 h-8 rounded-lg bg-emerald-500/10 text-emerald-600 dark:text-emerald-400 flex items-center justify-center">
                    <Users className="w-4 h-4" />
                  </div>
                </div>
                <div className="mt-2.5 flex items-baseline gap-2">
                  <span className="text-2xl font-bold text-stone-900 dark:text-white tracking-tight font-mono">
                    {metrics?.totalUsers ?? users.length}
                  </span>
                  <span className="text-xs text-emerald-600 dark:text-emerald-400 font-medium flex items-center">
                    <TrendingUp className="w-3 h-3 mr-0.5" />
                    Active
                  </span>
                </div>
                <div className="mt-2 flex items-center justify-between text-[11px] text-stone-500 dark:text-stone-400 border-t border-stone-100 dark:border-stone-800/80 pt-2">
                  <span>Admins: {metrics?.adminUsers ?? users.filter((u) => u.role === 'admin').length}</span>
                  <span>Students: {metrics?.studentUsers ?? users.filter((u) => u.role !== 'admin').length}</span>
                </div>
              </div>

              {/* Card 2: Active Today */}
              <div className="p-4 rounded-xl bg-white dark:bg-stone-900 border border-stone-200/80 dark:border-stone-800 hover:border-stone-300 dark:hover:border-stone-700 shadow-xs transition-all">
                <div className="flex items-center justify-between">
                  <span className="text-xs font-medium text-stone-500 dark:text-stone-400">Active Users Today</span>
                  <div className="w-8 h-8 rounded-lg bg-teal-500/10 text-teal-600 dark:text-teal-400 flex items-center justify-center">
                    <Activity className="w-4 h-4" />
                  </div>
                </div>
                <div className="mt-2.5 flex items-baseline gap-2">
                  <span className="text-2xl font-bold text-stone-900 dark:text-white tracking-tight font-mono">
                    {metrics?.activeUsersToday ?? 1}
                  </span>
                  <span className="text-xs text-teal-600 dark:text-teal-400 font-medium">Today in IST</span>
                </div>
                <div className="mt-2 text-[11px] text-stone-500 dark:text-stone-400 border-t border-stone-100 dark:border-stone-800/80 pt-2 truncate">
                  Platform engagement today
                </div>
              </div>

              {/* Card 3: Tasks & Habits */}
              <div className="p-4 rounded-xl bg-white dark:bg-stone-900 border border-stone-200/80 dark:border-stone-800 hover:border-stone-300 dark:hover:border-stone-700 shadow-xs transition-all">
                <div className="flex items-center justify-between">
                  <span className="text-xs font-medium text-stone-500 dark:text-stone-400">Tasks &amp; Habits Tracked</span>
                  <div className="w-8 h-8 rounded-lg bg-indigo-500/10 text-indigo-600 dark:text-indigo-400 flex items-center justify-center">
                    <ListTodo className="w-4 h-4" />
                  </div>
                </div>
                <div className="mt-2.5 flex items-baseline gap-2">
                  <span className="text-2xl font-bold text-stone-900 dark:text-white tracking-tight font-mono">
                    {metrics?.totalTasksTracked ?? 0}
                  </span>
                  <span className="text-xs text-indigo-600 dark:text-indigo-400 font-medium">Tasks</span>
                </div>
                <div className="mt-2 flex items-center justify-between text-[11px] text-stone-500 dark:text-stone-400 border-t border-stone-100 dark:border-stone-800/80 pt-2">
                  <span>Habits: {metrics?.totalHabitsActive ?? 0}</span>
                  <span>Revisions: {metrics?.totalSpacedRevisions ?? 0}</span>
                </div>
              </div>

              {/* Card 4: Study Time & Mock Tests */}
              <div className="p-4 rounded-xl bg-white dark:bg-stone-900 border border-stone-200/80 dark:border-stone-800 hover:border-stone-300 dark:hover:border-stone-700 shadow-xs transition-all">
                <div className="flex items-center justify-between">
                  <span className="text-xs font-medium text-stone-500 dark:text-stone-400">Total Study Time</span>
                  <div className="w-8 h-8 rounded-lg bg-amber-500/10 text-amber-600 dark:text-amber-400 flex items-center justify-center">
                    <Timer className="w-4 h-4" />
                  </div>
                </div>
                <div className="mt-2.5 flex items-baseline gap-2">
                  <span className="text-2xl font-bold text-stone-900 dark:text-white tracking-tight font-mono">
                    {metrics?.totalFocusHoursLogged ?? 0}h
                  </span>
                  <span className="text-xs text-amber-600 dark:text-amber-400 font-medium">Focus Logged</span>
                </div>
                <div className="mt-2 flex items-center justify-between text-[11px] text-stone-500 dark:text-stone-400 border-t border-stone-100 dark:border-stone-800/80 pt-2">
                  <span>Mock Tests: {metrics?.totalMockTestsCompleted ?? 0}</span>
                  <span className="text-emerald-600 dark:text-emerald-400 font-medium">Real Data</span>
                </div>
              </div>
            </div>

            {/* OVERVIEW CHARTS ROW */}
            <div className="grid grid-cols-1 lg:grid-cols-3 gap-6">
              {/* Daily Activity & Focus Hours Trend Chart */}
              <div className="lg:col-span-2 p-5 rounded-xl bg-white dark:bg-stone-900 border border-stone-200/80 dark:border-stone-800 shadow-xs">
                <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-2 mb-4">
                  <div>
                    <h3 className="text-sm font-semibold text-stone-900 dark:text-white">Platform Activity &amp; Focus Time Trend</h3>
                    <p className="text-xs text-stone-500 dark:text-stone-400">Daily focus hours and completed task throughput</p>
                  </div>
                  <div className="flex items-center gap-1.5 bg-stone-100 dark:bg-stone-950 p-1 rounded-lg border border-stone-200 dark:border-stone-800">
                    {([7, 14, 30] as const).map((days) => (
                      <button
                        key={days}
                        onClick={() => setAnalyticsDays(days)}
                        className={`px-2.5 py-1 rounded text-xs font-medium transition-colors ${
                          analyticsDays === days
                            ? 'bg-emerald-500 text-white'
                            : 'text-stone-600 dark:text-stone-400 hover:text-stone-900 dark:hover:text-stone-200'
                        }`}
                      >
                        {days}D
                      </button>
                    ))}
                  </div>
                </div>

                <div className="h-64 w-full">
                  {analytics?.trend && analytics.trend.length > 0 ? (
                    <ResponsiveContainer width="100%" height="100%">
                      <ComposedChart data={analytics.trend}>
                        <CartesianGrid strokeDasharray="3 3" stroke={currentTheme === 'dark' ? '#292524' : '#e7e5e4'} vertical={false} />
                        <XAxis dataKey="dayLabel" stroke={currentTheme === 'dark' ? '#78716c' : '#a8a29e'} fontSize={11} tickLine={false} />
                        <YAxis yAxisId="left" stroke={currentTheme === 'dark' ? '#78716c' : '#a8a29e'} fontSize={11} tickLine={false} />
                        <YAxis yAxisId="right" orientation="right" stroke={currentTheme === 'dark' ? '#78716c' : '#a8a29e'} fontSize={11} tickLine={false} />
                        <Tooltip
                          contentStyle={{
                            backgroundColor: currentTheme === 'dark' ? '#1c1917' : '#ffffff',
                            borderColor: currentTheme === 'dark' ? '#292524' : '#e7e5e4',
                            color: currentTheme === 'dark' ? '#f5f5f4' : '#1c1917',
                            borderRadius: '8px',
                            fontSize: '12px',
                            boxShadow: '0 4px 6px -1px rgb(0 0 0 / 0.1)',
                          }}
                        />
                        <Legend wrapperStyle={{ fontSize: '11px', paddingTop: '8px' }} />
                        <Bar
                          yAxisId="left"
                          dataKey="tasksCompleted"
                          name="Completed Tasks"
                          fill="#10b981"
                          radius={[4, 4, 0, 0]}
                        />
                        <Line
                          yAxisId="right"
                          type="monotone"
                          dataKey="focusHours"
                          name="Focus Hours"
                          stroke="#38bdf8"
                          strokeWidth={2}
                          dot={{ r: 3 }}
                        />
                      </ComposedChart>
                    </ResponsiveContainer>
                  ) : (
                    <div className="h-full flex items-center justify-center text-xs text-stone-500">
                      No activity logged yet for this period.
                    </div>
                  )}
                </div>
              </div>

              {/* Subject Distribution */}
              <div className="p-5 rounded-xl bg-white dark:bg-stone-900 border border-stone-200/80 dark:border-stone-800 shadow-xs flex flex-col">
                <h3 className="text-sm font-semibold text-stone-900 dark:text-white">Subject Study Distribution</h3>
                <p className="text-xs text-stone-500 dark:text-stone-400 mb-4">Focus time allocated across syllabus areas</p>

                <div className="h-44 w-full flex-1">
                  {analytics?.subjectDistribution && analytics.subjectDistribution.length > 0 ? (
                    <ResponsiveContainer width="100%" height="100%">
                      <PieChart>
                        <Pie
                          data={analytics.subjectDistribution}
                          dataKey="hours"
                          nameKey="subject"
                          cx="50%"
                          cy="50%"
                          outerRadius={65}
                          innerRadius={42}
                          paddingAngle={3}
                        >
                          {analytics.subjectDistribution.map((entry, idx) => (
                            <Cell key={`cell-${idx}`} fill={entry.color || '#10b981'} />
                          ))}
                        </Pie>
                        <Tooltip
                          contentStyle={{
                            backgroundColor: currentTheme === 'dark' ? '#1c1917' : '#ffffff',
                            borderColor: currentTheme === 'dark' ? '#292524' : '#e7e5e4',
                            color: currentTheme === 'dark' ? '#f5f5f4' : '#1c1917',
                            borderRadius: '8px',
                            fontSize: '12px',
                            boxShadow: '0 4px 6px -1px rgb(0 0 0 / 0.1)',
                          }}
                          formatter={(value: any) => [`${value} hrs`, 'Study Time']}
                        />
                      </PieChart>
                    </ResponsiveContainer>
                  ) : (
                    <div className="h-full flex items-center justify-center text-xs text-stone-500">
                      No study sessions logged yet.
                    </div>
                  )}
                </div>

                <div className="mt-3 pt-3 border-t border-stone-100 dark:border-stone-800/80 space-y-1.5">
                  {analytics?.subjectDistribution?.slice(0, 4).map((s, idx) => (
                    <div key={idx} className="flex items-center justify-between text-xs">
                      <div className="flex items-center gap-2">
                        <span className="w-2.5 h-2.5 rounded-full" style={{ backgroundColor: s.color }} />
                        <span className="text-stone-700 dark:text-stone-300 font-medium">{s.subject}</span>
                      </div>
                      <span className="font-mono text-stone-500 dark:text-stone-400">{s.hours}h</span>
                    </div>
                  ))}
                </div>
              </div>
            </div>

            {/* QUICK ACTIONS & RECENT PLATFORM ACTIVITY */}
            <div className="grid grid-cols-1 lg:grid-cols-3 gap-6">
              {/* Quick Navigation Cards */}
              <div className="p-5 rounded-xl bg-white dark:bg-stone-900 border border-stone-200/80 dark:border-stone-800 shadow-xs">
                <h3 className="text-sm font-semibold text-stone-900 dark:text-white mb-3">Administrative Control Shortcuts</h3>
                <div className="space-y-2">
                  <button
                    onClick={() => setActiveTab('users')}
                    className="w-full flex items-center justify-between p-3 rounded-lg bg-stone-50 hover:bg-stone-100 dark:bg-stone-850 dark:hover:bg-stone-800 border border-stone-200 dark:border-stone-800 text-left transition-colors cursor-pointer"
                  >
                    <div className="flex items-center gap-3">
                      <div className="w-8 h-8 rounded-lg bg-emerald-500/10 text-emerald-600 dark:text-emerald-400 flex items-center justify-center">
                        <Users className="w-4 h-4" />
                      </div>
                      <div>
                        <div className="text-xs font-semibold text-stone-900 dark:text-white">Manage User Directory</div>
                        <div className="text-[11px] text-stone-500 dark:text-stone-400">Search, promote, reset passwords or delete users</div>
                      </div>
                    </div>
                    <ChevronRight className="w-4 h-4 text-stone-400 dark:text-stone-500" />
                  </button>

                  <button
                    onClick={() => setActiveTab('flow')}
                    className="w-full flex items-center justify-between p-3 rounded-lg bg-stone-50 hover:bg-stone-100 dark:bg-stone-850 dark:hover:bg-stone-800 border border-stone-200 dark:border-stone-800 text-left transition-colors cursor-pointer"
                  >
                    <div className="flex items-center gap-3">
                      <div className="w-8 h-8 rounded-lg bg-indigo-500/10 text-indigo-600 dark:text-indigo-400 flex items-center justify-center">
                        <Sliders className="w-4 h-4" />
                      </div>
                      <div>
                        <div className="text-xs font-semibold text-stone-900 dark:text-white">Feature Flow Switches</div>
                        <div className="text-[11px] text-stone-500 dark:text-stone-400">Toggle student features &amp; maintenance mode</div>
                      </div>
                    </div>
                    <ChevronRight className="w-4 h-4 text-stone-400 dark:text-stone-500" />
                  </button>

                  <button
                    onClick={() => setActiveTab('announcements')}
                    className="w-full flex items-center justify-between p-3 rounded-lg bg-stone-50 hover:bg-stone-100 dark:bg-stone-850 dark:hover:bg-stone-800 border border-stone-200 dark:border-stone-800 text-left transition-colors cursor-pointer"
                  >
                    <div className="flex items-center gap-3">
                      <div className="w-8 h-8 rounded-lg bg-amber-500/10 text-amber-600 dark:text-amber-400 flex items-center justify-center">
                        <Bell className="w-4 h-4" />
                      </div>
                      <div>
                        <div className="text-xs font-semibold text-stone-900 dark:text-white">Broadcast Announcement</div>
                        <div className="text-[11px] text-stone-500 dark:text-stone-400">Post banner alerts across student dashboards</div>
                      </div>
                    </div>
                    <ChevronRight className="w-4 h-4 text-stone-400 dark:text-stone-500" />
                  </button>
                </div>
              </div>

              {/* Recent Audit Logs Feed */}
              <div className="lg:col-span-2 p-5 rounded-xl bg-white dark:bg-stone-900 border border-stone-200/80 dark:border-stone-800 shadow-xs">
                <div className="flex items-center justify-between mb-3">
                  <div>
                    <h3 className="text-sm font-semibold text-stone-900 dark:text-white">Recent Administrative Operations</h3>
                    <p className="text-xs text-stone-500 dark:text-stone-400">Chronological security and governance trail</p>
                  </div>
                  <button
                    onClick={() => setActiveTab('audit')}
                    className="text-xs text-emerald-600 dark:text-emerald-400 hover:text-emerald-500 dark:hover:text-emerald-300 font-medium flex items-center gap-1 cursor-pointer"
                  >
                    <span>View All Logs</span>
                    <ArrowUpRight className="w-3.5 h-3.5" />
                  </button>
                </div>

                <div className="space-y-2 mt-2">
                  {auditLogs.slice(0, 5).map((log) => (
                    <div
                      key={log.id}
                      className="p-3 rounded-lg bg-stone-50 dark:bg-stone-850 border border-stone-200 dark:border-stone-800/80 flex items-start justify-between gap-3 text-xs"
                    >
                      <div className="flex items-start gap-2.5">
                        <span
                          className={`px-2 py-0.5 rounded text-[10px] font-mono font-semibold uppercase mt-0.5 ${
                            log.action.includes('DELETE')
                              ? 'bg-rose-500/15 text-rose-700 dark:text-rose-300 border border-rose-500/30'
                              : log.action.includes('ROLE')
                              ? 'bg-indigo-500/15 text-indigo-700 dark:text-indigo-300 border border-indigo-500/30'
                              : log.action.includes('PASSWORD')
                              ? 'bg-amber-500/15 text-amber-700 dark:text-amber-300 border border-amber-500/30'
                              : 'bg-emerald-500/15 text-emerald-700 dark:text-emerald-300 border border-emerald-500/30'
                          }`}
                        >
                          {log.action}
                        </span>
                        <div>
                          <p className="text-stone-800 dark:text-stone-200">{log.details}</p>
                          <div className="flex items-center gap-2 mt-1 text-[11px] text-stone-500 dark:text-stone-400">
                            <span>Admin: {log.adminEmail}</span>
                            <span>•</span>
                            <span className="font-mono">{new Date(log.timestamp).toLocaleTimeString()}</span>
                          </div>
                        </div>
                      </div>
                      <span className="text-[10px] text-emerald-600 dark:text-emerald-400 font-mono bg-emerald-500/10 px-2 py-0.5 rounded">
                        {log.status || 'SUCCESS'}
                      </span>
                    </div>
                  ))}

                  {auditLogs.length === 0 && (
                    <div className="p-6 text-center text-xs text-stone-500">
                      No administrative operations logged yet.
                    </div>
                  )}
                </div>
              </div>
            </div>
          </div>
        )}

        {/* ========================================================
            TAB 2: PROJECT FLOW & FEATURE CONTROLS
           ======================================================== */}
        {activeTab === 'flow' && (
          <div className="space-y-6">
            <div className="p-5 rounded-xl bg-white dark:bg-stone-900 border border-stone-200/80 dark:border-stone-800 shadow-xs">
              <div className="flex items-center gap-3 mb-1">
                <Sliders className="w-5 h-5 text-emerald-600 dark:text-emerald-400" />
                <h3 className="text-base font-semibold text-stone-900 dark:text-white">Project Flow &amp; Feature Controls (Switches)</h3>
              </div>
              <p className="text-xs text-stone-500 dark:text-stone-400">
                Toggle core student functional modules in real-time. Changes propagate instantly to active student dashboards.
              </p>

              {flowSettings && (
                <div className="grid grid-cols-1 md:grid-cols-2 lg:grid-cols-3 gap-4 mt-5">
                  {[
                    {
                      key: 'focusMode' as const,
                      title: 'Focus Mode & Binaural Beats',
                      desc: 'Deep study timer with ambient audio sounds and wake lock.',
                      icon: Timer,
                    },
                    {
                      key: 'spacedRevision' as const,
                      title: 'Spaced Revision (SM-2 / Leitner)',
                      desc: 'Automated Day 0, 1, 3, 7, 14, 30 memory intervals and review queue.',
                      icon: Brain,
                    },
                    {
                      key: 'mockTests' as const,
                      title: 'Mock Test Score Tracker',
                      desc: 'Exam tracking with sectional score distribution and target benchmarks.',
                      icon: Award,
                    },
                    {
                      key: 'aiCoach' as const,
                      title: 'AI Productivity Coach',
                      desc: 'Weekly performance synthesis powered by Gemini / built-in coach engine.',
                      icon: Sparkles,
                    },
                    {
                      key: 'streakProtection' as const,
                      title: 'Streak Freeze & Protection',
                      desc: 'Grace periods, banked freezes, and recovery drills.',
                      icon: Flame,
                    },
                    {
                      key: 'quickNotes' as const,
                      title: 'Daily Quick Notes',
                      desc: 'Scratchpad and persistent per-date study annotations.',
                      icon: FileText,
                    },
                    {
                      key: 'publicRegistration' as const,
                      title: 'Student Self-Registration',
                      desc: 'Allow new students to register accounts through the login portal.',
                      icon: UserCheck,
                    },
                    {
                      key: 'maintenanceMode' as const,
                      title: 'Maintenance Mode Banner',
                      desc: 'Display active maintenance banner and lock mutations.',
                      icon: AlertTriangle,
                      danger: true,
                    },
                  ].map((feat) => {
                    const isEnabled = flowSettings.featureToggles[feat.key];
                    const Icon = feat.icon;
                    return (
                      <div
                        key={feat.key}
                        className={`p-4 rounded-xl border transition-all ${
                          isEnabled
                            ? feat.danger
                              ? 'bg-amber-500/10 dark:bg-amber-950/20 border-amber-500/40'
                              : 'bg-emerald-500/10 dark:bg-emerald-950/15 border-emerald-500/30'
                            : 'bg-stone-50 dark:bg-stone-850/60 border-stone-200 dark:border-stone-800'
                        }`}
                      >
                        <div className="flex items-start justify-between gap-3">
                          <div className="flex items-center gap-2.5">
                            <div
                              className={`w-8 h-8 rounded-lg flex items-center justify-center ${
                                isEnabled
                                  ? feat.danger
                                    ? 'bg-amber-500/20 text-amber-600 dark:text-amber-400'
                                    : 'bg-emerald-500/20 text-emerald-600 dark:text-emerald-400'
                                  : 'bg-stone-200 dark:bg-stone-800 text-stone-500 dark:text-stone-400'
                              }`}
                            >
                              <Icon className="w-4 h-4" />
                            </div>
                            <span className="text-xs font-semibold text-stone-900 dark:text-white">{feat.title}</span>
                          </div>
                          <button
                            onClick={() => handleToggleFeature(feat.key)}
                            className="text-stone-400 hover:text-stone-700 dark:text-stone-300 dark:hover:text-white transition-colors cursor-pointer"
                          >
                            {isEnabled ? (
                              <ToggleRight
                                className={`w-7 h-7 ${feat.danger ? 'text-amber-500 dark:text-amber-400' : 'text-emerald-600 dark:text-emerald-400'}`}
                              />
                            ) : (
                              <ToggleLeft className="w-7 h-7 text-stone-400 dark:text-stone-600" />
                            )}
                          </button>
                        </div>
                        <p className="text-[11px] text-stone-500 dark:text-stone-400 mt-2.5 leading-relaxed">{feat.desc}</p>
                        <div className="mt-3 pt-2.5 border-t border-stone-200 dark:border-stone-800/80 flex items-center justify-between text-[11px]">
                          <span className="text-stone-500 dark:text-stone-400">Status:</span>
                          <span
                            className={`font-semibold font-mono ${
                              isEnabled
                                ? feat.danger
                                  ? 'text-amber-600 dark:text-amber-400'
                                  : 'text-emerald-600 dark:text-emerald-400'
                                : 'text-stone-400 dark:text-stone-500'
                            }`}
                          >
                            {isEnabled ? 'ENABLED' : 'DISABLED'}
                          </span>
                        </div>
                      </div>
                    );
                  })}
                </div>
              )}
            </div>

            {/* FLOW CONFIGURATION PARAMETERS */}
            {flowSettings && (
              <form onSubmit={handleSaveFlowParameters} className="p-5 rounded-xl bg-white dark:bg-stone-900 border border-stone-200/80 dark:border-stone-800 shadow-xs space-y-4">
                <h3 className="text-sm font-semibold text-stone-900 dark:text-white">Platform Curriculum &amp; Target Parameters</h3>
                <div className="grid grid-cols-1 md:grid-cols-2 gap-4">
                  <div>
                    <label className="block text-xs font-medium text-stone-700 dark:text-stone-300 mb-1.5">
                      Default Daily Study Target (Hours)
                    </label>
                    <input
                      type="number"
                      step="0.5"
                      min="1"
                      max="16"
                      value={flowSettings.defaultStudyTargetHours}
                      onChange={(e) =>
                        setFlowSettings({
                          ...flowSettings,
                          defaultStudyTargetHours: parseFloat(e.target.value) || 4,
                        })
                      }
                      className="w-full px-3 py-2 rounded-lg bg-stone-50 dark:bg-stone-950 border border-stone-300 dark:border-stone-800 text-stone-900 dark:text-white text-xs focus:outline-none focus:border-emerald-500 font-mono"
                    />
                  </div>

                  <div>
                    <label className="block text-xs font-medium text-stone-700 dark:text-stone-300 mb-1.5">
                      Active Academic Sprint / Cycle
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
                      placeholder="e.g. SSC CGL 2026 Tier 1 Drill"
                      className="w-full px-3 py-2 rounded-lg bg-stone-50 dark:bg-stone-950 border border-stone-300 dark:border-stone-800 text-stone-900 dark:text-white text-xs focus:outline-none focus:border-emerald-500"
                    />
                  </div>

                  <div className="md:col-span-2">
                    <label className="block text-xs font-medium text-stone-700 dark:text-stone-300 mb-1.5">
                      Maintenance Notice Text (Displayed when Maintenance Mode is ON)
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
                      placeholder="Platform is undergoing scheduled maintenance..."
                      className="w-full px-3 py-2 rounded-lg bg-stone-50 dark:bg-stone-950 border border-stone-300 dark:border-stone-800 text-stone-900 dark:text-white text-xs focus:outline-none focus:border-emerald-500"
                    />
                  </div>
                </div>

                <div className="flex justify-end pt-2">
                  <button
                    type="submit"
                    className="px-4 py-2 rounded-lg bg-emerald-600 hover:bg-emerald-500 text-white text-xs font-semibold shadow-sm transition-all cursor-pointer"
                  >
                    Save Project Parameters
                  </button>
                </div>
              </form>
            )}
          </div>
        )}

        {/* ========================================================
            TAB 3: ANALYTICS & REPORTS (CHARTS)
           ======================================================== */}
        {activeTab === 'analytics' && (
          <div className="space-y-6">
            <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-3">
              <div>
                <h3 className="text-base font-semibold text-stone-900 dark:text-white flex items-center gap-2">
                  <BarChart3 className="w-5 h-5 text-emerald-600 dark:text-emerald-400" />
                  Analytics &amp; Reports (Charts)
                </h3>
                <p className="text-xs text-stone-500 dark:text-stone-400">Deep telemetry and behavioral analytics across student cohorts</p>
              </div>
              <div className="flex items-center gap-1.5 bg-stone-100 dark:bg-stone-900 p-1 rounded-lg border border-stone-200 dark:border-stone-800">
                {([7, 14, 30] as const).map((days) => (
                  <button
                    key={days}
                    onClick={() => setAnalyticsDays(days)}
                    className={`px-3 py-1.5 rounded text-xs font-medium transition-colors ${
                      analyticsDays === days
                        ? 'bg-emerald-500 text-white shadow-sm'
                        : 'text-stone-600 dark:text-stone-400 hover:text-stone-900 dark:hover:text-white'
                    }`}
                  >
                    {days} Days
                  </button>
                ))}
              </div>
            </div>

            {/* Metric Highlights */}
            {analytics?.summary && (
              <div className="grid grid-cols-2 md:grid-cols-4 gap-4">
                <div className="p-4 rounded-xl bg-white dark:bg-stone-900 border border-stone-200/80 dark:border-stone-800 shadow-xs">
                  <span className="text-xs text-stone-500 dark:text-stone-400">Avg Daily Focus</span>
                  <div className="text-2xl font-bold font-mono text-emerald-600 dark:text-emerald-400 mt-1">
                    {analytics.summary.avgDailyFocusHours}h
                  </div>
                </div>
                <div className="p-4 rounded-xl bg-white dark:bg-stone-900 border border-stone-200/80 dark:border-stone-800 shadow-xs">
                  <span className="text-xs text-stone-500 dark:text-stone-400">Task Completion Rate</span>
                  <div className="text-2xl font-bold font-mono text-teal-600 dark:text-teal-400 mt-1">
                    {analytics.summary.completionRate}%
                  </div>
                </div>
                <div className="p-4 rounded-xl bg-white dark:bg-stone-900 border border-stone-200/80 dark:border-stone-800 shadow-xs">
                  <span className="text-xs text-stone-500 dark:text-stone-400">Trailing Active Users</span>
                  <div className="text-2xl font-bold font-mono text-sky-600 dark:text-sky-400 mt-1">
                    {analytics.summary.activeUsersTrailing7}
                  </div>
                </div>
                <div className="p-4 rounded-xl bg-white dark:bg-stone-900 border border-stone-200/80 dark:border-stone-800 shadow-xs">
                  <span className="text-xs text-stone-500 dark:text-stone-400">Top Focus Subject</span>
                  <div className="text-lg font-bold text-amber-600 dark:text-amber-400 mt-1 truncate">
                    {analytics.summary.topSubject || 'General'}
                  </div>
                </div>
              </div>
            )}

            {/* Time-Series Charts */}
            <div className="p-5 rounded-xl bg-white dark:bg-stone-900 border border-stone-200/80 dark:border-stone-800 shadow-xs">
              <h4 className="text-sm font-semibold text-stone-900 dark:text-white mb-1">Focus Sessions vs Habits Completed</h4>
              <p className="text-xs text-stone-500 dark:text-stone-400 mb-4">Daily consistency trend</p>
              <div className="h-72 w-full">
                {analytics?.trend && analytics.trend.length > 0 ? (
                  <ResponsiveContainer width="100%" height="100%">
                    <AreaChart data={analytics.trend}>
                      <defs>
                        <linearGradient id="focusHoursGrad" x1="0" y1="0" x2="0" y2="1">
                          <stop offset="5%" stopColor="#10b981" stopOpacity={0.4} />
                          <stop offset="95%" stopColor="#10b981" stopOpacity={0.0} />
                        </linearGradient>
                      </defs>
                      <CartesianGrid strokeDasharray="3 3" stroke={currentTheme === 'dark' ? '#292524' : '#e7e5e4'} vertical={false} />
                      <XAxis dataKey="dayLabel" stroke={currentTheme === 'dark' ? '#78716c' : '#a8a29e'} fontSize={11} tickLine={false} />
                      <YAxis stroke={currentTheme === 'dark' ? '#78716c' : '#a8a29e'} fontSize={11} tickLine={false} />
                      <Tooltip
                        contentStyle={{
                          backgroundColor: currentTheme === 'dark' ? '#1c1917' : '#ffffff',
                          borderColor: currentTheme === 'dark' ? '#292524' : '#e7e5e4',
                          color: currentTheme === 'dark' ? '#f5f5f4' : '#1c1917',
                          borderRadius: '8px',
                          fontSize: '12px',
                          boxShadow: '0 4px 6px -1px rgb(0 0 0 / 0.1)',
                        }}
                      />
                      <Area
                        type="monotone"
                        dataKey="focusHours"
                        name="Focus Hours"
                        stroke="#10b981"
                        strokeWidth={2}
                        fillOpacity={1}
                        fill="url(#focusHoursGrad)"
                      />
                    </AreaChart>
                  </ResponsiveContainer>
                ) : (
                  <div className="h-full flex items-center justify-center text-xs text-stone-500">
                    No analytics data available.
                  </div>
                )}
              </div>
            </div>
          </div>
        )}

        {/* ========================================================
            TAB 4: USER DIRECTORY & RBAC (WITH COMPLETE PERMANENT DELETE)
           ======================================================== */}
        {activeTab === 'users' && (
          <div className="space-y-5">
            {/* SEARCH & FILTERS BAR */}
            <div className="p-4 rounded-xl bg-white dark:bg-stone-900 border border-stone-200/80 dark:border-stone-800 shadow-xs space-y-3">
              <div className="flex flex-col md:flex-row items-stretch md:items-center justify-between gap-3">
                {/* Search input */}
                <div className="relative flex-1">
                  <Search className="w-4 h-4 text-stone-400 absolute left-3 top-1/2 -translate-y-1/2" />
                  <input
                    type="text"
                    value={userSearchQuery}
                    onChange={(e) => {
                      setUserSearchQuery(e.target.value);
                      setCurrentPage(1);
                    }}
                    placeholder="Search users by name, email, or user ID..."
                    className="w-full pl-9 pr-4 py-2 rounded-lg bg-stone-50 dark:bg-stone-950 border border-stone-300 dark:border-stone-800 text-xs text-stone-900 dark:text-white placeholder-stone-400 focus:outline-none focus:border-emerald-500"
                  />
                  {userSearchQuery && (
                    <button
                      onClick={() => setUserSearchQuery('')}
                      className="absolute right-3 top-1/2 -translate-y-1/2 text-stone-400 hover:text-stone-700 dark:hover:text-stone-300 cursor-pointer"
                    >
                      <X className="w-3.5 h-3.5" />
                    </button>
                  )}
                </div>

                {/* Role and Status Filter Pills */}
                <div className="flex items-center gap-2 overflow-x-auto">
                  {/* Role filter */}
                  <div className="flex items-center bg-stone-100 dark:bg-stone-950 p-1 rounded-lg border border-stone-200 dark:border-stone-800 text-xs">
                    {(['all', 'admin', 'user'] as const).map((r) => (
                      <button
                        key={r}
                        onClick={() => {
                          setUserRoleFilter(r);
                          setCurrentPage(1);
                        }}
                        className={`px-2.5 py-1 rounded capitalize font-medium transition-colors cursor-pointer ${
                          userRoleFilter === r
                            ? 'bg-emerald-600 text-white shadow-xs'
                            : 'text-stone-600 dark:text-stone-400 hover:text-stone-900 dark:hover:text-stone-200'
                        }`}
                      >
                        {r === 'all' ? 'All Roles' : r === 'admin' ? 'Admins' : 'Students'}
                      </button>
                    ))}
                  </div>

                  {/* Status filter */}
                  <div className="flex items-center bg-stone-100 dark:bg-stone-950 p-1 rounded-lg border border-stone-200 dark:border-stone-800 text-xs">
                    {(['all', 'active', 'suspended'] as const).map((s) => (
                      <button
                        key={s}
                        onClick={() => {
                          setUserStatusFilter(s);
                          setCurrentPage(1);
                        }}
                        className={`px-2.5 py-1 rounded capitalize font-medium transition-colors cursor-pointer ${
                          userStatusFilter === s
                            ? 'bg-emerald-600 text-white shadow-xs'
                            : 'text-stone-600 dark:text-stone-400 hover:text-stone-900 dark:hover:text-stone-200'
                        }`}
                      >
                        {s === 'all' ? 'All Status' : s}
                      </button>
                    ))}
                  </div>
                </div>
              </div>

              {/* Counter banner */}
              <div className="flex items-center justify-between text-xs text-stone-500 dark:text-stone-400 border-t border-stone-200 dark:border-stone-800/80 pt-2.5">
                <span>
                  Showing <strong className="text-stone-900 dark:text-white font-mono">{users.length}</strong> of <strong className="text-stone-900 dark:text-white font-mono">{usersTotal}</strong> matching user accounts
                </span>
                <div className="flex items-center gap-3">
                  <span className="text-[11px]">
                    Sort by:
                  </span>
                  <select
                    value={userSortBy}
                    onChange={(e: any) => {
                      setUserSortBy(e.target.value);
                      setCurrentPage(1);
                    }}
                    className="bg-stone-50 dark:bg-stone-950 border border-stone-300 dark:border-stone-800 text-stone-700 dark:text-stone-300 text-xs rounded px-2 py-1 focus:outline-none"
                  >
                    <option value="date">Registration Date</option>
                    <option value="name">Name</option>
                    <option value="email">Email</option>
                    <option value="tasks">Tasks Count</option>
                    <option value="studyTime">Study Time</option>
                  </select>
                  <button
                    onClick={() => {
                      setUserSortOrder((prev) => (prev === 'asc' ? 'desc' : 'asc'));
                      setCurrentPage(1);
                    }}
                    className="px-2 py-1 rounded bg-stone-100 dark:bg-stone-950 border border-stone-200 dark:border-stone-800 text-xs text-stone-700 dark:text-stone-300 hover:text-stone-900 dark:hover:text-white cursor-pointer"
                  >
                    {userSortOrder === 'asc' ? 'Asc ↑' : 'Desc ↓'}
                  </button>
                </div>
              </div>
            </div>

            {/* USERS DATA TABLE */}
            <div className="rounded-xl bg-white dark:bg-stone-900 border border-stone-200/80 dark:border-stone-800 overflow-hidden shadow-xs">
              <div className="overflow-x-auto">
                <table className="w-full text-left text-xs border-collapse">
                  <thead>
                    <tr className="bg-stone-50 dark:bg-stone-950/70 border-b border-stone-200 dark:border-stone-800 text-stone-500 dark:text-stone-400 font-medium uppercase text-[10px] tracking-wider">
                      <th className="py-3 px-4">User</th>
                      <th className="py-3 px-3">Role</th>
                      <th className="py-3 px-3">Status</th>
                      <th className="py-3 px-3">Tasks &amp; Habits</th>
                      <th className="py-3 px-3">Study Time</th>
                      <th className="py-3 px-3">Joined</th>
                      <th className="py-3 px-4 text-right">Actions</th>
                    </tr>
                  </thead>
                  <tbody className="divide-y divide-stone-100 dark:divide-stone-800/80">
                    {paginatedUsers.map((u) => {
                      const isSelf = u.id === currentUser.userId || u.email.toLowerCase() === currentUser.email.toLowerCase();
                      const focusHours = Math.floor((u.focusMinutesTotal || 0) / 60);
                      const focusMins = (u.focusMinutesTotal || 0) % 60;
                      const formattedTime = focusHours > 0 ? `${focusHours}h ${focusMins}m` : `${focusMins}m`;

                      return (
                        <tr key={u.id} className="hover:bg-stone-50/80 dark:hover:bg-stone-850/50 transition-colors">
                          {/* User Name & Email */}
                          <td className="py-3.5 px-4">
                            <div className="flex items-center gap-3">
                              <div className="w-8 h-8 rounded-full bg-stone-100 dark:bg-stone-800 border border-stone-200 dark:border-stone-700 flex items-center justify-center font-bold text-xs text-stone-700 dark:text-stone-300 uppercase">
                                {(u.name || u.email || 'U')[0]}
                              </div>
                              <div>
                                <div className="font-semibold text-stone-900 dark:text-white flex items-center gap-1.5">
                                  <span>{u.name || 'Student'}</span>
                                  {isSelf && (
                                    <span className="text-[10px] px-1.5 py-0.2 rounded bg-emerald-500/20 text-emerald-700 dark:text-emerald-300 font-medium">
                                      YOU
                                    </span>
                                  )}
                                </div>
                                <div className="text-stone-500 dark:text-stone-400 font-mono text-[11px] truncate max-w-[200px]">
                                  {u.email}
                                </div>
                              </div>
                            </div>
                          </td>

                          {/* Role */}
                          <td className="py-3.5 px-3">
                            <span
                              className={`inline-flex items-center px-2 py-0.5 rounded-full text-[10px] font-semibold uppercase tracking-wider ${
                                u.role === 'admin'
                                  ? 'bg-emerald-500/15 text-emerald-700 dark:text-emerald-300 border border-emerald-500/30'
                                  : 'bg-stone-100 dark:bg-stone-800 text-stone-700 dark:text-stone-300 border border-stone-200 dark:border-stone-700'
                              }`}
                            >
                              {u.role === 'admin' ? 'Administrator' : 'Student'}
                            </span>
                          </td>

                          {/* Status */}
                          <td className="py-3.5 px-3">
                            <span
                              className={`inline-flex items-center gap-1 px-2 py-0.5 rounded-full text-[10px] font-medium ${
                                u.isDeactivated
                                  ? 'bg-rose-500/15 text-rose-700 dark:text-rose-300 border border-rose-500/30'
                                  : 'bg-emerald-500/15 text-emerald-700 dark:text-emerald-400 border border-emerald-500/30'
                              }`}
                            >
                              <span
                                className={`w-1.5 h-1.5 rounded-full ${
                                  u.isDeactivated ? 'bg-rose-500' : 'bg-emerald-500'
                                }`}
                              />
                              {u.isDeactivated
                                ? u.suspensionSource === 'self'
                                  ? 'Deactivated'
                                  : 'Suspended'
                                : 'Active'}
                            </span>
                          </td>

                          {/* Tasks & Habits */}
                          <td className="py-3.5 px-3 font-mono text-stone-700 dark:text-stone-300">
                            <div>{u.tasksCount ?? 0} tasks</div>
                            <div className="text-[11px] text-stone-400 dark:text-stone-500">{u.habitsCount ?? 0} habits</div>
                          </td>

                          {/* Study Time */}
                          <td className="py-3.5 px-3 font-mono text-emerald-600 dark:text-emerald-400">
                            <div>{formattedTime}</div>
                            {u.mockTestsCount !== undefined && u.mockTestsCount > 0 && (
                              <div className="text-[10px] text-stone-400 dark:text-stone-500">{u.mockTestsCount} tests</div>
                            )}
                          </td>

                          {/* Joined Date */}
                          <td className="py-3.5 px-3 text-stone-500 dark:text-stone-400 text-[11px] font-mono">
                            {new Date(u.createdAt).toLocaleDateString()}
                          </td>

                          {/* Action Buttons */}
                          <td className="py-3.5 px-4 text-right">
                            <div className="flex items-center justify-end gap-1.5">
                              {/* 1. View Details Button */}
                              <button
                                onClick={() => handleOpenUserDetails(u)}
                                className="p-1.5 rounded-md hover:bg-stone-100 dark:hover:bg-stone-800 text-stone-400 hover:text-stone-900 dark:hover:text-white transition-colors cursor-pointer"
                                title="View User Details"
                              >
                                <Eye className="w-4 h-4 text-sky-500 dark:text-sky-400" />
                              </button>

                              {/* 2. Promote / Demote Role Button */}
                              <button
                                onClick={() =>
                                  handleChangeUserRole(u, u.role === 'admin' ? 'user' : 'admin')
                                }
                                disabled={isSelf && u.role === 'admin'}
                                className={`p-1.5 rounded-md hover:bg-stone-100 dark:hover:bg-stone-800 text-stone-400 hover:text-stone-900 dark:hover:text-white transition-colors cursor-pointer ${
                                  isSelf && u.role === 'admin' ? 'opacity-30 cursor-not-allowed' : ''
                                }`}
                                title={u.role === 'admin' ? 'Demote to Student' : 'Promote to Administrator'}
                              >
                                <Shield className={`w-4 h-4 ${u.role === 'admin' ? 'text-amber-500 dark:text-amber-400' : 'text-stone-400'}`} />
                              </button>

                              {/* 3. Reset Password Button */}
                              <button
                                onClick={() => {
                                  setResetPasswordModalUser(u);
                                  setNewPasswordInput('');
                                }}
                                className="p-1.5 rounded-md hover:bg-stone-100 dark:hover:bg-stone-800 text-stone-400 hover:text-amber-600 dark:hover:text-amber-400 transition-colors cursor-pointer"
                                title="Reset User Password"
                              >
                                <KeyRound className="w-4 h-4 text-amber-500 dark:text-amber-400" />
                              </button>

                              {/* 4. Suspend / Activate Button */}
                              <button
                                onClick={() => handleToggleUserSuspension(u)}
                                disabled={isSelf}
                                className={`p-1.5 rounded-md hover:bg-stone-100 dark:hover:bg-stone-800 text-stone-400 hover:text-stone-900 dark:hover:text-white transition-colors cursor-pointer ${
                                  isSelf ? 'opacity-30 cursor-not-allowed' : ''
                                }`}
                                title={u.isDeactivated ? 'Activate User' : 'Suspend User'}
                              >
                                {u.isDeactivated ? (
                                  <UserCheck className="w-4 h-4 text-emerald-600 dark:text-emerald-400" />
                                ) : (
                                  <UserX className="w-4 h-4 text-stone-400 hover:text-amber-500" />
                                )}
                              </button>

                              {/* 5. Permanently Delete User Button (Highest Priority) */}
                              <button
                                onClick={() => handleOpenDeleteModal(u)}
                                disabled={isSelf}
                                className={`p-1.5 rounded-md hover:bg-rose-50 dark:hover:bg-rose-950/40 text-stone-400 hover:text-rose-600 dark:hover:text-rose-400 border border-transparent hover:border-rose-300 dark:hover:border-rose-500/30 transition-all cursor-pointer ${
                                  isSelf ? 'opacity-30 cursor-not-allowed' : ''
                                }`}
                                title={isSelf ? 'Cannot delete yourself' : 'Permanently Delete User & All Data'}
                              >
                                <Trash2 className="w-4 h-4 text-rose-500 dark:text-rose-400" />
                              </button>
                            </div>
                          </td>
                        </tr>
                      );
                    })}

                    {paginatedUsers.length === 0 && (
                      <tr>
                        <td colSpan={7} className="py-8 text-center text-stone-500 text-xs">
                          No users matched your filter criteria.
                        </td>
                      </tr>
                    )}
                  </tbody>
                </table>
              </div>

              {/* PAGINATION CONTROLS */}
              {totalPages > 1 && (
                <div className="p-3 border-t border-stone-200 dark:border-stone-800 flex items-center justify-between text-xs text-stone-500 dark:text-stone-400">
                  <div>
                    Page <strong className="text-stone-900 dark:text-white font-mono">{currentPage}</strong> of <strong className="text-stone-900 dark:text-white font-mono">{totalPages}</strong>
                  </div>
                  <div className="flex items-center gap-1">
                    <button
                      onClick={() => setCurrentPage(1)}
                      disabled={currentPage === 1}
                      className="p-1 rounded bg-stone-100 dark:bg-stone-950 hover:bg-stone-200 dark:hover:bg-stone-800 text-stone-700 dark:text-stone-300 disabled:opacity-30 cursor-pointer"
                      title="First Page"
                    >
                      <ChevronsLeft className="w-4 h-4" />
                    </button>
                    <button
                      onClick={() => setCurrentPage((p) => Math.max(1, p - 1))}
                      disabled={currentPage === 1}
                      className="p-1 rounded bg-stone-100 dark:bg-stone-950 hover:bg-stone-200 dark:hover:bg-stone-800 text-stone-700 dark:text-stone-300 disabled:opacity-30 cursor-pointer"
                      title="Previous Page"
                    >
                      <ChevronLeft className="w-4 h-4" />
                    </button>

                    <span className="px-2 font-mono text-stone-700 dark:text-stone-300">
                      {currentPage}
                    </span>

                    <button
                      onClick={() => setCurrentPage((p) => Math.min(totalPages, p + 1))}
                      disabled={currentPage === totalPages}
                      className="p-1 rounded bg-stone-100 dark:bg-stone-950 hover:bg-stone-200 dark:hover:bg-stone-800 text-stone-700 dark:text-stone-300 disabled:opacity-30 cursor-pointer"
                      title="Next Page"
                    >
                      <ChevronRight className="w-4 h-4" />
                    </button>
                    <button
                      onClick={() => setCurrentPage(totalPages)}
                      disabled={currentPage === totalPages}
                      className="p-1 rounded bg-stone-100 dark:bg-stone-950 hover:bg-stone-200 dark:hover:bg-stone-800 text-stone-700 dark:text-stone-300 disabled:opacity-30 cursor-pointer"
                      title="Last Page"
                    >
                      <ChevronsRight className="w-4 h-4" />
                    </button>
                  </div>
                </div>
              )}
            </div>
          </div>
        )}

        {/* ========================================================
            TAB 5: GLOBAL ANNOUNCEMENTS
           ======================================================== */}
        {activeTab === 'announcements' && (
          <div className="space-y-6">
            {/* Create Announcement Form */}
            <form onSubmit={handleCreateAnnouncement} className="p-5 rounded-xl bg-white dark:bg-stone-900 border border-stone-200/80 dark:border-stone-800 shadow-xs space-y-4">
              <div className="flex items-center gap-2 mb-1">
                <Bell className="w-5 h-5 text-emerald-600 dark:text-emerald-400" />
                <h3 className="text-base font-semibold text-stone-900 dark:text-white">Broadcast New Platform Announcement</h3>
              </div>
              <p className="text-xs text-stone-500 dark:text-stone-400">
                Post notifications, examination alerts, or motivational messages visible on all student dashboards.
              </p>

              <div className="grid grid-cols-1 md:grid-cols-3 gap-4">
                <div className="md:col-span-2">
                  <label className="block text-xs font-medium text-stone-700 dark:text-stone-300 mb-1">Title</label>
                  <input
                    type="text"
                    value={newAnnTitle}
                    onChange={(e) => setNewAnnTitle(e.target.value)}
                    placeholder="e.g. SSC CGL 2026 Notification Released"
                    className="w-full px-3 py-2 rounded-lg bg-stone-50 dark:bg-stone-950 border border-stone-300 dark:border-stone-800 text-xs text-stone-900 dark:text-white placeholder-stone-400 focus:outline-none focus:border-emerald-500"
                    required
                  />
                </div>

                <div>
                  <label className="block text-xs font-medium text-stone-700 dark:text-stone-300 mb-1">Alert Type</label>
                  <select
                    value={newAnnType}
                    onChange={(e: any) => setNewAnnType(e.target.value)}
                    className="w-full px-3 py-2 rounded-lg bg-stone-50 dark:bg-stone-950 border border-stone-300 dark:border-stone-800 text-xs text-stone-700 dark:text-stone-300 focus:outline-none focus:border-emerald-500"
                  >
                    <option value="info">Info (Blue)</option>
                    <option value="warning">Warning (Amber)</option>
                    <option value="alert">Alert / Urgent (Rose)</option>
                    <option value="success">Success / Milestone (Emerald)</option>
                  </select>
                </div>

                <div className="md:col-span-3">
                  <label className="block text-xs font-medium text-stone-700 dark:text-stone-300 mb-1">Message Content</label>
                  <textarea
                    value={newAnnMessage}
                    onChange={(e) => setNewAnnMessage(e.target.value)}
                    rows={3}
                    placeholder="Provide details, syllabus updates, or instructions..."
                    className="w-full px-3 py-2 rounded-lg bg-stone-50 dark:bg-stone-950 border border-stone-300 dark:border-stone-800 text-xs text-stone-900 dark:text-white placeholder-stone-400 focus:outline-none focus:border-emerald-500 resize-none"
                    required
                  />
                </div>
              </div>

              <div className="flex items-center justify-between pt-2">
                <label className="flex items-center gap-2 cursor-pointer text-xs text-stone-700 dark:text-stone-300">
                  <input
                    type="checkbox"
                    checked={newAnnPinned}
                    onChange={(e) => setNewAnnPinned(e.target.checked)}
                    className="rounded bg-stone-100 dark:bg-stone-950 border-stone-300 dark:border-stone-800 text-emerald-600 focus:ring-emerald-500"
                  />
                  <span>Pin prominently to the top of student dashboards</span>
                </label>

                <button
                  type="submit"
                  className="px-4 py-2 rounded-lg bg-emerald-600 hover:bg-emerald-500 text-white text-xs font-semibold shadow-sm flex items-center gap-1.5 transition-all cursor-pointer"
                >
                  <Send className="w-3.5 h-3.5" />
                  <span>Publish Broadcast</span>
                </button>
              </div>
            </form>

            {/* Existing Announcements List */}
            <div className="space-y-3">
              <h4 className="text-sm font-semibold text-stone-900 dark:text-white">Active Announcements ({announcements.length})</h4>
              {announcements.map((ann) => (
                <div
                  key={ann.id}
                  className="p-4 rounded-xl bg-white dark:bg-stone-900 border border-stone-200/80 dark:border-stone-800 shadow-xs flex items-start justify-between gap-4"
                >
                  <div className="space-y-1">
                    <div className="flex items-center gap-2">
                      <span
                        className={`text-[10px] font-mono px-2 py-0.5 rounded font-semibold uppercase ${
                          ann.type === 'alert'
                            ? 'bg-rose-500/15 text-rose-700 dark:text-rose-300 border border-rose-500/30'
                            : ann.type === 'warning'
                            ? 'bg-amber-500/15 text-amber-700 dark:text-amber-300 border border-amber-500/30'
                            : ann.type === 'success'
                            ? 'bg-emerald-500/15 text-emerald-700 dark:text-emerald-300 border border-emerald-500/30'
                            : 'bg-blue-500/15 text-blue-700 dark:text-blue-300 border border-blue-500/30'
                        }`}
                      >
                        {ann.type}
                      </span>
                      {ann.pinned && (
                        <span className="flex items-center gap-1 text-[10px] font-medium text-amber-700 dark:text-amber-400 bg-amber-500/10 px-2 py-0.5 rounded">
                          <Pin className="w-3 h-3" /> Pinned
                        </span>
                      )}
                      <h5 className="text-sm font-semibold text-stone-900 dark:text-white">{ann.title}</h5>
                    </div>
                    <p className="text-xs text-stone-700 dark:text-stone-300">{ann.message}</p>
                    <div className="text-[11px] text-stone-500 dark:text-stone-400 font-mono">
                      Posted {new Date(ann.createdAt).toLocaleDateString()} by {ann.authorName || 'Admin'}
                    </div>
                  </div>

                  <div className="flex items-center gap-1.5">
                    <button
                      onClick={() => handleToggleAnnouncementPin(ann)}
                      className={`p-1.5 rounded-lg border text-xs transition-colors cursor-pointer ${
                        ann.pinned
                          ? 'bg-amber-500/20 text-amber-700 dark:text-amber-300 border-amber-500/30'
                          : 'bg-stone-100 hover:bg-stone-200 dark:bg-stone-800 text-stone-500 dark:text-stone-400 border-stone-200 dark:border-stone-700 hover:text-stone-900 dark:hover:text-white'
                      }`}
                      title={ann.pinned ? 'Unpin' : 'Pin to top'}
                    >
                      <Pin className="w-3.5 h-3.5" />
                    </button>
                    <button
                      onClick={() => handleDeleteAnnouncement(ann.id)}
                      className="p-1.5 rounded-lg bg-stone-100 hover:bg-rose-50 dark:bg-stone-800 dark:hover:bg-rose-900/40 text-stone-500 hover:text-rose-600 dark:text-stone-400 dark:hover:text-rose-400 border border-stone-200 dark:border-stone-700 hover:border-rose-300 dark:hover:border-rose-500/30 transition-colors cursor-pointer"
                      title="Delete announcement"
                    >
                      <Trash2 className="w-3.5 h-3.5" />
                    </button>
                  </div>
                </div>
              ))}

              {announcements.length === 0 && (
                <div className="p-8 text-center text-xs text-stone-500 bg-white dark:bg-stone-900 rounded-xl border border-stone-200/80 dark:border-stone-800">
                  No announcements published yet.
                </div>
              )}
            </div>
          </div>
        )}

        {/* ========================================================
            TAB 6: CURRICULUM MANAGEMENT
           ======================================================== */}
        {activeTab === 'curriculum' && (
          <div className="space-y-6">
            <div className="flex items-center justify-between">
              <div>
                <h3 className="text-base font-semibold text-stone-900 dark:text-white flex items-center gap-2">
                  <BookOpen className="w-5 h-5 text-emerald-600 dark:text-emerald-400" />
                  Curriculum &amp; Study Blueprints
                </h3>
                <p className="text-xs text-stone-500 dark:text-stone-400">Pre-built schedules for SSC CGL, Technical, and GATE exams</p>
              </div>

              <button
                onClick={() => setIsAddingTemplate(!isAddingTemplate)}
                className="px-3.5 py-1.5 rounded-lg bg-emerald-600 hover:bg-emerald-500 text-white text-xs font-semibold flex items-center gap-1.5 transition-all cursor-pointer"
              >
                <Plus className="w-3.5 h-3.5" />
                <span>{isAddingTemplate ? 'Cancel' : 'Add Curriculum'}</span>
              </button>
            </div>

            {isAddingTemplate && (
              <form onSubmit={handleCreateTemplate} className="p-5 rounded-xl bg-white dark:bg-stone-900 border border-stone-200/80 dark:border-stone-800 shadow-xs space-y-4">
                <h4 className="text-sm font-semibold text-stone-900 dark:text-white">Create New Curriculum Blueprint</h4>
                <div className="grid grid-cols-1 md:grid-cols-2 gap-4">
                  <div>
                    <label className="block text-xs font-medium text-stone-700 dark:text-stone-300 mb-1">Title</label>
                    <input
                      type="text"
                      value={newTplTitle}
                      onChange={(e) => setNewTplTitle(e.target.value)}
                      placeholder="e.g. UPSC Prelims 60-Day Foundation"
                      className="w-full px-3 py-2 rounded-lg bg-stone-50 dark:bg-stone-950 border border-stone-300 dark:border-stone-800 text-xs text-stone-900 dark:text-white placeholder-stone-400 focus:outline-none focus:border-emerald-500"
                      required
                    />
                  </div>
                  <div>
                    <label className="block text-xs font-medium text-stone-700 dark:text-stone-300 mb-1">Target Daily Study Hours</label>
                    <input
                      type="number"
                      min="1"
                      max="16"
                      value={newTplHours}
                      onChange={(e) => setNewTplHours(parseInt(e.target.value, 10) || 4)}
                      className="w-full px-3 py-2 rounded-lg bg-stone-50 dark:bg-stone-950 border border-stone-300 dark:border-stone-800 text-xs text-stone-900 dark:text-white focus:outline-none focus:border-emerald-500 font-mono"
                    />
                  </div>
                  <div className="md:col-span-2">
                    <label className="block text-xs font-medium text-stone-700 dark:text-stone-300 mb-1">Description</label>
                    <textarea
                      value={newTplDescription}
                      onChange={(e) => setNewTplDescription(e.target.value)}
                      rows={2}
                      placeholder="Explain curriculum objectives and pacing..."
                      className="w-full px-3 py-2 rounded-lg bg-stone-50 dark:bg-stone-950 border border-stone-300 dark:border-stone-800 text-xs text-stone-900 dark:text-white placeholder-stone-400 focus:outline-none focus:border-emerald-500 resize-none"
                      required
                    />
                  </div>
                  <div className="md:col-span-2">
                    <label className="block text-xs font-medium text-stone-700 dark:text-stone-300 mb-1">Tags (comma separated)</label>
                    <input
                      type="text"
                      value={newTplTags}
                      onChange={(e) => setNewTplTags(e.target.value)}
                      placeholder="SSC CGL, High Intensity, Quant Drills"
                      className="w-full px-3 py-2 rounded-lg bg-stone-50 dark:bg-stone-950 border border-stone-300 dark:border-stone-800 text-xs text-stone-900 dark:text-white placeholder-stone-400 focus:outline-none focus:border-emerald-500"
                    />
                  </div>
                </div>

                <div className="flex justify-end pt-2">
                  <button
                    type="submit"
                    className="px-4 py-2 rounded-lg bg-emerald-600 hover:bg-emerald-500 text-white text-xs font-semibold shadow-sm transition-all cursor-pointer"
                  >
                    Save Blueprint
                  </button>
                </div>
              </form>
            )}

            <div className="grid grid-cols-1 md:grid-cols-2 gap-4">
              {templates.map((tpl) => (
                <div key={tpl.id} className="p-5 rounded-xl bg-white dark:bg-stone-900 border border-stone-200/80 dark:border-stone-800 shadow-xs flex flex-col justify-between">
                  <div>
                    <div className="flex items-start justify-between gap-3">
                      <h4 className="text-sm font-semibold text-stone-900 dark:text-white">{tpl.title}</h4>
                      <span className="text-xs font-mono font-bold text-emerald-700 dark:text-emerald-400 bg-emerald-500/10 px-2 py-0.5 rounded">
                        {tpl.targetDailyHours}h / day
                      </span>
                    </div>
                    <p className="text-xs text-stone-700 dark:text-stone-300 mt-2 leading-relaxed">{tpl.description}</p>

                    <div className="flex flex-wrap gap-1.5 mt-3">
                      {tpl.tags.map((tag, i) => (
                        <span key={i} className="text-[10px] font-medium bg-stone-100 dark:bg-stone-800 text-stone-700 dark:text-stone-300 px-2 py-0.5 rounded-full">
                          {tag}
                        </span>
                      ))}
                    </div>
                  </div>

                  <div className="mt-4 pt-3 border-t border-stone-100 dark:border-stone-800 flex justify-end">
                    <button
                      onClick={() => handleDeleteTemplate(tpl.id)}
                      className="p-1.5 rounded-md hover:bg-rose-50 dark:hover:bg-rose-950/40 text-stone-400 hover:text-rose-600 dark:text-stone-500 dark:hover:text-rose-400 transition-colors cursor-pointer"
                      title="Delete Template"
                    >
                      <Trash2 className="w-4 h-4" />
                    </button>
                  </div>
                </div>
              ))}
            </div>
          </div>
        )}

        {/* ========================================================
            TAB 7: SYSTEM SETTINGS
           ======================================================== */}
        {activeTab === 'settings' && (
          <div className="space-y-6">
            <div className="p-5 rounded-xl bg-white dark:bg-stone-900 border border-stone-200/80 dark:border-stone-800 shadow-xs">
              <h3 className="text-base font-semibold text-stone-900 dark:text-white flex items-center gap-2 mb-1">
                <Settings className="w-5 h-5 text-emerald-500 dark:text-emerald-400" />
                System Settings &amp; Platform Health
              </h3>
              <p className="text-xs text-stone-500 dark:text-stone-400">Database architecture, process runtime, and security parameters</p>

              <div className="grid grid-cols-1 md:grid-cols-2 gap-4 mt-5">
                <div className="p-4 rounded-lg bg-stone-50 dark:bg-stone-950 border border-stone-200 dark:border-stone-850">
                  <span className="text-xs text-stone-500 dark:text-stone-400 font-medium">Database Connection</span>
                  <div className="text-sm font-semibold text-stone-900 dark:text-white flex items-center gap-2 mt-1">
                    <Database className="w-4 h-4 text-emerald-500 dark:text-emerald-400" />
                    <span>{metrics?.databaseStatus?.provider || 'MongoDB Atlas'}</span>
                    <span className="text-xs px-2 py-0.5 rounded bg-emerald-500/10 dark:bg-emerald-500/20 text-emerald-700 dark:text-emerald-300 font-mono">
                      ONLINE
                    </span>
                  </div>
                  <p className="text-[11px] text-stone-500 mt-1">Multi-user persistent collections and atomic session indexing active.</p>
                </div>

                <div className="p-4 rounded-lg bg-stone-50 dark:bg-stone-950 border border-stone-200 dark:border-stone-850">
                  <span className="text-xs text-stone-500 dark:text-stone-400 font-medium">Server Node.js Uptime</span>
                  <div className="text-sm font-semibold text-stone-900 dark:text-white flex items-center gap-2 mt-1">
                    <Clock className="w-4 h-4 text-teal-500 dark:text-teal-400" />
                    <span className="font-mono">{metrics?.uptimeSeconds ? `${Math.floor(metrics.uptimeSeconds / 60)} minutes` : 'Active'}</span>
                  </div>
                  <p className="text-[11px] text-stone-500 mt-1">Process PID running on Node 22 (x86_64 Linux container).</p>
                </div>

                <div className="p-4 rounded-lg bg-stone-50 dark:bg-stone-950 border border-stone-200 dark:border-stone-850">
                  <span className="text-xs text-stone-500 dark:text-stone-400 font-medium">Platform Timezone</span>
                  <div className="text-sm font-semibold text-stone-900 dark:text-white flex items-center gap-2 mt-1">
                    <Calendar className="w-4 h-4 text-amber-500 dark:text-amber-400" />
                    <span>Asia/Kolkata (IST UTC+05:30)</span>
                  </div>
                  <p className="text-[11px] text-stone-500 mt-1">Authoritative midnight rollover synchronized with civil service schedules.</p>
                </div>

                <div className="p-4 rounded-lg bg-stone-50 dark:bg-stone-950 border border-stone-200 dark:border-stone-850">
                  <span className="text-xs text-stone-500 dark:text-stone-400 font-medium">Active Administrator Session</span>
                  <div className="text-sm font-semibold text-stone-900 dark:text-white flex items-center gap-2 mt-1">
                    <ShieldCheck className="w-4 h-4 text-emerald-500 dark:text-emerald-400" />
                    <span className="font-mono truncate">{currentUser.email}</span>
                  </div>
                  <p className="text-[11px] text-stone-500 mt-1">Role: MASTER ADMINISTRATOR. Authenticated via signed JWT.</p>
                </div>
              </div>
            </div>

            {/* Student Feedback & Smart Suggestions Review */}
            <div className="p-5 rounded-xl bg-white dark:bg-stone-900 border border-stone-200/80 dark:border-stone-800 shadow-xs">
              <div className="flex items-center justify-between mb-3">
                <div className="flex items-center gap-2">
                  <Sparkles className="w-4 h-4 text-amber-500 dark:text-amber-400" />
                  <h4 className="text-sm font-semibold text-stone-900 dark:text-white">Smart Suggestions &amp; Feedback Review</h4>
                </div>
                <span className="text-xs text-stone-500 dark:text-stone-400">{studentSuggestions.length} submissions</span>
              </div>

              <div className="space-y-3">
                {studentSuggestions.map((sug) => (
                  <div key={sug.id} className="p-3.5 rounded-lg bg-stone-50 dark:bg-stone-950 border border-stone-200 dark:border-stone-850 space-y-2">
                    <div className="flex items-start justify-between gap-3">
                      <div>
                        <span className="text-xs font-semibold text-stone-900 dark:text-white">{sug.title}</span>
                        <p className="text-xs text-stone-700 dark:text-stone-300 mt-0.5">{sug.description}</p>
                        <div className="text-[11px] text-stone-500 mt-1">
                          By: {sug.userName || 'Student'} ({sug.userEmail || 'N/A'}) • {sug.upvotes} upvotes
                        </div>
                      </div>
                      <span className="text-[10px] font-mono px-2 py-0.5 rounded font-semibold uppercase bg-stone-200 dark:bg-stone-800 text-stone-700 dark:text-stone-300">
                        {sug.status}
                      </span>
                    </div>

                    {sug.adminResponse && (
                      <div className="p-2 rounded bg-emerald-50 dark:bg-stone-900 border border-emerald-200 dark:border-stone-800 text-xs text-emerald-800 dark:text-emerald-300">
                        <strong>Admin Reply:</strong> {sug.adminResponse}
                      </div>
                    )}
                  </div>
                ))}

                {studentSuggestions.length === 0 && (
                  <div className="text-center text-xs text-stone-500 py-4">No student suggestions submitted yet.</div>
                )}
              </div>
            </div>
          </div>
        )}

        {/* ========================================================
            TAB 8: AUDIT LOGS
           ======================================================== */}
        {activeTab === 'audit' && (
          <div className="space-y-5">
            <div className="p-4 rounded-xl bg-white dark:bg-stone-900 border border-stone-200/80 dark:border-stone-800 shadow-xs space-y-3">
              <div className="flex flex-col sm:flex-row items-stretch sm:items-center justify-between gap-3">
                <div className="relative flex-1">
                  <Search className="w-4 h-4 text-stone-400 absolute left-3 top-1/2 -translate-y-1/2" />
                  <input
                    type="text"
                    value={auditSearchQuery}
                    onChange={(e) => setAuditSearchQuery(e.target.value)}
                    placeholder="Search logs by action, admin email, details, or target user..."
                    className="w-full pl-9 pr-4 py-2 rounded-lg bg-stone-50 dark:bg-stone-950 border border-stone-300 dark:border-stone-800 text-xs text-stone-900 dark:text-white placeholder-stone-400 dark:placeholder-stone-500 focus:outline-none focus:border-emerald-500"
                  />
                  {auditSearchQuery && (
                    <button
                      onClick={() => setAuditSearchQuery('')}
                      className="absolute right-3 top-1/2 -translate-y-1/2 text-stone-400 hover:text-stone-600 dark:hover:text-stone-300"
                    >
                      <X className="w-3.5 h-3.5" />
                    </button>
                  )}
                </div>

                <div className="flex items-center gap-2">
                  <span className="text-xs text-stone-500 dark:text-stone-400 whitespace-nowrap">Filter Action:</span>
                  <select
                    value={auditActionFilter}
                    onChange={(e) => setAuditActionFilter(e.target.value)}
                    className="bg-stone-50 dark:bg-stone-950 border border-stone-300 dark:border-stone-800 text-stone-700 dark:text-stone-300 text-xs rounded px-2.5 py-1.5 focus:outline-none"
                  >
                    <option value="all">All Actions</option>
                    {uniqueAuditActions.map((act) => (
                      <option key={act} value={act}>
                        {act}
                      </option>
                    ))}
                  </select>
                </div>
              </div>

              <div className="text-xs text-stone-500 dark:text-stone-400 border-t border-stone-100 dark:border-stone-800/80 pt-2 flex items-center justify-between">
                <span>
                  Showing <strong className="text-stone-900 dark:text-white font-mono">{filteredAuditLogs.length}</strong> recorded administrative audit entries
                </span>
                <span className="text-[11px] text-stone-400 dark:text-stone-500">
                  Audit records are preserved permanently across user deletions
                </span>
              </div>
            </div>

            <div className="rounded-xl bg-white dark:bg-stone-900 border border-stone-200/80 dark:border-stone-800 overflow-hidden shadow-xs">
              <div className="overflow-x-auto">
                <table className="w-full text-left text-xs border-collapse">
                  <thead>
                    <tr className="bg-stone-50 dark:bg-stone-950/70 border-b border-stone-200 dark:border-stone-800 text-stone-500 dark:text-stone-400 font-medium uppercase text-[10px] tracking-wider">
                      <th className="py-3 px-4">Timestamp</th>
                      <th className="py-3 px-3">Administrator</th>
                      <th className="py-3 px-3">Action</th>
                      <th className="py-3 px-3">Target User</th>
                      <th className="py-3 px-4">Details &amp; Purged Records</th>
                      <th className="py-3 px-3 text-right">Status</th>
                    </tr>
                  </thead>
                  <tbody className="divide-y divide-stone-100 dark:divide-stone-800/80 font-mono">
                    {filteredAuditLogs.map((log) => (
                      <tr key={log.id} className="hover:bg-stone-50/80 dark:hover:bg-stone-850/50 transition-colors">
                        <td className="py-3 px-4 text-stone-600 dark:text-stone-400 whitespace-nowrap text-[11px]">
                          {new Date(log.timestamp).toLocaleString()}
                        </td>
                        <td className="py-3 px-3 text-stone-700 dark:text-stone-300 text-[11px]">
                          {log.adminEmail}
                        </td>
                        <td className="py-3 px-3">
                          <span
                            className={`px-2 py-0.5 rounded text-[10px] font-semibold tracking-wide ${
                              log.action.includes('DELETE')
                                ? 'bg-rose-500/10 dark:bg-rose-500/20 text-rose-700 dark:text-rose-300 border border-rose-500/30'
                                : log.action.includes('ROLE')
                                ? 'bg-indigo-500/10 dark:bg-indigo-500/20 text-indigo-700 dark:text-indigo-300 border border-indigo-500/30'
                                : log.action.includes('PASSWORD')
                                ? 'bg-amber-500/10 dark:bg-amber-500/20 text-amber-700 dark:text-amber-300 border border-amber-500/30'
                                : 'bg-emerald-500/10 dark:bg-emerald-500/20 text-emerald-700 dark:text-emerald-300 border border-emerald-500/30'
                            }`}
                          >
                            {log.action}
                          </span>
                        </td>
                        <td className="py-3 px-3 text-stone-700 dark:text-stone-300 text-[11px]">
                          {log.targetUserEmail || log.targetUserId || '—'}
                        </td>
                        <td className="py-3 px-4 font-sans text-stone-800 dark:text-stone-300 text-xs max-w-md">
                          <div>{log.details}</div>
                          {log.metadata?.deletedCounts && (
                            <div className="mt-1 text-[11px] text-stone-500 dark:text-stone-400 font-mono flex flex-wrap gap-2">
                              <span>Purged Tasks: {log.metadata.deletedCounts.tasks}</span>
                              <span>Habits: {log.metadata.deletedCounts.habits}</span>
                              <span>Focus: {log.metadata.deletedCounts.focusSessions}</span>
                            </div>
                          )}
                        </td>
                        <td className="py-3 px-3 text-right">
                          <span
                            className={`px-2 py-0.5 rounded text-[10px] font-semibold ${
                              log.status === 'FAILED'
                                ? 'bg-rose-500/10 dark:bg-rose-500/20 text-rose-600 dark:text-rose-400'
                                : 'bg-emerald-500/10 dark:bg-emerald-500/20 text-emerald-700 dark:text-emerald-400'
                            }`}
                          >
                            {log.status || 'SUCCESS'}
                          </span>
                        </td>
                      </tr>
                    ))}

                    {filteredAuditLogs.length === 0 && (
                      <tr>
                        <td colSpan={6} className="py-8 text-center text-stone-400 dark:text-stone-500 text-xs">
                          No audit logs match your query.
                        </td>
                      </tr>
                    )}
                  </tbody>
                </table>
              </div>
            </div>
          </div>
        )}

        {/* ========================================================
            TAB 9: SMART SUGGESTIONS & FEEDBACK
           ======================================================== */}
        {activeTab === 'suggestions' && (
          <div className="space-y-6">
            <div className="p-5 rounded-xl bg-white dark:bg-stone-900 border border-stone-200/80 dark:border-stone-800 shadow-xs">
              <div className="flex items-center gap-2 mb-1">
                <Sparkles className="w-5 h-5 text-amber-500 dark:text-amber-400" />
                <h3 className="text-base font-semibold text-stone-900 dark:text-white">Smart Suggestions &amp; Feedback</h3>
              </div>
              <p className="text-xs text-stone-500 dark:text-stone-400">
                AI and heuristic recommendations to optimize student study flow and exam readiness.
              </p>

              <div className="grid grid-cols-1 md:grid-cols-2 gap-4 mt-5">
                {smartSuggestions.map((sug) => (
                  <div key={sug.id} className="p-4 rounded-xl bg-stone-50 dark:bg-stone-950 border border-stone-200 dark:border-stone-850 space-y-3">
                    <div className="flex items-start justify-between gap-3">
                      <div>
                        <span className="text-[10px] font-mono font-semibold uppercase px-2 py-0.5 rounded bg-amber-500/10 text-amber-700 dark:text-amber-300 border border-amber-500/20">
                          {sug.category}
                        </span>
                        <h4 className="text-xs font-semibold text-stone-900 dark:text-white mt-1.5">{sug.title}</h4>
                      </div>
                      <span className={`text-[10px] font-mono px-2 py-0.5 rounded uppercase font-semibold ${
                        sug.priority === 'high' ? 'bg-rose-500/10 dark:bg-rose-500/20 text-rose-700 dark:text-rose-300' : 'bg-stone-200 dark:bg-stone-800 text-stone-700 dark:text-stone-400'
                      }`}>
                        {sug.priority} priority
                      </span>
                    </div>

                    <p className="text-xs text-stone-700 dark:text-stone-300 leading-relaxed">{sug.insight}</p>
                    <div className="p-2.5 rounded bg-emerald-50 dark:bg-stone-900 border border-emerald-200 dark:border-stone-800 text-xs text-emerald-800 dark:text-emerald-300 flex items-start gap-2">
                      <Lightbulb className="w-4 h-4 text-emerald-600 dark:text-emerald-400 shrink-0 mt-0.5" />
                      <span>{sug.recommendation}</span>
                    </div>

                    <div className="flex justify-end pt-1">
                      <button
                        onClick={() => {
                          if (sug.actionType === 'broadcast' && sug.actionPayload?.announcementTitle) {
                            setNewAnnTitle(sug.actionPayload.announcementTitle);
                            setNewAnnMessage(sug.actionPayload.announcementMessage || '');
                            setNewAnnType('warning');
                            setNewAnnPinned(true);
                            setActiveTab('announcements');
                            showNotification('Broadcast announcement pre-filled from recommendation!');
                          } else if (sug.actionType === 'adjust_target') {
                            setActiveTab('flow');
                            showNotification('Adjust study target hours in Project Flow');
                          } else {
                            setActiveTab('curriculum');
                            showNotification('Review curriculum blueprints');
                          }
                        }}
                        className="px-3 py-1.5 rounded-lg bg-emerald-600 hover:bg-emerald-500 text-white text-xs font-semibold transition-all shadow-xs"
                      >
                        Apply Recommendation
                      </button>
                    </div>
                  </div>
                ))}

                {smartSuggestions.length === 0 && (
                  <div className="col-span-2 text-center text-xs text-stone-400 dark:text-stone-500 py-6">
                    No active smart recommendations at this time.
                  </div>
                )}
              </div>
            </div>

            {/* Student Submissions */}
            <div className="p-5 rounded-xl bg-white dark:bg-stone-900 border border-stone-200/80 dark:border-stone-800 shadow-xs space-y-4">
              <h4 className="text-sm font-semibold text-stone-900 dark:text-white flex items-center gap-2">
                <MessageSquare className="w-4 h-4 text-sky-500 dark:text-sky-400" />
                Student Feature Requests &amp; Feedback ({studentSuggestions.length})
              </h4>

              <div className="space-y-3">
                {studentSuggestions.map((sug) => (
                  <div key={sug.id} className="p-4 rounded-xl bg-stone-50 dark:bg-stone-950 border border-stone-200 dark:border-stone-850 space-y-2.5">
                    <div className="flex items-start justify-between gap-3">
                      <div>
                        <div className="flex items-center gap-2">
                          <span className="text-xs font-semibold text-stone-900 dark:text-white">{sug.title}</span>
                          <span className="text-[10px] font-mono px-2 py-0.5 rounded bg-stone-200 dark:bg-stone-800 text-stone-700 dark:text-stone-300 uppercase">
                            {sug.category}
                          </span>
                        </div>
                        <p className="text-xs text-stone-700 dark:text-stone-300 mt-1 leading-relaxed">{sug.description}</p>
                        <div className="text-[11px] text-stone-500 mt-1">
                          From: {sug.userName || 'Student'} • {sug.upvotes} upvotes • {new Date(sug.createdAt).toLocaleDateString()}
                        </div>
                      </div>

                      <span className={`text-[10px] font-mono px-2.5 py-1 rounded font-semibold uppercase ${
                        sug.status === 'implemented'
                          ? 'bg-emerald-500/10 dark:bg-emerald-500/20 text-emerald-700 dark:text-emerald-300 border border-emerald-500/30'
                          : sug.status === 'planned'
                          ? 'bg-sky-500/10 dark:bg-sky-500/20 text-sky-700 dark:text-sky-300 border border-sky-500/30'
                          : 'bg-stone-200 dark:bg-stone-800 text-stone-700 dark:text-stone-300'
                      }`}>
                        {sug.status}
                      </span>
                    </div>

                    {sug.adminResponse && (
                      <div className="p-2.5 rounded bg-emerald-50 dark:bg-stone-900 border border-emerald-200 dark:border-stone-800 text-xs text-emerald-800 dark:text-emerald-300">
                        <strong>Admin Response:</strong> {sug.adminResponse}
                      </div>
                    )}
                  </div>
                ))}
              </div>
            </div>
          </div>
        )}
      </main>

      {/* ========================================================
          MODAL 1: INDIVIDUAL USER DETAILS MODAL / DRAWER
         ======================================================== */}
      {(selectedUserDetail || isLoadingUserDetail) && (
        <div className="fixed inset-0 z-50 bg-black/60 dark:bg-black/80 backdrop-blur-sm flex items-center justify-center p-4">
          <div className="bg-white dark:bg-stone-900 border border-stone-200 dark:border-stone-800 rounded-2xl max-w-2xl w-full max-h-[90vh] overflow-y-auto shadow-2xl p-6 text-stone-900 dark:text-stone-100 space-y-5">
            {isLoadingUserDetail ? (
              <div className="py-12 flex flex-col items-center justify-center gap-3">
                <RefreshCw className="w-6 h-6 animate-spin text-emerald-500 dark:text-emerald-400" />
                <span className="text-xs text-stone-500 dark:text-stone-400">Loading isolated user records from MongoDB...</span>
              </div>
            ) : selectedUserDetail ? (
              <>
                <div className="flex items-start justify-between border-b border-stone-200 dark:border-stone-800 pb-4">
                  <div className="flex items-center gap-3">
                    <div className="w-12 h-12 rounded-full bg-emerald-100 dark:bg-stone-800 border border-emerald-200 dark:border-stone-700 flex items-center justify-center font-bold text-lg text-emerald-700 dark:text-emerald-400">
                      {(selectedUserDetail.name || selectedUserDetail.email || 'U')[0]}
                    </div>
                    <div>
                      <div className="flex items-center gap-2">
                        <h3 className="text-base font-bold text-stone-900 dark:text-white">{selectedUserDetail.name || 'User'}</h3>
                        <span className={`text-[10px] font-mono px-2 py-0.5 rounded font-semibold uppercase ${
                          selectedUserDetail.role === 'admin'
                            ? 'bg-emerald-500/10 dark:bg-emerald-500/20 text-emerald-700 dark:text-emerald-300 border border-emerald-500/30'
                            : 'bg-stone-200 dark:bg-stone-800 text-stone-700 dark:text-stone-300'
                        }`}>
                          {selectedUserDetail.role}
                        </span>
                        {selectedUserDetail.isDeactivated && (
                          <span className="text-[10px] font-mono px-2 py-0.5 rounded font-semibold uppercase bg-rose-500/10 dark:bg-rose-500/20 text-rose-700 dark:text-rose-300 border border-rose-500/30">
                            {selectedUserDetail.suspensionSource === 'self' ? 'Deactivated' : 'Suspended'}
                          </span>
                        )}
                      </div>
                      <div className="text-xs text-stone-500 dark:text-stone-400 font-mono mt-0.5">{selectedUserDetail.email}</div>
                      <div className="text-[11px] text-stone-400 dark:text-stone-500 mt-0.5">User ID: <span className="font-mono">{selectedUserDetail.id}</span></div>
                    </div>
                  </div>
                  <button
                    onClick={() => setSelectedUserDetail(null)}
                    className="p-1.5 rounded-lg text-stone-400 hover:text-stone-700 dark:hover:text-white hover:bg-stone-100 dark:hover:bg-stone-800 transition-colors"
                  >
                    <X className="w-5 h-5" />
                  </button>
                </div>

                {/* Statistics Grid */}
                <div className="grid grid-cols-2 sm:grid-cols-4 gap-3">
                  <div className="p-3 rounded-lg bg-stone-50 dark:bg-stone-950 border border-stone-200 dark:border-stone-800">
                    <span className="text-[11px] text-stone-500 dark:text-stone-400">Total Tasks</span>
                    <div className="text-lg font-bold font-mono text-stone-900 dark:text-white mt-1">
                      {selectedUserDetail.stats.totalTasks}
                    </div>
                    <div className="text-[10px] text-emerald-600 dark:text-emerald-400">{selectedUserDetail.stats.completedTasks} completed</div>
                  </div>

                  <div className="p-3 rounded-lg bg-stone-50 dark:bg-stone-950 border border-stone-200 dark:border-stone-800">
                    <span className="text-[11px] text-stone-500 dark:text-stone-400">Completion Rate</span>
                    <div className="text-lg font-bold font-mono text-teal-600 dark:text-teal-400 mt-1">
                      {selectedUserDetail.stats.completionRate}%
                    </div>
                    <div className="text-[10px] text-stone-500 dark:text-stone-400">{selectedUserDetail.stats.pendingTasks} pending</div>
                  </div>

                  <div className="p-3 rounded-lg bg-stone-50 dark:bg-stone-950 border border-stone-200 dark:border-stone-800">
                    <span className="text-[11px] text-stone-500 dark:text-stone-400">Active Habits</span>
                    <div className="text-lg font-bold font-mono text-indigo-600 dark:text-indigo-400 mt-1">
                      {selectedUserDetail.stats.activeHabits}
                    </div>
                    <div className="text-[10px] text-stone-500 dark:text-stone-400">{selectedUserDetail.stats.habitCompletionsTotal} checks</div>
                  </div>

                  <div className="p-3 rounded-lg bg-stone-50 dark:bg-stone-950 border border-stone-200 dark:border-stone-800">
                    <span className="text-[11px] text-stone-500 dark:text-stone-400">Focus Logged</span>
                    <div className="text-lg font-bold font-mono text-amber-600 dark:text-amber-400 mt-1">
                      {Math.floor(selectedUserDetail.stats.focusMinutesTotal / 60)}h {selectedUserDetail.stats.focusMinutesTotal % 60}m
                    </div>
                    <div className="text-[10px] text-stone-500 dark:text-stone-400">{selectedUserDetail.stats.focusSessionsCount} sessions</div>
                  </div>
                </div>

                {/* Mock Test History */}
                <div>
                  <h4 className="text-xs font-semibold text-stone-700 dark:text-stone-300 uppercase tracking-wider mb-2">
                    Mock Test History ({selectedUserDetail.mockTestsHistory.length})
                  </h4>
                  {selectedUserDetail.mockTestsHistory.length > 0 ? (
                    <div className="space-y-1.5 max-h-36 overflow-y-auto">
                      {selectedUserDetail.mockTestsHistory.map((test) => (
                        <div key={test.id} className="p-2.5 rounded bg-stone-50 dark:bg-stone-950 border border-stone-200 dark:border-stone-850 flex items-center justify-between text-xs">
                          <div>
                            <div className="font-semibold text-stone-900 dark:text-white">{test.title}</div>
                            <div className="text-[11px] text-stone-500 font-mono">
                              {test.subject} • {test.date}
                            </div>
                          </div>
                          <div className="text-right font-mono">
                            <span className="text-emerald-600 dark:text-emerald-400 font-semibold">{test.questionsCorrect}/{test.questionsAttempted}</span>
                            <span className="text-stone-500 text-[10px] block">{test.accuracy}% accuracy</span>
                          </div>
                        </div>
                      ))}
                    </div>
                  ) : (
                    <div className="p-4 text-center text-xs text-stone-400 dark:text-stone-500 bg-stone-50 dark:bg-stone-950 rounded-lg border border-stone-200/60 dark:border-stone-850">
                      No mock tests recorded by this student yet.
                    </div>
                  )}
                </div>

                {/* Recent Activity Timeline */}
                <div>
                  <h4 className="text-xs font-semibold text-stone-700 dark:text-stone-300 uppercase tracking-wider mb-2">
                    Recent Activity Timeline
                  </h4>
                  <div className="space-y-1.5 max-h-40 overflow-y-auto">
                    {selectedUserDetail.recentActivity.map((act, i) => (
                      <div key={i} className="p-2 rounded bg-stone-50 dark:bg-stone-950 border border-stone-200 dark:border-stone-850 flex items-center justify-between text-xs">
                        <div className="flex items-center gap-2">
                          <span className={`w-2 h-2 rounded-full ${act.type === 'task' ? 'bg-emerald-500 dark:bg-emerald-400' : 'bg-amber-500 dark:bg-amber-400'}`} />
                          <span className="text-stone-800 dark:text-stone-200">{act.title}</span>
                        </div>
                        <span className="text-[11px] text-stone-500 font-mono">
                          {act.date ? new Date(act.date).toLocaleDateString() : 'Recent'}
                        </span>
                      </div>
                    ))}
                  </div>
                </div>

                <div className="flex justify-end pt-3 border-t border-stone-200 dark:border-stone-800">
                  <button
                    onClick={() => setSelectedUserDetail(null)}
                    className="px-4 py-2 rounded-lg bg-stone-100 dark:bg-stone-800 hover:bg-stone-200 dark:hover:bg-stone-700 text-stone-800 dark:text-white text-xs font-semibold transition-colors"
                  >
                    Close Profile
                  </button>
                </div>
              </>
            ) : null}
          </div>
        </div>
      )}

      {/* ========================================================
          MODAL 2: CRITICAL BUG FIX – PERMANENT USER CASCADE DELETION
         ======================================================== */}
      {deleteModalUser && (
        <div className="fixed inset-0 z-50 bg-black/60 dark:bg-black/85 backdrop-blur-md flex items-center justify-center p-4">
          <div className="bg-white dark:bg-stone-900 border border-rose-500/40 rounded-2xl max-w-lg w-full shadow-2xl p-6 text-stone-900 dark:text-stone-100 space-y-5">
            <div className="flex items-start gap-3.5">
              <div className="w-10 h-10 rounded-xl bg-rose-500/10 dark:bg-rose-500/15 border border-rose-500/30 flex items-center justify-center text-rose-600 dark:text-rose-400 shrink-0">
                <AlertOctagon className="w-5 h-5" />
              </div>
              <div className="space-y-1">
                <h3 className="text-base font-bold text-stone-900 dark:text-white flex items-center gap-2">
                  Permanently Delete User Account
                </h3>
                <p className="text-xs text-rose-600 dark:text-rose-300 font-medium">
                  Irreversible action. Complete cascading removal across MongoDB.
                </p>
              </div>
            </div>

            {/* Target User Details */}
            <div className="p-3.5 rounded-xl bg-stone-50 dark:bg-stone-950 border border-stone-200 dark:border-stone-800 space-y-1.5 text-xs">
              <div className="flex items-center justify-between">
                <span className="text-stone-500 dark:text-stone-400">Target User:</span>
                <span className="font-semibold text-stone-900 dark:text-white">{deleteModalUser.name || 'Student'}</span>
              </div>
              <div className="flex items-center justify-between">
                <span className="text-stone-500 dark:text-stone-400">Email:</span>
                <span className="font-mono text-emerald-600 dark:text-emerald-400 font-medium">{deleteModalUser.email}</span>
              </div>
              <div className="flex items-center justify-between">
                <span className="text-stone-500 dark:text-stone-400">User ID:</span>
                <span className="font-mono text-stone-500 dark:text-stone-400 text-[11px]">{deleteModalUser.id}</span>
              </div>
              <div className="flex items-center justify-between">
                <span className="text-stone-500 dark:text-stone-400">Assigned Role:</span>
                <span className="font-semibold uppercase text-xs text-stone-800 dark:text-stone-200">{deleteModalUser.role}</span>
              </div>
            </div>

            {/* Error Message if Deletion Failed */}
            {deleteErrorMessage && (
              <div className="p-3 rounded-lg bg-rose-500/10 border border-rose-500/30 text-rose-700 dark:text-rose-300 text-xs flex items-start gap-2">
                <AlertTriangle className="w-4 h-4 text-rose-600 dark:text-rose-400 shrink-0 mt-0.5" />
                <span>{deleteErrorMessage}</span>
              </div>
            )}

            {/* Cascading Purge Warning */}
            <div className="p-3.5 rounded-xl bg-rose-50 dark:bg-rose-950/20 border border-rose-200 dark:border-rose-900/40 text-xs text-rose-900 dark:text-rose-200/90 space-y-2">
              <p className="font-semibold text-rose-700 dark:text-rose-300 flex items-center gap-1.5">
                <AlertTriangle className="w-4 h-4 shrink-0" />
                The following records will be permanently removed from MongoDB:
              </p>
              <ul className="list-disc list-inside space-y-1 text-[11px] text-stone-700 dark:text-stone-300 pl-1">
                <li>User account document and credentials</li>
                <li>All daily syllabus tasks &amp; revision tasks</li>
                <li>All tracked daily &amp; weekly habits</li>
                <li>All historical habit completions</li>
                <li>All date-specific task completion logs</li>
                <li>All Zen focus sessions &amp; study time logs</li>
                <li>Custom study categories &amp; Today's Top 3 priorities</li>
                <li>Quick notes &amp; user preferences</li>
              </ul>
              <p className="text-[11px] text-rose-600 dark:text-rose-400 font-medium pt-1">
                Other users' data and administrative audit logs will be strictly preserved.
              </p>
            </div>

            {/* Confirmation Checkbox */}
            <label className="flex items-start gap-2.5 cursor-pointer text-xs text-stone-700 dark:text-stone-300">
              <input
                type="checkbox"
                checked={deleteConfirmCheckbox}
                onChange={(e) => setDeleteConfirmCheckbox(e.target.checked)}
                className="mt-0.5 rounded bg-stone-50 dark:bg-stone-950 border-stone-300 dark:border-stone-800 text-rose-600 focus:ring-rose-500"
              />
              <span>
                I confirm that I am an authorized administrator and want to permanently purge account{' '}
                <strong className="text-stone-900 dark:text-white font-mono">{deleteModalUser.email}</strong> and all associated database records.
              </span>
            </label>

            {/* Action Buttons */}
            <div className="flex items-center justify-end gap-3 pt-2 border-t border-stone-200 dark:border-stone-800">
              <button
                type="button"
                onClick={() => setDeleteModalUser(null)}
                disabled={isDeletingUser}
                className="px-4 py-2 rounded-lg bg-stone-100 dark:bg-stone-800 hover:bg-stone-200 dark:hover:bg-stone-700 text-stone-700 dark:text-stone-200 text-xs font-semibold transition-colors disabled:opacity-50"
              >
                Cancel
              </button>

              <button
                type="button"
                onClick={handleConfirmPermanentDelete}
                disabled={!deleteConfirmCheckbox || isDeletingUser}
                className="px-4 py-2 rounded-lg bg-rose-600 hover:bg-rose-500 text-white text-xs font-semibold shadow-md shadow-rose-950/60 flex items-center gap-2 transition-all disabled:opacity-40 disabled:cursor-not-allowed hover:scale-[1.02] active:scale-[0.98]"
              >
                {isDeletingUser ? (
                  <>
                    <RefreshCw className="w-3.5 h-3.5 animate-spin" />
                    <span>Executing Cascade Deletion...</span>
                  </>
                ) : (
                  <>
                    <Trash2 className="w-3.5 h-3.5" />
                    <span>Permanently Delete User &amp; Data</span>
                  </>
                )}
              </button>
            </div>
          </div>
        </div>
      )}

      {/* ========================================================
          MODAL 3: DIRECT PASSWORD RESET
         ======================================================== */}
      {resetPasswordModalUser && (
        <div className="fixed inset-0 z-50 bg-black/60 dark:bg-black/80 backdrop-blur-sm flex items-center justify-center p-4">
          <form
            onSubmit={handleAdminResetPassword}
            className="bg-white dark:bg-stone-900 border border-stone-200 dark:border-stone-800 rounded-2xl max-w-md w-full shadow-2xl p-6 text-stone-900 dark:text-stone-100 space-y-4"
          >
            <div className="flex items-center gap-3">
              <div className="w-10 h-10 rounded-xl bg-amber-500/10 text-amber-600 dark:text-amber-400 flex items-center justify-center">
                <KeyRound className="w-5 h-5" />
              </div>
              <div>
                <h3 className="text-base font-bold text-stone-900 dark:text-white">Direct Password Reset</h3>
                <p className="text-xs text-stone-500 dark:text-stone-400">Override password for {resetPasswordModalUser.email}</p>
              </div>
            </div>

            <div>
              <label className="block text-xs font-medium text-stone-700 dark:text-stone-300 mb-1">New Password (Min 6 chars)</label>
              <input
                type="password"
                value={newPasswordInput}
                onChange={(e) => setNewPasswordInput(e.target.value)}
                placeholder="Enter new strong password..."
                className="w-full px-3 py-2 rounded-lg bg-stone-50 dark:bg-stone-950 border border-stone-300 dark:border-stone-800 text-xs text-stone-900 dark:text-white focus:outline-none focus:border-amber-500 font-mono"
                required
                minLength={6}
              />
            </div>

            <div className="flex items-center justify-end gap-2.5 pt-3 border-t border-stone-200 dark:border-stone-800">
              <button
                type="button"
                onClick={() => setResetPasswordModalUser(null)}
                className="px-4 py-2 rounded-lg bg-stone-100 dark:bg-stone-800 hover:bg-stone-200 dark:hover:bg-stone-700 text-stone-700 dark:text-stone-300 text-xs font-semibold"
              >
                Cancel
              </button>
              <button
                type="submit"
                disabled={isResettingPassword || newPasswordInput.length < 6}
                className="px-4 py-2 rounded-lg bg-amber-600 hover:bg-amber-500 text-white text-xs font-semibold disabled:opacity-50"
              >
                {isResettingPassword ? 'Updating...' : 'Set New Password'}
              </button>
            </div>
          </form>
        </div>
      )}
    </div>
  );
};
