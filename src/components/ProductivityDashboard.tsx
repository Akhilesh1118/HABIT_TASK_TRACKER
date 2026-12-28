import React, { useState, useMemo, lazy, Suspense } from 'react';
import {
  ResponsiveContainer,
  ComposedChart,
  BarChart,
  Bar,
  Line,
  XAxis,
  YAxis,
  Tooltip,
  Legend,
  CartesianGrid,
} from 'recharts';
import {
  CheckCircle2,
  Calendar,
  Clock,
  Flame,
  ChevronLeft,
  ChevronRight,
  TrendingUp,
  Info,
  ChevronDown,
  ChevronUp,
  Sparkles,
  ListTodo,
  CalendarDays,
  Check,
  Play,
  GraduationCap,
  Target,
} from 'lucide-react';
import {
  ProductivityScoreDetail,
  WeeklyProductivityData,
  WeeklyReviewSummary,
} from '../types';
import { storageService, parseDateKey, formatDateKey } from '../services/storageService';
import { getCurrentIST } from '../utils/timeUtils';
import { WeeklyReviewSummaryCard } from './WeeklyReviewSummaryCard';
import { AICoachCard } from './AICoachCard';
import { TaskVsStudyBarChart } from './TaskVsStudyBarChart';
import { PeakHourAnalyticsCard } from './PeakHourAnalyticsCard';
import { formatTrackedDuration, secondsToTrackedMinutes } from '../utils/focusSessionAggregation';
import { buildStudyTrendReport } from '../utils/studyTrendReports';
import { StudyTrendReportsPanel } from './StudyTrendReportsPanel';

const WeeklyReviewModal = lazy(() =>
  import('./WeeklyReviewModal').then((m) => ({ default: m.WeeklyReviewModal }))
);

interface ProductivityDashboardProps {
  selectedDate: string;
  todayDate: string;
  onSelectDate: (date: string) => void;
  onStartFocusSession?: () => void;
  onSwitchToTasksView?: () => void;
  refreshTrigger: number;
}

