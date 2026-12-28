import { storageService } from '../services/storageService';
import type {
  Task,
  Habit,
  HabitCompletion,
  TaskCompletion,
  FocusSession,
  CategoryItem,
  MockTestRecord,
  TopicRevisionSchedule,
} from '../types';

export const BACKUP_SCHEMA_VERSION = 1;
export const BACKUP_APP_NAME = 'Habit & Task Tracker';

const STORAGE_KEYS = {
  TASKS: 'habits_app_tasks',
  HABITS: 'habits_app_habits',
  HABIT_COMPLETIONS: 'habits_app_habit_completions',
  TASK_COMPLETIONS: 'habits_app_task_completions',
  DAILY_PRIORITIES: 'habits_app_daily_priorities',
  FOCUS_SESSIONS: 'habits_app_focus_sessions',
  SPACED_REVISIONS: 'habits_app_spaced_revisions',
  REVISION_SUBJECTS: 'habits_app_revision_subjects',
  CATEGORIES: 'habits_app_categories',
  DAILY_STUDY_TARGETS: 'habits_app_daily_study_targets',
};

export interface BackupDataSet {
  tasks: Task[];
  habits: Habit[];
  habitCompletions: HabitCompletion[];
  taskCompletions: TaskCompletion[];
  focusSessions: FocusSession[];
  dailyNotes: Record<string, string>;
  dailyPriorities: Record<string, string[]>;
  dailyStudyTargets: Record<string, number>;
  categories: CategoryItem[];
  mockTests: MockTestRecord[];
  revisionSchedules: TopicRevisionSchedule[];
  revisionSubjects: string[];
}

export interface BackupPayload {
  schemaVersion: number;
  app: string;
  exportedAt: string;
  user?: {
    id?: string;
    email?: string;
    name?: string;
  };
  counts: {
    tasks: number;
    habits: number;
    habitCompletions: number;
    taskCompletions: number;
    focusSessions: number;
    dailyNotes: number;
    categories: number;
    mockTests: number;
    revisionSchedules: number;
  };
  data: BackupDataSet;
}

export interface BackupMergePreview {
  added: {
    tasks: number;
    habits: number;
    habitCompletions: number;
    taskCompletions: number;
    focusSessions: number;
    dailyNotes: number;
    categories: number;
    mockTests: number;
    revisionSchedules: number;
  };
  skipped: {
    tasks: number;
    habits: number;
    habitCompletions: number;
    taskCompletions: number;
    focusSessions: number;
    dailyNotes: number;
    categories: number;
    mockTests: number;
    revisionSchedules: number;
  };
  totalAdded: number;
  totalSkipped: number;
}

function readJsonArray<T>(key: string): T[] {
  if (typeof localStorage === 'undefined') return [];
  try {
    const raw = localStorage.getItem(key);
    if (!raw) return [];
    const parsed = JSON.parse(raw);
    return Array.isArray(parsed) ? parsed : [];
  } catch {
    return [];
  }
}

function readJsonRecord<T>(key: string): Record<string, T> {
  if (typeof localStorage === 'undefined') return {};
  try {
    const raw = localStorage.getItem(key);
    if (!raw) return {};
    const parsed = JSON.parse(raw);
    return parsed && typeof parsed === 'object' && !Array.isArray(parsed) ? parsed : {};
  } catch {
    return {};
  }
}

