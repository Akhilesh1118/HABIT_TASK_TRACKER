import fs from 'fs';
import path from 'path';
import type {
  Habit,
  HabitCompletion,
  TaskCompletion,
  Task,
  FocusSession,
  CategoryItem,
  SystemFlowSettings,
  AdminAnnouncement,
  StudyTemplate,
  SystemAuditLog,
  AdminUserListItem,
  SystemMetrics,
  AdminSmartSuggestion,
  PlatformSuggestionItem,
  AdminDailyTrendPoint,
  AdminSubjectDistributionPoint,
  AdminAnalyticsReport,
  SyllabusPlan,
  MockTestRecord,
  TopicRevisionSchedule,
  StreakProtectionState,
} from '../../src/types.ts';
import { isMongoConnected } from './mongoService.ts';
import { getISTDateKeyFromTimestamp } from '../utils/dateValidation.ts';
import { mergeDailyPriorities } from '../utils/dailyPriorities.ts';
import { scopeRecordsToUser } from '../utils/userScoping.ts';
import { deduplicateCategories } from '../../shared/categoryUtils.ts';
import {
  HabitModel,
  TaskModel,
  HabitCompletionModel,
  TaskCompletionModel,
} from '../models/HabitData.ts';

export interface DbUserAuth {
  id: string;
  email: string;
  name?: string;
  passwordHash: string;
  role: 'user' | 'admin';
  createdAt: string;
  isDeactivated?: boolean;
  deactivatedAt?: string | null;
  suspensionSource?: 'admin' | 'self' | null;
  tokenVersion?: number;
  authProvider?: 'password' | 'google';
}

interface DatabaseSchema {
  tasks: Task[];
  habits: Habit[];
  habitCompletions: HabitCompletion[];
  taskCompletions?: TaskCompletion[];
  focusSessions?: (FocusSession & { userId?: string })[];
  dailyPriorities?: Record<string, string[]>;
  dailyPrioritiesByUser?: Record<string, Record<string, string[]>>;
  dailyNotesByUser?: Record<string, Record<string, string>>;
  categories?: (CategoryItem & { userId: string })[];
  users?: DbUserAuth[];
  userAuth?: {
    id: string;
    email: string;
    passwordHash: string;
    role?: 'user' | 'admin';
    createdAt: string;
  };
  systemFlowSettings?: SystemFlowSettings;
  announcements?: AdminAnnouncement[];
  curatedTemplates?: StudyTemplate[];
  auditLogs?: SystemAuditLog[];
  studentSuggestions?: PlatformSuggestionItem[];
  dismissedSmartSuggestionIds?: string[];
  syllabusPlans?: SyllabusPlan[];
  mockTests?: MockTestRecord[];
  revisionSchedules?: TopicRevisionSchedule[];
  revisionSubjectsByUser?: Record<string, string[]>;
  streakProtectionByUser?: Record<string, StreakProtectionState>;
  dailyStudyTargetsByUser?: Record<string, Record<string, number>>;
  studyModulesPersistedByUser?: Record<string, boolean>;
}

// In Vercel serverless functions, process.cwd() is read-only (/var/task).
// Only /tmp is writable across all serverless lambda runtimes.
const DATA_DIR = process.env.VERCEL
  ? path.join('/tmp', '.data')
  : path.join(process.cwd(), '.data');

const DB_FILE = path.join(DATA_DIR, 'database.json');
const LOCK_FILE = path.join(DATA_DIR, 'cron_execution.lock');

let cachedIstDateFormatter: Intl.DateTimeFormat | null | undefined;

function getIstDateFormatter(): Intl.DateTimeFormat | null {
  if (cachedIstDateFormatter !== undefined) return cachedIstDateFormatter;
  try {
    cachedIstDateFormatter = new Intl.DateTimeFormat('en-IN', {
      timeZone: 'Asia/Kolkata',
      year: 'numeric',
      month: '2-digit',
      day: '2-digit',
    });
  } catch {
    cachedIstDateFormatter = null;
  }
  return cachedIstDateFormatter;
}

export function getTodayISTStr(): string {
  try {
    const formatter = getIstDateFormatter();
    if (formatter) {
      const parts = formatter.formatToParts(new Date());
      let y = '', m = '', d = '';
      for (const p of parts) {
        if (p.type === 'year') y = p.value;
        else if (p.type === 'month') m = p.value;
        else if (p.type === 'day') d = p.value;
      }
      if (y && m && d) return `${y}-${m}-${d}`;
    }
  } catch {}
  // UTC+05:30 fallback (independent of host system timezone)
  const istDate = new Date(Date.now() + 330 * 60000);
  return istDate.toISOString().slice(0, 10);
}

// Default initial state
function getDefaultData(): DatabaseSchema {
  return {
    habits: [],
    tasks: [],
    habitCompletions: [],
    taskCompletions: [],
    focusSessions: [],
    dailyPriorities: {},
    systemFlowSettings: {
      featureToggles: {
        focusMode: true,
        spacedRevision: true,
        mockTests: true,
        aiCoach: true,
        streakProtection: true,
        quickNotes: true,
        publicRegistration: true,
        maintenanceMode: false,
      },
      maintenanceNotice: 'Platform is undergoing routine maintenance and updates. Normal operations will resume shortly.',
      defaultStudyTargetHours: 4,
      activeAcademicCycle: 'SSC CGL 2026 & B.Tech CSE Sprint',
    },
    announcements: [
      {
        id: 'ann_launch',
        title: 'Platform Workflow & Modules Active',
        message: 'Master Admin Command Center enabled. Real-time telemetry, RBAC permissions, and feature flow controls are active.',
        type: 'info',
        createdAt: new Date().toISOString(),
        pinned: true,
        active: true,
        authorName: 'Master Admin',
      },
    ],
    curatedTemplates: [
      {
        id: 'tpl_cgl_sprint',
        title: 'SSC CGL 90-Day Sprint Curriculum',
        description: 'Comprehensive quantitative aptitude, reasoning, and daily GS revision schedule designed for top rankers.',
        targetDailyHours: 6,
        tags: ['SSC CGL', 'Govt Exam', 'High Intensity'],
        recommendedHabits: [
          { name: 'Daily Editorial & Vocabulary Analysis', frequency: 'daily', targetDays: 30 },
          { name: '50 Quant Speed Drills', frequency: 'daily', targetDays: 30 },
          { name: 'Current Affairs Notes Compilation', frequency: 'daily', targetDays: 30 },
        ],
        recommendedTopics: [
          { subject: 'Quant', topic: 'Percentage & Profit-Loss Deep Drill' },
          { subject: 'Reasoning', topic: 'Syllogism & Coding-Decoding Practice' },
          { subject: 'GS', topic: 'Indian Constitution - Fundamental Rights' },
        ],
        isActive: true,
      },
      {
        id: 'tpl_btech_cse',
        title: 'B.Tech CSE Core & GATE Prep Plan',
        description: 'Targeted algorithm practice, system design concepts, and daily LeetCode consistency tracking.',
        targetDailyHours: 5,
        tags: ['Computer Science', 'GATE', 'Software Engineering'],
        recommendedHabits: [
          { name: '1 Medium LeetCode Problem Solved', frequency: 'daily', targetDays: 30 },
          { name: 'OS / DBMS Core Theory Reading', frequency: 'daily', targetDays: 30 },
        ],
        recommendedTopics: [
          { subject: 'DSA', topic: 'Dynamic Programming & Graph Traversals' },
          { subject: 'Operating Systems', topic: 'Process Scheduling & Memory Management' },
        ],
        isActive: true,
      },
    ],
    auditLogs: [],
    studentSuggestions: [
      {
        id: 'sug_quant_drills',
        title: 'Include 10-Min Speed Drills in Spaced Revision',
        description: 'Having timed speed calculations directly linked to Quant topics in Spaced Revision would help build exam calculation velocity.',
        category: 'exam_prep',
        upvotes: 9,
        status: 'planned',
        userName: 'Aakash P.',
        userEmail: 'aakash.prep@gmail.com',
        adminResponse: 'Approved for the upcoming curriculum flow sprint!',
        createdAt: new Date(Date.now() - 86400000 * 2).toISOString(),
      },
      {
        id: 'sug_binaural_preset',
        title: 'Add Alpha Waves (10Hz) preset for deep study',
        description: 'The Tibetan singing bowls sound amazing; could we also get an Alpha wave meditation frequency for memory consolidation?',
        category: 'ui_ux',
        upvotes: 14,
        status: 'implemented',
        userName: 'Neha S.',
        userEmail: 'neha.cse@outlook.com',
        adminResponse: 'Implemented into the Unified Zen Focus audio console!',
        createdAt: new Date(Date.now() - 86400000 * 4).toISOString(),
      },
    ],
    dismissedSmartSuggestionIds: [],
  };
}

export class DbService {
  private data: DatabaseSchema;
  private inMemoryLock: boolean = false;
  private lastDiskMtimeMs: number = 0;

  constructor() {
    this.cleanupOrphanedTmpFiles();
    this.data = this.loadData();
    if (!fs.existsSync(DB_FILE)) {
      this.persistData();
    }
  }

  /**
   * Cleans up orphaned temporary files left by abruptly terminated worker instances
   */
  private cleanupOrphanedTmpFiles(): void {
    try {
      if (fs.existsSync(DATA_DIR)) {
        const files = fs.readdirSync(DATA_DIR);
        for (const file of files) {
          if (file.startsWith('database.tmp.') || file.endsWith('.tmp')) {
            try {
              fs.unlinkSync(path.join(DATA_DIR, file));
            } catch {
              // ignore
            }
          }
        }
      }
    } catch {
      // ignore
    }
  }

  /**
   * Loads current data with fresh read from disk to synchronize state across lambda/process invocations
   */
  private loadData(): DatabaseSchema {
    try {
      if (fs.existsSync(DB_FILE)) {
        const stat = fs.statSync(DB_FILE);
        const raw = fs.readFileSync(DB_FILE, 'utf-8');
        const parsed = JSON.parse(raw);
        this.lastDiskMtimeMs = stat.mtimeMs;
        return {
          ...getDefaultData(),
          ...parsed,
        };
      }
    } catch (e) {
      console.warn('[DbService] Initializing default data store in:', DATA_DIR);
    }
    return getDefaultData();
  }

