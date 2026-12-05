import mongoose, { Schema, Document } from 'mongoose';
import type { SyllabusPlan, SyllabusSubject, SyllabusChapter, SyllabusTopic } from '../../src/types.ts';

export interface ISyllabusPlanDocument extends SyllabusPlan, Document {
  id: string;
}

const TopicRevisionSchema = new Schema(
  {
    completed: { type: Boolean, default: false },
    date: { type: String, default: null },
  },
  { _id: false }
);

const SyllabusTopicSchema = new Schema(
  {
    id: { type: String, required: true },
    name: { type: String, required: true },
    status: {
      type: String,
      enum: ['not_started', 'in_progress', 'completed', 'needs_revision'],
      default: 'not_started',
    },
    difficulty: {
      type: String,
      enum: ['easy', 'medium', 'hard'],
      default: 'medium',
    },
    notes: { type: String, default: '' },
    studyTimeMinutes: { type: Number, default: 0 },
    targetDate: { type: String, default: null },
    subtopics: [{ type: String }],
    revision1: { type: TopicRevisionSchema, default: () => ({ completed: false }) },
    revision2: { type: TopicRevisionSchema, default: () => ({ completed: false }) },
    revision3: { type: TopicRevisionSchema, default: () => ({ completed: false }) },
    lastRevisionDate: { type: String, default: null },
    nextRevisionDate: { type: String, default: null },
    completedAt: { type: String, default: null },
    createdAt: { type: String, required: true },
    updatedAt: { type: String, required: true },
  },
  { _id: false }
);

const SyllabusChapterSchema = new Schema(
  {
    id: { type: String, required: true },
    name: { type: String, required: true },
    description: { type: String, default: '' },
    order: { type: Number, default: 0 },
    topics: [SyllabusTopicSchema],
  },
  { _id: false }
);

const SyllabusSubjectSchema = new Schema(
  {
    id: { type: String, required: true },
    name: { type: String, required: true },
    description: { type: String, default: '' },
    icon: { type: String, default: '📚' },
    color: { type: String, default: '#10b981' },
    order: { type: Number, default: 0 },
    chapters: [SyllabusChapterSchema],
  },
  { _id: false }
);

const SyllabusPlanSchema = new Schema(
  {
    id: { type: String, required: true, index: true },
    userId: { type: String, required: true, index: true },
    ownerUserId: { type: String, index: true },
    clientRequestId: { type: String, default: undefined },
    title: { type: String, required: true },
    description: { type: String, default: '' },
    targetExam: { type: String, default: '' },
    examDate: { type: String, default: null },
    isDefault: { type: Boolean, default: false },
    subjects: [SyllabusSubjectSchema],
    createdAt: { type: String, required: true },
    updatedAt: { type: String, required: true },
  },
  { timestamps: false, strict: false }
);

SyllabusPlanSchema.index({ userId: 1, id: 1 }, { unique: true });
SyllabusPlanSchema.index({ userId: 1, isDefault: 1 });
SyllabusPlanSchema.index({ userId: 1, clientRequestId: 1 });

export const SyllabusPlanModel: mongoose.Model<ISyllabusPlanDocument> =
  (mongoose.models.SyllabusPlan as mongoose.Model<ISyllabusPlanDocument>) ||
  mongoose.model<ISyllabusPlanDocument>('SyllabusPlan', SyllabusPlanSchema);
