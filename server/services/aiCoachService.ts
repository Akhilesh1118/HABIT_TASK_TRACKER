import { GoogleGenAI, Type, ThinkingLevel } from '@google/genai';
import type { AICoachAnalysisResult, AICoachInputData } from '../../src/types.ts';
import { TaskModel, TaskCompletionModel, HabitModel, HabitCompletionModel } from '../models/HabitData.ts';
import { aggregateCompletedStudyMinutes } from '../../shared/weeklyAnalytics.ts';
import { getISTDateKeyFromTimestamp } from '../utils/dateValidation.ts';
import { getTodayISTStr } from './dbService.ts';

/**
 * Resolves the trailing 7-day reporting window anchored to Asia/Kolkata calendar dates
 * so calls between 00:00 and 05:29 IST never shift a day behind due to UTC conversion.
 */
export function resolveISTTrailingWeekRange(referenceDate: Date = new Date()): {
  weekStartDate: string;
  weekEndDate: string;
} {
  const weekEndDate = getISTDateKeyFromTimestamp(referenceDate.toISOString()) || getTodayISTStr();
  const [y, m, d] = weekEndDate.split('-').map(Number);
  const startUtc = new Date(Date.UTC(y, m - 1, d - 6));
  const weekStartDate = `${startUtc.getUTCFullYear()}-${String(startUtc.getUTCMonth() + 1).padStart(2, '0')}-${String(startUtc.getUTCDate()).padStart(2, '0')}`;
  return { weekStartDate, weekEndDate };
}

/**
 * Centralized AI Coach security, validation, and cost-control limits.
 *
 * Quality / Cost Trade-off Notes:
 * - `maxOutputTokens: 768`: Structured JSON response (metrics + up to 15 subjects + 3 concise
 *   recommendations + 1-2 sentence coachNote) typically consumes ~180–350 tokens. Capping at 768
 *   prevents runaway output spend while preserving headroom for `ThinkingLevel.LOW` on fallback.
 * - `maxModelFallbackAttempts: 2`: Primary fast/low-cost `gemini-3.1-flash-lite` + single
 *   fallback `gemini-4-hydrogen` (`ThinkingLevel.LOW`), avoiding 3-model cascading retries and
 *   removing unversioned/unsupported model aliases.
 * - `perModelTimeoutMs: 8000` & `totalExecutionTimeoutMs: 12000`: Keeps serverless latency bounded
 *   within Vercel execution budgets while giving primary + fallback realistic completion room.
 */
export const AI_COACH_CONFIG = {
  maxBodyBytes: 16 * 1024, // 16 KB strict JSON body limit
  maxPromptChars: 3_200, // Hard cap on final prompt character length
  maxStudyDistributionItems: 15,
  maxOutputTokens: 768,
  maxModelFallbackAttempts: 2,
  perModelTimeoutMs: 8_000,
  totalExecutionTimeoutMs: 12_000,
  perUserPerMinuteLimit: 5,
  perUserDailyQuota: 30,
  perIpPerMinuteLimit: 12,
  minuteWindowMs: 60_000,
  dailyWindowMs: 24 * 60 * 60 * 1000,
  billingCooldownMs: 5 * 60 * 1000,
  candidateModels: ['gemini-3.1-flash-lite', 'gemini-4-hydrogen'] as readonly string[],
} as const;

export const AI_COACH_FIELD_LIMITS = {
  weekLabel: 100,
  dateStr: 32,
  strongestPeriod: 120,
  strongestPeriodEvidence: 300,
  frequentlyPostponedTask: 160,
  frequentlyPostponedEvidence: 300,
  focusHoursFormatted: 40,
  dayName: 40,
  habitId: 80,
  habitName: 120,
  subject: 80,
  formattedDuration: 40,
  color: 32,
} as const;

const ALLOWED_INPUT_KEYS = new Set<string>([
  'weekLabel',
  'weekStartDate',
  'weekEndDate',
  'tasksPlanned',
  'tasksCompleted',
  'completionRate',
  'dailyAvgPlanned',
  'dailyAvgCompleted',
  'strongestPeriod',
  'strongestPeriodEvidence',
  'frequentlyPostponedTask',
  'frequentlyPostponedEvidence',
  'studyDistribution',
  'bestDay',
  'weakestDay',
  'topHabit',
  'focusHoursFormatted',
  'pendingRevisionsCount',
]);

const FORBIDDEN_OBJECT_KEYS = new Set(['__proto__', 'constructor', 'prototype']);

export interface AICoachValidationResult {
  ok: boolean;
  inputData?: AICoachInputData;
  statusCode?: 400 | 413;
  error?: string;
}

function isPlainObject(val: unknown): val is Record<string, unknown> {
  return Boolean(val) && typeof val === 'object' && !Array.isArray(val);
}

function hasForbiddenKeys(obj: Record<string, unknown>, depth = 0): boolean {
  if (depth > 4) return false;
  for (const key of Object.keys(obj)) {
    if (FORBIDDEN_OBJECT_KEYS.has(key)) return true;
    const child = obj[key];
    if (isPlainObject(child) && hasForbiddenKeys(child, depth + 1)) return true;
    if (Array.isArray(child)) {
      for (const item of child) {
        if (isPlainObject(item) && hasForbiddenKeys(item, depth + 1)) return true;
      }
    }
  }
  return false;
}

function sanitizePromptText(value: string): string {
  return value.replace(/[\u0000-\u001F\u007F]+/g, ' ').replace(/\s+/g, ' ').trim();
}

interface FieldValidationResult<T> {
  ok: boolean;
  value?: T;
  error?: string;
}

function validateOptionalString(
  obj: Record<string, unknown>,
  field: string,
  maxLen: number,
  fallback: string
): FieldValidationResult<string> {
  const raw = obj[field];
  if (raw === undefined || raw === null) {
    return { ok: true, value: fallback };
  }
  if (typeof raw !== 'string') {
    return { ok: false, error: `Invalid field "${field}": expected a string.` };
  }
  if (raw.length > maxLen) {
    return {
      ok: false,
      error: `Field "${field}" exceeds maximum allowed length of ${maxLen} characters.`,
    };
  }
  return { ok: true, value: sanitizePromptText(raw) || fallback };
}