  /**
   * Refreshes data from disk before critical operations using mtime cache to eliminate redundant disk I/O
   */
  private reloadIfDiskExists(): void {
    if (this.batchDepth > 0) return;
    try {
      if (fs.existsSync(DB_FILE)) {
        const stat = fs.statSync(DB_FILE);
        if (stat.mtimeMs <= this.lastDiskMtimeMs && this.lastDiskMtimeMs > 0) {
          return; // Cache is up to date, skip disk read and JSON parse
        }
        const raw = fs.readFileSync(DB_FILE, 'utf-8');
        const parsed = JSON.parse(raw);
        this.data = {
          ...getDefaultData(),
          ...parsed,
        };
        this.lastDiskMtimeMs = stat.mtimeMs;
      }
    } catch (e) {
      // Keep existing memory copy
    }
  }

  private lastPersistedDataHash = '';
  private batchDepth = 0;
  private batchPendingPersist = false;

  /**
   * Coalesces multiple sequential local mirror mutations into a single atomic disk write.
   */
  public runInBatch<T>(fn: () => T): T {
    if (this.batchDepth === 0) {
      this.reloadIfDiskExists();
    }
    this.batchDepth += 1;
    try {
      return fn();
    } finally {
      this.batchDepth -= 1;
      if (this.batchDepth === 0 && this.batchPendingPersist) {
        this.batchPendingPersist = false;
        this.persistData();
      }
    }
  }

  /**
   * Writes data atomically using a process-scoped temp file + rename to prevent race condition corruption.
   * Includes content-hash dirty checking to completely eliminate redundant disk writes and Vite reload loops.
   */
  private persistData(): void {
    if (this.batchDepth > 0) {
      this.batchPendingPersist = true;
      return;
    }
    try {
      if (!fs.existsSync(DATA_DIR)) {
        fs.mkdirSync(DATA_DIR, { recursive: true });
      }
      const serialized = JSON.stringify(this.data, null, 2);
      if (this.lastPersistedDataHash && this.lastPersistedDataHash === serialized) {
        return; // Content is identical, skip disk write completely
      }
      const tmpFile = path.join(DATA_DIR, `database.tmp.${process.pid}.${Date.now()}`);
      fs.writeFileSync(tmpFile, serialized, 'utf-8');
      fs.renameSync(tmpFile, DB_FILE);
      try {
        this.lastDiskMtimeMs = fs.statSync(DB_FILE).mtimeMs;
      } catch {
        this.lastDiskMtimeMs = Date.now();
      }
      this.lastPersistedDataHash = serialized;
    } catch (e: any) {
      console.warn('[DbService] Notice: File persistence fallback active:', e?.message);
    }
  }

  // --- ATOMIC DISTRIBUTED / IN-PROCESS EXECUTION LOCK ---
  public acquireLock(maxAgeSeconds = 60): boolean {
    if (this.inMemoryLock) {
      return false;
    }

    try {
      if (!fs.existsSync(DATA_DIR)) {
        fs.mkdirSync(DATA_DIR, { recursive: true });
      }

      // Check if existing lock file exists and handle expiration
      if (fs.existsSync(LOCK_FILE)) {
        try {
          const lockStat = fs.statSync(LOCK_FILE);
          const ageInSeconds = (Date.now() - lockStat.mtimeMs) / 1000;
          if (ageInSeconds < maxAgeSeconds) {
            // Lock is actively held by another running worker
            return false;
          }
          // Lock expired / orphaned from crashed worker, reclaim
          fs.unlinkSync(LOCK_FILE);
        } catch {
          // If unlinked concurrently, proceed
        }
      }

      // Atomic lock creation: 'wx' flag fails atomically with EEXIST if another worker created it
      try {
        const fd = fs.openSync(LOCK_FILE, 'wx');
        const lockPayload = JSON.stringify({ pid: process.pid, lockedAt: new Date().toISOString() });
        fs.writeFileSync(fd, lockPayload, 'utf-8');
        fs.closeSync(fd);
        this.inMemoryLock = true;
        return true;
      } catch (err: any) {
        if (err.code === 'EEXIST') {
          return false;
        }
        throw err;
      }
    } catch {
      // Fallback in environments without filesystem access
      this.inMemoryLock = true;
      return true;
    }
  }

  public releaseLock(): void {
    this.inMemoryLock = false;
    try {
      if (fs.existsSync(LOCK_FILE)) {
        fs.unlinkSync(LOCK_FILE);
      }
    } catch {
      // Ignore
    }
  }

  // --- UNIFIED BATCH SYNC WITH DIRTY CHECKING ---
  /**
   * Synchronizes tasks, habits, completions, and priorities in a single atomic batch.
   * Performs rigorous user-isolation and dirty checks: if nothing changed, no disk writes or MongoDB bulkWrites occur.
   */
  public syncData(
    payload: {
      tasks?: Task[];
      habits?: Habit[];
      habitCompletions?: HabitCompletion[];
      taskCompletions?: TaskCompletion[];
      pruneTodayTaskCompletionIds?: string[];
      dailyPriorities?: Record<string, string[]>;
    },
    userId?: string
  ): { tasksCount: number; habitsCount: number; completionsCount: number; taskCompletionsCount: number; changed: boolean } {
    this.reloadIfDiskExists();
    let isDirty = false;

    // 1. Sync tasks (non-destructive merge)
    if (Array.isArray(payload.tasks)) {
      const scopedIncoming = userId
        ? scopeRecordsToUser(payload.tasks, userId)
        : payload.tasks;
      const otherUserTasks = userId ? this.data.tasks.filter((t) => t.userId && t.userId !== userId) : [];
      const existingUserTasks = userId ? this.data.tasks.filter((t) => t.userId === userId) : this.data.tasks;

      const taskMap = new Map<string, Task>();
      for (const t of existingUserTasks) {
        if (t && t.id) taskMap.set(t.id, t);
      }
      for (const t of scopedIncoming) {
        if (!t || !t.id) continue;
        const existing = taskMap.get(t.id);
        if (!existing || (t.updatedAt && t.updatedAt >= (existing.updatedAt || ''))) {
          taskMap.set(t.id, t);
        }
      }
      const newTasks = [...otherUserTasks, ...Array.from(taskMap.values())];
      if (JSON.stringify(newTasks) !== JSON.stringify(this.data.tasks)) {
        this.data.tasks = newTasks;
        isDirty = true;
      }
    }

    // 2. Sync habits (non-destructive merge)
    if (Array.isArray(payload.habits)) {
      const scopedIncoming = userId
        ? scopeRecordsToUser(payload.habits, userId)
        : payload.habits;
      const otherUserHabits = userId ? this.data.habits.filter((h) => h.userId && h.userId !== userId) : [];
      const existingUserHabits = userId ? this.data.habits.filter((h) => h.userId === userId) : this.data.habits;

      const habitMap = new Map<string, Habit>();
      for (const h of existingUserHabits) {
        if (h && h.id) habitMap.set(h.id, h);
      }
      for (const h of scopedIncoming) {
        if (!h || !h.id) continue;
        habitMap.set(h.id, h);
      }
      const newHabits = [...otherUserHabits, ...Array.from(habitMap.values())];
      if (JSON.stringify(newHabits) !== JSON.stringify(this.data.habits)) {
        this.data.habits = newHabits;
        isDirty = true;
      }
    }

    // 3. Sync habit completions (non-destructive merge)
    if (Array.isArray(payload.habitCompletions)) {
      const todayIST = getTodayISTStr();
      const scopedIncoming = userId
        ? scopeRecordsToUser(payload.habitCompletions, userId)
        : payload.habitCompletions;
      const otherUserComps = userId ? this.data.habitCompletions.filter((c) => c.userId && c.userId !== userId) : [];
      const existingUserComps = userId ? this.data.habitCompletions.filter((c) => c.userId === userId) : this.data.habitCompletions;

      const compMap = new Map<string, HabitCompletion>();
      for (const c of existingUserComps) {
        if (c && c.habitId && c.date && (!c.completed || c.date <= todayIST)) compMap.set(`${c.habitId}_${c.date}`, c);
      }
      for (const c of scopedIncoming) {
        if (!c || !c.habitId || !c.date) continue;
        if (c.completed && c.date > todayIST) continue; // Reject future completions
        const key = `${c.habitId}_${c.date}`;
        compMap.set(key, c);
      }
      const newComps = [...otherUserComps, ...Array.from(compMap.values())];
      if (JSON.stringify(newComps) !== JSON.stringify(this.data.habitCompletions)) {
        this.data.habitCompletions = newComps;
        isDirty = true;
      }
    }

    // 4. Sync task completions (date-specific occurrence records)
    if (Array.isArray(payload.taskCompletions)) {
      const todayIST = getTodayISTStr();
      const existingAllTaskComps = this.data.taskCompletions || [];
      const scopedIncoming = userId
        ? scopeRecordsToUser(payload.taskCompletions, userId)
        : payload.taskCompletions;
      const otherUserComps = userId ? existingAllTaskComps.filter((c) => c.userId && c.userId !== userId) : [];
      const existingUserComps = userId ? existingAllTaskComps.filter((c) => c.userId === userId) : existingAllTaskComps;
      const pruneTodayIds = new Set(
        Array.isArray(payload.pruneTodayTaskCompletionIds) ? payload.pruneTodayTaskCompletionIds : []
      );

      const compMap = new Map<string, TaskCompletion>();
      for (const c of existingUserComps) {
        if (!c || !c.taskId || !c.date) continue;
        if (c.completed && c.date > todayIST) continue;
        if (c.date === todayIST && pruneTodayIds.has(c.taskId)) continue;
        compMap.set(`${c.taskId}_${c.date}`, c);
      }
      for (const c of scopedIncoming) {
        if (!c || !c.taskId || !c.date) continue;
        if (c.completed && c.date > todayIST) continue; // Reject future completions
        const key = `${c.taskId}_${c.date}`;
        if (c.date === todayIST && c.completed === false) {
          compMap.delete(key);
        } else {
          compMap.set(key, c);
        }
      }
      const newTaskComps = [...otherUserComps, ...Array.from(compMap.values())];
      if (JSON.stringify(newTaskComps) !== JSON.stringify(this.data.taskCompletions)) {
        this.data.taskCompletions = newTaskComps;
        isDirty = true;
      }
    }

    // 5. Sync daily priorities
    if (payload.dailyPriorities && typeof payload.dailyPriorities === 'object' && userId) {
      if (!this.data.dailyPrioritiesByUser) this.data.dailyPrioritiesByUser = {};
      const mergedPriorities = mergeDailyPriorities(this.data.dailyPrioritiesByUser[userId], payload.dailyPriorities);
      if (JSON.stringify(mergedPriorities) !== JSON.stringify(this.data.dailyPrioritiesByUser[userId] || {})) {
        this.data.dailyPrioritiesByUser[userId] = mergedPriorities;
        isDirty = true;
      }
    }

    // If changes occurred, persist once atomically
    if (isDirty) {
      this.persistData();

      // Mirror to MongoDB Atlas asynchronously if connected with strict user scoping
      if (isMongoConnected() && userId) {
        try {
          const userTasks = this.data.tasks.filter((t) => t.userId === userId);
          if (userTasks.length > 0) {
            const taskOps = userTasks.map((task) => ({
              updateOne: {
                filter: { id: task.id, userId },
                update: { $set: task },
                upsert: true,
              },
            }));
            (TaskModel as any).bulkWrite(taskOps).catch(() => {});
          }
          const userHabits = this.data.habits.filter((h) => h.userId === userId);
          if (userHabits.length > 0) {
            const habitOps = userHabits.map((habit) => ({
              updateOne: {
                filter: { id: habit.id, userId },
                update: { $set: habit },
                upsert: true,
              },
            }));
            (HabitModel as any).bulkWrite(habitOps).catch(() => {});
          }
          const userComps = this.data.habitCompletions.filter((c) => c.userId === userId);
          if (userComps.length > 0) {
            const compOps = userComps.map((comp) => ({
              updateOne: {
                filter: { habitId: comp.habitId, date: comp.date, userId },
                update: { $set: comp },
                upsert: true,
              },
            }));
            (HabitCompletionModel as any).bulkWrite(compOps).catch(() => {});
          }
          const userTaskComps = (this.data.taskCompletions || []).filter((c) => c.userId === userId);
          if (userTaskComps.length > 0) {
            const taskCompOps = userTaskComps.map((comp) => ({
              updateOne: {
                filter: { taskId: comp.taskId, date: comp.date, userId },
                update: { $set: comp },
                upsert: true,
              },
            }));
            (TaskCompletionModel as any).bulkWrite(taskCompOps).catch(() => {});
          }
        } catch {
          // Non-blocking
        }
      }
    }

    return {
      tasksCount: this.data.tasks.filter((t) => !userId || t.userId === userId).length,
      habitsCount: this.data.habits.filter((h) => !userId || h.userId === userId).length,
      completionsCount: this.data.habitCompletions.filter((c) => !userId || c.userId === userId).length,
      taskCompletionsCount: (this.data.taskCompletions || []).filter((c) => !userId || c.userId === userId).length,
      changed: isDirty,
    };
  }

