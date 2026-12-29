import React, { useState, useMemo, useEffect, useRef, useCallback } from 'react';
import {
  X,
  CheckCircle2,
  Clock,
  Plus,
  Edit2,
  Trash2,
  Check,
  AlertCircle,
  History,
  CalendarDays,
  Brain,
  Sparkles,
  Target,
  Trophy,
  Tag,
} from 'lucide-react';
import { TopicRevisionSchedule } from '../types';
import { storageService, DEFAULT_REVISION_INTERVALS, addDaysToDateKey } from '../services/storageService';
import { ConfirmDialog } from './ConfirmDialog';

export interface SpacedRevisionModalProps {
  isOpen: boolean;
  onClose: () => void;
  todayDate: string;
  onScheduleUpdated?: () => void;
  initialTab?: 'due_today' | 'all_topics' | 'history' | 'add_new';
}

type RevisionTab = 'due_today' | 'all_topics' | 'history' | 'add_new';

type ToastNotice = {
  tone: 'success' | 'error';
  message: string;
};

export const SpacedRevisionModal: React.FC<SpacedRevisionModalProps> = ({
  isOpen,
  onClose,
  todayDate,
  onScheduleUpdated,
  initialTab = 'due_today',
}) => {
  const [activeTab, setActiveTab] = useState<RevisionTab>(initialTab);
  const [refreshKey, setRefreshKey] = useState(0);

  // Quick completion state for a specific step
  const [completingStep, setCompletingStep] = useState<{
    schedule: TopicRevisionSchedule;
    stepIndex: number;
  } | null>(null);
  const [completeNotes, setCompleteNotes] = useState('');
  const [completeQuestions, setCompleteQuestions] = useState('');
  const [completeCorrect, setCompleteCorrect] = useState('');
  const [completeError, setCompleteError] = useState<string | null>(null);

  // Adjust Schedule state
  const [adjustingSchedule, setAdjustingSchedule] = useState<TopicRevisionSchedule | null>(null);
  const [customIntervalsStr, setCustomIntervalsStr] = useState('');
  const [rescheduleStepIndex, setRescheduleStepIndex] = useState<number | null>(null);
  const [rescheduleDate, setRescheduleDate] = useState('');

  // User-scoped Subject Management & Add New Topic state
  const [subjects, setSubjects] = useState<string[]>(() => storageService.getRevisionSubjects());
  const [isManagingSubjects, setIsManagingSubjects] = useState(false);
  const [customSubjectInput, setCustomSubjectInput] = useState('');
  const [newSubject, setNewSubject] = useState<string>(() => {
    const list = storageService.getRevisionSubjects();
    return list.length > 0 ? list[0] : 'English';
  });
  const [newTopic, setNewTopic] = useState('');
  const [newLearnedDate, setNewLearnedDate] = useState(todayDate);
  const [newIntervalsStr, setNewIntervalsStr] = useState('0, 1, 3, 7, 14, 30');
  const [newNotes, setNewNotes] = useState('');
  const [formError, setFormError] = useState<string | null>(null);
  const [notice, setNotice] = useState<ToastNotice | null>(null);
  const [pendingDelete, setPendingDelete] = useState<{ id: string; topic: string } | null>(null);

  const noticeTimerRef = useRef<ReturnType<typeof setTimeout> | null>(null);
  const tabRefs = useRef<Array<HTMLButtonElement | null>>([]);
  const modalWasOpenRef = useRef(false);

  const completeAccuracyPreview = useMemo(() => {
    const attempted = parseInt(completeQuestions.trim(), 10);
    const correct = parseInt(completeCorrect.trim(), 10);
    if (!isNaN(attempted) && !isNaN(correct) && attempted > 0 && correct >= 0 && correct <= attempted) {
      return Math.round((correct / attempted) * 100);
    }
    return null;
  }, [completeQuestions, completeCorrect]);

  const schedules = useMemo(() => {
    return storageService.getRevisionSchedules();
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [refreshKey, isOpen]);

  const dueToday = useMemo(() => {
    return storageService.getRevisionsDueOnDate(todayDate);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [schedules, todayDate, refreshKey]);

  const history = useMemo(() => {
    return storageService.getRevisionHistory();
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [schedules, refreshKey]);

  // Reset transient UI state cleanly whenever modal opens
  useEffect(() => {
    if (isOpen && !modalWasOpenRef.current) {
      setActiveTab(initialTab);
      setNewLearnedDate(todayDate);
      setFormError(null);
      setCompleteError(null);
    }
    modalWasOpenRef.current = isOpen;
  }, [isOpen, initialTab, todayDate]);

  useEffect(() => {
    if (isOpen) {
      const currentSubs = storageService.getRevisionSubjects();
      setSubjects(currentSubs);
      if (currentSubs.length > 0 && (!newSubject || !currentSubs.includes(newSubject))) {
        setNewSubject(currentSubs[0]);
      }
    }
  }, [isOpen, refreshKey, newSubject]);

  useEffect(() => {
    const handleCloudUpdate = () => {
      const currentSubs = storageService.getRevisionSubjects();
      setSubjects(currentSubs);
      setRefreshKey((k) => k + 1);
    };
    window.addEventListener('habits:revision_schedules_updated', handleCloudUpdate);
    window.addEventListener('habits:revision_subjects_updated', handleCloudUpdate);
    return () => {
      window.removeEventListener('habits:revision_schedules_updated', handleCloudUpdate);
      window.removeEventListener('habits:revision_subjects_updated', handleCloudUpdate);
    };
  }, []);

  useEffect(() => {
    return () => {
      if (noticeTimerRef.current !== null) {
        clearTimeout(noticeTimerRef.current);
      }
    };
  }, []);

  useEffect(() => {
    if (!isOpen) return;
    const onKeyDown = (e: KeyboardEvent) => {
      if (e.key !== 'Escape') return;
      if (pendingDelete) return;
      if (adjustingSchedule) {
        setAdjustingSchedule(null);
        return;
      }
      if (completingStep) {
        setCompletingStep(null);
        setCompleteError(null);
        return;
      }
      onClose();
    };
    window.addEventListener('keydown', onKeyDown);
    return () => window.removeEventListener('keydown', onKeyDown);
  }, [isOpen, pendingDelete, adjustingSchedule, completingStep, onClose]);

  const showNotification = useCallback((message: string, tone: 'success' | 'error' = 'success') => {
    setNotice({ tone, message });
    if (noticeTimerRef.current !== null) {
      clearTimeout(noticeTimerRef.current);
    }
    noticeTimerRef.current = setTimeout(() => {
      setNotice(null);
      noticeTimerRef.current = null;
    }, 4500);
  }, []);

  const resetCompleteForm = useCallback(() => {
    setCompletingStep(null);
    setCompleteNotes('');
    setCompleteQuestions('');
    setCompleteCorrect('');
    setCompleteError(null);
  }, []);

  const handleAddSubject = () => {
    const trimmed = customSubjectInput.trim();
    if (!trimmed) return;
    const updated = storageService.addRevisionSubject(trimmed);
    setSubjects(updated);
    setNewSubject(trimmed);
    setCustomSubjectInput('');
  };

  const handleDeleteSubject = (subjToDelete: string) => {
    const updated = storageService.deleteRevisionSubject(subjToDelete);
    setSubjects(updated);
    if (newSubject.toLowerCase() === subjToDelete.toLowerCase()) {
      setNewSubject(updated.length > 0 ? updated[0] : '');
    }
  };

  if (!isOpen) return null;

  const dueCountLabel = `${dueToday.length} ${dueToday.length === 1 ? 'revision' : 'revisions'} due today`;

  const handleRefresh = () => {
    setRefreshKey((k) => k + 1);
    if (onScheduleUpdated) onScheduleUpdated();
  };

  const handleTabKeyDown = (e: React.KeyboardEvent, idx: number) => {
    const order: RevisionTab[] = ['due_today', 'all_topics', 'history', 'add_new'];
    let nextIdx: number | null = null;
    if (e.key === 'ArrowRight') nextIdx = (idx + 1) % order.length;
    else if (e.key === 'ArrowLeft') nextIdx = (idx - 1 + order.length) % order.length;
    else if (e.key === 'Home') nextIdx = 0;
    else if (e.key === 'End') nextIdx = order.length - 1;
    if (nextIdx !== null) {
      e.preventDefault();
      setActiveTab(order[nextIdx]);
      tabRefs.current[nextIdx]?.focus();
    }
  };

  const handleConfirmComplete = (scheduleId: string, stepIndex: number, useFormValues = true) => {
    let qAttempted: number | undefined;
    let qCorrect: number | undefined;
    let notes: string | undefined;

    if (useFormValues) {
      const trimmedQuestions = completeQuestions.trim();
      const trimmedCorrect = completeCorrect.trim();
      qAttempted = trimmedQuestions ? parseInt(trimmedQuestions, 10) : undefined;
      qCorrect = trimmedCorrect ? parseInt(trimmedCorrect, 10) : undefined;
      notes = completeNotes.trim() || undefined;

      if (qAttempted !== undefined && (isNaN(qAttempted) || qAttempted < 0)) {
        setCompleteError('Questions attempted must be 0 or greater.');
        return;
      }
      if (qCorrect !== undefined && (isNaN(qCorrect) || qCorrect < 0)) {
        setCompleteError('Questions correct must be 0 or greater.');
        return;
      }
      if (qAttempted !== undefined && qCorrect !== undefined && qCorrect > qAttempted) {
        setCompleteError('Questions correct cannot exceed questions attempted.');
        return;
      }
    }

    const accuracy =
      qAttempted !== undefined && qCorrect !== undefined && qAttempted > 0
        ? Math.round((qCorrect / qAttempted) * 100)
        : undefined;

    const res = storageService.markRevisionStepComplete(scheduleId, stepIndex, {
      notes,
      questionsAttempted: qAttempted,
      questionsCorrect: qCorrect,
      accuracy,
    });

    resetCompleteForm();
    handleRefresh();

    const isOffline = typeof navigator !== 'undefined' && navigator.onLine === false;
    if (isOffline) {
      showNotification(
        res.nextStep
          ? `Revision saved locally (pending online sync). Next revision scheduled for ${res.nextStep.scheduledDate} (${res.nextStep.label}).`
          : 'Revision saved locally (pending online sync).'
      );
    } else if (res.nextStep) {
      showNotification(
        `Revision completed! Next revision automatically scheduled for ${res.nextStep.scheduledDate} (${res.nextStep.label}).`
      );
    } else {
      showNotification('Revision complete! All scheduled revisions for this topic are finished.');
    }
  };

  const handleSaveAdjustedSchedule = () => {
    if (!adjustingSchedule) return;

    let intervals: number[] | undefined;
    if (customIntervalsStr.trim()) {
      const parts = customIntervalsStr
        .split(',')
        .map((p) => parseInt(p.trim(), 10))
        .filter((n) => !isNaN(n) && n >= 0);
      if (parts.length > 0) {
        intervals = parts;
      }
    }

    storageService.adjustRevisionSchedule(adjustingSchedule.id, {
      intervals,
      rescheduleStep:
        rescheduleStepIndex !== null && rescheduleDate
          ? { stepIndex: rescheduleStepIndex, newDate: rescheduleDate }
          : undefined,
    });

    setAdjustingSchedule(null);
    setRescheduleStepIndex(null);
    setRescheduleDate('');
    setCustomIntervalsStr('');
    handleRefresh();
    showNotification('Revision schedule adjusted successfully.');
  };

  const handlePushRevision = (scheduleId: string, stepIndex: number, daysToAdd: number) => {
    const sched = schedules.find((s) => s.id === scheduleId);
    if (!sched || !sched.steps[stepIndex]) return;
    const currentScheduled = sched.steps[stepIndex].scheduledDate;
    const newDate = addDaysToDateKey(currentScheduled, daysToAdd);

    storageService.adjustRevisionSchedule(scheduleId, {
      rescheduleStep: { stepIndex, newDate },
    });
    handleRefresh();
    showNotification(`Revision pushed by +${daysToAdd} day${daysToAdd === 1 ? '' : 's'} to ${newDate}.`);
  };

  const handleCreateNewRevision = (e: React.FormEvent) => {
    e.preventDefault();
    setFormError(null);

    const subjectTrimmed = newSubject.trim();
    if (!subjectTrimmed) {
      setFormError('Please select or add a subject first.');
      return;
    }

    if (!newTopic.trim()) {
      setFormError('Please provide a topic name.');
      return;
    }

    let intervals = DEFAULT_REVISION_INTERVALS;
    if (newIntervalsStr.trim()) {
      const parsed = newIntervalsStr
        .split(',')
        .map((p) => parseInt(p.trim(), 10))
        .filter((n) => !isNaN(n) && n >= 0);
      if (parsed.length > 0) {
        intervals = parsed;
      }
    }

    const created = storageService.createTopicRevision({
      subject: subjectTrimmed,
      topic: newTopic.trim(),
      learnedDate: newLearnedDate || todayDate,
      customIntervals: intervals,
      notes: newNotes.trim() || undefined,
    });

    setNewTopic('');
    setNewNotes('');
    setActiveTab('all_topics');
    handleRefresh();
    showNotification(
      `Revision schedule created for "${created.topic}". Next revision: ${created.nextRevisionDate || 'Scheduled'}.`
    );
  };

  const handleDeleteSchedule = (id: string, topic: string) => {
    setPendingDelete({ id, topic });
  };

  const confirmDeleteSchedule = () => {
    if (!pendingDelete) return;
    storageService.deleteRevisionSchedule(pendingDelete.id);
    if (adjustingSchedule?.id === pendingDelete.id) {
      setAdjustingSchedule(null);
    }
    handleRefresh();
    showNotification(`Schedule for "${pendingDelete.topic}" deleted.`);
    setPendingDelete(null);
  };

  const tabs: Array<{ id: RevisionTab; label: string; count?: number; icon?: React.ReactNode }> = [
    { id: 'due_today', label: 'Due Today', count: dueToday.length },
    { id: 'all_topics', label: 'All Schedules', count: schedules.length },
    { id: 'history', label: 'Revision History', count: history.length, icon: <History className="w-3.5 h-3.5" aria-hidden="true" /> },
    { id: 'add_new', label: 'Add Topic', icon: <Plus className="w-3.5 h-3.5 text-purple-600 dark:text-purple-400" aria-hidden="true" /> },
  ];

  return (
    <div
      className="fixed inset-0 z-50 flex items-center justify-center p-3 sm:p-4 bg-stone-950/75 backdrop-blur-xs overflow-y-auto"
      onClick={(e) => {
        if (e.target === e.currentTarget && !pendingDelete) onClose();
      }}
    >
      <div
        id="spaced-revision-modal"
        role="dialog"
        aria-modal="true"
        aria-labelledby="spaced-revision-modal-title"
        className="bg-white dark:bg-stone-900 rounded-2xl max-w-3xl w-full overflow-hidden shadow-2xl border border-stone-200 dark:border-stone-800 my-auto flex flex-col max-h-[90vh]"
      >
        {/* Header */}
        <div className="px-5 py-4 border-b border-stone-800 bg-stone-900 text-white flex items-center justify-between gap-3 shrink-0">
          <div className="flex items-center gap-3 min-w-0">
            <div className="w-10 h-10 rounded-xl bg-purple-600/25 border border-purple-500/40 flex items-center justify-center shrink-0">
              <Brain className="w-5 h-5 text-purple-300" aria-hidden="true" />
            </div>
            <div className="min-w-0">
              <div className="flex items-center gap-2 flex-wrap">
                <h2
                  id="spaced-revision-modal-title"
                  className="text-lg font-bold text-white tracking-tight"
                >
                  Spaced Revision System
                </h2>
                <span className="inline-flex items-center px-2 py-0.5 rounded-full text-[11px] font-semibold bg-purple-500/25 text-purple-200 border border-purple-400/35 tabular-nums">
                  Day 0 · 1 · 3 · 7 · 14 · 30
                </span>
              </div>
              <p className="text-xs text-stone-300 mt-0.5">
                Active recall schedule across your topics and study material
              </p>
            </div>
          </div>

          <button
            type="button"
            id="close-spaced-revision-modal-btn"
            onClick={onClose}
            aria-label="Close Spaced Revision modal"
            className="p-2 text-stone-400 hover:text-white hover:bg-stone-800 rounded-lg transition-colors cursor-pointer shrink-0 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-purple-400"
          >
            <X className="w-5 h-5" aria-hidden="true" />
          </button>
        </div>

        {/* Due Today Summary Strip */}
        <div className="px-5 py-2.5 bg-purple-50/80 dark:bg-purple-950/30 border-b border-purple-100 dark:border-purple-900/40 flex items-center justify-between flex-wrap gap-2 shrink-0">
          <div className="flex items-center gap-2">
            <Brain className="w-4 h-4 text-purple-700 dark:text-purple-300 shrink-0" aria-hidden="true" />
            <span className="text-sm font-semibold text-purple-950 dark:text-purple-100 tabular-nums">
              {dueCountLabel}
            </span>
            <span className="text-xs text-purple-700 dark:text-purple-300 tabular-nums">({todayDate})</span>
          </div>
          <div className="text-xs text-purple-800 dark:text-purple-300 tabular-nums">
            Total Topics Monitored:{' '}
            <strong className="text-purple-950 dark:text-purple-100">{schedules.length}</strong>
          </div>
        </div>

        {/* Inline Notification */}
        {notice && (
          <div
            role={notice.tone === 'error' ? 'alert' : 'status'}
            aria-live={notice.tone === 'error' ? 'assertive' : 'polite'}
            className={`mx-5 mt-3 p-2.5 rounded-xl border text-xs font-medium flex items-center justify-between gap-2 shrink-0 ${
              notice.tone === 'error'
                ? 'bg-rose-50 dark:bg-rose-950/30 border-rose-200 dark:border-rose-800 text-rose-900 dark:text-rose-200'
                : 'bg-emerald-50 dark:bg-emerald-950/30 border-emerald-200 dark:border-emerald-800 text-emerald-900 dark:text-emerald-200'
            }`}
          >
            <span className="flex items-center gap-2 min-w-0">
              {notice.tone === 'error' ? (
                <AlertCircle className="w-4 h-4 text-rose-600 dark:text-rose-400 shrink-0" aria-hidden="true" />
              ) : (
                <CheckCircle2 className="w-4 h-4 text-emerald-600 dark:text-emerald-400 shrink-0" aria-hidden="true" />
              )}
              <span>{notice.message}</span>
            </span>
            <button
              type="button"
              onClick={() => setNotice(null)}
              aria-label="Dismiss notification"
              className="p-0.5 rounded hover:bg-black/5 dark:hover:bg-white/10 cursor-pointer shrink-0 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-current"
            >
              <X className="w-3.5 h-3.5" aria-hidden="true" />
            </button>
          </div>
        )}

        {/* Navigation Tabs */}
        <div
          role="tablist"
          aria-label="Spaced revision sections"
          className="px-5 pt-2.5 border-b border-stone-200 dark:border-stone-800 bg-stone-50/60 dark:bg-stone-900 flex items-center gap-1 overflow-x-auto text-xs font-semibold shrink-0"
        >
          {tabs.map((tab, idx) => {
            const isSelected = activeTab === tab.id;
            return (
              <button
                key={tab.id}
                ref={(el) => {
                  tabRefs.current[idx] = el;
                }}
                type="button"
                role="tab"
                id={`revision-tab-${tab.id}`}
                aria-selected={isSelected}
                aria-controls={`revision-panel-${tab.id}`}
                tabIndex={isSelected ? 0 : -1}
                onClick={() => setActiveTab(tab.id)}
                onKeyDown={(e) => handleTabKeyDown(e, idx)}
                className={`pb-2.5 pt-1 px-3 border-b-2 transition-colors flex items-center gap-1.5 whitespace-nowrap cursor-pointer rounded-t-md focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-inset focus-visible:ring-purple-500 ${
                  isSelected
                    ? 'border-purple-600 text-purple-900 dark:text-purple-200 font-bold'
                    : 'border-transparent text-stone-500 dark:text-stone-400 hover:text-stone-800 dark:hover:text-stone-200'
                }`}
              >
                {tab.icon}
                <span>{tab.label}</span>
                {tab.count !== undefined && (
                  <span
                    className={`px-1.5 py-0.5 rounded-full text-[10px] font-bold tabular-nums leading-none ${
                      tab.id === 'due_today'
                        ? 'bg-purple-100 dark:bg-purple-900/60 text-purple-900 dark:text-purple-200'
                        : 'bg-stone-200/80 dark:bg-stone-800 text-stone-700 dark:text-stone-300'
                    }`}
                  >
                    {tab.count}
                  </span>
                )}
              </button>
            );
          })}
        </div>

        {/* Tab Content Area */}
        <div className="flex-1 overflow-y-auto p-5 space-y-4">
          {/* Adjust Schedule Panel (rendered at top for immediate visibility) */}
          {adjustingSchedule && (
            <div
              role="region"
              aria-label={`Adjust schedule for ${adjustingSchedule.topic}`}
              className="p-4 bg-purple-50/70 dark:bg-stone-800/70 rounded-xl border border-purple-200 dark:border-stone-700 space-y-3 text-xs"
            >
              <div className="flex items-center justify-between gap-2">
                <span className="font-bold text-stone-900 dark:text-stone-100">
                  Adjust Schedule: {adjustingSchedule.topic}
                </span>
                <button
                  type="button"
                  onClick={() => setAdjustingSchedule(null)}
                  aria-label="Close schedule adjustment"
                  className="p-1 text-stone-500 hover:text-stone-800 dark:text-stone-400 dark:hover:text-stone-100 rounded-md cursor-pointer focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-purple-500"
                >
                  <X className="w-4 h-4" aria-hidden="true" />
                </button>
              </div>

              <div>
                <label
                  htmlFor="adjust-custom-intervals-input"
                  className="block text-stone-700 dark:text-stone-300 font-semibold mb-1"
                >
                  Custom Day Intervals
                </label>
                <input
                  id="adjust-custom-intervals-input"
                  type="text"
                  value={customIntervalsStr}
                  onChange={(e) => setCustomIntervalsStr(e.target.value)}
                  className="w-full px-3 py-1.5 rounded-lg border border-stone-200 dark:border-stone-700 bg-white dark:bg-stone-900 text-stone-900 dark:text-stone-100 text-xs font-mono focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-purple-500"
                  placeholder="0, 1, 3, 7, 14, 30"
                />
                <p className="text-[11px] text-stone-500 dark:text-stone-400 mt-1">
                  Comma-separated day offsets (e.g. 0, 1, 3, 7, 14, 30)
                </p>
              </div>

              {rescheduleStepIndex !== null && (
                <div>
                  <label
                    htmlFor="adjust-reschedule-date-input"
                    className="block text-stone-700 dark:text-stone-300 font-semibold mb-1"
                  >
                    Reschedule Step {rescheduleStepIndex} Date
                  </label>
                  <input
                    id="adjust-reschedule-date-input"
                    type="date"
                    value={rescheduleDate}
                    onChange={(e) => setRescheduleDate(e.target.value)}
                    className="w-full px-3 py-1.5 rounded-lg border border-stone-200 dark:border-stone-700 bg-white dark:bg-stone-900 text-stone-900 dark:text-stone-100 text-xs focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-purple-500"
                  />
                </div>
              )}

              <div className="flex items-center justify-end gap-2 pt-1">
                <button
                  type="button"
                  onClick={() => setAdjustingSchedule(null)}
                  className="px-3 py-1.5 rounded-lg text-stone-600 dark:text-stone-300 hover:bg-stone-200/70 dark:hover:bg-stone-700 transition-colors cursor-pointer focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-purple-500"
                >
                  Cancel
                </button>
                <button
                  type="button"
                  onClick={handleSaveAdjustedSchedule}
                  className="px-3.5 py-1.5 rounded-lg font-bold bg-purple-600 hover:bg-purple-700 text-white transition-colors cursor-pointer focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-purple-500"
                >
                  Save Schedule Adjustments
                </button>
              </div>
            </div>
          )}

          {/* TAB 1: DUE TODAY */}
          {activeTab === 'due_today' && (
            <div
              role="tabpanel"
              id="revision-panel-due_today"
              aria-labelledby="revision-tab-due_today"
              className="space-y-3"
            >
              {dueToday.length === 0 ? (
                <div className="text-center py-12 px-4 rounded-xl border border-dashed border-stone-200 dark:border-stone-800 bg-stone-50 dark:bg-stone-800/35">
                  <div className="w-11 h-11 rounded-full bg-emerald-100 dark:bg-emerald-950/60 text-emerald-600 dark:text-emerald-400 mx-auto flex items-center justify-center mb-3">
                    <Sparkles className="w-5 h-5" aria-hidden="true" />
                  </div>
                  <h3 className="text-sm font-bold text-stone-900 dark:text-stone-100">All Revisions Up to Date</h3>
                  <p className="text-xs text-stone-500 dark:text-stone-400 mt-1 max-w-sm mx-auto">
                    You have no outstanding revisions scheduled for today. Great job keeping your retention cycle consistent.
                  </p>
                  <button
                    type="button"
                    onClick={() => setActiveTab('all_topics')}
                    className="mt-4 px-3.5 py-1.5 rounded-lg text-xs font-semibold bg-stone-900 dark:bg-stone-100 text-white dark:text-stone-900 hover:bg-stone-800 dark:hover:bg-white transition-colors cursor-pointer focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-purple-500"
                  >
                    View All Schedules
                  </button>
                </div>
              ) : (
                dueToday.map(({ schedule, step }) => {
                  const isCompletingThis =
                    completingStep?.schedule.id === schedule.id && completingStep?.stepIndex === step.stepIndex;

                  return (
                    <div
                      key={`${schedule.id}_${step.stepIndex}`}
                      className="p-4 rounded-xl border border-purple-200/80 dark:border-purple-900/50 bg-white dark:bg-stone-900 hover:border-purple-300 dark:hover:border-purple-800 transition-colors space-y-3"
                    >
                      <div className="flex items-start justify-between flex-wrap gap-2">
                        <div className="min-w-0">
                          <div className="flex items-center gap-2 flex-wrap">
                            <span className="inline-flex items-center px-2 py-0.5 rounded text-[11px] font-bold bg-purple-100 dark:bg-purple-950/60 text-purple-900 dark:text-purple-200 border border-purple-200 dark:border-purple-800">
                              {schedule.subject}
                            </span>
                            <h3 className="text-sm font-bold text-stone-900 dark:text-stone-100">{schedule.topic}</h3>
                          </div>
                          <p className="text-xs text-stone-500 dark:text-stone-400 mt-1 tabular-nums">
                            Learned: <span className="font-semibold text-stone-700 dark:text-stone-300">{schedule.learnedDate}</span>
                            {' · '}Current Stage:{' '}
                            <span className="font-semibold text-purple-700 dark:text-purple-300">{step.label}</span> (+{step.dayOffset}d)
                          </p>
                        </div>

                        <span className="inline-flex items-center gap-1 px-2.5 py-0.5 rounded-full text-xs font-semibold bg-amber-50 dark:bg-amber-950/40 text-amber-900 dark:text-amber-300 border border-amber-300 dark:border-amber-800 shrink-0">
                          <Clock className="w-3 h-3 text-amber-600 dark:text-amber-400" aria-hidden="true" />
                          <span>Due Today</span>
                        </span>
                      </div>

                      {/* Revision Pipeline */}
                      <div className="p-2.5 bg-stone-50 dark:bg-stone-800/40 rounded-lg border border-stone-200/70 dark:border-stone-800">
                        <div className="text-[11px] font-semibold text-stone-600 dark:text-stone-400 mb-1.5 flex items-center justify-between">
                          <span>Revision Pipeline</span>
                          <span className="text-[11px] text-stone-500 dark:text-stone-400 tabular-nums">
                            {schedule.steps.filter((s) => s.completed).length} of {schedule.steps.length} completed
                          </span>
                        </div>
                        <div className="grid grid-cols-3 sm:grid-cols-6 gap-1.5">
                          {schedule.steps.map((s) => {
                            const isCurrent = s.stepIndex === step.stepIndex;
                            return (
                              <div
                                key={s.stepIndex}
                                aria-current={isCurrent ? 'step' : undefined}
                                className={`text-center p-1.5 rounded-md border text-[10px] font-semibold transition-colors ${
                                  s.completed
                                    ? 'bg-emerald-50 dark:bg-emerald-950/40 border-emerald-200 dark:border-emerald-800 text-emerald-800 dark:text-emerald-300'
                                    : isCurrent
                                    ? 'bg-purple-100 dark:bg-purple-950/60 border-purple-300 dark:border-purple-700 text-purple-900 dark:text-purple-200 ring-2 ring-purple-400/50'
                                    : 'bg-white dark:bg-stone-900 border-stone-200 dark:border-stone-700 text-stone-500 dark:text-stone-400'
                                }`}
                                title={`${s.label}: Scheduled for ${s.scheduledDate}`}
                              >
                                <div>{s.label}</div>
                                <div className="text-[9px] font-mono mt-0.5 tabular-nums flex items-center justify-center gap-0.5">
                                  {s.completed ? (
                                    <>
                                      <Check className="w-2.5 h-2.5" aria-hidden="true" />
                                      <span>Done</span>
                                    </>
                                  ) : (
                                    s.scheduledDate.substring(5)
                                  )}
                                </div>
                              </div>
                            );
                          })}
                        </div>
                      </div>

                      {/* Actions */}
                      {!isCompletingThis ? (
                        <div className="flex items-center justify-between pt-0.5 flex-wrap gap-2">
                          <div className="flex items-center gap-2">
                            <button
                              type="button"
                              onClick={() => {
                                setCompleteError(null);
                                setCompletingStep({
                                  schedule,
                                  stepIndex: step.stepIndex,
                                });
                              }}
                              className="inline-flex items-center gap-1.5 px-3 py-1.5 rounded-lg text-xs font-bold bg-purple-600 hover:bg-purple-700 text-white transition-colors cursor-pointer focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-purple-500"
                            >
                              <Check className="w-3.5 h-3.5" aria-hidden="true" />
                              <span>Mark Complete</span>
                            </button>

                            <button
                              type="button"
                              onClick={() => handleConfirmComplete(schedule.id, step.stepIndex, false)}
                              className="px-2.5 py-1.5 rounded-lg text-xs font-semibold bg-stone-100 dark:bg-stone-800 hover:bg-stone-200 dark:hover:bg-stone-700 text-stone-700 dark:text-stone-200 transition-colors cursor-pointer focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-purple-500"
                              title="1-Click fast complete without question stats"
                            >
                              Fast 1-Click
                            </button>
                          </div>

                          <div className="flex items-center gap-1.5">
                            <button
                              type="button"
                              onClick={() => handlePushRevision(schedule.id, step.stepIndex, 1)}
                              className="px-2 py-1 rounded-md text-[11px] font-medium bg-stone-100 dark:bg-stone-800 hover:bg-stone-200 dark:hover:bg-stone-700 text-stone-600 dark:text-stone-300 transition-colors cursor-pointer focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-purple-500"
                              title="Postpone this revision by 1 day"
                            >
                              +1 Day
                            </button>
                            <button
                              type="button"
                              onClick={() => {
                                setAdjustingSchedule(schedule);
                                setCustomIntervalsStr(schedule.customIntervals.join(', '));
                                setRescheduleStepIndex(step.stepIndex);
                                setRescheduleDate(step.scheduledDate);
                              }}
                              aria-label={`Adjust schedule for ${schedule.topic}`}
                              className="p-1.5 text-stone-400 hover:text-stone-800 dark:hover:text-stone-200 hover:bg-stone-100 dark:hover:bg-stone-800 rounded-md transition-colors cursor-pointer focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-purple-500"
                              title="Adjust schedule"
                            >
                              <Edit2 className="w-3.5 h-3.5" aria-hidden="true" />
                            </button>
                          </div>
                        </div>
                      ) : (
                        <div className="p-3 bg-purple-50/70 dark:bg-purple-950/30 rounded-xl border border-purple-200 dark:border-purple-800 space-y-2.5">
                          <div className="flex items-center justify-between gap-2 text-xs font-bold text-purple-950 dark:text-purple-200 flex-wrap">
                            <div className="flex items-center gap-1.5">
                              <span>Log Revision Performance</span>
                              <span className="px-1.5 py-0.5 rounded text-[10px] font-semibold bg-stone-200/80 dark:bg-stone-800 text-stone-600 dark:text-stone-300">
                                Optional
                              </span>
                            </div>
                            <div className="flex items-center gap-2 ml-auto">
                              {completeAccuracyPreview !== null && (
                                <span className="inline-flex items-center gap-1 px-2 py-0.5 rounded-full text-[10px] font-bold bg-emerald-100 dark:bg-emerald-950/60 text-emerald-800 dark:text-emerald-300 border border-emerald-300 dark:border-emerald-800 tabular-nums">
                                  <Target className="w-3 h-3" aria-hidden="true" />
                                  <span>{completeAccuracyPreview}% Accuracy</span>
                                </span>
                              )}
                              <button
                                type="button"
                                onClick={resetCompleteForm}
                                className="text-stone-500 hover:text-stone-800 dark:text-stone-400 dark:hover:text-stone-100 text-xs font-medium cursor-pointer focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-purple-500 rounded"
                              >
                                Cancel
                              </button>
                            </div>
                          </div>

                          {completeError && (
                            <div
                              role="alert"
                              className="p-2 rounded-lg bg-rose-50 dark:bg-rose-950/30 border border-rose-200 dark:border-rose-800 text-rose-800 dark:text-rose-200 text-xs flex items-center gap-1.5"
                            >
                              <AlertCircle className="w-3.5 h-3.5 text-rose-600 dark:text-rose-400 shrink-0" aria-hidden="true" />
                              <span>{completeError}</span>
                            </div>
                          )}

                          <div className="grid grid-cols-1 sm:grid-cols-2 gap-2 text-xs">
                            <div>
                              <label
                                htmlFor={`rev-q-attempted-${schedule.id}-${step.stepIndex}`}
                                className="block text-stone-600 dark:text-stone-300 font-medium mb-1"
                              >
                                Questions Attempted <span className="text-stone-400 font-normal">(Optional)</span>
                              </label>
                              <input
                                id={`rev-q-attempted-${schedule.id}-${step.stepIndex}`}
                                type="number"
                                min="0"
                                value={completeQuestions}
                                onChange={(e) => {
                                  setCompleteQuestions(e.target.value);
                                  setCompleteError(null);
                                }}
                                placeholder="e.g. 50"
                                className="w-full px-2.5 py-1.5 rounded-lg border border-stone-200 dark:border-stone-700 bg-white dark:bg-stone-800 text-stone-900 dark:text-stone-100 text-xs placeholder:text-stone-400 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-purple-500 tabular-nums"
                              />
                            </div>
                            <div>
                              <label
                                htmlFor={`rev-q-correct-${schedule.id}-${step.stepIndex}`}
                                className="block text-stone-600 dark:text-stone-300 font-medium mb-1"
                              >
                                Questions Correct <span className="text-stone-400 font-normal">(Optional)</span>
                              </label>
                              <input
                                id={`rev-q-correct-${schedule.id}-${step.stepIndex}`}
                                type="number"
                                min="0"
                                value={completeCorrect}
                                onChange={(e) => {
                                  setCompleteCorrect(e.target.value);
                                  setCompleteError(null);
                                }}
                                placeholder="e.g. 42"
                                className="w-full px-2.5 py-1.5 rounded-lg border border-stone-200 dark:border-stone-700 bg-white dark:bg-stone-800 text-stone-900 dark:text-stone-100 text-xs placeholder:text-stone-400 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-purple-500 tabular-nums"
                              />
                            </div>
                          </div>

                          <div>
                            <label
                              htmlFor={`rev-notes-${schedule.id}-${step.stepIndex}`}
                              className="block text-stone-600 dark:text-stone-300 font-medium text-xs mb-1"
                            >
                              Revision Notes
                            </label>
                            <input
                              id={`rev-notes-${schedule.id}-${step.stepIndex}`}
                              type="text"
                              value={completeNotes}
                              onChange={(e) => setCompleteNotes(e.target.value)}
                              placeholder="Key formulas or weak points reviewed..."
                              className="w-full px-2.5 py-1.5 rounded-lg border border-stone-200 dark:border-stone-700 bg-white dark:bg-stone-800 text-stone-900 dark:text-stone-100 text-xs focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-purple-500"
                            />
                          </div>

                          <div className="flex items-center justify-end gap-2 pt-1">
                            <button
                              type="button"
                              onClick={resetCompleteForm}
                              className="px-3 py-1.5 rounded-lg text-xs text-stone-600 dark:text-stone-300 hover:bg-stone-200 dark:hover:bg-stone-800 transition-colors cursor-pointer focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-purple-500"
                            >
                              Cancel
                            </button>
                            <button
                              type="button"
                              onClick={() => handleConfirmComplete(schedule.id, step.stepIndex, true)}
                              className="px-3.5 py-1.5 rounded-lg text-xs font-bold bg-purple-600 hover:bg-purple-700 text-white transition-colors cursor-pointer focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-purple-500"
                            >
                              Confirm &amp; Advance Next Revision
                            </button>
                          </div>
                        </div>
                      )}
                    </div>
                  );
                })
              )}
            </div>
          )}

          {/* TAB 2: ALL SCHEDULES */}
          {activeTab === 'all_topics' && (
            <div
              role="tabpanel"
              id="revision-panel-all_topics"
              aria-labelledby="revision-tab-all_topics"
              className="space-y-3"
            >
              <div className="flex items-center justify-between text-xs text-stone-500 dark:text-stone-400 pb-1 gap-2 flex-wrap">
                <span>All active and historical topic revision schedules</span>
                <button
                  type="button"
                  onClick={() => setActiveTab('add_new')}
                  className="inline-flex items-center gap-1 text-purple-700 dark:text-purple-400 hover:text-purple-900 dark:hover:text-purple-200 font-bold cursor-pointer focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-purple-500 rounded"
                >
                  <Plus className="w-3.5 h-3.5" aria-hidden="true" />
                  <span>Add New Topic</span>
                </button>
              </div>

              {schedules.length === 0 ? (
                <div className="text-center py-12 px-4 rounded-xl border border-dashed border-stone-200 dark:border-stone-800 bg-stone-50 dark:bg-stone-800/35">
                  <div className="w-11 h-11 rounded-full bg-purple-100 dark:bg-purple-950/60 text-purple-600 dark:text-purple-400 mx-auto flex items-center justify-center mb-3">
                    <Brain className="w-5 h-5" aria-hidden="true" />
                  </div>
                  <h3 className="text-sm font-bold text-stone-900 dark:text-stone-100">No Revision Schedules Yet</h3>
                  <p className="text-xs text-stone-500 dark:text-stone-400 mt-1 max-w-sm mx-auto">
                    Add your first topic to build an automatic spaced repetition sequence.
                  </p>
                  <button
                    type="button"
                    onClick={() => setActiveTab('add_new')}
                    className="mt-4 inline-flex items-center gap-1.5 px-3.5 py-1.5 rounded-lg text-xs font-semibold bg-purple-600 hover:bg-purple-700 text-white transition-colors cursor-pointer focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-purple-500"
                  >
                    <Plus className="w-3.5 h-3.5" aria-hidden="true" />
                    <span>Add First Topic</span>
                  </button>
                </div>
              ) : (
                schedules.map((schedule) => {
                  const nextStep = schedule.steps.find((s) => !s.completed);
                  const isDueToday = schedule.nextRevisionDate === todayDate;

                  return (
                    <div
                      key={schedule.id}
                      className="p-4 rounded-xl border border-stone-200 dark:border-stone-800 bg-white dark:bg-stone-900 space-y-3"
                    >
                      <div className="flex items-start justify-between flex-wrap gap-2">
                        <div className="min-w-0">
                          <div className="flex items-center gap-2 flex-wrap">
                            <span className="inline-flex items-center px-2 py-0.5 rounded text-[11px] font-bold bg-stone-100 dark:bg-stone-800 text-stone-800 dark:text-stone-200 border border-stone-200 dark:border-stone-700">
                              {schedule.subject}
                            </span>
                            <h3 className="text-sm font-bold text-stone-900 dark:text-stone-100">{schedule.topic}</h3>
                            {schedule.status === 'completed' && (
                              <span className="inline-flex items-center gap-1 px-2 py-0.5 rounded-full text-[10px] font-bold bg-emerald-100 dark:bg-emerald-950/60 text-emerald-800 dark:text-emerald-300">
                                <Trophy className="w-3 h-3" aria-hidden="true" />
                                <span>Completed</span>
                              </span>
                            )}
                          </div>
                          <p className="text-xs text-stone-500 dark:text-stone-400 mt-1 tabular-nums">
                            Learned: <strong className="text-stone-700 dark:text-stone-300">{schedule.learnedDate}</strong>
                            {' · '}Revisions Done:{' '}
                            <strong className="text-emerald-700 dark:text-emerald-400">{schedule.totalRevisionsCompleted}</strong> of{' '}
                            {schedule.steps.length}
                          </p>
                        </div>

                        <div className="flex items-center gap-1.5 flex-wrap">
                          {nextStep && (
                            <span
                              className={`inline-flex items-center gap-1 px-2.5 py-0.5 rounded-full text-xs font-semibold border tabular-nums ${
                                isDueToday
                                  ? 'bg-purple-50 dark:bg-purple-950/40 text-purple-900 dark:text-purple-200 border-purple-300 dark:border-purple-800'
                                  : 'bg-stone-100 dark:bg-stone-800 text-stone-700 dark:text-stone-300 border-stone-200 dark:border-stone-700'
                              }`}
                            >
                              <CalendarDays className="w-3 h-3 text-stone-500 dark:text-stone-400" aria-hidden="true" />
                              <span>Next: {nextStep.label} ({nextStep.scheduledDate})</span>
                            </span>
                          )}

                          <button
                            type="button"
                            onClick={() => {
                              setAdjustingSchedule(schedule);
                              setCustomIntervalsStr(schedule.customIntervals.join(', '));
                              setRescheduleStepIndex(null);
                              setRescheduleDate('');
                            }}
                            aria-label={`Adjust schedule for ${schedule.topic}`}
                            className="p-1.5 text-stone-400 hover:text-stone-800 dark:hover:text-stone-200 hover:bg-stone-100 dark:hover:bg-stone-800 rounded-md transition-colors cursor-pointer focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-purple-500"
                            title="Adjust schedule intervals or dates"
                          >
                            <Edit2 className="w-3.5 h-3.5" aria-hidden="true" />
                          </button>

                          <button
                            type="button"
                            onClick={() => handleDeleteSchedule(schedule.id, schedule.topic)}
                            aria-label={`Delete schedule for ${schedule.topic}`}
                            className="p-1.5 text-stone-400 hover:text-rose-600 dark:hover:text-rose-400 hover:bg-rose-50 dark:hover:bg-rose-950/40 rounded-md transition-colors cursor-pointer focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-rose-500"
                            title="Delete schedule"
                          >
                            <Trash2 className="w-3.5 h-3.5" aria-hidden="true" />
                          </button>
                        </div>
                      </div>

                      {/* Step Pipeline */}
                      <div className="p-2.5 bg-stone-50 dark:bg-stone-800/40 rounded-lg border border-stone-200/70 dark:border-stone-800">
                        <div className="grid grid-cols-2 sm:grid-cols-6 gap-2">
                          {schedule.steps.map((step) => {
                            const isNext = nextStep?.stepIndex === step.stepIndex;

                            return (
                              <div
                                key={step.stepIndex}
                                aria-current={isNext ? 'step' : undefined}
                                className={`p-2 rounded-lg border text-center text-xs transition-colors ${
                                  step.completed
                                    ? 'bg-emerald-50 dark:bg-emerald-950/40 border-emerald-200 dark:border-emerald-800 text-emerald-900 dark:text-emerald-300'
                                    : isNext
                                    ? 'bg-purple-50 dark:bg-purple-950/40 border-purple-300 dark:border-purple-700 text-purple-900 dark:text-purple-200 ring-2 ring-purple-400/40'
                                    : 'bg-white dark:bg-stone-900 border-stone-200 dark:border-stone-700 text-stone-500 dark:text-stone-400'
                                }`}
                              >
                                <div className="font-bold flex items-center justify-center gap-1">
                                  <span>{step.label}</span>
                                  {step.completed && <Check className="w-3 h-3 text-emerald-600 dark:text-emerald-400" aria-hidden="true" />}
                                </div>
                                <div className="text-[10px] text-stone-500 dark:text-stone-400 font-mono mt-0.5 tabular-nums">
                                  {step.scheduledDate}
                                </div>

                                {step.completed && step.accuracy !== undefined && (
                                  <div className="text-[10px] font-bold text-emerald-700 dark:text-emerald-400 mt-1 tabular-nums">
                                    {step.accuracy}% Acc
                                  </div>
                                )}

                                {!step.completed && (
                                  <button
                                    type="button"
                                    onClick={() => handleConfirmComplete(schedule.id, step.stepIndex, false)}
                                    aria-label={`Complete ${step.label} for ${schedule.topic}`}
                                    className="mt-1.5 w-full py-0.5 text-[10px] font-bold rounded bg-white dark:bg-stone-800 hover:bg-purple-600 hover:text-white dark:hover:bg-purple-600 text-purple-700 dark:text-purple-300 border border-purple-200 dark:border-purple-800 transition-colors cursor-pointer focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-purple-500"
                                  >
                                    Complete
                                  </button>
                                )}
                              </div>
                            );
                          })}
                        </div>
                      </div>
                    </div>
                  );
                })
              )}
            </div>
          )}

          {/* TAB 3: REVISION HISTORY */}
          {activeTab === 'history' && (
            <div
              role="tabpanel"
              id="revision-panel-history"
              aria-labelledby="revision-tab-history"
              className="space-y-3"
            >
              <div className="text-xs text-stone-500 dark:text-stone-400 pb-1">
                Completed spaced revisions archive preserving all questions and accuracy metrics:
              </div>

              {history.length === 0 ? (
                <div className="text-center py-10 px-4 rounded-xl border border-dashed border-stone-200 dark:border-stone-800 bg-stone-50 dark:bg-stone-800/35 text-xs text-stone-500 dark:text-stone-400">
                  No completed revisions in history yet.
                </div>
              ) : (
                history.map(({ schedule, step }) => (
                  <div
                    key={`${schedule.id}_${step.stepIndex}`}
                    className="p-3 rounded-xl border border-stone-200 dark:border-stone-800 bg-white dark:bg-stone-900 flex items-center justify-between flex-wrap gap-2 text-xs"
                  >
                    <div className="flex items-center gap-3 min-w-0">
                      <div className="w-7 h-7 rounded-full bg-emerald-100 dark:bg-emerald-950/60 text-emerald-700 dark:text-emerald-300 flex items-center justify-center shrink-0">
                        <Check className="w-3.5 h-3.5 stroke-[2.5]" aria-hidden="true" />
                      </div>
                      <div className="min-w-0">
                        <div className="flex items-center gap-2 flex-wrap">
                          <span className="font-bold text-stone-900 dark:text-stone-100">{schedule.topic}</span>
                          <span className="px-1.5 py-0.5 rounded text-[10px] font-medium bg-stone-100 dark:bg-stone-800 text-stone-600 dark:text-stone-300">
                            {schedule.subject}
                          </span>
                          <span className="font-semibold text-purple-700 dark:text-purple-300">{step.label}</span>
                        </div>
                        <div className="text-stone-500 dark:text-stone-400 text-[11px] mt-0.5 tabular-nums">
                          Completed on: {step.completedAt ? step.completedAt.substring(0, 10) : step.scheduledDate}
                          {step.notes && ` · "${step.notes}"`}
                        </div>
                      </div>
                    </div>

                    {step.questionsAttempted !== undefined && (
                      <div className="text-right tabular-nums shrink-0">
                        <div className="font-semibold text-stone-800 dark:text-stone-200">
                          {step.questionsCorrect ?? '-'}/{step.questionsAttempted} Qs
                        </div>
                        {step.accuracy !== undefined && (
                          <div className="text-[11px] font-bold text-emerald-700 dark:text-emerald-400">
                            {step.accuracy}% accuracy
                          </div>
                        )}
                      </div>
                    )}
                  </div>
                ))
              )}
            </div>
          )}

          {/* TAB 4: ADD NEW TOPIC */}
          {activeTab === 'add_new' && (
            <form
              role="tabpanel"
              id="revision-panel-add_new"
              aria-labelledby="revision-tab-add_new"
              onSubmit={handleCreateNewRevision}
              className="space-y-4 max-w-xl mx-auto"
            >
              <div className="p-3.5 bg-purple-50/60 dark:bg-purple-950/30 rounded-xl border border-purple-200/80 dark:border-purple-800/50 text-xs text-purple-900 dark:text-purple-200">
                <p className="font-bold">Add Topic to Spaced Revision Schedule</p>
                <p className="text-purple-700 dark:text-purple-300 mt-0.5">
                  Default schedule automatically sequences Day 0, Day 1, Day 3, Day 7, Day 14, and Day 30 revisions.
                </p>
              </div>

              {formError && (
                <div
                  role="alert"
                  className="p-2.5 rounded-lg bg-rose-50 dark:bg-rose-950/30 border border-rose-200 dark:border-rose-800 text-rose-900 dark:text-rose-200 text-xs flex items-center gap-2"
                >
                  <AlertCircle className="w-4 h-4 text-rose-600 dark:text-rose-400 shrink-0" aria-hidden="true" />
                  <span>{formError}</span>
                </div>
              )}

              <div className="space-y-3 text-xs">
                <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
                  <div>
                    <div className="flex items-center justify-between mb-1 gap-2">
                      <label htmlFor="revision-subject-select" className="text-stone-700 dark:text-stone-300 font-semibold">
                        Subject
                      </label>
                      <button
                        type="button"
                        onClick={() => setIsManagingSubjects(!isManagingSubjects)}
                        aria-expanded={isManagingSubjects || subjects.length === 0}
                        className="text-[11px] text-purple-700 dark:text-purple-400 hover:text-purple-900 dark:hover:text-purple-200 font-medium flex items-center gap-1 cursor-pointer focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-purple-500 rounded"
                      >
                        <Plus className="w-3 h-3" aria-hidden="true" />
                        <span>{isManagingSubjects ? 'Close Subject Manager' : 'Add / Manage Subjects'}</span>
                      </button>
                    </div>
                    <select
                      id="revision-subject-select"
                      value={newSubject}
                      onChange={(e) => {
                        if (e.target.value === '__MANAGE_SUBJECTS__') {
                          setIsManagingSubjects(true);
                        } else {
                          setNewSubject(e.target.value);
                        }
                      }}
                      className="w-full px-3 py-2 rounded-xl border border-stone-200 dark:border-stone-700 bg-white dark:bg-stone-800 text-stone-900 dark:text-stone-100 text-xs font-medium focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-purple-500"
                    >
                      {subjects.length === 0 && (
                        <option value="" disabled>
                          No subjects available (add one below)
                        </option>
                      )}
                      {subjects.map((s) => (
                        <option key={s} value={s}>
                          {s}
                        </option>
                      ))}
                      <option value="__MANAGE_SUBJECTS__">+ Add / Manage Subjects...</option>
                    </select>
                  </div>

                  <div>
                    <label
                      htmlFor="revision-learned-date-input"
                      className="block text-stone-700 dark:text-stone-300 font-semibold mb-1"
                    >
                      Learned Date
                    </label>
                    <input
                      id="revision-learned-date-input"
                      type="date"
                      value={newLearnedDate}
                      onChange={(e) => setNewLearnedDate(e.target.value)}
                      className="w-full px-3 py-2 rounded-xl border border-stone-200 dark:border-stone-700 bg-white dark:bg-stone-800 text-stone-900 dark:text-stone-100 text-xs font-medium focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-purple-500"
                    />
                  </div>
                </div>

                {/* Inline Subject Manager */}
                {(isManagingSubjects || subjects.length === 0) && (
                  <div className="p-3.5 rounded-xl border border-purple-200 dark:border-purple-900/60 bg-purple-50/60 dark:bg-purple-950/20 space-y-2.5">
                    <div className="flex items-center justify-between gap-2">
                      <span className="font-semibold text-stone-800 dark:text-stone-200 text-xs flex items-center gap-1.5">
                        <Tag className="w-3.5 h-3.5 text-purple-600 dark:text-purple-400" aria-hidden="true" />
                        <span>Manage Your Subjects</span>
                      </span>
                      <span className="text-[10px] text-stone-500 dark:text-stone-400">
                        Customized for your account
                      </span>
                    </div>

                    {subjects.length > 0 ? (
                      <div>
                        <p className="text-[11px] text-stone-500 dark:text-stone-400 mb-1.5">
                          Select a subject or remove unused ones:
                        </p>
                        <div className="flex flex-wrap gap-1.5">
                          {subjects.map((s) => {
                            const isSelected = newSubject.toLowerCase() === s.toLowerCase();
                            return (
                              <span
                                key={s}
                                className={`inline-flex items-center gap-1 px-2.5 py-1 rounded-lg text-xs font-medium transition-colors ${
                                  isSelected
                                    ? 'bg-purple-600 text-white'
                                    : 'bg-white dark:bg-stone-800 text-stone-700 dark:text-stone-300 border border-stone-200 dark:border-stone-700 hover:border-purple-300 dark:hover:border-purple-700'
                                }`}
                              >
                                <button
                                  type="button"
                                  aria-pressed={isSelected}
                                  onClick={() => setNewSubject(s)}
                                  className="cursor-pointer font-medium hover:underline focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-purple-400 rounded"
                                  title={`Select ${s}`}
                                >
                                  {s}
                                </button>
                                <button
                                  type="button"
                                  onClick={(e) => {
                                    e.stopPropagation();
                                    handleDeleteSubject(s);
                                  }}
                                  aria-label={`Delete ${s}`}
                                  title={`Delete ${s}`}
                                  className={`p-0.5 rounded cursor-pointer transition-colors focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-rose-400 ${
                                    isSelected
                                      ? 'text-white/80 hover:text-white hover:bg-purple-700'
                                      : 'text-stone-400 hover:text-rose-600 dark:hover:text-rose-400'
                                  }`}
                                >
                                  <X className="w-3 h-3" aria-hidden="true" />
                                </button>
                              </span>
                            );
                          })}
                        </div>
                      </div>
                    ) : (
                      <p className="text-[11px] text-amber-700 dark:text-amber-400">
                        No subjects yet. Type a subject below to add your first one.
                      </p>
                    )}

                    <div className="flex items-center gap-2 pt-1">
                      <label htmlFor="custom-subject-input" className="sr-only">
                        New subject name
                      </label>
                      <input
                        id="custom-subject-input"
                        type="text"
                        value={customSubjectInput}
                        onChange={(e) => setCustomSubjectInput(e.target.value)}
                        onKeyDown={(e) => {
                          if (e.key === 'Enter') {
                            e.preventDefault();
                            handleAddSubject();
                          }
                        }}
                        placeholder="Add subject (e.g. English, GK, Ethics...)"
                        className="flex-1 px-3 py-1.5 rounded-lg border border-stone-200 dark:border-stone-700 bg-white dark:bg-stone-800 text-stone-900 dark:text-stone-100 text-xs placeholder:text-stone-400 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-purple-500"
                      />
                      <button
                        type="button"
                        onClick={handleAddSubject}
                        className="px-3 py-1.5 rounded-lg bg-purple-600 hover:bg-purple-700 text-white font-medium text-xs flex items-center gap-1 cursor-pointer transition-colors shrink-0 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-purple-500"
                      >
                        <Plus className="w-3.5 h-3.5" aria-hidden="true" />
                        <span>Add Subject</span>
                      </button>
                    </div>
                  </div>
                )}
              </div>

              <div>
                <label htmlFor="revision-topic-name-input" className="block text-stone-700 dark:text-stone-300 font-semibold text-xs mb-1">
                  Topic Name
                </label>
                <input
                  id="revision-topic-name-input"
                  type="text"
                  value={newTopic}
                  onChange={(e) => setNewTopic(e.target.value)}
                  placeholder="e.g. Indian Polity (Fundamental Rights)"
                  required
                  className="w-full px-3 py-2 rounded-xl border border-stone-200 dark:border-stone-700 bg-white dark:bg-stone-800 text-stone-900 dark:text-stone-100 text-xs font-medium focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-purple-500"
                />
              </div>

              <div>
                <label
                  htmlFor="revision-intervals-input"
                  className="block text-stone-700 dark:text-stone-300 font-semibold text-xs mb-1"
                >
                  Revision Intervals (days from learned date)
                </label>
                <input
                  id="revision-intervals-input"
                  type="text"
                  value={newIntervalsStr}
                  onChange={(e) => setNewIntervalsStr(e.target.value)}
                  placeholder="0, 1, 3, 7, 14, 30"
                  className="w-full px-3 py-2 rounded-xl border border-stone-200 dark:border-stone-700 bg-white dark:bg-stone-800 text-stone-900 dark:text-stone-100 text-xs font-mono focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-purple-500"
                />
                <p className="text-[11px] text-stone-500 dark:text-stone-400 mt-1">
                  Day 0 (Learned today), Day 1 (Tomorrow), Day 3 (+3 days), Day 7, Day 14, Day 30
                </p>
              </div>

              <div>
                <label htmlFor="revision-study-notes-input" className="block text-stone-700 dark:text-stone-300 font-semibold text-xs mb-1">
                  Study Notes (Optional)
                </label>
                <input
                  id="revision-study-notes-input"
                  type="text"
                  value={newNotes}
                  onChange={(e) => setNewNotes(e.target.value)}
                  placeholder="Summary, weak areas, or key memory hooks..."
                  className="w-full px-3 py-2 rounded-xl border border-stone-200 dark:border-stone-700 bg-white dark:bg-stone-800 text-stone-900 dark:text-stone-100 text-xs focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-purple-500"
                />
              </div>

              <div className="pt-2">
                <button
                  type="submit"
                  className="w-full py-2.5 rounded-xl font-bold text-xs bg-purple-600 hover:bg-purple-700 text-white transition-colors cursor-pointer focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-purple-500 focus-visible:ring-offset-2 dark:focus-visible:ring-offset-stone-900"
                >
                  Create Spaced Revision Schedule
                </button>
              </div>
            </form>
          )}
        </div>

        {/* Footer */}
        <div className="px-5 py-3 border-t border-stone-200 dark:border-stone-800 bg-stone-50 dark:bg-stone-900 flex items-center justify-between text-xs text-stone-500 dark:text-stone-400 shrink-0">
          <div className="flex items-center gap-1.5">
            <Brain className="w-4 h-4 text-purple-600 dark:text-purple-400 shrink-0" aria-hidden="true" />
            <span className="font-semibold text-stone-800 dark:text-stone-200 tabular-nums">
              {dueCountLabel}
            </span>
          </div>
          <button
            type="button"
            onClick={onClose}
            className="px-4 py-1.5 rounded-lg bg-stone-900 dark:bg-stone-100 hover:bg-stone-800 dark:hover:bg-white text-white dark:text-stone-900 font-semibold transition-colors cursor-pointer focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-purple-500"
          >
            Close
          </button>
        </div>
      </div>

      <ConfirmDialog
        isOpen={Boolean(pendingDelete)}
        title="Delete revision schedule?"
        description={
          pendingDelete
            ? `Remove the spaced revision schedule for "${pendingDelete.topic}". Completed history for this topic will also be removed.`
            : ''
        }
        confirmLabel="Delete Schedule"
        tone="danger"
        onConfirm={confirmDeleteSchedule}
        onCancel={() => setPendingDelete(null)}
      />
    </div>
  );
};
