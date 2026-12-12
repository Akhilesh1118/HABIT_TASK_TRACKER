import React, { useState, useMemo, useCallback, useEffect, useRef } from 'react';
import {
  BookOpen,
  Plus,
  ChevronDown,
  ChevronRight,
  CheckCircle2,
  Clock,
  RotateCcw,
  BarChart3,
  Search,
  Calendar,
  Sparkles,
  ArrowUp,
  ArrowDown,
  Edit2,
  Trash2,
  AlertCircle,
  FileText,
  Play,
  ListTodo,
  Check,
  Award,
  Upload,
  Loader2,
  RefreshCw,
  GripVertical,
} from 'lucide-react';
import type {
  SyllabusPlan,
  SyllabusSubject,
  SyllabusChapter,
  SyllabusTopic,
  TopicStatus,
  TopicDifficulty,
} from '../../types';
import {
  storageService,
  type SyllabusLoadState,
  type SyllabusMutationErrorInfo,
} from '../../services/storageService';
import {
  calculateSyllabusStats,
  getTodayPlannedTopics,
  moveChapterToIndex,
  selectActiveSyllabusPlan,
  swapAdjacentChapters,
} from '../../utils/syllabusUtils';
import { calculateExamCountdownAndPace } from '../../utils/studyLoopAnalytics';
import {
  PlanModal,
  SubjectModal,
  ChapterModal,
  TopicModal,
  ScheduleTopicModal,
  TemplatePickerModal,
  ImportSyllabusModal,
} from './SyllabusModals';
import { SyllabusAnalyticsModal } from './SyllabusAnalyticsModal';
import { ConfirmDialog } from '../ConfirmDialog';
import type { ScheduleTopicTaskPayload, ScheduleTopicResult } from '../../utils/scheduleTopicTask';

interface SyllabusDashboardProps {
  todayDate: string;
  onStartFocusForTopic: (topic: SyllabusTopic, subjectName: string) => void;
  onScheduleTopicAsTask: (
    taskData: ScheduleTopicTaskPayload
  ) => ScheduleTopicResult | Promise<ScheduleTopicResult> | void;
  onSwitchToScheduleView?: () => void;
  refreshTrigger?: number;
  onDataChanged?: () => void;
  onOpenRevisionModal?: () => void;
  onOpenMockTestModal?: () => void;
  theme?: 'light' | 'dark';
}