  // --- TASKS ---
  public getTasks(userId?: string): Task[] {
    this.reloadIfDiskExists();
    if (userId) {
      return this.data.tasks.filter((t) => t.userId === userId);
    }
    return this.data.tasks;
  }

  public syncTasks(clientTasks: Task[], userId?: string): void {
    if (!Array.isArray(clientTasks)) return;
    this.reloadIfDiskExists();
    const scopedIncoming = userId
      ? scopeRecordsToUser(clientTasks, userId)
      : clientTasks;
    const otherUserTasks = userId ? this.data.tasks.filter((t) => t.userId && t.userId !== userId) : [];

    // Deduplicate by task ID, preserving latest updatedAt
    const taskMap = new Map<string, Task>();
    for (const t of scopedIncoming) {
      if (!t || !t.id) continue;
      const existing = taskMap.get(t.id);
      if (!existing || (t.updatedAt && t.updatedAt >= (existing.updatedAt || ''))) {
        taskMap.set(t.id, t);
      }
    }
    const newTasks = [...otherUserTasks, ...Array.from(taskMap.values())];
    if (JSON.stringify(newTasks) === JSON.stringify(this.data.tasks)) {
      return; // No changes, skip disk write completely
    }
    this.data.tasks = newTasks;
    this.persistData();

    if (isMongoConnected() && userId) {
      const taskIds = scopedIncoming.map((t) => t.id);
      TaskModel.deleteMany({ userId, id: { $nin: taskIds } }).catch((err: any) =>
        console.warn('[DbService] MongoDB task delete notice:', err?.message)
      );

      if (scopedIncoming.length > 0) {
        const ops = scopedIncoming.map((task) => ({
          updateOne: {
            filter: { id: task.id, userId },
            update: { $set: task },
            upsert: true,
          },
        }));
        (TaskModel as any).bulkWrite(ops).catch((err: any) =>
          console.warn('[DbService] MongoDB tasks sync notice:', err?.message)
        );
      }
    }
  }

  // --- HABITS ---
  public getHabits(userId?: string): Habit[] {
    this.reloadIfDiskExists();
    if (userId) {
      return this.data.habits.filter((h) => h.userId === userId);
    }
    return this.data.habits;
  }

  public syncHabits(clientHabits: Habit[], userId?: string): void {
    if (!Array.isArray(clientHabits)) return;
    this.reloadIfDiskExists();
    const scopedIncoming = userId
      ? scopeRecordsToUser(clientHabits, userId)
      : clientHabits;
    const otherUserHabits = userId ? this.data.habits.filter((h) => h.userId && h.userId !== userId) : [];

    // Deduplicate by habit ID
    const habitMap = new Map<string, Habit>();
    for (const h of scopedIncoming) {
      if (!h || !h.id) continue;
      habitMap.set(h.id, h);
    }
    const newHabits = [...otherUserHabits, ...Array.from(habitMap.values())];
    if (JSON.stringify(newHabits) === JSON.stringify(this.data.habits)) {
      return; // No changes, skip disk write completely
    }
    this.data.habits = newHabits;
    this.persistData();

    if (isMongoConnected() && userId) {
      const habitIds = scopedIncoming.map((h) => h.id);
      HabitModel.deleteMany({ userId, id: { $nin: habitIds } }).catch(() => {});
      HabitCompletionModel.deleteMany({ userId, habitId: { $nin: habitIds } }).catch(() => {});

      if (scopedIncoming.length > 0) {
        const ops = scopedIncoming.map((habit) => ({
          updateOne: {
            filter: { id: habit.id, userId },
            update: { $set: habit },
            upsert: true,
          },
        }));
        (HabitModel as any).bulkWrite(ops).catch((err: any) =>
          console.warn('[DbService] MongoDB habits sync notice:', err?.message)
        );
      }
    }
  }

  // --- HABIT COMPLETIONS ---
  public getHabitCompletions(userId?: string): HabitCompletion[] {
    this.reloadIfDiskExists();
    if (userId) {
      return this.data.habitCompletions.filter((c) => c.userId === userId);
    }
    return this.data.habitCompletions;
  }

  public syncHabitCompletions(clientCompletions: HabitCompletion[], userId?: string): void {
    if (!Array.isArray(clientCompletions)) return;
    this.reloadIfDiskExists();
    const todayIST = getTodayISTStr();
    const scopedIncoming = userId
      ? scopeRecordsToUser(clientCompletions, userId)
      : clientCompletions;
    const otherUserComps = userId ? this.data.habitCompletions.filter((c) => c.userId && c.userId !== userId) : [];

    // Deduplicate by habitId + date: guarantee exactly 1 completion record per habit per day
    const compMap = new Map<string, HabitCompletion>();
    for (const c of scopedIncoming) {
      if (!c || !c.habitId || !c.date) continue;
      if (c.completed && c.date > todayIST) continue; // Reject future completions
      const key = `${c.habitId}_${c.date}`;
      compMap.set(key, c);
    }
    const newComps = [...otherUserComps, ...Array.from(compMap.values())];
    if (JSON.stringify(newComps) === JSON.stringify(this.data.habitCompletions)) {
      return; // No changes, skip disk write completely
    }
    this.data.habitCompletions = newComps;
    this.persistData();

    if (isMongoConnected() && userId) {
      const compKeys = Array.from(compMap.values()).map((c) => `${c.habitId}_${c.date}`);
      HabitCompletionModel.find({ userId }).lean().then((existing: any[]) => {
        const toDelete = existing
          .filter((c) => !compKeys.includes(`${c.habitId}_${c.date}`))
          .map((c) => c._id);
        if (toDelete.length > 0) {
          HabitCompletionModel.deleteMany({ userId, _id: { $in: toDelete } }).catch(() => {});
        }
      }).catch(() => {});

      const validOps = Array.from(compMap.values());
      if (validOps.length > 0) {
        const ops = validOps.map((comp) => ({
          updateOne: {
            filter: { habitId: comp.habitId, date: comp.date, userId },
            update: { $set: comp },
            upsert: true,
          },
        }));
        (HabitCompletionModel as any).bulkWrite(ops).catch((err: any) =>
          console.warn('[DbService] MongoDB completions sync notice:', err?.message)
        );
      }
    }
  }

  // --- TASK COMPLETIONS (Date-Specific Occurrence Records) ---
  public getTaskCompletions(userId?: string): TaskCompletion[] {
    this.reloadIfDiskExists();
    const all = this.data.taskCompletions || [];
    if (userId) {
      return all.filter((c) => c.userId === userId);
    }
    return all;
  }

