import React from 'react';
import {
  X,
  BarChart3,
  TrendingUp,
  Award,
  AlertTriangle,
  Clock,
  CheckCircle2,
  BookOpen,
  PieChart as PieIcon,
  RefreshCw,
} from 'lucide-react';
import type { SyllabusPlan, SyllabusStats } from '../../types';
import { calculateSyllabusStats } from '../../utils/syllabusUtils';

interface SyllabusAnalyticsModalProps {
  isOpen: boolean;
  onClose: () => void;
  plan: SyllabusPlan | null;
}

export const SyllabusAnalyticsModal: React.FC<SyllabusAnalyticsModalProps> = ({
  isOpen,
  onClose,
  plan,
}) => {
  if (!isOpen || !plan) return null;

  const stats: SyllabusStats = calculateSyllabusStats(plan);

  const formatHours = (mins: number) => {
    const h = Math.floor(mins / 60);
    const m = mins % 60;
    if (h > 0) return `${h}h ${m}m`;
    return `${m}m`;
  };

  return (
    <div className="fixed inset-0 z-50 flex items-center justify-center p-4 bg-stone-950/75 backdrop-blur-xs animate-in fade-in duration-150">
      <div className="relative w-full max-w-3xl max-h-[90vh] bg-white dark:bg-stone-900 border border-stone-200 dark:border-stone-800 rounded-3xl shadow-2xl p-6 text-stone-900 dark:text-stone-100 overflow-y-auto">
        {/* Header */}
        <div className="flex items-center justify-between pb-4 border-b border-stone-100 dark:border-stone-800">
          <div className="flex items-center space-x-3">
            <div className="w-10 h-10 rounded-2xl bg-emerald-500/10 dark:bg-emerald-500/20 text-emerald-600 dark:text-emerald-400 flex items-center justify-center">
              <BarChart3 className="w-5 h-5" />
            </div>
            <div>
              <h2 className="text-lg font-bold">Syllabus Analytics &amp; Mastery Report</h2>
              <p className="text-xs text-stone-500 dark:text-stone-400">
                Detailed quantitative insights for {plan.title}
              </p>
            </div>
          </div>
          <button
            onClick={onClose}
            className="p-2 rounded-xl hover:bg-stone-100 dark:hover:bg-stone-800 text-stone-400 hover:text-stone-600 transition-colors cursor-pointer"
          >
            <X className="w-5 h-5" />
          </button>
        </div>

        {/* High-Level Metric Tiles */}
        <div className="grid grid-cols-2 sm:grid-cols-4 gap-3 mt-4">
          <div className="p-3.5 rounded-2xl bg-stone-50 dark:bg-stone-850 border border-stone-200/80 dark:border-stone-800">
            <span className="text-[11px] font-semibold text-stone-500 dark:text-stone-400">
              Overall Progress
            </span>
            <div className="flex items-baseline space-x-2 mt-1">
              <span className="text-2xl font-black font-mono text-emerald-600 dark:text-emerald-400">
                {stats.completionPercentage}%
              </span>
            </div>
            <p className="text-[10px] text-stone-500 mt-1">
              {stats.completedTopics} of {stats.totalTopics} topics
            </p>
          </div>

          <div className="p-3.5 rounded-2xl bg-stone-50 dark:bg-stone-850 border border-stone-200/80 dark:border-stone-800">
            <span className="text-[11px] font-semibold text-stone-500 dark:text-stone-400">
              Total Study Time
            </span>
            <div className="flex items-baseline space-x-2 mt-1">
              <span className="text-2xl font-black font-mono text-sky-600 dark:text-sky-400">
                {formatHours(stats.totalStudyMinutes)}
              </span>
            </div>
            <p className="text-[10px] text-stone-500 mt-1">Focus Mode logged</p>
          </div>

          <div className="p-3.5 rounded-2xl bg-stone-50 dark:bg-stone-850 border border-stone-200/80 dark:border-stone-800">
            <span className="text-[11px] font-semibold text-stone-500 dark:text-stone-400">
              Total Revisions Done
            </span>
            <div className="flex items-baseline space-x-2 mt-1">
              <span className="text-2xl font-black font-mono text-purple-600 dark:text-purple-400">
                {stats.totalRevisionsCompleted}
              </span>
            </div>
            <p className="text-[10px] text-stone-500 mt-1">
              R1: {stats.r1CompletedCount} • R2: {stats.r2CompletedCount} • R3: {stats.r3CompletedCount}
            </p>
          </div>

          <div className="p-3.5 rounded-2xl bg-stone-50 dark:bg-stone-850 border border-stone-200/80 dark:border-stone-800">
            <span className="text-[11px] font-semibold text-stone-500 dark:text-stone-400">
              Pending Topics
            </span>
            <div className="flex items-baseline space-x-2 mt-1">
              <span className="text-2xl font-black font-mono text-amber-600 dark:text-amber-400">
                {stats.pendingTopics}
              </span>
            </div>
            <p className="text-[10px] text-stone-500 mt-1">
              {stats.needsRevisionTopics} require review
            </p>
          </div>
        </div>

        {/* Highlights: Strongest vs Area Needing Attention */}
        <div className="grid grid-cols-1 sm:grid-cols-2 gap-3 mt-4">
          <div className="p-4 rounded-2xl bg-emerald-500/10 border border-emerald-500/20 text-emerald-900 dark:text-emerald-200 flex items-start space-x-3">
            <div className="p-2 rounded-xl bg-emerald-500/20 text-emerald-600 dark:text-emerald-400 shrink-0">
              <Award className="w-5 h-5" />
            </div>
            <div>
              <span className="text-[10px] uppercase font-bold tracking-wider text-emerald-700 dark:text-emerald-300">
                Most Completed Subject
              </span>
              <h4 className="text-sm font-bold mt-0.5">
                {stats.mostCompletedSubject?.name || 'All Pending'}
              </h4>
              <p className="text-xs text-emerald-700 dark:text-emerald-400 mt-1">
                {stats.mostCompletedSubject
                  ? `Achieved ${stats.mostCompletedSubject.percentage}% completion across all chapters.`
                  : 'Get started by completing your first topic!'}
              </p>
            </div>
          </div>

          <div className="p-4 rounded-2xl bg-amber-500/10 border border-amber-500/20 text-amber-900 dark:text-amber-200 flex items-start space-x-3">
            <div className="p-2 rounded-xl bg-amber-500/20 text-amber-600 dark:text-amber-400 shrink-0">
              <AlertTriangle className="w-5 h-5" />
            </div>
            <div>
              <span className="text-[10px] uppercase font-bold tracking-wider text-amber-700 dark:text-amber-300">
                Subject Requiring Focus
              </span>
              <h4 className="text-sm font-bold mt-0.5">
                {stats.leastCompletedSubject?.name || 'None'}
              </h4>
              <p className="text-xs text-amber-700 dark:text-amber-400 mt-1">
                {stats.leastCompletedSubject
                  ? `Currently at ${stats.leastCompletedSubject.percentage}%. Schedule study sessions to balance coverage.`
                  : 'Great job maintaining steady progress!'}
              </p>
            </div>
          </div>
        </div>

        {/* Subject-Wise Progress Breakdown */}
        <div className="mt-6">
          <h3 className="text-xs font-bold uppercase tracking-wider text-stone-500 dark:text-stone-400 mb-3 flex items-center space-x-1.5">
            <BarChart3 className="w-4 h-4 text-emerald-500" />
            <span>Subject-Wise Completion Rates</span>
          </h3>

          <div className="space-y-3">
            {stats.subjectStats.map((sub) => (
              <div
                key={sub.subjectId}
                className="p-3.5 rounded-2xl border border-stone-200/80 dark:border-stone-800 bg-stone-50/50 dark:bg-stone-850/50"
              >
                <div className="flex items-center justify-between text-xs font-bold mb-2">
                  <div className="flex items-center space-x-2">
                    <span className="text-base">{sub.icon}</span>
                    <span>{sub.subjectName}</span>
                  </div>
                  <div className="flex items-center space-x-3 font-mono text-[11px]">
                    <span className="text-stone-500">
                      {sub.completedTopics}/{sub.totalTopics} topics
                    </span>
                    <span className="text-sky-600 dark:text-sky-400 font-semibold">
                      ⏱️ {formatHours(sub.studyTimeMinutes)}
                    </span>
                    <span className="font-bold text-stone-900 dark:text-stone-100">
                      {sub.percentage}%
                    </span>
                  </div>
                </div>

                {/* Progress bar */}
                <div className="w-full h-2.5 rounded-full bg-stone-200 dark:bg-stone-800 overflow-hidden">
                  <div
                    className="h-full rounded-full transition-all duration-500"
                    style={{
                      width: `${sub.percentage}%`,
                      backgroundColor: sub.color || '#10b981',
                    }}
                  />
                </div>
              </div>
            ))}
          </div>
        </div>

        {/* Study Time Allocation Distribution */}
        <div className="mt-6 pt-6 border-t border-stone-100 dark:border-stone-800">
          <h3 className="text-xs font-bold uppercase tracking-wider text-stone-500 dark:text-stone-400 mb-3 flex items-center space-x-1.5">
            <Clock className="w-4 h-4 text-sky-500" />
            <span>Study Time Allocation by Subject</span>
          </h3>

          <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
            {stats.subjectStats.map((sub) => {
              const share =
                stats.totalStudyMinutes > 0
                  ? Math.round((sub.studyTimeMinutes / stats.totalStudyMinutes) * 100)
                  : 0;

              return (
                <div
                  key={`time-${sub.subjectId}`}
                  className="flex items-center justify-between p-3 rounded-xl bg-stone-50 dark:bg-stone-850 border border-stone-200/80 dark:border-stone-800"
                >
                  <div className="flex items-center space-x-2 min-w-0">
                    <span
                      className="w-3 h-3 rounded-full shrink-0"
                      style={{ backgroundColor: sub.color || '#10b981' }}
                    />
                    <span className="text-xs font-semibold truncate">{sub.subjectName}</span>
                  </div>
                  <div className="flex items-center space-x-2 shrink-0 font-mono text-xs">
                    <span className="font-bold">{formatHours(sub.studyTimeMinutes)}</span>
                    <span className="text-[10px] text-stone-500">({share}%)</span>
                  </div>
                </div>
              );
            })}
          </div>
        </div>

        {/* Footer */}
        <div className="flex justify-end pt-5 mt-6 border-t border-stone-100 dark:border-stone-800">
          <button
            type="button"
            onClick={onClose}
            className="px-5 py-2 rounded-xl text-xs font-bold bg-stone-900 hover:bg-stone-800 dark:bg-stone-100 dark:hover:bg-white text-white dark:text-stone-900 transition-all cursor-pointer"
          >
            Close Report
          </button>
        </div>
      </div>
    </div>
  );
};
