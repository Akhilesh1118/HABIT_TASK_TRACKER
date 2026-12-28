import React, { useMemo, useState, useEffect } from 'react';
import { BookOpen, Check, Layers, Play, Plus, RotateCcw } from 'lucide-react';
import type {
  DailySummaryItem,
  MockTestRecord,
  SyllabusPlan,
  TopicRevisionSchedule,
} from '../../types';
import { storageService } from '../../services/storageService';
import { scheduleSyllabusTopicTask } from '../../utils/scheduleTopicTask';
import {
  buildDueRevisionQueue,
  buildRecommendedWeakTopics,
  resolveStudyTaskCategory,
  type DueRevisionQueueItem,
  type RecommendedTopicQueueItem,
} from '../../utils/todayStudyQueue';

export interface TodayStudyQueueCardProps {
  todayDate: string;
  userId?: string;
  revisionSchedules: TopicRevisionSchedule[];
  syllabusPlans: SyllabusPlan[];
  mockTests: MockTestRecord[];
  todayItems: DailySummaryItem[];
  userCategories: Array<{ id: string; name: string; icon?: string }>;
  onStartFocus?: (item: DailySummaryItem) => void;
  onOpenRevisions?: () => void;
  onOpenSyllabus?: () => void;
  onOpenMockTests?: () => void;
  onQueueUpdated: () => void;
}

const WEAK_STATUS_TEXT_CLASSES = {
  weak: 'text-rose-700 dark:text-rose-400',
  focus: 'text-amber-700 dark:text-amber-400',
  developing: 'text-sky-700 dark:text-sky-400',
  strong: 'text-emerald-700 dark:text-emerald-400',
} as const;

