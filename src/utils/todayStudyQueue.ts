import type {
  DailySummaryItem,
  MockTestRecord,
  RevisionStep,
  SyllabusPlan,
  SyllabusTopic,
  TaskCategory,
  TopicDifficulty,
  TopicRevisionSchedule,
  TopicStatus,
} from '../types';
import { diffDateKeysInDays } from './studyLoopAnalytics';
import {
  buildSubjectWeakAreas,
  resolveActiveExamPlan,
  type SubjectWeakAreaInsight,
} from './todayExecution';

export interface DueRevisionQueueItem {
  id: string;
  scheduleId: string;
  stepIndex: number;
  dayOffset: number;
  label: string;
  subject: string;
  topic: string;
  scheduledDate: string;
  overdueDays: number;
  isOverdue: boolean;
  isScheduledToday: boolean;
  linkedTaskId: string | null;
  linkedTaskCompleted: boolean;
  syllabusPlanId?: string;
  syllabusTopicId?: string;
  suggestedMinutes: number;
  focusItem: DailySummaryItem;
}

export interface RecommendedTopicQueueItem {
  id: string;
  source: 'mock_weak_area' | 'syllabus_next';
  subjectLabel: string;
  studySubject: string;
  accuracyPercent: number | null;
  weakStatus: SubjectWeakAreaInsight['status'] | null;
  weakStatusLabel: SubjectWeakAreaInsight['statusLabel'] | null;
  trendDelta: number | null;
  matchReason: string;
  isLinkedToSyllabus: boolean;
  planId?: string;
  planTitle?: string;
  subjectId?: string;
  subjectName?: string;
  chapterId?: string;
  chapterName?: string;
  topicId?: string;
  topicName?: string;
  topicStatus?: TopicStatus;
  difficulty?: TopicDifficulty;
  alreadyScheduledToday: boolean;
  linkedTaskId: string | null;
  linkedTaskCompleted: boolean;
  suggestedMinutes: number;
  focusItem: DailySummaryItem;
}

export interface WeakAreaActionItem extends SubjectWeakAreaInsight {
  matchedPlanId?: string;
  matchedPlanTitle?: string;
  matchedSubjectName?: string;
  matchedChapterName?: string;
  matchedTopicId?: string;
  matchedTopicName?: string;
  matchedTopicStatus?: TopicStatus;
  alreadyScheduledToday: boolean;
  linkedTaskId: string | null;
  linkedTaskCompleted: boolean;
  suggestedMinutes: number;
  focusItem: DailySummaryItem;
}

interface CandidateSyllabusTopic {
  planId: string;
  planTitle: string;
  subjectId: string;
  subjectName: string;
  chapterId: string;
  chapterName: string;
  topic: SyllabusTopic;
  subjectOrder: number;
  chapterOrder: number;
  topicOrder: number;
  isActivePlan: boolean;
}

const SUBJECT_ALIAS_GROUPS: string[][] = [
  ['quant', 'quantitative aptitude', 'quantitative', 'maths', 'math', 'mathematics', 'arithmetic', 'algebra', 'geometry'],
  ['reasoning', 'general intelligence', 'general intelligence & reasoning', 'mental ability', 'logical reasoning', 'gi'],
  ['english', 'english comprehension', 'english language', 'verbal', 'grammar', 'vocabulary'],
  ['gk', 'ga', 'gs', 'general awareness', 'general knowledge', 'general studies', 'static gk', 'current affairs'],
];

const TOPIC_STATUS_PRIORITY: Record<TopicStatus, number> = {
  needs_revision: 0,
  in_progress: 1,
  not_started: 2,
  completed: 99,
};

function normalizeText(value: string | undefined | null): string {
  return String(value || '')
    .toLowerCase()
    .replace(/&/g, ' and ')
    .replace(/[^a-z0-9]+/g, ' ')
    .trim();
}

