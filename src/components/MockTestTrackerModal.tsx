import React, { useState, useEffect, useMemo } from 'react';
import {
  Award,
  Plus,
  Trash2,
  X,
  Target,
  TrendingUp,
  TrendingDown,
  AlertTriangle,
  CalendarPlus,
  CheckCircle2,
} from 'lucide-react';
import {
  ResponsiveContainer,
  LineChart,
  Line,
  XAxis,
  YAxis,
  Tooltip,
  CartesianGrid,
} from 'recharts';
import { MockTestRecord } from '../types';
import { storageService, addDaysToDateKey } from '../services/storageService';
import {
  buildMockTestTrendData,
  analyzeMockTestSections,
  getWeakestSectionForSingleMock,
} from '../utils/studyLoopAnalytics';

interface MockTestTrackerModalProps {
  isOpen: boolean;
  onClose: () => void;
  todayDate: string;
  userId: string;
  onTaskScheduled?: () => void;
}

export const MockTestTrackerModal: React.FC<MockTestTrackerModalProps> = ({
  isOpen,
  onClose,
  todayDate,
  userId,
  onTaskScheduled,
}) => {
  const [mockTests, setMockTests] = useState<MockTestRecord[]>(() =>
    storageService.getMockTests(userId)
  );

  const [showAddForm, setShowAddForm] = useState(false);
  const [title, setTitle] = useState('');
  const [examType, setExamType] = useState('SSC CGL');
  const [date, setDate] = useState(todayDate);
  const [totalScore, setTotalScore] = useState('');
  const [maxScore, setMaxScore] = useState('200');
  const [accuracy, setAccuracy] = useState('');
  const [quantScore, setQuantScore] = useState('');
  const [reasoningScore, setReasoningScore] = useState('');
  const [englishScore, setEnglishScore] = useState('');
  const [gaScore, setGaScore] = useState('');
  const [timeSpentMinutes, setTimeSpentMinutes] = useState('60');
  const [notes, setNotes] = useState('');
  const [scheduleDay, setScheduleDay] = useState<'today' | 'tomorrow'>('today');
  const [scheduledNotice, setScheduledNotice] = useState<string | null>(null);

  // Refresh tests on open or storage update
  useEffect(() => {
    if (isOpen) {
      setMockTests(storageService.getMockTests(userId));
      setScheduledNotice(null);
    }
    const handleUpdate = (e: any) => {
      setMockTests(e?.detail || storageService.getMockTests(userId));
    };
    window.addEventListener('tracker:mock_tests_updated', handleUpdate);
    return () => {
      window.removeEventListener('tracker:mock_tests_updated', handleUpdate);
    };
  }, [isOpen, userId]);

  // Aggregate Stats
  const stats = useMemo(() => {
    if (mockTests.length === 0) {
      return { totalCount: 0, avgScore: 0, highestScore: 0, avgAccuracy: 0 };
    }
    const totalScoreSum = mockTests.reduce((sum, m) => sum + m.totalScore, 0);
    const avgScore = Math.round(totalScoreSum / mockTests.length);
    const highestScore = Math.max(...mockTests.map((m) => m.totalScore));
    const totalAccuracySum = mockTests.reduce((sum, m) => sum + (m.accuracy || 0), 0);
    const avgAccuracy = Math.round(totalAccuracySum / mockTests.length);

    return {
      totalCount: mockTests.length,
      avgScore,
      highestScore,
      avgAccuracy,
    };
  }, [mockTests]);

  const trendSummary = useMemo(() => buildMockTestTrendData(mockTests), [mockTests]);
  const sectionAnalysis = useMemo(() => analyzeMockTestSections(mockTests), [mockTests]);

  if (!isOpen) return null;

  const handleSaveMock = (e: React.FormEvent) => {
    e.preventDefault();
    if (!title.trim() || !totalScore) return;

    const parsedTotal = parseFloat(totalScore) || 0;
    const parsedMax = parseFloat(maxScore) || 200;
    const parsedAcc = accuracy ? parseFloat(accuracy) : Math.round((parsedTotal / parsedMax) * 100);

    const newRecord: MockTestRecord = {
      id: `mock_${Date.now()}_${Math.random().toString(36).substring(2, 6)}`,
      userId,
      date: date || todayDate,
      title: title.trim(),
      examType: examType || 'SSC CGL',
      totalScore: parsedTotal,
      maxScore: parsedMax,
      accuracy: parsedAcc,
      quantScore: quantScore ? parseFloat(quantScore) : undefined,
      reasoningScore: reasoningScore ? parseFloat(reasoningScore) : undefined,
      englishScore: englishScore ? parseFloat(englishScore) : undefined,
      generalAwarenessScore: gaScore ? parseFloat(gaScore) : undefined,
      timeSpentMinutes: timeSpentMinutes ? parseInt(timeSpentMinutes, 10) : undefined,
      notes: notes.trim() || undefined,
      createdAt: new Date().toISOString(),
    };

    storageService.saveMockTest(newRecord, userId);
    setMockTests(storageService.getMockTests(userId));

    // Reset form
    setTitle('');
    setTotalScore('');
    setAccuracy('');
    setQuantScore('');
    setReasoningScore('');
    setEnglishScore('');
    setGaScore('');
    setNotes('');
    setShowAddForm(false);
  };

  const handleDeleteMock = (id: string) => {
    storageService.deleteMockTest(id, userId);
    setMockTests(storageService.getMockTests(userId));
  };

  const handleScheduleWeakAreaDrill = (
    sectionLabel: string,
    studySubject: string,
    contextLabel?: string,
    targetDay: 'today' | 'tomorrow' = scheduleDay
  ) => {
    const targetDate = targetDay === 'tomorrow' ? addDaysToDateKey(todayDate, 1) : todayDate;
    const userCategories = storageService.getCategories();
    const matchedCategory =
      userCategories.find((c) => c.name.toLowerCase().includes(studySubject.toLowerCase()))?.name ||
      userCategories[0]?.name ||
      'Personal Learning';

    storageService.saveTask({
      userId,
      title: `Weak-Area Drill: ${sectionLabel}`,
      category: matchedCategory,
      date: targetDate,
      duration: '45m',
      description: contextLabel
        ? `Targeted mock test improvement session based on ${contextLabel}. Focus on high-error question types and speed.`
        : `Targeted mock test practice for your lowest-scoring section (${sectionLabel}). Review mistakes and drill timed questions.`,
      completed: false,
      isStudySession: true,
      studySubject,
      studyTopic: `${sectionLabel} Mock Error Analysis`,
      studyDurationMinutes: 45,
    });

    onTaskScheduled?.();
    setScheduledNotice(
      `Scheduled 45m "${sectionLabel}" drill for ${targetDay === 'tomorrow' ? `Tomorrow (${targetDate})` : `Today (${targetDate})`}.`
    );
    setTimeout(() => {
      setScheduledNotice((prev) => (prev?.includes(sectionLabel) ? null : prev));
    }, 5000);
  };

  return (
    <div
      id="mock-test-tracker-backdrop"
      className="fixed inset-0 z-50 flex items-center justify-center p-3 sm:p-4 bg-stone-950/80 backdrop-blur-xs animate-in fade-in duration-150 overflow-y-auto"
    >
      <div
        className="bg-white dark:bg-stone-900 rounded-3xl border border-stone-200 dark:border-stone-800 shadow-2xl max-w-3xl w-full max-h-[92vh] flex flex-col overflow-hidden animate-in zoom-in-95 duration-150"
        onClick={(e) => e.stopPropagation()}
      >
        {/* Header */}
        <div className="px-5 py-4 border-b border-stone-100 dark:border-stone-800 flex items-center justify-between bg-stone-50/60 dark:bg-stone-850/60 shrink-0">
          <div className="flex items-center space-x-3">
            <div className="w-10 h-10 rounded-2xl bg-indigo-600 text-white flex items-center justify-center shadow-xs shrink-0">
              <Award className="w-5 h-5" />
            </div>
            <div>
              <h2 className="text-base sm:text-lg font-extrabold text-stone-900 dark:text-stone-100 tracking-tight">
                Mock Test &amp; Exam Performance
              </h2>
              <p className="text-xs text-stone-500 dark:text-stone-400">
                Track score trajectories, spot weak sections, and schedule targeted drills
              </p>
            </div>
          </div>
          <button
            onClick={onClose}
            className="p-2 text-stone-400 hover:text-stone-700 dark:hover:text-stone-200 hover:bg-stone-100 dark:hover:bg-stone-800 rounded-xl transition-colors cursor-pointer"
            aria-label="Close modal"
          >
            <X className="w-5 h-5" />
          </button>
        </div>

        {/* Scrollable Body */}
        <div className="flex-1 overflow-y-auto p-5 space-y-5">
          {/* Scheduled Task Confirmation Notice */}
          {scheduledNotice && (
            <div
              role="status"
              className="flex items-center justify-between gap-3 px-4 py-2.5 rounded-xl bg-emerald-50 dark:bg-emerald-950/40 border border-emerald-200 dark:border-emerald-800 text-xs font-semibold text-emerald-800 dark:text-emerald-200"
            >
              <div className="flex items-center gap-2 min-w-0">
                <CheckCircle2 className="w-4 h-4 text-emerald-600 dark:text-emerald-400 shrink-0" />
                <span className="truncate">{scheduledNotice}</span>
              </div>
              <button
                type="button"
                onClick={() => setScheduledNotice(null)}
                className="text-emerald-600 dark:text-emerald-400 hover:underline shrink-0 cursor-pointer"
              >
                Dismiss
              </button>
            </div>
          )}

          {/* Top Performance Metric Strip */}
          <div className="grid grid-cols-2 sm:grid-cols-4 gap-2.5">
            <div className="p-3 rounded-2xl bg-stone-50 dark:bg-stone-850 border border-stone-200/80 dark:border-stone-800">
              <span className="text-[11px] font-semibold text-stone-500 dark:text-stone-400 block">
                Total Mocks
              </span>
              <span className="text-xl sm:text-2xl font-black text-stone-900 dark:text-stone-100 font-mono tabular-nums">
                {stats.totalCount}
              </span>
            </div>
            <div className="p-3 rounded-2xl bg-indigo-50/70 dark:bg-indigo-950/30 border border-indigo-100 dark:border-indigo-900/40">
              <span className="text-[11px] font-semibold text-indigo-700 dark:text-indigo-300 block">
                Average Score
              </span>
              <span className="text-xl sm:text-2xl font-black text-indigo-900 dark:text-indigo-200 font-mono tabular-nums">
                {stats.avgScore} <span className="text-xs font-semibold text-indigo-600 dark:text-indigo-400">pts</span>
              </span>
            </div>
            <div className="p-3 rounded-2xl bg-emerald-50/70 dark:bg-emerald-950/30 border border-emerald-100 dark:border-emerald-900/40">
              <span className="text-[11px] font-semibold text-emerald-700 dark:text-emerald-300 block">
                Avg Accuracy
              </span>
              <span className="text-xl sm:text-2xl font-black text-emerald-900 dark:text-emerald-200 font-mono tabular-nums">
                {stats.avgAccuracy}%
              </span>
            </div>
            <div className="p-3 rounded-2xl bg-amber-50/70 dark:bg-amber-950/30 border border-amber-100 dark:border-amber-900/40">
              <span className="text-[11px] font-semibold text-amber-700 dark:text-amber-300 block">
                Best Score
              </span>
              <span className="text-xl sm:text-2xl font-black text-amber-900 dark:text-amber-200 font-mono tabular-nums">
                {stats.highestScore} <span className="text-xs font-semibold text-amber-600 dark:text-amber-400">pts</span>
              </span>
            </div>
          </div>

          {/* Score & Accuracy Trajectory Chart */}
          {trendSummary.points.length > 0 && (
            <div className="p-4 rounded-2xl bg-stone-50/80 dark:bg-stone-850/80 border border-stone-200/80 dark:border-stone-800 space-y-3">
              <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-2">
                <div>
                  <h3 className="text-xs sm:text-sm font-bold text-stone-900 dark:text-stone-100">
                    Score &amp; Accuracy Trajectory
                  </h3>
                  <div className="flex items-center gap-2 text-[11px] text-stone-500 dark:text-stone-400 mt-0.5 tabular-nums">
                    <span className="text-indigo-600 dark:text-indigo-400 font-semibold">
                      Score % {trendSummary.latestScorePercent !== null ? `(${trendSummary.latestScorePercent}% latest)` : ''}
                    </span>
                    <span aria-hidden="true">·</span>
                    <span className="text-emerald-600 dark:text-emerald-400 font-semibold">
                      Accuracy % {trendSummary.latestAccuracy !== null ? `(${trendSummary.latestAccuracy}% latest)` : ''}
                    </span>
                  </div>
                </div>

                {trendSummary.scoreDelta !== null && (
                  <div className="flex items-center gap-2 text-xs font-mono tabular-nums">
                    <span
                      className={`inline-flex items-center gap-1 font-bold ${
                        trendSummary.scoreDelta >= 0
                          ? 'text-emerald-600 dark:text-emerald-400'
                          : 'text-rose-600 dark:text-rose-400'
                      }`}
                    >
                      {trendSummary.scoreDelta >= 0 ? (
                        <TrendingUp className="w-3.5 h-3.5" />
                      ) : (
                        <TrendingDown className="w-3.5 h-3.5" />
                      )}
                      {trendSummary.scoreDelta >= 0 ? '+' : ''}
                      {trendSummary.scoreDelta}% score vs first
                    </span>
                  </div>
                )}
              </div>

              {trendSummary.points.length >= 2 ? (
                <div className="w-full h-48">
                  <ResponsiveContainer width="100%" height="100%">
                    <LineChart data={trendSummary.points} margin={{ top: 8, right: 12, left: -18, bottom: 2 }}>
                      <CartesianGrid strokeDasharray="3 3" stroke="rgba(120,113,108,0.16)" vertical={false} />
                      <XAxis
                        dataKey="shortDate"
                        tick={{ fontSize: 11, fill: '#78716c' }}
                        axisLine={false}
                        tickLine={false}
                      />
                      <YAxis
                        domain={[0, 100]}
                        tick={{ fontSize: 11, fill: '#78716c' }}
                        axisLine={false}
                        tickLine={false}
                        tickFormatter={(v) => `${v}%`}
                      />
                      <Tooltip
                        content={({ active, payload }) => {
                          if (!active || !payload || !payload.length) return null;
                          const pt = payload[0].payload;
                          return (
                            <div className="p-2.5 rounded-xl bg-white dark:bg-stone-900 border border-stone-200 dark:border-stone-700 shadow-lg text-xs space-y-1">
                              <p className="font-bold text-stone-900 dark:text-stone-100">{pt.title}</p>
                              <p className="text-[11px] text-stone-500 dark:text-stone-400">
                                {pt.date} · {pt.examType}
                              </p>
                              <div className="pt-1 border-t border-stone-100 dark:border-stone-800 font-mono tabular-nums space-y-0.5">
                                <p className="text-indigo-600 dark:text-indigo-400 font-semibold">
                                  Score: {pt.totalScore}/{pt.maxScore} ({pt.scorePercent}%)
                                </p>
                                <p className="text-emerald-600 dark:text-emerald-400 font-semibold">
                                  Accuracy: {pt.accuracy}%
                                </p>
                              </div>
                            </div>
                          );
                        }}
                      />
                      <Line
                        type="monotone"
                        dataKey="scorePercent"
                        name="Score %"
                        stroke="#4f46e5"
                        strokeWidth={2.5}
                        dot={{ r: 3.5, fill: '#4f46e5', strokeWidth: 0 }}
                        activeDot={{ r: 5 }}
                      />
                      <Line
                        type="monotone"
                        dataKey="accuracy"
                        name="Accuracy %"
                        stroke="#10b981"
                        strokeWidth={2}
                        strokeDasharray="4 3"
                        dot={{ r: 3, fill: '#10b981', strokeWidth: 0 }}
                        activeDot={{ r: 5 }}
                      />
                    </LineChart>
                  </ResponsiveContainer>
                </div>
              ) : (
                <p className="text-xs text-stone-500 dark:text-stone-400 py-2">
                  Baseline recorded at <span className="font-mono font-bold text-stone-800 dark:text-stone-200">{trendSummary.latestScorePercent}%</span> score and <span className="font-mono font-bold text-stone-800 dark:text-stone-200">{trendSummary.latestAccuracy}%</span> accuracy. Log one more mock test to visualize your score trajectory.
                </p>
              )}
            </div>
          )}

          {/* Weak-Area Analyzer & 1-Click Drill Scheduler */}
          {sectionAnalysis.sections.length > 0 && sectionAnalysis.weakestSection && (
            <div className="p-4 rounded-2xl bg-white dark:bg-stone-900 border border-stone-200 dark:border-stone-800 space-y-3.5">
              <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-2.5">
                <div className="min-w-0">
                  <div className="flex items-center gap-1.5 text-xs font-bold text-amber-700 dark:text-amber-400">
                    <AlertTriangle className="w-3.5 h-3.5 shrink-0" />
                    <span>Weakest Section: {sectionAnalysis.weakestSection.label}</span>
                  </div>
                  <p className="text-xs text-stone-500 dark:text-stone-400 mt-0.5 tabular-nums">
                    Averaging {sectionAnalysis.weakestSection.averageScore}/{sectionAnalysis.weakestSection.assumedMax} ({sectionAnalysis.weakestSection.percentage}%) across {sectionAnalysis.weakestSection.sampleCount} mock{sectionAnalysis.weakestSection.sampleCount === 1 ? '' : 's'}
                  </p>
                </div>

                <div className="flex items-center gap-2 shrink-0">
                  <div className="inline-flex items-center p-0.5 rounded-lg bg-stone-100 dark:bg-stone-800 text-[11px] font-semibold">
                    <button
                      type="button"
                      onClick={() => setScheduleDay('today')}
                      className={`px-2 py-1 rounded-md transition-colors cursor-pointer ${
                        scheduleDay === 'today'
                          ? 'bg-white dark:bg-stone-700 text-stone-900 dark:text-stone-100 shadow-2xs'
                          : 'text-stone-500 dark:text-stone-400 hover:text-stone-800 dark:hover:text-stone-200'
                      }`}
                    >
                      Today
                    </button>
                    <button
                      type="button"
                      onClick={() => setScheduleDay('tomorrow')}
                      className={`px-2 py-1 rounded-md transition-colors cursor-pointer ${
                        scheduleDay === 'tomorrow'
                          ? 'bg-white dark:bg-stone-700 text-stone-900 dark:text-stone-100 shadow-2xs'
                          : 'text-stone-500 dark:text-stone-400 hover:text-stone-800 dark:hover:text-stone-200'
                      }`}
                    >
                      Tomorrow
                    </button>
                  </div>

                  <button
                    id="schedule-weak-area-drill-btn"
                    type="button"
                    onClick={() =>
                      handleScheduleWeakAreaDrill(
                        sectionAnalysis.weakestSection!.label,
                        sectionAnalysis.weakestSection!.studySubject
                      )
                    }
                    className="inline-flex items-center gap-1.5 px-3 py-1.5 rounded-xl bg-amber-600 hover:bg-amber-700 text-white text-xs font-bold transition-colors whitespace-nowrap shrink-0 cursor-pointer"
                  >
                    <CalendarPlus className="w-3.5 h-3.5" />
                    <span>Schedule 45m Drill</span>
                  </button>
                </div>
              </div>

              {/* Section Comparison Bars */}
              <div className="grid grid-cols-1 sm:grid-cols-2 gap-x-5 gap-y-2.5 pt-2 border-t border-stone-100 dark:border-stone-800">
                {sectionAnalysis.sections.map((sec, idx) => {
                  const isWeakest = idx === 0;
                  return (
                    <div key={sec.key} className="space-y-1">
                      <div className="flex items-center justify-between text-xs">
                        <span className={`font-semibold ${isWeakest ? 'text-amber-700 dark:text-amber-400' : 'text-stone-700 dark:text-stone-300'}`}>
                          {sec.label}
                        </span>
                        <span className="font-mono tabular-nums text-[11px] text-stone-600 dark:text-stone-400">
                          {sec.averageScore}/{sec.assumedMax} · <strong className="text-stone-900 dark:text-stone-100">{sec.percentage}%</strong>
                        </span>
                      </div>
                      <div className="w-full h-1.5 rounded-full bg-stone-100 dark:bg-stone-800 overflow-hidden">
                        <div
                          className={`h-full rounded-full ${
                            isWeakest
                              ? 'bg-amber-500'
                              : sec.percentage >= 75
                              ? 'bg-emerald-500'
                              : 'bg-indigo-500'
                          }`}
                          style={{ width: `${sec.percentage}%` }}
                        />
                      </div>
                    </div>
                  );
                })}
              </div>
            </div>
          )}

          {/* Toggle Add Mock Test Form */}
          <div className="flex items-center justify-between pt-1">
            <h3 className="text-xs sm:text-sm font-bold text-stone-800 dark:text-stone-200">
              Logged Mock Tests ({mockTests.length})
            </h3>
            <button
              id="add-mock-test-toggle-btn"
              type="button"
              onClick={() => setShowAddForm(!showAddForm)}
              className="inline-flex items-center space-x-1.5 px-3 py-1.5 rounded-xl bg-indigo-600 hover:bg-indigo-700 text-white text-xs font-bold transition-all shadow-xs active:scale-95 cursor-pointer"
            >
              <Plus className="w-3.5 h-3.5" />
              <span>{showAddForm ? 'Cancel' : 'Log New Mock'}</span>
            </button>
          </div>

          {/* Expandable Add Form */}
          {showAddForm && (
            <form
              onSubmit={handleSaveMock}
              className="p-4 rounded-2xl bg-stone-50 dark:bg-stone-850 border border-stone-200/90 dark:border-stone-800 space-y-3.5 animate-in fade-in duration-150"
            >
              <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
                <div>
                  <label className="block text-xs font-semibold text-stone-700 dark:text-stone-300 mb-1">
                    Mock Test Title *
                  </label>
                  <input
                    type="text"
                    required
                    value={title}
                    onChange={(e) => setTitle(e.target.value)}
                    placeholder="e.g. SSC CGL Tier-1 Full Mock #05"
                    className="w-full bg-white dark:bg-stone-800 border border-stone-200 dark:border-stone-700 rounded-xl px-3 py-2 text-xs font-medium text-stone-900 dark:text-stone-100 focus:outline-none focus:ring-2 focus:ring-indigo-500"
                  />
                </div>
                <div>
                  <label className="block text-xs font-semibold text-stone-700 dark:text-stone-300 mb-1">
                    Exam Category
                  </label>
                  <select
                    value={examType}
                    onChange={(e) => setExamType(e.target.value)}
                    className="w-full bg-white dark:bg-stone-800 border border-stone-200 dark:border-stone-700 rounded-xl px-3 py-2 text-xs font-medium text-stone-900 dark:text-stone-100 focus:outline-none focus:ring-2 focus:ring-indigo-500"
                  >
                    <option value="SSC CGL">SSC CGL</option>
                    <option value="SSC CHSL">SSC CHSL</option>
                    <option value="Banking / IBPS">Banking / IBPS</option>
                    <option value="Railways RRB">Railways RRB</option>
                    <option value="State PSC">State PSC</option>
                    <option value="General Studies">General Studies</option>
                    <option value="Technical">Technical</option>
                  </select>
                </div>
              </div>

              <div className="grid grid-cols-2 sm:grid-cols-4 gap-2.5">
                <div>
                  <label className="block text-xs font-semibold text-stone-700 dark:text-stone-300 mb-1">
                    Score *
                  </label>
                  <input
                    type="number"
                    step="0.25"
                    required
                    value={totalScore}
                    onChange={(e) => setTotalScore(e.target.value)}
                    placeholder="145"
                    className="w-full bg-white dark:bg-stone-800 border border-stone-200 dark:border-stone-700 rounded-xl px-3 py-2 text-xs font-medium text-stone-900 dark:text-stone-100 focus:outline-none focus:ring-2 focus:ring-indigo-500 font-mono"
                  />
                </div>
                <div>
                  <label className="block text-xs font-semibold text-stone-700 dark:text-stone-300 mb-1">
                    Max Marks
                  </label>
                  <input
                    type="number"
                    value={maxScore}
                    onChange={(e) => setMaxScore(e.target.value)}
                    placeholder="200"
                    className="w-full bg-white dark:bg-stone-800 border border-stone-200 dark:border-stone-700 rounded-xl px-3 py-2 text-xs font-medium text-stone-900 dark:text-stone-100 focus:outline-none focus:ring-2 focus:ring-indigo-500 font-mono"
                  />
                </div>
                <div>
                  <label className="block text-xs font-semibold text-stone-700 dark:text-stone-300 mb-1">
                    Accuracy %
                  </label>
                  <input
                    type="number"
                    step="0.1"
                    value={accuracy}
                    onChange={(e) => setAccuracy(e.target.value)}
                    placeholder="88.5"
                    className="w-full bg-white dark:bg-stone-800 border border-stone-200 dark:border-stone-700 rounded-xl px-3 py-2 text-xs font-medium text-stone-900 dark:text-stone-100 focus:outline-none focus:ring-2 focus:ring-indigo-500 font-mono"
                  />
                </div>
                <div>
                  <label className="block text-xs font-semibold text-stone-700 dark:text-stone-300 mb-1">
                    Date
                  </label>
                  <input
                    type="date"
                    value={date}
                    onChange={(e) => setDate(e.target.value)}
                    className="w-full bg-white dark:bg-stone-800 border border-stone-200 dark:border-stone-700 rounded-xl px-2.5 py-2 text-xs font-medium text-stone-900 dark:text-stone-100 focus:outline-none focus:ring-2 focus:ring-indigo-500"
                  />
                </div>
              </div>

              {/* Optional Section Breakdowns */}
              <div className="pt-1">
                <span className="text-[11px] font-semibold text-stone-500 dark:text-stone-400 block mb-1">
                  Optional Section Scores (out of 50 each):
                </span>
                <div className="grid grid-cols-2 sm:grid-cols-4 gap-2">
                  <input
                    type="number"
                    step="0.5"
                    value={quantScore}
                    onChange={(e) => setQuantScore(e.target.value)}
                    placeholder="Quant (e.g. 42.5)"
                    className="bg-white dark:bg-stone-800 border border-stone-200 dark:border-stone-700 rounded-xl px-2.5 py-1.5 text-xs text-stone-800 dark:text-stone-200 font-mono"
                  />
                  <input
                    type="number"
                    step="0.5"
                    value={reasoningScore}
                    onChange={(e) => setReasoningScore(e.target.value)}
                    placeholder="Reasoning (e.g. 46)"
                    className="bg-white dark:bg-stone-800 border border-stone-200 dark:border-stone-700 rounded-xl px-2.5 py-1.5 text-xs text-stone-800 dark:text-stone-200 font-mono"
                  />
                  <input
                    type="number"
                    step="0.5"
                    value={englishScore}
                    onChange={(e) => setEnglishScore(e.target.value)}
                    placeholder="English (e.g. 40)"
                    className="bg-white dark:bg-stone-800 border border-stone-200 dark:border-stone-700 rounded-xl px-2.5 py-1.5 text-xs text-stone-800 dark:text-stone-200 font-mono"
                  />
                  <input
                    type="number"
                    step="0.5"
                    value={gaScore}
                    onChange={(e) => setGaScore(e.target.value)}
                    placeholder="GA (e.g. 24)"
                    className="bg-white dark:bg-stone-800 border border-stone-200 dark:border-stone-700 rounded-xl px-2.5 py-1.5 text-xs text-stone-800 dark:text-stone-200 font-mono"
                  />
                </div>
              </div>

              <div>
                <input
                  type="text"
                  value={notes}
                  onChange={(e) => setNotes(e.target.value)}
                  placeholder="Notes: e.g. Weak in Trigonometry & Indian Polity, missed 4 negative marks"
                  className="w-full bg-white dark:bg-stone-800 border border-stone-200 dark:border-stone-700 rounded-xl px-3 py-2 text-xs font-medium text-stone-800 dark:text-stone-200 placeholder:text-stone-400 focus:outline-none focus:ring-2 focus:ring-indigo-500"
                />
              </div>

              <div className="flex items-center justify-end space-x-2 pt-1">
                <button
                  type="button"
                  onClick={() => setShowAddForm(false)}
                  className="px-3 py-1.5 rounded-xl text-xs font-semibold text-stone-600 dark:text-stone-400 hover:bg-stone-200/60 dark:hover:bg-stone-800 cursor-pointer"
                >
                  Cancel
                </button>
                <button
                  type="submit"
                  className="px-4 py-2 rounded-xl bg-indigo-600 hover:bg-indigo-700 text-white text-xs font-bold shadow-xs active:scale-95 cursor-pointer"
                >
                  Save Mock Result
                </button>
              </div>
            </form>
          )}

          {/* List of Mock Tests */}
          {mockTests.length === 0 ? (
            <div className="p-8 rounded-2xl bg-stone-50 dark:bg-stone-850 border border-stone-200/70 dark:border-stone-800 text-center space-y-2">
              <div className="w-10 h-10 rounded-2xl bg-indigo-100 dark:bg-indigo-950/60 text-indigo-700 dark:text-indigo-300 flex items-center justify-center mx-auto mb-2">
                <Target className="w-5 h-5" />
              </div>
              <p className="text-sm font-bold text-stone-800 dark:text-stone-200">No mock tests recorded yet</p>
              <p className="text-xs text-stone-500 dark:text-stone-400 max-w-sm mx-auto">
                Track full-length and sectional mocks to monitor your accuracy, section scores, and cut-off readiness over time.
              </p>
              <button
                type="button"
                onClick={() => setShowAddForm(true)}
                className="mt-2 inline-flex items-center space-x-1 px-3.5 py-1.5 rounded-xl bg-indigo-600 text-white text-xs font-bold hover:bg-indigo-700 cursor-pointer"
              >
                <Plus className="w-3.5 h-3.5" />
                <span>Log Your First Mock</span>
              </button>
            </div>
          ) : (
            <div className="space-y-2.5">
              {mockTests.map((mock) => {
                const scorePercent = Math.round((mock.totalScore / mock.maxScore) * 100);
                const weakestInMock = getWeakestSectionForSingleMock(mock);
                return (
                  <div
                    key={mock.id}
                    className="p-3.5 sm:p-4 rounded-2xl bg-white dark:bg-stone-850 border border-stone-200 dark:border-stone-800 shadow-2xs hover:border-stone-300 dark:hover:border-stone-700 transition-all space-y-2"
                  >
                    <div className="flex items-start justify-between gap-2">
                      <div className="min-w-0 flex-1">
                        <h4 className="text-xs sm:text-sm font-bold text-stone-900 dark:text-stone-100 truncate">
                          {mock.title}
                        </h4>
                        <div className="flex items-center gap-1.5 text-[11px] text-stone-500 dark:text-stone-400 mt-0.5 font-mono tabular-nums">
                          <span>{mock.examType}</span>
                          <span aria-hidden="true">·</span>
                          <span>{mock.date}</span>
                        </div>

                        {mock.notes && (
                          <p className="text-[11px] text-stone-600 dark:text-stone-400 mt-1 italic">
                            &quot;{mock.notes}&quot;
                          </p>
                        )}
                      </div>

                      {/* Right Score & Delete Button */}
                      <div className="flex items-center space-x-3 shrink-0">
                        <div className="text-right font-mono tabular-nums">
                          <span className="text-base sm:text-lg font-black text-indigo-700 dark:text-indigo-400">
                            {mock.totalScore}
                            <span className="text-xs font-semibold text-stone-400 dark:text-stone-500">/{mock.maxScore}</span>
                          </span>
                          <div className="flex items-center justify-end space-x-1.5 text-[10px]">
                            <span className="font-semibold text-stone-600 dark:text-stone-400">{scorePercent}%</span>
                            <span aria-hidden="true">·</span>
                            <span className="font-bold text-emerald-600 dark:text-emerald-400">{mock.accuracy}% Acc</span>
                          </div>
                        </div>

                        <button
                          type="button"
                          onClick={() => handleDeleteMock(mock.id)}
                          className="p-1.5 text-stone-400 hover:text-rose-600 hover:bg-rose-50 dark:hover:bg-rose-950/40 rounded-lg transition-colors cursor-pointer"
                          title="Delete mock test"
                        >
                          <Trash2 className="w-3.5 h-3.5" />
                        </button>
                      </div>
                    </div>

                    {/* Section Breakdown + 1-Click Weak-Section Drill */}
                    {(mock.quantScore !== undefined ||
                      mock.reasoningScore !== undefined ||
                      mock.englishScore !== undefined ||
                      mock.generalAwarenessScore !== undefined) && (
                      <div className="pt-2 border-t border-stone-100 dark:border-stone-800 flex items-center justify-between gap-2 flex-wrap text-[11px] text-stone-600 dark:text-stone-400">
                        <div className="flex items-center gap-2 flex-wrap font-mono tabular-nums">
                          {mock.quantScore !== undefined && (
                            <span>
                              Quant <strong className="text-stone-900 dark:text-stone-100">{mock.quantScore}</strong>
                            </span>
                          )}
                          {mock.reasoningScore !== undefined && (
                            <span>
                              Reasoning <strong className="text-stone-900 dark:text-stone-100">{mock.reasoningScore}</strong>
                            </span>
                          )}
                          {mock.englishScore !== undefined && (
                            <span>
                              English <strong className="text-stone-900 dark:text-stone-100">{mock.englishScore}</strong>
                            </span>
                          )}
                          {mock.generalAwarenessScore !== undefined && (
                            <span>
                              GA <strong className="text-stone-900 dark:text-stone-100">{mock.generalAwarenessScore}</strong>
                            </span>
                          )}
                        </div>

                        {weakestInMock && (
                          <button
                            type="button"
                            onClick={() =>
                              handleScheduleWeakAreaDrill(
                                weakestInMock.label,
                                weakestInMock.studySubject,
                                mock.title
                              )
                            }
                            className="inline-flex items-center gap-1 text-[11px] font-semibold text-amber-700 dark:text-amber-400 hover:underline whitespace-nowrap shrink-0 cursor-pointer"
                          >
                            <CalendarPlus className="w-3 h-3" />
                            <span>Drill {weakestInMock.studySubject}</span>
                          </button>
                        )}
                      </div>
                    )}
                  </div>
                );
              })}
            </div>
          )}
        </div>

        {/* Footer */}
        <div className="px-5 py-3 border-t border-stone-100 dark:border-stone-800 bg-stone-50/60 dark:bg-stone-850/60 flex items-center justify-between shrink-0 text-xs">
          <span className="text-stone-500 dark:text-stone-400 tabular-nums">
            {stats.totalCount} test{stats.totalCount === 1 ? '' : 's'} recorded
          </span>
          <button
            type="button"
            onClick={onClose}
            className="px-4 py-2 bg-stone-900 dark:bg-stone-100 hover:bg-stone-800 dark:hover:bg-white text-white dark:text-stone-900 font-bold rounded-xl text-xs transition-colors cursor-pointer"
          >
            Done
          </button>
        </div>
      </div>
    </div>
  );
};
