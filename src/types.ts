export type StandardTaskCategory =
  | 'SSC CGL'
  | 'Technical'
  | 'English'
  | 'Health/Fitness'
  | 'Personal Learning'
  | 'Other';

export type TaskCategory = string;

export interface CategoryItem {
  id: string;
  name: string;
  icon: string;
  color?: string;
  isDefault?: boolean;
}

export interface User {
  id: string;
  name: string;
  email: string;
  role?: string;
  roleDescription?: string;
  createdAt: string;
}

export type RecurrenceType = 'none' | 'daily' | 'weekdays' | 'weekly';

export interface Task {
  id: string;
  userId: string;
  title: string;
  description?: string;
  category: TaskCategory;
  date: string; // ISO Date string (YYYY-MM-DD)
  scheduledDate?: string; // Scheduled date (YYYY-MM-DD) for daily view filtering
  status?: 'pending' | 'completed' | 'in_progress';
  completedAt?: string | null; // Timestamp when completed
  dueDate?: string; // Explicit Due Date (YYYY-MM-DD)
  completed: boolean;
  duration?: string;
  dueTime?: string; // e.g. "20:00" for 8:00 PM -> Due time
  recurringSchedule?: RecurrenceType; // Optional recurring schedule
  excludedDates?: string[]; // Specific dates excluded from recurring schedule (e.g. overridden or deleted)
  recurringParentId?: string; // ID of the parent recurring task if this is an occurrence override
  isTopPriority?: boolean; // FEATURE 1: Daily Top 3 Priority System
  priorityRank?: 1 | 2 | 3; // 1 = P1, 2 = P2, 3 = P3
  // Study-Specific Tracking (Optional)
  isStudySession?: boolean;
  studySubject?: string; // e.g. "GK", "Quant", "Reasoning", "English", "Technical"
  studyTopic?: string; // e.g. "Indian Polity", "Ratio & Proportion"
  studyDurationMinutes?: number; // e.g. 80 for 1h 20m
  questionsAttempted?: number; // e.g. 80
  questionsCorrect?: number; // e.g. 64
  accuracy?: number; // e.g. 80 (%)
  // Syllabus Integration (Phase 5)
  syllabusTopicId?: string;
  syllabusPlanId?: string;
  // Spaced Revision System (Optional)
  isRevisionTask?: boolean;
  revisionScheduleId?: string;
  revisionStepIndex?: number;
  revisionDayOffset?: number;
  revisionTopic?: string;
  revisionSubject?: string;
  enableSpacedRevision?: boolean;
  createdAt: string;
  updatedAt: string;
}

export interface Habit {
  id: string;
  userId: string;
  name: string;
  description?: string;
  category: TaskCategory;
  frequency: 'daily' | 'weekly';
  target?: string;
  dueTime?: string; // e.g. "20:00"
  startDate: string; // YYYY-MM-DD
  active: boolean;
  createdAt: string;
  endDate?: string | null; // YYYY-MM-DD when stopped/deactivated (history preserved before/on this date)
  updatedAt?: string;
}

export interface HabitCompletion {
  id: string;
  habitId: string;
  userId: string;
  date: string; // YYYY-MM-DD
  completed: boolean;
}

export interface TaskCompletion {
  id: string;
  taskId: string;
  userId: string;
  date: string; // YYYY-MM-DD
  completed: boolean;
  completedAt?: string | null;
}

export type ActivityLevel = 'none' | 'empty' | 'low' | 'medium' | 'high';

export interface DayActivity {
  date: string; // YYYY-MM-DD
  dayOfMonth: number;
  dayOfWeek: number; // 0 (Sun) to 6 (Sat)
  isCurrentMonth: boolean;
  isToday: boolean;
  isSelected: boolean;
  totalItems: number;
  completedItems: number;
  percentage: number;
  level: ActivityLevel;
  isInCurrentStreak?: boolean;
  isFrozen?: boolean;
  isRecovered?: boolean;
  isFuture?: boolean;
}

