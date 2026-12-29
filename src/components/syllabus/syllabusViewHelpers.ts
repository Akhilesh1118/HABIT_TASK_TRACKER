import type {
  SyllabusPlan,
  SyllabusSubject,
  SyllabusChapter,
  SyllabusTopic,
  TopicStatus,
  TopicDifficulty,
  TopicRevisionSchedule,
} from '../../types';

export type RevisionDueFilter = 'all' | 'due_today' | 'overdue' | 'upcoming' | 'completed';
export type TopicSortOption = 'order' | 'target_date' | 'created_at';
export type TopicRevisionState = 'overdue' | 'due_today' | 'upcoming' | 'completed' | 'none';

export interface SyllabusFilterState {
  searchQuery: string;
  subjectId: string; // 'all' or subject.id
  chapterId: string; // 'all' or chapter.id
  status: 'all' | TopicStatus;
  difficulty: 'all' | TopicDifficulty;
  revisionDue: RevisionDueFilter;
  sortBy: TopicSortOption;
}

export interface RevisionOverview {
  r1Done: number;
  r2Done: number;
  r3Done: number;
  totalTopics: number;
  totalTopicRevisionsDone: number;
  totalSynced: number;
  dueToday: number;
  overdue: number;
  upcoming: number;
  completedSchedules: number;
}

export type TopicOrderPreferences = Record<string, string[]>;

export const TOPIC_ORDER_STORAGE_KEY = 'syllabus_topic_order_prefs_v1';

export function getTopicOrderKey(planId: string, chapterId: string): string {
  return `${planId}::${chapterId}`;
}

export function loadTopicOrderPreferences(): TopicOrderPreferences {
  if (typeof window === 'undefined' || !window.localStorage) return {};
  try {
    const raw = window.localStorage.getItem(TOPIC_ORDER_STORAGE_KEY);
    if (!raw) return {};
    const parsed = JSON.parse(raw);
    if (!parsed || typeof parsed !== 'object' || Array.isArray(parsed)) return {};
    const clean: TopicOrderPreferences = {};
    for (const [k, v] of Object.entries(parsed)) {
      if (Array.isArray(v)) {
        clean[k] = v.filter((id): id is string => typeof id === 'string');
      }
    }
    return clean;
  } catch {
    return {};
  }
}

export function saveTopicOrderPreferences(prefs: TopicOrderPreferences): void {
  if (typeof window === 'undefined' || !window.localStorage) return;
  try {
    window.localStorage.setItem(TOPIC_ORDER_STORAGE_KEY, JSON.stringify(prefs));
  } catch {
    // Ignore storage quota errors — UI state stays valid for the current session.
  }
}

export function formatStudyMinutes(mins: number): string {
  const safe = Math.max(0, Math.round(mins || 0));
  const h = Math.floor(safe / 60);
  const m = safe % 60;
  if (h > 0) return m > 0 ? `${h}h ${m}m` : `${h}h`;
  return `${m}m`;
}

export function formatShortDate(dateStr?: string): string {
  if (!dateStr) return '';
  const parts = dateStr.split('-');
  if (parts.length !== 3) return dateStr;
  const year = Number(parts[0]);
  const month = Number(parts[1]);
  const day = Number(parts[2]);
  if (!year || !month || !day) return dateStr;
  const months = ['Jan', 'Feb', 'Mar', 'Apr', 'May', 'Jun', 'Jul', 'Aug', 'Sep', 'Oct', 'Nov', 'Dec'];
  return `${day} ${months[month - 1] || ''}`.trim();
}

export interface StatusMeta {
  label: string;
  shortLabel: string;
  dotClass: string;
  textClass: string;
  selectClass: string;
}

export function getStatusMeta(status: TopicStatus): StatusMeta {
  switch (status) {
    case 'completed':
      return {
        label: 'Completed',
        shortLabel: 'Done',
        dotClass: 'bg-emerald-500',
        textClass: 'text-emerald-700 dark:text-emerald-400',
        selectClass:
          'text-emerald-700 dark:text-emerald-300 bg-emerald-50 dark:bg-emerald-950/50 border-emerald-200 dark:border-emerald-800/80',
      };
    case 'in_progress':
      return {
        label: 'In Progress',
        shortLabel: 'Active',
        dotClass: 'bg-sky-500',
        textClass: 'text-sky-700 dark:text-sky-400',
        selectClass:
          'text-sky-700 dark:text-sky-300 bg-sky-50 dark:bg-sky-950/50 border-sky-200 dark:border-sky-800/80',
      };
    case 'needs_revision':
      return {
        label: 'Needs Revision',
        shortLabel: 'Revise',
        dotClass: 'bg-amber-500',
        textClass: 'text-amber-700 dark:text-amber-400',
        selectClass:
          'text-amber-700 dark:text-amber-300 bg-amber-50 dark:bg-amber-950/50 border-amber-200 dark:border-amber-800/80',
      };
    case 'not_started':
    default:
      return {
        label: 'Not Started',
        shortLabel: 'Pending',
        dotClass: 'bg-stone-300 dark:bg-stone-600',
        textClass: 'text-stone-600 dark:text-stone-400',
        selectClass:
          'text-stone-600 dark:text-stone-300 bg-stone-50 dark:bg-stone-800/80 border-stone-200 dark:border-stone-700',
      };
  }
}

