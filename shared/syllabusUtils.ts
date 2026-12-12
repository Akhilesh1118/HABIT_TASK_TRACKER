import type {
  SyllabusPlan,
  SyllabusSubject,
  SyllabusChapter,
  SyllabusTopic,
  SyllabusStats,
} from '../src/types.ts';

/**
 * Calculates accurate aggregated statistics across a syllabus plan
 */
export function calculateSyllabusStats(plan?: SyllabusPlan | null): SyllabusStats {
  if (!plan || !plan.subjects || plan.subjects.length === 0) {
    return {
      totalSubjects: 0,
      totalChapters: 0,
      totalTopics: 0,
      completedTopics: 0,
      inProgressTopics: 0,
      needsRevisionTopics: 0,
      notStartedTopics: 0,
      pendingTopics: 0,
      completionPercentage: 0,
      totalStudyMinutes: 0,
      totalRevisionsCompleted: 0,
      r1CompletedCount: 0,
      r2CompletedCount: 0,
      r3CompletedCount: 0,
      subjectStats: [],
    };
  }

  let totalChapters = 0;
  let totalTopics = 0;
  let completedTopics = 0;
  let inProgressTopics = 0;
  let needsRevisionTopics = 0;
  let notStartedTopics = 0;
  let totalStudyMinutes = 0;
  let r1CompletedCount = 0;
  let r2CompletedCount = 0;
  let r3CompletedCount = 0;

  const subjectStats: SyllabusStats['subjectStats'] = [];

  for (const subject of plan.subjects) {
    let subChapters = 0;
    let subTopics = 0;
    let subCompleted = 0;
    let subStudyMins = 0;

    for (const chapter of subject.chapters || []) {
      subChapters += 1;
      for (const topic of chapter.topics || []) {
        subTopics += 1;
        subStudyMins += topic.studyTimeMinutes || 0;

        if (topic.status === 'completed') {
          subCompleted += 1;
          completedTopics += 1;
        } else if (topic.status === 'in_progress') {
          inProgressTopics += 1;
        } else if (topic.status === 'needs_revision') {
          needsRevisionTopics += 1;
        } else {
          notStartedTopics += 1;
        }

        if (topic.revision1?.completed) r1CompletedCount += 1;
        if (topic.revision2?.completed) r2CompletedCount += 1;
        if (topic.revision3?.completed) r3CompletedCount += 1;
      }
    }

    totalChapters += subChapters;
    totalTopics += subTopics;
    totalStudyMinutes += subStudyMins;

    const percentage = subTopics > 0 ? Math.round((subCompleted / subTopics) * 100) : 0;
    subjectStats.push({
      subjectId: subject.id,
      subjectName: subject.name,
      icon: subject.icon || '📚',
      color: subject.color || '#10b981',
      totalTopics: subTopics,
      completedTopics: subCompleted,
      percentage,
      studyTimeMinutes: subStudyMins,
    });
  }

  const pendingTopics = totalTopics - completedTopics;
  const completionPercentage = totalTopics > 0 ? Math.round((completedTopics / totalTopics) * 100) : 0;
  const totalRevisionsCompleted = r1CompletedCount + r2CompletedCount + r3CompletedCount;

  // Identify most and least completed subjects
  let mostCompletedSubject: { name: string; percentage: number } | undefined;
  let leastCompletedSubject: { name: string; percentage: number } | undefined;

  if (subjectStats.length > 0) {
    const sorted = [...subjectStats].sort((a, b) => b.percentage - a.percentage);
    mostCompletedSubject = { name: sorted[0].subjectName, percentage: sorted[0].percentage };
    leastCompletedSubject = {
      name: sorted[sorted.length - 1].subjectName,
      percentage: sorted[sorted.length - 1].percentage,
    };
  }

  return {
    totalSubjects: plan.subjects.length,
    totalChapters,
    totalTopics,
    completedTopics,
    inProgressTopics,
    needsRevisionTopics,
    notStartedTopics,
    pendingTopics,
    completionPercentage,
    totalStudyMinutes,
    totalRevisionsCompleted,
    r1CompletedCount,
    r2CompletedCount,
    r3CompletedCount,
    subjectStats,
    mostCompletedSubject,
    leastCompletedSubject,
  };
}

/**
 * Returns topics requiring revision or with pending revisions
 */