function validateOptionalNumber(
  obj: Record<string, unknown>,
  field: string,
  min: number,
  max: number,
  fallback: number
): FieldValidationResult<number> {
  const raw = obj[field];
  if (raw === undefined || raw === null) {
    return { ok: true, value: fallback };
  }
  if (typeof raw !== 'number' || !Number.isFinite(raw)) {
    return { ok: false, error: `Invalid field "${field}": expected a finite number.` };
  }
  if (raw < min || raw > max) {
    return {
      ok: false,
      error: `Field "${field}" must be between ${min} and ${max}.`,
    };
  }
  return { ok: true, value: raw };
}

function validateDaySummary(
  raw: unknown,
  fieldName: string
): FieldValidationResult<{ dayName: string; completed: number; total: number; rate: number }> {
  if (raw === undefined || raw === null) {
    return { ok: true, value: { dayName: 'None', completed: 0, total: 0, rate: 0 } };
  }
  if (!isPlainObject(raw)) {
    return { ok: false, error: `Invalid field "${fieldName}": expected an object.` };
  }
  const dayName = validateOptionalString(raw, 'dayName', AI_COACH_FIELD_LIMITS.dayName, 'None');
  if (!dayName.ok) return { ok: false, error: dayName.error };
  const completed = validateOptionalNumber(raw, 'completed', 0, 10_000, 0);
  if (!completed.ok) return { ok: false, error: completed.error };
  const total = validateOptionalNumber(raw, 'total', 0, 10_000, 0);
  if (!total.ok) return { ok: false, error: total.error };
  const rate = validateOptionalNumber(raw, 'rate', 0, 100, 0);
  if (!rate.ok) return { ok: false, error: rate.error };

  return {
    ok: true,
    value: {
      dayName: dayName.value!,
      completed: completed.value!,
      total: total.value!,
      rate: rate.value!,
    },
  };
}

/**
 * Validates and sanitizes untrusted client payloads sent to `POST /api/ai-coach`.
 * Enforces strict byte size, field allowlists, type checks, prompt field lengths,
 * and studyDistribution array limits. Unexpected fields inside `inputData` are safely
 * stripped after validation so untrusted data can never bleed into the model prompt.
 */
