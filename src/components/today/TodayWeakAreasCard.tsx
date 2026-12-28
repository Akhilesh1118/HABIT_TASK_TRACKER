import React, { useMemo, useState } from 'react';
import { BarChart3, Plus, Check, Play } from 'lucide-react';
import type { DailySummaryItem, MockTestRecord, SyllabusPlan } from '../../types';
import { storageService } from '../../services/storageService';
import { scheduleSyllabusTopicTask } from '../../utils/scheduleTopicTask';
import {
  buildWeakAreaLinks,
  resolveStudyTaskCategory,
  type WeakAreaActionItem,
} from '../../utils/todayStudyQueue';

export interface TodayWeakAreasCardProps {
  todayDate: string;
  userId?: string;
  mockTests: MockTestRecord[];
  syllabusPlans?: SyllabusPlan[];
  todayItems?: DailySummaryItem[];
  userCategories: Array<{ id: string; name: string; icon?: string }>;
  onOpenMockTests?: () => void;
  onStartFocus?: (item: DailySummaryItem) => void;
  onPracticeTaskAdded: () => void;
}

const STATUS_STYLE_MAP = {
  weak: {
    bar: 'bg-rose-600 dark:bg-rose-400',
    text: 'text-rose-700 dark:text-rose-400',
  },
  focus: {
    bar: 'bg-amber-600 dark:bg-amber-400',
    text: 'text-amber-700 dark:text-amber-400',
  },
  developing: {
    bar: 'bg-sky-600 dark:bg-sky-400',
    text: 'text-sky-700 dark:text-sky-400',
  },
  strong: {
    bar: 'bg-emerald-600 dark:bg-emerald-400',
    text: 'text-emerald-700 dark:text-emerald-400',
  },
} as const;