export function getTopicsRequiringRevision(plan?: SyllabusPlan | null): Array<{
  subject: SyllabusSubject;
  chapter: SyllabusChapter;
  topic: SyllabusTopic;
  pendingRevisionLabel: string;
}> {
  if (!plan) return [];
  const results: Array<{
    subject: SyllabusSubject;
    chapter: SyllabusChapter;
    topic: SyllabusTopic;
    pendingRevisionLabel: string;
  }> = [];

  for (const subject of plan.subjects || []) {
    for (const chapter of subject.chapters || []) {
      for (const topic of chapter.topics || []) {
        if (topic.status === 'needs_revision') {
          results.push({
            subject,
            chapter,
            topic,
            pendingRevisionLabel: !topic.revision1?.completed
              ? 'R1 Pending'
              : !topic.revision2?.completed
              ? 'R2 Pending'
              : !topic.revision3?.completed
              ? 'R3 Pending'
              : 'Needs Revision Review',
          });
        } else if (topic.status === 'completed') {
          // If completed but revisions pending
          if (!topic.revision1?.completed) {
            results.push({ subject, chapter, topic, pendingRevisionLabel: 'R1 Due' });
          } else if (!topic.revision2?.completed) {
            results.push({ subject, chapter, topic, pendingRevisionLabel: 'R2 Due' });
          } else if (!topic.revision3?.completed) {
            results.push({ subject, chapter, topic, pendingRevisionLabel: 'R3 Due' });
          }
        }
      }
    }
  }

  return results;
}

/**
 * Returns topics planned for today
 */
export function getTodayPlannedTopics(
  plan: SyllabusPlan | null | undefined,
  todayDate: string
): Array<{
  subject: SyllabusSubject;
  chapter: SyllabusChapter;
  topic: SyllabusTopic;
}> {
  if (!plan) return [];
  const results: Array<{
    subject: SyllabusSubject;
    chapter: SyllabusChapter;
    topic: SyllabusTopic;
  }> = [];

  for (const subject of plan.subjects || []) {
    for (const chapter of subject.chapters || []) {
      for (const topic of chapter.topics || []) {
        if (topic.targetDate === todayDate) {
          results.push({ subject, chapter, topic });
        }
      }
    }
  }

  return results;
}

/**
 * Generate a clean ID with a prefix
 */
export function generateSyllabusId(prefix: string): string {
  return `${prefix}_${Date.now()}_${Math.random().toString(36).substring(2, 7)}`;
}

/**
 * Creates a default comprehensive syllabus plan (e.g. SSC CGL Master Syllabus)
 */