export function validateAICoachPayload(
  rawBody: unknown,
  maxBodyBytes: number = AI_COACH_CONFIG.maxBodyBytes
): AICoachValidationResult {
  if (!isPlainObject(rawBody)) {
    return {
      ok: false,
      statusCode: 400,
      error: 'Malformed request payload: JSON object with inputData is required.',
    };
  }

  let serializedBytes = 0;
  try {
    serializedBytes = Buffer.byteLength(JSON.stringify(rawBody), 'utf8');
  } catch {
    return { ok: false, statusCode: 400, error: 'Malformed JSON request payload.' };
  }

  if (serializedBytes > maxBodyBytes) {
    return {
      ok: false,
      statusCode: 413,
      error: `Request payload exceeds the maximum allowed size of ${maxBodyBytes} bytes.`,
    };
  }

  if (hasForbiddenKeys(rawBody)) {
    return { ok: false, statusCode: 400, error: 'Invalid request payload keys.' };
  }

  const rawInput = rawBody.inputData;
  if (!isPlainObject(rawInput)) {
    return {
      ok: false,
      statusCode: 400,
      error: 'Missing or invalid inputData: structured application tracking data is required.',
    };
  }

  // Filter strictly to allowlisted fields (safely ignores unknown/unexpected keys)
  const allowedInput: Record<string, unknown> = {};
  for (const key of Object.keys(rawInput)) {
    if (ALLOWED_INPUT_KEYS.has(key)) {
      allowedInput[key] = rawInput[key];
    }
  }

  const weekLabel = validateOptionalString(
    allowedInput,
    'weekLabel',
    AI_COACH_FIELD_LIMITS.weekLabel,
    'Current Week'
  );
  if (!weekLabel.ok) return { ok: false, statusCode: 400, error: weekLabel.error! };

  const weekStartDate = validateOptionalString(
    allowedInput,
    'weekStartDate',
    AI_COACH_FIELD_LIMITS.dateStr,
    ''
  );
  if (!weekStartDate.ok) return { ok: false, statusCode: 400, error: weekStartDate.error! };

  const weekEndDate = validateOptionalString(
    allowedInput,
    'weekEndDate',
    AI_COACH_FIELD_LIMITS.dateStr,
    ''
  );
  if (!weekEndDate.ok) return { ok: false, statusCode: 400, error: weekEndDate.error! };

  const datePattern = /^\d{4}-\d{2}-\d{2}$/;
  if (weekStartDate.value && !datePattern.test(weekStartDate.value)) {
    return { ok: false, statusCode: 400, error: 'Invalid weekStartDate format (expected YYYY-MM-DD).' };
  }
  if (weekEndDate.value && !datePattern.test(weekEndDate.value)) {
    return { ok: false, statusCode: 400, error: 'Invalid weekEndDate format (expected YYYY-MM-DD).' };
  }

  const tasksPlanned = validateOptionalNumber(allowedInput, 'tasksPlanned', 0, 10_000, 0);
  if (!tasksPlanned.ok) return { ok: false, statusCode: 400, error: tasksPlanned.error! };

  const tasksCompleted = validateOptionalNumber(allowedInput, 'tasksCompleted', 0, 10_000, 0);
  if (!tasksCompleted.ok) return { ok: false, statusCode: 400, error: tasksCompleted.error! };

  const completionRate = validateOptionalNumber(allowedInput, 'completionRate', 0, 100, 0);
  if (!completionRate.ok) return { ok: false, statusCode: 400, error: completionRate.error! };

  const dailyAvgPlanned = validateOptionalNumber(allowedInput, 'dailyAvgPlanned', 0, 1_000, 0);
  if (!dailyAvgPlanned.ok) return { ok: false, statusCode: 400, error: dailyAvgPlanned.error! };

  const dailyAvgCompleted = validateOptionalNumber(allowedInput, 'dailyAvgCompleted', 0, 1_000, 0);
  if (!dailyAvgCompleted.ok) return { ok: false, statusCode: 400, error: dailyAvgCompleted.error! };

  const strongestPeriod = validateOptionalString(
    allowedInput,
    'strongestPeriod',
    AI_COACH_FIELD_LIMITS.strongestPeriod,
    ''
  );
  if (!strongestPeriod.ok) return { ok: false, statusCode: 400, error: strongestPeriod.error! };

  const strongestPeriodEvidence = validateOptionalString(
    allowedInput,
    'strongestPeriodEvidence',
    AI_COACH_FIELD_LIMITS.strongestPeriodEvidence,
    ''
  );
  if (!strongestPeriodEvidence.ok) {
    return { ok: false, statusCode: 400, error: strongestPeriodEvidence.error! };
  }

  const frequentlyPostponedTask = validateOptionalString(
    allowedInput,
    'frequentlyPostponedTask',
    AI_COACH_FIELD_LIMITS.frequentlyPostponedTask,
    'None'
  );
  if (!frequentlyPostponedTask.ok) {
    return { ok: false, statusCode: 400, error: frequentlyPostponedTask.error! };
  }

  const frequentlyPostponedEvidence = validateOptionalString(
    allowedInput,
    'frequentlyPostponedEvidence',
    AI_COACH_FIELD_LIMITS.frequentlyPostponedEvidence,
    ''
  );
  if (!frequentlyPostponedEvidence.ok) {
    return { ok: false, statusCode: 400, error: frequentlyPostponedEvidence.error! };
  }

  const focusHoursFormatted = validateOptionalString(
    allowedInput,
    'focusHoursFormatted',
    AI_COACH_FIELD_LIMITS.focusHoursFormatted,
    '0m'
  );
  if (!focusHoursFormatted.ok) {
    return { ok: false, statusCode: 400, error: focusHoursFormatted.error! };
  }

  const pendingRevisionsCount = validateOptionalNumber(
    allowedInput,
    'pendingRevisionsCount',
    0,
    10_000,
    0
  );
  if (!pendingRevisionsCount.ok) {
    return { ok: false, statusCode: 400, error: pendingRevisionsCount.error! };
  }

  const bestDay = validateDaySummary(allowedInput.bestDay, 'bestDay');
  if (!bestDay.ok) return { ok: false, statusCode: 400, error: bestDay.error! };

  const weakestDay = validateDaySummary(allowedInput.weakestDay, 'weakestDay');
  if (!weakestDay.ok) return { ok: false, statusCode: 400, error: weakestDay.error! };

  let topHabit = { name: 'No habits tracked', completedCount: 0, totalDays: 7, rate: 0 };
  if (allowedInput.topHabit !== undefined && allowedInput.topHabit !== null) {
    if (!isPlainObject(allowedInput.topHabit)) {
      return { ok: false, statusCode: 400, error: 'Invalid field "topHabit": expected an object.' };
    }
    const habitName = validateOptionalString(
      allowedInput.topHabit,
      'name',
      AI_COACH_FIELD_LIMITS.habitName,
      'No habits tracked'
    );
    if (!habitName.ok) return { ok: false, statusCode: 400, error: habitName.error! };
    const completedCount = validateOptionalNumber(
      allowedInput.topHabit,
      'completedCount',
      0,
      366,
      0
    );
    if (!completedCount.ok) return { ok: false, statusCode: 400, error: completedCount.error! };
    const totalDays = validateOptionalNumber(allowedInput.topHabit, 'totalDays', 0, 366, 7);
    if (!totalDays.ok) return { ok: false, statusCode: 400, error: totalDays.error! };
    const habitRate = validateOptionalNumber(allowedInput.topHabit, 'rate', 0, 100, 0);
    if (!habitRate.ok) return { ok: false, statusCode: 400, error: habitRate.error! };
    topHabit = {
      name: habitName.value!,
      completedCount: completedCount.value!,
      totalDays: totalDays.value!,
      rate: habitRate.value!,
    };
  }

  const studyDistribution: AICoachInputData['studyDistribution'] = [];
  if (allowedInput.studyDistribution !== undefined && allowedInput.studyDistribution !== null) {
    if (!Array.isArray(allowedInput.studyDistribution)) {
      return {
        ok: false,
        statusCode: 400,
        error: 'Invalid field "studyDistribution": expected an array.',
      };
    }
    if (allowedInput.studyDistribution.length > AI_COACH_CONFIG.maxStudyDistributionItems) {
      return {
        ok: false,
        statusCode: 400,
        error: `Field "studyDistribution" exceeds maximum of ${AI_COACH_CONFIG.maxStudyDistributionItems} items.`,
      };
    }

    for (let i = 0; i < allowedInput.studyDistribution.length; i++) {
      const item = allowedInput.studyDistribution[i];
      if (!isPlainObject(item)) {
        return {
          ok: false,
          statusCode: 400,
          error: `Invalid studyDistribution[${i}]: expected an object.`,
        };
      }
      const subject = validateOptionalString(item, 'subject', AI_COACH_FIELD_LIMITS.subject, '');
      if (!subject.ok || !subject.value) {
        return {
          ok: false,
          statusCode: 400,
          error: subject.ok
            ? `Invalid studyDistribution[${i}].subject: non-empty string required.`
            : subject.error!,
        };
      }
      const percentage = validateOptionalNumber(item, 'percentage', 0, 100, 0);
      if (!percentage.ok) return { ok: false, statusCode: 400, error: percentage.error! };
      const studyMinutes = validateOptionalNumber(item, 'studyMinutes', 0, 10_080, 0);
      if (!studyMinutes.ok) return { ok: false, statusCode: 400, error: studyMinutes.error! };
      const formattedDuration = validateOptionalString(
        item,
        'formattedDuration',
        AI_COACH_FIELD_LIMITS.formattedDuration,
        ''
      );
      if (!formattedDuration.ok) {
        return { ok: false, statusCode: 400, error: formattedDuration.error! };
      }
      const color = validateOptionalString(item, 'color', AI_COACH_FIELD_LIMITS.color, '');
      if (!color.ok) return { ok: false, statusCode: 400, error: color.error! };

      studyDistribution.push({
        subject: subject.value,
        percentage: percentage.value!,
        studyMinutes: studyMinutes.value!,
        formattedDuration: formattedDuration.value!,
        ...(color.value ? { color: color.value } : {}),
      });
    }
  }

  return {
    ok: true,
    inputData: {
      weekLabel: weekLabel.value!,
      weekStartDate: weekStartDate.value!,
      weekEndDate: weekEndDate.value!,
      tasksPlanned: tasksPlanned.value!,
      tasksCompleted: tasksCompleted.value!,
      completionRate: completionRate.value!,
      dailyAvgPlanned: dailyAvgPlanned.value!,
      dailyAvgCompleted: dailyAvgCompleted.value!,
      strongestPeriod: strongestPeriod.value!,
      strongestPeriodEvidence: strongestPeriodEvidence.value!,
      frequentlyPostponedTask: frequentlyPostponedTask.value!,
      frequentlyPostponedEvidence: frequentlyPostponedEvidence.value!,
      studyDistribution,
      bestDay: bestDay.value!,
      weakestDay: weakestDay.value!,
      topHabit,
      focusHoursFormatted: focusHoursFormatted.value!,
      pendingRevisionsCount: pendingRevisionsCount.value!,
    },
  };
}

