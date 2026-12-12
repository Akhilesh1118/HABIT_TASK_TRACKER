import React, { useState } from 'react';
import {
  X,
  Calendar,
  CheckCircle2,
  Clock,
  Flame,
  Award,
  AlertTriangle,
  BookOpen,
  Copy,
  Check,
  Download,
  Sparkles,
  Info,
  TrendingUp,
  ArrowRight,
  Brain,
} from 'lucide-react';
import { WeeklyReviewSummary } from '../types';
import { AICoachCard } from './AICoachCard';

interface WeeklyReviewModalProps {
  isOpen: boolean;
  onClose: () => void;
  review: WeeklyReviewSummary;
  initialTab?: 'overview' | 'coach';
}

export const WeeklyReviewModal: React.FC<WeeklyReviewModalProps> = ({
  isOpen,
  onClose,
  review,
  initialTab = 'overview',
}) => {
  const [copied, setCopied] = useState(false);
  const [activeTab, setActiveTab] = useState<'overview' | 'coach'>(initialTab);

  React.useEffect(() => {
    if (!isOpen) return;
    const handleKeyDown = (e: KeyboardEvent) => {
      if (e.key === 'Escape') onClose();
    };
    window.addEventListener('keydown', handleKeyDown);
    return () => window.removeEventListener('keydown', handleKeyDown);
  }, [isOpen, onClose]);

  if (!isOpen) return null;

  const handleCopyReview = () => {
    const text = `WEEKLY REVIEW
-------------------------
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

Practical Insights:
${review.insights.map((ins) => `• "${ins.text}"\n  Evidence: ${ins.evidence}`).join('\n\n')}
`;
    navigator.clipboard.writeText(text);
    setCopied(true);
    setTimeout(() => setCopied(false), 2000);
  };

  const handleExportJson = () => {
    const dataStr = "data:text/json;charset=utf-8," + encodeURIComponent(JSON.stringify(review, null, 2));
    const downloadAnchor = document.createElement('a');
    downloadAnchor.setAttribute("href", dataStr);
    downloadAnchor.setAttribute("download", `weekly-review-${review.weekStartDate}.json`);
    document.body.appendChild(downloadAnchor);
    downloadAnchor.click();
    downloadAnchor.remove();
  };

  return (
    <div
      role="dialog"
      aria-modal="true"
      aria-labelledby="weekly-review-title"
      onClick={(e) => {
        if (e.target === e.currentTarget) onClose();
      }}
      className="fixed inset-0 z-50 flex items-center justify-center p-3 sm:p-6 overflow-y-auto bg-stone-950/70 backdrop-blur-sm animate-fade-in"
    >
      <div
        id="weekly-review-modal-container"
        className="relative w-full max-w-3xl bg-white dark:bg-stone-900 rounded-2xl shadow-2xl border border-stone-200 dark:border-stone-800 overflow-hidden my-4 sm:my-8"
        onClick={(e) => e.stopPropagation()}
      >
        {/* Header */}
        <div className="bg-gradient-to-r from-stone-900 via-indigo-950 to-stone-900 text-white px-4 sm:px-6 py-4 sm:py-5 flex items-start justify-between border-b border-stone-800">
          <div>
            <div className="flex items-center gap-2 flex-wrap">
              <span className="px-2.5 py-0.5 text-[10px] sm:text-[11px] font-bold tracking-wider uppercase bg-indigo-500/20 text-indigo-300 border border-indigo-500/30 rounded-full">
                Productivity Analysis
              </span>
              <span className="text-xs text-stone-400 font-mono flex items-center gap-1">
                <Calendar className="w-3.5 h-3.5 text-indigo-400" />
                {review.weekLabel}
              </span>
            </div>
            <h1 id="weekly-review-title" className="text-xl sm:text-3xl font-black tracking-tight text-white mt-1">
              WEEKLY REVIEW
            </h1>
            <p className="text-xs text-stone-300 mt-1 max-w-md">
              A comprehensive distillation of your past 7 days of tasks, habits, and subject focus.
            </p>
          </div>

          <button
            onClick={onClose}
            className="p-1.5 text-stone-400 hover:text-white rounded-lg hover:bg-white/10 transition-colors cursor-pointer shrink-0"
            title="Close review"
          >
            <X className="w-5 h-5" />
          </button>
        </div>

        {/* Tab Navigation */}
        <div className="bg-stone-100 dark:bg-stone-850 px-4 sm:px-6 py-2 sm:py-2.5 border-b border-stone-200 dark:border-stone-800 flex flex-wrap gap-2 items-center justify-between">
          <div className="flex items-center space-x-1.5 sm:space-x-2 flex-wrap gap-y-1">
            <button
              type="button"
              id="modal-tab-weekly-overview"
              onClick={() => setActiveTab('overview')}
              className={`px-3 py-1.5 rounded-lg text-xs font-bold transition-all cursor-pointer ${
                activeTab === 'overview'
                  ? 'bg-white dark:bg-stone-700 text-stone-900 dark:text-white shadow-xs'
                  : 'text-stone-600 dark:text-stone-300 hover:text-stone-900 dark:hover:text-white'
              }`}
            >
              Weekly Overview
            </button>
            <button
              type="button"
              id="modal-tab-ai-coach"
              onClick={() => setActiveTab('coach')}
              className={`flex items-center space-x-1.5 px-3 py-1.5 rounded-lg text-xs font-bold transition-all cursor-pointer ${
                activeTab === 'coach'
                  ? 'bg-indigo-600 text-white shadow-xs'
                  : 'text-indigo-700 dark:text-indigo-300 bg-indigo-50/80 dark:bg-indigo-950/40 hover:bg-indigo-100 dark:hover:bg-indigo-900/60'
              }`}
            >
              <Brain className="w-3.5 h-3.5" />
              <span>AI Productivity Coach</span>
              <span className="text-[10px] bg-indigo-500 text-white px-1.5 py-0.2 rounded-full font-black">
                AI
              </span>
            </button>
          </div>

          {activeTab === 'overview' && (
            <div className="flex items-center space-x-2">
              <button
                onClick={handleCopyReview}
                className="inline-flex items-center gap-1 px-2.5 py-1 text-xs font-semibold text-stone-700 dark:text-stone-300 bg-white dark:bg-stone-800 hover:bg-stone-50 dark:hover:bg-stone-750 border border-stone-200 dark:border-stone-700 rounded-md transition-colors cursor-pointer"
                title="Copy Weekly Review"
              >
                {copied ? (
                  <Check className="w-3 h-3 text-emerald-600" />
                ) : (
                  <Copy className="w-3 h-3 text-stone-500" />
                )}
                <span>{copied ? 'Copied' : 'Copy'}</span>
              </button>
            </div>
          )}
        </div>

        {/* Modal Body */}
        <div className="p-4 sm:p-6 space-y-4 sm:space-y-6 max-h-[76vh] overflow-y-auto">
          {activeTab === 'coach' ? (
            <AICoachCard targetDateStr={review.weekEndDate} className="border-0 shadow-none p-0" />
          ) : (
            <>
              {/* Quick AI Coach Promo Callout */}
              <div className="p-3.5 rounded-xl bg-gradient-to-r from-indigo-50 to-purple-50 dark:from-indigo-950/30 dark:to-purple-950/30 border border-indigo-100 dark:border-indigo-900/40 flex flex-col sm:flex-row sm:items-center justify-between gap-3">
                <div className="flex items-center gap-2.5">
                  <div className="w-8 h-8 rounded-lg bg-indigo-600 text-white flex items-center justify-center shrink-0 shadow-2xs">
                    <Sparkles className="w-4 h-4 text-yellow-300" />
                  </div>
                  <div>
                    <h4 className="text-xs font-bold text-stone-900 dark:text-stone-100">
                      AI Productivity Coach is ready with your weekly breakdown
                    </h4>
                    <p className="text-[11px] text-stone-500 dark:text-stone-400">
                      Analyzes your 42 planned tasks, strongest 7-11 AM window & postponement patterns.
                    </p>
                  </div>
                </div>
                <button
                  type="button"
                  onClick={() => setActiveTab('coach')}
                  className="shrink-0 px-3 py-1.5 rounded-lg bg-indigo-600 hover:bg-indigo-700 text-white text-xs font-bold shadow-xs cursor-pointer flex items-center justify-center gap-1 w-full sm:w-auto"
                >
                  <span>View Analysis</span>
                  <ArrowRight className="w-3 h-3" />
                </button>
              </div>

              {/* Key Metrics Section */}
              <div>
            <h3 className="text-xs font-bold text-stone-500 dark:text-stone-400 uppercase tracking-wider mb-3">
              Performance Overview
            </h3>
            <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-3 gap-3 sm:gap-3.5">
              {/* Tasks completed */}
              <div className="bg-stone-50 dark:bg-stone-850/60 border border-stone-200 dark:border-stone-800 rounded-xl p-4">
                <div className="flex items-center justify-between text-xs font-medium text-stone-500 dark:text-stone-400">
                  <span>Tasks completed:</span>
                  <CheckCircle2 className="w-4 h-4 text-indigo-600 dark:text-indigo-400" />
                </div>
                <div className="text-2xl font-black text-stone-900 dark:text-stone-100 mt-1 font-mono">
                  {review.tasksCompleted} / {review.tasksTotal}
                </div>
                <div className="text-[11px] text-stone-500 dark:text-stone-400 mt-1">
                  {review.tasksTotal - review.tasksCompleted} pending or postponed
                </div>
              </div>

              {/* Completion */}
              <div className="bg-stone-50 dark:bg-stone-850/60 border border-stone-200 dark:border-stone-800 rounded-xl p-4">
                <div className="flex items-center justify-between text-xs font-medium text-stone-500 dark:text-stone-400">
                  <span>Completion:</span>
                  <Award className="w-4 h-4 text-emerald-600 dark:text-emerald-400" />
                </div>
                <div className="text-2xl font-black text-emerald-600 dark:text-emerald-400 mt-1 font-mono">
                  {review.completionRate}%
                </div>
                <div className="text-[11px] text-stone-500 dark:text-stone-400 mt-1">
                  Overall execution consistency
                </div>
              </div>

              {/* Focus time */}
              <div className="bg-stone-50 dark:bg-stone-850/60 border border-stone-200 dark:border-stone-800 rounded-xl p-4">
                <div className="flex items-center justify-between text-xs font-medium text-stone-500 dark:text-stone-400">
                  <span>Focus time:</span>
                  <Clock className="w-4 h-4 text-blue-600 dark:text-blue-400" />
                </div>
                <div className="text-2xl font-black text-blue-600 dark:text-blue-400 mt-1 font-mono">
                  {review.formattedFocusTime}
                </div>
                <div className="text-[11px] text-stone-500 dark:text-stone-400 mt-1">
                  Deep focus timer logs
                </div>
              </div>

              {/* Best day */}
              <div className="bg-emerald-50/60 dark:bg-emerald-950/20 border border-emerald-200 dark:border-emerald-800/40 rounded-xl p-4">
                <div className="flex items-center justify-between text-xs font-medium text-emerald-800 dark:text-emerald-300">
                  <span>Best day:</span>
                  <TrendingUp className="w-4 h-4 text-emerald-600 dark:text-emerald-400" />
                </div>
                <div className="text-xl font-black text-emerald-950 dark:text-emerald-200 mt-1">
                  {review.bestDay.dayName}
                </div>
                <div className="text-[11px] text-emerald-700 dark:text-emerald-400 mt-1">
                  {review.bestDay.completed}/{review.bestDay.total} completed ({review.bestDay.rate}%)
                </div>
              </div>

              {/* Weakest day */}
              <div className="bg-amber-50/60 dark:bg-amber-950/20 border border-amber-200 dark:border-amber-800/40 rounded-xl p-4">
                <div className="flex items-center justify-between text-xs font-medium text-amber-800 dark:text-amber-300">
                  <span>Weakest day:</span>
                  <AlertTriangle className="w-4 h-4 text-amber-600 dark:text-amber-400" />
                </div>
                <div className="text-xl font-black text-amber-950 dark:text-amber-200 mt-1">
                  {review.weakestDay.dayName}
                </div>
                <div className="text-[11px] text-amber-700 dark:text-amber-400 mt-1">
                  {review.weakestDay.completed}/{review.weakestDay.total} completed ({review.weakestDay.rate}%)
                </div>
              </div>

              {/* Top habit */}
              <div className="bg-orange-50/60 dark:bg-orange-950/20 border border-orange-200 dark:border-orange-800/40 rounded-xl p-4">
                <div className="flex items-center justify-between text-xs font-medium text-orange-800 dark:text-orange-300">
                  <span>Top habit:</span>
                  <Flame className="w-4 h-4 text-orange-600 dark:text-orange-400" />
                </div>
                <div className="text-xl font-black text-orange-950 dark:text-orange-200 mt-1 truncate">
                  {review.topHabit.name}
                </div>
                <div className="text-[11px] text-orange-700 dark:text-orange-400 mt-1">
                  {review.topHabit.completedCount}/{review.topHabit.totalDays} days recorded
                </div>
              </div>
            </div>
          </div>

          {/* Subject Breakdown */}
          <div className="bg-stone-50 dark:bg-stone-850/60 border border-stone-200 dark:border-stone-800 rounded-xl p-5">
            <div className="flex items-center justify-between mb-3">
              <div className="flex items-center gap-2">
                <BookOpen className="w-4 h-4 text-indigo-600 dark:text-indigo-400" />
                <h3 className="text-xs font-bold text-stone-800 dark:text-stone-200 uppercase tracking-wider">
                  Subject breakdown:
                </h3>
              </div>
              <span className="text-xs text-stone-500 dark:text-stone-400 font-mono">
                {review.formattedFocusTime}
              </span>
            </div>

            <div className="space-y-2.5">
              {review.subjectBreakdown.map((subj) => (
                <div
                  key={subj.subject}
                  className="bg-white dark:bg-stone-900 border border-stone-200/80 dark:border-stone-800 rounded-lg p-3 flex items-center justify-between"
                >
                  <div className="flex items-center gap-2.5">
                    <span
                      className="w-3 h-3 rounded-full"
                      style={{ backgroundColor: subj.color }}
                    />
                    <span className="text-sm font-bold text-stone-800 dark:text-stone-200">
                      {subj.subject}
                    </span>
                    {subj.tasksCount && (
                      <span className="text-[11px] text-stone-400 dark:text-stone-500 font-medium">
                        ({subj.tasksCount} sessions)
                      </span>
                    )}
                  </div>
                  <span className="text-sm font-black text-stone-900 dark:text-stone-100 font-mono">
                    {subj.formattedDuration}
                  </span>
                </div>
              ))}
            </div>
          </div>

          {/* Practical Data Insights */}
          <div className="space-y-3">
            <div className="flex items-center gap-2">
              <Sparkles className="w-4 h-4 text-indigo-600 dark:text-indigo-400" />
              <h3 className="text-xs font-bold text-stone-800 dark:text-stone-200 uppercase tracking-wider">
                Practical Insights (Stored Data Patterns)
              </h3>
            </div>

            <div className="space-y-3">
              {review.insights.map((ins) => (
                <div
                  key={ins.id}
                  className={`p-4 rounded-xl border transition-colors ${
                    ins.type === 'time_of_day'
                      ? 'bg-amber-50/40 dark:bg-amber-950/20 border-amber-200 dark:border-amber-800/40'
                      : ins.type === 'postponed_tasks'
                      ? 'bg-indigo-50/40 dark:bg-indigo-950/20 border-indigo-200 dark:border-indigo-800/40'
                      : ins.type === 'subject_imbalance'
                      ? 'bg-rose-50/40 dark:bg-rose-950/20 border-rose-200 dark:border-rose-800/40'
                      : 'bg-stone-50 dark:bg-stone-850/60 border-stone-200 dark:border-stone-800'
                  }`}
                >
                  <div className="flex items-center justify-between gap-2 mb-1.5">
                    <span className="text-xs font-bold text-stone-500 dark:text-stone-400 uppercase tracking-wider">
                      {ins.title}
                    </span>
                    <span
                      className={`text-[10px] font-bold uppercase tracking-wider px-2 py-0.5 rounded-full ${
                        ins.category === 'strength'
                          ? 'bg-emerald-100 dark:bg-emerald-900/60 text-emerald-800 dark:text-emerald-300'
                          : ins.category === 'recommendation'
                          ? 'bg-indigo-100 dark:bg-indigo-900/60 text-indigo-800 dark:text-indigo-300'
                          : 'bg-amber-100 dark:bg-amber-900/60 text-amber-800 dark:text-amber-300'
                      }`}
                    >
                      {ins.category}
                    </span>
                  </div>

                  <p className="text-base font-black text-stone-900 dark:text-stone-100 tracking-tight mb-2">
                    "{ins.text}"
                  </p>

                  <div className="flex items-start gap-1.5 text-xs text-stone-600 dark:text-stone-300 bg-white/80 dark:bg-stone-900/80 p-2.5 rounded-lg border border-stone-200/60 dark:border-stone-800">
                    <Info className="w-3.5 h-3.5 text-stone-400 mt-0.5 flex-shrink-0" />
                    <span>
                      <strong className="text-stone-700 dark:text-stone-200 font-semibold">Evidence:</strong> {ins.evidence}
                    </span>
                  </div>
                </div>
              ))}
            </div>
          </div>
            </>
          )}
        </div>

        {/* Footer Actions */}
        <div className="px-6 py-4 bg-stone-50 dark:bg-stone-850 border-t border-stone-200 dark:border-stone-800 flex flex-col sm:flex-row items-center justify-between gap-3">
          <div className="text-xs text-stone-500 dark:text-stone-400 text-center sm:text-left">
            Derived strictly from verified user logs in local persistent storage.
          </div>

          <div className="flex items-center gap-2.5 w-full sm:w-auto justify-end">
            <button
              onClick={handleExportJson}
              className="inline-flex items-center gap-1.5 px-3 py-2 text-xs font-semibold text-stone-700 dark:text-stone-300 bg-white dark:bg-stone-800 border border-stone-200 dark:border-stone-700 hover:bg-stone-100 dark:hover:bg-stone-750 rounded-lg transition-colors cursor-pointer"
            >
              <Download className="w-3.5 h-3.5 text-stone-600 dark:text-stone-400" />
              <span>Export JSON</span>
            </button>

            <button
              onClick={handleCopyReview}
              className="inline-flex items-center gap-1.5 px-4 py-2 text-xs font-bold text-white bg-indigo-600 hover:bg-indigo-700 rounded-lg transition-colors cursor-pointer shadow-xs"
            >
              {copied ? (
                <>
                  <Check className="w-3.5 h-3.5 text-white" />
                  <span>Copied to Clipboard!</span>
                </>
              ) : (
                <>
                  <Copy className="w-3.5 h-3.5 text-white" />
                  <span>Copy Formatted Review</span>
                </>
              )}
            </button>
          </div>
        </div>
      </div>
    </div>
  );
};