export interface DailySummaryItem {
  id: string;
  title: string;
  category: TaskCategory;
  completed: boolean;
  scheduledDate?: string;
  status?: 'pending' | 'completed' | 'in_progress';
  completedAt?: string | null;
  isHabit: boolean;
  habitId?: string;
  duration?: string;
  description?: string;
  dueDate?: string; // YYYY-MM-DD
  dueTime?: string;
  recurringSchedule?: RecurrenceType;
  isOverdue?: boolean;
  isTopPriority?: boolean; // FEATURE 1: Daily Top 3 Priority System
  priorityRank?: 1 | 2 | 3;
  // Study-Specific Tracking (Optional)
  isStudySession?: boolean;
  studySubject?: string;
  studyTopic?: string;
  studyDurationMinutes?: number;
  questionsAttempted?: number;
  questionsCorrect?: number;
  accuracy?: number;
  // Syllabus Integration (Phase 5 & Phase 8)
  syllabusTopicId?: string;
  syllabusPlanId?: string;
  syllabusSubjectId?: string;
  syllabusChapterId?: string;
  isSyllabusBacked?: boolean;
  // Spaced Revision System (Optional)
  isRevisionTask?: boolean;
  revisionScheduleId?: string;
  revisionStepIndex?: number;
  revisionDayOffset?: number;
  revisionTopic?: string;
  revisionSubject?: string;
  // Aggregated FocusSession tracking (computed from FocusSession records)
  trackedFocusSeconds?: number;
  trackedFocusMinutes?: number;
}

export interface RevisionStep {
  stepIndex: number; // 0 for Day 0, 1 for Day 1, etc.
  dayOffset: number; // 0, 1, 3, 7, 14, 30
  label: string; // 'Day 0', 'Day 1 (Tomorrow)', 'Day 3', 'Day 7', 'Day 14', 'Day 30'
  scheduledDate: string; // YYYY-MM-DD
  originalScheduledDate?: string; // Original planned YYYY-MM-DD preserved when completed early
  completed: boolean;
  completedAt?: string; // ISO string
  taskId?: string; // ID of linked daily task
  notes?: string;
  questionsAttempted?: number;
  questionsCorrect?: number;
  accuracy?: number;
}

export interface TopicRevisionSchedule {
  id: string; // e.g. "rev_polity_1"
  userId: string;
  subject: string; // e.g. "GK", "Quant", "Reasoning", "English"
  topic: string; // e.g. "Indian Polity"
  learnedDate: string; // YYYY-MM-DD (Day 0)
  customIntervals: number[]; // e.g. [0, 1, 3, 7, 14, 30]
  steps: RevisionStep[];
  currentStepIndex: number;
  nextRevisionDate?: string; // YYYY-MM-DD
  status: 'active' | 'completed' | 'paused';
  totalRevisionsCompleted: number;
  syllabusPlanId?: string;
  syllabusTopicId?: string;
  createdAt: string;
  updatedAt: string;
}

export interface StreakFreezeRecord {
  date: string; // YYYY-MM-DD
  usedAt: string; // ISO string
  reason?: string;
}

export interface StreakRecoveryRecord {
  id: string;
  recoveredDate: string; // Missed date that was bridged (e.g. "2026-09-14")
  recoveredAt: string; // ISO timestamp
  previousStreak: number; // Streak count preserved
  newStreak: number; // Resulting streak
  tasksCompletedCount: number; // Verification of real work
}

export interface GlobalStreakMilestoneUnlock {
  id: 'streak_7' | 'streak_15' | 'streak_30';
  targetDays: 7 | 15 | 30;
  title: string;
  badgeName: string;
  unlockedAt: string; // ISO timestamp
  streakAtUnlock: number;
}

