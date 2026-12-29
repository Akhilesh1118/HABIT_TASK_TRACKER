import React from 'react';
import {
  ChevronDown,
  ChevronUp,
  Calendar,
  TrendingUp,
  Award,
  RotateCcw,
  Check,
  Play,
  Sparkles,
  BookOpen,
} from 'lucide-react';
import type {
  SyllabusPlan,
  SyllabusStats,
  SyllabusTopic,
  TopicStatus,
} from '../../types';
import type { ExamCountdownPaceMetrics } from '../../utils/studyLoopAnalytics';
import {
  formatShortDate,
  formatStudyMinutes,
  getDifficultyMeta,
  getStatusMeta,
  type RevisionDueFilter,
  type RevisionOverview,
} from './syllabusViewHelpers';

export interface TodayPlannedTopicItem {
  subjectId: string;
  subjectName: string;
  chapterId: string;
  chapterName: string;
  topic: SyllabusTopic;
}

interface SyllabusOverviewSectionProps {
  currentPlan: SyllabusPlan;
  stats: SyllabusStats;
  examPace: ExamCountdownPaceMetrics;
  revisionOverview: RevisionOverview;
  revisionsDueTodayCount: number;
  todayPlanned: TodayPlannedTopicItem[];
  isCollapsed: boolean;
  onToggleCollapse: () => void;
  isEditingExamDate: boolean;
  inlineExamDate: string;
  onStartEditExamDate: () => void;
  onChangeInlineExamDate: (val: string) => void;
  onSaveInlineExamDate: (e: React.FormEvent) => void;
  onCancelEditExamDate: () => void;
  onJumpToSubject: (subjectId: string) => void;
  onFilterByRevisionDue: (filter: RevisionDueFilter) => void;
  onOpenRevisionModal?: () => void;
  onOpenMockTestModal?: () => void;
  onStartFocusForTopic: (topic: SyllabusTopic, subjectName: string) => void;
  onUpdateTopicStatus: (
    subjectId: string,
    chapterId: string,
    topicId: string,
    status: TopicStatus
  ) => void;
}