function getAliasGroupIndex(normalized: string): number {
  if (!normalized) return -1;
  return SUBJECT_ALIAS_GROUPS.findIndex((group) =>
    group.some((alias) => {
      const nAlias = normalizeText(alias);
      return (
        normalized === nAlias ||
        normalized.startsWith(`${nAlias} `) ||
        normalized.endsWith(` ${nAlias}`) ||
        normalized.includes(` ${nAlias} `)
      );
    })
  );
}

/**
 * Matches a mock test subject key/label to a syllabus subject name using
 * normalized alias groups so "Quant" matches "Quantitative Aptitude" and "GK"
 * matches "General Awareness" / "General Studies".
 */
export function matchMockSubjectToSyllabusSubject(
  mockStudySubject: string,
  mockLabel: string,
  syllabusSubjectName: string
): boolean {
  const nSub = normalizeText(syllabusSubjectName);
  const nMock = normalizeText(mockStudySubject);
  const nLabel = normalizeText(mockLabel);
  if (!nSub) return false;

  if (nMock && (nSub === nMock || nSub.includes(nMock) || nMock.includes(nSub))) {
    return true;
  }
  if (nLabel && (nSub === nLabel || nSub.includes(nLabel) || nLabel.includes(nSub))) {
    return true;
  }

  const subGroup = getAliasGroupIndex(nSub);
  if (subGroup !== -1) {
    const mockGroup = getAliasGroupIndex(nMock);
    const labelGroup = getAliasGroupIndex(nLabel);
    if (mockGroup === subGroup || labelGroup === subGroup) {
      return true;
    }
  }
  return false;
}

/**
 * Resolves the best matching user category for a study subject, falling back gracefully.
 */
export function resolveStudyTaskCategory(
  studySubject: string,
  userCategories: Array<{ id: string; name: string; icon?: string }> = []
): TaskCategory {
  const nSub = normalizeText(studySubject);
  const direct = userCategories.find((c) => {
    const nCat = normalizeText(c.name);
    return nSub && nCat && (nCat.includes(nSub) || nSub.includes(nCat));
  });
  if (direct) return direct.name as TaskCategory;

  const subGroup = getAliasGroupIndex(nSub);
  if (subGroup !== -1) {
    const grouped = userCategories.find((c) => getAliasGroupIndex(normalizeText(c.name)) === subGroup);
    if (grouped) return grouped.name as TaskCategory;
  }

  const examCategory = userCategories.find((c) => {
    const nCat = normalizeText(c.name);
    return nCat.includes('ssc') || nCat.includes('exam') || nCat.includes('study') || nCat.includes('learning');
  });
  return (examCategory?.name || userCategories[0]?.name || 'Personal Learning') as TaskCategory;
}

/**
 * Finds an existing Today non-revision task linked to a specific syllabus topic.
 */
export function findScheduledTodayTaskForTopic(
  existingItems: DailySummaryItem[],
  topicId: string | undefined | null
): DailySummaryItem | null {
  if (!topicId || !Array.isArray(existingItems)) return null;
  return (
    existingItems.find(
      (item) =>
        item &&
        !item.isHabit &&
        !item.isRevisionTask &&
        item.syllabusTopicId === topicId
    ) || null
  );
}

/**
 * Finds an existing Today revision task linked to a specific revision schedule step.
 */
export function findScheduledTodayRevisionTask(
  existingItems: DailySummaryItem[],
  scheduleId: string,
  stepIndex: number
): DailySummaryItem | null {
  if (!scheduleId || !Array.isArray(existingItems)) return null;
  const deterministicId = `rev_task_${scheduleId}_step_${stepIndex}`;
  return (
    existingItems.find(
      (item) =>
        item &&
        !item.isHabit &&
        (item.id === deterministicId ||
          (item.isRevisionTask &&
            item.revisionScheduleId === scheduleId &&
            item.revisionStepIndex === stepIndex))
    ) || null
  );
}