export interface StreakProtectionState {
  availableFreezes: number; // Default 1, max 2
  maxFreezes: number; // 2
  activeFreezeDate: string | null; // e.g. "2026-09-15" if freeze equipped for today
  frozenDates: string[]; // Dates protected by freeze
  lastFreezeUsedAt: string | null;
  lastRecoveryAt: string | null; // ISO string to enforce 14-day cooldown
  recoveryCooldownDays: number; // 14 days
  recoveredDates: string[]; // Missed dates successfully recovered
  recoveredHistory: StreakRecoveryRecord[];
  lastMilestoneAwardedStreak: number; // Streak count where freeze was last rewarded
  unlockedMilestones?: GlobalStreakMilestoneUnlock[]; // Persisted global streak milestones (7, 15, 30 days)
}

export interface StreakTargetMilestone {
  id: string; // 'target_7' | 'target_15' | 'target_30'
  targetDays: number; // 7, 15, 30
  title: string;
  badgeName: string;
  badgeIcon: string;
  tier: 'bronze' | 'silver' | 'gold';
  rewardText: string;
  description: string;
  isCompleted: boolean;
  progressDays: number;
  progressPercent: number;
  daysRemaining: number;
}

export interface StreakStatusInfo {
  currentStreak: number;
  longestStreak: number;
  isTodayActive: boolean; // >= 1 item completed today
  isTodayFrozen: boolean; // Freeze currently active on today
  isAtRisk: boolean; // Streak is active from yesterday, but today has 0 items and is not frozen
  riskMessage: string;
  availableFreezes: number;
  maxFreezes: number;
  activeFreezeDate: string | null;
  // 1-Day Miss Grace Period & Danger Status
  isInDanger: boolean; // 1 day was missed -> streak will end tomorrow if no task done today!
  isInGracePeriod: boolean; // True if yesterday was missed but streak is preserved for 1 grace day
  dangerMessage?: string; // "Your streak ends tomorrow! You missed completing tasks yesterday..."
  graceExpiresDate?: string; // Date when streak will reset to 0 if no action taken
  consecutiveMissedDays: number; // 0, 1 (danger/grace), 2+ (broken)
  // Target Milestones (7, 15, 30 Days)
  targets: StreakTargetMilestone[];
  completedTargetsCount: number;
  // Recovery details
  canRecover: boolean; // True if eligible to recover right now
  isBrokenStreakDetected: boolean; // A broken streak of >= 2 days exists
  brokenStreakDays: number; // Number of days in the lost streak
  missedDateToRecover: string | null; // e.g. yesterday "2026-09-14"
  todayCompletedCount: number;
  requiredCompletedCount: number; // 2 tasks needed today to recover
  recoveryRequirementsMet: boolean; // todayCompletedCount >= requiredCompletedCount
  recoveryCooldownRemainingDays: number; // 0 if ready, or 1-14 days remaining
  reasonNotRecoverable?: string;
}

export interface ProductivityStats {
  completedToday: number;
  completedThisWeek: number;
  completedThisMonth: number;
  overallCompletionPercentage: number;
  currentStreak: number;
  longestStreak: number;
  mostConsistentHabit: {
    id: string;
    name: string;
    completionCount: number;
    completionRate: number;
  } | null;
  streakStatus?: StreakStatusInfo;
}

export type FocusPresetMode = '25/5' | '50/10' | '90/15' | 'custom';

export type FocusTimerStatus = 'idle' | 'running' | 'paused' | 'break' | 'completed';

export type FocusSessionEntityType = 'task' | 'habit' | 'revision' | 'syllabus' | 'custom';

export interface FocusSession {
  id: string;
  userId?: string;
  parentSessionId?: string;
  segmentIndex?: number;
  entityType?: FocusSessionEntityType;
  taskId?: string;
  habitId?: string;
  taskTitle: string;
  taskCategory?: TaskCategory;
  isHabit?: boolean;
  syllabusTopicId?: string;
  syllabusSubject?: string;
  revisionScheduleId?: string;
  revisionStepIndex?: number;
  revisionLabel?: string;
  mode: FocusPresetMode;
  targetFocusMinutes: number;
  actualSecondsSpent: number;
  actualBreakSeconds?: number;
  scheduledBreakSeconds?: number;
  date: string; // YYYY-MM-DD
  startedAt: string; // ISO string
  completedAt: string; // ISO string
  wasCompletedNaturally: boolean;
  notes?: string;
  tags?: string[];
}