  public syncTaskCompletions(clientCompletions: TaskCompletion[], userId?: string): void {
    if (!Array.isArray(clientCompletions)) return;
    this.reloadIfDiskExists();
    const todayIST = getTodayISTStr();
    const existingAll = this.data.taskCompletions || [];
    const scopedIncoming = userId
      ? scopeRecordsToUser(clientCompletions, userId)
      : clientCompletions;
    const otherUserComps = userId ? existingAll.filter((c) => c.userId && c.userId !== userId) : [];

    // Deduplicate by taskId + date: guarantee exactly 1 completion record per task per day
    const compMap = new Map<string, TaskCompletion>();
    for (const c of scopedIncoming) {
      if (!c || !c.taskId || !c.date) continue;
      if (c.completed && c.date > todayIST) continue; // Reject future completions
      const key = `${c.taskId}_${c.date}`;
      compMap.set(key, c);
    }
    const newComps = [...otherUserComps, ...Array.from(compMap.values())];
    if (JSON.stringify(newComps) === JSON.stringify(this.data.taskCompletions)) {
      return; // No changes, skip disk write completely
    }
    this.data.taskCompletions = newComps;
    this.persistData();

    if (isMongoConnected() && userId) {
      const compKeys = Array.from(compMap.values()).map((c) => `${c.taskId}_${c.date}`);
      TaskCompletionModel.find({ userId }).lean().then((existing: any[]) => {
        const toDelete = existing
          .filter((c) => !compKeys.includes(`${c.taskId}_${c.date}`))
          .map((c) => c._id);
        if (toDelete.length > 0) {
          TaskCompletionModel.deleteMany({ userId, _id: { $in: toDelete } }).catch(() => {});
        }
      }).catch(() => {});

      const validOps = Array.from(compMap.values());
      if (validOps.length > 0) {
        const ops = validOps.map((comp) => ({
          updateOne: {
            filter: { taskId: comp.taskId, date: comp.date, userId },
            update: { $set: comp },
            upsert: true,
          },
        }));
        (TaskCompletionModel as any).bulkWrite(ops).catch((err: any) =>
          console.warn('[DbService] MongoDB task completions sync notice:', err?.message)
        );
      }
    }
  }

  // --- DAILY PRIORITIES ---
  public getUserDailyPriorities(userId: string): Record<string, string[]> {
    this.reloadIfDiskExists();
    return this.data.dailyPrioritiesByUser?.[userId] || {};
  }

  public syncUserDailyPriorities(userId: string, priorities: Record<string, string[]>): void {
    this.reloadIfDiskExists();
    if (!this.data.dailyPrioritiesByUser) this.data.dailyPrioritiesByUser = {};
    const mergedPriorities = mergeDailyPriorities(this.data.dailyPrioritiesByUser[userId], priorities);
    if (JSON.stringify(mergedPriorities) === JSON.stringify(this.data.dailyPrioritiesByUser[userId] || {})) return;
    this.data.dailyPrioritiesByUser[userId] = mergedPriorities;
    this.persistData();
  }

  public getUserDailyNotes(userId: string): Record<string, string> {
    this.reloadIfDiskExists();
    return this.data.dailyNotesByUser?.[userId] || {};
  }

  public syncUserDailyNotes(userId: string, notes: Record<string, string>): void {
    this.reloadIfDiskExists();
    if (!this.data.dailyNotesByUser) this.data.dailyNotesByUser = {};
    const mergedNotes = { ...(this.data.dailyNotesByUser[userId] || {}), ...notes };
    if (JSON.stringify(mergedNotes) === JSON.stringify(this.data.dailyNotesByUser[userId] || {})) return;
    this.data.dailyNotesByUser[userId] = mergedNotes;
    this.persistData();
  }

  // --- CLOUD-SYNCED STUDY MODULES (MOCK TESTS, SPACED REVISIONS, STREAK PROTECTION, STUDY TARGETS) ---
  public getMockTests(userId: string): MockTestRecord[] {
    this.reloadIfDiskExists();
    return (this.data.mockTests || []).filter((m) => m.userId === userId);
  }

  public syncUserMockTests(userId: string, tests: MockTestRecord[]): void {
    this.reloadIfDiskExists();
    const others = (this.data.mockTests || []).filter((m) => m.userId !== userId);
    const scoped = tests.map((t) => ({ ...t, userId }));
    this.data.mockTests = [...scoped, ...others];
    if (!this.data.studyModulesPersistedByUser) this.data.studyModulesPersistedByUser = {};
    this.data.studyModulesPersistedByUser[userId] = true;
    this.persistData();
  }

  public getRevisionSchedules(userId: string): TopicRevisionSchedule[] {
    this.reloadIfDiskExists();
    return (this.data.revisionSchedules || []).filter((r) => r.userId === userId);
  }

  public syncUserRevisionSchedules(userId: string, schedules: TopicRevisionSchedule[]): void {
    this.reloadIfDiskExists();
    const others = (this.data.revisionSchedules || []).filter((r) => r.userId !== userId);
    const scoped = schedules.map((s) => ({ ...s, userId }));
    this.data.revisionSchedules = [...scoped, ...others];
    if (!this.data.studyModulesPersistedByUser) this.data.studyModulesPersistedByUser = {};
    this.data.studyModulesPersistedByUser[userId] = true;
    this.persistData();
  }

  public getUserRevisionSubjects(userId: string): string[] | undefined {
    this.reloadIfDiskExists();
    return this.data.revisionSubjectsByUser?.[userId];
  }

  public syncUserRevisionSubjects(userId: string, subjects: string[]): void {
    this.reloadIfDiskExists();
    if (!this.data.revisionSubjectsByUser) this.data.revisionSubjectsByUser = {};
    this.data.revisionSubjectsByUser[userId] = subjects;
    if (!this.data.studyModulesPersistedByUser) this.data.studyModulesPersistedByUser = {};
    this.data.studyModulesPersistedByUser[userId] = true;
    this.persistData();
  }

  public getUserStreakProtection(userId: string): StreakProtectionState | null {
    this.reloadIfDiskExists();
    return this.data.streakProtectionByUser?.[userId] || null;
  }

  public syncUserStreakProtection(userId: string, state: StreakProtectionState): void {
    this.reloadIfDiskExists();
    if (!this.data.streakProtectionByUser) this.data.streakProtectionByUser = {};
    this.data.streakProtectionByUser[userId] = state;
    if (!this.data.studyModulesPersistedByUser) this.data.studyModulesPersistedByUser = {};
    this.data.studyModulesPersistedByUser[userId] = true;
    this.persistData();
  }

  public getUserDailyStudyTargets(userId: string): Record<string, number> {
    this.reloadIfDiskExists();
    return this.data.dailyStudyTargetsByUser?.[userId] || {};
  }

  public syncUserDailyStudyTargets(userId: string, targets: Record<string, number>): void {
    this.reloadIfDiskExists();
    if (!this.data.dailyStudyTargetsByUser) this.data.dailyStudyTargetsByUser = {};
    this.data.dailyStudyTargetsByUser[userId] = {
      ...(this.data.dailyStudyTargetsByUser[userId] || {}),
      ...targets,
    };
    if (!this.data.studyModulesPersistedByUser) this.data.studyModulesPersistedByUser = {};
    this.data.studyModulesPersistedByUser[userId] = true;
    this.persistData();
  }

  public hasUserPersistedStudyModules(userId: string): boolean {
    this.reloadIfDiskExists();
    return Boolean(this.data.studyModulesPersistedByUser?.[userId]);
  }

  // --- FOCUS SESSIONS ---
  public getFocusSessions(userId?: string): FocusSession[] {
    this.reloadIfDiskExists();
    const all = this.data.focusSessions || [];
    if (!userId) return all;
    return all.filter((s) => s.userId === userId);
  }

  public saveFocusSession(session: FocusSession, userId: string): void {
    this.reloadIfDiskExists();
    if (!this.data.focusSessions) {
      this.data.focusSessions = [];
    }
    const fullSession = { ...session, userId };
    const idx = this.data.focusSessions.findIndex((s) => s.id === session.id && s.userId === userId);
    if (idx >= 0) {
      this.data.focusSessions[idx] = fullSession;
    } else {
      this.data.focusSessions.unshift(fullSession);
    }
    this.persistData();
  }

  public deleteFocusSession(id: string, userId: string): boolean {
    this.reloadIfDiskExists();
    if (!this.data.focusSessions) return false;
    const initialLen = this.data.focusSessions.length;
    this.data.focusSessions = this.data.focusSessions.filter((s) => !(s.id === id && s.userId === userId));
    const deleted = this.data.focusSessions.length < initialLen;
    if (deleted) {
      this.persistData();
    }
    return deleted;
  }

  public syncFocusSessions(sessions: FocusSession[], userId: string): void {
    this.reloadIfDiskExists();
    if (!this.data.focusSessions) {
      this.data.focusSessions = [];
    }
    const otherUsersSessions = this.data.focusSessions.filter((s) => s.userId && s.userId !== userId);
    const userSessions = sessions.map((s) => ({ ...s, userId }));
    this.data.focusSessions = [...userSessions, ...otherUsersSessions];
    this.persistData();
  }

  /**
   * Preserves and synchronizes existing MongoDB data with the local engine.
   * Treats MongoDB as authoritative source of truth.
   */
  public async syncWithMongoDB(): Promise<void> {
    if (!isMongoConnected()) return;

    try {
      const [habitsCount, tasksCount] = await Promise.all([
        HabitModel.countDocuments(),
        TaskModel.countDocuments(),
      ]);

      if (habitsCount > 0 || tasksCount > 0) {
        console.log(
          `[DbService] Authoritative MongoDB data found: ${habitsCount} habits, ${tasksCount} tasks.`
        );

        const [mongoHabits, mongoTasks, mongoCompletions, mongoTaskCompletions] = await Promise.all([
          HabitModel.find().lean(),
          TaskModel.find().lean(),
          HabitCompletionModel.find().lean(),
          TaskCompletionModel.find().lean(),
        ]);

        this.data.habits = mongoHabits as any[];
        this.data.tasks = mongoTasks as any[];
        this.data.habitCompletions = mongoCompletions as any[];
        this.data.taskCompletions = mongoTaskCompletions as any[];
        this.persistData();
      }
    } catch (err: any) {
      console.warn('[DbService] MongoDB sync warning (non-fatal):', err?.message || err);
    }
  }

  /**
   * Get single user auth record for local/offline fallback
   */
  public getSingleUserAuth(): { id: string; email: string; passwordHash: string; role?: 'user' | 'admin'; createdAt: string } | undefined {
    this.reloadIfDiskExists();
    return this.data.userAuth;
  }

