import React from 'react';
import {
  BookOpen,
  Plus,
  BarChart3,
  Sparkles,
  Upload,
  Edit2,
} from 'lucide-react';
import type { SyllabusPlan } from '../../types';

interface SyllabusHeaderProps {
  plans: SyllabusPlan[];
  currentPlan: SyllabusPlan | null;
  onSelectPlan: (planId: string) => void;
  onOpenNewPlan: () => void;
  onOpenEditPlan: () => void;
  onOpenTemplates: () => void;
  onOpenImport: () => void;
  onOpenAnalytics: () => void;
  onOpenAddSubject: () => void;
}

export const SyllabusHeader: React.FC<SyllabusHeaderProps> = ({
  plans,
  currentPlan,
  onSelectPlan,
  onOpenNewPlan,
  onOpenEditPlan,
  onOpenTemplates,
  onOpenImport,
  onOpenAnalytics,
  onOpenAddSubject,
}) => {
  return (
    <header className="rounded-2xl bg-white dark:bg-stone-900 border border-stone-200/80 dark:border-stone-800 px-4 py-4 sm:px-6 sm:py-5">
      <div className="flex flex-col gap-4">
        {/* Top Row: Identity + Plan Switcher & Primary CTA */}
        <div className="flex flex-col lg:flex-row lg:items-center lg:justify-between gap-3">
          <div className="flex items-start gap-3 min-w-0">
            <div className="w-10 h-10 rounded-xl bg-emerald-50 dark:bg-emerald-950/60 border border-emerald-200/70 dark:border-emerald-800/70 text-emerald-600 dark:text-emerald-400 flex items-center justify-center shrink-0">
              <BookOpen className="w-5 h-5" />
            </div>
            <div className="min-w-0 flex-1">
              <div className="flex flex-wrap items-center gap-x-2 gap-y-0.5 text-[11px] font-medium text-stone-500 dark:text-stone-400">
                <span>Syllabus</span>
                {currentPlan?.targetExam && (
                  <>
                    <span aria-hidden="true">·</span>
                    <span className="text-emerald-700 dark:text-emerald-400 font-semibold">
                      {currentPlan.targetExam}
                    </span>
                  </>
                )}
              </div>
              <h1 className="text-lg sm:text-xl font-semibold tracking-tight text-stone-900 dark:text-stone-50 truncate">
                {currentPlan?.title || 'Study Syllabus'}
              </h1>
              {currentPlan?.description && (
                <p className="text-xs sm:text-sm text-stone-500 dark:text-stone-400 mt-0.5 line-clamp-1">
                  {currentPlan.description}
                </p>
              )}
            </div>
          </div>

          <div className="flex flex-col sm:flex-row sm:items-center gap-2 shrink-0">
            {plans.length > 0 && (
              <select
                value={currentPlan?.id || ''}
                onChange={(e) => onSelectPlan(e.target.value)}
                aria-label="Select syllabus plan"
                className="w-full sm:w-auto sm:max-w-[240px] min-h-[40px] px-3 py-2 rounded-lg text-xs font-medium bg-stone-50 dark:bg-stone-800 border border-stone-200 dark:border-stone-700 text-stone-800 dark:text-stone-100 focus:outline-none focus-visible:ring-2 focus-visible:ring-emerald-500/40 cursor-pointer truncate"
              >
                {plans.map((p) => (
                  <option key={p.id} value={p.id}>
                    {p.title}
                    {p.targetExam ? ` (${p.targetExam})` : ''}
                  </option>
                ))}
              </select>
            )}

            {currentPlan && (
              <button
                type="button"
                onClick={onOpenAddSubject}
                className="min-h-[40px] px-3.5 py-2 rounded-lg text-xs font-semibold bg-emerald-600 hover:bg-emerald-700 active:bg-emerald-800 text-white transition-colors inline-flex items-center justify-center gap-1.5 whitespace-nowrap shrink-0 cursor-pointer focus:outline-none focus-visible:ring-2 focus-visible:ring-emerald-500/50"
              >
                <Plus className="w-3.5 h-3.5" />
                <span>Add Subject</span>
              </button>
            )}
          </div>
        </div>

        {/* Bottom Utility Row: Secondary Actions */}
        <div className="flex flex-wrap items-center gap-1.5 pt-3 border-t border-stone-100 dark:border-stone-800/80">
          {currentPlan && (
            <>
              <button
                type="button"
                onClick={onOpenAnalytics}
                className="min-h-[36px] px-2.5 py-1.5 rounded-lg text-xs font-medium text-stone-600 dark:text-stone-300 hover:text-stone-900 dark:hover:text-stone-100 hover:bg-stone-100 dark:hover:bg-stone-800 transition-colors inline-flex items-center gap-1.5 whitespace-nowrap shrink-0 cursor-pointer focus:outline-none focus-visible:ring-2 focus-visible:ring-emerald-500/40"
              >
                <BarChart3 className="w-3.5 h-3.5 text-emerald-600 dark:text-emerald-400" />
                <span>Analytics</span>
              </button>

              <button
                type="button"
                onClick={onOpenEditPlan}
                className="min-h-[36px] px-2.5 py-1.5 rounded-lg text-xs font-medium text-stone-600 dark:text-stone-300 hover:text-stone-900 dark:hover:text-stone-100 hover:bg-stone-100 dark:hover:bg-stone-800 transition-colors inline-flex items-center gap-1.5 whitespace-nowrap shrink-0 cursor-pointer focus:outline-none focus-visible:ring-2 focus-visible:ring-emerald-500/40"
              >
                <Edit2 className="w-3.5 h-3.5 text-stone-400" />
                <span>Edit Plan</span>
              </button>

              <span className="hidden sm:inline-block h-4 w-px bg-stone-200 dark:bg-stone-800 mx-0.5" aria-hidden="true" />
            </>
          )}

          <button
            type="button"
            onClick={onOpenTemplates}
            className="min-h-[36px] px-2.5 py-1.5 rounded-lg text-xs font-medium text-stone-600 dark:text-stone-300 hover:text-stone-900 dark:hover:text-stone-100 hover:bg-stone-100 dark:hover:bg-stone-800 transition-colors inline-flex items-center gap-1.5 whitespace-nowrap shrink-0 cursor-pointer focus:outline-none focus-visible:ring-2 focus-visible:ring-emerald-500/40"
          >
            <Sparkles className="w-3.5 h-3.5 text-stone-400" />
            <span>Templates</span>
          </button>

          <button
            type="button"
            onClick={onOpenImport}
            className="min-h-[36px] px-2.5 py-1.5 rounded-lg text-xs font-medium text-stone-600 dark:text-stone-300 hover:text-stone-900 dark:hover:text-stone-100 hover:bg-stone-100 dark:hover:bg-stone-800 transition-colors inline-flex items-center gap-1.5 whitespace-nowrap shrink-0 cursor-pointer focus:outline-none focus-visible:ring-2 focus-visible:ring-emerald-500/40"
          >
            <Upload className="w-3.5 h-3.5 text-stone-400" />
            <span>Import</span>
          </button>

          <button
            type="button"
            onClick={onOpenNewPlan}
            className="min-h-[36px] px-2.5 py-1.5 rounded-lg text-xs font-medium text-emerald-700 dark:text-emerald-400 hover:bg-emerald-50 dark:hover:bg-emerald-950/40 transition-colors inline-flex items-center gap-1.5 whitespace-nowrap shrink-0 ml-auto cursor-pointer focus:outline-none focus-visible:ring-2 focus-visible:ring-emerald-500/40"
          >
            <Plus className="w-3.5 h-3.5" />
            <span>New Plan</span>
          </button>
        </div>
      </div>
    </header>
  );
};
