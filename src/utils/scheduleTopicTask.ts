import type { Task, TaskCategory } from '../types';

export interface ScheduleTopicTaskPayload {
  title: string;
  category: string;
  date: string;
  durationMinutes: number;
  description: string;
  isStudySession: boolean;
  studySubject: string;
  studyTopic: string;
  syllabusTopicId: string;
  syllabusPlanId: string;
}

export interface ScheduleTopicResult {
  ok: boolean;
  task?: Task;
  deduplicated?: boolean;
  error?: string;
}

export interface SaveScheduledTaskInput {
  id?: string;
  title: string;
  category: TaskCategory;
  date: string;
  duration?: string;
  description?: string;
  completed: boolean;
  isStudySession?: boolean;
  studySubject?: string;
  studyTopic?: string;
  syllabusTopicId?: string;
  syllabusPlanId?: string;
  studyDurationMinutes?: number;
}

const ISO_DATE_KEY_RE = /^\d{4}-\d{2}-\d{2}$/;

/**
 * Validates that a string is a real YYYY-MM-DD calendar date key.
 */
export function isValidDateKey(value: unknown): value is string {
  if (typeof value !== 'string' || !ISO_DATE_KEY_RE.test(value)) {
    return false;
  }
  const [year, month, day] = value.split('-').map(Number);
  if (!Number.isInteger(year) || !Number.isInteger(month) || !Number.isInteger(day)) {
    return false;
  }
  if (month < 1 || month > 12 || day < 1 || day > 31) {
    return false;
  }
  const check = new Date(year, month - 1, day);
  return (
    check.getFullYear() === year &&
    check.getMonth() === month - 1 &&
    check.getDate() === day
  );
}

/**
 * Normalizes and persists a syllabus topic scheduled as a daily study task.
 * - Enforces valid YYYY-MM-DD schedule date and positive duration.
 * - Prevents duplicate task creation for the same syllabus topic on the same date
 *   by updating the existing non-revision task in place.
 * - Never throws uncaught exceptions into React event handlers.
 */
export function scheduleSyllabusTopicTask(
  payload: ScheduleTopicTaskPayload,
  deps: {
    getTasks: () => Task[];
    saveTask: (input: SaveScheduledTaskInput) => Task;
  }
): ScheduleTopicResult {
  try {
    if (!payload || typeof payload !== 'object') {
      return { ok: false, error: 'Invalid scheduling payload.' };
    }

    const topicId = typeof payload.syllabusTopicId === 'string' ? payload.syllabusTopicId.trim() : '';
    const planId = typeof payload.syllabusPlanId === 'string' ? payload.syllabusPlanId.trim() : '';
    const studySubject = typeof payload.studySubject === 'string' ? payload.studySubject.trim() : '';
    const studyTopic = typeof payload.studyTopic === 'string' ? payload.studyTopic.trim() : '';
    const title =
      (typeof payload.title === 'string' && payload.title.trim()) ||
      (studyTopic ? `Study ${studyTopic}${studySubject ? ` (${studySubject})` : ''}` : '');

    if (!topicId) {
      return { ok: false, error: 'Missing syllabus topic reference.' };
    }
    if (!title) {
      return { ok: false, error: 'Task title is required.' };
    }

    const normalizedDate = typeof payload.date === 'string' ? payload.date.trim() : '';
    if (!isValidDateKey(normalizedDate)) {
      return { ok: false, error: 'Please select a valid schedule date (YYYY-MM-DD).' };
    }

    const parsedDuration =
      typeof payload.durationMinutes === 'number'
        ? Math.round(payload.durationMinutes)
        : Number.parseInt(String(payload.durationMinutes ?? ''), 10);
    if (!Number.isFinite(parsedDuration) || parsedDuration <= 0 || parsedDuration > 1440) {
      return { ok: false, error: 'Please choose a valid study duration between 1 and 1440 minutes.' };
    }

    const category = ((typeof payload.category === 'string' && payload.category.trim()) ||
      studySubject ||
      'SSC CGL') as TaskCategory;
    const description =
      typeof payload.description === 'string' && payload.description.trim()
        ? payload.description.trim()
        : `Targeted study for syllabus topic: ${studyTopic || title}`;

    const existingTasks = deps.getTasks();
    const existingForDate = existingTasks.find(
      (task) =>
        !task.isRevisionTask &&
        task.syllabusTopicId === topicId &&
        (task.scheduledDate || task.date) === normalizedDate
    );

    const savedTask = deps.saveTask({
      id: existingForDate?.id,
      title,
      category,
      date: normalizedDate,
      duration: `${parsedDuration}m`,
      description,
      completed: existingForDate ? Boolean(existingForDate.completed) : false,
      isStudySession: payload.isStudySession !== false,
      studySubject: studySubject || category,
      studyTopic: studyTopic || title,
      syllabusTopicId: topicId,
      syllabusPlanId: planId || existingForDate?.syllabusPlanId || undefined,
      studyDurationMinutes: parsedDuration,
    });

    return {
      ok: true,
      task: savedTask,
      deduplicated: Boolean(existingForDate),
    };
  } catch (err) {
    return {
      ok: false,
      error:
        err instanceof Error && err.message
          ? err.message
          : 'Failed to schedule syllabus topic. Please try again.',
    };
  }
}