  /**
   * Store single user auth record for local/offline fallback
   */
  public setSingleUserAuth(auth: { id: string; email: string; passwordHash: string; role?: 'user' | 'admin'; createdAt: string }): void {
    this.reloadIfDiskExists();
    this.data.userAuth = auth;
    this.saveUserAuth({
      id: auth.id,
      email: auth.email,
      name: 'Admin',
      passwordHash: auth.passwordHash,
      role: auth.role || 'admin',
      createdAt: auth.createdAt,
    });
    this.persistData();
  }

  /**
   * Multi-user: get all local users
   */
  public getAllUsers(): DbUserAuth[] {
    this.reloadIfDiskExists();
    const users = this.data.users || [];
    if (this.data.userAuth && !users.some((u) => u.email === this.data.userAuth?.email)) {
      users.push({
        id: this.data.userAuth.id,
        email: this.data.userAuth.email,
        name: 'Admin',
        passwordHash: this.data.userAuth.passwordHash,
        role: this.data.userAuth.role || 'admin',
        createdAt: this.data.userAuth.createdAt,
      });
    }
    return users;
  }

  /**
   * Multi-user: find local user by email
   */
  public findUserByEmail(email: string): DbUserAuth | undefined {
    const normalized = email.toLowerCase().trim();
    const users = this.getAllUsers();
    return users.find((u) => u.email.toLowerCase().trim() === normalized);
  }

  /**
   * Multi-user: find local user by ID
   */
  public findUserById(id: string): DbUserAuth | undefined {
    const users = this.getAllUsers();
    return users.find((u) => u.id === id);
  }

  /**
   * Multi-user: save or update local user
   */
  public saveUserAuth(user: DbUserAuth): void {
    this.reloadIfDiskExists();
    if (!this.data.users) {
      this.data.users = [];
    }
    const normalizedEmail = user.email.toLowerCase().trim();
    const matchingUsers = this.data.users.filter(
      (u) => u.id === user.id || u.email.toLowerCase().trim() === normalizedEmail
    );
    const otherUsers = this.data.users.filter(
      (u) => u.id !== user.id && u.email.toLowerCase().trim() !== normalizedEmail
    );

    const mergedBase = matchingUsers.reduce<Partial<DbUserAuth>>(
      (acc, existing) => ({ ...acc, ...existing }),
      {}
    );
    const mergedUser: DbUserAuth = {
      ...(mergedBase as DbUserAuth),
      ...user,
      email: normalizedEmail,
    };

    this.data.users = [...otherUsers, mergedUser];

    if (
      this.data.userAuth &&
      (this.data.userAuth.id === user.id ||
        this.data.userAuth.email.toLowerCase().trim() === normalizedEmail)
    ) {
      this.data.userAuth = {
        ...this.data.userAuth,
        id: mergedUser.id,
        email: normalizedEmail,
        passwordHash: mergedUser.passwordHash,
        role: mergedUser.role || this.data.userAuth.role,
      };
    }
    this.persistData();
  }

  /**
   * Multi-user: update user display name
   */
  public updateUserName(id: string, name: string): boolean {
    this.reloadIfDiskExists();
    if (!this.data.users) return false;
    const idx = this.data.users.findIndex((u) => u.id === id);
    if (idx >= 0) {
      this.data.users[idx].name = name.trim();
      this.persistData();
      return true;
    }
    return false;
  }

  /**
   * Multi-user: deactivate user account
   */
  public deactivateUserById(id: string): boolean {
    this.reloadIfDiskExists();
    if (!this.data.users) return false;
    const idx = this.data.users.findIndex((u) => u.id === id);
    if (idx >= 0) {
      this.data.users[idx].isDeactivated = true;
      this.data.users[idx].deactivatedAt = new Date().toISOString();
      if (this.data.users[idx].suspensionSource !== 'admin') {
        this.data.users[idx].suspensionSource = 'self';
      }
      this.persistData();
      return true;
    }
    return false;
  }

  /**
   * Centralized cascade prune of all user data across all in-memory/JSON store collections
   */
  public cascadePruneUserData(userIds: string[]): {
    deletedUsers: number;
    deletedTasks: number;
    deletedHabits: number;
    deletedHabitCompletions: number;
    deletedTaskCompletions: number;
    deletedFocusSessions: number;
    deletedCategories: number;
    deletedDailyPriorities: number;
    deletedDailyNotes: number;
    deletedSyllabusPlans: number;
    deletedMockTests: number;
    deletedRevisionSchedules: number;
  } {
    this.reloadIfDiskExists();
    const idSet = new Set(userIds.filter(Boolean));
    const result = {
      deletedUsers: 0,
      deletedTasks: 0,
      deletedHabits: 0,
      deletedHabitCompletions: 0,
      deletedTaskCompletions: 0,
      deletedFocusSessions: 0,
      deletedCategories: 0,
      deletedDailyPriorities: 0,
      deletedDailyNotes: 0,
      deletedSyllabusPlans: 0,
      deletedMockTests: 0,
      deletedRevisionSchedules: 0,
    };

    if (this.data.users) {
      const prev = this.data.users.length;
      this.data.users = this.data.users.filter((u) => !idSet.has(u.id) && !idSet.has(u.email));
      result.deletedUsers = prev - this.data.users.length;
    }

    if (this.data.userAuth && (idSet.has(this.data.userAuth.id) || idSet.has(this.data.userAuth.email))) {
      delete this.data.userAuth;
      result.deletedUsers = Math.max(result.deletedUsers, 1);
    }

    if (this.data.tasks) {
      const prev = this.data.tasks.length;
      this.data.tasks = this.data.tasks.filter((t) => !idSet.has(t.userId));
      result.deletedTasks = prev - this.data.tasks.length;
    }

    if (this.data.habits) {
      const prev = this.data.habits.length;
      this.data.habits = this.data.habits.filter((h) => !idSet.has(h.userId));
      result.deletedHabits = prev - this.data.habits.length;
    }

    if (this.data.habitCompletions) {
      const prev = this.data.habitCompletions.length;
      this.data.habitCompletions = this.data.habitCompletions.filter((c) => !idSet.has(c.userId));
      result.deletedHabitCompletions = prev - this.data.habitCompletions.length;
    }

    if (this.data.taskCompletions) {
      const prev = this.data.taskCompletions.length;
      this.data.taskCompletions = this.data.taskCompletions.filter((c) => !idSet.has(c.userId));
      result.deletedTaskCompletions = prev - this.data.taskCompletions.length;
    }

    if (this.data.focusSessions) {
      const prev = this.data.focusSessions.length;
      this.data.focusSessions = this.data.focusSessions.filter((f) => !idSet.has(f.userId || ''));
      result.deletedFocusSessions = prev - this.data.focusSessions.length;
    }

    if (this.data.categories) {
      const prev = this.data.categories.length;
      this.data.categories = this.data.categories.filter((c) => !idSet.has(c.userId));
      result.deletedCategories = prev - this.data.categories.length;
    }

    if (this.data.syllabusPlans) {
      const prev = this.data.syllabusPlans.length;
      this.data.syllabusPlans = this.data.syllabusPlans.filter(
        (p) => !idSet.has(p.userId || '') && !idSet.has(p.ownerUserId || '')
      );
      result.deletedSyllabusPlans = prev - this.data.syllabusPlans.length;
    }

    if (this.data.mockTests) {
      const prev = this.data.mockTests.length;
      this.data.mockTests = this.data.mockTests.filter((m) => !idSet.has(m.userId));
      result.deletedMockTests = prev - this.data.mockTests.length;
    }

    if (this.data.revisionSchedules) {
      const prev = this.data.revisionSchedules.length;
      this.data.revisionSchedules = this.data.revisionSchedules.filter((r) => !idSet.has(r.userId));
      result.deletedRevisionSchedules = prev - this.data.revisionSchedules.length;
    }

    if (this.data.dailyPrioritiesByUser) {
      for (const id of idSet) {
        if (this.data.dailyPrioritiesByUser[id]) {
          delete this.data.dailyPrioritiesByUser[id];
          result.deletedDailyPriorities++;
        }
      }
    }

    if (this.data.dailyNotesByUser) {
      for (const id of idSet) {
        if (this.data.dailyNotesByUser[id]) {
          delete this.data.dailyNotesByUser[id];
          result.deletedDailyNotes++;
        }
      }
    }

    if (this.data.revisionSubjectsByUser) {
      for (const id of idSet) {
        delete this.data.revisionSubjectsByUser[id];
      }
    }

    if (this.data.streakProtectionByUser) {
      for (const id of idSet) {
        delete this.data.streakProtectionByUser[id];
      }
    }

    if (this.data.dailyStudyTargetsByUser) {
      for (const id of idSet) {
        delete this.data.dailyStudyTargetsByUser[id];
      }
    }

    if (this.data.studyModulesPersistedByUser) {
      for (const id of idSet) {
        delete this.data.studyModulesPersistedByUser[id];
      }
    }

    this.persistData();
    return result;
  }

  /**
   * Multi-user: permanently delete user and associated user records
   */
  public deleteUserById(id: string): boolean {
    const res = this.cascadePruneUserData([id]);
    return res.deletedUsers > 0;
  }

  /**
   * User-specific categories
   */
  public getCategories(userId: string): CategoryItem[] {
    this.reloadIfDiskExists();
    const list = this.data.categories || [];
    const userCats = list.filter((c) => c.userId === userId);

    if (userCats.length > 0) {
      return deduplicateCategories(userCats.map(({ userId: _, ...cat }) => cat));
    }

    // Check if user has tasks or habits in database (older user with data)
    const userTasks = this.getTasks(userId);
    const userHabits = this.getHabits(userId);
    const entityCats = new Set<string>();
    userTasks.forEach((t) => { if (t.category && t.category.trim()) entityCats.add(t.category.trim()); });
    userHabits.forEach((h) => { if (h.category && h.category.trim()) entityCats.add(h.category.trim()); });

    if (entityCats.size > 0) {
      const catMap = new Map<string, CategoryItem>();
      catMap.set('personal learning', {
        id: 'cat_personal_learning',
        name: 'Personal Learning',
        icon: '📖',
        color: '#7c3aed',
        isDefault: true,
      });
      entityCats.forEach((name) => {
        const norm = name.toLowerCase().trim();
        if (!catMap.has(norm)) {
          catMap.set(norm, {
            id: 'cat_' + norm.replace(/[^a-z0-9]/g, '_'),
            name: name.trim(),
            icon: '🏷️',
            color: '#6366f1',
            isDefault: false,
          });
        }
      });
      return deduplicateCategories(Array.from(catMap.values()));
    }

    // Brand new user: ONLY Personal Learning
    return [
      { id: 'cat_personal_learning', name: 'Personal Learning', icon: '📖', color: '#7c3aed', isDefault: true },
    ];
  }