function withCleanedTimeout<T>(promise: Promise<T>, timeoutMs: number, message: string): Promise<T> {
  return new Promise<T>((resolve, reject) => {
    const timer = setTimeout(() => reject(new Error(message)), Math.max(1, timeoutMs));
    promise.then(
      (val) => {
        clearTimeout(timer);
        resolve(val);
      },
      (err) => {
        clearTimeout(timer);
        reject(err);
      }
    );
  });
}

let aiClient: GoogleGenAI | null = null;
let cachedApiKey: string | null = null;

function getDefaultAiClient(): GoogleGenAI | null {
  const apiKey = process.env.GEMINI_API_KEY;
  if (!apiKey || !apiKey.trim() || apiKey === 'MY_GEMINI_API_KEY') {
    aiClient = null;
    cachedApiKey = null;
    return null;
  }
  const trimmedKey = apiKey.trim();
  if (!aiClient || cachedApiKey !== trimmedKey) {
    cachedApiKey = trimmedKey;
    aiClient = new GoogleGenAI({
      apiKey: trimmedKey,
      httpOptions: {
        headers: {
          'User-Agent': 'aistudio-build',
        },
      },
    });
  }
  return aiClient;
}

export function formatCanonicalCoachText(data: {
  plannedTasks: number;
  completedTasks: number;
  strongestPeriod: string;
  frequentlyPostponed: string;
  studyDistribution: Array<{ subject: string; percentage: number }>;
  recommendations: string[];
}): string {
  const distText =
    data.studyDistribution && data.studyDistribution.length > 0
      ? data.studyDistribution.map((s) => `${s.subject} ${s.percentage}%`).join('\n')
      : 'No study sessions recorded';
  const recsText = data.recommendations
    .map((rec, idx) => `${idx + 1}. ${rec}`)
    .join('\n');

  return `YOUR WEEK\n\nYou planned ${data.plannedTasks} tasks.\nYou completed ${data.completedTasks}.\n\nYour strongest performance period:\n${data.strongestPeriod}.\n\nYou frequently postponed:\n${data.frequentlyPostponed}.\n\nStudy distribution:\n${distText}\n\nRECOMMENDATIONS\n\n${recsText}`;
}

export function generateDeterministicCoachAnalysis(
  inputData: AICoachInputData,
  fallbackReason?: string
): AICoachAnalysisResult {
  const plannedTasks = inputData.tasksPlanned ?? 0;
  const completedTasks = inputData.tasksCompleted ?? 0;
  const completionRate =
    plannedTasks > 0
      ? Math.round((completedTasks / plannedTasks) * 100)
      : (inputData.completionRate ?? 0);
  const strongestPeriod =
    inputData.strongestPeriod || (plannedTasks === 0 ? 'No activity recorded yet' : 'Morning (9 AM – 12 PM)');
  const frequentlyPostponed = inputData.frequentlyPostponedTask || 'None';

  const studyDistribution =
    inputData.studyDistribution && inputData.studyDistribution.length > 0
      ? inputData.studyDistribution.map((s) => ({
          subject: s.subject,
          percentage: s.percentage,
          color: s.color,
        }))
      : [];

  const recommendations =
    plannedTasks === 0 && completedTasks === 0
      ? [
          'Create your first daily tasks and habits for today to start tracking.',
          'Complete a focused study session to establish your productivity rhythm.',
          'Check back at the end of the week for personalized AI Coach insights based on real activity.',
        ]
      : [
          frequentlyPostponed !== 'None'
            ? `Move ${frequentlyPostponed} to your strongest study period.`
            : 'Schedule your highest-priority subject during your peak study period.',
          `Target steady consistency with ${Math.max(1, Math.round(plannedTasks / 7))} tasks per day.`,
          `Schedule revision before your evening workload.`,
        ];

  const formattedText = formatCanonicalCoachText({
    plannedTasks,
    completedTasks,
    strongestPeriod,
    frequentlyPostponed,
    studyDistribution,
    recommendations,
  });

  return {
    plannedTasks,
    completedTasks,
    completionRate,
    strongestPeriod,
    frequentlyPostponed,
    studyDistribution,
    recommendations,
    coachNote:
      plannedTasks === 0 && completedTasks === 0
        ? 'Welcome to your clean tracker! Start logging tasks today to build your real personal productivity history.'
        : `Great consistency this week with ${completedTasks} completed tasks. Protect your peak hours for high-friction subjects.`,
    isAiGenerated: false,
    modelUsed: 'Built-in Productivity Coach Engine',
    generatedAt: new Date().toISOString(),
    formattedText,
    fallbackReason: fallbackReason || 'Generated with Built-in Coach Engine',
  };
}