export const TodayStudyQueueCard: React.FC<TodayStudyQueueCardProps> = React.memo(({
  todayDate,
  userId,
  revisionSchedules,
  syllabusPlans,
  mockTests,
  todayItems,
  userCategories,
  onStartFocus,
  onOpenRevisions,
  onOpenSyllabus,
  onOpenMockTests,
  onQueueUpdated,
}) => {
  const dueRevisions = useMemo(
    () =>
      buildDueRevisionQueue({
        revisionSchedules,
        todayDate,
        existingItems: todayItems,
        userCategories,
      }),
    [revisionSchedules, todayDate, todayItems, userCategories]
  );

  const recommendedTopics = useMemo(
    () =>
      buildRecommendedWeakTopics({
        mockTests,
        syllabusPlans,
        todayDate,
        existingItems: todayItems,
        userCategories,
        maxItems: 6,
      }),
    [mockTests, syllabusPlans, todayDate, todayItems, userCategories]
  );

  const [activeTab, setActiveTab] = useState<'revisions' | 'suggested'>(() =>
    dueRevisions.length > 0 ? 'revisions' : 'suggested'
  );
  const [hasUserPickedTab, setHasUserPickedTab] = useState(false);
  const [feedback, setFeedback] = useState<{ kind: 'ok' | 'err'; text: string } | null>(null);

  useEffect(() => {
    if (hasUserPickedTab) return;
    if (dueRevisions.length > 0 && activeTab !== 'revisions') {
      setActiveTab('revisions');
    } else if (dueRevisions.length === 0 && recommendedTopics.length > 0 && activeTab !== 'suggested') {
      setActiveTab('suggested');
    }
  }, [dueRevisions.length, recommendedTopics.length, hasUserPickedTab, activeTab]);

  useEffect(() => {
    if (!feedback) return;
    const timer = setTimeout(() => setFeedback(null), 3500);
    return () => clearTimeout(timer);
  }, [feedback]);

  const overdueCount = useMemo(
    () => dueRevisions.filter((r) => r.isOverdue).length,
    [dueRevisions]
  );

  const handleScheduleRevisionToToday = (rev: DueRevisionQueueItem) => {
    try {
      if (rev.isOverdue) {
        storageService.adjustRevisionSchedule(rev.scheduleId, {
          rescheduleStep: { stepIndex: rev.stepIndex, newDate: todayDate },
        });
      }
      // Guarantee deterministic task exists on todayDate without duplicating
      storageService.syncRevisionTasksForDate(todayDate, { persist: true });
      setFeedback({
        kind: 'ok',
        text: rev.isOverdue
          ? `Moved "${rev.topic}" (${rev.label}) to Today.`
          : `Added "${rev.topic}" (${rev.label}) to Today.`,
      });
      onQueueUpdated();
    } catch {
      setFeedback({ kind: 'err', text: 'Could not schedule this revision. Try again.' });
    }
  };

  const handleCompleteRevision = (rev: DueRevisionQueueItem) => {
    try {
      const res = storageService.markRevisionStepComplete(rev.scheduleId, rev.stepIndex);
      setFeedback({
        kind: 'ok',
        text: res.nextStep
          ? `Completed "${rev.topic}" · Next on ${res.nextStep.scheduledDate} (${res.nextStep.label}).`
          : `All revisions finished for "${rev.topic}".`,
      });
      onQueueUpdated();
    } catch {
      setFeedback({ kind: 'err', text: 'Could not mark revision complete. Try again.' });
    }
  };

  const handleScheduleRecommended = (item: RecommendedTopicQueueItem) => {
    try {
      const category = resolveStudyTaskCategory(item.studySubject, userCategories);
      if (item.isLinkedToSyllabus && item.topicId && item.planId) {
        const result = scheduleSyllabusTopicTask(
          {
            title: `Study ${item.topicName || item.subjectLabel} (${item.subjectName || item.studySubject})`,
            category,
            date: todayDate,
            durationMinutes: item.suggestedMinutes,
            description: item.source === 'mock_weak_area'
              ? `Weak-area focus (${item.matchReason}) linked to syllabus.`
              : `Next syllabus priority: ${item.chapterName || item.subjectLabel}.`,
            isStudySession: true,
            studySubject: item.subjectName || item.studySubject,
            studyTopic: item.topicName || item.subjectLabel,
            syllabusTopicId: item.topicId,
            syllabusPlanId: item.planId,
          },
          {
            getTasks: () => storageService.getTasks(),
            saveTask: (input) => storageService.saveTask({ ...input, userId }),
          }
        );

        if (!result.ok) {
          setFeedback({ kind: 'err', text: result.error || 'Could not add topic to Today.' });
          return;
        }
        setFeedback({
          kind: 'ok',
          text: result.deduplicated
            ? `"${item.topicName}" is already in Today.`
            : `Added "${item.topicName}" to Today.`,
        });
      } else {
        storageService.saveTask({
          userId,
          title: `Practice: ${item.subjectLabel}`,
          category,
          date: todayDate,
          duration: `${item.suggestedMinutes}m`,
          description: `Targeted drill (${item.matchReason}).`,
          completed: false,
          isStudySession: true,
          studySubject: item.studySubject,
          studyTopic: `${item.subjectLabel} Weak-Area Drill`,
          studyDurationMinutes: item.suggestedMinutes,
        });
        setFeedback({
          kind: 'ok',
          text: `Added "${item.subjectLabel}" practice to Today.`,
        });
      }
      onQueueUpdated();
    } catch {
      setFeedback({ kind: 'err', text: 'Could not add study task. Try again.' });
    }
  };

  return (
    <section
      id="today-study-queue-card"
      aria-label="Action-first study queue for revisions and syllabus topics"
      className="bg-white dark:bg-stone-900 border border-stone-200/80 dark:border-stone-800 rounded-2xl p-4 sm:p-5 shadow-2xs space-y-3"
    >
      {/* Header */}
      <div className="flex items-start justify-between gap-3">
        <div className="min-w-0">
          <h2 className="text-sm font-bold text-stone-900 dark:text-stone-100 flex items-center gap-1.5">
            <Layers className="w-4 h-4 text-stone-500 dark:text-stone-400 shrink-0" aria-hidden="true" />
            <span>Study Queue</span>
          </h2>
          <p className="text-xs text-stone-500 dark:text-stone-400 tabular-nums mt-0.5">
            {dueRevisions.length > 0
              ? `${dueRevisions.length} ${dueRevisions.length === 1 ? 'revision' : 'revisions'} due${
                  overdueCount > 0 ? ` · ${overdueCount} overdue` : ''
                }`
              : recommendedTopics.length > 0
              ? 'No revisions due · Next syllabus picks ready'
              : 'Link syllabus plans and revisions to act here'}
          </p>
        </div>

        <div className="flex items-center gap-2 shrink-0 text-xs">
          {activeTab === 'revisions' && onOpenRevisions && (
            <button
              type="button"
              id="today-open-revisions-btn"
              onClick={onOpenRevisions}
              className="min-h-[34px] px-2.5 rounded-lg font-semibold text-stone-700 dark:text-stone-300 bg-stone-100 hover:bg-stone-200 dark:bg-stone-800 dark:hover:bg-stone-700 transition-colors cursor-pointer whitespace-nowrap shrink-0 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-emerald-500/50"
            >
              Manage
            </button>
          )}
          {activeTab === 'suggested' && onOpenSyllabus && (
            <button
              type="button"
              id="today-queue-open-syllabus-btn"
              onClick={onOpenSyllabus}
              className="min-h-[34px] px-2.5 rounded-lg font-semibold text-stone-700 dark:text-stone-300 bg-stone-100 hover:bg-stone-200 dark:bg-stone-800 dark:hover:bg-stone-700 transition-colors cursor-pointer whitespace-nowrap shrink-0 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-emerald-500/50"
            >
              Syllabus
            </button>
          )}
        </div>
      </div>

      {/* Segmented Switcher */}
      <div
        role="tablist"
        aria-label="Study queue sections"
        className="grid grid-cols-2 gap-1 p-1 bg-stone-100 dark:bg-stone-800/80 rounded-xl text-xs font-semibold tabular-nums"
      >
        <button
          type="button"
          role="tab"
          aria-selected={activeTab === 'revisions'}
          id="today-queue-tab-revisions"
          onClick={() => {
            setHasUserPickedTab(true);
            setActiveTab('revisions');
          }}
          className={`min-h-[36px] sm:min-h-[32px] px-2.5 rounded-lg transition-colors cursor-pointer whitespace-nowrap truncate focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-emerald-500/50 ${
            activeTab === 'revisions'
              ? 'bg-white dark:bg-stone-900 text-stone-900 dark:text-stone-100 shadow-xs font-bold'
              : 'text-stone-600 dark:text-stone-400 hover:text-stone-900 dark:hover:text-stone-100'
          }`}
        >
          Due Revisions ({dueRevisions.length})
        </button>
        <button
          type="button"
          role="tab"
          aria-selected={activeTab === 'suggested'}
          id="today-queue-tab-suggested"
          onClick={() => {
            setHasUserPickedTab(true);
            setActiveTab('suggested');
          }}
          className={`min-h-[36px] sm:min-h-[32px] px-2.5 rounded-lg transition-colors cursor-pointer whitespace-nowrap truncate focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-emerald-500/50 ${
            activeTab === 'suggested'
              ? 'bg-white dark:bg-stone-900 text-stone-900 dark:text-stone-100 shadow-xs font-bold'
              : 'text-stone-600 dark:text-stone-400 hover:text-stone-900 dark:hover:text-stone-100'
          }`}
        >
          Suggested Next ({recommendedTopics.length})
        </button>
      </div>

      {/* Inline Feedback */}
      {feedback && (
        <p
          role={feedback.kind === 'err' ? 'alert' : 'status'}
          className={`text-[11px] font-medium px-3 py-2 rounded-lg ${
            feedback.kind === 'err'
              ? 'bg-rose-50 dark:bg-rose-950/40 text-rose-700 dark:text-rose-300'
              : 'bg-emerald-50 dark:bg-emerald-950/40 text-emerald-800 dark:text-emerald-300'
          }`}
        >
          {feedback.text}
        </p>
      )}

      {/* Tab Panel: Due & Overdue Revisions */}
      {activeTab === 'revisions' ? (
        dueRevisions.length === 0 ? (
          <div className="pt-3 border-t border-stone-100 dark:border-stone-800 py-4 text-center space-y-2.5">
            <p className="text-xs text-stone-500 dark:text-stone-400 max-w-xs mx-auto leading-relaxed">
              No spaced revisions are due or overdue today. Complete a topic or schedule one to stay ahead.
            </p>
            <div className="flex items-center justify-center gap-2 flex-wrap">
              {onOpenRevisions && (
                <button
                  type="button"
                  onClick={onOpenRevisions}
                  className="min-h-[38px] sm:min-h-[32px] inline-flex items-center gap-1.5 px-3.5 rounded-lg text-xs font-semibold bg-stone-100 hover:bg-stone-200 dark:bg-stone-800 dark:hover:bg-stone-700 text-stone-700 dark:text-stone-200 cursor-pointer whitespace-nowrap"
                >
                  <RotateCcw className="w-3.5 h-3.5" aria-hidden="true" />
                  <span>Open Revisions</span>
                </button>
              )}
              {recommendedTopics.length > 0 && (
                <button
                  type="button"
                  onClick={() => {
                    setHasUserPickedTab(true);
                    setActiveTab('suggested');
                  }}
                  className="min-h-[38px] sm:min-h-[32px] inline-flex items-center gap-1.5 px-3.5 rounded-lg text-xs font-bold bg-stone-900 dark:bg-stone-100 text-white dark:text-stone-950 hover:bg-stone-800 dark:hover:bg-white cursor-pointer whitespace-nowrap"
                >
                  <span>View Suggested</span>
                </button>
              )}
            </div>
          </div>
        ) : (
          <ul className="divide-y divide-stone-100 dark:divide-stone-800 border-t border-stone-100 dark:border-stone-800">
            {dueRevisions.map((rev) => (
              <li key={rev.id} className="py-3 space-y-2">
                <div className="min-w-0">
                  <p
                    className="text-xs font-semibold text-stone-900 dark:text-stone-100 truncate"
                    title={rev.topic}
                  >
                    {rev.topic}
                  </p>
                  <p className="text-[11px] text-stone-500 dark:text-stone-400 tabular-nums mt-0.5 truncate">
                    <span>{rev.subject}</span>
                    <span aria-hidden="true"> · </span>
                    <span>{rev.label}</span>
                    <span aria-hidden="true"> · </span>
                    <span
                      className={
                        rev.isOverdue
                          ? 'font-semibold text-amber-700 dark:text-amber-400'
                          : 'font-medium text-stone-600 dark:text-stone-300'
                      }
                    >
                      {rev.isOverdue
                        ? `Overdue ${rev.overdueDays}d`
                        : 'Due today'}
                    </span>
                  </p>
                </div>

                <div className="flex items-center justify-between gap-2 flex-wrap">
                  <div className="flex items-center gap-1.5">
                    {rev.isScheduledToday ? (
                      <span className="inline-flex items-center gap-1 text-[11px] font-medium text-emerald-700 dark:text-emerald-400 pr-1 whitespace-nowrap">
                        <Check className="w-3 h-3" aria-hidden="true" />
                        <span>{rev.linkedTaskCompleted ? 'Completed' : 'In Today'}</span>
                      </span>
                    ) : (
                      <button
                        type="button"
                        onClick={() => handleScheduleRevisionToToday(rev)}
                        className="min-h-[36px] sm:min-h-[28px] px-2.5 rounded-lg text-[11px] font-semibold bg-stone-100 hover:bg-stone-200 dark:bg-stone-800 dark:hover:bg-stone-700 text-stone-700 dark:text-stone-200 inline-flex items-center gap-1 cursor-pointer whitespace-nowrap shrink-0 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-emerald-500/50"
                        title={
                          rev.isOverdue
                            ? `Move ${rev.topic} (${rev.label}) to Today`
                            : `Add ${rev.topic} (${rev.label}) to Today`
                        }
                      >
                        <Plus className="w-3 h-3" aria-hidden="true" />
                        <span>{rev.isOverdue ? 'Pull to Today' : 'Add'}</span>
                      </button>
                    )}

                    <button
                      type="button"
                      onClick={() => handleCompleteRevision(rev)}
                      className="min-h-[36px] sm:min-h-[28px] px-2.5 rounded-lg text-[11px] font-semibold bg-stone-100 hover:bg-emerald-50 dark:bg-stone-800 dark:hover:bg-emerald-950/40 text-stone-700 hover:text-emerald-700 dark:text-stone-200 dark:hover:text-emerald-300 inline-flex items-center gap-1 cursor-pointer whitespace-nowrap shrink-0 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-emerald-500/50"
                      title={`Mark ${rev.topic} (${rev.label}) done`}
                    >
                      <Check className="w-3 h-3" aria-hidden="true" />
                      <span>Done</span>
                    </button>
                  </div>

                  {onStartFocus && (
                    <button
                      type="button"
                      onClick={() => onStartFocus(rev.focusItem)}
                      className="min-h-[36px] sm:min-h-[28px] px-2.5 rounded-lg text-[11px] font-semibold bg-emerald-600 hover:bg-emerald-700 text-white inline-flex items-center gap-1 cursor-pointer whitespace-nowrap shrink-0 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-emerald-500/50"
                      title={`Start Zen Focus on ${rev.topic} (${rev.label})`}
                    >
                      <Play className="w-2.5 h-2.5 fill-current" aria-hidden="true" />
                      <span>Focus</span>
                    </button>
                  )}
                </div>
              </li>
            ))}
          </ul>
        )
      ) : (
        /* Tab Panel: Suggested Next Syllabus & Weak-Area Topics */
        recommendedTopics.length === 0 ? (
          <div className="pt-3 border-t border-stone-100 dark:border-stone-800 py-4 text-center space-y-2.5">
            <p className="text-xs text-stone-500 dark:text-stone-400 max-w-xs mx-auto leading-relaxed">
              Add syllabus topics or log a mock test to get one-click next study recommendations here.
            </p>
            <div className="flex items-center justify-center gap-2 flex-wrap">
              {onOpenSyllabus && (
                <button
                  type="button"
                  onClick={onOpenSyllabus}
                  className="min-h-[38px] sm:min-h-[32px] inline-flex items-center gap-1.5 px-3.5 rounded-lg text-xs font-bold bg-stone-900 dark:bg-stone-100 text-white dark:text-stone-950 hover:bg-stone-800 dark:hover:bg-white cursor-pointer whitespace-nowrap"
                >
                  <BookOpen className="w-3.5 h-3.5" aria-hidden="true" />
                  <span>Open Syllabus</span>
                </button>
              )}
              {onOpenMockTests && (
                <button
                  type="button"
                  onClick={onOpenMockTests}
                  className="min-h-[38px] sm:min-h-[32px] inline-flex items-center gap-1.5 px-3.5 rounded-lg text-xs font-semibold bg-stone-100 hover:bg-stone-200 dark:bg-stone-800 dark:hover:bg-stone-700 text-stone-700 dark:text-stone-200 cursor-pointer whitespace-nowrap"
                >
                  <span>Log Mock</span>
                </button>
              )}
            </div>
          </div>
        ) : (
          <ul className="divide-y divide-stone-100 dark:divide-stone-800 border-t border-stone-100 dark:border-stone-800">
            {recommendedTopics.map((item) => {
              const title = item.topicName || `${item.subjectLabel} Practice`;
              const statusClass = item.weakStatus
                ? WEAK_STATUS_TEXT_CLASSES[item.weakStatus]
                : 'text-stone-500 dark:text-stone-400';

              return (
                <li key={item.id} className="py-3 space-y-2">
                  <div className="min-w-0">
                    <div className="flex items-baseline justify-between gap-2">
                      <p
                        className="text-xs font-semibold text-stone-900 dark:text-stone-100 truncate"
                        title={title}
                      >
                        {title}
                      </p>
                      <span className="text-[11px] font-mono tabular-nums text-stone-500 dark:text-stone-400 shrink-0">
                        {item.suggestedMinutes}m
                      </span>
                    </div>
                    <p className="text-[11px] text-stone-500 dark:text-stone-400 tabular-nums mt-0.5 truncate">
                      <span>{item.subjectLabel}</span>
                      <span aria-hidden="true"> · </span>
                      <span className={item.source === 'mock_weak_area' ? `font-semibold ${statusClass}` : ''}>
                        {item.matchReason}
                      </span>
                    </p>
                  </div>

                  <div className="flex items-center justify-between gap-2">
                    {item.alreadyScheduledToday ? (
                      <span className="inline-flex items-center gap-1 text-[11px] font-medium text-emerald-700 dark:text-emerald-400 whitespace-nowrap">
                        <Check className="w-3 h-3" aria-hidden="true" />
                        <span>{item.linkedTaskCompleted ? 'Completed' : 'In Today'}</span>
                      </span>
                    ) : (
                      <button
                        type="button"
                        onClick={() => handleScheduleRecommended(item)}
                        className="min-h-[36px] sm:min-h-[28px] px-2.5 rounded-lg text-[11px] font-semibold bg-stone-100 hover:bg-stone-200 dark:bg-stone-800 dark:hover:bg-stone-700 text-stone-700 dark:text-stone-200 inline-flex items-center gap-1 cursor-pointer whitespace-nowrap shrink-0 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-emerald-500/50"
                        title={`Add ${title} (${item.suggestedMinutes}m) to Today`}
                      >
                        <Plus className="w-3 h-3" aria-hidden="true" />
                        <span>Add to Today</span>
                      </button>
                    )}

                    {onStartFocus && (
                      <button
                        type="button"
                        onClick={() => onStartFocus(item.focusItem)}
                        className="min-h-[36px] sm:min-h-[28px] px-2.5 rounded-lg text-[11px] font-semibold bg-emerald-600 hover:bg-emerald-700 text-white inline-flex items-center gap-1 cursor-pointer whitespace-nowrap shrink-0 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-emerald-500/50"
                        title={`Start Zen Focus on ${title}`}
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
        )
      )}
    </section>
  );
});

TodayStudyQueueCard.displayName = 'TodayStudyQueueCard';