export const TodayWeakAreasCard: React.FC<TodayWeakAreasCardProps> = React.memo(({
  todayDate,
  userId,
  mockTests,
  syllabusPlans = [],
  todayItems = [],
  userCategories,
  onOpenMockTests,
  onStartFocus,
  onPracticeTaskAdded,
}) => {
  const [recentAddedKey, setRecentAddedKey] = useState<string | null>(null);
  const subjects = useMemo(
    () =>
      buildWeakAreaLinks({
        mockTests,
        syllabusPlans,
        todayDate,
        existingItems: todayItems,
        userCategories,
      }),
    [mockTests, syllabusPlans, todayDate, todayItems, userCategories]
  );

  const handleCreatePracticeTask = (subject: WeakAreaActionItem) => {
    const matchedCategory = resolveStudyTaskCategory(subject.studySubject, userCategories);

    if (subject.matchedTopicId && subject.matchedPlanId) {
      const result = scheduleSyllabusTopicTask(
        {
          title: `Study ${subject.matchedTopicName || subject.label} (${subject.matchedSubjectName || subject.studySubject})`,
          category: matchedCategory,
          date: todayDate,
          durationMinutes: subject.suggestedMinutes,
          description: `Targeted mock test review for ${subject.label} (${subject.percentage}% avg).`,
          isStudySession: true,
          studySubject: subject.matchedSubjectName || subject.studySubject,
          studyTopic: subject.matchedTopicName || `${subject.label} Weak-Area Drill`,
          syllabusTopicId: subject.matchedTopicId,
          syllabusPlanId: subject.matchedPlanId,
        },
        {
          getTasks: () => storageService.getTasks(),
          saveTask: (input) => storageService.saveTask({ ...input, userId }),
        }
      );
      if (!result.ok) return;
    } else {
      storageService.saveTask({
        userId,
        title: `Practice: ${subject.label}`,
        category: matchedCategory,
        date: todayDate,
        duration: `${subject.suggestedMinutes}m`,
        description: `Targeted mock test review for ${subject.label}. Focus on error patterns and speed.`,
        completed: false,
        isStudySession: true,
        studySubject: subject.studySubject,
        studyTopic: `${subject.label} Weak-Area Drill`,
        studyDurationMinutes: subject.suggestedMinutes,
      });
    }

    setRecentAddedKey(subject.key);
    onPracticeTaskAdded();
    setTimeout(() => {
      setRecentAddedKey((curr) => (curr === subject.key ? null : curr));
    }, 2500);
  };

  return (
    <section
      id="today-weak-areas-card"
      aria-label="Subject weak-area breakdown from mock tests"
      className="bg-white dark:bg-stone-900 border border-stone-200/80 dark:border-stone-800 rounded-2xl p-4 sm:p-5 shadow-2xs space-y-3"
    >
      <div className="flex items-center justify-between gap-3">
        <div className="min-w-0">
          <h2 className="text-sm font-bold text-stone-900 dark:text-stone-100 flex items-center gap-1.5">
            <BarChart3 className="w-4 h-4 text-stone-500 dark:text-stone-400 shrink-0" aria-hidden="true" />
            <span>Mock Test Weak Areas</span>
          </h2>
          <p className="text-xs text-stone-500 dark:text-stone-400 tabular-nums mt-0.5">
            {mockTests.length > 0
              ? `Ranked weakest first · ${mockTests.length} ${mockTests.length === 1 ? 'mock' : 'mocks'} analyzed`
              : 'Based on your logged mock tests'}
          </p>
        </div>

        {onOpenMockTests && (
          <button
            type="button"
            id="today-open-mock-tests-btn"
            onClick={onOpenMockTests}
            className="min-h-[38px] sm:min-h-[34px] px-3 rounded-xl text-xs font-semibold text-stone-700 dark:text-stone-300 bg-stone-100 hover:bg-stone-200 dark:bg-stone-800 dark:hover:bg-stone-700 transition-colors cursor-pointer whitespace-nowrap shrink-0 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-emerald-500/50"
          >
            {mockTests.length > 0 ? 'Mock Tests' : 'Log Mock'}
          </button>
        )}
      </div>

      {subjects.length === 0 ? (
        <div className="pt-2 border-t border-stone-100 dark:border-stone-800 py-4 text-center space-y-2.5">
          <p className="text-xs text-stone-500 dark:text-stone-400 max-w-xs mx-auto leading-relaxed">
            Log a mock test with section scores to see which subjects need the most focus today.
          </p>
          {onOpenMockTests && (
            <button
              type="button"
              onClick={onOpenMockTests}
              className="min-h-[42px] sm:min-h-[36px] inline-flex items-center gap-1.5 px-4 rounded-xl text-xs font-bold bg-emerald-600 hover:bg-emerald-700 text-white transition-colors cursor-pointer"
            >
              <Plus className="w-3.5 h-3.5" aria-hidden="true" />
              <span>Log First Mock Test</span>
            </button>
          )}
        </div>
      ) : (
        <ul className="divide-y divide-stone-100 dark:divide-stone-800 border-t border-stone-100 dark:border-stone-800">
          {subjects.map((subject) => {
            const styles = STATUS_STYLE_MAP[subject.status];
            const isScheduled = subject.alreadyScheduledToday || recentAddedKey === subject.key;
            return (
              <li key={subject.key} className="py-3 space-y-2">
                <div className="flex items-start justify-between gap-2">
                  <div className="min-w-0">
                    <p className="text-xs font-semibold text-stone-900 dark:text-stone-100 truncate">
                      {subject.label}
                    </p>
                    <p className="text-[11px] text-stone-500 dark:text-stone-400 tabular-nums mt-0.5">
                      <span className={`font-semibold ${styles.text}`}>{subject.statusLabel}</span>
                      {' · '}
                      {subject.sampleCount} {subject.sampleCount === 1 ? 'test' : 'tests'}
                      {subject.trendDelta !== null && (
                        <>
                          {' · '}
                          <span className="font-mono">
                            {subject.trendDelta > 0 ? `+${subject.trendDelta}` : subject.trendDelta}
                          </span>
                        </>
                      )}
                    </p>
                    {subject.matchedTopicName && (
                      <p
                        className="text-[11px] text-stone-600 dark:text-stone-300 mt-0.5 truncate"
                        title={`Linked syllabus topic: ${subject.matchedTopicName}`}
                      >
                        Next: {subject.matchedTopicName}
                      </p>
                    )}
                  </div>

                  <span className="text-xs font-mono font-bold tabular-nums text-stone-900 dark:text-stone-100 shrink-0">
                    {subject.percentage}%
                  </span>
                </div>

                <div className="w-full h-1.5 bg-stone-100 dark:bg-stone-800 rounded-full overflow-hidden">
                  <div
                    className={`h-full rounded-full transition-all duration-300 ${styles.bar}`}
                    style={{ width: `${subject.percentage}%` }}
                  />
                </div>

                <div className="flex items-center justify-between gap-2 pt-0.5">
                  {isScheduled ? (
                    <span className="inline-flex items-center gap-1 text-[11px] font-medium text-emerald-700 dark:text-emerald-400 whitespace-nowrap">
                      <Check className="w-3 h-3" aria-hidden="true" />
                      <span>{subject.linkedTaskCompleted ? 'Completed' : 'In Today'}</span>
                    </span>
                  ) : (
                    <button
                      type="button"
                      onClick={() => handleCreatePracticeTask(subject)}
                      className="min-h-[36px] sm:min-h-[28px] px-2.5 rounded-lg text-[11px] font-semibold bg-stone-100 hover:bg-stone-200 dark:bg-stone-800 dark:hover:bg-stone-700 text-stone-700 dark:text-stone-200 inline-flex items-center gap-1 cursor-pointer whitespace-nowrap shrink-0 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-emerald-500/50"
                      title={
                        subject.matchedTopicName
                          ? `Schedule "${subject.matchedTopicName}" (${subject.suggestedMinutes}m) for Today`
                          : `Add a ${subject.suggestedMinutes}m ${subject.label} practice task to Today`
                      }
                    >
                      <Plus className="w-3 h-3" aria-hidden="true" />
                      <span>{subject.matchedTopicName ? 'Schedule Topic' : 'Practice'}</span>
                    </button>
                  )}

                  {onStartFocus && (
                    <button
                      type="button"
                      onClick={() => onStartFocus(subject.focusItem)}
                      className="min-h-[36px] sm:min-h-[28px] px-2.5 rounded-lg text-[11px] font-semibold bg-emerald-600 hover:bg-emerald-700 text-white inline-flex items-center gap-1 cursor-pointer whitespace-nowrap shrink-0 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-emerald-500/50"
                      title={
                        subject.matchedTopicName
                          ? `Start Zen Focus on ${subject.matchedTopicName}`
                          : `Start Zen Focus drill for ${subject.label}`
                      }
                    >
                      <Play className="w-2.5 h-2.5 fill-current" aria-hidden="true" />
                      <span>Focus</span>
                    </button>
                  )}
                </div>
              </li>
            );
          })}
        </ul>
      )}
    </section>
  );
});

TodayWeakAreasCard.displayName = 'TodayWeakAreasCard';
