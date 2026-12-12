import type { MockTestRecord, SyllabusPlan } from '../types';
import { calculateSyllabusStats } from './syllabusUtils';
import { getCurrentIST } from '../../shared/timeUtils';

function toISTDateKeyFromIso(value: string | null | undefined): string | null {
  if (typeof value !== 'string') return null;
  const trimmed = value.trim();
  if (!trimmed) return null;
  if (/^\d{4}-\d{2}-\d{2}$/.test(trimmed)) return trimmed;
  const parsed = new Date(trimmed);
  if (Number.isNaN(parsed.getTime())) return null;
  return getCurrentIST(parsed).dateStr;
}

export interface MockTestTrendPoint {
  id: string;
  index: number;
  date: string;
  shortDate: string;
  title: string;
  examType: string;
  totalScore: number;
  maxScore: number;
  scorePercent: number;
  accuracy: number;
}

export interface MockTestTrendSummary {
  points: MockTestTrendPoint[];
  scoreDelta: number | null;
  accuracyDelta: number | null;
  latestScorePercent: number | null;
  latestAccuracy: number | null;
}

export interface MockSectionInsight {
  key: 'quantScore' | 'reasoningScore' | 'englishScore' | 'generalAwarenessScore';
  label: string;
  studySubject: string;
  averageScore: number;
  assumedMax: number;
  percentage: number;
  sampleCount: number;
  latestScore: number;
}

export interface MockSectionAnalysis {
  sections: MockSectionInsight[];
  weakestSection: MockSectionInsight | null;
  strongestSection: MockSectionInsight | null;
}

export interface ExamCountdownPaceMetrics {
  hasExamDate: boolean;
  examDate?: string;
  daysRemaining: number | null;
  isExamToday: boolean;
  isExamPast: boolean;
  totalTopics: number;
  completedTopics: number;
  pendingTopics: number;
  completionPercentage: number;
  requiredTopicsPerDay: number;
  recentTopicsPerDay: number;
  readinessStatus: 'completed' | 'on_track' | 'needs_push' | 'behind_pace' | 'unscheduled';
  readinessLabel: string;
  readinessSummary: string;
  mockTestCount: number;
  avgMockScorePercent: number | null;
  avgMockAccuracy: number | null;
}

const SECTION_DEFINITIONS: Array<{
  key: MockSectionInsight['key'];
  label: string;
  studySubject: string;
  assumedMax: number;
}> = [
  { key: 'quantScore', label: 'Quantitative Aptitude', studySubject: 'Quant', assumedMax: 50 },
  { key: 'reasoningScore', label: 'Reasoning', studySubject: 'Reasoning', assumedMax: 50 },
  { key: 'englishScore', label: 'English', studySubject: 'English', assumedMax: 50 },
  { key: 'generalAwarenessScore', label: 'General Awareness', studySubject: 'GK', assumedMax: 50 },
];

function formatShortDate(dateKey: string): string {
  const parts = (dateKey || '').split('-');
  if (parts.length !== 3) return dateKey;
  const monthIdx = parseInt(parts[1], 10) - 1;
  const day = parseInt(parts[2], 10);
  const months = ['Jan', 'Feb', 'Mar', 'Apr', 'May', 'Jun', 'Jul', 'Aug', 'Sep', 'Oct', 'Nov', 'Dec'];
  if (monthIdx < 0 || monthIdx > 11 || !Number.isFinite(day)) return dateKey;
  return `${months[monthIdx]} ${day}`;
}

export function diffDateKeysInDays(fromDateKey: string, toDateKey: string): number {
  const [y1, m1, d1] = fromDateKey.split('-').map(Number);
  const [y2, m2, d2] = toDateKey.split('-').map(Number);
  const utc1 = Date.UTC(y1, (m1 || 1) - 1, d1 || 1);
  const utc2 = Date.UTC(y2, (m2 || 1) - 1, d2 || 1);
  return Math.round((utc2 - utc1) / 86400000);
}