export function createDefaultSyllabusPlan(userId: string): SyllabusPlan {
  const now = new Date().toISOString();

  return {
    id: generateSyllabusId('plan'),
    userId,
    title: 'SSC CGL 2026 Comprehensive Syllabus',
    description: 'Tier 1 & Tier 2 complete syllabus with Quantitative Aptitude, Reasoning, English, and General Studies.',
    targetExam: 'SSC CGL',
    examDate: '2026-09-15',
    isDefault: true,
    createdAt: now,
    updatedAt: now,
    subjects: [
      {
        id: generateSyllabusId('subj'),
        name: 'Quantitative Aptitude',
        description: 'Arithmetic & Advanced Mathematics for Tier 1 & 2',
        icon: '📐',
        color: '#10b981', // Emerald
        order: 1,
        chapters: [
          {
            id: generateSyllabusId('chap'),
            name: 'Percentage',
            description: 'Foundational concepts, successive percentage, and calculation shortcuts',
            order: 1,
            topics: [
              {
                id: generateSyllabusId('top'),
                name: 'Basic Concepts & Fraction Conversions',
                status: 'completed',
                difficulty: 'easy',
                notes: 'Remember 1/7 = 14.28%, 1/8 = 12.5%, 1/9 = 11.11%',
                studyTimeMinutes: 45,
                subtopics: ['Fraction to % table', 'Base comparison', 'Multiplication factor'],
                revision1: { completed: true, date: '2026-11-01' },
                revision2: { completed: false },
                revision3: { completed: false },
                lastRevisionDate: '2026-11-01',
                completedAt: '2026-11-01',
                createdAt: now,
                updatedAt: now,
              },
              {
                id: generateSyllabusId('top'),
                name: 'Percentage Increase and Decrease',
                status: 'in_progress',
                difficulty: 'medium',
                notes: 'Focus on net change and expenditure questions',
                studyTimeMinutes: 30,
                subtopics: ['Price-Consumption-Expenditure formula', 'Inverse proportion'],
                revision1: { completed: false },
                revision2: { completed: false },
                revision3: { completed: false },
                createdAt: now,
                updatedAt: now,
              },
              {
                id: generateSyllabusId('top'),
                name: 'Successive Percentage Changes',
                status: 'not_started',
                difficulty: 'medium',
                notes: 'Formula: a + b + ab/100',
                studyTimeMinutes: 0,
                subtopics: ['Area and volume percentage impact', 'Successive discounts'],
                revision1: { completed: false },
                revision2: { completed: false },
                revision3: { completed: false },
                createdAt: now,
                updatedAt: now,
              },
              {
                id: generateSyllabusId('top'),
                name: 'Previous Years Exam Questions',
                status: 'needs_revision',
                difficulty: 'hard',
                notes: 'Tricky questions from CGL 2023 Tier-2',
                studyTimeMinutes: 60,
                subtopics: ['Population growth questions', 'Election votes percentage'],
                revision1: { completed: true, date: '2026-10-28' },
                revision2: { completed: false },
                revision3: { completed: false },
                lastRevisionDate: '2026-10-28',
                createdAt: now,
                updatedAt: now,
              },
            ],
          },
          {
            id: generateSyllabusId('chap'),
            name: 'Profit and Loss',
            description: 'Cost Price, Selling Price, Marked Price, and Dishonest Dealer problems',
            order: 2,
            topics: [
              {
                id: generateSyllabusId('top'),
                name: 'Cost Price & Selling Price Relations',
                status: 'not_started',
                difficulty: 'easy',
                notes: '',
                studyTimeMinutes: 0,
                subtopics: ['Basic formulae', 'Ratio method'],
                revision1: { completed: false },
                revision2: { completed: false },
                revision3: { completed: false },
                createdAt: now,
                updatedAt: now,
              },
              {
                id: generateSyllabusId('top'),
                name: 'Marked Price & Discount Series',
                status: 'not_started',
                difficulty: 'medium',
                notes: '',
                studyTimeMinutes: 0,
                subtopics: ['Equivalent discount', 'Profit with marked price'],
                revision1: { completed: false },
                revision2: { completed: false },
                revision3: { completed: false },
                createdAt: now,
                updatedAt: now,
              },
            ],
          },
          {
            id: generateSyllabusId('chap'),
            name: 'Simple & Compound Interest',
            description: 'SI formulas, CI annual/half-yearly compounding, and difference formulas',
            order: 3,
            topics: [
              {
                id: generateSyllabusId('top'),
                name: 'Simple Interest Core Concepts',
                status: 'not_started',
                difficulty: 'easy',
                notes: '',
                studyTimeMinutes: 0,
                subtopics: ['SI formula', 'Rate and time variations'],
                revision1: { completed: false },
                revision2: { completed: false },
                revision3: { completed: false },
                createdAt: now,
                updatedAt: now,
              },
              {
                id: generateSyllabusId('top'),
                name: 'Compound Interest Tree Method',
                status: 'not_started',
                difficulty: 'medium',
                notes: 'Tree diagram method saves significant calculation time',
                studyTimeMinutes: 0,
                subtopics: ['Tree method', '2-year & 3-year CI-SI difference'],
                revision1: { completed: false },
                revision2: { completed: false },
                revision3: { completed: false },
                createdAt: now,
                updatedAt: now,
              },
            ],
          },
        ],
      },
      {
        id: generateSyllabusId('subj'),
        name: 'General Intelligence & Reasoning',
        description: 'Verbal & Non-Verbal Reasoning, Puzzles, and Analytical Logic',
        icon: '🧩',
        color: '#3b82f6', // Sky Blue
        order: 2,
        chapters: [
          {
            id: generateSyllabusId('chap'),
            name: 'Syllogism',
            description: 'Venn diagram approach and deductive logic',
            order: 1,
            topics: [
              {
                id: generateSyllabusId('top'),
                name: 'Two-Statement Syllogisms',
                status: 'completed',
                difficulty: 'easy',
                notes: 'Rules: All, Some, None, Some Not',
                studyTimeMinutes: 40,
                subtopics: ['Venn diagrams', 'Definite conclusions'],
                revision1: { completed: true, date: '2026-11-02' },
                revision2: { completed: true, date: '2026-11-03' },
                revision3: { completed: false },
                lastRevisionDate: '2026-11-03',
                completedAt: '2026-11-02',
                createdAt: now,
                updatedAt: now,
              },
              {
                id: generateSyllabusId('top'),
                name: 'Possibility Cases & Either-Or Rules',
                status: 'in_progress',
                difficulty: 'hard',
                notes: 'Either-Or conditions: same subject/predicate, complementary pair',
                studyTimeMinutes: 35,
                subtopics: ['Possibility deductions', 'Only a few cases'],
                revision1: { completed: false },
                revision2: { completed: false },
                revision3: { completed: false },
                createdAt: now,
                updatedAt: now,
              },
            ],
          },
          {
            id: generateSyllabusId('chap'),
            name: 'Coding-Decoding',
            description: 'Letter coding, Number coding, and Chinese/Substitution coding',
            order: 2,
            topics: [
              {
                id: generateSyllabusId('top'),
                name: 'Alphabet Numerical Positions & Reverse Values',
                status: 'completed',
                difficulty: 'easy',
                notes: 'EJOTY (5, 10, 15, 20, 25)',
                studyTimeMinutes: 25,
                subtopics: ['A-Z positions', 'Opposite letter pairs (AZ, BY, CX, DW)'],
                revision1: { completed: true, date: '2026-10-30' },
                revision2: { completed: false },
                revision3: { completed: false },
                lastRevisionDate: '2026-10-30',
                completedAt: '2026-10-30',
                createdAt: now,
                updatedAt: now,
              },
            ],
          },
        ],
      },
      {
        id: generateSyllabusId('subj'),
        name: 'English Comprehension',
        description: 'Grammar, Vocabulary, Reading Comprehension, and Sentence Rearrangement',
        icon: '📖',
        color: '#8b5cf6', // Violet
        order: 3,
        chapters: [
          {
            id: generateSyllabusId('chap'),
            name: 'Grammar & Error Spotting',
            description: 'Subject-Verb Agreement, Prepositions, Tenses, and Conditionals',
            order: 1,
            topics: [
              {
                id: generateSyllabusId('top'),
                name: 'Subject-Verb Agreement Master Rules',
                status: 'completed',
                difficulty: 'medium',
                notes: 'Golden rule: either/neither take singular verb unless followed by plural nor/or subject',
                studyTimeMinutes: 50,
                subtopics: ['Collective nouns', 'Along with / as well as rules'],
                revision1: { completed: true, date: '2026-11-01' },
                revision2: { completed: false },
                revision3: { completed: false },
                lastRevisionDate: '2026-11-01',
                completedAt: '2026-11-01',
                createdAt: now,
                updatedAt: now,
              },
              {
                id: generateSyllabusId('top'),
                name: 'Conditional Sentences & Inversion',
                status: 'not_started',
                difficulty: 'medium',
                notes: 'Zero, First, Second, and Third conditionals',
                studyTimeMinutes: 0,
                subtopics: ['Had + V3 -> would have + V3', 'Hardly / Scarcely inversion'],
                revision1: { completed: false },
                revision2: { completed: false },
                revision3: { completed: false },
                createdAt: now,
                updatedAt: now,
              },
            ],
          },
          {
            id: generateSyllabusId('chap'),
            name: 'Vocabulary & Idioms',
            description: 'Root words, One-word substitutions, Idioms and Phrases',
            order: 2,
            topics: [
              {
                id: generateSyllabusId('top'),
                name: 'High Frequency Idioms & Phrases',
                status: 'in_progress',
                difficulty: 'easy',
                notes: 'Revise 50 idioms weekly',
                studyTimeMinutes: 30,
                subtopics: ['Color-based idioms', 'Body part idioms'],
                revision1: { completed: false },
                revision2: { completed: false },
                revision3: { completed: false },
                createdAt: now,
                updatedAt: now,
              },
            ],
          },
        ],
      },
      {
        id: generateSyllabusId('subj'),
        name: 'General Awareness / GS',
        description: 'Indian Polity, History, Geography, Science, and Current Affairs',
        icon: '🌍',
        color: '#f59e0b', // Amber
        order: 4,
        chapters: [
          {
            id: generateSyllabusId('chap'),
            name: 'Indian Polity',
            description: 'Constitution, Fundamental Rights, Parliament, and Judiciary',
            order: 1,
            topics: [
              {
                id: generateSyllabusId('top'),
                name: 'Preamble & Fundamental Rights (Articles 12-35)',
                status: 'completed',
                difficulty: 'medium',
                notes: 'Article 32: Heart & Soul of Constitution (Dr. B.R. Ambedkar). Writs: Habeas Corpus, Mandamus, Quo-Warranto, Certiorari, Prohibition',
                studyTimeMinutes: 65,
                subtopics: ['Writs under Article 32 & 226', 'Right to Equality & Freedom'],
                revision1: { completed: true, date: '2026-11-02' },
                revision2: { completed: true, date: '2026-11-03' },
                revision3: { completed: false },
                lastRevisionDate: '2026-11-03',
                completedAt: '2026-11-02',
                createdAt: now,
                updatedAt: now,
              },
              {
                id: generateSyllabusId('top'),
                name: 'President, Prime Minister & Council of Ministers',
                status: 'not_started',
                difficulty: 'medium',
                notes: 'Article 52-78. Ordinance making power Article 123.',
                studyTimeMinutes: 0,
                subtopics: ['Electoral college for President', 'Pardoning powers Article 72'],
                revision1: { completed: false },
                revision2: { completed: false },
                revision3: { completed: false },
                createdAt: now,
                updatedAt: now,
              },
            ],
          },
          {
            id: generateSyllabusId('chap'),
            name: 'Modern Indian History',
            description: 'Freedom Struggle, Revolt of 1857, and Gandhian Era',
            order: 2,
            topics: [
              {
                id: generateSyllabusId('top'),
                name: 'Important Congress Sessions & Resolutions',
                status: 'needs_revision',
                difficulty: 'hard',
                notes: '1907 Surat Split, 1916 Lucknow Pact, 1929 Lahore Poorna Swaraj',
                studyTimeMinutes: 45,
                subtopics: ['Presidents list', 'Key resolutions passed'],
                revision1: { completed: true, date: '2026-10-29' },
                revision2: { completed: false },
                revision3: { completed: false },
                lastRevisionDate: '2026-10-29',
                createdAt: now,
                updatedAt: now,
              },
            ],
          },
        ],
      },
    ],
  };
}

