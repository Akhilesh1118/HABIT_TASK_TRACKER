const IST_DATE_FORMATTER = new Intl.DateTimeFormat('en-CA', {
  timeZone: 'Asia/Kolkata',
  year: 'numeric',
  month: '2-digit',
  day: '2-digit',
});

function formatDateToISTKey(date: Date): string | null {
  const parts = IST_DATE_FORMATTER.formatToParts(date);
  let year = '';
  let month = '';
  let day = '';
  for (const part of parts) {
    if (part.type === 'year') year = part.value;
    else if (part.type === 'month') month = part.value;
    else if (part.type === 'day') day = part.value;
  }
  return year && month && day ? `${year}-${month}-${day}` : null;
}

export function isValidDateKey(value: unknown): value is string {
  if (typeof value !== 'string' || !/^\d{4}-\d{2}-\d{2}$/.test(value)) return false;
  const [year, month, day] = value.split('-').map(Number);
  const date = new Date(Date.UTC(year, month - 1, day));
  return date.getUTCFullYear() === year && date.getUTCMonth() === month - 1 && date.getUTCDate() === day;
}

export function isTodayDateKey(value: unknown): value is string {
  if (!isValidDateKey(value)) return false;
  const today = formatDateToISTKey(new Date());
  return value === today;
}

export function normalizeNullableCompletionTimestamp(value: unknown): string | null {
  if (value === undefined || value === null) return null;
  if (value instanceof Date) {
    return Number.isNaN(value.getTime()) ? null : value.toISOString();
  }
  if (typeof value === 'string') {
    const trimmed = value.trim();
    return trimmed.length > 0 ? trimmed : null;
  }
  return String(value);
}

export function validateSyncCompletionDates<T extends { date?: unknown }>(
  records: Array<T & { completed?: boolean; completedAt?: string | null }> | undefined,
  existingRecords: Array<T & { completed?: boolean; completedAt?: string | null }>,
  keyFor: (record: T) => string,
  today: string
): boolean {
  if (!records) return true;
  const existing = new Map(existingRecords.map((record) => [keyFor(record), record]));
  return records.every((record) => {
    if (!isValidDateKey(record.date)) return false;
    if (record.date === today) return true;
    const old = existing.get(keyFor(record));
    // Full-state syncs resend history. Permit only idempotent historical rows;
    // a new row or a completion-state change is a mutation and must be rejected.
    const normalizedIncoming = normalizeNullableCompletionTimestamp(record.completedAt);
    const normalizedOld = normalizeNullableCompletionTimestamp(old?.completedAt);
    return Boolean(
      old &&
        old.completed === record.completed &&
        (record.completedAt === undefined || normalizedIncoming === normalizedOld)
    );
  });
}

export function getISTDateKeyFromTimestamp(value: unknown): string | null {
  if (typeof value !== 'string') return null;
  const trimmed = value.trim();
  if (!trimmed) return null;
  if (isValidDateKey(trimmed)) return trimmed;
  const parsed = new Date(trimmed);
  if (Number.isNaN(parsed.getTime())) return null;
  const key = formatDateToISTKey(parsed);
  return key && isValidDateKey(key) ? key : null;
}

export function validateTaskCompletionSync(
  tasks: Array<{ id?: string; date?: string; scheduledDate?: string; completed?: boolean; status?: string; completedAt?: string | null }> | undefined,
  existingTasks: Array<{ id?: string; date?: string; scheduledDate?: string; completed?: boolean; status?: string; completedAt?: string | null }>,
  today: string
): boolean {
  if (!tasks) return true;
  if (!isValidDateKey(today)) return false;
  const existing = new Map(existingTasks.map((task) => [task.id, task]));
  return tasks.every((task) => {
    if (!task.id) return false;
    const old = existing.get(task.id);
    const incomingCompleted = Boolean(task.completed || task.status === 'completed');
    const oldCompleted = Boolean(old?.completed || old?.status === 'completed');
    const normalizedIncomingCompletedAt = normalizeNullableCompletionTimestamp(task.completedAt);
    const normalizedOldCompletedAt = normalizeNullableCompletionTimestamp(old?.completedAt);
    const scheduledDate = task.scheduledDate || task.date;

    if (
      incomingCompleted === oldCompleted &&
      (normalizedIncomingCompletedAt === normalizedOldCompletedAt ||
        (Boolean(old) && task.completedAt === undefined))
    ) {
      // For brand-new incomplete tasks, still require a valid scheduled/date key when provided
      if (!old && !incomingCompleted && scheduledDate !== undefined && !isValidDateKey(scheduledDate)) {
        return false;
      }
      return true;
    }

    if (!isValidDateKey(scheduledDate)) return false;

    if (incomingCompleted) {
      // Never allow completing a future-scheduled task early
      if (scheduledDate > today) return false;

      // Never allow mutating the completion timestamp of a task completed on a previous day
      if (oldCompleted) {
        const previousCompletionDate =
          getISTDateKeyFromTimestamp(normalizedOldCompletedAt) || old?.date || old?.scheduledDate;
        if (previousCompletionDate !== today) return false;
      }

      // If an explicit completedAt timestamp is provided, its IST date MUST equal today
      if (normalizedIncomingCompletedAt !== null) {
        return getISTDateKeyFromTimestamp(normalizedIncomingCompletedAt) === today;
      }

      // Overdue tasks (scheduledDate < today) require an explicit today IST completedAt timestamp;
      // tasks scheduled for today may omit completedAt (server defaults to now)
      return scheduledDate === today;
    }

    // Transitioning to incomplete (or clearing completedAt): only permitted if the task was completed today
    const previousCompletionDate =
      getISTDateKeyFromTimestamp(normalizedOldCompletedAt) || old?.date || old?.scheduledDate;
    return previousCompletionDate === today;
  });
}