export interface AICoachClientLike {
  models: {
    generateContent: (params: any) => Promise<{ text?: string }>;
  };
}

export interface AICoachServiceOptions {
  clientFactory?: () => AICoachClientLike | null;
  candidateModels?: readonly string[];
  maxOutputTokens?: number;
  maxPromptChars?: number;
  maxModelFallbackAttempts?: number;
  perModelTimeoutMs?: number;
  totalExecutionTimeoutMs?: number;
  skipAuthoritativeDbLookup?: boolean;
}

export class AICoachService {
  private billingCooldownUntil = 0;
  private readonly clientFactory: () => AICoachClientLike | null;
  private readonly candidateModels: readonly string[];
  private readonly maxOutputTokens: number;
  private readonly maxPromptChars: number;
  private readonly maxModelFallbackAttempts: number;
  private readonly perModelTimeoutMs: number;
  private readonly totalExecutionTimeoutMs: number;
  private readonly skipAuthoritativeDbLookup: boolean;

  constructor(options: AICoachServiceOptions = {}) {
    this.clientFactory = options.clientFactory || getDefaultAiClient;
    this.candidateModels = options.candidateModels || AI_COACH_CONFIG.candidateModels;
    this.maxOutputTokens = options.maxOutputTokens ?? AI_COACH_CONFIG.maxOutputTokens;
    this.maxPromptChars = options.maxPromptChars ?? AI_COACH_CONFIG.maxPromptChars;
    this.maxModelFallbackAttempts =
      options.maxModelFallbackAttempts ?? AI_COACH_CONFIG.maxModelFallbackAttempts;
    this.perModelTimeoutMs = options.perModelTimeoutMs ?? AI_COACH_CONFIG.perModelTimeoutMs;
    this.totalExecutionTimeoutMs =
      options.totalExecutionTimeoutMs ?? AI_COACH_CONFIG.totalExecutionTimeoutMs;
    this.skipAuthoritativeDbLookup = Boolean(options.skipAuthoritativeDbLookup);
  }

  public getRuntimeLimits() {
    return {
      candidateModels: this.candidateModels.slice(0, this.maxModelFallbackAttempts),
      maxOutputTokens: this.maxOutputTokens,
      maxPromptChars: this.maxPromptChars,
      maxModelFallbackAttempts: this.maxModelFallbackAttempts,
      perModelTimeoutMs: this.perModelTimeoutMs,
      totalExecutionTimeoutMs: this.totalExecutionTimeoutMs,
    };
  }