function parseSortableTimestamp(iso?: string | null): number {
  if (!iso || typeof iso !== 'string') return 0;
  const parsed = Date.parse(iso);
  return Number.isFinite(parsed) ? parsed : 0;
}

export function getPlanHierarchyCounts(plan?: SyllabusPlan | null): {
  subjects: number;
  chapters: number;
  topics: number;
} {
  if (!plan || !Array.isArray(plan.subjects)) {
    return { subjects: 0, chapters: 0, topics: 0 };
  }
  let chapters = 0;
  let topics = 0;
  for (const subject of plan.subjects) {
    const chaps = Array.isArray(subject?.chapters) ? subject.chapters : [];
    chapters += chaps.length;
    for (const chap of chaps) {
      topics += Array.isArray(chap?.topics) ? chap.topics.length : 0;
    }
  }
  return { subjects: plan.subjects.length, chapters, topics };
}

function comparePlansByFreshness(a: SyllabusPlan, b: SyllabusPlan): number {
  const updatedDiff = parseSortableTimestamp(b.updatedAt) - parseSortableTimestamp(a.updatedAt);
  if (updatedDiff !== 0) return updatedDiff;

  const aSubjects = Array.isArray(a.subjects) ? a.subjects.length : 0;
  const bSubjects = Array.isArray(b.subjects) ? b.subjects.length : 0;
  if (bSubjects !== aSubjects) return bSubjects - aSubjects;

  const createdDiff = parseSortableTimestamp(b.createdAt) - parseSortableTimestamp(a.createdAt);
  if (createdDiff !== 0) return createdDiff;

  return String(a.id || '').localeCompare(String(b.id || ''));
}