/**
 * Builds chronologically ordered mock test trend points (up to the 15 most recent mocks)
 * along with trajectory deltas comparing latest vs earliest plotted mock.
 */
export function buildMockTestTrendData(mockTests: MockTestRecord[]): MockTestTrendSummary {
  if (!Array.isArray(mockTests) || mockTests.length === 0) {
    return {
      points: [],
      scoreDelta: null,
      accuracyDelta: null,
      latestScorePercent: null,
      latestAccuracy: null,
    };
  }

  const chronological = [...mockTests]
    .filter((m) => m && typeof m.totalScore === 'number' && typeof m.maxScore === 'number' && m.maxScore > 0)
    .sort((a, b) => {
      const dateCmp = (a.date || '').localeCompare(b.date || '');
      if (dateCmp !== 0) return dateCmp;
      return (a.createdAt || '').localeCompare(b.createdAt || '');
    })
    .slice(-15);

  const points: MockTestTrendPoint[] = chronological.map((m, idx) => {
    const scorePercent = Math.max(0, Math.min(100, Math.round((m.totalScore / m.maxScore) * 1000) / 10));
    const accuracy = Math.max(
      0,
      Math.min(100, Math.round((typeof m.accuracy === 'number' ? m.accuracy : scorePercent) * 10) / 10)
    );
    return {
      id: m.id,
      index: idx + 1,
      date: m.date,
      shortDate: formatShortDate(m.date),
      title: m.title,
      examType: m.examType,
      totalScore: m.totalScore,
      maxScore: m.maxScore,
      scorePercent,
      accuracy,
    };
  });

  if (points.length === 0) {
    return {
      points: [],
      scoreDelta: null,
      accuracyDelta: null,
      latestScorePercent: null,
      latestAccuracy: null,
    };
  }

  const first = points[0];
  const latest = points[points.length - 1];

  return {
    points,
    scoreDelta: points.length >= 2 ? Math.round((latest.scorePercent - first.scorePercent) * 10) / 10 : null,
    accuracyDelta: points.length >= 2 ? Math.round((latest.accuracy - first.accuracy) * 10) / 10 : null,
    latestScorePercent: latest.scorePercent,
    latestAccuracy: latest.accuracy,
  };
}

/**
 * Analyzes sectional scores across logged mock tests and ranks sections from weakest to strongest.
 */
export function analyzeMockTestSections(mockTests: MockTestRecord[]): MockSectionAnalysis {
  if (!Array.isArray(mockTests) || mockTests.length === 0) {
    return { sections: [], weakestSection: null, strongestSection: null };
  }

  // Sort most recent first so we know each section's latest score
  const recentFirst = [...mockTests].sort((a, b) => {
    const dateCmp = (b.date || '').localeCompare(a.date || '');
    if (dateCmp !== 0) return dateCmp;
    return (b.createdAt || '').localeCompare(a.createdAt || '');
  });

  const insights: MockSectionInsight[] = [];

  for (const def of SECTION_DEFINITIONS) {
    const values: number[] = [];
    for (const mock of recentFirst) {
      const val = mock[def.key];
      if (typeof val === 'number' && Number.isFinite(val)) {
        values.push(val);
      }
    }
    if (values.length === 0) continue;

    const avg = Math.round((values.reduce((acc, v) => acc + v, 0) / values.length) * 10) / 10;
    const maxFound = Math.max(...values);
    const assumedMax = maxFound > def.assumedMax ? Math.ceil(maxFound / 25) * 25 : def.assumedMax;
    const pct = Math.max(0, Math.min(100, Math.round((avg / assumedMax) * 100)));

    insights.push({
      key: def.key,
      label: def.label,
      studySubject: def.studySubject,
      averageScore: avg,
      assumedMax,
      percentage: pct,
      sampleCount: values.length,
      latestScore: values[0],
    });
  }

  insights.sort((a, b) => a.percentage - b.percentage);

  return {
    sections: insights,
    weakestSection: insights.length > 0 ? insights[0] : null,
    strongestSection: insights.length > 0 ? insights[insights.length - 1] : null,
  };
}