export const SyllabusDashboard: React.FC<SyllabusDashboardProps> = React.memo(({
  todayDate,
  onStartFocusForTopic,
  onScheduleTopicAsTask,
  refreshTrigger,
  onDataChanged,
  onOpenRevisionModal,
  onOpenMockTestModal,
  theme = 'light',
}) => {
  const [plans, setPlans] = useState<SyllabusPlan[]>(() => storageService.getSyllabusPlans());
  const [activePlanId, setActivePlanId] = useState<string>(() => {
    const active = storageService.getActiveSyllabusPlan();
    return active ? active.id : '';
  });
  const [syllabusLoadState, setSyllabusLoadState] = useState<SyllabusLoadState>(() =>
    storageService.getSyllabusLoadState()
  );
  const [syncRevisionNonce, setSyncRevisionNonce] = useState(0);
  const [revisionToast, setRevisionToast] = useState<string | null>(null);
  const [mutationError, setMutationError] = useState<SyllabusMutationErrorInfo | null>(null);
  const [pendingSyllabusOpsCount, setPendingSyllabusOpsCount] = useState<number>(() =>
    storageService.getPendingSyllabusMutations().length
  );
  const [isRetryingPendingSync, setIsRetryingPendingSync] = useState(false);
  const [isEditingExamDate, setIsEditingExamDate] = useState(false);
  const [inlineExamDate, setInlineExamDate] = useState('');
  const [pendingConfirm, setPendingConfirm] = useState<{
    title: string;
    description: string;
    confirmLabel: string;
    onConfirm: () => void;
  } | null>(null);

  // Search and filter states
  const [searchQuery, setSearchQuery] = useState('');
  const [statusFilter, setStatusFilter] = useState<'all' | TopicStatus>('all');
  const [difficultyFilter, setDifficultyFilter] = useState<'all' | TopicDifficulty>('all');

  // Accordion state: which subjects and chapters are expanded
  const [expandedSubjects, setExpandedSubjects] = useState<Record<string, boolean>>({});
  const [expandedChapters, setExpandedChapters] = useState<Record<string, boolean>>({});
  const [expandedNotes, setExpandedNotes] = useState<Record<string, boolean>>({});

  // Optional drag-and-drop state for chapter reordering (complements Up/Down buttons)
  const [draggingChapter, setDraggingChapter] = useState<{ subjectId: string; chapterId: string } | null>(null);
  const [dragOverChapterId, setDragOverChapterId] = useState<string | null>(null);

  // Modals state
  const [isPlanModalOpen, setIsPlanModalOpen] = useState(false);
  const [editingPlan, setEditingPlan] = useState<SyllabusPlan | null>(null);

  const [isSubjectModalOpen, setIsSubjectModalOpen] = useState(false);
  const [editingSubject, setEditingSubject] = useState<SyllabusSubject | null>(null);

  const [isChapterModalOpen, setIsChapterModalOpen] = useState(false);
  const [editingChapter, setEditingChapter] = useState<{ chapter: SyllabusChapter | null; subjectId: string; subjectName: string } | null>(null);

  const [isTopicModalOpen, setIsTopicModalOpen] = useState(false);
  const [editingTopic, setEditingTopic] = useState<{ topic: SyllabusTopic | null; subjectId: string; chapterId: string; chapterName: string } | null>(null);

  const [scheduleTopicTarget, setScheduleTopicTarget] = useState<{ topic: SyllabusTopic; subjectName: string } | null>(null);
  const [isAnalyticsOpen, setIsAnalyticsOpen] = useState(false);
  const [isTemplateModalOpen, setIsTemplateModalOpen] = useState(false);
  const [isImportModalOpen, setIsImportModalOpen] = useState(false);

  // Deterministic active plan selection (never falls back to arbitrary plans[0] over default/preferred plan)
  const currentPlan = useMemo(() => {
    return selectActiveSyllabusPlan(plans, activePlanId || storageService.getPreferredSyllabusPlanId());
  }, [plans, activePlanId]);

  const handleSelectActivePlan = useCallback((planId: string) => {
    setActivePlanId(planId);
    storageService.setActiveSyllabusPlanId(planId);
  }, []);

  const syncPlansFromStorage = useCallback((preferredId?: string) => {
    const nextPlans = storageService.getSyllabusPlans();
    setPlans(nextPlans);
    setActivePlanId((prevId) => {
      const resolved = selectActiveSyllabusPlan(
        nextPlans,
        preferredId ?? (prevId || storageService.getPreferredSyllabusPlanId())
      );
      const nextId = resolved ? resolved.id : '';
      if (nextId) {
        storageService.setActiveSyllabusPlanId(nextId);
      }
      return nextId;
    });
    setSyncRevisionNonce((n) => n + 1);
  }, []);

  // Ensure syllabus hydrates from MongoDB on mount (critical for incognito / empty browser cache)
  React.useEffect(() => {
    const unsubStatus = storageService.addSyllabusStatusListener((nextState) => {
      setSyllabusLoadState(nextState);
    });
    setSyllabusLoadState(storageService.getSyllabusLoadState());

    if (storageService.needsSyllabusHydration()) {
      void storageService.syncSyllabusFromServer();
    } else {
      syncPlansFromStorage();
    }

    const handleLiveRefresh = () => {
      syncPlansFromStorage();
      setPendingSyllabusOpsCount(storageService.getPendingSyllabusMutations().length);
    };
    const handleMutationError = (event: Event) => {
      const detail = (event as CustomEvent<SyllabusMutationErrorInfo>)?.detail;
      if (detail?.error) {
        setMutationError(detail);
      }
      setPendingSyllabusOpsCount(storageService.getPendingSyllabusMutations().length);
    };
    const handlePendingChanged = (event: Event) => {
      const detail = (event as CustomEvent<{ count?: number }>)?.detail;
      const count = typeof detail?.count === 'number'
        ? detail.count
        : storageService.getPendingSyllabusMutations().length;
      setPendingSyllabusOpsCount(count);
      if (count === 0) {
        setMutationError((prev) => (prev?.retryable ? null : prev));
      }
    };
    const handleUserChanged = (event: Event) => {
      const detail = (event as CustomEvent)?.detail;
      setExpandedSubjects({});
      setExpandedChapters({});
      setMutationError(null);
      setPendingSyllabusOpsCount(storageService.getPendingSyllabusMutations().length);
      syncPlansFromStorage('');
      if (detail?.userId) {
        void storageService.syncSyllabusFromServer({ force: true });
      }
    };

    window.addEventListener('habits:syllabus_updated', handleLiveRefresh);
    window.addEventListener('habits:syllabus_mutation_error', handleMutationError);
    window.addEventListener('habits:syllabus_pending_changed', handlePendingChanged);
    window.addEventListener('habits:revision_schedules_updated', handleLiveRefresh);
    window.addEventListener('tracker:mock_tests_updated', handleLiveRefresh);
    window.addEventListener('habits:user_changed', handleUserChanged);
    return () => {
      unsubStatus();
      window.removeEventListener('habits:syllabus_updated', handleLiveRefresh);
      window.removeEventListener('habits:syllabus_mutation_error', handleMutationError);
      window.removeEventListener('habits:syllabus_pending_changed', handlePendingChanged);
      window.removeEventListener('habits:revision_schedules_updated', handleLiveRefresh);
      window.removeEventListener('tracker:mock_tests_updated', handleLiveRefresh);
      window.removeEventListener('habits:user_changed', handleUserChanged);
    };
  }, [syncPlansFromStorage]);

  React.useEffect(() => {
    if (refreshTrigger !== undefined) {
      syncPlansFromStorage();
    }
  }, [refreshTrigger, syncPlansFromStorage]);

  // Expand subjects by default if first load
  React.useEffect(() => {
    if (currentPlan && Object.keys(expandedSubjects).length === 0) {
      const initialSubs: Record<string, boolean> = {};
      const initialChaps: Record<string, boolean> = {};
      currentPlan.subjects?.forEach((s, idx) => {
        initialSubs[s.id] = idx === 0 || idx === 1; // expand first 2 subjects
        s.chapters?.forEach((c, cIdx) => {
          initialChaps[c.id] = cIdx === 0; // expand first chapter
        });
      });
      setExpandedSubjects(initialSubs);
      setExpandedChapters(initialChaps);
    }
  }, [currentPlan]);

  const stats = useMemo(() => {
    return calculateSyllabusStats(currentPlan);
  }, [currentPlan]);

  const todayPlanned = useMemo(() => {
    return getTodayPlannedTopics(currentPlan, todayDate);
  }, [currentPlan, todayDate]);

  const revisionSchedules = useMemo(() => {
    void syncRevisionNonce;
    return storageService.getRevisionSchedules();
  }, [syncRevisionNonce]);

  const revisionsDueTodayCount = useMemo(() => {
    void syncRevisionNonce;
    return storageService.getRevisionsDueTodayCount(todayDate);
  }, [todayDate, syncRevisionNonce]);

  const examPace = useMemo(() => {
    void syncRevisionNonce;
    const mockTests = storageService.getMockTests();
    return calculateExamCountdownAndPace(currentPlan, todayDate, mockTests);
  }, [currentPlan, todayDate, syncRevisionNonce]);

  const revisionToastTimerRef = useRef<ReturnType<typeof setTimeout> | null>(null);

  useEffect(() => {
    return () => {
      if (revisionToastTimerRef.current) {
        clearTimeout(revisionToastTimerRef.current);
      }
    };
  }, []);

  const refreshPlans = () => {
    const updated = storageService.getSyllabusPlans();
    setPlans(updated);
    setSyncRevisionNonce((n) => n + 1);
    onDataChanged?.();
  };

  const showRevisionFeedback = (msg: string) => {
    setRevisionToast(msg);
    if (revisionToastTimerRef.current) {
      clearTimeout(revisionToastTimerRef.current);
    }
    revisionToastTimerRef.current = setTimeout(() => {
      setRevisionToast((prev) => (prev === msg ? null : prev));
      revisionToastTimerRef.current = null;
    }, 4500);
  };

  const handleSaveInlineExamDate = (e: React.FormEvent) => {
    e.preventDefault();
    if (!currentPlan) return;
    storageService.saveSyllabusPlan({
      ...currentPlan,
      examDate: inlineExamDate || undefined,
    });
    setIsEditingExamDate(false);
    refreshPlans();
  };

  // Subject accordion toggle
  const toggleSubject = (subId: string) => {
    setExpandedSubjects((prev) => ({ ...prev, [subId]: !prev[subId] }));
  };

  // Chapter accordion toggle
  const toggleChapter = (chapId: string) => {
    setExpandedChapters((prev) => ({ ...prev, [chapId]: !prev[chapId] }));
  };

  // Notes drawer toggle
  const toggleNotes = (topicId: string) => {
    setExpandedNotes((prev) => ({ ...prev, [topicId]: !prev[topicId] }));
  };

  // Plan actions
  const handleSavePlan = (planData: any) => {
    const saved = storageService.saveSyllabusPlan(planData);
    refreshPlans();
    handleSelectActivePlan(saved.id);
  };

  // Subject actions
  const handleSaveSubject = (data: any) => {
    if (!currentPlan) return;
    if (data.id) {
      storageService.updateSubject(currentPlan.id, data.id, data);
    } else {
      const created = storageService.addSubjectToPlan(currentPlan.id, data);
      if (created) {
        setExpandedSubjects((prev) => ({ ...prev, [created.id]: true }));
      }
    }
    refreshPlans();
  };

  const handleDeleteSubject = (subId: string, subName: string) => {
    if (!currentPlan) return;
    setPendingConfirm({
      title: `Delete subject "${subName}"?`,
      description: `All chapters and topics inside "${subName}" will be permanently removed from this plan.`,
      confirmLabel: 'Delete Subject',
      onConfirm: () => {
        storageService.deleteSubject(currentPlan.id, subId);
        refreshPlans();
      },
    });
  };

  const handleMoveSubject = (subId: string, direction: 'up' | 'down') => {
    if (!currentPlan) return;
    const subjects = currentPlan.subjects || [];
    const index = subjects.findIndex((s) => s.id === subId);
    if (index === -1) return;

    const newIndex = direction === 'up' ? index - 1 : index + 1;
    if (newIndex < 0 || newIndex >= subjects.length) return;

    const copy = [...subjects];
    const [moved] = copy.splice(index, 1);
    copy.splice(newIndex, 0, moved);

    storageService.reorderSubjects(
      currentPlan.id,
      copy.map((s) => s.id)
    );
    refreshPlans();
  };

  // Chapter actions
  const handleSaveChapter = (data: any) => {
    if (!currentPlan || !editingChapter) return;
    if (data.id) {
      storageService.updateChapter(currentPlan.id, editingChapter.subjectId, data.id, data);
    } else {
      const created = storageService.addChapterToSubject(currentPlan.id, editingChapter.subjectId, data);
      if (created) {
        setExpandedChapters((prev) => ({ ...prev, [created.id]: true }));
      }
    }
    refreshPlans();
  };

  const handleDeleteChapter = (subId: string, chapId: string, chapName: string) => {
    if (!currentPlan) return;
    setPendingConfirm({
      title: `Delete chapter "${chapName}"?`,
      description: `All topics inside "${chapName}" will be removed from your syllabus plan.`,
      confirmLabel: 'Delete Chapter',
      onConfirm: () => {
        storageService.deleteChapter(currentPlan.id, subId, chapId);
        refreshPlans();
      },
    });
  };

  const handleMoveChapter = (subId: string, chapId: string, direction: 'up' | 'down') => {
    if (!currentPlan) return;
    const subject = (currentPlan.subjects || []).find((s) => s.id === subId);
    if (!subject) return;

    const { changed, chapterIds } = swapAdjacentChapters(subject.chapters || [], chapId, direction);
    if (!changed) return;

    const persisted = storageService.reorderChapters(currentPlan.id, subId, chapterIds);
    if (persisted) {
      refreshPlans();
    }
  };

  const handleDropChapter = (subId: string, targetChapterId: string) => {
    if (!currentPlan || !draggingChapter) {
      setDraggingChapter(null);
      setDragOverChapterId(null);
      return;
    }

    if (draggingChapter.subjectId !== subId || draggingChapter.chapterId === targetChapterId) {
      setDraggingChapter(null);
      setDragOverChapterId(null);
      return;
    }

    const subject = (currentPlan.subjects || []).find((s) => s.id === subId);
    if (subject) {
      const chapters = subject.chapters || [];
      const targetIndex = chapters.findIndex((c) => c.id === targetChapterId);
      if (targetIndex !== -1) {
        const { changed, chapterIds } = moveChapterToIndex(chapters, draggingChapter.chapterId, targetIndex);
        if (changed) {
          const persisted = storageService.reorderChapters(currentPlan.id, subId, chapterIds);
          if (persisted) {
            refreshPlans();
          }
        }
      }
    }

    setDraggingChapter(null);
    setDragOverChapterId(null);
  };

  // Topic actions
  const handleSaveTopic = async (data: any): Promise<{ success: boolean; error?: string | null }> => {
    if (!currentPlan || !editingTopic) {
      return { success: false, error: 'No active syllabus chapter selected.' };
    }
    const result = data.id
      ? await storageService.updateTopicAsync(
          currentPlan.id,
          editingTopic.subjectId,
          editingTopic.chapterId,
          data.id,
          data
        )
      : await storageService.addTopicToChapterAsync(
          currentPlan.id,
          editingTopic.subjectId,
          editingTopic.chapterId,
          data
        );

    if (!result.success) {
      return {
        success: false,
        error: result.error || 'Failed to save topic. Your input has been preserved so you can retry.',
      };
    }

    refreshPlans();
    return { success: true };
  };

  const handleDeleteTopic = (subId: string, chapId: string, topId: string, topName: string) => {
    if (!currentPlan) return;
    setPendingConfirm({
      title: `Delete topic "${topName}"?`,
      description: `Remove "${topName}" from this chapter.`,
      confirmLabel: 'Delete Topic',
      onConfirm: () => {
        storageService.deleteTopic(currentPlan.id, subId, chapId, topId);
        refreshPlans();
      },
    });
  };

  const handleUpdateTopicStatus = (subId: string, chapId: string, topId: string, newStatus: TopicStatus) => {
    if (!currentPlan) return;
    const prevTopic = currentPlan.subjects
      ?.find((s) => s.id === subId)
      ?.chapters?.find((c) => c.id === chapId)
      ?.topics?.find((t) => t.id === topId);
    const prevGlobalStreak = storageService.calculateStats(todayDate).currentStreak;
    const updated = storageService.updateTopic(currentPlan.id, subId, chapId, topId, { status: newStatus });
    refreshPlans();
    if (newStatus === 'completed' && prevTopic?.status !== 'completed' && updated) {
      const newGlobalStreak = storageService.calculateStats(todayDate).currentStreak;
      const unlockedMilestone = storageService.evaluateAndPersistGlobalStreakMilestone(
        prevGlobalStreak,
        newGlobalStreak
      );
      if (unlockedMilestone && typeof window !== 'undefined') {
        window.dispatchEvent(new CustomEvent('habits:global_milestone_unlocked', { detail: unlockedMilestone }));
      }
      showRevisionFeedback(
        `Completed "${updated.name}" — Spaced Revision schedule queued (Next: ${updated.nextRevisionDate || 'Day +1'}).`
      );
    }
  };

  const handleQueueSpacedRevision = (subjectName: string, topic: SyllabusTopic) => {
    if (!currentPlan) return;
    const schedule = storageService.ensureRevisionScheduleForSyllabusTopic(currentPlan.id, subjectName, topic);
    refreshPlans();
    showRevisionFeedback(
      `"${topic.name}" added to Spaced Revisions (Next review: ${schedule.nextRevisionDate || 'Scheduled'}).`
    );
  };

  const handleToggleRevision = (topId: string, revNum: 1 | 2 | 3) => {
    if (!currentPlan) return;
    storageService.toggleTopicRevision(currentPlan.id, topId, revNum);
    refreshPlans();
  };

  const handleSelectTemplate = async (
    templateId: string,
    customTitle?: string,
    options?: { clientRequestId: string }
  ): Promise<{ success: boolean; error?: string | null }> => {
    const result = await storageService.cloneTemplateIntoPlanAsync(templateId, customTitle, options);
    if (!result.success || !result.plan) {
      return {
        success: false,
        error: result.error || 'Failed to save syllabus template to your account.',
      };
    }

    refreshPlans();
    handleSelectActivePlan(result.plan.id);
    setMutationError(null);
    showRevisionFeedback(`Created "${result.plan.title}" and saved to your account.`);
    return { success: true };
  };

  const handleRetryPendingSync = async () => {
    if (isRetryingPendingSync) return;
    setIsRetryingPendingSync(true);
    try {
      const tasksFlushed = await storageService.flushPendingTaskMutations();
      if (!tasksFlushed) {
        setMutationError({
          error: 'Could not sync pending revision tasks yet. Your changes remain saved locally for retry.',
          statusCode: null,
          retryable: true,
          rolledBack: false,
          operation: 'retry_pending_sync',
          timestamp: new Date().toISOString(),
        });
        return;
      }
      const flushed = await storageService.flushPendingSyllabusMutations();
      if (flushed) {
        const res = await storageService.syncSyllabusFromServer({ force: true });
        if (res.success) {
          setMutationError(null);
          refreshPlans();
          showRevisionFeedback('Syllabus and revisions synced with your account.');
        }
      }
    } finally {
      setPendingSyllabusOpsCount(storageService.getPendingSyllabusMutations().length);
      setIsRetryingPendingSync(false);
    }
  };

  const handleImportPlan = (data: Partial<SyllabusPlan>) => {
    const newPlan = storageService.importSyllabusPlan(data);
    refreshPlans();
    if (newPlan) {
      handleSelectActivePlan(newPlan.id);
    }
  };

  // Filtered subjects
  const filteredSubjects = useMemo(() => {
    if (!currentPlan) return [];
    if (!searchQuery.trim() && statusFilter === 'all' && difficultyFilter === 'all') {
      return currentPlan.subjects || [];
    }

    const query = searchQuery.toLowerCase().trim();

    return (currentPlan.subjects || []).map((sub) => {
      const matchingChapters = (sub.chapters || []).map((chap) => {
        const matchingTopics = (chap.topics || []).filter((top) => {
          const matchesQuery =
            !query ||
            top.name.toLowerCase().includes(query) ||
            (top.notes || '').toLowerCase().includes(query) ||
            chap.name.toLowerCase().includes(query) ||
            sub.name.toLowerCase().includes(query);

          const matchesStatus = statusFilter === 'all' || top.status === statusFilter;
          const matchesDifficulty = difficultyFilter === 'all' || top.difficulty === difficultyFilter;

          return matchesQuery && matchesStatus && matchesDifficulty;
        });

        return { ...chap, topics: matchingTopics };
      }).filter((chap) => chap.topics.length > 0 || !query);

      return { ...sub, chapters: matchingChapters };
    }).filter((sub) => sub.chapters.length > 0 || !query);
  }, [currentPlan, searchQuery, statusFilter, difficultyFilter]);

  const isFilterActive = Boolean(
    searchQuery.trim() || statusFilter !== 'all' || difficultyFilter !== 'all'
  );

  return (
    <div className="space-y-6 animate-in fade-in duration-200">
      {/* ========================================================
          1. HEADER & PLAN SELECTOR CONTROLS
         ======================================================== */}
      <div className="bg-white dark:bg-stone-900 border border-stone-200/90 dark:border-stone-800/90 rounded-2xl p-4 sm:p-6 shadow-xs">
        <div className="flex flex-col md:flex-row md:items-center justify-between gap-4">
          <div className="flex items-start sm:items-center space-x-3.5 min-w-0">
            <div className="w-11 h-11 rounded-xl bg-emerald-600 dark:bg-emerald-500/15 dark:border dark:border-emerald-500/30 text-white dark:text-emerald-400 flex items-center justify-center shrink-0">
              <BookOpen className="w-5 h-5" />
            </div>
            <div className="min-w-0">
              <div className="flex flex-wrap items-center gap-1.5 text-xs font-medium text-stone-500 dark:text-stone-400">
                <span className="font-semibold text-emerald-700 dark:text-emerald-400">
                  Syllabus Master
                </span>
                {currentPlan?.targetExam && (
                  <>
                    <span aria-hidden="true" className="text-stone-300 dark:text-stone-600">·</span>
                    <span className="font-mono text-[11px]">{currentPlan.targetExam}</span>
                  </>
                )}
              </div>
              <h1 className="text-xl sm:text-2xl font-bold tracking-tight text-stone-900 dark:text-stone-100 mt-0.5 truncate">
                {currentPlan ? currentPlan.title : 'Syllabus Manager'}
              </h1>
              <p className="text-xs sm:text-[13px] text-stone-500 dark:text-stone-400 mt-0.5 line-clamp-1">
                {currentPlan?.description || 'Your personalized curriculum & revision tracking dashboard'}
              </p>
            </div>
          </div>

          {/* Action CTAs */}
          <div className="flex flex-wrap items-center gap-2 w-full lg:w-auto">
            {/* Plan Switcher */}
            {plans.length > 0 && (
              <div className="relative w-full sm:w-auto">
                <select
                  aria-label="Select syllabus plan"
                  value={currentPlan?.id || activePlanId}
                  onChange={(e) => handleSelectActivePlan(e.target.value)}
                  className="w-full sm:w-auto max-w-full min-h-[38px] px-3 py-1.5 rounded-xl border border-stone-200 dark:border-stone-700/80 bg-stone-50 dark:bg-stone-850 text-xs font-semibold text-stone-800 dark:text-stone-200 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-emerald-500 cursor-pointer"
                >
                  {plans.map((p) => (
                    <option key={p.id} value={p.id}>
                      {p.title} {p.isDefault ? '★' : ''}
                    </option>
                  ))}
                </select>
              </div>
            )}

            {/* Template Selector Button */}
            <button
              type="button"
              onClick={() => setIsTemplateModalOpen(true)}
              className="flex items-center space-x-1.5 px-3 py-2 min-h-[38px] rounded-xl text-xs font-semibold bg-stone-50 hover:bg-stone-100 dark:bg-stone-800/80 dark:hover:bg-stone-800 text-stone-700 dark:text-stone-200 border border-stone-200 dark:border-stone-700/80 transition-colors cursor-pointer whitespace-nowrap focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-emerald-500"
              title="Choose from curated syllabus templates"
            >
              <Sparkles className="w-3.5 h-3.5 text-purple-600 dark:text-purple-400" />
              <span>Templates</span>
            </button>

            {/* Import Button */}
            <button
              type="button"
              onClick={() => setIsImportModalOpen(true)}
              className="flex items-center space-x-1.5 px-3 py-2 min-h-[38px] rounded-xl text-xs font-semibold bg-stone-50 hover:bg-stone-100 dark:bg-stone-800/80 dark:hover:bg-stone-800 text-stone-700 dark:text-stone-200 border border-stone-200 dark:border-stone-700/80 transition-colors cursor-pointer whitespace-nowrap focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-emerald-500"
              title="Import syllabus from JSON or text outline"
            >
              <Upload className="w-3.5 h-3.5 text-stone-500 dark:text-stone-400" />
              <span>Import</span>
            </button>

            {/* Analytics CTA */}
            {currentPlan && (
              <button
                type="button"
                onClick={() => setIsAnalyticsOpen(true)}
                className="flex items-center space-x-1.5 px-3 py-2 min-h-[38px] rounded-xl text-xs font-semibold bg-stone-50 hover:bg-stone-100 dark:bg-stone-800/80 dark:hover:bg-stone-800 text-stone-700 dark:text-stone-200 border border-stone-200 dark:border-stone-700/80 transition-colors cursor-pointer whitespace-nowrap focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-emerald-500"
              >
                <BarChart3 className="w-3.5 h-3.5 text-emerald-600 dark:text-emerald-400" />
                <span>Analytics</span>
              </button>
            )}

            {/* Add Subject CTA */}
            {currentPlan && (
              <button
                type="button"
                onClick={() => {
                  setEditingSubject(null);
                  setIsSubjectModalOpen(true);
                }}
                className="flex items-center space-x-1.5 px-3.5 py-2 min-h-[38px] rounded-xl text-xs font-semibold bg-emerald-600 hover:bg-emerald-500 text-white shadow-xs active:scale-[0.98] transition-all cursor-pointer whitespace-nowrap focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-emerald-500 focus-visible:ring-offset-1 dark:focus-visible:ring-offset-stone-900"
              >
                <Plus className="w-4 h-4" />
                <span>Add Subject</span>
              </button>
            )}

            {/* Edit / New Plan controls */}
            {currentPlan && (
              <button
                type="button"
                onClick={() => {
                  setEditingPlan(currentPlan);
                  setIsPlanModalOpen(true);
                }}
                title="Edit Plan Settings"
                aria-label="Edit Plan Settings"
                className="min-w-[38px] min-h-[38px] p-2 flex items-center justify-center rounded-xl bg-stone-50 hover:bg-stone-100 dark:bg-stone-800/80 dark:hover:bg-stone-800 border border-stone-200 dark:border-stone-700/80 text-stone-500 hover:text-stone-800 dark:hover:text-stone-200 transition-colors cursor-pointer focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-emerald-500"
              >
                <Edit2 className="w-4 h-4" />
              </button>
            )}

            <button
              type="button"
              onClick={() => {
                setEditingPlan(null);
                setIsPlanModalOpen(true);
              }}
              title="Create New Syllabus Plan"
              className="flex items-center space-x-1 px-3 py-2 min-h-[38px] rounded-xl bg-stone-50 hover:bg-stone-100 dark:bg-stone-800/80 dark:hover:bg-stone-800 border border-stone-200 dark:border-stone-700/80 text-emerald-700 dark:text-emerald-400 font-semibold text-xs transition-colors cursor-pointer whitespace-nowrap focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-emerald-500"
            >
              <Plus className="w-4 h-4" />
              <span>New Plan</span>
            </button>
          </div>
        </div>
      </div>

      {/* ========================================================
          2. OVERVIEW CARDS (PHASE 1)
         ======================================================== */}
      <div className="grid grid-cols-2 sm:grid-cols-3 lg:grid-cols-6 gap-3">
        <div className="p-4 rounded-2xl bg-white dark:bg-stone-900 border border-stone-200/85 dark:border-stone-800/90 shadow-2xs">
          <span className="text-xs font-medium text-stone-500 dark:text-stone-400">Total Subjects</span>
          <div className="text-2xl font-bold font-mono tabular-nums text-stone-900 dark:text-stone-100 mt-1">
            {stats.totalSubjects}
          </div>
          <span className="text-[11px] text-stone-500 dark:text-stone-400">Modules</span>
        </div>

        <div className="p-4 rounded-2xl bg-white dark:bg-stone-900 border border-stone-200/85 dark:border-stone-800/90 shadow-2xs">
          <span className="text-xs font-medium text-stone-500 dark:text-stone-400">Total Chapters</span>
          <div className="text-2xl font-bold font-mono tabular-nums text-stone-900 dark:text-stone-100 mt-1">
            {stats.totalChapters}
          </div>
          <span className="text-[11px] text-stone-500 dark:text-stone-400">Curriculum units</span>
        </div>

        <div className="p-4 rounded-2xl bg-white dark:bg-stone-900 border border-stone-200/85 dark:border-stone-800/90 shadow-2xs">
          <span className="text-xs font-medium text-stone-500 dark:text-stone-400">Total Topics</span>
          <div className="text-2xl font-bold font-mono tabular-nums text-stone-900 dark:text-stone-100 mt-1">
            {stats.totalTopics}
          </div>
          <span className="text-[11px] text-stone-500 dark:text-stone-400">Granular goals</span>
        </div>

        <div className="p-4 rounded-2xl bg-white dark:bg-stone-900 border border-stone-200/85 dark:border-stone-800/90 shadow-2xs">
          <span className="text-xs font-medium text-stone-500 dark:text-stone-400">Completed Topics</span>
          <div className="text-2xl font-bold font-mono tabular-nums text-emerald-600 dark:text-emerald-400 mt-1">
            {stats.completedTopics}
          </div>
          <span className="text-[11px] text-emerald-700 dark:text-emerald-400 font-medium tabular-nums">
            {stats.completionPercentage}% mastered
          </span>
        </div>

        <div className="p-4 rounded-2xl bg-white dark:bg-stone-900 border border-stone-200/85 dark:border-stone-800/90 shadow-2xs">
          <span className="text-xs font-medium text-stone-500 dark:text-stone-400">Pending Topics</span>
          <div className="text-2xl font-bold font-mono tabular-nums text-amber-600 dark:text-amber-400 mt-1">
            {stats.pendingTopics}
          </div>
          <span className="text-[11px] text-amber-700 dark:text-amber-400 font-medium tabular-nums">
            {stats.inProgressTopics} in progress
          </span>
        </div>

        <div className="p-4 rounded-2xl bg-white dark:bg-stone-900 border border-stone-200/85 dark:border-stone-800/90 shadow-2xs">
          <span className="text-xs font-medium text-stone-500 dark:text-stone-400">Overall Mastery</span>
          <div className="text-2xl font-bold font-mono tabular-nums text-emerald-600 dark:text-emerald-400 mt-1">
            {stats.completionPercentage}%
          </div>
          <div className="w-full bg-stone-200/80 dark:bg-stone-800 h-1.5 rounded-full mt-2 overflow-hidden">
            <div
              className="bg-emerald-500 h-full rounded-full transition-all duration-300"
              style={{ width: `${stats.completionPercentage}%` }}
            />
          </div>
        </div>
      </div>

      {/* ========================================================
          2B. EXAM COUNTDOWN, DAILY PACE & CONNECTED READINESS STRIP
         ======================================================== */}
      {currentPlan && (
        <div className="p-4 sm:p-5 rounded-3xl bg-white dark:bg-stone-900 border border-stone-200/90 dark:border-stone-800 shadow-xs space-y-3">
          {revisionToast && (
            <div
              role="status"
              className="flex items-center justify-between gap-2 px-3.5 py-2 rounded-xl bg-emerald-50 dark:bg-emerald-950/40 border border-emerald-200 dark:border-emerald-800 text-xs font-semibold text-emerald-800 dark:text-emerald-200"
            >
              <div className="flex items-center gap-2 min-w-0">
                <CheckCircle2 className="w-4 h-4 text-emerald-600 dark:text-emerald-400 shrink-0" />
                <span className="truncate">{revisionToast}</span>
              </div>
              {onOpenRevisionModal && (
                <button
                  type="button"
                  onClick={onOpenRevisionModal}
                  className="text-emerald-700 dark:text-emerald-300 font-bold hover:underline whitespace-nowrap shrink-0 cursor-pointer"
                >
                  View Queue
                </button>
              )}
            </div>
          )}

          <div className="grid grid-cols-1 lg:grid-cols-3 gap-4 items-center divide-y lg:divide-y-0 divide-stone-100 dark:divide-stone-800">
            {/* Exam Countdown */}
            <div className="flex items-start justify-between gap-3 lg:border-r lg:border-stone-100 lg:dark:border-stone-800 lg:pr-4">
              <div className="min-w-0">
                <div className="flex items-center gap-1.5 text-xs font-semibold text-stone-500 dark:text-stone-400">
                  <Calendar className="w-3.5 h-3.5 text-emerald-600 dark:text-emerald-400 shrink-0" />
                  <span>Exam Countdown</span>
                </div>

                {isEditingExamDate ? (
                  <form onSubmit={handleSaveInlineExamDate} className="flex flex-wrap items-center gap-1.5 mt-1.5">
                    <input
                      type="date"
                      value={inlineExamDate}
                      onChange={(e) => setInlineExamDate(e.target.value)}
                      className="px-2.5 py-1.5 rounded-lg border border-stone-300 dark:border-stone-700 bg-stone-50 dark:bg-stone-850 text-xs font-mono text-stone-900 dark:text-stone-100"
                    />
                    <button
                      type="submit"
                      className="px-2.5 py-1.5 rounded-lg bg-emerald-600 hover:bg-emerald-700 text-white text-xs font-bold cursor-pointer"
                    >
                      Save
                    </button>
                    <button
                      type="button"
                      onClick={() => setIsEditingExamDate(false)}
                      className="px-2 py-1 rounded-lg text-xs text-stone-500 hover:text-stone-800 dark:hover:text-stone-200 cursor-pointer"
                    >
                      Cancel
                    </button>
                  </form>
                ) : examPace.hasExamDate ? (
                  <div className="mt-1">
                    <div className="flex items-baseline gap-2">
                      <span className="text-2xl font-black font-mono tabular-nums text-stone-900 dark:text-stone-100">
                        {examPace.isExamToday
                          ? 'Today'
                          : examPace.isExamPast
                          ? `${Math.abs(examPace.daysRemaining || 0)}d ago`
                          : `${examPace.daysRemaining}d left`}
                      </span>
                      <span className="text-xs font-mono tabular-nums text-stone-500 dark:text-stone-400">
                        {examPace.examDate}
                      </span>
                    </div>
                    <button
                      type="button"
                      onClick={() => {
                        setInlineExamDate(currentPlan.examDate || '');
                        setIsEditingExamDate(true);
                      }}
                      className="text-[11px] font-semibold text-emerald-600 dark:text-emerald-400 hover:underline mt-0.5 cursor-pointer"
                    >
                      Change exam date
                    </button>
                  </div>
                ) : (
                  <div className="mt-1">
                    <p className="text-xs text-stone-600 dark:text-stone-300">
                      Set your target exam date to track daily pace
                    </p>
                    <button
                      type="button"
                      onClick={() => {
                        setInlineExamDate('');
                        setIsEditingExamDate(true);
                      }}
                      className="mt-1.5 inline-flex items-center gap-1 px-2.5 py-1 rounded-lg bg-emerald-600 hover:bg-emerald-700 text-white text-xs font-bold cursor-pointer"
                    >
                      <Calendar className="w-3 h-3" />
                      <span>Set Exam Date</span>
                    </button>
                  </div>
                )}
              </div>
            </div>

            {/* Required Pace & Readiness */}
            <div className="pt-3.5 lg:pt-0 lg:border-r lg:border-stone-100 lg:dark:border-stone-800 lg:pr-4 space-y-1">
              <div className="flex items-center justify-between gap-2">
                <span className="text-xs font-semibold text-stone-500 dark:text-stone-400">
                  Pace &amp; Readiness
                </span>
                <span
                  className={`inline-flex items-center gap-1 text-xs font-bold ${
                    examPace.readinessStatus === 'completed' || examPace.readinessStatus === 'on_track'
                      ? 'text-emerald-600 dark:text-emerald-400'
                      : examPace.readinessStatus === 'needs_push'
                      ? 'text-amber-600 dark:text-amber-400'
                      : examPace.readinessStatus === 'behind_pace'
                      ? 'text-rose-600 dark:text-rose-400'
                      : 'text-stone-500 dark:text-stone-400'
                  }`}
                >
                  {examPace.readinessStatus === 'completed' || examPace.readinessStatus === 'on_track' ? (
                    <CheckCircle2 className="w-3.5 h-3.5 shrink-0" />
                  ) : examPace.readinessStatus === 'behind_pace' || examPace.readinessStatus === 'needs_push' ? (
                    <AlertCircle className="w-3.5 h-3.5 shrink-0" />
                  ) : (
                    <Clock className="w-3.5 h-3.5 shrink-0" />
                  )}
                  <span>{examPace.readinessLabel}</span>
                </span>
              </div>

              {examPace.hasExamDate && examPace.pendingTopics > 0 && !examPace.isExamPast ? (
                <div className="flex items-baseline gap-2 font-mono tabular-nums text-xs text-stone-700 dark:text-stone-200">
                  <span className="text-base font-black text-stone-900 dark:text-stone-100">
                    {examPace.requiredTopicsPerDay} topics/day
                  </span>
                  <span className="text-stone-500 dark:text-stone-400">
                    required · recent {examPace.recentTopicsPerDay}/day
                  </span>
                </div>
              ) : null}

              <p className="text-[11px] text-stone-500 dark:text-stone-400 leading-snug">
                {examPace.readinessSummary}
              </p>
            </div>

            {/* Connected Mock Tests & Spaced Revision Loop */}
            <div className="pt-3.5 lg:pt-0 flex items-center justify-between gap-3">
              <div className="space-y-1.5 min-w-0">
                <div className="flex items-center gap-2 text-xs">
                  <Award className="w-3.5 h-3.5 text-indigo-600 dark:text-indigo-400 shrink-0" />
                  <span className="text-stone-500 dark:text-stone-400">Mock Avg:</span>
                  <span className="font-mono font-bold tabular-nums text-stone-900 dark:text-stone-100">
                    {examPace.avgMockScorePercent !== null
                      ? `${examPace.avgMockScorePercent}% (${examPace.mockTestCount})`
                      : 'No mocks yet'}
                  </span>
                </div>
                <div className="flex items-center gap-2 text-xs">
                  <RotateCcw className="w-3.5 h-3.5 text-purple-600 dark:text-purple-400 shrink-0" />
                  <span className="text-stone-500 dark:text-stone-400">Revisions Due:</span>
                  <span className="font-mono font-bold tabular-nums text-stone-900 dark:text-stone-100">
                    {revisionsDueTodayCount} today
                  </span>
                </div>
              </div>

              <div className="flex flex-col gap-1.5 shrink-0">
                {onOpenMockTestModal && (
                  <button
                    type="button"
                    onClick={onOpenMockTestModal}
                    className="px-2.5 py-1 rounded-lg bg-indigo-50 dark:bg-indigo-950/40 hover:bg-indigo-100 dark:hover:bg-indigo-900/50 text-indigo-700 dark:text-indigo-300 text-[11px] font-bold transition-colors whitespace-nowrap cursor-pointer"
                  >
                    Mock Tracker
                  </button>
                )}
                {onOpenRevisionModal && (
                  <button
                    type="button"
                    onClick={onOpenRevisionModal}
                    className="px-2.5 py-1 rounded-lg bg-purple-50 dark:bg-purple-950/40 hover:bg-purple-100 dark:hover:bg-purple-900/50 text-purple-700 dark:text-purple-300 text-[11px] font-bold transition-colors whitespace-nowrap cursor-pointer"
                  >
                    Spaced Revisions
                  </button>
                )}
              </div>
            </div>
          </div>
        </div>
      )}

      {/* ========================================================
          3. PROGRESS OVERVIEW & REVISION TRACKER
         ======================================================== */}
      <div className="grid grid-cols-1 lg:grid-cols-3 gap-4">
        {/* Overall Completion Progress */}
        <div className="lg:col-span-2 p-5 rounded-2xl bg-white dark:bg-stone-900 border border-stone-200/90 dark:border-stone-800/90 shadow-xs">
          <div className="flex flex-wrap items-baseline justify-between gap-2 mb-3">
            <div>
              <h3 className="text-sm font-bold text-stone-900 dark:text-stone-100">
                Overall Syllabus Progress
              </h3>
              <p className="text-xs text-stone-500 dark:text-stone-400 mt-0.5 font-mono tabular-nums">
                {stats.completedTopics} of {stats.totalTopics} topics completed
              </p>
            </div>
            <span className="font-mono text-xl font-bold text-emerald-600 dark:text-emerald-400 tabular-nums">
              {stats.completionPercentage}%
            </span>
          </div>

          {/* Master Progress Bar */}
          <div
            role="progressbar"
            aria-valuenow={stats.completionPercentage}
            aria-valuemin={0}
            aria-valuemax={100}
            aria-label="Overall syllabus completion"
            className="w-full h-2.5 rounded-full bg-stone-100 dark:bg-stone-800 overflow-hidden"
          >
            <div
              className="h-full rounded-full bg-gradient-to-r from-emerald-500 to-teal-400 transition-all duration-500"
              style={{ width: `${stats.completionPercentage}%` }}
            />
          </div>

          {/* Subject Progress Breakdown */}
          <div className="grid grid-cols-1 sm:grid-cols-2 md:grid-cols-4 gap-3 mt-4 pt-4 border-t border-stone-100 dark:border-stone-800/80">
            {stats.subjectStats.map((s) => (
              <div
                key={s.subjectId}
                className="p-3 rounded-xl bg-stone-50/70 dark:bg-stone-850/60 border border-stone-200/70 dark:border-stone-800/80"
              >
                <div className="flex items-center justify-between gap-2 text-xs font-semibold text-stone-800 dark:text-stone-200 mb-1.5">
                  <span className="truncate">{s.icon} {s.subjectName}</span>
                  <span className="font-mono font-bold tabular-nums text-stone-700 dark:text-stone-200 shrink-0">
                    {s.percentage}%
                  </span>
                </div>
                <div className="w-full h-1.5 rounded-full bg-stone-200/80 dark:bg-stone-800 overflow-hidden">
                  <div
                    className="h-full rounded-full transition-all duration-300"
                    style={{ width: `${s.percentage}%`, backgroundColor: s.color || '#10b981' }}
                  />
                </div>
                <div className="mt-1.5 text-[11px] font-mono tabular-nums text-stone-500 dark:text-stone-400">
                  {s.completedTopics}/{s.totalTopics} topics
                </div>
              </div>
            ))}
          </div>
        </div>

        {/* Revision Tracker */}
        <div className="p-5 rounded-2xl bg-white dark:bg-stone-900 border border-stone-200/90 dark:border-stone-800/90 shadow-xs flex flex-col justify-between">
          <div>
            <div className="flex items-center justify-between gap-2 mb-3">
              <h3 className="text-sm font-bold text-stone-900 dark:text-stone-100 flex items-center space-x-2">
                <RotateCcw className="w-4 h-4 text-purple-600 dark:text-purple-400 shrink-0" />
                <span>Revision Tracker</span>
              </h3>
              <span className="font-mono text-xs font-semibold text-purple-700 dark:text-purple-300 tabular-nums">
                {stats.totalRevisionsCompleted} synced
              </span>
            </div>

            <div className="grid grid-cols-3 gap-2.5 text-center">
              <div className="p-3 rounded-xl bg-stone-50/80 dark:bg-stone-850/70 border border-stone-200/70 dark:border-stone-800">
                <span className="text-[11px] font-semibold text-purple-700 dark:text-purple-300">R1</span>
                <div className="text-lg font-bold font-mono tabular-nums text-stone-900 dark:text-stone-100 mt-0.5">
                  {stats.r1CompletedCount}
                </div>
                <span className="text-[10px] text-stone-500 dark:text-stone-400">1st Rev</span>
              </div>
              <div className="p-3 rounded-xl bg-stone-50/80 dark:bg-stone-850/70 border border-stone-200/70 dark:border-stone-800">
                <span className="text-[11px] font-semibold text-purple-700 dark:text-purple-300">R2</span>
                <div className="text-lg font-bold font-mono tabular-nums text-stone-900 dark:text-stone-100 mt-0.5">
                  {stats.r2CompletedCount}
                </div>
                <span className="text-[10px] text-stone-500 dark:text-stone-400">2nd Rev</span>
              </div>
              <div className="p-3 rounded-xl bg-stone-50/80 dark:bg-stone-850/70 border border-stone-200/70 dark:border-stone-800">
                <span className="text-[11px] font-semibold text-purple-700 dark:text-purple-300">R3</span>
                <div className="text-lg font-bold font-mono tabular-nums text-stone-900 dark:text-stone-100 mt-0.5">
                  {stats.r3CompletedCount}
                </div>
                <span className="text-[10px] text-stone-500 dark:text-stone-400">Mastery</span>
              </div>
            </div>
          </div>

          <div className="pt-3.5 mt-4 border-t border-stone-100 dark:border-stone-800/80 text-xs text-stone-500 dark:text-stone-400 flex items-center justify-between">
            <span>Focus Study Logged</span>
            <span className="font-mono font-bold tabular-nums text-sky-700 dark:text-sky-400">
              {Math.floor(stats.totalStudyMinutes / 60)}h {stats.totalStudyMinutes % 60}m
            </span>
          </div>
        </div>
      </div>

      {/* Non-blocking mutation error / pending offline sync banner */}
      {(mutationError || pendingSyllabusOpsCount > 0) && (
        <div
          role="alert"
          className={`flex flex-wrap items-center justify-between gap-3 px-4 py-3 rounded-2xl border text-xs font-medium ${
            mutationError && !mutationError.retryable
              ? 'bg-rose-50 dark:bg-rose-950/40 border-rose-200 dark:border-rose-800 text-rose-900 dark:text-rose-200'
              : 'bg-amber-50 dark:bg-amber-950/40 border-amber-200 dark:border-amber-800 text-amber-900 dark:text-amber-200'
          }`}
        >
          <div className="flex items-center gap-2 min-w-0">
            <AlertCircle
              className={`w-4 h-4 shrink-0 ${
                mutationError && !mutationError.retryable
                  ? 'text-rose-600 dark:text-rose-400'
                  : 'text-amber-600 dark:text-amber-400'
              }`}
            />
            <span>
              {mutationError?.error ||
                `${pendingSyllabusOpsCount} syllabus update${pendingSyllabusOpsCount === 1 ? '' : 's'} waiting to sync to the database.`}
            </span>
          </div>
          <div className="flex items-center gap-2 shrink-0">
            {pendingSyllabusOpsCount > 0 && (
              <button
                type="button"
                disabled={isRetryingPendingSync}
                onClick={() => void handleRetryPendingSync()}
                className="inline-flex items-center gap-1.5 px-3 py-1.5 rounded-lg bg-amber-600 hover:bg-amber-500 text-white font-bold text-xs transition-colors cursor-pointer disabled:opacity-60"
              >
                <RefreshCw className={`w-3.5 h-3.5 ${isRetryingPendingSync ? 'animate-spin' : ''}`} />
                <span>{isRetryingPendingSync ? 'Syncing...' : 'Retry Sync'}</span>
              </button>
            )}
            {mutationError && (
              <button
                type="button"
                onClick={() => setMutationError(null)}
                className="px-2.5 py-1 rounded-lg text-xs font-semibold hover:bg-black/5 dark:hover:bg-white/10 cursor-pointer"
              >
                Dismiss
              </button>
            )}
          </div>
        </div>
      )}

      {/* Non-blocking refresh error banner when cached syllabus is visible */}
      {plans.length > 0 && syllabusLoadState.status === 'error' && (
        <div
          role="alert"
          className="flex flex-wrap items-center justify-between gap-3 px-4 py-3 rounded-2xl bg-amber-50 dark:bg-amber-950/40 border border-amber-200 dark:border-amber-800 text-xs font-medium text-amber-900 dark:text-amber-200"
        >
          <div className="flex items-center gap-2 min-w-0">
            <AlertCircle className="w-4 h-4 text-amber-600 dark:text-amber-400 shrink-0" />
            <span>
              {syllabusLoadState.error || 'Could not refresh your syllabus from the server.'} Showing your last saved syllabus.
            </span>
          </div>
          <button
            type="button"
            onClick={() => void storageService.syncSyllabusFromServer({ force: true })}
            className="inline-flex items-center gap-1.5 px-3 py-1.5 rounded-lg bg-amber-600 hover:bg-amber-500 text-white font-bold text-xs transition-colors cursor-pointer shrink-0"
          >
            <RefreshCw className="w-3.5 h-3.5" />
            <span>Retry Sync</span>
          </button>
        </div>
      )}

      {/* ========================================================
          4. LOADING, ERROR, EMPTY STATE OR ACTIVE SUBJECT SECTIONS
         ======================================================== */}
      {plans.length === 0 &&
      (syllabusLoadState.status === 'loading' ||
        (syllabusLoadState.status === 'idle' && storageService.needsSyllabusHydration())) ? (
        <div
          className="p-8 sm:p-12 text-center bg-white dark:bg-stone-900 rounded-3xl border border-stone-200/90 dark:border-stone-800 shadow-sm space-y-4"
          aria-busy="true"
        >
          <div className="mx-auto w-14 h-14 rounded-2xl bg-emerald-500/10 text-emerald-600 dark:text-emerald-400 flex items-center justify-center">
            <Loader2 className="w-7 h-7 animate-spin" />
          </div>
          <div className="max-w-md mx-auto space-y-1.5">
            <h3 className="text-lg font-bold text-stone-900 dark:text-stone-100">
              Loading your syllabus...
            </h3>
            <p className="text-xs sm:text-sm text-stone-500 dark:text-stone-400">
              Syncing your subjects, chapters, topics, and mastery progress from the server.
            </p>
          </div>
        </div>
      ) : plans.length === 0 && syllabusLoadState.status === 'error' ? (
        <div
          role="alert"
          className="p-8 sm:p-12 text-center bg-white dark:bg-stone-900 rounded-3xl border border-amber-200 dark:border-amber-800/80 shadow-sm space-y-4"
        >
          <div className="mx-auto w-14 h-14 rounded-2xl bg-amber-500/10 text-amber-600 dark:text-amber-400 flex items-center justify-center">
            <AlertCircle className="w-7 h-7" />
          </div>
          <div className="max-w-md mx-auto space-y-1.5">
            <h3 className="text-lg font-bold text-stone-900 dark:text-stone-100">
              Unable to load your syllabus right now
            </h3>
            <p className="text-xs sm:text-sm text-stone-500 dark:text-stone-400">
              {syllabusLoadState.error || 'The database is temporarily unavailable. Your saved curriculum was not modified.'}
            </p>
          </div>
          <div className="pt-1">
            <button
              type="button"
              onClick={() => void storageService.syncSyllabusFromServer({ force: true })}
              className="inline-flex items-center gap-2 px-4 py-2.5 rounded-xl bg-emerald-600 hover:bg-emerald-500 text-white text-xs font-bold transition-colors cursor-pointer shadow-xs"
            >
              <RefreshCw className="w-4 h-4" />
              <span>Retry Loading Syllabus</span>
            </button>
          </div>
        </div>
      ) : !currentPlan || (currentPlan.subjects || []).length === 0 ? (
        <div className="p-8 sm:p-12 text-center bg-white dark:bg-stone-900 rounded-3xl border border-stone-200/90 dark:border-stone-800 shadow-sm space-y-6">
          <div className="mx-auto w-20 h-20 rounded-3xl bg-emerald-500/10 dark:bg-emerald-500/20 text-emerald-600 dark:text-emerald-400 flex items-center justify-center ring-8 ring-emerald-500/5">
            <Sparkles className="w-10 h-10 animate-pulse" />
          </div>

          <div className="max-w-lg mx-auto space-y-2">
            <h3 className="text-xl sm:text-2xl font-black text-stone-900 dark:text-stone-100">
              Your syllabus journey starts here!
            </h3>
            <p className="text-xs sm:text-sm text-stone-500 dark:text-stone-400 leading-relaxed">
              Organize your preparation into a structured, trackable roadmap. Choose a proven curriculum template, create custom subjects from scratch, or import your existing study outline.
            </p>
          </div>

          {/* 3 Option Cards */}
          <div className="grid grid-cols-1 sm:grid-cols-3 gap-4 max-w-4xl mx-auto pt-2 text-left">
            {/* 1. Create New Syllabus */}
            <div
              onClick={() => {
                setEditingPlan(null);
                setIsPlanModalOpen(true);
              }}
              className="p-5 rounded-2xl border-2 border-dashed border-stone-200 dark:border-stone-800 hover:border-emerald-500 dark:hover:border-emerald-500 bg-stone-50/60 dark:bg-stone-850/60 hover:bg-emerald-500/5 dark:hover:bg-emerald-500/10 transition-all duration-150 cursor-pointer group flex flex-col justify-between"
            >
              <div>
                <div className="w-11 h-11 rounded-xl bg-emerald-500/10 text-emerald-600 dark:text-emerald-400 flex items-center justify-center mb-3 group-hover:scale-110 transition-transform">
                  <Plus className="w-5 h-5" />
                </div>
                <h4 className="font-bold text-sm text-stone-900 dark:text-stone-100 group-hover:text-emerald-600 dark:group-hover:text-emerald-400 transition-colors">
                  Create New Syllabus
                </h4>
                <p className="text-xs text-stone-500 dark:text-stone-400 mt-1.5 leading-relaxed">
                  Design a personalized syllabus plan from scratch with subjects, chapters, and topics tailored to your exact goal.
                </p>
              </div>
              <div className="mt-4 pt-3 border-t border-stone-200/60 dark:border-stone-800 text-xs font-bold text-emerald-600 dark:text-emerald-400 flex items-center space-x-1">
                <span>Start from scratch</span>
                <span>&rarr;</span>
              </div>
            </div>

            {/* 2. Choose a Syllabus Template */}
            <div
              onClick={() => setIsTemplateModalOpen(true)}
              className="p-5 rounded-2xl border border-purple-500/30 hover:border-purple-500 bg-gradient-to-br from-purple-500/5 via-transparent to-purple-500/10 hover:bg-purple-500/10 transition-all duration-150 cursor-pointer group flex flex-col justify-between relative overflow-hidden shadow-2xs"
            >
              <span className="absolute top-3 right-3 text-[9px] font-mono font-bold uppercase tracking-wider px-2 py-0.5 rounded-full bg-purple-500/20 text-purple-700 dark:text-purple-300">
                Recommended
              </span>
              <div>
                <div className="w-11 h-11 rounded-xl bg-purple-500/10 text-purple-600 dark:text-purple-400 flex items-center justify-center mb-3 group-hover:scale-110 transition-transform">
                  <Sparkles className="w-5 h-5" />
                </div>
                <h4 className="font-bold text-sm text-stone-900 dark:text-stone-100 group-hover:text-purple-600 dark:group-hover:text-purple-400 transition-colors">
                  Choose a Syllabus Template
                </h4>
                <p className="text-xs text-stone-500 dark:text-stone-400 mt-1.5 leading-relaxed">
                  Select from SSC CGL, UPSC CSE, University Degree, or Tech/FAANG templates. Cloned with zero progress so you start fresh.
                </p>
              </div>
              <div className="mt-4 pt-3 border-t border-purple-500/20 text-xs font-bold text-purple-600 dark:text-purple-400 flex items-center space-x-1">
                <span>Browse 4 Templates</span>
                <span>&rarr;</span>
              </div>
            </div>

            {/* 3. Import Syllabus */}
            <div
              onClick={() => setIsImportModalOpen(true)}
              className="p-5 rounded-2xl border border-sky-500/30 hover:border-sky-500 bg-gradient-to-br from-sky-500/5 via-transparent to-sky-500/10 hover:bg-sky-500/10 transition-all duration-150 cursor-pointer group flex flex-col justify-between"
            >
              <div>
                <div className="w-11 h-11 rounded-xl bg-sky-500/10 text-sky-600 dark:text-sky-400 flex items-center justify-center mb-3 group-hover:scale-110 transition-transform">
                  <Upload className="w-5 h-5" />
                </div>
                <h4 className="font-bold text-sm text-stone-900 dark:text-stone-100 group-hover:text-sky-600 dark:group-hover:text-sky-400 transition-colors">
                  Import Syllabus
                </h4>
                <p className="text-xs text-stone-500 dark:text-stone-400 mt-1.5 leading-relaxed">
                  Paste structured JSON or a plain-text syllabus outline to instantly import your curriculum.
                </p>
              </div>
              <div className="mt-4 pt-3 border-t border-sky-500/20 text-xs font-bold text-sky-600 dark:text-sky-400 flex items-center space-x-1">
                <span>Import Outline</span>
                <span>&rarr;</span>
              </div>
            </div>
          </div>
        </div>
      ) : (
        <>
          {/* ========================================================
              4. TODAY'S PLANNED TOPICS (PHASE 5)
             ======================================================== */}
      {todayPlanned.length > 0 && (
        <div className="p-4 sm:p-5 rounded-3xl bg-gradient-to-r from-emerald-500/10 via-teal-500/5 to-transparent border border-emerald-500/20">
          <div className="flex items-center justify-between mb-3">
            <div className="flex items-center space-x-2 text-emerald-900 dark:text-emerald-300 font-bold text-sm">
              <Calendar className="w-4 h-4 text-emerald-500" />
              <span>Today's Planned Syllabus Topics ({todayPlanned.length})</span>
            </div>
            <span className="text-[11px] font-mono text-emerald-600 dark:text-emerald-400">
              {todayDate}
            </span>
          </div>

          <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-3 gap-2.5">
            {todayPlanned.map(({ subject, chapter, topic }) => (
              <div
                key={topic.id}
                className="p-3 rounded-2xl bg-white dark:bg-stone-900 border border-stone-200 dark:border-stone-800 shadow-2xs flex items-center justify-between"
              >
                <div className="min-w-0 pr-2">
                  <div className="flex items-center space-x-1.5 text-[10px] text-stone-500 dark:text-stone-400 truncate">
                    <span>{subject.icon}</span>
                    <span className="truncate">{subject.name} • {chapter.name}</span>
                  </div>
                  <h4 className="text-xs font-bold text-stone-900 dark:text-stone-100 truncate mt-0.5">
                    {topic.name}
                  </h4>
                </div>

                <div className="flex items-center space-x-1.5 shrink-0">
                  <button
                    onClick={() => onStartFocusForTopic(topic, subject.name)}
                    className="p-1.5 rounded-xl bg-emerald-500 hover:bg-emerald-400 text-stone-950 transition-all font-bold text-[10px] flex items-center space-x-1 shadow-xs cursor-pointer active:scale-95"
                    title="Launch Focus Mode for this topic"
                  >
                    <Play className="w-3.5 h-3.5 fill-current" />
                    <span className="hidden sm:inline">Focus</span>
                  </button>
                  {topic.status !== 'completed' && (
                    <button
                      onClick={() => handleUpdateTopicStatus(subject.id, chapter.id, topic.id, 'completed')}
                      className="p-1.5 rounded-xl border border-stone-200 dark:border-stone-700 hover:bg-emerald-50 dark:hover:bg-emerald-950/40 text-stone-500 hover:text-emerald-600 transition-colors"
                      title="Mark as completed"
                    >
                      <Check className="w-3.5 h-3.5" />
                    </button>
                  )}
                </div>
              </div>
            ))}
          </div>
        </div>
      )}

      {/* ========================================================
          5. SEARCH & FILTER CONTROLS
         ======================================================== */}
      <div className="flex flex-col sm:flex-row items-stretch sm:items-center justify-between gap-2.5 p-3 rounded-2xl bg-white dark:bg-stone-900 border border-stone-200/90 dark:border-stone-800/90 shadow-2xs text-xs">
        {/* Search */}
        <div className="relative flex-1">
          <Search className="w-4 h-4 text-stone-400 absolute left-3 top-1/2 -translate-y-1/2 pointer-events-none" />
          <input
            type="text"
            aria-label="Search syllabus topics, chapters, notes, and formulas"
            value={searchQuery}
            onChange={(e) => setSearchQuery(e.target.value)}
            placeholder="Search syllabus topics, chapters, notes, formulas..."
            className="w-full min-h-[38px] pl-9 pr-3.5 py-2 rounded-xl border border-stone-200 dark:border-stone-700/80 bg-stone-50/80 dark:bg-stone-850 text-stone-900 dark:text-stone-100 placeholder:text-stone-400 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-emerald-500"
          />
        </div>

        {/* Filter Group */}
        <div className="flex flex-wrap sm:flex-nowrap items-center gap-2 shrink-0">
          <select
            aria-label="Filter by topic status"
            value={statusFilter}
            onChange={(e) => setStatusFilter(e.target.value as any)}
            className="flex-1 sm:flex-none min-h-[38px] px-3 py-1.5 rounded-xl border border-stone-200 dark:border-stone-700/80 bg-stone-50/80 dark:bg-stone-850 text-stone-800 dark:text-stone-200 font-semibold cursor-pointer focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-emerald-500"
          >
            <option value="all">All Statuses</option>
            <option value="not_started">⚪ Not Started</option>
            <option value="in_progress">🟡 In Progress</option>
            <option value="completed">🟢 Completed</option>
            <option value="needs_revision">🔴 Needs Revision</option>
          </select>

          <select
            aria-label="Filter by topic difficulty"
            value={difficultyFilter}
            onChange={(e) => setDifficultyFilter(e.target.value as any)}
            className="flex-1 sm:flex-none min-h-[38px] px-3 py-1.5 rounded-xl border border-stone-200 dark:border-stone-700/80 bg-stone-50/80 dark:bg-stone-850 text-stone-800 dark:text-stone-200 font-semibold cursor-pointer focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-emerald-500"
          >
            <option value="all">All Difficulties</option>
            <option value="easy">🟢 Easy</option>
            <option value="medium">🟡 Medium</option>
            <option value="hard">🔴 Hard</option>
          </select>

          {isFilterActive && (
            <button
              type="button"
              onClick={() => {
                setSearchQuery('');
                setStatusFilter('all');
                setDifficultyFilter('all');
              }}
              className="min-h-[38px] px-3 py-1.5 rounded-xl border border-stone-200 dark:border-stone-700 text-stone-600 dark:text-stone-300 hover:bg-stone-100 dark:hover:bg-stone-800 transition-colors font-semibold cursor-pointer whitespace-nowrap focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-emerald-500"
            >
              Reset
            </button>
          )}
        </div>
      </div>

      {/* ========================================================
          6. SUBJECT SECTIONS & EXPANDED CHAPTER LISTS
         ======================================================== */}
      <div className="space-y-4">
        {filteredSubjects.length === 0 ? (
          <div className="p-8 text-center bg-white dark:bg-stone-900 rounded-2xl border border-stone-200 dark:border-stone-800">
            <p className="text-sm font-semibold text-stone-500 dark:text-stone-400">
              No subjects or topics match your filters.
            </p>
          </div>
        ) : (
          filteredSubjects.map((subject, subIndex) => {
            const isSubExpanded = expandedSubjects[subject.id] ?? true;
            const subStat = stats.subjectStats.find((s) => s.subjectId === subject.id);
            const totalSubTopics = subStat?.totalTopics || 0;
            const completedSubTopics = subStat?.completedTopics || 0;
            const subPercentage = subStat?.percentage || 0;
            const chapterCount = (subject.chapters || []).length;

            return (
              <div
                key={subject.id}
                className="bg-white dark:bg-stone-900 border border-stone-200/90 dark:border-stone-800/90 rounded-2xl shadow-xs overflow-hidden transition-colors"
              >
                {/* Subject Header */}
                <div className="flex flex-col sm:flex-row sm:items-center justify-between p-4 sm:p-5 gap-3.5 border-b border-stone-100 dark:border-stone-800/80 hover:bg-stone-50/60 dark:hover:bg-stone-850/40 transition-colors">
                  <div
                    onClick={() => toggleSubject(subject.id)}
                    className="flex items-start sm:items-center gap-3.5 cursor-pointer flex-1 min-w-0"
                  >
                    <span
                      className="text-xl w-11 h-11 rounded-xl flex items-center justify-center shrink-0 border border-stone-200/70 dark:border-stone-700/70"
                      style={{
                        backgroundColor: `${subject.color || '#10b981'}18`,
                      }}
                    >
                      {subject.icon || '📚'}
                    </span>
                    <div className="min-w-0 flex-1">
                      <div className="flex flex-wrap items-baseline gap-x-2.5 gap-y-0.5">
                        <h3 className="font-bold text-base text-stone-900 dark:text-stone-100 break-words sm:truncate">
                          {subject.name}
                        </h3>
                        <span className="font-mono text-xs font-semibold text-stone-500 dark:text-stone-400 tabular-nums shrink-0">
                          {completedSubTopics}/{totalSubTopics} topics ·{' '}
                          <span className="text-stone-800 dark:text-stone-200 font-bold">
                            {subPercentage}%
                          </span>
                        </span>
                      </div>
                      {subject.description && (
                        <p className="text-xs text-stone-500 dark:text-stone-400 mt-0.5 truncate">
                          {subject.description}
                        </p>
                      )}
                      {/* Subject Progress Indicator */}
                      <div className="mt-2 flex items-center gap-2.5 max-w-xs">
                        <div className="flex-1 h-1.5 rounded-full bg-stone-200/80 dark:bg-stone-800 overflow-hidden">
                          <div
                            className="h-full rounded-full transition-all duration-300"
                            style={{
                              width: `${subPercentage}%`,
                              backgroundColor: subject.color || '#10b981',
                            }}
                          />
                        </div>
                        <span className="text-[11px] font-mono tabular-nums text-stone-400 dark:text-stone-500 shrink-0">
                          {chapterCount} {chapterCount === 1 ? 'chapter' : 'chapters'}
                        </span>
                      </div>
                    </div>
                  </div>

                  {/* Subject Controls */}
                  <div className="flex flex-wrap items-center justify-between sm:justify-end gap-2 shrink-0 pt-2.5 sm:pt-0 border-t sm:border-t-0 border-stone-100 dark:border-stone-800">
                    <button
                      type="button"
                      onClick={() => {
                        setEditingChapter({ chapter: null, subjectId: subject.id, subjectName: subject.name });
                        setIsChapterModalOpen(true);
                      }}
                      className="flex items-center space-x-1.5 px-3 py-1.5 min-h-[36px] rounded-xl text-xs font-semibold bg-emerald-50 hover:bg-emerald-100 dark:bg-emerald-950/50 dark:hover:bg-emerald-900/50 text-emerald-700 dark:text-emerald-300 border border-emerald-200/80 dark:border-emerald-800/70 transition-colors cursor-pointer whitespace-nowrap focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-emerald-500"
                    >
                      <Plus className="w-3.5 h-3.5" />
                      <span>Add Chapter</span>
                    </button>

                    <div className="flex items-center gap-1">
                      {/* Move Subject Up/Down Reorder */}
                      <button
                        type="button"
                        onClick={() => handleMoveSubject(subject.id, 'up')}
                        disabled={subIndex === 0 || isFilterActive}
                        title={isFilterActive ? 'Clear filters to reorder subjects' : 'Move Subject Up'}
                        aria-label={`Move subject ${subject.name} up`}
                        className="min-w-[34px] min-h-[34px] p-1.5 flex items-center justify-center rounded-lg border border-stone-200 dark:border-stone-700/80 bg-white dark:bg-stone-850 hover:bg-stone-100 dark:hover:bg-stone-800 disabled:opacity-30 disabled:cursor-not-allowed text-stone-500 dark:text-stone-400 transition-colors cursor-pointer focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-emerald-500"
                      >
                        <ArrowUp className="w-3.5 h-3.5" />
                      </button>
                      <button
                        type="button"
                        onClick={() => handleMoveSubject(subject.id, 'down')}
                        disabled={subIndex === filteredSubjects.length - 1 || isFilterActive}
                        title={isFilterActive ? 'Clear filters to reorder subjects' : 'Move Subject Down'}
                        aria-label={`Move subject ${subject.name} down`}
                        className="min-w-[34px] min-h-[34px] p-1.5 flex items-center justify-center rounded-lg border border-stone-200 dark:border-stone-700/80 bg-white dark:bg-stone-850 hover:bg-stone-100 dark:hover:bg-stone-800 disabled:opacity-30 disabled:cursor-not-allowed text-stone-500 dark:text-stone-400 transition-colors cursor-pointer focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-emerald-500"
                      >
                        <ArrowDown className="w-3.5 h-3.5" />
                      </button>

                      {/* Edit Subject */}
                      <button
                        type="button"
                        onClick={() => {
                          setEditingSubject(subject);
                          setIsSubjectModalOpen(true);
                        }}
                        title="Edit Subject"
                        aria-label={`Edit subject ${subject.name}`}
                        className="min-w-[34px] min-h-[34px] p-1.5 flex items-center justify-center rounded-lg border border-stone-200 dark:border-stone-700/80 bg-white dark:bg-stone-850 hover:bg-stone-100 dark:hover:bg-stone-800 text-stone-500 hover:text-stone-800 dark:text-stone-400 dark:hover:text-stone-200 transition-colors cursor-pointer focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-emerald-500"
                      >
                        <Edit2 className="w-3.5 h-3.5" />
                      </button>

                      {/* Delete Subject */}
                      <button
                        type="button"
                        onClick={() => handleDeleteSubject(subject.id, subject.name)}
                        title="Delete Subject"
                        aria-label={`Delete subject ${subject.name}`}
                        className="min-w-[34px] min-h-[34px] p-1.5 flex items-center justify-center rounded-lg border border-stone-200 dark:border-stone-700/80 bg-white dark:bg-stone-850 hover:bg-rose-50 dark:hover:bg-rose-950/40 text-stone-400 hover:text-rose-600 transition-colors cursor-pointer focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-rose-500"
                      >
                        <Trash2 className="w-3.5 h-3.5" />
                      </button>

                      {/* Accordion expand arrow */}
                      <button
                        type="button"
                        onClick={() => toggleSubject(subject.id)}
                        aria-label={isSubExpanded ? `Collapse ${subject.name}` : `Expand ${subject.name}`}
                        className="min-w-[34px] min-h-[34px] p-1.5 flex items-center justify-center rounded-lg hover:bg-stone-100 dark:hover:bg-stone-800 text-stone-500 dark:text-stone-400 transition-colors cursor-pointer focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-emerald-500"
                      >
                        {isSubExpanded ? <ChevronDown className="w-4 h-4" /> : <ChevronRight className="w-4 h-4" />}
                      </button>
                    </div>
                  </div>
                </div>

                {/* Chapters and Topics inside expanded Subject */}
                {isSubExpanded && (
                  <div className="p-3 sm:p-4 space-y-3 bg-stone-50/50 dark:bg-stone-950/35">
                    {(subject.chapters || []).length === 0 ? (
                      <div className="p-6 text-center border border-dashed border-stone-300 dark:border-stone-800 rounded-xl bg-white/60 dark:bg-stone-900/40">
                        <p className="text-xs text-stone-500 dark:text-stone-400 mb-3">
                          No chapters created yet in {subject.name}.
                        </p>
                        <button
                          type="button"
                          onClick={() => {
                            setEditingChapter({ chapter: null, subjectId: subject.id, subjectName: subject.name });
                            setIsChapterModalOpen(true);
                          }}
                          className="px-3.5 py-2 rounded-xl bg-emerald-600 hover:bg-emerald-500 text-white font-semibold text-xs transition-colors cursor-pointer focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-emerald-500"
                        >
                          + Add First Chapter
                        </button>
                      </div>
                    ) : (
                      subject.chapters.map((chapter, chapIndex) => {
                        const isChapExpanded = expandedChapters[chapter.id] ?? true;
                        const chapTotal = chapter.topics?.length || 0;
                        const chapCompleted = chapter.topics?.filter((t) => t.status === 'completed').length || 0;
                        const chapPercentage = chapTotal > 0 ? Math.round((chapCompleted / chapTotal) * 100) : 0;
                        const isFirstChapter = chapIndex === 0;
                        const isLastChapter = chapIndex === subject.chapters.length - 1;
                        const canDragChapter = !isFilterActive && subject.chapters.length > 1;
                        const isDraggingThis =
                          draggingChapter?.subjectId === subject.id &&
                          draggingChapter?.chapterId === chapter.id;
                        const isDragTarget =
                          dragOverChapterId === chapter.id &&
                          draggingChapter?.subjectId === subject.id &&
                          draggingChapter?.chapterId !== chapter.id;

                        return (
                          <div
                            key={chapter.id}
                            data-chapter-id={chapter.id}
                            data-chapter-order={chapIndex + 1}
                            draggable={canDragChapter}
                            onDragStart={(e) => {
                              if (!canDragChapter) return;
                              setDraggingChapter({ subjectId: subject.id, chapterId: chapter.id });
                              e.dataTransfer.effectAllowed = 'move';
                              e.dataTransfer.setData('text/plain', chapter.id);
                            }}
                            onDragOver={(e) => {
                              if (!canDragChapter || !draggingChapter || draggingChapter.subjectId !== subject.id) {
                                return;
                              }
                              e.preventDefault();
                              e.dataTransfer.dropEffect = 'move';
                              if (dragOverChapterId !== chapter.id) {
                                setDragOverChapterId(chapter.id);
                              }
                            }}
                            onDragLeave={() => {
                              if (dragOverChapterId === chapter.id) {
                                setDragOverChapterId(null);
                              }
                            }}
                            onDrop={(e) => {
                              e.preventDefault();
                              handleDropChapter(subject.id, chapter.id);
                            }}
                            onDragEnd={() => {
                              setDraggingChapter(null);
                              setDragOverChapterId(null);
                            }}
                            className={`bg-white dark:bg-stone-900 rounded-xl overflow-hidden transition-all duration-150 border ${
                              isDragTarget
                                ? 'border-emerald-500 ring-2 ring-emerald-500/25 shadow-sm'
                                : 'border-stone-200/85 dark:border-stone-800/90 shadow-2xs'
                            } ${isDraggingThis ? 'opacity-60' : ''}`}
                          >
                            {/* Chapter Header Row */}
                            <div
                              className="flex flex-wrap sm:flex-nowrap items-center justify-between gap-2.5 px-3 py-2.5 sm:px-3.5 sm:py-3 bg-stone-50/70 dark:bg-stone-850/70 border-b border-stone-100 dark:border-stone-800/80"
                              onKeyDown={(e) => {
                                if (isFilterActive) return;
                                if (e.altKey && e.key === 'ArrowUp' && !isFirstChapter) {
                                  e.preventDefault();
                                  handleMoveChapter(subject.id, chapter.id, 'up');
                                } else if (e.altKey && e.key === 'ArrowDown' && !isLastChapter) {
                                  e.preventDefault();
                                  handleMoveChapter(subject.id, chapter.id, 'down');
                                }
                              }}
                            >
                              {/* Left: Drag Handle + Expand + Order + Name + Progress */}
                              <div className="flex items-center gap-2 flex-1 min-w-0">
                                {canDragChapter && (
                                  <span
                                    title="Drag to reorder chapter (or use Up/Down buttons)"
                                    aria-hidden="true"
                                    className="hidden sm:inline-flex items-center justify-center text-stone-400 hover:text-stone-600 dark:text-stone-500 dark:hover:text-stone-300 cursor-grab active:cursor-grabbing shrink-0"
                                  >
                                    <GripVertical className="w-3.5 h-3.5" />
                                  </span>
                                )}

                                <button
                                  type="button"
                                  onClick={() => toggleChapter(chapter.id)}
                                  aria-label={isChapExpanded ? `Collapse chapter ${chapter.name}` : `Expand chapter ${chapter.name}`}
                                  className="flex items-center gap-2 flex-1 min-w-0 text-left cursor-pointer group focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-emerald-500 rounded-lg py-0.5"
                                >
                                  <span className="text-stone-400 group-hover:text-stone-600 dark:group-hover:text-stone-200 shrink-0 transition-colors">
                                    {isChapExpanded ? (
                                      <ChevronDown className="w-4 h-4" />
                                    ) : (
                                      <ChevronRight className="w-4 h-4" />
                                    )}
                                  </span>

                                  <span className="font-mono text-[11px] font-semibold tabular-nums text-stone-400 dark:text-stone-500 shrink-0 w-5 text-right">
                                    {chapIndex + 1}.
                                  </span>

                                  <span className="font-semibold text-xs sm:text-sm text-stone-900 dark:text-stone-100 truncate">
                                    {chapter.name}
                                  </span>
                                </button>

                                {/* Chapter Progress Indicator */}
                                <div className="hidden xs:flex sm:flex items-center gap-2 shrink-0 pl-1">
                                  <div
                                    role="progressbar"
                                    aria-valuenow={chapPercentage}
                                    aria-valuemin={0}
                                    aria-valuemax={100}
                                    aria-label={`${chapter.name} progress`}
                                    className="hidden md:block w-16 h-1.5 rounded-full bg-stone-200/80 dark:bg-stone-800 overflow-hidden"
                                  >
                                    <div
                                      className={`h-full rounded-full transition-all duration-300 ${
                                        chapPercentage === 100
                                          ? 'bg-emerald-500'
                                          : chapPercentage > 0
                                          ? 'bg-emerald-500/80'
                                          : 'bg-stone-300 dark:bg-stone-700'
                                      }`}
                                      style={{ width: `${chapPercentage}%` }}
                                    />
                                  </div>
                                  <span className="font-mono text-[11px] font-medium tabular-nums text-stone-500 dark:text-stone-400 whitespace-nowrap">
                                    {chapCompleted}/{chapTotal}
                                    <span className="hidden sm:inline text-stone-400 dark:text-stone-500">
                                      {' '}· {chapPercentage}%
                                    </span>
                                  </span>
                                </div>
                              </div>

                              {/* Right: Up/Down Reorder + Add Topic + Edit/Delete */}
                              <div className="flex items-center gap-1 shrink-0 w-full sm:w-auto justify-between sm:justify-end pt-1.5 sm:pt-0 border-t sm:border-t-0 border-stone-200/60 dark:border-stone-800/70">
                                {/* Chapter Reorder Controls (Up / Down) */}
                                <div className="flex items-center gap-1" role="group" aria-label={`Reorder ${chapter.name}`}>
                                  <button
                                    id={`chapter-move-up-${chapter.id}`}
                                    type="button"
                                    onClick={(e) => {
                                      e.stopPropagation();
                                      handleMoveChapter(subject.id, chapter.id, 'up');
                                    }}
                                    disabled={isFirstChapter || isFilterActive}
                                    title={
                                      isFilterActive
                                        ? 'Clear search or filters to reorder chapters'
                                        : isFirstChapter
                                        ? 'First chapter cannot move up'
                                        : `Move "${chapter.name}" up`
                                    }
                                    aria-label={`Move chapter ${chapter.name} up`}
                                    className="min-w-[34px] min-h-[34px] sm:min-w-[30px] sm:min-h-[30px] p-1 flex items-center justify-center rounded-lg border border-stone-200/90 dark:border-stone-700/80 bg-white dark:bg-stone-900 hover:bg-stone-100 dark:hover:bg-stone-800 hover:border-stone-300 dark:hover:border-stone-600 disabled:opacity-30 disabled:cursor-not-allowed text-stone-600 dark:text-stone-300 transition-colors cursor-pointer focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-emerald-500"
                                  >
                                    <ArrowUp className="w-3.5 h-3.5" />
                                  </button>
                                  <button
                                    id={`chapter-move-down-${chapter.id}`}
                                    type="button"
                                    onClick={(e) => {
                                      e.stopPropagation();
                                      handleMoveChapter(subject.id, chapter.id, 'down');
                                    }}
                                    disabled={isLastChapter || isFilterActive}
                                    title={
                                      isFilterActive
                                        ? 'Clear search or filters to reorder chapters'
                                        : isLastChapter
                                        ? 'Last chapter cannot move down'
                                        : `Move "${chapter.name}" down`
                                    }
                                    aria-label={`Move chapter ${chapter.name} down`}
                                    className="min-w-[34px] min-h-[34px] sm:min-w-[30px] sm:min-h-[30px] p-1 flex items-center justify-center rounded-lg border border-stone-200/90 dark:border-stone-700/80 bg-white dark:bg-stone-900 hover:bg-stone-100 dark:hover:bg-stone-800 hover:border-stone-300 dark:hover:border-stone-600 disabled:opacity-30 disabled:cursor-not-allowed text-stone-600 dark:text-stone-300 transition-colors cursor-pointer focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-emerald-500"
                                  >
                                    <ArrowDown className="w-3.5 h-3.5" />
                                  </button>
                                </div>

                                <div className="flex items-center gap-1">
                                  <button
                                    type="button"
                                    onClick={() => {
                                      setEditingTopic({
                                        topic: null,
                                        subjectId: subject.id,
                                        chapterId: chapter.id,
                                        chapterName: chapter.name,
                                      });
                                      setIsTopicModalOpen(true);
                                    }}
                                    className="min-h-[34px] sm:min-h-[30px] flex items-center space-x-1 px-2.5 py-1 rounded-lg text-xs font-semibold bg-emerald-50 hover:bg-emerald-100 dark:bg-emerald-950/50 dark:hover:bg-emerald-900/50 text-emerald-700 dark:text-emerald-300 border border-emerald-200/70 dark:border-emerald-800/60 transition-colors cursor-pointer whitespace-nowrap focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-emerald-500"
                                  >
                                    <Plus className="w-3 h-3" />
                                    <span>Topic</span>
                                  </button>

                                  <button
                                    type="button"
                                    onClick={() => {
                                      setEditingChapter({ chapter, subjectId: subject.id, subjectName: subject.name });
                                      setIsChapterModalOpen(true);
                                    }}
                                    title={`Edit "${chapter.name}"`}
                                    aria-label={`Edit chapter ${chapter.name}`}
                                    className="min-w-[34px] min-h-[34px] sm:min-w-[30px] sm:min-h-[30px] p-1 flex items-center justify-center rounded-lg text-stone-400 hover:text-stone-700 dark:hover:text-stone-200 hover:bg-stone-200/60 dark:hover:bg-stone-800 transition-colors cursor-pointer focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-emerald-500"
                                  >
                                    <Edit2 className="w-3.5 h-3.5" />
                                  </button>

                                  <button
                                    type="button"
                                    onClick={() => handleDeleteChapter(subject.id, chapter.id, chapter.name)}
                                    title={`Delete "${chapter.name}"`}
                                    aria-label={`Delete chapter ${chapter.name}`}
                                    className="min-w-[34px] min-h-[34px] sm:min-w-[30px] sm:min-h-[30px] p-1 flex items-center justify-center rounded-lg text-stone-400 hover:text-rose-600 hover:bg-rose-50 dark:hover:bg-rose-950/40 transition-colors cursor-pointer focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-rose-500"
                                  >
                                    <Trash2 className="w-3.5 h-3.5" />
                                  </button>
                                </div>
                              </div>
                            </div>

                            {/* Topics List */}
                            {isChapExpanded && (
                              <div className="p-2 sm:p-3 space-y-2">
                                {(chapter.topics || []).length === 0 ? (
                                  <div className="p-4 text-center text-xs text-stone-400">
                                    No topics yet. Click "+ Topic" to add one.
                                  </div>
                                ) : (
                                  chapter.topics.map((topic) => {
                                    const hasNotes = Boolean(topic.notes && topic.notes.trim());
                                    const isNotesOpen = expandedNotes[topic.id];
                                    const linkedRevision = revisionSchedules.find(
                                      (s) =>
                                        (s.syllabusTopicId && s.syllabusTopicId === topic.id) ||
                                        (s.subject.trim().toLowerCase() === subject.name.trim().toLowerCase() &&
                                          s.topic.trim().toLowerCase() === topic.name.trim().toLowerCase())
                                    );

                                    return (
                                      <div
                                        key={topic.id}
                                        className={`rounded-xl border transition-all duration-150 ${
                                          topic.status === 'completed'
                                            ? 'bg-emerald-50/20 dark:bg-emerald-950/10 border-emerald-500/30'
                                            : topic.status === 'needs_revision'
                                            ? 'bg-amber-50/20 dark:bg-amber-950/10 border-amber-500/30'
                                            : 'bg-white dark:bg-stone-900 border-stone-200/70 dark:border-stone-800'
                                        }`}
                                      >
                                        <div className="flex flex-col md:flex-row md:items-center justify-between p-3 gap-2.5">
                                          {/* Left: Quick Status + Topic Name + Metadata */}
                                          <div className="flex items-start sm:items-center space-x-2.5 flex-1 min-w-0">
                                            {/* Status Dropdown / Quick Toggle */}
                                            <div className="shrink-0 pt-0.5 sm:pt-0">
                                              <select
                                                value={topic.status}
                                                onChange={(e) =>
                                                  handleUpdateTopicStatus(
                                                    subject.id,
                                                    chapter.id,
                                                    topic.id,
                                                    e.target.value as TopicStatus
                                                  )
                                                }
                                                className={`text-[11px] font-bold px-2 py-1 rounded-lg border cursor-pointer focus:outline-hidden ${
                                                  topic.status === 'completed'
                                                    ? 'bg-emerald-500/10 border-emerald-500/40 text-emerald-700 dark:text-emerald-300'
                                                    : topic.status === 'in_progress'
                                                    ? 'bg-sky-500/10 border-sky-500/40 text-sky-700 dark:text-sky-300'
                                                    : topic.status === 'needs_revision'
                                                    ? 'bg-amber-500/10 border-amber-500/40 text-amber-700 dark:text-amber-300'
                                                    : 'bg-stone-100 dark:bg-stone-800 border-stone-200 dark:border-stone-700 text-stone-600 dark:text-stone-400'
                                                }`}
                                              >
                                                <option value="not_started">⚪ Not Started</option>
                                                <option value="in_progress">🟡 In Progress</option>
                                                <option value="completed">🟢 Completed</option>
                                                <option value="needs_revision">🔴 Needs Revision</option>
                                              </select>
                                            </div>

                                            {/* Topic Name */}
                                            <div className="min-w-0 flex-1">
                                              <div className="flex flex-wrap items-center gap-1.5">
                                                <span
                                                  className={`font-semibold text-xs sm:text-sm ${
                                                    topic.status === 'completed'
                                                      ? 'text-emerald-950 dark:text-emerald-200 font-bold'
                                                      : 'text-stone-900 dark:text-stone-100'
                                                  }`}
                                                >
                                                  {topic.name}
                                                </span>

                                                {/* Clean inline metadata */}
                                                <span
                                                  className={`text-[10px] font-semibold capitalize ${
                                                    topic.difficulty === 'easy'
                                                      ? 'text-emerald-700 dark:text-emerald-400'
                                                      : topic.difficulty === 'hard'
                                                      ? 'text-rose-700 dark:text-rose-400'
                                                      : 'text-amber-700 dark:text-amber-400'
                                                  }`}
                                                >
                                                  · {topic.difficulty}
                                                </span>

                                                {topic.targetDate && (
                                                  <span className="text-[10px] font-mono tabular-nums text-stone-500 dark:text-stone-400">
                                                    · Target {topic.targetDate === todayDate ? 'Today' : topic.targetDate}
                                                  </span>
                                                )}

                                                {topic.studyTimeMinutes > 0 && (
                                                  <span className="text-[10px] font-mono tabular-nums text-sky-600 dark:text-sky-400">
                                                    · {topic.studyTimeMinutes}m logged
                                                  </span>
                                                )}

                                                {linkedRevision && (
                                                  <span className="text-[10px] font-mono tabular-nums text-purple-600 dark:text-purple-400 font-semibold">
                                                    · {linkedRevision.nextRevisionDate
                                                      ? `Next rev ${linkedRevision.nextRevisionDate === todayDate ? 'Today' : linkedRevision.nextRevisionDate}`
                                                      : 'All revisions done'}
                                                  </span>
                                                )}
                                              </div>

                                              {/* Subtopic checkpoints count */}
                                              {topic.subtopics && topic.subtopics.length > 0 && (
                                                <div className="text-[11px] text-stone-500 dark:text-stone-400 mt-0.5">
                                                  {topic.subtopics.slice(0, 3).join(' · ')}
                                                  {topic.subtopics.length > 3 && ` +${topic.subtopics.length - 3} more`}
                                                </div>
                                              )}
                                            </div>
                                          </div>

                                          {/* Right: Revision Tracker Buttons + Actions */}
                                          <div className="flex flex-wrap items-center justify-between md:justify-end gap-2 shrink-0 pt-2 md:pt-0 border-t md:border-t-0 border-stone-100 dark:border-stone-800">
                                            {/* Revision Sync Buttons (R1/R2/R3 <-> Spaced Revision) */}
                                            <div className="flex flex-wrap items-center gap-1 font-mono text-[10px]">
                                              {(['1', '2', '3'] as const).map((rNum) => {
                                                const revKey = `revision${rNum}` as 'revision1' | 'revision2' | 'revision3';
                                                const rev = topic[revKey];
                                                const isDone = rev?.completed;

                                                return (
                                                  <button
                                                    key={rNum}
                                                    type="button"
                                                    onClick={() => handleToggleRevision(topic.id, parseInt(rNum, 10) as 1 | 2 | 3)}
                                                    className={`px-2 py-1 min-h-[32px] min-w-[34px] sm:min-h-0 sm:min-w-0 rounded-md font-bold transition-all cursor-pointer ${
                                                      isDone
                                                        ? 'bg-purple-600 text-white shadow-2xs'
                                                        : 'bg-stone-100 dark:bg-stone-800 hover:bg-purple-100 dark:hover:bg-purple-950/40 text-stone-500 hover:text-purple-700'
                                                    }`}
                                                    title={`Revision ${rNum} (synced with Spaced Revision): ${isDone ? `Done (${rev?.date || 'Yes'})` : 'Click to mark complete'}`}
                                                  >
                                                    {isDone ? `✓ R${rNum}` : `R${rNum}`}
                                                  </button>
                                                );
                                              })}

                                              {!linkedRevision && (topic.status === 'completed' || topic.status === 'needs_revision') && (
                                                <button
                                                  type="button"
                                                  onClick={() => handleQueueSpacedRevision(subject.name, topic)}
                                                  className="px-2 py-1 min-h-[32px] sm:min-h-0 rounded-md bg-purple-50 dark:bg-purple-950/40 hover:bg-purple-100 dark:hover:bg-purple-900/50 text-purple-700 dark:text-purple-300 font-sans font-bold text-[10px] transition-colors whitespace-nowrap cursor-pointer"
                                                  title="Add to Spaced Revision Queue (Day 1, 3, 7, 14, 30)"
                                                >
                                                  + Queue Rev
                                                </button>
                                              )}
                                            </div>

                                            <div className="flex items-center gap-1">
                                              {/* Study in Focus Mode CTA */}
                                              <button
                                                onClick={() => onStartFocusForTopic(topic, subject.name)}
                                                className="min-h-[34px] sm:min-h-0 p-1.5 px-2.5 rounded-lg bg-emerald-500/10 hover:bg-emerald-500/20 text-emerald-700 dark:text-emerald-300 text-xs font-bold transition-all flex items-center space-x-1 cursor-pointer active:scale-95"
                                                title="Launch Focus Mode for this topic"
                                              >
                                                <Play className="w-3 h-3 fill-current" />
                                                <span>Focus</span>
                                              </button>

                                              {/* Schedule as Daily Task */}
                                              <button
                                                onClick={() =>
                                                  setScheduleTopicTarget({
                                                    topic,
                                                    subjectName: subject.name,
                                                  })
                                                }
                                                className="min-w-[34px] min-h-[34px] sm:min-w-0 sm:min-h-0 p-1.5 px-2 flex items-center justify-center rounded-lg bg-stone-100 hover:bg-stone-200 dark:bg-stone-800 dark:hover:bg-stone-750 text-stone-700 dark:text-stone-300 text-xs font-semibold transition-colors cursor-pointer"
                                                title="Add to Daily Task Schedule"
                                              >
                                                <ListTodo className="w-3.5 h-3.5" />
                                              </button>

                                              {/* Notes Drawer Toggle */}
                                              {hasNotes && (
                                                <button
                                                  onClick={() => toggleNotes(topic.id)}
                                                  className={`min-w-[34px] min-h-[34px] sm:min-w-0 sm:min-h-0 p-1.5 flex items-center justify-center rounded-lg text-xs font-semibold transition-colors ${
                                                    isNotesOpen
                                                      ? 'bg-amber-500/20 text-amber-700 dark:text-amber-300'
                                                      : 'text-stone-400 hover:text-stone-700 dark:hover:text-stone-200'
                                                  }`}
                                                  title="View topic notes"
                                                >
                                                  <FileText className="w-3.5 h-3.5" />
                                                </button>
                                              )}

                                              {/* Edit Topic */}
                                              <button
                                                onClick={() => {
                                                  setEditingTopic({
                                                    topic,
                                                    subjectId: subject.id,
                                                    chapterId: chapter.id,
                                                    chapterName: chapter.name,
                                                  });
                                                  setIsTopicModalOpen(true);
                                                }}
                                                title="Edit Topic"
                                                className="min-w-[34px] min-h-[34px] sm:min-w-0 sm:min-h-0 p-1.5 flex items-center justify-center rounded-lg text-stone-400 hover:text-stone-700 dark:hover:text-stone-200"
                                              >
                                                <Edit2 className="w-3.5 h-3.5" />
                                              </button>

                                              {/* Delete Topic */}
                                              <button
                                                onClick={() => handleDeleteTopic(subject.id, chapter.id, topic.id, topic.name)}
                                                title="Delete Topic"
                                                className="min-w-[34px] min-h-[34px] sm:min-w-0 sm:min-h-0 p-1.5 flex items-center justify-center rounded-lg text-stone-400 hover:text-rose-500"
                                              >
                                                <Trash2 className="w-3.5 h-3.5" />
                                              </button>
                                            </div>
                                          </div>
                                        </div>

                                        {/* Expandable Notes Drawer */}
                                        {hasNotes && isNotesOpen && (
                                          <div className="px-4 py-2.5 bg-amber-500/5 dark:bg-amber-950/20 border-t border-amber-500/20 text-xs text-stone-700 dark:text-stone-300 leading-relaxed font-sans">
                                            <span className="font-bold text-amber-700 dark:text-amber-400 mr-1.5">
                                              📝 Notes:
                                            </span>
                                            {topic.notes}
                                          </div>
                                        )}
                                      </div>
                                    );
                                  })
                                )}
                              </div>
                            )}
                          </div>
                        );
                      })
                    )}
                  </div>
                )}
              </div>
            );
          })
        )}
      </div>
        </>
      )}

      {/* ========================================================
          7. ALL MODALS
         ======================================================== */}
      <PlanModal
        isOpen={isPlanModalOpen}
        onClose={() => setIsPlanModalOpen(false)}
        onSave={handleSavePlan}
        editingPlan={editingPlan}
      />

      <SubjectModal
        isOpen={isSubjectModalOpen}
        onClose={() => setIsSubjectModalOpen(false)}
        onSave={handleSaveSubject}
        editingSubject={editingSubject}
      />

      <ChapterModal
        isOpen={isChapterModalOpen}
        onClose={() => setIsChapterModalOpen(false)}
        onSave={handleSaveChapter}
        editingChapter={editingChapter?.chapter}
        subjectName={editingChapter?.subjectName}
      />

      <TopicModal
        isOpen={isTopicModalOpen}
        onClose={() => {
          setIsTopicModalOpen(false);
          setEditingTopic(null);
        }}
        onSave={handleSaveTopic}
        editingTopic={editingTopic?.topic ?? null}
        chapterName={editingTopic?.chapterName}
      />

      <ScheduleTopicModal
        isOpen={Boolean(scheduleTopicTarget)}
        onClose={() => setScheduleTopicTarget(null)}
        topic={scheduleTopicTarget?.topic || null}
        subjectName={scheduleTopicTarget?.subjectName || ''}
        planId={currentPlan?.id || ''}
        todayDate={todayDate}
        onSchedule={async (taskData) => {
          try {
            const result = await onScheduleTopicAsTask(taskData);
            if (result && result.ok === false) {
              return result;
            }
            refreshPlans();
            return result || { ok: true };
          } catch (err) {
            return {
              ok: false,
              error:
                err instanceof Error && err.message
                  ? err.message
                  : 'Failed to schedule syllabus topic.',
            };
          }
        }}
      />

      <SyllabusAnalyticsModal
        isOpen={isAnalyticsOpen}
        onClose={() => setIsAnalyticsOpen(false)}
        plan={currentPlan}
      />

      <TemplatePickerModal
        isOpen={isTemplateModalOpen}
        onClose={() => setIsTemplateModalOpen(false)}
        onSelectTemplate={handleSelectTemplate}
      />

      <ImportSyllabusModal
        isOpen={isImportModalOpen}
        onClose={() => setIsImportModalOpen(false)}
        onImport={handleImportPlan}
      />

      <ConfirmDialog
        isOpen={Boolean(pendingConfirm)}
        title={pendingConfirm?.title || ''}
        description={pendingConfirm?.description || ''}
        confirmLabel={pendingConfirm?.confirmLabel || 'Delete'}
        tone="danger"
        onConfirm={() => {
          pendingConfirm?.onConfirm();
          setPendingConfirm(null);
        }}
        onCancel={() => setPendingConfirm(null)}
      />
    </div>
  );
});
