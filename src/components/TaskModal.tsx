import React, { useState, useEffect } from 'react';
import {
  X,
  Calendar,
  Clock,
  Tag,
  AlignLeft,
  Star,
  Repeat,
  CheckCircle2,
  GraduationCap,
  ChevronDown,
  ChevronUp,
  Sparkles,
} from 'lucide-react';
import { Task, TaskCategory, RecurrenceType } from '../types';
import { formatTime12Hour, getCurrentIST } from '../utils/timeUtils';
import { storageService } from '../services/storageService';
import { CategorySelector } from './CategorySelector';
import {
  TASK_TEMPLATES,
  DURATION_PRESETS,
  TASK_TIME_PRESETS,
  QuickTaskTemplate,
  getQuickDateOptions,
  computeAccuracyPercent,
} from './dailyTaskHelpers';

interface TaskModalProps {
  isOpen: boolean;
  onClose: () => void;
  onSave: (task: {
    id?: string;
    title: string;
    category: TaskCategory;
    date: string;
    duration?: string;
    description?: string;
    dueTime?: string;
    recurringSchedule?: RecurrenceType;
    isTopPriority?: boolean;
    completed: boolean;
    isStudySession?: boolean;
    studySubject?: string;
    studyTopic?: string;
    syllabusTopicId?: string;
    syllabusPlanId?: string;
    studyDurationMinutes?: number;
    questionsAttempted?: number;
    questionsCorrect?: number;
    accuracy?: number;
    enableSpacedRevision?: boolean;
    recurringEditScope?: 'this_only' | 'all';
    targetOccurrenceDate?: string;
  }) => void;
  initialTask?: Task | null;
  defaultDate: string;
  targetOccurrenceDate?: string;
}