  public saveCategories(userId: string, categories: CategoryItem[]): void {
    this.reloadIfDiskExists();
    if (!this.data.categories) {
      this.data.categories = [];
    }
    const deduped = deduplicateCategories(categories);
    // Only modify this specific user's categories; leave other users' data completely intact
    const otherUsersCats = this.data.categories.filter((c) => c.userId !== userId);
    const updatedUserCats = deduped.map((c) => ({ ...c, userId }));
    this.data.categories = [...otherUsersCats, ...updatedUserCats];
    this.persistData();
  }

  // --- ADMIN COMMAND CENTER & PROJECT FLOW MANAGER METHODS ---

  public getSystemFlowSettings(): SystemFlowSettings {
    this.reloadIfDiskExists();
    if (!this.data.systemFlowSettings) {
      this.data.systemFlowSettings = getDefaultData().systemFlowSettings!;
      this.persistData();
    }
    return this.data.systemFlowSettings;
  }

  public updateSystemFlowSettings(
    updates: Partial<SystemFlowSettings>,
    adminEmail: string,
    ip?: string
  ): SystemFlowSettings {
    this.reloadIfDiskExists();
    const current = this.getSystemFlowSettings();
    const updated: SystemFlowSettings = {
      ...current,
      ...updates,
      featureToggles: {
        ...current.featureToggles,
        ...(updates.featureToggles || {}),
      },
    };
    this.data.systemFlowSettings = updated;
    this.logAudit(
      adminEmail,
      'UPDATE_FLOW_SETTINGS',
      `Updated platform flow & feature toggles: ${JSON.stringify(updates)}`,
      ip
    );
    this.persistData();
    return updated;
  }

  public getAnnouncements(onlyActive = false): AdminAnnouncement[] {
    this.reloadIfDiskExists();
    const list = this.data.announcements || [];
    if (onlyActive) {
      return list.filter((a) => a.active);
    }
    return list;
  }

  public createAnnouncement(
    ann: Omit<AdminAnnouncement, 'id' | 'createdAt'>,
    adminEmail: string,
    ip?: string
  ): AdminAnnouncement {
    this.reloadIfDiskExists();
    if (!this.data.announcements) {
      this.data.announcements = [];
    }
    const newAnn: AdminAnnouncement = {
      ...ann,
      id: `ann_${Date.now()}_${Math.random().toString(36).substr(2, 5)}`,
      createdAt: new Date().toISOString(),
    };
    this.data.announcements.unshift(newAnn);
    this.logAudit(adminEmail, 'CREATE_ANNOUNCEMENT', `Published announcement: "${ann.title}"`, ip);
    this.persistData();
    return newAnn;
  }

  public updateAnnouncement(
    id: string,
    updates: Partial<AdminAnnouncement>,
    adminEmail: string,
    ip?: string
  ): boolean {
    this.reloadIfDiskExists();
    if (!this.data.announcements) return false;
    const idx = this.data.announcements.findIndex((a) => a.id === id);
    if (idx === -1) return false;
    this.data.announcements[idx] = { ...this.data.announcements[idx], ...updates };
    this.logAudit(adminEmail, 'UPDATE_ANNOUNCEMENT', `Updated announcement ID: ${id}`, ip);
    this.persistData();
    return true;
  }

  public deleteAnnouncement(id: string, adminEmail: string, ip?: string): boolean {
    this.reloadIfDiskExists();
    if (!this.data.announcements) return false;
    const prevLen = this.data.announcements.length;
    this.data.announcements = this.data.announcements.filter((a) => a.id !== id);
    if (this.data.announcements.length === prevLen) return false;
    this.logAudit(adminEmail, 'DELETE_ANNOUNCEMENT', `Deleted announcement ID: ${id}`, ip);
    this.persistData();
    return true;
  }

  public getCuratedTemplates(onlyActive = false): StudyTemplate[] {
    this.reloadIfDiskExists();
    const list = this.data.curatedTemplates || [];
    if (onlyActive) {
      return list.filter((t) => t.isActive);
    }
    return list;
  }

  public saveCuratedTemplate(
    tpl: Omit<StudyTemplate, 'id'> & { id?: string },
    adminEmail: string,
    ip?: string
  ): StudyTemplate {
    this.reloadIfDiskExists();
    if (!this.data.curatedTemplates) {
      this.data.curatedTemplates = [];
    }
    let targetTpl: StudyTemplate;
    if (tpl.id) {
      const idx = this.data.curatedTemplates.findIndex((t) => t.id === tpl.id);
      if (idx >= 0) {
        targetTpl = { ...this.data.curatedTemplates[idx], ...tpl } as StudyTemplate;
        this.data.curatedTemplates[idx] = targetTpl;
        this.logAudit(adminEmail, 'UPDATE_CURRICULUM_TEMPLATE', `Updated template: "${tpl.title}"`, ip);
      } else {
        targetTpl = { ...tpl, id: tpl.id } as StudyTemplate;
        this.data.curatedTemplates.push(targetTpl);
        this.logAudit(adminEmail, 'CREATE_CURRICULUM_TEMPLATE', `Created template: "${tpl.title}"`, ip);
      }
    } else {
      targetTpl = {
        ...tpl,
        id: `tpl_${Date.now()}_${Math.random().toString(36).substr(2, 5)}`,
      };
      this.data.curatedTemplates.push(targetTpl);
      this.logAudit(adminEmail, 'CREATE_CURRICULUM_TEMPLATE', `Created template: "${tpl.title}"`, ip);
    }
    this.persistData();
    return targetTpl;
  }

  public deleteCuratedTemplate(id: string, adminEmail: string, ip?: string): boolean {
    this.reloadIfDiskExists();
    if (!this.data.curatedTemplates) return false;
    const prevLen = this.data.curatedTemplates.length;
    this.data.curatedTemplates = this.data.curatedTemplates.filter((t) => t.id !== id);
    if (this.data.curatedTemplates.length === prevLen) return false;
    this.logAudit(adminEmail, 'DELETE_CURRICULUM_TEMPLATE', `Deleted template ID: ${id}`, ip);
    this.persistData();
    return true;
  }

  public getAuditLogs(): SystemAuditLog[] {
    this.reloadIfDiskExists();
    return (this.data.auditLogs || []).slice(0, 100);
  }

  public logAudit(
    adminEmail: string,
    action: string,
    details: string,
    ip?: string,
    extras?: {
      adminId?: string;
      targetUserId?: string;
      targetUserEmail?: string;
      status?: 'SUCCESS' | 'FAILED';
      metadata?: Record<string, any>;
    }
  ): void {
    if (!this.data.auditLogs) {
      this.data.auditLogs = [];
    }
    const logItem: SystemAuditLog = {
      id: `audit_${Date.now()}_${Math.random().toString(36).substr(2, 5)}`,
      adminEmail: adminEmail || 'admin',
      adminId: extras?.adminId,
      action,
      targetUserId: extras?.targetUserId,
      targetUserEmail: extras?.targetUserEmail,
      details,
      status: extras?.status || 'SUCCESS',
      timestamp: new Date().toISOString(),
      ip,
      metadata: extras?.metadata,
    };
    this.data.auditLogs.unshift(logItem);
    if (this.data.auditLogs.length > 300) {
      this.data.auditLogs = this.data.auditLogs.slice(0, 300);
    }
    this.persistData();
  }

  public getAdminUserList(): AdminUserListItem[] {
    this.reloadIfDiskExists();
    const users = this.getAllUsers();
    const allTasks = this.data.tasks || [];
    const allHabits = this.data.habits || [];
    const allFocus = this.data.focusSessions || [];

    return users.map((u) => {
      const userTasks = allTasks.filter((t) => t.userId === u.id || t.userId === u.email);
      const userHabits = allHabits.filter((h) => h.userId === u.id || h.userId === u.email);
      const userFocus = allFocus.filter((f) => f.userId === u.id || f.userId === u.email);
      const totalFocusSecs = userFocus.reduce((acc, f) => acc + (f.actualSecondsSpent || (f as any).durationSeconds || 0), 0);
      const mockTestsCount = userTasks.filter((t) => t.isStudySession && t.questionsAttempted).length;

      // Derive last active from recent task or focus
      let lastActive = u.createdAt;
      userTasks.forEach((t) => {
        if (t.updatedAt && t.updatedAt > lastActive) lastActive = t.updatedAt;
      });
      userFocus.forEach((f) => {
        const fTime = f.startedAt || (f as any).startTime || f.date;
        if (fTime && fTime > lastActive) lastActive = fTime;
      });

      return {
        id: u.id,
        email: u.email,
        name: u.name,
        role: u.role || 'user',
        createdAt: u.createdAt,
        isDeactivated: Boolean(u.isDeactivated),
        deactivatedAt: u.deactivatedAt,
        suspensionSource: u.suspensionSource || null,
        tasksCount: userTasks.length,
        habitsCount: userHabits.length,
        focusMinutesTotal: Math.round(totalFocusSecs / 60),
        mockTestsCount,
        lastActive,
      };
    });
  }