export interface ActiveFocusTimerState {
  sessionId: string;
  parentSessionId?: string;
  entityType?: FocusSessionEntityType;
  taskId?: string;
  habitId?: string;
  taskTitle: string;
  taskCategory?: TaskCategory;
  isHabit?: boolean;
  syllabusTopicId?: string;
  syllabusSubject?: string;
  revisionScheduleId?: string;
  revisionStepIndex?: number;
  revisionLabel?: string;
  autoMarkTaskComplete?: boolean;
  mode: FocusPresetMode;
  focusMinutes: number;
  breakMinutes: number;
  isBreakPhase: boolean;
  totalSeconds: number;
  remainingSeconds: number;
  targetEndTime: number | null; // Unix timestamp in ms
  status: FocusTimerStatus;
  lastTickAt: number; // Unix timestamp in ms
  elapsedSeconds: number;
  startedAt: string;
  accumulatedFocusSeconds?: number; // Total focus seconds accumulated across prior focus intervals before breaks
  savedRemainingFocusSeconds?: number; // Remaining focus seconds saved when pausing to take a break
  originalFocusSeconds?: number; // Original planned focus duration in seconds for this logical session
  actualBreakSeconds?: number; // Accumulated actual break seconds elapsed across breaks in this session
  scheduledBreakSeconds?: number; // Planned/extended duration of the current break in seconds
  breakStartedAtMs?: number | null; // Wall-clock timestamp (ms) when active running break interval started
  activeFocusIntervalStartMs?: number | null; // Wall-clock timestamp (ms) when current running focus interval started
  focusIntervals?: Array<{ startMs: number; endMs: number }>; // Completed running focus intervals (excludes pauses & breaks)
  midnightPersistedDates?: string[]; // IST dates already flushed via automatic midnight split
}

export interface ProductivityFactor {
  id: string;
  name: string;
  weight: number; // 0.20 = 20%
  score: number; // 0 to 100
  pointsEarned: number; // weight * score
  rawValueDisplay: string; // e.g. "5/6", "2/3", "3h 20m", "92%"
  targetDisplay: string; // e.g. "Target: 6 planned", "Target: 3/3 daily", "Goal: 3h 20m"
  status: 'excellent' | 'good' | 'average' | 'needs_attention';
  description: string;
}

export interface ProductivityScoreDetail {
  date: string;
  totalScore: number; // 0 to 100
  grade: string; // 'A+' | 'A' | 'B+' | 'B' | 'C'
  gradeColor: string;
  summaryPhrase: string;
  isWeekly: boolean;
  factors: ProductivityFactor[];
  tasksCompleted: number;
  tasksTotal: number;
  top3Completed: number;
  top3Total: number;
  focusSeconds: number;
  targetFocusSeconds: number;
  consistencyPercentage: number;
  plannedVsCompletedPercentage: number;
  priorityScorePercentage: number;
}

export interface WeeklyDayScore {
  date: string;
  dayName: string; // 'Mon', 'Tue', etc.
  fullDateLabel: string;
  score: number;
  tasksCompleted: number;
  tasksTotal: number;
  top3Completed: number;
  top3Total: number;
  focusMinutes: number;
  consistency: number;
  isToday: boolean;
}

export interface CategoryPerformance {
  category: TaskCategory;
  tasksCompleted: number;
  tasksTotal: number;
  focusMinutes: number;
  color: string;
}

export interface SubjectStudyTime {
  subject: string; // e.g. "GK", "Quant", "Reasoning", "English"
  studyMinutes: number; // in minutes
  formattedDuration: string; // e.g. "5h 20m"
  questionsAttempted: number; // e.g. 80
  questionsCorrect: number; // e.g. 64
  accuracy: number; // e.g. 80 (%)
  color: string;
  tasksCount: number;
  topics: string[];
}

