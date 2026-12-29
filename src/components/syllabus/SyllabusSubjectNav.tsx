import React from 'react';
import type { SyllabusSubject } from '../../types';

interface SyllabusSubjectNavProps {
  subjects: SyllabusSubject[];
  activeSubjectId: string | null;
  onJumpToSubject: (subjectId: string) => void;
  onExpandAll: () => void;
  onCollapseAll: () => void;
}

function getSubjectProgress(subject: SyllabusSubject): {
  completed: number;
  total: number;
  pct: number;
} {
  let total = 0;
  let completed = 0;
  for (const ch of subject.chapters || []) {
    for (const top of ch.topics || []) {
      total += 1;
      if (top.status === 'completed') completed += 1;
    }
  }
  return {
    completed,
    total,
    pct: total > 0 ? Math.round((completed / total) * 100) : 0,
  };
}

export const SyllabusSubjectNav: React.FC<SyllabusSubjectNavProps> = ({
  subjects,
  activeSubjectId,
  onJumpToSubject,
  onExpandAll,
  onCollapseAll,
}) => {
  if (subjects.length === 0) return null;

  return (
    <>
      {/* Desktop Sticky Subject Rail */}
      <aside
        aria-label="Subject navigation"
        className="hidden lg:flex lg:flex-col lg:w-56 xl:w-60 lg:shrink-0 lg:sticky lg:top-[var(--app-header-offset,5rem)] lg:self-start max-h-[calc(100vh-7rem)] overflow-y-auto rounded-2xl bg-white dark:bg-stone-900 border border-stone-200/80 dark:border-stone-800 p-3"
      >
        <div className="flex items-center justify-between px-1.5 pb-2 mb-1.5 border-b border-stone-100 dark:border-stone-800">
          <span className="text-[11px] font-semibold text-stone-500 dark:text-stone-400">
            Subjects ({subjects.length})
          </span>
          <div className="flex items-center gap-1.5 text-[11px]">
            <button
              type="button"
              onClick={onExpandAll}
              className="text-stone-500 hover:text-emerald-700 dark:text-stone-400 dark:hover:text-emerald-400 cursor-pointer"
            >
              Expand
            </button>
            <span className="text-stone-300 dark:text-stone-700" aria-hidden="true">·</span>
            <button
              type="button"
              onClick={onCollapseAll}
              className="text-stone-500 hover:text-stone-800 dark:text-stone-400 dark:hover:text-stone-200 cursor-pointer"
            >
              Collapse
            </button>
          </div>
        </div>

        <nav className="space-y-1">
          {subjects.map((sub) => {
            const prog = getSubjectProgress(sub);
            const isActive = activeSubjectId === sub.id;
            return (
              <button
                key={sub.id}
                type="button"
                onClick={() => onJumpToSubject(sub.id)}
                className={`w-full text-left px-2.5 py-2 rounded-lg transition-colors cursor-pointer focus:outline-none focus-visible:ring-2 focus-visible:ring-emerald-500/40 ${
                  isActive
                    ? 'bg-emerald-50 dark:bg-emerald-950/50 text-emerald-900 dark:text-emerald-200'
                    : 'hover:bg-stone-50 dark:hover:bg-stone-800/60 text-stone-700 dark:text-stone-300'
                }`}
              >
                <div className="flex items-center justify-between gap-2 text-xs">
                  <span className="flex items-center gap-1.5 min-w-0">
                    <span className="text-sm shrink-0" aria-hidden="true">
                      {sub.icon || '📘'}
                    </span>
                    <span className="font-medium truncate">{sub.name}</span>
                  </span>
                  <span className="text-[11px] tabular-nums text-stone-500 dark:text-stone-400 shrink-0">
                    {prog.pct}%
                  </span>
                </div>
                <div className="mt-1.5 h-1 rounded-full bg-stone-100 dark:bg-stone-800 overflow-hidden">
                  <div
                    className="h-full rounded-full transition-all duration-300"
                    style={{
                      width: `${prog.pct}%`,
                      backgroundColor: sub.color || '#10b981',
                    }}
                  />
                </div>
              </button>
            );
          })}
        </nav>
      </aside>

      {/* Mobile Horizontal Jump Strip */}
      <div
        aria-label="Quick jump to subject"
        className="lg:hidden flex items-center gap-1.5 overflow-x-auto pb-1 -mx-1 px-1"
      >
        {subjects.map((sub) => {
          const prog = getSubjectProgress(sub);
          const isActive = activeSubjectId === sub.id;
          return (
            <button
              key={sub.id}
              type="button"
              onClick={() => onJumpToSubject(sub.id)}
              className={`min-h-[36px] px-3 py-1.5 rounded-lg text-xs font-medium inline-flex items-center gap-1.5 whitespace-nowrap shrink-0 border transition-colors cursor-pointer ${
                isActive
                  ? 'bg-emerald-50 dark:bg-emerald-950/50 border-emerald-200 dark:border-emerald-800 text-emerald-800 dark:text-emerald-200'
                  : 'bg-white dark:bg-stone-900 border-stone-200/80 dark:border-stone-800 text-stone-700 dark:text-stone-300'
              }`}
            >
              <span aria-hidden="true">{sub.icon || '📘'}</span>
              <span>{sub.name}</span>
              <span className="text-[11px] tabular-nums text-stone-500 dark:text-stone-400">
                {prog.pct}%
              </span>
            </button>
          );
        })}
      </div>
    </>
  );
};