/**
 * Finds an existing Today non-revision task corresponding to a mock weak area,
 * checking linked syllabusTopicId first, then practice task title / studySubject match.
 */
export function findScheduledTodayTaskForWeakSubject(
  existingItems: DailySummaryItem[],
  studySubject: string,
  label: string,
  matchedTopicId?: string
): DailySummaryItem | null {
  if (!Array.isArray(existingItems)) return null;

  if (matchedTopicId) {
    const linked = findScheduledTodayTaskForTopic(existingItems, matchedTopicId);
    if (linked) return linked;
  }

  const nLabel = normalizeText(label);
  const nSubject = normalizeText(studySubject);
  const targetPracticeTitle = nLabel ? `practice ${nLabel}` : '';

  return (
    existingItems.find((item) => {
      if (!item || item.isHabit || item.isRevisionTask) return false;
      const nTitle = normalizeText(item.title);
      if (targetPracticeTitle && nTitle === targetPracticeTitle) return true;
      if (item.isStudySession && item.studySubject) {
        const itemSub = normalizeText(item.studySubject);
        const matchesSub =
          (nSubject && itemSub === nSubject) ||
          (nLabel && itemSub === nLabel) ||
          matchMockSubjectToSyllabusSubject(studySubject, label, item.studySubject);
        if (matchesSub && nTitle.includes('practice')) return true;
      }
      return false;
    }) || null
  );
}

/**
 * Flattens syllabus plans into ordered topic candidates, prioritizing the active plan first.
 */
function flattenIncompleteSyllabusTopics(
  syllabusPlans: SyllabusPlan[]
): CandidateSyllabusTopic[] {
  if (!Array.isArray(syllabusPlans) || syllabusPlans.length === 0) return [];
  const activePlan = resolveActiveExamPlan(syllabusPlans);
  const orderedPlans = [...syllabusPlans].sort((a, b) => {
    const aActive = a.id === activePlan?.id ? 0 : 1;
    const bActive = b.id === activePlan?.id ? 0 : 1;
    if (aActive !== bActive) return aActive - bActive;
    return (a.createdAt || '').localeCompare(b.createdAt || '');
  });

  const candidates: CandidateSyllabusTopic[] = [];
  for (const plan of orderedPlans) {
    const subjects = [...(plan.subjects || [])].sort((a, b) => (a.order ?? 0) - (b.order ?? 0));
    for (const subject of subjects) {
      const chapters = [...(subject.chapters || [])].sort((a, b) => (a.order ?? 0) - (b.order ?? 0));
      for (const chapter of chapters) {
        const topics = chapter.topics || [];
        topics.forEach((topic, topicOrder) => {
          if (!topic || topic.status === 'completed') return;
          candidates.push({
            planId: plan.id,
            planTitle: plan.title,
            subjectId: subject.id,
            subjectName: subject.name,
            chapterId: chapter.id,
            chapterName: chapter.name,
            topic,
            subjectOrder: subject.order ?? 0,
            chapterOrder: chapter.order ?? 0,
            topicOrder,
            isActivePlan: plan.id === activePlan?.id,
          });
        });
      }
    }
  }
  return candidates;
}