export interface WeeklyProductivityData {
  weekStartDate: string;
  weekEndDate: string;
  weekLabel: string;
  averageScore: number;
  totalFocusSeconds: number;
  totalTasksCompleted: number;
  totalTasksPlanned: number;
  totalTop3Completed: number;
  totalTop3Planned: number;
  overallConsistency: number;
  bestDay: { date: string; dayName: string; score: number };
  dailyBreakdown: WeeklyDayScore[];
  categoryDistribution: CategoryPerformance[];
  subjectStudyTimes: SubjectStudyTime[];
}

export interface WeeklyReviewInsight {
  id: string;
  type: 'time_of_day' | 'postponed_tasks' | 'subject_imbalance' | 'best_day' | 'weakest_day' | 'habit_consistency' | 'focus_depth' | 'priority_execution';
  icon: string;
  title: string;
  text: string; // e.g. "You complete more tasks in the morning."
  evidence: string; // e.g. "23/37 tasks completed before 12:00 PM vs 6 in the afternoon/evening."
  category: 'strength' | 'observation' | 'recommendation';
}

export interface WeeklyReviewSummary {
  weekStartDate: string;
  weekEndDate: string;
  weekLabel: string;
  tasksCompleted: number; // e.g. 37
  tasksTotal: number; // e.g. 42
  completionRate: number; // e.g. 88%
  focusSeconds: number;
  formattedFocusTime: string; // e.g. "18h 25m"
  bestDay: {
    dayName: string; // e.g. "Tuesday"
    date: string;
    completed: number;
    total: number;
    rate: number;
    score: number;
  };
  weakestDay: {
    dayName: string; // e.g. "Saturday"
    date: string;
    completed: number;
    total: number;
    rate: number;
    score: number;
  };
  topHabit: {
    id: string;
    name: string; // e.g. "CGL Study"
    completedCount: number;
    totalDays: number;
    rate: number;
  };
  subjectBreakdown: Array<{
    subject: string; // e.g. "GK", "Quant", "Reasoning", "English"
    studyMinutes: number;
    formattedDuration: string; // e.g. "5h 20m"
    questionsAttempted?: number;
    questionsCorrect?: number;
    accuracy?: number;
    color: string;
  }>;
  insights: WeeklyReviewInsight[];
}

export interface AICoachInputData {
  weekLabel: string;
  weekStartDate: string;
  weekEndDate: string;
  tasksPlanned: number; // e.g. 42
  tasksCompleted: number; // e.g. 37
  completionRate: number; // e.g. 88
  dailyAvgPlanned: number; // e.g. 6
  dailyAvgCompleted: number; // e.g. 4
  strongestPeriod: string; // e.g. "7 AM – 11 AM"
  strongestPeriodEvidence: string; // e.g. "18/20 tasks completed (90%) during morning focus sessions"
  frequentlyPostponedTask: string; // e.g. "Quant Practice"
  frequentlyPostponedEvidence: string; // e.g. "3 tasks delayed or uncompleted when scheduled after 7 PM"
  studyDistribution: Array<{
    subject: string;
    percentage: number;
    studyMinutes: number;
    formattedDuration: string;
    color?: string;
  }>;
  bestDay: { dayName: string; completed: number; total: number; rate: number };
  weakestDay: { dayName: string; completed: number; total: number; rate: number };
  topHabit: { name: string; completedCount: number; totalDays: number; rate: number };
  focusHoursFormatted: string; // e.g. "18h 25m"
  pendingRevisionsCount: number;
}

export interface AICoachAnalysisResult {
  plannedTasks: number;
  completedTasks: number;
  completionRate: number;
  strongestPeriod: string; // "7 AM – 11 AM"
  frequentlyPostponed: string; // "Quant Practice"
  studyDistribution: Array<{
    subject: string;
    percentage: number;
    color?: string;
  }>;
  recommendations: string[];
  coachNote?: string;
  isAiGenerated: boolean;
  modelUsed?: string;
  generatedAt: string;
  formattedText: string;
  fallbackReason?: string;
}

