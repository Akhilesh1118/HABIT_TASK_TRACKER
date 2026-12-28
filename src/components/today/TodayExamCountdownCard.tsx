import React, { useState, useEffect } from 'react';
import { CalendarClock, ArrowRight, BookOpen } from 'lucide-react';
import type { MockTestRecord, SyllabusPlan } from '../../types';
import { storageService } from '../../services/storageService';
import {
  computeExamPaceWithStudyGoal,
  formatHoursMinutes,
  resolveActiveExamPlan,
} from '../../utils/todayExecution';

export interface TodayExamCountdownCardProps {
  todayDate: string;
  plans: SyllabusPlan[];
  mockTests: MockTestRecord[];
  dailyGoalHours: number;
  onPlanUpdated: () => void;
  onOpenSyllabus?: () => void;
}

const READINESS_TEXT_CLASSES = {
  completed: 'text-emerald-700 dark:text-emerald-400',
  on_track: 'text-emerald-700 dark:text-emerald-400',
  needs_push: 'text-amber-700 dark:text-amber-400',
  behind_pace: 'text-rose-700 dark:text-rose-400',
  unscheduled: 'text-stone-600 dark:text-stone-400',
} as const;

export const TodayExamCountdownCard: React.FC<TodayExamCountdownCardProps> = React.memo(({
  todayDate,
  plans,
  mockTests,
  dailyGoalHours,
  onPlanUpdated,
  onOpenSyllabus,
}) => {
  const [selectedPlanId, setSelectedPlanId] = useState<string>(() => {
    const active = resolveActiveExamPlan(plans);
    return active?.id || '';
  });
  const [isEditingDate, setIsEditingDate] = useState(false);
  const [draftDate, setDraftDate] = useState('');
  const [dateError, setDateError] = useState<string | null>(null);

  useEffect(() => {
    if (!plans.length) {
      setSelectedPlanId('');
      return;
    }
    if (!selectedPlanId || !plans.some((p) => p.id === selectedPlanId)) {
      const resolved = resolveActiveExamPlan(plans);
      setSelectedPlanId(resolved?.id || '');
    }
  }, [plans, selectedPlanId]);

  const activePlan = resolveActiveExamPlan(plans, selectedPlanId);
  const pace = computeExamPaceWithStudyGoal(activePlan, todayDate, mockTests, dailyGoalHours);

  useEffect(() => {
    if (!isEditingDate) {
      setDraftDate(activePlan?.examDate || '');
    }
  }, [activePlan?.examDate, isEditingDate]);

  const handleSaveExamDate = (e: React.FormEvent) => {
    e.preventDefault();
    setDateError(null);
    if (!activePlan) return;
    const trimmed = draftDate.trim();
    if (trimmed && !/^\d{4}-\d{2}-\d{2}$/.test(trimmed)) {
      setDateError('Enter a valid date (YYYY-MM-DD).');
      return;
    }

    storageService.saveSyllabusPlan({
      ...activePlan,
      examDate: trimmed || undefined,
    });
    setIsEditingDate(false);
    onPlanUpdated();
  };

  if (!activePlan) {
    return (
      <section
        id="today-exam-countdown-card"
        aria-label="Exam countdown"
        className="bg-white dark:bg-stone-900 border border-stone-200/80 dark:border-stone-800 rounded-2xl p-4 sm:p-5 shadow-2xs space-y-2.5"
      >
        <div className="flex items-center gap-1.5 text-xs font-semibold text-stone-500 dark:text-stone-400">
          <CalendarClock className="w-3.5 h-3.5 text-sky-600 dark:text-sky-400 shrink-0" aria-hidden="true" />
          <span>Exam Countdown</span>
        </div>
        <p className="text-xs text-stone-600 dark:text-stone-400 leading-relaxed">
          Create a syllabus plan with a target exam date to track your countdown and required daily study pace.
        </p>
        {onOpenSyllabus && (
          <button
            type="button"
            onClick={onOpenSyllabus}
            className="min-h-[40px] sm:min-h-[34px] inline-flex items-center gap-1.5 px-3.5 rounded-xl text-xs font-bold bg-stone-900 dark:bg-stone-100 hover:bg-stone-800 dark:hover:bg-white text-white dark:text-stone-950 transition-colors cursor-pointer"
          >
            <BookOpen className="w-3.5 h-3.5" aria-hidden="true" />
            <span>Open Syllabus</span>
            <ArrowRight className="w-3.5 h-3.5" aria-hidden="true" />
          </button>
        )}
      </section>
    );
  }

  return (
    <section
      id="today-exam-countdown-card"
      aria-label="Exam countdown and daily study pace"
      className="bg-white dark:bg-stone-900 border border-stone-200/80 dark:border-stone-800 rounded-2xl p-4 sm:p-5 shadow-2xs space-y-3"
    >
      <div className="flex items-start justify-between gap-3">
        <div className="min-w-0">
          <div className="flex items-center gap-1.5 text-xs font-semibold text-stone-500 dark:text-stone-400">
            <CalendarClock className="w-3.5 h-3.5 text-sky-600 dark:text-sky-400 shrink-0" aria-hidden="true" />
            <span className="truncate">
              {pace.targetExam || pace.planTitle}
            </span>
          </div>

          {pace.hasExamDate && pace.daysRemaining !== null ? (
            <div className="mt-1 flex items-baseline gap-2 flex-wrap">
              <span
                data-testid="today-exam-days-remaining"
                className="text-2xl font-bold tracking-tight font-mono tabular-nums text-stone-900 dark:text-stone-100"
              >
                {pace.isExamToday
                  ? 'Today'
                  : pace.isExamPast
                  ? `${Math.abs(pace.daysRemaining)}d ago`
                  : `${pace.daysRemaining}d`}
              </span>
              <span className="text-xs text-stone-500 dark:text-stone-400 font-mono tabular-nums">
                {pace.isExamToday
                  ? 'exam day'
                  : pace.isExamPast
                  ? `passed (${pace.examDate})`
                  : `left · ${pace.examDate}`}
              </span>
            </div>
          ) : (
            <p className="mt-1 text-sm font-semibold text-stone-800 dark:text-stone-200">
              No exam date set
            </p>
          )}
        </div>

        <button
          type="button"
          id="today-exam-date-edit-btn"
          onClick={() => {
            setDateError(null);
            setIsEditingDate((prev) => !prev);
          }}
          className="min-h-[38px] sm:min-h-[34px] px-3 rounded-xl text-xs font-semibold text-stone-700 dark:text-stone-300 bg-stone-100 hover:bg-stone-200 dark:bg-stone-800 dark:hover:bg-stone-700 transition-colors cursor-pointer whitespace-nowrap shrink-0"
        >
          {isEditingDate ? 'Close' : pace.hasExamDate ? 'Edit Date' : 'Set Date'}
        </button>
      </div>

      {/* Optional plan switcher when user has multiple syllabus plans */}
      {plans.length > 1 && (
        <select
          aria-label="Select exam syllabus plan"
          value={activePlan.id}
          onChange={(e) => setSelectedPlanId(e.target.value)}
          className="w-full min-h-[40px] sm:min-h-[34px] px-2.5 text-xs bg-stone-50 dark:bg-stone-800/70 border border-stone-200 dark:border-stone-700 rounded-xl text-stone-700 dark:text-stone-200 cursor-pointer"
        >
          {plans.map((p) => (
            <option key={p.id} value={p.id}>
              {p.title}{p.examDate ? ` (${p.examDate})` : ''}
            </option>
          ))}
        </select>
      )}

      {/* Pace Summary */}
      <div className="space-y-2 pt-0.5">
        {pace.totalTopics > 0 && (
          <div className="space-y-1">
            <div className="w-full h-2 bg-stone-100 dark:bg-stone-800 rounded-full overflow-hidden">
              <div
                className="h-full bg-sky-600 dark:bg-sky-400 rounded-full transition-all duration-300"
                style={{ width: `${pace.completionPercentage}%` }}
              />
            </div>
            <div className="flex items-center justify-between text-xs text-stone-600 dark:text-stone-400 font-mono tabular-nums">
              <span>
                {pace.completedTopics}/{pace.totalTopics} topics ({pace.completionPercentage}%)
              </span>
              <span className={`font-sans font-semibold ${READINESS_TEXT_CLASSES[pace.readinessStatus]}`}>
                {pace.readinessLabel}
              </span>
            </div>
          </div>
        )}

        <div className="pt-2 border-t border-stone-100 dark:border-stone-800 flex items-center justify-between gap-2 text-xs">
          <span className="text-stone-500 dark:text-stone-400">Required daily pace</span>
          <span className="font-mono font-bold tabular-nums text-stone-900 dark:text-stone-100 text-right">
            {pace.hasExamDate && !pace.isExamPast && pace.pendingTopics > 0
              ? `${pace.requiredTopicsPerDay} topics/d${
                  pace.estimatedMinutesPerDay
                    ? ` · ~${formatHoursMinutes(pace.estimatedMinutesPerDay)}/d`
                    : ''
                }`
              : pace.hasExamDate && pace.pendingTopics === 0 && pace.totalTopics > 0
              ? 'Revision only'
              : '—'}
          </span>
        </div>

        {pace.goalGapMinutes !== null && pace.pendingTopics > 0 && pace.hasExamDate && !pace.isExamPast && (
          <p className="text-[11px] text-stone-500 dark:text-stone-400 leading-relaxed tabular-nums">
            {pace.goalGapMinutes <= 0
              ? `Your ${dailyGoalHours}h daily goal covers this pace (est. at 45m/topic).`
              : `About ${formatHoursMinutes(pace.goalGapMinutes)}/day above your ${dailyGoalHours}h goal (est. at 45m/topic).`}
          </p>
        )}
      </div>

      {/* Inline Exam Date Editor */}
      {isEditingDate && (
        <form
          onSubmit={handleSaveExamDate}
          className="pt-3 border-t border-stone-100 dark:border-stone-800 space-y-2"
        >
          <div className="flex items-center gap-2">
            <input
              type="date"
              value={draftDate}
              onChange={(e) => {
                setDraftDate(e.target.value);
                if (dateError) setDateError(null);
              }}
              aria-label="Target exam date"
              className="flex-1 min-w-0 min-h-[44px] sm:min-h-[38px] px-3 text-xs font-mono bg-stone-50 dark:bg-stone-800 border border-stone-200 dark:border-stone-700 rounded-xl text-stone-900 dark:text-stone-100 focus:outline-none focus:ring-2 focus:ring-sky-500/40"
            />
            <button
              type="submit"
              className="min-h-[44px] sm:min-h-[38px] px-4 rounded-xl text-xs font-bold bg-sky-600 hover:bg-sky-700 text-white cursor-pointer whitespace-nowrap shrink-0"
            >
              Save
            </button>
          </div>
          {dateError && (
            <p role="alert" className="text-xs font-medium text-rose-600 dark:text-rose-400">
              {dateError}
            </p>
          )}
        </form>
      )}
    </section>
  );
});

TodayExamCountdownCard.displayName = 'TodayExamCountdownCard';