/**
 * Deterministic ordering for a user's syllabus plans:
 * 1. Default plans first (most recently updated default first if multiple exist).
 * 2. Non-default plans sorted by updatedAt descending (most recently updated first).
 */
export function sortSyllabusPlans(plans: SyllabusPlan[]): SyllabusPlan[] {
  if (!Array.isArray(plans) || plans.length === 0) return [];
  const valid = plans.filter((p): p is SyllabusPlan => Boolean(p && typeof p.id === 'string' && p.id.trim().length > 0));
  return [...valid].sort((a, b) => {
    const defDiff = Number(Boolean(b.isDefault)) - Number(Boolean(a.isDefault));
    if (defDiff !== 0) return defDiff;
    return comparePlansByFreshness(a, b);
  });
}

/**
 * Deterministic active plan selection shared by backend APIs and frontend views:
 * 1. Explicit valid preferredPlanId (persisted per authenticated user).
 * 2. Otherwise the user's default plan (most recently updated if multiple defaults exist).
 * 3. Otherwise the most recently updated valid plan.
 * 4. Otherwise null (only when the user truly has zero plans).
 */
export function selectActiveSyllabusPlan(
  plans: SyllabusPlan[],
  preferredPlanId?: string | null
): SyllabusPlan | null {
  if (!Array.isArray(plans) || plans.length === 0) return null;
  const sorted = sortSyllabusPlans(plans);
  if (sorted.length === 0) return null;

  const trimmedPreferred = typeof preferredPlanId === 'string' ? preferredPlanId.trim() : '';
  if (trimmedPreferred) {
    const explicitMatch = sorted.find((p) => p.id === trimmedPreferred);
    if (explicitMatch) {
      return explicitMatch;
    }
  }

  const defaultPlans = sorted.filter((p) => Boolean(p.isDefault));
  if (defaultPlans.length > 0) {
    return defaultPlans[0];
  }

  return sorted[0];
}