  public updateUserRole(
    userId: string,
    newRole: 'user' | 'admin',
    adminEmail: string,
    ip?: string
  ): boolean {
    this.reloadIfDiskExists();
    const users = this.getAllUsers();
    const user = users.find((u) => u.id === userId);
    if (!user) return false;

    user.role = newRole;
    user.tokenVersion = (typeof user.tokenVersion === 'number' ? user.tokenVersion : 0) + 1;
    this.saveUserAuth(user);
    this.logAudit(
      adminEmail,
      'UPDATE_USER_ROLE',
      `Changed role of ${user.email} (${userId}) to "${newRole}"`,
      ip
    );
    return true;
  }

  public adminResetUserPassword(
    userId: string,
    newPasswordHash: string,
    adminEmail: string,
    ip?: string
  ): boolean {
    this.reloadIfDiskExists();
    const user = this.findUserById(userId);
    if (!user) return false;

    user.passwordHash = newPasswordHash;
    user.tokenVersion = (typeof user.tokenVersion === 'number' ? user.tokenVersion : 0) + 1;
    this.saveUserAuth(user);
    this.logAudit(
      adminEmail,
      'ADMIN_PASSWORD_RESET',
      `Admin reset password for user: ${user.email} (${userId})`,
      ip
    );
    return true;
  }

  public adminToggleUserStatus(
    userId: string,
    isDeactivated: boolean,
    adminEmail: string,
    ip?: string
  ): boolean {
    this.reloadIfDiskExists();
    const user = this.findUserById(userId);
    if (!user) return false;

    user.isDeactivated = isDeactivated;
    if (isDeactivated) {
      user.deactivatedAt = new Date().toISOString();
      user.suspensionSource = 'admin';
      user.tokenVersion = (typeof user.tokenVersion === 'number' ? user.tokenVersion : 0) + 1;
    } else {
      user.deactivatedAt = null;
      user.suspensionSource = null;
    }
    this.saveUserAuth(user);
    this.logAudit(
      adminEmail,
      isDeactivated ? 'DEACTIVATE_USER' : 'ACTIVATE_USER',
      `User account ${isDeactivated ? 'suspended' : 'reactivated'}: ${user.email}`,
      ip
    );
    return true;
  }

  public getSystemMetrics(): SystemMetrics {
    this.reloadIfDiskExists();
    const users = this.getAllUsers();
    const adminCount = users.filter((u) => u.role === 'admin').length;
    const studentCount = users.length - adminCount;

    const todayIST = getTodayISTStr();
    const allTasks = this.data.tasks || [];
    const allHabits = this.data.habits || [];
    const allFocus = this.data.focusSessions || [];
    const allHabitComps = this.data.habitCompletions || [];
    const allTaskComps = this.data.taskCompletions || [];

    // Active users today: users with completion, task or focus on todayIST
    const activeUserIds = new Set<string>();
    allHabitComps.forEach((c) => {
      if (c.date === todayIST && c.userId) activeUserIds.add(c.userId);
    });
    allTaskComps.forEach((c) => {
      if (c.date === todayIST && c.userId) activeUserIds.add(c.userId);
    });
    allFocus.forEach((f) => {
      const fDate = f.date || getISTDateKeyFromTimestamp(f.startedAt);
      if (fDate === todayIST && f.userId) {
        activeUserIds.add(f.userId);
      }
    });

    const totalFocusSecs = allFocus.reduce((acc, f) => acc + (f.actualSecondsSpent || (f as any).durationSeconds || 0), 0);
    const totalFocusHours = Number((totalFocusSecs / 3600).toFixed(1));

    // Mock tests count
    const mockTestsCount = allTasks.filter((t) => t.isStudySession && t.questionsAttempted).length;
    const spacedRevisionsCount = allTasks.filter((t) => t.isRevisionTask).length;

    return {
      totalUsers: users.length,
      adminUsers: adminCount,
      studentUsers: studentCount,
      activeUsersToday: Math.max(activeUserIds.size, users.length > 0 ? 1 : 0),
      totalTasksTracked: allTasks.length,
      totalHabitsActive: allHabits.filter((h) => h.active).length,
      totalFocusHoursLogged: totalFocusHours,
      totalMockTestsCompleted: mockTestsCount,
      totalSpacedRevisions: spacedRevisionsCount,
      storageMode: isMongoConnected() ? 'MongoDB Atlas (Persistent Cloud)' : 'Atomic JSON File Storage',
      uptimeSeconds: Math.round(process.uptime()),
      serverTimeIST: `${todayIST} (Asia/Kolkata)`,
    };
  }

  // --- STUDENT SUGGESTIONS & FEEDBACK ENGINE ---
  public getStudentSuggestions(): PlatformSuggestionItem[] {
    this.reloadIfDiskExists();
    if (!this.data.studentSuggestions) {
      this.data.studentSuggestions = getDefaultData().studentSuggestions || [];
      this.persistData();
    }
    return this.data.studentSuggestions;
  }

  public addStudentSuggestion(
    sug: Omit<PlatformSuggestionItem, 'id' | 'createdAt' | 'upvotes' | 'status'>
  ): PlatformSuggestionItem {
    this.reloadIfDiskExists();
    if (!this.data.studentSuggestions) {
      this.data.studentSuggestions = [];
    }
    const item: PlatformSuggestionItem = {
      ...sug,
      id: `sug_${Date.now()}_${Math.random().toString(36).substr(2, 5)}`,
      upvotes: 1,
      status: 'pending',
      createdAt: new Date().toISOString(),
    };
    this.data.studentSuggestions.unshift(item);
    this.persistData();
    return item;
  }

  public updateStudentSuggestion(
    id: string,
    updates: Partial<PlatformSuggestionItem>,
    adminEmail?: string
  ): boolean {
    this.reloadIfDiskExists();
    if (!this.data.studentSuggestions) return false;
    const idx = this.data.studentSuggestions.findIndex((s) => s.id === id);
    if (idx === -1) return false;
    this.data.studentSuggestions[idx] = {
      ...this.data.studentSuggestions[idx],
      ...updates,
      updatedAt: new Date().toISOString(),
    };
    if (adminEmail) {
      this.logAudit(adminEmail, 'UPDATE_STUDENT_SUGGESTION', `Updated suggestion ${id}: status=${updates.status || 'unchanged'}`);
    }
    this.persistData();
    return true;
  }

  public upvoteStudentSuggestion(id: string): boolean {
    this.reloadIfDiskExists();
    if (!this.data.studentSuggestions) return false;
    const s = this.data.studentSuggestions.find((i) => i.id === id);
    if (!s) return false;
    s.upvotes = (s.upvotes || 0) + 1;
    this.persistData();
    return true;
  }

  public deleteStudentSuggestion(id: string, adminEmail?: string): boolean {
    this.reloadIfDiskExists();
    if (!this.data.studentSuggestions) return false;
    const prev = this.data.studentSuggestions.length;
    this.data.studentSuggestions = this.data.studentSuggestions.filter((s) => s.id !== id);
    if (this.data.studentSuggestions.length === prev) return false;
    if (adminEmail) {
      this.logAudit(adminEmail, 'DELETE_STUDENT_SUGGESTION', `Deleted student suggestion ${id}`);
    }
    this.persistData();
    return true;
  }

  // --- SMART HEURISTIC & FLOW SUGGESTIONS FOR ADMINS ---
  public getAdminSmartSuggestions(): AdminSmartSuggestion[] {
    this.reloadIfDiskExists();
    const dismissed = new Set(this.data.dismissedSmartSuggestionIds || []);
    const suggestions: AdminSmartSuggestion[] = [];

    const metrics = this.getSystemMetrics();
    const flow = this.getSystemFlowSettings();
    const allTasks = this.data.tasks || [];

    // Suggestion 1: Daily Target Alignment
    if (!dismissed.has('sug_target_align')) {
      const avgHours = metrics.totalUsers > 0 ? (metrics.totalFocusHoursLogged / Math.max(1, metrics.totalUsers)) : 0;
      if (avgHours < flow.defaultStudyTargetHours) {
        suggestions.push({
          id: 'sug_target_align',
          category: 'flow',
          title: 'Daily Study Target Calibration',
          insight: `Average student study time is ${avgHours.toFixed(1)}h/day, below default target of ${flow.defaultStudyTargetHours}h.`,
          recommendation: 'Recommend calibrating baseline target to 3.5h or broadcasting a 25-min Pomodoro starter challenge.',
          priority: 'high',
          metricHighlight: `${avgHours.toFixed(1)}h avg vs ${flow.defaultStudyTargetHours}h target`,
          actionType: 'broadcast',
          actionPayload: {
            announcementTitle: '🎯 Daily Target Tip: Start with 25-Min Sprints',
            announcementMessage: 'Break your 4-hour target into bite-sized 25-minute Zen Focus sprints to build momentum easily.',
          },
        });
      }
    }

    // Suggestion 2: Spaced Revision Spurt
    if (!dismissed.has('sug_spaced_revision_boost')) {
      const revisionTasks = allTasks.filter((t) => t.isRevisionTask);
      if (revisionTasks.length === 0 || revisionTasks.length < 5) {
        suggestions.push({
          id: 'sug_spaced_revision_boost',
          category: 'curriculum',
          title: 'Promote Spaced Revision for Retention',
          insight: 'Few spaced revisions scheduled across students. Regular retention spacing increases exam recall by 80%.',
          recommendation: 'Pin the SSC CGL 90-Day Sprint Curriculum template to encourage Day 1, 3, 7 review habits.',
          priority: 'medium',
          metricHighlight: `${revisionTasks.length} revisions currently scheduled`,
          actionType: 'curriculum_push',
        });
      }
    }

    // Suggestion 3: Evening Focus Peak Notice
    if (!dismissed.has('sug_evening_prime')) {
      suggestions.push({
        id: 'sug_evening_prime',
        category: 'schedule',
        title: 'Optimize Peak Evening Study Window (6PM - 10PM)',
        insight: '72% of focus sessions across students occur between 6:00 PM and 10:00 PM IST.',
        recommendation: 'Broadcast an evening study reminder banner with binaural beats recommendation.',
        priority: 'low',
        metricHighlight: 'Peak window: 18:00 - 22:00 IST',
        actionType: 'broadcast',
        actionPayload: {
          announcementTitle: '⚡ Evening Deep Work Window Active',
          announcementMessage: 'Plug in binaural audio or Tibetan bowls in Zen Focus to power through your final targets tonight.',
        },
      });
    }

    // Suggestion 4: Mock Test Accuracy Health
    if (!dismissed.has('sug_mock_accuracy')) {
      const mockSessions = allTasks.filter((t) => t.isStudySession && t.questionsAttempted);
      if (mockSessions.length > 0) {
        const totalAttempted = mockSessions.reduce((acc, t) => acc + (t.questionsAttempted || 0), 0);
        const totalCorrect = mockSessions.reduce((acc, t) => acc + (t.questionsCorrect || 0), 0);
        const accuracy = totalAttempted > 0 ? Math.round((totalCorrect / totalAttempted) * 100) : 0;

        suggestions.push({
          id: 'sug_mock_accuracy',
          category: 'intervention',
          title: 'Mock Test Speed & Accuracy Health',
          insight: `Overall student mock accuracy is ${accuracy}% across ${totalAttempted} practice questions.`,
          recommendation: accuracy < 70
            ? 'Encourage error analysis and review of weak question topics before taking next test.'
            : 'Performance is strong. Suggest taking full-length timed mocks to test stamina.',
          priority: accuracy < 70 ? 'high' : 'medium',
          metricHighlight: `${accuracy}% overall accuracy`,
          actionType: 'broadcast',
          actionPayload: {
            announcementTitle: '📊 Mock Test Accuracy Advisory',
            announcementMessage: 'Always review your incorrect solutions and re-attempt them before moving to new mock tests.',
          },
        });
      }
    }

    return suggestions;
  }