function pickBestTopicForSection(
  candidates: CandidateSyllabusTopic[],
  studySubject: string,
  label: string,
  usedTopicIds: Set<string>,
  existingItems: DailySummaryItem[]
): CandidateSyllabusTopic | null {
  const matching = candidates.filter(
    (c) =>
      !usedTopicIds.has(c.topic.id) &&
      matchMockSubjectToSyllabusSubject(studySubject, label, c.subjectName)
  );
  if (matching.length === 0) return null;

  matching.sort((a, b) => {
    // Prefer active exam plan first
    if (a.isActivePlan !== b.isActivePlan) return a.isActivePlan ? -1 : 1;
    // Prefer topics already scheduled today so cards stay stable after clicking Add
    const aScheduled = findScheduledTodayTaskForTopic(existingItems, a.topic.id) ? 0 : 1;
    const bScheduled = findScheduledTodayTaskForTopic(existingItems, b.topic.id) ? 0 : 1;
    if (aScheduled !== bScheduled) return aScheduled - bScheduled;
    // Prefer needs_revision > in_progress > not_started
    const statusDiff =
      (TOPIC_STATUS_PRIORITY[a.topic.status] ?? 5) -
      (TOPIC_STATUS_PRIORITY[b.topic.status] ?? 5);
    if (statusDiff !== 0) return statusDiff;
    // Prefer earlier targetDate if set
    const aDate = a.topic.targetDate || '9999-12-31';
    const bDate = b.topic.targetDate || '9999-12-31';
    if (aDate !== bDate) return aDate.localeCompare(bDate);
    if (a.chapterOrder !== b.chapterOrder) return a.chapterOrder - b.chapterOrder;
    return a.topicOrder - b.topicOrder;
  });

  return matching[0] || null;
}

function buildRevisionFocusItem(
  schedule: TopicRevisionSchedule,
  step: RevisionStep,
  linkedTask: DailySummaryItem | null,
  category: TaskCategory
): DailySummaryItem {
  if (linkedTask) {
    return {
      ...linkedTask,
      isRevisionTask: true,
      revisionScheduleId: linkedTask.revisionScheduleId || schedule.id,
      revisionStepIndex:
        typeof linkedTask.revisionStepIndex === 'number'
          ? linkedTask.revisionStepIndex
          : step.stepIndex,
      revisionDayOffset: linkedTask.revisionDayOffset ?? step.dayOffset,
      revisionTopic: linkedTask.revisionTopic || schedule.topic,
      revisionSubject: linkedTask.revisionSubject || schedule.subject,
      studySubject: linkedTask.studySubject || schedule.subject,
      studyTopic: linkedTask.studyTopic || schedule.topic,
      syllabusTopicId: linkedTask.syllabusTopicId || schedule.syllabusTopicId,
      syllabusPlanId: linkedTask.syllabusPlanId || schedule.syllabusPlanId,
    };
  }

  return {
    id: step.taskId || `rev_task_${schedule.id}_step_${step.stepIndex}`,
    title: `Revise: ${schedule.topic} (${step.label})`,
    category,
    completed: false,
    scheduledDate: step.scheduledDate,
    dueDate: step.scheduledDate,
    isHabit: false,
    isStudySession: true,
    studySubject: schedule.subject,
    studyTopic: schedule.topic,
    studyDurationMinutes: 30,
    duration: '30m',
    syllabusTopicId: schedule.syllabusTopicId,
    syllabusPlanId: schedule.syllabusPlanId,
    isRevisionTask: true,
    revisionScheduleId: schedule.id,
    revisionStepIndex: step.stepIndex,
    revisionDayOffset: step.dayOffset,
    revisionTopic: schedule.topic,
    revisionSubject: schedule.subject,
  };
}

/**
 * Returns overdue and due-today incomplete spaced revision steps sorted
 * oldest-overdue first, enriched with live Today task linkage.
 */