/**
 * Applies an explicit ordered list of chapter IDs to a subject's chapters array.
 * - Preserves every existing chapter object, ID, topics, revisions, and completion state.
 * - Deduplicates chapter IDs and appends any unlisted chapters at the end (safe under concurrent additions).
 * - Assigns strictly unique sequential 1-based `order` values (1..N).
 */
export function applyChapterOrder(
  chapters: SyllabusChapter[] | null | undefined,
  chapterIds: readonly string[]
): SyllabusChapter[] {
  const source = Array.isArray(chapters) ? chapters : [];
  if (source.length === 0) return [];

  const chapMap = new Map<string, SyllabusChapter>();
  for (const chapter of source) {
    if (chapter && typeof chapter.id === 'string' && chapter.id && !chapMap.has(chapter.id)) {
      chapMap.set(chapter.id, chapter);
    }
  }

  const reordered: SyllabusChapter[] = [];
  for (const rawId of chapterIds) {
    const id = String(rawId);
    const existing = chapMap.get(id);
    if (existing) {
      reordered.push({ ...existing, order: reordered.length + 1 });
      chapMap.delete(id);
    }
  }

  // Preserve any chapter not present in chapterIds (e.g. concurrently created on another device)
  chapMap.forEach((chapter) => {
    reordered.push({ ...chapter, order: reordered.length + 1 });
  });

  return reordered;
}

/**
 * Swaps a chapter with its immediate neighbour ('up' = index - 1, 'down' = index + 1).
 * Never mutates the input array, preserves all chapter IDs and nested topics, and
 * returns `changed: false` at list boundaries.
 */
export function swapAdjacentChapters(
  chapters: SyllabusChapter[] | null | undefined,
  chapterId: string,
  direction: 'up' | 'down'
): { changed: boolean; chapters: SyllabusChapter[]; chapterIds: string[] } {
  const source = Array.isArray(chapters) ? chapters : [];
  const index = source.findIndex((c) => c.id === chapterId);
  if (index === -1) {
    return { changed: false, chapters: source, chapterIds: source.map((c) => c.id) };
  }

  const targetIndex = direction === 'up' ? index - 1 : index + 1;
  if (targetIndex < 0 || targetIndex >= source.length) {
    return { changed: false, chapters: source, chapterIds: source.map((c) => c.id) };
  }

  const nextIds = source.map((c) => c.id);
  const temp = nextIds[index];
  nextIds[index] = nextIds[targetIndex];
  nextIds[targetIndex] = temp;

  const reordered = applyChapterOrder(source, nextIds);
  return {
    changed: true,
    chapters: reordered,
    chapterIds: reordered.map((c) => c.id),
  };
}

/**
 * Moves a chapter to a specific target index (used by drag-and-drop).
 * Preserves all chapter IDs, nested topics, and unique sequential 1-based ordering.
 */
export function moveChapterToIndex(
  chapters: SyllabusChapter[] | null | undefined,
  sourceChapterId: string,
  targetIndex: number
): { changed: boolean; chapters: SyllabusChapter[]; chapterIds: string[] } {
  const source = Array.isArray(chapters) ? chapters : [];
  const fromIndex = source.findIndex((c) => c.id === sourceChapterId);
  if (fromIndex === -1 || targetIndex < 0 || targetIndex >= source.length || fromIndex === targetIndex) {
    return { changed: false, chapters: source, chapterIds: source.map((c) => c.id) };
  }

  const nextIds = source.map((c) => c.id);
  const [movedId] = nextIds.splice(fromIndex, 1);
  nextIds.splice(targetIndex, 0, movedId);

  const reordered = applyChapterOrder(source, nextIds);
  return {
    changed: true,
    chapters: reordered,
    chapterIds: reordered.map((c) => c.id),
  };
}