function sanitizeCsvCell(value: unknown): string {
  const raw = value === null || value === undefined ? '' : String(value);
  // Prevent CSV formula injection when opened in Excel / Google Sheets
  const safe = /^[=+\-@\t\r]/.test(raw) ? `'${raw}` : raw;
  if (/[",\r\n]/.test(safe)) {
    return `"${safe.replace(/"/g, '""')}"`;
  }
  return safe;
}

function isPlainObject(v: unknown): v is Record<string, unknown> {
  return Boolean(v) && typeof v === 'object' && !Array.isArray(v);
}

/**
 * Gathers the current user's local records into a versioned JSON backup object.
 */
export function buildJsonBackupPayload(user?: { id?: string; email?: string; name?: string }): BackupPayload {
  const userId = user?.id;
  const tasks = storageService.getTasks();
  const habits = storageService.getHabits();
  const habitCompletions = readJsonArray<HabitCompletion>(STORAGE_KEYS.HABIT_COMPLETIONS).filter(
    (c) => !userId || !c.userId || c.userId === userId
  );
  const taskCompletions = storageService.getTaskCompletions();
  const focusSessions = storageService.getFocusSessions();
  const dailyNotes = storageService.getAllDailyNotes(userId);
  const dailyPriorities = readJsonRecord<string[]>(STORAGE_KEYS.DAILY_PRIORITIES);
  const dailyStudyTargets = readJsonRecord<number>(STORAGE_KEYS.DAILY_STUDY_TARGETS);
  const categories = storageService.getCategories();
  const mockTests = storageService.getMockTests(userId);
  const revisionSchedules = storageService.getRevisionSchedules();
  const revisionSubjects = storageService.getRevisionSubjects(userId);

  const nonEmptyNotesCount = Object.values(dailyNotes).filter(
    (text) => typeof text === 'string' && text.trim().length > 0
  ).length;

  return {
    schemaVersion: BACKUP_SCHEMA_VERSION,
    app: BACKUP_APP_NAME,
    exportedAt: new Date().toISOString(),
    ...(user ? { user: { id: user.id, email: user.email, name: user.name } } : {}),
    counts: {
      tasks: tasks.length,
      habits: habits.length,
      habitCompletions: habitCompletions.length,
      taskCompletions: taskCompletions.length,
      focusSessions: focusSessions.length,
      dailyNotes: nonEmptyNotesCount,
      categories: categories.length,
      mockTests: mockTests.length,
      revisionSchedules: revisionSchedules.length,
    },
    data: {
      tasks,
      habits,
      habitCompletions,
      taskCompletions,
      focusSessions,
      dailyNotes,
      dailyPriorities,
      dailyStudyTargets,
      categories,
      mockTests,
      revisionSchedules,
      revisionSubjects,
    },
  };
}

/**
 * Generates an RFC-4180 CSV export of focus sessions including tags and notes.
 */
export function buildFocusSessionsCsv(sessions: FocusSession[]): string {
  const headers = [
    'Date',
    'Task / Topic',
    'Category',
    'Subject',
    'Duration (min)',
    'Actual Seconds',
    'Mode',
    'Tags',
    'Notes',
    'Completed Naturally',
    'Started At',
    'Completed At',
  ];
  const rows = sessions.map((s) => [
    s.date,
    s.taskTitle,
    s.taskCategory || '',
    s.syllabusSubject || '',
    Math.round((s.actualSecondsSpent || 0) / 60 * 10) / 10,
    s.actualSecondsSpent || 0,
    s.mode || '',
    Array.isArray(s.tags) ? s.tags.join('; ') : '',
    s.notes || '',
    s.wasCompletedNaturally ? 'yes' : 'no',
    s.startedAt || '',
    s.completedAt || '',
  ]);
  return [headers, ...rows].map((row) => row.map(sanitizeCsvCell).join(',')).join('\n');
}

/**
 * Generates an RFC-4180 CSV export of tasks and study metadata.
 */
export function buildTasksCsv(tasks: Task[]): string {
  const headers = [
    'ID',
    'Title',
    'Category',
    'Scheduled Date',
    'Status',
    'Completed',
    'Duration',
    'Recurrence',
    'Study Subject',
    'Study Topic',
    'Study Minutes',
    'Notes',
  ];
  const rows = tasks.map((t) => [
    t.id,
    t.title,
    t.category || '',
    t.scheduledDate || '',
    t.status || (t.completed ? 'completed' : 'pending'),
    t.completed ? 'yes' : 'no',
    t.duration || '',
    t.recurringSchedule || 'none',
    t.studySubject || '',
    t.studyTopic || '',
    t.studyDurationMinutes ?? '',
    t.description || '',
  ]);
  return [headers, ...rows].map((row) => row.map(sanitizeCsvCell).join(',')).join('\n');
}

/**
 * Strictly parses and validates an uploaded backup JSON string.
 */
export function parseAndValidateBackupJson(
  rawText: string
): { ok: true; payload: BackupPayload } | { ok: false; error: string } {
  let parsed: unknown;
  try {
    parsed = JSON.parse(rawText);
  } catch {
    return { ok: false, error: 'The selected file is not valid JSON.' };
  }

  if (!isPlainObject(parsed)) {
    return { ok: false, error: 'Backup file must contain a JSON object.' };
  }

  const version = Number(parsed.schemaVersion);
  if (!Number.isFinite(version) || version < 1 || version > BACKUP_SCHEMA_VERSION) {
    return {
      ok: false,
      error: `Unsupported backup schema version (${String(parsed.schemaVersion ?? 'missing')}).`,
    };
  }

  const data = parsed.data;
  if (!isPlainObject(data)) {
    return { ok: false, error: 'Backup file is missing its "data" section.' };
  }

  const filterWithId = <T extends { id?: string }>(val: unknown): T[] =>
    Array.isArray(val)
      ? (val.filter((item) => isPlainObject(item) && typeof item.id === 'string' && item.id.trim().length > 0) as T[])
      : [];

  const tasks = filterWithId<Task>(data.tasks);
  const habits = filterWithId<Habit>(data.habits);
  const focusSessions = filterWithId<FocusSession>(data.focusSessions).filter(
    (s) => typeof s.date === 'string' && Number.isFinite(s.actualSecondsSpent)
  );
  const habitCompletions = Array.isArray(data.habitCompletions)
    ? (data.habitCompletions.filter(
        (c) => isPlainObject(c) && typeof c.habitId === 'string' && typeof c.date === 'string'
      ) as HabitCompletion[])
    : [];
  const taskCompletions = Array.isArray(data.taskCompletions)
    ? (data.taskCompletions.filter(
        (c) => isPlainObject(c) && typeof c.taskId === 'string' && typeof c.date === 'string'
      ) as TaskCompletion[])
    : [];
  const categories = filterWithId<CategoryItem>(data.categories);
  const mockTests = filterWithId<MockTestRecord>(data.mockTests);
  const revisionSchedules = filterWithId<TopicRevisionSchedule>(data.revisionSchedules);

  const dailyNotes: Record<string, string> = {};
  if (isPlainObject(data.dailyNotes)) {
    for (const [date, text] of Object.entries(data.dailyNotes)) {
      if (/^\d{4}-\d{2}-\d{2}$/.test(date) && typeof text === 'string') {
        dailyNotes[date] = text;
      }
    }
  }

  const dailyPriorities: Record<string, string[]> = {};
  if (isPlainObject(data.dailyPriorities)) {
    for (const [date, ids] of Object.entries(data.dailyPriorities)) {
      if (/^\d{4}-\d{2}-\d{2}$/.test(date) && Array.isArray(ids)) {
        dailyPriorities[date] = ids.filter((id): id is string => typeof id === 'string');
      }
    }
  }

  const dailyStudyTargets: Record<string, number> = {};
  if (isPlainObject(data.dailyStudyTargets)) {
    for (const [date, hours] of Object.entries(data.dailyStudyTargets)) {
      if (/^\d{4}-\d{2}-\d{2}$/.test(date) && typeof hours === 'number' && Number.isFinite(hours) && hours >= 1 && hours <= 24) {
        dailyStudyTargets[date] = hours;
      }
    }
  }

  const revisionSubjects = Array.isArray(data.revisionSubjects)
    ? data.revisionSubjects.filter((s): s is string => typeof s === 'string' && s.trim().length > 0)
    : [];

  const nonEmptyNotesCount = Object.values(dailyNotes).filter((text) => text.trim().length > 0).length;

  return {
    ok: true,
    payload: {
      schemaVersion: version,
      app: typeof parsed.app === 'string' ? parsed.app : BACKUP_APP_NAME,
      exportedAt: typeof parsed.exportedAt === 'string' ? parsed.exportedAt : new Date().toISOString(),
      ...(isPlainObject(parsed.user) ? { user: parsed.user as BackupPayload['user'] } : {}),
      counts: {
        tasks: tasks.length,
        habits: habits.length,
        habitCompletions: habitCompletions.length,
        taskCompletions: taskCompletions.length,
        focusSessions: focusSessions.length,
        dailyNotes: nonEmptyNotesCount,
        categories: categories.length,
        mockTests: mockTests.length,
        revisionSchedules: revisionSchedules.length,
      },
      data: {
        tasks,
        habits,
        habitCompletions,
        taskCompletions,
        focusSessions,
        dailyNotes,
        dailyPriorities,
        dailyStudyTargets,
        categories,
        mockTests,
        revisionSchedules,
        revisionSubjects,
      },
    },
  };
}

/**
 * Computes exactly how many records would be added vs skipped without modifying storage.
 */
export function computeBackupMergePreview(payload: BackupPayload, userId?: string): BackupMergePreview {
  const existingTaskIds = new Set(readJsonArray<Task>(STORAGE_KEYS.TASKS).map((t) => t.id));
  const existingHabitIds = new Set(readJsonArray<Habit>(STORAGE_KEYS.HABITS).map((h) => h.id));
  const existingFocusIds = new Set(readJsonArray<FocusSession>(STORAGE_KEYS.FOCUS_SESSIONS).map((s) => s.id));
  const existingHabitCompKeys = new Set(
    readJsonArray<HabitCompletion>(STORAGE_KEYS.HABIT_COMPLETIONS).map((c) => `${c.habitId}_${c.date}`)
  );
  const existingTaskCompKeys = new Set(
    readJsonArray<TaskCompletion>(STORAGE_KEYS.TASK_COMPLETIONS).map((c) => `${c.taskId}_${c.date}`)
  );
  const existingCatIds = new Set(readJsonArray<CategoryItem>(STORAGE_KEYS.CATEGORIES).map((c) => c.id));
  const existingRevIds = new Set(readJsonArray<TopicRevisionSchedule>(STORAGE_KEYS.SPACED_REVISIONS).map((r) => r.id));
  const existingMockIds = new Set(storageService.getMockTests(userId).map((m) => m.id));
  const existingNotes = storageService.getAllDailyNotes(userId);

  const countBy = <T,>(items: T[], has: (item: T) => boolean) => {
    let added = 0;
    let skipped = 0;
    for (const item of items) {
      if (has(item)) skipped++;
      else added++;
    }
    return { added, skipped };
  };

  const t = countBy(payload.data.tasks, (x) => existingTaskIds.has(x.id));
  const h = countBy(payload.data.habits, (x) => existingHabitIds.has(x.id));
  const f = countBy(payload.data.focusSessions, (x) => existingFocusIds.has(x.id));
  const hc = countBy(payload.data.habitCompletions, (x) => existingHabitCompKeys.has(`${x.habitId}_${x.date}`));
  const tc = countBy(payload.data.taskCompletions, (x) => existingTaskCompKeys.has(`${x.taskId}_${x.date}`));
  const c = countBy(payload.data.categories, (x) => existingCatIds.has(x.id));
  const m = countBy(payload.data.mockTests, (x) => existingMockIds.has(x.id));
  const r = countBy(payload.data.revisionSchedules, (x) => existingRevIds.has(x.id));

  let notesAdded = 0;
  let notesSkipped = 0;
  for (const [date, text] of Object.entries(payload.data.dailyNotes)) {
    if (!text.trim()) continue;
    if (existingNotes[date] && existingNotes[date].trim().length > 0) {
      notesSkipped++;
    } else {
      notesAdded++;
    }
  }

  const added = {
    tasks: t.added,
    habits: h.added,
    habitCompletions: hc.added,
    taskCompletions: tc.added,
    focusSessions: f.added,
    dailyNotes: notesAdded,
    categories: c.added,
    mockTests: m.added,
    revisionSchedules: r.added,
  };
  const skipped = {
    tasks: t.skipped,
    habits: h.skipped,
    habitCompletions: hc.skipped,
    taskCompletions: tc.skipped,
    focusSessions: f.skipped,
    dailyNotes: notesSkipped,
    categories: c.skipped,
    mockTests: m.skipped,
    revisionSchedules: r.skipped,
  };

  return {
    added,
    skipped,
    totalAdded: Object.values(added).reduce((sum, n) => sum + n, 0),
    totalSkipped: Object.values(skipped).reduce((sum, n) => sum + n, 0),
  };
}

/**
 * Safely merges a validated backup into localStorage without deleting or overwriting existing records.
 */
export function mergeBackupIntoLocalStorage(payload: BackupPayload, userId?: string): BackupMergePreview {
  const preview = computeBackupMergePreview(payload, userId);
  if (typeof localStorage === 'undefined') return preview;

  const mergeArray = <T,>(key: string, incoming: T[], getKey: (item: T) => string, stampUser = false) => {
    const existing = readJsonArray<T>(key);
    const seen = new Set(existing.map(getKey));
    const next = [...existing];
    for (const item of incoming) {
      const id = getKey(item);
      if (seen.has(id)) continue;
      seen.add(id);
      next.push(
        stampUser && userId ? ({ ...(item as Record<string, unknown>), userId } as T) : item
      );
    }
    localStorage.setItem(key, JSON.stringify(next));
  };

  mergeArray(STORAGE_KEYS.TASKS, payload.data.tasks, (t) => t.id, true);
  mergeArray(STORAGE_KEYS.HABITS, payload.data.habits, (h) => h.id, true);
  mergeArray(STORAGE_KEYS.FOCUS_SESSIONS, payload.data.focusSessions, (s) => s.id, true);
  mergeArray(STORAGE_KEYS.HABIT_COMPLETIONS, payload.data.habitCompletions, (c) => `${c.habitId}_${c.date}`, true);
  mergeArray(STORAGE_KEYS.TASK_COMPLETIONS, payload.data.taskCompletions, (c) => `${c.taskId}_${c.date}`, true);
  mergeArray(STORAGE_KEYS.CATEGORIES, payload.data.categories, (c) => c.id, false);
  mergeArray(STORAGE_KEYS.SPACED_REVISIONS, payload.data.revisionSchedules, (r) => r.id, true);

  // Mock tests use user-scoped storage API via storageService
  const existingMocks = storageService.getMockTests(userId);
  const existingMockIds = new Set(existingMocks.map((m) => m.id));
  for (const mock of payload.data.mockTests) {
    if (!existingMockIds.has(mock.id)) {
      storageService.saveMockTest({ ...mock, ...(userId ? { userId } : {}) }, userId);
    }
  }

  // Fill only missing/empty daily notes so local edits are never overwritten
  const existingNotes = storageService.getAllDailyNotes(userId);
  for (const [date, text] of Object.entries(payload.data.dailyNotes)) {
    if (!text.trim()) continue;
    if (!existingNotes[date] || existingNotes[date].trim().length === 0) {
      storageService.saveDailyNotes(date, text, userId);
      if (userId && userId !== 'usr_default') {
        void storageService.syncDailyNotesToServer(userId, date, text);
      }
    }
  }

  // Fill missing daily priorities
  const existingPriorities = readJsonRecord<string[]>(STORAGE_KEYS.DAILY_PRIORITIES);
  let prioritiesChanged = false;
  for (const [date, ids] of Object.entries(payload.data.dailyPriorities)) {
    if (!existingPriorities[date]) {
      existingPriorities[date] = ids;
      prioritiesChanged = true;
    }
  }
  if (prioritiesChanged) {
    localStorage.setItem(STORAGE_KEYS.DAILY_PRIORITIES, JSON.stringify(existingPriorities));
  }

  // Fill missing daily study targets
  const existingTargets = readJsonRecord<number>(STORAGE_KEYS.DAILY_STUDY_TARGETS);
  let targetsChanged = false;
  for (const [date, hours] of Object.entries(payload.data.dailyStudyTargets)) {
    if (existingTargets[date] === undefined) {
      existingTargets[date] = hours;
      targetsChanged = true;
    }
  }
  if (targetsChanged) {
    localStorage.setItem(STORAGE_KEYS.DAILY_STUDY_TARGETS, JSON.stringify(existingTargets));
  }

  // Union revision subjects case-insensitively
  if (payload.data.revisionSubjects.length > 0) {
    const existingSubjects = readJsonArray<string>(STORAGE_KEYS.REVISION_SUBJECTS);
    const seen = new Set(existingSubjects.map((s) => s.toLowerCase().trim()));
    let subjectsChanged = false;
    for (const s of payload.data.revisionSubjects) {
      const key = s.toLowerCase().trim();
      if (!key || seen.has(key)) continue;
      seen.add(key);
      existingSubjects.push(s.trim());
      subjectsChanged = true;
    }
    if (subjectsChanged) {
      localStorage.setItem(STORAGE_KEYS.REVISION_SUBJECTS, JSON.stringify(existingSubjects));
    }
  }

  if (typeof window !== 'undefined' && typeof window.dispatchEvent === 'function' && typeof CustomEvent !== 'undefined') {
    window.dispatchEvent(new CustomEvent('habits:focus_sessions_updated', { detail: { action: 'restore' } }));
    window.dispatchEvent(new CustomEvent('tracker:data_modified', { detail: { source: 'backup_restore' } }));
  }

  storageService.syncWithServer(false);
  return preview;
}

/**
 * Triggers a client-side file download without using window.open.
 */
export function triggerFileDownload(content: string, filename: string, mimeType: string): void {
  if (typeof document === 'undefined' || typeof Blob === 'undefined' || typeof URL === 'undefined') return;
  const blob = new Blob([content], { type: mimeType });
  const url = URL.createObjectURL(blob);
  const link = document.createElement('a');
  link.href = url;
  link.download = filename;
  link.style.display = 'none';
  document.body.appendChild(link);
  link.click();
  document.body.removeChild(link);
  setTimeout(() => URL.revokeObjectURL(url), 1000);
}