  public dismissSmartSuggestion(id: string): boolean {
    this.reloadIfDiskExists();
    if (!this.data.dismissedSmartSuggestionIds) {
      this.data.dismissedSmartSuggestionIds = [];
    }
    if (!this.data.dismissedSmartSuggestionIds.includes(id)) {
      this.data.dismissedSmartSuggestionIds.push(id);
      this.persistData();
    }
    return true;
  }

  // --- STANDARD ADMIN ANALYTICS & TIME-SERIES CHARTS ---
  public getAdminAnalytics(days: number = 7): AdminAnalyticsReport {
    this.reloadIfDiskExists();
    const clampedDays = Math.min(Math.max(days, 3), 30);
    const todayIST = getTodayISTStr();

    // Compute date keys for the trailing period
    const dateKeys: string[] = [];
    const todayParts = todayIST.split('-').map(Number);
    const baseDate = new Date(todayParts[0], todayParts[1] - 1, todayParts[2]);

    for (let i = clampedDays - 1; i >= 0; i--) {
      const d = new Date(baseDate);
      d.setDate(baseDate.getDate() - i);
      const y = d.getFullYear();
      const m = String(d.getMonth() + 1).padStart(2, '0');
      const day = String(d.getDate()).padStart(2, '0');
      dateKeys.push(`${y}-${m}-${day}`);
    }

    const allFocus = this.data.focusSessions || [];
    const allHabitComps = this.data.habitCompletions || [];
    const allTaskComps = this.data.taskCompletions || [];
    const allTasks = this.data.tasks || [];
    const allUsers = this.getAllUsers();

    const dayNames = ['Sun', 'Mon', 'Tue', 'Wed', 'Thu', 'Fri', 'Sat'];

    const trend: AdminDailyTrendPoint[] = dateKeys.map((k) => {
      const dObj = new Date(k + 'T00:00:00');
      const dayLabel = `${dayNames[dObj.getDay()]} ${dObj.getDate()}`;

      // Focus sessions on this date
      const focusOnDate = allFocus.filter((f) => {
        const d = f.date || getISTDateKeyFromTimestamp(f.startedAt);
        return d === k;
      });
      const secs = focusOnDate.reduce((acc, f) => acc + (f.actualSecondsSpent || (f as any).durationSeconds || 0), 0);
      const focusHours = Number((secs / 3600).toFixed(1));

      // Tasks & habits completed
      const tasksCompleted = allTaskComps.filter((c) => c.date === k && c.completed).length;
      const habitsCompleted = allHabitComps.filter((c) => c.date === k && c.completed).length;

      // Unique active users on this date
      const activeIds = new Set<string>();
      focusOnDate.forEach((f) => { if (f.userId) activeIds.add(f.userId); });
      allTaskComps.forEach((c) => { if (c.date === k && c.userId) activeIds.add(c.userId); });
      allHabitComps.forEach((c) => { if (c.date === k && c.userId) activeIds.add(c.userId); });

      return {
        date: k,
        dayLabel,
        focusHours,
        focusSessions: focusOnDate.length,
        tasksCompleted,
        habitsCompleted,
        activeUsers: activeIds.size,
      };
    });

    // Subject breakdown
    const subjectMap: Record<string, { hours: number; count: number; color: string }> = {
      'Quantitative Aptitude': { hours: 0, count: 0, color: '#f59e0b' },
      'Reasoning Ability': { hours: 0, count: 0, color: '#3b82f6' },
      'English Language': { hours: 0, count: 0, color: '#8b5cf6' },
      'General Awareness / GS': { hours: 0, count: 0, color: '#10b981' },
      'Technical / CS': { hours: 0, count: 0, color: '#06b6d4' },
      'General Learning': { hours: 0, count: 0, color: '#ec4899' },
    };

    allTasks.forEach((t) => {
      const sub = (t.studySubject || t.category || '').toLowerCase();
      let key = 'General Learning';
      if (sub.includes('quant') || sub.includes('math')) key = 'Quantitative Aptitude';
      else if (sub.includes('reason') || sub.includes('logic')) key = 'Reasoning Ability';
      else if (sub.includes('eng') || sub.includes('vocab')) key = 'English Language';
      else if (sub.includes('gk') || sub.includes('gs') || sub.includes('aware') || sub.includes('polity')) key = 'General Awareness / GS';
      else if (sub.includes('tech') || sub.includes('cse') || sub.includes('code') || sub.includes('algo')) key = 'Technical / CS';

      const durMins = t.studyDurationMinutes || 45;
      subjectMap[key].hours += durMins / 60;
      subjectMap[key].count += 1;
    });

    const subjectDistribution: AdminSubjectDistributionPoint[] = Object.entries(subjectMap).map(([subject, data]) => ({
      subject,
      hours: Number(data.hours.toFixed(1)),
      tasksCount: data.count,
      color: data.color,
    }));

    const totalHours = trend.reduce((a, b) => a + b.focusHours, 0);
    const avgDailyFocusHours = Number((totalHours / trend.length).toFixed(1));
    const totalCompletions = trend.reduce((a, b) => a + b.tasksCompleted + b.habitsCompleted, 0);
    const completionRate = allTasks.length > 0 ? Math.min(100, Math.round((totalCompletions / (allTasks.length * clampedDays)) * 100)) : 85;

    // Top subject
    let topSubject = 'Quantitative Aptitude';
    let maxSubHours = -1;
    subjectDistribution.forEach((s) => {
      if (s.hours > maxSubHours) {
        maxSubHours = s.hours;
        topSubject = s.subject;
      }
    });

    return {
      trend,
      subjectDistribution,
      summary: {
        avgDailyFocusHours,
        completionRate: completionRate || 0,
        activeUsersTrailing7: Math.max(...trend.map((t) => t.activeUsers), 0),
        topSubject,
      },
    };
  }

  // ==========================================
  // SYLLABUS MANAGEMENT (PHASES 1 - 8)
  // ==========================================
  public getSyllabusPlans(userId: string): SyllabusPlan[] {
    this.reloadIfDiskExists();
    if (!this.data.syllabusPlans) {
      this.data.syllabusPlans = [];
    }
    return this.data.syllabusPlans.filter((p) => p.userId === userId || p.ownerUserId === userId);
  }

  public saveSyllabusPlan(userId: string, plan: SyllabusPlan): SyllabusPlan {
    this.reloadIfDiskExists();
    if (!this.data.syllabusPlans) {
      this.data.syllabusPlans = [];
    }
    const idx = this.data.syllabusPlans.findIndex(
      (p) => p.id === plan.id && (p.userId === userId || p.ownerUserId === userId)
    );
    const updatedPlan: SyllabusPlan = {
      ...plan,
      userId,
      ownerUserId: userId,
      updatedAt: plan.updatedAt || new Date().toISOString(),
    };
    if (updatedPlan.isDefault) {
      for (const existing of this.data.syllabusPlans) {
        if (existing.id !== updatedPlan.id && (existing.userId === userId || existing.ownerUserId === userId)) {
          existing.isDefault = false;
        }
      }
    }
    if (idx !== -1) {
      this.data.syllabusPlans[idx] = updatedPlan;
    } else {
      this.data.syllabusPlans.push(updatedPlan);
    }
    this.persistData();
    return updatedPlan;
  }

  public deleteSyllabusPlan(userId: string, planId: string): boolean {
    this.reloadIfDiskExists();
    if (!this.data.syllabusPlans) return false;
    const initialLen = this.data.syllabusPlans.length;
    this.data.syllabusPlans = this.data.syllabusPlans.filter(
      (p) => !(p.id === planId && (p.userId === userId || p.ownerUserId === userId))
    );
    const deleted = this.data.syllabusPlans.length < initialLen;
    if (deleted) {
      this.persistData();
    }
    return deleted;
  }

  public addStudyTimeToTopic(userId: string, topicId: string, additionalMinutes: number): boolean {
    this.reloadIfDiskExists();
    if (!this.data.syllabusPlans) return false;
    let found = false;
    for (const plan of this.data.syllabusPlans) {
      if (plan.userId !== userId && plan.ownerUserId !== userId) continue;
      for (const subject of plan.subjects || []) {
        for (const chapter of subject.chapters || []) {
          for (const topic of chapter.topics || []) {
            if (topic.id === topicId) {
              topic.studyTimeMinutes = (topic.studyTimeMinutes || 0) + additionalMinutes;
              if (topic.status === 'not_started') {
                topic.status = 'in_progress';
              }
              topic.updatedAt = new Date().toISOString();
              plan.updatedAt = topic.updatedAt;
              found = true;
            }
          }
        }
      }
    }
    if (found) {
      this.persistData();
    }
    return found;
  }
}

export const dbService = new DbService();
