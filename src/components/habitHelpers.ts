import { Habit, HabitCompletion, TaskCategory } from '../types';
import { shiftDateKey } from '../utils/streakEngine';

export interface RoutineTemplate {
  id: string;
  label: string;
  name: string;
  category: TaskCategory;
  frequency: 'daily' | 'weekly';
  target: string;
  dueTime: string;
  description: string;
}

export const ROUTINE_TEMPLATES: RoutineTemplate[] = [
  {
    id: 'tpl_reading',
    label: 'Morning Reading',
    name: 'Morning Reading',
    category: 'Personal Learning',
    frequency: 'daily',
    target: '30 min',
    dueTime: '07:30',
    description: 'Read 15–20 focused pages before checking messages',
  },
  {
    id: 'tpl_revision',
    label: 'Daily Revision',
    name: 'Daily Revision Session',
    category: 'Personal Learning',
    frequency: 'daily',
    target: '45 min',
    dueTime: '20:00',
    description: 'Review flashcards, formulas, or key study notes',
  },
  {
    id: 'tpl_movement',
    label: 'Evening Walk',
    name: 'Evening Walk & Stretch',
    category: 'Health/Fitness',
    frequency: 'daily',
    target: '30 min',
    dueTime: '18:30',
    description: 'Step away from the desk for light movement and reset',
  },
  {
    id: 'tpl_weekly_review',
    label: 'Weekly Planning',
    name: 'Weekly Plan & Review',
    category: 'Other',
    frequency: 'weekly',
    target: '25 min',
    dueTime: '19:00',
    description: 'Reflect on wins, carry over priorities, and plan the week ahead',
  },
];

export const TIME_PRESETS: Array<{ value: string; label: string }> = [
  { value: '07:00', label: '7 AM' },
  { value: '09:00', label: '9 AM' },
  { value: '14:00', label: '2 PM' },
  { value: '18:00', label: '6 PM' },
  { value: '20:00', label: '8 PM' },
  { value: '21:30', label: '9:30 PM' },
];

export type HabitFilterTab = 'all' | 'active' | 'paused' | 'daily' | 'weekly';
export type HabitSortMode = 'time' | 'streak' | 'name';

export function getLastNDates(todayDate: string, count: number = 7): string[] {
  const safeCount = Math.max(1, Math.floor(count));
  const dates: string[] = [];
  for (let i = safeCount - 1; i >= 0; i--) {
    dates.push(shiftDateKey(todayDate, -i));
  }
  return dates;
}

export function getShortWeekdayLabel(dateStr: string): string {
  const [y, m, d] = dateStr.split('-').map(Number);
  if (!y || !m || !d) return '';
  const dt = new Date(Date.UTC(y, m - 1, d));
  const names = ['Su', 'Mo', 'Tu', 'We', 'Th', 'Fr', 'Sa'];
  return names[dt.getUTCDay()] || '';
}

export function buildHabitCompletionMap(
  completions: HabitCompletion[]
): Map<string, Set<string>> {
  const map = new Map<string, Set<string>>();
  for (const c of completions) {
    if (!c || !c.completed || !c.habitId || !c.date) continue;
    let set = map.get(c.habitId);
    if (!set) {
      set = new Set<string>();
      map.set(c.habitId, set);
    }
    set.add(c.date);
  }
  return map;
}

export function computeHabitStreakFromSet(
  dateSet: Set<string> | undefined,
  todayDate: string
): { currentStreak: number; totalCompletedDays: number } {
  if (!dateSet || dateSet.size === 0) {
    return { currentStreak: 0, totalCompletedDays: 0 };
  }

  let totalCompletedDays = 0;
  for (const d of dateSet) {
    if (d <= todayDate) totalCompletedDays += 1;
  }

  const countBack = (start: string): number => {
    let count = 0;
    let cursor = start;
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

  const yesterday = shiftDateKey(todayDate, -1);
  let currentStreak = 0;
  if (dateSet.has(todayDate)) {
    currentStreak = countBack(todayDate);
  } else if (dateSet.has(yesterday)) {
    currentStreak = countBack(yesterday);
  }

  return { currentStreak, totalCompletedDays };
}

export function filterAndSortHabits(
  habits: Habit[],
  options: {
    filter: HabitFilterTab;
    query: string;
    sortBy: HabitSortMode;
    streaksById: Record<string, number>;
  }
): Habit[] {
  const normalizedQuery = options.query.trim().toLowerCase();

  const filtered = habits.filter((h) => {
    if (options.filter === 'active' && !h.active) return false;
    if (options.filter === 'paused' && h.active) return false;
    if (options.filter === 'daily' && h.frequency !== 'daily') return false;
    if (options.filter === 'weekly' && h.frequency !== 'weekly') return false;

    if (normalizedQuery) {
      const hay = `${h.name} ${h.category} ${h.description || ''} ${h.target || ''}`.toLowerCase();
      if (!hay.includes(normalizedQuery)) return false;
    }

    return true;
  });

  return filtered.slice().sort((a, b) => {
    // Keep active habits grouped before paused unless sorting strictly by name
    if (options.sortBy !== 'name' && a.active !== b.active) {
      return a.active ? -1 : 1;
    }

    if (options.sortBy === 'streak') {
      const diff = (options.streaksById[b.id] || 0) - (options.streaksById[a.id] || 0);
      if (diff !== 0) return diff;
    }

    if (options.sortBy === 'time') {
      const ta = a.dueTime || '23:59';
      const tb = b.dueTime || '23:59';
      if (ta !== tb) return ta.localeCompare(tb);
    }

    return a.name.localeCompare(b.name);
  });
}

export function getNextStreakMilestone(currentStreak: number): {
  nextTarget: number;
  daysRemaining: number;
  progressPercent: number;
  reachedAll: boolean;
} {
  const safe = Math.max(0, Math.floor(currentStreak));
  const tiers = [7, 15, 30];
  const next = tiers.find((t) => safe < t);

  if (!next) {
    return {
      nextTarget: 30,
      daysRemaining: 0,
      progressPercent: 100,
      reachedAll: true,
    };
  }

  return {
    nextTarget: next,
    daysRemaining: next - safe,
    progressPercent: Math.min(100, Math.round((safe / next) * 100)),
    reachedAll: false,
  };
}