  /**
   * Resolves authoritative ground truth from MongoDB for the authenticated user
   */
  public async resolveAuthoritativeInputData(
    userId: string,
    rawInput: AICoachInputData
  ): Promise<AICoachInputData> {
    try {
      // Determine week date range (default to trailing 7 days if absent)
      let weekStartDate = rawInput.weekStartDate;
      let weekEndDate = rawInput.weekEndDate;

      if (!weekStartDate || !weekEndDate) {
        const range = resolveISTTrailingWeekRange();
        weekEndDate = range.weekEndDate;
        weekStartDate = range.weekStartDate;
      }

      // Query MongoDB tasks for authenticated user
      const mongoTasks = await TaskModel.find({ userId }).lean();

      // Filter tasks within the review week window
      const weekTasks = (mongoTasks as any[]).filter((t) => {
        const taskDate = t.scheduledDate || t.date || t.dueDate || getISTDateKeyFromTimestamp(t.createdAt) || '';
        return taskDate >= weekStartDate && taskDate <= weekEndDate;
      });

      const plannedTasks = weekTasks.length;
      const completedTasks = weekTasks.filter(
        (t) => Boolean(t.completed || t.status === 'completed')
      ).length;
      const completionRate = plannedTasks > 0 ? Math.round((completedTasks / plannedTasks) * 100) : 0;
      const dailyAvgPlanned = plannedTasks > 0 ? Math.round(plannedTasks / 7) : 0;
      const dailyAvgCompleted = completedTasks > 0 ? Math.round(completedTasks / 7) : 0;

      // Count study time only for completed occurrences. Recurring tasks use
      // date-specific completion documents; one-off tasks retain legacy status fields.
      const allTaskCompletions = await TaskCompletionModel.find({
        userId,
        date: { $gte: weekStartDate, $lte: weekEndDate },
        completed: true,
      }).lean();
      const taskById = new Map((mongoTasks as any[]).map((task) => [task.id, task]));
      const completedStudyByOccurrence = new Map<string, any>();
      allTaskCompletions.forEach((completion: any) => {
        const task = taskById.get(completion.taskId);
        if (task?.isStudySession && task.studySubject && completion.date) {
          completedStudyByOccurrence.set(`${task.id}_${completion.date}`, task);
        }
      });
      (mongoTasks as any[]).forEach((task) => {
        if (!task.isStudySession || !task.studySubject || (task.recurringSchedule && task.recurringSchedule !== 'none')) return;
        if (!Boolean(task.completed || task.status === 'completed')) return;
        const completionDateRaw = task.completedAt || task.scheduledDate || task.date;
        if (!completionDateRaw) return;
        const completionDate = getISTDateKeyFromTimestamp(String(completionDateRaw));
        if (completionDate && completionDate >= weekStartDate && completionDate <= weekEndDate) {
          completedStudyByOccurrence.set(`${task.id}_${completionDate}`, task);
        }
      });
      const studyTasks = Array.from(completedStudyByOccurrence.values());
      let authoritativeDistribution: Array<{
        subject: string;
        percentage: number;
        studyMinutes: number;
        formattedDuration: string;
        color?: string;
      }> = [];

      const studyColors: Record<string, string> = {
        GK: '#059669',
        Quant: '#2563eb',
        Reasoning: '#7c3aed',
        English: '#d97706',
      };

      if (studyTasks.length > 0) {
        const subjectMap = aggregateCompletedStudyMinutes(Array.from(completedStudyByOccurrence.entries()).map(([occurrenceId, task]) => ({
          occurrenceId,
          completed: true,
          subject: task.studySubject || 'General',
          minutes: Number(task.studyDurationMinutes) || Number(task.duration) || 0,
        })));
        const totalMins = Array.from(subjectMap.values()).reduce((a, b) => a + b, 0);
        if (totalMins > 0) {
          authoritativeDistribution = Array.from(subjectMap.entries()).map(([subj, mins]) => {
            const h = Math.floor(mins / 60);
            const m = mins % 60;
            return {
              subject: subj,
              percentage: Math.round((mins / totalMins) * 100),
              studyMinutes: mins,
              formattedDuration: `${h}h ${m > 0 ? `${m}m` : ''}`.trim() || `${mins}m`,
              color: studyColors[subj] || '#4f46e5',
            };
          });
        }
      }

      // Authoritative habits and completions from MongoDB
      const habits = await HabitModel.find({
        userId,
        active: true,
      }).lean();

      let authoritativeTopHabit = {
        id: '',
        name: 'No habits tracked',
        completedCount: 0,
        totalDays: 7,
        rate: 0,
      };

      if (habits.length > 0) {
        const habitIds = habits.map((h: any) => h.id);
        const completions = await HabitCompletionModel.find({
          userId,
          habitId: { $in: habitIds },
          date: { $gte: weekStartDate, $lte: weekEndDate },
          completed: true,
        }).lean();

        let maxCount = 0;
        let bestH: any = null;
        for (const h of habits) {
          const count = completions.filter((c: any) => c.habitId === (h as any).id).length;
          if (count > maxCount) {
            maxCount = count;
            bestH = h;
          }
        }
        if (bestH && maxCount > 0) {
          authoritativeTopHabit = {
            id: bestH.id,
            name: bestH.name,
            completedCount: maxCount,
            totalDays: 7,
            rate: Math.round((maxCount / 7) * 100),
          };
        }
      }

      // Strongest period & frequently postponed task
      let strongestPeriod = plannedTasks > 0 ? 'Morning (7 AM – 11 AM)' : 'No activity recorded yet';
      let strongestPeriodEvidence = plannedTasks > 0 ? 'Peak scheduled completion window' : 'No scheduled tasks during this period';
      let frequentlyPostponedTask = 'None';
      let frequentlyPostponedEvidence = 'No uncompleted tasks';

      const incomplete = weekTasks.filter((t) => !t.completed && t.status !== 'completed');
      if (incomplete.length > 0) {
        frequentlyPostponedTask = incomplete[0].title || 'Pending Task';
        frequentlyPostponedEvidence = `${incomplete.length} task(s) uncompleted`;
      }

      // Best and weakest days
      let bestDay = {
        dayName: 'None',
        date: weekStartDate,
        completed: 0,
        total: 0,
        rate: 0,
        score: 0,
      };
      let weakestDay = {
        dayName: 'None',
        date: weekStartDate,
        completed: 0,
        total: 0,
        rate: 0,
        score: 0,
      };

      if (plannedTasks > 0) {
        const dayNames = ['Sunday', 'Monday', 'Tuesday', 'Wednesday', 'Thursday', 'Friday', 'Saturday'];
        const dayStats = new Map<string, { date: string; dayName: string; total: number; completed: number; rate: number }>();
        weekTasks.forEach((t) => {
          const dStr = t.scheduledDate || t.date || getISTDateKeyFromTimestamp(t.createdAt) || '';
          if (dStr) {
            const existing = dayStats.get(dStr) || {
              date: dStr,
              dayName: dayNames[new Date(dStr + 'T00:00:00Z').getUTCDay()] || 'Day',
              total: 0,
              completed: 0,
              rate: 0,
            };
            existing.total += 1;
            if (t.completed || t.status === 'completed') existing.completed += 1;
            existing.rate = Math.round((existing.completed / existing.total) * 100);
            dayStats.set(dStr, existing);
          }
        });

        const days = Array.from(dayStats.values());
        if (days.length > 0) {
          const sortedBest = [...days].sort((a, b) => b.completed - a.completed || b.rate - a.rate);
          const sortedWeakest = [...days].sort((a, b) => a.rate - b.rate || a.completed - b.completed);
          bestDay = {
            ...sortedBest[0],
            score: sortedBest[0].rate,
          };
          weakestDay = {
            ...sortedWeakest[0],
            score: sortedWeakest[0].rate,
          };
        }
      }

      return {
        ...rawInput,
        weekStartDate,
        weekEndDate,
        tasksPlanned: plannedTasks,
        tasksCompleted: completedTasks,
        completionRate,
        dailyAvgPlanned,
        dailyAvgCompleted,
        strongestPeriod,
        strongestPeriodEvidence,
        frequentlyPostponedTask,
        frequentlyPostponedEvidence,
        studyDistribution: authoritativeDistribution,
        topHabit: authoritativeTopHabit,
        bestDay,
        weakestDay,
        focusHoursFormatted: plannedTasks > 0 ? (rawInput.focusHoursFormatted || '0m') : '0m',
      };
    } catch (dbErr) {
      console.warn('[AICoachService] Failed to query MongoDB for authoritative stats, falling back to sanitized payload:', dbErr);
      return rawInput;
    }
  }