export interface StorageLoadResult {
  success: boolean;
  source?: string;
  tasksCount: number;
  habitsCount: number;
  habitCompletionsCount: number;
  taskCompletionsCount?: number;
  durationMs: number;
  error?: string;
  timedOut?: boolean;
}

export interface MockTestRecord {
  id: string;
  userId?: string;
  date: string;
  title: string;
  examType: string;
  totalScore: number;
  maxScore: number;
  accuracy: number;
  quantScore?: number;
  reasoningScore?: number;
  englishScore?: number;
  generalAwarenessScore?: number;
  timeSpentMinutes?: number;
  notes?: string;
  createdAt: string;
}

export type BadgeTier = 'bronze' | 'silver' | 'gold' | 'platinum';
export type BadgeCategory = 'streak' | 'daily_target' | 'top3' | 'focus' | 'revision';

export interface MilestoneBadge {
  id: string; // e.g. "streak_7_day"
  title: string; // e.g. "7-Day Streak Master"
  description: string;
  icon: string;
  category: BadgeCategory;
  tier: BadgeTier;
  targetValue: number;
  currentValue: number;
  unlocked: boolean;
  unlockedAt?: string | null;
  hasCelebrated?: boolean;
  rewardText?: string;
  progressPercent: number;
  progressLabel: string;
}

export interface CelebrationEvent {
  badge: MilestoneBadge;
  celebratedAt: string;
}
export interface SystemFlowSettings {
  featureToggles: {
    focusMode: boolean;
    spacedRevision: boolean;
    mockTests: boolean;
    aiCoach: boolean;
    streakProtection: boolean;
    quickNotes: boolean;
    publicRegistration: boolean;
    maintenanceMode: boolean;
  };
  maintenanceNotice?: string;
  defaultStudyTargetHours: number;
  activeAcademicCycle: string;
}

export interface AdminAnnouncement {
  id: string;
  title: string;
  message: string;
  type: 'info' | 'warning' | 'alert' | 'success';
  createdAt: string;
  pinned: boolean;
  active: boolean;
  authorName?: string;
}

export interface StudyTemplate {
  id: string;
  title: string;
  description: string;
  targetDailyHours: number;
  tags: string[];
  recommendedHabits: { name: string; frequency: string; targetDays: number }[];
  recommendedTopics: { subject: string; topic: string }[];
  isActive: boolean;
}

export interface SystemAuditLog {
  id: string;
  adminEmail: string;
  action: string;
  details: string;
  timestamp: string;
  ip?: string;
  adminId?: string;
  targetUserId?: string;
  targetUserEmail?: string;
  status?: 'SUCCESS' | 'FAILED';
  metadata?: Record<string, any>;
}

export interface AdminUserListItem {
  id: string;
  email: string;
  name?: string;
  role: 'user' | 'admin';
  createdAt: string;
  isDeactivated?: boolean;
  deactivatedAt?: string | null;
  suspensionSource?: 'admin' | 'self' | null;
  tasksCount?: number;
  habitsCount?: number;
  focusMinutesTotal?: number;
  mockTestsCount?: number;
  lastActive?: string;
}

export interface SystemMetrics {
  totalUsers: number;
  adminUsers: number;
  studentUsers: number;
  activeUsersToday: number;
  totalTasksTracked: number;
  totalHabitsActive: number;
  totalFocusHoursLogged: number;
  totalMockTestsCompleted: number;
  totalSpacedRevisions: number;
  storageMode: string;
  uptimeSeconds: number;
  serverTimeIST: string;
}