export function buildDueRevisionQueue(params: {
  revisionSchedules: TopicRevisionSchedule[];
  todayDate: string;
  existingItems: DailySummaryItem[];
  userCategories?: Array<{ id: string; name: string; icon?: string }>;
}): DueRevisionQueueItem[] {
  const { revisionSchedules, todayDate, existingItems, userCategories = [] } = params;
  if (!Array.isArray(revisionSchedules) || !todayDate) return [];

  const queue: DueRevisionQueueItem[] = [];

  for (const schedule of revisionSchedules) {
    if (!schedule || schedule.status !== 'active') continue;
    const steps = schedule.steps || [];

    for (const step of steps) {
      if (!step || step.completed) continue;
      if (!step.scheduledDate || step.scheduledDate > todayDate) continue;

      const overdueDays = Math.max(0, diffDateKeysInDays(step.scheduledDate, todayDate));
      const linkedTask = findScheduledTodayRevisionTask(existingItems, schedule.id, step.stepIndex);
      const category = resolveStudyTaskCategory(schedule.subject, userCategories);

      queue.push({
        id: `${schedule.id}_step_${step.stepIndex}`,
        scheduleId: schedule.id,
        stepIndex: step.stepIndex,
        dayOffset: step.dayOffset,
        label: step.label,
        subject: schedule.subject,
        topic: schedule.topic,
        scheduledDate: step.scheduledDate,
        overdueDays,
        isOverdue: overdueDays > 0,
        isScheduledToday: Boolean(linkedTask),
        linkedTaskId: linkedTask?.id || null,
        linkedTaskCompleted: Boolean(linkedTask?.completed),
        syllabusPlanId: schedule.syllabusPlanId,
        syllabusTopicId: schedule.syllabusTopicId,
        suggestedMinutes: 30,
        focusItem: buildRevisionFocusItem(schedule, step, linkedTask, category),
      });
    }
  }

  return queue.sort((a, b) => {
    // Oldest overdue first, then due today
    if (a.overdueDays !== b.overdueDays) return b.overdueDays - a.overdueDays;
    // Unscheduled first so actionable items stay at top
    if (a.isScheduledToday !== b.isScheduledToday) return a.isScheduledToday ? 1 : -1;
    const subjCmp = a.subject.localeCompare(b.subject);
    if (subjCmp !== 0) return subjCmp;
    return a.topic.localeCompare(b.topic);
  });
}

/**
 * Enriches mock test weak areas with live next-topic syllabus links and live
 * duplicate-for-today detection against today's tasks.
 */
export function buildWeakAreaLinks(params: {
  mockTests: MockTestRecord[];
  syllabusPlans: SyllabusPlan[];
  todayDate: string;
  existingItems: DailySummaryItem[];
  userCategories?: Array<{ id: string; name: string; icon?: string }>;
}): WeakAreaActionItem[] {
  const { mockTests, syllabusPlans, todayDate, existingItems, userCategories = [] } = params;
  const subjects = buildSubjectWeakAreas(mockTests);
  if (subjects.length === 0) return [];

  const candidates = flattenIncompleteSyllabusTopics(syllabusPlans);
  const usedTopicIds = new Set<string>();

  return subjects.map((subject) => {
    const matched = pickBestTopicForSection(
      candidates,
      subject.studySubject,
      subject.label,
      usedTopicIds,
      existingItems
    );
    if (matched) usedTopicIds.add(matched.topic.id);

    const linkedTask = findScheduledTodayTaskForWeakSubject(
      existingItems,
      subject.studySubject,
      subject.label,
      matched?.topic.id
    );
    const category = resolveStudyTaskCategory(subject.studySubject, userCategories);
    const suggestedMinutes =
      subject.status === 'weak' || subject.status === 'focus' ? 45 : 30;

    const focusItem: DailySummaryItem = linkedTask
      ? {
          ...linkedTask,
          studySubject: linkedTask.studySubject || subject.studySubject,
          syllabusTopicId: linkedTask.syllabusTopicId || matched?.topic.id,
          syllabusPlanId: linkedTask.syllabusPlanId || matched?.planId,
        }
      : {
          id: matched
            ? `quick_topic_${matched.topic.id}`
            : `quick_weak_${subject.key}`,
          title: matched
            ? `Study ${matched.topic.name} (${matched.subjectName})`
            : `Practice: ${subject.label}`,
          category,
          completed: false,
          scheduledDate: todayDate,
          dueDate: todayDate,
          duration: `${suggestedMinutes}m`,
          isHabit: false,
          isStudySession: true,
          studySubject: matched?.subjectName || subject.studySubject,
          studyTopic: matched?.topic.name || `${subject.label} Weak-Area Drill`,
          studyDurationMinutes: suggestedMinutes,
          ...(matched
            ? {
                syllabusTopicId: matched.topic.id,
                syllabusPlanId: matched.planId,
                isSyllabusBacked: true,
              }
            : {}),
        };

    return {
      ...subject,
      matchedPlanId: matched?.planId,
      matchedPlanTitle: matched?.planTitle,
      matchedSubjectName: matched?.subjectName,
      matchedChapterName: matched?.chapterName,
      matchedTopicId: matched?.topic.id,
      matchedTopicName: matched?.topic.name,
      matchedTopicStatus: matched?.topic.status,
      alreadyScheduledToday: Boolean(linkedTask),
      linkedTaskId: linkedTask?.id || null,
      linkedTaskCompleted: Boolean(linkedTask?.completed),
      suggestedMinutes,
      focusItem,
    };
  });
}