  public async analyzeWeeklyProductivity(
    rawInput: AICoachInputData,
    userId?: string
  ): Promise<AICoachAnalysisResult> {
    // 1. Resolve authoritative database figures if userId is available
    const inputData =
      userId && !this.skipAuthoritativeDbLookup
        ? await this.resolveAuthoritativeInputData(userId, rawInput)
        : rawInput;

    if (Date.now() < this.billingCooldownUntil) {
      return generateDeterministicCoachAnalysis(
        inputData,
        'AI provider temporarily unavailable; served with Built-in Coach Engine.'
      );
    }

    const client = this.clientFactory();

    // If Gemini client is unavailable (no API key configured), return deterministic analysis safely
    if (!client) {
      return generateDeterministicCoachAnalysis(
        inputData,
        'GEMINI_API_KEY not configured. Running on deterministic coach engine.'
      );
    }

    const plannedTasks = inputData.tasksPlanned ?? 0;
    const completedTasks = inputData.tasksCompleted ?? 0;
    const isCleanWeek = plannedTasks === 0 && completedTasks === 0;

    const strongestPeriod = sanitizePromptText(
      inputData.strongestPeriod || (isCleanWeek ? 'No activity recorded yet' : 'Morning (9 AM – 12 PM)')
    ).slice(0, AI_COACH_FIELD_LIMITS.strongestPeriod);
    const frequentlyPostponed = sanitizePromptText(
      inputData.frequentlyPostponedTask || 'None'
    ).slice(0, AI_COACH_FIELD_LIMITS.frequentlyPostponedTask);
    const dailyAvgPlanned = inputData.dailyAvgPlanned ?? (plannedTasks > 0 ? Math.round(plannedTasks / 7) : 0);
    const dailyAvgCompleted = inputData.dailyAvgCompleted ?? (completedTasks > 0 ? Math.round(completedTasks / 7) : 0);

    const boundedDistribution = (inputData.studyDistribution || []).slice(
      0,
      AI_COACH_CONFIG.maxStudyDistributionItems
    );
    const distributionString = boundedDistribution
      .map(
        (s) =>
          `${sanitizePromptText(s.subject).slice(0, AI_COACH_FIELD_LIMITS.subject)}: ${s.percentage}% (${sanitizePromptText(s.formattedDuration || '').slice(0, AI_COACH_FIELD_LIMITS.formattedDuration)})`
      )
      .join(', ');

    const cleanPromptInstructions = `The user has 0 scheduled tasks and 0 completed tasks for this review period (a completely clean state).
MANDATORY GROUND TRUTH INSTRUCTIONS:
1. Set plannedTasks to 0, completedTasks to 0, completionRate to 0, strongestPeriod to "No activity recorded yet", frequentlyPostponed to "None".
2. Set studyDistribution to an empty array [].
3. Provide exactly 3 actionable, encouraging onboarding recommendations for starting their productivity journey:
   - Recommendation 1: Create your daily top 3 tasks for today to begin building momentum.
   - Recommendation 2: Start a 25-minute focused study session to establish your learning routine.
   - Recommendation 3: Add core daily habits to track consistency across the week.
4. Provide a supportive 1-2 sentence coachNote welcoming them to their clean tracker.`;

    const activePromptInstructions = `MANDATORY INSTRUCTIONS:
1. Ground truth fidelity: Set plannedTasks to exactly ${plannedTasks}, completedTasks to exactly ${completedTasks}, strongestPeriod to "${strongestPeriod}", frequentlyPostponed to "${frequentlyPostponed}".
2. Set studyDistribution subjects and percentages matching the real data: ${distributionString || 'empty array []'}.
3. Provide exactly 3 concise, impactful recommendations without leading numbers:
   - Recommendation 1: ${frequentlyPostponed !== 'None' ? `Move "${frequentlyPostponed}" to your strongest study period.` : 'Schedule your highest-priority subject during your peak study period.'}
   - Recommendation 2: ${dailyAvgPlanned > dailyAvgCompleted ? `Align daily planned tasks from ${dailyAvgPlanned} to a steady ${dailyAvgCompleted}.` : `Maintain your steady pace of ${dailyAvgCompleted || 2} tasks per day.`}
   - Recommendation 3: Schedule revision before your evening workload.
4. Provide a supportive 1-2 sentence coachNote.`;

    let prompt = `You are analyzing actual weekly productivity tracking data for the week: ${sanitizePromptText(inputData.weekLabel || 'Current Week').slice(0, AI_COACH_FIELD_LIMITS.weekLabel)}.

REAL APPLICATION DATA (DO NOT MODIFY THESE FIGURES):
- Total planned tasks: ${plannedTasks}
- Total completed tasks: ${completedTasks}
- Completion rate: ${inputData.completionRate ?? 0}%
- Strongest performance period: ${strongestPeriod} (${sanitizePromptText(inputData.strongestPeriodEvidence || 'N/A').slice(0, AI_COACH_FIELD_LIMITS.strongestPeriodEvidence)})
- Most frequently postponed task: ${frequentlyPostponed} (${sanitizePromptText(inputData.frequentlyPostponedEvidence || 'N/A').slice(0, AI_COACH_FIELD_LIMITS.frequentlyPostponedEvidence)})
- Study distribution: ${distributionString || 'None (no study sessions logged)'}
- Daily average planned tasks: ${dailyAvgPlanned}
- Daily average completed tasks: ${dailyAvgCompleted}
- Best day: ${sanitizePromptText(inputData.bestDay?.dayName || 'None').slice(0, AI_COACH_FIELD_LIMITS.dayName)} (${inputData.bestDay?.rate ?? 0}% completed)
- Weakest day: ${sanitizePromptText(inputData.weakestDay?.dayName || 'None').slice(0, AI_COACH_FIELD_LIMITS.dayName)} (${inputData.weakestDay?.rate ?? 0}% completed)
- Top habit: ${sanitizePromptText(inputData.topHabit?.name || 'No habits tracked').slice(0, AI_COACH_FIELD_LIMITS.habitName)} (${inputData.topHabit?.completedCount ?? 0}/${inputData.topHabit?.totalDays ?? 7} days)

${isCleanWeek ? cleanPromptInstructions : activePromptInstructions}`;

    // Hard prompt-size ceiling as defense-in-depth against token abuse
    if (prompt.length > this.maxPromptChars) {
      prompt = prompt.slice(0, this.maxPromptChars);
    }

    const modelsToTry = this.candidateModels.slice(0, Math.max(1, this.maxModelFallbackAttempts));
    const deadlineMs = Date.now() + this.totalExecutionTimeoutMs;
    let timedOut = false;

    for (const model of modelsToTry) {
      const remainingBudgetMs = deadlineMs - Date.now();
      if (remainingBudgetMs <= 25) {
        timedOut = true;
        break;
      }

      const attemptTimeoutMs = Math.min(this.perModelTimeoutMs, remainingBudgetMs);

      try {
        const modelConfig: Record<string, any> = {
          systemInstruction:
            'You are an expert AI Productivity Coach for a student preparing for competitive exams. You synthesize real tracking data into clear, concise weekly performance summaries and actionable guidance.',
          maxOutputTokens: this.maxOutputTokens,
          responseMimeType: 'application/json',
          responseSchema: {
            type: Type.OBJECT,
            properties: {
              plannedTasks: { type: Type.INTEGER },
              completedTasks: { type: Type.INTEGER },
              strongestPeriod: { type: Type.STRING },
              frequentlyPostponed: { type: Type.STRING },
              studyDistribution: {
                type: Type.ARRAY,
                items: {
                  type: Type.OBJECT,
                  properties: {
                    subject: { type: Type.STRING },
                    percentage: { type: Type.INTEGER },
                  },
                  required: ['subject', 'percentage'],
                },
              },
              recommendations: {
                type: Type.ARRAY,
                items: { type: Type.STRING },
              },
              coachNote: { type: Type.STRING },
            },
            required: [
              'plannedTasks',
              'completedTasks',
              'strongestPeriod',
              'frequentlyPostponed',
              'studyDistribution',
              'recommendations',
            ],
          },
        };

        if (model === 'gemini-4-hydrogen') {
          modelConfig.thinkingConfig = { thinkingLevel: ThinkingLevel.LOW };
        }

        const response = await withCleanedTimeout(
          client.models.generateContent({
            model,
            contents: prompt,
            config: modelConfig,
          }),
          attemptTimeoutMs,
          `AI generation timeout after ${attemptTimeoutMs}ms on model ${model}`
        );

        const responseText = response?.text;
        if (!responseText) {
          throw new Error(`Empty response received from ${model}`);
        }

        const parsed = JSON.parse(responseText);

        // Verify ground truth numbers (protect against model hallucinations)
        const sanitizedPlanned = parsed.plannedTasks === plannedTasks ? parsed.plannedTasks : plannedTasks;
        const sanitizedCompleted = parsed.completedTasks === completedTasks ? parsed.completedTasks : completedTasks;
        const sanitizedPeriod = parsed.strongestPeriod || strongestPeriod;
        const sanitizedPostponed = parsed.frequentlyPostponed || frequentlyPostponed;
        const sanitizedDistribution =
          isCleanWeek
            ? []
            : Array.isArray(parsed.studyDistribution) && parsed.studyDistribution.length > 0
            ? parsed.studyDistribution.slice(0, AI_COACH_CONFIG.maxStudyDistributionItems)
            : boundedDistribution.map((s) => ({ subject: s.subject, percentage: s.percentage }));

        const defaultRecs = isCleanWeek
          ? [
              'Create your top daily tasks for today to begin building momentum.',
              'Complete a focused study session to establish your daily learning habit.',
              'Track your daily habits consistently across the upcoming week.',
            ]
          : [
              sanitizedPostponed && sanitizedPostponed !== 'None'
                ? `Move ${sanitizedPostponed} to your strongest study period.`
                : 'Schedule your highest-priority subject during your peak study period.',
              dailyAvgPlanned > dailyAvgCompleted
                ? `Align daily planned tasks from ${dailyAvgPlanned} to a steady ${dailyAvgCompleted}.`
                : `Maintain your steady pace of ${dailyAvgCompleted || 2} tasks per day.`,
              'Schedule revision before your evening workload.',
            ];

        const rawRecommendations =
          Array.isArray(parsed.recommendations) && parsed.recommendations.length >= 3
            ? parsed.recommendations.slice(0, 3)
            : defaultRecs;

        const sanitizedRecommendations: string[] = rawRecommendations.map((rec: any) =>
          String(rec || '')
            .replace(/^\d+[\.\)]\s*/, '')
            .trim()
        );

        const formattedText = formatCanonicalCoachText({
          plannedTasks: sanitizedPlanned,
          completedTasks: sanitizedCompleted,
          strongestPeriod: sanitizedPeriod,
          frequentlyPostponed: sanitizedPostponed,
          studyDistribution: sanitizedDistribution,
          recommendations: sanitizedRecommendations,
        });

        const calculatedRate = sanitizedPlanned > 0
          ? Math.round((sanitizedCompleted / sanitizedPlanned) * 100)
          : 0;

        return {
          plannedTasks: sanitizedPlanned,
          completedTasks: sanitizedCompleted,
          completionRate: calculatedRate,
          strongestPeriod: sanitizedPeriod,
          frequentlyPostponed: sanitizedPostponed,
          studyDistribution: sanitizedDistribution,
          recommendations: sanitizedRecommendations,
          coachNote: parsed.coachNote || (isCleanWeek
            ? 'Welcome to your clean tracker! Start logging tasks today to build your real personal productivity history.'
            : 'Great momentum this week. Prioritize high-focus blocks for demanding subjects.'),
          isAiGenerated: true,
          modelUsed: model,
          generatedAt: new Date().toISOString(),
          formattedText,
        };
      } catch (err: any) {
        const errStr = typeof err?.message === 'string' ? err.message : '';
        const isBillingOrPermission =
          err?.status === 403 ||
          err?.code === 403 ||
          errStr.includes('403') ||
          errStr.includes('PERMISSION_DENIED') ||
          errStr.includes('free tier is not available') ||
          errStr.includes('billing') ||
          errStr.includes('API_KEY_INVALID');

        if (isBillingOrPermission) {
          this.billingCooldownUntil = Date.now() + AI_COACH_CONFIG.billingCooldownMs;
          break;
        }

        if (errStr.includes('AI generation timeout') || errStr.includes('Timeout')) {
          timedOut = true;
        }
      }
    }

    // Safe fallback if all bounded model attempts failed or timed out
    return generateDeterministicCoachAnalysis(
      inputData,
      timedOut
        ? 'AI Coach generation timed out; served with Built-in Coach Engine.'
        : 'AI provider unavailable; served with Built-in Coach Engine.'
    );
  }
}

export const aiCoachService = new AICoachService();

