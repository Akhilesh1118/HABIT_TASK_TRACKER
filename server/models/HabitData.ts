import mongoose, { Schema, Document } from 'mongoose';
import type { Habit, HabitCompletion, TaskCompletion, Task, FocusSession } from '../../src/types.ts';

// 1. Habit Schema
export interface IHabitDocument extends Habit, Document {
  id: string;
}

const HabitSchema: Schema = new Schema(
  {
    id: { type: String, required: true, index: true },
    userId: { type: String, required: true, index: true },
    name: { type: String, required: true },
    description: { type: String },
    category: { type: String, required: true },
    frequency: { type: String, enum: ['daily', 'weekly'], default: 'daily' },
    target: { type: String },
    dueTime: { type: String },
    startDate: { type: String, required: true },
    active: { type: Boolean, default: true },
    endDate: { type: String, default: null },
    createdAt: { type: String, required: true },
  },
  { timestamps: true, strict: false }
);

HabitSchema.index({ id: 1, userId: 1 }, { unique: true });
HabitSchema.index({ userId: 1, createdAt: 1 });

export const HabitModel: mongoose.Model<IHabitDocument> =
  (mongoose.models.Habit as mongoose.Model<IHabitDocument>) || mongoose.model<IHabitDocument>('Habit', HabitSchema);

// 2. Task Schema
export interface ITaskDocument extends Task, Document {
  id: string;
}

const TaskSchema: Schema = new Schema(
  {
    id: { type: String, required: true, index: true },
    userId: { type: String, required: true, index: true },
    title: { type: String, required: true },
    description: { type: String },
    category: { type: String, required: true },
    date: { type: String, required: true, index: true },
    scheduledDate: { type: String, index: true },
    status: { type: String, enum: ['pending', 'completed', 'in_progress'], default: 'pending', index: true },
    completed: { type: Boolean, default: false, index: true },
    completedAt: { type: String, default: null },
    dueDate: { type: String },
    duration: { type: String },
    dueTime: { type: String },
    recurringSchedule: { type: String },
    isTopPriority: { type: Boolean },
    priorityRank: { type: Number },
    isStudySession: { type: Boolean },
    studySubject: { type: String },
    studyTopic: { type: String },
    studyDurationMinutes: { type: Number },
    questionsAttempted: { type: Number },
    questionsCorrect: { type: Number },
    accuracy: { type: Number },
    syllabusTopicId: { type: String },
    syllabusPlanId: { type: String },
    isRevisionTask: { type: Boolean },
    revisionScheduleId: { type: String },
    revisionStepIndex: { type: Number },
    revisionDayOffset: { type: Number },
    revisionTopic: { type: String },
    revisionSubject: { type: String },
    enableSpacedRevision: { type: Boolean },
    createdAt: { type: String, required: true },
    updatedAt: { type: String, required: true },
  },
  { timestamps: true, strict: false }
);

export const STUDY_INDEX_DEFINITIONS = {
  taskSyllabusLookup: {
    collection: 'tasks',
    key: { userId: 1, syllabusTopicId: 1 } as const,
    options: {
      name: 'userId_1_syllabusTopicId_1',
      unique: false,
    } as const,
  },
  taskRevisionStepUnique: {
    collection: 'tasks',
    key: { userId: 1, revisionScheduleId: 1, revisionStepIndex: 1 } as const,
    options: {
      name: 'uniq_user_revision_task_step',
      unique: true,
      partialFilterExpression: {
        isRevisionTask: true,
        revisionScheduleId: { $type: 'string', $gt: '' },
        revisionStepIndex: { $type: 'number' },
      },
    } as const,
  },
  revisionScheduleSyllabusTopicUnique: {
    collection: 'revisionschedules',
    key: { userId: 1, syllabusTopicId: 1 } as const,
    options: {
      name: 'uniq_user_syllabus_revision_schedule',
      unique: true,
      partialFilterExpression: {
        syllabusTopicId: { $type: 'string', $gt: '' },
      },
    } as const,
  },
} as const;

TaskSchema.index({ id: 1, userId: 1 }, { unique: true });
TaskSchema.index({ userId: 1, createdAt: -1 });
TaskSchema.index({ userId: 1, date: 1 });
// Must remain NON-UNIQUE: one syllabus topic legitimately owns multiple tasks (study task + R1/R2/R3 revisions).
TaskSchema.index(
  { ...STUDY_INDEX_DEFINITIONS.taskSyllabusLookup.key },
  { name: STUDY_INDEX_DEFINITIONS.taskSyllabusLookup.options.name }
);
// Partial unique index scoped to userId, excluding empty/missing revisionScheduleId and non-revision tasks.
// Production Atlas migration must run explicitly via the migration runbook (autoIndex is disabled in production).
TaskSchema.index(
  { ...STUDY_INDEX_DEFINITIONS.taskRevisionStepUnique.key },
  {
    name: STUDY_INDEX_DEFINITIONS.taskRevisionStepUnique.options.name,
    unique: true,
    partialFilterExpression: {
      isRevisionTask: true,
      revisionScheduleId: { $type: 'string', $gt: '' },
      revisionStepIndex: { $type: 'number' },
    },
  }
);