export const SyllabusOverviewSection: React.FC<SyllabusOverviewSectionProps> = ({
  currentPlan,
  stats,
  examPace,
  revisionOverview,
  revisionsDueTodayCount,
  todayPlanned,
  isCollapsed,
  onToggleCollapse,
  isEditingExamDate,
  inlineExamDate,
  onStartEditExamDate,
  onChangeInlineExamDate,
  onSaveInlineExamDate,
  onCancelEditExamDate,
  onJumpToSubject,
  onFilterByRevisionDue,
  onOpenRevisionModal,
  onOpenMockTestModal,
  onStartFocusForTopic,
  onUpdateTopicStatus,
}) => {
  const readinessTone =
    examPace.readinessStatus === 'on_track' || examPace.readinessStatus === 'completed'
      ? 'text-emerald-700 dark:text-emerald-400'
      : examPace.readinessStatus === 'needs_push'
      ? 'text-amber-700 dark:text-amber-400'
      : examPace.readinessStatus === 'behind_pace'
      ? 'text-rose-600 dark:text-rose-400'
      : 'text-stone-600 dark:text-stone-400';

  const rDenom = Math.max(1, revisionOverview.totalTopics);

  return (
    <section
      aria-label="Syllabus overview and exam preparation"
      className="rounded-2xl bg-white dark:bg-stone-900 border border-stone-200/80 dark:border-stone-800 overflow-hidden"
    >
      {/* Compact Collapsible Header */}
      <button
        type="button"
        onClick={onToggleCollapse}
        aria-expanded={!isCollapsed}
        className="w-full px-4 py-3 sm:px-5 flex items-center justify-between gap-3 text-left hover:bg-stone-50/70 dark:hover:bg-stone-800/40 transition-colors cursor-pointer focus:outline-none focus-visible:ring-2 focus-visible:ring-inset focus-visible:ring-emerald-500/40"
      >
        <div className="flex flex-wrap items-center gap-x-2.5 gap-y-0.5 min-w-0">
          <span className="text-xs font-semibold text-stone-900 dark:text-stone-100">
            Overview &amp; Exam Prep
          </span>
          <span className="text-[11px] text-stone-500 dark:text-stone-400 tabular-nums">
            {stats.completionPercentage}% mastery · {stats.completedTopics}/{stats.totalTopics} topics
            {examPace.hasExamDate && examPace.daysRemaining !== null
              ? ` · ${examPace.isExamToday ? 'Exam today' : examPace.isExamPast ? 'Exam passed' : `${examPace.daysRemaining}d left`}`
              : ''}
            {revisionOverview.overdue > 0 ? ` · ${revisionOverview.overdue} rev overdue` : ''}
          </span>
        </div>
        <span className="text-stone-400 shrink-0">
          {isCollapsed ? <ChevronDown className="w-4 h-4" /> : <ChevronUp className="w-4 h-4" />}
        </span>
      </button>

      {!isCollapsed && (
        <div className="border-t border-stone-100 dark:border-stone-800 divide-y divide-stone-100 dark:divide-stone-800">
          {/* A. Unified Progress Summary (replaces both old stat grid AND duplicate progress bar card) */}
          <div className="px-4 py-4 sm:px-5">
            <div className="grid grid-cols-3 sm:grid-cols-6 gap-3 sm:gap-4">
              <div>
                <div className="text-[11px] text-stone-500 dark:text-stone-400">Subjects</div>
                <div className="mt-0.5 text-lg sm:text-xl font-semibold text-stone-900 dark:text-stone-50 tabular-nums">
                  {stats.totalSubjects}
                </div>
              </div>
              <div>
                <div className="text-[11px] text-stone-500 dark:text-stone-400">Chapters</div>
                <div className="mt-0.5 text-lg sm:text-xl font-semibold text-stone-900 dark:text-stone-50 tabular-nums">
                  {stats.totalChapters}
                </div>
              </div>
              <div>
                <div className="text-[11px] text-stone-500 dark:text-stone-400">Topics</div>
                <div className="mt-0.5 text-lg sm:text-xl font-semibold text-stone-900 dark:text-stone-50 tabular-nums">
                  {stats.totalTopics}
                </div>
              </div>
              <div>
                <div className="text-[11px] text-stone-500 dark:text-stone-400">Completed</div>
                <div className="mt-0.5 text-lg sm:text-xl font-semibold text-emerald-700 dark:text-emerald-400 tabular-nums">
                  {stats.completedTopics}
                </div>
              </div>
              <div>
                <div className="text-[11px] text-stone-500 dark:text-stone-400">Pending</div>
                <div className="mt-0.5 text-lg sm:text-xl font-semibold text-amber-700 dark:text-amber-400 tabular-nums">
                  {stats.pendingTopics}
                </div>
              </div>
              <div>
                <div className="text-[11px] text-stone-500 dark:text-stone-400">Mastery</div>
                <div className="mt-0.5 text-lg sm:text-xl font-semibold text-emerald-700 dark:text-emerald-400 tabular-nums">
                  {stats.completionPercentage}%
                </div>
              </div>
            </div>

            <div className="mt-3.5 flex items-center gap-3">
              <div
                className="flex-1 h-2 rounded-full bg-stone-100 dark:bg-stone-800 overflow-hidden"
                role="progressbar"
                aria-valuenow={stats.completionPercentage}
                aria-valuemin={0}
                aria-valuemax={100}
                aria-label="Overall syllabus completion"
              >
                <div
                  className="h-full rounded-full bg-emerald-500 transition-all duration-500"
                  style={{ width: `${stats.completionPercentage}%` }}
                />
              </div>
              <span className="text-[11px] text-stone-500 dark:text-stone-400 tabular-nums whitespace-nowrap shrink-0">
                {stats.totalStudyMinutes > 0
                  ? `${formatStudyMinutes(stats.totalStudyMinutes)} logged`
                  : `${stats.completedTopics}/${stats.totalTopics} done`}
              </span>
            </div>
          </div>

          {/* B. Exam Preparation Strip (compact 4-column hairline row) */}
          <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-4 divide-y sm:divide-y-0 sm:divide-x divide-stone-100 dark:divide-stone-800">
            {/* Countdown & Inline Date Edit */}
            <div className="px-4 py-3 sm:px-5">
              <div className="flex items-center justify-between gap-2">
                <span className="inline-flex items-center gap-1.5 text-[11px] font-medium text-stone-500 dark:text-stone-400">
                  <Calendar className="w-3.5 h-3.5 text-emerald-600 dark:text-emerald-400" />
                  <span>Exam Countdown</span>
                </span>
                {!isEditingExamDate && (
                  <button
                    type="button"
                    onClick={onStartEditExamDate}
                    className="text-[11px] font-medium text-emerald-700 dark:text-emerald-400 hover:underline cursor-pointer"
                  >
                    {currentPlan.examDate ? 'Edit' : 'Set date'}
                  </button>
                )}
              </div>

              {isEditingExamDate ? (
                <form onSubmit={onSaveInlineExamDate} className="mt-2 flex items-center gap-1.5">
                  <input
                    type="date"
                    value={inlineExamDate}
                    onChange={(e) => onChangeInlineExamDate(e.target.value)}
                    aria-label="Target exam date"
                    className="flex-1 min-w-0 min-h-[32px] px-2 py-1 rounded-md text-xs bg-stone-50 dark:bg-stone-800 border border-stone-200 dark:border-stone-700 text-stone-900 dark:text-stone-100"
                  />
                  <button
                    type="submit"
                    className="min-h-[32px] px-2.5 rounded-md bg-emerald-600 hover:bg-emerald-700 text-white text-xs font-semibold cursor-pointer"
                  >
                    Save
                  </button>
                  <button
                    type="button"
                    onClick={onCancelEditExamDate}
                    className="min-h-[32px] px-2 rounded-md text-xs text-stone-500 hover:bg-stone-100 dark:hover:bg-stone-800 cursor-pointer"
                  >
                    Cancel
                  </button>
                </form>
              ) : (
                <div className="mt-1 flex items-baseline gap-2">
                  <span className="text-base font-semibold text-stone-900 dark:text-stone-50 tabular-nums">
                    {examPace.hasExamDate && examPace.daysRemaining !== null
                      ? examPace.isExamToday
                        ? 'Today'
                        : examPace.isExamPast
                        ? `${Math.abs(examPace.daysRemaining)}d ago`
                        : `${examPace.daysRemaining} days`
                      : 'Not set'}
                  </span>
                  {currentPlan.examDate && (
                    <span className="text-[11px] text-stone-500 dark:text-stone-400 tabular-nums">
                      {formatShortDate(currentPlan.examDate)}
                    </span>
                  )}
                </div>
              )}
            </div>

            {/* Daily Pace & Readiness */}
            <div className="px-4 py-3 sm:px-5">
              <div className="inline-flex items-center gap-1.5 text-[11px] font-medium text-stone-500 dark:text-stone-400">
                <TrendingUp className="w-3.5 h-3.5 text-sky-600 dark:text-sky-400" />
                <span>Pace &amp; Readiness</span>
              </div>
              <div className="mt-1 flex items-baseline gap-2">
                <span className={`text-base font-semibold ${readinessTone}`}>
                  {examPace.readinessLabel}
                </span>
                {examPace.hasExamDate && !examPace.isExamPast && (
                  <span className="text-[11px] text-stone-500 dark:text-stone-400 tabular-nums">
                    {examPace.requiredTopicsPerDay.toFixed(1)}/day req
                  </span>
                )}
              </div>
            </div>

            {/* Mock Test Average */}
            <div className="px-4 py-3 sm:px-5">
              <div className="flex items-center justify-between gap-2">
                <span className="inline-flex items-center gap-1.5 text-[11px] font-medium text-stone-500 dark:text-stone-400">
                  <Award className="w-3.5 h-3.5 text-amber-600 dark:text-amber-400" />
                  <span>Mock Avg</span>
                </span>
                {onOpenMockTestModal && (
                  <button
                    type="button"
                    onClick={onOpenMockTestModal}
                    className="text-[11px] font-medium text-emerald-700 dark:text-emerald-400 hover:underline cursor-pointer"
                  >
                    Open
                  </button>
                )}
              </div>
              <div className="mt-1 flex items-baseline gap-2 tabular-nums">
                <span className="text-base font-semibold text-stone-900 dark:text-stone-50">
                  {examPace.avgMockScorePercent !== null
                    ? `${examPace.avgMockScorePercent}%`
                    : '—'}
                </span>
                <span className="text-[11px] text-stone-500 dark:text-stone-400">
                  {examPace.mockTestCount}{' '}
                  {examPace.mockTestCount === 1 ? 'test' : 'tests'}
                  {examPace.avgMockAccuracy !== null
                    ? ` · ${examPace.avgMockAccuracy}% acc`
                    : ''}
                </span>
              </div>
            </div>

            {/* Upcoming Revisions */}
            <div className="px-4 py-3 sm:px-5">
              <div className="flex items-center justify-between gap-2">
                <span className="inline-flex items-center gap-1.5 text-[11px] font-medium text-stone-500 dark:text-stone-400">
                  <RotateCcw className="w-3.5 h-3.5 text-purple-600 dark:text-purple-400" />
                  <span>Revisions Due</span>
                </span>
                {onOpenRevisionModal && (
                  <button
                    type="button"
                    onClick={onOpenRevisionModal}
                    className="text-[11px] font-medium text-purple-700 dark:text-purple-400 hover:underline cursor-pointer"
                  >
                    Queue
                  </button>
                )}
              </div>
              <div className="mt-1 flex items-baseline gap-2 tabular-nums">
                <span
                  className={`text-base font-semibold ${
                    revisionOverview.overdue > 0
                      ? 'text-rose-600 dark:text-rose-400'
                      : revisionsDueTodayCount > 0 || revisionOverview.dueToday > 0
                      ? 'text-amber-700 dark:text-amber-400'
                      : 'text-stone-900 dark:text-stone-50'
                  }`}
                >
                  {revisionsDueTodayCount} due
                </span>
                <span className="text-[11px] text-stone-500 dark:text-stone-400">
                  {revisionOverview.overdue > 0
                    ? `${revisionOverview.overdue} overdue · `
                    : ''}
                  {revisionOverview.upcoming} upcoming
                </span>
              </div>
            </div>
          </div>

          {/* C. Clickable Subject Progress + Upgraded Revision Tracker */}
          <div className="grid grid-cols-1 xl:grid-cols-12 divide-y xl:divide-y-0 xl:divide-x divide-stone-100 dark:divide-stone-800">
            {/* Subject Progress Grid */}
            <div className="xl:col-span-7 px-4 py-4 sm:px-5">
              <div className="flex items-center justify-between gap-2 mb-3">
                <h2 className="text-xs font-semibold text-stone-900 dark:text-stone-100 inline-flex items-center gap-1.5">
                  <BookOpen className="w-3.5 h-3.5 text-emerald-600 dark:text-emerald-400" />
                  <span>Subject Progress</span>
                </h2>
                <span className="text-[11px] text-stone-500 dark:text-stone-400">
                  Click to jump
                </span>
              </div>

              {stats.subjectStats.length === 0 ? (
                <p className="text-xs text-stone-500 dark:text-stone-400 py-3">
                  No subjects yet. Add your first subject to track chapter and topic mastery.
                </p>
              ) : (
                <div className="grid grid-cols-1 sm:grid-cols-2 gap-2">
                  {stats.subjectStats.map((sub) => (
                    <button
                      key={sub.subjectId}
                      type="button"
                      onClick={() => onJumpToSubject(sub.subjectId)}
                      className="text-left p-2.5 rounded-xl bg-stone-50/80 dark:bg-stone-800/50 hover:bg-emerald-50/60 dark:hover:bg-emerald-950/30 transition-colors cursor-pointer focus:outline-none focus-visible:ring-2 focus-visible:ring-emerald-500/40"
                    >
                      <div className="flex items-center justify-between gap-2 text-xs">
                        <div className="flex items-center gap-2 min-w-0">
                          <span className="text-sm shrink-0" aria-hidden="true">
                            {sub.icon || '📘'}
                          </span>
                          <span className="font-medium text-stone-800 dark:text-stone-200 truncate">
                            {sub.subjectName}
                          </span>
                        </div>
                        <div className="flex items-center gap-1.5 shrink-0 tabular-nums text-[11px]">
                          <span className="text-stone-500 dark:text-stone-400">
                            {sub.completedTopics}/{sub.totalTopics}
                          </span>
                          <span className="font-semibold text-stone-900 dark:text-stone-100">
                            {sub.percentage}%
                          </span>
                        </div>
                      </div>
                      <div className="mt-2 h-1.5 rounded-full bg-stone-200/80 dark:bg-stone-700 overflow-hidden">
                        <div
                          className="h-full rounded-full transition-all duration-500"
                          style={{
                            width: `${sub.percentage}%`,
                            backgroundColor: sub.color || '#10b981',
                          }}
                        />
                      </div>
                    </button>
                  ))}
                </div>
              )}
            </div>

            {/* Upgraded Revision Tracker */}
            <div className="xl:col-span-5 px-4 py-4 sm:px-5">
              <div className="flex items-center justify-between gap-2 mb-3">
                <h2 className="text-xs font-semibold text-stone-900 dark:text-stone-100 inline-flex items-center gap-1.5">
                  <RotateCcw className="w-3.5 h-3.5 text-purple-600 dark:text-purple-400" />
                  <span>Revision Tracker</span>
                </h2>
                <span className="text-[11px] text-stone-500 dark:text-stone-400 tabular-nums">
                  {revisionOverview.totalSynced} synced
                </span>
              </div>

              {/* R1 / R2 / R3 bars */}
              <div className="space-y-2">
                {(
                  [
                    { label: 'R1', count: revisionOverview.r1Done, desc: 'First pass' },
                    { label: 'R2', count: revisionOverview.r2Done, desc: 'Second pass' },
                    { label: 'R3', count: revisionOverview.r3Done, desc: 'Final pass' },
                  ] as const
                ).map((item) => {
                  const pct =
                    revisionOverview.totalTopics > 0
                      ? Math.round((item.count / rDenom) * 100)
                      : 0;
                  return (
                    <div key={item.label} className="flex items-center gap-2.5 text-xs">
                      <span className="w-7 font-mono font-semibold text-purple-700 dark:text-purple-400 shrink-0">
                        {item.label}
                      </span>
                      <div className="flex-1 h-1.5 rounded-full bg-stone-100 dark:bg-stone-800 overflow-hidden">
                        <div
                          className="h-full rounded-full bg-purple-500 transition-all duration-500"
                          style={{ width: `${pct}%` }}
                        />
                      </div>
                      <span className="w-16 text-right text-[11px] text-stone-600 dark:text-stone-300 tabular-nums shrink-0">
                        {item.count}/{revisionOverview.totalTopics}
                      </span>
                    </div>
                  );
                })}
              </div>

              {/* Real status counts (clickable to filter topic list!) */}
              <div className="mt-4 pt-3 border-t border-stone-100 dark:border-stone-800 grid grid-cols-2 sm:grid-cols-4 xl:grid-cols-2 gap-2">
                <button
                  type="button"
                  onClick={() => onFilterByRevisionDue('due_today')}
                  className="text-left p-2 rounded-lg bg-amber-50/70 dark:bg-amber-950/30 hover:bg-amber-100/70 dark:hover:bg-amber-950/50 transition-colors cursor-pointer"
                >
                  <div className="text-[11px] text-amber-800 dark:text-amber-300">Due Today</div>
                  <div className="text-sm font-semibold text-amber-900 dark:text-amber-200 tabular-nums">
                    {revisionOverview.dueToday}
                  </div>
                </button>

                <button
                  type="button"
                  onClick={() => onFilterByRevisionDue('overdue')}
                  className="text-left p-2 rounded-lg bg-rose-50/70 dark:bg-rose-950/30 hover:bg-rose-100/70 dark:hover:bg-rose-950/50 transition-colors cursor-pointer"
                >
                  <div className="text-[11px] text-rose-700 dark:text-rose-300">Overdue</div>
                  <div className="text-sm font-semibold text-rose-800 dark:text-rose-200 tabular-nums">
                    {revisionOverview.overdue}
                  </div>
                </button>

                <button
                  type="button"
                  onClick={() => onFilterByRevisionDue('upcoming')}
                  className="text-left p-2 rounded-lg bg-purple-50/70 dark:bg-purple-950/30 hover:bg-purple-100/70 dark:hover:bg-purple-950/50 transition-colors cursor-pointer"
                >
                  <div className="text-[11px] text-purple-700 dark:text-purple-300">Upcoming</div>
                  <div className="text-sm font-semibold text-purple-800 dark:text-purple-200 tabular-nums">
                    {revisionOverview.upcoming}
                  </div>
                </button>

                <button
                  type="button"
                  onClick={() => onFilterByRevisionDue('completed')}
                  className="text-left p-2 rounded-lg bg-emerald-50/70 dark:bg-emerald-950/30 hover:bg-emerald-100/70 dark:hover:bg-emerald-950/50 transition-colors cursor-pointer"
                >
                  <div className="text-[11px] text-emerald-700 dark:text-emerald-300">Completed</div>
                  <div className="text-sm font-semibold text-emerald-800 dark:text-emerald-200 tabular-nums">
                    {revisionOverview.completedSchedules}
                  </div>
                </button>
              </div>
            </div>
          </div>

          {/* D. Today's Planned Topics */}
          {todayPlanned.length > 0 && (
            <div className="px-4 py-3.5 sm:px-5 bg-stone-50/60 dark:bg-stone-900/40">
              <div className="flex items-center justify-between gap-2 mb-2.5">
                <h2 className="text-xs font-semibold text-stone-900 dark:text-stone-100 inline-flex items-center gap-1.5">
                  <Sparkles className="w-3.5 h-3.5 text-emerald-600 dark:text-emerald-400" />
                  <span>Today&apos;s Planned Topics</span>
                </h2>
                <span className="text-[11px] text-stone-500 dark:text-stone-400 tabular-nums">
                  {todayPlanned.length} scheduled
                </span>
              </div>

              <div className="grid grid-cols-1 md:grid-cols-2 xl:grid-cols-3 gap-2">
                {todayPlanned.map((item) => {
                  const statusMeta = getStatusMeta(item.topic.status);
                  const diffMeta = getDifficultyMeta(item.topic.difficulty);
                  const isDone = item.topic.status === 'completed';

                  return (
                    <div
                      key={item.topic.id}
                      className="flex items-center justify-between gap-2.5 p-2.5 rounded-xl bg-white dark:bg-stone-900 border border-stone-200/70 dark:border-stone-800"
                    >
                      <div className="flex items-start gap-2 min-w-0 flex-1">
                        <button
                          type="button"
                          onClick={() =>
                            onUpdateTopicStatus(
                              item.subjectId,
                              item.chapterId,
                              item.topic.id,
                              isDone ? 'not_started' : 'completed'
                            )
                          }
                          title={isDone ? 'Mark as not started' : 'Mark as completed'}
                          aria-label={
                            isDone
                              ? `Mark ${item.topic.name} as not started`
                              : `Mark ${item.topic.name} as completed`
                          }
                          className={`mt-0.5 w-4 h-4 rounded-full border flex items-center justify-center shrink-0 transition-colors cursor-pointer ${
                            isDone
                              ? 'bg-emerald-600 border-emerald-600 text-white'
                              : 'border-stone-300 dark:border-stone-600 hover:border-emerald-500'
                          }`}
                        >
                          {isDone && <Check className="w-2.5 h-2.5 stroke-[3]" />}
                        </button>

                        <div className="min-w-0 flex-1">
                          <div className="text-[11px] text-stone-500 dark:text-stone-400 truncate">
                            {item.subjectName} · {item.chapterName}
                          </div>
                          <div
                            className={`text-xs font-medium truncate ${
                              isDone
                                ? 'line-through text-stone-400 dark:text-stone-500'
                                : 'text-stone-900 dark:text-stone-100'
                            }`}
                          >
                            {item.topic.name}
                          </div>
                          <div className="mt-0.5 flex items-center gap-1.5 text-[10px]">
                            <span className={statusMeta.textClass}>{statusMeta.shortLabel}</span>
                            <span className="text-stone-300 dark:text-stone-700" aria-hidden="true">·</span>
                            <span className={diffMeta.textClass}>{diffMeta.label}</span>
                          </div>
                        </div>
                      </div>

                      <button
                        type="button"
                        onClick={() => onStartFocusForTopic(item.topic, item.subjectName)}
                        aria-label={`Start Focus session for ${item.topic.name}`}
                        className="min-h-[34px] px-2.5 rounded-lg bg-emerald-50 hover:bg-emerald-100 dark:bg-emerald-950/50 dark:hover:bg-emerald-900/60 text-emerald-700 dark:text-emerald-300 text-[11px] font-semibold inline-flex items-center gap-1 whitespace-nowrap shrink-0 cursor-pointer"
                      >
                        <Play className="w-3 h-3 fill-current" />
                        <span>Focus</span>
                      </button>
                    </div>
                  );
                })}
              </div>
            </div>
          )}
        </div>
      )}
    </section>
  );
};