export interface DifficultyMeta {
  label: string;
  textClass: string;
}

export function getDifficultyMeta(difficulty: TopicDifficulty): DifficultyMeta {
  switch (difficulty) {
    case 'hard':
      return { label: 'Hard', textClass: 'text-rose-600 dark:text-rose-400' };
    case 'medium':
      return { label: 'Medium', textClass: 'text-amber-700 dark:text-amber-400' };
    case 'easy':
    default:
      return { label: 'Easy', textClass: 'text-emerald-700 dark:text-emerald-400' };
  }
}

export function findLinkedRevision(
  topic: SyllabusTopic,
  subjectName: string,
  revisionSchedules: TopicRevisionSchedule[]
): TopicRevisionSchedule | undefined {
  const byId = revisionSchedules.find((r) => r.syllabusTopicId === topic.id);
  if (byId) return byId;
  const subNorm = subjectName.trim().toLowerCase();
  const topNorm = topic.name.trim().toLowerCase();
  return revisionSchedules.find(
    (r) =>
      r.subject.trim().toLowerCase() === subNorm &&
      r.topic.trim().toLowerCase() === topNorm
  );
}

export function getTopicRevisionState(
  topic: SyllabusTopic,
  linkedRevision: TopicRevisionSchedule | undefined,
  todayDate: string
): TopicRevisionState {
  if (linkedRevision) {
    if (linkedRevision.status === 'completed' || !linkedRevision.nextRevisionDate) {
      return linkedRevision.status === 'completed' || linkedRevision.totalRevisionsCompleted > 0
        ? 'completed'
        : 'none';
    }
    if (linkedRevision.nextRevisionDate < todayDate) return 'overdue';
    if (linkedRevision.nextRevisionDate === todayDate) return 'due_today';
    return 'upcoming';
  }

  if (topic.nextRevisionDate) {
    if (topic.nextRevisionDate < todayDate) return 'overdue';
    if (topic.nextRevisionDate === todayDate) return 'due_today';
    return 'upcoming';
  }

  if (topic.revision1?.completed && topic.revision2?.completed && topic.revision3?.completed) {
    return 'completed';
  }

  return 'none';
}

export function computeRevisionOverview(
  plan: SyllabusPlan | null,
  revisionSchedules: TopicRevisionSchedule[],
  todayDate: string
): RevisionOverview {
  const overview: RevisionOverview = {
    r1Done: 0,
    r2Done: 0,
    r3Done: 0,
    totalTopics: 0,
    totalTopicRevisionsDone: 0,
    totalSynced: 0,
    dueToday: 0,
    overdue: 0,
    upcoming: 0,
    completedSchedules: 0,
  };

  if (!plan) return overview;

  const seenScheduleIds = new Set<string>();

  for (const subject of plan.subjects || []) {
    for (const chapter of subject.chapters || []) {
      for (const topic of chapter.topics || []) {
        overview.totalTopics += 1;
        if (topic.revision1?.completed) overview.r1Done += 1;
        if (topic.revision2?.completed) overview.r2Done += 1;
        if (topic.revision3?.completed) overview.r3Done += 1;

        const linked = findLinkedRevision(topic, subject.name, revisionSchedules);
        if (linked) {
          overview.totalSynced += 1;
          seenScheduleIds.add(linked.id);
        }

        const state = getTopicRevisionState(topic, linked, todayDate);
        if (state === 'overdue') overview.overdue += 1;
        else if (state === 'due_today') overview.dueToday += 1;
        else if (state === 'upcoming') overview.upcoming += 1;
        else if (state === 'completed') overview.completedSchedules += 1;
      }
    }
  }

  overview.totalTopicRevisionsDone = overview.r1Done + overview.r2Done + overview.r3Done;

  // Include any unlinked schedules belonging to this plan so counts stay faithful to Revision Queue
  for (const sched of revisionSchedules) {
    if (seenScheduleIds.has(sched.id)) continue;
    if (sched.syllabusPlanId && sched.syllabusPlanId === plan.id) {
      overview.totalSynced += 1;
      if (sched.status === 'completed') {
        overview.completedSchedules += 1;
      } else if (sched.nextRevisionDate) {
        if (sched.nextRevisionDate < todayDate) overview.overdue += 1;
        else if (sched.nextRevisionDate === todayDate) overview.dueToday += 1;
        else overview.upcoming += 1;
      }
    }
  }

  return overview;
}

