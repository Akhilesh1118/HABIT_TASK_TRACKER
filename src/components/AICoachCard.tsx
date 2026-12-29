import React, { useState, useEffect, useRef, useCallback } from 'react';
import {
  Sparkles,
  RotateCw,
  Copy,
  Check,
  Brain,
  Sun,
  Clock,
  AlertTriangle,
} from 'lucide-react';
import { AICoachAnalysisResult } from '../types';
import { storageService } from '../services/storageService';
import { getCurrentIST } from '../utils/timeUtils';

interface AICoachCardProps {
  targetDateStr?: string;
  className?: string;
  onOpenModal?: () => void;
}

export const AICoachCard: React.FC<AICoachCardProps> = React.memo(({
  targetDateStr,
  className = '',
}) => {
  const effectiveDateStr = targetDateStr || getCurrentIST().dateStr;
  const [analysis, setAnalysis] = useState<AICoachAnalysisResult | null>(null);
  const [loading, setLoading] = useState(true);
  const [regenerating, setRegenerating] = useState(false);
  const [copied, setCopied] = useState(false);
  const [viewMode, setViewMode] = useState<'card' | 'raw'>('card');
  const [errorMsg, setErrorMsg] = useState<string | null>(null);

  const isMountedRef = useRef(true);
  const requestSeqRef = useRef(0);
  const copyTimerRef = useRef<number | null>(null);

  useEffect(() => {
    isMountedRef.current = true;
    return () => {
      isMountedRef.current = false;
      if (copyTimerRef.current !== null) {
        window.clearTimeout(copyTimerRef.current);
      }
    };
  }, []);

  const loadAnalysis = useCallback(async (force: boolean = false) => {
    const reqId = ++requestSeqRef.current;
    try {
      if (force) setRegenerating(true);
      else setLoading(true);
      setErrorMsg(null);

      const res = await storageService.fetchAICoachAnalysis(effectiveDateStr, force);
      if (!isMountedRef.current || reqId !== requestSeqRef.current) return;
      setAnalysis(res);
    } catch (err: any) {
      if (!isMountedRef.current || reqId !== requestSeqRef.current) return;
      setErrorMsg(err?.message || 'Failed to load AI coach analysis');
    } finally {
      if (isMountedRef.current && reqId === requestSeqRef.current) {
        setLoading(false);
        setRegenerating(false);
      }
    }
  }, [effectiveDateStr]);

  useEffect(() => {
    loadAnalysis(false);
  }, [loadAnalysis]);

  const handleCopy = useCallback(() => {
    if (!analysis) return;
    navigator.clipboard.writeText(analysis.formattedText).catch(() => {});
    setCopied(true);
    if (copyTimerRef.current !== null) {
      window.clearTimeout(copyTimerRef.current);
    }
    copyTimerRef.current = window.setTimeout(() => {
      if (isMountedRef.current) setCopied(false);
    }, 2000);
  }, [analysis]);

  const getSubjectColor = (subject: string): string => {
    const s = subject.toLowerCase();
    if (s.includes('gk')) return 'bg-emerald-500';
    if (s.includes('quant')) return 'bg-blue-600';
    if (s.includes('reason')) return 'bg-violet-600';
    if (s.includes('eng')) return 'bg-amber-500';
    return 'bg-indigo-500';
  };

  const getSubjectTextColor = (subject: string): string => {
    const s = subject.toLowerCase();
    if (s.includes('gk')) return 'text-emerald-700 dark:text-emerald-300';
    if (s.includes('quant')) return 'text-blue-700 dark:text-blue-300';
    if (s.includes('reason')) return 'text-violet-700 dark:text-violet-300';
    if (s.includes('eng')) return 'text-amber-700 dark:text-amber-300';
    return 'text-indigo-700 dark:text-indigo-300';
  };

  return (
    <div
      id="ai-productivity-coach-card"
      className={`bg-white dark:bg-stone-900 rounded-2xl border border-stone-200/80 dark:border-stone-800 shadow-xs transition-colors overflow-hidden ${className}`}
    >
      {/* Top Header */}
      <div className="bg-stone-50/70 dark:bg-stone-950/40 px-4 sm:px-6 py-4 sm:py-5 border-b border-stone-200/80 dark:border-stone-800">
        <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-3">
          <div className="flex items-center gap-3">
            <div className="w-10 h-10 rounded-xl bg-emerald-600 text-white flex items-center justify-center shadow-xs shrink-0">
              <Sparkles className="w-5 h-5" />
            </div>
            <div>
              <div className="flex items-center gap-2 flex-wrap">
                <h2 className="text-base sm:text-lg font-bold text-stone-900 dark:text-white tracking-tight">
                  AI Productivity Coach
                </h2>
                <span className="inline-flex items-center gap-1 text-xs font-medium text-stone-500 dark:text-stone-400">
                  <span aria-hidden="true">·</span>
                  <Brain className="w-3.5 h-3.5 text-emerald-600 dark:text-emerald-400" />
                  <span>
                    {analysis?.isAiGenerated
                      ? analysis.modelUsed
                        ? analysis.modelUsed.replace('models/', '')
                        : 'Gemini AI'
                      : 'Ground-Truth Engine'}
                  </span>
                </span>
              </div>
              <p className="text-xs text-stone-500 dark:text-stone-400 mt-0.5">
                Analyzed from verified application tracking data · No simulated statistics
              </p>
            </div>
          </div>

          {/* Action Buttons */}
          <div className="flex items-center gap-2 flex-wrap self-start sm:self-auto">
            {/* View Mode Switcher */}
            <div
              role="group"
              aria-label="Coach output format"
              className="flex items-center bg-white dark:bg-stone-900 rounded-xl p-1 border border-stone-200 dark:border-stone-700"
            >
              <button
                type="button"
                id="btn-coach-view-card"
                aria-pressed={viewMode === 'card'}
                onClick={() => setViewMode('card')}
                className={`min-h-[32px] sm:min-h-0 text-xs px-2.5 py-1 rounded-lg font-medium transition-all duration-150 ease-out active:scale-95 cursor-pointer focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-emerald-500/60 ${
                  viewMode === 'card'
                    ? 'bg-stone-900 dark:bg-stone-100 text-white dark:text-stone-900'
                    : 'text-stone-600 dark:text-stone-400 hover:text-stone-900 dark:hover:text-white'
                }`}
                title="Visual Card View"
              >
                Card
              </button>
              <button
                type="button"
                id="btn-coach-view-raw"
                aria-pressed={viewMode === 'raw'}
                onClick={() => setViewMode('raw')}
                className={`min-h-[32px] sm:min-h-0 text-xs px-2.5 py-1 rounded-lg font-medium transition-all duration-150 ease-out active:scale-95 cursor-pointer focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-emerald-500/60 ${
                  viewMode === 'raw'
                    ? 'bg-stone-900 dark:bg-stone-100 text-white dark:text-stone-900'
                    : 'text-stone-600 dark:text-stone-400 hover:text-stone-900 dark:hover:text-white'
                }`}
                title="Exact Canonical Text View"
              >
                Raw Text
              </button>
            </div>

            {/* Copy Button */}
            <button
              type="button"
              id="btn-copy-ai-coach"
              aria-live="polite"
              onClick={handleCopy}
              className="min-h-[36px] sm:min-h-0 inline-flex items-center gap-1.5 px-3 py-1.5 text-xs font-medium text-stone-700 dark:text-stone-300 bg-white dark:bg-stone-900 hover:bg-stone-100 dark:hover:bg-stone-800 rounded-xl border border-stone-200 dark:border-stone-700 transition-all duration-150 ease-out active:scale-95 cursor-pointer focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-emerald-500/60"
              title="Copy analysis text to clipboard"
            >
              {copied ? (
                <>
                  <Check className="w-3.5 h-3.5 text-emerald-600 dark:text-emerald-400" aria-hidden="true" />
                  <span className="text-emerald-600 dark:text-emerald-400 font-semibold">Copied</span>
                </>
              ) : (
                <>
                  <Copy className="w-3.5 h-3.5" aria-hidden="true" />
                  <span>Copy</span>
                </>
              )}
            </button>

            {/* Regenerate Button */}
            <button
              type="button"
              id="btn-regenerate-ai-coach"
              onClick={() => loadAnalysis(true)}
              disabled={regenerating || loading}
              className="min-h-[36px] sm:min-h-0 inline-flex items-center gap-1.5 px-3 py-1.5 text-xs font-semibold text-white bg-emerald-600 hover:bg-emerald-700 active:scale-95 rounded-xl transition-all duration-150 ease-out disabled:opacity-50 cursor-pointer focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-emerald-500/60"
              title="Regenerate analysis with latest application data"
            >
              <RotateCw className={`w-3.5 h-3.5 ${regenerating ? 'animate-spin' : ''}`} aria-hidden="true" />
              <span>{regenerating ? 'Analyzing...' : 'Regenerate'}</span>
            </button>
          </div>
        </div>
      </div>

      {/* Main Content Area */}
      <div className="p-5 sm:p-6">
        {loading ? (
          <div className="space-y-4" aria-busy="true" aria-label="Loading AI Coach analysis">
            <div className="grid grid-cols-1 md:grid-cols-2 gap-4">
              <div className="p-4 rounded-xl bg-stone-50 dark:bg-stone-800/40 border border-stone-200/70 dark:border-stone-800 space-y-3">
                <div className="h-4 w-40 bg-stone-200 dark:bg-stone-800 rounded animate-pulse" />
                <div className="h-3.5 w-32 bg-stone-200/80 dark:bg-stone-800/80 rounded animate-pulse" />
                <div className="h-2 w-full bg-stone-200 dark:bg-stone-800 rounded-full animate-pulse" />
              </div>
              <div className="p-4 rounded-xl bg-stone-50 dark:bg-stone-800/40 border border-stone-200/70 dark:border-stone-800 space-y-3">
                <div className="h-3.5 w-48 bg-stone-200 dark:bg-stone-800 rounded animate-pulse" />
                <div className="h-4 w-36 bg-stone-200/80 dark:bg-stone-800/80 rounded animate-pulse" />
              </div>
            </div>
            <div className="p-4 rounded-xl bg-stone-50 dark:bg-stone-800/40 border border-stone-200/70 dark:border-stone-800 space-y-2.5">
              <div className="h-3.5 w-32 bg-stone-200 dark:bg-stone-800 rounded animate-pulse" />
              <div className="h-2.5 w-full bg-stone-200 dark:bg-stone-800 rounded-full animate-pulse" />
            </div>
            <p className="text-xs text-stone-500 dark:text-stone-400 text-center">
              Synthesizing weekly tasks and focus metrics from your verified records...
            </p>
          </div>
        ) : errorMsg && !analysis ? (
          <div className="p-4 rounded-xl bg-amber-50 dark:bg-amber-950/40 border border-amber-200 dark:border-amber-800 text-amber-800 dark:text-amber-300 flex items-start gap-3">
            <AlertTriangle className="w-5 h-5 shrink-0 mt-0.5 text-amber-600 dark:text-amber-400" aria-hidden="true" />
            <div className="text-xs">
              <p className="font-semibold text-sm">Failed to generate AI Coach analysis</p>
              <p className="mt-1">{errorMsg}</p>
              <button
                type="button"
                onClick={() => loadAnalysis(true)}
                className="mt-3 px-3 py-1.5 bg-amber-600 hover:bg-amber-700 text-white rounded-lg font-medium text-xs transition-colors cursor-pointer"
              >
                Try Again
              </button>
            </div>
          </div>
        ) : analysis && viewMode === 'raw' ? (
          /* Raw Canonical Text View matching exact prompt structure */
          <div className="space-y-4">
            <div className="flex items-center justify-between text-xs text-stone-500 dark:text-stone-400 pb-1 border-b border-stone-100 dark:border-stone-800">
              <span className="font-medium">Raw Analysis Output</span>
              <span className="tabular-nums">Updated {new Date(analysis.generatedAt).toLocaleTimeString([], { hour: '2-digit', minute: '2-digit' })}</span>
            </div>
            <pre className="p-5 rounded-xl bg-stone-900 text-stone-100 font-mono text-sm leading-relaxed whitespace-pre-wrap overflow-x-auto border border-stone-800">
              {analysis.formattedText}
            </pre>
            <p className="text-xs text-stone-500 dark:text-stone-400 italic">
              Exact format matching specification: YOUR WEEK + RECOMMENDATIONS
            </p>
          </div>
        ) : analysis ? (
          /* Visual Structured Card View */
          <div className="space-y-6">
            {/* Section 1: YOUR WEEK */}
            <div>
              <div className="flex items-center justify-between mb-3">
                <h3 className="text-xs font-bold uppercase tracking-wider text-stone-600 dark:text-stone-300">
                  Your Week
                </h3>
                <span className="text-xs font-medium text-stone-500 dark:text-stone-400 tabular-nums">
                  {analysis.completionRate}% Completion Rate
                </span>
              </div>

              <div className="grid grid-cols-1 md:grid-cols-2 gap-4">
                {/* Task Execution Block */}
                <div className="p-4 rounded-xl bg-stone-50/80 dark:bg-stone-800/50 border border-stone-200/80 dark:border-stone-800">
                  <div className="flex items-start justify-between gap-3">
                    <div>
                      <p className="text-sm font-medium text-stone-700 dark:text-stone-300">
                        You planned <span className="font-bold text-stone-900 dark:text-white tabular-nums">{analysis.plannedTasks}</span> tasks.
                      </p>
                      <p className="text-sm font-semibold text-emerald-700 dark:text-emerald-400 mt-0.5">
                        You completed <span className="font-bold tabular-nums">{analysis.completedTasks}</span>.
                      </p>
                    </div>
                    <div className="w-10 h-10 rounded-full bg-emerald-100 dark:bg-emerald-950/60 text-emerald-700 dark:text-emerald-400 flex items-center justify-center font-bold text-xs tabular-nums shrink-0">
                      {Math.round((analysis.completedTasks / Math.max(1, analysis.plannedTasks)) * 100)}%
                    </div>
                  </div>

                  {/* Progress bar */}
                  <div className="mt-3 w-full bg-stone-200/80 dark:bg-stone-700/70 rounded-full h-2 overflow-hidden">
                    <div
                      className="bg-emerald-600 dark:bg-emerald-500 h-2 rounded-full transition-all duration-500"
                      style={{
                        width: `${Math.min(100, Math.round((analysis.completedTasks / Math.max(1, analysis.plannedTasks)) * 100))}%`,
                      }}
                    />
                  </div>
                </div>

                {/* Performance Period & Friction */}
                <div className="p-4 rounded-xl bg-stone-50/80 dark:bg-stone-800/50 border border-stone-200/80 dark:border-stone-800 space-y-3">
                  <div>
                    <span className="text-[11px] font-semibold text-stone-500 dark:text-stone-400 uppercase tracking-wide">
                      Strongest performance period
                    </span>
                    <div className="flex items-center gap-2 mt-1">
                      <Sun className="w-4 h-4 text-amber-500 shrink-0" aria-hidden="true" />
                      <p className="text-sm font-semibold text-stone-900 dark:text-white">
                        {analysis.strongestPeriod}
                      </p>
                    </div>
                  </div>

                  <div className="pt-2.5 border-t border-stone-200/60 dark:border-stone-700/60">
                    <span className="text-[11px] font-semibold text-stone-500 dark:text-stone-400 uppercase tracking-wide">
                      Frequently postponed
                    </span>
                    <div className="flex items-center gap-2 mt-1">
                      <Clock className="w-4 h-4 text-rose-500 dark:text-rose-400 shrink-0" aria-hidden="true" />
                      <p className="text-sm font-semibold text-rose-600 dark:text-rose-400">
                        {analysis.frequentlyPostponed}
                      </p>
                    </div>
                  </div>
                </div>
              </div>

              {/* Study Distribution */}
              <div className="mt-4 p-4 rounded-xl bg-stone-50/80 dark:bg-stone-800/50 border border-stone-200/80 dark:border-stone-800">
                <span className="text-[11px] font-semibold text-stone-500 dark:text-stone-400 uppercase tracking-wide block mb-3">
                  Study distribution
                </span>

                {/* Progress bar visualizer */}
                <div className="flex h-2.5 rounded-full overflow-hidden w-full mb-3 bg-stone-200/80 dark:bg-stone-700/70">
                  {analysis.studyDistribution.map((item, idx) => (
                    <div
                      key={idx}
                      className={`${getSubjectColor(item.subject)} h-full transition-all`}
                      style={{ width: `${item.percentage}%` }}
                      title={`${item.subject}: ${item.percentage}%`}
                    />
                  ))}
                </div>

                {/* Subject items */}
                <div className="grid grid-cols-2 sm:grid-cols-4 gap-2">
                  {analysis.studyDistribution.map((item, idx) => (
                    <div
                      key={idx}
                      className="p-2.5 rounded-lg bg-white dark:bg-stone-900 border border-stone-200/70 dark:border-stone-800 flex items-center justify-between shadow-2xs"
                    >
                      <div className="flex items-center gap-2 min-w-0">
                        <span className={`w-2.5 h-2.5 rounded-full shrink-0 ${getSubjectColor(item.subject)}`} aria-hidden="true" />
                        <span className="text-xs font-semibold text-stone-700 dark:text-stone-300 truncate">
                          {item.subject}
                        </span>
                      </div>
                      <span className={`text-xs font-bold tabular-nums shrink-0 ml-1 ${getSubjectTextColor(item.subject)}`}>
                        {item.percentage}%
                      </span>
                    </div>
                  ))}
                </div>
              </div>
            </div>

            {/* Section 2: RECOMMENDATIONS */}
            <div className="pt-4 border-t border-stone-100 dark:border-stone-800">
              <div className="flex items-center gap-2 mb-3">
                <h3 className="text-xs font-bold uppercase tracking-wider text-emerald-700 dark:text-emerald-400">
                  Recommendations
                </h3>
                <span className="text-xs text-stone-400 font-medium">· High-Impact Next Steps</span>
              </div>

              <div className="space-y-2.5">
                {analysis.recommendations.map((rec, idx) => (
                  <div
                    key={idx}
                    className="p-3.5 rounded-xl bg-stone-50/80 dark:bg-stone-800/50 border border-stone-200/80 dark:border-stone-800 flex items-start gap-3 transition-colors hover:border-emerald-300 dark:hover:border-emerald-800"
                  >
                    <div className="w-6 h-6 rounded-full bg-emerald-600 text-white font-bold text-xs flex items-center justify-center shrink-0 mt-0.5 tabular-nums">
                      {idx + 1}
                    </div>
                    <div className="flex-1">
                      <p className="text-sm font-medium text-stone-800 dark:text-stone-100 leading-snug">
                        {rec}
                      </p>
                    </div>
                  </div>
                ))}
              </div>
            </div>

            {/* Coach's Motivation Note */}
            {analysis.coachNote && (
              <div className="p-3.5 rounded-xl bg-emerald-50/60 dark:bg-emerald-950/30 border border-emerald-200/70 dark:border-emerald-900/40 flex items-start gap-2.5">
                <Sparkles className="w-4 h-4 text-emerald-600 dark:text-emerald-400 shrink-0 mt-0.5" aria-hidden="true" />
                <p className="text-xs text-emerald-950 dark:text-emerald-200 leading-relaxed italic">
                  &ldquo;{analysis.coachNote}&rdquo;
                </p>
              </div>
            )}

            {/* Fallback Notice (if running on rule engine) */}
            {analysis.fallbackReason && (
              <div className="text-[11px] text-stone-500 dark:text-stone-400 flex items-center justify-between pt-2 border-t border-stone-100 dark:border-stone-800">
                <span>{analysis.fallbackReason}</span>
                <button
                  type="button"
                  onClick={() => loadAnalysis(true)}
                  className="text-emerald-700 dark:text-emerald-400 hover:underline font-medium cursor-pointer"
                >
                  Retry AI
                </button>
              </div>
            )}
          </div>
        ) : null}
      </div>
    </div>
  );
});

AICoachCard.displayName = 'AICoachCard';