export const TaskModel: mongoose.Model<ITaskDocument> =
  (mongoose.models.Task as mongoose.Model<ITaskDocument>) || mongoose.model<ITaskDocument>('Task', TaskSchema);

// 3. Habit Completion Schema
export interface IHabitCompletionDocument extends HabitCompletion, Document {
  id: string;
}

const HabitCompletionSchema: Schema = new Schema(
  {
    id: { type: String, required: true, unique: true },
    habitId: { type: String, required: true, index: true },
    userId: { type: String, required: true, index: true },
    date: { type: String, required: true, index: true },
    completed: { type: Boolean, default: true },
  },
  { timestamps: true, strict: false }
);

// Compound index for idempotency & fast user+date and admin daily active queries
HabitCompletionSchema.index({ habitId: 1, date: 1 }, { unique: true });
HabitCompletionSchema.index({ userId: 1, date: 1 });
HabitCompletionSchema.index({ date: 1, completed: 1 });

export const HabitCompletionModel: mongoose.Model<IHabitCompletionDocument> =
  (mongoose.models.HabitCompletion as mongoose.Model<IHabitCompletionDocument>) ||
  mongoose.model<IHabitCompletionDocument>('HabitCompletion', HabitCompletionSchema);

// 4. Focus Session Schema
export interface IFocusSessionDocument extends FocusSession, Document {
  id: string;
  userId: string;
}

const FocusSessionSchema: Schema = new Schema(
  {
    id: { type: String, required: true, index: true },
    userId: { type: String, required: true, index: true },
    parentSessionId: { type: String, index: true },
    segmentIndex: { type: Number },
    entityType: { type: String },
    taskId: { type: String, index: true },
    habitId: { type: String, index: true },
    taskTitle: { type: String, required: true },
    taskCategory: { type: String },
    isHabit: { type: Boolean, default: false },
    syllabusTopicId: { type: String, index: true },
    syllabusSubject: { type: String },
    revisionScheduleId: { type: String, index: true },
    revisionStepIndex: { type: Number },
    revisionLabel: { type: String },
    mode: { type: String, default: '50/10' },
    targetFocusMinutes: { type: Number, default: 25 },
    actualSecondsSpent: { type: Number, required: true },
    actualBreakSeconds: { type: Number },
    scheduledBreakSeconds: { type: Number },
    date: { type: String, required: true, index: true }, // YYYY-MM-DD in IST
    startedAt: { type: String, required: true },
    completedAt: { type: String, required: true },
    wasCompletedNaturally: { type: Boolean, default: false },
    notes: { type: String },
    tags: { type: [String], default: undefined },
  },
  { timestamps: true, strict: false }
);

FocusSessionSchema.index({ id: 1, userId: 1 }, { unique: true });
FocusSessionSchema.index({ userId: 1, startedAt: -1 });
FocusSessionSchema.index({ userId: 1, date: 1 });

export const FocusSessionModel: mongoose.Model<IFocusSessionDocument> =
  (mongoose.models.FocusSession as mongoose.Model<IFocusSessionDocument>) ||
  mongoose.model<IFocusSessionDocument>('FocusSession', FocusSessionSchema);

// 5. Task Completion Schema (Decoupled Date-Specific Occurrences)
export interface ITaskCompletionDocument extends TaskCompletion, Document {
  id: string;
}

const TaskCompletionSchema: Schema = new Schema(
  {
    id: { type: String, required: true, unique: true },
    taskId: { type: String, required: true, index: true },
    userId: { type: String, required: true, index: true },
    date: { type: String, required: true, index: true },
    completed: { type: Boolean, default: true },
    completedAt: { type: String, default: null },
  },
  { timestamps: true, strict: false }
);

// Compound index for idempotency per task per date per user & fast user+date / admin active queries
TaskCompletionSchema.index({ taskId: 1, date: 1, userId: 1 }, { unique: true });
TaskCompletionSchema.index({ userId: 1, date: 1 });
TaskCompletionSchema.index({ date: 1, completed: 1 });

export const TaskCompletionModel: mongoose.Model<ITaskCompletionDocument> =
  (mongoose.models.TaskCompletion as mongoose.Model<ITaskCompletionDocument>) ||
  mongoose.model<ITaskCompletionDocument>('TaskCompletion', TaskCompletionSchema);

// 6. User Category Schema (User-Specific Categories)
export interface IUserCategoryDocument extends Document {
  id: string;
  userId: string;
  name: string;
  icon: string;
  color?: string;
  isDefault?: boolean;
}

const UserCategorySchema: Schema = new Schema(
  {
    id: { type: String, required: true },
    userId: { type: String, required: true, index: true },
    name: { type: String, required: true },
    icon: { type: String, default: '🏷️' },
    color: { type: String, default: '#7c3aed' },
    isDefault: { type: Boolean, default: false },
  },
  { timestamps: true, strict: false }
);

