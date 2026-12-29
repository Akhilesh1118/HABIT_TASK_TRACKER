import React, { useState, useMemo, useCallback, useEffect, useRef } from 'react';
import {
  BookOpen,
  Plus,
  ChevronDown,
  ChevronRight,
  Sparkles,
  ArrowUp,
  ArrowDown,
  Edit2,
  Trash2,
  AlertCircle,
  Upload,
  Loader2,
  RefreshCw,
  GripVertical,
  Search,
  X,
  CheckCircle2,
  FilePlus2,
} from 'lucide-react';
import type {
  SyllabusPlan,
  SyllabusSubject,
  SyllabusChapter,
  SyllabusTopic,
  TopicStatus,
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
import { SyllabusHeader } from './SyllabusHeader';
import { SyllabusOverviewSection } from './SyllabusOverviewSection';
import { SyllabusFilterBar } from './SyllabusFilterBar';
import { SyllabusSubjectNav } from './SyllabusSubjectNav';
import { SyllabusTopicRow } from './SyllabusTopicRow';
import {
  computeRevisionOverview,
  filterAndSortSubjects,
  findLinkedRevision,
  getTopicOrderKey,
  hasActiveSyllabusFilters,
  loadTopicOrderPreferences,
  reorderTopicsInList,
  saveTopicOrderPreferences,
  type RevisionDueFilter,
  type SyllabusFilterState,
  type TopicOrderPreferences,
} from './syllabusViewHelpers';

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

const DEFAULT_FILTERS: SyllabusFilterState = {
  searchQuery: '',
  subjectId: 'all',
  chapterId: 'all',
  status: 'all',
  difficulty: 'all',
  revisionDue: 'all',
  sortBy: 'order',
};

export const SyllabusDashboard: React.FC<SyllabusDashboardProps> = React.memo(({
  todayDate,
  onStartFocusForTopic,
  onScheduleTopicAsTask,
  refreshTrigger,
  onDataChanged,
  onOpenRevisionModal,
  onOpenMockTestModal,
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
  const [isOverviewCollapsed, setIsOverviewCollapsed] = useState(false);
  const [activeNavSubjectId, setActiveNavSubjectId] = useState<string | null>(null);

  const [pendingConfirm, setPendingConfirm] = useState<{
    title: string;
    description: string;
    confirmLabel: string;
    onConfirm: () => void;
  } | null>(null);

  // Unified search / filter / sort state
  const [filters, setFilters] = useState<SyllabusFilterState>(DEFAULT_FILTERS);

  // Accordion states
  const [expandedSubjects, setExpandedSubjects] = useState<Record<string, boolean>>({});
  const [expandedChapters, setExpandedChapters] = useState<Record<string, boolean>>({});
  const [expandedNotes, setExpandedNotes] = useState<Record<string, boolean>>({});

  // Bulk topic selection
  const [selectedTopicIds, setSelectedTopicIds] = useState<string[]>([]);

  // Inline quick-add topic state per chapter
  const [quickAddDrafts, setQuickAddDrafts] = useState<Record<string, string>>({});
  const [quickAddBusyChapterId, setQuickAddBusyChapterId] = useState<string | null>(null);
  const [quickAddErrors, setQuickAddErrors] = useState<Record<string, string>>({});

  // Local topic ordering preferences (survives reloads without altering DB schema)
  const [topicOrderPrefs, setTopicOrderPrefs] = useState<TopicOrderPreferences>(() =>
    loadTopicOrderPreferences()
  );

  // Drag-and-drop state for chapters (persisted to server via reorderChapters)
  const [draggingChapter, setDraggingChapter] = useState<{
    subjectId: string;
    chapterId: string;
  } | null>(null);
  const [dragOverChapterId, setDragOverChapterId] = useState<string | null>(null);

  // Drag-and-drop state for topics inside a chapter
  const [draggingTopic, setDraggingTopic] = useState<{
    chapterId: string;
    topicId: string;
  } | null>(null);
  const [dragOverTopicId, setDragOverTopicId] = useState<string | null>(null);

  // Modals state
  const [isPlanModalOpen, setIsPlanModalOpen] = useState(false);
  const [editingPlan, setEditingPlan] = useState<SyllabusPlan | null>(null);

  const [isSubjectModalOpen, setIsSubjectModalOpen] = useState(false);
  const [editingSubject, setEditingSubject] = useState<SyllabusSubject | null>(null);

  const [isChapterModalOpen, setIsChapterModalOpen] = useState(false);
  const [editingChapter, setEditingChapter] = useState<{
    chapter: SyllabusChapter | null;
    subjectId: string;
    subjectName: string;
  } | null>(null);

  const [isTopicModalOpen, setIsTopicModalOpen] = useState(false);
  const [editingTopic, setEditingTopic] = useState<{
    topic: SyllabusTopic | null;
    subjectId: string;
    chapterId: string;
    chapterName: string;
  } | null>(null);

  const [scheduleTopicTarget, setScheduleTopicTarget] = useState<{
    topic: SyllabusTopic;
    subjectName: string;
  } | null>(null);
  const [isAnalyticsOpen, setIsAnalyticsOpen] = useState(false);
  const [isTemplateModalOpen, setIsTemplateModalOpen] = useState(false);
  const [isImportModalOpen, setIsImportModalOpen] = useState(false);

  const filterAnchorRef = useRef<HTMLDivElement | null>(null);
  const revisionToastTimerRef = useRef<ReturnType<typeof setTimeout> | null>(null);

  // Deterministic active plan selection
  const currentPlan = useMemo(() => {
    return selectActiveSyllabusPlan(
      plans,
      activePlanId || storageService.getPreferredSyllabusPlanId()
    );
  }, [plans, activePlanId]);

  const handleSelectActivePlan = useCallback((planId: string) => {
    setActivePlanId(planId);
    setSelectedTopicIds([]);
    setFilters(DEFAULT_FILTERS);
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
  useEffect(() => {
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
      const count =
        typeof detail?.count === 'number'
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
      setSelectedTopicIds([]);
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

  useEffect(() => {
    if (refreshTrigger !== undefined) {
      syncPlansFromStorage();
    }
  }, [refreshTrigger, syncPlansFromStorage]);

  useEffect(() => {
    return () => {
      if (revisionToastTimerRef.current) {
        clearTimeout(revisionToastTimerRef.current);
      }
    };
  }, []);

  // Initialize default expansion once per plan
  useEffect(() => {
    if (currentPlan && Object.keys(expandedSubjects).length === 0) {
      const initialSubs: Record<string, boolean> = {};
      const initialChaps: Record<string, boolean> = {};
      currentPlan.subjects?.forEach((s, idx) => {
        initialSubs[s.id] = idx === 0 || idx === 1;
        s.chapters?.forEach((c, cIdx) => {
          initialChaps[c.id] = cIdx === 0;
        });
      });
      setExpandedSubjects(initialSubs);
      setExpandedChapters(initialChaps);
      if (currentPlan.subjects?.[0]) {
        setActiveNavSubjectId(currentPlan.subjects[0].id);
      }
    }
  }, [currentPlan, expandedSubjects]);

  const stats = useMemo(() => calculateSyllabusStats(currentPlan), [currentPlan]);

  const todayPlanned = useMemo(
    () => getTodayPlannedTopics(currentPlan, todayDate),
    [currentPlan, todayDate]
  );

  const revisionSchedules = useMemo(() => {
    void syncRevisionNonce;
    return storageService.getRevisionSchedules();
  }, [syncRevisionNonce]);

  const revisionsDueTodayCount = useMemo(() => {
    void syncRevisionNonce;
    return storageService.getRevisionsDueTodayCount(todayDate);
  }, [todayDate, syncRevisionNonce]);

  const revisionOverview = useMemo(
    () => computeRevisionOverview(currentPlan, revisionSchedules, todayDate),
    [currentPlan, revisionSchedules, todayDate]
  );

  const examPace = useMemo(() => {
    void syncRevisionNonce;
    const mockTests = storageService.getMockTests();
    return calculateExamCountdownAndPace(currentPlan, todayDate, mockTests);
  }, [currentPlan, todayDate, syncRevisionNonce]);

  const isFiltered = useMemo(() => hasActiveSyllabusFilters(filters), [filters]);

  const filteredSubjects = useMemo(() => {
    if (!currentPlan) return [];
    return filterAndSortSubjects(
      currentPlan.subjects || [],
      currentPlan.id,
      filters,
      revisionSchedules,
      todayDate,
      topicOrderPrefs
    );
  }, [currentPlan, filters, revisionSchedules, todayDate, topicOrderPrefs]);

  const matchedTopicCount = useMemo(() => {
    let total = 0;
    for (const sub of filteredSubjects) {
      for (const ch of sub.chapters || []) {
        total += (ch.topics || []).length;
      }
    }
    return total;
  }, [filteredSubjects]);

  const refreshPlans = useCallback(() => {
    const updated = storageService.getSyllabusPlans();
    setPlans(updated);
    setSyncRevisionNonce((n) => n + 1);
    onDataChanged?.();
  }, [onDataChanged]);

  const showRevisionFeedback = useCallback((msg: string) => {
    setRevisionToast(msg);
    if (revisionToastTimerRef.current) {
      clearTimeout(revisionToastTimerRef.current);
    }
    revisionToastTimerRef.current = setTimeout(() => {
      setRevisionToast((prev) => (prev === msg ? null : prev));
      revisionToastTimerRef.current = null;
    }, 4500);
  }, []);

  const handleChangeFilters = useCallback((patch: Partial<SyllabusFilterState>) => {
    setFilters((prev) => ({ ...prev, ...patch }));
  }, []);

  const handleResetFilters = useCallback(() => {
    setFilters(DEFAULT_FILTERS);
  }, []);

  const handleJumpToSubject = useCallback((subjectId: string) => {
    setActiveNavSubjectId(subjectId);
    setExpandedSubjects((prev) => ({ ...prev, [subjectId]: true }));
    if (filters.subjectId !== 'all' && filters.subjectId !== subjectId) {
      setFilters((prev) => ({ ...prev, subjectId: 'all', chapterId: 'all' }));
    }
    if (typeof window !== 'undefined') {
      window.setTimeout(() => {
        const el = document.getElementById(`syllabus-subject-${subjectId}`);
        if (el && typeof el.scrollIntoView === 'function') {
          el.scrollIntoView({ behavior: 'smooth', block: 'start' });
        }
      }, 40);
    }
  }, [filters.subjectId]);

  const handleFilterByRevisionDue = useCallback((revisionDue: RevisionDueFilter) => {
    setFilters((prev) => ({
      ...prev,
      revisionDue: prev.revisionDue === revisionDue ? 'all' : revisionDue,
    }));
    if (typeof window !== 'undefined' && filterAnchorRef.current) {
      filterAnchorRef.current.scrollIntoView({ behavior: 'smooth', block: 'start' });
    }
  }, []);

  const handleExpandAll = useCallback(() => {
    if (!currentPlan) return;
    const nextSubs: Record<string, boolean> = {};
    const nextChaps: Record<string, boolean> = {};
    for (const sub of currentPlan.subjects || []) {
      nextSubs[sub.id] = true;
      for (const ch of sub.chapters || []) {
        nextChaps[ch.id] = true;
      }
    }
    setExpandedSubjects(nextSubs);
    setExpandedChapters(nextChaps);
  }, [currentPlan]);

  const handleCollapseAll = useCallback(() => {
    if (!currentPlan) return;
    const nextSubs: Record<string, boolean> = {};
    for (const sub of currentPlan.subjects || []) {
      nextSubs[sub.id] = false;
    }
    setExpandedSubjects(nextSubs);
  }, [currentPlan]);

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

  // Accordion toggles
  const toggleSubject = (subId: string, currentlyExpanded: boolean) => {
    setExpandedSubjects((prev) => ({ ...prev, [subId]: !currentlyExpanded }));
  };

  const toggleChapter = (chapId: string, currentlyExpanded: boolean) => {
    setExpandedChapters((prev) => ({ ...prev, [chapId]: !currentlyExpanded }));
  };

  const toggleNotes = useCallback((topicId: string) => {
    setExpandedNotes((prev) => ({ ...prev, [topicId]: !prev[topicId] }));
  }, []);

  // Plan actions
  const handleSavePlan = (planData: Partial<SyllabusPlan> & { title: string }) => {
    const saved = storageService.saveSyllabusPlan(planData);
    refreshPlans();
    handleSelectActivePlan(saved.id);
  };

  // Subject actions
  const handleSaveSubject = (data: Partial<SyllabusSubject> & { name: string }) => {
    if (!currentPlan) return;
    if (data.id) {
      storageService.updateSubject(currentPlan.id, data.id, data);
    } else {
      const created = storageService.addSubjectToPlan(currentPlan.id, data);
      if (created) {
        setExpandedSubjects((prev) => ({ ...prev, [created.id]: true }));
        setActiveNavSubjectId(created.id);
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
  const handleSaveChapter = (data: Partial<SyllabusChapter> & { name: string }) => {
    if (!currentPlan || !editingChapter) return;
    if (data.id) {
      storageService.updateChapter(currentPlan.id, editingChapter.subjectId, data.id, data);
    } else {
      const created = storageService.addChapterToSubject(
        currentPlan.id,
        editingChapter.subjectId,
        data
      );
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
        const { changed, chapterIds } = moveChapterToIndex(
          chapters,
          draggingChapter.chapterId,
          targetIndex
        );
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

  // Topic drag-and-drop reorder within a chapter (local preference, zero schema changes)
  const handleDropTopic = (chapterId: string, currentTopics: SyllabusTopic[], targetTopicId: string) => {
    if (!currentPlan || !draggingTopic) {
      setDraggingTopic(null);
      setDragOverTopicId(null);
      return;
    }
    if (draggingTopic.chapterId !== chapterId || draggingTopic.topicId === targetTopicId) {
      setDraggingTopic(null);
      setDragOverTopicId(null);
      return;
    }

    const reordered = reorderTopicsInList(currentTopics, draggingTopic.topicId, targetTopicId);
    const key = getTopicOrderKey(currentPlan.id, chapterId);
    setTopicOrderPrefs((prev) => {
      const next = { ...prev, [key]: reordered.map((t) => t.id) };
      saveTopicOrderPreferences(next);
      return next;
    });
    setDraggingTopic(null);
    setDragOverTopicId(null);
  };

  // Topic actions
  const handleSaveTopic = async (
    data: Partial<SyllabusTopic> & { name: string }
  ): Promise<{ success: boolean; error?: string | null }> => {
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

  const handleQuickAddTopic = async (
    e: React.FormEvent,
    subjectId: string,
    chapterId: string
  ) => {
    e.preventDefault();
    if (!currentPlan) return;
    const raw = (quickAddDrafts[chapterId] || '').trim();
    if (!raw || quickAddBusyChapterId === chapterId) return;

    setQuickAddBusyChapterId(chapterId);
    setQuickAddErrors((prev) => ({ ...prev, [chapterId]: '' }));
    try {
      const result = await storageService.addTopicToChapterAsync(
        currentPlan.id,
        subjectId,
        chapterId,
        {
          name: raw,
          status: 'not_started',
          difficulty: 'medium',
        }
      );
      if (!result.success) {
        setQuickAddErrors((prev) => ({
          ...prev,
          [chapterId]: result.error || 'Could not add topic. Please try again.',
        }));
        return;
      }
      setQuickAddDrafts((prev) => ({ ...prev, [chapterId]: '' }));
      setExpandedChapters((prev) => ({ ...prev, [chapterId]: true }));
      refreshPlans();
    } finally {
      setQuickAddBusyChapterId(null);
    }
  };

  const handleInlineRenameTopic = async (
    subjectId: string,
    chapterId: string,
    topicId: string,
    newName: string
  ): Promise<boolean> => {
    if (!currentPlan) return false;
    const result = await storageService.updateTopicAsync(
      currentPlan.id,
      subjectId,
      chapterId,
      topicId,
      { name: newName }
    );
    if (!result.success) {
      showRevisionFeedback(result.error || 'Could not rename topic.');
      return false;
    }
    refreshPlans();
    return true;
  };

  const handleDeleteTopic = (subId: string, chapId: string, topId: string, topName: string) => {
    if (!currentPlan) return;
    setPendingConfirm({
      title: `Delete topic "${topName}"?`,
      description: `Remove "${topName}" from this chapter.`,
      confirmLabel: 'Delete Topic',
      onConfirm: () => {
        storageService.deleteTopic(currentPlan.id, subId, chapId, topId);
        setSelectedTopicIds((prev) => prev.filter((id) => id !== topId));
        refreshPlans();
      },
    });
  };

  const handleUpdateTopicStatus = (
    subId: string,
    chapId: string,
    topId: string,
    newStatus: TopicStatus
  ) => {
    if (!currentPlan) return;
    const prevTopic = currentPlan.subjects
      ?.find((s) => s.id === subId)
      ?.chapters?.find((c) => c.id === chapId)
      ?.topics?.find((t) => t.id === topId);
    const prevGlobalStreak = storageService.calculateStats(todayDate).currentStreak;
    const updated = storageService.updateTopic(currentPlan.id, subId, chapId, topId, {
      status: newStatus,
    });
    refreshPlans();
    if (newStatus === 'completed' && prevTopic?.status !== 'completed' && updated) {
      const newGlobalStreak = storageService.calculateStats(todayDate).currentStreak;
      const unlockedMilestone = storageService.evaluateAndPersistGlobalStreakMilestone(
        prevGlobalStreak,
        newGlobalStreak
      );
      if (unlockedMilestone && typeof window !== 'undefined') {
        window.dispatchEvent(
          new CustomEvent('habits:global_milestone_unlocked', { detail: unlockedMilestone })
        );
      }
      showRevisionFeedback(
        `Completed "${updated.name}" — Spaced Revision schedule queued (Next: ${updated.nextRevisionDate || 'Day +1'}).`
      );
    }
  };

  // Bulk selection helpers
  const handleToggleSelectTopic = useCallback((topicId: string) => {
    setSelectedTopicIds((prev) =>
      prev.includes(topicId) ? prev.filter((id) => id !== topicId) : [...prev, topicId]
    );
  }, []);

  const handleToggleSelectChapterTopics = useCallback((topicIds: string[]) => {
    if (topicIds.length === 0) return;
    setSelectedTopicIds((prev) => {
      const allSelected = topicIds.every((id) => prev.includes(id));
      if (allSelected) {
        return prev.filter((id) => !topicIds.includes(id));
      }
      const next = new Set(prev);
      for (const id of topicIds) next.add(id);
      return Array.from(next);
    });
  }, []);

  const handleBulkUpdateStatus = useCallback(
    (newStatus: TopicStatus) => {
      if (!currentPlan || selectedTopicIds.length === 0) return;
      const targetSet = new Set(selectedTopicIds);
      const prevGlobalStreak =
        newStatus === 'completed' ? storageService.calculateStats(todayDate).currentStreak : 0;
      let newlyCompleted = 0;
      let updatedCount = 0;

      for (const sub of currentPlan.subjects || []) {
        for (const ch of sub.chapters || []) {
          for (const top of ch.topics || []) {
            if (!targetSet.has(top.id)) continue;
            if (top.status === newStatus) continue;
            const res = storageService.updateTopic(currentPlan.id, sub.id, ch.id, top.id, {
              status: newStatus,
            });
            if (res) {
              updatedCount += 1;
              if (newStatus === 'completed' && top.status !== 'completed') {
                newlyCompleted += 1;
              }
            }
          }
        }
      }

      setSelectedTopicIds([]);
      if (updatedCount > 0) {
        refreshPlans();
        if (newlyCompleted > 0) {
          const newGlobalStreak = storageService.calculateStats(todayDate).currentStreak;
          const unlockedMilestone = storageService.evaluateAndPersistGlobalStreakMilestone(
            prevGlobalStreak,
            newGlobalStreak
          );
          if (unlockedMilestone && typeof window !== 'undefined') {
            window.dispatchEvent(
              new CustomEvent('habits:global_milestone_unlocked', { detail: unlockedMilestone })
            );
          }
        }
        const statusLabel = newStatus.replace(/_/g, ' ');
        showRevisionFeedback(
          `Updated ${updatedCount} ${updatedCount === 1 ? 'topic' : 'topics'} to ${statusLabel}.`
        );
      }
    },
    [currentPlan, selectedTopicIds, todayDate, refreshPlans, showRevisionFeedback]
  );

  const handleQueueSpacedRevision = (subjectName: string, topic: SyllabusTopic) => {
    if (!currentPlan) return;
    const schedule = storageService.ensureRevisionScheduleForSyllabusTopic(
      currentPlan.id,
      subjectName,
      topic
    );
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
    const result = await storageService.cloneTemplateIntoPlanAsync(
      templateId,
      customTitle,
      options
    );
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
          error:
            'Could not sync pending revision tasks yet. Your changes remain saved locally for retry.',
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

  return (
    <div className="space-y-4 sm:space-y-5 pb-16 animate-in fade-in duration-300">
      {/* Header */}
      <SyllabusHeader
        plans={plans}
        currentPlan={currentPlan}
        onSelectPlan={handleSelectActivePlan}
        onOpenNewPlan={() => {
          setEditingPlan(null);
          setIsPlanModalOpen(true);
        }}
        onOpenEditPlan={() => {
          if (!currentPlan) return;
          setEditingPlan(currentPlan);
          setIsPlanModalOpen(true);
        }}
        onOpenTemplates={() => setIsTemplateModalOpen(true)}
        onOpenImport={() => setIsImportModalOpen(true)}
        onOpenAnalytics={() => setIsAnalyticsOpen(true)}
        onOpenAddSubject={() => {
          setEditingSubject(null);
          setIsSubjectModalOpen(true);
        }}
      />

      {/* Feedback Toast */}
      {revisionToast && (
        <div
          role="status"
          className="px-4 py-2.5 rounded-xl bg-emerald-50 dark:bg-emerald-950/40 border border-emerald-200 dark:border-emerald-800/80 text-xs font-medium text-emerald-800 dark:text-emerald-200 flex items-center justify-between gap-2"
        >
          <span className="inline-flex items-center gap-2 min-w-0">
            <CheckCircle2 className="w-4 h-4 text-emerald-600 dark:text-emerald-400 shrink-0" />
            <span>{revisionToast}</span>
          </span>
          <button
            type="button"
            onClick={() => setRevisionToast(null)}
            aria-label="Dismiss notification"
            className="p-1 text-emerald-600 hover:text-emerald-900 dark:text-emerald-400 dark:hover:text-emerald-100 cursor-pointer shrink-0"
          >
            <X className="w-3.5 h-3.5" />
          </button>
        </div>
      )}

      {/* Mutation / Sync Error Banner */}
      {mutationError && (
        <div
          role="alert"
          className="px-4 py-3 rounded-xl bg-rose-50 dark:bg-rose-950/40 border border-rose-200 dark:border-rose-800/80 text-xs text-rose-800 dark:text-rose-200 flex flex-col sm:flex-row sm:items-center justify-between gap-2.5"
        >
          <div className="flex items-start gap-2 min-w-0">
            <AlertCircle className="w-4 h-4 text-rose-600 dark:text-rose-400 shrink-0 mt-0.5" />
            <div className="min-w-0">
              <div className="font-semibold">
                {mutationError.rolledBack
                  ? 'Syllabus change could not be saved and was reverted'
                  : 'Syllabus sync issue'}
              </div>
              <div className="text-rose-700 dark:text-rose-300 mt-0.5 break-words">
                {mutationError.error}
              </div>
            </div>
          </div>
          <div className="flex items-center gap-2 shrink-0">
            {mutationError.retryable && pendingSyllabusOpsCount > 0 && (
              <button
                type="button"
                onClick={() => void handleRetryPendingSync()}
                disabled={isRetryingPendingSync}
                className="min-h-[34px] px-3 rounded-lg text-xs font-semibold bg-rose-600 hover:bg-rose-700 text-white disabled:opacity-60 inline-flex items-center gap-1.5 cursor-pointer"
              >
                {isRetryingPendingSync ? (
                  <Loader2 className="w-3.5 h-3.5 animate-spin" />
                ) : (
                  <RefreshCw className="w-3.5 h-3.5" />
                )}
                <span>Retry Sync</span>
              </button>
            )}
            <button
              type="button"
              onClick={() => setMutationError(null)}
              className="min-h-[34px] px-2.5 rounded-lg text-xs font-medium text-rose-700 dark:text-rose-300 hover:bg-rose-100 dark:hover:bg-rose-900/40 cursor-pointer"
            >
              Dismiss
            </button>
          </div>
        </div>
      )}

      {/* Pending Offline Sync Banner */}
      {!mutationError && pendingSyllabusOpsCount > 0 && (
        <div
          role="status"
          className="px-4 py-2.5 rounded-xl bg-amber-50 dark:bg-amber-950/30 border border-amber-200 dark:border-amber-800/70 text-xs text-amber-800 dark:text-amber-200 flex flex-wrap items-center justify-between gap-2"
        >
          <span>
            {pendingSyllabusOpsCount} syllabus{' '}
            {pendingSyllabusOpsCount === 1 ? 'change is' : 'changes are'} waiting to sync with your
            account.
          </span>
          <button
            type="button"
            onClick={() => void handleRetryPendingSync()}
            disabled={isRetryingPendingSync}
            className="min-h-[32px] px-3 rounded-lg text-xs font-semibold bg-amber-600 hover:bg-amber-700 text-white disabled:opacity-60 inline-flex items-center gap-1.5 cursor-pointer"
          >
            {isRetryingPendingSync ? (
              <Loader2 className="w-3 h-3 animate-spin" />
            ) : (
              <RefreshCw className="w-3 h-3" />
            )}
            <span>Sync Now</span>
          </button>
        </div>
      )}

      {/* Initial Loading State */}
      {!currentPlan &&
      (syllabusLoadState.status === 'idle' || syllabusLoadState.status === 'loading') ? (
        <div className="rounded-2xl bg-white dark:bg-stone-900 border border-stone-200/80 dark:border-stone-800 px-6 py-16 text-center">
          <Loader2 className="w-8 h-8 animate-spin text-emerald-600 dark:text-emerald-400 mx-auto mb-3" />
          <h2 className="text-sm font-semibold text-stone-900 dark:text-stone-100">
            Loading your syllabus plans...
          </h2>
          <p className="text-xs text-stone-500 dark:text-stone-400 mt-1">
            Syncing subjects, chapters, topics, and revisions from your account.
          </p>
        </div>
      ) : !currentPlan && syllabusLoadState.status === 'error' ? (
        <div className="rounded-2xl bg-white dark:bg-stone-900 border border-rose-200 dark:border-rose-800/80 px-6 py-14 text-center">
          <AlertCircle className="w-8 h-8 text-rose-500 mx-auto mb-3" />
          <h2 className="text-sm font-semibold text-stone-900 dark:text-stone-100">
            Could not load syllabus from your account
          </h2>
          <p className="text-xs text-stone-500 dark:text-stone-400 max-w-md mx-auto mt-1">
            {syllabusLoadState.error || 'Please check your connection and try again.'}
          </p>
          <button
            type="button"
            onClick={() => void storageService.syncSyllabusFromServer({ force: true })}
            className="mt-4 min-h-[40px] px-4 py-2 rounded-lg text-xs font-semibold bg-emerald-600 hover:bg-emerald-700 text-white inline-flex items-center gap-1.5 cursor-pointer"
          >
            <RefreshCw className="w-3.5 h-3.5" />
            <span>Retry Loading</span>
          </button>
        </div>
      ) : !currentPlan ? (
        <div className="rounded-2xl bg-white dark:bg-stone-900 border border-dashed border-stone-300 dark:border-stone-700 px-6 py-16 text-center">
          <div className="w-12 h-12 rounded-2xl bg-emerald-50 dark:bg-emerald-950/60 text-emerald-600 dark:text-emerald-400 flex items-center justify-center mx-auto mb-3">
            <BookOpen className="w-6 h-6" />
          </div>
          <h2 className="text-base font-semibold text-stone-900 dark:text-stone-100">
            No syllabus plans yet
          </h2>
          <p className="text-xs sm:text-sm text-stone-500 dark:text-stone-400 max-w-md mx-auto mt-1">
            Create a custom curriculum, import JSON, or start from an exam preparation template.
          </p>
          <div className="mt-5 flex flex-wrap items-center justify-center gap-2">
            <button
              type="button"
              onClick={() => {
                setEditingPlan(null);
                setIsPlanModalOpen(true);
              }}
              className="min-h-[40px] px-4 py-2 rounded-lg text-xs font-semibold bg-emerald-600 hover:bg-emerald-700 text-white inline-flex items-center gap-1.5 cursor-pointer"
            >
              <Plus className="w-3.5 h-3.5" />
              <span>Create Plan</span>
            </button>
            <button
              type="button"
              onClick={() => setIsTemplateModalOpen(true)}
              className="min-h-[40px] px-4 py-2 rounded-lg text-xs font-medium bg-stone-100 dark:bg-stone-800 hover:bg-stone-200 dark:hover:bg-stone-700 text-stone-800 dark:text-stone-100 inline-flex items-center gap-1.5 cursor-pointer"
            >
              <Sparkles className="w-3.5 h-3.5" />
              <span>Browse Templates</span>
            </button>
            <button
              type="button"
              onClick={() => setIsImportModalOpen(true)}
              className="min-h-[40px] px-4 py-2 rounded-lg text-xs font-medium bg-stone-100 dark:bg-stone-800 hover:bg-stone-200 dark:hover:bg-stone-700 text-stone-800 dark:text-stone-100 inline-flex items-center gap-1.5 cursor-pointer"
            >
              <Upload className="w-3.5 h-3.5" />
              <span>Import JSON</span>
            </button>
          </div>
        </div>
      ) : (
        <>
          {/* Unified Collapsible Overview + Exam Prep + Subject Progress + Revision Tracker + Today's Plan */}
          <SyllabusOverviewSection
            currentPlan={currentPlan}
            stats={stats}
            examPace={examPace}
            revisionOverview={revisionOverview}
            revisionsDueTodayCount={revisionsDueTodayCount}
            todayPlanned={todayPlanned}
            isCollapsed={isOverviewCollapsed}
            onToggleCollapse={() => setIsOverviewCollapsed((v) => !v)}
            isEditingExamDate={isEditingExamDate}
            inlineExamDate={inlineExamDate}
            onStartEditExamDate={() => {
              setInlineExamDate(currentPlan.examDate || '');
              setIsEditingExamDate(true);
            }}
            onChangeInlineExamDate={setInlineExamDate}
            onSaveInlineExamDate={handleSaveInlineExamDate}
            onCancelEditExamDate={() => setIsEditingExamDate(false)}
            onJumpToSubject={handleJumpToSubject}
            onFilterByRevisionDue={handleFilterByRevisionDue}
            onOpenRevisionModal={onOpenRevisionModal}
            onOpenMockTestModal={onOpenMockTestModal}
            onStartFocusForTopic={onStartFocusForTopic}
            onUpdateTopicStatus={handleUpdateTopicStatus}
          />

          {/* Main Curriculum Workspace: Sticky Subject Rail + Filterable Hierarchy */}
          <div className="flex flex-col lg:flex-row gap-4 lg:gap-5 items-stretch lg:items-start">
            <SyllabusSubjectNav
              subjects={currentPlan.subjects || []}
              activeSubjectId={activeNavSubjectId}
              onJumpToSubject={handleJumpToSubject}
              onExpandAll={handleExpandAll}
              onCollapseAll={handleCollapseAll}
            />

            <div className="flex-1 min-w-0 space-y-3.5" ref={filterAnchorRef}>
              {/* Filter, Search, Sort & Bulk Action Bar */}
              <SyllabusFilterBar
                subjects={currentPlan.subjects || []}
                filters={filters}
                onChangeFilters={handleChangeFilters}
                onResetFilters={handleResetFilters}
                matchedTopicCount={matchedTopicCount}
                selectedTopicIds={selectedTopicIds}
                onClearSelection={() => setSelectedTopicIds([])}
                onBulkUpdateStatus={handleBulkUpdateStatus}
              />

              {/* Subjects / Chapters / Topics Accordion */}
              {(currentPlan.subjects || []).length === 0 ? (
                <div className="rounded-2xl bg-white dark:bg-stone-900 border border-dashed border-stone-300 dark:border-stone-700 px-6 py-12 text-center">
                  <p className="text-sm font-medium text-stone-800 dark:text-stone-200">
                    Start building your syllabus
                  </p>
                  <p className="text-xs text-stone-500 dark:text-stone-400 mt-1">
                    Add your first subject to organize chapters, topics, and spaced revisions.
                  </p>
                  <button
                    type="button"
                    onClick={() => {
                      setEditingSubject(null);
                      setIsSubjectModalOpen(true);
                    }}
                    className="mt-4 min-h-[40px] px-4 py-2 rounded-lg text-xs font-semibold bg-emerald-600 hover:bg-emerald-700 text-white inline-flex items-center gap-1.5 cursor-pointer"
                  >
                    <Plus className="w-3.5 h-3.5" />
                    <span>Add First Subject</span>
                  </button>
                </div>
              ) : filteredSubjects.length === 0 ? (
                <div className="rounded-2xl bg-white dark:bg-stone-900 border border-stone-200/80 dark:border-stone-800 px-6 py-12 text-center">
                  <Search className="w-6 h-6 text-stone-400 mx-auto mb-2" />
                  <p className="text-sm font-medium text-stone-800 dark:text-stone-200">
                    No matching topics found
                  </p>
                  <p className="text-xs text-stone-500 dark:text-stone-400 mt-1">
                    Try adjusting your search query, status, difficulty, or revision filters.
                  </p>
                  <button
                    type="button"
                    onClick={handleResetFilters}
                    className="mt-3 min-h-[36px] px-3.5 py-1.5 rounded-lg text-xs font-medium bg-stone-100 dark:bg-stone-800 hover:bg-stone-200 dark:hover:bg-stone-700 text-stone-800 dark:text-stone-200 cursor-pointer"
                  >
                    Clear All Filters
                  </button>
                </div>
              ) : (
                <div className="space-y-3">
                  {filteredSubjects.map((subject, subIndex) => {
                    const isSubExpanded =
                      isFiltered ||
                      (expandedSubjects[subject.id] !== undefined
                        ? expandedSubjects[subject.id]
                        : subIndex === 0 || subIndex === 1);

                    // Compute subject completion stats from the real subject record
                    const fullSubject =
                      (currentPlan.subjects || []).find((s) => s.id === subject.id) || subject;
                    let subTotal = 0;
                    let subCompleted = 0;
                    for (const ch of fullSubject.chapters || []) {
                      for (const top of ch.topics || []) {
                        subTotal += 1;
                        if (top.status === 'completed') subCompleted += 1;
                      }
                    }
                    const subPct = subTotal > 0 ? Math.round((subCompleted / subTotal) * 100) : 0;
                    const totalSubjectChapters = (fullSubject.chapters || []).length;

                    const canReorderSubjects = !isFiltered;
                    const canReorderChapters = !isFiltered;
                    const canDragTopics = !isFiltered && filters.sortBy === 'order';

                    return (
                      <section
                        key={subject.id}
                        id={`syllabus-subject-${subject.id}`}
                        className="scroll-mt-24 rounded-2xl bg-white dark:bg-stone-900 border border-stone-200/80 dark:border-stone-800 overflow-hidden"
                      >
                        {/* Subject Header */}
                        <div className="px-4 py-3.5 sm:px-5 flex flex-col sm:flex-row sm:items-center justify-between gap-3 bg-stone-50/60 dark:bg-stone-900/60 border-b border-stone-100 dark:border-stone-800">
                          <div className="flex items-start gap-2.5 min-w-0 flex-1">
                            <button
                              type="button"
                              onClick={() => toggleSubject(subject.id, isSubExpanded)}
                              aria-expanded={isSubExpanded}
                              aria-label={`${isSubExpanded ? 'Collapse' : 'Expand'} subject ${subject.name}`}
                              className="mt-0.5 p-1 rounded-md text-stone-400 hover:text-stone-700 dark:hover:text-stone-200 hover:bg-stone-200/60 dark:hover:bg-stone-800 transition-colors cursor-pointer shrink-0"
                            >
                              {isSubExpanded ? (
                                <ChevronDown className="w-4 h-4" />
                              ) : (
                                <ChevronRight className="w-4 h-4" />
                              )}
                            </button>

                            <div className="min-w-0 flex-1">
                              <div className="flex flex-wrap items-center gap-x-2 gap-y-0.5">
                                <span className="text-base shrink-0" aria-hidden="true">
                                  {subject.icon || '📘'}
                                </span>
                                <h3
                                  onClick={() => toggleSubject(subject.id, isSubExpanded)}
                                  className="text-sm sm:text-base font-semibold text-stone-900 dark:text-stone-50 truncate cursor-pointer"
                                >
                                  {subject.name}
                                </h3>
                                <span className="text-[11px] text-stone-500 dark:text-stone-400 tabular-nums">
                                  {totalSubjectChapters}{' '}
                                  {totalSubjectChapters === 1 ? 'chapter' : 'chapters'}
                                </span>
                              </div>

                              {/* Progress Bar + Counts */}
                              <div className="mt-2 flex items-center gap-2.5 max-w-md">
                                <div
                                  className="flex-1 h-1.5 rounded-full bg-stone-200/80 dark:bg-stone-800 overflow-hidden"
                                  role="progressbar"
                                  aria-valuenow={subPct}
                                  aria-valuemin={0}
                                  aria-valuemax={100}
                                  aria-label={`${subject.name} completion`}
                                >
                                  <div
                                    className="h-full rounded-full transition-all duration-500"
                                    style={{
                                      width: `${subPct}%`,
                                      backgroundColor: subject.color || '#10b981',
                                    }}
                                  />
                                </div>
                                <span className="text-[11px] text-stone-600 dark:text-stone-300 tabular-nums whitespace-nowrap shrink-0">
                                  {subCompleted}/{subTotal} · {subPct}%
                                </span>
                              </div>
                            </div>
                          </div>

                          {/* Subject Actions */}
                          <div className="flex flex-wrap items-center gap-1 shrink-0 pl-7 sm:pl-0">
                            <button
                              type="button"
                              onClick={() => {
                                setEditingChapter({
                                  chapter: null,
                                  subjectId: subject.id,
                                  subjectName: subject.name,
                                });
                                setIsChapterModalOpen(true);
                              }}
                              className="min-h-[34px] px-2.5 rounded-lg text-xs font-medium bg-white dark:bg-stone-800 border border-stone-200 dark:border-stone-700 text-stone-700 dark:text-stone-200 hover:border-emerald-400 hover:text-emerald-700 dark:hover:text-emerald-300 transition-colors inline-flex items-center gap-1 whitespace-nowrap cursor-pointer"
                            >
                              <Plus className="w-3.5 h-3.5" />
                              <span>Chapter</span>
                            </button>

                            {canReorderSubjects && (
                              <>
                                <button
                                  type="button"
                                  onClick={() => handleMoveSubject(subject.id, 'up')}
                                  disabled={subIndex === 0}
                                  title="Move subject up"
                                  aria-label={`Move subject ${subject.name} up`}
                                  className="min-w-[34px] min-h-[34px] rounded-lg flex items-center justify-center text-stone-400 hover:text-stone-700 dark:hover:text-stone-200 hover:bg-stone-200/60 dark:hover:bg-stone-800 disabled:opacity-30 disabled:cursor-not-allowed cursor-pointer"
                                >
                                  <ArrowUp className="w-3.5 h-3.5" />
                                </button>
                                <button
                                  type="button"
                                  onClick={() => handleMoveSubject(subject.id, 'down')}
                                  disabled={subIndex === filteredSubjects.length - 1}
                                  title="Move subject down"
                                  aria-label={`Move subject ${subject.name} down`}
                                  className="min-w-[34px] min-h-[34px] rounded-lg flex items-center justify-center text-stone-400 hover:text-stone-700 dark:hover:text-stone-200 hover:bg-stone-200/60 dark:hover:bg-stone-800 disabled:opacity-30 disabled:cursor-not-allowed cursor-pointer"
                                >
                                  <ArrowDown className="w-3.5 h-3.5" />
                                </button>
                              </>
                            )}

                            <button
                              type="button"
                              onClick={() => {
                                setEditingSubject(fullSubject);
                                setIsSubjectModalOpen(true);
                              }}
                              title="Edit subject"
                              aria-label={`Edit subject ${subject.name}`}
                              className="min-w-[34px] min-h-[34px] rounded-lg flex items-center justify-center text-stone-400 hover:text-stone-700 dark:hover:text-stone-200 hover:bg-stone-200/60 dark:hover:bg-stone-800 cursor-pointer"
                            >
                              <Edit2 className="w-3.5 h-3.5" />
                            </button>

                            <button
                              type="button"
                              onClick={() => handleDeleteSubject(subject.id, subject.name)}
                              title="Delete subject"
                              aria-label={`Delete subject ${subject.name}`}
                              className="min-w-[34px] min-h-[34px] rounded-lg flex items-center justify-center text-stone-400 hover:text-rose-600 dark:hover:text-rose-400 hover:bg-rose-50 dark:hover:bg-rose-950/40 cursor-pointer"
                            >
                              <Trash2 className="w-3.5 h-3.5" />
                            </button>
                          </div>
                        </div>

                        {/* Chapters List */}
                        {isSubExpanded && (
                          <div className="divide-y divide-stone-100 dark:divide-stone-800">
                            {(subject.chapters || []).length === 0 ? (
                              <div className="px-5 py-8 text-center">
                                <p className="text-xs text-stone-500 dark:text-stone-400">
                                  No chapters in {subject.name} yet.
                                </p>
                                <button
                                  type="button"
                                  onClick={() => {
                                    setEditingChapter({
                                      chapter: null,
                                      subjectId: subject.id,
                                      subjectName: subject.name,
                                    });
                                    setIsChapterModalOpen(true);
                                  }}
                                  className="mt-2.5 min-h-[34px] px-3 rounded-lg text-xs font-medium text-emerald-700 dark:text-emerald-400 hover:bg-emerald-50 dark:hover:bg-emerald-950/40 inline-flex items-center gap-1 cursor-pointer"
                                >
                                  <Plus className="w-3.5 h-3.5" />
                                  <span>Add First Chapter</span>
                                </button>
                              </div>
                            ) : (
                              (subject.chapters || []).map((chapter, chapIndex) => {
                                const isChapExpanded =
                                  isFiltered ||
                                  (expandedChapters[chapter.id] !== undefined
                                    ? expandedChapters[chapter.id]
                                    : chapIndex === 0);

                                const fullChapter =
                                  (fullSubject.chapters || []).find((c) => c.id === chapter.id) ||
                                  chapter;
                                const chTotal = (fullChapter.topics || []).length;
                                const chCompleted = (fullChapter.topics || []).filter(
                                  (t) => t.status === 'completed'
                                ).length;
                                const chPct =
                                  chTotal > 0 ? Math.round((chCompleted / chTotal) * 100) : 0;

                                const visibleTopicIds = (chapter.topics || []).map((t) => t.id);
                                const allChapterTopicsSelected =
                                  visibleTopicIds.length > 0 &&
                                  visibleTopicIds.every((id) => selectedTopicIds.includes(id));

                                const isDraggingThisChapter =
                                  draggingChapter?.subjectId === subject.id &&
                                  draggingChapter?.chapterId === chapter.id;
                                const isDragTargetChapter =
                                  draggingChapter?.subjectId === subject.id &&
                                  dragOverChapterId === chapter.id &&
                                  draggingChapter?.chapterId !== chapter.id;

                                const isFirstChapter = chapIndex === 0;
                                const isLastChapter =
                                  chapIndex === (subject.chapters || []).length - 1;

                                return (
                                  <div
                                    key={chapter.id}
                                    data-chapter-id={chapter.id}
                                    data-chapter-order={chapIndex + 1}
                                    draggable={canReorderChapters}
                                    onDragStart={(e) => {
                                      if (!canReorderChapters) return;
                                      setDraggingChapter({
                                        subjectId: subject.id,
                                        chapterId: chapter.id,
                                      });
                                      e.dataTransfer.effectAllowed = 'move';
                                      try {
                                        e.dataTransfer.setData('text/plain', chapter.id);
                                      } catch {
                                        // ignore restricted drag dataTransfer environments
                                      }
                                    }}
                                    onDragOver={(e) => {
                                      if (
                                        !canReorderChapters ||
                                        !draggingChapter ||
                                        draggingChapter.subjectId !== subject.id
                                      ) {
                                        return;
                                      }
                                      e.preventDefault();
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
                                      if (!canReorderChapters) return;
                                      e.preventDefault();
                                      handleDropChapter(subject.id, chapter.id);
                                    }}
                                    onDragEnd={() => {
                                      setDraggingChapter(null);
                                      setDragOverChapterId(null);
                                    }}
                                    className={`transition-colors ${
                                      isDraggingThisChapter ? 'opacity-50' : ''
                                    } ${
                                      isDragTargetChapter
                                        ? 'ring-2 ring-inset ring-emerald-500/70'
                                        : ''
                                    }`}
                                  >
                                    {/* Chapter Header Bar */}
                                    <div className="px-4 py-3 sm:px-5 flex flex-wrap items-center justify-between gap-2.5 bg-white dark:bg-stone-900 hover:bg-stone-50/70 dark:hover:bg-stone-800/30 transition-colors">
                                      <div className="flex items-center gap-2 min-w-0 flex-1">
                                        {canReorderChapters && (
                                          <span
                                            className="hidden sm:inline-flex text-stone-300 dark:text-stone-600 hover:text-stone-500 cursor-grab active:cursor-grabbing shrink-0"
                                            title="Drag to reorder chapter"
                                            aria-hidden="true"
                                          >
                                            <GripVertical className="w-3.5 h-3.5" />
                                          </span>
                                        )}

                                        <button
                                          type="button"
                                          onClick={() => toggleChapter(chapter.id, isChapExpanded)}
                                          aria-expanded={isChapExpanded}
                                          aria-label={`${isChapExpanded ? 'Collapse' : 'Expand'} chapter ${chapter.name}`}
                                          className="p-0.5 text-stone-400 hover:text-stone-700 dark:hover:text-stone-200 cursor-pointer shrink-0"
                                        >
                                          {isChapExpanded ? (
                                            <ChevronDown className="w-4 h-4" />
                                          ) : (
                                            <ChevronRight className="w-4 h-4" />
                                          )}
                                        </button>

                                        <span className="text-[11px] font-mono text-stone-400 dark:text-stone-500 tabular-nums shrink-0">
                                          {String(chapIndex + 1).padStart(2, '0')}
                                        </span>

                                        <button
                                          type="button"
                                          onClick={() => toggleChapter(chapter.id, isChapExpanded)}
                                          className="text-left text-xs sm:text-sm font-medium text-stone-800 dark:text-stone-100 truncate cursor-pointer min-w-0"
                                        >
                                          {chapter.name}
                                        </button>

                                        <div className="hidden md:flex items-center gap-2 ml-2 shrink-0">
                                          <div
                                            className="w-20 h-1.5 rounded-full bg-stone-100 dark:bg-stone-800 overflow-hidden"
                                            role="progressbar"
                                            aria-valuenow={chPct}
                                            aria-valuemin={0}
                                            aria-valuemax={100}
                                            aria-label={`${chapter.name} completion`}
                                          >
                                            <div
                                              className="h-full rounded-full bg-emerald-500 transition-all duration-300"
                                              style={{ width: `${chPct}%` }}
                                            />
                                          </div>
                                          <span className="text-[11px] text-stone-500 dark:text-stone-400 tabular-nums whitespace-nowrap">
                                            {chCompleted}/{chTotal} · {chPct}%
                                          </span>
                                        </div>
                                      </div>

                                      {/* Chapter Controls (preserves exact IDs, disabled states, ARIA labels, min-w-[34px] min-h-[34px] contract!) */}
                                      <div className="flex flex-wrap items-center gap-1 shrink-0">
                                        <span className="md:hidden text-[11px] text-stone-500 dark:text-stone-400 tabular-nums mr-1">
                                          {chCompleted}/{chTotal}
                                        </span>

                                        {visibleTopicIds.length > 0 && isChapExpanded && (
                                          <button
                                            type="button"
                                            onClick={() =>
                                              handleToggleSelectChapterTopics(visibleTopicIds)
                                            }
                                            title={
                                              allChapterTopicsSelected
                                                ? 'Deselect all topics in this chapter'
                                                : 'Select all topics in this chapter'
                                            }
                                            className="min-h-[34px] px-2 rounded-lg text-[11px] font-medium text-stone-500 dark:text-stone-400 hover:bg-stone-100 dark:hover:bg-stone-800 cursor-pointer whitespace-nowrap"
                                          >
                                            {allChapterTopicsSelected ? 'Deselect' : 'Select all'}
                                          </button>
                                        )}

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
                                          title="Add topic with full details"
                                          className="min-h-[34px] px-2.5 rounded-lg text-[11px] font-medium text-emerald-700 dark:text-emerald-400 bg-emerald-50/80 dark:bg-emerald-950/40 hover:bg-emerald-100 dark:hover:bg-emerald-900/50 transition-colors inline-flex items-center gap-1 whitespace-nowrap cursor-pointer"
                                        >
                                          <Plus className="w-3 h-3" />
                                          <span>Topic</span>
                                        </button>

                                        <button
                                          type="button"
                                          id={`chapter-move-up-${chapter.id}`}
                                          onClick={() =>
                                            handleMoveChapter(subject.id, chapter.id, 'up')
                                          }
                                          disabled={!canReorderChapters || isFirstChapter}
                                          aria-label={`Move chapter ${chapter.name} up`}
                                          title="Move chapter up"
                                          className="min-w-[34px] min-h-[34px] rounded-lg flex items-center justify-center text-stone-400 hover:text-stone-700 dark:hover:text-stone-200 hover:bg-stone-100 dark:hover:bg-stone-800 disabled:opacity-30 disabled:cursor-not-allowed cursor-pointer"
                                        >
                                          <ArrowUp className="w-3.5 h-3.5" />
                                        </button>

                                        <button
                                          type="button"
                                          id={`chapter-move-down-${chapter.id}`}
                                          onClick={() =>
                                            handleMoveChapter(subject.id, chapter.id, 'down')
                                          }
                                          disabled={!canReorderChapters || isLastChapter}
                                          aria-label={`Move chapter ${chapter.name} down`}
                                          title="Move chapter down"
                                          className="min-w-[34px] min-h-[34px] rounded-lg flex items-center justify-center text-stone-400 hover:text-stone-700 dark:hover:text-stone-200 hover:bg-stone-100 dark:hover:bg-stone-800 disabled:opacity-30 disabled:cursor-not-allowed cursor-pointer"
                                        >
                                          <ArrowDown className="w-3.5 h-3.5" />
                                        </button>

                                        <button
                                          type="button"
                                          onClick={() => {
                                            setEditingChapter({
                                              chapter: fullChapter,
                                              subjectId: subject.id,
                                              subjectName: subject.name,
                                            });
                                            setIsChapterModalOpen(true);
                                          }}
                                          title="Edit chapter"
                                          aria-label={`Edit chapter ${chapter.name}`}
                                          className="min-w-[34px] min-h-[34px] rounded-lg flex items-center justify-center text-stone-400 hover:text-stone-700 dark:hover:text-stone-200 hover:bg-stone-100 dark:hover:bg-stone-800 cursor-pointer"
                                        >
                                          <Edit2 className="w-3.5 h-3.5" />
                                        </button>

                                        <button
                                          type="button"
                                          onClick={() =>
                                            handleDeleteChapter(
                                              subject.id,
                                              chapter.id,
                                              chapter.name
                                            )
                                          }
                                          title="Delete chapter"
                                          aria-label={`Delete chapter ${chapter.name}`}
                                          className="min-w-[34px] min-h-[34px] rounded-lg flex items-center justify-center text-stone-400 hover:text-rose-600 dark:hover:text-rose-400 hover:bg-rose-50 dark:hover:bg-rose-950/40 cursor-pointer"
                                        >
                                          <Trash2 className="w-3.5 h-3.5" />
                                        </button>
                                      </div>
                                    </div>

                                    {/* Chapter Topics + Quick Inline Add */}
                                    {isChapExpanded && (
                                      <div className="border-t border-stone-100 dark:border-stone-800/80 divide-y divide-stone-100 dark:divide-stone-800/70">
                                        {(chapter.topics || []).length === 0 ? (
                                          <div className="px-5 py-4 text-xs text-stone-500 dark:text-stone-400">
                                            No topics in this chapter yet. Add one below.
                                          </div>
                                        ) : (
                                          (chapter.topics || []).map((topic) => {
                                            const linkedRev = findLinkedRevision(
                                              topic,
                                              subject.name,
                                              revisionSchedules
                                            );
                                            const isTopicDragging =
                                              draggingTopic?.chapterId === chapter.id &&
                                              draggingTopic?.topicId === topic.id;
                                            const isTopicDragTarget =
                                              draggingTopic?.chapterId === chapter.id &&
                                              dragOverTopicId === topic.id &&
                                              draggingTopic?.topicId !== topic.id;

                                            return (
                                              <SyllabusTopicRow
                                                key={topic.id}
                                                topic={topic}
                                                subjectName={subject.name}
                                                chapterId={chapter.id}
                                                todayDate={todayDate}
                                                linkedRevision={linkedRev}
                                                isSelected={selectedTopicIds.includes(topic.id)}
                                                isNotesOpen={Boolean(expandedNotes[topic.id])}
                                                isDragEnabled={canDragTopics}
                                                isDragging={isTopicDragging}
                                                isDragOver={isTopicDragTarget}
                                                onToggleSelect={handleToggleSelectTopic}
                                                onUpdateStatus={(newStatus) =>
                                                  handleUpdateTopicStatus(
                                                    subject.id,
                                                    chapter.id,
                                                    topic.id,
                                                    newStatus
                                                  )
                                                }
                                                onInlineRename={(newName) =>
                                                  handleInlineRenameTopic(
                                                    subject.id,
                                                    chapter.id,
                                                    topic.id,
                                                    newName
                                                  )
                                                }
                                                onToggleRevision={(revNum) =>
                                                  handleToggleRevision(topic.id, revNum)
                                                }
                                                onQueueRevision={() =>
                                                  handleQueueSpacedRevision(subject.name, topic)
                                                }
                                                onStartFocus={() =>
                                                  onStartFocusForTopic(topic, subject.name)
                                                }
                                                onScheduleTask={() =>
                                                  setScheduleTopicTarget({
                                                    topic,
                                                    subjectName: subject.name,
                                                  })
                                                }
                                                onToggleNotes={() => toggleNotes(topic.id)}
                                                onOpenEditModal={() => {
                                                  setEditingTopic({
                                                    topic,
                                                    subjectId: subject.id,
                                                    chapterId: chapter.id,
                                                    chapterName: chapter.name,
                                                  });
                                                  setIsTopicModalOpen(true);
                                                }}
                                                onDelete={() =>
                                                  handleDeleteTopic(
                                                    subject.id,
                                                    chapter.id,
                                                    topic.id,
                                                    topic.name
                                                  )
                                                }
                                                onDragStart={(e) => {
                                                  e.stopPropagation();
                                                  setDraggingTopic({
                                                    chapterId: chapter.id,
                                                    topicId: topic.id,
                                                  });
                                                  e.dataTransfer.effectAllowed = 'move';
                                                  try {
                                                    e.dataTransfer.setData('text/plain', topic.id);
                                                  } catch {
                                                    // ignore restricted environments
                                                  }
                                                }}
                                                onDragOver={(e) => {
                                                  if (
                                                    !draggingTopic ||
                                                    draggingTopic.chapterId !== chapter.id
                                                  ) {
                                                    return;
                                                  }
                                                  e.preventDefault();
                                                  e.stopPropagation();
                                                  if (dragOverTopicId !== topic.id) {
                                                    setDragOverTopicId(topic.id);
                                                  }
                                                }}
                                                onDragLeave={() => {
                                                  if (dragOverTopicId === topic.id) {
                                                    setDragOverTopicId(null);
                                                  }
                                                }}
                                                onDrop={(e) => {
                                                  if (
                                                    !draggingTopic ||
                                                    draggingTopic.chapterId !== chapter.id
                                                  ) {
                                                    return;
                                                  }
                                                  e.preventDefault();
                                                  e.stopPropagation();
                                                  handleDropTopic(
                                                    chapter.id,
                                                    chapter.topics || [],
                                                    topic.id
                                                  );
                                                }}
                                                onDragEnd={() => {
                                                  setDraggingTopic(null);
                                                  setDragOverTopicId(null);
                                                }}
                                              />
                                            );
                                          })
                                        )}

                                        {/* Quick Inline Add Topic Form */}
                                        <form
                                          onSubmit={(e) =>
                                            void handleQuickAddTopic(e, subject.id, chapter.id)
                                          }
                                          className="px-3 py-2 sm:px-4 bg-stone-50/50 dark:bg-stone-900/50 flex items-center gap-2"
                                        >
                                          <Plus className="w-3.5 h-3.5 text-stone-400 shrink-0" />
                                          <input
                                            type="text"
                                            value={quickAddDrafts[chapter.id] || ''}
                                            onChange={(e) =>
                                              setQuickAddDrafts((prev) => ({
                                                ...prev,
                                                [chapter.id]: e.target.value,
                                              }))
                                            }
                                            placeholder={`Quick add topic to ${chapter.name}...`}
                                            aria-label={`Quick add topic to ${chapter.name}`}
                                            disabled={quickAddBusyChapterId === chapter.id}
                                            className="flex-1 min-w-0 min-h-[32px] bg-transparent text-xs text-stone-800 dark:text-stone-100 placeholder:text-stone-400 focus:outline-none"
                                          />
                                          {(quickAddDrafts[chapter.id] || '').trim().length > 0 && (
                                            <button
                                              type="submit"
                                              disabled={quickAddBusyChapterId === chapter.id}
                                              className="min-h-[28px] px-2.5 rounded-md bg-emerald-600 hover:bg-emerald-700 text-white text-[11px] font-semibold disabled:opacity-60 inline-flex items-center gap-1 cursor-pointer shrink-0"
                                            >
                                              {quickAddBusyChapterId === chapter.id ? (
                                                <Loader2 className="w-3 h-3 animate-spin" />
                                              ) : (
                                                'Add'
                                              )}
                                            </button>
                                          )}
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
                                            title="Add topic with target date, difficulty, and notes"
                                            aria-label={`Open full add topic dialog for ${chapter.name}`}
                                            className="p-1.5 rounded-md text-stone-400 hover:text-stone-700 dark:hover:text-stone-200 hover:bg-stone-200/60 dark:hover:bg-stone-800 cursor-pointer shrink-0"
                                          >
                                            <FilePlus2 className="w-3.5 h-3.5" />
                                          </button>
                                        </form>
                                        {quickAddErrors[chapter.id] && (
                                          <div
                                            role="alert"
                                            className="px-4 py-1.5 bg-rose-50 dark:bg-rose-950/30 text-[11px] text-rose-700 dark:text-rose-300"
                                          >
                                            {quickAddErrors[chapter.id]}
                                          </div>
                                        )}
                                      </div>
                                    )}
                                  </div>
                                );
                              })
                            )}
                          </div>
                        )}
                      </section>
                    );
                  })}
                </div>
              )}
            </div>
          </div>
        </>
      )}

      {/* Modals (100% preserved contracts) */}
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
