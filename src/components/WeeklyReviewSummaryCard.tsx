import React, { useState } from 'react';
import {
  Calendar,
  CheckCircle2,
  Clock,
  Flame,
  Award,
  AlertTriangle,
  BookOpen,
  Sun,
  Moon,
  Calculator,
  TrendingUp,
  AlertCircle,
  Copy,
  Check,
  Maximize2,
  Sparkles,
  Info,
  Brain,
} from 'lucide-react';
import { WeeklyReviewSummary, WeeklyReviewInsight } from '../types';

interface WeeklyReviewSummaryCardProps {
  review: WeeklyReviewSummary;
  onOpenFullModal?: () => void;
  className?: string;
  showExpandButton?: boolean;
}

export const WeeklyReviewSummaryCard: React.FC<WeeklyReviewSummaryCardProps> = ({
  review,
  onOpenFullModal,
  className = '',
  showExpandButton = true,
}) => {
  const [copied, setCopied] = useState(false);
  const [selectedInsightTab, setSelectedInsightTab] = useState<'all' | 'strength' | 'recommendation'>('all');

  const handleCopyReview = () => {
    const text = `WEEKLY REVIEW
--------------------
Tasks completed:
${review.tasksCompleted} / ${review.tasksTotal}

Completion:
${review.completionRate}%

Focus time:
${review.formattedFocusTime}

Best day:
${review.bestDay.dayName}

Weakest day:
${review.weakestDay.dayName}

Top habit:
${review.topHabit.name}

Subject breakdown:
${review.subjectBreakdown.map((s) => `${s.subject} ${s.formattedDuration}`).join('\n')}

Key Insights:
${review.insights.map((ins) => `• "${ins.text}" (${ins.evidence})`).join('\n')}
`;
    navigator.clipboard.writeText(text);
    setCopied(true);
    setTimeout(() => setCopied(false), 2000);
  };

  const getInsightIcon = (ins: WeeklyReviewInsight) => {
    switch (ins.type) {
      case 'time_of_day':
        return <Sun className="w-4 h-4 text-amber-500" aria-hidden="true" />;
      case 'postponed_tasks':
        return <Moon className="w-4 h-4 text-indigo-500 dark:text-indigo-400" aria-hidden="true" />;
      case 'subject_imbalance':
        return <Calculator className="w-4 h-4 text-rose-500 dark:text-rose-400" aria-hidden="true" />;
      case 'best_day':
        return <TrendingUp className="w-4 h-4 text-emerald-600 dark:text-emerald-400" aria-hidden="true" />;
      case 'weakest_day':
        return <AlertCircle className="w-4 h-4 text-amber-600 dark:text-amber-400" aria-hidden="true" />;
      case 'habit_consistency':
        return <Flame className="w-4 h-4 text-orange-500" aria-hidden="true" />;
      default:
        return <Sparkles className="w-4 h-4 text-emerald-600 dark:text-emerald-400" aria-hidden="true" />;
    }
  };

  const filteredInsights = review.insights.filter((ins) => {
    if (selectedInsightTab === 'all') return true;
    return ins.category === selectedInsightTab;
  });

  // Calculate total subject minutes for the visual proportional bar
  const totalSubjectMins = review.subjectBreakdown.reduce((sum, s) => sum + s.studyMinutes, 0) || 1;

  return (
    <div
      id="weekly-productivity-review-card"
      className={`bg-white dark:bg-stone-900 rounded-2xl border border-stone-200/90 dark:border-stone-800 shadow-xs overflow-hidden transition-colors ${className}`}
    >
      {/* Top Banner & Header */}
      <div className="bg-stone-50/70 dark:bg-stone-950/50 px-5 py-4 sm:px-6 sm:py-5 border-b border-stone-200/80 dark:border-stone-800">
        <div className="flex flex-col sm:flex-row sm:items-center sm:justify-between gap-3">
          <div>
            <div className="flex items-center flex-wrap gap-2">
              <span className="text-[11px] font-semibold tracking-wider uppercase text-emerald-700 dark:text-emerald-400">
                7-Day Performance Review
              </span>
              <span className="text-stone-300 dark:text-stone-700" aria-hidden="true">·</span>
              <span className="text-xs text-stone-500 dark:text-stone-400 font-mono tabular-nums flex items-center gap-1">
                <Calendar className="w-3.5 h-3.5 text-stone-400 dark:text-stone-500" aria-hidden="true" />
                {review.weekLabel}
              </span>
            </div>
            <h2 className="text-lg sm:text-xl font-bold tracking-tight text-stone-900 dark:text-stone-100 mt-1">
              Weekly Review
            </h2>
          </div>

          <div className="flex items-center flex-wrap gap-2 self-start sm:self-auto">
            <button
              type="button"
              onClick={handleCopyReview}
              aria-live="polite"
              className="min-h-[36px] sm:min-h-[34px] inline-flex items-center gap-1.5 px-3 py-1.5 text-xs font-medium text-stone-700 dark:text-stone-200 hover:text-stone-900 dark:hover:text-white bg-white dark:bg-stone-900 hover:bg-stone-100 dark:hover:bg-stone-800 border border-stone-200 dark:border-stone-700 rounded-xl transition-all duration-150 ease-out active:scale-95 cursor-pointer focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-emerald-500/60"
              title="Copy formatted summary to clipboard"
            >
              {copied ? (
                <>
                  <Check className="w-3.5 h-3.5 text-emerald-600 dark:text-emerald-400" aria-hidden="true" />
                  <span className="text-emerald-700 dark:text-emerald-400 font-semibold">Copied</span>
                </>
              ) : (
                <>
                  <Copy className="w-3.5 h-3.5 text-stone-500 dark:text-stone-400" aria-hidden="true" />
                  <span>Copy Summary</span>
                </>
              )}
            </button>

            {showExpandButton && onOpenFullModal && (
              <>
                <button
                  type="button"
                  id="btn-open-coach-from-card"
                  onClick={onOpenFullModal}
                  className="min-h-[36px] sm:min-h-[34px] inline-flex items-center gap-1.5 px-3 py-1.5 text-xs font-semibold text-white bg-emerald-600 hover:bg-emerald-700 rounded-xl transition-all duration-150 ease-out active:scale-95 cursor-pointer shadow-xs focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-emerald-500/60"
                  title="Open AI Productivity Coach Analysis"
                >
                  <Brain className="w-3.5 h-3.5" aria-hidden="true" />
                  <span>AI Coach</span>
                </button>

                <button
                  type="button"
                  onClick={onOpenFullModal}
                  className="min-h-[36px] sm:min-h-[34px] inline-flex items-center gap-1.5 px-3 py-1.5 text-xs font-semibold text-stone-800 dark:text-stone-200 bg-stone-200/70 hover:bg-stone-200 dark:bg-stone-800 dark:hover:bg-stone-700 rounded-xl transition-all duration-150 ease-out active:scale-95 cursor-pointer focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-emerald-500/60"
                  title="Expand full breakdown modal"
                >
                  <Maximize2 className="w-3.5 h-3.5 text-stone-600 dark:text-stone-400" aria-hidden="true" />
                  <span>Drilldown</span>
                </button>
              </>
            )}
          </div>
        </div>
      </div>

      {/* Core Summary Metrics Grid */}
      <div className="p-5 sm:p-6 space-y-6">
        <div className="grid grid-cols-2 sm:grid-cols-3 lg:grid-cols-6 gap-3">
          {/* 1. Tasks completed */}
          <div className="bg-stone-50/80 dark:bg-stone-800/50 border border-stone-200/80 dark:border-stone-800 rounded-xl p-3.5 flex flex-col justify-between">
            <div className="flex items-center justify-between text-xs font-medium text-stone-500 dark:text-stone-400 mb-1.5">
              <span>Tasks done</span>
              <CheckCircle2 className="w-4 h-4 text-emerald-600 dark:text-emerald-400 shrink-0" aria-hidden="true" />
            </div>
            <div className="text-xl sm:text-2xl font-bold text-stone-900 dark:text-stone-100 tracking-tight font-mono tabular-nums">
              {review.tasksCompleted}{' '}
              <span className="text-xs font-medium text-stone-400 dark:text-stone-500">/ {review.tasksTotal}</span>
            </div>
            <div className="mt-2.5 w-full bg-stone-200/80 dark:bg-stone-700/70 rounded-full h-1.5 overflow-hidden">
              <div
                className="bg-emerald-600 dark:bg-emerald-500 h-1.5 rounded-full transition-all duration-500"
                style={{ width: `${Math.min(100, review.completionRate)}%` }}
              />
            </div>
          </div>

          {/* 2. Completion */}
          <div className="bg-stone-50/80 dark:bg-stone-800/50 border border-stone-200/80 dark:border-stone-800 rounded-xl p-3.5 flex flex-col justify-between">
            <div className="flex items-center justify-between text-xs font-medium text-stone-500 dark:text-stone-400 mb-1.5">
              <span>Completion</span>
              <Award className="w-4 h-4 text-emerald-600 dark:text-emerald-400 shrink-0" aria-hidden="true" />
            </div>
            <div className="text-xl sm:text-2xl font-bold text-emerald-700 dark:text-emerald-400 tracking-tight font-mono tabular-nums">
              {review.completionRate}%
            </div>
            <div className="text-[11px] text-stone-500 dark:text-stone-400 font-medium mt-1">
              {review.completionRate >= 80 ? 'High execution' : 'Steady pace'}
            </div>
          </div>

          {/* 3. Focus time */}
          <div className="bg-stone-50/80 dark:bg-stone-800/50 border border-stone-200/80 dark:border-stone-800 rounded-xl p-3.5 flex flex-col justify-between">
            <div className="flex items-center justify-between text-xs font-medium text-stone-500 dark:text-stone-400 mb-1.5">
              <span>Focus time</span>
              <Clock className="w-4 h-4 text-sky-600 dark:text-sky-400 shrink-0" aria-hidden="true" />
            </div>
            <div className="text-xl sm:text-2xl font-bold text-stone-900 dark:text-stone-100 tracking-tight font-mono tabular-nums">
              {review.formattedFocusTime}
            </div>
            <div className="text-[11px] text-stone-500 dark:text-stone-400 font-medium mt-1 tabular-nums">
              {Math.round(review.focusSeconds / 3600)}h deep work
            </div>
          </div>

          {/* 4. Best day */}
          <div className="bg-emerald-50/60 dark:bg-emerald-950/25 border border-emerald-200/70 dark:border-emerald-900/50 rounded-xl p-3.5 flex flex-col justify-between">
            <div className="flex items-center justify-between text-xs font-medium text-emerald-800 dark:text-emerald-300 mb-1.5">
              <span>Best day</span>
              <TrendingUp className="w-4 h-4 text-emerald-600 dark:text-emerald-400 shrink-0" aria-hidden="true" />
            </div>
            <div className="text-lg sm:text-xl font-bold text-emerald-900 dark:text-emerald-200 tracking-tight truncate">
              {review.bestDay.dayName}
            </div>
            <div className="text-[11px] text-emerald-700 dark:text-emerald-400 font-medium mt-1 tabular-nums">
              {review.bestDay.completed}/{review.bestDay.total} · {review.bestDay.rate}%
            </div>
          </div>

          {/* 5. Weakest day */}
          <div className="bg-amber-50/60 dark:bg-amber-950/25 border border-amber-200/70 dark:border-amber-900/50 rounded-xl p-3.5 flex flex-col justify-between">
            <div className="flex items-center justify-between text-xs font-medium text-amber-800 dark:text-amber-300 mb-1.5">
              <span>Weakest day</span>
              <AlertTriangle className="w-4 h-4 text-amber-600 dark:text-amber-400 shrink-0" aria-hidden="true" />
            </div>
            <div className="text-lg sm:text-xl font-bold text-amber-900 dark:text-amber-200 tracking-tight truncate">
              {review.weakestDay.dayName}
            </div>
            <div className="text-[11px] text-amber-700 dark:text-amber-400 font-medium mt-1 tabular-nums">
              {review.weakestDay.completed}/{review.weakestDay.total} · {review.weakestDay.rate}%
            </div>
          </div>

          {/* 6. Top habit */}
          <div className="bg-stone-50/80 dark:bg-stone-800/50 border border-stone-200/80 dark:border-stone-800 rounded-xl p-3.5 flex flex-col justify-between">
            <div className="flex items-center justify-between text-xs font-medium text-stone-500 dark:text-stone-400 mb-1.5">
              <span>Top habit</span>
              <Flame className="w-4 h-4 text-orange-500 shrink-0" aria-hidden="true" />
            </div>
            <div className="text-base sm:text-lg font-bold text-stone-900 dark:text-stone-100 tracking-tight truncate" title={review.topHabit.name}>
              {review.topHabit.name}
            </div>
            <div className="text-[11px] text-stone-500 dark:text-stone-400 font-medium mt-1 tabular-nums">
              {review.topHabit.completedCount}/{review.topHabit.totalDays} days
            </div>
          </div>
        </div>

        {/* Subject Breakdown Section */}
        <div className="bg-stone-50/70 dark:bg-stone-800/40 border border-stone-200/80 dark:border-stone-800 rounded-xl p-4 sm:p-5">
          <div className="flex flex-col sm:flex-row sm:items-center sm:justify-between gap-2 mb-3">
            <div className="flex items-center gap-2">
              <BookOpen className="w-4 h-4 text-emerald-600 dark:text-emerald-400" aria-hidden="true" />
              <h3 className="text-xs font-semibold tracking-wider text-stone-900 dark:text-stone-100 uppercase">
                Subject Breakdown
              </h3>
            </div>
            <span className="text-xs text-stone-500 dark:text-stone-400 font-medium tabular-nums">
              Total study time: {review.formattedFocusTime}
            </span>
          </div>

          {/* Stacked Proportional Bar */}
          <div className="w-full h-2.5 bg-stone-200/80 dark:bg-stone-800 rounded-full overflow-hidden flex gap-0.5 mb-4">
            {review.subjectBreakdown.map((subj) => {
              if (subj.studyMinutes <= 0) return null;
              const widthPct = Math.max(3, Math.round((subj.studyMinutes / totalSubjectMins) * 100));
              return (
                <div
                  key={subj.subject}
                  className="h-full first:rounded-l-full last:rounded-r-full transition-all duration-300"
                  style={{ width: `${widthPct}%`, backgroundColor: subj.color }}
                  title={`${subj.subject}: ${subj.formattedDuration} (${widthPct}%)`}
                />
              );
            })}
          </div>

          {/* Subject Pills Grid */}
          <div className="grid grid-cols-2 sm:grid-cols-4 gap-2.5">
            {review.subjectBreakdown.map((subj) => (
              <div
                key={subj.subject}
                className="bg-white dark:bg-stone-900 border border-stone-200/70 dark:border-stone-800 rounded-xl p-2.5 flex items-center justify-between"
              >
                <div className="flex items-center gap-2 min-w-0">
                  <span
                    className="w-2.5 h-2.5 rounded-full flex-shrink-0"
                    style={{ backgroundColor: subj.color }}
                    aria-hidden="true"
                  />
                  <span className="text-xs font-medium text-stone-700 dark:text-stone-300 truncate">
                    {subj.subject}
                  </span>
                </div>
                <span className="text-xs font-bold text-stone-900 dark:text-stone-100 font-mono tabular-nums ml-2 flex-shrink-0">
                  {subj.formattedDuration}
                </span>
              </div>
            ))}
          </div>
        </div>

        {/* Practical Stored-Data Insights */}
        <div className="space-y-3.5">
          <div className="flex flex-col sm:flex-row sm:items-center sm:justify-between gap-2.5">
            <div>
              <div className="flex items-center gap-1.5">
                <Sparkles className="w-4 h-4 text-emerald-600 dark:text-emerald-400" aria-hidden="true" />
                <h3 className="text-xs font-semibold tracking-wider text-stone-900 dark:text-stone-100 uppercase">
                  Practical Data Insights
                </h3>
              </div>
              <p className="text-xs text-stone-500 dark:text-stone-400 mt-0.5">
                Observed directly from your stored task timestamps, completion logs, and focus sessions.
              </p>
            </div>

            <div
              role="tablist"
              aria-label="Filter weekly insights"
              className="flex items-center gap-0.5 bg-stone-100/90 dark:bg-stone-950 border border-stone-200/70 dark:border-stone-800 p-1 rounded-xl self-start sm:self-auto text-xs font-medium text-stone-600 dark:text-stone-300"
            >
              <button
                type="button"
                role="tab"
                aria-selected={selectedInsightTab === 'all'}
                onClick={() => setSelectedInsightTab('all')}
                className={`min-h-[32px] sm:min-h-0 px-2.5 py-1 rounded-lg transition-all duration-150 ease-out active:scale-95 cursor-pointer whitespace-nowrap focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-emerald-500/60 ${
                  selectedInsightTab === 'all'
                    ? 'bg-white dark:bg-stone-800 text-stone-900 dark:text-white shadow-2xs font-semibold'
                    : 'hover:text-stone-900 dark:hover:text-white'
                }`}
              >
                All ({review.insights.length})
              </button>
              <button
                type="button"
                role="tab"
                aria-selected={selectedInsightTab === 'strength'}
                onClick={() => setSelectedInsightTab('strength')}
                className={`min-h-[32px] sm:min-h-0 px-2.5 py-1 rounded-lg transition-all duration-150 ease-out active:scale-95 cursor-pointer whitespace-nowrap focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-emerald-500/60 ${
                  selectedInsightTab === 'strength'
                    ? 'bg-white dark:bg-stone-800 text-stone-900 dark:text-white shadow-2xs font-semibold'
                    : 'hover:text-stone-900 dark:hover:text-white'
                }`}
              >
                Strengths
              </button>
              <button
                type="button"
                role="tab"
                aria-selected={selectedInsightTab === 'recommendation'}
                onClick={() => setSelectedInsightTab('recommendation')}
                className={`min-h-[32px] sm:min-h-0 px-2.5 py-1 rounded-lg transition-all duration-150 ease-out active:scale-95 cursor-pointer whitespace-nowrap focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-emerald-500/60 ${
                  selectedInsightTab === 'recommendation'
                    ? 'bg-white dark:bg-stone-800 text-stone-900 dark:text-white shadow-2xs font-semibold'
                    : 'hover:text-stone-900 dark:hover:text-white'
                }`}
              >
                Actionable
              </button>
            </div>
          </div>

          <div className="grid grid-cols-1 md:grid-cols-3 gap-3.5">
            {filteredInsights.map((ins) => (
              <div
                key={ins.id}
                className="rounded-xl p-4 border border-stone-200/80 dark:border-stone-800 bg-stone-50/60 dark:bg-stone-800/40 hover:border-stone-300 dark:hover:border-stone-700 transition-colors flex flex-col justify-between"
              >
                <div>
                  <div className="flex items-center justify-between gap-2 mb-2.5">
                    <span className="p-1.5 rounded-lg bg-white dark:bg-stone-900 shadow-2xs border border-stone-200/60 dark:border-stone-800">
                      {getInsightIcon(ins)}
                    </span>
                    <span
                      className={`text-[10px] font-semibold uppercase tracking-wider px-2 py-0.5 rounded-md ${
                        ins.category === 'strength'
                          ? 'bg-emerald-100/80 dark:bg-emerald-950/60 text-emerald-800 dark:text-emerald-300'
                          : ins.category === 'recommendation'
                          ? 'bg-indigo-100/80 dark:bg-indigo-950/60 text-indigo-800 dark:text-indigo-300'
                          : 'bg-amber-100/80 dark:bg-amber-950/60 text-amber-800 dark:text-amber-300'
                      }`}
                    >
                      {ins.category}
                    </span>
                  </div>

                  <div className="text-sm font-semibold text-stone-900 dark:text-stone-100 tracking-tight leading-snug mb-2">
                    &ldquo;{ins.text}&rdquo;
                  </div>
                </div>

                <div className="mt-3 pt-2.5 border-t border-stone-200/60 dark:border-stone-800">
                  <div className="text-[11px] text-stone-600 dark:text-stone-400 leading-relaxed flex items-start gap-1.5">
                    <Info className="w-3.5 h-3.5 text-stone-400 dark:text-stone-500 mt-0.5 flex-shrink-0" aria-hidden="true" />
                    <span>{ins.evidence}</span>
                  </div>
                </div>
              </div>
            ))}
          </div>
        </div>
      </div>
    </div>
  );
};