/**
 * Builds an action-first Recommended Next study queue combining weak mock areas
 * linked to real incomplete syllabus topics, followed by next active syllabus topics.
 */
export function buildRecommendedWeakTopics(params: {
  mockTests: MockTestRecord[];
  syllabusPlans: SyllabusPlan[];
  todayDate: string;
  existingItems: DailySummaryItem[];
  userCategories?: Array<{ id: string; name: string; icon?: string }>;
  maxItems?: number;
}): RecommendedTopicQueueItem[] {
  const {
    mockTests,
    syllabusPlans,
    todayDate,
    existingItems,
    userCategories = [],
    maxItems = 6,
  } = params;

  const result: RecommendedTopicQueueItem[] = [];
  const usedTopicIds = new Set<string>();

  // 1. Prioritize weak/focus mock subjects matched to incomplete syllabus topics
  const weakLinks = buildWeakAreaLinks({
    mockTests,
    syllabusPlans,
    todayDate,
    existingItems,
    userCategories,
  });

  for (const area of weakLinks) {
    if (result.length >= maxItems) break;
    // Focus suggestions on weak/focus areas first, or strong if no syllabus fallback exists
    if (area.status === 'strong' && weakLinks.some((w) => w.status !== 'strong')) {
      continue;
    }
    if (area.matchedTopicId) usedTopicIds.add(area.matchedTopicId);

    const trendNote =
      area.trendDelta !== null && area.trendDelta !== 0
        ? ` (${area.trendDelta > 0 ? '+' : ''}${area.trendDelta})`
        : '';

    result.push({
      id: area.matchedTopicId
        ? `rec_mock_${area.matchedTopicId}`
        : `rec_mock_unlinked_${area.key}`,
      source: 'mock_weak_area',
      subjectLabel: area.matchedSubjectName || area.label,
      studySubject: area.studySubject,
      accuracyPercent: area.percentage,
      weakStatus: area.status,
      weakStatusLabel: area.statusLabel,
      trendDelta: area.trendDelta,
      matchReason: `${area.percentage}% mock avg${trendNote} · ${area.statusLabel}`,
      isLinkedToSyllabus: Boolean(area.matchedTopicId),
      planId: area.matchedPlanId,
      planTitle: area.matchedPlanTitle,
      subjectName: area.matchedSubjectName,
      chapterName: area.matchedChapterName,
      topicId: area.matchedTopicId,
      topicName: area.matchedTopicName,
      topicStatus: area.matchedTopicStatus,
      alreadyScheduledToday: area.alreadyScheduledToday,
      linkedTaskId: area.linkedTaskId,
      linkedTaskCompleted: area.linkedTaskCompleted,
      suggestedMinutes: area.suggestedMinutes,
      focusItem: area.focusItem,
    });
  }

  // 2. Fill remaining slots with next incomplete syllabus topics from the active plan
  if (result.length < maxItems) {
    const remainingCandidates = flattenIncompleteSyllabusTopics(syllabusPlans).filter(
      (c) => !usedTopicIds.has(c.topic.id)
    );

    remainingCandidates.sort((a, b) => {
      if (a.isActivePlan !== b.isActivePlan) return a.isActivePlan ? -1 : 1;
      const aDue = a.topic.targetDate && a.topic.targetDate <= todayDate ? 0 : 1;
      const bDue = b.topic.targetDate && b.topic.targetDate <= todayDate ? 0 : 1;
      if (aDue !== bDue) return aDue - bDue;
      const statusDiff =
        (TOPIC_STATUS_PRIORITY[a.topic.status] ?? 5) -
        (TOPIC_STATUS_PRIORITY[b.topic.status] ?? 5);
      if (statusDiff !== 0) return statusDiff;
      if (a.subjectOrder !== b.subjectOrder) return a.subjectOrder - b.subjectOrder;
      if (a.chapterOrder !== b.chapterOrder) return a.chapterOrder - b.chapterOrder;
      return a.topicOrder - b.topicOrder;
    });

    for (const candidate of remainingCandidates) {
      if (result.length >= maxItems) break;
      usedTopicIds.add(candidate.topic.id);

      const linkedTask = findScheduledTodayTaskForTopic(existingItems, candidate.topic.id);
      const category = resolveStudyTaskCategory(candidate.subjectName, userCategories);
      const suggestedMinutes = candidate.topic.difficulty === 'hard' ? 60 : 45;
      const matchReason =
        candidate.topic.targetDate && candidate.topic.targetDate < todayDate
          ? `Target passed · ${candidate.topic.targetDate}`
          : candidate.topic.targetDate === todayDate
          ? 'Targeted for today'
          : candidate.topic.status === 'needs_revision'
          ? 'Marked needs revision'
          : candidate.topic.status === 'in_progress'
          ? 'In progress in syllabus'
          : `Next in ${candidate.chapterName}`;

      const focusItem: DailySummaryItem = linkedTask
        ? {
            ...linkedTask,
            syllabusTopicId: linkedTask.syllabusTopicId || candidate.topic.id,
            syllabusPlanId: linkedTask.syllabusPlanId || candidate.planId,
            studySubject: linkedTask.studySubject || candidate.subjectName,
          }
        : {
            id: `quick_topic_${candidate.topic.id}`,
            title: `Study ${candidate.topic.name} (${candidate.subjectName})`,
            category,
            completed: false,
            scheduledDate: todayDate,
            dueDate: todayDate,
            duration: `${suggestedMinutes}m`,
            isHabit: false,
            isStudySession: true,
            studySubject: candidate.subjectName,
            studyTopic: candidate.topic.name,
            studyDurationMinutes: suggestedMinutes,
            syllabusTopicId: candidate.topic.id,
            syllabusPlanId: candidate.planId,
            isSyllabusBacked: true,
          };

      result.push({
        id: `rec_syl_${candidate.topic.id}`,
        source: 'syllabus_next',
        subjectLabel: candidate.subjectName,
        studySubject: candidate.subjectName,
        accuracyPercent: null,
        weakStatus: null,
        weakStatusLabel: null,
        trendDelta: null,
        matchReason,
        isLinkedToSyllabus: true,
        planId: candidate.planId,
        planTitle: candidate.planTitle,
        subjectId: candidate.subjectId,
        subjectName: candidate.subjectName,
        chapterId: candidate.chapterId,
        chapterName: candidate.chapterName,
        topicId: candidate.topic.id,
        topicName: candidate.topic.name,
        topicStatus: candidate.topic.status,
        difficulty: candidate.topic.difficulty,
        alreadyScheduledToday: Boolean(linkedTask),
        linkedTaskId: linkedTask?.id || null,
        linkedTaskCompleted: Boolean(linkedTask?.completed),
        suggestedMinutes,
        focusItem,
      });
    }
  }

  return result;
}