/**
 * Finds the lowest-scoring recorded section on an individual mock test.
 */
export function getWeakestSectionForSingleMock(
  mock: MockTestRecord
): { label: string; studySubject: string; score: number } | null {
  const entries: Array<{ label: string; studySubject: string; score: number }> = [];
  for (const def of SECTION_DEFINITIONS) {
    const val = mock[def.key];
    if (typeof val === 'number' && Number.isFinite(val)) {
      entries.push({ label: def.label, studySubject: def.studySubject, score: val });
    }
  }
  if (entries.length === 0) return null;
  entries.sort((a, b) => a.score - b.score);
  return entries[0];
}

/**
 * Computes exam countdown, required daily completion pace, actual recent pace,
 * and combined Syllabus + Mock Test readiness status.
 */
export function calculateExamCountdownAndPace(
  plan: SyllabusPlan | null | undefined,
  todayDate: string,
  mockTests: MockTestRecord[] = []
): ExamCountdownPaceMetrics {
  const stats = calculateSyllabusStats(plan);
  const validMocks = (Array.isArray(mockTests) ? mockTests : []).filter(
    (m) => m && typeof m.totalScore === 'number' && typeof m.maxScore === 'number' && m.maxScore > 0
  );
  const avgMockScorePercent =
    validMocks.length > 0
      ? Math.round(
          (validMocks.reduce((sum, m) => sum + (m.totalScore / m.maxScore) * 100, 0) / validMocks.length) * 10
        ) / 10
      : null;
  const avgMockAccuracy =
    validMocks.length > 0
      ? Math.round(
          (validMocks.reduce((sum, m) => sum + (typeof m.accuracy === 'number' ? m.accuracy : 0), 0) /
            validMocks.length) *
            10
        ) / 10
      : null;

  // Compute recent completion pace across the trailing 14 days (Asia/Kolkata calendar dates)
  let completedInLast14Days = 0;
  if (plan) {
    for (const sub of plan.subjects || []) {
      for (const chap of sub.chapters || []) {
        for (const top of chap.topics || []) {
          if (top.status === 'completed' && top.completedAt) {
            const compDate = toISTDateKeyFromIso(top.completedAt);
            if (compDate && /^\d{4}-\d{2}-\d{2}$/.test(compDate)) {
              const ageDays = diffDateKeysInDays(compDate, todayDate);
              if (ageDays >= 0 && ageDays <= 13) {
                completedInLast14Days += 1;
              }
            }
          }
        }
      }
    }
  }

  let recentTopicsPerDay = Math.round((completedInLast14Days / 14) * 10) / 10;
  if (recentTopicsPerDay === 0 && stats.completedTopics > 0 && plan?.createdAt) {
    const createdKey = toISTDateKeyFromIso(plan.createdAt);
    if (createdKey && /^\d{4}-\d{2}-\d{2}$/.test(createdKey)) {
      const planAgeDays = Math.max(1, Math.min(30, diffDateKeysInDays(createdKey, todayDate) + 1));
      recentTopicsPerDay = Math.round((stats.completedTopics / planAgeDays) * 10) / 10;
    }
  }

  const rawExamDate = plan?.examDate?.trim();
  const hasValidExamDate = Boolean(rawExamDate && /^\d{4}-\d{2}-\d{2}$/.test(rawExamDate));

  if (!hasValidExamDate || !rawExamDate) {
    return {
      hasExamDate: false,
      daysRemaining: null,
      isExamToday: false,
      isExamPast: false,
      totalTopics: stats.totalTopics,
      completedTopics: stats.completedTopics,
      pendingTopics: stats.pendingTopics,
      completionPercentage: stats.completionPercentage,
      requiredTopicsPerDay: 0,
      recentTopicsPerDay,
      readinessStatus: stats.totalTopics > 0 && stats.pendingTopics === 0 ? 'completed' : 'unscheduled',
      readinessLabel: stats.totalTopics > 0 && stats.pendingTopics === 0 ? 'Syllabus Complete' : 'No Exam Date Set',
      readinessSummary:
        stats.totalTopics > 0 && stats.pendingTopics === 0
          ? 'All syllabus topics completed. Keep revising and logging mocks.'
          : 'Set a target exam date to calculate your daily topic pace and readiness.',
      mockTestCount: validMocks.length,
      avgMockScorePercent,
      avgMockAccuracy,
    };
  }

  const daysRemaining = diffDateKeysInDays(todayDate, rawExamDate);
  const isExamToday = daysRemaining === 0;
  const isExamPast = daysRemaining < 0;

  if (stats.totalTopics > 0 && stats.pendingTopics === 0) {
    return {
      hasExamDate: true,
      examDate: rawExamDate,
      daysRemaining,
      isExamToday,
      isExamPast,
      totalTopics: stats.totalTopics,
      completedTopics: stats.completedTopics,
      pendingTopics: 0,
      completionPercentage: 100,
      requiredTopicsPerDay: 0,
      recentTopicsPerDay,
      readinessStatus: 'completed',
      readinessLabel: 'Syllabus Mastered',
      readinessSummary: isExamPast
        ? 'All syllabus topics completed.'
        : isExamToday
        ? 'Exam day! Every syllabus topic is complete.'
        : `100% syllabus covered with ${daysRemaining} ${daysRemaining === 1 ? 'day' : 'days'} left for revisions & mocks.`,
      mockTestCount: validMocks.length,
      avgMockScorePercent,
      avgMockAccuracy,
    };
  }

  const effectiveDays = Math.max(1, daysRemaining);
  const requiredTopicsPerDay = Math.round((stats.pendingTopics / effectiveDays) * 10) / 10;

  let readinessStatus: ExamCountdownPaceMetrics['readinessStatus'];
  let readinessLabel: string;
  let readinessSummary: string;

  if (isExamPast) {
    readinessStatus = 'behind_pace';
    readinessLabel = 'Exam Date Passed';
    readinessSummary = `Exam date (${rawExamDate}) has passed with ${stats.pendingTopics} pending topic${stats.pendingTopics === 1 ? '' : 's'}. Update your target date to re-baseline.`;
  } else if (isExamToday) {
    readinessStatus = 'behind_pace';
    readinessLabel = 'Exam Day';
    readinessSummary = `Exam is today — ${stats.completedTopics}/${stats.totalTopics} topics completed (${stats.completionPercentage}%).`;
  } else if (
    (recentTopicsPerDay > 0 && recentTopicsPerDay >= requiredTopicsPerDay) ||
    requiredTopicsPerDay <= 0.6
  ) {
    readinessStatus = 'on_track';
    readinessLabel = 'On Track';
    readinessSummary = `Need ${requiredTopicsPerDay} topics/day across ${daysRemaining} days to finish all ${stats.pendingTopics} remaining topics.`;
  } else if (requiredTopicsPerDay <= 2.2) {
    readinessStatus = 'needs_push';
    readinessLabel = 'Needs Steady Push';
    readinessSummary = `Complete ${requiredTopicsPerDay} topics/day over the next ${daysRemaining} days to finish ${stats.pendingTopics} remaining topics on time.`;
  } else {
    readinessStatus = 'behind_pace';
    readinessLabel = 'Behind Pace';
    readinessSummary = `High load: ${requiredTopicsPerDay} topics/day needed for ${stats.pendingTopics} pending topics in ${daysRemaining} days. Prioritize high-yield chapters.`;
  }

  return {
    hasExamDate: true,
    examDate: rawExamDate,
    daysRemaining,
    isExamToday,
    isExamPast,
    totalTopics: stats.totalTopics,
    completedTopics: stats.completedTopics,
    pendingTopics: stats.pendingTopics,
    completionPercentage: stats.completionPercentage,
    requiredTopicsPerDay,
    recentTopicsPerDay,
    readinessStatus,
    readinessLabel,
    readinessSummary,
    mockTestCount: validMocks.length,
    avgMockScorePercent,
    avgMockAccuracy,
  };
}