export const TaskModal: React.FC<TaskModalProps> = ({
  isOpen,
  onClose,
  onSave,
  initialTask,
  defaultDate,
  targetOccurrenceDate,
}) => {
  const isEditingRecurring = Boolean(
    initialTask && initialTask.recurringSchedule && initialTask.recurringSchedule !== 'none'
  );
  const [recurringEditScope, setRecurringEditScope] = useState<'this_only' | 'all'>('this_only');
  const [title, setTitle] = useState('');
  const [category, setCategory] = useState<TaskCategory>(
    () => storageService.getCategories()[0]?.name || 'Personal Learning'
  );
  const [date, setDate] = useState(defaultDate);
  const [duration, setDuration] = useState('');
  const [description, setDescription] = useState('');
  const [dueTime, setDueTime] = useState('20:00');
  const [recurringSchedule, setRecurringSchedule] = useState<RecurrenceType>('none');
  const [isTopPriority, setIsTopPriority] = useState(false);
  const [completed, setCompleted] = useState(false);

  // Study-specific tracking (expandable)
  const [isStudySession, setIsStudySession] = useState(false);
  const [studySubject, setStudySubject] = useState('GK');
  const [studyTopic, setStudyTopic] = useState('');
  const [studyHours, setStudyHours] = useState('1');
  const [studyMins, setStudyMins] = useState('0');
  const [questionsAttempted, setQuestionsAttempted] = useState('');
  const [questionsCorrect, setQuestionsCorrect] = useState('');
  const [enableSpacedRevision, setEnableSpacedRevision] = useState(false);

  useEffect(() => {
    if (initialTask) {
      setTitle(initialTask.title);
      setCategory(initialTask.category);
      setDate(targetOccurrenceDate || initialTask.date || defaultDate);
      setDuration(initialTask.duration || '');
      setDescription(initialTask.description || '');
      setDueTime(initialTask.dueTime || '20:00');
      setRecurringSchedule(initialTask.recurringSchedule || 'none');
      setRecurringEditScope('this_only');
      setIsTopPriority(initialTask.isTopPriority ?? false);
      setCompleted(Boolean(initialTask.completed || initialTask.status === 'completed'));

      setIsStudySession(initialTask.isStudySession ?? false);
      setStudySubject(initialTask.studySubject || 'GK');
      setStudyTopic(initialTask.studyTopic || '');
      setEnableSpacedRevision(initialTask.enableSpacedRevision ?? false);
      if (initialTask.studyDurationMinutes) {
        setStudyHours(String(Math.floor(initialTask.studyDurationMinutes / 60)));
        setStudyMins(String(initialTask.studyDurationMinutes % 60));
      } else {
        setStudyHours('1');
        setStudyMins('0');
      }
      setQuestionsAttempted(
        initialTask.questionsAttempted !== undefined ? String(initialTask.questionsAttempted) : ''
      );
      setQuestionsCorrect(
        initialTask.questionsCorrect !== undefined ? String(initialTask.questionsCorrect) : ''
      );
    } else {
      setTitle('');
      setCategory(storageService.getCategories()[0]?.name || 'Personal Learning');
      setDate(defaultDate);
      setDuration('');
      setDescription('');
      setDueTime('20:00');
      setRecurringSchedule('none');
      setIsTopPriority(false);
      setCompleted(false);

      setIsStudySession(false);
      setStudySubject('GK');
      setStudyTopic('');
      setStudyHours('1');
      setStudyMins('0');
      setQuestionsAttempted('');
      setQuestionsCorrect('');
      setEnableSpacedRevision(false);
    }
  }, [initialTask, defaultDate, targetOccurrenceDate, isOpen]);

  useEffect(() => {
    if (!isOpen) return;
    const handleKeyDown = (e: KeyboardEvent) => {
      if (e.key === 'Escape') onClose();
    };
    window.addEventListener('keydown', handleKeyDown);
    return () => window.removeEventListener('keydown', handleKeyDown);
  }, [isOpen, onClose]);

  if (!isOpen) return null;

  const currentISTDate = getCurrentIST().dateStr;
  const effectiveDateKey = targetOccurrenceDate || defaultDate;
  const canToggleCompleted = effectiveDateKey === currentISTDate;
  const quickDates = getQuickDateOptions(currentISTDate);
  const liveAccuracy = computeAccuracyPercent(questionsAttempted, questionsCorrect);

  const applyTemplate = (tpl: QuickTaskTemplate) => {
    if (tpl.title) setTitle(tpl.title);
    setDuration(tpl.duration);
    setDueTime(tpl.dueTime);
    if (tpl.isStudySession) {
      setIsStudySession(true);
      if (tpl.studySubject) setStudySubject(tpl.studySubject);
    }
  };

  const handleSubmit = (e: React.FormEvent) => {
    e.preventDefault();
    if (!title.trim()) return;

    const qAtt = parseInt(questionsAttempted, 10);
    const qCorr = parseInt(questionsCorrect, 10);
    const validAtt = !isNaN(qAtt) && qAtt > 0 ? qAtt : undefined;
    const validCorr =
      !isNaN(qCorr) && validAtt !== undefined ? Math.min(validAtt, Math.max(0, qCorr)) : undefined;
    const computedAccuracy =
      validAtt && validCorr !== undefined ? Math.round((validCorr / validAtt) * 100) : undefined;
    const sHours = parseInt(studyHours, 10) || 0;
    const sMins = parseInt(studyMins, 10) || 0;
    const totalStudyMins = sHours * 60 + sMins;
    const formattedStudyDuration =
      totalStudyMins > 0
        ? sHours > 0
          ? `${sHours}h ${sMins > 0 ? `${sMins}m` : ''}`.trim()
          : `${sMins}m`
        : undefined;

    onSave({
      id: initialTask?.id,
      title: title.trim(),
      category,
      date: isEditingRecurring && recurringEditScope === 'this_only' ? effectiveDateKey : date,
      duration: duration.trim() || (isStudySession ? formattedStudyDuration : undefined),
      description: description.trim() || undefined,
      dueTime,
      recurringSchedule: isEditingRecurring && recurringEditScope === 'this_only' ? 'none' : recurringSchedule,
      isTopPriority,
      completed,
      isStudySession,
      studySubject: isStudySession ? studySubject : undefined,
      studyTopic: isStudySession ? studyTopic.trim() || undefined : undefined,
      syllabusTopicId: initialTask?.syllabusTopicId,
      syllabusPlanId: initialTask?.syllabusPlanId,
      studyDurationMinutes: isStudySession && totalStudyMins > 0 ? totalStudyMins : undefined,
      questionsAttempted: isStudySession ? validAtt : undefined,
      questionsCorrect: isStudySession ? validCorr : undefined,
      accuracy: isStudySession ? computedAccuracy : undefined,
      enableSpacedRevision: isStudySession ? enableSpacedRevision : false,
      recurringEditScope: isEditingRecurring ? recurringEditScope : undefined,
      targetOccurrenceDate: effectiveDateKey,
    });
    onClose();
  };

  return (
    <div
      className="fixed inset-0 z-50 flex items-center justify-center p-3 sm:p-5 bg-stone-950/65 backdrop-blur-xs"
      onClick={(e) => {
        if (e.target === e.currentTarget) onClose();
      }}
    >
      <div
        id="task-modal-content"
        role="dialog"
        aria-modal="true"
        aria-labelledby="task-modal-title"
        className="bg-white dark:bg-stone-900 rounded-2xl max-w-xl w-full shadow-2xl border border-stone-200 dark:border-stone-800 text-stone-900 dark:text-stone-100 max-h-[90vh] flex flex-col overflow-hidden"
      >
        {/* Header */}
        <div className="px-5 sm:px-6 py-4 border-b border-stone-100 dark:border-stone-800 flex items-start justify-between gap-3">
          <div>
            <h3 id="task-modal-title" className="text-lg font-bold tracking-tight">
              {initialTask ? 'Edit Task' : 'New Task'}
            </h3>
            <p className="text-xs text-stone-500 dark:text-stone-400 mt-0.5">
              Schedule deadline, priority, and optional study details
            </p>
          </div>
          <button
            type="button"
            id="close-task-modal-btn"
            onClick={onClose}
            aria-label="Close task modal"
            className="p-2 text-stone-400 hover:text-stone-700 dark:hover:text-stone-200 hover:bg-stone-100 dark:hover:bg-stone-800 rounded-xl transition-colors cursor-pointer focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-emerald-500"
          >
            <X className="w-5 h-5" aria-hidden="true" />
          </button>
        </div>

        {/* Scrollable Form */}
        <form onSubmit={handleSubmit} className="flex-1 overflow-y-auto px-5 sm:px-6 py-4 space-y-4">
          {/* Quick-Start Templates (Create mode only) */}
          {!initialTask && (
            <div className="flex items-center gap-1.5 overflow-x-auto pb-0.5">
              <span className="text-[11px] font-medium text-stone-500 dark:text-stone-400 inline-flex items-center gap-1 shrink-0 mr-0.5">
                <Sparkles className="w-3 h-3 text-emerald-500" aria-hidden="true" />
                Templates:
              </span>
              {TASK_TEMPLATES.map((tpl) => (
                <button
                  key={tpl.id}
                  type="button"
                  onClick={() => applyTemplate(tpl)}
                  className="px-2.5 py-1 rounded-lg bg-stone-100 hover:bg-stone-200/80 dark:bg-stone-800 dark:hover:bg-stone-700 text-stone-700 dark:text-stone-300 text-xs font-medium whitespace-nowrap shrink-0 transition-colors cursor-pointer"
                >
                  {tpl.label}
                </button>
              ))}
            </div>
          )}

          {/* Recurring Occurrence Scope */}
          {isEditingRecurring && (
            <div className="p-3.5 bg-amber-50/80 dark:bg-amber-950/35 border border-amber-200 dark:border-amber-800/70 rounded-xl space-y-2">
              <div className="flex items-center gap-1.5 text-xs font-semibold text-amber-900 dark:text-amber-200">
                <Repeat className="w-3.5 h-3.5 text-amber-600 dark:text-amber-400" aria-hidden="true" />
                <span>Editing recurring task ({initialTask?.recurringSchedule})</span>
              </div>
              <div className="grid grid-cols-1 sm:grid-cols-2 gap-2">
                <label
                  className={`flex items-start gap-2 p-2.5 rounded-lg border text-xs cursor-pointer transition-colors ${
                    recurringEditScope === 'this_only'
                      ? 'bg-white dark:bg-stone-900 border-amber-500 text-stone-900 dark:text-stone-100'
                      : 'border-amber-200/80 dark:border-amber-900/50 text-stone-600 dark:text-stone-300'
                  }`}
                >
                  <input
                    type="radio"
                    name="recurringEditScope"
                    value="this_only"
                    checked={recurringEditScope === 'this_only'}
                    onChange={() => setRecurringEditScope('this_only')}
                    className="mt-0.5 text-amber-600 focus:ring-amber-500"
                  />
                  <span>
                    <span className="block font-semibold">This date only</span>
                    <span className="block text-[10px] text-stone-500 dark:text-stone-400 tabular-nums">
                      {effectiveDateKey}
                    </span>
                  </span>
                </label>
                <label
                  className={`flex items-start gap-2 p-2.5 rounded-lg border text-xs cursor-pointer transition-colors ${
                    recurringEditScope === 'all'
                      ? 'bg-white dark:bg-stone-900 border-amber-500 text-stone-900 dark:text-stone-100'
                      : 'border-amber-200/80 dark:border-amber-900/50 text-stone-600 dark:text-stone-300'
                  }`}
                >
                  <input
                    type="radio"
                    name="recurringEditScope"
                    value="all"
                    checked={recurringEditScope === 'all'}
                    onChange={() => setRecurringEditScope('all')}
                    className="mt-0.5 text-amber-600 focus:ring-amber-500"
                  />
                  <span>
                    <span className="block font-semibold">All occurrences</span>
                    <span className="block text-[10px] text-stone-500 dark:text-stone-400">
                      Updates future schedule
                    </span>
                  </span>
                </label>
              </div>
            </div>
          )}

          {/* Task Title */}
          <div>
            <label
              htmlFor="task-title-input"
              className="block text-xs font-medium text-stone-700 dark:text-stone-300 mb-1"
            >
              Task Title <span className="text-rose-500">*</span>
            </label>
            <input
              id="task-title-input"
              type="text"
              required
              placeholder="e.g. Modern Indian History — Chapter 4"
              value={title}
              onChange={(e) => setTitle(e.target.value)}
              className="w-full px-3.5 py-2.5 rounded-xl border border-stone-300 dark:border-stone-700 bg-white dark:bg-stone-800/70 text-stone-900 dark:text-stone-100 placeholder:text-stone-400 focus:outline-none focus:ring-2 focus:ring-emerald-500 text-sm font-medium"
              autoFocus
            />
          </div>

          {/* Category + Date */}
          <div className="grid grid-cols-1 sm:grid-cols-2 gap-3.5">
            <div>
              <label
                htmlFor="task-category-selector-trigger"
                className="flex items-center gap-1 text-xs font-medium text-stone-700 dark:text-stone-300 mb-1"
              >
                <Tag className="w-3.5 h-3.5 text-stone-400" aria-hidden="true" />
                <span>Category</span>
              </label>
              <CategorySelector
                id="task-category-selector"
                value={category}
                onChange={(newCat) => setCategory(newCat)}
              />
            </div>

            <div>
              <label
                htmlFor="task-date-input"
                className="flex items-center gap-1 text-xs font-medium text-stone-700 dark:text-stone-300 mb-1"
              >
                <Calendar className="w-3.5 h-3.5 text-stone-400" aria-hidden="true" />
                <span>Due Date</span>
              </label>
              <input
                id="task-date-input"
                type="date"
                required
                value={date}
                onChange={(e) => setDate(e.target.value)}
                className="w-full px-3 py-2 rounded-xl border border-stone-300 dark:border-stone-700 bg-white dark:bg-stone-800/70 text-stone-900 dark:text-stone-100 focus:outline-none focus:ring-2 focus:ring-emerald-500 text-sm font-mono tabular-nums"
              />
              <div className="flex items-center gap-1 mt-1.5" role="group" aria-label="Quick date shortcuts">
                {quickDates.map((qd) => (
                  <button
                    key={qd.value}
                    type="button"
                    aria-pressed={date === qd.value}
                    onClick={() => setDate(qd.value)}
                    className={`px-2 py-0.5 rounded-md text-[11px] font-medium transition-colors cursor-pointer ${
                      date === qd.value
                        ? 'bg-emerald-600 text-white'
                        : 'bg-stone-100 dark:bg-stone-800 text-stone-600 dark:text-stone-400 hover:bg-stone-200 dark:hover:bg-stone-700'
                    }`}
                  >
                    {qd.label}
                  </button>
                ))}
              </div>
            </div>
          </div>

          {/* Deadline Time */}
          <div className="pt-3 border-t border-stone-100 dark:border-stone-800 space-y-2">
            <div className="flex items-center justify-between">
              <label
                htmlFor="task-duetime-input"
                className="text-xs font-medium text-stone-700 dark:text-stone-300 inline-flex items-center gap-1.5"
              >
                <Clock className="w-3.5 h-3.5 text-stone-400" aria-hidden="true" />
                <span>Deadline ({formatTime12Hour(dueTime)})</span>
              </label>
              <span className="text-[11px] text-stone-500 dark:text-stone-400">IST</span>
            </div>

            <div className="flex flex-wrap items-center gap-1.5">
              <input
                id="task-duetime-input"
                type="time"
                value={dueTime}
                onChange={(e) => setDueTime(e.target.value)}
                className="px-2.5 py-1.5 bg-white dark:bg-stone-800/70 rounded-lg border border-stone-300 dark:border-stone-700 text-xs font-mono tabular-nums text-stone-900 dark:text-stone-100 focus:outline-none focus:ring-2 focus:ring-emerald-500"
              />
              {TASK_TIME_PRESETS.map((preset) => (
                <button
                  key={preset.value}
                  type="button"
                  aria-pressed={dueTime === preset.value}
                  onClick={() => setDueTime(preset.value)}
                  className={`px-2.5 py-1.5 rounded-lg text-xs font-medium transition-colors cursor-pointer tabular-nums ${
                    dueTime === preset.value
                      ? 'bg-emerald-600 text-white'
                      : 'bg-stone-100 dark:bg-stone-800 text-stone-600 dark:text-stone-300 hover:bg-stone-200 dark:hover:bg-stone-700'
                  }`}
                >
                  {preset.label}
                </button>
              ))}
            </div>
          </div>

          {/* Duration & Recurrence */}
          <div className="grid grid-cols-1 sm:grid-cols-2 gap-3.5 pt-3 border-t border-stone-100 dark:border-stone-800">
            <div>
              <label
                htmlFor="task-duration-input"
                className="block text-xs font-medium text-stone-700 dark:text-stone-300 mb-1"
              >
                Duration / Target
              </label>
              <input
                id="task-duration-input"
                type="text"
                placeholder="e.g. 1h 30m, 30 questions"
                value={duration}
                onChange={(e) => setDuration(e.target.value)}
                className="w-full px-3 py-2 rounded-xl border border-stone-300 dark:border-stone-700 bg-white dark:bg-stone-800/70 text-stone-900 dark:text-stone-100 placeholder:text-stone-400 focus:outline-none focus:ring-2 focus:ring-emerald-500 text-sm"
              />
              <div className="flex flex-wrap gap-1 mt-1.5" role="group" aria-label="Duration presets">
                {DURATION_PRESETS.map((dp) => (
                  <button
                    key={dp.value}
                    type="button"
                    aria-pressed={duration === dp.value}
                    onClick={() => {
                      setDuration(dp.value);
                      setStudyHours(String(Math.floor(dp.mins / 60)));
                      setStudyMins(String(dp.mins % 60));
                    }}
                    className={`px-2 py-0.5 rounded-md text-[11px] font-mono tabular-nums transition-colors cursor-pointer ${
                      duration === dp.value
                        ? 'bg-stone-900 dark:bg-stone-100 text-white dark:text-stone-900'
                        : 'bg-stone-100 dark:bg-stone-800 text-stone-600 dark:text-stone-400 hover:bg-stone-200 dark:hover:bg-stone-700'
                    }`}
                  >
                    {dp.label}
                  </button>
                ))}
              </div>
            </div>

            <div>
              <label
                htmlFor="task-recurring-select"
                className="block text-xs font-medium text-stone-700 dark:text-stone-300 mb-1"
              >
                Repeat Schedule
              </label>
              <select
                id="task-recurring-select"
                value={recurringSchedule}
                onChange={(e) => setRecurringSchedule(e.target.value as RecurrenceType)}
                className="w-full px-3 py-2 rounded-xl border border-stone-300 dark:border-stone-700 bg-white dark:bg-stone-800/70 text-stone-900 dark:text-stone-100 focus:outline-none focus:ring-2 focus:ring-emerald-500 text-sm"
              >
                <option value="none">One-time task</option>
                <option value="daily">Daily</option>
                <option value="weekdays">Weekdays (Mon–Fri)</option>
                <option value="weekly">Weekly</option>
              </select>
            </div>
          </div>

          {/* Priority & Completion Row */}
          <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-2.5 pt-3 border-t border-stone-100 dark:border-stone-800">
            <label className="inline-flex items-center gap-2.5 cursor-pointer select-none">
              <input
                id="task-top-priority-toggle"
                type="checkbox"
                checked={isTopPriority}
                onChange={(e) => setIsTopPriority(e.target.checked)}
                className="sr-only peer"
              />
              <span className="w-9 h-5 rounded-full bg-stone-300 dark:bg-stone-700 relative transition-colors peer-checked:bg-amber-500 after:content-[''] after:absolute after:top-[2px] after:left-[2px] after:w-4 after:h-4 after:rounded-full after:bg-white after:transition-transform peer-checked:after:translate-x-4" />
              <span className="text-xs font-medium text-stone-800 dark:text-stone-200 inline-flex items-center gap-1">
                <Star className={`w-3.5 h-3.5 ${isTopPriority ? 'text-amber-500 fill-amber-400' : 'text-stone-400'}`} aria-hidden="true" />
                Top 3 Priority
              </span>
            </label>

            <button
              type="button"
              id="task-modal-completed-toggle"
              disabled={!canToggleCompleted}
              aria-pressed={completed}
              onClick={() => canToggleCompleted && setCompleted((v) => !v)}
              title={
                !canToggleCompleted
                  ? 'Completion status can only be toggled for today'
                  : undefined
              }
              className={`px-3 py-1.5 rounded-lg text-xs font-medium border inline-flex items-center gap-1.5 transition-colors self-start sm:self-auto ${
                !canToggleCompleted
                  ? 'bg-stone-100 dark:bg-stone-800 text-stone-400 border-stone-200 dark:border-stone-700 cursor-not-allowed opacity-70'
                  : completed
                  ? 'bg-emerald-600 text-white border-emerald-600 cursor-pointer'
                  : 'bg-white dark:bg-stone-800 text-stone-700 dark:text-stone-200 border-stone-300 dark:border-stone-700 hover:border-emerald-500 cursor-pointer'
              }`}
            >
              <CheckCircle2 className="w-3.5 h-3.5" aria-hidden="true" />
              <span>{completed ? 'Completed' : 'Mark Completed'}</span>
            </button>
          </div>

          {/* Expandable Study & Revision Tracking */}
          <div className="border-t border-stone-100 dark:border-stone-800 pt-3">
            <button
              type="button"
              id="task-study-section-toggle"
              aria-expanded={isStudySession}
              onClick={() => setIsStudySession((v) => !v)}
              className="w-full flex items-center justify-between py-1 text-xs font-semibold text-stone-700 dark:text-stone-300 hover:text-stone-900 dark:hover:text-stone-100 cursor-pointer"
            >
              <span className="inline-flex items-center gap-1.5">
                <GraduationCap className="w-4 h-4 text-indigo-500" aria-hidden="true" />
                <span>Log study details &amp; spaced revision</span>
              </span>
              {isStudySession ? (
                <ChevronUp className="w-4 h-4 text-stone-400" aria-hidden="true" />
              ) : (
                <ChevronDown className="w-4 h-4 text-stone-400" aria-hidden="true" />
              )}
            </button>

            {isStudySession && (
              <div className="mt-3 p-3.5 rounded-xl bg-stone-50/80 dark:bg-stone-800/45 border border-stone-200/80 dark:border-stone-800 space-y-3 text-xs">
                <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
                  <div>
                    <label htmlFor="task-study-subject" className="block text-[11px] font-medium text-stone-600 dark:text-stone-400 mb-1">
                      Subject
                    </label>
                    <input
                      id="task-study-subject"
                      type="text"
                      value={studySubject}
                      onChange={(e) => setStudySubject(e.target.value)}
                      placeholder="e.g. Quant, GK, Reasoning"
                      className="w-full px-3 py-1.5 rounded-lg border border-stone-300 dark:border-stone-700 bg-white dark:bg-stone-900 text-stone-900 dark:text-stone-100 focus:outline-none focus:ring-2 focus:ring-emerald-500"
                    />
                  </div>
                  <div>
                    <label htmlFor="task-study-topic" className="block text-[11px] font-medium text-stone-600 dark:text-stone-400 mb-1">
                      Topic
                    </label>
                    <input
                      id="task-study-topic"
                      type="text"
                      value={studyTopic}
                      onChange={(e) => setStudyTopic(e.target.value)}
                      placeholder="e.g. Indian Polity"
                      className="w-full px-3 py-1.5 rounded-lg border border-stone-300 dark:border-stone-700 bg-white dark:bg-stone-900 text-stone-900 dark:text-stone-100 focus:outline-none focus:ring-2 focus:ring-emerald-500"
                    />
                  </div>
                </div>

                <div className="grid grid-cols-2 sm:grid-cols-4 gap-2.5">
                  <div>
                    <label htmlFor="task-study-hours" className="block text-[11px] font-medium text-stone-600 dark:text-stone-400 mb-1">
                      Hours
                    </label>
                    <input
                      id="task-study-hours"
                      type="number"
                      min="0"
                      max="16"
                      value={studyHours}
                      onChange={(e) => setStudyHours(e.target.value)}
                      className="w-full px-2.5 py-1.5 rounded-lg border border-stone-300 dark:border-stone-700 bg-white dark:bg-stone-900 font-mono tabular-nums"
                    />
                  </div>
                  <div>
                    <label htmlFor="task-study-mins" className="block text-[11px] font-medium text-stone-600 dark:text-stone-400 mb-1">
                      Minutes
                    </label>
                    <input
                      id="task-study-mins"
                      type="number"
                      min="0"
                      max="59"
                      value={studyMins}
                      onChange={(e) => setStudyMins(e.target.value)}
                      className="w-full px-2.5 py-1.5 rounded-lg border border-stone-300 dark:border-stone-700 bg-white dark:bg-stone-900 font-mono tabular-nums"
                    />
                  </div>
                  <div>
                    <label htmlFor="task-q-attempted" className="block text-[11px] font-medium text-stone-600 dark:text-stone-400 mb-1">
                      Questions
                    </label>
                    <input
                      id="task-q-attempted"
                      type="number"
                      min="0"
                      placeholder="Optional"
                      value={questionsAttempted}
                      onChange={(e) => setQuestionsAttempted(e.target.value)}
                      className="w-full px-2.5 py-1.5 rounded-lg border border-stone-300 dark:border-stone-700 bg-white dark:bg-stone-900 font-mono tabular-nums"
                    />
                  </div>
                  <div>
                    <label htmlFor="task-q-correct" className="block text-[11px] font-medium text-stone-600 dark:text-stone-400 mb-1">
                      Correct
                    </label>
                    <input
                      id="task-q-correct"
                      type="number"
                      min="0"
                      placeholder="Optional"
                      value={questionsCorrect}
                      onChange={(e) => setQuestionsCorrect(e.target.value)}
                      className="w-full px-2.5 py-1.5 rounded-lg border border-stone-300 dark:border-stone-700 bg-white dark:bg-stone-900 font-mono tabular-nums"
                    />
                  </div>
                </div>

                <div className="flex flex-wrap items-center justify-between gap-2 pt-1">
                  <label className="inline-flex items-center gap-2 cursor-pointer text-stone-700 dark:text-stone-300">
                    <input
                      id="task-spaced-revision-toggle"
                      type="checkbox"
                      checked={enableSpacedRevision}
                      onChange={(e) => setEnableSpacedRevision(e.target.checked)}
                      className="rounded border-stone-300 text-emerald-600 focus:ring-emerald-500"
                    />
                    <span>Schedule spaced revision (R1/R2/R3)</span>
                  </label>
                  {liveAccuracy !== null && (
                    <span className="font-mono tabular-nums font-semibold text-emerald-700 dark:text-emerald-400">
                      Accuracy: {liveAccuracy}%
                    </span>
                  )}
                </div>
              </div>
            )}
          </div>

          {/* Notes */}
          <div>
            <label
              htmlFor="task-desc-input"
              className="flex items-center gap-1 text-xs font-medium text-stone-700 dark:text-stone-300 mb-1"
            >
              <AlignLeft className="w-3.5 h-3.5 text-stone-400" aria-hidden="true" />
              <span>Notes / Subtopics (optional)</span>
            </label>
            <textarea
              id="task-desc-input"
              rows={2}
              placeholder="e.g. Focus on articles 12–51 and PYQs"
              value={description}
              onChange={(e) => setDescription(e.target.value)}
              className="w-full px-3.5 py-2 rounded-xl border border-stone-300 dark:border-stone-700 bg-white dark:bg-stone-800/70 text-stone-900 dark:text-stone-100 placeholder:text-stone-400 focus:outline-none focus:ring-2 focus:ring-emerald-500 text-sm resize-none"
            />
          </div>

          {/* Footer Actions inside form for submit */}
          <div className="flex items-center justify-end gap-2.5 pt-3 border-t border-stone-100 dark:border-stone-800">
            <button
              type="button"
              id="cancel-task-btn"
              onClick={onClose}
              className="px-4 py-2 text-sm font-medium text-stone-600 dark:text-stone-300 hover:bg-stone-100 dark:hover:bg-stone-800 rounded-xl transition-colors cursor-pointer"
            >
              Cancel
            </button>
            <button
              id="save-task-submit-btn"
              type="submit"
              className="px-5 py-2 text-sm font-semibold text-white bg-stone-900 hover:bg-stone-800 dark:bg-stone-100 dark:hover:bg-white dark:text-stone-900 rounded-xl transition-colors cursor-pointer focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-emerald-500"
            >
              {initialTask ? 'Update Task' : 'Save Task'}
            </button>
          </div>
        </form>
      </div>
    </div>
  );
};