export const ProductivityDashboard: React.FC<ProductivityDashboardProps> = React.memo(({
  selectedDate,
  todayDate,
  onSelectDate,
  onStartFocusSession,
  onSwitchToTasksView,
  refreshTrigger,
}) => {
  const [viewMode, setViewMode] = useState<'daily' | 'weekly' | 'monthly'>('daily');
  const [showFormulaDetails, setShowFormulaDetails] = useState(false);
  const [isWeeklyReviewModalOpen, setIsWeeklyReviewModalOpen] = useState(false);

  // Compute daily score reactively
  const dailyScore: ProductivityScoreDetail = useMemo(() => {
    return storageService.calculateDailyProductivityScore(selectedDate);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [selectedDate, refreshTrigger]);

  // Compute weekly data reactively
  const weeklyData: WeeklyProductivityData = useMemo(() => {
    return storageService.calculateWeeklyProductivity(selectedDate);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [selectedDate, refreshTrigger]);

  // Compute Weekly / Monthly goal-vs-actual & subject share trend report lazily when active
  const trendReport = useMemo(() => {
    if (viewMode === 'daily') return null;
    return buildStudyTrendReport({
      period: viewMode,
      referenceDate: selectedDate,
      todayDate,
      source: {
        getDayItems: (d) => storageService.getDayItems(d),
        getFocusSessionsForDate: (d) => storageService.getFocusSessionsForDate(d),
        getTotalFocusSecondsForDate: (d) => storageService.getTotalFocusSecondsForDate(d),
        getDailyStudyTargetHours: (d) => storageService.getDailyStudyTargetHours(d),
      },
    });
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [viewMode, selectedDate, todayDate, refreshTrigger]);

  // Compute comprehensive Weekly Review summary only when Weekly view or modal is active
  const weeklyReview: WeeklyReviewSummary | null = useMemo(() => {
    if (viewMode !== 'weekly' && !isWeeklyReviewModalOpen) return null;
    return storageService.getWeeklyProductivityReview(selectedDate, 'trailing7');
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [viewMode, isWeeklyReviewModalOpen, selectedDate, refreshTrigger]);

  // Date Navigation handlers
  const handlePrevDay = () => {
    const d = parseDateKey(selectedDate);
    d.setDate(d.getDate() - 1);
    onSelectDate(formatDateKey(d));
  };

  const handleNextDay = () => {
    const d = parseDateKey(selectedDate);
    d.setDate(d.getDate() + 1);
    onSelectDate(formatDateKey(d));
  };

  const handlePrevWeek = () => {
    const d = parseDateKey(selectedDate);
    d.setDate(d.getDate() - 7);
    onSelectDate(formatDateKey(d));
  };

  const handleNextWeek = () => {
    const d = parseDateKey(selectedDate);
    d.setDate(d.getDate() + 7);
    onSelectDate(formatDateKey(d));
  };

  const handlePrevMonth = () => {
    const d = parseDateKey(selectedDate);
    d.setDate(1);
    d.setMonth(d.getMonth() - 1);
    onSelectDate(formatDateKey(d));
  };

  const handleNextMonth = () => {
    const d = parseDateKey(selectedDate);
    d.setDate(1);
    d.setMonth(d.getMonth() + 1);
    onSelectDate(formatDateKey(d));
  };

  const currentTodayDate = getCurrentIST().dateStr;
  const isToday = selectedDate === currentTodayDate;

  // Selected date formatted string
  const formattedDateTitle = useMemo(() => {
    const d = parseDateKey(selectedDate);
    return d.toLocaleDateString('en-US', {
      weekday: 'long',
      month: 'short',
      day: 'numeric',
      year: 'numeric',
    });
  }, [selectedDate]);

  // Focus sessions for selected date
  const dayFocusSessions = useMemo(() => {
    return storageService.getFocusSessionsForDate(selectedDate);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [selectedDate, refreshTrigger]);

  // Top 3 priority items for selected date
  const dayItems = useMemo(() => {
    return storageService.getDayItems(selectedDate);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [selectedDate, refreshTrigger]);

  const top3Items = useMemo(() => {
    return dayItems.filter((i) => i.isTopPriority);
  }, [dayItems]);

  // Chart 1 data: Daily scores & focus hours for the week
  const weeklyChartData = useMemo(() => {
    return weeklyData.dailyBreakdown.map((day) => ({
      name: day.dayName,
      fullDate: day.fullDateLabel,
      score: day.score,
      focusHours: Number((day.focusMinutes / 60).toFixed(1)),
      focusMins: day.focusMinutes,
      tasksCompleted: day.tasksCompleted,
      tasksTotal: day.tasksTotal,
      top3Completed: day.top3Completed,
      top3Total: day.top3Total,
      isToday: day.isToday,
      date: day.date,
    }));
  }, [weeklyData]);

  // Chart 2 data: Planned vs Completed for each day
  const plannedVsCompletedData = useMemo(() => {
    return weeklyData.dailyBreakdown.map((day) => ({
      name: day.dayName,
      fullDate: day.fullDateLabel,
      Completed: day.tasksCompleted,
      Pending: Math.max(0, day.tasksTotal - day.tasksCompleted),
      Planned: day.tasksTotal,
      Rate: day.tasksTotal > 0 ? Math.round((day.tasksCompleted / day.tasksTotal) * 100) : 100,
    }));
  }, [weeklyData]);

  // Study-Specific Tracking Memos
  const totalWeeklyStudyMinutes = useMemo(() => {
    return weeklyData.subjectStudyTimes.reduce((acc, s) => acc + s.studyMinutes, 0);
  }, [weeklyData.subjectStudyTimes]);

  const totalWeeklyQuestionsAttempted = useMemo(() => {
    return weeklyData.subjectStudyTimes.reduce((acc, s) => acc + s.questionsAttempted, 0);
  }, [weeklyData.subjectStudyTimes]);

  const totalWeeklyQuestionsCorrect = useMemo(() => {
    return weeklyData.subjectStudyTimes.reduce((acc, s) => acc + s.questionsCorrect, 0);
  }, [weeklyData.subjectStudyTimes]);

  const overallStudyAccuracy = useMemo(() => {
    if (totalWeeklyQuestionsAttempted === 0) return 0;
    return Math.round((totalWeeklyQuestionsCorrect / totalWeeklyQuestionsAttempted) * 100);
  }, [totalWeeklyQuestionsAttempted, totalWeeklyQuestionsCorrect]);

  const totalWeeklyStudyFormatted = useMemo(() => {
    const hrs = Math.floor(totalWeeklyStudyMinutes / 60);
    const mins = totalWeeklyStudyMinutes % 60;
    return hrs > 0 ? `${hrs}h ${mins > 0 ? `${mins}m` : ''}`.trim() : `${mins}m`;
  }, [totalWeeklyStudyMinutes]);

  const dailyStudyTasks = useMemo(() => {
    return dayItems.filter((t) => t.isStudySession && t.studySubject);
  }, [dayItems]);

  return (
    <div className="space-y-6">
      {/* Top Controls: View Toggle & Date Stepper */}
      <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-3 bg-white dark:bg-stone-900 p-3 sm:p-4 rounded-xl border border-stone-200 dark:border-stone-800 shadow-xs transition-colors">
        {/* Daily vs Weekly vs Monthly Toggle */}
        <div className="flex items-center p-1 bg-stone-100 dark:bg-stone-800 rounded-lg w-full sm:w-auto justify-center sm:justify-start overflow-x-auto scrollbar-none">
          <button
            id="analytics-daily-toggle-btn"
            onClick={() => setViewMode('daily')}
            className={`flex-1 sm:flex-none min-h-[38px] sm:min-h-0 flex items-center justify-center space-x-1.5 px-3 py-1.5 rounded-md text-xs sm:text-sm font-semibold transition-all whitespace-nowrap cursor-pointer ${
              viewMode === 'daily'
                ? 'bg-white dark:bg-stone-900 text-stone-900 dark:text-stone-100 shadow-xs'
                : 'text-stone-600 dark:text-stone-400 hover:text-stone-900 dark:hover:text-stone-100'
            }`}
          >
            <Calendar className="w-4 h-4 text-emerald-600 dark:text-emerald-400 shrink-0" />
            <span>Daily</span>
          </button>
          <button
            id="analytics-weekly-toggle-btn"
            onClick={() => setViewMode('weekly')}
            className={`flex-1 sm:flex-none min-h-[38px] sm:min-h-0 flex items-center justify-center space-x-1.5 px-3 py-1.5 rounded-md text-xs sm:text-sm font-semibold transition-all whitespace-nowrap cursor-pointer ${
              viewMode === 'weekly'
                ? 'bg-white dark:bg-stone-900 text-stone-900 dark:text-stone-100 shadow-xs'
                : 'text-stone-600 dark:text-stone-400 hover:text-stone-900 dark:hover:text-stone-100'
            }`}
          >
            <CalendarDays className="w-4 h-4 text-indigo-600 dark:text-indigo-400 shrink-0" />
            <span>Weekly</span>
          </button>
          <button
            id="analytics-monthly-toggle-btn"
            onClick={() => setViewMode('monthly')}
            className={`flex-1 sm:flex-none min-h-[38px] sm:min-h-0 flex items-center justify-center space-x-1.5 px-3 py-1.5 rounded-md text-xs sm:text-sm font-semibold transition-all whitespace-nowrap cursor-pointer ${
              viewMode === 'monthly'
                ? 'bg-white dark:bg-stone-900 text-stone-900 dark:text-stone-100 shadow-xs'
                : 'text-stone-600 dark:text-stone-400 hover:text-stone-900 dark:hover:text-stone-100'
            }`}
          >
            <TrendingUp className="w-4 h-4 text-sky-600 dark:text-sky-400 shrink-0" />
            <span>Monthly</span>
          </button>
        </div>

        {/* Date Navigation Stepper */}
        <div className="flex items-center justify-between sm:justify-end space-x-2 w-full sm:w-auto">
          {viewMode === 'daily' ? (
            <>
              <button
                id="analytics-prev-day-btn"
                onClick={handlePrevDay}
                className="p-1.5 rounded-lg border border-stone-200 dark:border-stone-700 text-stone-600 dark:text-stone-300 hover:bg-stone-50 dark:hover:bg-stone-800 transition-colors shrink-0 cursor-pointer"
                title="Previous Day"
              >
                <ChevronLeft className="w-4 h-4" />
              </button>
              <div className="text-center px-2 flex-1 sm:flex-initial">
                <div className="text-xs sm:text-sm font-semibold text-stone-900 dark:text-stone-100 truncate">
                  {formattedDateTitle}
                </div>
                {isToday && (
                  <span className="inline-block text-[10px] font-bold text-emerald-700 dark:text-emerald-400 uppercase tracking-wider">
                    Today
                  </span>
                )}
              </div>
              <button
                id="analytics-next-day-btn"
                onClick={handleNextDay}
                className="p-1.5 rounded-lg border border-stone-200 dark:border-stone-700 text-stone-600 dark:text-stone-300 hover:bg-stone-50 dark:hover:bg-stone-800 transition-colors shrink-0 cursor-pointer"
                title="Next Day"
              >
                <ChevronRight className="w-4 h-4" />
              </button>
              {!isToday && (
                <button
                  id="analytics-jump-today-btn"
                  onClick={() => onSelectDate(currentTodayDate)}
                  className="ml-1 sm:ml-2 px-2 py-1 text-xs font-medium text-emerald-700 dark:text-emerald-300 bg-emerald-50 dark:bg-emerald-950/60 hover:bg-emerald-100 dark:hover:bg-emerald-900/60 border border-emerald-200 dark:border-emerald-800 rounded-md transition-colors shrink-0 cursor-pointer"
                >
                  Today
                </button>
              )}
            </>
          ) : viewMode === 'weekly' ? (
            <>
              <button
                id="analytics-prev-week-btn"
                onClick={handlePrevWeek}
                className="p-1.5 rounded-lg border border-stone-200 dark:border-stone-700 text-stone-600 dark:text-stone-300 hover:bg-stone-50 dark:hover:bg-stone-800 transition-colors shrink-0 cursor-pointer"
                title="Previous Week"
              >
                <ChevronLeft className="w-4 h-4" />
              </button>
              <div className="text-center px-2 flex-1 sm:flex-initial">
                <div className="text-xs sm:text-sm font-semibold text-stone-900 dark:text-stone-100 truncate">
                  {weeklyData.weekLabel}
                </div>
                <span className="inline-block text-[10px] text-stone-500 dark:text-stone-400 font-medium">
                  7-Day Aggregate
                </span>
              </div>
              <button
                id="analytics-next-week-btn"
                onClick={handleNextWeek}
                className="p-1.5 rounded-lg border border-stone-200 dark:border-stone-700 text-stone-600 dark:text-stone-300 hover:bg-stone-50 dark:hover:bg-stone-800 transition-colors shrink-0 cursor-pointer"
                title="Next Week"
              >
                <ChevronRight className="w-4 h-4" />
              </button>
            </>
          ) : (
            <>
              <button
                id="analytics-prev-month-btn"
                onClick={handlePrevMonth}
                className="p-1.5 rounded-lg border border-stone-200 dark:border-stone-700 text-stone-600 dark:text-stone-300 hover:bg-stone-50 dark:hover:bg-stone-800 transition-colors shrink-0 cursor-pointer"
                title="Previous Month"
              >
                <ChevronLeft className="w-4 h-4" />
              </button>
              <div className="text-center px-2 flex-1 sm:flex-initial">
                <div className="text-xs sm:text-sm font-semibold text-stone-900 dark:text-stone-100 truncate">
                  {trendReport?.label}
                </div>
                <span className="inline-block text-[10px] text-stone-500 dark:text-stone-400 font-medium">
                  Monthly Trend Report
                </span>
              </div>
              <button
                id="analytics-next-month-btn"
                onClick={handleNextMonth}
                className="p-1.5 rounded-lg border border-stone-200 dark:border-stone-700 text-stone-600 dark:text-stone-300 hover:bg-stone-50 dark:hover:bg-stone-800 transition-colors shrink-0 cursor-pointer"
                title="Next Month"
              >
                <ChevronRight className="w-4 h-4" />
              </button>
            </>
          )}
        </div>
      </div>

      {/* =========================================================================
          VIEW 1: DAILY PRODUCTIVITY VIEW
          ========================================================================= */}
      {viewMode === 'daily' && (
        <div className="space-y-6">
          {/* Main Hero Productivity Card (Matching User Example & Format) */}
          <div className="bg-white dark:bg-stone-900 rounded-2xl border border-stone-200 dark:border-stone-800 p-4 sm:p-6 shadow-xs transition-colors">
            <div className="flex flex-col md:flex-row md:items-center justify-between gap-4 pb-4 sm:pb-5 border-b border-stone-100 dark:border-stone-800">
              <div className="flex items-start sm:items-center space-x-3.5 sm:space-x-4">
                <div className="w-14 h-14 sm:w-20 sm:h-20 rounded-2xl bg-stone-900 dark:bg-stone-800 text-white flex flex-col items-center justify-center shadow-sm shrink-0 border border-stone-800 dark:border-stone-700">
                  <span className="text-xl sm:text-3xl font-extrabold tracking-tight tabular-nums">
                    {dailyScore.totalScore}%
                  </span>
                  <span className="text-[9px] sm:text-[10px] uppercase tracking-wider text-stone-400 font-medium">
                    Score
                  </span>
                </div>
                <div>
                  <div className="flex items-center space-x-2">
                    <span className="text-[11px] sm:text-xs font-extrabold text-stone-500 dark:text-stone-400 uppercase tracking-widest">
                      PRODUCTIVITY
                    </span>
                    <span
                      className={`inline-flex items-center px-2 py-0.5 rounded text-[11px] sm:text-xs font-bold border ${dailyScore.gradeColor}`}
                    >
                      Grade {dailyScore.grade}
                    </span>
                  </div>
                  <h2 className="text-lg sm:text-2xl font-bold text-stone-900 dark:text-stone-100 tracking-tight mt-0.5">
                    {dailyScore.summaryPhrase}
                  </h2>
                  <p className="text-xs text-stone-500 dark:text-stone-400 mt-1">
                    Multi-factor index balancing completion, Top 3 focus, time spent, and consistency.
                  </p>
                </div>
              </div>

              {/* Action Buttons */}
              <div className="flex items-center space-x-2 w-full sm:w-auto justify-between sm:justify-end shrink-0 pt-2 sm:pt-0 border-t sm:border-0 border-stone-100 dark:border-stone-800">
                <button
                  id="toggle-transparent-formula-btn"
                  onClick={() => setShowFormulaDetails(!showFormulaDetails)}
                  className="flex items-center space-x-1.5 px-3 py-2 rounded-lg text-xs font-semibold bg-stone-100 dark:bg-stone-800 hover:bg-stone-200 dark:hover:bg-stone-700 text-stone-800 dark:text-stone-200 transition-colors flex-1 sm:flex-initial justify-center cursor-pointer"
                >
                  <Info className="w-3.5 h-3.5 text-stone-600 dark:text-stone-400" />
                  <span>{showFormulaDetails ? 'Hide Formula' : 'Transparent Scoring'}</span>
                  {showFormulaDetails ? (
                    <ChevronUp className="w-3.5 h-3.5 text-stone-500" />
                  ) : (
                    <ChevronDown className="w-3.5 h-3.5 text-stone-500" />
                  )}
                </button>
                {onStartFocusSession && (
                  <button
                    id="daily-hero-start-focus-btn"
                    onClick={onStartFocusSession}
                    className="flex items-center space-x-1.5 px-3.5 py-2 rounded-lg text-xs font-semibold bg-emerald-600 hover:bg-emerald-700 text-white shadow-xs transition-colors flex-1 sm:flex-initial justify-center cursor-pointer"
                  >
                    <Play className="w-3.5 h-3.5 fill-white" />
                    <span>Focus Timer</span>
                  </button>
                )}
              </div>
            </div>

            {/* Exact Factors Matrix (Prompt Example Format) */}
            <div className="grid grid-cols-2 sm:grid-cols-3 lg:grid-cols-5 gap-2.5 sm:gap-4 pt-4 sm:pt-5">
              {dailyScore.factors.map((factor) => {
                const getFactorIcon = (id: string) => {
                  switch (id) {
                    case 'task_completion':
                      return <CheckCircle2 className="w-4 h-4 text-emerald-600" />;
                    case 'top3_completion':
                      return <Sparkles className="w-4 h-4 text-amber-500" />;
                    case 'focus_time':
                      return <Clock className="w-4 h-4 text-blue-600" />;
                    case 'consistency':
                      return <Flame className="w-4 h-4 text-orange-500" />;
                    case 'priority_execution':
                      return <TrendingUp className="w-4 h-4 text-indigo-600" />;
                    default:
                      return <CheckCircle2 className="w-4 h-4 text-stone-500" />;
                  }
                };

                return (
                  <div
                    key={factor.id}
                    id={`factor-card-${factor.id}`}
                    className="bg-stone-50/70 dark:bg-stone-850 rounded-xl p-3.5 border border-stone-200/70 dark:border-stone-800 flex flex-col justify-between transition-colors"
                  >
                    <div className="flex items-center justify-between text-stone-500 dark:text-stone-400 mb-1.5">
                      <span className="text-xs font-semibold tracking-tight">{factor.name}</span>
                      {getFactorIcon(factor.id)}
                    </div>
                    <div className="my-1">
                      <div className="text-xl sm:text-2xl font-bold text-stone-900 dark:text-stone-100 tracking-tight tabular-nums">
                        {factor.rawValueDisplay}
                      </div>
                      <div className="text-[11px] text-stone-500 dark:text-stone-400 truncate mt-0.5">
                        {factor.targetDisplay}
                      </div>
                    </div>
                    {/* Mini progress & weight badge */}
                    <div className="pt-2 border-t border-stone-200/60 dark:border-stone-800 flex items-center justify-between text-[11px]">
                      <span className="text-stone-500 dark:text-stone-400">Weight: {Math.round(factor.weight * 100)}%</span>
                      <span className="font-bold text-stone-800 dark:text-stone-200 tabular-nums">
                        +{factor.pointsEarned.toFixed(1)} pts
                      </span>
                    </div>
                  </div>
                );
              })}
            </div>

            {/* Transparent Scoring Formula Breakdown Drawer */}
            {showFormulaDetails && (
              <div
                className="mt-5 pt-5 border-t border-stone-200 overflow-hidden animate-in fade-in slide-in-from-top-2 duration-150"
              >
                  <div className="bg-stone-900 text-stone-100 rounded-xl p-4 sm:p-5">
                    <div className="flex items-center space-x-2 text-emerald-400 text-xs font-bold uppercase tracking-wider mb-2">
                      <Info className="w-4 h-4" />
                      <span>Why This Scoring Prevents Vanity Metrics</span>
                    </div>
                    <p className="text-xs sm:text-sm text-stone-300 leading-relaxed mb-4">
                      Simple task completion percentages (completed ÷ total) fail because checking off
                      5 trivial checkboxes gives 100% while major exam preparation tasks are ignored.
                      Our transparent formula weights your high-leverage Top 3 priorities, verified
                      timer focus hours, and 7-day streak consistency:
                    </p>

                    <div className="overflow-x-auto">
                      <table className="w-full text-left text-xs border-collapse">
                        <thead>
                          <tr className="border-b border-stone-700 text-stone-400">
                            <th className="py-2 pr-3">Factor</th>
                            <th className="py-2 pr-3">Formula / Metric</th>
                            <th className="py-2 pr-3">Weight</th>
                            <th className="py-2 pr-3">Score</th>
                            <th className="py-2 text-right">Points Earned</th>
                          </tr>
                        </thead>
                        <tbody className="divide-y divide-stone-800">
                          {dailyScore.factors.map((f) => (
                            <tr key={f.id} className="text-stone-200">
                              <td className="py-2.5 pr-3 font-semibold text-white">{f.name}</td>
                              <td className="py-2.5 pr-3 text-stone-400">{f.description}</td>
                              <td className="py-2.5 pr-3 font-mono">{Math.round(f.weight * 100)}%</td>
                              <td className="py-2.5 pr-3 font-mono">{f.score}%</td>
                              <td className="py-2.5 text-right font-mono font-bold text-emerald-400">
                                {f.pointsEarned.toFixed(1)} / {(f.weight * 100).toFixed(1)}
                              </td>
                            </tr>
                          ))}
                          <tr className="border-t border-stone-700 text-white font-bold">
                            <td colSpan={2} className="py-3 pr-3 text-emerald-400 uppercase tracking-wide">
                              Total Composite Score
                            </td>
                            <td className="py-3 pr-3 font-mono">100%</td>
                            <td className="py-3 pr-3 font-mono">—</td>
                            <td className="py-3 text-right font-mono text-emerald-400 text-sm">
                              {dailyScore.totalScore} / 100 pts
                            </td>
                          </tr>
                        </tbody>
                      </table>
                    </div>
                  </div>
              </div>
            )}
          </div>

          {/* Daily Visualizations Row */}
          <div className="grid grid-cols-1 lg:grid-cols-12 gap-6">
            {/* Left Column: Study Sessions, Top 3 Priorities Status & Focus Sessions (7 cols) */}
            <div className="lg:col-span-7 space-y-6">
              {/* Daily Study Session Tracking Card (GK, Indian Polity, 1h 20m, 80 Q, 64 Corr, 80% Acc) */}
              {dailyStudyTasks.length > 0 && (
                <div className="bg-white dark:bg-stone-900 rounded-2xl border border-indigo-200/90 dark:border-indigo-900/50 p-5 shadow-xs bg-gradient-to-br from-indigo-50/40 via-white to-white dark:from-indigo-950/20 dark:via-stone-900 dark:to-stone-900 transition-colors">
                  <div className="flex items-center justify-between mb-4 pb-3 border-b border-indigo-100 dark:border-indigo-950/60">
                    <div className="flex items-center space-x-2.5">
                      <div className="w-8 h-8 rounded-lg bg-indigo-100 dark:bg-indigo-950/60 text-indigo-700 dark:text-indigo-400 flex items-center justify-center font-bold">
                        <GraduationCap className="w-4 h-4" />
                      </div>
                      <div>
                        <h3 className="text-sm font-bold text-stone-900 dark:text-stone-100 tracking-tight">
                          Study Session Tracking
                        </h3>
                        <p className="text-[11px] text-stone-500 dark:text-stone-400">
                          Academic study log with subject, topic, question stats and accuracy.
                        </p>
                      </div>
                    </div>
                    <span className="text-xs font-bold px-2.5 py-1 rounded-lg bg-indigo-100 dark:bg-indigo-950/60 text-indigo-800 dark:text-indigo-300 border border-indigo-200 dark:border-indigo-800 font-mono tabular-nums">
                      {dailyStudyTasks.length} Tracked Session{dailyStudyTasks.length > 1 ? 's' : ''}
                    </span>
                  </div>

                  <div className="space-y-3">
                    {dailyStudyTasks.map((task) => (
                      <div
                        key={task.id}
                        className="p-4 rounded-xl border border-indigo-200/80 dark:border-indigo-900/50 bg-white dark:bg-stone-900 space-y-3 shadow-2xs transition-colors"
                      >
                        <div className="flex items-start justify-between gap-3">
                          <div>
                            <div className="flex items-center space-x-2">
                              <span className="text-xs font-extrabold uppercase tracking-wider text-indigo-600 dark:text-indigo-400">
                                {task.category || 'Study'}
                              </span>
                              <span className="text-stone-300 dark:text-stone-600">•</span>
                              <h4 className="text-sm font-bold text-stone-900 dark:text-stone-100">
                                {task.title}
                              </h4>
                            </div>
                            <div className="flex items-center space-x-2 mt-1.5 flex-wrap gap-y-1">
                              <span className="inline-flex items-center space-x-1 px-2.5 py-0.5 rounded-md font-extrabold bg-indigo-600 text-white text-xs shadow-2xs">
                                <span>Subject:</span>
                                <span className="underline decoration-indigo-300">{task.studySubject}</span>
                              </span>
                              {task.studyTopic && (
                                <span className="inline-flex items-center space-x-1 px-2.5 py-0.5 rounded-md text-xs font-semibold bg-indigo-50 dark:bg-indigo-950/60 text-indigo-950 dark:text-indigo-200 border border-indigo-200 dark:border-indigo-800">
                                  <span className="text-indigo-600 dark:text-indigo-400 font-normal">Topic:</span>
                                  <strong className="font-bold">{task.studyTopic}</strong>
                                </span>
                              )}
                            </div>
                          </div>

                          {task.studyDurationMinutes && (
                            <div className="text-right shrink-0">
                              <div className="text-[10px] uppercase font-bold text-stone-400 dark:text-stone-500">Study Time</div>
                              <span className="text-sm sm:text-base font-black font-mono text-stone-900 dark:text-stone-100 bg-stone-100 dark:bg-stone-800 px-2.5 py-1 rounded-lg border border-stone-200 dark:border-stone-700 tabular-nums">
                                {Math.floor(task.studyDurationMinutes / 60) > 0 ? `${Math.floor(task.studyDurationMinutes / 60)}h ` : ''}
                                {task.studyDurationMinutes % 60 > 0 ? `${task.studyDurationMinutes % 60}m` : ''}
                              </span>
                            </div>
                          )}
                        </div>

                        {(task.questionsAttempted !== undefined || task.accuracy !== undefined) && (
                          <div className="pt-3 border-t border-stone-100 dark:border-stone-800 flex items-center justify-between text-xs flex-wrap gap-2">
                            <div className="flex items-center space-x-3">
                              <span className="text-stone-600 dark:text-stone-400">
                                Questions: <strong className="text-stone-900 dark:text-stone-100 font-bold tabular-nums">{task.questionsAttempted}</strong>
                              </span>
                              {task.questionsCorrect !== undefined && (
                                <span className="text-stone-600 dark:text-stone-400">
                                  Correct: <strong className="text-emerald-700 dark:text-emerald-400 font-bold tabular-nums">{task.questionsCorrect}</strong>
                                </span>
                              )}
                            </div>
                            {task.accuracy !== undefined && (
                              <div className="flex items-center space-x-1.5">
                                <span className="text-stone-500 dark:text-stone-400 font-medium">Accuracy:</span>
                                <span
                                  className={`px-2.5 py-0.5 rounded-md text-xs font-black border tabular-nums ${
                                    task.accuracy >= 80
                                      ? 'bg-emerald-50 dark:bg-emerald-950/50 text-emerald-800 dark:text-emerald-300 border-emerald-300 dark:border-emerald-800'
                                      : task.accuracy >= 60
                                      ? 'bg-amber-50 dark:bg-amber-950/50 text-amber-800 dark:text-amber-300 border-amber-300 dark:border-amber-800'
                                      : 'bg-rose-50 dark:bg-rose-950/50 text-rose-800 dark:text-rose-300 border-rose-300 dark:border-rose-800'
                                  }`}
                                >
                                  {task.accuracy}%
                                </span>
                              </div>
                            )}
                          </div>
                        )}
                      </div>
                    ))}
                  </div>
                </div>
              )}

              {/* Daily Top 3 Execution Card */}
              <div className="bg-white dark:bg-stone-900 rounded-2xl border border-stone-200 dark:border-stone-800 p-5 shadow-xs transition-colors">
                <div className="flex items-center justify-between mb-4">
                  <div className="flex items-center space-x-2">
                    <Sparkles className="w-5 h-5 text-amber-500" />
                    <h3 className="text-sm font-bold text-stone-900 dark:text-stone-100 tracking-tight">
                      Top 3 Non-Negotiable Priorities Execution
                    </h3>
                  </div>
                  <span className="text-xs font-semibold px-2 py-0.5 rounded-full bg-amber-50 dark:bg-amber-950/60 text-amber-800 dark:text-amber-200 border border-amber-200 dark:border-amber-800 tabular-nums">
                    {dailyScore.top3Completed}/{dailyScore.top3Total} Done
                  </span>
                </div>

                {top3Items.length === 0 ? (
                  <div className="text-center py-6 text-stone-400 dark:text-stone-500 text-xs">
                    No Top 3 priorities tagged for this date. Go to Daily Tasks to set your top 3.
                  </div>
                ) : (
                  <div className="space-y-2.5">
                    {top3Items.map((item, idx) => (
                      <div
                        key={item.id}
                        className={`flex items-center justify-between p-3 rounded-xl border transition-all ${
                          item.completed
                            ? 'bg-emerald-50/40 dark:bg-emerald-950/20 border-emerald-200/80 dark:border-emerald-900/50 text-stone-700 dark:text-stone-300'
                            : 'bg-stone-50/60 dark:bg-stone-800/60 border-stone-200 dark:border-stone-700 text-stone-900 dark:text-stone-100'
                        }`}
                      >
                        <div className="flex items-center space-x-3 min-w-0">
                          <span
                            className={`w-6 h-6 rounded-full flex items-center justify-center text-xs font-bold shrink-0 ${
                              item.completed
                                ? 'bg-emerald-600 text-white'
                                : 'bg-amber-100 dark:bg-amber-950/80 text-amber-800 dark:text-amber-200 border border-amber-300 dark:border-amber-700'
                            }`}
                          >
                            {item.completed ? <Check className="w-3.5 h-3.5" /> : idx + 1}
                          </span>
                          <div className="min-w-0">
                            <p
                              className={`text-xs sm:text-sm font-medium truncate ${
                                item.completed ? 'line-through text-stone-400 dark:text-stone-500' : 'text-stone-900 dark:text-stone-100'
                              }`}
                            >
                              {item.title}
                            </p>
                            <span className="text-[10px] text-stone-500 dark:text-stone-400">{item.category}</span>
                          </div>
                        </div>

                        <span
                          className={`text-xs px-2 py-0.5 rounded-full font-medium shrink-0 ${
                            item.completed
                              ? 'bg-emerald-100 dark:bg-emerald-950/60 text-emerald-800 dark:text-emerald-300'
                              : 'bg-stone-200/80 dark:bg-stone-700 text-stone-600 dark:text-stone-300'
                          }`}
                        >
                          {item.completed ? 'Achieved' : 'Pending'}
                        </span>
                      </div>
                    ))}
                  </div>
                )}
              </div>

              {/* Verified Focus Sessions for Today */}
              <div className="bg-white dark:bg-stone-900 rounded-2xl border border-stone-200 dark:border-stone-800 p-5 shadow-xs transition-colors">
                <div className="flex items-center justify-between mb-4">
                  <div className="flex items-center space-x-2">
                    <Clock className="w-5 h-5 text-blue-600 dark:text-blue-400" />
                    <h3 className="text-sm font-bold text-stone-900 dark:text-stone-100 tracking-tight">
                      Focus Sessions Logged ({dailyScore.factors.find((f) => f.id === 'focus_time')?.rawValueDisplay})
                    </h3>
                  </div>
                  <span className="text-xs text-stone-500 dark:text-stone-400 font-medium">
                    Goal: 3h 20m deep study
                  </span>
                </div>

                {dayFocusSessions.length === 0 ? (
                  <div className="text-center py-6 text-stone-400 dark:text-stone-500 text-xs">
                    No focus sessions recorded on this date. Use Focus Mode to log timed deep work.
                  </div>
                ) : (
                  <div className="space-y-2.5">
                    {dayFocusSessions.map((session) => {
                      const mins = secondsToTrackedMinutes(session.actualSecondsSpent || 0);
                      const timeStr = mins > 0 ? formatTrackedDuration(mins) : '0m';

                      return (
                        <div
                          key={session.id}
                          className="flex items-center justify-between p-3 rounded-xl bg-stone-50 dark:bg-stone-800 border border-stone-200 dark:border-stone-700 text-xs"
                        >
                          <div className="flex items-center space-x-2.5 min-w-0">
                            <div className="w-2 h-2 rounded-full bg-emerald-500 shrink-0" />
                            <div className="min-w-0">
                              <p className="font-semibold text-stone-900 dark:text-stone-100 truncate">
                                {session.taskTitle}
                              </p>
                              <div className="flex items-center space-x-2 text-[10px] text-stone-500 dark:text-stone-400 mt-0.5">
                                <span>{session.taskCategory || 'General'}</span>
                                <span>•</span>
                                <span>Mode: {session.mode}</span>
                                {session.notes && (
                                  <>
                                    <span>•</span>
                                    <span className="italic truncate max-w-xs">{session.notes}</span>
                                  </>
                                )}
                              </div>
                            </div>
                          </div>

                          <div className="text-right shrink-0 pl-2">
                            <span className="font-mono font-bold text-stone-900 dark:text-stone-100 text-xs sm:text-sm tabular-nums">
                              {timeStr}
                            </span>
                          </div>
                        </div>
                      );
                    })}
                  </div>
                )}
              </div>
            </div>

            {/* Right Column: Category Distribution & Planned vs Completed (5 cols) */}
            <div className="lg:col-span-5 space-y-6">
              {/* Category Time Allocation Donut/List */}
              <div className="bg-white dark:bg-stone-900 rounded-2xl border border-stone-200 dark:border-stone-800 p-5 shadow-xs transition-colors">
                <div className="flex items-center justify-between mb-4">
                  <h3 className="text-sm font-bold text-stone-900 dark:text-stone-100 tracking-tight">
                    Subject / Category Focus
                  </h3>
                  <span className="text-xs text-stone-500 dark:text-stone-400">Balance Metric</span>
                </div>

                <div className="space-y-3">
                  {weeklyData.categoryDistribution.map((cat) => {
                    const totalFocus = weeklyData.totalFocusSeconds > 0 ? weeklyData.totalFocusSeconds / 60 : 1;
                    const catPct = Math.round((cat.focusMinutes / totalFocus) * 100);

                    return (
                      <div key={cat.category} className="space-y-1">
                        <div className="flex items-center justify-between text-xs">
                          <span className="font-semibold text-stone-800 dark:text-stone-200">{cat.category}</span>
                          <span className="text-stone-500 dark:text-stone-400 font-mono tabular-nums">
                            {cat.focusMinutes >= 60
                              ? `${Math.floor(cat.focusMinutes / 60)}h ${cat.focusMinutes % 60}m`
                              : `${cat.focusMinutes}m`}
                            {' '}({catPct}%)
                          </span>
                        </div>
                        <div className="w-full bg-stone-100 dark:bg-stone-800 rounded-full h-2 overflow-hidden">
                          <div
                            className="h-2 rounded-full transition-all"
                            style={{
                              width: `${Math.min(100, Math.max(5, catPct))}%`,
                              backgroundColor: cat.color || '#059669',
                            }}
                          />
                        </div>
                      </div>
                    );
                  })}
                </div>
              </div>

              {/* Planned vs Completed Breakdown */}
              <div className="bg-white dark:bg-stone-900 rounded-2xl border border-stone-200 dark:border-stone-800 p-5 shadow-xs transition-colors">
                <div className="flex items-center justify-between mb-4">
                  <h3 className="text-sm font-bold text-stone-900 dark:text-stone-100 tracking-tight">
                    Planned vs Completed Tasks
                  </h3>
                  <span className="text-xs font-semibold px-2 py-0.5 rounded-full bg-emerald-50 dark:bg-emerald-950/60 text-emerald-800 dark:text-emerald-300 border border-emerald-200 dark:border-emerald-800 tabular-nums">
                    {dailyScore.tasksCompleted}/{dailyScore.tasksTotal} Items
                  </span>
                </div>

                <div className="p-4 bg-stone-50 dark:bg-stone-850 rounded-xl border border-stone-200 dark:border-stone-800 space-y-3">
                  <div className="flex items-center justify-between text-xs">
                    <span className="text-stone-600 dark:text-stone-400">Completion Fulfillment:</span>
                    <span className="font-bold text-stone-900 dark:text-stone-100 font-mono tabular-nums">
                      {dailyScore.plannedVsCompletedPercentage}%
                    </span>
                  </div>
                  <div className="w-full bg-stone-200 dark:bg-stone-800 rounded-full h-2.5 overflow-hidden">
                    <div
                      className="h-2.5 rounded-full bg-emerald-600 transition-all"
                      style={{ width: `${dailyScore.plannedVsCompletedPercentage}%` }}
                    />
                  </div>
                  <div className="flex items-center justify-between text-[11px] text-stone-500 dark:text-stone-400 pt-1">
                    <span>{dailyScore.tasksCompleted} Completed</span>
                    <span>{Math.max(0, dailyScore.tasksTotal - dailyScore.tasksCompleted)} Remaining</span>
                  </div>
                </div>

                {onSwitchToTasksView && (
                  <button
                    id="switch-to-tasks-btn"
                    onClick={onSwitchToTasksView}
                    className="w-full mt-4 flex items-center justify-center space-x-1.5 py-2 px-3 rounded-lg border border-stone-200 dark:border-stone-700 text-xs font-semibold text-stone-700 dark:text-stone-300 hover:bg-stone-50 dark:hover:bg-stone-800 transition-colors cursor-pointer"
                  >
                    <ListTodo className="w-3.5 h-3.5 text-stone-500 dark:text-stone-400" />
                    <span>View & Edit Daily Tasks</span>
                  </button>
                )}
              </div>
            </div>
          </div>

          {/* 7-Day Hours Comparison: Tasks vs. Study Sessions */}
          <TaskVsStudyBarChart
            selectedDate={selectedDate}
            onSelectDate={onSelectDate}
            refreshTrigger={refreshTrigger}
          />
        </div>
      )}

      {/* =========================================================================
          VIEW 2: WEEKLY PRODUCTIVITY VIEW
          ========================================================================= */}
      {viewMode === 'weekly' && (
        <div className="space-y-6">
          {/* Main Weekly Productivity Review Section */}
          {weeklyReview && (
            <WeeklyReviewSummaryCard
              review={weeklyReview}
              onOpenFullModal={() => setIsWeeklyReviewModalOpen(true)}
            />
          )}

          {/* AI Productivity Coach Section */}
          <AICoachCard
            targetDateStr={selectedDate}
          />

          {/* Weekly Summary Cards Banner */}
          <div className="grid grid-cols-2 sm:grid-cols-3 lg:grid-cols-6 gap-3">
            {/* Average Productivity */}
            <div className="bg-white dark:bg-stone-900 rounded-xl p-4 border border-stone-200 dark:border-stone-800 shadow-xs flex flex-col justify-between">
              <div className="flex items-center justify-between text-stone-500 dark:text-stone-400 mb-1">
                <span className="text-xs font-medium uppercase tracking-wider">Avg Score</span>
                <TrendingUp className="w-4 h-4 text-emerald-600 dark:text-emerald-400" />
              </div>
              <div className="flex items-baseline space-x-1">
                <span className="text-2xl font-extrabold text-stone-900 dark:text-stone-100">{weeklyData.averageScore}%</span>
                <span className="text-xs text-stone-500 dark:text-stone-400">weekly</span>
              </div>
            </div>

            {/* Total Deep Focus */}
            <div className="bg-white dark:bg-stone-900 rounded-xl p-4 border border-stone-200 dark:border-stone-800 shadow-xs flex flex-col justify-between">
              <div className="flex items-center justify-between text-stone-500 dark:text-stone-400 mb-1">
                <span className="text-xs font-medium uppercase tracking-wider">Total Focus</span>
                <Clock className="w-4 h-4 text-blue-600 dark:text-blue-400" />
              </div>
              <div className="flex items-baseline space-x-1">
                <span className="text-2xl font-extrabold text-stone-900 dark:text-stone-100">
                  {Math.floor(weeklyData.totalFocusSeconds / 3600)}h {Math.round((weeklyData.totalFocusSeconds % 3600) / 60)}m
                </span>
              </div>
            </div>

            {/* Tasks Completed */}
            <div className="bg-white dark:bg-stone-900 rounded-xl p-4 border border-stone-200 dark:border-stone-800 shadow-xs flex flex-col justify-between">
              <div className="flex items-center justify-between text-stone-500 dark:text-stone-400 mb-1">
                <span className="text-xs font-medium uppercase tracking-wider">Tasks Done</span>
                <CheckCircle2 className="w-4 h-4 text-emerald-600 dark:text-emerald-400" />
              </div>
              <div className="flex items-baseline space-x-1">
                <span className="text-2xl font-extrabold text-stone-900 dark:text-stone-100">
                  {weeklyData.totalTasksCompleted}
                </span>
                <span className="text-xs text-stone-500 dark:text-stone-400">/ {weeklyData.totalTasksPlanned}</span>
              </div>
            </div>

            {/* Top 3 Execution */}
            <div className="bg-white dark:bg-stone-900 rounded-xl p-4 border border-stone-200 dark:border-stone-800 shadow-xs flex flex-col justify-between">
              <div className="flex items-center justify-between text-stone-500 dark:text-stone-400 mb-1">
                <span className="text-xs font-medium uppercase tracking-wider">Top 3 Ratio</span>
                <Sparkles className="w-4 h-4 text-amber-500" />
              </div>
              <div className="flex items-baseline space-x-1">
                <span className="text-2xl font-extrabold text-stone-900 dark:text-stone-100">
                  {weeklyData.totalTop3Completed}
                </span>
                <span className="text-xs text-stone-500 dark:text-stone-400">/ {weeklyData.totalTop3Planned}</span>
              </div>
            </div>

            {/* Weekly Consistency */}
            <div className="bg-white dark:bg-stone-900 rounded-xl p-4 border border-stone-200 dark:border-stone-800 shadow-xs flex flex-col justify-between">
              <div className="flex items-center justify-between text-stone-500 dark:text-stone-400 mb-1">
                <span className="text-xs font-medium uppercase tracking-wider">Consistency</span>
                <Flame className="w-4 h-4 text-orange-500" />
              </div>
              <div className="flex items-baseline space-x-1">
                <span className="text-2xl font-extrabold text-stone-900 dark:text-stone-100">{weeklyData.overallConsistency}%</span>
                <span className="text-xs text-stone-500 dark:text-stone-400">active</span>
              </div>
            </div>

            {/* Best Day */}
            <div className="bg-white dark:bg-stone-900 rounded-xl p-4 border border-stone-200 dark:border-stone-800 shadow-xs flex flex-col justify-between">
              <div className="flex items-center justify-between text-stone-500 dark:text-stone-400 mb-1">
                <span className="text-xs font-medium uppercase tracking-wider">Peak Day</span>
                <Sparkles className="w-4 h-4 text-purple-600 dark:text-purple-400" />
              </div>
              <div className="flex items-baseline space-x-1">
                <span className="text-xl font-extrabold text-stone-900 dark:text-stone-100">{weeklyData.bestDay.dayName}</span>
                <span className="text-xs font-semibold text-emerald-600 dark:text-emerald-400">({weeklyData.bestDay.score}%)</span>
              </div>
            </div>
          </div>

          {/* Chart 1: Daily Productivity Score & Focus Hours Trend */}
          <div className="bg-white dark:bg-stone-900 rounded-2xl border border-stone-200 dark:border-stone-800 p-5 sm:p-6 shadow-xs">
            <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-2 mb-6">
              <div>
                <h3 className="text-base font-bold text-stone-900 dark:text-stone-100 tracking-tight">
                  Daily Productivity & Focus Hours Trend
                </h3>
                <p className="text-xs text-stone-500 dark:text-stone-400">
                  Dual-axis visualization showing focus hours (bars) vs weighted productivity score (line).
                </p>
              </div>
              <div className="flex items-center space-x-4 text-xs">
                <div className="flex items-center space-x-1.5">
                  <div className="w-3 h-3 rounded-sm bg-indigo-600" />
                  <span className="text-stone-600 dark:text-stone-400 font-medium">Focus Hours</span>
                </div>
                <div className="flex items-center space-x-1.5">
                  <div className="w-3 h-1 bg-emerald-600 rounded-full" />
                  <span className="text-stone-600 dark:text-stone-400 font-medium">Productivity Score (%)</span>
                </div>
              </div>
            </div>

            <div className="w-full h-72">
              <ResponsiveContainer width="100%" height="100%">
                <ComposedChart data={weeklyChartData} margin={{ top: 10, right: 10, left: -15, bottom: 0 }}>
                  <CartesianGrid strokeDasharray="3 3" vertical={false} stroke="#78716c" strokeOpacity={0.2} />
                  <XAxis
                    dataKey="name"
                    tickLine={false}
                    stroke="#78716c"
                    fontSize={12}
                    tick={{ fill: '#78716c' }}
                  />
                  {/* Left Y Axis for Focus Hours */}
                  <YAxis
                    yAxisId="left"
                    orientation="left"
                    stroke="#6366f1"
                    fontSize={11}
                    tickFormatter={(v) => `${v}h`}
                    domain={[0, 'dataMax + 1']}
                  />
                  {/* Right Y Axis for Productivity Score */}
                  <YAxis
                    yAxisId="right"
                    orientation="right"
                    stroke="#059669"
                    fontSize={11}
                    tickFormatter={(v) => `${v}%`}
                    domain={[0, 100]}
                  />
                  <Tooltip
                    content={({ active, payload }) => {
                      if (active && payload && payload.length) {
                        const d = payload[0].payload;
                        return (
                          <div className="bg-stone-900 text-white rounded-xl p-3 shadow-lg text-xs space-y-1.5 border border-stone-700">
                            <div className="font-bold text-stone-200 border-b border-stone-800 pb-1">
                              {d.fullDate} {d.isToday && '(Today)'}
                            </div>
                            <div className="flex items-center justify-between space-x-4">
                              <span className="text-stone-400">Productivity Score:</span>
                              <span className="font-bold text-emerald-400">{d.score}%</span>
                            </div>
                            <div className="flex items-center justify-between space-x-4">
                              <span className="text-stone-400">Focus Time:</span>
                              <span className="font-bold text-indigo-300">{d.focusHours}h ({d.focusMins}m)</span>
                            </div>
                            <div className="flex items-center justify-between space-x-4">
                              <span className="text-stone-400">Tasks Completed:</span>
                              <span className="font-bold text-stone-200">
                                {d.tasksCompleted}/{d.tasksTotal}
                              </span>
                            </div>
                            <div className="flex items-center justify-between space-x-4">
                              <span className="text-stone-400">Top 3 Executed:</span>
                              <span className="font-bold text-amber-300">
                                {d.top3Completed}/{d.top3Total}
                              </span>
                            </div>
                          </div>
                        );
                      }
                      return null;
                    }}
                  />
                  <Bar
                    yAxisId="left"
                    dataKey="focusHours"
                    name="Focus Hours"
                    fill="#4f46e5"
                    radius={[6, 6, 0, 0]}
                    maxBarSize={40}
                  />
                  <Line
                    yAxisId="right"
                    type="monotone"
                    dataKey="score"
                    name="Productivity Score"
                    stroke="#059669"
                    strokeWidth={3}
                    dot={{ fill: '#059669', r: 4, strokeWidth: 2, stroke: '#ffffff' }}
                    activeDot={{ r: 6, fill: '#10b981' }}
                  />
                </ComposedChart>
              </ResponsiveContainer>
            </div>
          </div>

          {/* Dedicated Recharts Bar Chart: Tasks vs. Study Sessions Over the Last 7 Days */}
          <TaskVsStudyBarChart
            selectedDate={selectedDate}
            onSelectDate={onSelectDate}
            refreshTrigger={refreshTrigger}
          />

          {/* Dedicated Section: Weekly Subject-Wise Study Time */}
          <div className="bg-white dark:bg-stone-900 rounded-2xl border border-indigo-200 dark:border-indigo-900/60 p-5 sm:p-6 shadow-xs bg-gradient-to-br from-indigo-50/20 via-white to-white dark:from-indigo-950/25 dark:via-stone-900 dark:to-stone-900">
            <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-3 mb-6 pb-4 border-b border-stone-200 dark:border-stone-800">
              <div className="flex items-center space-x-3">
                <div className="w-10 h-10 rounded-xl bg-indigo-600 text-white flex items-center justify-center font-bold shadow-xs">
                  <GraduationCap className="w-5 h-5" />
                </div>
                <div>
                  <h3 className="text-base font-bold text-stone-900 dark:text-stone-100 tracking-tight flex items-center space-x-2">
                    <span>Weekly Subject-Wise Study Time</span>
                  </h3>
                  <p className="text-xs text-stone-500 dark:text-stone-400">
                    CGL & Academic exam preparation breakdown across subjects.
                  </p>
                </div>
              </div>

              {/* Summary Stats Badges */}
              <div className="flex items-center gap-2 flex-wrap">
                <div className="px-3 py-1.5 rounded-xl bg-stone-100 dark:bg-stone-850 border border-stone-200 dark:border-stone-800 flex items-center space-x-2 text-xs">
                  <Clock className="w-3.5 h-3.5 text-stone-500 dark:text-stone-400" />
                  <span className="text-stone-600 dark:text-stone-400 font-medium">Total Study:</span>
                  <span className="font-mono font-bold text-stone-900 dark:text-stone-100">{totalWeeklyStudyFormatted}</span>
                </div>
                <div className="px-3 py-1.5 rounded-xl bg-emerald-50 dark:bg-emerald-950/40 border border-emerald-200 dark:border-emerald-800/70 flex items-center space-x-2 text-xs">
                  <Target className="w-3.5 h-3.5 text-emerald-600 dark:text-emerald-400" />
                  <span className="text-emerald-800 dark:text-emerald-300 font-medium">Questions:</span>
                  <span className="font-mono font-bold text-emerald-900 dark:text-emerald-200">{totalWeeklyQuestionsAttempted} ({overallStudyAccuracy}% Acc)</span>
                </div>
              </div>
            </div>

            {/* Subject Grid with Canonical User Specification (GK 5h 20m, Quant 4h 10m, Reasoning 3h 40m, English 3h 15m) */}
            <div className="grid grid-cols-1 md:grid-cols-2 lg:grid-cols-4 gap-4 mb-6">
              {weeklyData.subjectStudyTimes.map((subj) => {
                const pct = totalWeeklyStudyMinutes > 0 ? Math.round((subj.studyMinutes / totalWeeklyStudyMinutes) * 100) : 0;
                return (
                  <div
                    key={subj.subject}
                    className="p-4 rounded-xl border border-stone-200 dark:border-stone-800 bg-stone-50/50 dark:bg-stone-850/70 hover:bg-stone-50 dark:hover:bg-stone-850 transition-all flex flex-col justify-between"
                  >
                    <div>
                      <div className="flex items-center justify-between mb-2">
                        <div className="flex items-center space-x-2">
                          <div
                            className="w-3 h-3 rounded-md shrink-0"
                            style={{ backgroundColor: subj.color }}
                          />
                          <h4 className="text-sm font-bold text-stone-900 dark:text-stone-100">
                            {subj.subject}
                          </h4>
                        </div>
                        <span className="text-xs font-mono font-extrabold px-2 py-0.5 rounded-md bg-white dark:bg-stone-900 border border-stone-200 dark:border-stone-700 text-stone-900 dark:text-stone-100 shadow-2xs">
                          {subj.formattedDuration}
                        </span>
                      </div>

                      {/* Progress bar proportional to weekly total */}
                      <div className="w-full bg-stone-200/80 dark:bg-stone-800 rounded-full h-2 mb-3 overflow-hidden">
                        <div
                          className="h-2 rounded-full transition-all"
                          style={{
                            width: `${Math.max(8, pct)}%`,
                            backgroundColor: subj.color,
                          }}
                        />
                      </div>

                      {/* Topic Tags */}
                      {subj.topics && subj.topics.length > 0 && (
                        <div className="flex flex-wrap gap-1 mb-3">
                          {subj.topics.slice(0, 3).map((topic) => (
                            <span
                              key={topic}
                              className="text-[10px] px-1.5 py-0.5 rounded bg-white dark:bg-stone-900 text-stone-600 dark:text-stone-300 border border-stone-200 dark:border-stone-700 truncate max-w-[120px]"
                              title={topic}
                            >
                              {topic}
                            </span>
                          ))}
                        </div>
                      )}
                    </div>

                    {/* Questions & Accuracy Footer */}
                    <div className="pt-2.5 border-t border-stone-200/80 dark:border-stone-800 flex items-center justify-between text-xs">
                      <span className="text-stone-500 dark:text-stone-400 font-medium">
                        {subj.questionsAttempted} Qs ({subj.questionsCorrect} corr)
                      </span>
                      <span
                        className={`font-mono font-bold px-1.5 py-0.5 rounded text-[11px] ${
                          subj.accuracy >= 80
                            ? 'bg-emerald-100 dark:bg-emerald-950/60 text-emerald-800 dark:text-emerald-300'
                            : subj.accuracy >= 70
                            ? 'bg-amber-100 dark:bg-amber-950/60 text-amber-800 dark:text-amber-300'
                            : 'bg-stone-200 dark:bg-stone-800 text-stone-700 dark:text-stone-300'
                        }`}
                      >
                        {subj.accuracy}%
                      </span>
                    </div>
                  </div>
                );
              })}
            </div>

            {/* Quick-Reference Weekly Breakdown matching exact user example */}
            <div className="p-4 bg-stone-900 dark:bg-stone-950 text-white rounded-xl border border-stone-800 flex flex-col sm:flex-row sm:items-center justify-between gap-4">
              <div>
                <span className="text-[11px] font-bold text-stone-400 uppercase tracking-wider block">
                  Subject-Wise Time Table
                </span>
                <span className="text-xs text-stone-300">
                  Total aggregated study time across all recorded prep sessions this week.
                </span>
              </div>
              <div className="grid grid-cols-2 sm:grid-cols-4 gap-3 text-xs">
                {weeklyData.subjectStudyTimes.map((s) => (
                  <div key={s.subject} className="flex items-baseline space-x-2 bg-stone-800/90 px-3 py-1.5 rounded-lg border border-stone-700">
                    <span className="font-semibold text-stone-300 w-20 truncate">{s.subject}</span>
                    <span className="font-mono font-extrabold text-emerald-400">{s.formattedDuration}</span>
                  </div>
                ))}
              </div>
            </div>
          </div>

          {/* Charts Row: Planned vs Completed & Subject Focus Distribution */}
          <div className="grid grid-cols-1 lg:grid-cols-12 gap-6">
            {/* Chart 2: Planned vs Completed Tasks Bar Chart (7 cols) */}
            <div className="lg:col-span-7 bg-white dark:bg-stone-900 rounded-2xl border border-stone-200 dark:border-stone-800 p-5 sm:p-6 shadow-xs">
              <div className="flex items-center justify-between mb-4">
                <div>
                  <h3 className="text-sm font-bold text-stone-900 dark:text-stone-100 tracking-tight">
                    Planned vs. Completed Tasks Comparison
                  </h3>
                  <p className="text-xs text-stone-500 dark:text-stone-400">
                    Fulfillment rates day-by-day across the active week.
                  </p>
                </div>
                <span className="text-xs font-semibold tabular-nums px-2 py-0.5 rounded-lg bg-stone-100 dark:bg-stone-800 text-stone-700 dark:text-stone-300">
                  {weeklyData.totalTasksCompleted} / {weeklyData.totalTasksPlanned} Total
                </span>
              </div>

              <div className="w-full h-64">
                <ResponsiveContainer width="100%" height="100%">
                  <BarChart data={plannedVsCompletedData} margin={{ top: 10, right: 10, left: -20, bottom: 0 }}>
                    <CartesianGrid strokeDasharray="3 3" vertical={false} stroke="#e7e5e4" strokeOpacity={0.45} />
                    <XAxis dataKey="name" tickLine={false} stroke="#78716c" fontSize={12} />
                    <YAxis allowDecimals={false} fontSize={11} stroke="#78716c" />
                    <Tooltip
                      content={({ active, payload }) => {
                        if (active && payload && payload.length) {
                          const d = payload[0].payload;
                          return (
                            <div className="bg-stone-900 text-white rounded-xl p-3 shadow-lg text-xs space-y-1 border border-stone-700">
                              <div className="font-bold text-stone-200">{d.fullDate}</div>
                              <div className="text-emerald-400 font-semibold">
                                Completed: {d.Completed} items
                              </div>
                              <div className="text-stone-400">Planned Total: {d.Planned} items</div>
                              <div className="text-indigo-300">Completion Rate: {d.Rate}%</div>
                            </div>
                          );
                        }
                        return null;
                      }}
                    />
                    <Legend wrapperStyle={{ fontSize: '11px', paddingTop: '8px' }} />
                    <Bar dataKey="Completed" fill="#059669" radius={[4, 4, 0, 0]} />
                    <Bar dataKey="Pending" fill="#d6d3d1" radius={[4, 4, 0, 0]} />
                  </BarChart>
                </ResponsiveContainer>
              </div>
            </div>

            {/* Chart 3: Weekly Category & Balance Distribution (5 cols) */}
            <div className="lg:col-span-5 bg-white dark:bg-stone-900 rounded-2xl border border-stone-200 dark:border-stone-800 p-5 sm:p-6 shadow-xs">
              <div className="flex items-center justify-between mb-4">
                <div>
                  <h3 className="text-sm font-bold text-stone-900 dark:text-stone-100 tracking-tight">
                    Weekly Category &amp; Balance Distribution
                  </h3>
                  <p className="text-xs text-stone-500 dark:text-stone-400">
                    Distribution of focus time across categories.
                  </p>
                </div>
              </div>

              <div className="space-y-3">
                {weeklyData.categoryDistribution.map((cat) => {
                  const totalHrs = (cat.focusMinutes / 60).toFixed(1);
                  const totalWeekMins = weeklyData.totalFocusSeconds > 0 ? weeklyData.totalFocusSeconds / 60 : 1;
                  const pct = Math.round((cat.focusMinutes / totalWeekMins) * 100);

                  return (
                    <div key={cat.category} className="space-y-1">
                      <div className="flex items-center justify-between text-xs">
                        <span className="font-semibold text-stone-800 dark:text-stone-200">{cat.category}</span>
                        <span className="text-stone-500 dark:text-stone-400 font-mono tabular-nums">
                          {totalHrs}h ({pct}%) • {cat.tasksCompleted}/{cat.tasksTotal} tasks
                        </span>
                      </div>
                      <div className="w-full bg-stone-100 dark:bg-stone-800 rounded-full h-2.5 overflow-hidden">
                        <div
                          className="h-2.5 rounded-full transition-all"
                          style={{
                            width: `${Math.min(100, Math.max(4, pct))}%`,
                            backgroundColor: cat.color,
                          }}
                        />
                      </div>
                    </div>
                  );
                })}
              </div>

              {/* 7-Day Top 3 Execution Matrix */}
              <div className="mt-6 pt-5 border-t border-stone-100 dark:border-stone-800">
                <h4 className="text-xs font-bold text-stone-700 dark:text-stone-300 uppercase tracking-wider mb-2.5">
                  Top 3 Execution Grid
                </h4>
                <div className="grid grid-cols-7 gap-1.5 text-center">
                  {weeklyData.dailyBreakdown.map((d) => {
                    const isPerfect = d.top3Completed === d.top3Total && d.top3Total > 0;
                    return (
                      <button
                        key={d.date}
                        onClick={() => {
                          onSelectDate(d.date);
                          setViewMode('daily');
                        }}
                        className={`p-2 rounded-lg border text-center transition-all cursor-pointer ${
                          d.isToday
                            ? 'ring-2 ring-emerald-500/50 border-emerald-500 bg-emerald-50/50 dark:bg-emerald-950/30'
                            : 'border-stone-200 dark:border-stone-800 hover:bg-stone-50 dark:hover:bg-stone-800'
                        }`}
                        title={`${d.fullDateLabel}: ${d.top3Completed}/${d.top3Total} Top 3 items completed`}
                      >
                        <div className="text-[10px] font-bold text-stone-500 dark:text-stone-400">{d.dayName}</div>
                        <div
                          className={`text-xs font-bold tabular-nums mt-0.5 ${
                            isPerfect
                              ? 'text-emerald-700 dark:text-emerald-400'
                              : 'text-stone-700 dark:text-stone-300'
                          }`}
                        >
                          {d.top3Completed}/{d.top3Total}
                        </div>
                      </button>
                    );
                  })}
                </div>
              </div>
            </div>
          </div>
        </div>
      )}

      {/* Goal-vs-Actual Streaks & Subject Share Trend Report (shown in Weekly & Monthly views) */}
      {(viewMode === 'weekly' || viewMode === 'monthly') && trendReport && (
        <StudyTrendReportsPanel
          report={trendReport}
          onSelectDate={(date) => {
            onSelectDate(date);
            setViewMode('daily');
          }}
        />
      )}

      {/* Peak-Hour Focus & Output Analytics (IST, 7d / 14d / 30d) */}
      <PeakHourAnalyticsCard
        referenceDate={selectedDate}
        refreshTrigger={refreshTrigger}
        onStartFocusSession={onStartFocusSession}
      />

      {/* Weekly Review Deep Drilldown Modal (lazy-loaded only when opened) */}
      {isWeeklyReviewModalOpen && weeklyReview && (
        <Suspense fallback={null}>
          <WeeklyReviewModal
            isOpen={isWeeklyReviewModalOpen}
            onClose={() => setIsWeeklyReviewModalOpen(false)}
            review={weeklyReview}
          />
        </Suspense>
      )}
    </div>
  );
});