export interface AdminSmartSuggestion {
  id: string;
  category: 'flow' | 'intervention' | 'curriculum' | 'schedule';
  title: string;
  insight: string;
  recommendation: string;
  priority: 'high' | 'medium' | 'low';
  metricHighlight?: string;
  actionType: 'broadcast' | 'adjust_target' | 'curriculum_push' | 'feature_toggle';
  actionPayload?: {
    announcementTitle?: string;
    announcementMessage?: string;
    suggestedTargetHours?: number;
    featureKey?: string;
  };
  isDismissed?: boolean;
}

export interface PlatformSuggestionItem {
  id: string;
  userId?: string;
  userName?: string;
  userEmail?: string;
  title: string;
  description: string;
  category: 'feature_request' | 'exam_prep' | 'ui_ux' | 'bug_report' | 'general';
  upvotes: number;
  status: 'pending' | 'reviewing' | 'planned' | 'implemented' | 'rejected';
  adminResponse?: string;
  adminReply?: string;
  createdAt: string;
  updatedAt?: string;
}

export interface AdminDailyTrendPoint {
  date: string;
  dayLabel: string;
  focusHours: number;
  focusSessions: number;
  tasksCompleted: number;
  habitsCompleted: number;
  activeUsers: number;
}

export interface AdminSubjectDistributionPoint {
  subject: string;
  hours: number;
  tasksCount: number;
  color: string;
}

export interface AdminAnalyticsReport {
  trend: AdminDailyTrendPoint[];
  subjectDistribution: AdminSubjectDistributionPoint[];
  summary: {
    avgDailyFocusHours: number;
    completionRate: number;
    activeUsersTrailing7: number;
    topSubject: string;
  };
}

// ==========================================
// SYLLABUS MANAGEMENT SYSTEM (PHASES 1 - 8)
// ==========================================

export type TopicStatus = 'not_started' | 'in_progress' | 'completed' | 'needs_revision';
export type TopicDifficulty = 'easy' | 'medium' | 'hard';

export interface TopicRevisionInfo {
  completed: boolean;
  date?: string; // YYYY-MM-DD
}

export interface SyllabusTopic {
  id: string;
  name: string;
  status: TopicStatus;
  difficulty: TopicDifficulty;
  notes?: string;
  studyTimeMinutes: number; // accumulated study time
  targetDate?: string; // YYYY-MM-DD
  subtopics?: string[];
  revision1: TopicRevisionInfo;
  revision2: TopicRevisionInfo;
  revision3: TopicRevisionInfo;
  lastRevisionDate?: string;
  nextRevisionDate?: string;
  completedAt?: string | null;
  createdAt: string;
  updatedAt: string;
}

export interface SyllabusChapter {
  id: string;
  name: string;
  description?: string;
  order: number;
  topics: SyllabusTopic[];
}

export interface SyllabusSubject {
  id: string;
  name: string;
  description?: string;
  icon?: string;
  color?: string;
  order: number;
  chapters: SyllabusChapter[];
}

export interface SyllabusPlan {
  id: string;
  userId: string;
  ownerUserId?: string;
  clientRequestId?: string;
  title: string;
  description?: string;
  targetExam?: string;
  examDate?: string;
  isDefault?: boolean;
  subjects: SyllabusSubject[];
  createdAt: string;
  updatedAt: string;
}

export interface SyllabusStats {
  totalSubjects: number;
  totalChapters: number;
  totalTopics: number;
  completedTopics: number;
  inProgressTopics: number;
  needsRevisionTopics: number;
  notStartedTopics: number;
  pendingTopics: number;
  completionPercentage: number;
  totalStudyMinutes: number;
  totalRevisionsCompleted: number;
  r1CompletedCount: number;
  r2CompletedCount: number;
  r3CompletedCount: number;
  subjectStats: Array<{
    subjectId: string;
    subjectName: string;
    icon: string;
    color: string;
    totalTopics: number;
    completedTopics: number;
    percentage: number;
    studyTimeMinutes: number;
  }>;
  mostCompletedSubject?: { name: string; percentage: number };
  leastCompletedSubject?: { name: string; percentage: number };
}


