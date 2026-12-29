import { DailySummaryItem, TaskCategory } from '../types';
import { shiftDateKey } from '../utils/streakEngine';

export type TaskStatusFilter = 'all' | 'pending' | 'overdue' | 'completed';
export type TaskSortMode = 'default' | 'time' | 'category';

export interface QuickTaskTemplate {
  id: string;
  label: string;
  title: string;
  duration: string;
  dueTime: string;
  isStudySession?: boolean;
  studySubject?: string;
}

export const TASK_TEMPLATES: QuickTaskTemplate[] = [
  {
    id: 'tpl_deep_study',
    label: 'Deep Study',
    title: 'Focused Study Block',
    duration: '1h 30m',
    dueTime: '19:00',
    isStudySession: true,
    studySubject: 'GK',
  },
  {
    id: 'tpl_mock',
    label: 'Practice Set',
    title: 'Timed Practice & Analysis',
    duration: '1h',
    dueTime: '20:00',
    isStudySession: true,
    studySubject: 'Quant',
  },
  {
    id: 'tpl_revision',
    label: 'Quick Revision',
    title: 'Revision & Formula Recall',
    duration: '45m',
    dueTime: '21:00',
    isStudySession: true,
    studySubject: 'GK',
  },
  {
    id: 'tpl_general',
    label: 'Action Item',
    title: '',
    duration: '30m',
    dueTime: '18:00',
  },
];

export const DURATION_PRESETS: Array<{ label: string; value: string; mins: number }> = [
  { label: '30m', value: '30m', mins: 30 },
  { label: '45m', value: '45m', mins: 45 },
  { label: '1h', value: '1h', mins: 60 },
  { label: '1h 30m', value: '1h 30m', mins: 90 },
  { label: '2h', value: '2h', mins: 120 },
];

export const TASK_TIME_PRESETS: Array<{ label: string; value: string }> = [
  { label: '12 PM', value: '12:00' },
  { label: '4 PM', value: '16:00' },
  { label: '7 PM', value: '19:00' },
  { label: '8 PM', value: '20:00' },
  { label: '9 PM', value: '21:00' },
  { label: '10 PM', value: '22:00' },
];

export function getQuickDateOptions(baseDate: string): Array<{ label: string; value: string }> {
  return [
    { label: 'Today', value: baseDate },
    { label: 'Tomorrow', value: shiftDateKey(baseDate, 1) },
    { label: '+2 Days', value: shiftDateKey(baseDate, 2) },
  ];
}

export function parseDurationToMinutes(item: DailySummaryItem): number {
  if (item.studyDurationMinutes && item.studyDurationMinutes > 0) {
    return item.studyDurationMinutes;
  }
  const combinedStr = `${item.duration || ''} ${item.description || ''}`.toLowerCase();
  let total = 0;
  const hrMatch = combinedStr.match(/(\d+(?:\.\d+)?)\s*(?:hour|hours|hr|hrs|h)\b/);
  if (hrMatch) total += parseFloat(hrMatch[1]) * 60;
  const minMatch = combinedStr.match(/(\d+)\s*(?:minute|minutes|min|mins|m)\b/);
  if (minMatch) total += parseInt(minMatch[1], 10);
  if (total > 0) return total;
  return item.isStudySession || item.isHabit ? 60 : 30;
}

export function filterAndSortDayItems(
  items: DailySummaryItem[],
  options: {
    category: 'all' | TaskCategory;
    query: string;
    statusFilter: TaskStatusFilter;
    hideCompleted: boolean;
    sortBy: TaskSortMode;
    isOverdueFn: (item: DailySummaryItem) => boolean;
  }
): DailySummaryItem[] {
  const q = options.query.trim().toLowerCase();

  const filtered = items.filter((item) => {
    if (options.category !== 'all' && item.category !== options.category) return false;
    if (options.hideCompleted && item.completed && options.statusFilter !== 'completed') return false;

    if (options.statusFilter === 'completed' && !item.completed) return false;
    if (options.statusFilter === 'pending' && (item.completed || options.isOverdueFn(item))) return false;
    if (options.statusFilter === 'overdue' && (item.completed || !options.isOverdueFn(item))) return false;

    if (q) {
      const hay = `${item.title} ${item.description || ''} ${item.category} ${item.studySubject || ''} ${item.studyTopic || ''} ${item.revisionTopic || ''}`.toLowerCase();
      if (!hay.includes(q)) return false;
    }

    return true;
  });

  if (options.sortBy === 'default') return filtered;

  return filtered.slice().sort((a, b) => {
    if (options.sortBy === 'time') {
      const ta = a.dueTime || '23:59';
      const tb = b.dueTime || '23:59';
      if (ta !== tb) return ta.localeCompare(tb);
      return a.title.localeCompare(b.title);
    }

    if (options.sortBy === 'category') {
      const cmp = a.category.localeCompare(b.category);
      if (cmp !== 0) return cmp;
      return a.title.localeCompare(b.title);
    }

    return 0;
  });
}

export function computeAccuracyPercent(attemptedRaw: string, correctRaw: string): number | null {
  const att = parseInt(attemptedRaw, 10);
  const cor = parseInt(correctRaw, 10);
  if (isNaN(att) || att <= 0 || isNaN(cor)) return null;
  const clamped = Math.min(att, Math.max(0, cor));
  return Math.round((clamped / att) * 100);
}
