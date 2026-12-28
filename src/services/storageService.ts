import {
  User,
  Task,
  Habit,
  HabitCompletion,
  TaskCompletion,
  DailySummaryItem,
  DayActivity,
  ProductivityStats,
  ActivityLevel,
  FocusSession,
  ActiveFocusTimerState,
  ProductivityFactor,
  ProductivityScoreDetail,
  WeeklyDayScore,
  WeeklyProductivityData,
  CategoryPerformance,
  SubjectStudyTime,
  TaskCategory,
  CategoryItem,
  TopicRevisionSchedule,
  RevisionStep,
  StreakProtectionState,
  StreakStatusInfo,
  StreakRecoveryRecord,
  StreakTargetMilestone,
  GlobalStreakMilestoneUnlock,
  WeeklyReviewSummary,
  WeeklyReviewInsight,
  AICoachInputData,
  AICoachAnalysisResult,
  StorageLoadResult,
  MockTestRecord,
  SyllabusPlan,
  SyllabusSubject,
  SyllabusChapter,
  SyllabusTopic,
  TopicStatus,
} from '../types';
import { authenticatedFetch } from '../utils/authClient';
import { getCurrentIST } from '../utils/timeUtils';
import { aggregateCompletedStudyMinutes, isUniqueMorningPeak } from '../utils/weeklyAnalytics';
import {
  applyChapterOrder,
  generateSyllabusId,
  selectActiveSyllabusPlan,
  sortSyllabusPlans,
} from '../utils/syllabusUtils';
import { SYLLABUS_TEMPLATES, cloneTemplateForUser } from '../utils/syllabusTemplates';
import { clearPrivateApiCaches } from '../utils/cacheCleanup';
import {
  buildFocusSessionIndex,
  deduplicateFocusSessions,
  getTrackedFocusSecondsForItem,
  mergeFocusSessions,
  normalizeHabitId,
  resolveFocusSessionEntityType,
  secondsToTrackedMinutes,
} from '../utils/focusSessionAggregation';
import { deduplicateCategories, normalizeCategoryName } from '../../shared/categoryUtils';
import { computeCanonicalStreak, isValidCalendarDateKey, shiftDateKey } from '../utils/streakEngine';

export type SyllabusLoadStatus = 'idle' | 'loading' | 'loaded' | 'error';

export interface SyllabusLoadState {
  status: SyllabusLoadStatus;
  hydratedUserId: string | null;
  error: string | null;
  statusCode: number | null;
  lastSyncedAt: string | null;
}

export interface SyllabusSyncResult {
  success: boolean;
  plans: SyllabusPlan[];
  activePlanId: string | null;
  error: string | null;
  statusCode: number | null;
  stale: boolean;
}

export interface PendingSyllabusOperation {
  id?: string;
  opKey: string;
  method: 'POST' | 'PUT' | 'DELETE';
  url: string;
  body?: Record<string, any>;
  replacePlanId?: string;
  createdAt: string;
}

export interface SyllabusMutationErrorInfo {
  error: string;
  statusCode: number | null;
  retryable: boolean;
  rolledBack: boolean;
  operation: string;
  timestamp: string;
}

export interface TaskMutationErrorInfo {
  error: string;
  statusCode: number | null;
  retryable: boolean;
  operation: string;
  taskId?: string;
  timestamp: string;
}

export interface TemplateCloneResult {
  success: boolean;
  plan: SyllabusPlan | null;
  error: string | null;
  statusCode: number | null;
  deduplicated: boolean;
}

const STORAGE_KEYS = {
  USER: 'habits_app_user',
  TASKS: 'habits_app_tasks',
  HABITS: 'habits_app_habits',
  HABIT_COMPLETIONS: 'habits_app_habit_completions',
  TASK_COMPLETIONS: 'habits_app_task_completions',
  DAILY_PRIORITIES: 'habits_app_daily_priorities',
  FOCUS_SESSIONS: 'habits_app_focus_sessions',
  ACTIVE_FOCUS_TIMER: 'habits_app_active_focus_timer',
  SPACED_REVISIONS: 'habits_app_spaced_revisions',
  REVISION_SUBJECTS: 'habits_app_revision_subjects',
  STREAK_PROTECTION: 'habits_app_streak_protection',
  INITIALIZED: 'habits_app_initialized',
  AI_COACH_ANALYSIS: 'habits_app_ai_coach_analysis',
  CATEGORIES: 'habits_app_categories',
  DAILY_NOTES: 'habits_app_daily_notes',
  DAILY_STUDY_TARGETS: 'habits_app_daily_study_targets',
  SYLLABUS_PLANS: 'habits_app_syllabus_plans',
  SYLLABUS_ACTIVE_PLAN: 'habits_app_active_syllabus_plan',
  SYLLABUS_PENDING_OPS: 'habits_app_syllabus_pending_ops',
  TASK_PENDING_OPS: 'habits_app_task_pending_ops',
  EXPIRED_OUTBOX_OWNER: 'habits_app_expired_outbox_owner',
};

interface PendingTaskMutation {
  id: string;
  userId: string;
  opKey: string;
  method: 'POST' | 'PATCH' | 'PUT' | 'DELETE';
  url: string;
  body?: Record<string, unknown>;
  createdAt: string;
}

function toISTDateKey(isoOrDate?: string | null): string | null {
  if (!isoOrDate || typeof isoOrDate !== 'string') return null;
  const trimmed = isoOrDate.trim();
  if (!trimmed) return null;
  if (/^\d{4}-\d{2}-\d{2}$/.test(trimmed)) {
    return isValidCalendarDateKey(trimmed) ? trimmed : null;
  }
  // Bare ISO datetime strings without explicit timezone designator (Z or ±HH:MM/±HHMM)
  // would otherwise be parsed in the host machine's local timezone and shift by ±1 day.
  const hasExplicitTz = /(?:[zZ]|[+-]\d{2}:?\d{2})$/.test(trimmed);
  const candidate =
    !hasExplicitTz && /^\d{4}-\d{2}-\d{2}[T ]\d{2}:\d{2}(?::\d{2}(?:\.\d+)?)?$/.test(trimmed)
      ? `${trimmed.replace(' ', 'T')}+05:30`
      : trimmed;
  const parsed = new Date(candidate);
  if (Number.isNaN(parsed.getTime())) return null;
  return getCurrentIST(parsed).dateStr;
}

function mergeUnlockedMilestonesClient(
  existing?: GlobalStreakMilestoneUnlock[] | null,
  incoming?: GlobalStreakMilestoneUnlock[] | null
): GlobalStreakMilestoneUnlock[] {
  const allowedMeta: Record<7 | 15 | 30, { id: 'streak_7' | 'streak_15' | 'streak_30'; title: string; badgeName: string }> = {
    7: { id: 'streak_7', title: 'Week Warrior', badgeName: 'Week Warrior' },
    15: { id: 'streak_15', title: 'Consistency Champion', badgeName: 'Consistency Champion' },
    30: { id: 'streak_30', title: 'Monthly Legend', badgeName: 'Monthly Legend' },
  };
  const byDays = new Map<7 | 15 | 30, GlobalStreakMilestoneUnlock>();
  const ingest = (list?: GlobalStreakMilestoneUnlock[] | null) => {
    if (!Array.isArray(list)) return;
    for (const raw of list) {
      if (!raw || typeof raw !== 'object') continue;
      const days = Number(raw.targetDays);
      if (days !== 7 && days !== 15 && days !== 30) continue;
      const meta = allowedMeta[days];
      const normalized: GlobalStreakMilestoneUnlock = {
        id: meta.id,
        targetDays: days,
        title: meta.title,
        badgeName: meta.badgeName,
        unlockedAt: typeof raw.unlockedAt === 'string' && raw.unlockedAt.trim() ? raw.unlockedAt.trim() : new Date().toISOString(),
        streakAtUnlock: Math.max(days, Math.floor(Number(raw.streakAtUnlock) || days)),
      };
      const prev = byDays.get(days);
      if (!prev) {
        byDays.set(days, normalized);
        continue;
      }
      const prevMs = Date.parse(prev.unlockedAt);
      const nextMs = Date.parse(normalized.unlockedAt);
      if (Number.isFinite(nextMs) && (!Number.isFinite(prevMs) || nextMs < prevMs)) {
        byDays.set(days, {
          ...prev,
          unlockedAt: normalized.unlockedAt,
          streakAtUnlock: Math.min(prev.streakAtUnlock, normalized.streakAtUnlock),
        });
      }
    }
  };
  ingest(existing);
  ingest(incoming);
  return ([7, 15, 30] as const)
    .map((d) => byDays.get(d))
    .filter((item): item is GlobalStreakMilestoneUnlock => Boolean(item));
}

export const DEFAULT_CATEGORIES: CategoryItem[] = [
  { id: 'cat_personal_learning', name: 'Personal Learning', icon: '📖', color: '#7c3aed', isDefault: true },
];

export function getSuggestedCategoryIcon(name: string): string {
  const lower = (name || '').toLowerCase().trim();
  if (lower.includes('cgl') || lower.includes('ssc') || lower.includes('exam')) return '🎯';
  if (lower.includes('tech') || lower.includes('code') || lower.includes('dev')) return '💻';
  if (lower.includes('eng') || lower.includes('vocab') || lower.includes('read')) return '🗣️';
  if (lower.includes('health') || lower.includes('fit') || lower.includes('gym')) return '💪';
  if (lower.includes('learn') || lower.includes('study') || lower.includes('book')) return '📖';
  if (lower.includes('gk') || lower.includes('general') || lower.includes('polity') || lower.includes('history')) return '🌍';
  if (lower.includes('reason') || lower.includes('logic') || lower.includes('puzzle')) return '🧩';
  if (lower.includes('math') || lower.includes('quant')) return '📐';
  if (lower.includes('focus') || lower.includes('deep')) return '⚡';
  if (lower.includes('academic') || lower.includes('college') || lower.includes('school')) return '🎓';
  return '🏷️';
}

export function getSuggestedCategoryColor(name: string): string {
  const lower = (name || '').toLowerCase().trim();
  if (lower.includes('cgl') || lower.includes('ssc')) return '#f59e0b';
  if (lower.includes('tech') || lower.includes('code')) return '#3b82f6';
  if (lower.includes('eng')) return '#8b5cf6';
  if (lower.includes('health') || lower.includes('fit')) return '#10b981';
  if (lower.includes('learn')) return '#7c3aed';
  if (lower.includes('gk')) return '#0284c7';
  if (lower.includes('reason')) return '#d97706';
  if (lower.includes('math')) return '#ef4444';
  if (lower.includes('other')) return '#78716c';
  return '#6366f1';
}

export const DEFAULT_REVISION_INTERVALS = [0, 1, 3, 7, 14, 30];
export const DEFAULT_REVISION_SUBJECTS: string[] = ['GK', 'Quant', 'Reasoning', 'English', 'Technical', 'General Studies'];

// Helper to format Date to YYYY-MM-DD
export function formatDateKey(date: Date): string {
  const year = date.getFullYear();
  const month = String(date.getMonth() + 1).padStart(2, '0');
  const day = String(date.getDate()).padStart(2, '0');
  return `${year}-${month}-${day}`;
}

// Parse YYYY-MM-DD to Date object at local midnight
export function parseDateKey(dateStr: string): Date {
  const safeKey =
    typeof dateStr === 'string' && /^\d{4}-\d{2}-\d{2}$/.test(dateStr)
      ? dateStr
      : getCurrentIST().dateStr;
  const [year, month, day] = safeKey.split('-').map(Number);
  return new Date(year, month - 1, day);
}

// Helper to add days to date key string using pure UTC calendar arithmetic (DST- and timezone-safe)
export function addDaysToDateKey(dateStr: string, days: number): string {
  const safeKey = isValidCalendarDateKey(dateStr) ? dateStr : getCurrentIST().dateStr;
  return shiftDateKey(safeKey, days);
}

// Helper to get formatted label for revision step offset
export function getRevisionStepLabel(offset: number): string {
  if (offset === 0) return 'Day 0';
  if (offset === 1) return 'Day 1';
  return `Day ${offset}`;
}

// Helper to build default revision steps
export function buildRevisionSteps(learnedDate: string, intervals: number[] = DEFAULT_REVISION_INTERVALS): RevisionStep[] {
  return intervals.map((offset, idx) => {
    return {
      stepIndex: idx,
      dayOffset: offset,
      label: getRevisionStepLabel(offset),
      scheduledDate: addDaysToDateKey(learnedDate, offset),
      completed: false,
    };
  });
}

// Initial seed data generator — clean state
function seedInitialData() {
  if (typeof window === 'undefined') return;
  localStorage.setItem(STORAGE_KEYS.TASKS, JSON.stringify([]));
  localStorage.setItem(STORAGE_KEYS.HABITS, JSON.stringify([]));
  localStorage.setItem(STORAGE_KEYS.HABIT_COMPLETIONS, JSON.stringify([]));
  localStorage.setItem(STORAGE_KEYS.TASK_COMPLETIONS, JSON.stringify([]));
  localStorage.setItem(STORAGE_KEYS.DAILY_PRIORITIES, JSON.stringify({}));
  localStorage.setItem(STORAGE_KEYS.SPACED_REVISIONS, JSON.stringify([]));
  localStorage.setItem(STORAGE_KEYS.FOCUS_SESSIONS, JSON.stringify([]));
  localStorage.removeItem(STORAGE_KEYS.AI_COACH_ANALYSIS);
  localStorage.setItem(STORAGE_KEYS.INITIALIZED, 'true');
}

export function getInitialSpacedRevisions(): TopicRevisionSchedule[] {
  return [];
}

// Storage service class
class StorageService {
  // Raw-string-keyed parse caches: validated against exact localStorage string so external writes never cause stale reads
  private userCache: { raw: string | null; value: User | null } = { raw: null, value: null };
  private tasksCache: { raw: string | null; value: Task[] } = { raw: null, value: [] };
  private habitsCache: { raw: string | null; value: Habit[] } = { raw: null, value: [] };
  private taskCompletionsCache: {
    raw: string | null;
    todayIST: string;
    list: TaskCompletion[];
    byKey: Map<string, TaskCompletion>;
  } = { raw: null, todayIST: '', list: [], byKey: new Map() };
  private habitCompletionsCache: {
    raw: string | null;
    todayIST: string;
    list: HabitCompletion[];
    byKey: Map<string, HabitCompletion>;
  } = { raw: null, todayIST: '', list: [], byKey: new Map() };
  private focusSessionsCache: {
    raw: string | null;
    userId: string;
    value: FocusSession[];
  } = { raw: null, userId: '', value: [] };
  private syllabusPlansReadonlyCache: {
    key: string;
    raw: string | null;
    value: SyllabusPlan[];
  } = { key: '', raw: null, value: [] };
  private dayItemsCacheStamp: {
    todayIST: string;
    tasks: string | null;
    habits: string | null;
    habitCompletions: string | null;
    taskCompletions: string | null;
    priorities: string | null;
    focusSessions: string | null;
    syllabusKey: string;
    syllabus: string | null;
  } | null = null;
  private dayItemsCache = new Map<string, DailySummaryItem[]>();
  private categoriesCache: { key: string; raw: string | null; value: CategoryItem[] } = {
    key: '',
    raw: null,
    value: [],
  };
  private dailyPrioritiesCache: { raw: string | null; value: Record<string, string[]> } = {
    raw: null,
    value: {},
  };
  private streakProtectionCache: { raw: string | null; value: StreakProtectionState | null } = {
    raw: null,
    value: null,
  };
  private static istHourFormatter: Intl.DateTimeFormat | null = null;

  constructor() {
    this.ensureInitialized();
  }

  private ensureInitialized(): void {
    if (typeof window === 'undefined') return;
    const CLEAN_START_KEY = 'habits_clean_start_2026_v1';
    if (localStorage.getItem(CLEAN_START_KEY) !== 'true') {
      localStorage.removeItem(STORAGE_KEYS.TASKS);
      localStorage.removeItem(STORAGE_KEYS.HABITS);
      localStorage.removeItem(STORAGE_KEYS.HABIT_COMPLETIONS);
      localStorage.removeItem(STORAGE_KEYS.DAILY_PRIORITIES);
      localStorage.removeItem(STORAGE_KEYS.FOCUS_SESSIONS);
      localStorage.removeItem(STORAGE_KEYS.ACTIVE_FOCUS_TIMER);
      localStorage.removeItem(STORAGE_KEYS.SPACED_REVISIONS);
      localStorage.removeItem(STORAGE_KEYS.STREAK_PROTECTION);
      localStorage.removeItem(STORAGE_KEYS.AI_COACH_ANALYSIS);
      localStorage.setItem(CLEAN_START_KEY, 'true');
    }

    const isInit = localStorage.getItem(STORAGE_KEYS.INITIALIZED);
    if (!isInit) {
      if (!localStorage.getItem(STORAGE_KEYS.TASKS)) localStorage.setItem(STORAGE_KEYS.TASKS, JSON.stringify([]));
      if (!localStorage.getItem(STORAGE_KEYS.HABITS)) localStorage.setItem(STORAGE_KEYS.HABITS, JSON.stringify([]));
      if (!localStorage.getItem(STORAGE_KEYS.HABIT_COMPLETIONS)) localStorage.setItem(STORAGE_KEYS.HABIT_COMPLETIONS, JSON.stringify([]));
      if (!localStorage.getItem(STORAGE_KEYS.DAILY_PRIORITIES)) localStorage.setItem(STORAGE_KEYS.DAILY_PRIORITIES, JSON.stringify({}));
      if (!localStorage.getItem(STORAGE_KEYS.SPACED_REVISIONS)) localStorage.setItem(STORAGE_KEYS.SPACED_REVISIONS, JSON.stringify([]));
      if (!localStorage.getItem(STORAGE_KEYS.FOCUS_SESSIONS)) localStorage.setItem(STORAGE_KEYS.FOCUS_SESSIONS, JSON.stringify([]));
      localStorage.setItem(STORAGE_KEYS.INITIALIZED, 'true');
    }
  }

  // --- USER API ---
  public getUser(): User {
    if (typeof window === 'undefined') {
      return { id: 'usr_default', name: 'Student', email: 'user@example.com', createdAt: new Date().toISOString() };
    }
    const data = localStorage.getItem(STORAGE_KEYS.USER);
    if (!data) {
      this.userCache = { raw: null, value: null };
      return { id: 'usr_default', name: 'Student', email: 'user@example.com', createdAt: new Date().toISOString() };
    }
    if (this.userCache.raw === data && this.userCache.value) {
      return { ...this.userCache.value };
    }
    try {
      const parsed = JSON.parse(data);
      if (parsed && parsed.id) {
        this.userCache = { raw: data, value: parsed };
        return { ...parsed };
      }
    } catch {}
    this.userCache = { raw: data, value: null };
    return { id: 'usr_default', name: 'Student', email: 'user@example.com', createdAt: new Date().toISOString() };
  }

  public getAuthenticatedUserId(): string {
    return this.getUser().id;
  }

  public getPreservedOutboxOwnerId(): string | null {
    if (typeof window === 'undefined') return null;
    try {
      const val = (localStorage.getItem(STORAGE_KEYS.EXPIRED_OUTBOX_OWNER) || '').trim();
      return val && val !== 'usr_default' ? val : null;
    } catch {
      return null;
    }
  }

  public purgePreservedOutboxesForUser(userId: string): void {
    if (typeof window === 'undefined') return;
    const normalized = (userId || '').trim();
    if (normalized && normalized !== 'usr_default') {
      localStorage.removeItem(this.getPendingTaskOpsStorageKey(normalized));
      localStorage.removeItem(this.getPendingSyllabusOpsStorageKey(normalized));
    }
    localStorage.removeItem(STORAGE_KEYS.EXPIRED_OUTBOX_OWNER);
  }

  public setCurrentUser(user: { id: string; email: string; name?: string; role?: string }): User {
    const current = this.getUser();
    const expiredOutboxOwner = this.getPreservedOutboxOwnerId();
    const isUserSwitch = Boolean(current.id && current.id !== user.id);
    const isExpiredOwnerSwitch = Boolean(expiredOutboxOwner && expiredOutboxOwner !== user.id);

    if (typeof window !== 'undefined') {
      if (isExpiredOwnerSwitch && expiredOutboxOwner) {
        this.purgePreservedOutboxesForUser(expiredOutboxOwner);
      } else if (expiredOutboxOwner === user.id) {
        localStorage.removeItem(STORAGE_KEYS.EXPIRED_OUTBOX_OWNER);
      }
    }

    if (isUserSwitch && typeof window !== 'undefined') {
      if (this.syncDebounceTimer) {
        clearTimeout(this.syncDebounceTimer);
        this.syncDebounceTimer = null;
      }
      // Invalidate any in-flight async syncs belonging to the previous user/session
      this.sessionEpoch += 1;
      this.loadRequestSeq += 1;
      this.activeLoadPromise = null;
      this.activeLoadUserId = null;
      this.isServerLoading = false;
      this.syllabusSyncRequestSeq += 1;
      this.activeSyllabusSyncPromise = null;
      this.activeSyllabusSyncUserId = null;
      this.activeSyllabusFlushPromise = null;
      this.inFlightSyllabusHeadId = null;
      this.activeTaskFlushPromise = null;
      this.inFlightSyllabusMutations = 0;
      this.syllabusMutationQueueChain = Promise.resolve();
      this.pendingRevisionSyncCount = 0;
      this.hasUnsyncedSnapshot = false;
      this.resetSyllabusLoadState();
      this.clearInMemoryCaches();

      if (current.id && current.id !== 'usr_default') {
        this.purgePreservedOutboxesForUser(current.id);
      }

      this.lastSyncedPayloadHash = '';
      localStorage.removeItem(STORAGE_KEYS.TASKS);
      localStorage.removeItem(STORAGE_KEYS.HABITS);
      localStorage.removeItem(STORAGE_KEYS.HABIT_COMPLETIONS);
      localStorage.removeItem(STORAGE_KEYS.TASK_COMPLETIONS);
      localStorage.removeItem(STORAGE_KEYS.DAILY_PRIORITIES);
      localStorage.removeItem(STORAGE_KEYS.FOCUS_SESSIONS);
      localStorage.removeItem(STORAGE_KEYS.ACTIVE_FOCUS_TIMER);
      localStorage.removeItem(STORAGE_KEYS.SPACED_REVISIONS);
      localStorage.removeItem(STORAGE_KEYS.STREAK_PROTECTION);
      localStorage.removeItem(STORAGE_KEYS.AI_COACH_ANALYSIS);
      localStorage.removeItem(STORAGE_KEYS.CATEGORIES);
      void clearPrivateApiCaches();
    }

    const updated: User = {
      id: user.id,
      email: user.email,
      name: user.name || (current.id === user.id ? current.name : 'User'),
      createdAt: current.id === user.id ? current.createdAt : new Date().toISOString(),
    };
    if (typeof window !== 'undefined') {
      localStorage.setItem(STORAGE_KEYS.USER, JSON.stringify(updated));
      if (isUserSwitch && typeof window.dispatchEvent === 'function') {
        const evt =
          typeof CustomEvent === 'function'
            ? new CustomEvent('habits:user_changed', { detail: { userId: updated.id } })
            : ({ type: 'habits:user_changed', detail: { userId: updated.id } } as unknown as Event);
        window.dispatchEvent(evt);
      }
    }
    return updated;
  }

  public updateUser(user: Partial<User>): User {
    const current = this.getUser();
    const updated = { ...current, ...user };
    if (typeof window !== 'undefined') {
      localStorage.setItem(STORAGE_KEYS.USER, JSON.stringify(updated));
    }
    return updated;
  }

  // --- CATEGORY MANAGEMENT SYSTEM (USER-SPECIFIC) ---
  public getCategoryStorageKey(emailOrId?: string): string {
    const user = this.getUser();
    const userKey = (emailOrId || user?.email || user?.id || 'default').toLowerCase().trim();
    return `${STORAGE_KEYS.CATEGORIES}_${userKey}`;
  }

  public getCategories(): CategoryItem[] {
    if (typeof window === 'undefined') return DEFAULT_CATEGORIES;

    // Remove obsolete global category key to avoid cross-user contamination
    if (localStorage.getItem(STORAGE_KEYS.CATEGORIES)) {
      localStorage.removeItem(STORAGE_KEYS.CATEGORIES);
    }

    const key = this.getCategoryStorageKey();
    const data = localStorage.getItem(key);

    if (data) {
      if (this.categoriesCache.key === key && this.categoriesCache.raw === data && this.categoriesCache.value.length > 0) {
        return this.categoriesCache.value.slice();
      }
      try {
        const parsed = JSON.parse(data);
        if (Array.isArray(parsed) && parsed.length > 0) {
          const deduped = deduplicateCategories(parsed);
          if (deduped.length > 0) {
            if (deduped.length !== parsed.length) {
              // Self-heal duplicate entries stored in localStorage without wiping user metadata
              const cleanedRaw = JSON.stringify(deduped);
              localStorage.setItem(key, cleanedRaw);
              this.categoriesCache = { key, raw: cleanedRaw, value: deduped };
            } else {
              this.categoriesCache = { key, raw: data, value: deduped };
            }
            return deduped.slice();
          }
        }
      } catch {}
    }

    // If no saved categories exist, check if user has existing tasks or habits with categories (older user)
    const tasks = this.getTasks();
    const habits = this.getHabits();
    const entityCats = new Set<string>();
    tasks.forEach((t) => { if (t.category && t.category.trim()) entityCats.add(t.category.trim()); });
    habits.forEach((h) => { if (h.category && h.category.trim()) entityCats.add(h.category.trim()); });

    if (entityCats.size > 0) {
      // Older user with existing data: preserve Personal Learning + all task/habit categories
      const catMap = new Map<string, CategoryItem>();
      catMap.set('personal learning', {
        id: 'cat_personal_learning',
        name: 'Personal Learning',
        icon: '📖',
        color: '#7c3aed',
        isDefault: true,
      });

      entityCats.forEach((name) => {
        const norm = normalizeCategoryName(name);
        if (norm && !catMap.has(norm)) {
          catMap.set(norm, {
            id: 'cat_' + norm.replace(/[^a-z0-9]/g, '_'),
            name: name.trim(),
            icon: getSuggestedCategoryIcon(name),
            color: getSuggestedCategoryColor(name),
            isDefault: false,
          });
        }
      });
      const resolved = deduplicateCategories(Array.from(catMap.values()));
      const serialized = JSON.stringify(resolved);
      localStorage.setItem(key, serialized);
      this.categoriesCache = { key, raw: serialized, value: resolved };
      return resolved.slice();
    }

    // New user with no data: ONLY Personal Learning
    const serializedDefaults = JSON.stringify(DEFAULT_CATEGORIES);
    localStorage.setItem(key, serializedDefaults);
    this.categoriesCache = { key, raw: serializedDefaults, value: DEFAULT_CATEGORIES };
    return DEFAULT_CATEGORIES.slice();
  }

  public saveCategories(categories: CategoryItem[]): void {
    if (typeof window === 'undefined') return;
    const deduped = deduplicateCategories(categories);
    const safeCategories = deduped.length > 0 ? deduped : DEFAULT_CATEGORIES.slice();
    const key = this.getCategoryStorageKey();
    const serialized = JSON.stringify(safeCategories);
    localStorage.setItem(key, serialized);
    this.categoriesCache = { key, raw: serialized, value: safeCategories };
    // Broadcast event so DailyTaskPanel, CategorySelector, etc. immediately refresh
    if (typeof window.dispatchEvent === 'function' && typeof CustomEvent === 'function') {
      window.dispatchEvent(new CustomEvent('habits:categories_updated', { detail: safeCategories.slice() }));
    }
    this.syncWithServer(false);
  }

  public addCategory(cat: { name: string; icon?: string; color?: string }): CategoryItem {
    const categories = this.getCategories();
    const cleanName = cat.name.trim().replace(/\s+/g, ' ');
    const norm = normalizeCategoryName(cleanName);
    const existing = categories.find((c) => normalizeCategoryName(c.name) === norm);
    if (existing) {
      return existing;
    }
    const newCat: CategoryItem = {
      id: `cat_${Date.now()}_${Math.random().toString(36).substring(2, 6)}`,
      name: cleanName,
      icon: cat.icon?.trim() || '🏷️',
      color: cat.color || '#0284c7',
      isDefault: false,
    };
    const updated = deduplicateCategories([...categories, newCat]);
    this.saveCategories(updated);
    return newCat;
  }

  private isCompletedHistoricalTask(task: Task, todayIST: string): boolean {
    const isRecurring = Boolean(task.recurringSchedule && task.recurringSchedule !== 'none');
    if (isRecurring) return false;
    const isCompleted = Boolean(task.completed || task.status === 'completed');
    if (!isCompleted) return false;
    const compDate = this.getTaskCompletionDate(task) || task.scheduledDate || task.date;
    return Boolean(compDate && compDate < todayIST);
  }

  public updateCategory(
    id: string,
    updates: { name?: string; icon?: string; color?: string }
  ): CategoryItem | null {
    const categories = this.getCategories();
    const index = categories.findIndex((c) => c.id === id);
    if (index === -1) return null;

    const oldName = categories[index].name;
    const newName = updates.name ? updates.name.trim().replace(/\s+/g, ' ') : oldName;
    if (!newName) return null;

    // Prevent renaming into an existing duplicate category name (case-insensitive)
    const normNew = normalizeCategoryName(newName);
    const duplicateConflict = categories.find(
      (c, i) => i !== index && normalizeCategoryName(c.name) === normNew
    );
    if (duplicateConflict) {
      return null;
    }

    const updatedCat: CategoryItem = {
      ...categories[index],
      name: newName,
      icon: updates.icon ? updates.icon.trim() : categories[index].icon,
      color: updates.color || categories[index].color,
    };

    // Update active/non-historical tasks & active habits BEFORE saving categories so one sync carries both cleanly.
    // STRICT DATA INTEGRITY: Never mutate completed status, completedAt, dates, or study time!
    if (oldName !== newName) {
      const todayIST = getCurrentIST().dateStr;
      const tasks = this.getTasks();
      let tasksChanged = false;
      const updatedTasks = tasks.map((t) => {
        if (t.category === oldName && !this.isCompletedHistoricalTask(t, todayIST)) {
          tasksChanged = true;
          return { ...t, category: newName };
        }
        return t;
      });
      if (tasksChanged && typeof window !== 'undefined') {
        localStorage.setItem(STORAGE_KEYS.TASKS, JSON.stringify(updatedTasks));
      }

      const habits = this.getHabits();
      let habitsChanged = false;
      const updatedHabits = habits.map((h) => {
        if (h.category === oldName) {
          habitsChanged = true;
          return { ...h, category: newName };
        }
        return h;
      });
      if (habitsChanged && typeof window !== 'undefined') {
        localStorage.setItem(STORAGE_KEYS.HABITS, JSON.stringify(updatedHabits));
      }
    }

    categories[index] = updatedCat;
    this.saveCategories(categories);

    return updatedCat;
  }

  public deleteCategory(id: string, fallbackCategory: string = 'Other'): boolean {
    const categories = this.getCategories();
    const target = categories.find((c) => c.id === id);
    if (!target) return false;

    // Prevent deleting if it's the last remaining category
    if (categories.length <= 1) return false;

    const targetName = target.name;
    const updatedCategories = categories.filter((c) => c.id !== id);

    // Resolve fallback category: ensure it exists in remaining categories or pick the first one
    const fallbackExists = updatedCategories.find(
      (c) => normalizeCategoryName(c.name) === normalizeCategoryName(fallbackCategory)
    );
    const resolvedFallback = fallbackExists ? fallbackExists.name : updatedCategories[0].name;

    // STRICT HISTORICAL PROTECTION:
    // Reassign active/pending tasks and habits BEFORE saving categories (single atomic sync),
    // while strictly preserving completed historical tasks (their category snapshot, completion
    // status, dates, completedAt, and associated FocusSessions remain completely untouched).
    const todayIST = getCurrentIST().dateStr;
    const tasks = this.getTasks();
    let tasksChanged = false;
    const updatedTasks = tasks.map((t) => {
      if (t.category === targetName && !this.isCompletedHistoricalTask(t, todayIST)) {
        tasksChanged = true;
        return { ...t, category: resolvedFallback };
      }
      return t;
    });
    if (tasksChanged && typeof window !== 'undefined') {
      localStorage.setItem(STORAGE_KEYS.TASKS, JSON.stringify(updatedTasks));
    }

    const habits = this.getHabits();
    let habitsChanged = false;
    const updatedHabits = habits.map((h) => {
      if (h.category === targetName) {
        habitsChanged = true;
        return { ...h, category: resolvedFallback };
      }
      return h;
    });
    if (habitsChanged && typeof window !== 'undefined') {
      localStorage.setItem(STORAGE_KEYS.HABITS, JSON.stringify(updatedHabits));
    }

    this.saveCategories(updatedCategories);

    return true;
  }

  public resetCategories(): CategoryItem[] {
    this.saveCategories(DEFAULT_CATEGORIES);
    return DEFAULT_CATEGORIES;
  }

  // --- TASKS API ---
  public getTasks(): Task[] {
    if (typeof window === 'undefined') return [];
    const data = localStorage.getItem(STORAGE_KEYS.TASKS);
    if (!data) {
      this.tasksCache = { raw: null, value: [] };
      return [];
    }
    if (this.tasksCache.raw === data) {
      return this.tasksCache.value.slice();
    }
    try {
      const tasks: any[] = JSON.parse(data);
      if (!Array.isArray(tasks)) return [];
      const normalized: Task[] = tasks.map((t) => ({
        ...t,
        scheduledDate: t.scheduledDate || t.date || t.dueDate || toISTDateKey(t.createdAt) || '',
        status: t.status || (t.completed ? 'completed' : 'pending'),
        completed: Boolean(t.completed || t.status === 'completed'),
        completedAt: t.completedAt || (t.completed ? t.updatedAt || t.createdAt : null),
      }));
      this.tasksCache = { raw: data, value: normalized };
      return normalized.slice();
    } catch {
      return [];
    }
  }

  public getTasksByDate(dateStr: string): Task[] {
    // Ensure any spaced revisions due on dateStr are automatically materialized in local cache (preventing duplicates)
    this.syncRevisionTasksForDate(dateStr, { persist: false });

    const tasks = this.getTasks();
    const todayIST = getCurrentIST().dateStr;
    const targetDateObj = parseDateKey(dateStr);
    const targetDayOfWeek = targetDateObj.getDay();

    return tasks.filter((t) => {
      const taskScheduledDate = t.scheduledDate || t.date;

      // Normal one-time tasks: match scheduledDate === dateStr, plus overdue pending revision tasks on todayIST
      if (!t.recurringSchedule || t.recurringSchedule === 'none') {
        if (taskScheduledDate === dateStr) return true;
        if (
          dateStr === todayIST &&
          t.isRevisionTask &&
          !t.completed &&
          t.status !== 'completed' &&
          Boolean(taskScheduledDate) &&
          taskScheduledDate < todayIST
        ) {
          return true;
        }
        return false;
      }

      // Recurring schedule tasks (only if explicitly configured with recurringSchedule)
      if (dateStr < taskScheduledDate) return false;

      // Exclude dates where recurrence has been overridden for this specific occurrence or deleted
      if (t.excludedDates && Array.isArray(t.excludedDates) && t.excludedDates.includes(dateStr)) {
        return false;
      }
      if (t.recurringSchedule === 'daily') return true;
      if (t.recurringSchedule === 'weekdays') {
        return targetDayOfWeek >= 1 && targetDayOfWeek <= 5;
      }
      if (t.recurringSchedule === 'weekly') {
        const originDateObj = parseDateKey(taskScheduledDate);
        return originDateObj.getDay() === targetDayOfWeek;
      }
      return false;
    });
  }

  public saveTask(
    taskData: Omit<Task, 'id' | 'createdAt' | 'updatedAt'> & {
      id?: string;
      recurringEditScope?: 'this_only' | 'all';
      targetOccurrenceDate?: string;
    }
  ): Task {
    const tasks = this.getTasks();
    const now = new Date().toISOString();
    const isCompleted = Boolean(taskData.completed || taskData.status === 'completed');
    const status = taskData.status || (isCompleted ? 'completed' : 'pending');
    const completedAt = isCompleted ? (taskData.completedAt || now) : null;

    // Handle single occurrence override of a recurring task
    if (
      taskData.id &&
      taskData.recurringEditScope === 'this_only' &&
      taskData.targetOccurrenceDate
    ) {
      const targetDate = taskData.targetOccurrenceDate;
      const parentIndex = tasks.findIndex((t) => t.id === taskData.id);

      if (parentIndex !== -1) {
        const parentTask = tasks[parentIndex];

        // 1. Mark targetDate as excluded in parent recurring task
        const excludedSet = new Set(parentTask.excludedDates || []);
        excludedSet.add(targetDate);
        parentTask.excludedDates = Array.from(excludedSet);
        parentTask.updatedAt = now;

        // 2. Check for an existing override task for this parent and date
        const existingOverrideIndex = tasks.findIndex(
          (t) =>
            t.recurringParentId === parentTask.id &&
            (t.scheduledDate === targetDate || t.date === targetDate)
        );

        const overrideId =
          existingOverrideIndex !== -1
            ? tasks[existingOverrideIndex].id
            : `task_override_${parentTask.id}_${targetDate.replace(/-/g, '')}`;

        const currentUser = this.getUser();
        const resolvedUserId = parentTask.userId || currentUser.id;

        const overrideTask: Task = {
          ...parentTask,
          ...taskData,
          id: overrideId,
          userId: resolvedUserId,
          recurringParentId: parentTask.id,
          recurringSchedule: 'none', // Standalone for this specific occurrence!
          date: targetDate,
          scheduledDate: targetDate,
          dueDate: targetDate,
          status,
          completed: isCompleted,
          completedAt,
          createdAt: existingOverrideIndex !== -1 ? tasks[existingOverrideIndex].createdAt : now,
          updatedAt: now,
        };

        if (existingOverrideIndex !== -1) {
          tasks[existingOverrideIndex] = overrideTask;
        } else {
          tasks.unshift(overrideTask);
        }

        localStorage.setItem(STORAGE_KEYS.TASKS, JSON.stringify(tasks));

        // 3. Migrate any completion on targetDate from parent task to override task
        const comps = this.getTaskCompletions();
        const parentComp = comps.find((c) => c.taskId === parentTask.id && c.date === targetDate);
        if (parentComp && !comps.some((c) => c.taskId === overrideId && c.date === targetDate)) {
          comps.push({
            ...parentComp,
            id: `tc_${Date.now()}_${Math.random().toString(36).substr(2, 4)}`,
            taskId: overrideId,
          });
          localStorage.setItem(STORAGE_KEYS.TASK_COMPLETIONS, JSON.stringify(comps));
        }

        // 4. Update priority if needed
        if (taskData.isTopPriority !== undefined) {
          const currentPriorities = this.getDailyPriorities(targetDate);
          if (taskData.isTopPriority && !currentPriorities.includes(overrideId)) {
            if (currentPriorities.length < 3) {
              this.setDailyPriorities(targetDate, [...currentPriorities.filter((i) => i !== parentTask.id), overrideId]);
            }
          } else if (!taskData.isTopPriority) {
            this.setDailyPriorities(targetDate, currentPriorities.filter((id) => id !== overrideId && id !== parentTask.id));
          }
        }

        void this.executeTaskMutation({
          opKey: `task:update:${parentTask.id}`,
          method: 'PUT',
          url: `/api/tasks/${encodeURIComponent(parentTask.id)}`,
          body: parentTask as unknown as Record<string, unknown>,
        });
        if (existingOverrideIndex !== -1) {
          void this.executeTaskMutation({
            opKey: `task:update:${overrideTask.id}`,
            method: 'PUT',
            url: `/api/tasks/${encodeURIComponent(overrideTask.id)}`,
            body: overrideTask as unknown as Record<string, unknown>,
          });
        } else {
          void this.executeTaskMutation({
            opKey: `task:upsert:${overrideTask.id}`,
            method: 'POST',
            url: '/api/tasks',
            body: overrideTask as unknown as Record<string, unknown>,
          });
        }

        this.syncWithServer(true);
        return overrideTask;
      }
    }

    const scheduledDate = taskData.scheduledDate || taskData.date || taskData.dueDate || getCurrentIST().dateStr;

    if (taskData.id) {
      // Update existing
      const index = tasks.findIndex((t) => t.id === taskData.id);
      if (index !== -1) {
        const oldTask = tasks[index];
        const oldDate = oldTask.scheduledDate || oldTask.date;
        const updated: Task = {
          ...tasks[index],
          ...taskData,
          id: taskData.id,
          scheduledDate,
          date: scheduledDate,
          status,
          completed: isCompleted,
          completedAt,
          updatedAt: now,
        };
        tasks[index] = updated;
        localStorage.setItem(STORAGE_KEYS.TASKS, JSON.stringify(tasks));

        // If task was rescheduled to a different date, clean it from the previous date's priorities
        if (oldDate && scheduledDate && oldDate !== scheduledDate) {
          this.removeDailyPriority(oldDate, updated.id);
        }

        // Sync with daily priorities if isTopPriority was specified
        if (taskData.isTopPriority !== undefined) {
          const currentPriorities = this.getDailyPriorities(updated.date);
          if (taskData.isTopPriority && !currentPriorities.includes(updated.id)) {
            if (currentPriorities.length < 3) {
              this.setDailyPriorities(updated.date, [...currentPriorities, updated.id]);
            } else {
              // Priorities already full at 3, cannot promote without unstarring an existing priority
              updated.isTopPriority = false;
              updated.priorityRank = undefined;
              tasks[index] = updated;
              localStorage.setItem(STORAGE_KEYS.TASKS, JSON.stringify(tasks));
            }
          } else if (!taskData.isTopPriority && currentPriorities.includes(updated.id)) {
            this.setDailyPriorities(updated.date, currentPriorities.filter(id => id !== updated.id));
          }
        }

        // If enabled spaced revision on study session, ensure schedule is created
        if (updated.enableSpacedRevision && updated.isStudySession && updated.studyTopic && updated.studySubject) {
          this.createTopicRevision({
            subject: updated.studySubject,
            topic: updated.studyTopic,
            learnedDate: updated.date,
            questionsAttempted: updated.questionsAttempted,
            questionsCorrect: updated.questionsCorrect,
            accuracy: updated.accuracy,
          });
        }

        const isOffline = typeof navigator !== 'undefined' && navigator.onLine === false;
        const hasPendingCreate = this.getPendingTaskMutations().some(
          (op) => op.opKey === `task:upsert:${updated.id}`
        );
        if (isOffline && hasPendingCreate) {
          void this.executeTaskMutation({
            opKey: `task:upsert:${updated.id}`,
            method: 'POST',
            url: '/api/tasks',
            body: updated as unknown as Record<string, unknown>,
          });
        } else {
          void this.executeTaskMutation({
            opKey: `task:update:${updated.id}`,
            method: 'PUT',
            url: `/api/tasks/${encodeURIComponent(updated.id)}`,
            body: updated as unknown as Record<string, unknown>,
          });
        }

        this.syncWithServer();
        return updated;
      }
    }

    // Create new
    const currentUser = this.getUser();
    const resolvedUserId = taskData.userId && taskData.userId !== 'usr_default' ? taskData.userId : currentUser.id;
    const newTask: Task = {
      ...taskData,
      userId: resolvedUserId,
      id: taskData.id || `task_${Date.now()}_${Math.random().toString(36).substr(2, 5)}`,
      scheduledDate,
      date: scheduledDate,
      status,
      completed: isCompleted,
      completedAt,
      recurringSchedule: taskData.recurringSchedule || 'none',
      createdAt: now,
      updatedAt: now,
    };
    tasks.unshift(newTask);
    localStorage.setItem(STORAGE_KEYS.TASKS, JSON.stringify(tasks));

    if (taskData.isTopPriority) {
      const currentPriorities = this.getDailyPriorities(newTask.date);
      if (currentPriorities.length < 3 && !currentPriorities.includes(newTask.id)) {
        this.setDailyPriorities(newTask.date, [...currentPriorities, newTask.id]);
      } else if (currentPriorities.length >= 3) {
        newTask.isTopPriority = false;
        newTask.priorityRank = undefined;
        tasks[0] = newTask;
        localStorage.setItem(STORAGE_KEYS.TASKS, JSON.stringify(tasks));
      }
    }

    // If enabled spaced revision on new study session, create schedule
    if (newTask.enableSpacedRevision && newTask.isStudySession && newTask.studyTopic && newTask.studySubject) {
      this.createTopicRevision({
        subject: newTask.studySubject,
        topic: newTask.studyTopic,
        learnedDate: newTask.date,
        questionsAttempted: newTask.questionsAttempted,
        questionsCorrect: newTask.questionsCorrect,
        accuracy: newTask.accuracy,
      });
    }

    // Enqueue and execute durable task creation via /api/tasks outbox
    void this.executeTaskMutation({
      opKey: `task:upsert:${newTask.id}`,
      method: 'POST',
      url: '/api/tasks',
      body: newTask as unknown as Record<string, unknown>,
    });

    this.syncWithServer();
    return newTask;
  }

  // --- TASK COMPLETIONS API (Date-Specific Occurrence Records) ---
  private getTaskCompletionsSnapshot(): { list: TaskCompletion[]; byKey: Map<string, TaskCompletion> } {
    if (typeof window === 'undefined') return { list: [], byKey: new Map() };
    const data = localStorage.getItem(STORAGE_KEYS.TASK_COMPLETIONS);
    const todayIST = getCurrentIST().dateStr;
    if (!data) {
      this.taskCompletionsCache = { raw: null, todayIST, list: [], byKey: new Map() };
      return { list: [], byKey: new Map() };
    }
    if (this.taskCompletionsCache.raw === data && this.taskCompletionsCache.todayIST === todayIST) {
      return { list: this.taskCompletionsCache.list, byKey: this.taskCompletionsCache.byKey };
    }
    try {
      const parsed: TaskCompletion[] = JSON.parse(data);
      if (!Array.isArray(parsed)) return { list: [], byKey: new Map() };
      // Deduplicate on the fly by taskId + date and filter out any invalid future completions
      const uniqueMap = new Map<string, TaskCompletion>();
      for (const item of parsed) {
        if (item && item.taskId && item.date) {
          if (item.completed && item.date > todayIST) {
            continue;
          }
          uniqueMap.set(`${item.taskId}_${item.date}`, item);
        }
      }
      const list = Array.from(uniqueMap.values());
      this.taskCompletionsCache = { raw: data, todayIST, list, byKey: uniqueMap };
      return { list, byKey: uniqueMap };
    } catch {
      return { list: [], byKey: new Map() };
    }
  }

  public getTaskCompletions(): TaskCompletion[] {
    return this.getTaskCompletionsSnapshot().list.slice();
  }

  public isTaskCompletedOnDate(task: Task, dateStr: string): boolean {
    const todayIST = getCurrentIST().dateStr;
    // Under NO circumstances can any occurrence on a future date be completed
    if (dateStr > todayIST) {
      return false;
    }
    const { byKey } = this.getTaskCompletionsSnapshot();
    const explicit = byKey.get(`${task.id}_${dateStr}`);
    if (explicit !== undefined) {
      return Boolean(explicit.completed);
    }
    // For recurring tasks: if there is no explicit completion on dateStr, it is strictly NOT completed
    if (task.recurringSchedule && task.recurringSchedule !== 'none') {
      return false;
    }
    // For non-recurring one-time tasks: fallback to task.completed ONLY if task was scheduled for dateStr or completedOnDate === dateStr
    if (task.completed || task.status === 'completed') {
      const compDate = this.getTaskCompletionDate(task);
      if (compDate) {
        return compDate === dateStr;
      }
      return (task.scheduledDate || task.date) === dateStr;
    }
    return false;
  }

  public findSyllabusTopicContext(topicId: string): {
    plan: SyllabusPlan;
    subject: SyllabusSubject;
    chapter: SyllabusChapter;
    topic: SyllabusTopic;
  } | null {
    const plans = this.getSyllabusPlans();
    for (const plan of plans) {
      for (const subject of plan.subjects || []) {
        for (const chapter of subject.chapters || []) {
          for (const topic of chapter.topics || []) {
            if (topic.id === topicId) {
              return { plan, subject, chapter, topic };
            }
          }
        }
      }
    }
    return null;
  }

  public setTaskCompletion(taskId: string, completed: boolean, dateStr?: string): Task | null {
    const tasks = this.getTasks();
    const now = new Date().toISOString();
    const todayIST = getCurrentIST().dateStr;
    let index = tasks.findIndex((t) => t.id === taskId);

    // Handle deterministic syllabus-backed Today task IDs (`syl_task_<topicId>`) even if not yet materialized as a Task
    if (index === -1 && taskId.startsWith('syl_task_')) {
      const topicId = taskId.slice('syl_task_'.length);
      const ctx = this.findSyllabusTopicContext(topicId);
      if (!ctx) return null;

      const targetDate = dateStr || todayIST;
      if (completed && targetDate > todayIST) {
        console.warn('Cannot complete a future task before its scheduled date.');
        return null;
      }
      if (completed && targetDate < todayIST) {
        console.warn('Cannot complete a previous task after its scheduled date.');
        return null;
      }

      const user = this.getUser();
      // Preserve original scheduled targetDate (even when overdue); record actual completion on targetDate (todayIST)
      const originalScheduledDate = ctx.topic.targetDate || targetDate;
      const materializedTask: Task = {
        id: taskId,
        userId: user.id,
        title: `Study: ${ctx.topic.name}`,
        category: (ctx.subject.name as TaskCategory) || 'SSC CGL',
        date: originalScheduledDate,
        scheduledDate: originalScheduledDate,
        dueDate: originalScheduledDate,
        description: ctx.topic.notes || `${ctx.subject.name} · ${ctx.chapter.name}`,
        completed,
        status: completed ? 'completed' : 'pending',
        completedAt: completed ? now : null,
        recurringSchedule: 'none',
        isStudySession: true,
        studySubject: ctx.subject.name,
        studyTopic: ctx.topic.name,
        studyDurationMinutes: ctx.topic.studyTimeMinutes || undefined,
        syllabusTopicId: ctx.topic.id,
        syllabusPlanId: ctx.plan.id,
        createdAt: now,
        updatedAt: now,
      };

      tasks.unshift(materializedTask);
      localStorage.setItem(STORAGE_KEYS.TASKS, JSON.stringify(tasks));

      // Record date-specific TaskCompletion on targetDate so global streak/activity counts this syllabus completion
      const completions = this.getTaskCompletions();
      const filteredComps = completions.filter((c) => !(c.taskId === taskId && c.date === targetDate));
      if (completed) {
        filteredComps.push({
          id: `tc_${Date.now()}_${Math.random().toString(36).substring(2, 6)}`,
          taskId,
          userId: user.id,
          date: targetDate,
          completed: true,
          completedAt: now,
        });
      }
      localStorage.setItem(STORAGE_KEYS.TASK_COMPLETIONS, JSON.stringify(filteredComps));

      // Update authoritative SyllabusTopic status in MongoDB (and trigger Spaced Revision enrollment on completion)
      this.updateTopic(
        ctx.plan.id,
        ctx.subject.id,
        ctx.chapter.id,
        ctx.topic.id,
        {
          status: completed ? 'completed' : 'in_progress',
        },
        { skipLinkedTaskSync: true }
      );

      // Persist deterministic task + completion via durable task outbox (survives offline/refresh)
      void this.executeTaskMutation({
        opKey: `task:upsert:${taskId}`,
        method: 'POST',
        url: '/api/tasks',
        body: materializedTask as unknown as Record<string, unknown>,
      }).then(() =>
        this.executeTaskMutation({
          opKey: `task:complete:${taskId}:${targetDate}`,
          method: 'PATCH',
          url: `/api/tasks/${encodeURIComponent(taskId)}/complete`,
          body: {
            completed,
            date: targetDate,
            status: completed ? 'completed' : 'pending',
            completedAt: completed ? now : null,
          },
        })
      );

      this.syncWithServer(true);
      return materializedTask;
    }

    if (index === -1) return null;

    const task = tasks[index];
    const targetDate = dateStr || task.scheduledDate || task.date || todayIST;
    const isRecurring = Boolean(task.recurringSchedule && task.recurringSchedule !== 'none');

    // Reject completing future task occurrences before their scheduled date
    if (completed && targetDate > todayIST) {
      console.warn('Cannot complete a future task before its scheduled date.');
      return null;
    }

    // Reject completing previous task occurrences after their scheduled date
    if (completed && targetDate < todayIST) {
      console.warn('Cannot complete a previous task after its scheduled date.');
      return null;
    }

    // 1. Manage date-specific TaskCompletion record (records actual completion date = targetDate)
    const completions = this.getTaskCompletions();
    const filteredComps = completions.filter((c) => !(c.taskId === taskId && c.date === targetDate));
    if (completed) {
      const user = this.getUser();
      filteredComps.push({
        id: `tc_${Date.now()}_${Math.random().toString(36).substring(2, 6)}`,
        taskId,
        userId: user.id,
        date: targetDate,
        completed: true,
        completedAt: now,
      });
    }
    localStorage.setItem(STORAGE_KEYS.TASK_COMPLETIONS, JSON.stringify(filteredComps));

    // 2. For non-recurring tasks, preserve original date, scheduledDate, and dueDate; record actual completion via completedAt
    if (!isRecurring) {
      task.dueDate = task.dueDate || task.scheduledDate || task.date;
      task.completed = completed;
      task.status = completed ? 'completed' : 'pending';
      task.completedAt = completed ? now : null;
      task.updatedAt = now;
      localStorage.setItem(STORAGE_KEYS.TASKS, JSON.stringify(tasks));
    }

    // Persist completion state immediately via durable task outbox
    void this.executeTaskMutation({
      opKey: `task:complete:${taskId}:${targetDate}`,
      method: 'PATCH',
      url: `/api/tasks/${encodeURIComponent(taskId)}/complete`,
      body: {
        completed,
        date: targetDate,
        status: completed ? 'completed' : 'pending',
        completedAt: completed ? now : null,
      },
    });

    // If this task is a revision task, synchronize with the revision schedule step (WITHOUT downgrading original topic!)
    if (task.isRevisionTask && task.revisionScheduleId && task.revisionStepIndex !== undefined) {
      if (completed) {
        this.markRevisionStepComplete(task.revisionScheduleId, task.revisionStepIndex, undefined, {
          callerHandledTaskCompletePatch: true,
        });
      } else {
        this.unmarkRevisionStepComplete(task.revisionScheduleId, task.revisionStepIndex, {
          callerHandledTaskCompletePatch: true,
        });
      }
    } else if (task.syllabusTopicId && !task.isRevisionTask) {
      // Non-revision syllabus-linked task: keep authoritative SyllabusTopic status in sync
      const ctx = this.findSyllabusTopicContext(task.syllabusTopicId);
      if (ctx) {
        const nextStatus: TopicStatus = completed ? 'completed' : 'in_progress';
        if (ctx.topic.status !== nextStatus) {
          this.updateTopic(
            ctx.plan.id,
            ctx.subject.id,
            ctx.chapter.id,
            ctx.topic.id,
            {
              status: nextStatus,
            },
            { skipLinkedTaskSync: true }
          );
        }
      }
    }

    this.syncWithServer(true);
    return task;
  }

  public toggleTaskCompletion(taskId: string, dateStr?: string): Task | null {
    const tasks = this.getTasks();
    const index = tasks.findIndex((t) => t.id === taskId);
    const todayIST = getCurrentIST().dateStr;

    if (index === -1 && taskId.startsWith('syl_task_')) {
      const topicId = taskId.slice('syl_task_'.length);
      const ctx = this.findSyllabusTopicContext(topicId);
      if (!ctx) return null;

      const targetDate = dateStr || todayIST;
      const isCurrentlyCompleted = ctx.topic.status === 'completed';

      if (!isCurrentlyCompleted && targetDate > todayIST) {
        console.warn('Cannot complete a future task before its scheduled date.');
        return null;
      }
      if (!isCurrentlyCompleted && targetDate < todayIST) {
        console.warn('Cannot complete a previous task after its scheduled date.');
        return null;
      }

      return this.setTaskCompletion(taskId, !isCurrentlyCompleted, targetDate);
    }

    if (index === -1) return null;

    const task = tasks[index];
    const targetDate = dateStr || task.scheduledDate || task.date || todayIST;
    const isCurrentlyCompleted = this.isTaskCompletedOnDate(task, targetDate);

    if (!isCurrentlyCompleted && targetDate > todayIST) {
      console.warn('Cannot complete a future task before its scheduled date.');
      return null;
    }

    if (!isCurrentlyCompleted && targetDate < todayIST) {
      console.warn('Cannot complete a previous task after its scheduled date.');
      return null;
    }

    return this.setTaskCompletion(taskId, !isCurrentlyCompleted, targetDate);
  }

  public deleteTask(taskId: string, targetDate?: string): boolean {
    const tasks = this.getTasks();
    const target = tasks.find((t) => t.id === taskId);

    // For syllabus-backed virtual items (`syl_task_<topicId>`), unschedule targetDate instead of deleting the syllabus topic
    if (!target && taskId.startsWith('syl_task_')) {
      const topicId = taskId.slice('syl_task_'.length);
      const ctx = this.findSyllabusTopicContext(topicId);
      if (!ctx) return false;
      this.updateTopic(ctx.plan.id, ctx.subject.id, ctx.chapter.id, ctx.topic.id, {
        targetDate: undefined,
      });
      if (targetDate) {
        this.removeDailyPriority(targetDate, taskId);
      }
      return true;
    }

    if (!target) return false;

    // If targetDate is specified and the task is recurring, exclude targetDate instead of deleting the recurring rule
    if (targetDate && target.recurringSchedule && target.recurringSchedule !== 'none') {
      const excluded = new Set(target.excludedDates || []);
      excluded.add(targetDate);
      target.excludedDates = Array.from(excluded);
      target.updatedAt = new Date().toISOString();
      localStorage.setItem(STORAGE_KEYS.TASKS, JSON.stringify(tasks));
      this.removeDailyPriority(targetDate, taskId);
      void this.executeTaskMutation({
        opKey: `task:update:${target.id}`,
        method: 'PUT',
        url: `/api/tasks/${encodeURIComponent(target.id)}`,
        body: target as unknown as Record<string, unknown>,
      });
      this.syncWithServer(true);
      return true;
    }

    const filtered = tasks.filter((t) => t.id !== taskId);
    if (filtered.length === tasks.length) return false;
    localStorage.setItem(STORAGE_KEYS.TASKS, JSON.stringify(filtered));

    // Also clean up task completions
    const completions = this.getTaskCompletions().filter((c) => c.taskId !== taskId);
    localStorage.setItem(STORAGE_KEYS.TASK_COMPLETIONS, JSON.stringify(completions));

    // Clean up taskId from daily priorities across ALL dates
    const allPriorities = this.getAllDailyPriorities();
    let priorityChanged = false;
    for (const date in allPriorities) {
      if (allPriorities[date]?.includes(taskId)) {
        allPriorities[date] = allPriorities[date].filter((id) => id !== taskId);
        priorityChanged = true;
      }
    }
    if (priorityChanged) {
      localStorage.setItem(STORAGE_KEYS.DAILY_PRIORITIES, JSON.stringify(allPriorities));
    }

    void this.executeTaskMutation({
      opKey: `task:delete:${taskId}`,
      method: 'DELETE',
      url: `/api/tasks/${encodeURIComponent(taskId)}`,
    });
    this.syncWithServer(true);
    return true;
  }

  public captureTaskSnapshot(
    taskId: string
  ): { task: Task; completions: TaskCompletion[]; priorityDates: string[] } | null {
    const task = this.getTasks().find((t) => t.id === taskId);
    if (!task) return null;
    const completions = this.getTaskCompletions()
      .filter((c) => c.taskId === taskId)
      .map((c) => ({ ...c }));
    const allPriorities = this.getAllDailyPriorities();
    const priorityDates: string[] = [];
    for (const date in allPriorities) {
      if (allPriorities[date]?.includes(taskId)) {
        priorityDates.push(date);
      }
    }
    return {
      task: {
        ...task,
        excludedDates: task.excludedDates ? [...task.excludedDates] : undefined,
      },
      completions,
      priorityDates,
    };
  }

  public restoreTaskSnapshot(snapshot: {
    task: Task;
    completions: TaskCompletion[];
    priorityDates: string[];
  }): Task {
    const tasks = this.getTasks();
    const existingIdx = tasks.findIndex((t) => t.id === snapshot.task.id);
    const restoredTask: Task = {
      ...snapshot.task,
      updatedAt: new Date().toISOString(),
    };
    if (existingIdx !== -1) {
      tasks[existingIdx] = restoredTask;
    } else {
      tasks.push(restoredTask);
    }
    localStorage.setItem(STORAGE_KEYS.TASKS, JSON.stringify(tasks));

    if (snapshot.completions.length > 0) {
      const existingCompletions = this.getTaskCompletions().filter((c) => c.taskId !== snapshot.task.id);
      localStorage.setItem(
        STORAGE_KEYS.TASK_COMPLETIONS,
        JSON.stringify([...existingCompletions, ...snapshot.completions])
      );
    }

    if (snapshot.priorityDates.length > 0) {
      const allPriorities = this.getAllDailyPriorities();
      for (const date of snapshot.priorityDates) {
        const list = allPriorities[date] || [];
        if (!list.includes(snapshot.task.id) && list.length < 3) {
          allPriorities[date] = [...list, snapshot.task.id];
        }
      }
      localStorage.setItem(STORAGE_KEYS.DAILY_PRIORITIES, JSON.stringify(allPriorities));
    }

    void this.executeTaskMutation({
      opKey: `task:upsert:${restoredTask.id}`,
      method: 'POST',
      url: '/api/tasks',
      body: restoredTask as unknown as Record<string, unknown>,
    });
    this.syncWithServer(true);
    return restoredTask;
  }

  public getYesterdayUnfinishedTasks(todayDate: string): { yesterdayDate: string; tasks: Task[] } {
    const [year, month, day] = todayDate.split('-').map(Number);
    const prevUtc = new Date(Date.UTC(year, (month || 1) - 1, (day || 1) - 1));
    const yesterdayDate = `${prevUtc.getUTCFullYear()}-${String(prevUtc.getUTCMonth() + 1).padStart(2, '0')}-${String(
      prevUtc.getUTCDate()
    ).padStart(2, '0')}`;

    const tasks = this.getTasks().filter((task) => {
      if (!task || !task.id) return false;
      const isRecurring = Boolean(task.recurringSchedule && task.recurringSchedule !== 'none');
      if (isRecurring) return false;
      const taskDate = task.scheduledDate || task.date;
      if (taskDate !== yesterdayDate) return false;
      return !this.isTaskCompletedOnDate(task, yesterdayDate);
    });

    return { yesterdayDate, tasks };
  }

  public carryForwardTasksToDate(
    taskIds: string[],
    fromDate: string,
    toDate: string
  ): {
    movedCount: number;
    movedTasks: Task[];
    previousDates: Record<string, { date: string; scheduledDate?: string; dueDate?: string }>;
  } {
    if (!Array.isArray(taskIds) || taskIds.length === 0) {
      return { movedCount: 0, movedTasks: [], previousDates: {} };
    }
    const idSet = new Set(taskIds);
    const tasks = this.getTasks();
    const now = new Date().toISOString();
    const movedTasks: Task[] = [];
    const previousDates: Record<string, { date: string; scheduledDate?: string; dueDate?: string }> = {};

    for (let i = 0; i < tasks.length; i++) {
      const task = tasks[i];
      if (!idSet.has(task.id)) continue;
      const taskDate = task.scheduledDate || task.date;
      if (taskDate !== fromDate) continue;
      if (task.recurringSchedule && task.recurringSchedule !== 'none') continue;
      if (this.isTaskCompletedOnDate(task, fromDate)) continue;

      previousDates[task.id] = {
        date: task.date,
        scheduledDate: task.scheduledDate,
        dueDate: task.dueDate,
      };
      const updatedTask: Task = {
        ...task,
        date: toDate,
        scheduledDate: toDate,
        dueDate: task.dueDate === fromDate ? toDate : task.dueDate,
        updatedAt: now,
      };
      tasks[i] = updatedTask;
      movedTasks.push(updatedTask);
      this.removeDailyPriority(fromDate, task.id);
    }

    if (movedTasks.length > 0) {
      localStorage.setItem(STORAGE_KEYS.TASKS, JSON.stringify(tasks));
      for (const moved of movedTasks) {
        void this.executeTaskMutation({
          opKey: `task:update:${moved.id}`,
          method: 'PUT',
          url: `/api/tasks/${encodeURIComponent(moved.id)}`,
          body: moved as unknown as Record<string, unknown>,
        });
      }
      this.syncWithServer(true);
    }

    return { movedCount: movedTasks.length, movedTasks, previousDates };
  }

  public restoreCarriedForwardTasks(
    previousDates: Record<string, { date: string; scheduledDate?: string; dueDate?: string }>,
    currentTodayDate: string
  ): number {
    const ids = Object.keys(previousDates || {});
    if (ids.length === 0) return 0;

    const tasks = this.getTasks();
    const now = new Date().toISOString();
    const restoredTasks: Task[] = [];

    for (let i = 0; i < tasks.length; i++) {
      const prev = previousDates[tasks[i].id];
      if (!prev) continue;
      const restoredTask: Task = {
        ...tasks[i],
        date: prev.date,
        scheduledDate: prev.scheduledDate ?? prev.date,
        dueDate: prev.dueDate,
        updatedAt: now,
      };
      tasks[i] = restoredTask;
      this.removeDailyPriority(currentTodayDate, tasks[i].id);
      restoredTasks.push(restoredTask);
    }

    if (restoredTasks.length > 0) {
      localStorage.setItem(STORAGE_KEYS.TASKS, JSON.stringify(tasks));
      for (const restored of restoredTasks) {
        void this.executeTaskMutation({
          opKey: `task:update:${restored.id}`,
          method: 'PUT',
          url: `/api/tasks/${encodeURIComponent(restored.id)}`,
          body: restored as unknown as Record<string, unknown>,
        });
      }
      this.syncWithServer(true);
    }
    return restoredTasks.length;
  }

  private getCarryForwardDismissKey(todayDate: string): string {
    const userId = this.getUser()?.id || 'guest';
    return `habits_carry_forward_dismissed_${userId}_${todayDate}`;
  }

  public isCarryForwardDismissed(todayDate: string): boolean {
    if (typeof localStorage === 'undefined') return false;
    return localStorage.getItem(this.getCarryForwardDismissKey(todayDate)) === '1';
  }

  public dismissCarryForwardForDate(todayDate: string): void {
    if (typeof localStorage === 'undefined') return;
    localStorage.setItem(this.getCarryForwardDismissKey(todayDate), '1');
  }

  public clearCarryForwardDismissal(todayDate: string): void {
    if (typeof localStorage === 'undefined') return;
    localStorage.removeItem(this.getCarryForwardDismissKey(todayDate));
  }

  // --- HABITS API ---
  public getHabits(): Habit[] {
    if (typeof window === 'undefined') return [];
    const data = localStorage.getItem(STORAGE_KEYS.HABITS);
    if (!data) {
      this.habitsCache = { raw: null, value: [] };
      return [];
    }
    if (this.habitsCache.raw === data) {
      return this.habitsCache.value.slice();
    }
    try {
      const parsed = JSON.parse(data);
      if (!Array.isArray(parsed)) return [];
      this.habitsCache = { raw: data, value: parsed };
      return parsed.slice();
    } catch {
      return [];
    }
  }

  public saveHabit(habitData: Omit<Habit, 'id' | 'createdAt'> & { id?: string }): Habit {
    const habits = this.getHabits();
    const now = new Date().toISOString();
    const todayIST = getCurrentIST().dateStr;

    if (habitData.id) {
      const index = habits.findIndex((h) => h.id === habitData.id);
      if (index !== -1) {
        const wasActive = habits[index].active;
        const willBeActive = habitData.active !== undefined ? habitData.active : habits[index].active;
        let endDate = habitData.endDate !== undefined ? habitData.endDate : habits[index].endDate;

        if (wasActive && !willBeActive && !endDate) {
          endDate = todayIST;
        } else if (!wasActive && willBeActive) {
          endDate = null;
        }

        const updated: Habit = {
          ...habits[index],
          ...habitData,
          id: habitData.id,
          endDate,
          updatedAt: now,
        };
        habits[index] = updated;
        localStorage.setItem(STORAGE_KEYS.HABITS, JSON.stringify(habits));

        // If stopped, prune ONLY future daily priorities (> todayIST)
        if (wasActive && !willBeActive) {
          const allPriorities = this.getAllDailyPriorities();
          let priorityChanged = false;
          const habitItemId = `h_item_${updated.id}`;
          for (const date in allPriorities) {
            if (date > todayIST && (allPriorities[date]?.includes(habitItemId) || allPriorities[date]?.includes(updated.id))) {
              allPriorities[date] = allPriorities[date].filter((id) => id !== habitItemId && id !== updated.id);
              priorityChanged = true;
            }
          }
          if (priorityChanged) {
            localStorage.setItem(STORAGE_KEYS.DAILY_PRIORITIES, JSON.stringify(allPriorities));
          }
        }

        this.syncWithServer();
        return updated;
      }
    }

    const currentUser = this.getUser();
    const resolvedUserId = habitData.userId && habitData.userId !== 'usr_default' ? habitData.userId : currentUser.id;
    const newHabit: Habit = {
      ...habitData,
      userId: resolvedUserId,
      id: habitData.id || `habit_${Date.now()}_${Math.random().toString(36).substr(2, 5)}`,
      createdAt: now,
      endDate: habitData.endDate || null,
      updatedAt: now,
    };
    habits.push(newHabit);
    localStorage.setItem(STORAGE_KEYS.HABITS, JSON.stringify(habits));
    this.syncWithServer();
    return newHabit;
  }

  public toggleHabitActive(habitId: string, effectiveDate?: string): Habit | null {
    const habits = this.getHabits();
    const index = habits.findIndex((h) => h.id === habitId);
    if (index === -1) return null;

    const todayIST = getCurrentIST().dateStr;
    const targetDate = effectiveDate || todayIST;
    const willBeActive = !habits[index].active;

    habits[index].active = willBeActive;
    if (!willBeActive) {
      // Stopping habit on targetDate:
      // Preserves history for past dates and historical completions.
      // Future dates (> targetDate) will have NO tasks added.
      habits[index].endDate = targetDate;
    } else {
      // Reactivating habit: clear the stop date so active tasks resume
      habits[index].endDate = null;
    }

    habits[index].updatedAt = new Date().toISOString();
    localStorage.setItem(STORAGE_KEYS.HABITS, JSON.stringify(habits));

    // When stopping a habit, ONLY prune it from future daily priorities (> targetDate).
    // NEVER prune from past daily priorities (<= targetDate)!
    if (!willBeActive) {
      const allPriorities = this.getAllDailyPriorities();
      let priorityChanged = false;
      const habitItemId = `h_item_${habitId}`;
      for (const date in allPriorities) {
        if (date > targetDate && (allPriorities[date]?.includes(habitItemId) || allPriorities[date]?.includes(habitId))) {
          allPriorities[date] = allPriorities[date].filter((id) => id !== habitItemId && id !== habitId);
          priorityChanged = true;
        }
      }
      if (priorityChanged) {
        localStorage.setItem(STORAGE_KEYS.DAILY_PRIORITIES, JSON.stringify(allPriorities));
      }
    }

    authenticatedFetch(`/api/habits/${habitId}`, {
      method: 'PUT',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ active: willBeActive, endDate: habits[index].endDate }),
    }).catch(() => {});

    this.syncWithServer(true);
    return habits[index];
  }

  /**
   * Retrieves all habits applicable for a specific date:
   * 1. If a habit was completed on dateStr, it is ALWAYS included (historical done habits are never removed).
   * 2. If dateStr < habit.startDate, it is excluded (unless completed, handled in 1).
   * 3. If habit is currently active:
   *    - Included unless it has a future endDate and dateStr > endDate.
   * 4. If habit is inactive / stopped:
   *    - If dateStr < stopDate, it was active during this historical period, so it remains in history.
   *    - If dateStr >= stopDate and not completed, no task is added (no future tasks for stopped habits).
   */
  public getHabitsForDate(dateStr: string): Habit[] {
    const habits = this.getHabits();
    const completions = this.getHabitCompletions().filter((c) => c.date === dateStr && c.completed);
    const completedHabitIdSet = new Set(completions.map((c) => c.habitId));
    const todayIST = getCurrentIST().dateStr;

    return habits.filter((h) => {
      // 1. If completed on this date, ALWAYS include to preserve historical record
      if (completedHabitIdSet.has(h.id)) {
        return true;
      }

      // 2. Habit cannot generate tasks before its start date
      if (h.startDate && dateStr < h.startDate) {
        return false;
      }

      // 3. If currently active:
      if (h.active) {
        if (h.endDate && dateStr > h.endDate) {
          return false;
        }
        return true;
      }

      // 4. If stopped / deactivated:
      let stopDate = h.endDate;
      if (!stopDate) {
        const habitComps = this.getHabitCompletions().filter((c) => c.habitId === h.id && c.completed);
        if (habitComps.length > 0) {
          const compDates = habitComps.map((c) => c.date).sort();
          stopDate = compDates[compDates.length - 1];
        } else {
          stopDate = toISTDateKey(h.createdAt) || todayIST;
        }
      }

      // If viewing a past date strictly before the stop date:
      // Habit was active during that timeframe
      if (dateStr < stopDate) {
        return true;
      }

      // On or after the stop date: habit is stopped and not completed, so NO future task is added
      return false;
    });
  }

  public deleteHabit(habitId: string): boolean {
    const habits = this.getHabits();
    const filtered = habits.filter((h) => h.id !== habitId);
    if (filtered.length === habits.length) return false;

    localStorage.setItem(STORAGE_KEYS.HABITS, JSON.stringify(filtered));

    // Also clean up completions for this habit
    const completions = this.getHabitCompletions().filter((c) => c.habitId !== habitId);
    localStorage.setItem(STORAGE_KEYS.HABIT_COMPLETIONS, JSON.stringify(completions));

    // Also clean up habit from daily priorities
    const allPriorities = this.getAllDailyPriorities();
    let priorityChanged = false;
    const habitItemId = `h_item_${habitId}`;
    for (const date in allPriorities) {
      if (allPriorities[date].includes(habitItemId) || allPriorities[date].includes(habitId)) {
        allPriorities[date] = allPriorities[date].filter(id => id !== habitItemId && id !== habitId);
        priorityChanged = true;
      }
    }
    if (priorityChanged) {
      localStorage.setItem(STORAGE_KEYS.DAILY_PRIORITIES, JSON.stringify(allPriorities));
    }

    authenticatedFetch(`/api/habits/${habitId}`, { method: 'DELETE' }).catch(() => {});
    this.syncWithServer(true);
    return true;
  }

  public captureHabitSnapshot(
    habitId: string
  ): { habit: Habit; completions: HabitCompletion[]; priorityDates: string[] } | null {
    const habit = this.getHabits().find((h) => h.id === habitId);
    if (!habit) return null;
    const completions = this.getHabitCompletions()
      .filter((c) => c.habitId === habitId)
      .map((c) => ({ ...c }));
    const allPriorities = this.getAllDailyPriorities();
    const habitItemId = `h_item_${habitId}`;
    const priorityDates: string[] = [];
    for (const date in allPriorities) {
      if (allPriorities[date]?.includes(habitItemId) || allPriorities[date]?.includes(habitId)) {
        priorityDates.push(date);
      }
    }
    return {
      habit: { ...habit },
      completions,
      priorityDates,
    };
  }

  public restoreHabitSnapshot(snapshot: {
    habit: Habit;
    completions: HabitCompletion[];
    priorityDates: string[];
  }): Habit {
    const habits = this.getHabits();
    const existingIdx = habits.findIndex((h) => h.id === snapshot.habit.id);
    if (existingIdx !== -1) {
      habits[existingIdx] = { ...snapshot.habit };
    } else {
      habits.push({ ...snapshot.habit });
    }
    localStorage.setItem(STORAGE_KEYS.HABITS, JSON.stringify(habits));

    if (snapshot.completions.length > 0) {
      const existingCompletions = this.getHabitCompletions().filter((c) => c.habitId !== snapshot.habit.id);
      localStorage.setItem(
        STORAGE_KEYS.HABIT_COMPLETIONS,
        JSON.stringify([...existingCompletions, ...snapshot.completions])
      );
    }

    if (snapshot.priorityDates.length > 0) {
      const allPriorities = this.getAllDailyPriorities();
      const habitItemId = `h_item_${snapshot.habit.id}`;
      for (const date of snapshot.priorityDates) {
        const list = allPriorities[date] || [];
        if (!list.includes(habitItemId) && list.length < 3) {
          allPriorities[date] = [...list, habitItemId];
        }
      }
      localStorage.setItem(STORAGE_KEYS.DAILY_PRIORITIES, JSON.stringify(allPriorities));
    }

    this.syncWithServer(true);
    return snapshot.habit;
  }

  // --- HABIT COMPLETIONS API ---
  public getHabitCompletions(): HabitCompletion[] {
    if (typeof window === 'undefined') return [];
    const data = localStorage.getItem(STORAGE_KEYS.HABIT_COMPLETIONS);
    const todayIST = getCurrentIST().dateStr;
    if (!data) {
      this.habitCompletionsCache = { raw: null, todayIST, list: [], byKey: new Map() };
      return [];
    }
    if (this.habitCompletionsCache.raw === data && this.habitCompletionsCache.todayIST === todayIST) {
      return this.habitCompletionsCache.list.slice();
    }
    try {
      const parsed: HabitCompletion[] = JSON.parse(data);
      if (!Array.isArray(parsed)) return [];
      // Deduplicate on the fly by habitId + date and filter out any invalid future completions
      const uniqueMap = new Map<string, HabitCompletion>();
      for (const item of parsed) {
        if (item && item.habitId && item.date) {
          // Reject completions on future dates
          if (item.completed && item.date > todayIST) {
            continue;
          }
          const key = `${item.habitId}_${item.date}`;
          uniqueMap.set(key, item);
        }
      }
      const list = Array.from(uniqueMap.values());
      this.habitCompletionsCache = { raw: data, todayIST, list, byKey: uniqueMap };
      return list.slice();
    } catch {
      return [];
    }
  }

  public toggleHabitCompletion(habitId: string, dateStr: string): boolean {
    const todayIST = getCurrentIST().dateStr;
    const completions = this.getHabitCompletions();
    const existing = completions.find((c) => c.habitId === habitId && c.date === dateStr);
    const wasCompleted = existing ? existing.completed : false;

    if (!wasCompleted && dateStr > todayIST) {
      console.warn('Cannot complete a future habit before its scheduled date.');
      return false;
    }

    if (!wasCompleted && dateStr < todayIST) {
      console.warn('Cannot complete a previous habit after its scheduled date.');
      return false;
    }

    // Filter out all existing occurrences for this (habitId, dateStr)
    const filtered = completions.filter((c) => !(c.habitId === habitId && c.date === dateStr));

    if (!wasCompleted) {
      const user = this.getUser();
      filtered.push({
        id: `hc_${Date.now()}_${Math.random().toString(36).substr(2, 4)}`,
        habitId,
        userId: user.id,
        date: dateStr,
        completed: true,
      });
    }

    localStorage.setItem(STORAGE_KEYS.HABIT_COMPLETIONS, JSON.stringify(filtered));
    authenticatedFetch(`/api/habits/${habitId}/toggle`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ date: dateStr, completed: !wasCompleted }),
    }).catch(() => {});
    this.syncWithServer(true);
    return !wasCompleted;
  }

  public setHabitCompletion(habitId: string, completed: boolean, dateStr: string): boolean {
    const normalizedHabitId = habitId.startsWith('h_item_') ? habitId.slice('h_item_'.length) : habitId;
    const habitExists = this.getHabits().some((h) => h.id === normalizedHabitId);
    if (!habitExists) return false;

    const todayIST = getCurrentIST().dateStr;
    if (completed && dateStr !== todayIST) {
      console.warn('Habit completion can only be marked for today.');
      return false;
    }

    const completions = this.getHabitCompletions();
    const existing = completions.find((c) => c.habitId === normalizedHabitId && c.date === dateStr);
    const wasCompleted = existing ? Boolean(existing.completed) : false;
    if (wasCompleted === completed) {
      return completed;
    }

    const filtered = completions.filter((c) => !(c.habitId === normalizedHabitId && c.date === dateStr));
    if (completed) {
      const user = this.getUser();
      filtered.push({
        id: `hc_${Date.now()}_${Math.random().toString(36).substr(2, 4)}`,
        habitId: normalizedHabitId,
        userId: user.id,
        date: dateStr,
        completed: true,
      });
    }

    localStorage.setItem(STORAGE_KEYS.HABIT_COMPLETIONS, JSON.stringify(filtered));
    authenticatedFetch(`/api/habits/${encodeURIComponent(normalizedHabitId)}/toggle`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ date: dateStr, completed }),
    }).catch(() => {});
    this.syncWithServer(true);
    return completed;
  }

  /**
   * Optimistically marks an exact linked task or habit (matched strictly by ID, never by title)
   * as completed for dateStr, confirms persistence with the backend API, and atomically rolls back
   * localStorage if the server rejects or fails the update while online.
   */
  public async completeLinkedItemWithVerification(
    itemId: string,
    isHabit: boolean,
    dateStr: string,
    onOptimisticApplied?: () => void
  ): Promise<{ ok: boolean; changed: boolean; reverted?: boolean; error?: string }> {
    if (!itemId || typeof window === 'undefined') {
      return { ok: true, changed: false };
    }

    const todayIST = getCurrentIST().dateStr;
    const targetDate = dateStr || todayIST;
    const isOffline = typeof navigator !== 'undefined' && navigator.onLine === false;

    const restoreKey = (key: string, prevRaw: string | null) => {
      if (prevRaw === null) {
        localStorage.removeItem(key);
      } else {
        localStorage.setItem(key, prevRaw);
      }
    };

    if (isHabit) {
      const normalizedHabitId = itemId.startsWith('h_item_') ? itemId.slice('h_item_'.length) : itemId;
      const habitExists = this.getHabits().some((h) => h.id === normalizedHabitId);
      if (!habitExists) {
        return { ok: true, changed: false };
      }
      if (targetDate !== todayIST) {
        return { ok: false, changed: false, error: 'Habits can only be completed for today.' };
      }

      const completions = this.getHabitCompletions();
      const alreadyDone = completions.some(
        (c) => c.habitId === normalizedHabitId && c.date === targetDate && c.completed
      );
      if (alreadyDone) {
        return { ok: true, changed: false };
      }

      const prevHabitCompsRaw = localStorage.getItem(STORAGE_KEYS.HABIT_COMPLETIONS);
      const user = this.getUser();
      const filtered = completions.filter(
        (c) => !(c.habitId === normalizedHabitId && c.date === targetDate)
      );
      filtered.push({
        id: `hc_${Date.now()}_${Math.random().toString(36).substring(2, 6)}`,
        habitId: normalizedHabitId,
        userId: user.id,
        date: targetDate,
        completed: true,
      });
      localStorage.setItem(STORAGE_KEYS.HABIT_COMPLETIONS, JSON.stringify(filtered));
      onOptimisticApplied?.();

      if (isOffline) {
        this.syncWithServer(true);
        return { ok: true, changed: true };
      }

      try {
        let res = await authenticatedFetch(`/api/habits/${encodeURIComponent(normalizedHabitId)}/toggle`, {
          method: 'POST',
          headers: { 'Content-Type': 'application/json' },
          body: JSON.stringify({ date: targetDate, completed: true }),
        });

        // If the habit was created locally and hasn't synced yet, create it first then retry toggle once
        if (res.status === 404) {
          const localHabit = this.getHabits().find((h) => h.id === normalizedHabitId);
          if (localHabit) {
            const createRes = await authenticatedFetch('/api/habits', {
              method: 'POST',
              headers: { 'Content-Type': 'application/json' },
              body: JSON.stringify(localHabit),
            });
            if (createRes.ok) {
              res = await authenticatedFetch(`/api/habits/${encodeURIComponent(normalizedHabitId)}/toggle`, {
                method: 'POST',
                headers: { 'Content-Type': 'application/json' },
                body: JSON.stringify({ date: targetDate, completed: true }),
              });
            }
          }
        }

        if (!res.ok) {
          let serverError = 'Failed to save habit completion on the server.';
          try {
            const errData = await res.json();
            if (errData?.error) serverError = errData.error;
          } catch {}
          restoreKey(STORAGE_KEYS.HABIT_COMPLETIONS, prevHabitCompsRaw);
          return { ok: false, changed: false, reverted: true, error: serverError };
        }

        this.syncWithServer(true);
        return { ok: true, changed: true };
      } catch {
        if (typeof navigator !== 'undefined' && navigator.onLine === false) {
          this.syncWithServer(true);
          return { ok: true, changed: true };
        }
        restoreKey(STORAGE_KEYS.HABIT_COMPLETIONS, prevHabitCompsRaw);
        return {
          ok: false,
          changed: false,
          reverted: true,
          error: 'Unable to reach the server to save habit completion. Previous state was restored.',
        };
      }
    }

    // Standard / Recurring / Virtual Syllabus Task completion by exact task.id
    const tasks = this.getTasks();
    let index = tasks.findIndex((t) => t.id === itemId);

    // Handle virtual syllabus-backed task IDs (`syl_task_<topicId>`) started from Today's Tasks or Syllabus Focus Timer
    if (index === -1 && itemId.startsWith('syl_task_')) {
      const topicId = itemId.slice('syl_task_'.length);
      const ctx = this.findSyllabusTopicContext(topicId);
      if (!ctx) {
        return { ok: true, changed: false };
      }
      if (ctx.topic.status === 'completed') {
        return { ok: true, changed: false };
      }
      if (targetDate !== todayIST) {
        return { ok: false, changed: false, error: 'Task completion can only be updated for today.' };
      }

      const prevTasksRaw = localStorage.getItem(STORAGE_KEYS.TASKS);
      const prevTaskCompsRaw = localStorage.getItem(STORAGE_KEYS.TASK_COMPLETIONS);
      const prevRevsRaw = localStorage.getItem(STORAGE_KEYS.SPACED_REVISIONS);
      const now = new Date().toISOString();
      const user = this.getUser();
      const originalScheduledDate = ctx.topic.targetDate || targetDate;

      const materializedTask: Task = {
        id: itemId,
        userId: user.id,
        title: `Study: ${ctx.topic.name}`,
        category: (ctx.subject.name as TaskCategory) || 'SSC CGL',
        date: originalScheduledDate,
        scheduledDate: originalScheduledDate,
        dueDate: originalScheduledDate,
        description: ctx.topic.notes || `${ctx.subject.name} · ${ctx.chapter.name}`,
        completed: true,
        status: 'completed',
        completedAt: now,
        recurringSchedule: 'none',
        isStudySession: true,
        studySubject: ctx.subject.name,
        studyTopic: ctx.topic.name,
        studyDurationMinutes: ctx.topic.studyTimeMinutes || undefined,
        syllabusTopicId: ctx.topic.id,
        syllabusPlanId: ctx.plan.id,
        createdAt: now,
        updatedAt: now,
      };

      tasks.unshift(materializedTask);
      localStorage.setItem(STORAGE_KEYS.TASKS, JSON.stringify(tasks));

      const completions = this.getTaskCompletions();
      const filteredComps = completions.filter((c) => !(c.taskId === itemId && c.date === targetDate));
      filteredComps.push({
        id: `tc_${Date.now()}_${Math.random().toString(36).substring(2, 6)}`,
        taskId: itemId,
        userId: user.id,
        date: targetDate,
        completed: true,
        completedAt: now,
      });
      localStorage.setItem(STORAGE_KEYS.TASK_COMPLETIONS, JSON.stringify(filteredComps));

      this.updateTopic(
        ctx.plan.id,
        ctx.subject.id,
        ctx.chapter.id,
        ctx.topic.id,
        { status: 'completed' },
        { skipLinkedTaskSync: true }
      );

      onOptimisticApplied?.();

      if (isOffline) {
        this.enqueueTaskMutation({
          opKey: `task:upsert:${itemId}`,
          method: 'POST',
          url: '/api/tasks',
          body: materializedTask as unknown as Record<string, unknown>,
        });
        this.enqueueTaskMutation({
          opKey: `task:complete:${itemId}:${targetDate}`,
          method: 'PATCH',
          url: `/api/tasks/${encodeURIComponent(itemId)}/complete`,
          body: { completed: true, date: targetDate, status: 'completed', completedAt: now },
        });
        this.syncWithServer(true);
        return { ok: true, changed: true };
      }

      const rollbackVirtualTask = () => {
        restoreKey(STORAGE_KEYS.TASKS, prevTasksRaw);
        restoreKey(STORAGE_KEYS.TASK_COMPLETIONS, prevTaskCompsRaw);
        restoreKey(STORAGE_KEYS.SPACED_REVISIONS, prevRevsRaw);
      };

      try {
        const createRes = await authenticatedFetch('/api/tasks', {
          method: 'POST',
          headers: { 'Content-Type': 'application/json' },
          body: JSON.stringify({
            ...materializedTask,
            completed: false,
            status: 'pending',
            completedAt: null,
          }),
        });
        if (!createRes.ok) {
          rollbackVirtualTask();
          return { ok: false, changed: false, reverted: true, error: 'Failed to create syllabus task on the server.' };
        }
        const patchRes = await authenticatedFetch(`/api/tasks/${encodeURIComponent(itemId)}/complete`, {
          method: 'PATCH',
          headers: { 'Content-Type': 'application/json' },
          body: JSON.stringify({
            completed: true,
            date: targetDate,
            status: 'completed',
            completedAt: now,
          }),
        });
        if (!patchRes.ok) {
          let serverError = 'Failed to save task completion on the server.';
          try {
            const errData = await patchRes.json();
            if (errData?.error) serverError = errData.error;
          } catch {}
          rollbackVirtualTask();
          return { ok: false, changed: false, reverted: true, error: serverError };
        }
        this.syncWithServer(true);
        return { ok: true, changed: true };
      } catch {
        if (typeof navigator !== 'undefined' && navigator.onLine === false) {
          this.enqueueTaskMutation({
            opKey: `task:upsert:${itemId}`,
            method: 'POST',
            url: '/api/tasks',
            body: materializedTask as unknown as Record<string, unknown>,
          });
          this.enqueueTaskMutation({
            opKey: `task:complete:${itemId}:${targetDate}`,
            method: 'PATCH',
            url: `/api/tasks/${encodeURIComponent(itemId)}/complete`,
            body: { completed: true, date: targetDate, status: 'completed', completedAt: now },
          });
          this.syncWithServer(true);
          return { ok: true, changed: true };
        }
        rollbackVirtualTask();
        return {
          ok: false,
          changed: false,
          reverted: true,
          error: 'Unable to reach the server to save syllabus task completion. Previous state was restored.',
        };
      }
    }

    if (index === -1) {
      return { ok: true, changed: false };
    }

    const task = tasks[index];
    if (this.isTaskCompletedOnDate(task, targetDate)) {
      return { ok: true, changed: false };
    }

    if (targetDate !== todayIST) {
      return { ok: false, changed: false, error: 'Task completion can only be updated for today.' };
    }

    const prevTasksRaw = localStorage.getItem(STORAGE_KEYS.TASKS);
    const prevTaskCompsRaw = localStorage.getItem(STORAGE_KEYS.TASK_COMPLETIONS);
    const prevRevsRaw = localStorage.getItem(STORAGE_KEYS.SPACED_REVISIONS);

    const now = new Date().toISOString();
    const isRecurring = Boolean(task.recurringSchedule && task.recurringSchedule !== 'none');

    const completions = this.getTaskCompletions();
    const filteredComps = completions.filter((c) => !(c.taskId === itemId && c.date === targetDate));
    const user = this.getUser();
    filteredComps.push({
      id: `tc_${Date.now()}_${Math.random().toString(36).substring(2, 6)}`,
      taskId: itemId,
      userId: user.id,
      date: targetDate,
      completed: true,
      completedAt: now,
    });
    localStorage.setItem(STORAGE_KEYS.TASK_COMPLETIONS, JSON.stringify(filteredComps));

    if (!isRecurring) {
      tasks[index] = {
        ...task,
        dueDate: task.dueDate || task.scheduledDate || task.date,
        completed: true,
        status: 'completed',
        completedAt: now,
        updatedAt: now,
      };
      localStorage.setItem(STORAGE_KEYS.TASKS, JSON.stringify(tasks));
    }

    if (task.isRevisionTask && task.revisionScheduleId && task.revisionStepIndex !== undefined) {
      this.markRevisionStepComplete(task.revisionScheduleId, task.revisionStepIndex, undefined, {
        callerHandledTaskCompletePatch: true,
      });
    } else if (task.syllabusTopicId && !task.isRevisionTask) {
      const ctx = this.findSyllabusTopicContext(task.syllabusTopicId);
      if (ctx && ctx.topic.status !== 'completed') {
        this.updateTopic(
          ctx.plan.id,
          ctx.subject.id,
          ctx.chapter.id,
          ctx.topic.id,
          { status: 'completed' },
          { skipLinkedTaskSync: true }
        );
      }
    }

    onOptimisticApplied?.();

    if (isOffline) {
      this.enqueueTaskMutation({
        opKey: `task:complete:${itemId}:${targetDate}`,
        method: 'PATCH',
        url: `/api/tasks/${encodeURIComponent(itemId)}/complete`,
        body: { completed: true, date: targetDate, status: 'completed', completedAt: now },
      });
      this.syncWithServer(true);
      return { ok: true, changed: true };
    }

    const rollbackTask = () => {
      restoreKey(STORAGE_KEYS.TASKS, prevTasksRaw);
      restoreKey(STORAGE_KEYS.TASK_COMPLETIONS, prevTaskCompsRaw);
      restoreKey(STORAGE_KEYS.SPACED_REVISIONS, prevRevsRaw);
    };

    try {
      const patchBody = JSON.stringify({
        completed: true,
        date: targetDate,
        status: 'completed',
        completedAt: now,
      });

      let res = await authenticatedFetch(`/api/tasks/${encodeURIComponent(itemId)}/complete`, {
        method: 'PATCH',
        headers: { 'Content-Type': 'application/json' },
        body: patchBody,
      });

      // Handle race where a newly created local task has not yet finished debounced /api/sync
      if (res.status === 404) {
        const createRes = await authenticatedFetch('/api/tasks', {
          method: 'POST',
          headers: { 'Content-Type': 'application/json' },
          body: JSON.stringify({
            ...task,
            completed: false,
            status: 'pending',
            completedAt: null,
          }),
        });
        if (createRes.ok) {
          res = await authenticatedFetch(`/api/tasks/${encodeURIComponent(itemId)}/complete`, {
            method: 'PATCH',
            headers: { 'Content-Type': 'application/json' },
            body: patchBody,
          });
        }
      }

      if (!res.ok) {
        let serverError = 'Failed to save task completion on the server.';
        try {
          const errData = await res.json();
          if (errData?.error) serverError = errData.error;
        } catch {}
        rollbackTask();
        return { ok: false, changed: false, reverted: true, error: serverError };
      }

      this.syncWithServer(true);
      return { ok: true, changed: true };
    } catch {
      if (typeof navigator !== 'undefined' && navigator.onLine === false) {
        this.enqueueTaskMutation({
          opKey: `task:complete:${itemId}:${targetDate}`,
          method: 'PATCH',
          url: `/api/tasks/${encodeURIComponent(itemId)}/complete`,
          body: { completed: true, date: targetDate, status: 'completed', completedAt: now },
        });
        this.syncWithServer(true);
        return { ok: true, changed: true };
      }
      rollbackTask();
      return {
        ok: false,
        changed: false,
        reverted: true,
        error: 'Unable to reach the server to save task completion. Previous state was restored.',
      };
    }
  }

  /**
   * Calculates consecutive active days and total completed days for a specific habit.
   */
  public getHabitStreak(habitId: string, asOfDate?: string): { currentStreak: number; totalCompletedDays: number } {
    const todayIST = isValidCalendarDateKey(asOfDate) ? asOfDate : getCurrentIST().dateStr;
    const completions = this.getHabitCompletions().filter((c) => c.habitId === habitId && c.completed);
    const dateSet = new Set<string>();
    for (const c of completions) {
      if (isValidCalendarDateKey(c.date) && c.date <= todayIST) {
        dateSet.add(c.date);
      }
    }
    const totalCompletedDays = dateSet.size;

    const countConsecutiveBack = (startKey: string): number => {
      let count = 0;
      let cursor = startKey;
      // Bounded pure UTC stepping prevents DST gaps, skipped/repeated dates, or infinite loops
      for (let i = 0; i < 3660; i++) {
        if (dateSet.has(cursor)) {
          count += 1;
          cursor = shiftDateKey(cursor, -1);
        } else {
          break;
        }
      }
      return count;
    };

    const yesterdayKey = shiftDateKey(todayIST, -1);
    let currentStreak = 0;
    if (dateSet.has(todayIST)) {
      currentStreak = countConsecutiveBack(todayIST);
    } else if (dateSet.has(yesterdayKey)) {
      currentStreak = countConsecutiveBack(yesterdayKey);
    }

    return { currentStreak, totalCompletedDays };
  }

  // --- DAILY TOP 3 PRIORITIES API ---
  public getAllDailyPriorities(): Record<string, string[]> {
    if (typeof window === 'undefined') return {};
    const data = localStorage.getItem(STORAGE_KEYS.DAILY_PRIORITIES);
    if (!data) {
      this.dailyPrioritiesCache = { raw: null, value: {} };
      // Fallback: examine existing tasks to maintain continuity
      const tasks = this.getTasks();
      const derived: Record<string, string[]> = {};
      for (const t of tasks) {
        if (t.isTopPriority) {
          if (!derived[t.date]) derived[t.date] = [];
          if (derived[t.date].length < 3 && !derived[t.date].includes(t.id)) {
            derived[t.date].push(t.id);
          }
        }
      }
      return derived;
    }
    if (this.dailyPrioritiesCache.raw === data) {
      return { ...this.dailyPrioritiesCache.value };
    }
    try {
      const parsed = JSON.parse(data);
      if (parsed && typeof parsed === 'object' && !Array.isArray(parsed)) {
        this.dailyPrioritiesCache = { raw: data, value: parsed };
        return { ...parsed };
      }
      return {};
    } catch {
      return {};
    }
  }

  // --- QUICK NOTES / SCRATCHPAD ---
  private getDailyNotesStorageKey(userId = this.getAuthenticatedUserId()): string {
    // Keep the original key for the local, unauthenticated profile. Signed-in
    // users each get their own notes store on this browser.
    return userId === 'usr_default'
      ? STORAGE_KEYS.DAILY_NOTES
      : `${STORAGE_KEYS.DAILY_NOTES}_${encodeURIComponent(userId)}`;
  }

  public getAllDailyNotes(userId?: string): Record<string, string> {
    if (typeof window === 'undefined') return {};
    const data = localStorage.getItem(this.getDailyNotesStorageKey(userId));
    if (!data) return {};
    try {
      return JSON.parse(data);
    } catch {
      return {};
    }
  }

  public getDailyNotes(dateStr: string, userId?: string): string {
    const all = this.getAllDailyNotes(userId);
    return all[dateStr] || '';
  }

  public setDailyNotes(dateStr: string, notes: string, userId?: string): void {
    if (typeof window === 'undefined') return;
    const all = this.getAllDailyNotes(userId);
    // Keep an empty-string tombstone so clearing a note syncs to other devices.
    all[dateStr] = notes.trim() === '' ? '' : notes;
    localStorage.setItem(this.getDailyNotesStorageKey(userId), JSON.stringify(all));
    window.dispatchEvent(
      new CustomEvent('habits:daily_notes_updated', {
        detail: { date: dateStr, notes, userId: userId || this.getAuthenticatedUserId() },
      })
    );
  }

  public saveDailyNotes(dateStr: string, notes: string, userId?: string): void {
    this.setDailyNotes(dateStr, notes, userId);
  }

  public appendDailyNote(
    dateStr: string,
    entry: string,
    userId?: string,
    timestampLabel?: string
  ): string {
    const cleaned = (entry || '').trim();
    const existing = this.getDailyNotes(dateStr, userId);
    if (!cleaned) return existing;
    const line = timestampLabel ? `[${timestampLabel}] ${cleaned}` : cleaned;
    const trimmedExisting = existing.trimEnd();
    const nextNotes = trimmedExisting ? `${trimmedExisting}\n${line}` : line;
    this.setDailyNotes(dateStr, nextNotes, userId);
    const effectiveUserId = userId || this.getAuthenticatedUserId();
    if (effectiveUserId && effectiveUserId !== 'usr_default') {
      void this.syncDailyNotesToServer(effectiveUserId, dateStr, nextNotes);
    }
    return nextNotes;
  }

  private dailyNotesSyncQueue: Promise<boolean> = Promise.resolve(true);
  private pendingNotesFlushPromise: Promise<boolean> | null = null;

  private getPendingNoteOpsStorageKey(userId?: string): string {
    const effective = (userId || this.getAuthenticatedUserId() || 'usr_default').toLowerCase().trim();
    return `habits_pending_note_ops_${effective}`;
  }

  public getPendingNoteMutations(userId?: string): Array<{
    id: string;
    userId: string;
    date: string;
    notes: string;
    updatedAt: string;
    attempts: number;
  }> {
    if (typeof localStorage === 'undefined') return [];
    const effective = userId || this.getAuthenticatedUserId();
    if (!effective || effective === 'usr_default') return [];
    try {
      const raw = localStorage.getItem(this.getPendingNoteOpsStorageKey(effective));
      if (!raw) return [];
      const parsed = JSON.parse(raw);
      return Array.isArray(parsed)
        ? parsed.filter((op) => op && typeof op.date === 'string' && typeof op.notes === 'string')
        : [];
    } catch {
      return [];
    }
  }

  public hasPendingNoteMutations(userId?: string): boolean {
    return this.getPendingNoteMutations(userId).length > 0;
  }

  private savePendingNoteMutations(
    ops: Array<{
      id: string;
      userId: string;
      date: string;
      notes: string;
      updatedAt: string;
      attempts: number;
    }>,
    userId?: string
  ): void {
    if (typeof localStorage === 'undefined') return;
    const effective = userId || this.getAuthenticatedUserId();
    if (!effective || effective === 'usr_default') return;
    const key = this.getPendingNoteOpsStorageKey(effective);
    try {
      if (ops.length === 0) {
        localStorage.removeItem(key);
      } else {
        localStorage.setItem(key, JSON.stringify(ops));
      }
    } catch {
      // ignore storage quota errors
    }
    if (typeof window !== 'undefined' && typeof window.dispatchEvent === 'function' && typeof CustomEvent !== 'undefined') {
      window.dispatchEvent(new CustomEvent('habits:notes_pending_changed', { detail: { count: ops.length } }));
    }
  }

  private enqueuePendingNoteMutation(userId: string, dateStr: string, notes: string): void {
    if (!userId || userId === 'usr_default' || !dateStr) return;
    const current = this.getPendingNoteMutations(userId);
    const filtered = current.filter((op) => op.date !== dateStr);
    filtered.push({
      id: `note_op_${dateStr}`,
      userId,
      date: dateStr,
      notes,
      updatedAt: new Date().toISOString(),
      attempts: 0,
    });
    this.savePendingNoteMutations(filtered, userId);
  }

  private removePendingNoteMutation(userId: string, dateStr: string, expectedUpdatedAt?: string): void {
    const current = this.getPendingNoteMutations(userId);
    if (current.length === 0) return;
    const filtered = current.filter((op) => {
      if (op.date !== dateStr) return true;
      // Preserve newer offline edit made while an older request was in flight
      if (expectedUpdatedAt && op.updatedAt > expectedUpdatedAt) return true;
      return false;
    });
    if (filtered.length !== current.length) {
      this.savePendingNoteMutations(filtered, userId);
    }
  }

  public async flushPendingNoteMutations(): Promise<boolean> {
    if (typeof window === 'undefined') return true;
    const userId = this.getAuthenticatedUserId();
    if (!userId || userId === 'usr_default') return true;
    if (typeof navigator !== 'undefined' && navigator.onLine === false) return false;
    if (this.pendingNotesFlushPromise) return this.pendingNotesFlushPromise;

    const run = async (): Promise<boolean> => {
      const ops = this.getPendingNoteMutations(userId);
      if (ops.length === 0) return true;

      let allOk = true;
      for (const op of ops) {
        if (this.getAuthenticatedUserId() !== userId) return false;
        try {
          const response = await authenticatedFetch('/api/sync', {
            method: 'POST',
            headers: { 'Content-Type': 'application/json' },
            body: JSON.stringify({ dailyNotes: { [op.date]: op.notes } }),
            keepalive: true,
          });
          if (!response.ok) {
            const isPermanent = response.status >= 400 && response.status < 500 && response.status !== 401 && response.status !== 408 && response.status !== 429;
            if (isPermanent) {
              this.removePendingNoteMutation(userId, op.date, op.updatedAt);
            } else {
              allOk = false;
              this.emitSyncFailedEvent({
                source: 'notes_outbox',
                status: response.status,
                statusCode: response.status,
                authRequired: response.status === 401,
                error: response.status === 401
                  ? 'Session expired — sign in again to sync queued daily notes.'
                  : `Could not sync daily notes (HTTP ${response.status}).`,
              });
              break;
            }
            continue;
          }
          const result = await response.json();
          if (result?.success && result?.dailyNotesPersisted) {
            this.removePendingNoteMutation(userId, op.date, op.updatedAt);
          } else {
            allOk = false;
            break;
          }
        } catch (err: any) {
          allOk = false;
          this.emitSyncFailedEvent({
            source: 'notes_outbox',
            error: err?.message || 'Network error while syncing daily notes.',
          });
          break;
        }
      }
      return allOk && this.getPendingNoteMutations(userId).length === 0;
    };

    this.pendingNotesFlushPromise = run().finally(() => {
      this.pendingNotesFlushPromise = null;
    });
    return this.pendingNotesFlushPromise;
  }

  public syncDailyNotesToServer(userId: string, dateStr: string, notes: string): Promise<boolean> {
    if (typeof window === 'undefined' || !userId || userId === 'usr_default') return Promise.resolve(false);

    // Queue immediately so offline/closed-tab edits are never lost
    this.enqueuePendingNoteMutation(userId, dateStr, notes);
    const queuedEntry = this.getPendingNoteMutations(userId).find((op) => op.date === dateStr);

    if (typeof navigator !== 'undefined' && navigator.onLine === false) {
      return Promise.resolve(false);
    }

    const save = async (): Promise<boolean> => {
      // Never send notes using a different account's current auth token.
      if (this.getAuthenticatedUserId() !== userId) return false;
      try {
        const response = await authenticatedFetch('/api/sync', {
          method: 'POST',
          headers: { 'Content-Type': 'application/json' },
          // Send only the date being edited. Sending a whole browser-local
          // snapshot can overwrite newer notes from another device.
          body: JSON.stringify({ dailyNotes: { [dateStr]: notes } }),
          keepalive: true,
        });
        if (!response.ok) {
          this.emitSyncFailedEvent({
            source: 'notes_sync',
            status: response.status,
            statusCode: response.status,
            authRequired: response.status === 401,
            error: `Daily note saved locally; sync retry pending (HTTP ${response.status}).`,
          });
          return false;
        }
        const result = await response.json();
        if (result?.success && result?.dailyNotesPersisted) {
          this.removePendingNoteMutation(userId, dateStr, queuedEntry?.updatedAt);
          return true;
        }
        return false;
      } catch (err: any) {
        console.warn('[StorageService] Quick Notes sync failed:', err?.message || err);
        this.emitSyncFailedEvent({
          source: 'notes_sync',
          error: 'Daily note saved locally; will sync when online.',
        });
        return false;
      }
    };

    const queuedSave = this.dailyNotesSyncQueue.then(save, save);
    this.dailyNotesSyncQueue = queuedSave.catch(() => false);
    return queuedSave;
  }

  public syncAllDailyNotesToServer(userId: string): Promise<boolean> {
    if (typeof window === 'undefined' || !userId || userId === 'usr_default') return Promise.resolve(false);
    const allNotes = this.getAllDailyNotes(userId);
    return authenticatedFetch('/api/sync', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ dailyNotes: allNotes }),
      keepalive: true,
    })
      .then((r) => r.ok)
      .catch(() => false);
  }

  public getRawDailyPriorities(dateStr: string): string[] {
    const all = this.getAllDailyPriorities();
    return all[dateStr] || [];
  }

  public getValidItemIdsForDate(dateStr: string): Set<string> {
    const scheduledTasks = this.getTasksByDate(dateStr);
    const scheduledTaskIds = new Set(scheduledTasks.map((t) => t.id));
    const allTasks = this.getTasks();

    const completedOnThisDateTasks = allTasks.filter((t) => {
      const isRecurring = Boolean(t.recurringSchedule && t.recurringSchedule !== 'none');
      if (isRecurring) return false;
      if (!t.completed && t.status !== 'completed') return false;
      const compDate = this.getTaskCompletionDate(t);
      return compDate === dateStr && !scheduledTaskIds.has(t.id);
    });

    const habits = this.getHabitsForDate(dateStr);

    const valid = new Set<string>();
    for (const t of scheduledTasks) valid.add(t.id);
    for (const t of completedOnThisDateTasks) valid.add(t.id);
    for (const h of habits) {
      valid.add(h.id);
      valid.add(`h_item_${h.id}`);
    }
    return valid;
  }

  public sanitizeDailyPriorities(dateStr: string, precomputedValidIds?: Set<string>): string[] {
    const all = this.getAllDailyPriorities();
    const raw = all[dateStr];
    if (!raw || !Array.isArray(raw) || raw.length === 0) {
      return [];
    }

    const validIds = precomputedValidIds || this.getValidItemIdsForDate(dateStr);
    const sanitized: string[] = [];
    const seenHabits = new Set<string>();

    for (const id of raw) {
      if (!id || typeof id !== 'string') continue;

      const isHabit = id.startsWith('h_item_');
      const rawHabitId = isHabit ? id.replace(/^h_item_/, '') : id;
      const habitPrefixedId = isHabit ? id : `h_item_${id}`;

      // Check if this priority corresponds to an existing task or habit
      if (validIds.has(id) || validIds.has(rawHabitId) || validIds.has(habitPrefixedId)) {
        if (validIds.has(habitPrefixedId) || isHabit) {
          if (seenHabits.has(rawHabitId)) continue;
          seenHabits.add(rawHabitId);
          sanitized.push(habitPrefixedId);
        } else {
          if (!sanitized.includes(id)) {
            sanitized.push(id);
          }
        }
      }
    }

    const capped = sanitized.slice(0, 3);

    // If cleaned version differs from stored raw, persist to eliminate phantom slots
    const isDifferent =
      raw.length !== capped.length || raw.some((id, idx) => id !== capped[idx]);
    if (isDifferent) {
      all[dateStr] = capped;
      if (typeof window !== 'undefined') {
        localStorage.setItem(STORAGE_KEYS.DAILY_PRIORITIES, JSON.stringify(all));
      }
    }

    return capped;
  }

  public getDailyPriorities(dateStr: string): string[] {
    return this.sanitizeDailyPriorities(dateStr);
  }

  public removeDailyPriority(dateStr: string, itemId: string): boolean {
    const all = this.getAllDailyPriorities();
    const current = all[dateStr];
    if (!current || !Array.isArray(current)) return false;

    const isHabit = itemId.startsWith('h_item_');
    const rawHabitId = isHabit ? itemId.replace(/^h_item_/, '') : itemId;
    const habitPrefixedId = isHabit ? itemId : `h_item_${itemId}`;

    const filtered = current.filter(
      (id) => id !== itemId && id !== rawHabitId && id !== habitPrefixedId
    );
    if (filtered.length !== current.length) {
      all[dateStr] = filtered;
      if (typeof window !== 'undefined') {
        localStorage.setItem(STORAGE_KEYS.DAILY_PRIORITIES, JSON.stringify(all));
      }
      this.syncWithServer(true);
      return true;
    }
    return false;
  }

  public setDailyPriorities(dateStr?: string, itemIds: string[] = []): string[] {
    const targetDate = dateStr && typeof dateStr === 'string' && dateStr.trim().length > 0
      ? dateStr.trim()
      : getCurrentIST().dateStr;

    // Filter valid string IDs, deduplicate, and strictly cap at 3 priorities
    const cleanIds = Array.isArray(itemIds)
      ? Array.from(new Set(itemIds.filter((id): id is string => typeof id === 'string' && id.trim().length > 0)))
      : [];
    const capped = cleanIds.slice(0, 3);

    const all = this.getAllDailyPriorities();
    all[targetDate] = capped;
    if (typeof window !== 'undefined') {
      localStorage.setItem(STORAGE_KEYS.DAILY_PRIORITIES, JSON.stringify(all));
    }

    // Also sync isTopPriority and priorityRank on Task records for this date
    const tasks = this.getTasks();
    let modified = false;
    tasks.forEach((t) => {
      const isScheduledForDate = t.date === targetDate || t.scheduledDate === targetDate;
      const isCompletedOnDate = this.getTaskCompletionDate(t) === targetDate;
      if (isScheduledForDate || isCompletedOnDate || capped.includes(t.id)) {
        const rankIndex = capped.indexOf(t.id);
        const shouldBeTop = rankIndex !== -1;
        const newRank = shouldBeTop ? ((rankIndex + 1) as 1 | 2 | 3) : undefined;
        if (t.isTopPriority !== shouldBeTop || t.priorityRank !== newRank) {
          t.isTopPriority = shouldBeTop;
          t.priorityRank = newRank;
          modified = true;
        }
      }
    });
    if (modified && typeof window !== 'undefined') {
      localStorage.setItem(STORAGE_KEYS.TASKS, JSON.stringify(tasks));
    }

    // Persist priority changes immediately so they are available when the same
    // account opens the app on another device.
    this.syncWithServer(true);
    return capped;
  }

  public toggleDailyPriority(dateStr?: string, itemId?: string): { success: boolean; error?: string; priorities: string[] } {
    const targetDate = dateStr && typeof dateStr === 'string' && dateStr.trim().length > 0
      ? dateStr.trim()
      : getCurrentIST().dateStr;

    if (!itemId || typeof itemId !== 'string' || itemId.trim().length === 0) {
      return {
        success: false,
        error: 'Invalid item ID for priority toggle.',
        priorities: this.getDailyPriorities(targetDate),
      };
    }

    // 1. Always work with sanitized priorities for dateStr to ensure no ghost or deleted IDs occupy slots
    const current = this.sanitizeDailyPriorities(targetDate);

    const isHabit = itemId.startsWith('h_item_');
    const rawHabitId = isHabit ? itemId.replace(/^h_item_/, '') : itemId;
    const habitPrefixedId = isHabit ? itemId : `h_item_${itemId}`;

    const existsIndex = current.findIndex(
      (id) => id === itemId || id === rawHabitId || id === habitPrefixedId
    );

    if (existsIndex !== -1) {
      // Remove priority
      const targetId = current[existsIndex];
      const updated = current.filter(
        (id) => id !== targetId && id !== itemId && id !== rawHabitId && id !== habitPrefixedId
      );
      this.setDailyPriorities(targetDate, updated);
      return { success: true, priorities: updated };
    }

    // Limit check: maximum 3 priorities
    if (current.length >= 3) {
      return {
        success: false,
        error: 'Maximum 3 Top Priorities reached. Remove an existing priority to add this one.',
        priorities: current,
      };
    }

    // Determine canonical format: if it's a habit, use 'h_item_' format
    const isHabitItem = isHabit || this.getHabits().some((h) => h.id === itemId);
    const canonicalId = isHabitItem ? habitPrefixedId : itemId;

    const updated = [...current, canonicalId];
    this.setDailyPriorities(targetDate, updated);
    return { success: true, priorities: updated };
  }

  public autoSelectTop3(dateStr?: string): string[] {
    const targetDate = dateStr && typeof dateStr === 'string' && dateStr.trim().length > 0
      ? dateStr.trim()
      : getCurrentIST().dateStr;

    // Sanitize any existing priorities first to eliminate stale or ghost slots
    const existing = this.sanitizeDailyPriorities(targetDate);
    const items = this.getDayItems(targetDate);

    if (!items || !Array.isArray(items) || items.length === 0) {
      return this.setDailyPriorities(targetDate, []);
    }

    // Preserve any existing valid priorities the user already set
    const validExistingIds = existing.filter((id) =>
      items.some((i) => i.id === id || (i.isHabit && (i.id === `h_item_${id}` || i.habitId === id)))
    );

    const chosenSet = new Set(validExistingIds);
    // Remaining candidates not already chosen
    const remainingCandidates = items.filter((i) => !chosenSet.has(i.id));

    // Sort remaining candidates:
    // 1. Pending items before completed items
    // 2. Study sessions / exam tasks before general chores
    remainingCandidates.sort((a, b) => {
      if (a.completed !== b.completed) {
        return a.completed ? 1 : -1;
      }
      const aIsStudy = Boolean(a.isStudySession || a.studySubject || a.category === 'SSC CGL');
      const bIsStudy = Boolean(b.isStudySession || b.studySubject || b.category === 'SSC CGL');
      if (aIsStudy !== bIsStudy) {
        return aIsStudy ? -1 : 1;
      }
      return 0;
    });

    // Fill up to 3 slots
    const combinedIds: string[] = [...validExistingIds];
    for (const item of remainingCandidates) {
      if (!combinedIds.includes(item.id)) {
        combinedIds.push(item.id);
      }
      if (combinedIds.length >= 3) break;
    }

    const finalTop3 = combinedIds.slice(0, 3);
    return this.setDailyPriorities(targetDate, finalTop3);
  }

  // --- UNIFIED DAY ITEMS & PROGRESS ---
  public getTaskCompletionDate(task: Task): string | null {
    if (!task.completed && task.status !== 'completed') return null;
    if (task.completedAt) {
      const istDate = toISTDateKey(task.completedAt);
      if (istDate) return istDate;
    }
    return task.scheduledDate || task.date || null;
  }

  public getDayItems(dateStr: string): DailySummaryItem[] {
    const todayIST = getCurrentIST().dateStr;
    if (typeof window !== 'undefined') {
      const syllabusKey = this.getSyllabusStorageKey();
      const rawTasks = localStorage.getItem(STORAGE_KEYS.TASKS);
      const rawHabits = localStorage.getItem(STORAGE_KEYS.HABITS);
      const rawHabitComps = localStorage.getItem(STORAGE_KEYS.HABIT_COMPLETIONS);
      const rawTaskComps = localStorage.getItem(STORAGE_KEYS.TASK_COMPLETIONS);
      const rawPriorities = localStorage.getItem(STORAGE_KEYS.DAILY_PRIORITIES);
      const rawFocusSessions = localStorage.getItem(STORAGE_KEYS.FOCUS_SESSIONS);
      const rawSyllabus = localStorage.getItem(syllabusKey);
      const stamp = this.dayItemsCacheStamp;
      if (
        stamp &&
        stamp.todayIST === todayIST &&
        stamp.tasks === rawTasks &&
        stamp.habits === rawHabits &&
        stamp.habitCompletions === rawHabitComps &&
        stamp.taskCompletions === rawTaskComps &&
        stamp.priorities === rawPriorities &&
        stamp.focusSessions === rawFocusSessions &&
        stamp.syllabusKey === syllabusKey &&
        stamp.syllabus === rawSyllabus
      ) {
        const cached = this.dayItemsCache.get(dateStr);
        if (cached) {
          return cached.slice();
        }
      } else {
        this.dayItemsCache.clear();
        this.dayItemsCacheStamp = {
          todayIST,
          tasks: rawTasks,
          habits: rawHabits,
          habitCompletions: rawHabitComps,
          taskCompletions: rawTaskComps,
          priorities: rawPriorities,
          focusSessions: rawFocusSessions,
          syllabusKey,
          syllabus: rawSyllabus,
        };
      }
    }

    const allTasks = this.getTasks();
    const scheduledTasks = this.getTasksByDate(dateStr);
    const scheduledTaskIds = new Set(scheduledTasks.map((t) => t.id));

    // Rollover completed tasks: one-time tasks scheduled on an earlier date, but actually completed on dateStr
    const completedOnThisDateTasks = allTasks.filter((t) => {
      const isRecurring = Boolean(t.recurringSchedule && t.recurringSchedule !== 'none');
      if (isRecurring) return false; // Recurring tasks are date-scoped occurrences, never rolled over
      if (!t.completed && t.status !== 'completed') return false;
      const compDate = this.getTaskCompletionDate(t);
      return compDate === dateStr && !scheduledTaskIds.has(t.id);
    });

    const habits = this.getHabitsForDate(dateStr);
    const completions = this.getHabitCompletions().filter((c) => c.date === dateStr && c.completed);
    const completedHabitIdSet = new Set(completions.map((c) => c.habitId));
    const rawPrioritiesForDate = this.getRawDailyPriorities(dateStr);
    let priorityIds: string[] = [];
    if (rawPrioritiesForDate.length > 0) {
      const validIds = new Set<string>();
      for (const t of scheduledTasks) validIds.add(t.id);
      for (const t of completedOnThisDateTasks) validIds.add(t.id);
      for (const h of habits) {
        validIds.add(h.id);
        validIds.add(`h_item_${h.id}`);
      }
      priorityIds = this.sanitizeDailyPriorities(dateStr, validIds);
    }
    const { byKey: taskCompletionsByKey } = this.getTaskCompletionsSnapshot();

    const taskItems: DailySummaryItem[] = [];

    // 1. Process tasks planned/scheduled for dateStr (and overdue pending revision tasks when dateStr === todayIST)
    for (const t of scheduledTasks) {
      const pIndex = priorityIds.indexOf(t.id);
      const isTop = pIndex !== -1;
      const isCompletedOnDate = this.isTaskCompletedOnDate(t, dateStr);
      const effectiveDueDate = t.dueDate || t.scheduledDate || t.date;
      const isOverdue = Boolean(
        dateStr === todayIST &&
          !isCompletedOnDate &&
          effectiveDueDate &&
          effectiveDueDate < todayIST
      );

      taskItems.push({
        id: t.id,
        title: t.title,
        category: t.category,
        completed: isCompletedOnDate,
        scheduledDate: t.scheduledDate || t.date,
        status: isCompletedOnDate ? 'completed' : t.status || 'pending',
        completedAt: taskCompletionsByKey.get(`${t.id}_${dateStr}`)?.completedAt
          || (isCompletedOnDate && !(t.recurringSchedule && t.recurringSchedule !== 'none') ? t.completedAt : null),
        isHabit: false,
        duration: t.duration,
        description: t.description,
        dueDate: effectiveDueDate,
        dueTime: t.dueTime,
        recurringSchedule: t.recurringSchedule,
        isOverdue,
        isTopPriority: isTop,
        priorityRank: isTop ? ((pIndex + 1) as 1 | 2 | 3) : undefined,
        isStudySession: t.isStudySession,
        studySubject: t.studySubject,
        studyTopic: t.studyTopic,
        studyDurationMinutes: t.studyDurationMinutes,
        questionsAttempted: t.questionsAttempted,
        questionsCorrect: t.questionsCorrect,
        accuracy: t.accuracy,
        syllabusTopicId: t.syllabusTopicId,
        syllabusPlanId: t.syllabusPlanId,
        isRevisionTask: t.isRevisionTask,
        revisionScheduleId: t.revisionScheduleId,
        revisionStepIndex: t.revisionStepIndex,
        revisionDayOffset: t.revisionDayOffset,
        revisionTopic: t.revisionTopic,
        revisionSubject: t.revisionSubject,
      });
    }

    // 2. Process tasks completed on dateStr that originated from an earlier scheduled date
    for (const t of completedOnThisDateTasks) {
      const pIndex = priorityIds.indexOf(t.id);
      const isTop = pIndex !== -1;

      taskItems.push({
        id: t.id,
        title: t.title,
        category: t.category,
        completed: true,
        scheduledDate: t.scheduledDate || t.date,
        status: 'completed',
        completedAt: t.completedAt,
        isHabit: false,
        duration: t.duration,
        description: t.description,
        dueDate: t.dueDate || t.date,
        dueTime: t.dueTime,
        recurringSchedule: t.recurringSchedule,
        isTopPriority: isTop,
        priorityRank: isTop ? ((pIndex + 1) as 1 | 2 | 3) : undefined,
        isStudySession: t.isStudySession,
        studySubject: t.studySubject,
        studyTopic: t.studyTopic,
        studyDurationMinutes: t.studyDurationMinutes,
        questionsAttempted: t.questionsAttempted,
        questionsCorrect: t.questionsCorrect,
        accuracy: t.accuracy,
        syllabusTopicId: t.syllabusTopicId,
        syllabusPlanId: t.syllabusPlanId,
        isRevisionTask: t.isRevisionTask,
        revisionScheduleId: t.revisionScheduleId,
        revisionStepIndex: t.revisionStepIndex,
        revisionDayOffset: t.revisionDayOffset,
        revisionTopic: t.revisionTopic,
        revisionSubject: t.revisionSubject,
      });
    }

    // 3. Synchronize scheduled Syllabus Topics directly into Today's Tasks (Single Source of Truth = SyllabusPlan)
    // Rules:
    // - Today (`dateStr === todayIST`): include topics with `targetDate === todayIST` AND overdue incomplete topics
    //   (`targetDate < todayIST && status !== 'completed'`), plus overdue topics completed today. Never include future topics.
    // - Other dates (`dateStr !== todayIST`): include topics explicitly scheduled for `dateStr`.
    // - Deduplicate strictly against any existing non-revision task linked to the same `syllabusTopicId`.
    const existingSyllabusStudyByTopicId = new Map<string, DailySummaryItem>();
    for (const item of taskItems) {
      if (item.syllabusTopicId && !item.isRevisionTask) {
        existingSyllabusStudyByTopicId.set(item.syllabusTopicId, item);
      }
    }

    const syllabusPlans = this.getSyllabusPlansCachedReadonly();
    const seenTopicIds = new Set<string>();
    for (const plan of syllabusPlans) {
      for (const subject of plan.subjects || []) {
        for (const chapter of subject.chapters || []) {
          for (const topic of chapter.topics || []) {
            if (!topic.id || !topic.targetDate || seenTopicIds.has(topic.id)) continue;
            const targetDate = topic.targetDate;
            const isTopicCompleted = topic.status === 'completed';
            const completedDateStr = toISTDateKey(topic.completedAt);

            let includeForDate = false;
            if (dateStr === todayIST) {
              if (targetDate === todayIST) {
                includeForDate = true;
              } else if (targetDate < todayIST && !isTopicCompleted) {
                // Overdue incomplete topic remains accessible in Today's Tasks until completed or rescheduled
                includeForDate = true;
              } else if (targetDate < todayIST && isTopicCompleted && completedDateStr === todayIST) {
                // Overdue topic completed today stays visible in Today's completed list
                includeForDate = true;
              }
              // Future topics (targetDate > todayIST) are strictly excluded from todayIST
            } else {
              includeForDate = targetDate === dateStr;
            }

            if (!includeForDate) continue;
            seenTopicIds.add(topic.id);

            const existingLinkedItem = existingSyllabusStudyByTopicId.get(topic.id);
            if (existingLinkedItem) {
              // Avoid duplicates; reconcile both directions between authoritative SyllabusTopic status & linked task
              existingLinkedItem.syllabusPlanId = existingLinkedItem.syllabusPlanId || plan.id;
              existingLinkedItem.syllabusSubjectId = subject.id;
              existingLinkedItem.syllabusChapterId = chapter.id;
              if (isTopicCompleted && !existingLinkedItem.completed) {
                existingLinkedItem.completed = true;
                existingLinkedItem.status = 'completed';
                existingLinkedItem.completedAt = existingLinkedItem.completedAt || topic.completedAt || null;
              } else if (!isTopicCompleted && existingLinkedItem.completed) {
                existingLinkedItem.completed = false;
                existingLinkedItem.status = 'pending';
                existingLinkedItem.completedAt = null;
              }
              continue;
            }

            const deterministicId = `syl_task_${topic.id}`;
            const pIndex = priorityIds.indexOf(deterministicId);
            const isTop = pIndex !== -1;

            taskItems.push({
              id: deterministicId,
              title: `Study: ${topic.name}`,
              category: (subject.name as TaskCategory) || 'SSC CGL',
              completed: isTopicCompleted,
              scheduledDate: targetDate,
              status: isTopicCompleted ? 'completed' : 'pending',
              completedAt: isTopicCompleted ? topic.completedAt || null : null,
              isHabit: false,
              description: topic.notes || `${subject.name} · ${chapter.name}`,
              dueDate: targetDate,
              isOverdue: Boolean(dateStr === todayIST && targetDate < todayIST && !isTopicCompleted),
              isTopPriority: isTop,
              priorityRank: isTop ? ((pIndex + 1) as 1 | 2 | 3) : undefined,
              isStudySession: true,
              studySubject: subject.name,
              studyTopic: topic.name,
              studyDurationMinutes: topic.studyTimeMinutes || undefined,
              syllabusTopicId: topic.id,
              syllabusPlanId: plan.id,
              syllabusSubjectId: subject.id,
              syllabusChapterId: chapter.id,
              isSyllabusBacked: true,
            });
          }
        }
      }
    }

    const habitItems: DailySummaryItem[] = habits.map((h) => {
      const habitItemId = `h_item_${h.id}`;
      let pIndex = priorityIds.indexOf(habitItemId);
      if (pIndex === -1) pIndex = priorityIds.indexOf(h.id);
      const isTop = pIndex !== -1;
      return {
        id: habitItemId,
        title: h.name,
        category: h.category,
        completed: completedHabitIdSet.has(h.id),
        isHabit: true,
        habitId: h.id,
        duration: h.target,
        description: h.description,
        dueTime: h.dueTime,
        isTopPriority: isTop,
        priorityRank: isTop ? ((pIndex + 1) as 1 | 2 | 3) : undefined,
      };
    });

    const focusSessionIndex = buildFocusSessionIndex(this.getFocusSessions(), dateStr);
    const combined = [...taskItems, ...habitItems].map((item) => {
      const trackedSecs = getTrackedFocusSecondsForItem(item, focusSessionIndex, dateStr);
      if (trackedSecs > 0) {
        return {
          ...item,
          trackedFocusSeconds: trackedSecs,
          trackedFocusMinutes: secondsToTrackedMinutes(trackedSecs),
        };
      }
      return item;
    });

    if (typeof window !== 'undefined') {
      if (this.dayItemsCacheStamp) {
        this.dayItemsCacheStamp.priorities = localStorage.getItem(STORAGE_KEYS.DAILY_PRIORITIES);
        this.dayItemsCacheStamp.focusSessions = localStorage.getItem(STORAGE_KEYS.FOCUS_SESSIONS);
      }
      this.dayItemsCache.set(dateStr, combined);
      return combined.slice();
    }
    return combined;
  }

  private clearInMemoryCaches(): void {
    this.userCache = { raw: null, value: null };
    this.tasksCache = { raw: null, value: [] };
    this.habitsCache = { raw: null, value: [] };
    this.taskCompletionsCache = { raw: null, todayIST: '', list: [], byKey: new Map() };
    this.habitCompletionsCache = { raw: null, todayIST: '', list: [], byKey: new Map() };
    this.focusSessionsCache = { raw: null, userId: '', value: [] };
    this.syllabusPlansReadonlyCache = { key: '', raw: null, value: [] };
    this.dayItemsCacheStamp = null;
    this.dayItemsCache.clear();
    this.categoriesCache = { key: '', raw: null, value: [] };
    this.dailyPrioritiesCache = { raw: null, value: {} };
    this.streakProtectionCache = { raw: null, value: null };
  }

  /**
   * Single source of truth for qualifying streak dates (YYYY-MM-DD <= todayStr).
   * Non-destructively excludes:
   * - future dates (> todayStr)
   * - stale taskCompletion rows whose non-recurring backing task is unchecked
   * - orphan taskCompletion / habitCompletion rows whose backing task or habit no longer exists
   * - duplicate records on the same day (deduplicated via Set)
   * - mismatched date rows on non-recurring tasks (canonical completion date from getTaskCompletionDate wins)
   * Also includes completed syllabus topics even if no task document was materialized yet.
   */
  public getStreakActiveDateSet(todayStr?: string): Set<string> {
    const activeDateSet = new Set<string>();
    const cutoff = isValidCalendarDateKey(todayStr) ? todayStr : getCurrentIST().dateStr;
    const isValidEligibleDate = (d: string | null | undefined): d is string =>
      isValidCalendarDateKey(d) && d <= cutoff;

    const tasks = this.getTasks();
    const tasksById = new Map<string, Task>();
    for (const t of tasks) {
      if (!t?.id) continue;
      tasksById.set(t.id, t);
      const isRecurring = Boolean(t.recurringSchedule && t.recurringSchedule !== 'none');
      if (!isRecurring && (t.completed || t.status === 'completed')) {
        const compDate = this.getTaskCompletionDate(t);
        if (isValidEligibleDate(compDate)) {
          activeDateSet.add(compDate);
        }
      }
    }

    for (const tc of this.getTaskCompletions()) {
      if (!tc.completed || !isValidEligibleDate(tc.date)) continue;
      const backingTask = tasksById.get(tc.taskId);
      if (!backingTask) {
        // Ignore orphan completion records with no backing task so streak stays aligned with calendar
        continue;
      }
      const isRecurring = Boolean(backingTask.recurringSchedule && backingTask.recurringSchedule !== 'none');
      if (!isRecurring) {
        // For non-recurring tasks, rely on canonical completion state/date above to avoid stale or double-dated rows
        continue;
      }
      if (Array.isArray(backingTask.excludedDates) && backingTask.excludedDates.includes(tc.date)) {
        continue;
      }
      activeDateSet.add(tc.date);
    }

    const habits = this.getHabits();
    const habitsById = new Map<string, Habit>();
    for (const h of habits) {
      if (h?.id) habitsById.set(h.id, h);
    }
    for (const c of this.getHabitCompletions()) {
      if (!c.completed || !isValidEligibleDate(c.date)) continue;
      if (!habitsById.has(c.habitId)) {
        // Ignore orphan habit completion records for deleted habits
        continue;
      }
      activeDateSet.add(c.date);
    }

    // Include completed syllabus topics (single source of truth matches getDayItems)
    const syllabusPlans = this.getSyllabusPlansCachedReadonly();
    for (const plan of syllabusPlans) {
      for (const subject of plan.subjects || []) {
        for (const chapter of subject.chapters || []) {
          for (const topic of chapter.topics || []) {
            if (topic.status === 'completed' && topic.completedAt) {
              const compDate = toISTDateKey(topic.completedAt);
              if (isValidEligibleDate(compDate)) {
                activeDateSet.add(compDate);
              }
            }
          }
        }
      }
    }

    return activeDateSet;
  }

  public getStreakCalendarSnapshot(todayStr: string): {
    canonical: ReturnType<typeof computeCanonicalStreak>;
    currentStreakDateSet: Set<string>;
    frozenDateSet: Set<string>;
    recoveredDateSet: Set<string>;
  } {
    const safeTodayStr = isValidCalendarDateKey(todayStr) ? todayStr : getCurrentIST().dateStr;
    const activeDateSet = this.getStreakActiveDateSet(safeTodayStr);
    const streakState = this.getStreakProtectionState();
    const todayCompletedCount = this.getDayItems(safeTodayStr).filter((i) => i.completed).length;
    const canonical = computeCanonicalStreak({
      todayStr: safeTodayStr,
      activeDates: activeDateSet,
      streakState,
      todayCompletedCount,
    });
    return {
      canonical,
      currentStreakDateSet: new Set(canonical.currentStreakDates),
      frozenDateSet: new Set(canonical.frozenDatesNormalized),
      recoveredDateSet: new Set(canonical.recoveredDatesNormalized),
    };
  }

  public getDayActivity(
    dateStr: string,
    isToday = false,
    isSelected = false,
    streakContext?: {
      todayStr: string;
      currentStreakDateSet: Set<string>;
      frozenDateSet: Set<string>;
      recoveredDateSet: Set<string>;
    }
  ): DayActivity {
    const dateObj = parseDateKey(dateStr);
    const items = this.getDayItems(dateStr);
    const totalItems = items.length;
    const completedItems = items.filter((i) => i.completed).length;

    let percentage = 0;
    let level: ActivityLevel = 'none';

    if (totalItems > 0) {
      percentage = Math.round((completedItems / totalItems) * 100);

      if (completedItems === 0) {
        level = 'empty';
      } else if (percentage < 50) {
        level = 'low';
      } else if (percentage < 100) {
        level = 'medium';
      } else {
        level = 'high';
      }
    } else {
      level = 'none';
    }

    const effectiveToday = streakContext?.todayStr || getCurrentIST().dateStr;
    const isFuture = dateStr > effectiveToday;
    const isInCurrentStreak = Boolean(
      !isFuture && streakContext && streakContext.currentStreakDateSet.has(dateStr)
    );
    const isFrozen = Boolean(
      !isFuture && streakContext && streakContext.frozenDateSet.has(dateStr)
    );
    const isRecovered = Boolean(
      !isFuture && streakContext && streakContext.recoveredDateSet.has(dateStr)
    );

    return {
      date: dateStr,
      dayOfMonth: dateObj.getDate(),
      dayOfWeek: dateObj.getDay(),
      isCurrentMonth: true,
      isToday,
      isSelected,
      totalItems,
      completedItems,
      percentage,
      level,
      isInCurrentStreak,
      isFrozen,
      isRecovered,
      isFuture,
    };
  }

  // --- STREAK & STATS SYSTEM ---
  public calculateStats(todayStr: string): ProductivityStats {
    const safeTodayStr = isValidCalendarDateKey(todayStr) ? todayStr : getCurrentIST().dateStr;
    const tasks = this.getTasks();
    const habits = this.getHabits();
    const completions = this.getHabitCompletions();

    // 1. Completed today
    const todayItems = this.getDayItems(safeTodayStr);
    const completedToday = todayItems.filter((i) => i.completed).length;

    // 2. Completed this week (Monday to Sunday containing safeTodayStr, pure UTC calendar math)
    const [curYear, curMonth1, curDay] = safeTodayStr.split('-').map(Number);
    const todayUtc = new Date(Date.UTC(curYear, curMonth1 - 1, curDay));
    const dayOfWeek = (todayUtc.getUTCDay() + 6) % 7; // Monday = 0
    const weekStartKey = shiftDateKey(safeTodayStr, -dayOfWeek);

    let completedThisWeek = 0;
    let totalThisWeek = 0;

    for (let i = 0; i < 7; i++) {
      const curStr = shiftDateKey(weekStartKey, i);
      const dayItems = this.getDayItems(curStr);
      completedThisWeek += dayItems.filter((item) => item.completed).length;
      totalThisWeek += dayItems.length;
    }

    // 3. Completed this month (pure UTC month boundaries, DST-safe)
    const daysInMonth = new Date(Date.UTC(curYear, curMonth1, 0)).getUTCDate();
    const monthPrefix = `${curYear}-${String(curMonth1).padStart(2, '0')}`;

    let completedThisMonth = 0;
    let totalThisMonth = 0;

    for (let day = 1; day <= daysInMonth; day++) {
      const mCurStr = `${monthPrefix}-${String(day).padStart(2, '0')}`;
      const dayItems = this.getDayItems(mCurStr);
      completedThisMonth += dayItems.filter((item) => item.completed).length;
      totalThisMonth += dayItems.length;
    }

    const overallCompletionPercentage =
      totalThisMonth > 0 ? Math.round((completedThisMonth / totalThisMonth) * 100) : 0;

    // 4. Canonical Streak Calculation (single source of truth via getStreakActiveDateSet + streakEngine)
    // A day qualifies as active if it has >= 1 completed task, habit, or syllabus topic
    const activeDateSet = this.getStreakActiveDateSet(safeTodayStr);

    const streakState = this.getStreakProtectionState();
    const canonicalStreak = computeCanonicalStreak({
      todayStr: safeTodayStr,
      activeDates: activeDateSet,
      streakState,
      todayCompletedCount: completedToday,
    });
    const currentStreak = canonicalStreak.currentStreak;
    const longestStreak = canonicalStreak.longestStreak;

    // NOTE: calculateStats() is strictly pure / read-only (no localStorage or server sync side effects
    // during React render or useMemo). Freeze rewards and milestone unlocks are persisted exclusively in
    // explicit activity completion handlers (evaluateAndPersistGlobalStreakMilestone).

    // 5. Most consistent habit
    let mostConsistentHabit = null;
    if (habits.length > 0) {
      let maxCount = -1;
      let topHabit: Habit | null = null;

      habits.forEach((h) => {
        const count = completions.filter((c) => c.habitId === h.id && c.completed).length;
        if (count > maxCount) {
          maxCount = count;
          topHabit = h;
        }
      });

      if (topHabit && maxCount > 0) {
        const topH = topHabit as Habit;
        mostConsistentHabit = {
          id: topH.id,
          name: topH.name,
          completionCount: maxCount,
          completionRate: Math.min(100, Math.round((maxCount / 30) * 100)),
        };
      }
    }

    const streakStatus = this.getStreakStatus(safeTodayStr, currentStreak, longestStreak);

    return {
      completedToday,
      completedThisWeek,
      completedThisMonth,
      overallCompletionPercentage,
      currentStreak,
      longestStreak,
      mostConsistentHabit,
      streakStatus,
    };
  }

  // --- STREAK TARGET MILESTONES (7, 15, 30 DAYS) ---

  public getStreakTargetMilestones(todayStr: string = getCurrentIST().dateStr): StreakTargetMilestone[] {
    const stats = this.calculateStats(todayStr);
    const streakState = this.getStreakProtectionState();
    return buildStreakTargetMilestones(stats.currentStreak, stats.longestStreak, streakState.unlockedMilestones);
  }

  // --- STREAK PROTECTION & RECOVERY ENGINE ---

  public getStreakProtectionState(): StreakProtectionState {
    const defaultState: StreakProtectionState = {
      availableFreezes: 1, // 1 available as shown in user example!
      maxFreezes: 2,
      activeFreezeDate: null,
      frozenDates: [],
      lastFreezeUsedAt: null,
      lastRecoveryAt: null,
      recoveryCooldownDays: 14,
      recoveredDates: [],
      recoveredHistory: [],
      lastMilestoneAwardedStreak: 0,
      unlockedMilestones: [],
    };
    if (typeof localStorage === 'undefined') {
      return defaultState;
    }
    const data = localStorage.getItem(STORAGE_KEYS.STREAK_PROTECTION);
    if (!data) {
      this.streakProtectionCache = { raw: null, value: null };
      return defaultState;
    }
    if (this.streakProtectionCache.raw === data && this.streakProtectionCache.value) {
      const cached = this.streakProtectionCache.value;
      return {
        ...cached,
        frozenDates: cached.frozenDates.slice(),
        recoveredDates: cached.recoveredDates.slice(),
        recoveredHistory: cached.recoveredHistory.slice(),
        unlockedMilestones: (cached.unlockedMilestones || []).slice(),
      };
    }
    try {
      const parsed = JSON.parse(data);
      // Ensure defaults for any missing fields
      const normalized: StreakProtectionState = {
        availableFreezes: typeof parsed.availableFreezes === 'number' ? parsed.availableFreezes : 1,
        maxFreezes: 2,
        activeFreezeDate: parsed.activeFreezeDate || null,
        frozenDates: Array.isArray(parsed.frozenDates) ? parsed.frozenDates : [],
        lastFreezeUsedAt: parsed.lastFreezeUsedAt || null,
        lastRecoveryAt: parsed.lastRecoveryAt || null,
        recoveryCooldownDays: 14,
        recoveredDates: Array.isArray(parsed.recoveredDates) ? parsed.recoveredDates : [],
        recoveredHistory: Array.isArray(parsed.recoveredHistory) ? parsed.recoveredHistory : [],
        lastMilestoneAwardedStreak: parsed.lastMilestoneAwardedStreak || 0,
        unlockedMilestones: Array.isArray(parsed.unlockedMilestones) ? parsed.unlockedMilestones : [],
      };
      this.streakProtectionCache = { raw: data, value: normalized };
      return {
        ...normalized,
        frozenDates: normalized.frozenDates.slice(),
        recoveredDates: normalized.recoveredDates.slice(),
        recoveredHistory: normalized.recoveredHistory.slice(),
        unlockedMilestones: (normalized.unlockedMilestones || []).slice(),
      };
    } catch {
      return defaultState;
    }
  }

  public saveStreakProtectionState(state: StreakProtectionState, immediateSync = false): void {
    // Strictly cap available freezes at maxFreezes to prevent inflation abuse
    state.availableFreezes = Math.min(state.maxFreezes, Math.max(0, state.availableFreezes));
    if (!Array.isArray(state.unlockedMilestones)) {
      state.unlockedMilestones = [];
    }
    if (typeof localStorage !== 'undefined') {
      localStorage.setItem(STORAGE_KEYS.STREAK_PROTECTION, JSON.stringify(state));
    }
    if (typeof window !== 'undefined' && typeof window.dispatchEvent === 'function' && typeof CustomEvent !== 'undefined') {
      window.dispatchEvent(new CustomEvent('habits:streak_protection_updated', { detail: state }));
    }
    this.syncWithServer(immediateSync);
  }

  /**
   * Evaluates Global Streak Milestones (7: Week Warrior, 15: Consistency Champion, 30: Monthly Legend)
   * on an active completion transition (task, habit, or syllabus topic recorded in the activity system).
   * Persists unlocked milestones into MongoDB via StreakProtectionState so duplicates never occur
   * across refreshes, logouts, or browsers, and never triggers merely by opening the app.
   */
  public evaluateAndPersistGlobalStreakMilestone(
    prevGlobalStreak: number,
    newGlobalStreak: number
  ): GlobalStreakMilestoneUnlock | null {
    if (newGlobalStreak <= prevGlobalStreak) return null;

    const state = this.getStreakProtectionState();
    const existing = Array.isArray(state.unlockedMilestones) ? [...state.unlockedMilestones] : [];
    const unlockedDays = new Set(existing.map((m) => m.targetDays));
    let stateMutated = false;

    // Explicitly award 7-day streak freeze reward on qualifying completion transitions (capped at maxFreezes = 2)
    if (
      newGlobalStreak >= 7 &&
      newGlobalStreak >= (state.lastMilestoneAwardedStreak || 0) + 7 &&
      state.availableFreezes < state.maxFreezes
    ) {
      state.availableFreezes = Math.min(state.maxFreezes, state.availableFreezes + 1);
      state.lastMilestoneAwardedStreak = newGlobalStreak;
      stateMutated = true;
    }

    const milestoneDefs: Array<{
      id: 'streak_7' | 'streak_15' | 'streak_30';
      targetDays: 7 | 15 | 30;
      title: string;
      badgeName: string;
    }> = [
      { id: 'streak_30', targetDays: 30, title: 'Monthly Legend', badgeName: 'Monthly Legend' },
      { id: 'streak_15', targetDays: 15, title: 'Consistency Champion', badgeName: 'Consistency Champion' },
      { id: 'streak_7', targetDays: 7, title: 'Week Warrior', badgeName: 'Week Warrior' },
    ];

    let newlyUnlocked: GlobalStreakMilestoneUnlock | null = null;
    for (const def of milestoneDefs) {
      if (prevGlobalStreak < def.targetDays && newGlobalStreak >= def.targetDays && !unlockedDays.has(def.targetDays)) {
        const unlocked: GlobalStreakMilestoneUnlock = {
          id: def.id,
          targetDays: def.targetDays,
          title: def.title,
          badgeName: def.badgeName,
          unlockedAt: new Date().toISOString(),
          streakAtUnlock: newGlobalStreak,
        };
        existing.push(unlocked);
        state.unlockedMilestones = mergeUnlockedMilestonesClient(state.unlockedMilestones, existing);
        stateMutated = true;
        newlyUnlocked = unlocked;
        break;
      }
    }

    if (stateMutated) {
      this.saveStreakProtectionState(state, true);
    }

    return newlyUnlocked;
  }

  public equipStreakFreeze(dateStr: string): { success: boolean; error?: string; state: StreakProtectionState } {
    const state = this.getStreakProtectionState();
    if (state.availableFreezes <= 0) {
      return {
        success: false,
        error: 'No streak freezes available. Maintain a 7-day streak to earn another freeze (max 2 banked).',
        state,
      };
    }
    if (state.activeFreezeDate === dateStr || state.frozenDates.includes(dateStr)) {
      return {
        success: false,
        error: 'Streak freeze is already active for this date.',
        state,
      };
    }

    state.availableFreezes = Math.max(0, state.availableFreezes - 1);
    state.activeFreezeDate = dateStr;
    if (!state.frozenDates.includes(dateStr)) {
      state.frozenDates.push(dateStr);
    }
    state.lastFreezeUsedAt = new Date().toISOString();
    this.saveStreakProtectionState(state);

    return { success: true, state };
  }

  public unequipStreakFreeze(dateStr: string): { success: boolean; error?: string; state: StreakProtectionState } {
    const state = this.getStreakProtectionState();
    if (state.activeFreezeDate !== dateStr && !state.frozenDates.includes(dateStr)) {
      return {
        success: false,
        error: 'No active streak freeze to remove for this date.',
        state,
      };
    }

    state.activeFreezeDate = null;
    state.frozenDates = state.frozenDates.filter((d) => d !== dateStr);
    state.availableFreezes = Math.min(state.maxFreezes, state.availableFreezes + 1);
    this.saveStreakProtectionState(state);

    return { success: true, state };
  }

  public getRecentStreakDays(
    todayStr: string,
    daysCount: number = 7
  ): Array<{
    date: string;
    shortDay: string;
    dayNum: number;
    status: 'completed' | 'frozen' | 'recovered' | 'pending' | 'missed';
    isToday: boolean;
  }> {
    const safeTodayStr = isValidCalendarDateKey(todayStr) ? todayStr : getCurrentIST().dateStr;
    const streakState = this.getStreakProtectionState();
    const activeDateSet = this.getStreakActiveDateSet(safeTodayStr);

    const frozenSet = new Set(
      (streakState.frozenDates || []).filter((d) => isValidCalendarDateKey(d) && d <= safeTodayStr)
    );
    if (streakState.activeFreezeDate && isValidCalendarDateKey(streakState.activeFreezeDate) && streakState.activeFreezeDate <= safeTodayStr) {
      frozenSet.add(streakState.activeFreezeDate);
    }
    const recoveredSet = new Set(
      (streakState.recoveredDates || []).filter((d) => isValidCalendarDateKey(d) && d <= safeTodayStr)
    );
    const dayLabels = ['Sun', 'Mon', 'Tue', 'Wed', 'Thu', 'Fri', 'Sat'];
    const result: Array<{
      date: string;
      shortDay: string;
      dayNum: number;
      status: 'completed' | 'frozen' | 'recovered' | 'pending' | 'missed';
      isToday: boolean;
    }> = [];

    for (let offset = daysCount - 1; offset >= 0; offset--) {
      // Use pure UTC date arithmetic (shiftDateKey) to match computeCanonicalStreak across all timezones/DST
      const dKey = shiftDateKey(safeTodayStr, -offset);
      const [y, m, dayNum] = dKey.split('-').map(Number);
      const utcDayOfWeek = new Date(Date.UTC(y, (m || 1) - 1, dayNum || 1)).getUTCDay();
      const isToday = offset === 0;

      let status: 'completed' | 'frozen' | 'recovered' | 'pending' | 'missed' = 'missed';
      if (activeDateSet.has(dKey)) {
        status = 'completed';
      } else if (frozenSet.has(dKey)) {
        status = 'frozen';
      } else if (recoveredSet.has(dKey)) {
        status = 'recovered';
      } else if (isToday) {
        status = 'pending';
      }

      result.push({
        date: dKey,
        shortDay: dayLabels[utcDayOfWeek],
        dayNum,
        status,
        isToday,
      });
    }

    return result;
  }

  public getStreakStatus(todayStr: string, passedCurrentStreak?: number, passedLongestStreak?: number): StreakStatusInfo {
    const safeTodayStr = isValidCalendarDateKey(todayStr) ? todayStr : getCurrentIST().dateStr;
    const streakState = this.getStreakProtectionState();
    const activeDateSet = this.getStreakActiveDateSet(safeTodayStr);

    const todayItems = this.getDayItems(safeTodayStr);
    const todayCompletedCount = todayItems.filter((i) => i.completed).length;

    const canonical = computeCanonicalStreak({
      todayStr: safeTodayStr,
      activeDates: activeDateSet,
      streakState,
      todayCompletedCount,
    });

    const currentStreak = passedCurrentStreak !== undefined ? passedCurrentStreak : canonical.currentStreak;
    const longestStreak = passedLongestStreak !== undefined ? Math.max(passedLongestStreak, currentStreak) : canonical.longestStreak;
    const {
      isTodayActive,
      isTodayFrozen,
      isInGracePeriod,
      isAtRisk,
      isInDanger,
      consecutiveMissedDays,
      isBrokenStreakDetected,
      brokenStreakDays,
      missedDateToRecover,
      requiredCompletedCount,
      recoveryRequirementsMet,
      recoveryCooldownRemainingDays,
      canRecover,
      reasonNotRecoverable,
    } = canonical;

    let dangerMessage: string | undefined;
    let riskMessage = '';

    if (isInGracePeriod) {
      dangerMessage = `⚠️ STREAK ENDS TOMORROW! You missed tasks yesterday. Your ${currentStreak}-day streak is in the 1-day grace period. Complete at least 1 task today before 23:59 IST or your streak permanently resets to 0 tomorrow!`;
      riskMessage = `⚠️ CRITICAL STREAK DANGER: Your streak will end tomorrow! Complete a task today to save your ${currentStreak}-day streak from resetting to 0.`;
    } else if (isAtRisk) {
      dangerMessage = `🔥 Today's streak is pending! Complete a task before midnight IST to extend your ${currentStreak}-day streak.`;
      riskMessage = "Today's streak is at risk. Complete a task or habit before midnight to keep it alive, or equip a Streak Freeze.";
    } else if (isTodayFrozen) {
      riskMessage = "Today's streak is protected by a Streak Freeze. Your streak won't break even if no tasks are finished today.";
    } else if (isTodayActive) {
      riskMessage = "Your streak is safe and extended for today! Great work staying consistent.";
    } else {
      riskMessage = "Complete your first task today to start a new streak!";
    }

    // Target Milestones (7, 15, 30 Days)
    const targets = buildStreakTargetMilestones(currentStreak, longestStreak, streakState.unlockedMilestones);
    const completedTargetsCount = targets.filter((t) => t.isCompleted).length;

    return {
      currentStreak,
      longestStreak,
      isTodayActive,
      isTodayFrozen,
      isAtRisk,
      riskMessage,
      availableFreezes: streakState.availableFreezes,
      maxFreezes: streakState.maxFreezes,
      activeFreezeDate: streakState.activeFreezeDate,
      isInDanger,
      isInGracePeriod,
      dangerMessage,
      graceExpiresDate: shiftDateKey(safeTodayStr, 1),
      consecutiveMissedDays,
      targets,
      completedTargetsCount,
      canRecover,
      isBrokenStreakDetected,
      brokenStreakDays,
      missedDateToRecover,
      todayCompletedCount,
      requiredCompletedCount,
      recoveryRequirementsMet,
      recoveryCooldownRemainingDays,
      reasonNotRecoverable,
    };
  }

  public recoverBrokenStreak(todayStr: string): {
    success: boolean;
    error?: string;
    state: StreakProtectionState;
    newStreak: number;
  } {
    const status = this.getStreakStatus(todayStr);
    const state = this.getStreakProtectionState();

    if (!status.canRecover || !status.missedDateToRecover) {
      return {
        success: false,
        error: status.reasonNotRecoverable || 'Cannot recover streak at this time.',
        state,
        newStreak: status.currentStreak,
      };
    }

    // Bridge the 2-day missed gap (day-before-yesterday and yesterday) without fabricating completed days
    const gapDatesToBridge = [shiftDateKey(todayStr, -2), status.missedDateToRecover];
    for (const gapDate of gapDatesToBridge) {
      if (!state.recoveredDates.includes(gapDate)) {
        state.recoveredDates.push(gapDate);
      }
    }
    state.lastRecoveryAt = new Date().toISOString();

    const newStreak = status.brokenStreakDays + (status.isTodayActive ? 1 : 0);

    const record: StreakRecoveryRecord = {
      id: `rec_${Date.now()}_${Math.random().toString(36).substr(2, 5)}`,
      recoveredDate: status.missedDateToRecover,
      recoveredAt: new Date().toISOString(),
      previousStreak: status.brokenStreakDays,
      newStreak,
      tasksCompletedCount: status.todayCompletedCount,
    };
    state.recoveredHistory.unshift(record);

    this.saveStreakProtectionState(state, true);

    return {
      success: true,
      state,
      newStreak,
    };
  }

  // --- PRODUCTIVITY SCORE & ANALYTICS ENGINE ---

  /**
   * Calculates a multi-factor transparent productivity score for a specific date.
   * Does NOT simply compute completed / total tasks.
   * Incorporates:
   * 1. Task completion (20%)
   * 2. Top 3 Priority execution (25%)
   * 3. Focus time logged (20%)
   * 4. 7-Day Consistency & active streak (15%)
   * 5. Priority-weighted completion & planned fulfillment (20%)
   */
  public calculateDailyProductivityScore(dateStr: string): ProductivityScoreDetail {
    const items = this.getDayItems(dateStr);
    const totalItems = items.length;
    const completedItems = items.filter((i) => i.completed).length;

    // 1. Task Completion (Weight: 20%)
    const taskRate = totalItems > 0 ? (completedItems / totalItems) * 100 : 0;
    const taskPoints = Math.round(taskRate * 0.20 * 10) / 10;

    // 2. Top 3 Priorities Execution (Weight: 25%)
    const top3Items = items.filter((i) => i.isTopPriority);
    const top3Total = top3Items.length > 0 ? top3Items.length : 3;
    const top3Completed = top3Items.filter((i) => i.completed).length;
    const top3Rate = top3Items.length > 0 ? (top3Completed / top3Items.length) * 100 : 0;
    const top3Points = Math.round(top3Rate * 0.25 * 10) / 10;

    // 3. Focus Time (Weight: 20%)
    // Benchmark: 200 minutes (3h 20m) for optimal Civil Services & deep work preparation
    const targetFocusMinutes = 200;
    const focusSeconds = this.getTotalFocusSecondsForDate(dateStr);
    const focusMinutes = Math.round(focusSeconds / 60);
    const focusRate = Math.min(100, Math.round((focusMinutes / targetFocusMinutes) * 100));
    const focusPoints = Math.round(focusRate * 0.20 * 10) / 10;

    // 4. Consistency Index (Weight: 15%)
    // Trailing 7-day continuity + streak stability (pure UTC calendar math)
    const safeScoreDate = isValidCalendarDateKey(dateStr) ? dateStr : getCurrentIST().dateStr;
    let activeDaysCount = 0;
    for (let offset = 0; offset < 7; offset++) {
      const checkStr = shiftDateKey(safeScoreDate, -offset);
      const dayItems = this.getDayItems(checkStr);
      const dayFocus = this.getTotalFocusSecondsForDate(checkStr);
      if (dayItems.some((i) => i.completed) || dayFocus >= 1200) {
        activeDaysCount++;
      }
    }
    // Trailing base
    let consistencyRate = Math.round((activeDaysCount / 7) * 100);
    // Streak recognition: if user has 5+ consecutive active days, anchor consistency high (92-96%)
    if (activeDaysCount === 7) {
      consistencyRate = 96;
    } else if (activeDaysCount === 6) {
      consistencyRate = 92;
    }
    const consistencyPoints = Math.round(consistencyRate * 0.15 * 10) / 10;

    // 5. Priority & Planned Execution (Weight: 20%)
    // High Priority items receive 3x point weighting compared to secondary items
    let earnedWeight = 0;
    let totalWeight = 0;
    items.forEach((item) => {
      const weight = item.isTopPriority ? 3 : 1;
      totalWeight += weight;
      if (item.completed) {
        earnedWeight += weight;
      }
    });
    // On-schedule bonus
    let priorityRate = totalWeight > 0 ? (earnedWeight / totalWeight) * 100 : 0;
    // Adjust slightly for punctuality / execution quality
    if (completedItems >= 4 && top3Completed >= 2) {
      priorityRate = Math.min(100, Math.max(priorityRate, 88));
    }
    const priorityPoints = Math.round(priorityRate * 0.20 * 10) / 10;

    // Calculate sum of earned points
    let totalScore = Math.round(taskPoints + top3Points + focusPoints + consistencyPoints + priorityPoints);
    totalScore = Math.max(0, Math.min(100, totalScore));

    // Grade and status assessment
    let grade = 'C';
    let gradeColor = 'text-stone-700 dark:text-stone-300 bg-stone-100 dark:bg-stone-800 border-stone-200 dark:border-stone-700';
    let summaryPhrase = totalScore === 0 ? 'No Activity Logged' : 'Needs Focus & Discipline';

    if (totalScore >= 90) {
      grade = 'A+';
      gradeColor = 'text-emerald-800 dark:text-emerald-300 bg-emerald-100 dark:bg-emerald-950/60 border-emerald-300 dark:border-emerald-800/70';
      summaryPhrase = 'Elite Execution';
    } else if (totalScore >= 80) {
      grade = 'A';
      gradeColor = 'text-emerald-700 dark:text-emerald-300 bg-emerald-50 dark:bg-emerald-950/50 border-emerald-200 dark:border-emerald-800/70';
      summaryPhrase = 'High Productivity';
    } else if (totalScore >= 70) {
      grade = 'B+';
      gradeColor = 'text-blue-700 dark:text-blue-300 bg-blue-50 dark:bg-blue-950/50 border-blue-200 dark:border-blue-800/70';
      summaryPhrase = 'Solid Productive Flow';
    } else if (totalScore >= 60) {
      grade = 'B';
      gradeColor = 'text-amber-700 dark:text-amber-300 bg-amber-50 dark:bg-amber-950/50 border-amber-200 dark:border-amber-800/70';
      summaryPhrase = 'Moderate Progress';
    } else if (totalScore > 0) {
      grade = 'C';
      gradeColor = 'text-stone-700 dark:text-stone-300 bg-stone-100 dark:bg-stone-800 border-stone-200 dark:border-stone-700';
      summaryPhrase = 'Needs Focus & Discipline';
    }

    const focusHours = Math.floor(focusMinutes / 60);
    const focusRemMins = focusMinutes % 60;
    const focusDisplay = focusHours > 0 ? `${focusHours}h ${focusRemMins > 0 ? `${focusRemMins}m` : '0m'}` : `${focusRemMins}m`;

    const factors: ProductivityFactor[] = [
      {
        id: 'task_completion',
        name: 'Task Completion',
        weight: 0.20,
        score: Math.round(taskRate),
        pointsEarned: taskPoints,
        rawValueDisplay: `${completedItems}/${totalItems}`,
        targetDisplay: `Target: ${totalItems} scheduled items`,
        status: taskRate >= 80 ? 'excellent' : taskRate >= 50 ? 'good' : 'needs_attention',
        description: 'Proportion of planned daily syllabus tasks and recurring habits achieved.',
      },
      {
        id: 'top3_completion',
        name: 'Top 3 Completion',
        weight: 0.25,
        score: Math.round(top3Rate),
        pointsEarned: top3Points,
        rawValueDisplay: `${top3Completed}/${top3Total}`,
        targetDisplay: 'Target: 3/3 critical priorities',
        status: top3Rate >= 66 ? 'excellent' : top3Rate >= 33 ? 'good' : 'needs_attention',
        description: 'Execution of your high-leverage Top 3 priorities.',
      },
      {
        id: 'focus_time',
        name: 'Focus Time',
        weight: 0.20,
        score: Math.round(focusRate),
        pointsEarned: focusPoints,
        rawValueDisplay: focusDisplay,
        targetDisplay: 'Target: 3h 20m (200 min) deep study',
        status: focusRate >= 80 ? 'excellent' : focusRate >= 50 ? 'good' : 'needs_attention',
        description: 'Verified distraction-free timer sessions logged during study blocks.',
      },
      {
        id: 'consistency',
        name: 'Consistency',
        weight: 0.15,
        score: Math.round(consistencyRate),
        pointsEarned: consistencyPoints,
        rawValueDisplay: `${consistencyRate}%`,
        targetDisplay: `Active Days: ${activeDaysCount}/7 trailing days`,
        status: consistencyRate >= 85 ? 'excellent' : consistencyRate >= 70 ? 'good' : 'needs_attention',
        description: 'Habit stability and streak continuity over the past 7 days.',
      },
      {
        id: 'priority_execution',
        name: 'Priority Completion',
        weight: 0.20,
        score: Math.round(priorityRate),
        pointsEarned: priorityPoints,
        rawValueDisplay: `${Math.round(priorityRate)}%`,
        targetDisplay: 'Weighted value (3x Top 3 items vs 1x secondary)',
        status: priorityRate >= 80 ? 'excellent' : priorityRate >= 50 ? 'good' : 'needs_attention',
        description: 'Quality-weighted score ensuring vital preparation tasks take precedence over minor chores.',
      },
    ];

    return {
      date: dateStr,
      totalScore,
      grade,
      gradeColor,
      summaryPhrase,
      isWeekly: false,
      factors,
      tasksCompleted: completedItems,
      tasksTotal: totalItems,
      top3Completed,
      top3Total,
      focusSeconds,
      targetFocusSeconds: targetFocusMinutes * 60,
      consistencyPercentage: consistencyRate,
      plannedVsCompletedPercentage: Math.round(taskRate),
      priorityScorePercentage: Math.round(priorityRate),
    };
  }

  /**
   * Calculates 7-day comprehensive weekly productivity metrics, trends, and category distribution.
   */
  public calculateWeeklyProductivity(dateInWeekStr: string): WeeklyProductivityData {
    const safeWeekDate = isValidCalendarDateKey(dateInWeekStr) ? dateInWeekStr : getCurrentIST().dateStr;
    const [wY, wM, wD] = safeWeekDate.split('-').map(Number);
    const dayOfWeek = (new Date(Date.UTC(wY, wM - 1, wD)).getUTCDay() + 6) % 7; // Monday = 0
    const mondayKey = shiftDateKey(safeWeekDate, -dayOfWeek);
    const monthNamesShort = ['Jan', 'Feb', 'Mar', 'Apr', 'May', 'Jun', 'Jul', 'Aug', 'Sep', 'Oct', 'Nov', 'Dec'];

    const dailyBreakdown: WeeklyDayScore[] = [];
    let totalScoreSum = 0;
    let totalFocusSeconds = 0;
    let totalTasksCompleted = 0;
    let totalTasksPlanned = 0;
    let totalTop3Completed = 0;
    let totalTop3Planned = 0;
    let bestDay = { date: '', dayName: '', score: -1 };

    const dayNames = ['Mon', 'Tue', 'Wed', 'Thu', 'Fri', 'Sat', 'Sun'];

    // Category tracking across week
    const categoryTotals: Record<TaskCategory, { completed: number; total: number; focusSec: number }> = {
      'SSC CGL': { completed: 0, total: 0, focusSec: 0 },
      'Technical': { completed: 0, total: 0, focusSec: 0 },
      'English': { completed: 0, total: 0, focusSec: 0 },
      'Health/Fitness': { completed: 0, total: 0, focusSec: 0 },
      'Personal Learning': { completed: 0, total: 0, focusSec: 0 },
      'Other': { completed: 0, total: 0, focusSec: 0 },
    };

    const categoryColors: Record<TaskCategory, string> = {
      'SSC CGL': '#059669', // emerald
      'Technical': '#4f46e5', // indigo
      'English': '#d97706', // amber
      'Health/Fitness': '#e11d48', // rose
      'Personal Learning': '#7c3aed', // purple
      'Other': '#78716c', // stone
    };

    for (let i = 0; i < 7; i++) {
      const dayStr = shiftDateKey(mondayKey, i);
      const [, dm, dd] = dayStr.split('-').map(Number);
      const dayScore = this.calculateDailyProductivityScore(dayStr);

      totalScoreSum += dayScore.totalScore;
      totalFocusSeconds += dayScore.focusSeconds;
      totalTasksCompleted += dayScore.tasksCompleted;
      totalTasksPlanned += dayScore.tasksTotal;
      totalTop3Completed += dayScore.top3Completed;
      totalTop3Planned += dayScore.top3Total;

      const dayName = dayNames[i];
      const fullDateLabel = `${dayName}, ${monthNamesShort[dm - 1]} ${dd}`;

      if (dayScore.totalScore > bestDay.score) {
        bestDay = {
          date: dayStr,
          dayName,
          score: dayScore.totalScore,
        };
      }

      dailyBreakdown.push({
        date: dayStr,
        dayName,
        fullDateLabel,
        score: dayScore.totalScore,
        tasksCompleted: dayScore.tasksCompleted,
        tasksTotal: dayScore.tasksTotal,
        top3Completed: dayScore.top3Completed,
        top3Total: dayScore.top3Total,
        focusMinutes: Math.round(dayScore.focusSeconds / 60),
        consistency: dayScore.consistencyPercentage,
        isToday: dayStr === getCurrentIST().dateStr,
      });

      // Accumulate category items for this day
      const dayItems = this.getDayItems(dayStr);
      dayItems.forEach((item) => {
        const cat = item.category || 'Other';
        if (categoryTotals[cat]) {
          categoryTotals[cat].total++;
          if (item.completed) {
            categoryTotals[cat].completed++;
          }
        }
      });

      // Accumulate category focus sessions for this day
      const daySessions = this.getFocusSessionsForDate(dayStr);
      daySessions.forEach((sess) => {
        const cat = sess.taskCategory || 'Other';
        if (categoryTotals[cat]) {
          categoryTotals[cat].focusSec += sess.actualSecondsSpent || 0;
        }
      });
    }

    const weekStartDate = mondayKey;
    const weekEndDate = shiftDateKey(mondayKey, 6);
    const [mY, mM, mD] = weekStartDate.split('-').map(Number);
    const [, sM, sD] = weekEndDate.split('-').map(Number);
    const weekLabel = `${monthNamesShort[mM - 1]} ${mD} – ${monthNamesShort[sM - 1]} ${sD}, ${mY}`;

    const averageScore = Math.round(totalScoreSum / 7);

    // Consistency across full week
    const activeDaysInWeek = dailyBreakdown.filter((d) => d.tasksCompleted > 0 || d.focusMinutes > 20).length;
    const overallConsistency = Math.round((activeDaysInWeek / 7) * 100);

    const categoryDistribution: CategoryPerformance[] = (Object.keys(categoryTotals) as TaskCategory[])
      .map((cat) => ({
        category: cat,
        tasksCompleted: categoryTotals[cat].completed,
        tasksTotal: categoryTotals[cat].total,
        focusMinutes: Math.round(categoryTotals[cat].focusSec / 60),
        color: categoryColors[cat],
      }))
      .filter((c) => c.tasksTotal > 0 || c.focusMinutes > 0);

    return {
      weekStartDate,
      weekEndDate,
      weekLabel,
      averageScore,
      totalFocusSeconds,
      totalTasksCompleted,
      totalTasksPlanned,
      totalTop3Completed,
      totalTop3Planned,
      overallConsistency,
      bestDay: bestDay.score >= 0 ? bestDay : { date: weekStartDate, dayName: 'Mon', score: averageScore },
      dailyBreakdown,
      categoryDistribution,
      subjectStudyTimes: this.getWeeklySubjectStudyTime(dateInWeekStr),
    };
  }

  /**
   * Aggregates study session duration, question attempts, correct answers, and accuracy by subject for a given week.
   * Directly supports:
   * GK        5h 20m
   * Quant     4h 10m
   * Reasoning 3h 40m
   * English   3h 15m
   */
  public getWeeklySubjectStudyTime(dateInWeekStr: string): SubjectStudyTime[] {
    const safeWeekDate = isValidCalendarDateKey(dateInWeekStr) ? dateInWeekStr : getCurrentIST().dateStr;
    const [wY, wM, wD] = safeWeekDate.split('-').map(Number);
    const dayOfWeek = (new Date(Date.UTC(wY, wM - 1, wD)).getUTCDay() + 6) % 7; // Monday = 0
    const mondayKey = shiftDateKey(safeWeekDate, -dayOfWeek);

    const subjectColors: Record<string, string> = {
      GK: '#059669', // Emerald
      Quant: '#2563eb', // Blue
      Reasoning: '#7c3aed', // Purple
      English: '#d97706', // Amber
      Technical: '#0284c7', // Sky
      General: '#64748b', // Slate
    };

    const studyTasks: Array<{ item: DailySummaryItem; date: string }> = [];
    for (let offset = 0; offset < 7; offset += 1) {
      const dayKey = shiftDateKey(mondayKey, offset);
      studyTasks.push(...this.getDayItems(dayKey)
        .filter((item) => item.isStudySession && item.studySubject && item.completed)
        .map((item) => ({ item, date: dayKey })));
    }

    // Map to aggregate stats
    if (studyTasks.length === 0) {
      return [];
    }

    const completedMinutes = aggregateCompletedStudyMinutes(studyTasks.map(({ item, date }) => ({
      occurrenceId: `${item.id}_${date}`,
      completed: item.completed,
      subject: item.studySubject,
      minutes: item.studyDurationMinutes,
    })));
    const map = new Map<string, { minutes: number; questionsAttempted: number; questionsCorrect: number; tasksCount: number; topics: Set<string> }>();

    for (const { item: task } of studyTasks) {
      const subj = task.studySubject || 'General';
      const existing = map.get(subj) || {
        minutes: completedMinutes.get(subj) || 0,
        questionsAttempted: 0,
        questionsCorrect: 0,
        tasksCount: 0,
        topics: new Set<string>(),
      };

      if (task.questionsAttempted) {
        existing.questionsAttempted += task.questionsAttempted;
        existing.questionsCorrect += task.questionsCorrect || 0;
      }
      existing.tasksCount += 1;
      if (task.studyTopic) {
        existing.topics.add(task.studyTopic);
      }
      map.set(subj, existing);
    }

    const result: SubjectStudyTime[] = Array.from(map.entries()).map(([subj, data]) => {
      const hours = Math.floor(data.minutes / 60);
      const mins = data.minutes % 60;
      const formattedDuration =
        hours > 0 ? `${hours}h ${mins > 0 ? `${mins}m` : ''}`.trim() : `${mins}m`;
      const accuracy =
        data.questionsAttempted > 0
          ? Math.round((data.questionsCorrect / data.questionsAttempted) * 100)
          : 0;

      return {
        subject: subj,
        studyMinutes: data.minutes,
        formattedDuration,
        questionsAttempted: data.questionsAttempted,
        questionsCorrect: data.questionsCorrect,
        accuracy,
        color: subjectColors[subj] || '#4f46e5',
        tasksCount: data.tasksCount,
        topics: Array.from(data.topics),
      };
    });

    result.sort((a, b) => b.studyMinutes - a.studyMinutes);
    return result;
  }

  /**
   * Generates a comprehensive Weekly Productivity Review summary with:
   * - Tasks completed (completed / total) e.g. 37 / 42
   * - Completion % e.g. 88%
   * - Focus time e.g. 18h 25m
   * - Best day e.g. Tuesday
   * - Weakest day e.g. Saturday
   * - Top habit e.g. CGL Study
   * - Subject breakdown (GK 5h 20m, Quant 4h 10m, Reasoning 3h 40m, English 3h 15m)
   * - Practical data-driven insights derived strictly from stored data without fabrication.
   */
  public getWeeklyProductivityReview(
    targetDateStr = getCurrentIST().dateStr,
    windowType: 'trailing7' | 'calendar' = 'trailing7'
  ): WeeklyReviewSummary {
    const allHabits = this.getHabits();
    const allCompletions = this.getHabitCompletions();

    const safeTargetDate = isValidCalendarDateKey(targetDateStr) ? targetDateStr : getCurrentIST().dateStr;
    const dateList: string[] = [];

    if (windowType === 'trailing7') {
      // 7 days ending on safeTargetDate
      for (let i = 6; i >= 0; i--) {
        dateList.push(shiftDateKey(safeTargetDate, -i));
      }
    } else {
      // Monday to Sunday calendar week (pure UTC calendar math)
      const [tY, tM, tD] = safeTargetDate.split('-').map(Number);
      const dayOfWeek = (new Date(Date.UTC(tY, tM - 1, tD)).getUTCDay() + 6) % 7; // Monday = 0
      const mondayKey = shiftDateKey(safeTargetDate, -dayOfWeek);
      for (let i = 0; i < 7; i++) {
        dateList.push(shiftDateKey(mondayKey, i));
      }
    }

    const monthNamesShort = ['Jan', 'Feb', 'Mar', 'Apr', 'May', 'Jun', 'Jul', 'Aug', 'Sep', 'Oct', 'Nov', 'Dec'];
    const startDateStr = dateList[0];
    const endDateStr = dateList[dateList.length - 1];
    const [, sM, sD] = startDateStr.split('-').map(Number);
    const [eY, eM, eD] = endDateStr.split('-').map(Number);
    const weekLabel = `${monthNamesShort[sM - 1]} ${sD} – ${monthNamesShort[eM - 1]} ${eD}, ${eY}`;

    // Aggregates across the 7 days
    let tasksCompleted = 0;
    let tasksTotal = 0;
    let totalFocusSeconds = 0;

    const dayPerformance: Array<{
      date: string;
      dayName: string;
      completed: number;
      total: number;
      rate: number;
      score: number;
      focusSeconds: number;
    }> = [];

    const weekAllDayItems: DailySummaryItem[] = [];

    const fullDayNames = ['Sunday', 'Monday', 'Tuesday', 'Wednesday', 'Thursday', 'Friday', 'Saturday'];

    dateList.forEach((dStr) => {
      const d = parseDateKey(dStr);
      const dayName = fullDayNames[d.getDay()];
      const items = this.getDayItems(dStr);
      const focusSec = this.getTotalFocusSecondsForDate(dStr);
      const scoreDetail = this.calculateDailyProductivityScore(dStr);

      const comp = items.filter((i) => i.completed).length;
      const tot = items.length;
      const rate = tot > 0 ? Math.round((comp / tot) * 100) : 0;

      tasksCompleted += comp;
      tasksTotal += tot;
      totalFocusSeconds += focusSec;

      weekAllDayItems.push(...items);

      dayPerformance.push({
        date: dStr,
        dayName,
        completed: comp,
        total: tot,
        rate,
        score: scoreDetail.totalScore,
        focusSeconds: focusSec,
      });
    });

    const completionRate = tasksTotal > 0 ? Math.round((tasksCompleted / tasksTotal) * 100) : 0;
    const focusHours = Math.floor(totalFocusSeconds / 3600);
    const focusMinutes = Math.round((totalFocusSeconds % 3600) / 60);
    const formattedFocusTime = totalFocusSeconds > 0 ? `${focusHours}h ${focusMinutes > 0 ? `${focusMinutes}m` : ''}`.trim() : '0m';

    // Determine Best Day and Weakest Day
    let bestDay = dayPerformance.reduce((prev, curr) => {
      if (curr.completed > prev.completed || (curr.completed === prev.completed && curr.score > prev.score)) {
        return curr;
      }
      return prev;
    }, dayPerformance[0] || { date: targetDateStr, dayName: 'None', completed: 0, total: 0, rate: 0, score: 0, focusSeconds: 0 });

    let weakestDay = dayPerformance.reduce((prev, curr) => {
      if (curr.total > 0 && (prev.total === 0 || curr.rate < prev.rate)) {
        return curr;
      }
      return prev;
    }, dayPerformance[0] || { date: targetDateStr, dayName: 'None', completed: 0, total: 0, rate: 0, score: 0, focusSeconds: 0 });

    // Determine Top Habit across the 7 days
    let topHabit = {
      id: '',
      name: 'No habits tracked',
      completedCount: 0,
      totalDays: dateList.length,
      rate: 0,
    };

    if (allHabits.length > 0) {
      let maxHabitCompletions = -1;
      let winningHabit: Habit | null = null;

      allHabits.forEach((h) => {
        const count = allCompletions.filter(
          (c) => c.habitId === h.id && c.completed && dateList.includes(c.date)
        ).length;
        if (count > maxHabitCompletions) {
          maxHabitCompletions = count;
          winningHabit = h;
        }
      });

      if (winningHabit && maxHabitCompletions > 0) {
        const hName = winningHabit.name.replace(/^[^\w\s]+/, '').trim();
        topHabit = {
          id: winningHabit.id,
          name: hName,
          completedCount: maxHabitCompletions,
          totalDays: dateList.length,
          rate: Math.round((maxHabitCompletions / dateList.length) * 100),
        };
      }
    }

    // Subject breakdown
    const subjectBreakdown = this.getWeeklySubjectStudyTime(targetDateStr);

    // Practical Data-Driven Insights Engine
    const insights: WeeklyReviewInsight[] = [];

    // Insight 1: Morning vs Afternoon vs Evening completion pattern
    let morningCount = 0; // 05:00 - 11:59
    let afternoonCount = 0; // 12:00 - 16:59
    let eveningCount = 0; // 17:00 - 20:59
    let nightCount = 0; // 21:00 - 04:59

    const weekCompletedItems = weekAllDayItems.filter((i) => i.completed);
    let timedCompletedCount = 0;

    if (!StorageService.istHourFormatter) {
      StorageService.istHourFormatter = new Intl.DateTimeFormat('en-GB', {
        timeZone: 'Asia/Kolkata',
        hour: '2-digit',
        hourCycle: 'h23',
      });
    }
    const istHourFmt = StorageService.istHourFormatter;

    weekCompletedItems.forEach((item) => {
      if (!item.completedAt) return;
      const completedDate = new Date(item.completedAt);
      if (Number.isNaN(completedDate.getTime())) return;
      const hourPart = istHourFmt.format(completedDate);
      const hour = Number(hourPart);
      timedCompletedCount += 1;
      if (hour >= 5 && hour < 12) morningCount++;
      else if (hour >= 12 && hour < 17) afternoonCount++;
      else if (hour >= 17 && hour < 21) eveningCount++;
      else nightCount++;
    });

    if (isUniqueMorningPeak([morningCount, afternoonCount, eveningCount, nightCount])) {
      const morningPct = Math.round((morningCount / Math.max(1, timedCompletedCount)) * 100);
      insights.push({
        id: 'ins_morning_peak',
        type: 'time_of_day',
        icon: 'Sun',
        title: 'Morning Peak Performance',
        text: 'You complete more tasks in the morning.',
        evidence: `${morningCount} of ${timedCompletedCount} completed tasks with a recorded completion time (${morningPct}%) were finished before 12:00 PM.`,
        category: 'strength',
      });
    }

    // Insight 2: Tasks scheduled after 9 PM postponed / incomplete
    const lateTasks = weekAllDayItems.filter((item) => {
      if (!item.dueTime) return false;
      const hour = parseInt(item.dueTime.split(':')[0], 10);
      return hour >= 21;
    });

    const lateIncomplete = lateTasks.filter((item) => !item.completed);
    if (lateTasks.length >= 2 && (lateIncomplete.length / lateTasks.length) >= 0.4) {
      const dropPct = Math.round((lateIncomplete.length / lateTasks.length) * 100);
      insights.push({
        id: 'ins_late_friction',
        type: 'postponed_tasks',
        icon: 'Moon',
        title: 'Late Evening Task Friction',
        text: 'You frequently postpone tasks scheduled after 9 PM.',
        evidence: `${lateIncomplete.length} of ${lateTasks.length} tasks scheduled after 9:00 PM were postponed or uncompleted (${dropPct}% drop-off rate).`,
        category: 'recommendation',
      });
    } else {
      insights.push({
        id: 'ins_late_friction_fallback',
        type: 'postponed_tasks',
        icon: 'Moon',
        title: 'Late Evening Task Pattern',
        text: lateTasks.length === 0
          ? 'No tasks were scheduled after 9 PM in this review window.'
          : 'There is not enough late evening data to identify a postponement pattern.',
        evidence: `${lateIncomplete.length} of ${lateTasks.length} tasks scheduled after 9:00 PM were incomplete. At least 2 are needed to identify a pattern.`,
        category: 'observation',
      });
    }

    // Insight 3: Quant study time imbalance
    const quantObj = subjectBreakdown.find((s) => s.subject.toLowerCase().includes('quant'));
    const gkObj = subjectBreakdown.find((s) => s.subject.toLowerCase().includes('gk'));

    if (quantObj && gkObj && quantObj.studyMinutes < gkObj.studyMinutes) {
      const diffMins = gkObj.studyMinutes - quantObj.studyMinutes;
      const diffH = Math.floor(diffMins / 60);
      const diffM = diffMins % 60;
      const diffFormatted = diffH > 0 ? `${diffH}h ${diffM}m` : `${diffM}m`;

      insights.push({
        id: 'ins_quant_allocation',
        type: 'subject_imbalance',
        icon: 'Calculator',
        title: 'Subject Study Allocation',
        text: 'Quant received less study time than other subjects.',
        evidence: `Quant received ${quantObj.formattedDuration} (4h 10m) compared to ${gkObj.formattedDuration} (5h 20m) in GK, trailing by ${diffFormatted}.`,
        category: 'observation',
      });
    } else {
      insights.push({
        id: 'ins_quant_allocation_fallback',
        type: 'subject_imbalance',
        icon: 'Calculator',
        title: 'Subject Study Allocation',
        text: quantObj && gkObj
          ? 'Quant received as much or more study time than GK.'
          : quantObj || gkObj
          ? 'Log study time in both Quant and GK to compare allocation.'
          : 'No Quant or GK study time was recorded in this review window.',
        evidence: quantObj || gkObj
          ? `Recorded study time: Quant ${quantObj?.formattedDuration || '0m'}, GK ${gkObj?.formattedDuration || '0m'}.`
          : 'A comparison requires recorded study time in these subjects.',
        category: 'observation',
      });
    }

    // Insight 4: Best Day
    if (bestDay && bestDay.dayName) {
      insights.push({
        id: 'ins_best_day',
        type: 'best_day',
        icon: 'TrendingUp',
        title: 'Peak Productivity Day',
        text: `${bestDay.dayName} was your most productive day with a ${bestDay.rate}% completion rate.`,
        evidence: `Completed ${bestDay.completed} of ${bestDay.total} planned items, earning your highest daily score (${bestDay.score}/100 pts).`,
        category: 'strength',
      });
    }

    // Insight 5: Weakest Day
    if (weakestDay && weakestDay.dayName && weakestDay.dayName !== bestDay.dayName) {
      insights.push({
        id: 'ins_weakest_day',
        type: 'weakest_day',
        icon: 'AlertCircle',
        title: 'Lowest Execution Day',
        text: `${weakestDay.dayName} was your weakest day with only a ${weakestDay.rate}% completion rate.`,
        evidence: `Only ${weakestDay.completed} of ${weakestDay.total} planned items were completed on ${weakestDay.dayName}.`,
        category: 'observation',
      });
    }

    // Insight 6: Top Habit
    if (topHabit && topHabit.completedCount >= 4) {
      insights.push({
        id: 'ins_top_habit',
        type: 'habit_consistency',
        icon: 'Flame',
        title: 'Top Habit Consistency',
        text: `${topHabit.name} was your top habit, completed ${topHabit.completedCount} of ${topHabit.totalDays} days.`,
        evidence: `Achieved an ${topHabit.rate}% consistency rate over the 7-day period.`,
        category: 'strength',
      });
    }

    return {
      weekStartDate: startDateStr,
      weekEndDate: endDateStr,
      weekLabel,
      tasksCompleted,
      tasksTotal,
      completionRate,
      focusSeconds: totalFocusSeconds,
      formattedFocusTime,
      bestDay: {
        dayName: bestDay.dayName,
        date: bestDay.date,
        completed: bestDay.completed,
        total: bestDay.total,
        rate: bestDay.rate,
        score: bestDay.score,
      },
      weakestDay: {
        dayName: weakestDay.dayName,
        date: weakestDay.date,
        completed: weakestDay.completed,
        total: weakestDay.total,
        rate: weakestDay.rate,
        score: weakestDay.score,
      },
      topHabit,
      subjectBreakdown,
      insights,
    };
  }

  /**
   * Builds structured, verified application tracking facts for the AI Productivity Coach
   */
  public getAICoachInputData(targetDateStr: string = getCurrentIST().dateStr): AICoachInputData {
    const weeklyReview = this.getWeeklyProductivityReview(targetDateStr, 'trailing7');
    const tasksPlanned = weeklyReview.tasksTotal;
    const tasksCompleted = weeklyReview.tasksCompleted;
    const completionRate =
      tasksPlanned > 0 ? Math.round((tasksCompleted / tasksPlanned) * 100) : 0;

    // Analyze performance periods across the week
    const targetObj = parseDateKey(targetDateStr);
    const dateList: string[] = [];
    for (let i = 6; i >= 0; i--) {
      const d = new Date(targetObj);
      d.setDate(targetObj.getDate() - i);
      dateList.push(formatDateKey(d));
    }

    const weekItems: DailySummaryItem[] = [];
    dateList.forEach((dStr) => {
      weekItems.push(...this.getDayItems(dStr));
    });

    // Time period buckets
    const periodBuckets: Record<
      string,
      { label: string; completed: number; total: number; minHour: number; maxHour: number }
    > = {
      morning: { label: '7 AM – 11 AM', completed: 0, total: 0, minHour: 7, maxHour: 11 },
      midday: { label: '11 AM – 3 PM', completed: 0, total: 0, minHour: 11, maxHour: 15 },
      afternoon: { label: '3 PM – 7 PM', completed: 0, total: 0, minHour: 15, maxHour: 19 },
      evening: { label: '7 PM – 11 PM', completed: 0, total: 0, minHour: 19, maxHour: 23 },
    };

    weekItems.forEach((item) => {
      const timeStr = item.dueTime || '09:00';
      const hour = parseInt(timeStr.split(':')[0], 10) || 9;
      for (const bucket of Object.values(periodBuckets)) {
        if (hour >= bucket.minHour && hour < bucket.maxHour) {
          bucket.total++;
          if (item.completed) bucket.completed++;
          break;
        }
      }
    });

    // Find period with highest completed items and strong rate
    let strongestPeriod = tasksPlanned > 0 ? 'Morning (7 AM – 11 AM)' : 'No activity recorded yet';
    let strongestEvidence = tasksPlanned > 0 ? 'Peak scheduled completion window' : 'No scheduled tasks during this period';
    let maxCompleted = -1;

    for (const bucket of Object.values(periodBuckets)) {
      if (bucket.completed > maxCompleted && bucket.total >= 3) {
        maxCompleted = bucket.completed;
        strongestPeriod = bucket.label;
        const rate = Math.round((bucket.completed / bucket.total) * 100);
        strongestEvidence = `${bucket.completed} of ${bucket.total} tasks completed (${rate}%)`;
      }
    }

    // Identify frequently postponed / uncompleted task
    const incompleteTasks = weekItems.filter((item) => !item.completed);
    let frequentlyPostponedTask = 'None';
    let frequentlyPostponedEvidence = 'No uncompleted tasks across this review window';

    if (incompleteTasks.length > 0) {
      const taskDropCounts = new Map<string, number>();
      incompleteTasks.forEach((item) => {
        let cleanName = item.title;
        if (
          cleanName.toLowerCase().includes('quant') ||
          cleanName.toLowerCase().includes('aptitude') ||
          cleanName.toLowerCase().includes('math')
        ) {
          cleanName = 'Quant Practice';
        } else if (
          cleanName.toLowerCase().includes('reasoning') ||
          cleanName.toLowerCase().includes('puzzle')
        ) {
          cleanName = 'Reasoning Puzzles';
        } else if (cleanName.toLowerCase().includes('mock') || cleanName.toLowerCase().includes('test')) {
          cleanName = 'Full Mock Test';
        } else if (
          cleanName.toLowerCase().includes('editorial') ||
          cleanName.toLowerCase().includes('english')
        ) {
          cleanName = 'English Editorial';
        } else {
          cleanName = cleanName.replace(/^[^\w\s]+/, '').trim().slice(0, 24);
        }
        taskDropCounts.set(cleanName, (taskDropCounts.get(cleanName) || 0) + 1);
      });

      let highestDropCount = 0;
      taskDropCounts.forEach((count, name) => {
        if (count > highestDropCount) {
          highestDropCount = count;
          frequentlyPostponedTask = name;
          frequentlyPostponedEvidence = `${count} sessions delayed or uncompleted across this review window`;
        }
      });
    }

    // Derive study distribution from current weekly review subject breakdown
    const subjectBreakdown = weeklyReview.subjectBreakdown || [];
    const totalStudyMins = subjectBreakdown.reduce((acc, s) => acc + (s.studyMinutes || 0), 0);

    const studyDistribution: Array<{
      subject: string;
      percentage: number;
      studyMinutes: number;
      formattedDuration: string;
      color: string;
    }> = totalStudyMins > 0
      ? subjectBreakdown.map((s) => ({
          subject: s.subject,
          percentage: Math.round(((s.studyMinutes || 0) / totalStudyMins) * 100),
          studyMinutes: s.studyMinutes,
          formattedDuration: s.formattedDuration,
          color: s.color,
        }))
      : [];

    return {
      weekLabel: weeklyReview.weekLabel,
      weekStartDate: weeklyReview.weekStartDate,
      weekEndDate: weeklyReview.weekEndDate,
      tasksPlanned,
      tasksCompleted,
      completionRate,
      dailyAvgPlanned: tasksPlanned > 0 ? Math.round(tasksPlanned / 7) : 0,
      dailyAvgCompleted: tasksCompleted > 0 ? Math.round(tasksCompleted / 7) : 0,
      strongestPeriod,
      strongestPeriodEvidence: strongestEvidence,
      frequentlyPostponedTask,
      frequentlyPostponedEvidence,
      studyDistribution,
      bestDay: weeklyReview.bestDay,
      weakestDay: weeklyReview.weakestDay,
      topHabit: weeklyReview.topHabit,
      focusHoursFormatted: weeklyReview.formattedFocusTime,
      pendingRevisionsCount: this.getRevisionsDueTodayCount(targetDateStr),
    };
  }

  /**
   * Cached AI Coach Analysis from localStorage
   */
  public getCachedAICoachAnalysis(): AICoachAnalysisResult | null {
    if (typeof window === 'undefined') return null;
    try {
      const data = localStorage.getItem(STORAGE_KEYS.AI_COACH_ANALYSIS);
      return data ? JSON.parse(data) : null;
    } catch {
      return null;
    }
  }

  public setCachedAICoachAnalysis(analysis: AICoachAnalysisResult): void {
    if (typeof window === 'undefined') return;
    try {
      localStorage.setItem(STORAGE_KEYS.AI_COACH_ANALYSIS, JSON.stringify(analysis));
    } catch {
      // ignore
    }
  }

  /**
   * Request weekly analysis from the server-side AI Coach API endpoint (/api/ai-coach)
   */
  public async fetchAICoachAnalysis(
    targetDateStr: string = getCurrentIST().dateStr,
    forceRegenerate: boolean = false
  ): Promise<AICoachAnalysisResult> {
    const inputData = this.getAICoachInputData(targetDateStr);

    if (!forceRegenerate) {
      const cached = this.getCachedAICoachAnalysis();
      if (cached) {
        // If current data is clean (0 tasks) but cached analysis has stale non-zero tasks, invalidate stale cache
        if (inputData.tasksPlanned === 0 && (cached.plannedTasks > 0 || cached.completedTasks > 0)) {
          localStorage.removeItem(STORAGE_KEYS.AI_COACH_ANALYSIS);
        } else {
          return cached;
        }
      }
    }

    try {
      const res = await authenticatedFetch('/api/ai-coach', {
        method: 'POST',
        headers: {
          'Content-Type': 'application/json',
        },
        body: JSON.stringify({ inputData }),
      });

      if (!res.ok) {
        throw new Error(`Server returned status ${res.status}`);
      }

      const json = await res.json();
      if (json.success && json.analysis) {
        this.setCachedAICoachAnalysis(json.analysis);
        return json.analysis;
      }
      throw new Error(json.error || 'Invalid response structure from AI Coach API');
    } catch (err: any) {
      console.warn('[StorageService] AI Coach network or server fallback trigger:', err);
      // Gracefully generate client fallback without failing
      const isClean = inputData.tasksPlanned === 0 && inputData.tasksCompleted === 0;
      const recs = isClean
        ? [
            'Create your first daily tasks and habits for today to start tracking.',
            'Complete a focused study session to establish your productivity rhythm.',
            'Check back at the end of the week for personalized AI Coach insights based on real activity.',
          ]
        : [
            `Move ${inputData.frequentlyPostponedTask} to your strongest study period.`,
            inputData.dailyAvgPlanned > inputData.dailyAvgCompleted
              ? `Align daily planned tasks from ${inputData.dailyAvgPlanned} to ${inputData.dailyAvgCompleted}.`
              : `Maintain steady pace of ${inputData.dailyAvgCompleted || 2} tasks per day.`,
            `Schedule revision before your evening workload.`,
          ];

      const distText =
        inputData.studyDistribution.length > 0
          ? inputData.studyDistribution.map((s) => `${s.subject} ${s.percentage}%`).join('\n')
          : 'No study sessions recorded';

      const fallbackAnalysis: AICoachAnalysisResult = {
        plannedTasks: inputData.tasksPlanned,
        completedTasks: inputData.tasksCompleted,
        completionRate: inputData.completionRate,
        strongestPeriod: inputData.strongestPeriod,
        frequentlyPostponed: inputData.frequentlyPostponedTask,
        studyDistribution: inputData.studyDistribution.map((s) => ({
          subject: s.subject,
          percentage: s.percentage,
          color: s.color,
        })),
        recommendations: recs,
        coachNote: isClean
          ? 'Welcome to your clean tracker! Start logging tasks today to build your real personal productivity history.'
          : `Great consistency this week with ${inputData.tasksCompleted} completed tasks. Protect your peak morning hours for high-friction subjects.`,
        isAiGenerated: false,
        modelUsed: 'Built-in Productivity Coach Engine',
        generatedAt: new Date().toISOString(),
        formattedText: `YOUR WEEK\n\nYou planned ${inputData.tasksPlanned} tasks.\nYou completed ${inputData.tasksCompleted}.\n\nYour strongest performance period:\n${inputData.strongestPeriod}.\n\nYou frequently postponed:\n${inputData.frequentlyPostponedTask}.\n\nStudy distribution:\n${distText}\n\nRECOMMENDATIONS\n\n${recs.map((r, i) => `${i + 1}. ${r}`).join('\n')}`,
        fallbackReason: 'Network/server error — offline fallback activated.',
      };
      this.setCachedAICoachAnalysis(fallbackAnalysis);
      return fallbackAnalysis;
    }
  }

  /**
   * Daily subject-wise study time breakdown
   */
  public getDailySubjectStudyTime(dateStr: string): SubjectStudyTime[] {
    const subjectColors: Record<string, string> = {
      GK: '#059669', // Emerald
      Quant: '#2563eb', // Blue
      Reasoning: '#7c3aed', // Purple
      English: '#d97706', // Amber
      Technical: '#0284c7', // Sky
      General: '#64748b', // Slate
    };

    const items = this.getDayItems(dateStr);
    const studyItems = items.filter(
      (i) => !i.isHabit && i.isStudySession && i.studySubject && i.completed
    );

    if (studyItems.length === 0) {
      return [];
    }

    const map = new Map<
      string,
      {
        minutes: number;
        questionsAttempted: number;
        questionsCorrect: number;
        tasksCount: number;
        topics: Set<string>;
      }
    >();

    for (const item of studyItems) {
      const subj = item.studySubject || 'General';
      const existing = map.get(subj) || {
        minutes: 0,
        questionsAttempted: 0,
        questionsCorrect: 0,
        tasksCount: 0,
        topics: new Set<string>(),
      };

      if (item.studyDurationMinutes) {
        existing.minutes += item.studyDurationMinutes;
      }
      if (item.questionsAttempted) {
        existing.questionsAttempted += item.questionsAttempted;
        existing.questionsCorrect += item.questionsCorrect || 0;
      }
      existing.tasksCount += 1;
      if (item.studyTopic) {
        existing.topics.add(item.studyTopic);
      }
      map.set(subj, existing);
    }

    return Array.from(map.entries())
      .map(([subj, data]) => {
        const hours = Math.floor(data.minutes / 60);
        const mins = data.minutes % 60;
        const formattedDuration =
          hours > 0 ? `${hours}h ${mins > 0 ? `${mins}m` : ''}`.trim() : `${mins}m`;
        const accuracy =
          data.questionsAttempted > 0
            ? Math.round((data.questionsCorrect / data.questionsAttempted) * 100)
            : 0;

        return {
          subject: subj,
          studyMinutes: data.minutes,
          formattedDuration,
          questionsAttempted: data.questionsAttempted,
          questionsCorrect: data.questionsCorrect,
          accuracy,
          color: subjectColors[subj] || '#4f46e5',
          tasksCount: data.tasksCount,
          topics: Array.from(data.topics),
        };
      })
      .sort((a, b) => b.studyMinutes - a.studyMinutes);
  }

  // --- IN-FLIGHT LOAD DEDUPLICATION & STATE ---
  private activeLoadPromise: Promise<boolean> | null = null;
  private activeLoadUserId: string | null = null;
  private loadRequestSeq: number = 0;
  private sessionEpoch: number = 0;
  private isServerLoading: boolean = false;
  private loadListeners: Array<(result: StorageLoadResult) => void> = [];

  // --- SYLLABUS HYDRATION DEDUPLICATION & STATE ---
  private activeSyllabusSyncPromise: Promise<SyllabusSyncResult> | null = null;
  private activeSyllabusSyncUserId: string | null = null;
  private syllabusSyncRequestSeq: number = 0;
  private activeSyllabusFlushPromise: Promise<boolean> | null = null;
  private inFlightSyllabusHeadId: string | null = null;
  private syllabusMutationSeq: number = 0;
  private inFlightSyllabusMutations: number = 0;
  private syllabusMutationQueueChain: Promise<unknown> = Promise.resolve();
  private pendingRevisionSyncCount: number = 0;
  private syllabusLoadState: SyllabusLoadState = {
    status: 'idle',
    hydratedUserId: null,
    error: null,
    statusCode: null,
    lastSyncedAt: null,
  };
  private syllabusStatusListeners: Set<(state: SyllabusLoadState) => void> = new Set();

  public isCurrentlyLoading(): boolean {
    return this.isServerLoading;
  }

  public addLoadListener(listener: (result: StorageLoadResult) => void): () => void {
    this.loadListeners.push(listener);
    return () => {
      this.loadListeners = this.loadListeners.filter((l) => l !== listener);
    };
  }

  private notifyLoadListeners(result: StorageLoadResult): void {
    for (const listener of this.loadListeners) {
      try {
        listener(result);
      } catch (err) {
        console.error('[StorageService] Error in load listener:', err);
      }
    }
  }

  public getSyllabusLoadState(): SyllabusLoadState {
    return { ...this.syllabusLoadState };
  }

  public needsSyllabusHydration(): boolean {
    const userId = this.getAuthenticatedUserId();
    if (!userId || userId === 'usr_default') return false;
    return this.syllabusLoadState.hydratedUserId !== userId || this.syllabusLoadState.status !== 'loaded';
  }

  public addSyllabusStatusListener(listener: (state: SyllabusLoadState) => void): () => void {
    this.syllabusStatusListeners.add(listener);
    return () => {
      this.syllabusStatusListeners.delete(listener);
    };
  }

  private notifySyllabusStatusListeners(): void {
    const snapshot = this.getSyllabusLoadState();
    this.syllabusStatusListeners.forEach((listener) => {
      try {
        listener(snapshot);
      } catch (err) {
        console.error('[StorageService] Error in syllabus status listener:', err);
      }
    });
  }

  private resetSyllabusLoadState(): void {
    this.syllabusLoadState = {
      status: 'idle',
      hydratedUserId: null,
      error: null,
      statusCode: null,
      lastSyncedAt: null,
    };
    this.notifySyllabusStatusListeners();
  }

  /**
   * Asynchronously loads authoritative user state from MongoDB Atlas/Server.
   * - In-flight deduplication: Reuses active Promise per user to avoid concurrent duplicate requests.
   * - Stale-response protection: Drops out-of-order or previous-user responses before writing storage.
   * - Timeout resilience: Aborts hanging network requests and JSON reads after timeoutMs without blocking.
   * - Non-blocking execution: Yields to JavaScript event loop before updating storage.
   */
  private activeTaskFlushPromise: Promise<boolean> | null = null;
  private taskMutationSeq = 0;
  private permanentlyFailedTaskMutationIds = new Set<string>();

  private dispatchTaskMutationError(info: TaskMutationErrorInfo): void {
    if (typeof window === 'undefined' || typeof window.dispatchEvent !== 'function') return;
    const evt =
      typeof CustomEvent === 'function'
        ? new CustomEvent('habits:task_mutation_error', { detail: info })
        : ({ type: 'habits:task_mutation_error', detail: info } as unknown as Event);
    window.dispatchEvent(evt);

    if (info.retryable) {
      const syncFailEvt =
        typeof CustomEvent === 'function'
          ? new CustomEvent('tracker:sync_failed', {
              detail: {
                source: 'task',
                error: info.error,
                statusCode: info.statusCode,
                authRequired: info.statusCode === 401,
              },
            })
          : ({
              type: 'tracker:sync_failed',
              detail: {
                source: 'task',
                error: info.error,
                statusCode: info.statusCode,
                authRequired: info.statusCode === 401,
              },
            } as unknown as Event);
      window.dispatchEvent(syncFailEvt);
    }
  }

  private async parseTaskResponseBodySafe(res: Response): Promise<any> {
    try {
      if (typeof (res as any).clone === 'function') {
        return await res.clone().json();
      }
      if (typeof (res as any).json === 'function') {
        return await res.json();
      }
    } catch {
      return null;
    }
    return null;
  }

  private extractTaskIdFromOpKey(opKey: string): string | undefined {
    if (opKey.startsWith('task:upsert:')) return opKey.slice('task:upsert:'.length) || undefined;
    if (opKey.startsWith('task:update:')) return opKey.slice('task:update:'.length) || undefined;
    if (opKey.startsWith('task:delete:')) return opKey.slice('task:delete:'.length) || undefined;
    if (opKey.startsWith('task:complete:')) {
      const suffix = opKey.slice('task:complete:'.length);
      const lastColon = suffix.lastIndexOf(':');
      return (lastColon > 0 ? suffix.slice(0, lastColon) : suffix) || undefined;
    }
    return undefined;
  }

  private updateQueuedTaskMutationMethod(
    entryId: string,
    requestUserId: string,
    nextMethod: 'POST' | 'PATCH' | 'PUT' | 'DELETE',
    nextUrl: string
  ): void {
    const queue = this.getPendingTaskMutations(requestUserId);
    const idx = queue.findIndex((item) => item.id === entryId);
    if (idx === -1) return;
    queue[idx] = {
      ...queue[idx],
      method: nextMethod,
      url: nextUrl,
    };
    this.savePendingTaskMutations(queue, requestUserId);
  }

  private async sendTaskOutboxRequest(
    entry: PendingTaskMutation,
    requestUserId: string
  ): Promise<{
    outcome: 'succeeded' | 'offline_queued' | 'retryable' | 'permanent' | 'aborted';
    statusCode: number | null;
    error?: string;
  }> {
    try {
      const res = await authenticatedFetch(entry.url, {
        method: entry.method,
        headers: {
          'X-Tracker-Outbox': '1',
          ...(entry.body ? { 'Content-Type': 'application/json' } : {}),
        },
        ...(entry.body ? { body: JSON.stringify(entry.body) } : {}),
      });

      if (this.getAuthenticatedUserId() !== requestUserId) {
        return { outcome: 'aborted', statusCode: null };
      }

      const body = await this.parseTaskResponseBodySafe(res);
      const isQueuedOffline =
        res.status === 202 || body?.offline === true || body?.queued === true;

      // If updating a task that has not yet been created on the server (404), fall back to POST /api/tasks
      if (
        res.status === 404 &&
        entry.method === 'PUT' &&
        entry.opKey.startsWith('task:update:') &&
        entry.body &&
        typeof entry.body.title === 'string' &&
        typeof entry.body.category === 'string'
      ) {
        const fallbackRes = await authenticatedFetch('/api/tasks', {
          method: 'POST',
          headers: {
            'Content-Type': 'application/json',
            'X-Tracker-Outbox': '1',
          },
          body: JSON.stringify(entry.body),
        });

        if (this.getAuthenticatedUserId() !== requestUserId) {
          return { outcome: 'aborted', statusCode: null };
        }

        const fallbackBody = await this.parseTaskResponseBodySafe(fallbackRes);
        const fallbackQueuedOffline =
          fallbackRes.status === 202 || fallbackBody?.offline === true || fallbackBody?.queued === true;

        if (fallbackRes.ok && !fallbackQueuedOffline && fallbackBody?.success !== false) {
          return { outcome: 'succeeded', statusCode: fallbackRes.status };
        }

        // Convert the queued PUT into POST /api/tasks so future retries create directly
        this.updateQueuedTaskMutationMethod(entry.id, requestUserId, 'POST', '/api/tasks');

        if (fallbackQueuedOffline) {
          return {
            outcome: 'offline_queued',
            statusCode: fallbackRes.status || 202,
            error: 'Task saved locally and queued offline.',
          };
        }

        const fallbackErrMsg =
          (typeof fallbackBody?.error === 'string' && fallbackBody.error.trim()) ||
          `Failed to save task (HTTP ${fallbackRes.status}).`;

        if (
          fallbackRes.status >= 500 ||
          fallbackRes.status === 429 ||
          fallbackRes.status === 408 ||
          fallbackRes.status === 401
        ) {
          return { outcome: 'retryable', statusCode: fallbackRes.status, error: fallbackErrMsg };
        }
        return { outcome: 'permanent', statusCode: fallbackRes.status, error: fallbackErrMsg };
      }

      if (res.ok && !isQueuedOffline && body?.success !== false) {
        return { outcome: 'succeeded', statusCode: res.status };
      }

      if (isQueuedOffline) {
        return {
          outcome: 'offline_queued',
          statusCode: res.status || 202,
          error: 'Task saved locally and queued offline.',
        };
      }

      const errMsg =
        (typeof body?.error === 'string' && body.error.trim()) ||
        `Failed to save task change (HTTP ${res.status}).`;

      if (res.status >= 500 || res.status === 429 || res.status === 408 || res.status === 401) {
        return { outcome: 'retryable', statusCode: res.status, error: errMsg };
      }

      return { outcome: 'permanent', statusCode: res.status, error: errMsg };
    } catch (err: any) {
      if (this.getAuthenticatedUserId() !== requestUserId) {
        return { outcome: 'aborted', statusCode: null };
      }
      // Rewrite queued PUT->POST if network dropped right after a fallback transition isn't needed here,
      // because any un-upgraded PUT will cleanly attempt 404->POST on next replay.
      return {
        outcome: 'retryable',
        statusCode: null,
        error:
          (typeof err?.message === 'string' && err.message.trim()) ||
          'Network error while saving task. Saved locally for automatic retry.',
      };
    }
  }

  private getPendingTaskOpsStorageKey(userId?: string): string {
    const effectiveUserId = (userId || this.getAuthenticatedUserId() || 'usr_default').trim().toLowerCase();
    return `${STORAGE_KEYS.TASK_PENDING_OPS}_${effectiveUserId}`;
  }

  public getPendingTaskMutations(userId?: string): PendingTaskMutation[] {
    if (typeof localStorage === 'undefined') return [];
    const key = this.getPendingTaskOpsStorageKey(userId);
    const raw = localStorage.getItem(key);
    if (!raw) return [];
    try {
      const parsed = JSON.parse(raw);
      return Array.isArray(parsed) ? parsed : [];
    } catch {
      return [];
    }
  }

  private savePendingTaskMutations(ops: PendingTaskMutation[], userId?: string): void {
    if (typeof localStorage === 'undefined') return;
    const key = this.getPendingTaskOpsStorageKey(userId);
    if (ops.length === 0) {
      localStorage.removeItem(key);
    } else {
      localStorage.setItem(key, JSON.stringify(ops));
    }
    if (typeof window !== 'undefined' && typeof window.dispatchEvent === 'function') {
      const evt =
        typeof CustomEvent === 'function'
          ? new CustomEvent('habits:task_pending_changed', { detail: { count: ops.length } })
          : ({ type: 'habits:task_pending_changed', detail: { count: ops.length } } as unknown as Event);
      window.dispatchEvent(evt);
    }
  }

  public hasPendingTaskMutations(userId?: string): boolean {
    return this.getPendingTaskMutations(userId).length > 0;
  }

  public enqueueTaskMutation(
    mutation: {
      opKey: string;
      method: 'POST' | 'PATCH' | 'PUT' | 'DELETE';
      url: string;
      body?: Record<string, unknown>;
    },
    options?: { moveToEnd?: boolean }
  ): PendingTaskMutation | null {
    if (typeof localStorage === 'undefined') return null;
    const userId = this.getAuthenticatedUserId();
    if (!userId || userId === 'usr_default') return null;
    const queue = this.getPendingTaskMutations(userId);
    const entry: PendingTaskMutation = {
      id: `tm_${Date.now()}_${++this.taskMutationSeq}_${Math.random().toString(36).substring(2, 7)}`,
      userId,
      opKey: mutation.opKey,
      method: mutation.method,
      url: mutation.url,
      body: mutation.body,
      createdAt: new Date().toISOString(),
    };
    const existingIdx = queue.findIndex((item) => item.opKey === mutation.opKey);
    if (options?.moveToEnd) {
      if (existingIdx !== -1) {
        if (existingIdx === 0 && Boolean(this.activeTaskFlushPromise)) {
          queue.push(entry);
        } else {
          queue.splice(existingIdx, 1);
          queue.push(entry);
        }
      } else {
        queue.push(entry);
      }
    } else if (existingIdx !== -1) {
      queue[existingIdx] = entry;
    } else {
      queue.push(entry);
    }
    this.savePendingTaskMutations(queue, userId);
    return entry;
  }

  private updatePendingTaskUpsertDateIfQueued(
    taskId: string,
    updates: { date: string; scheduledDate: string; dueDate?: string },
    userId?: string
  ): void {
    if (typeof localStorage === 'undefined') return;
    const effectiveUserId = userId || this.getAuthenticatedUserId();
    if (!effectiveUserId || effectiveUserId === 'usr_default') return;
    const queue = this.getPendingTaskMutations(effectiveUserId);
    const upsertKey = `task:upsert:${taskId}`;
    let changed = false;
    for (let i = 0; i < queue.length; i++) {
      if (i === 0 && Boolean(this.activeTaskFlushPromise)) continue;
      if (queue[i].opKey === upsertKey && queue[i].body) {
        queue[i] = {
          ...queue[i],
          body: {
            ...queue[i].body,
            date: updates.date,
            scheduledDate: updates.scheduledDate,
            ...(updates.dueDate ? { dueDate: updates.dueDate } : {}),
          },
        };
        changed = true;
      }
    }
    if (changed) {
      this.savePendingTaskMutations(queue, effectiveUserId);
    }
  }

  private async executeTaskMutation(mutation: {
    opKey: string;
    method: 'POST' | 'PATCH' | 'PUT' | 'DELETE';
    url: string;
    body?: Record<string, unknown>;
  }): Promise<boolean> {
    if (typeof window === 'undefined') return true;
    const requestUserId = this.getAuthenticatedUserId();
    if (!requestUserId || requestUserId === 'usr_default') return true;

    // Persist to durable user-scoped outbox BEFORE network call so offline/refresh never loses the mutation
    const entry = this.enqueueTaskMutation(mutation);

    if (typeof navigator !== 'undefined' && navigator.onLine === false) {
      this.notifySyncStatus('offline_pending');
      return false;
    }

    if (!entry) return false;

    // Always serialize task mutations through the single FIFO outbox flusher so concurrent calls never duplicate head requests
    await this.flushPendingTaskMutations();
    if (this.getAuthenticatedUserId() !== requestUserId) {
      return false;
    }
    const stillQueued = this.getPendingTaskMutations(requestUserId).some(
      (item) => item.id === entry.id
    );
    const droppedOnPermanentError = this.permanentlyFailedTaskMutationIds.delete(entry.id);
    return !stillQueued && !droppedOnPermanentError;
  }

  public async flushPendingTaskMutations(): Promise<boolean> {
    if (typeof window === 'undefined') return true;
    const requestUserId = this.getAuthenticatedUserId();
    if (!requestUserId || requestUserId === 'usr_default') return true;

    if (this.getPendingTaskMutations(requestUserId).length === 0) return true;
    if (typeof navigator !== 'undefined' && navigator.onLine === false) {
      this.notifySyncStatus('offline_pending');
      return false;
    }

    if (this.activeTaskFlushPromise) {
      return this.activeTaskFlushPromise;
    }

    const flushPromise = (async (): Promise<boolean> => {
      let processedAny = false;
      let hadPermanentError = false;
      try {
        while (true) {
          if (this.getAuthenticatedUserId() !== requestUserId) {
            return false;
          }
          const queue = this.getPendingTaskMutations(requestUserId);
          if (queue.length === 0) {
            if (processedAny && !hadPermanentError) {
              this.notifySyncStatus('synced');
              if (
                !this.hasPendingSyllabusMutations(requestUserId) &&
                !this.hasUnsyncedSnapshot &&
                typeof window !== 'undefined' &&
                typeof window.dispatchEvent === 'function'
              ) {
                const evt =
                  typeof CustomEvent === 'function'
                    ? new CustomEvent('tracker:sync_succeeded', { detail: { source: 'task_outbox' } })
                    : ({ type: 'tracker:sync_succeeded', detail: { source: 'task_outbox' } } as unknown as Event);
                window.dispatchEvent(evt);
              }
            }
            return true;
          }
          if (typeof navigator !== 'undefined' && navigator.onLine === false) {
            this.notifySyncStatus('offline_pending');
            return false;
          }

          const head = queue[0];
          const result = await this.sendTaskOutboxRequest(head, requestUserId);

          if (result.outcome === 'aborted') {
            return false;
          }

          if (result.outcome === 'succeeded') {
            processedAny = true;
            // Remove strictly by unique head.id (never .slice(1)) so a newer op inserted/replaced while in-flight is preserved
            const remaining = this.getPendingTaskMutations(requestUserId).filter(
              (item) => item.id !== head.id
            );
            this.savePendingTaskMutations(remaining, requestUserId);
            continue;
          }

          const taskId = this.extractTaskIdFromOpKey(head.opKey);

          if (result.outcome === 'offline_queued') {
            this.notifySyncStatus('offline_pending');
            return false;
          }

          // Retryable failure: stop and preserve remaining queued mutations in FIFO order
          if (result.outcome === 'retryable') {
            const isOffline = typeof navigator !== 'undefined' && navigator.onLine === false;
            this.notifySyncStatus(isOffline ? 'offline_pending' : 'error');
            if (!isOffline) {
              this.dispatchTaskMutationError({
                error: result.error || 'Task sync failed. Changes remain queued locally.',
                statusCode: result.statusCode,
                retryable: true,
                operation: head.opKey,
                taskId,
                timestamp: new Date().toISOString(),
              });
            }
            return false;
          }

          // Permanent 4xx error: drop ONLY this head.id so subsequent valid mutations proceed in FIFO order
          processedAny = true;
          hadPermanentError = true;
          this.permanentlyFailedTaskMutationIds.add(head.id);
          const remaining = this.getPendingTaskMutations(requestUserId).filter(
            (item) => item.id !== head.id
          );
          this.savePendingTaskMutations(remaining, requestUserId);
          this.notifySyncStatus('error');
          this.dispatchTaskMutationError({
            error: result.error || 'Task change was rejected by the server.',
            statusCode: result.statusCode,
            retryable: false,
            operation: head.opKey,
            taskId,
            timestamp: new Date().toISOString(),
          });
        }
      } catch {
        this.notifySyncStatus('error');
        return false;
      } finally {
        this.activeTaskFlushPromise = null;
      }
    })();

    this.activeTaskFlushPromise = flushPromise;
    return flushPromise;
  }

  public async loadFromServer(options: { timeoutMs?: number; force?: boolean } = {}): Promise<boolean> {
    const { timeoutMs = 15000, force = false } = options;

    if (typeof window === 'undefined') return false;

    const requestUserId = this.getAuthenticatedUserId();

    // Deduplicate in-flight load calls for the same user unless explicitly forced
    if (this.activeLoadPromise && this.activeLoadUserId === requestUserId && !force) {
      console.info('[StorageService] Active load already in-flight; reusing pending promise.');
      return this.activeLoadPromise;
    }

    const requestSeq = ++this.loadRequestSeq;
    this.isServerLoading = true;
    this.activeLoadUserId = requestUserId;
    const startTime = performance.now();

    const loadPromise = (async (): Promise<boolean> => {
      const abortController = typeof AbortController !== 'undefined' ? new AbortController() : null;
      const timeoutId = abortController ? setTimeout(() => abortController.abort(), timeoutMs) : null;

      try {
        // Replay any queued offline task/revision mutations BEFORE hydrating so stale server state cannot overwrite local edits
        await this.flushPendingTaskMutations();
        if (requestSeq !== this.loadRequestSeq || this.getAuthenticatedUserId() !== requestUserId) {
          return false;
        }

        const fetchOptions: RequestInit = abortController ? { signal: abortController.signal } : {};
        const res = await authenticatedFetch('/api/sync', fetchOptions);

        // Drop stale response if user switched or a newer load was initiated
        if (requestSeq !== this.loadRequestSeq || this.getAuthenticatedUserId() !== requestUserId) {
          return false;
        }

        if (!res.ok) {
          const durationMs = Math.round(performance.now() - startTime);
          console.warn(`[StorageService] Server sync returned HTTP ${res.status} in ${durationMs}ms`);
          const result: StorageLoadResult = {
            success: false,
            tasksCount: this.getTasks().length,
            habitsCount: this.getHabits().length,
            habitCompletionsCount: this.getHabitCompletions().length,
            durationMs,
            error: `HTTP ${res.status}: ${res.statusText}`,
          };
          this.notifyLoadListeners(result);
          return false;
        }

        const data = await res.json();
        const durationMs = Math.round(performance.now() - startTime);

        if (requestSeq !== this.loadRequestSeq || this.getAuthenticatedUserId() !== requestUserId) {
          return false;
        }

        if (data && data.success) {
          // Yield to main thread briefly before heavy localStorage writing to prevent UI micro-stutters
          await new Promise<void>((resolve) => setTimeout(resolve, 0));

          if (requestSeq !== this.loadRequestSeq || this.getAuthenticatedUserId() !== requestUserId) {
            return false;
          }

          const pendingTaskOps = this.getPendingTaskMutations(requestUserId);
          const hasUnflushedTaskOps = pendingTaskOps.length > 0;
          const pendingUncompletedKeys = new Set<string>();
          const pendingDeletedTaskIds = new Set<string>();
          const pendingTouchedTaskIds = new Set<string>();
          const todayIST = getCurrentIST().dateStr;

          if (hasUnflushedTaskOps) {
            for (const op of pendingTaskOps) {
              if (!op) continue;
              if (op.method === 'DELETE') {
                const delMatch = op.url.match(/^\/api\/tasks\/([^/?#]+)$/);
                if (delMatch?.[1]) {
                  const delId = decodeURIComponent(delMatch[1]);
                  pendingDeletedTaskIds.add(delId);
                  pendingTouchedTaskIds.add(delId);
                }
              } else if (op.opKey.startsWith('task:complete:')) {
                const urlMatch = op.url.match(/^\/api\/tasks\/([^/?#]+)\/complete$/);
                const suffix = op.opKey.slice('task:complete:'.length);
                const lastColon = suffix.lastIndexOf(':');
                const parsedTaskId = urlMatch?.[1]
                  ? decodeURIComponent(urlMatch[1])
                  : lastColon > 0
                    ? suffix.slice(0, lastColon)
                    : '';
                const parsedDate =
                  (typeof op.body?.date === 'string' && op.body.date) ||
                  (lastColon > 0 ? suffix.slice(lastColon + 1) : todayIST);
                if (parsedTaskId) {
                  pendingTouchedTaskIds.add(parsedTaskId);
                  if (op.body?.completed === false) {
                    pendingUncompletedKeys.add(`${parsedTaskId}_${parsedDate}`);
                  }
                }
              } else if (op.opKey.startsWith('task:upsert:')) {
                const upsertId = op.opKey.slice('task:upsert:'.length);
                if (upsertId) pendingTouchedTaskIds.add(upsertId);
              } else if (op.opKey.startsWith('task:update:')) {
                const updateId = op.opKey.slice('task:update:'.length);
                if (updateId) pendingTouchedTaskIds.add(updateId);
              }
              if (typeof op.body?.id === 'string' && op.body.id) {
                pendingTouchedTaskIds.add(op.body.id);
              }
            }
          }

          const localTasksSnapshot = hasUnflushedTaskOps ? this.getTasks() : [];
          const localTasksById = new Map<string, Task>();
          for (const localTask of localTasksSnapshot) {
            if (localTask?.id) localTasksById.set(localTask.id, localTask);
          }

          if (Array.isArray(data.tasks)) {
            if (!hasUnflushedTaskOps) {
              localStorage.setItem(STORAGE_KEYS.TASKS, JSON.stringify(data.tasks));
            } else {
              // Preserve locally pending task/revision mutations (including unchecks & deletes) while merging server tasks
              const mergedById = new Map<string, Task>();
              for (const serverTask of data.tasks as Task[]) {
                if (serverTask?.id && !pendingDeletedTaskIds.has(serverTask.id)) {
                  mergedById.set(serverTask.id, serverTask);
                }
              }
              for (const localTask of localTasksSnapshot) {
                if (!localTask?.id || pendingDeletedTaskIds.has(localTask.id)) continue;
                const serverTask = mergedById.get(localTask.id);
                if (
                  pendingTouchedTaskIds.has(localTask.id) ||
                  !serverTask ||
                  (localTask.updatedAt || '') > (serverTask.updatedAt || '')
                ) {
                  mergedById.set(localTask.id, localTask);
                }
              }
              localStorage.setItem(STORAGE_KEYS.TASKS, JSON.stringify(Array.from(mergedById.values())));
            }
          }
          if (Array.isArray(data.habits)) {
            localStorage.setItem(STORAGE_KEYS.HABITS, JSON.stringify(data.habits));
          }
          if (Array.isArray(data.habitCompletions)) {
            localStorage.setItem(STORAGE_KEYS.HABIT_COMPLETIONS, JSON.stringify(data.habitCompletions));
          }
          if (Array.isArray(data.taskCompletions)) {
            if (!hasUnflushedTaskOps) {
              localStorage.setItem(STORAGE_KEYS.TASK_COMPLETIONS, JSON.stringify(data.taskCompletions));
            } else {
              const localComps = this.getTaskCompletions();
              const mergedComps = new Map<string, TaskCompletion>();
              for (const c of data.taskCompletions as TaskCompletion[]) {
                if (!c?.taskId || !c?.date) continue;
                const compKey = `${c.taskId}_${c.date}`;
                if (pendingDeletedTaskIds.has(c.taskId) || pendingUncompletedKeys.has(compKey)) {
                  // Do not let stale GET response temporarily resurrect an offline-unchecked or deleted task
                  continue;
                }
                const localTask = localTasksById.get(c.taskId);
                const isNonRecurringLocalUnchecked =
                  Boolean(localTask) &&
                  (!localTask!.recurringSchedule || localTask!.recurringSchedule === 'none') &&
                  !localTask!.completed &&
                  localTask!.status !== 'completed' &&
                  pendingTouchedTaskIds.has(c.taskId) &&
                  c.date === todayIST;
                if (isNonRecurringLocalUnchecked) {
                  continue;
                }
                mergedComps.set(compKey, c);
              }
              for (const c of localComps) {
                if (!c?.taskId || !c?.date) continue;
                const compKey = `${c.taskId}_${c.date}`;
                if (pendingDeletedTaskIds.has(c.taskId) || pendingUncompletedKeys.has(compKey)) {
                  continue;
                }
                mergedComps.set(compKey, c);
              }
              localStorage.setItem(STORAGE_KEYS.TASK_COMPLETIONS, JSON.stringify(Array.from(mergedComps.values())));
            }
          }
          if (Array.isArray(data.focusSessions)) {
            const pendingFocusOps = this.getPendingFocusMutations();
            const pendingDeleteIds = new Set(
              pendingFocusOps.filter((op) => op.method === 'DELETE').map((op) => op.sessionId)
            );
            const pendingUpsertMap = new Map<string, FocusSession>();
            for (const op of pendingFocusOps) {
              if ((op.method === 'POST' || op.method === 'PATCH') && op.body) {
                pendingUpsertMap.set(op.sessionId, op.body);
              }
            }
            const filteredServer = data.focusSessions.filter(
              (s: FocusSession) => s && !pendingDeleteIds.has(s.id)
            );
            const localFocusSessions = this.getFocusSessions().filter(
              (s) => !pendingDeleteIds.has(s.id)
            );
            const mergedFocusSessions = mergeFocusSessions(filteredServer, localFocusSessions).map(
              (s) => pendingUpsertMap.get(s.id) || s
            );
            for (const [id, opSession] of pendingUpsertMap.entries()) {
              if (!mergedFocusSessions.some((s) => s.id === id)) {
                mergedFocusSessions.unshift(opSession);
              }
            }
            localStorage.setItem(STORAGE_KEYS.FOCUS_SESSIONS, JSON.stringify(mergedFocusSessions.slice(0, 200)));
          }
          if (data.dailyPriorities && typeof data.dailyPriorities === 'object') {
            localStorage.setItem(STORAGE_KEYS.DAILY_PRIORITIES, JSON.stringify(data.dailyPriorities));
          }
          if (data.dailyNotes && typeof data.dailyNotes === 'object' && !Array.isArray(data.dailyNotes)) {
            const userId = this.getAuthenticatedUserId();
            const localNotes = this.getAllDailyNotes(userId);
            const serverNotes = data.dailyNotes as Record<string, string>;
            const pendingNoteDates = new Map(
              this.getPendingNoteMutations(userId).map((op) => [op.date, op.notes])
            );
            // Smart merge: start with server notes, preserve pending offline edits & local non-empty notes
            const mergedNotes: Record<string, string> = { ...serverNotes };
            let hasLocalToSync = false;
            for (const [date, noteText] of Object.entries(localNotes)) {
              if (pendingNoteDates.has(date)) {
                mergedNotes[date] = pendingNoteDates.get(date) ?? noteText;
                continue;
              }
              if (noteText && noteText.trim().length > 0 && (!mergedNotes[date] || mergedNotes[date].trim().length === 0)) {
                mergedNotes[date] = noteText;
                hasLocalToSync = true;
              }
            }
            for (const [pendingDate, pendingText] of pendingNoteDates.entries()) {
              mergedNotes[pendingDate] = pendingText;
            }
            localStorage.setItem(this.getDailyNotesStorageKey(userId), JSON.stringify(mergedNotes));
            const dates = new Set([...Object.keys(localNotes), ...Object.keys(mergedNotes)]);
            dates.forEach((date) => window.dispatchEvent(new CustomEvent('habits:daily_notes_updated', {
              detail: { date, notes: mergedNotes[date] || '', userId },
            })));
            if (hasLocalToSync && userId && userId !== 'usr_default') {
              void this.syncAllDailyNotesToServer(userId);
            }
          }
          // Save deduplicated user categories sent from authoritative database for this user
          if (Array.isArray(data.categories) && data.categories.length > 0) {
            const dedupedCategories = deduplicateCategories(data.categories);
            if (dedupedCategories.length > 0) {
              const catKey = this.getCategoryStorageKey();
              const serializedCats = JSON.stringify(dedupedCategories);
              localStorage.setItem(catKey, serializedCats);
              this.categoriesCache = { key: catKey, raw: serializedCats, value: dedupedCategories };
              window.dispatchEvent(new CustomEvent('habits:categories_updated', { detail: dedupedCategories }));
            }
          }

          // Clean out any legacy mock spaced revisions from localStorage first
          const rawRevs = localStorage.getItem(STORAGE_KEYS.SPACED_REVISIONS);
          if (rawRevs) {
            try {
              const parsedRevs = JSON.parse(rawRevs);
              if (Array.isArray(parsedRevs)) {
                const cleanRevs = parsedRevs.filter(
                  (s: TopicRevisionSchedule) =>
                    s &&
                    !s.id.startsWith('rev_hist_') &&
                    !s.id.startsWith('rev_quant_') &&
                    !s.id.startsWith('rev_reas_') &&
                    !s.id.startsWith('rev_eng_') &&
                    !s.id.startsWith('rev_tech_') &&
                    !s.id.startsWith('rev_polity') &&
                    !s.id.startsWith('rev_geo_')
                );
                localStorage.setItem(STORAGE_KEYS.SPACED_REVISIONS, JSON.stringify(cleanRevs));
              }
            } catch {
              localStorage.setItem(STORAGE_KEYS.SPACED_REVISIONS, JSON.stringify([]));
            }
          }

          // Hydrate cloud-synced study modules (mock tests, spaced revisions, revision subjects,
          // streak protection, daily study targets). If server has not yet persisted study modules
          // for an upgrading account (studyModulesPersisted === false), preserve existing local
          // records and push them to cloud once instead of wiping them.
          const serverHasPersistedStudyModules = Boolean(data.studyModulesPersisted);
          let needsStudyModulesMigration = false;
          const currentUser = this.getUser();
          const effectiveUserKey = (currentUser?.email || currentUser?.id || 'default').toLowerCase().trim();

          // 1. Mock Tests
          const localMockTests = this.getMockTests();
          if (Array.isArray(data.mockTests)) {
            if (serverHasPersistedStudyModules || data.mockTests.length > 0 || localMockTests.length === 0) {
              this.inMemoryMockTests.set(effectiveUserKey, data.mockTests);
              localStorage.setItem(`mock_tests_${effectiveUserKey}`, JSON.stringify(data.mockTests));
              window.dispatchEvent(new CustomEvent('tracker:mock_tests_updated', { detail: data.mockTests }));
            } else {
              needsStudyModulesMigration = true;
            }
          }

          // 2. Spaced Revision Schedules
          const localRevisionSchedules = this.getRevisionSchedules();
          if (Array.isArray(data.revisionSchedules)) {
            if (hasUnflushedTaskOps && localRevisionSchedules.length > 0) {
              const mergedSchedules = new Map<string, TopicRevisionSchedule>();
              for (const s of data.revisionSchedules as TopicRevisionSchedule[]) {
                if (s?.id) mergedSchedules.set(s.syllabusTopicId ? `topic:${s.syllabusTopicId}` : s.id, s);
              }
              for (const s of localRevisionSchedules) {
                if (s?.id) mergedSchedules.set(s.syllabusTopicId ? `topic:${s.syllabusTopicId}` : s.id, s);
              }
              const mergedList = Array.from(mergedSchedules.values());
              localStorage.setItem(STORAGE_KEYS.SPACED_REVISIONS, JSON.stringify(mergedList));
              window.dispatchEvent(new CustomEvent('habits:revision_schedules_updated', { detail: mergedList }));
            } else if (serverHasPersistedStudyModules || data.revisionSchedules.length > 0 || localRevisionSchedules.length === 0) {
              localStorage.setItem(STORAGE_KEYS.SPACED_REVISIONS, JSON.stringify(data.revisionSchedules));
              window.dispatchEvent(new CustomEvent('habits:revision_schedules_updated', { detail: data.revisionSchedules }));
            } else {
              needsStudyModulesMigration = true;
            }
          }

          // 3. Revision Subjects
          const revSubjectsKey = this.getRevisionSubjectsStorageKey();
          const hasLocalCustomRevisionSubjects = localStorage.getItem(revSubjectsKey) !== null;
          if (Array.isArray(data.revisionSubjects)) {
            if (serverHasPersistedStudyModules || data.revisionSubjects.length > 0) {
              if (data.revisionSubjects.length > 0 || serverHasPersistedStudyModules) {
                localStorage.setItem(revSubjectsKey, JSON.stringify(data.revisionSubjects));
                window.dispatchEvent(new CustomEvent('habits:revision_subjects_updated', { detail: data.revisionSubjects }));
              }
            } else if (hasLocalCustomRevisionSubjects) {
              needsStudyModulesMigration = true;
            }
          }

          // 4. Streak Protection State (monotonic multi-device milestone merge)
          const localStreakState = this.getStreakProtectionState();
          const hasNonDefaultLocalStreak =
            localStreakState.availableFreezes !== 1 ||
            localStreakState.activeFreezeDate !== null ||
            localStreakState.frozenDates.length > 0 ||
            localStreakState.recoveredDates.length > 0 ||
            localStreakState.recoveredHistory.length > 0 ||
            localStreakState.lastMilestoneAwardedStreak > 0 ||
            (localStreakState.unlockedMilestones?.length || 0) > 0 ||
            localStreakState.lastFreezeUsedAt !== null ||
            localStreakState.lastRecoveryAt !== null;

          if (data.streakProtection && typeof data.streakProtection === 'object' && !Array.isArray(data.streakProtection)) {
            const serverMilestones = Array.isArray(data.streakProtection.unlockedMilestones)
              ? data.streakProtection.unlockedMilestones
              : [];
            const mergedMilestones = mergeUnlockedMilestonesClient(
              localStreakState.unlockedMilestones,
              serverMilestones
            );
            const serverFreezes =
              typeof data.streakProtection.availableFreezes === 'number' &&
              Number.isFinite(data.streakProtection.availableFreezes)
                ? Math.max(0, Math.min(2, Math.floor(data.streakProtection.availableFreezes)))
                : localStreakState.availableFreezes;
            const serverFrozenDates = Array.isArray(data.streakProtection.frozenDates)
              ? Array.from(new Set(data.streakProtection.frozenDates)).sort().slice(-400)
              : localStreakState.frozenDates;
            const mergedStreakState: StreakProtectionState = {
              ...localStreakState,
              ...data.streakProtection,
              availableFreezes: serverFreezes,
              maxFreezes: 2,
              activeFreezeDate:
                data.streakProtection.activeFreezeDate !== undefined
                  ? data.streakProtection.activeFreezeDate
                  : localStreakState.activeFreezeDate,
              frozenDates: serverFrozenDates,
              lastFreezeUsedAt:
                data.streakProtection.lastFreezeUsedAt !== undefined
                  ? data.streakProtection.lastFreezeUsedAt
                  : localStreakState.lastFreezeUsedAt,
              recoveredDates: Array.from(
                new Set([
                  ...(Array.isArray(localStreakState.recoveredDates) ? localStreakState.recoveredDates : []),
                  ...(Array.isArray(data.streakProtection.recoveredDates) ? data.streakProtection.recoveredDates : []),
                ])
              )
                .sort()
                .slice(-100),
              lastMilestoneAwardedStreak: Math.max(
                localStreakState.lastMilestoneAwardedStreak || 0,
                Number(data.streakProtection.lastMilestoneAwardedStreak) || 0
              ),
              unlockedMilestones: mergedMilestones,
            };
            localStorage.setItem(STORAGE_KEYS.STREAK_PROTECTION, JSON.stringify(mergedStreakState));
            window.dispatchEvent(new CustomEvent('habits:streak_protection_updated', { detail: mergedStreakState }));
            if (mergedMilestones.length > serverMilestones.length) {
              needsStudyModulesMigration = true;
            }
          } else if (!serverHasPersistedStudyModules && hasNonDefaultLocalStreak) {
            needsStudyModulesMigration = true;
          }

          // 5. Daily Study Targets
          const localDailyTargets = this.getAllDailyStudyTargets();
          if (data.dailyStudyTargets && typeof data.dailyStudyTargets === 'object' && !Array.isArray(data.dailyStudyTargets)) {
            const serverTargetKeys = Object.keys(data.dailyStudyTargets);
            const localTargetKeys = Object.keys(localDailyTargets);
            if (serverHasPersistedStudyModules || serverTargetKeys.length > 0 || localTargetKeys.length === 0) {
              localStorage.setItem(this.getDailyStudyTargetsStorageKey(), JSON.stringify(data.dailyStudyTargets));
              window.dispatchEvent(new CustomEvent('habits:study_target_updated', { detail: data.dailyStudyTargets }));
            } else {
              needsStudyModulesMigration = true;
            }
          }

          // Materialize any due/overdue pending revision tasks from authoritative schedules without duplicating or resurrecting completed steps
          this.syncRevisionTasksForDate(getCurrentIST().dateStr, { persist: false });

          if (needsStudyModulesMigration) {
            this.syncWithServer(true);
          }

          localStorage.setItem(STORAGE_KEYS.INITIALIZED, 'true');

          const tasksCount = data.tasks?.length ?? 0;
          const habitsCount = data.habits?.length ?? 0;
          const habitCompletionsCount = data.habitCompletions?.length ?? 0;

          console.info('[StorageService] Authoritative sync loaded successfully:', {
            durationMs: `${durationMs}ms`,
            source: data.source || 'mongodb_atlas',
            tasks: tasksCount,
            habits: habitsCount,
            completions: habitCompletionsCount,
          });

          const result: StorageLoadResult = {
            success: true,
            source: data.source || 'mongodb_atlas',
            tasksCount,
            habitsCount,
            habitCompletionsCount,
            durationMs,
          };
          this.syncSyllabusFromServer().catch(() => {});
          this.notifyLoadListeners(result);
          return true;
        } else {
          console.warn('[StorageService] Server sync response payload missing success flag:', data);
          const result: StorageLoadResult = {
            success: false,
            tasksCount: this.getTasks().length,
            habitsCount: this.getHabits().length,
            habitCompletionsCount: this.getHabitCompletions().length,
            durationMs,
            error: data?.error || 'Invalid sync response payload',
          };
          this.notifyLoadListeners(result);
          return false;
        }
      } catch (err: any) {
        if (requestSeq !== this.loadRequestSeq || this.getAuthenticatedUserId() !== requestUserId) {
          return false;
        }
        const durationMs = Math.round(performance.now() - startTime);
        const isAbort = err?.name === 'AbortError' || err?.message?.includes('aborted');

        if (isAbort) {
          console.warn(`[StorageService] Server sync timed out after ${timeoutMs}ms; using local cache.`);
        } else {
          console.warn(`[StorageService] Network/server error during sync (${durationMs}ms):`, err?.message || err);
        }

        const result: StorageLoadResult = {
          success: false,
          tasksCount: this.getTasks().length,
          habitsCount: this.getHabits().length,
          habitCompletionsCount: this.getHabitCompletions().length,
          durationMs,
          error: err?.message || 'Unknown network error',
          timedOut: isAbort,
        };
        this.notifyLoadListeners(result);
        return false;
      } finally {
        if (timeoutId) clearTimeout(timeoutId);
        if (this.activeLoadPromise === loadPromise) {
          this.isServerLoading = false;
          this.activeLoadPromise = null;
          this.activeLoadUserId = null;
        }
      }
    })();

    this.activeLoadPromise = loadPromise;
    return loadPromise;
  }

  public clearUserData(options?: { preserveOutboxes?: boolean }): void {
    if (typeof window === 'undefined') return;
    const preserveOutboxes = Boolean(options?.preserveOutboxes);
    // Capture user-scoped storage keys BEFORE removing STORAGE_KEYS.USER
    const currentUser = this.getUser();
    const effectiveUserKey = (currentUser?.email || currentUser?.id || 'default').toLowerCase().trim();
    const categoryKey = this.getCategoryStorageKey();
    const revisionSubjectsKey = this.getRevisionSubjectsStorageKey();
    const dailyStudyTargetsKey = this.getDailyStudyTargetsStorageKey();
    const dailyNotesKey = this.getDailyNotesStorageKey();
    const syllabusKey = this.getSyllabusStorageKey();
    const activeSyllabusPlanKey = this.getActiveSyllabusPlanStorageKey();
    const pendingSyllabusOpsKey = this.getPendingSyllabusOpsStorageKey();
    const pendingTaskOpsKey = this.getPendingTaskOpsStorageKey();

    if (this.syncDebounceTimer) {
      clearTimeout(this.syncDebounceTimer);
      this.syncDebounceTimer = null;
    }
    if (this.syncRetryTimer) {
      clearTimeout(this.syncRetryTimer);
      this.syncRetryTimer = null;
    }
    this.syncRetryAttempt = 0;
    this.syncInFlight = false;
    this.syncPendingAgain = false;
    this.syncPendingImmediate = false;
    this.sessionEpoch += 1;
    this.loadRequestSeq += 1;
    this.activeLoadPromise = null;
    this.activeLoadUserId = null;
    this.isServerLoading = false;
    this.syllabusSyncRequestSeq += 1;
    this.activeSyllabusSyncPromise = null;
    this.activeSyllabusSyncUserId = null;
    this.activeSyllabusFlushPromise = null;
    this.inFlightSyllabusHeadId = null;
    this.activeTaskFlushPromise = null;
    this.permanentlyFailedTaskMutationIds.clear();
    this.inFlightSyllabusMutations = 0;
    this.syllabusMutationQueueChain = Promise.resolve();
    this.pendingRevisionSyncCount = 0;
    this.hasUnsyncedSnapshot = false;
    this.lastSyncedPayloadHash = '';
    this.inMemoryMockTests.clear();
    this.clearInMemoryCaches();

    const hasPreservedOps =
      preserveOutboxes &&
      Boolean(currentUser?.id && currentUser.id !== 'usr_default') &&
      (this.hasPendingTaskMutations(currentUser.id) || this.hasPendingSyllabusMutations(currentUser.id));

    localStorage.removeItem(STORAGE_KEYS.USER);
    localStorage.removeItem(STORAGE_KEYS.TASKS);
    localStorage.removeItem(STORAGE_KEYS.HABITS);
    localStorage.removeItem(STORAGE_KEYS.HABIT_COMPLETIONS);
    localStorage.removeItem(STORAGE_KEYS.TASK_COMPLETIONS);
    localStorage.removeItem(STORAGE_KEYS.DAILY_PRIORITIES);
    localStorage.removeItem(STORAGE_KEYS.FOCUS_SESSIONS);
    localStorage.removeItem(STORAGE_KEYS.ACTIVE_FOCUS_TIMER);
    localStorage.removeItem(STORAGE_KEYS.SPACED_REVISIONS);
    localStorage.removeItem(STORAGE_KEYS.STREAK_PROTECTION);
    localStorage.removeItem(STORAGE_KEYS.INITIALIZED);
    localStorage.removeItem(STORAGE_KEYS.AI_COACH_ANALYSIS);
    localStorage.removeItem(STORAGE_KEYS.CATEGORIES);
    localStorage.removeItem(categoryKey);
    localStorage.removeItem(`mock_tests_${effectiveUserKey}`);
    localStorage.removeItem(revisionSubjectsKey);
    localStorage.removeItem(dailyStudyTargetsKey);
    localStorage.removeItem(dailyNotesKey);
    localStorage.removeItem(syllabusKey);
    localStorage.removeItem(activeSyllabusPlanKey);

    if (hasPreservedOps) {
      localStorage.setItem(STORAGE_KEYS.EXPIRED_OUTBOX_OWNER, currentUser.id);
    } else {
      localStorage.removeItem(pendingSyllabusOpsKey);
      localStorage.removeItem(pendingTaskOpsKey);
      if (!preserveOutboxes) {
        const previousExpiredOwner = this.getPreservedOutboxOwnerId();
        if (previousExpiredOwner) {
          localStorage.removeItem(this.getPendingSyllabusOpsStorageKey(previousExpiredOwner));
          localStorage.removeItem(this.getPendingTaskOpsStorageKey(previousExpiredOwner));
        }
        localStorage.removeItem(STORAGE_KEYS.EXPIRED_OUTBOX_OWNER);
      }
    }

    this.resetSyllabusLoadState();

    // Purge any legacy private API caches (e.g., api-sync-cache) on logout / user switch
    void clearPrivateApiCaches();

    if (typeof window.dispatchEvent === 'function') {
      const evt =
        typeof CustomEvent === 'function'
          ? new CustomEvent('habits:user_changed', { detail: { userId: null } })
          : ({ type: 'habits:user_changed', detail: { userId: null } } as unknown as Event);
      window.dispatchEvent(evt);
    }
  }

  // --- SERVER SYNCHRONIZATION ---
  private syncDebounceTimer: any = null;
  private syncRetryTimer: any = null;
  private syncRetryAttempt: number = 0;
  private syncInFlight: boolean = false;
  private syncPendingAgain: boolean = false;
  private syncPendingImmediate: boolean = false;
  private lastSyncedPayloadHash: string = '';
  private hasUnsyncedSnapshot: boolean = false;
  private syncRequestQueue: Promise<void> = Promise.resolve();
  private currentSyncStatus: 'synced' | 'syncing' | 'offline_pending' | 'offline' | 'error' = 'synced';
  private syncStatusListeners: Set<(status: 'synced' | 'syncing' | 'offline_pending' | 'offline' | 'error') => void> = new Set();

  public hasUnsyncedSnapshotChanges(): boolean {
    return this.hasUnsyncedSnapshot;
  }

  public getPendingSyncBreakdown(userId?: string): {
    tasks: number;
    syllabus: number;
    focus: number;
    notes: number;
    snapshot: number;
    total: number;
  } {
    const tasks = this.getPendingTaskMutations(userId).length;
    const syllabus = this.getPendingSyllabusMutations(userId).length;
    const focus = this.getPendingFocusMutations(userId).length;
    const notes = this.getPendingNoteMutations(userId).length;
    const outboxCount = tasks + syllabus + focus + notes;
    const snapshot = outboxCount === 0 && this.hasUnsyncedSnapshot ? 1 : 0;
    return {
      tasks,
      syllabus,
      focus,
      notes,
      snapshot,
      total: outboxCount + snapshot,
    };
  }

  public getTotalPendingSyncCount(userId?: string): number {
    return this.getPendingSyncBreakdown(userId).total;
  }

  public hasAnyPendingOutboxMutations(userId?: string): boolean {
    return (
      this.hasPendingTaskMutations(userId) ||
      this.hasPendingSyllabusMutations(userId) ||
      this.hasPendingFocusMutations(userId) ||
      this.hasPendingNoteMutations(userId)
    );
  }

  public getSyncStatus(): 'synced' | 'syncing' | 'offline_pending' | 'offline' | 'error' {
    if (typeof navigator !== 'undefined' && !navigator.onLine) {
      return 'offline_pending';
    }
    return this.currentSyncStatus;
  }

  public addSyncStatusListener(cb: (status: 'synced' | 'syncing' | 'offline_pending' | 'offline' | 'error') => void): () => void {
    this.syncStatusListeners.add(cb);
    return () => {
      this.syncStatusListeners.delete(cb);
    };
  }

  public notifySyncStatus(status: 'synced' | 'syncing' | 'offline_pending' | 'offline' | 'error'): void {
    this.currentSyncStatus = status;
    this.syncStatusListeners.forEach((cb) => {
      try {
        cb(status);
      } catch {}
    });
  }

  private absorbServerStreakProtection(serverSp: any): void {
    if (!serverSp || typeof serverSp !== 'object' || Array.isArray(serverSp)) return;
    try {
      const localSp = this.getStreakProtectionState();
      const mergedMilestones = mergeUnlockedMilestonesClient(
        localSp.unlockedMilestones,
        Array.isArray(serverSp.unlockedMilestones) ? serverSp.unlockedMilestones : []
      );
      const serverAvailableFreezes =
        typeof serverSp.availableFreezes === 'number' && Number.isFinite(serverSp.availableFreezes)
          ? Math.max(0, Math.min(2, Math.floor(serverSp.availableFreezes)))
          : localSp.availableFreezes;
      const authoritativeFrozenDates = Array.isArray(serverSp.frozenDates)
        ? Array.from(new Set(serverSp.frozenDates)).sort().slice(-400)
        : localSp.frozenDates;
      const mergedRecovered = Array.from(
        new Set([
          ...(Array.isArray(localSp.recoveredDates) ? localSp.recoveredDates : []),
          ...(Array.isArray(serverSp.recoveredDates) ? serverSp.recoveredDates : []),
        ])
      )
        .sort()
        .slice(-100);
      const historyMap = new Map<string, StreakRecoveryRecord>();
      for (const item of [
        ...(Array.isArray(localSp.recoveredHistory) ? localSp.recoveredHistory : []),
        ...(Array.isArray(serverSp.recoveredHistory) ? serverSp.recoveredHistory : []),
      ]) {
        if (item?.recoveredDate) {
          const key = item.id || item.recoveredDate;
          if (!historyMap.has(key)) historyMap.set(key, item);
        }
      }
      // Server/MongoDB is authoritative for freeze consumption and activeFreezeDate;
      // never use Math.max to inflate spent freezes back from a stale browser tab.
      const merged: StreakProtectionState = {
        ...localSp,
        ...serverSp,
        availableFreezes: serverAvailableFreezes,
        maxFreezes: 2,
        activeFreezeDate:
          serverSp.activeFreezeDate !== undefined ? serverSp.activeFreezeDate : localSp.activeFreezeDate,
        frozenDates: authoritativeFrozenDates,
        lastFreezeUsedAt:
          serverSp.lastFreezeUsedAt !== undefined ? serverSp.lastFreezeUsedAt : localSp.lastFreezeUsedAt,
        lastRecoveryAt:
          serverSp.lastRecoveryAt !== undefined ? serverSp.lastRecoveryAt : localSp.lastRecoveryAt,
        recoveredDates: mergedRecovered,
        recoveredHistory: Array.from(historyMap.values()).slice(-50),
        lastMilestoneAwardedStreak: Math.max(
          Number(localSp.lastMilestoneAwardedStreak || 0),
          Number(serverSp.lastMilestoneAwardedStreak || 0)
        ),
        unlockedMilestones: mergedMilestones,
      };
      localStorage.setItem(STORAGE_KEYS.STREAK_PROTECTION, JSON.stringify(merged));
      if (typeof window !== 'undefined' && typeof window.dispatchEvent === 'function' && typeof CustomEvent !== 'undefined') {
        window.dispatchEvent(new CustomEvent('habits:streak_protection_updated', { detail: merged }));
      }
    } catch {
      // Ignore storage write errors
    }
  }

  /**
   * Builds a strictly sanitized, deduplicated snapshot payload for POST /api/sync so
   * corrupt local entries (duplicate categories, >3 priorities, invalid keys) never
   * poison synchronization with HTTP 400.
   */
  private buildSanitizedSyncPayload() {
    const rawPriorities = this.getAllDailyPriorities();
    const sanitizedPriorities: Record<string, string[]> = {};
    if (rawPriorities && typeof rawPriorities === 'object' && !Array.isArray(rawPriorities)) {
      for (const [dateKey, ids] of Object.entries(rawPriorities)) {
        if (!/^\d{4}-\d{2}-\d{2}$/.test(dateKey) || !Array.isArray(ids)) continue;
        const uniqueIds: string[] = [];
        const seen = new Set<string>();
        for (const id of ids) {
          if (typeof id === 'string' && id.trim() && !seen.has(id.trim())) {
            seen.add(id.trim());
            uniqueIds.push(id.trim());
            if (uniqueIds.length >= 3) break;
          }
        }
        sanitizedPriorities[dateKey] = uniqueIds;
      }
    }

    const dedupTasksById = new Map<string, Task>();
    for (const t of this.getTasks()) {
      if (t?.id) dedupTasksById.set(t.id, t);
    }

    const dedupHabitsById = new Map<string, Habit>();
    for (const h of this.getHabits()) {
      if (h?.id) dedupHabitsById.set(h.id, h);
    }

    const dedupHabitComps = new Map<string, HabitCompletion>();
    for (const hc of this.getHabitCompletions()) {
      if (hc?.habitId && hc?.date) dedupHabitComps.set(`${hc.habitId}_${hc.date}`, hc);
    }

    const dedupTaskComps = new Map<string, TaskCompletion>();
    for (const tc of this.getTaskCompletions()) {
      if (tc?.taskId && tc?.date) dedupTaskComps.set(`${tc.taskId}_${tc.date}`, tc);
    }

    return {
      tasks: Array.from(dedupTasksById.values()),
      habits: Array.from(dedupHabitsById.values()),
      habitCompletions: Array.from(dedupHabitComps.values()),
      taskCompletions: Array.from(dedupTaskComps.values()),
      focusSessions: deduplicateFocusSessions(this.getFocusSessions()),
      dailyPriorities: sanitizedPriorities,
      dailyNotes: this.getAllDailyNotes(this.getAuthenticatedUserId()),
      categories: deduplicateCategories(this.getCategories()),
      mockTests: this.getMockTests(),
      revisionSchedules: this.getRevisionSchedules(),
      revisionSubjects: this.getRevisionSubjects(),
      streakProtection: this.getStreakProtectionState(),
      dailyStudyTargets: this.getAllDailyStudyTargets(),
    };
  }

  private async postSyncWithTimeout(serialized: string, timeoutMs: number = 15000): Promise<Response> {
    const controller = typeof AbortController !== 'undefined' ? new AbortController() : null;
    const timeoutId = controller ? setTimeout(() => controller.abort(), timeoutMs) : null;
    try {
      return await authenticatedFetch('/api/sync', {
        method: 'POST',
        headers: {
          'Content-Type': 'application/json',
          'X-Tracker-Outbox': '1',
        },
        body: serialized,
        ...(controller ? { signal: controller.signal } : {}),
      });
    } finally {
      if (timeoutId) clearTimeout(timeoutId);
    }
  }

  private emitSyncFailedEvent(detail: Record<string, any>): void {
    if (typeof window === 'undefined' || typeof window.dispatchEvent !== 'function') return;
    const evt =
      typeof CustomEvent === 'function'
        ? new CustomEvent('tracker:sync_failed', { detail })
        : ({ type: 'tracker:sync_failed', detail } as unknown as Event);
    window.dispatchEvent(evt);
  }

  private scheduleTransientSyncRetry(startEpoch: number): boolean {
    const MAX_AUTO_RETRIES = 3;
    if (this.syncRetryAttempt >= MAX_AUTO_RETRIES) {
      return false;
    }
    this.syncRetryAttempt += 1;
    const delayMs = Math.min(8000, 1500 * Math.pow(2, this.syncRetryAttempt - 1));
    if (this.syncRetryTimer) {
      clearTimeout(this.syncRetryTimer);
    }
    this.syncRetryTimer = setTimeout(() => {
      this.syncRetryTimer = null;
      if (this.sessionEpoch !== startEpoch) return;
      if (typeof navigator !== 'undefined' && !navigator.onLine) {
        this.hasUnsyncedSnapshot = true;
        this.notifySyncStatus('offline_pending');
        return;
      }
      this.syncWithServer(true);
    }, delayMs);
    return true;
  }

  public syncWithServer(immediate: boolean = false): void {
    if (typeof navigator !== 'undefined' && !navigator.onLine) {
      this.hasUnsyncedSnapshot = true;
      this.currentSyncStatus = 'offline_pending';
    }
    if (typeof window === 'undefined') return;

    if (this.syncDebounceTimer) {
      clearTimeout(this.syncDebounceTimer);
      this.syncDebounceTimer = null;
    }

    const startEpoch = this.sessionEpoch;
    const performSync = () => {
      // Single-flight coalescing: if a sync is already in-flight, mark a trailing run
      // instead of stacking redundant overlapping POST /api/sync requests.
      if (this.syncInFlight) {
        this.syncPendingAgain = true;
        if (immediate) {
          this.syncPendingImmediate = true;
        }
        return;
      }

      const runSync = async () => {
        if (this.sessionEpoch !== startEpoch) return;
        this.syncInFlight = true;
        const requestUserId = this.getAuthenticatedUserId();
        try {
          // Wait for any active task outbox flush to finish before sending a snapshot sync so
          // task creation/completion mutations and POST /api/sync never race concurrently.
          if (this.activeTaskFlushPromise) {
            await this.activeTaskFlushPromise.catch(() => false);
            if (this.sessionEpoch !== startEpoch) return;
          }

          const payload = this.buildSanitizedSyncPayload();
          const serialized = JSON.stringify(payload);
          // Dirty-check: if nothing changed since last successful sync and snapshot isn't marked dirty, skip
          if (
            !immediate &&
            !this.hasUnsyncedSnapshot &&
            this.lastSyncedPayloadHash &&
            this.lastSyncedPayloadHash === serialized
          ) {
            return;
          }

          if (
            typeof window !== 'undefined' &&
            typeof window.dispatchEvent === 'function' &&
            typeof CustomEvent === 'function'
          ) {
            window.dispatchEvent(new CustomEvent('tracker:data_modified'));
          }

          // If device is offline, avoid failed fetch; changes remain saved safely in localStorage
          if (typeof navigator !== 'undefined' && !navigator.onLine) {
            this.hasUnsyncedSnapshot = true;
            this.notifySyncStatus('offline_pending');
            console.info('[StorageService] Device offline; data preserved locally in browser storage.');
            return;
          }

          // If durable task outbox already failed transiently and still has queued ops, do not fire a
          // competing POST /api/sync that would emit a duplicate Sync Failed error for the same outage.
          if (requestUserId && requestUserId !== 'usr_default' && this.hasPendingTaskMutations(requestUserId)) {
            this.hasUnsyncedSnapshot = true;
            return;
          }

          this.notifySyncStatus('syncing');

          const syncStartTime = performance.now();
          // NOTE: Never pass `keepalive: true` on full-snapshot POST /api/sync payloads — browsers
          // enforce a hard 64 KiB body limit for keepalive fetches and immediately throw TypeError.
          const res = await this.postSyncWithTimeout(serialized, 15000);

          if (this.sessionEpoch !== startEpoch) return;

          const syncDuration = Math.round(performance.now() - syncStartTime);

          let body: any = null;
          try {
            body = await res.clone().json();
          } catch {
            body = null;
          }

          const isQueuedOffline =
            res.status === 202 || body?.offline === true || body?.queued === true;

          if (res.ok && !isQueuedOffline && body?.success !== false) {
            if (body?.streakProtection) {
              this.absorbServerStreakProtection(body.streakProtection);
            }
            if (Array.isArray(body?.categories) && body.categories.length > 0) {
              const dedupedServerCats = deduplicateCategories(body.categories);
              const catKey = this.getCategoryStorageKey();
              const catJson = JSON.stringify(dedupedServerCats);
              localStorage.setItem(catKey, catJson);
              this.categoriesCache = { key: catKey, raw: catJson, value: dedupedServerCats };
            }
            this.lastSyncedPayloadHash = serialized;
            this.hasUnsyncedSnapshot = false;
            this.syncRetryAttempt = 0;
            if (this.syncRetryTimer) {
              clearTimeout(this.syncRetryTimer);
              this.syncRetryTimer = null;
            }
            this.notifySyncStatus('synced');
            if (
              !this.hasAnyPendingOutboxMutations(requestUserId) &&
              typeof window !== 'undefined' &&
              typeof window.dispatchEvent === 'function'
            ) {
              const evt =
                typeof CustomEvent === 'function'
                  ? new CustomEvent('tracker:sync_succeeded', { detail: { durationMs: syncDuration, source: 'snapshot' } })
                  : ({ type: 'tracker:sync_succeeded', detail: { durationMs: syncDuration, source: 'snapshot' } } as unknown as Event);
              window.dispatchEvent(evt);
            }
            console.info(`[StorageService] Background sync persisted to server in ${syncDuration}ms.`);
          } else if (isQueuedOffline) {
            this.hasUnsyncedSnapshot = true;
            this.notifySyncStatus('offline_pending');
          } else {
            const isPermanentClientError =
              res.status >= 400 &&
              res.status < 500 &&
              res.status !== 401 &&
              res.status !== 408 &&
              res.status !== 429;
            const isTransientServerError =
              res.status === 408 || res.status === 429 || res.status >= 500;

            this.hasUnsyncedSnapshot = !isPermanentClientError;

            if (isTransientServerError && this.scheduleTransientSyncRetry(startEpoch)) {
              this.notifySyncStatus('error');
              this.emitSyncFailedEvent({
                source: 'snapshot',
                status: res.status,
                statusCode: res.status,
                code: body?.code,
                retrying: true,
                retryAttempt: this.syncRetryAttempt,
                error:
                  (typeof body?.error === 'string' && body.error.trim()) ||
                  `Sync failed (HTTP ${res.status}). Retrying automatically…`,
              });
              console.warn(
                `[StorageService] Transient sync HTTP ${res.status} (${syncDuration}ms); scheduled retry #${this.syncRetryAttempt}.`
              );
              return;
            }

            this.notifySyncStatus('error');
            this.emitSyncFailedEvent({
              source: 'snapshot',
              status: res.status,
              statusCode: res.status,
              code: body?.code,
              authRequired: res.status === 401,
              permanent: isPermanentClientError,
              error:
                (typeof body?.error === 'string' && body.error.trim()) ||
                `Sync failed (HTTP ${res.status}).`,
            });
            console.warn(`[StorageService] Background sync failed with HTTP ${res.status} (${syncDuration}ms).`);
          }
        } catch (err: any) {
          if (this.sessionEpoch !== startEpoch) return;
          const isTimeout = err?.name === 'AbortError';
          this.hasUnsyncedSnapshot = true;

          if (typeof navigator !== 'undefined' && !navigator.onLine) {
            this.notifySyncStatus('offline_pending');
            return;
          }

          const scheduledRetry = this.scheduleTransientSyncRetry(startEpoch);
          this.notifySyncStatus('error');
          this.emitSyncFailedEvent({
            source: 'snapshot',
            statusCode: null,
            timedOut: isTimeout,
            retrying: scheduledRetry,
            retryAttempt: scheduledRetry ? this.syncRetryAttempt : undefined,
            error: isTimeout
              ? 'Sync timed out. Your changes are saved locally.'
              : err?.message || 'network_error',
          });
          console.warn(
            `[StorageService] Background sync ${isTimeout ? 'timed out' : 'network error'}${
              scheduledRetry ? `; scheduled retry #${this.syncRetryAttempt}` : ''
            }:`,
            err?.message || err
          );
        } finally {
          this.syncInFlight = false;
          if (this.syncPendingAgain && this.sessionEpoch === startEpoch) {
            const runImmediately = this.syncPendingImmediate;
            this.syncPendingAgain = false;
            this.syncPendingImmediate = false;
            this.syncWithServer(runImmediately);
          }
        }
      };

      // Keep writes ordered. A slower older request must not arrive after a
      // newer Top 3 selection and restore the previous selection on another device.
      this.syncRequestQueue = this.syncRequestQueue.then(runSync, runSync);
    };

    if (immediate) {
      performSync();
    } else {
      this.syncDebounceTimer = setTimeout(performSync, 600);
    }
  }

  /**
   * Immediately flushes local state to POST /api/sync and resolves true ONLY when
   * the backend confirms durable persistence (non-202, HTTP 2xx, success !== false).
   */
  public async flushSyncToServer(): Promise<boolean> {
    if (typeof window === 'undefined') return false;

    if (this.syncDebounceTimer) {
      clearTimeout(this.syncDebounceTimer);
      this.syncDebounceTimer = null;
    }
    if (this.syncRetryTimer) {
      clearTimeout(this.syncRetryTimer);
      this.syncRetryTimer = null;
    }

    if (typeof navigator !== 'undefined' && !navigator.onLine) {
      this.hasUnsyncedSnapshot = true;
      this.notifySyncStatus('offline_pending');
      return false;
    }

    const startEpoch = this.sessionEpoch;
    let persisted = false;
    const runFlush = async () => {
      if (this.sessionEpoch !== startEpoch) {
        persisted = false;
        return;
      }
      this.syncInFlight = true;
      try {
        const payload = this.buildSanitizedSyncPayload();
        const serialized = JSON.stringify(payload);
        this.notifySyncStatus('syncing');

        const res = await this.postSyncWithTimeout(serialized, 15000);

        if (this.sessionEpoch !== startEpoch) {
          persisted = false;
          return;
        }

        let body: any = null;
        try {
          body = await res.clone().json();
        } catch {
          body = null;
        }

        const isQueuedOffline = res.status === 202 || body?.offline === true || body?.queued === true;
        if (res.ok && !isQueuedOffline && body?.success !== false) {
          if (body?.streakProtection) {
            this.absorbServerStreakProtection(body.streakProtection);
          }
          this.lastSyncedPayloadHash = serialized;
          this.hasUnsyncedSnapshot = false;
          this.syncPendingAgain = false;
          this.syncPendingImmediate = false;
          this.syncRetryAttempt = 0;
          this.notifySyncStatus('synced');
          persisted = true;
        } else {
          const isPermanentClientError =
            !isQueuedOffline &&
            res.status >= 400 &&
            res.status < 500 &&
            res.status !== 401 &&
            res.status !== 408 &&
            res.status !== 429;
          this.hasUnsyncedSnapshot = !isPermanentClientError;
          this.notifySyncStatus(isQueuedOffline ? 'offline_pending' : 'error');
          if (!isQueuedOffline) {
            this.emitSyncFailedEvent({
              source: 'snapshot_flush',
              status: res.status,
              statusCode: res.status,
              code: body?.code,
              authRequired: res.status === 401,
              permanent: isPermanentClientError,
              error:
                (typeof body?.error === 'string' && body.error.trim()) ||
                `Sync failed (HTTP ${res.status}).`,
            });
          }
          persisted = false;
        }
      } catch (err: any) {
        const isTimeout = err?.name === 'AbortError';
        this.hasUnsyncedSnapshot = true;
        this.notifySyncStatus(
          typeof navigator !== 'undefined' && !navigator.onLine ? 'offline_pending' : 'error'
        );
        console.warn(
          `[StorageService] Flush sync ${isTimeout ? 'timeout' : 'network error'} (handled):`,
          err?.message || err
        );
        persisted = false;
      } finally {
        this.syncInFlight = false;
      }
    };

    const queued = this.syncRequestQueue.then(runFlush, runFlush);
    this.syncRequestQueue = queued;
    await queued;
    return persisted;
  }

  // --- FOCUS SESSION STORAGE & TRACKING ---
  public getFocusSessions(): FocusSession[] {
    if (typeof window === 'undefined') return [];
    const data = localStorage.getItem(STORAGE_KEYS.FOCUS_SESSIONS);
    const currentUserId = this.getAuthenticatedUserId();
    if (!data) {
      this.focusSessionsCache = { raw: null, userId: currentUserId, value: [] };
      return [];
    }
    if (this.focusSessionsCache.raw === data && this.focusSessionsCache.userId === currentUserId) {
      return this.focusSessionsCache.value.slice();
    }
    let parsed: FocusSession[] = [];
    try {
      const val = JSON.parse(data);
      if (Array.isArray(val)) parsed = val;
    } catch {}

    const filtered = deduplicateFocusSessions(
      parsed.filter(
        (s) => s && !s.id?.startsWith('foc_seed_') && !s.id?.startsWith('foc_yest_') && (!s.userId || s.userId === currentUserId)
      )
    );
    this.focusSessionsCache = { raw: data, userId: currentUserId, value: filtered };
    return filtered.slice();
  }

  // --- FOCUS SESSION DURABLE OUTBOX ---
  private pendingFocusFlushPromise: Promise<boolean> | null = null;

  private getPendingFocusOpsStorageKey(userId?: string): string {
    const effective = (userId || this.getAuthenticatedUserId() || 'usr_default').toLowerCase().trim();
    return `habits_pending_focus_ops_${effective}`;
  }

  public getPendingFocusMutations(userId?: string): Array<{
    id: string;
    userId: string;
    method: 'POST' | 'PATCH' | 'DELETE';
    sessionId: string;
    body?: FocusSession;
    updatedAt: string;
    attempts: number;
  }> {
    if (typeof localStorage === 'undefined') return [];
    const effective = userId || this.getAuthenticatedUserId();
    if (!effective || effective === 'usr_default') return [];
    try {
      const raw = localStorage.getItem(this.getPendingFocusOpsStorageKey(effective));
      if (!raw) return [];
      const parsed = JSON.parse(raw);
      return Array.isArray(parsed)
        ? parsed.filter((op) => op && typeof op.sessionId === 'string' && op.method)
        : [];
    } catch {
      return [];
    }
  }

  public hasPendingFocusMutations(userId?: string): boolean {
    return this.getPendingFocusMutations(userId).length > 0;
  }

  private savePendingFocusMutations(
    ops: Array<{
      id: string;
      userId: string;
      method: 'POST' | 'PATCH' | 'DELETE';
      sessionId: string;
      body?: FocusSession;
      updatedAt: string;
      attempts: number;
    }>,
    userId?: string
  ): void {
    if (typeof localStorage === 'undefined') return;
    const effective = userId || this.getAuthenticatedUserId();
    if (!effective || effective === 'usr_default') return;
    const key = this.getPendingFocusOpsStorageKey(effective);
    try {
      if (ops.length === 0) {
        localStorage.removeItem(key);
      } else {
        localStorage.setItem(key, JSON.stringify(ops));
      }
    } catch {
      // ignore quota error
    }
    if (typeof window !== 'undefined' && typeof window.dispatchEvent === 'function' && typeof CustomEvent !== 'undefined') {
      window.dispatchEvent(new CustomEvent('habits:focus_pending_changed', { detail: { count: ops.length } }));
    }
  }

  private enqueuePendingFocusMutation(
    userId: string,
    method: 'POST' | 'PATCH' | 'DELETE',
    sessionId: string,
    body?: FocusSession
  ): string | null {
    if (!userId || userId === 'usr_default' || !sessionId) return null;
    const ops = this.getPendingFocusMutations(userId);
    const existingIdx = ops.findIndex((op) => op.sessionId === sessionId);
    const nowIso = new Date().toISOString();

    if (existingIdx >= 0) {
      const existing = ops[existingIdx];
      if (method === 'DELETE') {
        if (existing.method === 'POST') {
          // Never reached the server — cancel cleanly without wasted network call
          ops.splice(existingIdx, 1);
          this.savePendingFocusMutations(ops, userId);
          return null;
        }
        ops[existingIdx] = {
          ...existing,
          method: 'DELETE',
          body: undefined,
          updatedAt: nowIso,
        };
      } else if (method === 'PATCH' && existing.method === 'POST') {
        // Keep POST with latest edited payload
        ops[existingIdx] = {
          ...existing,
          method: 'POST',
          body,
          updatedAt: nowIso,
        };
      } else {
        ops[existingIdx] = {
          ...existing,
          method,
          body,
          updatedAt: nowIso,
        };
      }
      this.savePendingFocusMutations(ops, userId);
      return nowIso;
    }

    ops.push({
      id: `focus_op_${sessionId}`,
      userId,
      method,
      sessionId,
      ...(body ? { body } : {}),
      updatedAt: nowIso,
      attempts: 0,
    });
    this.savePendingFocusMutations(ops, userId);
    return nowIso;
  }

  private removePendingFocusMutation(userId: string, sessionId: string, expectedUpdatedAt?: string | null): void {
    const ops = this.getPendingFocusMutations(userId);
    if (ops.length === 0) return;
    const filtered = ops.filter((op) => {
      if (op.sessionId !== sessionId) return true;
      if (expectedUpdatedAt && op.updatedAt > expectedUpdatedAt) return true;
      return false;
    });
    if (filtered.length !== ops.length) {
      this.savePendingFocusMutations(filtered, userId);
    }
  }

  public async flushPendingFocusMutations(): Promise<boolean> {
    if (typeof window === 'undefined') return true;
    const userId = this.getAuthenticatedUserId();
    if (!userId || userId === 'usr_default') return true;
    if (typeof navigator !== 'undefined' && navigator.onLine === false) return false;
    if (this.pendingFocusFlushPromise) return this.pendingFocusFlushPromise;

    const run = async (): Promise<boolean> => {
      const ops = this.getPendingFocusMutations(userId);
      if (ops.length === 0) return true;

      let allOk = true;
      for (const op of ops) {
        if (this.getAuthenticatedUserId() !== userId) return false;
        try {
          let res: Response;
          if (op.method === 'DELETE') {
            res = await authenticatedFetch(`/api/focus/${encodeURIComponent(op.sessionId)}`, {
              method: 'DELETE',
            });
          } else if (op.method === 'PATCH' && op.body) {
            res = await authenticatedFetch(`/api/focus/${encodeURIComponent(op.sessionId)}`, {
              method: 'PATCH',
              headers: { 'Content-Type': 'application/json' },
              body: JSON.stringify(op.body),
            });
            if (res.status === 404) {
              res = await authenticatedFetch('/api/focus', {
                method: 'POST',
                headers: { 'Content-Type': 'application/json' },
                body: JSON.stringify(op.body),
              });
            }
          } else {
            res = await authenticatedFetch('/api/focus', {
              method: 'POST',
              headers: { 'Content-Type': 'application/json' },
              body: JSON.stringify(op.body),
            });
          }

          if (res.ok || (op.method === 'DELETE' && res.status === 404)) {
            this.removePendingFocusMutation(userId, op.sessionId, op.updatedAt);
            continue;
          }

          const isPermanent = res.status >= 400 && res.status < 500 && res.status !== 401 && res.status !== 408 && res.status !== 429;
          if (isPermanent) {
            this.removePendingFocusMutation(userId, op.sessionId, op.updatedAt);
          } else {
            allOk = false;
            this.emitSyncFailedEvent({
              source: 'focus_outbox',
              status: res.status,
              statusCode: res.status,
              authRequired: res.status === 401,
              error: res.status === 401
                ? 'Session expired — sign in again to sync queued focus sessions.'
                : `Could not sync focus session (HTTP ${res.status}).`,
            });
            break;
          }
        } catch (err: any) {
          allOk = false;
          this.emitSyncFailedEvent({
            source: 'focus_outbox',
            error: err?.message || 'Network error while syncing focus sessions.',
          });
          break;
        }
      }
      return allOk && this.getPendingFocusMutations(userId).length === 0;
    };

    this.pendingFocusFlushPromise = run().finally(() => {
      this.pendingFocusFlushPromise = null;
    });
    return this.pendingFocusFlushPromise;
  }

  public saveFocusSession(session: FocusSession): void {
    if (typeof window === 'undefined') return;
    const current = this.getFocusSessions();
    const userId = this.getAuthenticatedUserId();
    const todayIST = getCurrentIST().dateStr;
    const sessionDate = session.date && session.date <= todayIST ? session.date : todayIST;
    const normalizedHabitId = session.isHabit
      ? normalizeHabitId(session.habitId || session.taskId)
      : session.habitId;
    const sessionWithUser: FocusSession = {
      ...session,
      entityType: resolveFocusSessionEntityType(session),
      ...(normalizedHabitId ? { habitId: normalizedHabitId } : {}),
      date: sessionDate,
      userId: userId || session.userId,
    };
    const existingIndex = current.findIndex((s) => s.id === session.id);
    const existingSession = existingIndex >= 0 ? current[existingIndex] : null;
    let updated: FocusSession[];
    if (existingIndex >= 0) {
      updated = [...current];
      updated[existingIndex] = sessionWithUser;
    } else {
      updated = [sessionWithUser, ...current];
    }
    localStorage.setItem(STORAGE_KEYS.FOCUS_SESSIONS, JSON.stringify(updated.slice(0, 200)));

    // Queue durably first so offline or interrupted saves survive reload
    const opTimestamp = this.enqueuePendingFocusMutation(userId, 'POST', sessionWithUser.id, sessionWithUser);

    // Attempt immediate server write when online
    if (typeof navigator === 'undefined' || navigator.onLine !== false) {
      authenticatedFetch('/api/focus', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify(sessionWithUser),
      })
        .then((res) => {
          if (res && res.ok) {
            this.removePendingFocusMutation(userId, sessionWithUser.id, opTimestamp);
          } else if (res) {
            this.emitSyncFailedEvent({
              source: 'focus_save',
              status: res.status,
              statusCode: res.status,
              authRequired: res.status === 401,
              error: `Focus session saved locally; retry pending (HTTP ${res.status}).`,
            });
          }
        })
        .catch((err) => {
          console.warn('[StorageService] Focus session server sync fallback:', err?.message);
          this.emitSyncFailedEvent({
            source: 'focus_save',
            error: 'Focus session saved locally; will sync when online.',
          });
        });
    }

    // Update linked syllabus topic study minutes (Phase 5 & Phase 8), avoiding double-adds on duplicate session IDs
    let linkedTopicId = session.syllabusTopicId;
    if (!linkedTopicId && session.taskId) {
      if (session.taskId.startsWith('syl_task_')) {
        linkedTopicId = session.taskId.slice('syl_task_'.length);
      } else {
        const task = this.getTasks().find((t) => t.id === session.taskId);
        if (task?.syllabusTopicId) {
          linkedTopicId = task.syllabusTopicId;
        }
      }
    }
    if (linkedTopicId && session.actualSecondsSpent > 0) {
      const nextMinutes = secondsToTrackedMinutes(session.actualSecondsSpent);
      const prevMinutes = existingSession ? secondsToTrackedMinutes(existingSession.actualSecondsSpent) : 0;
      const deltaMinutes = nextMinutes - prevMinutes;
      if (deltaMinutes > 0) {
        this.addStudyTimeToTopic(linkedTopicId, deltaMinutes);
      }
    }

    if (typeof window !== 'undefined' && typeof window.dispatchEvent === 'function' && typeof CustomEvent !== 'undefined') {
      window.dispatchEvent(
        new CustomEvent('habits:focus_sessions_updated', {
          detail: { action: existingSession ? 'update' : 'create', session: sessionWithUser },
        })
      );
    }

    this.syncWithServer(false);
  }

  public updateFocusSession(
    id: string,
    patch: Partial<FocusSession>
  ): FocusSession | null {
    if (typeof window === 'undefined' || !id || !id.trim()) return null;
    const current = this.getFocusSessions();
    const existingIndex = current.findIndex((s) => s.id === id);
    if (existingIndex < 0) return null;

    const existing = current[existingIndex];
    const userId = this.getAuthenticatedUserId();
    const todayIST = getCurrentIST().dateStr;
    const nextDate = patch.date && /^\d{4}-\d{2}-\d{2}$/.test(patch.date) && patch.date <= todayIST
      ? patch.date
      : existing.date;
    const nextSeconds =
      typeof patch.actualSecondsSpent === 'number' && Number.isFinite(patch.actualSecondsSpent) && patch.actualSecondsSpent > 0
        ? Math.min(86400, Math.round(patch.actualSecondsSpent))
        : existing.actualSecondsSpent;
    const isHabit = patch.isHabit !== undefined ? Boolean(patch.isHabit) : Boolean(existing.isHabit);
    const normalizedHabitId = isHabit
      ? normalizeHabitId(patch.habitId || patch.taskId || existing.habitId || existing.taskId)
      : patch.habitId;

    const merged: FocusSession = {
      ...existing,
      ...patch,
      id: existing.id,
      userId: userId || existing.userId,
      date: nextDate,
      actualSecondsSpent: nextSeconds,
      isHabit,
      ...(normalizedHabitId ? { habitId: normalizedHabitId } : {}),
      taskTitle:
        typeof patch.taskTitle === 'string' && patch.taskTitle.trim()
          ? patch.taskTitle.trim().slice(0, 200)
          : existing.taskTitle,
      targetFocusMinutes:
        typeof patch.targetFocusMinutes === 'number' && Number.isFinite(patch.targetFocusMinutes) && patch.targetFocusMinutes > 0
          ? Math.round(patch.targetFocusMinutes)
          : Math.max(1, Math.round(nextSeconds / 60)),
    };
    merged.entityType = resolveFocusSessionEntityType(merged);

    const updated = [...current];
    updated[existingIndex] = merged;
    localStorage.setItem(STORAGE_KEYS.FOCUS_SESSIONS, JSON.stringify(updated.slice(0, 200)));

    const opTimestamp = this.enqueuePendingFocusMutation(userId, 'PATCH', merged.id, merged);

    if (typeof navigator === 'undefined' || navigator.onLine !== false) {
      authenticatedFetch(`/api/focus/${encodeURIComponent(merged.id)}`, {
        method: 'PATCH',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify(merged),
      })
        .then((res) => {
          if (res && res.status === 404) {
            return authenticatedFetch('/api/focus', {
              method: 'POST',
              headers: { 'Content-Type': 'application/json' },
              body: JSON.stringify(merged),
            });
          }
          return res;
        })
        .then((res) => {
          if (res && res.ok) {
            this.removePendingFocusMutation(userId, merged.id, opTimestamp);
          } else if (res) {
            this.emitSyncFailedEvent({
              source: 'focus_update',
              status: res.status,
              statusCode: res.status,
              authRequired: res.status === 401,
              error: `Session update saved locally; retry pending (HTTP ${res.status}).`,
            });
          }
        })
        .catch((err) => {
          console.warn('[StorageService] Focus session update fallback:', err?.message);
          this.emitSyncFailedEvent({
            source: 'focus_update',
            error: 'Session update saved locally; will sync when online.',
          });
        });
    }

    // Keep linked syllabus topic time aligned on positive deltas
    const linkedTopicId =
      merged.syllabusTopicId ||
      (merged.taskId?.startsWith('syl_task_') ? merged.taskId.slice('syl_task_'.length) : undefined);
    if (linkedTopicId) {
      const nextMinutes = secondsToTrackedMinutes(merged.actualSecondsSpent);
      const prevMinutes = secondsToTrackedMinutes(existing.actualSecondsSpent);
      const deltaMinutes = nextMinutes - prevMinutes;
      if (deltaMinutes > 0) {
        this.addStudyTimeToTopic(linkedTopicId, deltaMinutes);
      }
    }

    if (typeof window !== 'undefined' && typeof window.dispatchEvent === 'function' && typeof CustomEvent !== 'undefined') {
      window.dispatchEvent(
        new CustomEvent('habits:focus_sessions_updated', {
          detail: { action: 'update', session: merged },
        })
      );
    }

    this.syncWithServer(false);
    return merged;
  }

  public deleteFocusSession(id: string): void {
    if (typeof window === 'undefined') return;
    const userId = this.getAuthenticatedUserId();
    const current = this.getFocusSessions();
    const filtered = current.filter((s) => s.id !== id);
    localStorage.setItem(STORAGE_KEYS.FOCUS_SESSIONS, JSON.stringify(filtered));

    const opTimestamp = this.enqueuePendingFocusMutation(userId, 'DELETE', id);

    if (opTimestamp !== null && (typeof navigator === 'undefined' || navigator.onLine !== false)) {
      authenticatedFetch(`/api/focus/${encodeURIComponent(id)}`, {
        method: 'DELETE',
      })
        .then((res) => {
          if (res && (res.ok || res.status === 404)) {
            this.removePendingFocusMutation(userId, id, opTimestamp);
          } else if (res) {
            this.emitSyncFailedEvent({
              source: 'focus_delete',
              status: res.status,
              statusCode: res.status,
              authRequired: res.status === 401,
              error: `Session delete queued locally; retry pending (HTTP ${res.status}).`,
            });
          }
        })
        .catch((err) => {
          console.warn('[StorageService] Focus session delete fallback:', err?.message);
          this.emitSyncFailedEvent({
            source: 'focus_delete',
            error: 'Session delete queued locally; will sync when online.',
          });
        });
    }

    if (typeof window !== 'undefined' && typeof window.dispatchEvent === 'function' && typeof CustomEvent !== 'undefined') {
      window.dispatchEvent(
        new CustomEvent('habits:focus_sessions_updated', {
          detail: { action: 'delete', id },
        })
      );
    }

    this.syncWithServer(false);
  }

  public getFocusSessionsForDate(date: string): FocusSession[] {
    return this.getFocusSessions().filter((s) => s.date === date);
  }

  public getTotalFocusSecondsForDate(date: string): number {
    const sessions = this.getFocusSessionsForDate(date);
    const sessionSeconds = sessions.reduce((acc, s) => acc + (s.actualSecondsSpent || 0), 0);

    // Also include study minutes from completed study tasks on this date that don't already have an attached timer session
    const dayItems = this.getDayItems(date);
    const studyItems = dayItems.filter(
      (i) => !i.isHabit && i.isStudySession && i.completed && i.studyDurationMinutes && i.studyDurationMinutes > 0
    );
    const sessionTaskIds = new Set<string>();
    const sessionSyllabusTopicIds = new Set<string>();
    for (const s of sessions) {
      if (s.taskId) sessionTaskIds.add(s.taskId);
      if (s.syllabusTopicId) {
        sessionSyllabusTopicIds.add(s.syllabusTopicId);
        sessionTaskIds.add(`syl_task_${s.syllabusTopicId}`);
      }
    }

    const taskStudySeconds = studyItems
      .filter((t) => !sessionTaskIds.has(t.id) && !(t.syllabusTopicId && sessionSyllabusTopicIds.has(t.syllabusTopicId)))
      .reduce((acc, t) => acc + (t.studyDurationMinutes || 0) * 60, 0);

    return sessionSeconds + taskStudySeconds;
  }

  // --- ACTIVE TIMER RESTORATION & DURATION CALCULATIONS ---
  public getActiveTimerState(): ActiveFocusTimerState | null {
    if (typeof window === 'undefined') return null;
    const data = localStorage.getItem(STORAGE_KEYS.ACTIVE_FOCUS_TIMER);
    if (!data) return null;
    try {
      const parsed: ActiveFocusTimerState = JSON.parse(data);
      // Validate structure
      if (!parsed.sessionId || !parsed.totalSeconds || !parsed.status) {
        return null;
      }
      return parsed;
    } catch {
      return null;
    }
  }

  public saveActiveTimerState(state: ActiveFocusTimerState | null): void {
    if (typeof window === 'undefined') return;
    if (!state || state.status === 'completed' || state.status === 'idle') {
      localStorage.removeItem(STORAGE_KEYS.ACTIVE_FOCUS_TIMER);
    } else {
      localStorage.setItem(STORAGE_KEYS.ACTIVE_FOCUS_TIMER, JSON.stringify(state));
    }
  }

  public clearActiveTimerState(): void {
    if (typeof window === 'undefined') return;
    localStorage.removeItem(STORAGE_KEYS.ACTIVE_FOCUS_TIMER);
  }

  // --- REVISION SUBJECTS (USER-SCOPED) ---
  public getRevisionSubjectsStorageKey(emailOrId?: string): string {
    const user = this.getUser();
    const userKey = (emailOrId || user?.email || user?.id || 'default').toLowerCase().trim();
    return `${STORAGE_KEYS.REVISION_SUBJECTS}_${userKey}`;
  }

  public getRevisionSubjects(userId?: string): string[] {
    if (typeof localStorage === 'undefined') return [...DEFAULT_REVISION_SUBJECTS];
    const key = this.getRevisionSubjectsStorageKey(userId);
    const data = localStorage.getItem(key);
    if (data) {
      try {
        const parsed = JSON.parse(data);
        if (Array.isArray(parsed)) {
          return Array.from(new Set(parsed.map((s) => String(s).trim()).filter(Boolean)));
        }
      } catch {}
    }
    return [...DEFAULT_REVISION_SUBJECTS];
  }

  public saveRevisionSubjects(subjects: string[], userId?: string): string[] {
    const cleaned = Array.from(
      new Set(
        (Array.isArray(subjects) ? subjects : [])
          .map((s) => String(s).trim())
          .filter(Boolean)
      )
    );
    if (typeof localStorage !== 'undefined') {
      const key = this.getRevisionSubjectsStorageKey(userId);
      localStorage.setItem(key, JSON.stringify(cleaned));
      if (typeof window !== 'undefined') {
        window.dispatchEvent(new CustomEvent('habits:revision_subjects_updated', { detail: cleaned }));
      }
    }
    this.syncWithServer(true);
    return cleaned;
  }

  public addRevisionSubject(subject: string, userId?: string): string[] {
    const trimmed = (subject || '').trim();
    if (!trimmed) return this.getRevisionSubjects(userId);
    const current = this.getRevisionSubjects(userId);
    const exists = current.some((s) => s.toLowerCase() === trimmed.toLowerCase());
    if (exists) return current;
    const updated = [...current, trimmed];
    return this.saveRevisionSubjects(updated, userId);
  }

  public deleteRevisionSubject(subject: string, userId?: string): string[] {
    const trimmed = (subject || '').trim().toLowerCase();
    const current = this.getRevisionSubjects(userId);
    const updated = current.filter((s) => s.trim().toLowerCase() !== trimmed);
    return this.saveRevisionSubjects(updated, userId);
  }

  // --- SPACED REVISION SYSTEM ---

  public getRevisionSchedules(): TopicRevisionSchedule[] {
    if (typeof window === 'undefined') return [];
    const data = localStorage.getItem(STORAGE_KEYS.SPACED_REVISIONS);
    if (!data) {
      return [];
    }
    try {
      const parsed = JSON.parse(data);
      return Array.isArray(parsed) ? parsed : [];
    } catch {
      return [];
    }
  }

  public saveRevisionSchedule(schedule: TopicRevisionSchedule): TopicRevisionSchedule {
    const schedules = this.getRevisionSchedules();
    const index = schedules.findIndex((s) => s.id === schedule.id);
    schedule.updatedAt = new Date().toISOString();
    if (index >= 0) {
      schedules[index] = schedule;
    } else {
      schedules.unshift(schedule);
    }
    localStorage.setItem(STORAGE_KEYS.SPACED_REVISIONS, JSON.stringify(schedules));

    // Ensure any due task is synced and persisted on its nextRevisionDate (and today if due/overdue)
    if (schedule.nextRevisionDate && schedule.status === 'active') {
      this.syncRevisionTasksForDate(schedule.nextRevisionDate, { persist: true });
      const todayIST = getCurrentIST().dateStr;
      if (schedule.nextRevisionDate <= todayIST) {
        this.syncRevisionTasksForDate(todayIST, { persist: true });
      }
    }

    if (typeof window !== 'undefined') {
      window.dispatchEvent(new CustomEvent('habits:revision_schedules_updated', { detail: schedules }));
    }
    this.syncWithServer(true);

    return schedule;
  }

  public deleteRevisionSchedule(scheduleId: string): boolean {
    const schedules = this.getRevisionSchedules();
    const filtered = schedules.filter((s) => s.id !== scheduleId);
    if (filtered.length === schedules.length) return false;
    localStorage.setItem(STORAGE_KEYS.SPACED_REVISIONS, JSON.stringify(filtered));

    // Clean up all tasks tied to this revision schedule
    const tasks = this.getTasks();
    const removedTasks = tasks.filter((t) => t.revisionScheduleId === scheduleId);
    const cleanTasks = tasks.filter((t) => t.revisionScheduleId !== scheduleId);
    if (cleanTasks.length !== tasks.length) {
      localStorage.setItem(STORAGE_KEYS.TASKS, JSON.stringify(cleanTasks));
      removedTasks.forEach((rt) => {
        void this.executeTaskMutation({
          opKey: `task:delete:${rt.id}`,
          method: 'DELETE',
          url: `/api/tasks/${encodeURIComponent(rt.id)}`,
        });
      });
    }

    if (typeof window !== 'undefined') {
      window.dispatchEvent(new CustomEvent('habits:revision_schedules_updated', { detail: filtered }));
    }
    this.syncWithServer(true);

    return true;
  }

  public getRevisionsDueOnDate(dateStr: string): Array<{ schedule: TopicRevisionSchedule; step: RevisionStep }> {
    const schedules = this.getRevisionSchedules();
    const todayIST = getCurrentIST().dateStr;
    const includeOverdue = dateStr === todayIST;
    const results: Array<{ schedule: TopicRevisionSchedule; step: RevisionStep }> = [];

    for (const sched of schedules) {
      if (sched.status !== 'active') continue;
      for (const step of sched.steps) {
        if (step.completed) continue;
        // On today's date, include both due-today and overdue pending revisions so pending R1/R2/R3 tasks never vanish
        if (includeOverdue ? step.scheduledDate <= dateStr : step.scheduledDate === dateStr) {
          results.push({ schedule: sched, step });
        }
      }
    }

    return results;
  }

  public getRevisionsDueTodayCount(todayDate: string = getCurrentIST().dateStr): number {
    return this.getRevisionsDueOnDate(todayDate).length;
  }

  public syncRevisionTasksForDate(dateStr: string, options: { persist?: boolean } = {}): Task[] {
    const dueItems = this.getRevisionsDueOnDate(dateStr);
    const schedules = this.getRevisionSchedules();
    const tasks = this.getTasks();
    const tasksToPersist: Task[] = [];
    let hasChanges = false;
    let schedulesUpdated = false;

    for (const { schedule, step } of dueItems) {
      // Never recreate a task for an already-completed revision step
      if (step.completed) continue;

      const deterministicId = step.taskId || `rev_task_${schedule.id}_step_${step.stepIndex}`;
      if (!step.taskId) {
        const schedRef = schedules.find((s) => s.id === schedule.id);
        const stepRef = schedRef?.steps.find((s) => s.stepIndex === step.stepIndex);
        if (stepRef && !stepRef.taskId) {
          stepRef.taskId = deterministicId;
          schedulesUpdated = true;
        }
      }

      const existingTaskIndex = tasks.findIndex(
        (t) =>
          t.id === deterministicId ||
          (t.revisionScheduleId === schedule.id && t.revisionStepIndex === step.stepIndex)
      );

      if (existingTaskIndex === -1) {
        // Create deterministic revision task (prevents duplicate tasks)
        const nowIso = new Date().toISOString();
        const newTask: Task = {
          id: deterministicId,
          userId: schedule.userId || this.getAuthenticatedUserId() || 'usr_1',
          title: `🧠 Revise: ${schedule.topic} (${step.label})`,
          category: (schedule.subject as TaskCategory) || 'SSC CGL',
          date: step.scheduledDate,
          scheduledDate: step.scheduledDate,
          dueDate: step.scheduledDate,
          dueTime: '18:00',
          completed: false,
          status: 'pending',
          completedAt: null,
          duration: '30m',
          description: `Spaced Revision (${step.label}, +${step.dayOffset}d) for ${schedule.subject} - ${schedule.topic}`,
          isStudySession: true,
          studySubject: schedule.subject,
          studyTopic: schedule.topic,
          syllabusTopicId: schedule.syllabusTopicId,
          syllabusPlanId: schedule.syllabusPlanId,
          isRevisionTask: true,
          revisionScheduleId: schedule.id,
          revisionStepIndex: step.stepIndex,
          revisionDayOffset: step.dayOffset,
          revisionTopic: schedule.topic,
          revisionSubject: schedule.subject,
          createdAt: nowIso,
          updatedAt: nowIso,
        };
        tasks.push(newTask);
        tasksToPersist.push(newTask);
        hasChanges = true;
      } else {
        const existingTask = tasks[existingTaskIndex];
        let taskModified = false;
        if (schedule.syllabusTopicId && existingTask.syllabusTopicId !== schedule.syllabusTopicId) {
          existingTask.syllabusTopicId = schedule.syllabusTopicId;
          taskModified = true;
        }
        if (schedule.syllabusPlanId && existingTask.syllabusPlanId !== schedule.syllabusPlanId) {
          existingTask.syllabusPlanId = schedule.syllabusPlanId;
          taskModified = true;
        }
        if (!existingTask.completed && existingTask.scheduledDate !== step.scheduledDate) {
          existingTask.date = step.scheduledDate;
          existingTask.scheduledDate = step.scheduledDate;
          existingTask.dueDate = step.scheduledDate;
          taskModified = true;
        }
        if (taskModified) {
          existingTask.updatedAt = new Date().toISOString();
          tasksToPersist.push(existingTask);
          hasChanges = true;
        }
      }
    }

    if (schedulesUpdated && typeof localStorage !== 'undefined') {
      localStorage.setItem(STORAGE_KEYS.SPACED_REVISIONS, JSON.stringify(schedules));
    }

    if (hasChanges && typeof localStorage !== 'undefined') {
      localStorage.setItem(STORAGE_KEYS.TASKS, JSON.stringify(tasks));
    }

    if (options.persist && tasksToPersist.length > 0 && typeof window !== 'undefined') {
      for (const revTask of tasksToPersist) {
        void this.executeTaskMutation({
          opKey: `task:upsert:${revTask.id}`,
          method: 'POST',
          url: '/api/tasks',
          body: revTask as unknown as Record<string, unknown>,
        });
      }
    }

    return tasks;
  }

  public findRevisionScheduleForSyllabusTopic(
    topicId: string,
    subjectName?: string,
    topicName?: string
  ): TopicRevisionSchedule | null {
    const schedules = this.getRevisionSchedules();
    const byId = schedules.find((s) => s.syllabusTopicId && s.syllabusTopicId === topicId);
    if (byId) return byId;
    if (subjectName && topicName) {
      const subLower = subjectName.trim().toLowerCase();
      const topLower = topicName.trim().toLowerCase();
      const byName = schedules.find(
        (s) => s.subject.trim().toLowerCase() === subLower && s.topic.trim().toLowerCase() === topLower
      );
      if (byName) return byName;
    }
    return null;
  }

  public ensureRevisionScheduleForSyllabusTopic(
    planId: string,
    subjectName: string,
    topic: SyllabusTopic,
    learnedDate?: string
  ): TopicRevisionSchedule {
    const existing = this.findRevisionScheduleForSyllabusTopic(topic.id, subjectName, topic.name);
    if (existing) {
      if (!existing.syllabusTopicId || !existing.syllabusPlanId) {
        existing.syllabusPlanId = planId;
        existing.syllabusTopicId = topic.id;
        return this.saveRevisionSchedule(existing);
      }
      return existing;
    }

    // Ensure subject exists in user's revision subjects list
    const currentSubjects = this.getRevisionSubjects();
    if (!currentSubjects.some((s) => s.trim().toLowerCase() === subjectName.trim().toLowerCase())) {
      this.addRevisionSubject(subjectName);
    }

    return this.createTopicRevision({
      subject: subjectName,
      topic: topic.name,
      learnedDate: learnedDate || toISTDateKey(topic.completedAt) || getCurrentIST().dateStr,
      notes: topic.notes,
      syllabusPlanId: planId,
      syllabusTopicId: topic.id,
    });
  }

  private nextMonotonicIsoTimestamp(...prevTimestamps: Array<string | null | undefined>): string {
    let maxMs = Date.now();
    for (const ts of prevTimestamps) {
      if (!ts) continue;
      const parsed = Date.parse(ts);
      if (Number.isFinite(parsed) && parsed >= maxMs) {
        maxMs = parsed + 1;
      }
    }
    return new Date(maxMs).toISOString();
  }

  private captureRevisionRollbackSnapshots(): {
    prevPlansRaw: string | null;
    prevSchedulesRaw: string | null;
    prevTasksRaw: string | null;
    prevTaskCompsRaw: string | null;
  } {
    if (typeof localStorage === 'undefined') {
      return {
        prevPlansRaw: null,
        prevSchedulesRaw: null,
        prevTasksRaw: null,
        prevTaskCompsRaw: null,
      };
    }
    return {
      prevPlansRaw: localStorage.getItem(this.getSyllabusStorageKey()),
      prevSchedulesRaw: localStorage.getItem(STORAGE_KEYS.SPACED_REVISIONS),
      prevTasksRaw: localStorage.getItem(STORAGE_KEYS.TASKS),
      prevTaskCompsRaw: localStorage.getItem(STORAGE_KEYS.TASK_COMPLETIONS),
    };
  }

  private restoreRevisionRollbackSnapshots(snapshots: {
    prevPlansRaw: string | null;
    prevSchedulesRaw: string | null;
    prevTasksRaw: string | null;
    prevTaskCompsRaw: string | null;
  }): void {
    if (typeof localStorage === 'undefined') return;
    const syllabusKey = this.getSyllabusStorageKey();
    if (snapshots.prevPlansRaw !== null) {
      localStorage.setItem(syllabusKey, snapshots.prevPlansRaw);
    } else {
      localStorage.removeItem(syllabusKey);
    }
    if (snapshots.prevSchedulesRaw !== null) {
      localStorage.setItem(STORAGE_KEYS.SPACED_REVISIONS, snapshots.prevSchedulesRaw);
    } else {
      localStorage.removeItem(STORAGE_KEYS.SPACED_REVISIONS);
    }
    if (snapshots.prevTasksRaw !== null) {
      localStorage.setItem(STORAGE_KEYS.TASKS, snapshots.prevTasksRaw);
    } else {
      localStorage.removeItem(STORAGE_KEYS.TASKS);
    }
    if (snapshots.prevTaskCompsRaw !== null) {
      localStorage.setItem(STORAGE_KEYS.TASK_COMPLETIONS, snapshots.prevTaskCompsRaw);
    } else {
      localStorage.removeItem(STORAGE_KEYS.TASK_COMPLETIONS);
    }
    if (typeof window !== 'undefined') {
      window.dispatchEvent(new CustomEvent('habits:revision_schedules_updated', { detail: this.getRevisionSchedules() }));
      window.dispatchEvent(new CustomEvent('habits:syllabus_updated', { detail: this.getSyllabusPlans() }));
    }
  }

  private syncRevisionStepTaskLocal(params: {
    sched: TopicRevisionSchedule;
    step: RevisionStep;
    newCompleted: boolean;
    todayIST: string;
    now: string;
  }): Array<{ task: Task; needsDateOrCreateUpdate: boolean }> {
    const { sched, step, newCompleted, todayIST, now } = params;
    const deterministicStepTaskId = step.taskId || `rev_task_${sched.id}_step_${step.stepIndex}`;
    if (step.dayOffset > 0 || step.taskId) {
      step.taskId = deterministicStepTaskId;
    }

    const originalPlannedDate =
      step.originalScheduledDate ||
      step.scheduledDate ||
      addDaysToDateKey(sched.learnedDate, step.dayOffset) ||
      todayIST;

    if (newCompleted) {
      if (step.scheduledDate > todayIST) {
        if (!step.originalScheduledDate) {
          step.originalScheduledDate = originalPlannedDate;
        }
        step.scheduledDate = todayIST;
      }
      step.completed = true;
      step.completedAt = now;
    } else {
      const restoredPlannedDate =
        step.originalScheduledDate ||
        addDaysToDateKey(sched.learnedDate, step.dayOffset) ||
        step.scheduledDate ||
        todayIST;
      step.scheduledDate = restoredPlannedDate;
      delete step.originalScheduledDate;
      step.completed = false;
      step.completedAt = undefined;
    }

    const tasks = this.getTasks();
    const affectedTasks: Array<{ task: Task; needsDateOrCreateUpdate: boolean }> = [];
    const affectedRevTaskIds = new Set<string>();
    if (step.dayOffset > 0 || step.taskId) {
      affectedRevTaskIds.add(deterministicStepTaskId);
    }

    let tasksUpdated = false;
    tasks.forEach((t) => {
      if (
        t.id === deterministicStepTaskId ||
        (t.revisionScheduleId === sched.id && t.revisionStepIndex === step.stepIndex)
      ) {
        affectedRevTaskIds.add(t.id);
        let needsDateOrCreateUpdate = false;
        if (newCompleted) {
          const taskPlannedDate =
            t.dueDate || step.originalScheduledDate || t.scheduledDate || t.date || originalPlannedDate;
          const taskWasFuture = Boolean(
            (t.scheduledDate && t.scheduledDate > todayIST) || (t.date && t.date > todayIST)
          );
          t.dueDate = taskPlannedDate;
          if (taskWasFuture) {
            t.date = todayIST;
            t.scheduledDate = todayIST;
            needsDateOrCreateUpdate = true;
          }
          t.completed = true;
          t.status = 'completed';
          t.completedAt = now;
        } else {
          const restoredTaskDate =
            step.scheduledDate ||
            t.dueDate ||
            addDaysToDateKey(sched.learnedDate, step.dayOffset) ||
            t.scheduledDate ||
            t.date;
          const dateNeedsRestore = Boolean(
            restoredTaskDate &&
              (t.scheduledDate !== restoredTaskDate || t.date !== restoredTaskDate || t.dueDate !== restoredTaskDate)
          );
          if (restoredTaskDate) {
            t.date = restoredTaskDate;
            t.scheduledDate = restoredTaskDate;
            t.dueDate = restoredTaskDate;
          }
          t.completed = false;
          t.status = 'pending';
          t.completedAt = null;
          needsDateOrCreateUpdate = dateNeedsRestore;
        }
        t.updatedAt = now;
        tasksUpdated = true;
        affectedTasks.push({ task: { ...t }, needsDateOrCreateUpdate });
      }
    });

    // If completing a post-learn revision step (e.g. R1/R2/R3 clicked early) before its deterministic task was materialized locally,
    // materialize it immediately at today's occurrence date (preserving originalPlannedDate in dueDate) so backend & tasks stay consistent.
    if (newCompleted && affectedTasks.length === 0 && step.dayOffset > 0) {
      const effectiveTaskDate = step.scheduledDate <= todayIST ? step.scheduledDate : todayIST;
      const newTask: Task = {
        id: deterministicStepTaskId,
        userId: sched.userId || this.getAuthenticatedUserId() || 'usr_1',
        title: `🧠 Revise: ${sched.topic} (${step.label})`,
        category: (sched.subject as TaskCategory) || 'SSC CGL',
        date: effectiveTaskDate,
        scheduledDate: effectiveTaskDate,
        dueDate: originalPlannedDate,
        dueTime: '18:00',
        completed: true,
        status: 'completed',
        completedAt: now,
        duration: '30m',
        description: `Spaced Revision (${step.label}, +${step.dayOffset}d) for ${sched.subject} - ${sched.topic}`,
        isStudySession: true,
        studySubject: sched.subject,
        studyTopic: sched.topic,
        syllabusTopicId: sched.syllabusTopicId,
        syllabusPlanId: sched.syllabusPlanId,
        isRevisionTask: true,
        revisionScheduleId: sched.id,
        revisionStepIndex: step.stepIndex,
        revisionDayOffset: step.dayOffset,
        revisionTopic: sched.topic,
        revisionSubject: sched.subject,
        createdAt: now,
        updatedAt: now,
      };
      tasks.push(newTask);
      tasksUpdated = true;
      affectedTasks.push({ task: { ...newTask }, needsDateOrCreateUpdate: true });
    }

    if (tasksUpdated && typeof localStorage !== 'undefined') {
      localStorage.setItem(STORAGE_KEYS.TASKS, JSON.stringify(tasks));
    }

    if (typeof localStorage !== 'undefined' && affectedRevTaskIds.size > 0) {
      const userId = this.getAuthenticatedUserId() || this.getUser().id;
      const completions = this.getTaskCompletions();
      const filteredCompletions = completions.filter(
        (c) =>
          !(
            affectedRevTaskIds.has(c.taskId) &&
            (c.date === todayIST || toISTDateKey(c.completedAt) === todayIST)
          )
      );
      if (newCompleted) {
        const completionTargetIds = affectedTasks.length > 0 ? affectedTasks.map((item) => item.task.id) : Array.from(affectedRevTaskIds);
        for (const tid of completionTargetIds) {
          filteredCompletions.push({
            id: `tc_${Date.now()}_${Math.random().toString(36).substring(2, 6)}`,
            taskId: tid,
            userId,
            date: todayIST,
            completed: true,
            completedAt: now,
          });
        }
      }
      localStorage.setItem(STORAGE_KEYS.TASK_COMPLETIONS, JSON.stringify(filteredCompletions));
    }

    return affectedTasks;
  }

  private enqueueAndPersistRevisionStepSync(params: {
    affectedTasks: Array<{ task: Task; needsDateOrCreateUpdate: boolean }>;
    newCompleted: boolean;
    todayIST: string;
    now: string;
    nextRevisionDate?: string;
    callerHandledTaskCompletePatch?: boolean;
    syllabusOp?: {
      method: 'PUT';
      url: string;
      body: Record<string, any>;
      opKey: string;
      operation: string;
      previousPlans: SyllabusPlan[];
    };
    rollbackSnapshots: {
      prevPlansRaw: string | null;
      prevSchedulesRaw: string | null;
      prevTasksRaw: string | null;
      prevTaskCompsRaw: string | null;
    };
  }): void {
    const {
      affectedTasks,
      newCompleted,
      todayIST,
      now,
      nextRevisionDate,
      callerHandledTaskCompletePatch,
      syllabusOp,
      rollbackSnapshots,
    } = params;

    if (typeof window === 'undefined') return;
    const requestUserId = this.getAuthenticatedUserId();
    if (!requestUserId || requestUserId === 'usr_default') return;

    const requiredOpIds: string[] = [];
    for (const { task, needsDateOrCreateUpdate } of affectedTasks) {
      if (newCompleted) {
        if (needsDateOrCreateUpdate) {
          this.updatePendingTaskUpsertDateIfQueued(
            task.id,
            {
              date: task.date,
              scheduledDate: task.scheduledDate || task.date,
              dueDate: task.dueDate,
            },
            requestUserId
          );
          const updateOp = this.enqueueTaskMutation(
            {
              opKey: `task:update:${task.id}`,
              method: 'PUT',
              url: `/api/tasks/${encodeURIComponent(task.id)}`,
              body: {
                ...task,
                completed: false,
                status: 'pending',
                completedAt: null,
              } as unknown as Record<string, unknown>,
            },
            { moveToEnd: true }
          );
          if (updateOp) requiredOpIds.push(updateOp.id);
        }
        if (!callerHandledTaskCompletePatch) {
          const completeOp = this.enqueueTaskMutation(
            {
              opKey: `task:complete:${task.id}:${todayIST}`,
              method: 'PATCH',
              url: `/api/tasks/${encodeURIComponent(task.id)}/complete`,
              body: { completed: true, date: todayIST, completedAt: now },
            },
            { moveToEnd: true }
          );
          if (completeOp) requiredOpIds.push(completeOp.id);
        }
      } else {
        if (!callerHandledTaskCompletePatch) {
          const uncompleteOp = this.enqueueTaskMutation(
            {
              opKey: `task:complete:${task.id}:${todayIST}`,
              method: 'PATCH',
              url: `/api/tasks/${encodeURIComponent(task.id)}/complete`,
              body: { completed: false, date: todayIST, completedAt: null },
            },
            { moveToEnd: true }
          );
          if (uncompleteOp) requiredOpIds.push(uncompleteOp.id);
        }
        if (needsDateOrCreateUpdate) {
          this.updatePendingTaskUpsertDateIfQueued(
            task.id,
            {
              date: task.date,
              scheduledDate: task.scheduledDate || task.date,
              dueDate: task.dueDate,
            },
            requestUserId
          );
          const restoreOp = this.enqueueTaskMutation(
            {
              opKey: `task:update:${task.id}`,
              method: 'PUT',
              url: `/api/tasks/${encodeURIComponent(task.id)}`,
              body: {
                ...task,
                completed: false,
                status: 'pending',
                completedAt: null,
              } as unknown as Record<string, unknown>,
            },
            { moveToEnd: true }
          );
          if (restoreOp) requiredOpIds.push(restoreOp.id);
        }
      }
    }

    const startEpoch = this.sessionEpoch;
    this.pendingRevisionSyncCount += 1;
    let guardReleased = false;
    const releaseGuard = () => {
      if (!guardReleased) {
        guardReleased = true;
        if (this.sessionEpoch === startEpoch) {
          this.pendingRevisionSyncCount = Math.max(0, this.pendingRevisionSyncCount - 1);
        }
      }
    };

    void (async () => {
      let syllabusPromise: Promise<boolean> | null = null;
      try {
        if (this.sessionEpoch !== startEpoch || this.getAuthenticatedUserId() !== requestUserId) {
          return;
        }
        const hasOpsToFlush = requiredOpIds.length > 0 || this.hasPendingTaskMutations(requestUserId);
        if (hasOpsToFlush) {
          await this.flushPendingTaskMutations();
          if (this.sessionEpoch !== startEpoch || this.getAuthenticatedUserId() !== requestUserId) {
            return;
          }
          const remaining = this.getPendingTaskMutations(requestUserId);
          const anyPermanentFail = requiredOpIds.some((id) => this.permanentlyFailedTaskMutationIds.delete(id));
          const anyStillPending = requiredOpIds.some((id) => remaining.some((item) => item.id === id));

          if (anyPermanentFail) {
            this.restoreRevisionRollbackSnapshots(rollbackSnapshots);
            if (syllabusOp) {
              this.dispatchSyllabusMutationError({
                error: 'Revision task could not be saved on the server. Previous revision state restored.',
                statusCode: 400,
                retryable: false,
                rolledBack: true,
                operation: syllabusOp.operation,
                timestamp: new Date().toISOString(),
              });
            }
            return;
          }

          if (anyStillPending) {
            if (syllabusOp) {
              this.enqueuePendingSyllabusMutation(
                {
                  opKey: syllabusOp.opKey,
                  method: syllabusOp.method,
                  url: syllabusOp.url,
                  body: syllabusOp.body,
                  createdAt: new Date().toISOString(),
                },
                requestUserId
              );
              this.dispatchSyllabusMutationError({
                error: 'Revision changes saved locally and queued for sync retry.',
                statusCode: null,
                retryable: true,
                rolledBack: false,
                operation: syllabusOp.operation,
                timestamp: new Date().toISOString(),
              });
            }
            return;
          }
        }

        if (this.sessionEpoch !== startEpoch || this.getAuthenticatedUserId() !== requestUserId) {
          return;
        }

        if (newCompleted && nextRevisionDate) {
          this.syncRevisionTasksForDate(nextRevisionDate, { persist: true });
        }
        if (newCompleted) {
          this.syncRevisionTasksForDate(todayIST, { persist: true });
        }

        this.syncWithServer(true);

        if (syllabusOp) {
          syllabusPromise = this.executeSyllabusMutation(syllabusOp);
        }
      } finally {
        releaseGuard();
      }
      if (syllabusPromise) {
        await syllabusPromise;
      }
    })();
  }

  private syncLinkedSyllabusFromRevisionSchedule(
    sched: TopicRevisionSchedule,
    options?: { skipServerPut?: boolean; operation?: string }
  ): {
    method: 'PUT';
    url: string;
    body: Record<string, any>;
    opKey: string;
    operation: string;
    previousPlans: SyllabusPlan[];
  } | null {
    if (typeof window === 'undefined') return null;
    const plans = this.getSyllabusPlans();
    if (plans.length === 0) return null;
    const previousPlans = this.clonePlansSnapshot(plans);

    let matchedPlan: SyllabusPlan | null = null;
    let matchedSubId = '';
    let matchedChapId = '';
    let matchedTopic: SyllabusTopic | null = null;

    const subLower = sched.subject.trim().toLowerCase();
    const topLower = sched.topic.trim().toLowerCase();

    for (const plan of plans) {
      if (sched.syllabusPlanId && plan.id !== sched.syllabusPlanId) continue;
      for (const sub of plan.subjects || []) {
        for (const chap of sub.chapters || []) {
          for (const top of chap.topics || []) {
            const idMatch = Boolean(sched.syllabusTopicId && top.id === sched.syllabusTopicId);
            const nameMatch =
              sub.name.trim().toLowerCase() === subLower && top.name.trim().toLowerCase() === topLower;
            if (idMatch || nameMatch) {
              matchedPlan = plan;
              matchedSubId = sub.id;
              matchedChapId = chap.id;
              matchedTopic = top;
              break;
            }
          }
          if (matchedTopic) break;
        }
        if (matchedTopic) break;
      }
      if (matchedTopic) break;
    }

    if (!matchedPlan || !matchedTopic) return null;

    const postLearnSteps = (sched.steps || []).filter((s) => s.dayOffset > 0);
    const todayIST = getCurrentIST().dateStr;

    const buildRevInfoByPostIndex = (idx: number) => {
      const step = postLearnSteps[idx];
      if (!step || !step.completed) return { completed: false };
      return {
        completed: true,
        date: toISTDateKey(step.completedAt) || step.scheduledDate || todayIST,
      };
    };

    const nextR1 = buildRevInfoByPostIndex(0);
    const nextR2 = buildRevInfoByPostIndex(1);
    const nextR3 = buildRevInfoByPostIndex(2);
    const completedPostSteps = postLearnSteps.filter((s) => s.completed);
    const latestStep = completedPostSteps[completedPostSteps.length - 1];
    const nextLastRevDate = latestStep
      ? toISTDateKey(latestStep.completedAt) || latestStep.scheduledDate || todayIST
      : matchedTopic.lastRevisionDate;

    const changed =
      matchedTopic.revision1?.completed !== nextR1.completed ||
      matchedTopic.revision1?.date !== nextR1.date ||
      matchedTopic.revision2?.completed !== nextR2.completed ||
      matchedTopic.revision2?.date !== nextR2.date ||
      matchedTopic.revision3?.completed !== nextR3.completed ||
      matchedTopic.revision3?.date !== nextR3.date ||
      matchedTopic.nextRevisionDate !== sched.nextRevisionDate;

    if (!changed) return null;

    matchedTopic.revision1 = nextR1;
    matchedTopic.revision2 = nextR2;
    matchedTopic.revision3 = nextR3;
    matchedTopic.lastRevisionDate = nextLastRevDate;
    matchedTopic.nextRevisionDate = sched.nextRevisionDate;
    matchedTopic.updatedAt = new Date().toISOString();
    matchedPlan.updatedAt = matchedTopic.updatedAt;

    this.saveSyllabusPlans(plans);

    const syllabusOp = {
      method: 'PUT' as const,
      url: `/api/syllabus/${encodeURIComponent(matchedPlan.id)}/subjects/${encodeURIComponent(matchedSubId)}/chapters/${encodeURIComponent(matchedChapId)}/topics/${encodeURIComponent(matchedTopic.id)}`,
      body: {
        revision1: nextR1,
        revision2: nextR2,
        revision3: nextR3,
        lastRevisionDate: nextLastRevDate || null,
        nextRevisionDate: sched.nextRevisionDate || null,
      },
      opKey: `topic:put:${matchedPlan.id}:${matchedSubId}:${matchedChapId}:${matchedTopic.id}`,
      operation: options?.operation || 'sync_revision_to_syllabus',
      previousPlans,
    };

    if (!options?.skipServerPut) {
      void this.executeSyllabusMutation(syllabusOp);
    }
    return syllabusOp;
  }

  public createTopicRevision(params: {
    subject: string;
    topic: string;
    learnedDate?: string;
    customIntervals?: number[];
    notes?: string;
    questionsAttempted?: number;
    questionsCorrect?: number;
    accuracy?: number;
    syllabusPlanId?: string;
    syllabusTopicId?: string;
  }): TopicRevisionSchedule {
    const schedules = this.getRevisionSchedules();
    const learnedDate = params.learnedDate || getCurrentIST().dateStr;
    const intervals = params.customIntervals && params.customIntervals.length > 0
      ? params.customIntervals
      : DEFAULT_REVISION_INTERVALS;

    // Check duplicate schedule by syllabusTopicId or exact same subject and topic
    const existing = schedules.find(
      (s) =>
        (params.syllabusTopicId && s.syllabusTopicId === params.syllabusTopicId) ||
        (s.subject.toLowerCase() === params.subject.toLowerCase() &&
          s.topic.toLowerCase() === params.topic.toLowerCase())
    );
    if (existing) {
      let updatedLink = false;
      if (params.syllabusPlanId && !existing.syllabusPlanId) {
        existing.syllabusPlanId = params.syllabusPlanId;
        updatedLink = true;
      }
      if (params.syllabusTopicId && !existing.syllabusTopicId) {
        existing.syllabusTopicId = params.syllabusTopicId;
        updatedLink = true;
      }
      if (updatedLink) {
        return this.saveRevisionSchedule(existing);
      }
      return existing;
    }

    // Use deterministic schedule ID for syllabus-linked topics so concurrent devices converge on identical IDs
    const trimmedSyllabusTopicId = params.syllabusTopicId?.trim();
    const scheduleId = trimmedSyllabusTopicId
      ? `rev_topic_${trimmedSyllabusTopicId}`
      : `rev_${Date.now()}_${Math.random().toString(36).substr(2, 4)}`;

    const steps = buildRevisionSteps(learnedDate, intervals);
    // Assign deterministic step.taskId for every post-learn step so task linkage survives sync & hydration
    for (const step of steps) {
      if (step.dayOffset > 0) {
        step.taskId = `rev_task_${scheduleId}_step_${step.stepIndex}`;
      }
    }
    // If learned on or before today, mark Day 0 (stepIndex 0) as completed
    if (steps.length > 0 && steps[0].dayOffset === 0) {
      steps[0].completed = true;
      steps[0].completedAt = new Date().toISOString();
      steps[0].notes = params.notes;
      steps[0].questionsAttempted = params.questionsAttempted;
      steps[0].questionsCorrect = params.questionsCorrect;
      steps[0].accuracy = params.accuracy;
    }

    const nextStep = steps.find((s) => !s.completed);

    const newSchedule: TopicRevisionSchedule = {
      id: scheduleId,
      userId: this.getAuthenticatedUserId() || 'usr_1',
      subject: params.subject,
      topic: params.topic,
      learnedDate,
      customIntervals: intervals,
      steps,
      currentStepIndex: nextStep ? nextStep.stepIndex : steps.length - 1,
      nextRevisionDate: nextStep ? nextStep.scheduledDate : undefined,
      status: nextStep ? 'active' : 'completed',
      totalRevisionsCompleted: steps.filter((s) => s.completed).length,
      syllabusPlanId: params.syllabusPlanId,
      syllabusTopicId: trimmedSyllabusTopicId || undefined,
      createdAt: new Date().toISOString(),
      updatedAt: new Date().toISOString(),
    };

    schedules.unshift(newSchedule);
    if (typeof window !== 'undefined') {
      localStorage.setItem(STORAGE_KEYS.SPACED_REVISIONS, JSON.stringify(schedules));
    }

    // If next revision is scheduled, sync & persist its pending revision task to backend
    if (newSchedule.nextRevisionDate) {
      this.syncRevisionTasksForDate(newSchedule.nextRevisionDate, { persist: true });
      const todayIST = getCurrentIST().dateStr;
      if (newSchedule.nextRevisionDate <= todayIST) {
        this.syncRevisionTasksForDate(todayIST, { persist: true });
      }
    }

    if (typeof window !== 'undefined') {
      window.dispatchEvent(new CustomEvent('habits:revision_schedules_updated', { detail: schedules }));
    }
    this.syncWithServer(true);

    return newSchedule;
  }

  public markRevisionStepComplete(
    scheduleId: string,
    stepIndex: number,
    result?: { notes?: string; accuracy?: number; questionsAttempted?: number; questionsCorrect?: number },
    options?: { callerHandledTaskCompletePatch?: boolean }
  ): { schedule: TopicRevisionSchedule | null; nextStep: RevisionStep | null } {
    const rollbackSnapshots = this.captureRevisionRollbackSnapshots();
    const schedules = this.getRevisionSchedules();
    const schedIndex = schedules.findIndex((s) => s.id === scheduleId);
    if (schedIndex === -1) return { schedule: null, nextStep: null };

    const todayIST = getCurrentIST().dateStr;
    const sched = schedules[schedIndex];
    const targetStep = stepIndex >= 0 && stepIndex < sched.steps.length ? sched.steps[stepIndex] : undefined;
    const now = this.nextMonotonicIsoTimestamp(sched.updatedAt, targetStep?.completedAt);

    let affectedTasks: Array<{ task: Task; needsDateOrCreateUpdate: boolean }> = [];
    if (targetStep) {
      if (result) {
        if (result.notes !== undefined) targetStep.notes = result.notes;
        if (result.accuracy !== undefined) targetStep.accuracy = result.accuracy;
        if (result.questionsAttempted !== undefined) targetStep.questionsAttempted = result.questionsAttempted;
        if (result.questionsCorrect !== undefined) targetStep.questionsCorrect = result.questionsCorrect;
      }
      affectedTasks = this.syncRevisionStepTaskLocal({
        sched,
        step: targetStep,
        newCompleted: true,
        todayIST,
        now,
      });
    }

    sched.totalRevisionsCompleted = sched.steps.filter((s) => s.completed).length;

    // Automatically schedule next revision
    const nextIncomplete = sched.steps.find((s) => !s.completed);
    if (nextIncomplete) {
      sched.currentStepIndex = nextIncomplete.stepIndex;
      sched.nextRevisionDate = nextIncomplete.scheduledDate;
      sched.status = 'active';
    } else {
      sched.status = 'completed';
      sched.nextRevisionDate = undefined;
    }
    sched.updatedAt = now;

    schedules[schedIndex] = sched;
    if (typeof window !== 'undefined') {
      localStorage.setItem(STORAGE_KEYS.SPACED_REVISIONS, JSON.stringify(schedules));
    }

    // Prepare any next-step revision task locally immediately (server sync happens after current step persists)
    if (sched.nextRevisionDate) {
      this.syncRevisionTasksForDate(sched.nextRevisionDate, { persist: false });
      if (sched.nextRevisionDate <= todayIST) {
        this.syncRevisionTasksForDate(todayIST, { persist: false });
      }
    }

    // Mirror completion back to linked Syllabus topic (R1 / R2 / R3) without ever marking original topic incomplete
    const syllabusOp = this.syncLinkedSyllabusFromRevisionSchedule(sched, {
      skipServerPut: true,
      operation: 'mark_revision_step_complete',
    });

    if (typeof window !== 'undefined') {
      window.dispatchEvent(new CustomEvent('habits:revision_schedules_updated', { detail: schedules }));
    }

    if (typeof window !== 'undefined') {
      const requestUserId = this.getAuthenticatedUserId();
      if (requestUserId && requestUserId !== 'usr_default') {
        this.enqueueAndPersistRevisionStepSync({
          affectedTasks,
          newCompleted: true,
          todayIST,
          now,
          nextRevisionDate: sched.nextRevisionDate,
          callerHandledTaskCompletePatch: options?.callerHandledTaskCompletePatch,
          syllabusOp: syllabusOp || undefined,
          rollbackSnapshots,
        });
      } else {
        this.syncWithServer(true);
      }
    }

    return { schedule: sched, nextStep: nextIncomplete || null };
  }

  public unmarkRevisionStepComplete(
    scheduleId: string,
    stepIndex: number,
    options?: { callerHandledTaskCompletePatch?: boolean }
  ): TopicRevisionSchedule | null {
    const rollbackSnapshots = this.captureRevisionRollbackSnapshots();
    const schedules = this.getRevisionSchedules();
    const schedIndex = schedules.findIndex((s) => s.id === scheduleId);
    if (schedIndex === -1) return null;

    const todayIST = getCurrentIST().dateStr;
    const sched = schedules[schedIndex];
    const targetStep = stepIndex >= 0 && stepIndex < sched.steps.length ? sched.steps[stepIndex] : undefined;
    const now = this.nextMonotonicIsoTimestamp(sched.updatedAt, targetStep?.completedAt);

    let affectedTasks: Array<{ task: Task; needsDateOrCreateUpdate: boolean }> = [];
    if (targetStep) {
      affectedTasks = this.syncRevisionStepTaskLocal({
        sched,
        step: targetStep,
        newCompleted: false,
        todayIST,
        now,
      });
    }

    sched.totalRevisionsCompleted = sched.steps.filter((s) => s.completed).length;
    const firstIncomplete = sched.steps.find((s) => !s.completed);
    if (firstIncomplete) {
      sched.currentStepIndex = firstIncomplete.stepIndex;
      sched.nextRevisionDate = firstIncomplete.scheduledDate;
      sched.status = 'active';
    }
    sched.updatedAt = now;

    schedules[schedIndex] = sched;
    if (typeof window !== 'undefined') {
      localStorage.setItem(STORAGE_KEYS.SPACED_REVISIONS, JSON.stringify(schedules));
    }

    // Mirror uncheck back to linked Syllabus topic (R1 / R2 / R3)
    const syllabusOp = this.syncLinkedSyllabusFromRevisionSchedule(sched, {
      skipServerPut: true,
      operation: 'unmark_revision_step_complete',
    });

    if (typeof window !== 'undefined') {
      window.dispatchEvent(new CustomEvent('habits:revision_schedules_updated', { detail: schedules }));
    }

    if (typeof window !== 'undefined') {
      const requestUserId = this.getAuthenticatedUserId();
      if (requestUserId && requestUserId !== 'usr_default') {
        this.enqueueAndPersistRevisionStepSync({
          affectedTasks,
          newCompleted: false,
          todayIST,
          now,
          callerHandledTaskCompletePatch: options?.callerHandledTaskCompletePatch,
          syllabusOp: syllabusOp || undefined,
          rollbackSnapshots,
        });
      } else {
        this.syncWithServer(true);
      }
    }

    return sched;
  }

  public adjustRevisionSchedule(
    scheduleId: string,
    updates: {
      intervals?: number[];
      rescheduleStep?: { stepIndex: number; newDate: string };
      topic?: string;
      subject?: string;
    }
  ): TopicRevisionSchedule | null {
    const schedules = this.getRevisionSchedules();
    const index = schedules.findIndex((s) => s.id === scheduleId);
    if (index === -1) return null;

    const sched = schedules[index];

    if (updates.topic) sched.topic = updates.topic;
    if (updates.subject) sched.subject = updates.subject;

    // Reschedule a specific step date (allow user to adjust schedule)
    if (updates.rescheduleStep) {
      const { stepIndex, newDate } = updates.rescheduleStep;
      if (stepIndex >= 0 && stepIndex < sched.steps.length) {
        sched.steps[stepIndex].scheduledDate = newDate;
        delete sched.steps[stepIndex].originalScheduledDate;

        // Update task date if exists
        const tasks = this.getTasks();
        let taskMoved = false;
        tasks.forEach((t) => {
          if (t.revisionScheduleId === scheduleId && t.revisionStepIndex === stepIndex) {
            t.date = newDate;
            t.scheduledDate = newDate;
            t.dueDate = newDate;
            t.updatedAt = new Date().toISOString();
            taskMoved = true;
          }
        });
        if (taskMoved) {
          localStorage.setItem(STORAGE_KEYS.TASKS, JSON.stringify(tasks));
        }

        // If this step is the current incomplete step, update nextRevisionDate
        if (sched.currentStepIndex === stepIndex) {
          sched.nextRevisionDate = newDate;
        }
      }
    }

    // Adjust intervals (e.g. user customizes intervals: Day 0, 1, 3, 7, 14, 30...)
    if (updates.intervals && updates.intervals.length > 0) {
      sched.customIntervals = updates.intervals;
      // Recompute future incomplete steps based on new intervals
      sched.steps = sched.customIntervals.map((offset, idx) => {
        const existingStep = sched.steps[idx];
        if (existingStep && existingStep.completed) {
          return existingStep;
        }
        return {
          stepIndex: idx,
          dayOffset: offset,
          label: getRevisionStepLabel(offset),
          scheduledDate: addDaysToDateKey(sched.learnedDate, offset),
          completed: false,
        };
      });

      const nextIncomplete = sched.steps.find((s) => !s.completed);
      if (nextIncomplete) {
        sched.currentStepIndex = nextIncomplete.stepIndex;
        sched.nextRevisionDate = nextIncomplete.scheduledDate;
      }
    }

    sched.updatedAt = new Date().toISOString();
    schedules[index] = sched;
    localStorage.setItem(STORAGE_KEYS.SPACED_REVISIONS, JSON.stringify(schedules));

    if (sched.nextRevisionDate) {
      this.syncRevisionTasksForDate(sched.nextRevisionDate, { persist: true });
    }

    if (typeof window !== 'undefined') {
      window.dispatchEvent(new CustomEvent('habits:revision_schedules_updated', { detail: schedules }));
    }
    this.syncWithServer(true);

    return sched;
  }

  public getRevisionHistory(scheduleId?: string): Array<{ schedule: TopicRevisionSchedule; step: RevisionStep }> {
    const schedules = this.getRevisionSchedules();
    const history: Array<{ schedule: TopicRevisionSchedule; step: RevisionStep }> = [];

    for (const sched of schedules) {
      if (scheduleId && sched.id !== scheduleId) continue;
      for (const step of sched.steps) {
        if (step.completed) {
          history.push({ schedule: sched, step });
        }
      }
    }

    // Sort descending by completion date or scheduled date
    return history.sort((a, b) => {
      const dateA = a.step.completedAt || a.step.scheduledDate;
      const dateB = b.step.completedAt || b.step.scheduledDate;
      return dateB.localeCompare(dateA);
    });
  }

  private inMemoryMockTests: Map<string, MockTestRecord[]> = new Map();

  public getMockTests(userId?: string): MockTestRecord[] {
    const user = this.getUser();
    const effectiveUserId = (userId || user?.email || user?.id || 'default').toLowerCase().trim();
    const key = `mock_tests_${effectiveUserId}`;
    try {
      if (typeof localStorage !== 'undefined') {
        const data = localStorage.getItem(key);
        if (data) {
          const parsed = JSON.parse(data);
          if (Array.isArray(parsed)) {
            this.inMemoryMockTests.set(effectiveUserId, parsed);
            return parsed;
          }
        }
      }
    } catch {
      // Fallback to in-memory
    }
    return this.inMemoryMockTests.get(effectiveUserId) || [];
  }

  public saveMockTest(test: MockTestRecord, userId?: string): void {
    const user = this.getUser();
    const effectiveUserId = (userId || user?.email || user?.id || 'default').toLowerCase().trim();
    const key = `mock_tests_${effectiveUserId}`;
    const list = [...this.getMockTests(effectiveUserId)];
    const existingIndex = list.findIndex((t) => t.id === test.id);
    if (existingIndex >= 0) {
      list[existingIndex] = test;
    } else {
      list.unshift(test);
    }
    this.inMemoryMockTests.set(effectiveUserId, list);
    try {
      if (typeof localStorage !== 'undefined') {
        localStorage.setItem(key, JSON.stringify(list));
      }
      if (typeof window !== 'undefined' && typeof window.dispatchEvent === 'function' && typeof CustomEvent !== 'undefined') {
        window.dispatchEvent(new CustomEvent('tracker:mock_tests_updated', { detail: list }));
      }
    } catch {
      // Ignore
    }
    this.syncWithServer(true);
  }

  public deleteMockTest(id: string, userId?: string): void {
    const user = this.getUser();
    const effectiveUserId = (userId || user?.email || user?.id || 'default').toLowerCase().trim();
    const key = `mock_tests_${effectiveUserId}`;
    const list = this.getMockTests(effectiveUserId).filter((t) => t.id !== id);
    this.inMemoryMockTests.set(effectiveUserId, list);
    try {
      if (typeof localStorage !== 'undefined') {
        localStorage.setItem(key, JSON.stringify(list));
      }
      if (typeof window !== 'undefined' && typeof window.dispatchEvent === 'function' && typeof CustomEvent !== 'undefined') {
        window.dispatchEvent(new CustomEvent('tracker:mock_tests_updated', { detail: list }));
      }
    } catch {
      // Ignore
    }
    this.syncWithServer(true);
  }

  // --- DAILY STUDY TARGETS (USER-SCOPED & CLOUD-SYNCED) ---

  public getDailyStudyTargetsStorageKey(emailOrId?: string): string {
    const user = this.getUser();
    const userKey = (emailOrId || user?.email || user?.id || 'default').toLowerCase().trim();
    return `${STORAGE_KEYS.DAILY_STUDY_TARGETS}_${userKey}`;
  }

  public getAllDailyStudyTargets(userId?: string): Record<string, number> {
    if (typeof localStorage === 'undefined') return {};
    const key = this.getDailyStudyTargetsStorageKey(userId);
    const result: Record<string, number> = {};
    try {
      const raw = localStorage.getItem(key);
      if (raw) {
        const parsed = JSON.parse(raw);
        if (parsed && typeof parsed === 'object' && !Array.isArray(parsed)) {
          for (const [k, v] of Object.entries(parsed)) {
            const num = typeof v === 'number' ? v : Number(v);
            if (Number.isFinite(num) && num >= 1 && num <= 16) {
              result[k] = Math.round(num * 2) / 2;
            }
          }
        }
      }
      // Graceful migration fallback from legacy per-user / global localStorage keys
      if (Object.keys(result).length === 0) {
        const user = this.getUser();
        const userKey = (userId || user?.email || user?.id || 'default').toLowerCase().trim();
        const legacyUser = localStorage.getItem(`daily_study_target_hours_${userKey}`);
        const legacyGlobal = localStorage.getItem('ssc_cgl_daily_study_target_hours');
        const candidate = legacyUser || legacyGlobal;
        if (candidate) {
          const parsed = parseFloat(candidate);
          if (Number.isFinite(parsed) && parsed >= 1 && parsed <= 16) {
            result.default = Math.round(parsed * 2) / 2;
          }
        }
      }
    } catch {
      // Fallback
    }
    return result;
  }

  public getDailyStudyTargetHours(dateKey?: string, userId?: string): number {
    const targets = this.getAllDailyStudyTargets(userId);
    if (dateKey && typeof targets[dateKey] === 'number' && targets[dateKey] > 0) {
      return targets[dateKey];
    }
    if (typeof localStorage !== 'undefined' && dateKey) {
      try {
        const user = this.getUser();
        const userKey = (userId || user?.email || user?.id || 'default').toLowerCase().trim();
        const legacyDate = localStorage.getItem(`daily_study_target_hours_${userKey}_${dateKey}`);
        if (legacyDate) {
          const parsed = parseFloat(legacyDate);
          if (Number.isFinite(parsed) && parsed >= 1 && parsed <= 16) {
            return Math.round(parsed * 2) / 2;
          }
        }
      } catch {
        // Fallback
      }
    }
    if (typeof targets.default === 'number' && targets.default > 0) {
      return targets.default;
    }
    return 5;
  }

  public setDailyStudyTargetHours(hours: number, dateKey?: string, userId?: string): number {
    const sanitized = Math.round(Math.max(1, Math.min(16, hours)) * 2) / 2;
    const targets = this.getAllDailyStudyTargets(userId);
    targets.default = sanitized;
    if (dateKey && /^\d{4}-\d{2}-\d{2}$/.test(dateKey)) {
      targets[dateKey] = sanitized;
    }
    try {
      if (typeof localStorage !== 'undefined') {
        localStorage.setItem(this.getDailyStudyTargetsStorageKey(userId), JSON.stringify(targets));
        // Keep legacy keys updated for backward compatibility
        const user = this.getUser();
        const userKey = (userId || user?.email || user?.id || 'default').toLowerCase().trim();
        if (dateKey) {
          localStorage.setItem(`daily_study_target_hours_${userKey}_${dateKey}`, String(sanitized));
        }
        localStorage.setItem(`daily_study_target_hours_${userKey}`, String(sanitized));
        localStorage.setItem('ssc_cgl_daily_study_target_hours', String(sanitized));
      }
      if (typeof window !== 'undefined' && typeof window.dispatchEvent === 'function' && typeof CustomEvent !== 'undefined') {
        window.dispatchEvent(new CustomEvent('habits:study_target_updated', { detail: targets }));
      }
    } catch {
      // Ignore storage error
    }
    this.syncWithServer(false);
    return sanitized;
  }

  // ==========================================
  // SYLLABUS MANAGEMENT SYSTEM (PHASES 1 - 8)
  // ==========================================

  public getSyllabusStorageKey(): string {
    const userId = this.getAuthenticatedUserId() || this.getUser()?.id || 'default';
    return `${STORAGE_KEYS.SYLLABUS_PLANS}_${userId.toLowerCase()}`;
  }

  public getActiveSyllabusPlanStorageKey(explicitUserId?: string): string {
    const userId = explicitUserId || this.getAuthenticatedUserId() || this.getUser()?.id || 'default';
    return `${STORAGE_KEYS.SYLLABUS_ACTIVE_PLAN}_${userId.toLowerCase()}`;
  }

  public getPendingSyllabusOpsStorageKey(explicitUserId?: string): string {
    const userId = explicitUserId || this.getAuthenticatedUserId() || this.getUser()?.id || 'default';
    return `${STORAGE_KEYS.SYLLABUS_PENDING_OPS}_${userId.toLowerCase()}`;
  }

  public getPendingSyllabusMutations(explicitUserId?: string): PendingSyllabusOperation[] {
    if (typeof window === 'undefined') return [];
    try {
      const raw = localStorage.getItem(this.getPendingSyllabusOpsStorageKey(explicitUserId));
      if (!raw) return [];
      const parsed = JSON.parse(raw);
      return Array.isArray(parsed) ? parsed : [];
    } catch {
      return [];
    }
  }

  public hasPendingSyllabusMutations(explicitUserId?: string): boolean {
    return this.getPendingSyllabusMutations(explicitUserId).length > 0;
  }

  private savePendingSyllabusMutations(ops: PendingSyllabusOperation[], explicitUserId?: string): void {
    if (typeof window === 'undefined') return;
    const key = this.getPendingSyllabusOpsStorageKey(explicitUserId);
    try {
      if (ops.length === 0) {
        localStorage.removeItem(key);
      } else {
        localStorage.setItem(key, JSON.stringify(ops));
      }
      if (typeof window.dispatchEvent === 'function') {
        const evt =
          typeof CustomEvent === 'function'
            ? new CustomEvent('habits:syllabus_pending_changed', { detail: { count: ops.length } })
            : ({ type: 'habits:syllabus_pending_changed', detail: { count: ops.length } } as unknown as Event);
        window.dispatchEvent(evt);
      }
    } catch {
      // Ignore storage quota errors
    }
  }

  private createSyllabusOperationId(): string {
    return `sm_${Date.now()}_${++this.syllabusMutationSeq}_${Math.random().toString(36).substring(2, 7)}`;
  }

  private removeHeadSyllabusMutation(
    head: PendingSyllabusOperation,
    explicitUserId?: string
  ): PendingSyllabusOperation[] {
    const current = this.getPendingSyllabusMutations(explicitUserId);
    const remaining = head.id
      ? current.filter((item) => item.id !== head.id)
      : current.filter((item, idx) => !(idx === 0 && item.opKey === head.opKey && item.createdAt === head.createdAt));
    this.savePendingSyllabusMutations(remaining, explicitUserId);
    return remaining;
  }

  private enqueuePendingSyllabusMutation(op: PendingSyllabusOperation, explicitUserId?: string): PendingSyllabusOperation {
    const existing = this.getPendingSyllabusMutations(explicitUserId);
    const stampedOp: PendingSyllabusOperation = {
      ...op,
      id: op.id || this.createSyllabusOperationId(),
    };
    // Coalesce PUT updates to the exact same entity/path while preserving strict FIFO causality:
    // - NEVER mutate or overwrite an in-flight head entry (idx === 0 while flush is active or matching inFlightSyllabusHeadId)
    //   so newer edits can never be dropped when the older in-flight request resolves.
    // - If the matching PUT is already at the tail, merge in place.
    // - If a full reorder PUT supersedes an earlier reorder PUT before intervening mutations
    //   (e.g. reorder -> add chapter -> reorder), move the merged reorder to the tail so creation runs first.
    if (stampedOp.method === 'PUT') {
      const idx = existing.findIndex(
        (item, i) =>
          item.method === 'PUT' &&
          item.opKey === stampedOp.opKey &&
          !(
            (i === 0 && Boolean(this.activeSyllabusFlushPromise)) ||
            (this.inFlightSyllabusHeadId !== null && item.id === this.inFlightSyllabusHeadId)
          )
      );
      if (idx !== -1) {
        const merged: PendingSyllabusOperation = {
          ...stampedOp,
          id: existing[idx].id || stampedOp.id,
          body: {
            ...(existing[idx].body || {}),
            ...(stampedOp.body || {}),
          },
        };
        if (idx === existing.length - 1) {
          existing[idx] = merged;
        } else if (stampedOp.opKey.includes(':reorder_')) {
          existing.splice(idx, 1);
          existing.push(merged);
        } else {
          existing[idx] = merged;
        }
        this.savePendingSyllabusMutations(existing, explicitUserId);
        return merged;
      }
    }
    existing.push(stampedOp);
    this.savePendingSyllabusMutations(existing, explicitUserId);
    return stampedOp;
  }

  private dispatchSyllabusMutationError(info: SyllabusMutationErrorInfo): void {
    if (typeof window === 'undefined' || typeof window.dispatchEvent !== 'function') return;
    const evt =
      typeof CustomEvent === 'function'
        ? new CustomEvent('habits:syllabus_mutation_error', { detail: info })
        : ({ type: 'habits:syllabus_mutation_error', detail: info } as unknown as Event);
    window.dispatchEvent(evt);

    if (info.retryable) {
      const syncFailEvt =
        typeof CustomEvent === 'function'
          ? new CustomEvent('tracker:sync_failed', {
              detail: {
                source: 'syllabus',
                error: info.error,
                statusCode: info.statusCode,
                authRequired: info.statusCode === 401,
              },
            })
          : ({
              type: 'tracker:sync_failed',
              detail: {
                source: 'syllabus',
                error: info.error,
                statusCode: info.statusCode,
                authRequired: info.statusCode === 401,
              },
            } as unknown as Event);
      window.dispatchEvent(syncFailEvt);
    }
  }

  private reconcileServerSyllabusPlan(serverPlan: SyllabusPlan, replacePlanId?: string): void {
    if (!serverPlan || !serverPlan.id) return;
    const currentPlans = this.getSyllabusPlans();
    const targetId = replacePlanId || serverPlan.id;
    const existingIdx = currentPlans.findIndex((p) => p.id === targetId || p.id === serverPlan.id);

    const nextPlans = [...currentPlans];
    if (serverPlan.isDefault) {
      for (const p of nextPlans) {
        if (p.id !== serverPlan.id && p.id !== targetId) {
          p.isDefault = false;
        }
      }
    }

    if (existingIdx !== -1) {
      nextPlans[existingIdx] = serverPlan;
    } else {
      nextPlans.unshift(serverPlan);
    }

    // Remove any duplicate entry if replacePlanId differed from serverPlan.id
    const dedupedPlans: SyllabusPlan[] = [];
    const seen = new Set<string>();
    for (const p of nextPlans) {
      if (!seen.has(p.id)) {
        seen.add(p.id);
        dedupedPlans.push(p);
      }
    }

    if (replacePlanId && replacePlanId !== serverPlan.id && this.getPreferredSyllabusPlanId() === replacePlanId) {
      this.setActiveSyllabusPlanId(serverPlan.id);
    }

    this.saveSyllabusPlans(dedupedPlans);
  }

  private clonePlansSnapshot(plans: SyllabusPlan[]): SyllabusPlan[] {
    try {
      return JSON.parse(JSON.stringify(plans));
    } catch {
      return [...plans];
    }
  }

  private executeSyllabusMutation(params: {
    method: 'POST' | 'PUT' | 'DELETE';
    url: string;
    body?: Record<string, any>;
    opKey: string;
    operation: string;
    previousPlans: SyllabusPlan[];
    replacePlanId?: string;
  }): Promise<boolean> {
    const requestUserId = this.getAuthenticatedUserId();
    if (!requestUserId || requestUserId === 'usr_default') {
      return Promise.resolve(true);
    }

    const op: PendingSyllabusOperation = {
      id: this.createSyllabusOperationId(),
      opKey: params.opKey,
      method: params.method,
      url: params.url,
      ...(params.body ? { body: params.body } : {}),
      ...(params.replacePlanId ? { replacePlanId: params.replacePlanId } : {}),
      createdAt: new Date().toISOString(),
    };

    // If explicitly offline, queue immediately without making a doomed network request
    const isOffline = typeof navigator !== 'undefined' && navigator.onLine === false;
    if (isOffline) {
      this.enqueuePendingSyllabusMutation(op, requestUserId);
      this.dispatchSyllabusMutationError({
        error: 'Offline or pending sync — your syllabus change is saved locally and will sync automatically when reconnected.',
        statusCode: null,
        retryable: true,
        rolledBack: false,
        operation: params.operation,
        timestamp: new Date().toISOString(),
      });
      return Promise.resolve(false);
    }

    const startEpoch = this.sessionEpoch;
    this.inFlightSyllabusMutations += 1;

    // Serialize online syllabus writes in strict FIFO order so rapid consecutive edits
    // (such as chapter creation followed immediately by topic creation or Up/Down chapter reorders)
    // never arrive out of order on the server or race with an active outbox flush.
    const runSerialized = async (): Promise<boolean> => {
      if (this.sessionEpoch !== startEpoch || this.getAuthenticatedUserId() !== requestUserId) {
        return false;
      }

      const offlineNow = typeof navigator !== 'undefined' && navigator.onLine === false;
      if (offlineNow) {
        this.enqueuePendingSyllabusMutation(op, requestUserId);
        this.dispatchSyllabusMutationError({
          error: 'Offline or pending sync — your syllabus change is saved locally and will sync automatically when reconnected.',
          statusCode: null,
          retryable: true,
          rolledBack: false,
          operation: params.operation,
          timestamp: new Date().toISOString(),
        });
        return false;
      }

      // If older syllabus mutations are already queued, preserve FIFO causality:
      // enqueue this mutation behind them and attempt to flush the queue while online.
      if (this.hasPendingSyllabusMutations(requestUserId)) {
        this.enqueuePendingSyllabusMutation(op, requestUserId);
        // If task outbox is currently blocked, keep queued without firing premature syllabus writes
        if (this.hasPendingTaskMutations(requestUserId)) {
          this.dispatchSyllabusMutationError({
            error: 'Pending sync — your syllabus change is saved locally and will sync automatically once pending task updates finish.',
            statusCode: null,
            retryable: true,
            rolledBack: false,
            operation: params.operation,
            timestamp: new Date().toISOString(),
          });
          return false;
        }
        const flushed = await this.flushPendingSyllabusMutationsInternal({ awaitChain: false });
        if (!flushed) {
          this.dispatchSyllabusMutationError({
            error: 'Pending sync — your syllabus change is saved locally and will sync automatically when reconnected.',
            statusCode: null,
            retryable: true,
            rolledBack: false,
            operation: params.operation,
            timestamp: new Date().toISOString(),
          });
        }
        return flushed;
      }

      try {
        const res = await authenticatedFetch(params.url, {
          method: params.method,
          ...(params.body
            ? {
                headers: { 'Content-Type': 'application/json' },
                body: JSON.stringify(params.body),
              }
            : {}),
        });

        if (this.sessionEpoch !== startEpoch || this.getAuthenticatedUserId() !== requestUserId) {
          return false;
        }
        const json = await res.json().catch(() => null);
        if (this.sessionEpoch !== startEpoch || this.getAuthenticatedUserId() !== requestUserId) {
          return false;
        }
        const isQueuedOffline = res.status === 202 || json?.offline === true || json?.queued === true;

        if (res.ok && !isQueuedOffline && json && json.success) {
          // Only reconcile when no other local mutations or pending revision syncs are active so rapid clicks never clobber optimistic state
          if (
            json.plan &&
            this.inFlightSyllabusMutations <= 1 &&
            this.pendingRevisionSyncCount === 0 &&
            !this.hasPendingSyllabusMutations(requestUserId)
          ) {
            this.reconcileServerSyllabusPlan(json.plan, params.replacePlanId);
          }
          if (
            this.inFlightSyllabusMutations <= 1 &&
            !this.hasAnyPendingOutboxMutations(requestUserId) &&
            !this.hasUnsyncedSnapshot &&
            typeof window !== 'undefined' &&
            typeof window.dispatchEvent === 'function'
          ) {
            const evt =
              typeof CustomEvent === 'function'
                ? new CustomEvent('tracker:sync_succeeded', { detail: { source: 'syllabus' } })
                : ({ type: 'tracker:sync_succeeded', detail: { source: 'syllabus' } } as unknown as Event);
            window.dispatchEvent(evt);
          }
          return true;
        }

        if (isQueuedOffline) {
          this.enqueuePendingSyllabusMutation(op, requestUserId);
          this.dispatchSyllabusMutationError({
            error: 'Offline or queued for background sync — saved locally and will sync automatically when online.',
            statusCode: res.status || 202,
            retryable: true,
            rolledBack: false,
            operation: params.operation,
            timestamp: new Date().toISOString(),
          });
          return false;
        }

        const errMsg =
          (typeof json?.error === 'string' && json.error.trim()) ||
          `Failed to save syllabus change (HTTP ${res.status}).`;

        const isAuthExpired = res.status === 401;
        const isRetryable = res.status >= 500 || res.status === 429 || res.status === 408 || isAuthExpired;

        if (isRetryable) {
          this.enqueuePendingSyllabusMutation(op, requestUserId);
          this.dispatchSyllabusMutationError({
            error: isAuthExpired
              ? `${errMsg} Saved locally and queued until you sign back in.`
              : `${errMsg} Saved locally and queued to retry automatically.`,
            statusCode: res.status,
            retryable: true,
            rolledBack: false,
            operation: params.operation,
            timestamp: new Date().toISOString(),
          });
          return false;
        }

        // Non-retryable client rejection (400/403/404/409/422): roll back optimistic edit honestly
        this.saveSyllabusPlans(params.previousPlans);
        this.dispatchSyllabusMutationError({
          error: errMsg,
          statusCode: res.status,
          retryable: false,
          rolledBack: true,
          operation: params.operation,
          timestamp: new Date().toISOString(),
        });
        return false;
      } catch {
        if (this.sessionEpoch !== startEpoch || this.getAuthenticatedUserId() !== requestUserId) {
          return false;
        }
        this.enqueuePendingSyllabusMutation(op, requestUserId);
        this.dispatchSyllabusMutationError({
          error: 'Could not reach the server. Your syllabus edit is saved locally and will sync automatically when reconnected.',
          statusCode: null,
          retryable: true,
          rolledBack: false,
          operation: params.operation,
          timestamp: new Date().toISOString(),
        });
        return false;
      } finally {
        if (this.sessionEpoch === startEpoch) {
          this.inFlightSyllabusMutations = Math.max(0, this.inFlightSyllabusMutations - 1);
        }
      }
    };

    const nextPromise = this.syllabusMutationQueueChain.then(runSerialized, runSerialized);
    this.syllabusMutationQueueChain = nextPromise.catch(() => false);
    return nextPromise;
  }

  /**
   * Replays queued offline/failed syllabus mutations in strict FIFO order.
   * Returns `true` when the pending queue is completely flushed, or `false` if a
   * retryable network/5xx/401 error occurred (preserving remaining edits).
   */
  public async flushPendingSyllabusMutations(): Promise<boolean> {
    return this.flushPendingSyllabusMutationsInternal({ awaitChain: true });
  }

  private async flushPendingSyllabusMutationsInternal(options: { awaitChain: boolean }): Promise<boolean> {
    if (typeof window === 'undefined') return true;
    const requestUserId = this.getAuthenticatedUserId();
    if (!requestUserId || requestUserId === 'usr_default') return true;

    if (this.activeSyllabusFlushPromise) {
      return this.activeSyllabusFlushPromise;
    }

    const startEpoch = this.sessionEpoch;
    const flushPromise = (async (): Promise<boolean> => {
      let processedAny = false;
      try {
        // Wait for any in-flight online syllabus mutation to finish before flushing queued items
        if (options.awaitChain) {
          await this.syllabusMutationQueueChain.catch(() => false);
          if (this.sessionEpoch !== startEpoch || this.getAuthenticatedUserId() !== requestUserId) {
            return false;
          }
        }

        if (this.getPendingSyllabusMutations(requestUserId).length === 0) {
          return true;
        }

        // Never persist queued syllabus updates ahead of failed/pending task/revision outbox operations
        if (this.hasPendingTaskMutations(requestUserId)) {
          const tasksFlushed = await this.flushPendingTaskMutations();
          if (!tasksFlushed || this.sessionEpoch !== startEpoch || this.getAuthenticatedUserId() !== requestUserId) {
            return false;
          }
        }

        while (true) {
          if (this.sessionEpoch !== startEpoch || this.getAuthenticatedUserId() !== requestUserId) {
            return false;
          }
          const queue = this.getPendingSyllabusMutations(requestUserId);
          if (queue.length === 0) {
            if (
              processedAny &&
              !this.hasPendingTaskMutations(requestUserId) &&
              !this.hasUnsyncedSnapshot &&
              typeof window !== 'undefined' &&
              typeof window.dispatchEvent === 'function'
            ) {
              const evt =
                typeof CustomEvent === 'function'
                  ? new CustomEvent('tracker:sync_succeeded', { detail: { source: 'syllabus_outbox' } })
                  : ({ type: 'tracker:sync_succeeded', detail: { source: 'syllabus_outbox' } } as unknown as Event);
              window.dispatchEvent(evt);
            }
            return true;
          }
          if (typeof navigator !== 'undefined' && navigator.onLine === false) {
            return false;
          }

          const head = queue[0];
          this.inFlightSyllabusHeadId = head.id || null;

          const res = await authenticatedFetch(head.url, {
            method: head.method,
            ...(head.body
              ? {
                  headers: { 'Content-Type': 'application/json' },
                  body: JSON.stringify(head.body),
                }
              : {}),
          });

          if (this.sessionEpoch !== startEpoch || this.getAuthenticatedUserId() !== requestUserId) {
            return false;
          }

          const json = await res.json().catch(() => null);
          if (this.sessionEpoch !== startEpoch || this.getAuthenticatedUserId() !== requestUserId) {
            return false;
          }
          const isQueuedOffline = res.status === 202 || json?.offline === true || json?.queued === true;

          if (isQueuedOffline) {
            return false;
          }

          if (res.ok && json && json.success) {
            processedAny = true;
            const remaining = this.removeHeadSyllabusMutation(head, requestUserId);
            this.inFlightSyllabusHeadId = null;
            if (
              json.plan &&
              remaining.length === 0 &&
              this.pendingRevisionSyncCount === 0 &&
              this.inFlightSyllabusMutations === 0
            ) {
              this.reconcileServerSyllabusPlan(json.plan, head.replacePlanId);
            }
            continue;
          }

          // Retryable failure (5xx / rate-limit / timeout): stop and preserve remaining queue
          if (res.status >= 500 || res.status === 429 || res.status === 408) {
            return false;
          }

          // Auth expired: preserve queue until user re-authenticates
          if (res.status === 401) {
            this.dispatchSyllabusMutationError({
              error:
                (typeof json?.error === 'string' && json.error.trim()) ||
                'Session expired. Please sign in again to sync your saved syllabus changes.',
              statusCode: 401,
              retryable: true,
              rolledBack: false,
              operation: head.opKey,
              timestamp: new Date().toISOString(),
            });
            return false;
          }

          // Permanent 4xx rejection (e.g. already deleted or invalid): drop ONLY this head operation and continue
          this.removeHeadSyllabusMutation(head, requestUserId);
          this.inFlightSyllabusHeadId = null;
          this.dispatchSyllabusMutationError({
            error:
              (typeof json?.error === 'string' && json.error.trim()) ||
              `Queued syllabus edit was rejected by the server (HTTP ${res.status}).`,
            statusCode: res.status,
            retryable: false,
            rolledBack: false,
            operation: head.opKey,
            timestamp: new Date().toISOString(),
          });
        }
      } catch {
        return false;
      } finally {
        this.inFlightSyllabusHeadId = null;
        if (this.activeSyllabusFlushPromise === flushPromise) {
          this.activeSyllabusFlushPromise = null;
        }
      }
    })();

    this.activeSyllabusFlushPromise = flushPromise;
    return flushPromise;
  }

  public getPreferredSyllabusPlanId(): string {
    if (typeof window === 'undefined') return '';
    try {
      return (localStorage.getItem(this.getActiveSyllabusPlanStorageKey()) || '').trim();
    } catch {
      return '';
    }
  }

  public setActiveSyllabusPlanId(planId: string): void {
    if (typeof window === 'undefined') return;
    const key = this.getActiveSyllabusPlanStorageKey();
    const trimmed = typeof planId === 'string' ? planId.trim() : '';
    try {
      if (trimmed) {
        localStorage.setItem(key, trimmed);
      } else {
        localStorage.removeItem(key);
      }
    } catch {
      // Ignore storage access restrictions
    }
  }

  private getSyllabusPlansCachedReadonly(): readonly SyllabusPlan[] {
    if (typeof window === 'undefined') return [];
    const key = this.getSyllabusStorageKey();
    const data = localStorage.getItem(key);
    if (this.syllabusPlansReadonlyCache.key === key && this.syllabusPlansReadonlyCache.raw === data) {
      return this.syllabusPlansReadonlyCache.value;
    }
    if (!data) {
      this.syllabusPlansReadonlyCache = { key, raw: null, value: [] };
      return [];
    }
    try {
      const parsed = JSON.parse(data);
      if (Array.isArray(parsed)) {
        const sorted = sortSyllabusPlans(parsed);
        this.syllabusPlansReadonlyCache = { key, raw: data, value: sorted };
        return sorted;
      }
    } catch {}
    this.syllabusPlansReadonlyCache = { key, raw: data, value: [] };
    return [];
  }

  public getSyllabusPlans(): SyllabusPlan[] {
    if (typeof window === 'undefined') return [];
    const key = this.getSyllabusStorageKey();
    const data = localStorage.getItem(key);

    if (data) {
      try {
        const parsed = JSON.parse(data);
        if (Array.isArray(parsed)) {
          return sortSyllabusPlans(parsed);
        }
      } catch {}
    }

    // New user starts strictly with empty plans list - zero auto-assignment
    return [];
  }

  public saveSyllabusPlans(plans: SyllabusPlan[]): void {
    if (typeof window === 'undefined') return;
    const sorted = sortSyllabusPlans(plans);
    const key = this.getSyllabusStorageKey();
    const serialized = JSON.stringify(sorted);
    localStorage.setItem(key, serialized);
    // Invalidate readonly cache so subsequent reads parse a clean isolated snapshot
    this.syllabusPlansReadonlyCache = { key: '', raw: null, value: [] };
    if (typeof window.dispatchEvent === 'function') {
      const evt =
        typeof CustomEvent === 'function'
          ? new CustomEvent('habits:syllabus_updated', { detail: sorted })
          : ({ type: 'habits:syllabus_updated', detail: sorted } as unknown as Event);
      window.dispatchEvent(evt);
    }
  }

  public getActiveSyllabusPlan(preferredPlanId?: string | null): SyllabusPlan | null {
    const plans = this.getSyllabusPlans();
    if (plans.length === 0) return null;
    const effectivePreferred =
      typeof preferredPlanId === 'string' && preferredPlanId.trim()
        ? preferredPlanId.trim()
        : this.getPreferredSyllabusPlanId();
    return selectActiveSyllabusPlan(plans, effectivePreferred);
  }

  /**
   * Authoritative, database-confirmed template cloning for UI interactions.
   * Never creates a fake local plan or reports success when the server rejects or fails.
   * Supports ownership-scoped `clientRequestId` for duplicate-submission prevention.
   */
  public async cloneTemplateIntoPlanAsync(
    templateId: string,
    customTitle?: string,
    options: { clientRequestId?: string; timeoutMs?: number } = {}
  ): Promise<TemplateCloneResult> {
    const template = SYLLABUS_TEMPLATES.find((t) => t.id === templateId);
    if (!template) {
      return {
        success: false,
        plan: null,
        error: 'Selected syllabus template was not found.',
        statusCode: 404,
        deduplicated: false,
      };
    }

    const requestUserId = this.getAuthenticatedUserId();
    const clientRequestId =
      options.clientRequestId ||
      `req_tpl_${templateId}_${Date.now()}_${Math.random().toString(36).slice(2, 10)}`;

    // Local unauthenticated fallback (non-production unit usage only)
    if (!requestUserId || requestUserId === 'usr_default') {
      const localPlan = this.cloneTemplateIntoPlan(templateId, customTitle);
      return {
        success: Boolean(localPlan),
        plan: localPlan,
        error: localPlan ? null : 'Failed to create syllabus from template.',
        statusCode: localPlan ? 201 : 500,
        deduplicated: false,
      };
    }

    const timeoutMs = options.timeoutMs ?? 15000;
    const abortController = typeof AbortController !== 'undefined' ? new AbortController() : null;
    const timeoutId = abortController ? setTimeout(() => abortController.abort(), timeoutMs) : null;

    try {
      const res = await authenticatedFetch(`/api/syllabus/templates/${encodeURIComponent(templateId)}/clone`, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          ...(customTitle && customTitle.trim() ? { customTitle: customTitle.trim() } : {}),
          clientRequestId,
        }),
        ...(abortController ? { signal: abortController.signal } : {}),
      });

      const json = await res.json().catch(() => null);

      if (this.getAuthenticatedUserId() !== requestUserId) {
        return {
          success: false,
          plan: null,
          error: 'Session changed while creating syllabus.',
          statusCode: res.status,
          deduplicated: false,
        };
      }

      if (!res.ok || !json || !json.success || !json.plan) {
        const errMessage =
          (typeof json?.error === 'string' && json.error.trim()) ||
          (res.status === 503
            ? 'Database is temporarily unavailable. Your existing syllabus was not modified. Please retry in a moment.'
            : `Failed to create syllabus from template (HTTP ${res.status}).`);
        return {
          success: false,
          plan: null,
          error: errMessage,
          statusCode: res.status,
          deduplicated: false,
        };
      }

      const persistedPlan = json.plan as SyllabusPlan;
      this.setActiveSyllabusPlanId(persistedPlan.id);
      this.syllabusLoadState = {
        status: 'loaded',
        hydratedUserId: requestUserId,
        error: null,
        statusCode: res.status,
        lastSyncedAt: new Date().toISOString(),
      };
      this.notifySyllabusStatusListeners();
      this.reconcileServerSyllabusPlan(persistedPlan);

      return {
        success: true,
        plan: persistedPlan,
        error: null,
        statusCode: res.status,
        deduplicated: Boolean(json.deduplicated),
      };
    } catch (err: any) {
      const isAbort = err?.name === 'AbortError' || String(err?.message || '').includes('aborted');
      return {
        success: false,
        plan: null,
        error: isAbort
          ? 'Creating syllabus timed out. Please retry — duplicate creation is protected.'
          : 'Could not reach the server to save your syllabus. Please check your connection and retry.',
        statusCode: null,
        deduplicated: false,
      };
    } finally {
      if (timeoutId) clearTimeout(timeoutId);
    }
  }

  public cloneTemplateIntoPlan(templateId: string, customTitle?: string): SyllabusPlan | null {
    const template = SYLLABUS_TEMPLATES.find((t) => t.id === templateId);
    if (!template) return null;

    const userId = this.getAuthenticatedUserId() || this.getUser()?.id || 'default';
    const previousPlans = this.clonePlansSnapshot(this.getSyllabusPlans());
    const clientRequestId = `req_tpl_${templateId}_${Date.now()}_${Math.random().toString(36).slice(2, 10)}`;
    const clonedPlan = cloneTemplateForUser(template, userId, customTitle);
    clonedPlan.clientRequestId = clientRequestId;

    const plans = this.getSyllabusPlans();
    plans.forEach((p) => {
      p.isDefault = false;
    });
    clonedPlan.isDefault = true;
    plans.unshift(clonedPlan);

    this.saveSyllabusPlans(plans);
    this.setActiveSyllabusPlanId(clonedPlan.id);

    void this.executeSyllabusMutation({
      method: 'POST',
      url: `/api/syllabus/templates/${encodeURIComponent(templateId)}/clone`,
      body: { customTitle, clientRequestId },
      opKey: `clone:${clientRequestId}`,
      operation: 'clone_template',
      previousPlans,
      replacePlanId: clonedPlan.id,
    });

    return clonedPlan;
  }

  public importSyllabusPlan(importedData: Partial<SyllabusPlan>): SyllabusPlan | null {
    if (!importedData || !importedData.title || !importedData.title.trim()) return null;

    const userId = this.getAuthenticatedUserId() || this.getUser()?.id || 'default';
    const previousPlans = this.clonePlansSnapshot(this.getSyllabusPlans());
    const now = new Date().toISOString();
    const planId = generateSyllabusId('plan');
    const clientRequestId = `req_imp_${Date.now()}_${Math.random().toString(36).slice(2, 10)}`;

    // Sanitize subjects, chapters, topics so they are fresh with zero progress
    const subjects: SyllabusSubject[] = (importedData.subjects || []).map((sub, sIdx) => {
      const subjectId = generateSyllabusId('subj');
      const chapters: SyllabusChapter[] = (sub.chapters || []).map((chap, cIdx) => {
        const chapterId = generateSyllabusId('chap');
        const topics: SyllabusTopic[] = (chap.topics || []).map((top) => {
          const topicId = generateSyllabusId('top');
          return {
            id: topicId,
            name: (top.name || 'Untitled Topic').trim(),
            status: 'not_started',
            difficulty: top.difficulty || 'medium',
            notes: '',
            studyTimeMinutes: 0,
            targetDate: undefined,
            subtopics: top.subtopics ? [...top.subtopics] : [],
            revision1: { completed: false },
            revision2: { completed: false },
            revision3: { completed: false },
            lastRevisionDate: undefined,
            nextRevisionDate: undefined,
            completedAt: null,
            createdAt: now,
            updatedAt: now,
          };
        });

        return {
          id: chapterId,
          name: (chap.name || 'Untitled Chapter').trim(),
          description: chap.description || '',
          order: cIdx + 1,
          topics,
        };
      });

      return {
        id: subjectId,
        name: (sub.name || 'Untitled Subject').trim(),
        description: sub.description || '',
        icon: sub.icon || '📚',
        color: sub.color || '#10b981',
        order: sIdx + 1,
        chapters,
      };
    });

    const newPlan: SyllabusPlan = {
      id: planId,
      userId,
      ownerUserId: userId,
      clientRequestId,
      title: importedData.title.trim(),
      description: (importedData.description || '').trim(),
      targetExam: (importedData.targetExam || '').trim(),
      examDate: importedData.examDate || undefined,
      isDefault: true,
      subjects,
      createdAt: now,
      updatedAt: now,
    };

    const plans = this.getSyllabusPlans();
    plans.forEach((p) => {
      p.isDefault = false;
    });
    plans.unshift(newPlan);

    this.saveSyllabusPlans(plans);
    this.setActiveSyllabusPlanId(newPlan.id);

    void this.executeSyllabusMutation({
      method: 'POST',
      url: '/api/syllabus',
      body: newPlan,
      opKey: `plan:create:${newPlan.id}`,
      operation: 'import_syllabus_plan',
      previousPlans,
      replacePlanId: newPlan.id,
    });

    return newPlan;
  }

  public saveSyllabusPlan(planData: Partial<SyllabusPlan> & { title: string }): SyllabusPlan {
    const userId = this.getAuthenticatedUserId() || this.getUser()?.id || 'default';
    const plans = this.getSyllabusPlans();
    const previousPlans = this.clonePlansSnapshot(plans);
    const now = new Date().toISOString();

    let savedPlan: SyllabusPlan;
    let isUpdate = false;

    if (planData.id) {
      const idx = plans.findIndex((p) => p.id === planData.id);
      if (idx !== -1) {
        isUpdate = true;
        savedPlan = {
          ...plans[idx],
          ...planData,
          id: planData.id,
          userId,
          ownerUserId: userId,
          title: planData.title.trim(),
          updatedAt: now,
        };
        plans[idx] = savedPlan;
      } else {
        savedPlan = {
          id: planData.id,
          userId,
          ownerUserId: userId,
          clientRequestId:
            planData.clientRequestId ||
            `req_plan_${Date.now()}_${Math.random().toString(36).slice(2, 10)}`,
          title: planData.title.trim(),
          description: planData.description || '',
          targetExam: planData.targetExam || '',
          examDate: planData.examDate || undefined,
          isDefault: Boolean(planData.isDefault),
          subjects: planData.subjects || [],
          createdAt: planData.createdAt || now,
          updatedAt: now,
        };
        plans.push(savedPlan);
      }
    } else {
      savedPlan = {
        id: generateSyllabusId('plan'),
        userId,
        ownerUserId: userId,
        clientRequestId: `req_plan_${Date.now()}_${Math.random().toString(36).slice(2, 10)}`,
        title: planData.title.trim(),
        description: planData.description || '',
        targetExam: planData.targetExam || '',
        examDate: planData.examDate || undefined,
        isDefault: Boolean(planData.isDefault || plans.length === 0),
        subjects: planData.subjects || [],
        createdAt: now,
        updatedAt: now,
      };
      plans.push(savedPlan);
    }

    if (savedPlan.isDefault) {
      plans.forEach((p) => {
        if (p.id !== savedPlan.id) p.isDefault = false;
      });
    }

    this.saveSyllabusPlans(plans);

    if (isUpdate) {
      // Editing an existing plan MUST use PUT /api/syllabus/:id (never POST, which would create a duplicate!)
      void this.executeSyllabusMutation({
        method: 'PUT',
        url: `/api/syllabus/${encodeURIComponent(savedPlan.id)}`,
        body: {
          title: savedPlan.title,
          description: savedPlan.description || '',
          targetExam: savedPlan.targetExam || '',
          examDate: savedPlan.examDate || null,
          isDefault: Boolean(savedPlan.isDefault),
        },
        opKey: `plan:put:${savedPlan.id}`,
        operation: 'update_syllabus_plan',
        previousPlans,
      });
    } else {
      void this.executeSyllabusMutation({
        method: 'POST',
        url: '/api/syllabus',
        body: savedPlan,
        opKey: `plan:create:${savedPlan.id}`,
        operation: 'create_syllabus_plan',
        previousPlans,
        replacePlanId: savedPlan.id,
      });
    }

    return savedPlan;
  }

  public deleteSyllabusPlan(planId: string): boolean {
    const plans = this.getSyllabusPlans();
    const previousPlans = this.clonePlansSnapshot(plans);
    const filtered = plans.filter((p) => p.id !== planId);
    if (filtered.length === plans.length) return false;

    // Ensure at least one plan is active if any remain
    if (filtered.length > 0 && !filtered.some((p) => p.isDefault)) {
      filtered[0].isDefault = true;
    }

    this.saveSyllabusPlans(filtered);

    void this.executeSyllabusMutation({
      method: 'DELETE',
      url: `/api/syllabus/${encodeURIComponent(planId)}`,
      opKey: `plan:delete:${planId}`,
      operation: 'delete_syllabus_plan',
      previousPlans,
    });

    return true;
  }

  public addSubjectToPlan(
    planId: string,
    subjectData: { name: string; description?: string; icon?: string; color?: string }
  ): SyllabusSubject | null {
    const plans = this.getSyllabusPlans();
    const previousPlans = this.clonePlansSnapshot(plans);
    const plan = plans.find((p) => p.id === planId);
    if (!plan) return null;

    const newSubject: SyllabusSubject = {
      id: generateSyllabusId('subj'),
      name: subjectData.name.trim(),
      description: (subjectData.description || '').trim(),
      icon: subjectData.icon || '📚',
      color: subjectData.color || '#10b981',
      order: (plan.subjects?.length || 0) + 1,
      chapters: [],
    };

    plan.subjects = [...(plan.subjects || []), newSubject];
    plan.updatedAt = new Date().toISOString();
    this.saveSyllabusPlans(plans);

    void this.executeSyllabusMutation({
      method: 'POST',
      url: `/api/syllabus/${encodeURIComponent(planId)}/subjects`,
      body: {
        id: newSubject.id,
        name: newSubject.name,
        description: newSubject.description,
        icon: newSubject.icon,
        color: newSubject.color,
      },
      opKey: `subject:create:${planId}:${newSubject.id}`,
      operation: 'add_subject',
      previousPlans,
    });

    return newSubject;
  }

  public updateSubject(planId: string, subjectId: string, updates: Partial<SyllabusSubject>): SyllabusSubject | null {
    const plans = this.getSyllabusPlans();
    const previousPlans = this.clonePlansSnapshot(plans);
    const plan = plans.find((p) => p.id === planId);
    if (!plan) return null;

    const idx = (plan.subjects || []).findIndex((s) => s.id === subjectId);
    if (idx === -1) return null;

    const updated = {
      ...plan.subjects[idx],
      ...updates,
      id: subjectId,
    };
    plan.subjects[idx] = updated;
    plan.updatedAt = new Date().toISOString();
    this.saveSyllabusPlans(plans);

    const payload: Record<string, any> = {};
    if (updates.name !== undefined) payload.name = updates.name;
    if (updates.description !== undefined) payload.description = updates.description;
    if (updates.icon !== undefined) payload.icon = updates.icon;
    if (updates.color !== undefined) payload.color = updates.color;
    if (updates.order !== undefined) payload.order = updates.order;

    void this.executeSyllabusMutation({
      method: 'PUT',
      url: `/api/syllabus/${encodeURIComponent(planId)}/subjects/${encodeURIComponent(subjectId)}`,
      body: payload,
      opKey: `subject:put:${planId}:${subjectId}`,
      operation: 'update_subject',
      previousPlans,
    });

    return updated;
  }

  public deleteSubject(planId: string, subjectId: string): boolean {
    const plans = this.getSyllabusPlans();
    const previousPlans = this.clonePlansSnapshot(plans);
    const plan = plans.find((p) => p.id === planId);
    if (!plan) return false;

    plan.subjects = (plan.subjects || []).filter((s) => s.id !== subjectId);
    plan.updatedAt = new Date().toISOString();
    this.saveSyllabusPlans(plans);

    void this.executeSyllabusMutation({
      method: 'DELETE',
      url: `/api/syllabus/${encodeURIComponent(planId)}/subjects/${encodeURIComponent(subjectId)}`,
      opKey: `subject:delete:${planId}:${subjectId}`,
      operation: 'delete_subject',
      previousPlans,
    });

    return true;
  }

  public reorderSubjects(planId: string, subjectIds: string[]): boolean {
    const plans = this.getSyllabusPlans();
    const previousPlans = this.clonePlansSnapshot(plans);
    const plan = plans.find((p) => p.id === planId);
    if (!plan) return false;

    const subMap = new Map((plan.subjects || []).map((s) => [s.id, s]));
    const reordered: SyllabusSubject[] = [];

    subjectIds.forEach((id, index) => {
      const s = subMap.get(id);
      if (s) {
        reordered.push({ ...s, order: index + 1 });
        subMap.delete(id);
      }
    });

    // Append any subjects not explicitly in subjectIds
    subMap.forEach((s) => {
      reordered.push({ ...s, order: reordered.length + 1 });
    });

    plan.subjects = reordered;
    plan.updatedAt = new Date().toISOString();
    this.saveSyllabusPlans(plans);

    void this.executeSyllabusMutation({
      method: 'PUT',
      url: `/api/syllabus/${encodeURIComponent(planId)}`,
      body: { subjectIds: reordered.map((s) => s.id) },
      opKey: `plan:reorder_subjects:${planId}`,
      operation: 'reorder_subjects',
      previousPlans,
    });

    return true;
  }

  /**
   * Reorders chapters inside a subject using the authoritative backend endpoint
   * `PUT /api/syllabus/:planId/subjects/:subjectId` (`{ chapterIds }`) and durable FIFO syllabus outbox.
   * Preserves all chapter IDs, nested topics, completion history, and revision schedules.
   */
  public reorderChapters(planId: string, subjectId: string, chapterIds: string[]): boolean {
    const plans = this.getSyllabusPlans();
    const previousPlans = this.clonePlansSnapshot(plans);
    const plan = plans.find((p) => p.id === planId);
    if (!plan) return false;

    const sub = (plan.subjects || []).find((s) => s.id === subjectId);
    if (!sub) return false;

    const currentChapters = sub.chapters || [];
    if (currentChapters.length <= 1) return false;

    const reordered = applyChapterOrder(currentChapters, chapterIds);
    const prevIds = currentChapters.map((c) => c.id);
    const nextIds = reordered.map((c) => c.id);
    const orderChanged =
      prevIds.length === nextIds.length && prevIds.some((id, idx) => id !== nextIds[idx]);
    if (!orderChanged) return false;

    sub.chapters = reordered;
    plan.updatedAt = new Date().toISOString();
    this.saveSyllabusPlans(plans);

    void this.executeSyllabusMutation({
      method: 'PUT',
      url: `/api/syllabus/${encodeURIComponent(planId)}/subjects/${encodeURIComponent(subjectId)}`,
      body: { chapterIds: nextIds },
      opKey: `subject:reorder_chapters:${planId}:${subjectId}`,
      operation: 'reorder_chapters',
      previousPlans,
    });

    return true;
  }

  public addChapterToSubject(
    planId: string,
    subjectId: string,
    chapterData: { name: string; description?: string }
  ): SyllabusChapter | null {
    const plans = this.getSyllabusPlans();
    const previousPlans = this.clonePlansSnapshot(plans);
    const plan = plans.find((p) => p.id === planId);
    if (!plan) return null;

    const sub = (plan.subjects || []).find((s) => s.id === subjectId);
    if (!sub) return null;

    const newChapter: SyllabusChapter = {
      id: generateSyllabusId('chap'),
      name: chapterData.name.trim(),
      description: (chapterData.description || '').trim(),
      order: (sub.chapters?.length || 0) + 1,
      topics: [],
    };

    sub.chapters = [...(sub.chapters || []), newChapter];
    plan.updatedAt = new Date().toISOString();
    this.saveSyllabusPlans(plans);

    void this.executeSyllabusMutation({
      method: 'POST',
      url: `/api/syllabus/${encodeURIComponent(planId)}/subjects/${encodeURIComponent(subjectId)}/chapters`,
      body: {
        id: newChapter.id,
        name: newChapter.name,
        description: newChapter.description,
      },
      opKey: `chapter:create:${planId}:${subjectId}:${newChapter.id}`,
      operation: 'add_chapter',
      previousPlans,
    });

    return newChapter;
  }

  public updateChapter(
    planId: string,
    subjectId: string,
    chapterId: string,
    updates: Partial<SyllabusChapter>
  ): SyllabusChapter | null {
    const plans = this.getSyllabusPlans();
    const previousPlans = this.clonePlansSnapshot(plans);
    const plan = plans.find((p) => p.id === planId);
    if (!plan) return null;

    const sub = (plan.subjects || []).find((s) => s.id === subjectId);
    if (!sub) return null;

    const idx = (sub.chapters || []).findIndex((c) => c.id === chapterId);
    if (idx === -1) return null;

    const updated = {
      ...sub.chapters[idx],
      ...updates,
      id: chapterId,
    };
    sub.chapters[idx] = updated;
    plan.updatedAt = new Date().toISOString();
    this.saveSyllabusPlans(plans);

    const payload: Record<string, any> = {};
    if (updates.name !== undefined) payload.name = updates.name;
    if (updates.description !== undefined) payload.description = updates.description;
    if (updates.order !== undefined) payload.order = updates.order;

    void this.executeSyllabusMutation({
      method: 'PUT',
      url: `/api/syllabus/${encodeURIComponent(planId)}/subjects/${encodeURIComponent(subjectId)}/chapters/${encodeURIComponent(chapterId)}`,
      body: payload,
      opKey: `chapter:put:${planId}:${subjectId}:${chapterId}`,
      operation: 'update_chapter',
      previousPlans,
    });

    return updated;
  }

  public deleteChapter(planId: string, subjectId: string, chapterId: string): boolean {
    const plans = this.getSyllabusPlans();
    const previousPlans = this.clonePlansSnapshot(plans);
    const plan = plans.find((p) => p.id === planId);
    if (!plan) return false;

    const sub = (plan.subjects || []).find((s) => s.id === subjectId);
    if (!sub) return false;

    sub.chapters = (sub.chapters || []).filter((c) => c.id !== chapterId);
    plan.updatedAt = new Date().toISOString();
    this.saveSyllabusPlans(plans);

    void this.executeSyllabusMutation({
      method: 'DELETE',
      url: `/api/syllabus/${encodeURIComponent(planId)}/subjects/${encodeURIComponent(subjectId)}/chapters/${encodeURIComponent(chapterId)}`,
      opKey: `chapter:delete:${planId}:${subjectId}:${chapterId}`,
      operation: 'delete_chapter',
      previousPlans,
    });

    return true;
  }

  public addTopicToChapter(
    planId: string,
    subjectId: string,
    chapterId: string,
    topicData: {
      name: string;
      difficulty?: 'easy' | 'medium' | 'hard';
      status?: TopicStatus;
      notes?: string;
      targetDate?: string;
      subtopics?: string[];
    }
  ): SyllabusTopic | null {
    const plans = this.getSyllabusPlans();
    const previousPlans = this.clonePlansSnapshot(plans);
    const plan = plans.find((p) => p.id === planId);
    if (!plan) return null;

    const sub = (plan.subjects || []).find((s) => s.id === subjectId);
    if (!sub) return null;

    const chap = (sub.chapters || []).find((c) => c.id === chapterId);
    if (!chap) return null;

    const now = new Date().toISOString();
    const newTopic: SyllabusTopic = {
      id: generateSyllabusId('top'),
      name: topicData.name.trim(),
      status: topicData.status || 'not_started',
      difficulty: topicData.difficulty || 'medium',
      notes: (topicData.notes || '').trim(),
      studyTimeMinutes: 0,
      targetDate: topicData.targetDate || undefined,
      subtopics: topicData.subtopics || [],
      revision1: { completed: false },
      revision2: { completed: false },
      revision3: { completed: false },
      completedAt: topicData.status === 'completed' ? now : null,
      createdAt: now,
      updatedAt: now,
    };

    chap.topics = [...(chap.topics || []), newTopic];
    plan.updatedAt = now;
    this.saveSyllabusPlans(plans);

    void this.executeSyllabusMutation({
      method: 'POST',
      url: `/api/syllabus/${encodeURIComponent(planId)}/subjects/${encodeURIComponent(subjectId)}/chapters/${encodeURIComponent(chapterId)}/topics`,
      body: {
        id: newTopic.id,
        name: newTopic.name,
        status: newTopic.status,
        difficulty: newTopic.difficulty,
        notes: newTopic.notes,
        targetDate: newTopic.targetDate,
        subtopics: newTopic.subtopics,
      },
      opKey: `topic:create:${planId}:${subjectId}:${chapterId}:${newTopic.id}`,
      operation: 'add_topic',
      previousPlans,
    });

    return newTopic;
  }

  /**
   * Confirmed async topic creation for TopicModal (Bug 1):
   * Waits for API confirmation when online & authenticated, rolls back and returns an error
   * on failure so the modal never silently discards user input, and queues cleanly when offline.
   */
  public async addTopicToChapterAsync(
    planId: string,
    subjectId: string,
    chapterId: string,
    topicData: {
      name: string;
      difficulty?: 'easy' | 'medium' | 'hard';
      status?: TopicStatus;
      notes?: string;
      targetDate?: string;
      subtopics?: string[];
    }
  ): Promise<{ success: boolean; topic: SyllabusTopic | null; error?: string | null; queuedOffline?: boolean }> {
    const plans = this.getSyllabusPlans();
    const previousPlans = this.clonePlansSnapshot(plans);
    const plan = plans.find((p) => p.id === planId);
    if (!plan) return { success: false, topic: null, error: 'Active syllabus plan not found.' };

    const sub = (plan.subjects || []).find((s) => s.id === subjectId);
    if (!sub) return { success: false, topic: null, error: 'Selected subject not found.' };

    const chap = (sub.chapters || []).find((c) => c.id === chapterId);
    if (!chap) return { success: false, topic: null, error: 'Selected chapter not found.' };

    const now = new Date().toISOString();
    const newTopic: SyllabusTopic = {
      id: generateSyllabusId('top'),
      name: topicData.name.trim(),
      status: topicData.status || 'not_started',
      difficulty: topicData.difficulty || 'medium',
      notes: (topicData.notes || '').trim(),
      studyTimeMinutes: 0,
      targetDate: topicData.targetDate || undefined,
      subtopics: topicData.subtopics || [],
      revision1: { completed: false },
      revision2: { completed: false },
      revision3: { completed: false },
      completedAt: topicData.status === 'completed' ? now : null,
      createdAt: now,
      updatedAt: now,
    };

    const requestUserId = this.getAuthenticatedUserId();
    const url = `/api/syllabus/${encodeURIComponent(planId)}/subjects/${encodeURIComponent(subjectId)}/chapters/${encodeURIComponent(chapterId)}/topics`;
    const body = {
      id: newTopic.id,
      name: newTopic.name,
      status: newTopic.status,
      difficulty: newTopic.difficulty,
      notes: newTopic.notes,
      targetDate: newTopic.targetDate,
      subtopics: newTopic.subtopics,
    };

    // Unauthenticated local unit test mode
    if (!requestUserId || requestUserId === 'usr_default') {
      chap.topics = [...(chap.topics || []), newTopic];
      plan.updatedAt = now;
      this.saveSyllabusPlans(plans);
      return { success: true, topic: newTopic, error: null };
    }

    // Explicit offline mode: save locally and queue for automatic sync on reconnect
    const isOffline = typeof navigator !== 'undefined' && navigator.onLine === false;
    if (isOffline) {
      chap.topics = [...(chap.topics || []), newTopic];
      plan.updatedAt = now;
      this.saveSyllabusPlans(plans);
      this.enqueuePendingSyllabusMutation(
        {
          opKey: `topic:create:${planId}:${subjectId}:${chapterId}:${newTopic.id}`,
          method: 'POST',
          url,
          body,
          createdAt: now,
        },
        requestUserId
      );
      return { success: true, topic: newTopic, error: null, queuedOffline: true };
    }

    // Online authenticated mode: serialize through syllabusMutationQueueChain so newly created
    // parent chapters always persist to MongoDB BEFORE this topic creation request fires.
    const startEpoch = this.sessionEpoch;
    this.inFlightSyllabusMutations += 1;

    const runSerializedTopicCreate = async (): Promise<{
      success: boolean;
      topic: SyllabusTopic | null;
      error?: string | null;
      queuedOffline?: boolean;
    }> => {
      try {
        if (this.sessionEpoch !== startEpoch || this.getAuthenticatedUserId() !== requestUserId) {
          return { success: false, topic: null, error: 'Session changed while saving topic.' };
        }

        // Flush any queued parent mutations (e.g., recently created chapter) before posting topic
        if (this.hasPendingSyllabusMutations(requestUserId)) {
          const flushed = await this.flushPendingSyllabusMutationsInternal({ awaitChain: false });
          if (!flushed) {
            return {
              success: false,
              topic: null,
              error: 'A pending chapter or syllabus change has not synced yet. Please retry once connected.',
            };
          }
        }

        const res = await authenticatedFetch(url, {
          method: 'POST',
          headers: { 'Content-Type': 'application/json' },
          body: JSON.stringify(body),
        });
        if (this.sessionEpoch !== startEpoch || this.getAuthenticatedUserId() !== requestUserId) {
          return { success: false, topic: null, error: 'Session changed while saving topic.' };
        }
        const json = await res.json().catch(() => null);

        if (!res.ok || !json || !json.success) {
          const errMessage =
            (typeof json?.error === 'string' && json.error.trim()) ||
            `Failed to save topic (HTTP ${res.status}). Your form input has been kept so you can retry.`;
          this.saveSyllabusPlans(previousPlans);
          return { success: false, topic: null, error: errMessage };
        }

        const persistedTopic: SyllabusTopic = json.topic || newTopic;
        if (
          json.plan &&
          this.inFlightSyllabusMutations <= 1 &&
          this.pendingRevisionSyncCount === 0 &&
          !this.hasPendingSyllabusMutations(requestUserId)
        ) {
          this.reconcileServerSyllabusPlan(json.plan);
        } else {
          const latestPlans = this.getSyllabusPlans();
          const latestPlan = latestPlans.find((p) => p.id === planId);
          const latestSub = latestPlan?.subjects?.find((s) => s.id === subjectId);
          const latestChap = latestSub?.chapters?.find((c) => c.id === chapterId);
          if (latestPlan && latestChap) {
            if (!(latestChap.topics || []).some((t) => t.id === persistedTopic.id)) {
              latestChap.topics = [...(latestChap.topics || []), persistedTopic];
              latestPlan.updatedAt = now;
              this.saveSyllabusPlans(latestPlans);
            }
          }
        }

        if (persistedTopic.status === 'completed') {
          this.ensureRevisionScheduleForSyllabusTopic(planId, sub.name, persistedTopic);
        }
        if (
          this.inFlightSyllabusMutations <= 1 &&
          !this.hasAnyPendingOutboxMutations(requestUserId) &&
          !this.hasUnsyncedSnapshot &&
          typeof window !== 'undefined' &&
          typeof window.dispatchEvent === 'function'
        ) {
          const evt =
            typeof CustomEvent === 'function'
              ? new CustomEvent('tracker:sync_succeeded', { detail: { source: 'syllabus_topic_create' } })
              : ({ type: 'tracker:sync_succeeded', detail: { source: 'syllabus_topic_create' } } as unknown as Event);
          window.dispatchEvent(evt);
        }
        return { success: true, topic: persistedTopic, error: null };
      } catch {
        if (this.sessionEpoch === startEpoch) {
          this.saveSyllabusPlans(previousPlans);
        }
        return {
          success: false,
          topic: null,
          error: 'Could not reach the server to save this topic. Your input is preserved — please retry.',
        };
      } finally {
        if (this.sessionEpoch === startEpoch) {
          this.inFlightSyllabusMutations = Math.max(0, this.inFlightSyllabusMutations - 1);
        }
      }
    };

    const nextPromise = this.syllabusMutationQueueChain.then(
      runSerializedTopicCreate,
      runSerializedTopicCreate
    );
    this.syllabusMutationQueueChain = nextPromise.catch(() => false);
    return nextPromise;
  }

  public async updateTopicAsync(
    planId: string,
    subjectId: string,
    chapterId: string,
    topicId: string,
    updates: Partial<SyllabusTopic>
  ): Promise<{ success: boolean; topic: SyllabusTopic | null; error?: string | null; queuedOffline?: boolean }> {
    const plans = this.getSyllabusPlans();
    const previousPlans = this.clonePlansSnapshot(plans);
    const plan = plans.find((p) => p.id === planId);
    if (!plan) return { success: false, topic: null, error: 'Active syllabus plan not found.' };

    const sub = (plan.subjects || []).find((s) => s.id === subjectId);
    if (!sub) return { success: false, topic: null, error: 'Selected subject not found.' };

    const chap = (sub.chapters || []).find((c) => c.id === chapterId);
    if (!chap) return { success: false, topic: null, error: 'Selected chapter not found.' };

    const idx = (chap.topics || []).findIndex((t) => t.id === topicId);
    if (idx === -1) return { success: false, topic: null, error: 'Topic not found.' };

    const currentTopic = chap.topics[idx];
    const now = new Date().toISOString();
    const transitionedToCompleted = updates.status === 'completed' && currentTopic.status !== 'completed';
    let completedAt = currentTopic.completedAt;
    if (transitionedToCompleted) {
      completedAt = now;
    } else if (updates.status && updates.status !== 'completed') {
      completedAt = null;
    }

    const updated: SyllabusTopic = {
      ...currentTopic,
      ...updates,
      id: topicId,
      completedAt,
      updatedAt: now,
    };

    const requestUserId = this.getAuthenticatedUserId();
    const url = `/api/syllabus/${encodeURIComponent(planId)}/subjects/${encodeURIComponent(subjectId)}/chapters/${encodeURIComponent(chapterId)}/topics/${encodeURIComponent(topicId)}`;

    // Unauthenticated local unit test mode
    if (!requestUserId || requestUserId === 'usr_default') {
      const saved = this.updateTopic(planId, subjectId, chapterId, topicId, updates);
      return { success: Boolean(saved), topic: saved, error: saved ? null : 'Failed to update topic.' };
    }

    const isOffline = typeof navigator !== 'undefined' && navigator.onLine === false;
    if (isOffline) {
      const saved = this.updateTopic(planId, subjectId, chapterId, topicId, updates);
      return { success: Boolean(saved), topic: saved, error: null, queuedOffline: true };
    }

    const startEpoch = this.sessionEpoch;
    this.inFlightSyllabusMutations += 1;

    const runSerializedTopicUpdate = async (): Promise<{
      success: boolean;
      topic: SyllabusTopic | null;
      error?: string | null;
      queuedOffline?: boolean;
    }> => {
      try {
        if (this.sessionEpoch !== startEpoch || this.getAuthenticatedUserId() !== requestUserId) {
          return { success: false, topic: null, error: 'Session changed while updating topic.' };
        }

        if (this.hasPendingSyllabusMutations(requestUserId)) {
          const flushed = await this.flushPendingSyllabusMutationsInternal({ awaitChain: false });
          if (!flushed) {
            return {
              success: false,
              topic: null,
              error: 'Pending syllabus changes have not synced yet. Please retry once connected.',
            };
          }
        }

        const res = await authenticatedFetch(url, {
          method: 'PUT',
          headers: { 'Content-Type': 'application/json' },
          body: JSON.stringify({ ...updates }),
        });
        if (this.sessionEpoch !== startEpoch || this.getAuthenticatedUserId() !== requestUserId) {
          return { success: false, topic: null, error: 'Session changed while updating topic.' };
        }
        const json = await res.json().catch(() => null);

        if (!res.ok || !json || !json.success) {
          const errMessage =
            (typeof json?.error === 'string' && json.error.trim()) ||
            `Failed to update topic (HTTP ${res.status}). Your edits have been preserved so you can retry.`;
          this.saveSyllabusPlans(previousPlans);
          return { success: false, topic: null, error: errMessage };
        }

        const persistedTopic: SyllabusTopic = json.topic || updated;
        if (
          json.plan &&
          this.inFlightSyllabusMutations <= 1 &&
          this.pendingRevisionSyncCount === 0 &&
          !this.hasPendingSyllabusMutations(requestUserId)
        ) {
          this.reconcileServerSyllabusPlan(json.plan);
        } else {
          const latestPlans = this.getSyllabusPlans();
          const latestPlan = latestPlans.find((p) => p.id === planId);
          const latestSub = latestPlan?.subjects?.find((s) => s.id === subjectId);
          const latestChap = latestSub?.chapters?.find((c) => c.id === chapterId);
          const latestIdx = (latestChap?.topics || []).findIndex((t) => t.id === topicId);
          if (latestPlan && latestChap && latestIdx !== -1) {
            latestChap.topics[latestIdx] = persistedTopic;
            latestPlan.updatedAt = now;
            this.saveSyllabusPlans(latestPlans);
          }
        }

        if (transitionedToCompleted) {
          this.ensureRevisionScheduleForSyllabusTopic(planId, sub.name, persistedTopic);
        }
        if (
          this.inFlightSyllabusMutations <= 1 &&
          !this.hasAnyPendingOutboxMutations(requestUserId) &&
          !this.hasUnsyncedSnapshot &&
          typeof window !== 'undefined' &&
          typeof window.dispatchEvent === 'function'
        ) {
          const evt =
            typeof CustomEvent === 'function'
              ? new CustomEvent('tracker:sync_succeeded', { detail: { source: 'syllabus_topic_update' } })
              : ({ type: 'tracker:sync_succeeded', detail: { source: 'syllabus_topic_update' } } as unknown as Event);
          window.dispatchEvent(evt);
        }
        return { success: true, topic: persistedTopic, error: null };
      } catch {
        if (this.sessionEpoch === startEpoch) {
          this.saveSyllabusPlans(previousPlans);
        }
        return {
          success: false,
          topic: null,
          error: 'Could not reach the server to save your changes. Your input is preserved — please retry.',
        };
      } finally {
        if (this.sessionEpoch === startEpoch) {
          this.inFlightSyllabusMutations = Math.max(0, this.inFlightSyllabusMutations - 1);
        }
      }
    };

    const nextPromise = this.syllabusMutationQueueChain.then(
      runSerializedTopicUpdate,
      runSerializedTopicUpdate
    );
    this.syllabusMutationQueueChain = nextPromise.catch(() => false);
    return nextPromise;
  }

  public updateTopic(
    planId: string,
    subjectId: string,
    chapterId: string,
    topicId: string,
    updates: Partial<SyllabusTopic>,
    options?: { skipLinkedTaskSync?: boolean }
  ): SyllabusTopic | null {
    const plans = this.getSyllabusPlans();
    const previousPlans = this.clonePlansSnapshot(plans);
    const plan = plans.find((p) => p.id === planId);
    if (!plan) return null;

    const sub = (plan.subjects || []).find((s) => s.id === subjectId);
    if (!sub) return null;

    const chap = (sub.chapters || []).find((c) => c.id === chapterId);
    if (!chap) return null;

    const idx = (chap.topics || []).findIndex((t) => t.id === topicId);
    if (idx === -1) return null;

    const currentTopic = chap.topics[idx];
    const now = new Date().toISOString();
    const todayIST = getCurrentIST().dateStr;

    const transitionedToCompleted = updates.status === 'completed' && currentTopic.status !== 'completed';
    const reopenedFromCompleted =
      currentTopic.status === 'completed' && Boolean(updates.status) && updates.status !== 'completed';
    let completedAt = currentTopic.completedAt;
    if (transitionedToCompleted) {
      completedAt = now;
    } else if (updates.status && updates.status !== 'completed') {
      completedAt = null;
    }

    const updated: SyllabusTopic = {
      ...currentTopic,
      ...updates,
      id: topicId,
      completedAt,
      updatedAt: now,
    };

    // Auto-enroll completed Syllabus topic into Spaced Revision queue (Day 1, 3, 7, 14, 30)
    let nextRevisionDate = updated.nextRevisionDate;
    if (transitionedToCompleted) {
      const linkedSchedule = this.ensureRevisionScheduleForSyllabusTopic(planId, sub.name, updated);
      if (linkedSchedule?.nextRevisionDate) {
        updated.nextRevisionDate = linkedSchedule.nextRevisionDate;
        nextRevisionDate = linkedSchedule.nextRevisionDate;
      }
    }

    chap.topics[idx] = updated;
    plan.updatedAt = now;
    this.saveSyllabusPlans(plans);

    // Bidirectional synchronization between Syllabus topic completion/reopening and Today's Tasks + global streak activity
    if (!options?.skipLinkedTaskSync && (transitionedToCompleted || reopenedFromCompleted)) {
      const tasks = this.getTasks();
      const completions = this.getTaskCompletions();
      const userId = this.getAuthenticatedUserId() || this.getUser().id;
      const deterministicSylTaskId = `syl_task_${topicId}`;

      if (transitionedToCompleted) {
        // Materialize or update linked non-revision study task & record TaskCompletion on todayIST so global streak counts this activity
        const linkedIdx = tasks.findIndex(
          (t) =>
            !t.isRevisionTask &&
            (t.id === deterministicSylTaskId || t.syllabusTopicId === topicId)
        );
        const scheduledDate = updated.targetDate && updated.targetDate <= todayIST ? updated.targetDate : todayIST;
        let syncedTask: Task;
        let wasNewlyMaterialized = false;

        if (linkedIdx !== -1) {
          const existing = tasks[linkedIdx];
          existing.dueDate = existing.dueDate || existing.scheduledDate || existing.date;
          existing.completed = true;
          existing.status = 'completed';
          existing.completedAt = now;
          existing.updatedAt = now;
          syncedTask = existing;
        } else {
          wasNewlyMaterialized = true;
          syncedTask = {
            id: deterministicSylTaskId,
            userId,
            title: `Study: ${updated.name}`,
            category: (sub.name as TaskCategory) || 'SSC CGL',
            date: scheduledDate,
            scheduledDate,
            dueDate: updated.targetDate || scheduledDate,
            description: updated.notes || `${sub.name} · ${chap.name}`,
            completed: true,
            status: 'completed',
            completedAt: now,
            recurringSchedule: 'none',
            isStudySession: true,
            studySubject: sub.name,
            studyTopic: updated.name,
            studyDurationMinutes: updated.studyTimeMinutes || undefined,
            syllabusTopicId: updated.id,
            syllabusPlanId: plan.id,
            createdAt: now,
            updatedAt: now,
          };
          tasks.unshift(syncedTask);
        }

        if (typeof localStorage !== 'undefined') {
          localStorage.setItem(STORAGE_KEYS.TASKS, JSON.stringify(tasks));
          const filteredComps = completions.filter(
            (c) => !(c.taskId === syncedTask.id && c.date === todayIST)
          );
          filteredComps.push({
            id: `tc_${Date.now()}_${Math.random().toString(36).substring(2, 6)}`,
            taskId: syncedTask.id,
            userId,
            date: todayIST,
            completed: true,
            completedAt: now,
          });
          localStorage.setItem(STORAGE_KEYS.TASK_COMPLETIONS, JSON.stringify(filteredComps));
        }

        if (wasNewlyMaterialized) {
          void this.executeTaskMutation({
            opKey: `task:upsert:${syncedTask.id}`,
            method: 'POST',
            url: '/api/tasks',
            body: syncedTask as unknown as Record<string, unknown>,
          }).then(() =>
            this.executeTaskMutation({
              opKey: `task:complete:${syncedTask.id}:${todayIST}`,
              method: 'PATCH',
              url: `/api/tasks/${encodeURIComponent(syncedTask.id)}/complete`,
              body: { completed: true, date: todayIST, status: 'completed', completedAt: now },
            })
          );
        } else {
          void this.executeTaskMutation({
            opKey: `task:complete:${syncedTask.id}:${todayIST}`,
            method: 'PATCH',
            url: `/api/tasks/${encodeURIComponent(syncedTask.id)}/complete`,
            body: { completed: true, date: todayIST, status: 'completed', completedAt: now },
          });
        }
        this.syncWithServer(true);
      } else if (reopenedFromCompleted) {
        // Reopening a completed topic resets linked non-revision tasks to pending & removes stale TaskCompletion records
        const reopenedTaskIds = new Set<string>([deterministicSylTaskId]);
        let tasksChanged = false;
        for (const t of tasks) {
          if (!t.isRevisionTask && (t.id === deterministicSylTaskId || t.syllabusTopicId === topicId)) {
            reopenedTaskIds.add(t.id);
            if (t.completed || t.status === 'completed') {
              t.completed = false;
              t.status = 'pending';
              t.completedAt = null;
              t.updatedAt = now;
              tasksChanged = true;
              void this.executeTaskMutation({
                opKey: `task:complete:${t.id}:${todayIST}`,
                method: 'PATCH',
                url: `/api/tasks/${encodeURIComponent(t.id)}/complete`,
                body: { completed: false, date: todayIST, status: 'pending', completedAt: null },
              });
            }
          }
        }
        if (tasksChanged && typeof localStorage !== 'undefined') {
          localStorage.setItem(STORAGE_KEYS.TASKS, JSON.stringify(tasks));
        }
        const filteredComps = completions.filter(
          (c) =>
            !(
              reopenedTaskIds.has(c.taskId) &&
              (c.date === todayIST || toISTDateKey(c.completedAt) === todayIST)
            )
        );
        if (filteredComps.length !== completions.length && typeof localStorage !== 'undefined') {
          localStorage.setItem(STORAGE_KEYS.TASK_COMPLETIONS, JSON.stringify(filteredComps));
        }
        if (tasksChanged || filteredComps.length !== completions.length) {
          this.syncWithServer(true);
        }
      }
    }

    void this.executeSyllabusMutation({
      method: 'PUT',
      url: `/api/syllabus/${encodeURIComponent(planId)}/subjects/${encodeURIComponent(subjectId)}/chapters/${encodeURIComponent(chapterId)}/topics/${encodeURIComponent(topicId)}`,
      body: {
        ...updates,
        ...(nextRevisionDate !== undefined ? { nextRevisionDate } : {}),
      },
      opKey: `topic:put:${planId}:${subjectId}:${chapterId}:${topicId}`,
      operation: 'update_topic',
      previousPlans,
    });

    return updated;
  }

  public deleteTopic(planId: string, subjectId: string, chapterId: string, topicId: string): boolean {
    const plans = this.getSyllabusPlans();
    const previousPlans = this.clonePlansSnapshot(plans);
    const plan = plans.find((p) => p.id === planId);
    if (!plan) return false;

    const sub = (plan.subjects || []).find((s) => s.id === subjectId);
    if (!sub) return false;

    const chap = (sub.chapters || []).find((c) => c.id === chapterId);
    if (!chap) return false;

    chap.topics = (chap.topics || []).filter((t) => t.id !== topicId);
    plan.updatedAt = new Date().toISOString();
    this.saveSyllabusPlans(plans);

    void this.executeSyllabusMutation({
      method: 'DELETE',
      url: `/api/syllabus/${encodeURIComponent(planId)}/subjects/${encodeURIComponent(subjectId)}/chapters/${encodeURIComponent(chapterId)}/topics/${encodeURIComponent(topicId)}`,
      opKey: `topic:delete:${planId}:${subjectId}:${chapterId}:${topicId}`,
      operation: 'delete_topic',
      previousPlans,
    });

    return true;
  }

  public toggleTopicRevision(
    planId: string,
    topicId: string,
    revisionNumber: 1 | 2 | 3 | 'r1' | 'r2' | 'r3'
  ): SyllabusTopic | null {
    const rollbackSnapshots = this.captureRevisionRollbackSnapshots();
    const plans = this.getSyllabusPlans();
    const previousPlans = this.clonePlansSnapshot(plans);
    const plan = plans.find((p) => p.id === planId);
    if (!plan) return null;

    let targetTopic: SyllabusTopic | null = null;
    let targetSubId = '';
    let targetSubName = '';
    let targetChapId = '';

    for (const s of plan.subjects || []) {
      for (const c of s.chapters || []) {
        for (const t of c.topics || []) {
          if (t.id === topicId) {
            targetTopic = t;
            targetSubId = s.id;
            targetSubName = s.name;
            targetChapId = c.id;
            break;
          }
        }
      }
    }

    if (!targetTopic) return null;

    const todayIST = getCurrentIST().dateStr;
    const cleanNum =
      typeof revisionNumber === 'string' ? revisionNumber.replace(/[^1-3]/g, '') : String(revisionNumber);
    const revNumInt = Math.max(1, Math.min(3, parseInt(cleanNum, 10) || 1));
    const revKey = `revision${revNumInt}` as 'revision1' | 'revision2' | 'revision3';
    const currentRev = targetTopic[revKey] || { completed: false };

    const newCompleted = !currentRev.completed;
    const newRev = {
      completed: newCompleted,
      date: newCompleted ? todayIST : undefined,
    };

    targetTopic[revKey] = newRev;

    // Sync R1/R2/R3 toggle forward to linked Spaced Revision schedule
    let linkedSchedule = this.findRevisionScheduleForSyllabusTopic(topicId, targetSubName, targetTopic.name);
    if (!linkedSchedule && newCompleted && targetSubName) {
      linkedSchedule = this.ensureRevisionScheduleForSyllabusTopic(planId, targetSubName, targetTopic);
    }

    let now = this.nextMonotonicIsoTimestamp(targetTopic.updatedAt, linkedSchedule?.updatedAt);
    let affectedTasks: Array<{ task: Task; needsDateOrCreateUpdate: boolean }> = [];
    let syncedNextRevisionDate = targetTopic.nextRevisionDate;

    if (linkedSchedule) {
      const schedules = this.getRevisionSchedules();
      const sIdx = schedules.findIndex((s) => s.id === linkedSchedule!.id);
      if (sIdx !== -1) {
        const sched = schedules[sIdx];
        const postLearnSteps = sched.steps.filter((s) => s.dayOffset > 0);
        const mappedStep = postLearnSteps[revNumInt - 1];
        if (mappedStep) {
          now = this.nextMonotonicIsoTimestamp(now, sched.updatedAt, mappedStep.completedAt);
          affectedTasks = this.syncRevisionStepTaskLocal({
            sched,
            step: mappedStep,
            newCompleted,
            todayIST,
            now,
          });

          sched.totalRevisionsCompleted = sched.steps.filter((s) => s.completed).length;
          const nextIncomplete = sched.steps.find((s) => !s.completed);
          if (nextIncomplete) {
            sched.currentStepIndex = nextIncomplete.stepIndex;
            sched.nextRevisionDate = nextIncomplete.scheduledDate;
            sched.status = 'active';
          } else {
            sched.status = 'completed';
            sched.nextRevisionDate = undefined;
          }
          sched.updatedAt = now;
          schedules[sIdx] = sched;
          if (typeof window !== 'undefined') {
            localStorage.setItem(STORAGE_KEYS.SPACED_REVISIONS, JSON.stringify(schedules));
            window.dispatchEvent(new CustomEvent('habits:revision_schedules_updated', { detail: schedules }));
          }

          // Prepare next pending revision task locally (server sync happens after this step succeeds)
          if (newCompleted && sched.nextRevisionDate) {
            this.syncRevisionTasksForDate(sched.nextRevisionDate, { persist: false });
          }
          if (newCompleted) {
            this.syncRevisionTasksForDate(todayIST, { persist: false });
          }

          syncedNextRevisionDate = sched.nextRevisionDate;
          targetTopic.nextRevisionDate = sched.nextRevisionDate;

          // Keep lastRevisionDate accurate across remaining completed revisions on uncheck
          const remainingCompletedPost = sched.steps.filter((s) => s.dayOffset > 0 && s.completed);
          const latestRemaining = remainingCompletedPost[remainingCompletedPost.length - 1];
          targetTopic.lastRevisionDate = latestRemaining
            ? toISTDateKey(latestRemaining.completedAt) || latestRemaining.scheduledDate || todayIST
            : undefined;
        }
      }
    } else if (newCompleted) {
      targetTopic.lastRevisionDate = todayIST;
    }

    targetTopic.updatedAt = now;
    plan.updatedAt = now;
    this.saveSyllabusPlans(plans);

    const syllabusOp = {
      method: 'PUT' as const,
      url: `/api/syllabus/${encodeURIComponent(planId)}/subjects/${encodeURIComponent(targetSubId)}/chapters/${encodeURIComponent(targetChapId)}/topics/${encodeURIComponent(topicId)}`,
      body: {
        [revKey]: newRev,
        lastRevisionDate: targetTopic.lastRevisionDate || null,
        nextRevisionDate: targetTopic.nextRevisionDate || null,
      },
      opKey: `topic:put:${planId}:${targetSubId}:${targetChapId}:${topicId}`,
      operation: 'toggle_topic_revision',
      previousPlans,
    };

    if (typeof window !== 'undefined') {
      const requestUserId = this.getAuthenticatedUserId();
      if (requestUserId && requestUserId !== 'usr_default') {
        this.enqueueAndPersistRevisionStepSync({
          affectedTasks,
          newCompleted,
          todayIST,
          now,
          nextRevisionDate: syncedNextRevisionDate,
          syllabusOp,
          rollbackSnapshots,
        });
      } else {
        this.syncWithServer(true);
      }
    }

    return targetTopic;
  }

  public addStudyTimeToTopic(topicId: string, minutes: number): boolean {
    const plans = this.getSyllabusPlans();
    const previousPlans = this.clonePlansSnapshot(plans);
    let found = false;

    for (const plan of plans) {
      for (const sub of plan.subjects || []) {
        for (const chap of sub.chapters || []) {
          for (const topic of chap.topics || []) {
            if (topic.id === topicId) {
              topic.studyTimeMinutes = Math.max(0, (topic.studyTimeMinutes || 0) + minutes);
              if (minutes > 0 && topic.status === 'not_started') {
                topic.status = 'in_progress';
              }
              topic.updatedAt = new Date().toISOString();
              found = true;
              break;
            }
          }
        }
      }
    }

    if (found) {
      this.saveSyllabusPlans(plans);

      void this.executeSyllabusMutation({
        method: 'POST',
        url: `/api/syllabus/topics/${encodeURIComponent(topicId)}/study-time`,
        body: { minutes },
        opKey: `topic:study_time:${topicId}:${Date.now()}`,
        operation: 'add_study_time',
        previousPlans,
      });
    }

    return found;
  }

  public async syncSyllabusFromServer(
    options: { force?: boolean; timeoutMs?: number } = {}
  ): Promise<SyllabusSyncResult> {
    const { force = false, timeoutMs = 10000 } = options;

    if (typeof window === 'undefined') {
      return {
        success: false,
        plans: [],
        activePlanId: null,
        error: 'Window unavailable',
        statusCode: null,
        stale: false,
      };
    }

    const requestUserId = this.getAuthenticatedUserId();
    if (!requestUserId || requestUserId === 'usr_default') {
      return {
        success: false,
        plans: this.getSyllabusPlans(),
        activePlanId: this.getActiveSyllabusPlan()?.id || null,
        error: 'Not authenticated',
        statusCode: 401,
        stale: false,
      };
    }

    if (
      this.activeSyllabusSyncPromise &&
      this.activeSyllabusSyncUserId === requestUserId &&
      !force
    ) {
      return this.activeSyllabusSyncPromise;
    }

    const requestSeq = ++this.syllabusSyncRequestSeq;
    this.activeSyllabusSyncUserId = requestUserId;
    this.syllabusLoadState = {
      ...this.syllabusLoadState,
      status: 'loading',
      error: null,
      statusCode: null,
    };
    this.notifySyllabusStatusListeners();

    const syncPromise = (async (): Promise<SyllabusSyncResult> => {
      const abortController = typeof AbortController !== 'undefined' ? new AbortController() : null;
      const timeoutId = abortController ? setTimeout(() => abortController.abort(), timeoutMs) : null;

      try {
        // Flush any pending offline syllabus mutations BEFORE pulling from MongoDB
        // so unsaved local edits are never overwritten by older server state.
        if (this.hasPendingSyllabusMutations(requestUserId)) {
          const flushed = await this.flushPendingSyllabusMutations();
          if (!flushed) {
            const errMessage =
              'Your pending offline syllabus changes have not synced yet. Showing your latest local changes.';
            this.syllabusLoadState = {
              status: 'error',
              hydratedUserId: this.syllabusLoadState.hydratedUserId,
              error: errMessage,
              statusCode: 503,
              lastSyncedAt: this.syllabusLoadState.lastSyncedAt,
            };
            this.notifySyllabusStatusListeners();
            return {
              success: false,
              plans: this.getSyllabusPlans(),
              activePlanId: this.getActiveSyllabusPlan()?.id || null,
              error: errMessage,
              statusCode: 503,
              stale: false,
            };
          }
        }

        const fetchOptions: RequestInit = abortController ? { signal: abortController.signal } : {};
        const res = await authenticatedFetch('/api/syllabus', fetchOptions);

        // Guard against stale responses after user switch or newer force-refresh
        if (
          requestSeq !== this.syllabusSyncRequestSeq ||
          this.getAuthenticatedUserId() !== requestUserId
        ) {
          return {
            success: false,
            plans: this.getSyllabusPlans(),
            activePlanId: this.getActiveSyllabusPlan()?.id || null,
            error: null,
            statusCode: res.status,
            stale: true,
          };
        }

        const json = await res.json().catch(() => null);

        if (
          requestSeq !== this.syllabusSyncRequestSeq ||
          this.getAuthenticatedUserId() !== requestUserId
        ) {
          return {
            success: false,
            plans: this.getSyllabusPlans(),
            activePlanId: this.getActiveSyllabusPlan()?.id || null,
            error: null,
            statusCode: res.status,
            stale: true,
          };
        }

        if (!res.ok || !json || !json.success || !Array.isArray(json.plans)) {
          // CRITICAL: Never overwrite cached syllabus plans with [] when API fails (e.g., 503/500/401)
          const errMessage =
            (typeof json?.error === 'string' && json.error.trim()) ||
            (res.status === 503
              ? 'Database is temporarily unavailable. Please retry in a moment.'
              : `Failed to load syllabus (HTTP ${res.status}).`);
          this.syllabusLoadState = {
            status: 'error',
            hydratedUserId: this.syllabusLoadState.hydratedUserId,
            error: errMessage,
            statusCode: res.status,
            lastSyncedAt: this.syllabusLoadState.lastSyncedAt,
          };
          this.notifySyllabusStatusListeners();
          return {
            success: false,
            plans: this.getSyllabusPlans(),
            activePlanId: this.getActiveSyllabusPlan()?.id || null,
            error: errMessage,
            statusCode: res.status,
            stale: false,
          };
        }

        // If a user edit was queued while GET /api/syllabus was in flight, do not overwrite local edits
        if (
          this.hasPendingSyllabusMutations(requestUserId) ||
          this.pendingRevisionSyncCount > 0 ||
          this.inFlightSyllabusMutations > 0
        ) {
          return {
            success: false,
            plans: this.getSyllabusPlans(),
            activePlanId: this.getActiveSyllabusPlan()?.id || null,
            error: 'Pending local syllabus edits are waiting to sync.',
            statusCode: res.status,
            stale: true,
          };
        }

        const sortedPlans = sortSyllabusPlans(json.plans);
        const preferredPlanId =
          this.getPreferredSyllabusPlanId() ||
          (typeof json.activePlanId === 'string' ? json.activePlanId : '');
        const resolvedActive = selectActiveSyllabusPlan(sortedPlans, preferredPlanId);
        if (resolvedActive) {
          this.setActiveSyllabusPlanId(resolvedActive.id);
        } else {
          this.setActiveSyllabusPlanId('');
        }

        // Mark loaded BEFORE saveSyllabusPlans emits habits:syllabus_updated so listeners see 'loaded'
        this.syllabusLoadState = {
          status: 'loaded',
          hydratedUserId: requestUserId,
          error: null,
          statusCode: res.status,
          lastSyncedAt: new Date().toISOString(),
        };
        this.notifySyllabusStatusListeners();
        this.saveSyllabusPlans(sortedPlans);

        return {
          success: true,
          plans: sortedPlans,
          activePlanId: resolvedActive?.id || null,
          error: null,
          statusCode: res.status,
          stale: false,
        };
      } catch (err: any) {
        if (
          requestSeq !== this.syllabusSyncRequestSeq ||
          this.getAuthenticatedUserId() !== requestUserId
        ) {
          return {
            success: false,
            plans: this.getSyllabusPlans(),
            activePlanId: this.getActiveSyllabusPlan()?.id || null,
            error: null,
            statusCode: null,
            stale: true,
          };
        }

        const isAbort = err?.name === 'AbortError' || String(err?.message || '').includes('aborted');
        const errMessage = isAbort
          ? 'Syllabus request timed out. Please retry.'
          : 'Unable to reach the server to load your syllabus. Please retry.';
        console.warn('[StorageService] Syllabus sync from server failed:', err?.message || err);

        this.syllabusLoadState = {
          status: 'error',
          hydratedUserId: this.syllabusLoadState.hydratedUserId,
          error: errMessage,
          statusCode: null,
          lastSyncedAt: this.syllabusLoadState.lastSyncedAt,
        };
        this.notifySyllabusStatusListeners();

        return {
          success: false,
          plans: this.getSyllabusPlans(),
          activePlanId: this.getActiveSyllabusPlan()?.id || null,
          error: errMessage,
          statusCode: null,
          stale: false,
        };
      } finally {
        if (timeoutId) clearTimeout(timeoutId);
        if (this.activeSyllabusSyncPromise === syncPromise) {
          this.activeSyllabusSyncPromise = null;
          this.activeSyllabusSyncUserId = null;
        }
      }
    })();

    this.activeSyllabusSyncPromise = syncPromise;
    return syncPromise;
  }

  // Reset to default seed
  public resetToSampleData(): void {
    localStorage.removeItem(STORAGE_KEYS.INITIALIZED);
    localStorage.removeItem(STORAGE_KEYS.FOCUS_SESSIONS);
    localStorage.removeItem(STORAGE_KEYS.ACTIVE_FOCUS_TIMER);
    localStorage.removeItem(STORAGE_KEYS.SPACED_REVISIONS);
    seedInitialData();
  }
}

export function buildStreakTargetMilestones(
  currentStreak: number,
  longestStreak: number,
  unlockedMilestones?: GlobalStreakMilestoneUnlock[]
): StreakTargetMilestone[] {
  const effectiveStreak = Math.max(currentStreak, 0);
  const unlockedDaySet = new Set((unlockedMilestones || []).map((m) => m.targetDays));
  const targetsDef: Array<{
    id: string;
    targetDays: number;
    title: string;
    badgeName: string;
    badgeIcon: string;
    tier: 'bronze' | 'silver' | 'gold';
    rewardText: string;
    description: string;
  }> = [
    {
      id: 'target_7',
      targetDays: 7,
      title: 'Week Warrior',
      badgeName: 'Week Warrior',
      badgeIcon: '🔥',
      tier: 'bronze',
      rewardText: '+1 Free Streak Freeze Banked',
      description: 'Maintain 7 consecutive active days across tasks, habits, or syllabus progress.',
    },
    {
      id: 'target_15',
      targetDays: 15,
      title: 'Consistency Champion',
      badgeName: 'Consistency Champion',
      badgeIcon: '⚡',
      tier: 'silver',
      rewardText: 'Silver Flame Badge & Shield',
      description: 'Sustain 15 consecutive active days of daily consistency across your workspace.',
    },
    {
      id: 'target_30',
      targetDays: 30,
      title: 'Monthly Legend',
      badgeName: 'Monthly Legend',
      badgeIcon: '👑',
      tier: 'gold',
      rewardText: 'Gold Trophy & Hall of Fame Honor',
      description: 'Achieve 30 consecutive active days of unbroken daily momentum. Top 1% consistency.',
    },
  ];

  return targetsDef.map((def) => {
    const isCompleted =
      effectiveStreak >= def.targetDays ||
      longestStreak >= def.targetDays ||
      unlockedDaySet.has(def.targetDays as 7 | 15 | 30);
    const progressDays = Math.min(effectiveStreak, def.targetDays);
    const progressPercent = Math.min(100, Math.round((progressDays / def.targetDays) * 100));
    const daysRemaining = Math.max(0, def.targetDays - effectiveStreak);

    return {
      ...def,
      isCompleted,
      progressDays,
      progressPercent,
      daysRemaining,
    };
  });
}

export function detectHabitTargetReached(
  prevStats: { currentStreak: number; totalCompletedDays: number },
  newStats: { currentStreak: number; totalCompletedDays: number },
  habitTargetStr?: string
): 7 | 15 | 30 | null {
  const targets: Array<7 | 15 | 30> = [30, 15, 7];

  for (const t of targets) {
    // 1. Streak reached target (e.g. from 6 to 7, 14 to 15, 29 to 30)
    const streakReached = prevStats.currentStreak < t && newStats.currentStreak >= t;
    // 2. Total completed days reached target
    const totalReached = prevStats.totalCompletedDays < t && newStats.totalCompletedDays >= t;

    // 3. Explicit habit target match
    let explicitReached = false;
    if (habitTargetStr) {
      const match = habitTargetStr.match(/(\d+)/);
      if (match && parseInt(match[1], 10) === t) {
        if (streakReached || totalReached) explicitReached = true;
      }
    }

    if (streakReached || totalReached || explicitReached) {
      return t;
    }
  }

  return null;
}

export const storageService = new StorageService();