export function applyTopicOrderPreference(
  topics: SyllabusTopic[],
  orderedIds?: string[]
): SyllabusTopic[] {
  if (!orderedIds || orderedIds.length === 0 || topics.length <= 1) {
    return [...topics];
  }
  const indexById = new Map<string, number>();
  orderedIds.forEach((id, idx) => {
    if (!indexById.has(id)) {
      indexById.set(id, idx);
    }
  });
  return [...topics].sort((a, b) => {
    const idxA = indexById.has(a.id) ? indexById.get(a.id)! : Number.MAX_SAFE_INTEGER;
    const idxB = indexById.has(b.id) ? indexById.get(b.id)! : Number.MAX_SAFE_INTEGER;
    return idxA - idxB;
  });
}

export function reorderTopicsInList(
  topics: SyllabusTopic[],
  sourceTopicId: string,
  targetTopicId: string
): SyllabusTopic[] {
  if (sourceTopicId === targetTopicId) return [...topics];
  const sourceIndex = topics.findIndex((t) => t.id === sourceTopicId);
  const targetIndex = topics.findIndex((t) => t.id === targetTopicId);
  if (sourceIndex === -1 || targetIndex === -1) return [...topics];
  const next = [...topics];
  const [moved] = next.splice(sourceIndex, 1);
  next.splice(targetIndex, 0, moved);
  return next;
}

export function hasActiveSyllabusFilters(filters: SyllabusFilterState): boolean {
  return Boolean(
    filters.searchQuery.trim() ||
      filters.subjectId !== 'all' ||
      filters.chapterId !== 'all' ||
      filters.status !== 'all' ||
      filters.difficulty !== 'all' ||
      filters.revisionDue !== 'all' ||
      filters.sortBy !== 'order'
  );
}

export function filterAndSortSubjects(
  subjects: SyllabusSubject[],
  planId: string,
  filters: SyllabusFilterState,
  revisionSchedules: TopicRevisionSchedule[],
  todayDate: string,
  topicOrderPrefs: TopicOrderPreferences = {}
): SyllabusSubject[] {
  const query = filters.searchQuery.toLowerCase().trim();
  const isFilteringTopics = Boolean(
    query ||
      filters.status !== 'all' ||
      filters.difficulty !== 'all' ||
      filters.revisionDue !== 'all'
  );

  const result: SyllabusSubject[] = [];

  for (const sub of subjects) {
    if (filters.subjectId !== 'all' && sub.id !== filters.subjectId) {
      continue;
    }

    const matchingChapters: SyllabusChapter[] = [];

    for (const chap of sub.chapters || []) {
      if (filters.chapterId !== 'all' && chap.id !== filters.chapterId) {
        continue;
      }

      const orderedTopics = applyTopicOrderPreference(
        chap.topics || [],
        topicOrderPrefs[getTopicOrderKey(planId, chap.id)]
      );

      let matchingTopics = orderedTopics.filter((top) => {
        if (query) {
          const hit =
            top.name.toLowerCase().includes(query) ||
            (top.notes || '').toLowerCase().includes(query) ||
            (top.subtopics || []).some((st) => st.toLowerCase().includes(query)) ||
            chap.name.toLowerCase().includes(query) ||
            sub.name.toLowerCase().includes(query);
          if (!hit) return false;
        }

        if (filters.status !== 'all' && top.status !== filters.status) {
          return false;
        }

        if (filters.difficulty !== 'all' && top.difficulty !== filters.difficulty) {
          return false;
        }

        if (filters.revisionDue !== 'all') {
          const linked = findLinkedRevision(top, sub.name, revisionSchedules);
          const state = getTopicRevisionState(top, linked, todayDate);
          if (state !== filters.revisionDue) {
            return false;
          }
        }

        return true;
      });

      if (filters.sortBy === 'target_date') {
        matchingTopics = [...matchingTopics].sort((a, b) => {
          if (!a.targetDate && !b.targetDate) return 0;
          if (!a.targetDate) return 1;
          if (!b.targetDate) return -1;
          return a.targetDate.localeCompare(b.targetDate);
        });
      } else if (filters.sortBy === 'created_at') {
        matchingTopics = [...matchingTopics].sort((a, b) =>
          (b.createdAt || '').localeCompare(a.createdAt || '')
        );
      }

      if (!isFilteringTopics || matchingTopics.length > 0 || (query && chap.name.toLowerCase().includes(query))) {
        matchingChapters.push({ ...chap, topics: matchingTopics });
      }
    }

    if (
      !isFilteringTopics ||
      matchingChapters.length > 0 ||
      (query && sub.name.toLowerCase().includes(query))
    ) {
      result.push({ ...sub, chapters: matchingChapters });
    }
  }

  return result;
}