UserCategorySchema.index({ userId: 1, id: 1 });
UserCategorySchema.index({ userId: 1, name: 1 });

export const UserCategoryModel: mongoose.Model<IUserCategoryDocument> =
  (mongoose.models.UserCategory as mongoose.Model<IUserCategoryDocument>) ||
  mongoose.model<IUserCategoryDocument>('UserCategory', UserCategorySchema);

// 7. Mock Test Schema (Cloud-Synced Exam & Sectional Mock Records)
export interface IMockTestDocument extends Document {
  id: string;
  userId: string;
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

const MockTestSchema: Schema = new Schema(
  {
    id: { type: String, required: true, index: true },
    userId: { type: String, required: true, index: true },
    date: { type: String, required: true, index: true },
    title: { type: String, required: true },
    examType: { type: String, default: 'General' },
    totalScore: { type: Number, required: true },
    maxScore: { type: Number, required: true },
    accuracy: { type: Number, default: 0 },
    quantScore: { type: Number },
    reasoningScore: { type: Number },
    englishScore: { type: Number },
    generalAwarenessScore: { type: Number },
    timeSpentMinutes: { type: Number },
    notes: { type: String },
    createdAt: { type: String, required: true },
  },
  { timestamps: true, strict: false }
);

MockTestSchema.index({ id: 1, userId: 1 }, { unique: true });
MockTestSchema.index({ userId: 1, date: -1, createdAt: -1 });

export const MockTestModel: mongoose.Model<IMockTestDocument> =
  (mongoose.models.MockTest as mongoose.Model<IMockTestDocument>) ||
  mongoose.model<IMockTestDocument>('MockTest', MockTestSchema);

// 8. Spaced Revision Schedule Schema (Cloud-Synced Retention Pipelines)
export interface IRevisionScheduleDocument extends Document {
  id: string;
  userId: string;
  subject: string;
  topic: string;
  learnedDate: string;
  customIntervals: number[];
  steps: Array<{
    stepIndex: number;
    dayOffset: number;
    label: string;
    scheduledDate: string;
    originalScheduledDate?: string;
    completed: boolean;
    completedAt?: string;
    taskId?: string;
    notes?: string;
    accuracy?: number;
    questionsAttempted?: number;
    questionsCorrect?: number;
  }>;
  currentStepIndex: number;
  nextRevisionDate?: string;
  status: 'active' | 'completed' | 'paused';
  totalRevisionsCompleted: number;
  syllabusPlanId?: string;
  syllabusTopicId?: string;
  createdAt: string;
  updatedAt: string;
}

const RevisionStepSubSchema = new Schema(
  {
    stepIndex: { type: Number, required: true },
    dayOffset: { type: Number, required: true },
    label: { type: String, required: true },
    scheduledDate: { type: String, required: true },
    originalScheduledDate: { type: String },
    completed: { type: Boolean, default: false },
    completedAt: { type: String },
    taskId: { type: String },
    notes: { type: String },
    accuracy: { type: Number },
    questionsAttempted: { type: Number },
    questionsCorrect: { type: Number },
  },
  { _id: false }
);

const RevisionScheduleSchema: Schema = new Schema(
  {
    id: { type: String, required: true, index: true },
    userId: { type: String, required: true, index: true },
    subject: { type: String, required: true },
    topic: { type: String, required: true },
    learnedDate: { type: String, required: true },
    customIntervals: { type: [Number], default: [0, 1, 3, 7, 14, 30] },
    steps: { type: [RevisionStepSubSchema], default: [] },
    currentStepIndex: { type: Number, default: 0 },
    nextRevisionDate: { type: String },
    status: { type: String, enum: ['active', 'completed', 'paused'], default: 'active' },
    totalRevisionsCompleted: { type: Number, default: 0 },
    syllabusPlanId: { type: String },
    syllabusTopicId: { type: String },
    createdAt: { type: String, required: true },
    updatedAt: { type: String, required: true },
  },
  { timestamps: true, strict: false }
);

RevisionScheduleSchema.index({ id: 1, userId: 1 }, { unique: true });
RevisionScheduleSchema.index({ userId: 1, updatedAt: -1 });
// Partial unique index scoped to userId, excluding empty/missing syllabusTopicId (manual standalone revisions).
// Production Atlas migration must run explicitly via the migration runbook (autoIndex is disabled in production).
RevisionScheduleSchema.index(
  { ...STUDY_INDEX_DEFINITIONS.revisionScheduleSyllabusTopicUnique.key },
  {
    name: STUDY_INDEX_DEFINITIONS.revisionScheduleSyllabusTopicUnique.options.name,
    unique: true,
    partialFilterExpression: {
      syllabusTopicId: { $type: 'string', $gt: '' },
    },
  }
);

export const RevisionScheduleModel: mongoose.Model<IRevisionScheduleDocument> =
  (mongoose.models.RevisionSchedule as mongoose.Model<IRevisionScheduleDocument>) ||
  mongoose.model<IRevisionScheduleDocument>('RevisionSchedule', RevisionScheduleSchema);




